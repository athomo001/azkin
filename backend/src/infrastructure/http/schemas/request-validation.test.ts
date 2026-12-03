// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { AddressInfo } from "net";
import { bulkDeleteMonitorsSchema, exportDebugSchema, importBackupSchema } from "./bulk.schema";
import { createAdminSchema, createViewerSchema } from "./user.schema";
import { loginSchema } from "./auth.schema";
import { MAX_BULK_ITEMS } from "./common.schema";
import { requireObjectIdParam } from "../middlewares/validate-params";
import { errorHandler } from "../middlewares/error-handler";
import { passwordPolicyError } from "../../../application/services/password-policy";

const oid = (n: number) => n.toString(16).padStart(24, "0");

test("QA-049: las operaciones masivas tienen tope de elementos y exigen ObjectId", () => {
  assert.ok(bulkDeleteMonitorsSchema.safeParse({ ids: [oid(1)] }).success);
  assert.equal(bulkDeleteMonitorsSchema.safeParse({ ids: ["no-es-un-id"] }).success, false);
  assert.equal(bulkDeleteMonitorsSchema.safeParse({ ids: [] }).success, false);
  const tooMany = Array.from({ length: MAX_BULK_ITEMS + 1 }, (_, i) => oid(i));
  assert.equal(bulkDeleteMonitorsSchema.safeParse({ ids: tooMany }).success, false);
  assert.ok(exportDebugSchema.safeParse({ monitorIds: "all" }).success);
  assert.equal(exportDebugSchema.safeParse({ monitorIds: [{ $gt: "" }] }).success, false);
});

test("QA-049: el import de respaldo acepta el formato en claro y el cifrado", () => {
  assert.ok(importBackupSchema.safeParse({ version: "2.0", monitors: [], admins: [] }).success);
  assert.ok(importBackupSchema.safeParse({ file: { format: "azkin-backup-encrypted" }, passphrase: "x" }).success);
  assert.equal(importBackupSchema.safeParse({ monitors: "no-es-lista" }).success, false);
});

test("QA-049: un :id mal formado se rechaza con 400 antes de llegar al controller", async () => {
  const app = express();
  const router = express.Router();
  requireObjectIdParam(router);
  router.get("/:id", (_req, res) => void res.json({ ok: true }));
  app.use(router);
  app.use(errorHandler);
  const server = app.listen(0);
  try {
    const port = (server.address() as AddressInfo).port;
    assert.equal((await fetch(`http://127.0.0.1:${port}/${oid(5)}`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/abc`)).status, 400);
  } finally {
    server.close();
  }
});

test("QA-050: admins necesitan 12 caracteres, viewers 8, y nadie más de 72 bytes", () => {
  assert.equal(createViewerSchema.safeParse({ username: "tv-sala", password: "clave123" }).success, true);
  assert.equal(createAdminSchema.safeParse({ email: "a@azkin.test", password: "clave123" }).success, false);
  assert.equal(createAdminSchema.safeParse({ email: "a@azkin.test", password: "claveLarga123" }).success, true);
  assert.match(passwordPolicyError("a1" + "x".repeat(71), "viewer") ?? "", /72 bytes/);
  assert.match(passwordPolicyError("ñ1" + "ñ".repeat(36), "viewer") ?? "", /72 bytes/, "se cuentan bytes, no caracteres");
  assert.equal(passwordPolicyError("contraseña12", "viewer"), null);
});

test("QA-050: el login no acepta contraseñas desmedidas (bcrypt sobre megabytes)", () => {
  assert.equal(loginSchema.safeParse({ identifier: "a", password: "x".repeat(2000) }).success, false);
});
