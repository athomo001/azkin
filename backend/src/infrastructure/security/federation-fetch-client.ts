// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  IFederationClient,
  PeerSponsorProofPayload,
  PeerSponsorProofStatus,
  RegisterPeerLinkInput,
  RemoteMonitorSummary,
  RemotePeerAddress,
  RequestEnrollmentInput,
  SyncedHeartbeat,
} from "../../application/ports/services/federation-client";
import { ValidationError } from "../../domain/errors/domain-error";
import { getErrorMessage } from "../../application/services/get-error-message";
import { z } from "zod";
import { FetchLike, safeFetch } from "./safe-egress";
import { OUTBOUND_REQUEST_TIMEOUT_MS, discardBody, readJsonLimited } from "./bounded-body";

/** Tope de lo que se acepta de un par: un par comprometido no puede agotar la memoria. */
const PEER_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;
const PEER_SYNC_MAX_BYTES = 16 * 1024 * 1024;

const remoteMonitorsSchema = z
  .array(
    z.object({
      id: z.string().max(64),
      name: z.string().max(500),
      type: z.string().max(32),
      target: z.string().max(2048),
      port: z.number().int().min(0).max(65535).nullish(),
      lastStatus: z.union([z.number(), z.string().max(32)]).nullish(),
      lastPing: z.number().nullish(),
    }),
  )
  .max(10_000);

const syncedHeartbeatsSchema = z
  .array(
    z.object({
      timestamp: z.iso.datetime({ offset: true }),
      status: z.number().int().min(0).max(10),
      ping: z.number().nullable(),
    }),
  )
  .max(50_000);

const sponsorProofSchema = z.object({
  unlocked: z.boolean(),
  originInstanceId: z.string().max(256).nullish(),
  token: z.string().max(8192).nullish(),
});

const errorBodySchema = z.object({ message: z.string().max(500).optional() }).catch({});

/**
 * Implementa los llamados salientes de federación. Todos corren sobre el mismo puerto que la API
 * principal del par (con o sin HTTPS nativo, según cómo tenga configurado el destino) — no hay
 * agente mTLS ni certificado de cliente: la autenticación es el secreto compartido en el header
 * `X-Federation-Secret` (ver verify-peer-secret.ts), un `fetch()` liso en todos los casos.
 *
 * QA-030: todas las llamadas usan `redirect: "error"`. `fetch()` sigue redirecciones por defecto y
 * NO quita headers personalizados al saltar a otro origen: un par comprometido (o un proxy en el
 * camino) podía redirigir la petición a otro host y capturar `X-Federation-Secret`. Entre pares la
 * URL configurada es la definitiva; una redirección se trata como error.
 */
export class FederationFetchClient implements IFederationClient {
  /** Por defecto `safeFetch`: los pares también pasan por la política de conexiones salientes. */
  constructor(private readonly fetch: FetchLike = safeFetch) {}

