// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

/**
 * Política de un contador de intentos: los primeros `freeAttempts` pasan sin espera; desde ahí,
 * cada intento deja la clave bloqueada `baseLockMs`, duplicándose hasta `maxLockMs`.
 */
export interface AttemptPolicy {
  freeAttempts: number;
  baseLockMs: number;
  maxLockMs: number;
  /** Tiempo sin intentos tras el cual el contador se olvida. */
  resetAfterMs: number;
}

export type AttemptDecision = { allowed: true } | { allowed: false; retryAfterMs: number };

export interface IAttemptThrottleRepository {
  /**
   * Cuenta un intento sobre `key` de forma atómica. Si la clave está bloqueada no lo cuenta y
   * devuelve cuánto falta. Al contarlo, si ya se pasaron los intentos libres, deja la clave
   * bloqueada desde ese momento (antes de saber si el intento salió bien), para que intentos
   * en paralelo no puedan colarse por la ventana.
   */
  consume(key: string, policy: AttemptPolicy, now: Date): Promise<AttemptDecision>;
  /** Olvida la clave (p. ej. tras un login correcto). */
  reset(key: string): Promise<void>;
}
