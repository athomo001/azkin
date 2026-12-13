// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { openTestDb } from "../../../test-support/sqlite-test-db";
import { SqliteDb } from "./sqlite-db";
import { applySchemaMigrations, loadSchemaMigrations } from "./schema-migrations";
import { backupDatabase, HEARTBEAT_RETENTION_DAYS, purgeExpired, runDailyMaintenance } from "./maintenance";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 11, 3, 0, 0);

function count(db: SqliteDb, table: string): number {
  return db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)?.n ?? 0;
}

test("purgeExpired borra en tandas solo lo vencido de cada tabla", async () => {
  const db = openTestDb();
  try {
    db.run("INSERT INTO series (kind, ref_id) VALUES ('monitor', 'aaaaaaaaaaaaaaaaaaaaaaaa')");
    db.run("INSERT INTO series (kind, ref_id) VALUES ('federated_link', 'bbbbbbbbbbbbbbbbbbbbbbbb')");
    const cutoff = NOW - HEARTBEAT_RETENTION_DAYS * DAY;
    db.transaction(() => {
      for (let i = 0; i < 10; i++) {
        db.run("INSERT INTO heartbeats (series_key, ts, status) VALUES (1, ?, 1)", [cutoff - 1 - i]); // vencidos
        db.run("INSERT INTO heartbeats (series_key, ts, status) VALUES (1, ?, 1)", [cutoff + i]); // vigentes
        db.run("INSERT INTO federated_heartbeats (series_key, ts, status) VALUES (2, ?, 1)", [cutoff - 1 - i]);
      }
      db.run("INSERT INTO monitor_debug_traces (monitor_id, ts, \"trigger\", duration_ms) VALUES ('m', ?, 'scheduled', 5)", [NOW - 16 * DAY]);
      db.run("INSERT INTO monitor_debug_traces (monitor_id, ts, \"trigger\", duration_ms) VALUES ('m', ?, 'scheduled', 5)", [NOW - 14 * DAY]);
      db.run(
        "INSERT INTO auth_sessions (id, user_id, current_jti, expires_at, last_used_at, created_at) VALUES ('s1', 'u', 'j', ?, 0, 0), ('s2', 'u', 'j', ?, 0, 0)",
        [NOW, NOW + 1],
      );
      db.run("INSERT INTO federation_enrollment_tokens (id, token_hash, created_by_id, expires_at) VALUES ('t1', 'h1', 'u', ?), ('t2', 'h2', 'u', ?)", [NOW - 1, NOW + DAY]);
      db.run("INSERT INTO attempt_throttles (key, attempts, expires_at) VALUES ('a', 3, ?), ('b', 1, ?)", [NOW - 1, NOW + 60_000]);
      db.run("INSERT INTO cpe_lookup_cache (query, result, expires_at) VALUES ('wordpress:a', '[]', ?), ('wordpress:b', '[]', ?)", [NOW, NOW + DAY]);
      db.run("INSERT INTO monitors (id, user_id, name, type, created_at, updated_at) VALUES ('cccccccccccccccccccccccc', 'u', 'web', 'http', 0, 0)");
      const finding = (id: string, cve: string, status: string, updatedAt: number) =>
        db.run(
          `INSERT INTO cve_findings (id, monitor_id, cve_id, score, score_source, cvss_version, source, status, status_reason, created_at, updated_at)
           VALUES (?, 'cccccccccccccccccccccccc', ?, 9.8, 'nvd_primary', '3.1', 'nvd', ?, 'motivo', 0, ?)`,
          [id, cve, status, updatedAt],
        );
      finding("f1", "CVE-2024-0001", "resolved", NOW - 366 * DAY); // vencido
      finding("f2", "CVE-2024-0002", "ignored", NOW - 366 * DAY); // vencido
      finding("f3", "CVE-2024-0003", "open", NOW - 900 * DAY); // abierto: nunca se borra
      finding("f4", "CVE-2024-0004", "resolved", NOW - 364 * DAY); // todavía no
    });

    const deleted = await purgeExpired(db, NOW, 3);
    assert.deepEqual(deleted, {
      heartbeats: 10,
      federated_heartbeats: 10,
      monitor_debug_traces: 1,
      auth_sessions: 1,
      federation_enrollment_tokens: 1,
      attempt_throttles: 1,
      cpe_lookup_cache: 1,
      cve_findings: 2,
    });
    assert.equal(count(db, "heartbeats"), 10);
    assert.equal(db.get<{ min: number }>("SELECT min(ts) AS min FROM heartbeats")?.min, cutoff);
    assert.equal(count(db, "federated_heartbeats"), 0);
    assert.equal(db.get<{ id: string }>("SELECT id FROM auth_sessions")?.id, "s2");
    assert.equal(db.get<{ key: string }>("SELECT key FROM attempt_throttles")?.key, "b");
    assert.equal(db.get<{ query: string }>("SELECT query FROM cpe_lookup_cache")?.query, "wordpress:b");
    assert.deepEqual(
      db.all<{ id: string }>("SELECT id FROM cve_findings ORDER BY id").map((r) => r.id),
      ["f3", "f4"],
    );

    assert.deepEqual(Object.values(await purgeExpired(db, NOW, 3)), [0, 0, 0, 0, 0, 0, 0, 0]);
  } finally {
    db.close();
  }
});

