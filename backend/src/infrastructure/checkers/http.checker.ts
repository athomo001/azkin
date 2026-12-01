// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import tls from "tls";
import dns from "dns";
import { Agent, Dispatcher, fetch as undiciFetch, getGlobalDispatcher } from "undici";
import { CheckDetail, CheckOptions, CheckResult, ICheckStrategy } from "../../application/ports/services/check-strategy";
import { maskHeaderValues, stripUrlCredentials } from "../../application/services/monitor-secrets";
import { IMonitor } from "../../domain/entities/monitor";
import { HOST_GATEWAY_HOSTNAME, shouldAttemptHostGatewayFallback } from "./same-host-fallback";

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
  /** QA-036: datos del certificado para la traza de debug (mismo sondeo diario, sin conexión extra). */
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

/** Tope del fragmento de body guardado en la traza de debug. */
export const DEBUG_BODY_SNIPPET_BYTES = 2048;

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
      const socket = tls.connect(
        {
          host,
          port,
          servername: host,
          rejectUnauthorized: false,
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
 * Agent compartido para monitores con `ignoreTls` (QA-031). Un solo pool para todo el proceso:
 * reutiliza conexiones keep-alive y limita las simultáneas por origen, para no saturar equipos
 * con pocas conexiones HTTPS disponibles (BMCs, paneles de hipervisores).
 */
const INSECURE_TLS_AGENT = new Agent({
  connect: { rejectUnauthorized: false },
  keepAliveTimeout: 4_000,
  connections: 2,
});

/** Libera el body de una respuesta que no se va a leer (QA-031). Nunca lanza. */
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

/** Sockets abiertos/ocupados hacia el origen del objetivo, según el pool de undici (QA-031). */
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

/** Lee como mucho `maxBytes` del body y libera el resto de la conexión. */
async function readBodySnippet(res: { body: ReadableStream<Uint8Array> | null }, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: "", truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  try {
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
    if (size >= maxBytes) truncated = true;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ya cerrado
    }
  }
  const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return { text: buffer.subarray(0, maxBytes).toString("utf8"), truncated };
}

/**
 * Estrategia de chequeo para peticiones HTTP/HTTPS (HttpChecker).
 * Soporta headers dinámicos, evasión de WAF de Cloudflare, bypass de certificados SSL (ignoreTls),
 * búsqueda de palabras clave de integridad en el HTML de respuesta y cálculo de expiración de certificados y dominios.
 */
export class HttpChecker implements ICheckStrategy {
  readonly type = "http" as const;

  constructor(private readonly timeoutMs = 15_000) {} // Timeout máximo de 15 segundos según spec

  async check(monitor: IMonitor, options: CheckOptions = {}): Promise<CheckResult> {
    const debug = options.debug === true;
    const defaultUserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    const headers: Record<string, string> = {
      "User-Agent": monitor.userAgent || defaultUserAgent,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
      "Cache-Control": "no-cache",
      "Pragma": "no-cache",
      ...monitor.headers,
    };

    // QA-031: un único Agent compartido para ignoreTls (antes, uno nuevo por chequeo que nunca
    // se cerraba → pools huérfanos y un handshake TLS completo cada vez).
    const dispatcher = monitor.ignoreTls ? INSECURE_TLS_AGENT : undefined;

    // QA-036: detalle por etapa, solo en debug. La resolución DNS se mide aparte (no abre ninguna
    // conexión contra el equipo) y se toma una foto de los sockets ya abiertos hacia ese origen.
    const detail: CheckDetail | undefined = debug ? { stages: {} } : undefined;
    if (detail) {
      await this.collectPreRequestDetail(monitor, dispatcher ?? getGlobalDispatcher(), detail);
      detail.request = {
        method: "GET",
        url: stripUrlCredentials(monitor.target),
        ignoreTls: monitor.ignoreTls === true,
        headers: maskHeaderValues(headers),
        timeoutMs: this.timeoutMs,
      };
    }

    // QA-033: el timeout y la latencia cubren SOLO la petición HTTP real. Antes arrancaban antes
    // del sondeo SSL/RDAP (hasta 4 s + 8 s en cada miss de caché), lo que inflaba el `ping`
    // (falsos DEGRADED) y consumía el presupuesto del timeout (falsos "timeout").
    const start = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let result: CheckResult;
    try {
      result = await this.request(monitor, headers, dispatcher, controller.signal, start, detail);
    } finally {
      clearTimeout(timer);
    }

    // Metadata SSL/WHOIS DESPUÉS de la petición (no en paralelo ni antes): así nunca se abre una
    // segunda conexión contra el equipo mientras se lo está chequeando (QA-031/033).
    const { cert, ...metadata } = await collectHttpMetadata(monitor.target);
    if (detail) {
      detail.tls = cert;
      detail.connectionsAfter = snapshotConnections(dispatcher ?? getGlobalDispatcher(), safeOrigin(monitor.target));
    }
    return { ...result, ...metadata, detail };
  }

  private async collectPreRequestDetail(monitor: IMonitor, dispatcher: Dispatcher, detail: CheckDetail): Promise<void> {
    let url: URL;
    try {
      url = new URL(monitor.target);
    } catch {
      return;
    }
    const stages = detail.stages as Record<string, unknown>;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!isIpAddress(host)) {
      const dnsStart = performance.now();
      try {
        const addresses = await dns.promises.lookup(host, { all: true });
        stages.dns = { ok: true, ms: Math.round(performance.now() - dnsStart), addresses: addresses.map((a) => a.address) };
      } catch (error) {
        stages.dns = { ok: false, ms: Math.round(performance.now() - dnsStart), error: extractFetchErrorMessage(error), code: extractSystemCode(error) };
      }
    } else {
      stages.dns = { skipped: true, reason: "el objetivo es una IP" };
    }
    detail.connectionsBefore = snapshotConnections(dispatcher, url.origin);
  }

  private async request(
    monitor: IMonitor,
    headers: Record<string, string>,
    dispatcher: Agent | undefined,
    signal: AbortSignal,
    start: number,
    detail?: CheckDetail,
  ): Promise<CheckResult> {
    try {
      const res = await undiciFetch(monitor.target, {
        signal,
        redirect: "follow",
        headers,
        dispatcher,
      });

      const ping = Math.round(performance.now() - start);
      let ok = res.status < 400;
      if (detail) {
        detail.httpStatus = res.status;
        detail.response = {
          status: res.status,
          statusText: res.statusText,
          finalUrl: stripUrlCredentials(res.url || monitor.target),
          redirected: res.redirected,
          // Tiempo hasta recibir las cabeceras: incluye DNS + TCP + TLS + espera del servidor.
          ttfbMs: ping,
          headers: maskHeaderValues(Object.fromEntries(res.headers.entries())),
        };
      }

      const isCloudflare = res.headers.get("server")?.toLowerCase().includes("cloudflare") ||
                           res.headers.get("cf-ray") !== null ||
                           res.headers.get("cf-cache-status") !== null;
      const isVercel = res.headers.get("server")?.toLowerCase().includes("vercel") ||
                       res.headers.get("x-vercel-id") !== null ||
                       res.headers.get("x-vercel-cache") !== null;

      let msg = `${res.status} ${res.statusText}`.trim();
      if (!ok && isCloudflare && (res.status === 403 || res.status === 429 || res.status === 503)) {
        ok = true;
        msg = `Operativo (CF WAF - ${res.status})`;
      } else if (!ok && isVercel && (res.status === 403 || res.status === 429)) {
        ok = true;
        msg = `Operativo (Vercel Edge - ${res.status})`;
      } else if (!ok && isCloudflare && res.status >= 520 && res.status <= 524) {
        msg = `Cloudflare: error de origen (${res.status} ${res.statusText})`.trim();
      }

      if (!ok) {
        await this.finishBody(res, detail, start);
        return { ok: false, ping, msg };
      }

      if (monitor.keyword) {
        const bodyText = await res.text();
        const contains = bodyText.includes(monitor.keyword);
        if (detail) {
          (detail.response as Record<string, unknown>).totalMs = Math.round(performance.now() - start);
          detail.body = { snippet: bodyText.slice(0, DEBUG_BODY_SNIPPET_BYTES), truncated: bodyText.length > DEBUG_BODY_SNIPPET_BYTES, bytes: Buffer.byteLength(bodyText) };
          detail.keyword = { keyword: monitor.keyword, method: monitor.keywordMethod ?? "presence", found: contains };
        }

        if (monitor.keywordMethod === "absence" && contains) {
          return { ok: false, ping, msg: `Keyword found: "${monitor.keyword}"` };
        }
        if ((!monitor.keywordMethod || monitor.keywordMethod === "presence") && !contains) {
          return { ok: false, ping, msg: `Keyword not found: "${monitor.keyword}"` };
        }
      } else {
        // QA-031: sin keyword el body no se necesita, pero hay que liberarlo: un body sin
        // consumir retiene la conexión hasta el GC, y en equipos con pocas conexiones HTTPS
        // simultáneas (iLO/XCC/iDRAC, Proxmox) eso termina en timeouts/ECONNRESET intermitentes.
        await this.finishBody(res, detail, start);
      }

      return { ok: true, ping, msg };
    } catch (error) {
      if (detail) {
        detail.systemCode = extractSystemCode(error);
        detail.error = { chain: describeErrorChain(error), elapsedMs: Math.round(performance.now() - start) };
      }
      if (error instanceof Error && error.name === "AbortError") {
        if (detail) detail.systemCode = "ETIMEDOUT";
        return { ok: false, ping: null, msg: "timeout" };
      }

      const fallback = await this.tryHostGatewayFallback(monitor, error, headers, dispatcher, start, detail);
      if (fallback) return fallback;

      return { ok: false, ping: null, msg: extractFetchErrorMessage(error) };
    }
  }

  /** Sin debug descarta el body (QA-031); en debug guarda hasta 2 KB y libera el resto. */
  private async finishBody(res: { body: ReadableStream<Uint8Array> | null }, detail: CheckDetail | undefined, start: number): Promise<void> {
    if (!detail) {
      await discardResponseBody(res);
      return;
    }
    const { text, truncated } = await readBodySnippet(res, DEBUG_BODY_SNIPPET_BYTES);
    (detail.response as Record<string, unknown>).totalMs = Math.round(performance.now() - start);
    detail.body = { snippet: text, truncated };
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
    dispatcher: Agent | undefined,
    start: number,
    detail?: CheckDetail,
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
      if (res.status >= 400) return null;
      fallbackTrace.usedAsResult = true;
      const ping = Math.round(performance.now() - start);
      const msg = `${res.status} ${res.statusText}`.trim() +
        ` (vía ${HOST_GATEWAY_HOSTNAME}: ${monitor.target} no alcanzable directamente desde el contenedor)`;
      return { ok: true, ping, msg };
    } catch (error) {
      fallbackTrace.error = extractFetchErrorMessage(error);
      return null;
    } finally {
      clearTimeout(fallbackTimer);
    }
  }
}
