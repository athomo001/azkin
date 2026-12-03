// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { Request, Response } from "express";
import { makeAuthGuard } from "./auth-guard";
import { ITokenService } from "../../../application/ports/services/security";
import { IUserRepository } from "../../../application/ports/repositories/user-repository";
import { IUser } from "../../../domain/entities/user";
import { UnauthorizedError } from "../../../domain/errors/domain-error";
import { AuthSessionService } from "../../../application/services/auth-sessions";

/** Sesiones: activa salvo que se indique lo contrario. */
function makeSessions(active = true): AuthSessionService {
  return { isActive: async () => active } as unknown as AuthSessionService;
}

function makeTokens(
  payload: { userId: string; role: string; adminId?: string; permissions?: IUser["permissions"]; tokenVersion?: number } | null,
): ITokenService {
  return {
    sign: () => "fake-jwt",
    verify: () => {
      if (!payload) throw new UnauthorizedError("Token inválido o expirado");
      return { tokenVersion: 0, ...payload };
    },
  };
}

function makeUsers(user: IUser | null): IUserRepository {
  return { findById: async () => user } as unknown as IUserRepository;
}

function makeUser(overrides: Partial<IUser> = {}): IUser {
  return {
    id: "user-1",
    email: "admin@azkin.test",
    passwordHash: "hashed",
    role: "admin",
    permissions: [],
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeReq(authorization?: string): Request {
  return { headers: { authorization } } as unknown as Request;
}

test("makeAuthGuard deja pasar un token válido de una cuenta no bloqueada", async () => {
  const guard = makeAuthGuard(makeTokens({ userId: "user-1", role: "admin" }), makeUsers(makeUser()), makeSessions());
  const req = makeReq("Bearer valid-token");
  let nextError: unknown = "not-called";

  await guard(req, {} as Response, (err?: unknown) => {
    nextError = err;
  });

  assert.equal(nextError, undefined);
  assert.equal(req.userId, "user-1");
  assert.equal(req.userRole, "admin");
});

test("makeAuthGuard rechaza un token de una cuenta bloqueada (AZ-054)", async () => {
  const guard = makeAuthGuard(
    makeTokens({ userId: "user-1", role: "admin" }),
    makeUsers(makeUser({ isBlocked: true })), makeSessions());
  const req = makeReq("Bearer valid-token");
  let nextError: unknown;

  await guard(req, {} as Response, (err?: unknown) => {
    nextError = err;
  });

  assert.ok(nextError instanceof UnauthorizedError);
});

test("makeAuthGuard rechaza un token cuya cuenta ya no existe", async () => {
  const guard = makeAuthGuard(makeTokens({ userId: "user-1", role: "admin" }), makeUsers(null), makeSessions());
  const req = makeReq("Bearer valid-token");
  let nextError: unknown;

  await guard(req, {} as Response, (err?: unknown) => {
    nextError = err;
  });

  assert.ok(nextError instanceof UnauthorizedError);
});

test("makeAuthGuard rechaza una request sin header Authorization", async () => {
  const guard = makeAuthGuard(makeTokens(null), makeUsers(makeUser()), makeSessions());
  const req = makeReq(undefined);
  let nextError: unknown;

  await guard(req, {} as Response, (err?: unknown) => {
    nextError = err;
  });

  assert.ok(nextError instanceof UnauthorizedError);
});

test("QA-004: makeAuthGuard rechaza un token emitido antes del último cambio de contraseña", async () => {
  const guard = makeAuthGuard(
    makeTokens({ userId: "user-1", role: "admin", tokenVersion: 0 }),
    makeUsers(makeUser({ tokenVersion: 1 })), makeSessions());
  const req = makeReq("Bearer valid-token");
  let nextError: unknown;

  await guard(req, {} as Response, (err?: unknown) => {
    nextError = err;
  });

  assert.ok(nextError instanceof UnauthorizedError);
});

test("QA-018: makeAuthGuard toma rol y permisos de la BD, no de los claims del token", async () => {
  // El token dice "all", pero el Admin ya le recortó el acceso al viewer a un solo grupo.
  const guard = makeAuthGuard(
    makeTokens({ userId: "viewer-1", role: "viewer", adminId: "admin-1", permissions: [{ type: "all" }] }),
    makeUsers(makeUser({ id: "viewer-1", role: "viewer", adminId: "admin-1", permissions: [{ type: "group", value: "Netics" }] })), makeSessions());
  const req = makeReq("Bearer valid-token");
  let nextError: unknown = "not-called";

  await guard(req, {} as Response, (err?: unknown) => {
    nextError = err;
  });

  assert.equal(nextError, undefined);
  assert.equal(req.userRole, "viewer");
  assert.equal(req.adminId, "admin-1");
  assert.deepEqual(req.permissions, [{ type: "group", value: "Netics" }]);
});

test("QA-041: makeAuthGuard rechaza un access token cuya sesión fue cerrada", async () => {
  const guard = makeAuthGuard(makeTokens({ userId: "user-1", role: "admin" }), makeUsers(makeUser()), makeSessions(false));
  let nextError: unknown;
  await guard(makeReq("Bearer valid-token"), {} as Response, (err?: unknown) => {
    nextError = err;
  });
  assert.ok(nextError instanceof UnauthorizedError);
});
