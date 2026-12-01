// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import crypto from "crypto";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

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
      if (credential) return `cred:${crypto.createHash("sha256").update(credential).digest("hex")}`;
      return `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
    },
    message: { error: { code: "RATE_LIMITED", message: "Demasiadas peticiones. Intenta de nuevo más tarde." } },
  });
}
