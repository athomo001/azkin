// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

export interface EdgeResponseLike {
  status: number;
  headers: Headers | Record<string, string | string[] | undefined>;
}

function normalizeHeaders(headers: EdgeResponseLike["headers"]): {
  map: Record<string, string>;
  cookies: string;
} {
  const map: Record<string, string> = {};
  const cookieParts: string[] = [];

  if (typeof (headers as Headers).forEach === "function") {
    const h = headers as Headers;
    h.forEach((value, name) => {
      map[name.toLowerCase()] = value;
    });
    if (typeof h.getSetCookie === "function") {
      cookieParts.push(...h.getSetCookie());
    } else if (map["set-cookie"]) {
      cookieParts.push(map["set-cookie"]);
    }
  } else {
    for (const [key, raw] of Object.entries(headers)) {
      if (raw === undefined) continue;
      const lower = key.toLowerCase();
      if (Array.isArray(raw)) {
        map[lower] = raw.join(", ");
        if (lower === "set-cookie") cookieParts.push(...raw);
      } else {
        map[lower] = raw;
        if (lower === "set-cookie") cookieParts.push(raw);
      }
    }
  }

  return { map, cookies: cookieParts.join("; ").toLowerCase() };
}

/**
 * Identifica de forma pasiva qué WAF, CDN o proxy inverso se interpone delante de un monitor HTTP
 * a partir de las cabeceras y cookies de la respuesta (sin peticiones adicionales).
 */
export function detectEdgeProvider(res: EdgeResponseLike): string | null {
  const { map: h, cookies } = normalizeHeaders(res.headers);
  const server = (h["server"] ?? "").toLowerCase();
  const via = (h["via"] ?? "").toLowerCase();
  const xCdn = (h["x-cdn"] ?? "").toLowerCase();
  const xCache = (h["x-cache"] ?? "").toLowerCase();
  const xServedBy = (h["x-served-by"] ?? "").toLowerCase();

  // Cloudflare (con distinción cuando bloquea con reto/mitigación WAF)
  if (
    h["cf-ray"] !== undefined ||
    h["cf-cache-status"] !== undefined ||
    h["cf-mitigated"] !== undefined ||
    server === "cloudflare" ||
    server.includes("cloudflare")
  ) {
    const mitigated = (h["cf-mitigated"] ?? "").toLowerCase().includes("challenge");
    const blocked = mitigated || res.status === 403 || res.status === 429 || res.status === 503;
    return blocked ? "Cloudflare (WAF)" : "Cloudflare";
  }

  // Imperva / Incapsula
  if (
    h["x-iinfo"] !== undefined ||
    xCdn.includes("imperva") ||
    xCdn.includes("incapsula") ||
    server.includes("incapsula") ||
    cookies.includes("incap_ses_") ||
    cookies.includes("visid_incap_") ||
    cookies.includes("reese84")
  ) {
    return "Imperva (Incapsula)";
  }

  // Sucuri CloudProxy
  if (h["x-sucuri-id"] !== undefined || h["x-sucuri-cache"] !== undefined || server.includes("sucuri")) {
    return "Sucuri";
  }

  // AppTrana / Indusface WAAP
  if (
    h["x-indusface-waf"] !== undefined ||
    Object.keys(h).some((k) => k.startsWith("x-apptrana")) ||
    server.includes("apptrana") ||
    server.includes("indusface")
  ) {
    return "AppTrana WAAP";
  }

  // Akamai
  if (
    h["x-akamai-transformed"] !== undefined ||
    h["akamai-grn"] !== undefined ||
    h["akamai-origin-hop"] !== undefined ||
    h["x-akamai-session-info"] !== undefined ||
    server.includes("akamaighost") ||
    server.includes("akamai") ||
    xCache.includes("akamaighost") ||
    xCache.includes("akamaiedge")
  ) {
    return "Akamai";
  }

  // Amazon CloudFront / AWS WAF
  if (h["x-amzn-waf-action"] !== undefined || cookies.includes("awswaf")) {
    return h["x-amz-cf-id"] !== undefined ? "CloudFront / AWS WAF" : "AWS WAF";
  }
  if (
    h["x-amz-cf-id"] !== undefined ||
    h["x-amz-cf-pop"] !== undefined ||
    via.includes("cloudfront") ||
    server === "cloudfront"
  ) {
    return "Amazon CloudFront";
  }

  // DigitalOcean App Platform / Spaces CDN
  if (
    h["x-do-app-origin"] !== undefined ||
    h["x-do-orig-status"] !== undefined ||
    h["x-do-edge"] !== undefined ||
    via.includes("digitalocean") ||
    xServedBy.includes("digitalocean")
  ) {
    return "DigitalOcean";
  }

  // Azure Front Door
  if (h["x-azure-ref"] !== undefined || h["x-fd-healthprobe"] !== undefined) {
    return "Azure Front Door";
  }

  // Fastly
  if (
    h["fastly-restarts"] !== undefined ||
    h["x-fastly-request-id"] !== undefined ||
    h["fastly-io-info"] !== undefined ||
    /\bcache-[a-z0-9-]+\b/.test(xServedBy)
  ) {
    return "Fastly";
  }

  // Vercel Edge
  if (h["x-vercel-id"] !== undefined || h["x-vercel-cache"] !== undefined || server === "vercel") {
    return "Vercel";
  }

  // Netlify
  if (h["x-nf-request-id"] !== undefined || server === "netlify") {
    return "Netlify";
  }

  // BunnyCDN
  if (
    server.includes("bunnycdn") ||
    h["cdn-pullzone"] !== undefined ||
    h["cdn-uid"] !== undefined ||
    h["cdn-requestid"] !== undefined
  ) {
    return "BunnyCDN";
  }

  // F5 BIG-IP / ASM
  if (
    h["x-wa-info"] !== undefined ||
    server.includes("bigip") ||
    cookies.includes("bigipserver") ||
    /\bts01[a-z0-9]*=/.test(cookies)
  ) {
    return "F5 BIG-IP / WAF";
  }

  // Fortinet FortiWeb
  if (server.includes("fortiweb") || cookies.includes("fortiwafsid")) {
    return "Fortinet FortiWeb";
  }

  // Barracuda WAF
  if (server.includes("barracuda") || cookies.includes("barra_counter_session")) {
    return "Barracuda WAF";
  }

  // DDoS-Guard
  if (server.includes("ddos-guard")) {
    return "DDoS-Guard";
  }

  // ArvanCloud
  if (server.includes("arvancloud") || h["ar-sid"] !== undefined || h["ar-cache"] !== undefined) {
    return "ArvanCloud";
  }

  // Google Cloud CDN / Frontend
  if (/\bgoogle\b/.test(via) || server === "google frontend" || server === "gws" || h["x-goog-generation"] !== undefined) {
    return "Google Cloud CDN";
  }

  // StackPath / Highwinds
  if (h["x-sp-edge-host"] !== undefined || h["x-sp-cache"] !== undefined || h["x-hw"] !== undefined) {
    return "StackPath";
  }

  return null;
}
