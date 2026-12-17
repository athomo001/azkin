// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

type EdgeIconKind =
  | 'cloudflare'
  | 'vercel'
  | 'aws'
  | 'akamai'
  | 'fastly'
  | 'digitalocean'
  | 'azure'
  | 'imperva'
  | 'sucuri'
  | 'gcp'
  | 'netlify'
  | 'bunny'
  | 'generic'
  | 'none';

/**
 * Icono vectorial del proveedor WAF / CDN / Proxy detectado en cabeceras HTTP.
 * Incluye los logotipos principales sin dependencias externas y un escudo genérico para el resto.
 */
@Component({
  selector: 'app-edge-provider-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      [class]="
        size() === 'sm'
          ? 'inline-flex items-center justify-center w-4 h-4 [&>svg]:w-4 [&>svg]:h-4 shrink-0'
          : 'inline-flex items-center justify-center shrink-0'
      "
    >
      @switch (kind()) {
      @case ('cloudflare') {
        <!-- Nube naranja característica de Cloudflare -->
        <svg viewBox="0 0 24 24" class="w-8 h-8 shrink-0" aria-hidden="true">
          <path
            fill="#F38020"
            d="M16.9 16.9H6.2a3.3 3.3 0 0 1-.4-6.58 4.9 4.9 0 0 1 9.52-1.2 3.6 3.6 0 0 1 1.58-.36 3.55 3.55 0 0 1 3.53 3.24 2.45 2.45 0 0 1-.53 4.86Z"
          />
          <path
            fill="#FAAE40"
            d="M18.9 12.1a3.2 3.2 0 0 0-2-.7c-.55 0-1.08.14-1.54.38l-.33.17.16.34c.23.48.35 1 .35 1.55 0 .7-.2 1.38-.58 1.96l-.2.3h4.24a2.45 2.45 0 0 0-.1-4Z"
          />
        </svg>
      }
      @case ('vercel') {
        <!-- Triángulo clásico de Vercel -->
        <svg viewBox="0 0 24 24" class="w-7 h-7 shrink-0 text-white" aria-hidden="true">
          <polygon points="12,3 22,20 2,20" fill="currentColor" />
        </svg>
      }
      @case ('aws') {
        <!-- Nube con la sonrisa naranja de AWS / CloudFront -->
        <svg viewBox="0 0 24 24" class="w-8 h-8 shrink-0" aria-hidden="true">
          <path
            fill="none"
            stroke="#E4E4E7"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M6.5 14.5h10.8a3.2 3.2 0 0 0 .4-6.38 4.7 4.7 0 0 0-9.15-1.1 3.5 3.5 0 0 0-2.05 7.48Z"
          />
          <path
            fill="none"
            stroke="#FF9900"
            stroke-width="1.8"
            stroke-linecap="round"
            d="M5 17.5c4.2 2.4 9.6 2.4 13.8.1M17.2 16.4l1.9.8-.7 2"
          />
        </svg>
      }
      @case ('akamai') {
        <!-- Olas azules de Akamai -->
        <svg viewBox="0 0 24 24" class="w-8 h-8 shrink-0" aria-hidden="true">
          <path
            fill="#009BDE"
            d="M12.2 4C7.3 4 3.4 7.7 3.4 12.3c0 3.7 2.5 6.8 6 7.7-.9-.9-1.5-2.2-1.5-3.7 0-3.2 2.8-5.8 6.4-5.8 1.5 0 2.9.4 4.1 1.2C17.6 7.3 15.2 4 12.2 4Z"
          />
          <path
            fill="#009BDE"
            opacity="0.7"
            d="M13.5 12.6c-2.3 0-4.1 1.6-4.1 3.6 0 1.4.9 2.7 2.2 3.3.5.2 1.1.3 1.7.3 3.7 0 6.7-2.6 6.7-5.8 0-.4-.1-.8-.2-1.2-1.4-.2-3.8-.2-6.3-.2Z"
          />
        </svg>
      }
      @case ('fastly') {
        <!-- Rayo rojo de Fastly -->
        <svg viewBox="0 0 24 24" class="w-7 h-7 shrink-0" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="4" fill="#FF282D" fill-opacity="0.16" stroke="#FF282D" stroke-width="1.5" />
          <path fill="#FF282D" d="M13 6.5 7.8 13h3.7l-.6 4.5 5.3-6.5h-3.8L13 6.5Z" />
        </svg>
      }
      @case ('digitalocean') {
        <!-- Círculo abierto con píxeles azules de DigitalOcean -->
        <svg viewBox="0 0 24 24" class="w-7 h-7 shrink-0" aria-hidden="true">
          <path
            fill="#0080FF"
            d="M12 20v-3.2a4.8 4.8 0 1 0-4.8-4.8H4a8 8 0 1 1 8 8Z"
          />
          <rect x="8.8" y="13.6" width="3.2" height="3.2" fill="#0080FF" />
          <rect x="6.4" y="16.8" width="2.4" height="2.4" fill="#0080FF" />
          <rect x="4.6" y="15" width="1.8" height="1.8" fill="#0080FF" />
        </svg>
      }
      @case ('azure') {
        <!-- Cinta geométrica azul de Microsoft Azure -->
        <svg viewBox="0 0 24 24" class="w-7 h-7 shrink-0" aria-hidden="true">
          <path fill="#0078D4" d="M10.4 4 4.2 18.5h4.3l1.9-4.7 4.9 4.7H20L13.3 4h-2.9Z" />
        </svg>
      }
      @case ('imperva') {
        <!-- Escudo azul cian de Imperva -->
        <svg viewBox="0 0 24 24" class="w-7 h-7 shrink-0" aria-hidden="true">
          <path fill="#00A9E0" fill-opacity="0.18" stroke="#00A9E0" stroke-width="1.6" d="M12 3 4.5 6.3v5.4c0 4.6 3.2 8.7 7.5 9.8 4.3-1.1 7.5-5.2 7.5-9.8V6.3L12 3Z" />
          <circle cx="12" cy="11.5" r="2.6" fill="#00A9E0" />
        </svg>
      }
      @case ('sucuri') {
        <!-- Escudo verde de Sucuri -->
        <svg viewBox="0 0 24 24" class="w-7 h-7 shrink-0" aria-hidden="true">
          <path fill="#54B948" fill-opacity="0.18" stroke="#54B948" stroke-width="1.6" d="M12 3 4.5 6.3v5.4c0 4.6 3.2 8.7 7.5 9.8 4.3-1.1 7.5-5.2 7.5-9.8V6.3L12 3Z" />
          <path fill="none" stroke="#54B948" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="m9 12 2 2 4-4" />
        </svg>
      }
      @case ('gcp') {
        <!-- Nube azul de Google Cloud -->
        <svg viewBox="0 0 24 24" class="w-8 h-8 shrink-0" aria-hidden="true">
          <path
            fill="none"
            stroke="#4285F4"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M16.8 17.5H7.2a4.2 4.2 0 0 1-.6-8.36A5.4 5.4 0 0 1 17 8.4a4.2 4.2 0 0 1-.2 9.1Z"
          />
        </svg>
      }
      @case ('netlify') {
        <!-- Rombo turquesa de Netlify -->
        <svg viewBox="0 0 24 24" class="w-7 h-7 shrink-0" aria-hidden="true">
          <polygon points="12,3 21,12 12,21 3,12" fill="#00C7B7" fill-opacity="0.2" stroke="#00C7B7" stroke-width="1.6" />
          <path stroke="#00C7B7" stroke-width="1.5" d="M8.5 12h7M12 8.5v7" />
        </svg>
      }
      @case ('bunny') {
        <!-- Emblema naranja de BunnyCDN -->
        <svg viewBox="0 0 24 24" class="w-7 h-7 shrink-0" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" fill="#FF6F00" fill-opacity="0.18" stroke="#FF6F00" stroke-width="1.6" />
          <path fill="#FF6F00" d="M9.5 7.5 12 11l2.5-3.5 1.5 1-2.5 4.2a3.3 3.3 0 1 1-3 0L8 8.5l1.5-1Z" />
        </svg>
      }
      @case ('generic') {
        <!-- Escudo genérico para WAF / CDN menores o sin icono propio -->
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          class="w-7 h-7 text-amber-400 shrink-0"
          aria-hidden="true"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M12 3.2 4.8 6.4v5.1c0 4.5 3.1 8.6 7.2 9.7 4.1-1.1 7.2-5.2 7.2-9.7V6.4L12 3.2Z"
          />
          <path stroke-linecap="round" stroke-linejoin="round" d="M8.5 12h7M12 8.5c1.7 1.9 1.7 5.1 0 7M12 8.5c-1.7 1.9-1.7 5.1 0 7" />
        </svg>
      }
      @default {
        <!-- Directo (sin proxy) -->
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          class="w-7 h-7 text-zinc-600 shrink-0"
          aria-hidden="true"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M5.25 14.25h13.5m-13.5 0a3 3 0 0 1-3-3m3 3a3 3 0 1 0 0 6h13.5a3 3 0 1 0 0-6m-16.5-3a3 3 0 0 1 3-3h13.5a3 3 0 0 1 3 3m-19.5 0a4.5 4.5 0 0 1 .9-2.7L5.737 5.1a3.375 3.375 0 0 1 2.7-1.35h7.126c1.062 0 2.062.5 2.7 1.35l2.587 3.45a4.5 4.5 0 0 1 .9 2.7m0 0a3 3 0 0 1-3 3m0 3h.008v.008h-.008v-.008Zm0-6h.008v.008h-.008v-.008Zm-3 6h.008v.008h-.008v-.008Zm0-6h.008v.008h-.008v-.008Z"
          />
        </svg>
      }
    }
    </span>
  `,
})
export class EdgeProviderIconComponent {
  readonly provider = input<string | null | undefined>(null);
  readonly size = input<'md' | 'sm'>('md');

  readonly kind = computed<EdgeIconKind>(() => {
    const p = (this.provider() ?? '').toLowerCase();
    if (!p) return 'none';
    if (p.includes('cloudflare')) return 'cloudflare';
    if (p.includes('vercel')) return 'vercel';
    if (p.includes('cloudfront') || p.includes('aws')) return 'aws';
    if (p.includes('akamai')) return 'akamai';
    if (p.includes('fastly')) return 'fastly';
    if (p.includes('digitalocean')) return 'digitalocean';
    if (p.includes('azure')) return 'azure';
    if (p.includes('imperva') || p.includes('incapsula')) return 'imperva';
    if (p.includes('sucuri')) return 'sucuri';
    if (p.includes('google')) return 'gcp';
    if (p.includes('netlify')) return 'netlify';
    if (p.includes('bunny')) return 'bunny';
    return 'generic';
  });
}
