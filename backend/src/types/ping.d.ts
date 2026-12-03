// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
declare module "ping" {
  export interface PingResponse {
    host: string;
    alive: boolean;
    time: number | "unknown";
    output: string;
  }

  export interface PingConfig {
    timeout?: number; // segundos
    extra?: string[];
    min_reply?: number;
  }

  export const promise: {
    probe(host: string, config?: PingConfig): Promise<PingResponse>;
  };
}
