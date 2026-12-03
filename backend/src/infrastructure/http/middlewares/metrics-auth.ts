// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { NextFunction, Request, Response } from "express";
import { Env } from "../../config/env";
import { constantTimeEqual } from "../../../application/services/hashing";

/**
 * Middleware de autenticación para `/metrics`.
 * Sin credenciales por defecto hardcodeadas: si no hay `AZKIN_PROMETHEUS_API_KEY` ni
 * `AZKIN_PROMETHEUS_USER`+`PASS` configurados, el endpoint queda inaccesible (401 siempre).
 * La API Key solo se acepta por header (nunca por query string, para no quedar en logs de acceso).
 */
export function makeMetricsAuth(env: Env) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const apiKeyHeader = req.headers["x-api-key"];
    const providedKey = Array.isArray(apiKeyHeader) ? apiKeyHeader[0] : apiKeyHeader;

    let authorized = false;

    if (env.prometheusApiKey) {
      if (providedKey && constantTimeEqual(providedKey, env.prometheusApiKey)) {
        authorized = true;
      }
    } else if (env.prometheusUser && env.prometheusPass) {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Basic ")) {
        const decoded = Buffer.from(authHeader.slice("Basic ".length), "base64").toString("utf-8");
        const separatorIdx = decoded.indexOf(":");
        const user = separatorIdx >= 0 ? decoded.slice(0, separatorIdx) : decoded;
        const pass = separatorIdx >= 0 ? decoded.slice(separatorIdx + 1) : "";
        if (constantTimeEqual(user, env.prometheusUser) && constantTimeEqual(pass, env.prometheusPass)) {
          authorized = true;
        }
      }
    }
    // Si no hay ninguna credencial configurada en env, `authorized` permanece false: el
    // endpoint no es accesible con ningún valor conocido de antemano en el código fuente.

    if (!authorized) {
      res.setHeader("WWW-Authenticate", 'Basic realm="Azkin Metrics"');
      res.status(401).send("Unauthorized");
      return;
    }

    next();
  };
}
