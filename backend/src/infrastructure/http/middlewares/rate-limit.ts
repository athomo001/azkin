// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { sha256Hex } from "../../../application/services/hashing";

/**
 * Limitador de fuerza bruta para los endpoints de autenticación.
 * En memoria (single-instance); si el despliegue escala a múltiples réplicas del backend,
 * migrar a un store compartido (ej. Redis) para que el límite sea efectivo entre instancias.
 */
export function makeAuthRateLimiter(maxAttempts: number, windowMinutes: number) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: maxAttempts,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Demasiados intentos. Intenta de nuevo más tarde." } },
  });
}

/**
 * QA-023: límite por credencial para la API pública (X-API-Key) y los endpoints entre pares de
 * federación (X-Federation-Secret). La clave del contador es un hash de la credencial — así una
 * integración abusiva no agota el cupo de las demás — y, si no viene credencial, la IP.
 * Va ANTES de la autenticación, así también frena el tanteo de keys inválidas.
 */
export function makeCredentialRateLimiter(headerName: string, maxRequests: number, windowMinutes: number) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const raw = req.headers[headerName.toLowerCase()];
      const credential = Array.isArray(raw) ? raw[0] : raw;
      if (credential) return `cred:${sha256Hex(credential)}`;
      return `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
    },
    message: { error: { code: "RATE_LIMITED", message: "Demasiadas peticiones. Intenta de nuevo más tarde." } },
  });
}

/**
 * QA-020: el endpoint push es público. Dos límites: por IP (frena el tanteo de tokens desde un
 * mismo origen) y por token (un monitor mal configurado que llama en bucle no satura el backend).
 * Un monitor push legítimo late como mucho una vez cada pocos segundos.
 */
export function makePushRateLimiters() {
  const message = { error: { code: "RATE_LIMITED", message: "Demasiadas peticiones. Intenta de nuevo más tarde." } };
  const perIp = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message,
  });
  const perToken = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `push:${sha256Hex(String(req.params.pushToken ?? ""))}`,
    message,
  });
  return [perIp, perToken];
}

/**
 * Límite por usuario autenticado (va DESPUÉS de authGuard, que puebla `req.userId`). Sin usuario
 * cae a la IP. Usado por las herramientas de diagnóstico (QA-024).
 */
export function makeUserRateLimiter(maxRequests: number, windowMinutes: number) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req.userId ? `user:${req.userId}` : `ip:${ipKeyGenerator(req.ip ?? "unknown")}`),
    message: { error: { code: "RATE_LIMITED", message: "Demasiadas consultas. Intenta de nuevo en un minuto." } },
  });
}
