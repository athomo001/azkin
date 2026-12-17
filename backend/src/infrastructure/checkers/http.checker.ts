// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import net from "net";
import tls from "tls";
import dns from "dns";
import { Dispatcher, fetch as undiciFetch } from "undici";
import { assertLiteralAllowed, createSafeAgent, safeDispatcher, safeLookup } from "../security/safe-egress";
import { readBodySnippet } from "../security/bounded-body";
import { CheckDetail, CheckOptions, CheckResult, ICheckStrategy } from "../../application/ports/services/check-strategy";
import { maskHeaderValues, stripUrlCredentials } from "../../application/services/monitor-secrets";
import { RawDebugLogger } from "../../application/services/raw-debug-log";
import { IMonitor } from "../../domain/entities/monitor";
import { detectEdgeProvider } from "./edge-provider-detector";
import { HOST_GATEWAY_HOSTNAME, shouldAttemptHostGatewayFallback } from "./same-host-fallback";
import { runWithHttpRawLog } from "./undici-debug-tracer";

const DAILY_TTL_MS = 24 * 60 * 60 * 1000;
const SSL_TIMEOUT_MS = 4_000;
const RDAP_TIMEOUT_MS = 8_000;

interface CachedEntry<T> {
  value: T;
  fetchedAt: number;
  inFlight?: Promise<T>;
}

interface SslExpiryInfo {
  days: number | null;
  expiresAt: Date | null;
  /** Datos del certificado para la traza de debug (mismo sondeo diario, sin conexión extra). */
  cert?: TlsCertSummary | null;
}

export interface TlsCertSummary {
  subject: string | null;
  issuer: string | null;
  subjectAltName: string | null;
  validFrom: string | null;
  validTo: string | null;
  selfSigned: boolean;
  /** Si el certificado valida contra las CAs del contenedor (independiente de `ignoreTls`). */
  authorized: boolean;
  authorizationError: string | null;
  protocol: string | null;
  cipher: string | null;
}

/** User-Agent de los chequeos HTTP cuando el monitor no define uno. */
export const DEFAULT_CHECK_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/** Tope del fragmento de body guardado en la traza de debug. */
export const DEBUG_BODY_SNIPPET_BYTES = 2048;
/** Máximo de body que se lee para buscar la keyword. */
export const KEYWORD_BODY_MAX_BYTES = 5 * 1024 * 1024;

interface DomainExpiryInfo {
  days: number | null;
}

const sslExpiryCache = new Map<string, CachedEntry<SslExpiryInfo>>();
const domainExpiryCache = new Map<string, CachedEntry<DomainExpiryInfo>>();

/**
 * `fetch()` (undici) siempre lanza un `TypeError` genérico con mensaje "fetch failed" — la causa
 * real (DNS, TLS, conexión rechazada) queda en `.cause`. Sin desenvolver esto, un certificado
 * autofirmado/vencido/de una CA interna no confiada por el contenedor se reporta con el mismo
 * mensaje opaco que un timeout o un host inexistente, obligando a revisar logs del servidor para
 * poder diagnosticar. Este helper expone el mensaje real de la causa cuando existe.
 */
export function extractFetchErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message) return cause.message;
    return error.message;
  }
  return "request failed";
}

function safeOrigin(target: string): string {
  try {
    return new URL(target).origin;
  } catch {
    return "";
  }
}

function isIpAddress(hostname: string): boolean {
  return /^[\d.]+$/.test(hostname) || hostname.includes(":");
}

function shouldLookupDomainExpiry(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (!normalized || !normalized.includes(".")) return false;
  if (normalized === "localhost") return false;
  if (isIpAddress(normalized)) return false;

  const labels = normalized.split(".").filter(Boolean);
  const tld = labels[labels.length - 1];
  if (!tld) return false;

  const reservedTlds = new Set(["localhost", "local", "internal", "test", "example", "invalid"]);
  return !reservedTlds.has(tld);
}

