// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

/**
 * Dos heartbeats del mismo monitor en el mismo milisegundo chocarían con la clave primaria
 * (serie, ts): el segundo se corre 1 ms, igual que hace el repositorio al guardar.
 */
export class TimestampShifter {
  private last = Number.NEGATIVE_INFINITY;
  shifted = 0;

  next(ts: number): number {
    const out = ts <= this.last ? this.last + 1 : ts;
    if (out !== ts) this.shifted++;
    this.last = out;
    return out;
  }
}
