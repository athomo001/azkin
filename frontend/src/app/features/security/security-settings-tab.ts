// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  OpenCtiConnectionReport,
  OpenCtiMode,
  VulnerabilityEmailRecipientMode,
  VulnerabilityService,
} from '../../core/services/vulnerability.service';
import { ToastService } from '../../core/services/toast.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';

@Component({
  selector: 'app-security-settings-tab',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6 max-w-4xl">
      <!-- Ajustes generales y frecuencias -->
      <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-6 space-y-5">
        <div class="flex items-center justify-between gap-4 border-b border-zinc-850 pb-4">
          <div>
            <h3 class="text-sm font-bold text-white">Detección pasiva y alertas de CVE</h3>
            <p class="text-[11px] text-zinc-500 mt-0.5">
              Inventario automático de versiones sobre monitores HTTP/SNMP y cruce horario contra CVEs críticos.
            </p>
          </div>
          <label class="inline-flex items-center gap-2 cursor-pointer text-xs font-bold">
            <input
              type="checkbox"
              [(ngModel)]="form.enabled"
              class="rounded border-zinc-700 bg-zinc-950 text-orange-500 focus:ring-0"
            />
            <span [class]="form.enabled ? 'text-emerald-400' : 'text-zinc-400'">
              {{ form.enabled ? 'Activado' : 'Desactivado' }}
            </span>
          </label>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">
              Umbral CVSS mínimo (0.1 – 10.0)
            </label>
            <input
              type="number"
              min="0.1"
              max="10"
              step="0.1"
              [(ngModel)]="form.scoreThreshold"
              class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
            />
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">
              Máximo de recursos por sitio (0 – 50)
            </label>
            <input
              type="number"
              min="0"
              max="50"
              [(ngModel)]="form.fingerprintMaxAssets"
              class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
            />
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">
              Cada cuántas horas detectar versiones (1 – 168)
            </label>
            <input
              type="number"
              min="1"
              max="168"
              [(ngModel)]="form.fingerprintIntervalHours"
              class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
            />
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">
              Cada cuántas horas revisar CVEs (1 – 24)
            </label>
            <input
              type="number"
              min="1"
              max="24"
              [(ngModel)]="form.vulnCheckIntervalHours"
              class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
            />
            @if (form.vulnCheckIntervalHours === 1) {
              <p class="text-[10px] text-amber-400 mt-1">
                Aviso: NVD recomienda esperar al menos 2 horas entre revisiones globales.
              </p>
            }
          </div>
        </div>

        <!-- Destinatarios de correo -->
        <div class="border-t border-zinc-850 pt-4 space-y-3">
          <span class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
            Destinatarios de correo obligatorio (D12)
          </span>
          <div class="flex flex-wrap gap-4 text-xs">
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="recipMode" value="default_alert_email" [(ngModel)]="form.emailRecipientMode" class="text-orange-500" />
              Correo global de alertas del sistema
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="recipMode" value="custom_list" [(ngModel)]="form.emailRecipientMode" class="text-orange-500" />
              Lista personalizada
            </label>
          </div>
          @if (form.emailRecipientMode === 'custom_list') {
            <input
              type="text"
              [(ngModel)]="customEmailsText"
              placeholder="seguridad@empresa.com, ciso@empresa.com"
              class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500"
            />
          }
        </div>
      </div>

      <!-- Fuente NVD -->
      <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-6 space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-white">NVD (National Vulnerability Database)</h3>
            <p class="text-[11px] text-zinc-500">Sin API key: 5 peticiones / 30 s. Con API key: 50 peticiones / 30 s.</p>
          </div>
          <label class="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input type="checkbox" [(ngModel)]="form.nvdEnabled" class="rounded border-zinc-700 bg-zinc-950 text-orange-500" />
            <span>Habilitada</span>
          </label>
        </div>
        <div>
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">API Key de NVD (opcional)</label>
          <input
            type="text"
            [(ngModel)]="form.nvdApiKey"
            placeholder="Dejar vacío para quitar o mantener enmascarada"
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500"
          />
        </div>
      </div>

      <!-- OpenCTI -->
      <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-6 space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-white">OpenCTI (opcional)</h3>
            <p class="text-[11px] text-zinc-500">Aporta contexto KEV y EPSS (modo enrichment).</p>
          </div>
          <label class="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input type="checkbox" [(ngModel)]="form.openCti.enabled" class="rounded border-zinc-700 bg-zinc-950 text-orange-500" />
            <span>Habilitado</span>
          </label>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">URL de OpenCTI</label>
            <input
              type="url"
              [(ngModel)]="form.openCti.url"
              placeholder="https://opencti.lan"
              class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
            />
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Token Bearer</label>
            <input
              type="text"
              [(ngModel)]="form.openCti.token"
              placeholder="Token de usuario con permiso KNOWLEDGE"
              class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-orange-500"
            />
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Modo</label>
            <select
              [(ngModel)]="form.openCti.mode"
              class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
            >
              <option value="enrichment">Enrichment (contexto KEV / EPSS sobre NVD)</option>
              <option value="primary" [disabled]="!openCtiSupportsPrimary()">
                Primary (reemplaza NVD — requiere CVE_IMPORT_SOFTWARE=true)
              </option>
            </select>
          </div>
          <div class="flex items-center gap-2 pt-5">
            <input id="verifyTls" type="checkbox" [(ngModel)]="form.openCti.verifyTls" class="rounded border-zinc-700 bg-zinc-950 text-orange-500" />
            <label for="verifyTls" class="text-xs text-zinc-300 cursor-pointer">Verificar certificado TLS</label>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            (click)="onTestOpenCti()"
            [disabled]="isTestingOpenCti()"
            class="px-3.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/40 text-xs font-bold text-zinc-200 disabled:opacity-40"
          >
            {{ isTestingOpenCti() ? 'Probando...' : 'Probar conexión OpenCTI' }}
          </button>

          @if (openCtiReport(); as rep) {
            <div class="text-[11px] bg-zinc-950 border border-emerald-500/30 rounded-lg px-3 py-2 text-zinc-300">
              OpenCTI <strong>v{{ rep.version }}</strong> ·
              Software CPE: <strong>{{ rep.vulnerabilitiesWithSoftware ? 'Sí' : 'No (falta CVE_IMPORT_SOFTWARE=true)' }}</strong> ·
              KEV: <strong>{{ rep.kevPresent ? 'Sí' : 'No' }}</strong>
            </div>
          }
        </div>
      </div>

      <div class="flex justify-end">
        <button
          type="button"
          (click)="save()"
          [disabled]="isSaving()"
          class="px-5 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-xs font-bold text-white shadow-md"
        >
          {{ isSaving() ? 'Guardando...' : 'Guardar ajustes de Seguridad' }}
        </button>
      </div>
    </div>
  `,
})
export class SecuritySettingsTabComponent {
  private readonly vulnService = inject(VulnerabilityService);
  private readonly toast = inject(ToastService);

  readonly saved = output<void>();

  readonly isSaving = signal(false);
  readonly isTestingOpenCti = signal(false);
  readonly openCtiReport = signal<OpenCtiConnectionReport | null>(null);
  readonly openCtiSupportsPrimary = signal(false);

  customEmailsText = '';
  form: {
    enabled: boolean;
    scoreThreshold: number;
    fingerprintIntervalHours: number;
    fingerprintMaxAssets: number;
    vulnCheckIntervalHours: number;
    emailRecipientMode: VulnerabilityEmailRecipientMode;
    nvdEnabled: boolean;
    nvdApiKey: string;
    openCti: {
      enabled: boolean;
      url: string;
      mode: OpenCtiMode;
      verifyTls: boolean;
      token: string;
    };
  } = {
    enabled: false,
    scoreThreshold: 9.0,
    fingerprintIntervalHours: 24,
    fingerprintMaxAssets: 20,
    vulnCheckIntervalHours: 2,
    emailRecipientMode: 'default_alert_email',
    nvdEnabled: true,
    nvdApiKey: '',
    openCti: { enabled: false, url: '', mode: 'enrichment', verifyTls: true, token: '' },
  };

  constructor() {
    this.load();
  }

  load(): void {
    this.vulnService.getSettings().subscribe({
      next: (s) => {
        this.form = {
          enabled: s.enabled,
          scoreThreshold: s.scoreThreshold,
          fingerprintIntervalHours: s.fingerprintIntervalHours,
          fingerprintMaxAssets: s.fingerprintMaxAssets,
          vulnCheckIntervalHours: s.vulnCheckIntervalHours,
          emailRecipientMode: s.emailRecipientMode,
          nvdEnabled: s.nvdEnabled,
          nvdApiKey: s.nvdApiKey ?? '',
          openCti: {
            enabled: s.openCti.enabled,
            url: s.openCti.url ?? '',
            mode: s.openCti.mode,
            verifyTls: s.openCti.verifyTls,
            token: s.openCti.token ?? '',
          },
        };
        this.customEmailsText = s.emailRecipients.join(', ');
      },
      error: (err) => this.toast.show(extractApiErrorMessage(err, 'No se pudo cargar la configuración.')),
    });
  }

  onTestOpenCti(): void {
    this.isTestingOpenCti.set(true);
    this.vulnService
      .testOpenCti({
        url: this.form.openCti.url.trim() || null,
        token: this.form.openCti.token.trim() || undefined,
        verifyTls: this.form.openCti.verifyTls,
      })
      .subscribe({
        next: (rep) => {
          this.isTestingOpenCti.set(false);
          this.openCtiReport.set(rep);
          this.openCtiSupportsPrimary.set(false); // Backend §8.2 mantiene primary deshabilitado hasta validar F3.
          this.toast.show(`OpenCTI v${rep.version} conectado correctamente.`);
        },
        error: (err) => {
          this.isTestingOpenCti.set(false);
          this.openCtiReport.set(null);
          this.toast.show(extractApiErrorMessage(err, 'Falló la conexión con OpenCTI.'));
        },
      });
  }

  save(): void {
    this.isSaving.set(true);
    const emailRecipients = this.customEmailsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    this.vulnService
      .updateSettings({
        enabled: this.form.enabled,
        scoreThreshold: Number(this.form.scoreThreshold),
        fingerprintIntervalHours: Number(this.form.fingerprintIntervalHours),
        fingerprintMaxAssets: Number(this.form.fingerprintMaxAssets),
        vulnCheckIntervalHours: Number(this.form.vulnCheckIntervalHours),
        emailRecipientMode: this.form.emailRecipientMode,
        emailRecipients: this.form.emailRecipientMode === 'custom_list' ? emailRecipients : undefined,
        nvdEnabled: this.form.nvdEnabled,
        nvdApiKey: this.form.nvdApiKey.trim() || null,
        openCti: {
          enabled: this.form.openCti.enabled,
          url: this.form.openCti.url.trim() || null,
          mode: this.form.openCti.mode,
          verifyTls: this.form.openCti.verifyTls,
          token: this.form.openCti.token.trim() || null,
        },
      })
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.toast.show('Ajustes de Seguridad guardados.');
          this.load();
          this.saved.emit();
        },
        error: (err) => {
          this.isSaving.set(false);
          this.toast.show(extractApiErrorMessage(err, 'Error al guardar ajustes de Seguridad.'));
        },
      });
  }
}
