// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { Server, Socket } from "socket.io";
import { HeartbeatAudience, IRealtimePublisher } from "../../application/ports/services/realtime-publisher";
import { ITokenService } from "../../application/ports/services/security";
import { IUserRepository } from "../../application/ports/repositories/user-repository";
import { isSessionStillValid } from "../../application/services/session-tokens";
import { AuthSessionService } from "../../application/services/auth-sessions";
import { filterMonitorsByPermission } from "../../application/services/monitor-access-policy";
import { IUser, IUserPermission } from "../../domain/entities/user";
import { IHeartbeat } from "../../domain/entities/heartbeat";
import { logger } from "../logger";

/** Room única de todos los Admins: comparten el pool global de monitores (spec/03 §8). */
const ADMINS_ROOM = "role:admin";
/** Cada cuánto se revalidan las sesiones de los sockets ya conectados (QA-017/QA-018). */
const SESSION_REVALIDATION_MS = 60_000;

interface SocketSession {
  userId: string;
  role: string;
  permissions: IUserPermission[];
  tokenVersion: number;
  sessionId?: string;
}

/**
 * Canal de solo lectura. Autentica cada socket por JWT **y** contra la BD, y emite:
 * - a los Admins, todo (room `role:admin`);
 * - a cada Viewer, solo los heartbeats de los monitores que tiene permitidos — mismo filtro que la
 *   API REST (`filterMonitorsByPermission`).
 *
 * QA-017: antes el viewer se unía a la room de su Admin y recibía TODOS sus heartbeats (con `msg`
 * y datos de certificados), el handshake no revisaba bloqueo/eliminación, y los eventos de
 * federación se difundían con `io.emit` a todos los sockets (viewers incluidos).
 */
export class SocketIoGateway implements IRealtimePublisher {
  private readonly revalidationTimer: NodeJS.Timeout;

  constructor(
    private readonly io: Server,
    private readonly tokens: ITokenService,
    private readonly users: IUserRepository,
    private readonly sessions: AuthSessionService,
  ) {
    this.io.use((socket, next) => {
      void this.authenticate(socket)
        .then(() => next())
        .catch(() => next(new Error("No autorizado")));
    });

    this.io.on("connection", (socket) => {
      const session = socket.data as SocketSession;
      logger.info(`Socket conectado para usuario ${session.userId} (${session.role})`);
    });

    this.revalidationTimer = setInterval(() => {
      this.revalidateSessions().catch((err: unknown) => {
        logger.warn(`[Realtime] Falló la revalidación periódica de sesiones: ${String(err)}`);
      });
    }, SESSION_REVALIDATION_MS);
    this.revalidationTimer.unref();
  }

  publishHeartbeat(monitor: HeartbeatAudience, beat: IHeartbeat): void {
    const payload = {
      monitorId: beat.monitorId,
      timestamp: beat.timestamp.toISOString(),
      status: beat.status,
      ping: beat.ping,
      msg: beat.msg,
      certExpiry: beat.certExpiry ?? null,
      certExpiryAt: beat.certExpiryAt ? beat.certExpiryAt.toISOString() : null,
      domainExpiry: beat.domainExpiry ?? null,
      isLocalNetworkDown: beat.isLocalNetworkDown ?? false,
    };
    this.io.to(ADMINS_ROOM).emit("heartbeat", payload);

    const target = { id: monitor.id, group: monitor.group ?? null };
    for (const socket of this.io.of("/").sockets.values()) {
      const session = socket.data as SocketSession;
      if (session.role !== "viewer") continue;
      if (filterMonitorsByPermission([target], "viewer", session.permissions).length > 0) {
        socket.emit("heartbeat", payload);
      }
    }
  }

  // Los eventos de federación solo interesan a los Admins (la federación es exclusiva de Admin).
  // `_userId` se conserva en la firma por compatibilidad: todos los Admins comparten el pool.
  publishFederationEnrolled(_userId: string, label: string): void {
    this.io.to(ADMINS_ROOM).emit("federation:enrolled", { label });
  }

  publishFederationLinksUpdated(_userId: string): void {
    this.io.to(ADMINS_ROOM).emit("federation:links-updated", {});
  }

  /** Detiene la revalidación periódica (tests / apagado ordenado). */
  close(): void {
    clearInterval(this.revalidationTimer);
  }

  private async authenticate(socket: Socket): Promise<void> {
    const token = this.extractToken(socket);
    const { userId, tokenVersion, sessionId } = this.tokens.verify(token, "access");
    const user = await this.users.findById(userId);
    if (!isSessionStillValid(user, tokenVersion) || !(await this.sessions.isActive(sessionId, user.id))) {
      throw new Error("Sesión inválida");
    }
    this.applySession(socket, user, tokenVersion, sessionId);
  }

  /** Guarda rol/permisos vigentes en el socket y lo ubica en la room que corresponde a su rol. */
  private applySession(socket: Socket, user: IUser, tokenVersion: number, sessionId: string | undefined): void {
    const session: SocketSession = {
      userId: user.id,
      role: user.role,
      permissions: user.permissions ?? [],
      tokenVersion,
      sessionId,
    };
    socket.data = session;
    // Con el adaptador en memoria join/leave son síncronos; con uno distribuido devuelven una
    // promesa, y un rechazo sin capturar terminaría el proceso.
    const membership = user.role === "admin" ? socket.join(ADMINS_ROOM) : socket.leave(ADMINS_ROOM);
    Promise.resolve(membership).catch((err: unknown) => {
      logger.warn(`[Realtime] No se pudo actualizar la room del socket ${socket.id}: ${String(err)}`);
    });
  }

  /**
   * Un socket conectado no vuelve a pasar por el handshake: sin esto, un viewer bloqueado,
   * eliminado, con la contraseña cambiada o con permisos recortados seguiría recibiendo datos en
   * vivo mientras mantenga la conexión abierta. Cada minuto se relee la cuenta: si la sesión ya no
   * es válida se desconecta (el cliente renueva su token y, si puede, reconecta con los permisos
   * nuevos); si sigue siendo válida, se actualizan rol y permisos en el acto.
   */
  private async revalidateSessions(): Promise<void> {
    const sockets = [...this.io.of("/").sockets.values()];
    const cache = new Map<string, IUser | null>();
    for (const socket of sockets) {
      const session = socket.data as SocketSession | undefined;
      if (!session?.userId) continue;
      try {
        if (!cache.has(session.userId)) cache.set(session.userId, await this.users.findById(session.userId));
        const user = cache.get(session.userId) ?? null;
        if (!isSessionStillValid(user, session.tokenVersion) || !(await this.sessions.isActive(session.sessionId, user.id))) {
          socket.disconnect(true);
          continue;
        }
        this.applySession(socket, user, session.tokenVersion, session.sessionId);
      } catch (error) {
        logger.warn(`[Realtime] No se pudo revalidar la sesión del socket ${socket.id}: ${String(error)}`);
      }
    }
  }

  private extractToken(socket: Socket): string {
    const fromAuth = socket.handshake.auth?.token;
    if (typeof fromAuth === "string" && fromAuth.length > 0) return fromAuth;

    const header = socket.handshake.headers.authorization;
    if (typeof header === "string" && header.startsWith("Bearer ")) {
      return header.slice("Bearer ".length);
    }

    // AZ-066: sin fallback por query string (?token=...) — el frontend nunca lo usa
    // (realtime.service.ts solo manda `auth: { token }`) y un JWT en la URL queda expuesto en
    // logs de acceso/historial del navegador, mismo riesgo que ya evita metrics-auth.ts a propósito.
    throw new Error("missing token");
  }
}
