// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { test } from "node:test";
import assert from "node:assert/strict";
import { RequestPasswordResetUseCase } from "./request-password-reset.usecase";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IMailer } from "../../ports/services/mailer";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";

test("RequestPasswordResetUseCase no envía correo ni falla si el email no existe (anti-enumeración)", async () => {
  let mailSent = false;
  const users: IUserRepository = {
    create: async () => {
      throw new Error("no usado");
    },
    findByEmail: async () => null,
    findByIdentifier: async () => null,
    findById: async () => null,
    changePassword: async () => true,
    countAdmins: async () => 1,
    setPasswordResetToken: async () => undefined,
    findByValidResetTokenHash: async () => null,
    clearPasswordResetToken: async () => undefined,
    createViewer: async () => {
      throw new Error("no usado");
    },
    findAllViewers: async () => [],
    findViewerById: async () => null,
    updateViewerPermissions: async () => null,
    deleteViewer: async () => true,
    updatePreferences: async () => undefined,
  };
  const mailer: IMailer = {
    send: async () => {
      mailSent = true;
    },
  };
  const auditLog: IAuditLogRepository = {
    record: async (data) => ({ id: "audit-1", createdAt: new Date(), ...data }),
    listRecent: async () => [],
  };

  const useCase = new RequestPasswordResetUseCase(users, mailer, auditLog);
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

  await new RequestPasswordResetUseCase(users, mailer, auditLog).execute({ email: "admin@azkin.test" });

  assert.deepEqual(actions, ["PASSWORD_RESET_EMAIL_FAILED"]);
});
