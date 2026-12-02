// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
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
import { FetchLike, safeFetch } from "./safe-egress";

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
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new ValidationError(body.message ?? `La instancia remota rechazó el enrollment (HTTP ${res.status})`);
    }
  }

  async listRemoteMonitors(peer: RemotePeerAddress): Promise<RemoteMonitorSummary[]> {
    return this.peerGet(peer, "/monitors");
  }

  async syncHeartbeats(peer: RemotePeerAddress, remoteMonitorId: string, since: Date | null): Promise<SyncedHeartbeat[]> {
    const qs = new URLSearchParams({ monitorId: remoteMonitorId });
    if (since) qs.set("since", since.toISOString());
    return this.peerGet(peer, `/sync?${qs.toString()}`);
  }

  async notifyRevocation(peer: RemotePeerAddress): Promise<void> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer/notify-revocation`;
    try {
      await this.fetch(url, {
        redirect: "error",
        method: "POST",
        headers: { "X-Federation-Secret": peer.secret },
      });
    } catch {
      // Ignorar fallos de red en el aviso saliente de revocación; el par lo detectará al recibir HTTP 401
    }
  }

  async notifyDeletion(peer: RemotePeerAddress): Promise<void> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer/notify-deletion`;
    try {
      await this.fetch(url, {
        redirect: "error",
        method: "POST",
        headers: { "X-Federation-Secret": peer.secret },
      });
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
  }

  async notifySponsorUnlocked(peer: RemotePeerAddress, proof: PeerSponsorProofPayload): Promise<void> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer/sponsor-unlocked`;
    let res: Response;
    try {
      res = await this.fetch(url, {
        redirect: "error",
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
  }

  async getSponsorProof(peer: RemotePeerAddress): Promise<PeerSponsorProofStatus> {
    return this.peerGet<PeerSponsorProofStatus>(peer, "/sponsor-proof");
  }

  private async peerGet<T>(peer: RemotePeerAddress, path: string): Promise<T> {
    const url = `${peer.remoteUrl.replace(/\/$/, "")}/api/v1/federation/peer${path}`;

    let res: Response;
    try {
      res = await this.fetch(url, { redirect: "error", headers: { "X-Federation-Secret": peer.secret } });
    } catch (err) {
      throw new ValidationError(`No se pudo contactar al par federado: ${getErrorMessage(err)}`);
    }
    if (!res.ok) {
      throw new ValidationError(`El par respondió con error (HTTP ${res.status}) en ${path}`);
    }
    return (await res.json()) as T;
  }
}
