// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { LoginUseCase } from "./login.usecase";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IPasswordHasher, ITokenService, TokenClaims } from "../../ports/services/security";
import { AuthSessionService } from "../../services/auth-sessions";
import { InMemoryAuthSessionRepository } from "../../../test-support/in-memory-auth-session-repository";
import { IAuditLogRepository, RecordAuditLogData } from "../../ports/repositories/audit-log-repository";
import { IUser } from "../../../domain/entities/user";
import { IAuditLog } from "../../../domain/entities/audit-log";
import { InvalidCredentialsError, TooManyAttemptsError } from "../../../domain/errors/domain-error";
import { AttemptThrottle, LOGIN_ATTEMPT_POLICY } from "../../services/attempt-throttle";
import { InMemoryAttemptThrottleRepository } from "../../../test-support/in-memory-attempt-throttle-repository";
import { stub } from "../../../test-support/stub";

const freshThrottle = () => new AttemptThrottle(new InMemoryAttemptThrottleRepository(), LOGIN_ATTEMPT_POLICY);

function makeViewer(overrides: Partial<IUser> = {}): IUser {
  return {
    id: "viewer-1",
    email: "viewer@azkin.test",
    passwordHash: "hashed",
    role: "viewer",
    adminId: "admin-1",
    permissions: [{ type: "group", value: "Netics" }],
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeUsers(user: IUser | null): IUserRepository {
  return stub<IUserRepository>({
    create: async () => user as IUser,
    findByEmail: async () => user,
    findByIdentifier: async () => user,
    findById: async () => user,
    changePassword: async () => true,
    createViewer: async () => user as IUser,
    findAllViewers: async () => (user ? [user] : []),
    findViewerById: async () => user,
    updateViewerPermissions: async () => user as IUser,
    deleteViewer: async () => true,
    updatePreferences: async () => undefined,
  });
}

function makeHasher(matches: boolean): IPasswordHasher {
  return {
    hash: async (plain: string) => plain,
    compare: async () => matches,
  };
}

/** `tokens` es el servicio de sesiones que recibe LoginUseCase; `signedWith` guarda los claims firmados. */
function makeTokens(): { tokens: AuthSessionService; signedWith: TokenClaims[] } {
  const signedWith: TokenClaims[] = [];
  const tokenService: ITokenService = {
    sign: (claims) => {
      signedWith.push(claims);
      return "fake-jwt";
    },
    verify: () => ({ userId: "viewer-1", role: "viewer", tokenVersion: 0 }),
  };
  return { tokens: new AuthSessionService(tokenService, new InMemoryAuthSessionRepository()), signedWith };
}

function makeAuditLogSpy(): { auditLog: IAuditLogRepository; calls: RecordAuditLogData[] } {
  const calls: RecordAuditLogData[] = [];
  const auditLog = stub<IAuditLogRepository>({
    record: async (data) => {
      calls.push(data);
      return { id: "log-1", targetIds: data.targetIds ?? [], metadata: data.metadata ?? {}, createdAt: new Date(), ...data } as IAuditLog;
    },
    listRecent: async () => [],
    listAll: async () => [],
    deleteAll: async () => 0,
  });
  return { auditLog, calls };
}

test("LoginUseCase pasa los permisos del usuario al firmar el token", async () => {
  const viewer = makeViewer();
  const { tokens, signedWith } = makeTokens();
  const { auditLog } = makeAuditLogSpy();

  const useCase = new LoginUseCase(makeUsers(viewer), makeHasher(true), tokens, auditLog, freshThrottle());
  await useCase.execute({ identifier: viewer.email!, password: "whatever" });

  assert.deepEqual(signedWith[0]?.permissions, viewer.permissions, "el token debe llevar los permisos del usuario");
});

test("LoginUseCase registra LOGIN_SUCCESS con el actorId del usuario tras un login correcto", async () => {
  const viewer = makeViewer();
  const { tokens } = makeTokens();
  const { auditLog, calls } = makeAuditLogSpy();

  const useCase = new LoginUseCase(makeUsers(viewer), makeHasher(true), tokens, auditLog, freshThrottle());
  await useCase.execute({ identifier: viewer.email!, password: "correcta" });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "LOGIN_SUCCESS");
  assert.equal(calls[0].actorId, viewer.id);
});

test("LoginUseCase registra LOGIN_FAILED con actorId nulo cuando el identificador no existe", async () => {
  const { tokens } = makeTokens();
  const { auditLog, calls } = makeAuditLogSpy();

  const useCase = new LoginUseCase(makeUsers(null), makeHasher(false), tokens, auditLog, freshThrottle());
  await assert.rejects(() => useCase.execute({ identifier: "nadie@azkin.test", password: "loquesea" }));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "LOGIN_FAILED");
  assert.equal(calls[0].actorId, null);
  assert.equal(calls[0].metadata?.reason, "unknown_identifier");
  assert.equal(calls[0].metadata?.attemptedIdentifier, "na***@azkin.test", "QA-051: enmascarado, puede ser una contraseña mal puesta");
});

