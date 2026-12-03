// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { ResetPasswordUseCase } from "./reset-password.usecase";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IPasswordHasher } from "../../ports/services/security";
import { ValidationError } from "../../../domain/errors/domain-error";

const TOKEN = "token-de-recuperacion";

/** Una cuenta con un token vigente; `consume` cede el turno como una escritura real. */
function makeUsers(role: "admin" | "viewer" = "viewer") {
  let storedHash: string | null = crypto.createHash("sha256").update(TOKEN).digest("hex");
  const changes: string[] = [];
  const users = {
    findRoleByValidResetToken: async (hash: string) => (hash === storedHash ? role : null),
    consumePasswordResetToken: async (hash: string) => {
      await new Promise((resolve) => setImmediate(resolve));
      if (hash !== storedHash) return null;
      storedHash = null;
      return { id: "user-1" };
    },
    changePassword: async (_id: string, passwordHash: string) => {
      changes.push(passwordHash);
      return true;
    },
  } as unknown as IUserRepository;
  return { users, changes };
}

const hasher: IPasswordHasher = { hash: async (p) => `hashed:${p}`, compare: async () => true };
const auditLog = { record: async () => undefined } as unknown as IAuditLogRepository;

test("ResetPasswordUseCase cambia la contraseña con un token vigente", async () => {
  const { users, changes } = makeUsers();
  await new ResetPasswordUseCase(users, hasher, auditLog).execute({ token: TOKEN, newPassword: "NuevaClave123" });
  assert.deepEqual(changes, ["hashed:NuevaClave123"]);
});

test("QA-043: el token de recuperación sirve una sola vez, aun con peticiones simultáneas", async () => {
  const { users, changes } = makeUsers();
  const useCase = new ResetPasswordUseCase(users, hasher, auditLog);

  const results = await Promise.allSettled([
    useCase.execute({ token: TOKEN, newPassword: "ClaveDelAtacante1" }),
    useCase.execute({ token: TOKEN, newPassword: "ClaveLegitima22" }),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason instanceof ValidationError);
  assert.equal(changes.length, 1);
});

test("QA-050: la contraseña nueva de un admin exige 12 caracteres y, si no cumple, el enlace sigue sirviendo", async () => {
  const { users, changes } = makeUsers("admin");
  const useCase = new ResetPasswordUseCase(users, hasher, auditLog);
  await assert.rejects(useCase.execute({ token: TOKEN, newPassword: "Corta123" }), /12 caracteres/);
  await useCase.execute({ token: TOKEN, newPassword: "UnaClaveLarga123" });
  assert.deepEqual(changes, ["hashed:UnaClaveLarga123"]);
});
