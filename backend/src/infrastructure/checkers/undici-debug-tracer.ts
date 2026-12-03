// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { AsyncLocalStorage } from "async_hooks";
import diagnosticsChannel from "diagnostics_channel";
import type tls from "tls";
import type net from "net";
import { RawDebugLogger } from "../../application/services/raw-debug-log";
import { stripUrlCredentials } from "../../application/services/monitor-secrets";

const rawLogStorage = new AsyncLocalStorage<RawDebugLogger>();
const requestLoggers = new WeakMap<object, RawDebugLogger>();
let subscribed = false;

function formatCertDn(dn: unknown): string {
  if (!dn || typeof dn !== "object") return "?";
  const parts = Object.entries(dn as Record<string, unknown>).map(
    ([k, v]) => `${k}=${Array.isArray(v) ? v.join("+") : String(v)}`,
  );
  return parts.length ? parts.join(", ") : "?";
}

function parseRawHeaderLines(rawHeaders: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof rawHeaders === "string") {
    const lines = rawHeaders.split("\r\n");
    for (const line of lines) {
      const idx = line.indexOf(":");
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        out[key] = out[key] ? `${out[key]}, ${val}` : val;
      }
    }
    return out;
  }
  if (Array.isArray(rawHeaders)) {
    for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
      const key = Buffer.isBuffer(rawHeaders[i]) ? rawHeaders[i].toString("latin1") : String(rawHeaders[i]);
      const val = Buffer.isBuffer(rawHeaders[i + 1]) ? rawHeaders[i + 1].toString("latin1") : String(rawHeaders[i + 1]);
      out[key] = out[key] ? `${out[key]}, ${val}` : val;
    }
  }
  return out;
}

function logSocketDetails(logger: RawDebugLogger, socket: net.Socket | tls.TLSSocket | undefined, origin?: string): void {
  if (!socket) return;
  const local = socket.localAddress ? `${socket.localAddress}:${socket.localPort ?? "?"}` : "local";
  const remote = socket.remoteAddress ? `${socket.remoteAddress}:${socket.remotePort ?? "?"}` : "remoto";
  logger.log(`* Socket TCP conectado: ${local} -> ${remote}${origin ? ` (${origin})` : ""}`);

  const tlsSocket = socket as tls.TLSSocket;
  if (typeof tlsSocket.getProtocol === "function") {
    const proto = tlsSocket.getProtocol() ?? "?";
    const cipher = tlsSocket.getCipher();
    const alpn = (tlsSocket as unknown as { alpnProtocol?: string | false }).alpnProtocol || "ninguno";
    const authStatus = tlsSocket.authorized
      ? "autorizado por CAs del sistema"
      : `NO autorizado (${tlsSocket.authorizationError ? String(tlsSocket.authorizationError) : "sin detalle"})`;
    logger.log(
      `* TLS handshake: protocolo=${proto} cifrado=${cipher?.name ?? "?"} (${cipher?.version ?? "?"}) ALPN=${alpn} | ${authStatus}`,
    );
    if (typeof tlsSocket.getPeerCertificate === "function") {
      try {
        const cert = tlsSocket.getPeerCertificate();
        if (cert && Object.keys(cert).length > 0) {
          logger.log(
            `* Certificado servidor: subject="${formatCertDn(cert.subject)}" issuer="${formatCertDn(cert.issuer)}" ` +
              `válido=${cert.valid_from ?? "?"} .. ${cert.valid_to ?? "?"}${cert.subjectaltname ? ` SAN=[${cert.subjectaltname}]` : ""}`,
          );
        }
      } catch {
        // El socket puede cerrarse antes de inspeccionar el certificado.
      }
    }
  }
}