  async requestEnrollment(input: RequestEnrollmentInput): Promise<void> {
    const url = `${input.remoteUrl.replace(/\/$/, "")}/api/v1/federation/enrollments`;

    let res: Response;
    try {
      res = await this.fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(OUTBOUND_REQUEST_TIMEOUT_MS),
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token: input.token,
          callerLabel: input.callerLabel,
          callerUrl: input.callerUrl,
          callerSecret: input.callerSecret,
        }),
      });
    } catch (err) {
      throw new ValidationError(`No se pudo contactar la instancia remota: ${getErrorMessage(err)}`);
    }

    if (!res.ok) {
      const body = errorBodySchema.parse(await readJsonLimited(res, PEER_RESPONSE_MAX_BYTES).catch(() => ({})));
      throw new ValidationError(body.message ?? `La instancia remota rechazó el enrollment (HTTP ${res.status})`);
    }
    await discardBody(res);
  }

  async listRemoteMonitors(peer: RemotePeerAddress): Promise<RemoteMonitorSummary[]> {
    return this.peerGet(peer, "/monitors", remoteMonitorsSchema, PEER_RESPONSE_MAX_BYTES);
  }

  async syncHeartbeats(peer: RemotePeerAddress, remoteMonitorId: string, since: Date | null): Promise<SyncedHeartbeat[]> {
    const qs = new URLSearchParams({ monitorId: remoteMonitorId });
    if (since) qs.set("since", since.toISOString());
    return this.peerGet(peer, `/sync?${qs.toString()}`, syncedHeartbeatsSchema, PEER_SYNC_MAX_BYTES);
  }

  async notifyRevocation(peer: RemotePeerAddress): Promise<void> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer/notify-revocation`;
    try {
      const res = await this.fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(OUTBOUND_REQUEST_TIMEOUT_MS),
        method: "POST",
        headers: { "X-Federation-Secret": peer.secret },
      });
      await discardBody(res);
    } catch {
      // Ignorar fallos de red en el aviso saliente de revocación; el par lo detectará al recibir HTTP 401
    }
  }

  async notifyDeletion(peer: RemotePeerAddress): Promise<void> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer/notify-deletion`;
    try {
      const res = await this.fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(OUTBOUND_REQUEST_TIMEOUT_MS),
        method: "POST",
        headers: { "X-Federation-Secret": peer.secret },
      });
      await discardBody(res);
    } catch {
      // Ignorar fallos de red en el aviso saliente de eliminación; si el par vuelve a estar
      // disponible más tarde, se le puede volver a avisar re-enviando el borrado.
    }
  }

  async registerPeerLink(peer: RemotePeerAddress, input: RegisterPeerLinkInput): Promise<void> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer/links`;
    let res: Response;
    try {
      res = await this.fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(OUTBOUND_REQUEST_TIMEOUT_MS),
        method: "POST",
        headers: { "content-type": "application/json", "X-Federation-Secret": peer.secret },
        body: JSON.stringify(input),
      });
    } catch (err) {
      throw new ValidationError(`No se pudo contactar al par federado: ${getErrorMessage(err)}`);
    }
    if (!res.ok) {
      throw new ValidationError(`El par respondió con error (HTTP ${res.status}) al registrar el vínculo recíproco`);
    }
    await discardBody(res);
  }

  async notifySponsorUnlocked(peer: RemotePeerAddress, proof: PeerSponsorProofPayload): Promise<void> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer/sponsor-unlocked`;
    let res: Response;
    try {
      res = await this.fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(OUTBOUND_REQUEST_TIMEOUT_MS),
        method: "POST",
        headers: { "content-type": "application/json", "X-Federation-Secret": peer.secret },
        body: JSON.stringify(proof),
      });
    } catch (err) {
      throw new ValidationError(`No se pudo contactar al par federado: ${getErrorMessage(err)}`);
    }
    if (!res.ok) {
      throw new ValidationError(`El par respondió con error (HTTP ${res.status}) en /sponsor-unlocked`);
    }
    await discardBody(res);
  }

  async getSponsorProof(peer: RemotePeerAddress): Promise<PeerSponsorProofStatus> {
    return this.peerGet(peer, "/sponsor-proof", sponsorProofSchema, PEER_RESPONSE_MAX_BYTES);
  }

  private async peerGet<T>(peer: RemotePeerAddress, path: string, schema: z.ZodType<T>, maxBytes: number): Promise<T> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer${path}`;

    let res: Response;
    try {
      res = await this.fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(OUTBOUND_REQUEST_TIMEOUT_MS),
        headers: { "X-Federation-Secret": peer.secret },
      });
    } catch (err) {
      throw new ValidationError(`No se pudo contactar al par federado: ${getErrorMessage(err)}`);
    }
    if (!res.ok) {
      await discardBody(res);
      throw new ValidationError(`El par respondió con error (HTTP ${res.status}) en ${path}`);
    }
    let raw: unknown;
    try {
      raw = await readJsonLimited(res, maxBytes);
    } catch (err) {
      throw new ValidationError(`Respuesta inválida del par en ${path}: ${getErrorMessage(err)}`);
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(`El par devolvió datos con un formato inesperado en ${path}`);
    }
    return parsed.data;
  }
}
