// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { RequestPasswordResetUseCase } from "./request-password-reset.usecase";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IMailer } from "../../ports/services/mailer";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { AttemptThrottle, PASSWORD_RESET_EMAIL_POLICY } from "../../services/attempt-throttle";
import { InMemoryAttemptThrottleRepository } from "../../../test-support/in-memory-attempt-throttle-repository";
import { stub } from "../../../test-support/stub";

const freshResetThrottle = () => new AttemptThrottle(new InMemoryAttemptThrottleRepository(), PASSWORD_RESET_EMAIL_POLICY);

test("RequestPasswordResetUseCase no envía correo ni falla si el email no existe (anti-enumeración)", async () => {
  let mailSent = false;
  const users = stub<IUserRepository>({
    create: async () => {
      throw new Error("no usado");
    },
    findByEmail: async () => null,
    findByIdentifier: async () => null,
    findById: async () => null,
    changePassword: async () => true,
    countAdmins: async () => 1,
    setPasswordResetToken: async () => undefined,
    consumePasswordResetToken: async () => null,
    createViewer: async () => {
      throw new Error("no usado");
    },
    findAllViewers: async () => [],
    findViewerById: async () => null,
    updateViewerPermissions: async () => null,
    deleteViewer: async () => true,
    updatePreferences: async () => undefined,
  });
  const mailer: IMailer = {
    send: async () => {
      mailSent = true;
    },
  };
  const auditLog = stub<IAuditLogRepository>({
    record: async (data) => ({ id: "audit-1", createdAt: new Date(), ...data }),
    listRecent: async () => [],
  });

  const useCase = new RequestPasswordResetUseCase(users, mailer, auditLog, freshResetThrottle());
  await useCase.execute({ email: "no-existe@azkin.test" });

  assert.equal(mailSent, false);
});

test("QA-003: si el correo de recuperación no sale, queda registrado en la auditoría (sin fallar la request)", async () => {
  const user = { id: "user-1", email: "admin@azkin.test", role: "admin" };
  const users = {
    findByEmail: async () => user,
    setPasswordResetToken: async () => undefined,
  } as unknown as IUserRepository;
  const mailer: IMailer = {
    send: async (_input, options) => {
      assert.equal(options?.throwOnFailure, true, "debe pedir que el fallo se propague para poder auditarlo");
      throw new Error("SMTP no configurado (falta host, usuario o contraseña)");
    },
  };
  const actions: string[] = [];
  const auditLog = {
    record: async (data: { action: string }) => {
      actions.push(data.action);
      return { id: "audit", createdAt: new Date(), ...data };
    },
    listRecent: async () => [],
  } as unknown as IAuditLogRepository;

  await new RequestPasswordResetUseCase(users, mailer, auditLog, freshResetThrottle()).execute({ email: "admin@azkin.test" });

  assert.deepEqual(actions, ["PASSWORD_RESET_EMAIL_FAILED"]);
});

test("QA-046: un segundo pedido de recuperación al mismo correo dentro de 2 minutos no manda otro correo", async () => {
  let sent = 0;
  const users = {
    findByEmail: async () => ({ id: "user-1", email: "admin@azkin.test", role: "admin" }),
    setPasswordResetToken: async () => undefined,
  } as unknown as IUserRepository;
  const mailer: IMailer = { send: async () => void sent++ };
  const auditLog = { record: async () => ({}) } as unknown as IAuditLogRepository;
  let now = new Date("2026-12-01T10:00:00Z");
  const throttle = new AttemptThrottle(new InMemoryAttemptThrottleRepository(), PASSWORD_RESET_EMAIL_POLICY, () => now);
  const useCase = new RequestPasswordResetUseCase(users, mailer, auditLog, throttle);

  await useCase.execute({ email: "admin@azkin.test" });
  await useCase.execute({ email: "ADMIN@azkin.test " });
  assert.equal(sent, 1);

  now = new Date(now.getTime() + 121_000);
  await useCase.execute({ email: "admin@azkin.test" });
  assert.equal(sent, 2);
});