function ensureSubscribed(): void {
  if (subscribed) return;
  subscribed = true;

  diagnosticsChannel.subscribe("undici:request:create", (message) => {
    const logger = rawLogStorage.getStore();
    if (!logger) return;
    const msg = message as { request?: { method?: string; origin?: string; path?: string } };
    if (msg.request) {
      requestLoggers.set(msg.request, logger);
      const url = stripUrlCredentials(`${msg.request.origin ?? ""}${msg.request.path ?? ""}`);
      logger.log(`* undici request creado: ${msg.request.method ?? "GET"} ${url}`);
    }
  });

  diagnosticsChannel.subscribe("undici:client:beforeConnect", (message) => {
    const logger = rawLogStorage.getStore();
    if (!logger) return;
    const msg = message as { connectParams?: { hostname?: string; port?: string | number; protocol?: string } };
    const p = msg.connectParams;
    if (p) {
      logger.log(`* Conectando socket hacia ${p.hostname ?? "?"}:${p.port ?? "?"} (${p.protocol ?? "tcp"})…`);
    }
  });

  diagnosticsChannel.subscribe("undici:client:connected", (message) => {
    const logger = rawLogStorage.getStore();
    if (!logger) return;
    const msg = message as {
      connectParams?: { origin?: string };
      socket?: net.Socket | tls.TLSSocket;
    };
    logSocketDetails(logger, msg.socket, msg.connectParams?.origin);
  });

  diagnosticsChannel.subscribe("undici:client:connectError", (message) => {
    const logger = rawLogStorage.getStore();
    if (!logger) return;
    const msg = message as {
      connectParams?: { hostname?: string; port?: string | number };
      error?: Error & { code?: string };
    };
    const err = msg.error;
    logger.log(
      `* Fallo de conexión TCP/TLS hacia ${msg.connectParams?.hostname ?? "?"}:${msg.connectParams?.port ?? "?"}: ` +
        `${err?.code ? `[${err.code}] ` : ""}${err?.message ?? "error desconocido"}`,
    );
  });

  diagnosticsChannel.subscribe("undici:client:sendHeaders", (message) => {
    const msg = message as {
      request?: { method?: string; path?: string };
      headers?: unknown;
      socket?: net.Socket;
    };
    const logger = rawLogStorage.getStore() ?? (msg.request ? requestLoggers.get(msg.request) : undefined);
    if (!logger) return;

    const sock = msg.socket;
    if (sock?.remoteAddress) {
      logger.log(`* Enviando por socket ${sock.localPort ?? "?"} -> ${sock.remoteAddress}:${sock.remotePort ?? "?"}`);
    }
    if (typeof msg.headers === "string") {
      const firstLine = msg.headers.split("\r\n")[0];
      if (firstLine) logger.log(`> ${firstLine}`);
      logger.logHeaders(">", parseRawHeaderLines(msg.headers));
    } else if (msg.request) {
      logger.log(`> ${msg.request.method ?? "GET"} ${msg.request.path ?? "/"} HTTP/1.1`);
    }
  });

  diagnosticsChannel.subscribe("undici:request:headers", (message) => {
    const msg = message as {
      request?: object;
      response?: { statusCode?: number; statusText?: Buffer | string; headers?: unknown[] };
    };
    const logger = rawLogStorage.getStore() ?? (msg.request ? requestLoggers.get(msg.request) : undefined);
    if (!logger || !msg.response) return;

    const statusText = Buffer.isBuffer(msg.response.statusText)
      ? msg.response.statusText.toString("latin1")
      : (msg.response.statusText ?? "");
    logger.log(`< HTTP/1.1 ${msg.response.statusCode ?? "?"} ${statusText}`.trim());
    logger.logHeaders("<", parseRawHeaderLines(msg.response.headers));
  });

  diagnosticsChannel.subscribe("undici:request:trailers", (message) => {
    const msg = message as { request?: object };
    const logger = rawLogStorage.getStore() ?? (msg.request ? requestLoggers.get(msg.request) : undefined);
    if (!logger) return;
    logger.log("* Respuesta HTTP completada (fin de stream)");
  });

  diagnosticsChannel.subscribe("undici:request:error", (message) => {
    const msg = message as { request?: object; error?: Error & { code?: string } };
    const logger = rawLogStorage.getStore() ?? (msg.request ? requestLoggers.get(msg.request) : undefined);
    if (!logger) return;
    const err = msg.error;
    logger.log(`* Error en petición HTTP: ${err?.code ? `[${err.code}] ` : ""}${err?.message ?? "desconocido"}`);
  });
}

/**
 * Ejecuta `fn` capturando en `logger` todos los eventos de red/HTTP emitidos por `undici`
 * únicamente dentro de este contexto asíncrono (sin interferir con chequeos concurrentes).
 */
export function runWithHttpRawLog<T>(logger: RawDebugLogger, fn: () => Promise<T>): Promise<T> {
  ensureSubscribed();
  return rawLogStorage.run(logger, fn);
}
