// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { PurgeOldAuditLogsUseCase } from "./purge-old-audit-logs.usecase";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { boundIdentifier, maskUnknownIdentifier } from "../../services/attempted-identifier";

function repoSpy() {
  const cutoffs: Date[] = [];
  const repo = { deleteOlderThan: async (cutoff: Date) => (cutoffs.push(cutoff), 3) } as unknown as IAuditLogRepository;
  return { repo, cutoffs };
}

test("QA-051: borra lo anterior a la retención configurada", async () => {
  const { repo, cutoffs } = repoSpy();
  const now = new Date("2026-12-02T00:00:00Z");
  assert.equal(await new PurgeOldAuditLogsUseCase(repo, 180, () => now).execute(), 3);
  assert.equal(cutoffs[0].toISOString(), "2026-06-05T00:00:00.000Z");
});

test("QA-051: con retención 0 no borra nada", async () => {
  const { repo, cutoffs } = repoSpy();
  assert.equal(await new PurgeOldAuditLogsUseCase(repo, 0).execute(), 0);
  assert.equal(cutoffs.length, 0);
});

test("QA-051: un identificador inexistente se guarda enmascarado; uno existente, acotado", () => {
  assert.equal(maskUnknownIdentifier("juan.perez@empresa.cl"), "ju***@empresa.cl");
  assert.equal(maskUnknownIdentifier("MiClaveSecreta123"), "Mi*** (17 caracteres)");
  assert.equal(boundIdentifier("x".repeat(500)).length, 100);
});
