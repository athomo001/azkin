// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MonitorService, IMonitor } from '../../core/services/monitor.service';
import { NotificationService } from '../../core/services/notification.service';
import { LanguageService } from '../../core/services/language.service';
import {
  DebugService,
  DebugDuration,
  DEBUG_DURATION_OPTIONS,
} from '../../core/services/debug.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';

type MonitorType = 'http' | 'ping' | 'port' | 'dns' | 'push' | 'snmp';

/**
 * Slide-over de creación/edición de monitor. Extraido de dashboard.ts.
 *
 * `monitor` es `null` para creación, o el monitor a editar. El componente construye su propio
 * `formModel` a partir de ese input en `ngOnInit` (se instancia de nuevo cada vez que el shell
 * lo muestra, vía `@if (showForm())`, así que no necesita reaccionar a cambios posteriores del
 * input). Al guardar exitosamente emite `saved` con el monitor resultante — el shell decide qué
 * hacer después (reseleccionar, recargar incidentes, cerrar el panel), porque esa parte toca
 * estado de selección/chart que permanece en el shell (ver nota "Fuera de alcance" en ISSUES.md).
 */
@Component({
  selector: 'app-monitor-form',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="fixed inset-0 z-50 flex justify-end overflow-hidden">
      <!-- Backdrop -->
      <div
        (click)="cancelled.emit()"
        class="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
      ></div>

      <!-- Panel Formulario -->
      <div
        class="relative w-full max-w-xl bg-zinc-900 border-l border-zinc-800 h-full shadow-2xl flex flex-col justify-between animate-slide-in"
      >
        <!-- Header -->
        <div class="p-6 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/80">
          <div>
            <h3 class="text-lg font-black text-orange-500">
              {{
                isEditing() ? lang.t('monitor.modal.editTitle') : lang.t('monitor.modal.addTitle')
              }}
            </h3>
            <p class="text-xs text-zinc-500 mt-1">{{ lang.t('monitor.modal.subtitle') }}</p>
          </div>
          <button
            (click)="cancelled.emit()"
            aria-label="Cerrar formulario"
            title="Cerrar formulario"
            class="text-zinc-500 hover:text-zinc-200"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="2"
              stroke="currentColor"
              class="w-5 h-5"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <!-- Body (Scrollable) -->
        <div class="flex-1 overflow-y-auto p-6 space-y-6">
          <!-- Banner de Error de Formulario -->
          @if (formError()) {
            <div
              class="p-3 bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs rounded-xl flex items-center gap-2 animate-fade-in mb-4"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                stroke-width="2"
                stroke="currentColor"
                class="w-4 h-4 shrink-0"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
                />
              </svg>
              <span>{{ formError() }}</span>
            </div>
          }

          <!-- Datos Básicos -->
          <div class="space-y-4">
            <h4
              class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
            >
              {{ lang.t('monitor.modal.sec1') }}
            </h4>

            <div class="grid grid-cols-2 gap-4">
              <div class="col-span-2">
                <label
                  class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                  >{{ lang.t('monitor.modal.name') }}</label
                >
                <input
                  type="text"
                  [(ngModel)]="formModel.name"
                  placeholder="Ej. Servidor Web Principal"
                  required
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                />
              </div>
              <div>
                <label
                  class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                  >{{ lang.t('monitor.modal.type') }}</label
                >
                <select
                  [(ngModel)]="formModel.type"
                  (ngModelChange)="onTypeChange($event)"
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                >
                  <option value="http">HTTP / HTTPS</option>
                  <option value="ping">Ping (ICMP)</option>
                  <option value="port">Puerto (TCP/UDP)</option>
                  <option value="dns">Servidor DNS</option>
                  <option value="snmp">SNMP Agent</option>
                  <option value="push">{{ lang.t('monitor.modal.pushPassive') }}</option>
                </select>
              </div>
              @if (formModel.type === 'dns') {
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.dnsResolver') }} *</label
                  >
                  <input
                    type="text"
                    [(ngModel)]="formModel.dnsResolver"
                    placeholder="Ej. 8.8.8.8 o 1.1.1.1"
                    required
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                  />
                  <p class="text-[10px] text-zinc-600 mt-1">
                    {{ lang.t('monitor.modal.dnsResolverHint') }}
                  </p>
                </div>
              } @else if (formModel.type !== 'push') {
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.target') }}</label
                  >
                  <input
                    type="text"
                    [(ngModel)]="formModel.target"
                    placeholder="Ej. www.google.com o 8.8.8.8"
                    required
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                  />
                </div>
              } @else {
                <!-- URL que el sistema externo debe llamar en cada ejecución. -->
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.pushUrl') }}</label
                  >
                  @if (pushUrl(); as url) {
                    <div class="flex gap-2">
                      <input
                        type="text"
                        [value]="url"
                        readonly
                        class="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-300"
                      />
                      <button
                        type="button"
                        (click)="copyPushUrl(url)"
                        class="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white"
                      >
                        {{ lang.t('monitor.modal.copy') }}
                      </button>
                    </div>
                    <p class="text-[10px] text-zinc-600 mt-1">
                      {{ lang.t('monitor.modal.pushUrlHint') }}
                    </p>
                  } @else {
                    <p class="text-[11px] text-zinc-500">
                      {{ lang.t('monitor.modal.pushUrlAfterSave') }}
                    </p>
                  }
                </div>
              }
            </div>

            @if (
              formModel.type === 'http' || formModel.type === 'ping' || formModel.type === 'port'
            ) {
              <div class="animate-fade-in">
                <div class="flex items-center gap-2">
                  <input
                    type="checkbox"
                    [(ngModel)]="formModel.sameHostAsAzkin"
                    id="sameHostAsAzkin"
                    class="rounded border-zinc-800 text-orange-500 focus:ring-0 cursor-pointer"
                  />
                  <label
                    for="sameHostAsAzkin"
                    class="text-xs text-zinc-300 font-bold cursor-pointer select-none"
                  >
                    {{ lang.t('monitor.modal.sameHostLabel') }}
                  </label>
                </div>
                @if (formModel.sameHostAsAzkin) {
                  <p
                    class="mt-2 text-[11px] leading-relaxed text-sky-400 bg-sky-500/10 border border-sky-500/20 rounded-lg px-3 py-2 animate-fade-in"
                  >
                    {{ lang.t('monitor.modal.sameHostHint') }}
                  </p>
                }
              </div>
            }

            @if (formModel.type === 'http' || formModel.type === 'snmp') {
              <div class="animate-fade-in">
                <div class="flex items-center gap-2">
                  <input
                    type="checkbox"
                    [(ngModel)]="formModel.skipCveAnalysis"
                    id="skipCveAnalysis"
                    class="rounded border-zinc-800 text-amber-500 focus:ring-0 cursor-pointer"
                  />
                  <label
                    for="skipCveAnalysis"
                    class="text-xs text-zinc-300 font-bold cursor-pointer select-none"
                  >
                    {{ lang.t('monitor.modal.skipCveLabel') }}
                  </label>
                </div>
                <p class="mt-1 ml-6 text-[11px] text-zinc-500 leading-relaxed">
                  {{ lang.t('monitor.modal.skipCveHint') }}
                </p>
              </div>
            }

            <!-- Modo debug — sin alertas, registra cada chequeo con el máximo detalle. -->
            @if (formModel.type !== 'push') {
              <div
                class="rounded-xl border px-3 py-3 space-y-2"
                [class]="
                  debugEnabled
                    ? 'border-fuchsia-500/40 bg-fuchsia-500/10'
                    : 'border-zinc-800 bg-zinc-950/40'
                "
              >
                <div class="flex items-center gap-2">
                  <input
                    type="checkbox"
                    [(ngModel)]="debugEnabled"
                    id="debugMode"
                    class="rounded border-zinc-800 text-fuchsia-500 focus:ring-0 cursor-pointer"
                  />
                  <label
                    for="debugMode"
                    class="text-xs font-bold cursor-pointer select-none"
                    [class]="debugEnabled ? 'text-fuchsia-300' : 'text-zinc-300'"
                  >
                    {{ lang.t('monitor.modal.debugLabel') }}
                  </label>
                  @if (debugActiveUntil()) {
                    <span class="ml-auto text-[10px] text-fuchsia-300">{{
                      debugActiveUntil()
                    }}</span>
                  }
                </div>
                <p class="text-[11px] leading-relaxed text-zinc-500">
                  {{ lang.t('monitor.modal.debugHint') }}
                </p>
                @if (debugEnabled) {
                  <div class="flex items-center gap-2 animate-fade-in">
                    <label class="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">{{
                      lang.t('monitor.modal.debugDuration')
                    }}</label>
                    <select
                      [(ngModel)]="debugDuration"
                      class="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-fuchsia-500 text-white"
                    >
                      @for (opt of debugDurations; track opt.value) {
                        <option [value]="opt.value">{{ opt.label }}</option>
                      }
                    </select>
                    @if (wasInDebug) {
                      <span class="text-[10px] text-zinc-500">{{
                        lang.t('monitor.modal.debugExtendHint')
                      }}</span>
                    }
                  </div>
                  @if (debugDuration === 'unlimited') {
                    <p
                      class="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2"
                    >
                      {{ lang.t('monitor.modal.debugUnlimitedWarn') }}
                    </p>
                  }
                } @else if (wasInDebug) {
                  <label class="flex items-center gap-2 text-[11px] text-zinc-400 animate-fade-in">
                    <input
                      type="checkbox"
                      [(ngModel)]="debugDeleteTraces"
                      class="rounded border-zinc-800 text-rose-500 focus:ring-0"
                    />
                    {{ lang.t('monitor.modal.debugDeleteTraces') }}
                  </label>
                }
              </div>
            }
          </div>

          <!-- Configuración específica del tipo elegido: siempre junto al tipo, antes de lo genérico -->
          @if (formModel.type === 'http') {
            <div class="space-y-4 animate-fade-in">
              <h4
                class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
              >
                {{ lang.t('monitor.modal.httpSec') }}
              </h4>
              <div>
                <div class="flex items-center gap-2">
                  <input
                    type="checkbox"
                    [(ngModel)]="formModel.ignoreTls"
                    id="ignoreTls"
                    class="rounded border-zinc-800 text-orange-500 focus:ring-0 cursor-pointer"
                  />
                  <label
                    for="ignoreTls"
                    class="text-xs text-zinc-300 font-bold cursor-pointer select-none"
                  >
                    {{ lang.t('monitor.modal.ignoreTlsLabel') }}
                  </label>
                </div>
                @if (formModel.ignoreTls) {
                  <p
                    class="mt-2 text-[11px] leading-relaxed text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 animate-fade-in"
                  >
                    {{ lang.t('monitor.modal.ignoreTlsHint') }}
                  </p>
                }
              </div>

              <div class="grid grid-cols-1 @3xl:grid-cols-2 gap-4">
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.keywordLabel') }}</label
                  >
                  <input
                    type="text"
                    [(ngModel)]="formModel.keyword"
                    [placeholder]="lang.t('monitor.modal.keywordPlaceholder')"
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                  />
                  @if (formModel.keyword.trim()) {
                    <div class="flex gap-4 mt-1.5 text-xs animate-fade-in">
                      <label class="flex items-center gap-1.5 cursor-pointer text-zinc-400">
                        <input
                          type="radio"
                          name="keywordMethod"
                          value="presence"
                          [(ngModel)]="formModel.keywordMethod"
                          class="text-orange-500 focus:ring-0"
                        />
                        {{ lang.t('monitor.modal.keywordPresence') }}
                      </label>
                      <label class="flex items-center gap-1.5 cursor-pointer text-zinc-400">
                        <input
                          type="radio"
                          name="keywordMethod"
                          value="absence"
                          [(ngModel)]="formModel.keywordMethod"
                          class="text-orange-500 focus:ring-0"
                        />
                        {{ lang.t('monitor.modal.keywordAbsence') }}
                      </label>
                    </div>
                  }
                </div>
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.userAgentLabel') }}</label
                  >
                  <input
                    type="text"
                    [(ngModel)]="formModel.userAgent"
                    [placeholder]="lang.t('monitor.modal.userAgentPlaceholder')"
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                  />
                </div>
              </div>
            </div>
          }

          @if (formModel.type === 'snmp') {
            <div class="space-y-4 animate-fade-in">
              <h4
                class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
              >
                {{ lang.t('monitor.modal.snmpSec') }}
              </h4>
              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.snmpVersion') }}</label
                  >
                  <select
                    [(ngModel)]="formModel.snmpVersion"
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                  >
                    <option value="v1">SNMP v1</option>
                    <option value="v2c">SNMP v2c</option>
                    <option value="v3">SNMP v3</option>
                  </select>
                </div>
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.snmpPort') }}</label
                  >
                  <input
                    type="number"
                    [(ngModel)]="formModel.snmpPort"
                    placeholder="161"
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                  />
                </div>
                <div class="col-span-2">
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.snmpOid') }}</label
                  >
                  <input
                    type="text"
                    [(ngModel)]="formModel.snmpOid"
                    placeholder="Ej. 1.3.6.1.2.1.1.5.0"
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white font-mono"
                  />
                </div>

                @if (formModel.snmpVersion !== 'v3') {
                  <div class="col-span-2 animate-fade-in">
                    <label
                      class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                      >{{ lang.t('monitor.modal.snmpCommunity') }}</label
                    >
                    <input
                      type="text"
                      [(ngModel)]="formModel.snmpCommunity"
                      placeholder="public"
                      class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                    />
                  </div>
                }

                <!-- Parámetros SNMP v3 -->
                @if (formModel.snmpVersion === 'v3') {
                  <div
                    class="col-span-2 grid grid-cols-2 gap-4 border border-zinc-800 p-4 rounded-xl bg-zinc-950/45 animate-fade-in"
                  >
                    <div class="col-span-2">
                      <label
                        class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                        >{{ lang.t('monitor.modal.snmpUser') }}</label
                      >
                      <input
                        type="text"
                        [(ngModel)]="formModel.snmpV3Username"
                        placeholder="Username"
                        class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-orange-500 text-white"
                      />
                    </div>
                    <div>
                      <label
                        class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                        >{{ lang.t('monitor.modal.snmpAuthProto') }}</label
                      >
                      <select
                        [(ngModel)]="formModel.snmpV3AuthProtocol"
                        class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-orange-500 text-white"
                      >
                        <option value="md5">MD5</option>
                        <option value="sha">SHA</option>
                      </select>
                    </div>
                    <div>
                      <label
                        class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                        >{{ lang.t('monitor.modal.snmpAuthKey') }}</label
                      >
                      <input
                        type="password"
                        [(ngModel)]="formModel.snmpV3AuthKey"
                        placeholder="••••••••"
                        class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-orange-500 text-white"
                      />
                    </div>
                    <div>
                      <label
                        class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                        >{{ lang.t('monitor.modal.snmpPrivProto') }}</label
                      >
                      <select
                        [(ngModel)]="formModel.snmpV3PrivProtocol"
                        class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-orange-500 text-white"
                      >
                        <option value="des">DES</option>
                        <option value="aes">AES</option>
                      </select>
                    </div>
                    <div>
                      <label
                        class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                        >{{ lang.t('monitor.modal.snmpPrivKey') }}</label
                      >
                      <input
                        type="password"
                        [(ngModel)]="formModel.snmpV3PrivKey"
                        placeholder="••••••••"
                        class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-orange-500 text-white"
                      />
                    </div>
                  </div>
                }
              </div>
            </div>
          }

          @if (formModel.type === 'port') {
            <div class="space-y-4 animate-fade-in">
              <h4
                class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
              >
                {{ lang.t('monitor.modal.portSec') }}
              </h4>
              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.portNum') }}</label
                  >
                  <input
                    type="number"
                    [(ngModel)]="formModel.port"
                    placeholder="Ej. 22, 3389, 445..."
                    required
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                  />
                </div>
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.portProtocol') }}</label
                  >
                  <select
                    [(ngModel)]="formModel.portProtocol"
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                  >
                    <option value="tcp">TCP</option>
                    <option value="udp">UDP</option>
                  </select>
                </div>
              </div>
              @if (formModel.portProtocol === 'udp') {
                <p
                  class="text-[11px] leading-relaxed text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 animate-fade-in"
                >
                  {{ lang.t('monitor.modal.portProtocolUdpHint') }}
                </p>
              }
            </div>
          }

          @if (formModel.type === 'dns') {
            <div class="space-y-4 animate-fade-in">
              <h4
                class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
              >
                {{ lang.t('monitor.modal.dnsSec') }}
              </h4>
              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.targetDns') }}</label
                  >
                  <input
                    type="text"
                    [(ngModel)]="formModel.target"
                    placeholder="Ej. example.com"
                    required
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                  />
                  <p class="text-[10px] text-zinc-600 mt-1">
                    {{ lang.t('monitor.modal.targetDnsHint') }}
                  </p>
                </div>
                <div>
                  <label
                    class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                    >{{ lang.t('monitor.modal.dnsRecord') }}</label
                  >
                  <select
                    [(ngModel)]="formModel.dnsRecordType"
                    class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                  >
                    <option value="A">A (IPv4)</option>
                    <option value="AAAA">AAAA (IPv6)</option>
                    <option value="CNAME">CNAME</option>
                    <option value="MX">MX</option>
                    <option value="TXT">TXT</option>
                  </select>
                </div>
              </div>
            </div>
          }

          <!-- Configuración del Checker -->
          <div class="space-y-4">
            <h4
              class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
            >
              {{ lang.t('monitor.modal.sec2') }}
            </h4>
            <div class="grid grid-cols-3 gap-4">
              <div>
                <label
                  class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                  >{{ lang.t('monitor.modal.interval') }}</label
                >
                <input
                  type="number"
                  [(ngModel)]="formModel.interval"
                  min="20"
                  required
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                />
              </div>
              <div>
                <label
                  class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                  >{{ lang.t('monitor.modal.retries') }}</label
                >
                <input
                  type="number"
                  [(ngModel)]="formModel.retries"
                  min="0"
                  required
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                />
              </div>
              <div>
                <label
                  class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                  >{{ lang.t('monitor.modal.retryInterval') }}</label
                >
                <input
                  type="number"
                  [(ngModel)]="formModel.retryInterval"
                  min="20"
                  required
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                />
              </div>
            </div>
          </div>

          <!-- Organización -->
          <div class="space-y-4">
            <h4
              class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
            >
              {{ lang.t('monitor.modal.sec3') }}
            </h4>
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label
                  class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                  >{{ lang.t('monitor.modal.group') }}</label
                >
                <input
                  type="text"
                  [(ngModel)]="formModel.group"
                  list="groups-datalist"
                  placeholder="Ej. Bases de Datos"
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                />
                <datalist id="groups-datalist">
                  @for (g of uniqueGroups(); track g) {
                    <option [value]="g"></option>
                  }
                </datalist>
              </div>
              <div>
                <label
                  class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                  >{{ lang.t('monitor.modal.tags') }}</label
                >
                <input
                  type="text"
                  [ngModel]="tagsString()"
                  (ngModelChange)="setTagsFromString($event)"
                  placeholder="Ej. aws, core, api"
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                />
              </div>
            </div>
          </div>

          <!-- Canales de Alerta -->
          <div class="space-y-4">
            <h4
              class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
            >
              {{ lang.t('monitor.modal.sec4') }}
            </h4>
            <div
              class="space-y-2 max-h-48 overflow-y-auto border border-zinc-800 p-3 rounded-xl bg-zinc-950/20"
            >
              @if (notificationChannels().length === 0) {
                <p class="text-xs text-zinc-500 font-semibold p-2">
                  {{ lang.t('monitor.modal.noChannels') }}
                </p>
              } @else {
                @for (ch of notificationChannels(); track ch.id) {
                  <div
                    class="flex items-center gap-3 p-1.5 hover:bg-zinc-900/60 rounded transition-colors"
                  >
                    <input
                      type="checkbox"
                      [checked]="formModel.notificationIds.includes(ch.id)"
                      (change)="toggleNotificationChannel(ch.id)"
                      [id]="'ch-' + ch.id"
                      class="rounded border-zinc-850 text-orange-500 focus:ring-0 cursor-pointer"
                    />
                    <label
                      [for]="'ch-' + ch.id"
                      class="text-xs text-zinc-300 font-bold cursor-pointer flex-1 flex items-center justify-between"
                    >
                      <span>{{ ch.name }}</span>
                      <span
                        class="text-[9px] uppercase tracking-widest text-zinc-500 bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 rounded"
                        >{{ ch.type }}</span
                      >
                    </label>
                  </div>
                }
              }
            </div>
          </div>

          <!-- Defacement / Integridad Visual y Estructural -->
          @if (formModel.type === 'http') {
            <div class="space-y-4">
              <h4
                class="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-1"
              >
                {{ lang.t('monitor.modal.sec5') }}
              </h4>
              <div class="space-y-4">
                <div
                  class="flex items-center gap-3 bg-zinc-950 p-3 rounded-lg border border-zinc-800"
                >
                  <input
                    type="checkbox"
                    [(ngModel)]="formModel.integrityEnabled"
                    id="integrityEnabled"
                    class="rounded border-zinc-800 text-orange-500 focus:ring-0"
                  />
                  <label
                    for="integrityEnabled"
                    class="text-xs text-zinc-300 font-semibold cursor-pointer"
                    >{{ lang.t('monitor.modal.integrityCheck') }}</label
                  >
                </div>

                @if (formModel.integrityEnabled) {
                  <div class="grid grid-cols-2 gap-4 animate-fade-in">
                    <div>
                      <label
                        class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                        >{{ lang.t('monitor.modal.integrityProfile') }}</label
                      >
                      <select
                        [(ngModel)]="formModel.integrityProfile"
                        class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                      >
                        <option value="static">Estático (Static)</option>
                        <option value="dynamic">Dinámico (Dynamic)</option>
                      </select>
                    </div>
                    <div>
                      <label
                        class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                        >{{ lang.t('monitor.modal.integrityThreshold') }}</label
                      >
                      <input
                        type="number"
                        [(ngModel)]="formModel.integrityThreshold"
                        step="0.01"
                        min="0"
                        max="1"
                        class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white"
                      />
                    </div>
                    <div class="col-span-2">
                      <label
                        class="block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
                        >{{ lang.t('monitor.modal.cssSelectors') }}</label
                      >
                      <input
                        type="text"
                        [ngModel]="ignoredSelectorsString()"
                        (ngModelChange)="setIgnoredSelectorsFromString($event)"
                        placeholder="Ej. #banner, .ads"
                        class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 text-white placeholder-zinc-700"
                      />
                    </div>
                  </div>
                }
              </div>
            </div>
          }
        </div>

        <!-- Footer (Acciones) -->
        <div
          class="p-6 border-t border-zinc-800 bg-zinc-950/80 flex items-center justify-end space-x-3"
        >
          <button
            (click)="cancelled.emit()"
            class="px-4 py-2.5 rounded-xl border border-zinc-850 hover:bg-zinc-900 font-semibold text-sm transition-all"
          >
            {{ lang.t('common.cancel') }}
          </button>
          <button
            (click)="onSave()"
            [disabled]="isSubmitting()"
            class="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:bg-orange-800 font-bold text-sm tracking-tight transition-all active:scale-95 shadow-lg shadow-orange-600/10"
          >
            {{ isSubmitting() ? lang.t('monitor.modal.saving') : lang.t('monitor.modal.saveBtn') }}
          </button>
        </div>
      </div>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      @keyframes slide-in {
        from {
          transform: translateX(100%);
        }
        to {
          transform: translateX(0);
        }
      }
      .animate-slide-in {
        animation: slide-in 0.25s ease-out;
      }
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
      .animate-fade-in {
        animation: fade-in 0.2s ease-out;
      }
    `,
  ],
})
export class MonitorFormComponent implements OnInit {
  private readonly monitorService = inject(MonitorService);
  private readonly notificationService = inject(NotificationService);
  private readonly debugService = inject(DebugService);
  public readonly lang = inject(LanguageService);

  /** `null` = modo creación; un monitor = modo edición. */
  readonly monitor = input<IMonitor | null>(null);

  /** URL pública de push del monitor que se está editando (solo existe una vez guardado). */
  pushUrl(): string | null {
    const token = this.monitor()?.pushToken;
    return token ? `${window.location.origin}/api/v1/push/${token}` : null;
  }

  copyPushUrl(url: string): void {
    void navigator.clipboard?.writeText(url);
  }

  readonly saved = output<IMonitor>();
  readonly cancelled = output<void>();

  readonly isEditing = computed(() => this.monitor() !== null);
  readonly isSubmitting = signal(false);
  readonly formError = signal<string | null>(null);

  readonly notificationChannels = this.notificationService.channels;
  readonly uniqueGroups = computed(() => {
    const list = this.monitorService
      .monitors()
      .map((m) => m.group)
      .filter((g) => g);
    return Array.from(new Set(list)) as string[];
  });

  formModel = this.getEmptyForm();

  // Modo debug. Se guarda aparte (POST /api/v1/debug/monitors/:id) después del monitor.
  readonly debugDurations = DEBUG_DURATION_OPTIONS;
  debugEnabled = false;
  debugDuration: DebugDuration = '36h';
  debugDeleteTraces = false;
  wasInDebug = false;
  /** Si se tocó la duración/estado (activar con el monitor ya en debug = extender). */
  private initialDebugDuration: DebugDuration = '36h';

  readonly debugActiveUntil = computed(() => {
    const m = this.monitor();
    if (!m?.debugMode) return null;
    return m.debugUntil
      ? `${this.lang.t('monitor.modal.debugUntil')} ${new Date(m.debugUntil).toLocaleString()}`
      : this.lang.t('monitor.modal.debugNoLimit');
  });

  ngOnInit(): void {
    const monitor = this.monitor();
    this.formModel = monitor ? this.buildFormFromMonitor(monitor) : this.getEmptyForm();
    this.wasInDebug = monitor?.debugMode === true;
    this.debugEnabled = this.wasInDebug;
    this.debugDuration = this.wasInDebug && !monitor?.debugUntil ? 'unlimited' : '36h';
    this.initialDebugDuration = this.debugDuration;
  }

  /** Aplica el cambio de modo debug (si lo hubo) y luego emite `saved`. */
  private finishSave(monitor: IMonitor): void {
    const changed =
      this.debugEnabled !== this.wasInDebug ||
      (this.debugEnabled && this.debugDuration !== this.initialDebugDuration);
    if (!changed || monitor.type === 'push') {
      this.isSubmitting.set(false);
      this.saved.emit(monitor);
      return;
    }
    this.debugService
      .setDebug(
        monitor.id,
        this.debugEnabled,
        this.debugEnabled ? this.debugDuration : undefined,
        this.debugDeleteTraces,
      )
      .subscribe({
        next: (state) => {
          this.isSubmitting.set(false);
          const updated = { ...monitor, debugMode: state.debugMode, debugUntil: state.debugUntil };
          this.monitorService.monitors.update((list) =>
            list.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)),
          );
          this.saved.emit(updated);
        },
        error: (err) => {
          this.isSubmitting.set(false);
          this.formError.set(
            extractApiErrorMessage(
              err,
              'El monitor se guardó, pero no se pudo cambiar el modo debug.',
            ),
          );
          this.saved.emit(monitor);
        },
      });
  }

  private getEmptyForm() {
    // Si existe exactamente un canal de notificación activo, se preselecciona por defecto
    // (con 2+ canales, onSave() exige una elección explícita en vez de adivinar cuál).
    const activeChannels = this.notificationChannels().filter((ch) => ch.isActive);
    const defaultNotificationIds = activeChannels.length === 1 ? [activeChannels[0].id] : [];

    return {
      name: '',
      type: 'http' as MonitorType,
      target: '',
      port: 80 as number | undefined,
      portProtocol: 'tcp' as 'tcp' | 'udp',
      interval: 60,
      retries: 0,
      retryInterval: 60,
      group: '',
      tags: [] as string[],
      keyword: '',
      keywordMethod: 'presence' as 'presence' | 'absence',
      dnsResolver: '',
      dnsRecordType: 'A' as 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT',

      // SNMP Fields
      snmpVersion: 'v2c' as 'v1' | 'v2c' | 'v3',
      snmpCommunity: 'public',
      snmpPort: 161,
      snmpOid: '1.3.6.1.2.1.1.5.0',
      snmpV3Username: '',
      snmpV3AuthProtocol: 'md5' as 'md5' | 'sha',
      snmpV3AuthKey: '',
      snmpV3PrivProtocol: 'des' as 'des' | 'aes',
      snmpV3PrivKey: '',

      ignoreTls: false,
      skipCveAnalysis: false,
      sameHostAsAzkin: false,
      userAgent: '',
      integrityEnabled: false,
      integrityProfile: 'static' as 'static' | 'dynamic',
      integrityThreshold: 0.1,
      integrityIgnoredCssSelectors: [] as string[],
      notificationIds: defaultNotificationIds,
    };
  }

  private buildFormFromMonitor(
    monitor: IMonitor,
  ): ReturnType<MonitorFormComponent['getEmptyForm']> {
    return {
      name: monitor.name,
      type: monitor.type,
      target: monitor.target || '',
      port: monitor.port,
      portProtocol: monitor.portProtocol || 'tcp',
      interval: monitor.interval,
      retries: monitor.retries || 0,
      retryInterval: 60,
      group: monitor.group || '',
      tags: monitor.tags || [],
      keyword: monitor.keyword || '',
      keywordMethod: monitor.keywordMethod || 'presence',
      dnsResolver: monitor.dnsResolver || '',
      dnsRecordType: monitor.dnsRecordType || 'A',

      // SNMP Fields mappings
      snmpVersion: monitor.snmpVersion || 'v2c',
      snmpCommunity: monitor.snmpCommunity || 'public',
      snmpPort: monitor.snmpPort || 161,
      snmpOid: monitor.snmpOid || '1.3.6.1.2.1.1.5.0',
      snmpV3Username: monitor.snmpV3Username || '',
      snmpV3AuthProtocol: monitor.snmpV3AuthProtocol || 'md5',
      snmpV3AuthKey: monitor.snmpV3AuthKey || '',
      snmpV3PrivProtocol: monitor.snmpV3PrivProtocol || 'des',
      snmpV3PrivKey: monitor.snmpV3PrivKey || '',

      ignoreTls: monitor.ignoreTls || false,
      skipCveAnalysis: monitor.skipCveAnalysis || false,
      sameHostAsAzkin: monitor.sameHostAsAzkin || false,
      userAgent: monitor.userAgent || '',
      integrityEnabled: monitor.integrityEnabled || false,
      integrityProfile: monitor.integrityProfile || 'static',
      integrityThreshold: monitor.integrityThreshold || 0.1,
      integrityIgnoredCssSelectors: monitor.integrityIgnoredCssSelectors || [],
      notificationIds: monitor.notificationIds || [],
    };
  }

  /**
   * Al elegir "Servidor DNS" precarga un dominio de prueba neutro (example.com — reservado por
   * IANA para esto, sin dependencia de ningún proveedor real) en Target si venía vacío, para que
   * solo haga falta completar Nombre + IP del servidor. No sirve para DNS internos que solo
   * resuelven nombres propios: en ese caso hay que reemplazarlo por un hostname interno (ver hint
   * del campo en la sección de configuración específica).
   */
  onTypeChange(type: MonitorType): void {
    if (type === 'dns' && !this.formModel.target.trim()) {
      this.formModel.target = 'example.com';
    }
    // La opción solo existe en HTTP y SNMP: al salir de ellos se apaga y no reaparece marcada.
    if (type !== 'http' && type !== 'snmp') {
      this.formModel.skipCveAnalysis = false;
    }
  }

  tagsString(): string {
    return this.formModel.tags.join(', ');
  }

  setTagsFromString(val: string): void {
    this.formModel.tags = val
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
  }

  ignoredSelectorsString(): string {
    return this.formModel.integrityIgnoredCssSelectors.join(', ');
  }

  setIgnoredSelectorsFromString(val: string): void {
    this.formModel.integrityIgnoredCssSelectors = val
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  toggleNotificationChannel(id: string): void {
    const ids = [...this.formModel.notificationIds];
    const idx = ids.indexOf(id);
    if (idx > -1) {
      ids.splice(idx, 1);
    } else {
      ids.push(id);
    }
    this.formModel.notificationIds = ids;
  }

  onSave(): void {
    if (!this.formModel.name.trim()) return;

    this.isSubmitting.set(true);
    this.formError.set(null);

    const type = this.formModel.type;
    let targetUrl = this.formModel.target?.trim();

    if (type !== 'push' && !targetUrl) {
      this.formError.set('Por favor, ingresa el destino/host.');
      this.isSubmitting.set(false);
      return;
    }

    // Validación inteligente de Target según el tipo
    if (type === 'http') {
      if (
        targetUrl &&
        !targetUrl.toLowerCase().startsWith('http://') &&
        !targetUrl.toLowerCase().startsWith('https://')
      ) {
        targetUrl = 'https://' + targetUrl;
        this.formModel.target = targetUrl;
      }
      const hasProto =
        targetUrl.toLowerCase().startsWith('http://') ||
        targetUrl.toLowerCase().startsWith('https://');
      if (!hasProto) {
        this.formError.set(
          'Para monitores HTTP/HTTPS, el destino debe iniciar con http:// o https://',
        );
        this.isSubmitting.set(false);
        return;
      }
    } else if (type === 'ping' || type === 'port' || type === 'dns' || type === 'snmp') {
      const hasProto =
        targetUrl.toLowerCase().includes('http://') || targetUrl.toLowerCase().includes('https://');
      const hasPath = targetUrl.includes('/');
      if (hasProto || hasPath) {
        this.formError.set(
          'Para este tipo de monitor (Ping/Puerto/DNS/SNMP), el destino debe ser un host o IP puro (sin http://, https:// ni rutas).',
        );
        this.isSubmitting.set(false);
        return;
      }
    }

    // El monitor DNS solo tiene sentido si apunta a un servidor específico — sin esto, la
    // consulta se resuelve contra el resolver del propio servidor de Azkin y no valida nada
    // del servidor DNS que se quería monitorear.
    if (type === 'dns' && !this.formModel.dnsResolver?.trim()) {
      this.formError.set(this.lang.t('monitor.modal.dnsResolverRequired'));
      this.isSubmitting.set(false);
      return;
    }

    // Con 2+ canales activos disponibles, exige una elección explícita en vez de guardar
    // silenciosamente sin ninguno seleccionado — evita monitores que nunca avisan porque
    // el canal se creó después del monitor y nadie volvió a revisarlo (con exactamente 1
    // canal activo, getEmptyForm() ya lo preseleccionó por defecto).
    const activeChannelCount = this.notificationChannels().filter((ch) => ch.isActive).length;
    if (activeChannelCount >= 2 && this.formModel.notificationIds.length === 0) {
      this.formError.set(this.lang.t('monitor.modal.noChannelSelected'));
      this.isSubmitting.set(false);
      return;
    }

    const payload: Partial<IMonitor> = {
      name: this.formModel.name,
      type: this.formModel.type,
      target: this.formModel.type !== 'push' ? targetUrl : undefined,
      port: this.formModel.type === 'port' ? this.formModel.port : undefined,
      interval: this.formModel.interval,
      retries: this.formModel.retries,
      // null (no undefined): al editar, quitar el grupo tiene que llegar al backend.
      group: this.formModel.group?.trim() || null,
      tags: this.formModel.tags,
      isActive: true,
      notificationIds: this.formModel.notificationIds,
      sameHostAsAzkin: ['http', 'ping', 'port'].includes(this.formModel.type)
        ? this.formModel.sameHostAsAzkin
        : undefined,
      // Explícito también en los demás tipos: un monitor HTTP/SNMP con el análisis omitido que
      // pasa a ping/port/dns/push no debe arrastrar el flag guardado.
      skipCveAnalysis:
        this.formModel.type === 'http' || this.formModel.type === 'snmp'
          ? this.formModel.skipCveAnalysis
          : false,
    };

    if (this.formModel.type === 'http') {
      Object.assign(payload, {
        keyword: this.formModel.keyword?.trim() || undefined,
        keywordMethod: this.formModel.keyword?.trim() ? this.formModel.keywordMethod : undefined,
        ignoreTls: this.formModel.ignoreTls,
        userAgent: this.formModel.userAgent?.trim() || undefined,
        integrityEnabled: this.formModel.integrityEnabled,
        integrityProfile: this.formModel.integrityEnabled
          ? this.formModel.integrityProfile
          : undefined,
        integrityThreshold: this.formModel.integrityEnabled
          ? this.formModel.integrityThreshold
          : undefined,
        integrityIgnoredCssSelectors: this.formModel.integrityEnabled
          ? this.formModel.integrityIgnoredCssSelectors
          : undefined,
      });
    } else if (this.formModel.type === 'port') {
      Object.assign(payload, {
        portProtocol: this.formModel.portProtocol,
      });
    } else if (this.formModel.type === 'dns') {
      Object.assign(payload, {
        dnsResolver: this.formModel.dnsResolver?.trim() || undefined,
        dnsRecordType: this.formModel.dnsRecordType,
      });
    } else if (this.formModel.type === 'snmp') {
      Object.assign(payload, {
        snmpVersion: this.formModel.snmpVersion,
        snmpCommunity:
          this.formModel.snmpVersion !== 'v3' ? this.formModel.snmpCommunity : undefined,
        snmpPort: this.formModel.snmpPort,
        snmpOid: this.formModel.snmpOid,
        snmpV3Username:
          this.formModel.snmpVersion === 'v3' ? this.formModel.snmpV3Username : undefined,
        snmpV3AuthProtocol:
          this.formModel.snmpVersion === 'v3' ? this.formModel.snmpV3AuthProtocol : undefined,
        snmpV3AuthKey:
          this.formModel.snmpVersion === 'v3' ? this.formModel.snmpV3AuthKey : undefined,
        snmpV3PrivProtocol:
          this.formModel.snmpVersion === 'v3' ? this.formModel.snmpV3PrivProtocol : undefined,
        snmpV3PrivKey:
          this.formModel.snmpVersion === 'v3' ? this.formModel.snmpV3PrivKey : undefined,
      });
    }

    const currentMonitor = this.monitor();
    if (this.isEditing() && currentMonitor) {
      this.monitorService.update(currentMonitor.id, payload).subscribe({
        next: (updated) => this.finishSave(updated),
        error: () => this.isSubmitting.set(false),
      });
    } else {
      this.monitorService.create(payload).subscribe({
        next: (created) => this.finishSave(created),
        error: () => this.isSubmitting.set(false),
      });
    }
  }
}
