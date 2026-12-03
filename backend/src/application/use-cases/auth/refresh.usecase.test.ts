// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { RefreshUseCase } from "./refresh.usecase";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IAuditLogRepository, RecordAuditLogData } from "../../ports/repositories/audit-log-repository";
import { IUser } from "../../../domain/entities/user";
import { AccountBlockedError, UnauthorizedError } from "../../../domain/errors/domain-error";
import { AuthSessionService, REFRESH_REUSE_GRACE_MS } from "../../services/auth-sessions";
import { JwtTokenService } from "../../../infrastructure/security/jwt-token-service";
import { InMemoryAuthSessionRepository } from "../../../test-support/in-memory-auth-session-repository";

const SECRET = "s".repeat(32);

function makeUser(overrides: Partial<IUser> = {}): IUser {
  return {
    id: "user-1",
    email: "admin@azkin.test",
    username: "admin",
    passwordHash: "hashed",
    role: "admin",
    permissions: [],
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup(user: IUser | null = makeUser()) {
  let now = new Date("2026-12-01T12:00:00Z");
  const clock = () => now;
  const tokens = new JwtTokenService(SECRET, 7200);
  const repo = new InMemoryAuthSessionRepository(clock);
  const sessions = new AuthSessionService(tokens, repo, clock);
  const audit: RecordAuditLogData[] = [];
  const auditLog = { record: async (data: RecordAuditLogData) => audit.push(data) } as unknown as IAuditLogRepository;
  const users = { findById: async () => user } as unknown as IUserRepository;
  const useCase = new RefreshUseCase(users, tokens, sessions, auditLog);
  return {
    useCase,
    sessions,
    repo,
    audit,
    tokens,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

test("RefreshUseCase rota el refresh token y conserva la sesión", async () => {
  const { useCase, sessions, tokens } = setup();
  const login = await sessions.start(makeUser());

  const result = await useCase.execute({ token: login.refreshToken });

  const before = tokens.verify(login.refreshToken, "refresh");
  const after = tokens.verify(result.refreshToken, "refresh");
  assert.equal(after.sessionId, before.sessionId);
  assert.notEqual(after.jti, before.jti, "el refresh token debe rotar");
  assert.equal(tokens.verify(result.token, "access").sessionId, before.sessionId);
  assert.equal(result.user.username, "admin", "el refresh devuelve el mismo usuario que el login");
});

test("QA-041: reusar un refresh token ya rotado revoca la sesión y queda en la auditoría", async () => {
  const { useCase, sessions, repo, audit, advance } = setup();
  const login = await sessions.start(makeUser());
  const rotated = await useCase.execute({ token: login.refreshToken });

  advance(REFRESH_REUSE_GRACE_MS + 1);
  await assert.rejects(() => useCase.execute({ token: login.refreshToken }), UnauthorizedError);

  assert.equal(repo.sessions.size, 0, "la sesión se revocó");
  assert.equal(audit.at(-1)?.action, "REFRESH_TOKEN_REUSE");
  await assert.rejects(() => useCase.execute({ token: rotated.refreshToken }), UnauthorizedError, "el token vigente también muere");
});

test("QA-041: dentro del margen, el token anterior sirve (pestañas que renuevan a la vez)", async () => {
  const { useCase, sessions, repo, tokens } = setup();
  const login = await sessions.start(makeUser());
  const first = await useCase.execute({ token: login.refreshToken });

  const second = await useCase.execute({ token: login.refreshToken });

  assert.equal(repo.sessions.size, 1);
  assert.equal(tokens.verify(second.refreshToken, "refresh").jti, tokens.verify(first.refreshToken, "refresh").jti);
});

test("QA-041: tras el logout, el refresh token ya no renueva", async () => {
  const { useCase, sessions, tokens } = setup();
  const login = await sessions.start(makeUser());
  await sessions.end(tokens.verify(login.refreshToken, "refresh").sessionId!);
  await assert.rejects(() => useCase.execute({ token: login.refreshToken }), UnauthorizedError);
});

test("QA-041: un refresh token anterior a las sesiones se canjea una sola vez", async () => {
  const { useCase, repo, audit, advance } = setup();
  const legacy = jwt.sign({ sub: "user-1", role: "admin", typ: "refresh", tv: 0 }, SECRET, { algorithm: "HS256", expiresIn: 3600 });

  const migrated = await useCase.execute({ token: legacy });
  assert.ok(migrated.refreshToken);
  assert.equal(repo.sessions.size, 1);

  // Otra pestaña con la misma cookie dentro del margen: recibe la misma sesión, no una nueva.
  await useCase.execute({ token: legacy });
  assert.equal(repo.sessions.size, 1);

  advance(REFRESH_REUSE_GRACE_MS + 1);
  await assert.rejects(() => useCase.execute({ token: legacy }), UnauthorizedError);
  assert.equal(audit.at(-1)?.action, "REFRESH_TOKEN_REUSE");
});

test("RefreshUseCase lanza AccountBlockedError si la cuenta fue bloqueada desde el último login", async () => {
  const { useCase, sessions } = setup(makeUser({ isBlocked: true }));
  const login = await sessions.start(makeUser());
  await assert.rejects(() => useCase.execute({ token: login.refreshToken }), AccountBlockedError);
});

test("RefreshUseCase lanza UnauthorizedError si el usuario ya no existe", async () => {
  const { useCase, sessions } = setup(null);
  const login = await sessions.start(makeUser());
  await assert.rejects(() => useCase.execute({ token: login.refreshToken }), UnauthorizedError);
});

test("QA-004: RefreshUseCase rechaza un refresh token emitido antes de un cambio de contraseña", async () => {
  const { useCase, sessions } = setup(makeUser({ tokenVersion: 2 }));
  const login = await sessions.start(makeUser({ tokenVersion: 1 }));
  await assert.rejects(() => useCase.execute({ token: login.refreshToken }), UnauthorizedError);
});

test("RefreshUseCase rechaza un token inválido", async () => {
  const { useCase } = setup();
  await assert.rejects(() => useCase.execute({ token: "no-es-un-jwt" }), UnauthorizedError);
});

test("QA-018: una sesión TV emite el access token con la duración normal y solo el refresh dura 1 año", async () => {
  const user = makeUser({ isTvSessionEnabled: true });
  const { useCase, sessions } = setup(user);
  const login = await sessions.start(user);
  const result = await useCase.execute({ token: login.refreshToken });
  const access = jwt.decode(result.token) as { iat: number; exp: number };
  const refresh = jwt.decode(result.refreshToken) as { iat: number; exp: number };
  assert.equal(access.exp - access.iat, 7200);
  assert.equal(refresh.exp - refresh.iat, 365 * 24 * 60 * 60);
});