test("runDailyMaintenance corre sobre una base en disco con datos", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "azkin-maint-"));
  try {
    const db = SqliteDb.open(path.join(dir, "azkin.db"));
    applySchemaMigrations(db, loadSchemaMigrations());
    db.run("INSERT INTO series (kind, ref_id) VALUES ('monitor', 'aaaaaaaaaaaaaaaaaaaaaaaa')");
    db.transaction(() => {
      for (let i = 0; i < 2000; i++) db.run("INSERT INTO heartbeats (series_key, ts, status, msg) VALUES (1, ?, 1, ?)", [i, "x".repeat(200)]);
    });
    db.run("DELETE FROM heartbeats");
    assert.ok((db.get<{ freelist_count: number }>("PRAGMA freelist_count")?.freelist_count ?? 0) > 0);
    runDailyMaintenance(db);
    assert.equal(db.get<{ freelist_count: number }>("PRAGMA freelist_count")?.freelist_count, 0);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("backupDatabase guarda una copia por día y conserva solo las últimas `keep`", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "azkin-backup-"));
  try {
    const db = SqliteDb.open(path.join(dir, "azkin.db"));
    applySchemaMigrations(db, loadSchemaMigrations());
    db.run("INSERT INTO series (kind, ref_id) VALUES ('monitor', 'aaaaaaaaaaaaaaaaaaaaaaaa')");
    const backups = path.join(dir, "backups");

    for (let day = 1; day <= 4; day++) {
      await backupDatabase(db, backups, 2, new Date(Date.UTC(2026, 11, day, 4)));
    }
    // Repetir el mismo día reemplaza la copia, no agrega otra.
    const result = await backupDatabase(db, backups, 2, new Date(Date.UTC(2026, 11, 4, 5)));
    assert.equal(path.basename(result?.file ?? ""), "azkin-20261204.db");
    assert.deepEqual(fs.readdirSync(backups).sort(), ["azkin-20261203.db", "azkin-20261204.db"]);

    const copy = SqliteDb.open(path.join(backups, "azkin-20261204.db"));
    assert.equal(count(copy, "series"), 1);
    copy.close();
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("backupDatabase con keep = 0 no hace copias", async () => {
  const db = openTestDb();
  try {
    assert.equal(await backupDatabase(db, path.join(os.tmpdir(), "azkin-no-backup"), 0), null);
    assert.equal(fs.existsSync(path.join(os.tmpdir(), "azkin-no-backup")), false);
  } finally {
    db.close();
  }
});
