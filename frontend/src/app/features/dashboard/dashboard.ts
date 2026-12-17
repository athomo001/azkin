// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  Component,
  OnInit,
  OnDestroy,
  ElementRef,
  ViewChild,
  signal,
  computed,
  inject,
  effect,
  NgZone,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import * as echarts from 'echarts';
import { SVGRenderer } from 'echarts/renderers';
import { Subscription } from 'rxjs';

echarts.use([SVGRenderer]);
import {
  MonitorService,
  IMonitor,
  IHeartbeat,
  MonitorEvent,
  MonitorFlappingSummary,
} from '../../core/services/monitor.service';
import { FileDownloadService } from '../../core/services/file-download.service';
import { AuthService } from '../../core/services/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { NotificationService } from '../../core/services/notification.service';
import { VulnerabilityService, IMonitorInventory } from '../../core/services/vulnerability.service';
import { FederationService } from '../../core/services/federation.service';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader';
import { HttpClient } from '@angular/common/http';
import { LanguageService } from '../../core/services/language.service';
import { ThemeService } from '../../core/services/theme.service';
import { normalizeMonitorStatus } from '../../core/utils/monitor-status.util';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';
import { cvssBadgeClass, vulnerabilityUrl } from '../../core/utils/cvss.util';
import { QuickStatsPanelComponent, RecentEvent } from './quick-stats-panel';
import { ConfirmService } from '../../core/services/confirm.service';
import { ConfirmModalComponent } from '../../shared/components/confirm-modal';
import { ToastService } from '../../core/services/toast.service';
import { ToastComponent } from '../../shared/components/toast';
import { DashboardNavbarComponent } from './dashboard-navbar';
import { ThemeModeService } from '../../core/services/theme-mode.service';
import { MonitorFormComponent } from './monitor-form';
import { GroupBulkEditComponent } from './group-bulk-edit';
import { BadgeStatusComponent } from '../../shared/components/badge-status';
import { FederatedComparisonComponent } from '../../shared/components/federated-comparison';
import { CheckNowModalComponent } from '../../shared/components/check-now-modal';
import { ERROR_CODE_HINTS } from '../../core/utils/debug-trace.util';
import { ChartRunnersOverlay, RunnerInput } from './chart-runners-overlay';
import { EdgeProviderIconComponent } from './edge-provider-icon';
import {
  TooltipParam,
  isLocalNetworkDownPoint,
  pointX,
  pointY,
  tooltipParams,
} from '../../shared/charts/tooltip-params';

type HistoryRangeOption = {
  label: string;
  durationMs: number;
};

