// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitor } from "../../../domain/entities/monitor";
import { DetectedComponent } from "../../../domain/entities/monitor-component";

/** Lo que dejó una corrida de detección sobre un monitor (spec 11 §3). */
export interface ComponentFingerprintResult {
  /** Componentes detectados, ya con el CPE resuelto cuando se pudo (§3.4). */
  components: DetectedComponent[];
  /** Distro de contexto (§4.3), ej. `Ubuntu`. */
  osContext: string | null;
  /** Peticiones hechas (página + recursos, o la lectura SNMP). */
  requestsMade: number;
  /** Plataforma o CDN delante del sitio (ej. `cloudflare`, `vercel`). */
  platform?: string | null;
}

/** Error de una corrida que igual hizo peticiones (para el panel). */
export interface FingerprintFailure {
  message: string;
  requestsMade: number;
  platform?: string | null;
}

/** Detección de versiones de un monitor `http` o `snmp`. */
export interface IComponentFingerprinter {
  fingerprint(monitor: IMonitor, options: { maxAssets: number }): Promise<ComponentFingerprintResult>;
  /** Mensaje y peticiones hechas de un error lanzado por `fingerprint`. */
  describeFailure(err: unknown): FingerprintFailure;
}
