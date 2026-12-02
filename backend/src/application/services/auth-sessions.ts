// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import crypto from "crypto";
import { IUser } from "../../domain/entities/user";
import { IAuthSession } from "../../domain/entities/auth-session";
import { IAuthSessionRepository } from "../ports/repositories/auth-session-repository";
import { ITokenService } from "../ports/services/security";
import { REFRESH_TOKEN_EXPIRES_IN_SECONDS, TV_SESSION_EXPIRES_IN_SECONDS } from "./session-tokens";

/**
 * Margen en el que el `jti` anterior a una rotación sigue sirviendo. Dos pestañas que recargan a
 * la vez mandan el mismo refresh token: sin margen, la segunda parecería un token robado y se
 * cerraría la sesión del usuario legítimo.
 */
export const REFRESH_REUSE_GRACE_MS = 30_000;

export interface SessionMeta {
  userAgent?: string | null;
  ip?: string | null;
}

export interface IssuedSession {
  token: string;
  refreshToken: string;
}

export type RenewOutcome =
  | { kind: "renewed"; session: IssuedSession }
  /** El `jti` no es el vigente ni el anterior dentro del margen: la sesión se revocó. */
  | { kind: "reused" }
  | { kind: "closed" };

const MAX_USER_AGENT_LENGTH = 256;

function newJti(): string {
  return crypto.randomUUID();
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Ciclo de vida de las sesiones (QA-041): login, rotación del refresh token con detección de
 * reuso, canje único de refresh tokens anteriores a las sesiones, y cierre.
 */
export class AuthSessionService {
  constructor(
    private readonly tokens: ITokenService,
    private readonly sessions: IAuthSessionRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async start(user: IUser, meta: SessionMeta = {}): Promise<IssuedSession> {
    const issued = await this.create(user, meta);
    if (!issued) throw new Error("No se pudo crear la sesión");
    return issued;
  }

  /**
   * Convierte un refresh token emitido antes de las sesiones en una sesión. Cada token se canjea
   * una sola vez (se guarda su hash): devuelve null si ya se usó fuera del margen.
   */
  async startFromLegacy(user: IUser, legacyRefreshToken: string, meta: SessionMeta = {}): Promise<IssuedSession | null> {
    const legacyHash = hashToken(legacyRefreshToken);
    const created = await this.create(user, meta, legacyHash);
    if (created) return created;
    // Ya canjeado: dentro del margen es otra pestaña renovando a la vez, recibe la misma sesión.
    const existing = await this.sessions.findActiveByLegacyTokenHash(legacyHash);
    if (existing && existing.userId === user.id && this.now().getTime() - existing.createdAt.getTime() <= REFRESH_REUSE_GRACE_MS) {
      return this.sign(user, existing.id, existing.currentJti);
    }
    return null;
  }

  async renew(user: IUser, sessionId: string, presentedJti: string): Promise<RenewOutcome> {
    let session = await this.sessions.findActiveById(sessionId);
    if (!session || session.userId !== user.id) return { kind: "closed" };

    if (presentedJti === session.currentJti) {
      const jti = newJti();
      const rotated = await this.sessions.rotate(session.id, presentedJti, jti, this.expiresAt(user));
      if (rotated) return { kind: "renewed", session: this.sign(user, rotated.id, jti) };
      // Otra petición rotó en el medio: se evalúa contra el estado nuevo.
      session = await this.sessions.findActiveById(sessionId);
      if (!session) return { kind: "closed" };
    }

    if (this.isWithinGrace(session, presentedJti)) {
      return { kind: "renewed", session: this.sign(user, session.id, session.currentJti) };
    }

    await this.sessions.delete(session.id);
    return { kind: "reused" };
  }

  /** true si la sesión existe, no venció y pertenece a `userId`. Lo consultan authGuard y los sockets. */
  async isActive(sessionId: string | undefined, userId: string): Promise<boolean> {
    if (!sessionId) return false;
    const session = await this.sessions.findActiveById(sessionId);
    return !!session && session.userId === userId;
  }

  async end(sessionId: string): Promise<void> {
    await this.sessions.delete(sessionId);
  }

  async endAll(userId: string): Promise<number> {
    return this.sessions.deleteAllForUser(userId);
  }

  private async create(user: IUser, meta: SessionMeta, legacyTokenHash?: string): Promise<IssuedSession | null> {
    const jti = newJti();
    const session = await this.sessions.create({
      userId: user.id,
      currentJti: jti,
      expiresAt: this.expiresAt(user),
      userAgent: meta.userAgent ? meta.userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
      ip: meta.ip ?? null,
      legacyTokenHash,
    });
    if (!session) return null;
    return this.sign(user, session.id, jti);
  }

  private isWithinGrace(session: IAuthSession, presentedJti: string): boolean {
    return (
      presentedJti === session.previousJti &&
      session.rotatedAt !== null &&
      this.now().getTime() - session.rotatedAt.getTime() <= REFRESH_REUSE_GRACE_MS
    );
  }

  private refreshTtlSeconds(user: IUser): number {
    return user.isTvSessionEnabled ? TV_SESSION_EXPIRES_IN_SECONDS : REFRESH_TOKEN_EXPIRES_IN_SECONDS;
  }

  private expiresAt(user: IUser): Date {
    return new Date(this.now().getTime() + this.refreshTtlSeconds(user) * 1000);
  }

  private sign(user: IUser, sessionId: string, jti: string): IssuedSession {
    const common = {
      userId: user.id,
      role: user.role,
      adminId: user.adminId,
      permissions: user.permissions,
      tokenVersion: user.tokenVersion ?? 0,
      sessionId,
    };
    return {
      token: this.tokens.sign({ ...common, type: "access" }),
      refreshToken: this.tokens.sign({ ...common, type: "refresh", jti, expiresInSeconds: this.refreshTtlSeconds(user) }),
    };
  }
}