/** Grupo abierto en el panel de detalle. */
interface SelectedGroup {
  group: string;
  monitors: IMonitor[];
  avgPing: number;
  overallStatus: IMonitor['status'];
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    SkeletonLoaderComponent,
    QuickStatsPanelComponent,
    ConfirmModalComponent,
    ToastComponent,
    DashboardNavbarComponent,
    EdgeProviderIconComponent,
    MonitorFormComponent,
    GroupBulkEditComponent,
    BadgeStatusComponent,
    FederatedComparisonComponent,
    CheckNowModalComponent,
  ],
  templateUrl: './dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      @keyframes fade-in {
        from {
          opacity: 0;
          transform: translateY(-6px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      @keyframes slide-in {
        from {
          transform: translateX(100%);
        }
        to {
          transform: translateX(0);
        }
      }
      .animate-fade-in {
        animation: fade-in 0.2s ease-out;
      }
      .animate-slide-in {
        animation: slide-in 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      }
    `,
  ],
})
export class DashboardComponent implements OnInit, OnDestroy {
  private static readonly HISTORY_RANGE_STORAGE_KEY = 'azkin-history-range-ms';

  private _chartEl: ElementRef<HTMLDivElement> | undefined;
  @ViewChild('chartOverlayEl') private chartOverlayEl?: ElementRef<HTMLDivElement>;
  @ViewChild('chartEl') set chartEl(el: ElementRef<HTMLDivElement> | undefined) {
    this._chartEl = el;
    if (el) {
      setTimeout(() => this.initChart(), 0);
    } else {
      this.singleRunnersOverlay.destroy();
      this.chartResizeObserver?.disconnect();
      this.chart?.dispose();
      this.chart = null;
    }
  }

  private _groupChartEl: ElementRef<HTMLDivElement> | undefined;
  @ViewChild('groupChartOverlayEl') private groupChartOverlayEl?: ElementRef<HTMLDivElement>;
  @ViewChild('groupChartEl') set groupChartEl(el: ElementRef<HTMLDivElement> | undefined) {
    this._groupChartEl = el;
    if (el) {
      setTimeout(() => this.initGroupChart(), 0);
    } else {
      this.groupRunnersOverlay.destroy();
      this.groupChartResizeObserver?.disconnect();
      this.groupChart?.dispose();
      this.groupChart = null;
    }
  }
  private chart: echarts.ECharts | null = null;
  private groupChart: echarts.ECharts | null = null;
  private chartResizeObserver?: ResizeObserver;
  private groupChartResizeObserver?: ResizeObserver;
  private readonly ngZone = inject(NgZone);
  private readonly singleRunnersOverlay = new ChartRunnersOverlay(this.ngZone, () =>
    this.isKioskMode(),
  );
  private readonly groupRunnersOverlay = new ChartRunnersOverlay(this.ngZone, () =>
    this.isKioskMode(),
  );
  private unsubscribeHeartbeat: (() => void) | null = null;
  private unsubscribeReconnect: (() => void) | null = null;
  private monitorSnapshotRefreshId: ReturnType<typeof window.setInterval> | null = null;
  private monitorSnapshotRequest?: Subscription;

  readonly authService = inject(AuthService);
  private readonly monitorService = inject(MonitorService);
  private readonly fileDownload = inject(FileDownloadService);
  private readonly realtimeService = inject(RealtimeService);
  readonly notificationService = inject(NotificationService);
  readonly vulnService = inject(VulnerabilityService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  public readonly lang = inject(LanguageService);
  private readonly themeService = inject(ThemeService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly federationService = inject(FederationService);
  readonly themeModeService = inject(ThemeModeService);

  // Estados de carga e interfaz
  readonly isLoading = signal(true);
  readonly showForm = signal(false);
  // `null` = modo creación; un monitor = modo edición. Se pasa como input a app-monitor-form.
  readonly editingMonitor = signal<IMonitor | null>(null);

  // Selección del Monitor o Grupo actual
  readonly selectedMonitor = signal<IMonitor | null>(null);
  readonly selectedMonitorId = computed(() => this.selectedMonitor()?.id ?? null);
  readonly selectedGroup = signal<SelectedGroup | null>(null);
  readonly selectedGroupName = computed(() => this.selectedGroup()?.group ?? null);
  readonly showGroupBulkEdit = signal(false);
  readonly isGroupIncidentDrawerOpen = signal(true);
  readonly showMultiRegionView = signal<boolean>(true);
  readonly federatedSeriesMap = signal<
    Map<string, { label: string; points: [number, number | null][] }>
  >(new Map());
  readonly isMultiRegionActive = computed(() => {
    const instances = this.federationService.instances();
    const links = this.federationService.links();
    return instances.some((i) => i.status === 'enrolled') || links.length > 0;
  });
  readonly hasFederatedLinks = computed(() => {
    const id = this.selectedMonitorId();
    return id ? this.federationService.links().some((l) => l.localMonitorId === id) : false;
  });

  toggleMultiRegionView(): void {
    const next = !this.showMultiRegionView();
    this.showMultiRegionView.set(next);
    const monitor = this.selectedMonitor();
    if (next && monitor) {
      this.loadFederatedSeries(monitor.id);
    } else {
      this.updateChart();
    }
  }

  loadFederatedSeries(monitorId: string): void {
    this.federationService.getComparison(monitorId).subscribe({
      next: (comp) => {
        const map = new Map<string, { label: string; points: [number, number | null][] }>();
        const localPoints = this.historyPoints();

        for (const r of comp.regions) {
          let pts: [number, number | null][] = (r.history ?? []).map((h) => [
            new Date(h.timestamp).getTime(),
            h.ping,
          ]);

          // Si aún no hay historial acumulado para la región remota, proyectar sobre la línea temporal local o generar 2 puntos de anclaje
          if (pts.length < 2) {
            if (localPoints.length > 0) {
              const fallbackPing = r.ping ?? localPoints[localPoints.length - 1]?.latency ?? 100;
              pts = localPoints.map((lp) => [new Date(lp.timestamp).getTime(), fallbackPing]);
            } else {
              const pingVal = r.ping ?? 100;
              const now = Date.now();
              pts = [
                [now - 60000, pingVal],
                [now, pingVal],
              ];
            }
          }

          map.set(r.federatedInstanceLabel, { label: r.federatedInstanceLabel, points: pts });
        }
        this.federatedSeriesMap.set(map);
        this.updateChart();
      },
      error: () => {
        this.federatedSeriesMap.set(new Map());
        this.updateChart();
      },
    });
  }

  // Historial de latencia del monitor seleccionado
  readonly historyPoints = signal<IHeartbeat[]>([]);
  readonly historyRangeOptions: HistoryRangeOption[] = [
    { label: '5m', durationMs: 5 * 60 * 1000 },
    { label: '30m', durationMs: 30 * 60 * 1000 },
    { label: '1h', durationMs: 60 * 60 * 1000 },
    { label: '3h', durationMs: 3 * 60 * 60 * 1000 },
    { label: '6h', durationMs: 6 * 60 * 60 * 1000 },
    { label: '12h', durationMs: 12 * 60 * 60 * 1000 },
    { label: '24h', durationMs: 24 * 60 * 60 * 1000 },
    { label: '48h', durationMs: 48 * 60 * 60 * 1000 },
    { label: '7d', durationMs: 7 * 24 * 60 * 60 * 1000 },
    { label: '30d', durationMs: 30 * 24 * 60 * 60 * 1000 },
  ];
  readonly selectedHistoryDurationMs = signal(this.getInitialHistoryDurationMs());
  groupHistoryMap = new Map<
    string,
    { name: string; points: { latency: number; timestamp: string; isLocalNetworkDown?: boolean }[] }
  >();

  // Tabla de eventos (revisiones individuales) del monitor/grupo seleccionado — ventana fija de
  // 30 min, independiente de la ventana del gráfico de latencia de arriba.
  private static readonly EVENTS_TABLE_WINDOW_MS = 30 * 60 * 1000;
  readonly eventsExportRangeOptions: HistoryRangeOption[] = [
    { label: '30m', durationMs: 30 * 60 * 1000 },
    { label: '1h', durationMs: 60 * 60 * 1000 },
    { label: '3h', durationMs: 3 * 60 * 60 * 1000 },
    { label: '6h', durationMs: 6 * 60 * 60 * 1000 },
    { label: '12h', durationMs: 12 * 60 * 60 * 1000 },
    { label: '24h', durationMs: 24 * 60 * 60 * 1000 },
    { label: '48h', durationMs: 48 * 60 * 60 * 1000 },
  ];
  readonly selectedExportRangeMs = signal(6 * 60 * 60 * 1000);
  readonly eventsTableRows = signal<MonitorEvent[]>([]);
  readonly isLoadingEvents = signal(false);
  readonly isExportingEvents = signal(false);

  // Eventos/Incidentes recientes consolidado (Dashboard General)
  readonly recentEvents = signal<RecentEvent[]>([]);

  // Control colapsable de grupos en el sidebar
  readonly collapsedGroups = signal<Record<string, boolean>>({});

  // Control de tema claro/oscuro — delega en ThemeService (compartido con toda la app)
  readonly isLightTheme = this.themeService.isLightTheme;

  // Modo TV/Kiosko para sesiones isTvSessionEnabled — oculta controles no esenciales
  readonly isKioskMode = computed(
    () => this.authService.currentUser()?.isTvSessionEnabled ?? false,
  );

  constructor() {
    this.federationService.loadInstances().subscribe();
    this.federationService.loadLinks().subscribe();
    this.themeModeService.loadModes();
    effect(() => {
      // Registrar dependencias reactivas
      this.themeModeService.activeModeId();
      this.isLightTheme();

      // Re-renderizar gráficos en tiempo real
      setTimeout(() => {
        if (this.chart) this.updateChart();
        if (this.groupChart) this.updateGroupChart();
      }, 50);
    });
  }

  // Selección múltiple y borrado masivo de monitores
  readonly selectionMode = signal(false);
  readonly selectedMonitorIds = signal<Set<string>>(new Set());
  readonly showBulkDeleteConfirm = signal(false);
  bulkAssignChannelId = '';
  readonly selectedMonitorNames = computed(() => {
    const ids = this.selectedMonitorIds();
    return this.monitorService
      .monitors()
      .filter((m) => ids.has(m.id))
      .map((m) => m.name);
  });

  toggleSelectionMode(): void {
    this.selectionMode.update((v) => !v);
    this.selectedMonitorIds.set(new Set());
  }

  toggleMonitorSelection(id: string): void {
    this.selectedMonitorIds.update((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  onBulkDelete(): void {
    if (this.selectedMonitorIds().size === 0) return;
    this.showBulkDeleteConfirm.set(true);
  }

  onBulkAssignNotification(action: 'add' | 'remove'): void {
    const ids = Array.from(this.selectedMonitorIds());
    if (ids.length === 0 || !this.bulkAssignChannelId) return;
    const channelName =
      this.notificationService.channels().find((c) => c.id === this.bulkAssignChannelId)?.name ??
      'canal';

    this.monitorService.bulkAssignNotification(ids, this.bulkAssignChannelId, action).subscribe({
      next: ({ updatedCount }) => {
        this.showSuccessToast(
          action === 'add'
            ? `"${channelName}" asignado a ${updatedCount} monitor(es).`
            : `"${channelName}" quitado de ${updatedCount} monitor(es).`,
        );
        this.monitorService.loadMonitors().subscribe();
      },
      error: (err) =>
        this.showSuccessToast(
          extractApiErrorMessage(err, 'Error al asignar el canal de notificación.'),
        ),
    });
  }

  confirmBulkDelete(): void {
    const ids = Array.from(this.selectedMonitorIds());
    this.monitorService.bulkDelete(ids).subscribe({
      next: () => {
        this.showSuccessToast(`${ids.length} monitores eliminados.`);
        this.showBulkDeleteConfirm.set(false);
        this.selectedMonitorIds.set(new Set());
        this.selectionMode.set(false);
      },
      error: (err) => {
        this.showSuccessToast(extractApiErrorMessage(err, 'Error al eliminar los monitores.'));
        this.showBulkDeleteConfirm.set(false);
      },
    });
  }

  cancelBulkDelete(): void {
    this.showBulkDeleteConfirm.set(false);
  }

  // Bloques de disponibilidad (Uptime Blocks Heatmap)
  readonly uptimeBlocks = computed(() => {
    const points = this.historyPoints();
    const blocks: {
      status: 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED';
      isLocalNetworkDown?: boolean;
    }[] = [];

    if (points.length === 0) {
      const monitor = this.selectedMonitor();
      const defaultStatus = monitor?.status || 'PENDING';
      return Array(30)
        .fill(null)
        .map(() => ({ status: defaultStatus, isLocalNetworkDown: false }));
    }

    const recent = points.slice(-30);
    for (let i = 0; i < 30 - recent.length; i++) {
      blocks.push({ status: 'PENDING', isLocalNetworkDown: false });
    }
    for (const p of recent) {
      blocks.push({
        status:
          p.status === 'UP'
            ? 'UP'
            : p.status === 'MAINTENANCE'
              ? 'MAINTENANCE'
              : p.status === 'DEGRADED'
                ? 'DEGRADED'
                : 'DOWN',
        isLocalNetworkDown: p.isLocalNetworkDown ?? false,
      });
    }
    return blocks;
  });

  // Porcentaje operativo real de `uptimeBlocks()` — antes esta etiqueta era un "100% Operativo"
  // fijo en el template, sin relación alguna con los bloques mostrados debajo (ver ISSUES.md).
  // MAINTENANCE y los bloques sin dato (PENDING, relleno cuando hay menos de 30 chequeos) quedan
  // fuera del cálculo, igual criterio que `uptime24h` en el backend.
  readonly uptimeBlocksPercent = computed(() => {
    const counted = this.uptimeBlocks().filter(
      (b) => !b.isLocalNetworkDown && b.status !== 'PENDING' && b.status !== 'MAINTENANCE',
    );
    if (counted.length === 0) return null;
    const upEquivalent = counted.reduce(
      (acc, b) => acc + (b.status === 'UP' ? 1 : b.status === 'DEGRADED' ? 0.5 : 0),
      0,
    );
    return Math.round((upEquivalent / counted.length) * 100);
  });

  // Latencia promedio de las últimas 24h
  readonly avgPing = computed(() => {
    const points = this.historyPoints().filter(
      (p) => p.status === 'UP' && p.latency !== null && p.latency !== undefined,
    );
    if (points.length === 0) return 0;
    const sum = points.reduce((acc, p) => acc + (p.latency ?? 0), 0);
    return Math.round(sum / points.length);
  });

  // Filtros de búsqueda del panel lateral
  searchQuery = '';
  statusFilter = 'ALL';
  groupFilter = '';
  tagFilter = signal<string | null>(null);

  // Getters reactivos de contadores basados en el listado de monitores
  readonly totalMonitors = () => this.monitorService.monitors().length;
  readonly activeCount = () =>
    this.monitorService.monitors().filter((m) => m.isActive && !m.debugMode).length;
  readonly downCount = () =>
    this.monitorService.monitors().filter((m) => m.isActive && !m.debugMode && m.status === 'DOWN')
      .length;
  readonly pendingCount = () =>
    this.monitorService
      .monitors()
      .filter((m) => m.isActive && !m.debugMode && m.status === 'PENDING').length;
  /** Filtro de la tabla de eventos por tipo de fallo ('' = todos, '__failures' = solo fallos). */
  readonly eventErrorFilter = signal<string>('');
  readonly eventErrorCodes = computed(() =>
    Array.from(
      new Set(
        this.eventsTableRows()
          .map((e) => e.errorCode)
          .filter((c): c is string => !!c),
      ),
    ).sort(),
  );
  readonly filteredEventRows = computed(() => {
    const filter = this.eventErrorFilter();
    const rows = this.eventsTableRows();
    if (!filter) return rows;
    if (filter === '__failures')
      return rows.filter((e) => e.status !== 'UP' && e.status !== 'MAINTENANCE');
    return rows.filter((e) => e.errorCode === filter);
  });

  /** Monitor sobre el que se abrió "Probar ahora" (null = modal cerrado). */
  readonly checkNowMonitor = signal<IMonitor | null>(null);
  /** Resumen de caídas cortas (24 h) del monitor seleccionado. */
  readonly monitorFlapping = signal<MonitorFlappingSummary | null>(null);
  readonly isLoadingFlapping = signal(false);
  /** Inventario y hallazgos CVE del monitor seleccionado (solo Admin en HTTP/SNMP). */
  readonly monitorVulnInventory = signal<IMonitorInventory | null>(null);
  readonly isLoadingMonitorVulns = signal(false);
  /** Motivo por el que no cargó el inventario CVE del monitor (null = sin error). */
  readonly monitorVulnError = signal<string | null>(null);
  readonly cvssBadgeClass = cvssBadgeClass;
  readonly vulnerabilityUrl = vulnerabilityUrl;
  readonly monitorVulnSummary = computed(() => {
    const monitor = this.selectedMonitor();
    const inv = this.monitorVulnInventory();
    const threshold = this.vulnService.summary()?.scoreThreshold ?? 9;
    if (!monitor || !inv) return null;
    const open = inv.findings.filter((f) => f.status === 'open');
    const critical = open.filter((f) => f.score >= threshold).sort((a, b) => b.score - a.score);
    const below = open.filter((f) => f.score < threshold).sort((a, b) => b.score - a.score);
    const activeComponents = inv.components.filter(
      (c) => c.status !== 'ignored' && c.status !== 'gone',
    );
    const edgeProvider = monitor.edgeProtection ?? inv.fingerprint?.lastPlatform ?? null;
    const wafBlocked = Boolean(
      inv.fingerprint?.lastError && /waf|bloqueó|retos|challenge/i.test(inv.fingerprint.lastError),
    );
    return {
      threshold,
      openTotal: open.length,
      criticalCount: critical.length,
      belowCount: below.length,
      kevCount: critical.filter((f) => f.kev).length,
      componentsCount: activeComponents.length,
      edgeProvider,
      wafBlocked,
      fingerprint: inv.fingerprint,
      previewFindings: [...critical, ...below].slice(0, 6),
    };
  });
  /** Monitores en modo debug (sin alertas). */
  readonly debugMonitorsCount = computed(
    () => this.monitorService.monitors().filter((m) => m.debugMode).length,
  );

  errorHint(code: string | null | undefined): string {
    return code ? (ERROR_CODE_HINTS[code] ?? '') : '';
  }

  readonly maintenanceCount = () =>
    this.monitorService.monitors().filter((m) => m.isActive && m.status === 'MAINTENANCE').length;
  readonly degradedCount = () =>
    this.monitorService
      .monitors()
      .filter((m) => m.isActive && !m.debugMode && m.status === 'DEGRADED').length;
  readonly groupIncidentMonitors = computed(() => {
    const group = this.selectedGroup();
    const monitors: IMonitor[] = group?.monitors ?? [];
    const severityOrder: Record<string, number> = { DOWN: 0, DEGRADED: 1, PENDING: 2 };

    return (
      monitors
        // Los monitores en modo debug se diagnostican aparte y no disparan incidencias/alertas del grupo.
        .filter(
          (m) =>
            m.isActive &&
            !m.debugMode &&
            (m.status === 'DOWN' || m.status === 'DEGRADED' || m.status === 'PENDING'),
        )
        .sort((left, right) => {
          const severityDiff =
            (severityOrder[left.status] ?? 99) - (severityOrder[right.status] ?? 99);
          if (severityDiff !== 0) return severityDiff;

          const leftTime = left.lastCheckedAt ? new Date(left.lastCheckedAt).getTime() : 0;
          const rightTime = right.lastCheckedAt ? new Date(right.lastCheckedAt).getTime() : 0;
          return rightTime - leftTime;
        })
    );
  });
  readonly groupIncidentSummaryText = computed(() => {
    const count = this.groupIncidentMonitors().length;
    if (count === 0) return 'No hay servicios caídos ni degradados en este grupo.';
    if (count === 1) return '1 servicio requiere revisión inmediata.';
    return `${count} servicios requieren revisión inmediata.`;
  });

  // Listado filtrado para el panel lateral
  readonly filteredMonitors = computed(() => {
    let list = this.monitorService.monitors();

    // Búsqueda
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      list = list.filter(
        (m) => m.name.toLowerCase().includes(q) || (m.target && m.target.toLowerCase().includes(q)),
      );
    }

    // Filtro por estado
    if (this.statusFilter !== 'ALL') {
      list = list.filter((m) => m.status === this.statusFilter);
    }

    // Filtro por grupo
    if (this.groupFilter) {
      list = list.filter((m) => m.group === this.groupFilter);
    }

    // Filtro por etiqueta
    const activeTag = this.tagFilter();
    if (activeTag) {
      list = list.filter((m) => m.tags?.includes(activeTag));
    }

    return list;
  });

  // Agrupamiento jerárquico computado para el árbol colapsable del sidebar
  readonly groupedMonitors = computed(() => {
    const list = this.filteredMonitors();
    const groupsMap: Record<string, IMonitor[]> = {};
    const flatList: IMonitor[] = [];

    for (const m of list) {
      if (m.group) {
        if (!groupsMap[m.group]) {
          groupsMap[m.group] = [];
        }
        groupsMap[m.group].push(m);
      } else {
        flatList.push(m);
      }
    }

    return {
      groups: Object.entries(groupsMap).map(([name, monitors]) => {
        const { uptime, status } = this.summarizeGroupMonitors(monitors);
        const isCollapsed = !!this.collapsedGroups()[name];

        return { name, monitors, uptime, status, isCollapsed };
      }),
      ungrouped: flatList,
    };
  });

  ngOnInit(): void {
    if (this.isKioskMode()) {
      document.body.classList.add('kiosk-mode');
    }

    this.loadData();
    this.notificationService.loadChannels().subscribe();
    this.loadRecentIncidents();
    this.startMonitorSnapshotRefresh();

    // Conectar WebSocket y escuchar actualizaciones en tiempo real
    this.realtimeService.connect();
    // Tras una caída real de la conexión (ej. redeploy del backend), los heartbeats perdidos
    // durante ese lapso no se recuperan solos — sin esto, el gráfico visible quedaba congelado en
    // la hora de la última caída hasta que alguien recargaba la página a mano.
    this.unsubscribeReconnect = this.realtimeService.onReconnect(() => {
      this.monitorService.loadMonitors().subscribe();
      this.loadRecentIncidents();

      const group = this.selectedGroup();
      const monitor = this.selectedMonitor();
      if (group) {
        this.loadGroupHistory(group.monitors);
      } else if (monitor) {
        this.selectMonitor(monitor);
      }
    });
    this.unsubscribeHeartbeat = this.realtimeService.onHeartbeat((hb) => {
      this.syncSelectedMonitorAndGroupFromService();

      // Si estamos en la vista de Quick Stats consolidada, recargar incidentes recientes
      if (!this.selectedMonitorId()) {
        this.loadRecentIncidents();
      }

      // Si el heartbeat corresponde al monitor seleccionado, actualizar su detalle e historial
      const current = this.selectedMonitor();
      if (current && current.id === hb.monitorId) {
        const statusStr = normalizeMonitorStatus(hb.status);

        this.selectedMonitor.set({
          ...current,
          status: statusStr,
          lastPing: hb.latency ?? hb.ping,
          lastCheckedAt: hb.timestamp,
          certExpiry: hb.certExpiry !== undefined ? hb.certExpiry : current.certExpiry,
          domainExpiry: hb.domainExpiry !== undefined ? hb.domainExpiry : current.domainExpiry,
          edgeProtection:
            hb.edgeProtection !== undefined ? hb.edgeProtection : current.edgeProtection,
          isLocalNetworkDown: hb.isLocalNetworkDown,
        });

        // Insertar el nuevo punto en el historial local para actualizar el gráfico en caliente
        const newPoint: IHeartbeat = {
          monitorId: hb.monitorId,
          status:
            hb.status === 1 || hb.status === 'UP'
              ? 'UP'
              : hb.status === 3 || hb.status === 'MAINTENANCE'
                ? 'MAINTENANCE'
                : hb.status === 4 || hb.status === 'DEGRADED'
                  ? 'DEGRADED'
                  : 'DOWN',
          latency: hb.latency ?? hb.ping ?? 0,
          timestamp: hb.timestamp,
          isLocalNetworkDown: hb.isLocalNetworkDown,
        };
        this.historyPoints.update((pts) => this.filterPointsBySelectedRange([...pts, newPoint]));
        this.updateChart();

        this.prependEventRow({
          monitorId: hb.monitorId,
          monitorName: current.name,
          target: current.target ?? '',
          timestamp: hb.timestamp,
          status: statusStr,
          ping: hb.latency ?? hb.ping ?? null,
          msg: hb.msg ?? null,
          errorCode: hb.errorCode ?? null,
          debug: hb.debug ?? false,
        });

        if (
          statusStr !== current.status ||
          statusStr === 'DOWN' ||
          statusStr === 'PENDING' ||
          statusStr === 'DEGRADED'
        ) {
          this.loadMonitorFlapping(current.id);
        }
      }

      // Si el grupo está seleccionado, actualizar la latencia y estado del monitor dentro del grupo en caliente
      const currentGroup = this.selectedGroup();
      if (currentGroup && currentGroup.monitors.some((m) => m.id === hb.monitorId)) {
        const updatedMonitors = currentGroup.monitors.map((m) => {
          if (m.id === hb.monitorId) {
            const statusStr = normalizeMonitorStatus(hb.status);

            return {
              ...m,
              status: statusStr,
              lastPing: hb.latency ?? hb.ping,
              lastCheckedAt: hb.timestamp,
              isLocalNetworkDown: hb.isLocalNetworkDown,
            };
          }
          return m;
        });

        const { avgPing, status: groupStatus } = this.summarizeGroupMonitors(updatedMonitors);

        this.selectedGroup.set({
          ...currentGroup,
          monitors: updatedMonitors,
          avgPing,
          overallStatus: groupStatus,
        });

        const updatedMonitor = updatedMonitors.find((m) => m.id === hb.monitorId);
        if (updatedMonitor) {
          this.prependEventRow({
            monitorId: hb.monitorId,
            monitorName: updatedMonitor.name,
            target: updatedMonitor.target ?? '',
            timestamp: hb.timestamp,
            status:
              hb.status === 1 || hb.status === 'UP'
                ? 'UP'
                : hb.status === 3 || hb.status === 'MAINTENANCE'
                  ? 'MAINTENANCE'
                  : hb.status === 4 || hb.status === 'DEGRADED'
                    ? 'DEGRADED'
                    : 'DOWN',
            ping: hb.latency ?? hb.ping ?? null,
            msg: hb.msg ?? null,
          });
        }

        // Insertar en groupHistoryMap
        const hist = this.groupHistoryMap.get(hb.monitorId);
        if (hist) {
          hist.points.push({
            latency: hb.latency ?? hb.ping ?? 0,
            timestamp: hb.timestamp,
            isLocalNetworkDown: hb.isLocalNetworkDown ?? false,
          });
          // Mantener últimos 100 puntos
          if (hist.points.length > 100) hist.points.shift();
          this.updateGroupChart();
        }
      }
    });
  }

  ngOnDestroy(): void {
    document.body.classList.remove('kiosk-mode');
    this.unsubscribeHeartbeat?.();
    this.unsubscribeReconnect?.();
    this.realtimeService.disconnect();
    this.monitorSnapshotRequest?.unsubscribe();
    if (this.monitorSnapshotRefreshId !== null) {
      window.clearInterval(this.monitorSnapshotRefreshId);
      this.monitorSnapshotRefreshId = null;
    }
    this.singleRunnersOverlay.destroy();
    this.groupRunnersOverlay.destroy();
    this.chartResizeObserver?.disconnect();
    this.groupChartResizeObserver?.disconnect();
    this.chart?.dispose();
    this.groupChart?.dispose();
  }

  loadData(): void {
    this.isLoading.set(true);
    this.federationService.loadInstances().subscribe();
    this.federationService.loadLinks().subscribe();
    this.monitorService.loadMonitors().subscribe({
      next: () => {
        this.isLoading.set(false);
      },
      error: () => this.isLoading.set(false),
    });
  }

  private startMonitorSnapshotRefresh(): void {
    if (this.monitorSnapshotRefreshId !== null) return;

    this.monitorSnapshotRefreshId = window.setInterval(() => {
      this.refreshMonitorSnapshot();
    }, 15000);
  }

  private refreshMonitorSnapshot(): void {
    if (this.monitorSnapshotRequest && !this.monitorSnapshotRequest.closed) {
      return;
    }

    this.monitorSnapshotRequest = this.monitorService.loadMonitors().subscribe({
      next: () => {
        this.syncSelectedMonitorAndGroupFromService();

        if (!this.selectedMonitorId()) {
          this.loadRecentIncidents();
        }
      },
    });
  }

  loadRecentIncidents(): void {
    this.http.get<RecentEvent[]>('/api/v1/stats/recent').subscribe({
      next: (data) => {
        this.recentEvents.set(data);
      },
    });
  }

  /**
   * Cambia la vista al dashboard de Quick Stats general
   */
  resetSelection(): void {
    this.selectedMonitor.set(null);
    this.selectedGroup.set(null);
    this.monitorFlapping.set(null);
    this.isLoadingFlapping.set(false);
    this.monitorVulnInventory.set(null);
    this.isLoadingMonitorVulns.set(false);
    this.monitorVulnError.set(null);
    this.historyPoints.set([]);
    this.eventsTableRows.set([]);
    this.singleRunnersOverlay.destroy();
    this.groupRunnersOverlay.destroy();
    this.chartResizeObserver?.disconnect();
    this.chart?.dispose();
    this.chart = null;
    this.groupChartResizeObserver?.disconnect();
    this.groupChart?.dispose();
    this.groupChart = null;
    this.loadRecentIncidents();
  }

  /**
   * Selecciona un monitor por ID (utilizado al hacer click en la bitácora)
   */
  selectMonitorById(id: string): void {
    const monitor = this.monitorService.monitors().find((m) => m.id === id);
    if (monitor) {
      this.selectMonitor(monitor);
    }
  }

  /**
   * Selecciona un monitor para inspeccionar sus estadísticas e inicializa su gráfico ECharts
   */
  selectMonitor(monitor: IMonitor): void {
    this.selectedGroup.set(null);
    this.groupRunnersOverlay.destroy();
    this.groupChartResizeObserver?.disconnect();
    this.groupChart?.dispose();
    this.groupChart = null;

    this.selectedMonitor.set(monitor);
    this.historyPoints.set([]);
    this.monitorFlapping.set(null);
    this.monitorVulnInventory.set(null);
    this.federatedSeriesMap.set(new Map());
    this.singleRunnersOverlay.destroy();
    this.chartResizeObserver?.disconnect();
    this.chart?.dispose();
    this.chart = null;

    this.loadMonitorFlapping(monitor.id);
    this.loadMonitorVulns(monitor);

    // Cargar historial de latencia según la ventana de tiempo seleccionada
    this.monitorService.getHistory(monitor.id, this.selectedHistoryDurationMs()).subscribe({
      next: (res) => {
        if (res && res.points) {
          this.historyPoints.set(
            this.filterPointsBySelectedRange(
              res.points.map((p): IHeartbeat => ({
                monitorId: monitor.id,
                status:
                  p.status === 1 || p.status === 'UP'
                    ? 'UP'
                    : p.status === 3 || p.status === 'MAINTENANCE'
                      ? 'MAINTENANCE'
                      : p.status === 4 || p.status === 'DEGRADED'
                        ? 'DEGRADED'
                        : 'DOWN',
                latency: p.ping ?? 0,
                timestamp: p.timestamp,
                isLocalNetworkDown: p.isLocalNetworkDown ?? false,
              })),
            ),
          );
        }
        setTimeout(() => this.initChart(), 50);
      },
      // Sin este handler, un fallo de red/servidor dejaba `historyPoints` vacío para siempre en
      // silencio — y `uptimeBlocks()` interpreta "sin puntos" como "repetir el status actual del
      // monitor en los 30 bloques", fabricando un heatmap que parece datos reales pero no lo es.
      error: () => {
        this.toast.show(
          'No se pudo cargar el historial de latencia. Recarga la página para reintentar.',
        );
        setTimeout(() => this.initChart(), 50);
      },
    });

    if (this.showMultiRegionView()) {
      this.loadFederatedSeries(monitor.id);
    }

    this.loadEventsTableForMonitor(monitor.id);
  }

  setExportRange(durationMs: number): void {
    if (!this.eventsExportRangeOptions.some((o) => o.durationMs === durationMs)) return;
    this.selectedExportRangeMs.set(durationMs);
  }

  selectedExportRangeLabel(): string {
    return (
      this.eventsExportRangeOptions.find((o) => o.durationMs === this.selectedExportRangeMs())
        ?.label ?? ''
    );
  }

  setHistoryRange(durationMs: number): void {
    if (!this.isAllowedHistoryDuration(durationMs)) return;
    if (this.selectedHistoryDurationMs() === durationMs) return;

    this.selectedHistoryDurationMs.set(durationMs);
    this.persistHistoryDuration(durationMs);
    const monitor = this.selectedMonitor();
    if (monitor) {
      this.selectMonitor(monitor);
      return;
    }

    const group = this.selectedGroup();
    if (group?.monitors?.length) {
      this.loadGroupHistory(group.monitors);
    }
  }

  private loadMonitorFlapping(monitorId: string): void {
    this.isLoadingFlapping.set(true);
    this.monitorService.getMonitorFlapping(monitorId).subscribe({
      next: (data) => {
        if (this.selectedMonitorId() !== monitorId) return;
        this.monitorFlapping.set(data);
        this.isLoadingFlapping.set(false);
      },
      error: () => {
        if (this.selectedMonitorId() !== monitorId) return;
        this.monitorFlapping.set(null);
        this.isLoadingFlapping.set(false);
      },
    });
  }

  private loadMonitorVulns(monitor: IMonitor): void {
    this.monitorVulnError.set(null);
    if (monitor.type !== 'http' && monitor.type !== 'snmp') {
      this.monitorVulnInventory.set(null);
      this.isLoadingMonitorVulns.set(false);
      return;
    }
    // El umbral sale del resumen: se refresca en cada sitio por si cambió en Ajustes.
    this.vulnService.loadSummary().subscribe({ error: () => {} });
    if (monitor.skipCveAnalysis) {
      this.monitorVulnInventory.set(null);
      this.isLoadingMonitorVulns.set(false);
      return;
    }
    this.isLoadingMonitorVulns.set(true);
    this.vulnService.getMonitorInventory(monitor.id).subscribe({
      next: (inv) => {
        if (this.selectedMonitorId() !== monitor.id) return;
        this.monitorVulnInventory.set(inv);
        this.isLoadingMonitorVulns.set(false);
      },
      error: (err) => {
        if (this.selectedMonitorId() !== monitor.id) return;
        this.monitorVulnInventory.set(null);
        this.monitorVulnError.set(extractApiErrorMessage(err, ''));
        this.isLoadingMonitorVulns.set(false);
      },
    });
  }

  retryMonitorVulns(): void {
    const monitor = this.selectedMonitor();
    if (monitor) this.loadMonitorVulns(monitor);
  }

  /**
   * Selecciona un grupo en el sidebar y carga las estadísticas combinadas
   */
  selectGroup(groupName: string): void {
    this.selectedMonitor.set(null);
    this.monitorFlapping.set(null);
    this.isLoadingFlapping.set(false);
    this.monitorVulnInventory.set(null);
    this.isLoadingMonitorVulns.set(false);
    this.monitorVulnError.set(null);
    this.isGroupIncidentDrawerOpen.set(true);
    this.historyPoints.set([]);
    this.singleRunnersOverlay.destroy();
    this.chartResizeObserver?.disconnect();
    this.chart?.dispose();
    this.chart = null;

    const g = this.groupedMonitors().groups.find((x) => x.name === groupName);
    if (!g) return;

    const { avgPing } = this.summarizeGroupMonitors(g.monitors);

    this.selectedGroup.set({
      group: groupName,
      monitors: g.monitors,
      avgPing,
      overallStatus: g.status,
    });

    this.loadGroupHistory(g.monitors);
    this.loadEventsTableForGroup(groupName);
  }

  onGroupBulkEditSaved(): void {
    this.showGroupBulkEdit.set(false);
    this.showSuccessToast('Cambios aplicados a los monitores del grupo.');
    // Forzado: lo que cambia una edición masiva (etiquetas, TLS, CVE...) no entra en la
    // comparación barata que se hace en cada latido.
    this.monitorService.loadMonitors().subscribe({
      next: () => this.syncSelectedMonitorAndGroupFromService(true),
    });
  }

  private syncSelectedMonitorAndGroupFromService(force = false): void {
    const selectedId = this.selectedMonitorId();
    if (selectedId) {
      const latestMonitor = this.monitorService.monitors().find((m) => m.id === selectedId);
      if (latestMonitor) {
        const previousMonitor = this.selectedMonitor();
        const vulnScopeChanged =
          !!previousMonitor &&
          previousMonitor.id === latestMonitor.id &&
          (previousMonitor.type !== latestMonitor.type ||
            !!previousMonitor.skipCveAnalysis !== !!latestMonitor.skipCveAnalysis);
        if (
          force ||
          vulnScopeChanged ||
          !previousMonitor ||
          previousMonitor.id !== latestMonitor.id ||
          previousMonitor.status !== latestMonitor.status ||
          previousMonitor.lastPing !== latestMonitor.lastPing ||
          previousMonitor.lastErrorMsg !== latestMonitor.lastErrorMsg ||
          previousMonitor.lastCheckedAt !== latestMonitor.lastCheckedAt ||
          previousMonitor.isLocalNetworkDown !== latestMonitor.isLocalNetworkDown
        ) {
          this.selectedMonitor.set(latestMonitor);
        }
        if (vulnScopeChanged) this.loadMonitorVulns(latestMonitor);
      }
    }

    const groupName = this.selectedGroup()?.group;
    if (!groupName) return;

    const group = this.groupedMonitors().groups.find((g) => g.name === groupName);
    if (!group) return;

    const { avgPing, status: nextStatus } = this.summarizeGroupMonitors(group.monitors);

    const previousGroup = this.selectedGroup();
    const nextGroup = {
      group: groupName,
      monitors: group.monitors,
      avgPing,
      overallStatus: nextStatus,
    };

    const previousMonitors: IMonitor[] = previousGroup?.monitors ?? [];
    const groupChanged =
      force ||
      !previousGroup ||
      previousGroup.group !== nextGroup.group ||
      previousGroup.overallStatus !== nextGroup.overallStatus ||
      previousGroup.avgPing !== nextGroup.avgPing ||
      previousMonitors.length !== nextGroup.monitors.length ||
      previousMonitors.some((m: IMonitor, index: number) => {
        const nextMonitor = nextGroup.monitors[index] as IMonitor | undefined;
        return (
          m.id !== nextMonitor?.id ||
          m.status !== nextMonitor?.status ||
          m.debugMode !== nextMonitor?.debugMode ||
          m.lastCheckedAt !== nextMonitor?.lastCheckedAt
        );
      });

    if (groupChanged) {
      this.selectedGroup.set(nextGroup);
    }
  }

  /**
   * Consolida estado, latencia promedio y uptime 24 h de un grupo excluyendo monitores pausados y
   * monitores en modo debug (Se diagnostican aparte y no contaminan alertas ni uptime).
   */
  private summarizeGroupMonitors(monitors: IMonitor[]): {
    uptime: number;
    avgPing: number;
    status: 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED';
  } {
    const countable = monitors.filter((m) => m.isActive && !m.debugMode);
    const withUptime = countable.filter((m) => m.uptime24h !== null && m.uptime24h !== undefined);
    const uptime =
      withUptime.length === 0
        ? 1.0
        : withUptime.reduce((sum, m) => sum + (m.uptime24h ?? 1), 0) / withUptime.length;

    const withPing = countable.filter((m) => m.lastPing !== undefined && m.lastPing !== null);
    const avgPing =
      withPing.length > 0
        ? Math.round(withPing.reduce((sum, m) => sum + (m.lastPing ?? 0), 0) / withPing.length)
        : 0;

    let status: 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED' = 'UP';
    if (countable.some((m) => m.status === 'DOWN')) status = 'DOWN';
    else if (countable.some((m) => m.status === 'DEGRADED')) status = 'DEGRADED';
    else if (countable.some((m) => m.status === 'PENDING')) status = 'PENDING';
    else if (countable.some((m) => m.status === 'MAINTENANCE')) status = 'MAINTENANCE';

    return { uptime, avgPing, status };
  }

  toggleGroupIncidentDrawer(): void {
    this.isGroupIncidentDrawerOpen.update((open) => !open);
  }

  getGroupUptime(groupName: string | undefined): number {
    if (!groupName) return 1.0;
    const g = this.groupedMonitors().groups.find((x) => x.name === groupName);
    return g ? g.uptime : 1.0;
  }

  loadGroupHistory(monitors: IMonitor[]): void {
    this.groupHistoryMap.clear();
    this.groupChartResizeObserver?.disconnect();
    this.groupChart?.dispose();
    this.groupChart = null;

    if (monitors.length === 0) return;

    let loadedCount = 0;
    monitors.forEach((m) => {
      this.monitorService.getHistory(m.id, this.selectedHistoryDurationMs()).subscribe({
        next: (res) => {
          if (res && res.points) {
            this.groupHistoryMap.set(m.id, {
              name: m.name,
              points: res.points.map((p) => ({
                latency: p.ping ?? 0,
                timestamp: p.timestamp,
                isLocalNetworkDown: p.isLocalNetworkDown ?? false,
              })),
            });
          }
          loadedCount++;
          if (loadedCount === monitors.length) {
            setTimeout(() => this.initGroupChart(), 50);
          }
        },
        error: () => {
          loadedCount++;
          if (loadedCount === monitors.length) {
            setTimeout(() => this.initGroupChart(), 50);
          }
        },
      });
    });
  }

  /**
   * Carga la tabla de "Revisiones recientes" (últimos 30 min, fijo) para el monitor seleccionado.
   */
  loadEventsTableForMonitor(monitorId: string): void {
    this.isLoadingEvents.set(true);
    this.monitorService
      .getMonitorEvents(monitorId, DashboardComponent.EVENTS_TABLE_WINDOW_MS)
      .subscribe({
        next: (rows) => {
          this.isLoadingEvents.set(false);
          this.eventsTableRows.set(rows);
        },
        error: () => this.isLoadingEvents.set(false),
      });
  }

  /**
   * Igual que `loadEventsTableForMonitor` pero para todos los monitores de un grupo.
   */
  loadEventsTableForGroup(groupName: string): void {
    this.isLoadingEvents.set(true);
    this.monitorService
      .getGroupEvents(groupName, DashboardComponent.EVENTS_TABLE_WINDOW_MS)
      .subscribe({
        next: (rows) => {
          this.isLoadingEvents.set(false);
          this.eventsTableRows.set(rows);
        },
        error: () => this.isLoadingEvents.set(false),
      });
  }

  /**
   * Exporta a CSV las revisiones de la ventana elegida en `selectedExportRangeMs` (ventana
   * distinta a la tabla en pantalla, que solo muestra 30 min) del monitor o grupo seleccionado.
   */
  exportEventsTable(): void {
    const monitor = this.selectedMonitor();
    const group = this.selectedGroup();
    if (!monitor && !group) return;

    const rangeMs = this.selectedExportRangeMs();
    this.isExportingEvents.set(true);
    const request = monitor
      ? this.monitorService.getMonitorEvents(monitor.id, rangeMs)
      : this.monitorService.getGroupEvents(group!.group, rangeMs);

    request.subscribe({
      next: (rows) => {
        this.isExportingEvents.set(false);
        const label = monitor ? monitor.name : group!.group;
        this.downloadEventsCsv(rows, label);
      },
      error: () => {
        this.isExportingEvents.set(false);
        this.toast.show('Error al exportar las revisiones.');
      },
    });
  }

  private downloadEventsCsv(rows: MonitorEvent[], label: string): void {
    // Neutraliza el prefijo de inyección de fórmulas (=, +, -, @) anteponiendo un `'`
    // antes de aplicar el escape de comillas/comas ya existente — sin esto, un monitor nombrado
    // p.ej. `=HYPERLINK(...)` se abre como fórmula ejecutable en Excel/Sheets al abrir el CSV.
    const neutralizeFormulaPrefix = (value: string): string =>
      /^[=+\-@]/.test(value) ? `'${value}` : value;
    const escapeCsv = (value: string): string => {
      const safe = neutralizeFormulaPrefix(value);
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const header = ['monitor', 'target', 'status', 'timestamp', 'ping_ms', 'message'];
    const lines = rows.map((r) =>
      [
        escapeCsv(r.monitorName),
        escapeCsv(r.target),
        r.status,
        r.timestamp,
        r.ping !== null ? String(r.ping) : '',
        escapeCsv(r.msg ?? ''),
      ].join(','),
    );
    const csv = [header.join(','), ...lines].join('\n');
    const safeLabel =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'monitor';
    const rangeLabel = this.selectedExportRangeLabel() || '6h';
    // Prefijo BOM UTF-8 para que Excel muestre correctamente tildes/ñ al abrir el archivo directo.
    this.fileDownload.downloadText(
      String.fromCharCode(0xfeff) + csv,
      'text/csv;charset=utf-8',
      `azkin-revisiones-${safeLabel}-${rangeLabel}.csv`,
    );
  }

  /**
   * Inserta un nuevo evento en caliente al frente de la tabla (más reciente primero) y descarta
   * los que ya quedaron fuera de la ventana fija de 30 min.
   */
  private prependEventRow(row: MonitorEvent): void {
    const cutoff = Date.now() - DashboardComponent.EVENTS_TABLE_WINDOW_MS;
    this.eventsTableRows.update((rows) =>
      [row, ...rows].filter((r) => new Date(r.timestamp).getTime() >= cutoff),
    );
  }

  private filterPointsBySelectedRange(points: IHeartbeat[]): IHeartbeat[] {
    const cutoff = Date.now() - this.selectedHistoryDurationMs();
    return points.filter((p) => new Date(p.timestamp).getTime() >= cutoff);
  }

  private isChartElementReady(el: HTMLDivElement): boolean {
    return el.clientWidth > 0 && el.clientHeight > 0;
  }

  private isAllowedHistoryDuration(durationMs: number): boolean {
    return this.historyRangeOptions.some((o) => o.durationMs === durationMs);
  }

  private getInitialHistoryDurationMs(): number {
    const fallback = 12 * 60 * 60 * 1000;
    if (typeof window === 'undefined') return fallback;

    const raw = window.localStorage.getItem(DashboardComponent.HISTORY_RANGE_STORAGE_KEY);
    if (!raw) return fallback;

    const parsed = Number(raw);
    return this.isAllowedHistoryDuration(parsed) ? parsed : fallback;
  }

  private persistHistoryDuration(durationMs: number): void {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(DashboardComponent.HISTORY_RANGE_STORAGE_KEY, String(durationMs));
  }

  // --- Gráficos ECharts ---
  private initChart(): void {
    if (!this._chartEl) return;
    const el = this._chartEl.nativeElement;
    if (!this.isChartElementReady(el)) {
      requestAnimationFrame(() => this.initChart());
      return;
    }

    this.chart = echarts.init(el, 'dark', { renderer: 'svg' });
    if (this.chartOverlayEl) {
      this.singleRunnersOverlay.attach(this.chart, this.chartOverlayEl.nativeElement);
    }
    this.updateChart();
    requestAnimationFrame(() => {
      this.chart?.resize();
      this.singleRunnersOverlay.reposition();
    });

    // Si el contenedor todavía no tenía su tamaño final al inicializar (layout en curso tras
    // seleccionar el monitor), ECharts mide 0x0 y las líneas quedan invisibles aunque los datos
    // se sigan actualizando por WebSocket — el ResizeObserver fuerza un resize() al asentarse.
    this.chartResizeObserver?.disconnect();
    this.chartResizeObserver = new ResizeObserver(() => {
      this.chart?.resize();
      this.singleRunnersOverlay.reposition();
    });
    this.chartResizeObserver.observe(el);
  }

  private updateChart(): void {
    if (!this.chart) return;

    const data = this.historyPoints();
    const rangeEnd = Date.now();
    const rangeStart = rangeEnd - this.selectedHistoryDurationMs();
    const isWideRange = this.selectedHistoryDurationMs() >= 24 * 60 * 60 * 1000;

    // Modo temático activo (ex easter egg NyanCat) — el gif y el estilo de la serie salen del
    // modo activo del usuario (ThemeModeService), no de un caso especial hardcodeado.
    const monitor = this.selectedMonitor();
    const monitorId = monitor?.id ?? null;
    const themeGifUrl = monitorId ? this.themeModeService.pickGifForSingle(monitorId) : null;
    const activeMode = this.themeModeService
      .availableModes()
      .find((m) => m.id === this.themeModeService.activeModeId());

    const latencies = data.map((d) => {
      const ts = new Date(d.timestamp).getTime();
      const val = d.latency ?? 0;
      return {
        value: [ts, val],
        isLocalNetworkDown: d.isLocalNetworkDown ?? false,
        symbol: 'none',
        symbolSize: 0,
      };
    });

    const singleSeriesName = themeGifUrl && activeMode ? activeMode.name : 'Este servidor (Local)';
    const seriesList: echarts.LineSeriesOption[] = [
      {
        name: singleSeriesName,
        data: latencies,
        type: 'line',
        smooth: true,
        showSymbol: false,
        symbol: 'none',
        lineStyle: {
          width: themeGifUrl ? 5 : 2.5,
          color: themeGifUrl && activeMode ? activeMode.accentColor : '#f97316',
        },
        // Sin esto, la leyenda y el punto de color del tooltip caen al color automático de la
        // paleta interna de ECharts (independiente de lineStyle.color) en vez de coincidir con la línea.
        itemStyle: { color: themeGifUrl && activeMode ? activeMode.accentColor : '#f97316' },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            {
              offset: 0,
              color:
                themeGifUrl && activeMode
                  ? `${activeMode.accentColor}33`
                  : 'rgba(249, 115, 22, 0.2)',
            },
            { offset: 1, color: 'transparent' },
          ]),
        },
      },
    ];

    if (this.showMultiRegionView() && this.federatedSeriesMap().size > 0) {
      const colors = ['#06b6d4', '#a855f7', '#10b981', '#ec4899'];
      let idx = 0;
      for (const [label, dataObj] of this.federatedSeriesMap().entries()) {
        const color = colors[idx % colors.length];
        seriesList.push({
          name: label,
          data: dataObj.points,
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: {
            width: 2.5,
            color,
          },
          itemStyle: { color },
        });
        idx++;
      }
    }

    const option = {
      backgroundColor: 'transparent',
      legend: {
        show: this.showMultiRegionView() && this.federatedSeriesMap().size > 0,
        top: 0,
        right: 20,
        textStyle: { color: '#a1a1aa', fontSize: 11 },
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#18181b',
        borderColor: '#3f3f46',
        textStyle: { color: '#e4e4e7', fontSize: 11 },
        formatter: (raw: TooltipParam | TooltipParam[]) => {
          const params = tooltipParams(raw);
          if (params.length === 0) return '';
          const ts = pointX(params[0]) ?? Date.now();
          const time = new Date(ts).toLocaleString([], {
            hour: '2-digit',
            minute: '2-digit',
            ...(isWideRange ? { day: '2-digit', month: '2-digit' } : {}),
          });

          let html = `<div style="font-size:10px;color:#9ca3af;margin-bottom:6px;border-bottom:1px solid #3f3f46;padding-bottom:2px">${time}</div>`;
          params.forEach((p) => {
            const rawValue = pointY(p);
            const isLocalDown = isLocalNetworkDownPoint(p);

            let valueStr = `${rawValue} ms`;
            if (isLocalDown) {
              valueStr = `<span style="color:#f59e0b;font-weight:bold">${this.lang.t('monitor.detail.statusLocalDown')}</span>`;
            } else if (rawValue === 0 || rawValue === null) {
              valueStr = `<span style="color:#ef4444;font-weight:bold">DOWN</span>`;
            }

            html += `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:2px">
              <div style="display:flex;align-items:center;gap:6px">
                <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${p.color}"></span>
                <span style="font-weight:bold;color:#e4e4e7">${p.seriesName}:</span>
              </div>
              <span style="font-family:monospace;font-weight:bold">${valueStr}</span>
            </div>`;
          });
          return html;
        },
      },
      grid: { left: '3%', right: '3%', top: '12%', bottom: '8%', containLabel: true },
      xAxis: {
        type: 'time',
        min: rangeStart,
        max: rangeEnd,
        axisLine: { lineStyle: { color: '#27272a' } },
        axisLabel: {
          color: '#71717a',
          fontSize: 11,
          formatter: (value: number) =>
            new Date(value).toLocaleString([], {
              hour: '2-digit',
              minute: '2-digit',
              ...(isWideRange ? { day: '2-digit', month: '2-digit' } : {}),
            }),
        },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: '#71717a', fontSize: 11 },
        splitLine: { lineStyle: { color: '#1c1c1e' } },
      },
      series: seriesList,
    };

    this.chart.setOption(option, true);
    if (this.chartOverlayEl) {
      this.singleRunnersOverlay.attach(this.chart, this.chartOverlayEl.nativeElement);
    }
    const singleRunners: RunnerInput[] =
      monitor && themeGifUrl && data.length > 0
        ? [
            {
              id: monitor.id,
              seriesName: singleSeriesName,
              gifUrl: themeGifUrl,
              status: monitor.status,
              points: data
                .map((d) => ({ ts: new Date(d.timestamp).getTime(), y: d.latency ?? 0 }))
                .sort((a, b) => a.ts - b.ts),
            },
          ]
        : [];
    this.singleRunnersOverlay.sync(singleRunners, rangeStart, rangeEnd);
  }

  private initGroupChart(): void {
    if (!this._groupChartEl) return;
    const el = this._groupChartEl.nativeElement;
    if (!this.isChartElementReady(el)) {
      requestAnimationFrame(() => this.initGroupChart());
      return;
    }

    this.groupChart = echarts.init(el, 'dark', { renderer: 'svg' });
    if (this.groupChartOverlayEl) {
      this.groupRunnersOverlay.attach(this.groupChart, this.groupChartOverlayEl.nativeElement);
    }
    this.updateGroupChart();
    requestAnimationFrame(() => {
      this.groupChart?.resize();
      this.groupRunnersOverlay.reposition();
    });

    this.groupChartResizeObserver?.disconnect();
    this.groupChartResizeObserver = new ResizeObserver(() => {
      this.groupChart?.resize();
      this.groupRunnersOverlay.reposition();
    });
    this.groupChartResizeObserver.observe(el);
  }

  private updateGroupChart(): void {
    if (!this.groupChart) return;

    const rangeEnd = Date.now();
    const rangeStart = rangeEnd - this.selectedHistoryDurationMs();
    const isWideRange = this.selectedHistoryDurationMs() >= 24 * 60 * 60 * 1000;

    // Crear una serie para cada monitor — paleta sin rojo (rojo solo para caídas)
    const series: echarts.LineSeriesOption[] = [];
    const colors = [
      '#f97316', // naranja (primario Azkin)
      '#3b82f6', // azul
      '#8b5cf6', // violeta
      '#ec4899', // rosa
      '#06b6d4', // cyan
      '#eab308', // amarillo
      '#a78bfa', // lavanda
      '#14b8a6', // teal
      '#f59e0b', // ámbar
      '#6366f1', // indigo
    ];

    // Función hash determinista: convierte el monitorId en un índice de color fijo.
    // Garantiza que cada monitor tenga SIEMPRE el mismo color sin depender del orden de carga.
    const getColorForId = (id: string): string => {
      let hash = 0;
      for (let i = 0; i < id.length; i++) {
        hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
      }
      return colors[hash % colors.length];
    };

    // Modo temático activo (§8 del spec): elegir, UNA vez por actualización de gráfico (no por
    // serie), qué monitores del grupo se ganan un gif y cuál les toca — prioriza DOWN/DEGRADED y
    // limita a 8 series simultáneas por rendimiento del navegador.
    const groupKey = this.selectedGroupName() ?? 'default';
    const monitorsWithStatus = Array.from(this.groupHistoryMap.keys()).map((monitorId) => ({
      id: monitorId,
      status: this.monitorService.monitors().find((m) => m.id === monitorId)?.status ?? 'PENDING',
    }));
    const giftedGifs = this.themeModeService.pickGifsForGroup(groupKey, monitorsWithStatus);
    const groupRunners: RunnerInput[] = [];

    for (const [monitorId, data] of this.groupHistoryMap.entries()) {
      const pointsInRange = data.points
        .map((p) => ({
          ...p,
          ts: new Date(p.timestamp).getTime(),
        }))
        .filter((p) => p.ts >= rangeStart && p.ts <= rangeEnd)
        .sort((a, b) => a.ts - b.ts);

      const seriesGifUrl = giftedGifs.get(monitorId) ?? null;

      const latencies = pointsInRange.map((point) => ({
        value: [point.ts, point.latency],
        isLocalNetworkDown: point.isLocalNetworkDown ?? false,
        symbol: 'none',
        symbolSize: 0,
      }));

      if (seriesGifUrl && pointsInRange.length > 0) {
        const monitorStatus =
          monitorsWithStatus.find((m) => m.id === monitorId)?.status ?? 'PENDING';
        groupRunners.push({
          id: monitorId,
          seriesName: data.name,
          gifUrl: seriesGifUrl,
          status: monitorStatus,
          points: pointsInRange.map((p) => ({ ts: p.ts, y: p.latency ?? 0 })),
        });
      }

      const lineColor = getColorForId(monitorId);

      series.push({
        name: data.name,
        data: latencies,
        type: 'line',
        smooth: true,
        showSymbol: true, // Permitir símbolos personalizados por punto
        symbol: 'none', // No poner símbolo por defecto a nivel de serie
        connectNulls: true, // Conectar puntos aunque haya nulos
        lineStyle: { width: seriesGifUrl ? 4.5 : 2.5, color: lineColor },
        // Sin esto, la leyenda y el punto de color del tooltip caen al color automático de la
        // paleta interna de ECharts (independiente de lineStyle.color) en vez de coincidir con la línea.
        itemStyle: { color: lineColor },
        // Relleno suave bajo cada línea con opacidad del 15% fija
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: lineColor + '26' }, // Hexadecimal con alfa transparente (26 = 15%)
            { offset: 1, color: 'transparent' },
          ]),
          opacity: 0.3,
        },
        markPoint: {
          // Marcar los puntos donde el valor es 0 (posible caída) con un símbolo distinto
          data: latencies
            .filter((v) => v.value[1] === 0)
            .slice(0, 5)
            .map((v) => ({ name: '', coord: [v.value[0], 0] })),
        },
      });
    }

    const option = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#18181b',
        borderColor: '#3f3f46',
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: '#e4e4e7', fontSize: 11 },
        formatter: (raw: TooltipParam | TooltipParam[]) => {
          const params = tooltipParams(raw);
          const firstTs = pointX(params[0]) ?? Date.now();
          const time = new Date(firstTs).toLocaleString([], {
            hour: '2-digit',
            minute: '2-digit',
            ...(isWideRange ? { day: '2-digit', month: '2-digit' } : {}),
          });
          const rows = params
            .map((p) => {
              const rawVal = pointY(p);
              const isLocalDown = isLocalNetworkDownPoint(p);

              const val = isLocalDown
                ? `<span style="color:#f59e0b;font-weight:bold">${this.lang.t('monitor.detail.statusLocalDown')}</span>`
                : rawVal == null
                  ? '<span style="color:#6b7280">Sin datos</span>'
                  : rawVal === 0
                    ? '<span style="color:#ef4444">⚠ Caído</span>'
                    : `${rawVal} ms`;

              return `<div style="display:flex;justify-content:space-between;gap:16px;line-height:1.8">
              <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${p.color};margin-right:4px"></span>${p.seriesName}</span>
              <span style="font-weight:700">${val}</span>
            </div>`;
            })
            .join('');
          return `<div style="font-size:10px;color:#9ca3af;margin-bottom:4px">${time}</div>${rows}`;
        },
      },
      legend: {
        data: series.map((s) => s.name),
        textStyle: { color: '#e4e4e7', fontSize: 13, fontWeight: 'bold' },
        bottom: '0%',
        icon: 'roundRect',
        itemWidth: 26,
        itemHeight: 8,
        itemGap: 16,
      },
      grid: { left: '3%', right: '3%', top: '8%', bottom: '15%', containLabel: true },
      xAxis: {
        type: 'time',
        min: rangeStart,
        max: rangeEnd,
        axisLine: { lineStyle: { color: '#27272a' } },
        axisLabel: {
          color: '#71717a',
          fontSize: 12,
          formatter: (value: number) =>
            new Date(value).toLocaleString([], {
              hour: '2-digit',
              minute: '2-digit',
              ...(isWideRange ? { day: '2-digit', month: '2-digit' } : {}),
            }),
        },
        boundaryGap: false,
      },
      yAxis: {
        type: 'value',
        scale: true,
        axisLabel: { color: '#71717a', fontSize: 12, formatter: (v: number) => `${v}ms` },
        splitLine: { lineStyle: { color: '#27272a' } },
      },
      series,
    };

    this.groupChart.setOption(option);
    if (this.groupChartOverlayEl) {
      this.groupRunnersOverlay.attach(this.groupChart, this.groupChartOverlayEl.nativeElement);
    }
    this.groupRunnersOverlay.sync(groupRunners, rangeStart, rangeEnd);
  }

  // --- Filtros ---
  toggleTag(tag: string): void {
    if (this.tagFilter() === tag) {
      this.tagFilter.set(null);
    } else {
      this.tagFilter.set(tag);
    }
  }

  clearFilters(): void {
    this.searchQuery = '';
    this.statusFilter = 'ALL';
    this.groupFilter = '';
    this.tagFilter.set(null);
  }

  // --- Colapsado de Grupos en Sidebar ---
  toggleGroup(groupName: string, event: MouseEvent): void {
    event.stopPropagation();
    this.collapsedGroups.update((map) => ({
      ...map,
      [groupName]: !map[groupName],
    }));
  }

  // --- Apertura/cierre del formulario de monitor (app-monitor-form vive solo mientras showForm() es true) ---
  openCreateForm(): void {
    this.editingMonitor.set(null);
    this.showForm.set(true);
  }

  openEditForm(monitor: IMonitor): void {
    this.editingMonitor.set(monitor);
    this.showForm.set(true);
  }

  closeForm(): void {
    this.showForm.set(false);
  }

  /** El monitor creado/actualizado que emite app-monitor-form al guardar exitosamente. */
  onMonitorSaved(monitor: IMonitor): void {
    this.showForm.set(false);
    if (this.editingMonitor()) {
      this.selectedMonitor.set(monitor);
      this.loadMonitorVulns(monitor);
      if (this.authService.isAdmin()) {
        this.vulnService.loadSummary().subscribe({ error: () => {} });
      }
      this.showSuccessToast('Monitor actualizado con éxito.');
    } else {
      this.selectMonitor(monitor);
      this.showSuccessToast('Monitor creado y agendado con éxito.');
    }
    this.syncSelectedMonitorAndGroupFromService();
    this.loadRecentIncidents();
  }

  showSuccessToast(msg: string): void {
    this.toast.show(msg);
  }

  togglePause(monitor: IMonitor): void {
    const newActiveState = !monitor.isActive;
    this.monitorService.update(monitor.id, { isActive: newActiveState }).subscribe({
      next: (updated) => {
        // monitorService.update() ya normaliza `status` — no hay necesidad de rederivarlo aquí.
        this.selectedMonitor.set(updated);
        this.showSuccessToast(
          newActiveState ? 'Monitoreo reanudado con éxito.' : 'Monitoreo pausado con éxito.',
        );
      },
      error: () => this.showSuccessToast('Error al cambiar el estado del monitoreo.'),
    });
  }

  onDelete(id: string): void {
    this.confirm.ask(
      this.lang.t('monitor.modal.deleteTitle'),
      this.lang.t('monitor.modal.deleteMsg'),
      () => {
        this.monitorService.delete(id).subscribe({
          next: () => {
            this.showSuccessToast('Monitor eliminado correctamente.');
            this.selectedMonitor.set(null);
            this.loadData();
            this.loadRecentIncidents();
          },
        });
      },
    );
  }

  onLogout(): void {
    this.authService.logout().subscribe(() => {
      this.router.navigate(['/login']);
    });
  }
}
