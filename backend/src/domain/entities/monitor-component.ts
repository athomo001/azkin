// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

/**
 * Inventario de software de un monitor (spec 11 §4 y §6). Estos tipos los comparten la detección
 * (que todavía no persiste nada) y los repositorios de la fase F1.
 */

/** `library`: JS/CSS. `plugin`/`theme`: de un CMS. */
export const COMPONENT_KINDS = ["application", "os", "runtime", "library", "plugin", "theme"] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];

/** §4.2: `exact` = versión completa, `partial` = solo mayor/menor, `none` = sin versión. */
export type VersionConfidence = "exact" | "partial" | "none";

/** §4.1. */
export type ComponentStatus = "auto" | "suggested" | "confirmed" | "ignored" | "gone";

/** Fuente que dio la versión (§3.1). */
export const COMPONENT_SOURCES = [
  "http_header",
  "html_meta",
  "html_attr",
  "html_comment",
  "asset_url",
  "asset_banner",
  "cdn_path",
  "cookie",
  "snmp_sysdescr",
  "manual",
  "inherited",
] as const;
export type ComponentSource = (typeof COMPONENT_SOURCES)[number];

/** Una fuente que vio el componente. `text` se corta en `EVIDENCE_TEXT_MAX` caracteres. */
export interface ComponentEvidence {
  source: ComponentSource;
  text: string;
  url?: string;
}

export const EVIDENCE_TEXT_MAX = 200;

/** Cómo buscar el CPE cuando el catálogo no trae el vendor (§3.4, punto 2). */
export type CpeLookupKind = "wordpress_plugin" | "wordpress_theme";

/** Lo que devuelve una corrida de detección por cada componente, antes de guardarse. */
export interface DetectedComponent {
  ruleId: string;
  kind: ComponentKind;
  /** Nombre para mostrar (`nginx`, `jQuery`). */
  name: string;
  /** Vendor de NVD; `null` si el catálogo no lo sabe y hay que buscarlo o elegirlo a mano. */
  vendor: string | null;
  product: string;
  version: string | null;
  versionConfidence: VersionConfidence;
  /** CPE 2.3 completo, o `null` sin vendor. */
  cpe: string | null;
  source: ComponentSource;
  evidence: ComponentEvidence[];
  /** Distro de contexto (§4.3), ej. `Ubuntu`. */
  osContext: string | null;
  /** Solo `kind = os`. `false` para distros Linux y kernels (§4.3). */
  matchOs: boolean;
  /** Si el vendor se busca en el diccionario CPE de NVD (§3.4). */
  cpeLookup: CpeLookupKind | null;
}

/**
 * Estado con el que entra un componente detectado (§4.1, D3): `auto` solo con versión exacta y
 * CPE conocido; lo demás es una sugerencia para el Admin.
 */
export function initialComponentStatus(component: Pick<DetectedComponent, "versionConfidence" | "cpe">): ComponentStatus {
  return component.versionConfidence === "exact" && component.cpe !== null ? "auto" : "suggested";
}