test("LoginUseCase registra LOGIN_FAILED con el actorId del usuario cuando la contraseña es incorrecta", async () => {
  const viewer = makeViewer();
  const { tokens } = makeTokens();
  const { auditLog, calls } = makeAuditLogSpy();

  const useCase = new LoginUseCase(makeUsers(viewer), makeHasher(false), tokens, auditLog, freshThrottle());
  await assert.rejects(() => useCase.execute({ identifier: viewer.email!, password: "incorrecta" }));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "LOGIN_FAILED");
  assert.equal(calls[0].actorId, viewer.id);
  assert.equal(calls[0].metadata?.reason, "wrong_password");
});

test("LoginUseCase registra LOGIN_BLOCKED cuando la cuenta está bloqueada", async () => {
  const viewer = makeViewer({ isBlocked: true });
  const { tokens } = makeTokens();
  const { auditLog, calls } = makeAuditLogSpy();

  const useCase = new LoginUseCase(makeUsers(viewer), makeHasher(true), tokens, auditLog, freshThrottle());
  await assert.rejects(() => useCase.execute({ identifier: viewer.email!, password: "correcta" }));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "LOGIN_BLOCKED");
  assert.equal(calls[0].actorId, viewer.id);
});

test("QA-028: con un identificador inexistente igual se ejecuta un compare de bcrypt (tiempo de respuesta parejo)", async () => {
  let compares = 0;
  const hasher: IPasswordHasher = {
    hash: async (plain: string) => `hashed:${plain}`,
    compare: async () => {
      compares++;
      return false;
    },
  };
  const { auditLog } = makeAuditLogSpy();
  const { tokens } = makeTokens();
  const useCase = new LoginUseCase(makeUsers(null), hasher, tokens, auditLog, freshThrottle());

  await assert.rejects(() => useCase.execute({ identifier: "nadie@azkin.test", password: "x" }));
  assert.equal(compares, 1);
});

test("QA-046: tras 4 fallos la cuenta queda en espera aunque la contraseña sea correcta, y el éxito reinicia el contador", async () => {
  let now = new Date("2026-12-01T10:00:00Z");
  const viewer = makeViewer();
  let passwordOk = false;
  const hasher: IPasswordHasher = { hash: async (p) => p, compare: async () => passwordOk };
  const throttle = new AttemptThrottle(new InMemoryAttemptThrottleRepository(), LOGIN_ATTEMPT_POLICY, () => now);
  const { tokens } = makeTokens();
  const { auditLog } = makeAuditLogSpy();
  const useCase = new LoginUseCase(makeUsers(viewer), hasher, tokens, auditLog, throttle);

  for (let i = 0; i < 5; i++) {
    await assert.rejects(useCase.execute({ identifier: "viewer@azkin.test", password: "x" }), InvalidCredentialsError);
  }
  passwordOk = true;
  await assert.rejects(useCase.execute({ identifier: "viewer@azkin.test", password: "ok" }), (err: unknown) => {
    assert.ok(err instanceof TooManyAttemptsError);
    assert.equal(err.retryAfterSeconds, 60);
    return true;
  });

  now = new Date(now.getTime() + 61_000);
  const result = await useCase.execute({ identifier: "viewer@azkin.test", password: "ok" });
  assert.ok(result.token);

  // Contador reiniciado: un fallo posterior no bloquea.
  passwordOk = false;
  await assert.rejects(useCase.execute({ identifier: "viewer@azkin.test", password: "x" }), InvalidCredentialsError);
});

test("QA-046: un identificador inexistente se limita igual (no revela si la cuenta existe)", async () => {
  const { tokens } = makeTokens();
  const { auditLog } = makeAuditLogSpy();
  const useCase = new LoginUseCase(makeUsers(null), makeHasher(false), tokens, auditLog, freshThrottle());
  for (let i = 0; i < 5; i++) {
    await assert.rejects(useCase.execute({ identifier: "nadie@azkin.test", password: "x" }), InvalidCredentialsError);
  }
  await assert.rejects(useCase.execute({ identifier: "nadie@azkin.test", password: "x" }), TooManyAttemptsError);
});
