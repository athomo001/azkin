// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { CpeLookupKind } from "../../../domain/entities/monitor-component";

/** Un producto del diccionario CPE de NVD (sin versión). */
export interface CpeProduct {
  part: "a" | "o" | "h";
  vendor: string;
  product: string;
  /** Título en inglés de NVD, ej. "Contact Form 7 for WordPress". */
  title: string;
}

/** Búsquedas en el diccionario CPE de NVD (spec 11 §3.4 y §7). */
export interface ICpeDictionary {
  /** Búsqueda libre para la UI (`GET /vulnerabilities/cpe-search`). */
  search(query: string): Promise<CpeProduct[]>;
  /**
   * Vendor y producto de un plugin o tema de WordPress por su slug. `null` si NVD no tiene uno
   * solo que coincida: el componente queda como sugerencia para que elija el Admin.
   */
  resolveWordPress(slug: string, kind: CpeLookupKind): Promise<CpeProduct | null>;
}

/**
 * Caché de las consultas al diccionario (tabla `cpe_lookup_cache`, spec 10 §11.2). Guarda también
 * los resultados vacíos, para no repetir búsquedas que no encontraron nada.
 */
export interface ICpeLookupCache {
  get(key: string, now: Date): Promise<CpeProduct[] | undefined>;
  set(key: string, products: CpeProduct[], expiresAt: Date): Promise<void>;
}
