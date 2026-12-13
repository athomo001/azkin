import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { SecuritySummaryTabComponent } from './security-summary-tab';
import {
  IVulnerabilitySummary,
  VulnerabilityService,
} from '../../core/services/vulnerability.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { ToastService } from '../../core/services/toast.service';
import { LanguageService } from '../../core/services/language.service';

const NOW = new Date('2026-12-13T12:00:00Z').getTime();

function summary(overrides: Partial<IVulnerabilitySummary> = {}): IVulnerabilitySummary {
  return {
    enabled: true,
    scoreThreshold: 9,
    findings: {
      open: 0,
      belowThreshold: 0,
      acknowledged: 0,
      ignored: 0,
      resolved: 0,
      affectedMonitors: 0,
      openKev: 0,
    },
    components: { auto: 0, suggested: 0, confirmed: 0, ignored: 0, gone: 0 },
    detection: { lastRunAt: null, nextRunAt: null, monitors: 3, withErrors: 0, progress: null },
    vulnCheck: {
      lastRunAt: null,
      nextRunAt: null,
      runningSince: null,
      lastError: null,
      nvdWindowEnd: null,
      euvdWindowEnd: null,
      nvdEnabled: true,
      euvdEnabled: true,
      cveSourceMode: 'fallback',
    },
    openCti: { enabled: false, lastSyncAt: null },
    smtpConfigured: true,
    recipients: 1,
    topOpen: [],
    allOpen: [],
    ...overrides,
  };
}

function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const vulnService = {
    syncNow: vi.fn(() => of({ started: true })),
    detectAll: vi.fn(() => of({ monitors: 3 })),
  };
  const toast = { show: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: VulnerabilityService, useValue: vulnService },
      { provide: ToastService, useValue: toast },
      { provide: LanguageService, useValue: { t: (key: string) => key } },
    ],
  });
  const fixture = TestBed.createComponent(SecuritySummaryTabComponent);
  const tab = fixture.componentInstance;
  const confirm = TestBed.inject(ConfirmService);
  let refreshes = 0;
  tab.refreshRequested.subscribe(() => refreshes++);
  return { fixture, tab, confirm, vulnService, toast, refreshes: () => refreshes };
}

describe('SecuritySummaryTabComponent', () => {
  afterEach(() => vi.useRealTimers());

  it('muestra cuánto falta en horas y minutos', () => {
    const { tab } = setup();
    const inMs = (ms: number) => new Date(NOW + ms).toISOString();
    expect(tab.countdown(null)).toBe('—');
    expect(tab.countdown(inMs(30_000))).toBe('menos de 1 min');
    expect(tab.countdown(inMs(25 * 60_000))).toBe('25 min');
    expect(tab.countdown(inMs((2 * 60 + 14) * 60_000))).toBe('2 h 14 min');
    expect(tab.countdown(inMs(26 * 3_600_000))).toBe('1 d 2 h');
    expect(tab.elapsed(new Date(NOW - 75_000).toISOString())).toBe('1:15');
  });

  it('forzar pide confirmación y solo descarga si se acepta', () => {
    const { tab, confirm, vulnService } = setup();
    tab.onSyncNow(summary());
    expect(confirm.open()).toBe(true);
    expect(vulnService.syncNow).not.toHaveBeenCalled();
    confirm.cancel();
    expect(vulnService.syncNow).not.toHaveBeenCalled();

    tab.onSyncNow(summary());
    confirm.confirm();
    expect(vulnService.syncNow).toHaveBeenCalledTimes(1);

    tab.onDetectAll(summary());
    confirm.confirm();
    expect(vulnService.detectAll).toHaveBeenCalledTimes(1);
  });

  it('mientras algo corre refresca cada pocos segundos y avisa al terminar', () => {
    const { fixture, tab, toast, refreshes } = setup();
    const running = summary({
      vulnCheck: { ...summary().vulnCheck, runningSince: new Date(NOW).toISOString() },
    });
    fixture.componentRef.setInput('summary', running);
    fixture.detectChanges();
    expect(tab.isBusy(running)).toBe(true);

    vi.advanceTimersByTime(3_000);
    expect(refreshes()).toBe(1);

    fixture.componentRef.setInput('summary', summary());
    fixture.detectChanges();
    expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('Revisión de CVEs terminada'));
  });
});
