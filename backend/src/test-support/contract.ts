// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import bcrypt from "bcryptjs";
import { MongoDoc } from "../scripts/migrate-mongo/mongo-source";
import { ADMIN, CHANNEL, dataset, LINK, oid, PEER, PING, VIEWER, WEB } from "./migration-dataset";

/*
 * Contratos entre versiones (spec 10 §4, S10-06/S10-37). Los mismos pedidos se hacen contra un
 * backend 1.6.0 real (sembrado con `contractDataset(now)`) para grabar los fixtures, y contra 2.0 en
 * los tests de contrato:
 *   - federación: un par 1.x que hable con un 2.0 tiene que recibir el mismo JSON;
 *   - API de lectura (monitores, estadísticas, informes): la migración no puede cambiar lo que ve
 *     el frontend.
 */

/** Secreto compartido de la instancia federada del dataset (`PEER`). */
export const PEER_SECRET = "secreto";
/** Usuario y contraseña del admin del dataset de contrato. */
export const CONTRACT_LOGIN = { identifier: "root", password: "contrato-azkin-2026" };

/** Marcador que `runContract` reemplaza por el access token obtenido al iniciar sesión. */
const TOKEN = "{token}";

export interface ContractRequest {
  name: string;
  method: "GET" | "POST";
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface ContractResponse {
  name: string;
  method: string;
  path: string;
  status: number;
  body: unknown;
}

export type ContractKind = "federation" | "api";

export interface ContractFixture {
  kind: ContractKind;
  /** Versión del backend que respondió. */
  recordedFrom: string;
  recordedAt: string;
  /** Instante de referencia con que se sembró el dataset (ms UTC). */
  now: number;
  /** Hora del servidor al responder el primer pedido (header `Date`): el test fija su reloj ahí. */
  serverClock: number;
  responses: ContractResponse[];
}

const UNKNOWN = oid(98).toHexString();
const TIMESTAMPED = ["users", "apikeys", "notifications", "monitors", "maintenancewindows", "reportdefinitions", "federatedinstances", "federatedmonitorlinks", "backups"];
const DAY_MS = 24 * 3_600_000;

/**
 * El dataset de la migración sin lo que la migración descarta a propósito (heartbeats con estado
 * inválido, vencidos, huérfanos, repetidos en el mismo ms): eso ya lo cubren sus tests, y una 1.x
 * real no lo tiene (TTL de Mongo, estados válidos). Así 1.6.0 y 2.0 parten de los mismos datos. El
 * admin recibe una contraseña conocida para poder iniciar sesión.
 */
export function contractDataset(now: number): Record<string, MongoDoc[]> {
  const data = dataset(now);
  const monitorIds = new Set(data.monitors.map((m) => String(m._id)));
  const linkIds = new Set(data.federatedmonitorlinks.map((l) => String(l._id)));
  const fresh = (d: MongoDoc) => (d.timestamp as Date).getTime() >= now - 30 * DAY_MS;
  const validStatus = (d: MongoDoc) => typeof d.status === "number" && d.status >= 0 && d.status <= 4;
  const firstPerInstant = (key: string) => {
    const seen = new Set<string>();
    return (d: MongoDoc) => {
      const k = `${String(d[key])}@${(d.timestamp as Date).getTime()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    };
  };
  data.heartbeats = data.heartbeats.filter((d) => monitorIds.has(String(d.monitorId)) && fresh(d) && validStatus(d)).filter(firstPerInstant("monitorId"));
  data.federatedheartbeats = data.federatedheartbeats.filter((d) => linkIds.has(String(d.federatedMonitorLinkId)) && fresh(d)).filter(firstPerInstant("federatedMonitorLinkId"));
  data.users = data.users.map((u) => (String(u._id) === ADMIN.toHexString() ? { ...u, passwordHash: bcrypt.hashSync(CONTRACT_LOGIN.password, 4) } : u));
  // Mongoose (timestamps: true) siempre los escribe; el dataset de la migración omite algunos a
  // propósito, y 1.6.0 no tolera que falten al presentar la entidad.
  for (const collection of TIMESTAMPED) {
    data[collection] = (data[collection] ?? []).map((d) => {
      const createdAt = (d.createdAt as Date | undefined) ?? new Date(now - 10 * DAY_MS);
      return { ...d, createdAt, updatedAt: (d.updatedAt as Date | undefined) ?? createdAt };
    });
  }
  return data;
}

/** Federación (`/api/v1/federation/peer`). En orden: los últimos revocan al par. */
export function federationRequests(now: number): ContractRequest[] {
  const web = WEB.toHexString();
  const peer = { "x-federation-secret": PEER_SECRET };
  const sync = (query: string) => `/api/v1/federation/peer/sync${query}`;
  const at = (p: string) => `/api/v1/federation/peer${p}`;
  return [
    { name: "ping sin secreto", method: "GET", path: at("/ping") },
    { name: "ping con secreto incorrecto", method: "GET", path: at("/ping"), headers: { "x-federation-secret": "otro" } },
    { name: "ping", method: "GET", path: at("/ping"), headers: peer },
    { name: "catálogo de monitores", method: "GET", path: at("/monitors"), headers: peer },
    { name: "sync sin monitorId", method: "GET", path: sync(""), headers: peer },
    { name: "sync completo", method: "GET", path: sync(`?monitorId=${web}`), headers: peer },
    { name: "sync desde un cursor", method: "GET", path: sync(`?monitorId=${web}&since=${new Date(now - 5 * 3_600_000).toISOString()}`), headers: peer },
    { name: "sync desde el futuro", method: "GET", path: sync(`?monitorId=${web}&since=${new Date(now + 3_600_000).toISOString()}`), headers: peer },
    { name: "sync de otro monitor", method: "GET", path: sync(`?monitorId=${PING.toHexString()}`), headers: peer },
    { name: "sync de un monitor inexistente", method: "GET", path: sync(`?monitorId=${UNKNOWN}`), headers: peer },
    { name: "sync con un id inválido", method: "GET", path: sync("?monitorId=no-es-un-id"), headers: peer },
    { name: "prueba de sponsor", method: "GET", path: at("/sponsor-proof"), headers: peer },
    {
      name: "vínculo recíproco ya existente",
      method: "POST",
      path: at("/links"),
      headers: peer,
      body: { localMonitorId: web, remoteMonitorId: "abc", remoteMonitorName: "Web remota" },
    },
    {
      name: "vínculo recíproco a un monitor inexistente",
      method: "POST",
      path: at("/links"),
      headers: peer,
      body: { localMonitorId: UNKNOWN, remoteMonitorId: "xyz", remoteMonitorName: "Otro" },
    },
    { name: "vínculo recíproco sin cuerpo", method: "POST", path: at("/links"), headers: peer, body: {} },
    { name: "aviso de sponsor inválido", method: "POST", path: at("/sponsor-unlocked"), headers: peer, body: {} },
    { name: "aviso de revocación", method: "POST", path: at("/notify-revocation"), headers: peer, body: {} },
    { name: "ping después de revocar", method: "GET", path: at("/ping"), headers: peer },
  ];
}

/** API de lectura del frontend, como admin. Todo GET: el estado no cambia entre pedidos. */
export function apiRequests(): ContractRequest[] {
  const web = WEB.toHexString();
  const auth = { authorization: `Bearer ${TOKEN}` };
  const get = (name: string, path: string, headers: Record<string, string> | null = auth): ContractRequest => ({ name, method: "GET", path: `/api/v1${path}`, headers: headers ?? undefined });
  const week = 7 * DAY_MS;
  return [
    get("monitores sin sesión", "/monitors", null),
    get("monitores", "/monitors"),
    get("exportación de monitores", "/monitors/export"),
    get("historial 24 h", `/stats/monitor/${web}/history`),
    get("historial 7 días", `/stats/monitor/${web}/history?durationMs=${week}`),
    get("historial de otro monitor", `/stats/monitor/${PING.toHexString()}/history`),
    get("historial de un monitor inexistente", `/stats/monitor/${UNKNOWN}/history`),
    get("historial con un id inválido", "/stats/monitor/no-es-un-id/history"),
    get("eventos del monitor", `/stats/monitor/${web}/events`),
    get("eventos del monitor, 7 días", `/stats/monitor/${web}/events?durationMs=${week}`),
    get("flapping del monitor", `/stats/monitor/${web}/flapping`),
    get("grupos", "/stats/groups"),
    get("resumen del grupo", "/stats/groups/core/overview"),
    get("eventos del grupo", "/stats/groups/core/events"),
    get("resumen de un grupo inexistente", "/stats/groups/no-existe/overview"),
    get("eventos recientes", "/stats/recent"),
    get("informes", "/reports"),
  ];
}

const KNOWN_IDS = new Set([ADMIN, VIEWER, CHANNEL, WEB, PING, PEER, LINK].map((id) => id.toHexString()));

/** Campos que valen "la hora del servidor al responder": no se pueden comparar al milisegundo. */
const SERVER_NOW_KEYS = new Set(["exportedAt"]);

/**
 * Quita lo que cambia en cada corrida: IDs que crea el servidor (los del dataset quedan) y campos
 * con la hora de la respuesta.
 */
export function normalize(value: unknown): unknown {
  if (typeof value === "string") return /^[0-9a-f]{24}$/.test(value) && !KNOWN_IDS.has(value) && value !== UNKNOWN && !value.startsWith("6000000000") ? "<id nuevo>" : value;
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SERVER_NOW_KEYS.has(k) && typeof v === "string" ? "<ahora>" : normalize(v)]));
  }
  return value;
}

export interface ContractRun {
  responses: ContractResponse[];
  /** Hora del servidor (header `Date`) al primer pedido. */
  serverClock: number;
}

/** Ejecuta los pedidos contra `baseUrl` (raíz del backend). Para `api`, primero inicia sesión. */
export async function runContract(baseUrl: string, kind: ContractKind, now: number): Promise<ContractRun> {
  let token = "";
  if (kind === "api") {
    const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(CONTRACT_LOGIN),
    });
    const body = (await login.json()) as { token?: string };
    if (!login.ok || !body.token) throw new Error(`No se pudo iniciar sesión (${login.status}): ${JSON.stringify(body)}`);
    token = body.token;
  }

  const responses: ContractResponse[] = [];
  let serverClock = 0;
  for (const req of kind === "api" ? apiRequests() : federationRequests(now)) {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers ?? {})) headers[k] = v.replace(TOKEN, token);
    if (req.body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(baseUrl + req.path, {
      method: req.method,
      headers,
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
    });
    if (!serverClock) serverClock = Date.parse(res.headers.get("date") ?? "") || Date.now();
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Respuesta no JSON: queda como texto.
    }
    responses.push({ name: req.name, method: req.method, path: req.path, status: res.status, body: normalize(body) });
  }
  return { responses, serverClock };
}
