// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { RegisterUseCase } from "./register.usecase";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IPasswordHasher } from "../../ports/services/security";
import { ForbiddenError } from "../../../domain/errors/domain-error";
import { IUser } from "../../../domain/entities/user";
import { AuthSessionService } from "../../services/auth-sessions";
import { JwtTokenService } from "../../../infrastructure/security/jwt-token-service";
import { InMemoryAuthSessionRepository } from "../../../test-support/in-memory-auth-session-repository";

/** Usuarios en memoria. `create` cede el turno antes de guardar, como una escritura real a Mongo. */
function makeUsers(initialAdmins = 0) {
  const admins: IUser[] = [];
  let nextId = 1;
  const make = (email: string): IUser => ({
    id: String(nextId++).padStart(24, "0"),
    email,
    passwordHash: "hashed",
    role: "admin",
    permissions: [],
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  for (let i = 0; i < initialAdmins; i++) admins.push(make(`existente${i}@azkin.test`));
  const users = {
    countAdmins: async () => admins.length,
    findByEmail: async (email: string) => admins.find((a) => a.email === email) ?? null,
    create: async ({ email }: { email: string }) => {
      const user = make(email);
      await new Promise((resolve) => setImmediate(resolve));
      admins.push(user);
      return user;
    },
    findAllAdmins: async () => [...admins],
    deleteAdmin: async (id: string) => {
      const index = admins.findIndex((a) => a.id === id);
      if (index >= 0) admins.splice(index, 1);
      return index >= 0;
    },
  } as unknown as IUserRepository;
  return { users, admins };
}

const hasher: IPasswordHasher = { hash: async (p) => p, compare: async () => true };

function makeUseCase(users: IUserRepository): RegisterUseCase {
  const sessions = new AuthSessionService(new JwtTokenService("s".repeat(32), 7200), new InMemoryAuthSessionRepository());
  return new RegisterUseCase(users, hasher, sessions);
}

test("RegisterUseCase rechaza el registro si ya existe un admin (auto-bootstrap)", async () => {
  const { users } = makeUsers(1);
  await assert.rejects(
    () => makeUseCase(users).execute({ email: "nuevo@azkin.test", password: "password123" }),
    ForbiddenError,
  );
});

test("RegisterUseCase permite el registro cuando no existe ningún admin todavía", async () => {
  const { users, admins } = makeUsers(0);
  const result = await makeUseCase(users).execute({ email: "nuevo@azkin.test", password: "password123" });
  assert.ok(result.token);
  assert.equal(admins.length, 1);
});

test("QA-042: dos registros simultáneos dejan un solo administrador", async () => {
  const { users, admins } = makeUsers(0);
  const useCase = makeUseCase(users);

  const results = await Promise.allSettled([
    useCase.execute({ email: "a@azkin.test", password: "password123" }),
    useCase.execute({ email: "b@azkin.test", password: "password123" }),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.ok(rejected.reason instanceof ForbiddenError);
  assert.equal(admins.length, 1);
});
