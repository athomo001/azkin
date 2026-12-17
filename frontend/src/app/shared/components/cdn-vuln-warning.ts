// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { LanguageService } from '../../core/services/language.service';

/**
 * Aviso unificado de cobertura CVE ante sitios detrás de CDN, WAF o proxy inverso.
 * Se reutiliza en Dashboard, Quick Stats, los tabs de Seguridad y Ajustes CVE.
 */
@Component({
  selector: 'app-cdn-vuln-warning',
  standalone: true,
  imports: [CommonModule, RouterModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (wafBlocked()) {
      <div
        class="rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-100 space-y-2"
        [class]="compact() ? 'px-3 py-2.5 text-[11px]' : 'p-4 text-xs'"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <strong class="font-bold text-rose-300">
            @if (isEn()) {
              {{ displayProvider() || 'WAF / CDN' }} detected — blocked software detection
            } @else {
              {{ displayProvider() || 'WAF / CDN' }} detectado — bloqueó la lectura del sitio
            }
          </strong>
          <span
            class="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-[10px] font-mono uppercase text-rose-200"
          >
            {{ displayProvider() || 'WAF Challenge' }}
          </span>
        </div>

        <p class="text-[11px] text-zinc-300 leading-relaxed">
          @if (isEn()) {
            The WAF intercepted Azkin's scan before reaching the real server, so
            <strong class="text-white">software versions and CVEs cannot be read automatically</strong>.
          } @else {
            El WAF interceptó la petición de Azkin antes de llegar al servidor real, por eso
            <strong class="text-white">no se pueden ver las versiones de software ni sus vulnerabilidades (CVE)</strong>.
          }
        </p>

        @if (!compact()) {
          @if (isCloudflare()) {
            <ul class="list-disc pl-5 text-[11px] text-zinc-300 space-y-1">
              <li>
                <strong class="text-white">Por IP de Azkin:</strong> en Cloudflare Dashboard →
                <span class="font-mono text-zinc-200">Security → WAF → Custom rules</span>, crea una
                regla donde <span class="font-mono text-zinc-200">IP Source Address</span> sea la IP
                pública de tu servidor Azkin y acción <strong class="text-white">Skip</strong>
                (omitir retos / Bot Fight Mode / Managed Rules).
              </li>
              <li>
                <strong class="text-white">O por cabecera secreta:</strong> configura en Cloudflare WAF
                una regla <span class="font-mono text-zinc-200">Skip</span> si llega una cabecera
                privada (ej. <span class="font-mono text-zinc-200">X-Azkin-Check</span>) y agrégala en
                <strong class="text-white">Cabeceras HTTP</strong> al editar este monitor en Azkin.
              </li>
              <li>
                <strong class="text-white">Alternativa sin tocar el WAF:</strong> usa
                <span class="font-semibold text-white">Heredar de otro sitio</span> (si tienes un
                monitor directo al servidor interno) o agrega el software con
                <span class="font-semibold text-white">+ Alta manual</span>.
              </li>
            </ul>
          } @else {
            <ul class="list-disc pl-5 text-[11px] text-zinc-300 space-y-1">
              <li>
                <strong class="text-white">Permitir a Azkin en el WAF:</strong> agrega la IP pública de
                Azkin a la lista blanca del WAF o configura una cabecera privada en
                <strong class="text-white">Cabeceras HTTP</strong> al editar el monitor.
              </li>
              <li>
                <strong class="text-white">Alternativa directa:</strong> usa
                <span class="font-semibold text-white">Heredar de otro sitio</span> apuntando a un
                monitor directo al servidor interno o registra el stack con
                <span class="font-semibold text-white">+ Alta manual</span>.
              </li>
            </ul>
          }
        } @else if (actionLink()) {
          <a
            routerLink="/security"
            [queryParams]="securityQueryParams()"
            class="inline-block text-[11px] font-bold text-orange-400 hover:text-orange-300 underline-offset-2 hover:underline"
          >
            {{ isEn() ? 'Configure manual inventory or inherit in Security →' : 'Configurar alta manual o heredar en Seguridad →' }}
          </a>
        }
      </div>
    } @else if (displayProvider()) {
      <div
        class="rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-100 space-y-1.5"
        [class]="compact() ? 'px-3 py-2.5 text-[11px]' : 'p-4 text-xs'"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <strong class="font-bold text-amber-300">
            @if (isEn()) {
              CDN / Proxy detected ({{ displayProvider() }}) — versions & CVEs may be hidden
            } @else {
              Sitio detrás de {{ displayProvider() }} — las versiones y CVEs pueden no mostrarse
            }
          </strong>
          <span
            class="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-mono uppercase text-amber-200"
          >
            WAF / CDN / Proxy: {{ displayProvider() }}
          </span>
        </div>
        <p class="text-[11px] text-zinc-300 leading-relaxed">
          @if (isEn()) {
            When traffic passes through a CDN or reverse proxy, origin headers and software versions are often
            replaced or stripped. Without a detected version, Azkin cannot match CVEs automatically.
            Use <strong class="text-white">Inherit from another site</strong> (internal origin monitor) or
            <strong class="text-white">+ Manual entry</strong> for accurate CVE coverage.
          } @else {
            Cuando un sitio pasa por un CDN, WAF o proxy inverso, el intermediario suele reemplazar o
            ocultar cabeceras y versiones del servidor real. Si no se detecta la versión,
            <strong class="text-white">sus vulnerabilidades (CVE) no aparecerán automáticamente</strong>.
            Si faltan versiones, apunta un monitor a la URL interna y usa
            <strong class="text-white">Heredar de otro sitio</strong> o
            <strong class="text-white">+ Alta manual</strong>.
          }
        </p>
        @if (actionLink()) {
          <a
            routerLink="/security"
            [queryParams]="securityQueryParams()"
            class="inline-block text-[11px] font-bold text-orange-400 hover:text-orange-300 underline-offset-2 hover:underline"
          >
            {{ isEn() ? 'Review software & inherit in Security →' : 'Revisar software o heredar en Seguridad →' }}
          </a>
        }
      </div>
    } @else {
      <div
        class="rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-100 space-y-1"
        [class]="compact() ? 'px-3 py-2.5 text-[11px]' : 'px-4 py-3 text-xs'"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-black uppercase text-amber-300"
            >
              CDN / Proxy
            </span>
            <strong class="font-bold text-amber-300">
              @if (isEn()) {
                Notice: sites behind a CDN/WAF may hide versions and show 0 CVEs
              } @else {
                Advertencia: sitios detrás de CDN o proxy pueden ocultar versiones y no mostrar CVEs
              }
            </strong>
          </div>
          @if (edgeSitesCount() > 0) {
            <span
              class="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold text-amber-200"
            >
              {{ edgeSitesCount() }} {{ isEn() ? 'site(s) behind CDN/WAF' : 'sitio(s) tras CDN/WAF' }}
              @if (providersSummary()) {
                ({{ providersSummary() }})
              }
            </span>
          }
        </div>
        <p class="text-[11px] text-zinc-300 leading-relaxed">
          @if (isEn()) {
            If a website routes through a CDN, WAF, or reverse proxy (such as Cloudflare, Akamai, CloudFront,
            Fastly, Sucuri, Vercel, etc.), it often hides or strips server headers and software versions.
            Without an exposed version, vulnerabilities (CVEs) will not appear until you register them via
            <strong class="text-white">Inherit from another site</strong> (internal monitor) or
            <strong class="text-white">+ Manual entry</strong>.
          } @else {
            Si una web pasa por un CDN, WAF o proxy inverso (Cloudflare, Akamai, CloudFront, Fastly,
            Sucuri, Vercel, etc.), a veces oculta las versiones de software o bloquea la inspección:
            <strong class="text-white">sin versión detectada no se muestran sus vulnerabilidades (CVE)</strong>.
            Para cubrir esos sitios, usa un monitor directo interno con
            <strong class="text-white">Heredar de otro sitio</strong> o agrégalos con
            <strong class="text-white">+ Alta manual</strong>.
          }
        </p>
        @if (actionLink()) {
          <a
            routerLink="/security"
            [queryParams]="securityQueryParams()"
            class="inline-block text-[11px] font-bold text-orange-400 hover:text-orange-300 underline-offset-2 hover:underline"
          >
            {{ isEn() ? 'Open Security (CVE) →' : 'Revisar cobertura en Seguridad (CVE) →' }}
          </a>
        }
      </div>
    }
  `,
})
export class CdnVulnWarningComponent {
  private readonly lang = inject(LanguageService);

  /** Proveedor específico del sitio (p. ej. `Akamai`, `Cloudflare (WAF)`, `Vercel`). */
  readonly provider = input<string | null | undefined>(null);
  /** Si el WAF bloqueó activamente la detección con HTTP 403/429/503 o reto anti-bot. */
  readonly wafBlocked = input<boolean>(false);
  /** Cantidad global de sitios CVE-activos detrás de CDN/WAF (para vistas agregadas). */
  readonly edgeSitesCount = input<number>(0);
  /** Lista de proveedores CDN/WAF detectados en vistas agregadas. */
  readonly edgeProviders = input<string[]>([]);
  /** Versión compacta para tarjetas dentro del Dashboard / Quick Stats. */
  readonly compact = input<boolean>(false);
  /** Muestra un enlace hacia /security (útil fuera del módulo de Seguridad). */
  readonly actionLink = input<boolean>(false);
  /** Si se pasa, enlaza directo a /security?tab=site&monitorId=... */
  readonly monitorId = input<string | null>(null);

  readonly isEn = computed(() =>
    typeof this.lang?.currentLang === 'function' ? this.lang.currentLang() === 'en' : false,
  );

  readonly displayProvider = computed(() => {
    const raw = (this.provider() ?? '').trim();
    if (!raw) return null;
    if (raw.toLowerCase() === 'cloudflare') return 'Cloudflare';
    if (raw.toLowerCase() === 'vercel') return 'Vercel';
    return raw;
  });

  readonly isCloudflare = computed(() =>
    /cloudflare/i.test(this.displayProvider() ?? ''),
  );

  readonly providersSummary = computed(() => {
    const list = this.edgeProviders();
    if (!list || list.length === 0) return '';
    if (list.length <= 4) return list.join(', ');
    return `${list.slice(0, 4).join(', ')} +${list.length - 4}`;
  });

  readonly securityQueryParams = computed(() => {
    const id = this.monitorId();
    return id ? { tab: 'site', monitorId: id } : null;
  });
}