function getCandidateDomains(hostname: string): string[] {
  const normalized = hostname.toLowerCase();
  const labels = normalized.split(".").filter(Boolean);
  const candidates = new Set<string>([normalized]);

  if (labels.length > 2 && labels[0] === "www") {
    candidates.add(labels.slice(1).join("."));
  }
  if (labels.length >= 2) {
    candidates.add(labels.slice(-2).join("."));
  }

  return [...candidates].filter((domain) => shouldLookupDomainExpiry(domain));
}

function computeDaysUntil(date: Date): number {
  const diffMs = date.getTime() - Date.now();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

async function withDailyCache<T>(
  map: Map<string, CachedEntry<T>>,
  key: string,
  loader: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  const cached = map.get(key);
  if (cached && now - cached.fetchedAt < DAILY_TTL_MS) {
    return cached.value;
  }
  if (cached?.inFlight) {
    return cached.inFlight;
  }

  const inFlight = loader()
    .then((value) => {
      map.set(key, { value, fetchedAt: Date.now() });
      return value;
    })
    .catch(() => {
      // Si falla la renovación, no bloquea el check: reutiliza valor previo si existía.
      if (cached) {
        map.set(key, { value: cached.value, fetchedAt: cached.fetchedAt });
        return cached.value;
      }
      throw new Error("cache load failed");
    })
    .finally(() => {
      const current = map.get(key);
      if (current?.inFlight) {
        map.set(key, { value: current.value, fetchedAt: current.fetchedAt });
      }
    });

  map.set(key, {
    value: cached?.value as T,
    fetchedAt: cached?.fetchedAt ?? 0,
    inFlight,
  });

  return inFlight;
}

/**
 * Consulta de manera nativa los días restantes y la fecha de caducidad del certificado SSL.
 */
function getSslExpiryInfo(host: string, port = 443): Promise<SslExpiryInfo> {
  return new Promise((resolve) => {
    try {
      assertLiteralAllowed(host);
      const socket = tls.connect(
        {
          host,
          port,
          servername: net.isIP(host) ? undefined : host,
          rejectUnauthorized: false,
          lookup: safeLookup,
        },
        () => {
          const cert = socket.getPeerCertificate();
          const summary: TlsCertSummary | null =
            cert && Object.keys(cert).length > 0
              ? {
                  subject: formatDn(cert.subject),
                  issuer: formatDn(cert.issuer),
                  subjectAltName: cert.subjectaltname ?? null,
                  validFrom: cert.valid_from ?? null,
                  validTo: cert.valid_to ?? null,
                  selfSigned: formatDn(cert.subject) === formatDn(cert.issuer),
                  authorized: socket.authorized,
                  authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
                  protocol: socket.getProtocol() ?? null,
                  cipher: socket.getCipher()?.name ?? null,
                }
              : null;
          socket.destroy();
          if (cert && cert.valid_to) {
            const expiryDate = new Date(cert.valid_to);
            if (Number.isFinite(expiryDate.getTime())) {
              resolve({ days: computeDaysUntil(expiryDate), expiresAt: expiryDate, cert: summary });
              return;
            }
          }
          resolve({ days: null, expiresAt: null, cert: summary });
        },
      );
      socket.on("error", () => {
        socket.destroy();
        resolve({ days: null, expiresAt: null });
      });
      socket.setTimeout(SSL_TIMEOUT_MS, () => {
        socket.destroy();
        resolve({ days: null, expiresAt: null });
      });
    } catch {
      resolve({ days: null, expiresAt: null });
    }
  });
}

function formatDn(dn: unknown): string | null {
  if (!dn || typeof dn !== "object") return null;
  const parts = Object.entries(dn as Record<string, unknown>).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join("+") : String(v)}`);
  return parts.length ? parts.join(", ") : null;
}

function extractRdapExpirationDate(payload: unknown): Date | null {
  if (!payload || typeof payload !== "object") return null;

  const record = payload as {
    events?: Array<{ eventAction?: string; eventDate?: string }>;
    expirationDate?: string;
    expires?: string;
    registryExpiryDate?: string;
  };

  const directCandidates = [record.expirationDate, record.expires, record.registryExpiryDate]
    .filter((value): value is string => typeof value === "string");
  for (const value of directCandidates) {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }

  const eventCandidates = (record.events ?? [])
    .filter((evt) => /expir|renew|delete|paid|valid/i.test(evt.eventAction ?? ""))
    .map((evt) => evt.eventDate)
    .filter((value): value is string => typeof value === "string");
  for (const value of eventCandidates) {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }

  return null;
}

async function queryRdapExpiryDays(domain: string): Promise<DomainExpiryInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RDAP_TIMEOUT_MS);

  try {
    const response = await undiciFetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "Accept": "application/rdap+json, application/json" },
    });

    if (!response.ok) return { days: null };

    const payload = await response.json();
    const expiryDate = extractRdapExpirationDate(payload);
    if (!expiryDate) return { days: null };

    return { days: computeDaysUntil(expiryDate) };
  } catch {
    return { days: null };
  } finally {
    clearTimeout(timer);
  }
}

async function getCachedDomainExpiry(hostname: string): Promise<DomainExpiryInfo> {
  const candidates = getCandidateDomains(hostname);
  for (const domain of candidates) {
    const info = await withDailyCache(domainExpiryCache, domain, async () => queryRdapExpiryDays(domain));
    if (info.days !== null) return info;
  }
  return { days: null };
}

/**
 * Agent compartido para monitores con `ignoreTls`. Un solo pool para todo el proceso:
 * reutiliza conexiones keep-alive y limita las simultáneas por origen, para no saturar equipos
 * con pocas conexiones HTTPS disponibles (BMCs, paneles de hipervisores).
 */
export const INSECURE_TLS_AGENT = createSafeAgent({
  tls: { rejectUnauthorized: false },
  keepAliveTimeout: 4_000,
  connections: 2,
});

/** Libera el body de una respuesta que no se va a leer. Nunca lanza. */
export async function discardResponseBody(res: { body: ReadableStream<Uint8Array> | null }): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    // El stream ya estaba cerrado o con error: no hay nada más que liberar.
  }
}

/** Metadata best-effort de certificado SSL y dominio, cacheada 24 h por host (ver withDailyCache). */
async function collectHttpMetadata(
  target: string,
): Promise<Pick<CheckResult, "certExpiry" | "certExpiryAt" | "domainExpiry"> & { cert: TlsCertSummary | null }> {
  let certExpiry: number | null = null;
  let certExpiryAt: Date | null = null;
  let domainExpiry: number | null = null;
  let cert: TlsCertSummary | null = null;

  let targetUrl: URL;
  try {
    targetUrl = new URL(target);
  } catch {
    return { certExpiry, certExpiryAt, domainExpiry, cert };
  }

  try {
    if (targetUrl.protocol === "https:") {
      const sslInfo = await withDailyCache(
        sslExpiryCache,
        `${targetUrl.hostname}:${targetUrl.port || "443"}`,
        () => getSslExpiryInfo(targetUrl.hostname, targetUrl.port ? Number(targetUrl.port) : 443),
      );
      certExpiry = sslInfo.days;
      certExpiryAt = sslInfo.expiresAt;
      cert = sslInfo.cert ?? null;
    }
  } catch {
    // Metadata SSL es best-effort; no debe romper el check principal.
  }

  try {
    if (shouldLookupDomainExpiry(targetUrl.hostname)) {
      const domainInfo = await getCachedDomainExpiry(targetUrl.hostname);
      domainExpiry = domainInfo.days;
    }
  } catch {
    // Metadata WHOIS/RDAP es best-effort; no debe romper el check principal.
  }

  return { certExpiry, certExpiryAt, domainExpiry, cert };
}

/** Código de sistema de un error de undici/Node (`ECONNREFUSED`, `CERT_HAS_EXPIRED`…). */
function extractSystemCode(error: unknown): string | null {
  const cause = (error as { cause?: { code?: unknown } })?.cause;
  if (cause && typeof cause.code === "string") return cause.code;
  const own = (error as { code?: unknown })?.code;
  return typeof own === "string" ? own : null;
}

/** Cadena de `cause` completa (mensaje + código) para la traza. */
function describeErrorChain(error: unknown): { message: string; code: string | null }[] {
  const chain: { message: string; code: string | null }[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth++) {
    if (current instanceof Error) {
      const code = (current as { code?: unknown }).code;
      chain.push({ message: current.message, code: typeof code === "string" ? code : null });
      current = (current as { cause?: unknown }).cause;
    } else {
      chain.push({ message: String(current), code: null });
      break;
    }
  }
  return chain;
}

/** Sockets abiertos/ocupados hacia el origen del objetivo, según el pool de undici. */
function snapshotConnections(dispatcher: Dispatcher, origin: string): Record<string, number> | null {
  try {
    const stats = (dispatcher as unknown as { stats?: Record<string, Record<string, number>> }).stats;
    const entry = stats?.[origin];
    if (!entry) return { connected: 0, free: 0, pending: 0, queued: 0, running: 0, size: 0 };
    return {
      connected: entry.connected ?? 0,
      free: entry.free ?? 0,
      pending: entry.pending ?? 0,
      queued: entry.queued ?? 0,
      running: entry.running ?? 0,
      size: entry.size ?? 0,
    };
  } catch {
    return null;
  }
}

/**
 * Estrategia de chequeo para peticiones HTTP/HTTPS (HttpChecker).
 * Soporta headers dinámicos, evasión de WAF de Cloudflare, bypass de certificados SSL (ignoreTls),
 * búsqueda de palabras clave de integridad en el HTML de respuesta y cálculo de expiración de certificados y dominios.
 */
export class HttpChecker implements ICheckStrategy {
  readonly type = "http" as const;

  /**
   * @param timeoutMs tope por petición (15 s según spec).
   * @param defaultDispatcher dispatcher de las peticiones con validación TLS; por defecto el que
   *   aplica la política de salida. Los tests inyectan uno mockeado.
   */
  constructor(
    private readonly timeoutMs = 15_000,
    private readonly defaultDispatcher: () => Dispatcher = () => safeDispatcher,
  ) {}

  async check(monitor: IMonitor, options: CheckOptions = {}): Promise<CheckResult> {
    const debug = options.debug === true;
    const headers: Record<string, string> = {
      "User-Agent": monitor.userAgent || DEFAULT_CHECK_USER_AGENT,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
      "Cache-Control": "no-cache",
      "Pragma": "no-cache",
      ...monitor.headers,
    };

    // Un único Agent compartido para ignoreTls: uno por chequeo dejaría pools huérfanos y
    // un handshake TLS completo cada vez.
    const dispatcher = monitor.ignoreTls ? INSECURE_TLS_AGENT : this.defaultDispatcher();

    // Detalle por etapa, solo en debug. La resolución DNS se mide aparte (no abre ninguna
    // conexión contra el equipo) y se toma una foto de los sockets ya abiertos hacia ese origen.
    const rawLog = debug ? new RawDebugLogger() : undefined;
    const detail: CheckDetail | undefined = debug ? { stages: {}, rawLog: rawLog!.entries() } : undefined;
    if (detail && rawLog) {
      const safeTarget = stripUrlCredentials(monitor.target);
      rawLog.log(
        `* Inicio HTTP(S): GET ${safeTarget} | timeout=${this.timeoutMs}ms ignoreTls=${monitor.ignoreTls === true} sameHostAsAzkin=${monitor.sameHostAsAzkin === true}`,
      );
      rawLog.log(
        monitor.ignoreTls
          ? "* Dispatcher: INSECURE_TLS_AGENT (rejectUnauthorized=false, keepAliveTimeout=4000ms, connections=2)"
          : "* Dispatcher: con validación TLS estricta",
      );
      await this.collectPreRequestDetail(monitor, dispatcher, detail, rawLog);
      detail.request = {
        method: "GET",
        url: safeTarget,
        ignoreTls: monitor.ignoreTls === true,
        headers: maskHeaderValues(headers),
        timeoutMs: this.timeoutMs,
      };
    }

    // El timeout y la latencia cubren SOLO la petición HTTP real: incluir el sondeo SSL/RDAP
    // (hasta 4 s + 8 s sin caché) inflaría el `ping` (falsos DEGRADED) y consumiría el timeout.
    const start = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      rawLog?.log(`* Timeout alcanzado (${this.timeoutMs} ms): abortando petición HTTP`);
      controller.abort();
    }, this.timeoutMs);
    let result: CheckResult;
    try {
      const executeReq = () => this.request(monitor, headers, dispatcher, controller.signal, start, detail, rawLog);
      result = rawLog ? await runWithHttpRawLog(rawLog, executeReq) : await executeReq();
    } finally {
      clearTimeout(timer);
    }

    // Metadata SSL/WHOIS DESPUÉS de la petición (no en paralelo ni antes): así nunca se abre una
    // segunda conexión contra el equipo mientras se lo está chequeando.
    const { cert, ...metadata } = await collectHttpMetadata(monitor.target);
    if (detail) {
      detail.tls = cert;
      detail.connectionsAfter = snapshotConnections(dispatcher, safeOrigin(monitor.target));
      if (rawLog) {
        if (cert) {
          rawLog.log(
            `* Metadata SSL (caché 24 h): ${cert.protocol ?? "?"} ${cert.cipher ?? "?"} | subject="${cert.subject ?? "?"}" | vence=${cert.validTo ?? "?"} | válido=${cert.authorized ? "sí" : `no (${cert.authorizationError ?? "autofirmado/no confiado"})`}`,
          );
        }
        if (metadata.domainExpiry !== null && metadata.domainExpiry !== undefined) {
          rawLog.log(`* Metadata RDAP dominio: vence en ${metadata.domainExpiry} día(s)`);
        }
        const after = detail.connectionsAfter as Record<string, number> | null;
        if (after) {
          rawLog.log(
            `* Pool HTTP (después): connected=${after.connected} free=${after.free} running=${after.running} pending=${after.pending} queued=${after.queued}`,
          );
        }
      }
    }
    return { ...result, ...metadata, detail };
  }

  private async collectPreRequestDetail(
    monitor: IMonitor,
    dispatcher: Dispatcher,
    detail: CheckDetail,
    rawLog: RawDebugLogger,
  ): Promise<void> {
    let url: URL;
    try {
      url = new URL(monitor.target);
    } catch {
      rawLog.log("* URL inválida: no se pudo parsear");
      return;
    }
    const stages = detail.stages as Record<string, unknown>;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!isIpAddress(host)) {
      const dnsStart = performance.now();
      rawLog.log(`* DNS lookup: resolviendo "${host}"…`);
      try {
        const addresses = await dns.promises.lookup(host, { all: true });
        const ms = Math.round(performance.now() - dnsStart);
        stages.dns = { ok: true, ms, addresses: addresses.map((a) => a.address) };
        rawLog.log(
          `* DNS OK en ${ms} ms → ${addresses.map((a) => `${a.address} (IPv${a.family})`).join(", ") || "sin direcciones"}`,
        );
      } catch (error) {
        const ms = Math.round(performance.now() - dnsStart);
        const errMsg = extractFetchErrorMessage(error);
        const code = extractSystemCode(error);
        stages.dns = { ok: false, ms, error: errMsg, code };
        rawLog.log(`* DNS falló en ${ms} ms: ${code ? `[${code}] ` : ""}${errMsg}`);
      }
    } else {
      stages.dns = { skipped: true, reason: "el objetivo es una IP" };
      rawLog.log(`* DNS omitido (${host} es una IP literal)`);
    }
    const before = snapshotConnections(dispatcher, url.origin);
    detail.connectionsBefore = before;
    if (before) {
      rawLog.log(
        `* Pool HTTP ${url.origin} (antes): connected=${before.connected} free=${before.free} running=${before.running} pending=${before.pending} queued=${before.queued}`,
      );
    }
  }

  private async fetchFollowingRedirectsInDebug(
    monitor: IMonitor,
    headers: Record<string, string>,
    dispatcher: Dispatcher,
    signal: AbortSignal,
    rawLog: RawDebugLogger,
    detail: CheckDetail,
  ) {
    const MAX_REDIRECTS = 10;
    const redirects: { hop: number; status: number; from: string; to: string; ms: number }[] = [];
    let currentUrl = monitor.target;
    let currentHeaders = { ...headers };

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const hopStart = performance.now();
      const res = await undiciFetch(currentUrl, {
        signal,
        redirect: "manual",
        headers: currentHeaders,
        dispatcher,
      });

      const isRedirect = res.status >= 300 && res.status < 400;
      const location = isRedirect ? res.headers.get("location") : null;
      if (!isRedirect || !location) {
        if (redirects.length > 0) {
          detail.redirects = redirects;
        }
        return { res, finalUrl: currentUrl, redirected: redirects.length > 0 };
      }

      await discardResponseBody(res);
      const hopMs = Math.round(performance.now() - hopStart);
      const nextUrl = new URL(location, currentUrl);
      if (nextUrl.protocol !== "http:" && nextUrl.protocol !== "https:") {
        throw new Error(`Esquema de redirección no soportado: ${nextUrl.protocol}`);
      }

      redirects.push({
        hop: hop + 1,
        status: res.status,
        from: stripUrlCredentials(currentUrl),
        to: stripUrlCredentials(nextUrl.toString()),
        ms: hopMs,
      });
      rawLog.log(
        `* Redirección #${hop + 1} (${res.status}) en ${hopMs} ms: ${stripUrlCredentials(currentUrl)} -> ${stripUrlCredentials(nextUrl.toString())}`,
      );

      // Igual que Fetch: si cambia el origen, no reenviar credenciales en headers.
      if (new URL(currentUrl).origin !== nextUrl.origin) {
        const sanitized: Record<string, string> = {};
        for (const [k, v] of Object.entries(currentHeaders)) {
          const lower = k.toLowerCase();
          if (lower !== "authorization" && lower !== "cookie" && lower !== "proxy-authorization") {
            sanitized[k] = v;
          }
        }
        currentHeaders = sanitized;
      }
      currentUrl = nextUrl.toString();
    }

    throw new Error(`Demasiadas redirecciones (> ${MAX_REDIRECTS})`);
  }

  private async request(
    monitor: IMonitor,
    headers: Record<string, string>,
    dispatcher: Dispatcher,
    signal: AbortSignal,
    start: number,
    detail?: CheckDetail,
    rawLog?: RawDebugLogger,
  ): Promise<CheckResult> {
    try {
      const fetched = rawLog && detail
        ? await this.fetchFollowingRedirectsInDebug(monitor, headers, dispatcher, signal, rawLog, detail)
        : {
            res: await undiciFetch(monitor.target, { signal, redirect: "follow", headers, dispatcher }),
            finalUrl: undefined as string | undefined,
            redirected: undefined as boolean | undefined,
          };
      const res = fetched.res;

      const ping = Math.round(performance.now() - start);
      let ok = res.status < 400;
      const resolvedUrl = stripUrlCredentials(fetched.finalUrl || res.url || monitor.target);
      const wasRedirected = fetched.redirected ?? res.redirected;
      if (detail) {
        detail.httpStatus = res.status;
        detail.response = {
          status: res.status,
          statusText: res.statusText,
          finalUrl: resolvedUrl,
          redirected: wasRedirected,
          // Tiempo hasta recibir las cabeceras: incluye DNS + TCP + TLS + espera del servidor.
          ttfbMs: ping,
          headers: maskHeaderValues(Object.fromEntries(res.headers.entries())),
        };
      }
      rawLog?.log(`* Primer byte (TTFB): ${ping} ms | HTTP ${res.status} ${res.statusText} | URL final=${resolvedUrl}`);

      const edgeProtection = detectEdgeProvider({ status: res.status, headers: res.headers });
      if (edgeProtection) rawLog?.log(`* WAF / CDN / Proxy detectado: ${edgeProtection}`);

      const isCloudflare = res.headers.get("server")?.toLowerCase().includes("cloudflare") ||
                           res.headers.get("cf-ray") !== null ||
                           res.headers.get("cf-cache-status") !== null;
      const isVercel = res.headers.get("server")?.toLowerCase().includes("vercel") ||
                       res.headers.get("x-vercel-id") !== null ||
                       res.headers.get("x-vercel-cache") !== null;

      const wafChallengeProviders = new Set([
        "Akamai",
        "Imperva (Incapsula)",
        "Sucuri",
        "AppTrana WAAP",
        "AWS WAF",
        "CloudFront / AWS WAF",
        "F5 BIG-IP / WAF",
        "Fortinet FortiWeb",
        "Barracuda WAF",
        "DDoS-Guard",
        "Azure Front Door",
      ]);

      let msg = `${res.status} ${res.statusText}`.trim();
      if (!ok && isCloudflare && (res.status === 403 || res.status === 429 || res.status === 503)) {
        ok = true;
        msg = `Operativo (CF WAF - ${res.status})`;
        rawLog?.log(`* Heurística WAF Cloudflare: ${res.status} tratado como UP (${msg})`);
      } else if (!ok && isVercel && (res.status === 403 || res.status === 429)) {
        ok = true;
        msg = `Operativo (Vercel Edge - ${res.status})`;
        rawLog?.log(`* Heurística Vercel Edge: ${res.status} tratado como UP (${msg})`);
      } else if (!ok && edgeProtection && wafChallengeProviders.has(edgeProtection) && (res.status === 403 || res.status === 429)) {
        ok = true;
        msg = `Operativo (${edgeProtection} WAF - ${res.status})`;
        rawLog?.log(`* Heurística WAF ${edgeProtection}: ${res.status} tratado como UP (${msg})`);
      } else if (!ok && isCloudflare && res.status >= 520 && res.status <= 524) {
        msg = `Cloudflare: error de origen (${res.status} ${res.statusText})`.trim();
        rawLog?.log(`* Error de origen detrás de Cloudflare: ${msg}`);
      }

      if (!ok) {
        await this.finishBody(res, detail, start, rawLog);
        return { ok: false, ping, msg, edgeProtection };
      }

      if (monitor.keyword) {
        // El body se lee con tope: un objetivo que devuelve gigas no puede agotar la memoria.
        const body = await readBodySnippet(res, KEYWORD_BODY_MAX_BYTES);
        const contains = body.text.includes(monitor.keyword);
        if (detail) {
          const totalMs = Math.round(performance.now() - start);
          (detail.response as Record<string, unknown>).totalMs = totalMs;
          detail.body = {
            snippet: body.text.slice(0, DEBUG_BODY_SNIPPET_BYTES),
            truncated: body.truncated || body.bytes > DEBUG_BODY_SNIPPET_BYTES,
            bytes: body.bytes,
          };
          detail.keyword = { keyword: monitor.keyword, method: monitor.keywordMethod ?? "presence", found: contains };
          rawLog?.log(
            `* Body leído (${body.bytes} bytes${body.truncated ? `, cortado en ${KEYWORD_BODY_MAX_BYTES}` : ""} en ${totalMs} ms) | Keyword "${monitor.keyword}" (${monitor.keywordMethod ?? "presence"}): ${contains ? "ENCONTRADA" : "NO encontrada"}`,
          );
        }

        if (monitor.keywordMethod === "absence" && contains) {
          return { ok: false, ping, msg: `Keyword found: "${monitor.keyword}"`, edgeProtection };
        }
        if ((!monitor.keywordMethod || monitor.keywordMethod === "presence") && !contains) {
          return { ok: false, ping, msg: `Keyword not found: "${monitor.keyword}"`, edgeProtection };
        }
      } else {
        // Sin keyword el body no se necesita, pero hay que liberarlo: un body sin
        // consumir retiene la conexión hasta el GC, y en equipos con pocas conexiones HTTPS
        // simultáneas (iLO/XCC/iDRAC, Proxmox) eso termina en timeouts/ECONNRESET intermitentes.
        await this.finishBody(res, detail, start, rawLog);
      }

      return { ok: true, ping, msg, edgeProtection };
    } catch (error) {
      if (detail) {
        const sysCode = extractSystemCode(error);
        const chain = describeErrorChain(error);
        detail.systemCode = sysCode;
        detail.error = { chain, elapsedMs: Math.round(performance.now() - start) };
        rawLog?.log(
          `* Error HTTP tras ${Math.round(performance.now() - start)} ms${sysCode ? ` [${sysCode}]` : ""}: ` +
            chain.map((c) => `${c.code ? `[${c.code}] ` : ""}${c.message}`).join(" <- "),
        );
      }
      if (error instanceof Error && error.name === "AbortError") {
        if (detail) detail.systemCode = "ETIMEDOUT";
        return { ok: false, ping: null, msg: "timeout" };
      }

      const fallback = await this.tryHostGatewayFallback(monitor, error, headers, dispatcher, start, detail, rawLog);
      if (fallback) return fallback;

      return { ok: false, ping: null, msg: extractFetchErrorMessage(error) };
    }
  }

  /** Sin debug descarta el body; en debug guarda hasta 2 KB y libera el resto. */
  private async finishBody(
    res: { body: ReadableStream<Uint8Array> | null },
    detail: CheckDetail | undefined,
    start: number,
    rawLog?: RawDebugLogger,
  ): Promise<void> {
    if (!detail) {
      await discardResponseBody(res);
      return;
    }
    const { text, truncated } = await readBodySnippet(res, DEBUG_BODY_SNIPPET_BYTES);
    const totalMs = Math.round(performance.now() - start);
    (detail.response as Record<string, unknown>).totalMs = totalMs;
    detail.body = { snippet: text, truncated };
    rawLog?.log(
      `* Body leído para diagnóstico (${Buffer.byteLength(text)} bytes${truncated ? ", truncado a 2 KB y resto cancelado" : ""}) en ${totalMs} ms`,
    );
  }

  /**
   * Monitorear un servicio que corre en el mismo servidor físico que Azkin (otro contenedor
   * suelto, otro docker compose, o un proceso nativo) puede fallar si se usa la IP LAN del
   * servidor como target: un contenedor no siempre puede alcanzarla, según el firewall/red del
   * host — aunque el servicio esté perfectamente arriba. Si el error es de conexión (no una
   * respuesta HTTP real) y el target es una IP privada (o el monitor marcó explícitamente
   * `sameHostAsAzkin`, para cubrir un dominio/hostname que resuelve al propio servidor),
   * reintenta una sola vez contra el mismo puerto/ruta vía HOST_GATEWAY_HOSTNAME (ver
   * same-host-fallback.ts) antes de declarar caído. Devuelve null si el fallback no aplica o
   * tampoco funcionó — el llamador cae al mensaje de error original.
   */
  private async tryHostGatewayFallback(
    monitor: IMonitor,
    originalError: unknown,
    headers: Record<string, string>,
    dispatcher: Dispatcher,
    start: number,
    detail?: CheckDetail,
    rawLog?: RawDebugLogger,
  ): Promise<CheckResult | null> {
    const code = (originalError as { cause?: { code?: string } })?.cause?.code;

    let fallbackUrl: URL;
    try {
      fallbackUrl = new URL(monitor.target);
    } catch {
      return null;
    }
    if (!shouldAttemptHostGatewayFallback(fallbackUrl.hostname, monitor.sameHostAsAzkin, code)) return null;
    fallbackUrl.hostname = HOST_GATEWAY_HOSTNAME;
    const fallbackTrace: Record<string, unknown> = { attempted: true, url: stripUrlCredentials(fallbackUrl.toString()) };
    if (detail) detail.hostGatewayFallback = fallbackTrace;
    rawLog?.log(`* Reintento fallback hacia ${fallbackTrace.url} (same-host)…`);

    const fallbackController = new AbortController();
    const fallbackTimer = setTimeout(() => fallbackController.abort(), 5_000);
    try {
      const res = await undiciFetch(fallbackUrl.toString(), {
        signal: fallbackController.signal,
        redirect: "follow",
        headers,
        dispatcher,
      });
      await discardResponseBody(res);
      fallbackTrace.status = res.status;
      rawLog?.log(`* Fallback respondió HTTP ${res.status} ${res.statusText}`);
      if (res.status >= 400) return null;
      fallbackTrace.usedAsResult = true;
      const ping = Math.round(performance.now() - start);
      const msg = `${res.status} ${res.statusText}`.trim() +
        ` (vía ${HOST_GATEWAY_HOSTNAME}: ${monitor.target} no alcanzable directamente desde el contenedor)`;
      return { ok: true, ping, msg };
    } catch (error) {
      fallbackTrace.error = extractFetchErrorMessage(error);
      rawLog?.log(`* Fallback falló: ${fallbackTrace.error}`);
      return null;
    } finally {
      clearTimeout(fallbackTimer);
    }
  }
}
