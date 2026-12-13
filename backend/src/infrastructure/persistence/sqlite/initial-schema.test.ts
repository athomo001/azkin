// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../test-support/sqlite-test-db";
import { SqliteDb } from "./sqlite-db";

function withDb(fn: (db: SqliteDb) => void): void {
  const db = openTestDb();
  try {
    fn(db);
  } finally {
    db.close();
  }
}

const insertUser = (db: SqliteDb, id: string, values: { email?: string | null; username?: string | null; role?: string; adminId?: string | null }) =>
  db.run(
    "INSERT INTO users (id, email, username, password_hash, role, admin_id, created_at, updated_at) VALUES (:id, :email, :username, 'h', :role, :adminId, 0, 0)",
    { id, email: values.email ?? null, username: values.username ?? null, role: values.role ?? "admin", adminId: values.adminId ?? null },
  );

test("las 21 colecciones de 1.x tienen su tabla", () => {
  withDb((db) => {
    const tables = new Set(db.all<{ name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table'").map((r) => r.name));
    for (const table of [
      "users", "auth_sessions", "attempt_throttles", "api_keys", "monitors", "notifications", "maintenance_windows",
      "report_definitions", "backups", "audit_logs", "federated_instances", "federated_monitor_links",
      "federation_enrollment_tokens", "heartbeats", "federated_heartbeats", "monitor_debug_traces",
      "app_smtp_settings", "monitoring_engine_settings", "federation_settings", "theme_mode_settings", "instance_identity",
    ]) {
      assert.ok(tables.has(table), table);
    }
  });
});

test("users: email único sin distinguir mayúsculas; varios usuarios sin email (sparse)", () => {
  withDb((db) => {
    insertUser(db, "u1", { email: "admin@azkin.local" });
    assert.throws(() => insertUser(db, "u2", { email: "ADMIN@azkin.local" }), /UNIQUE/);
    insertUser(db, "v1", { username: "tv1", role: "viewer", adminId: "u1" });
    insertUser(db, "v2", { username: "tv2", role: "viewer", adminId: "u1" });
    assert.throws(() => insertUser(db, "v3", { username: "tv1", role: "viewer", adminId: "u1" }), /UNIQUE/);
  });
});

test("users: un viewer sin admin_id o un rol desconocido se rechazan", () => {
  withDb((db) => {
    assert.throws(() => insertUser(db, "v1", { username: "tv", role: "viewer" }), /CHECK/);
    assert.throws(() => insertUser(db, "x1", { username: "x", role: "superadmin" }), /CHECK/);
  });
});

test("las columnas JSON rechazan texto que no es JSON", () => {
  withDb((db) => {
    assert.throws(
      () => db.run("INSERT INTO monitors (id, user_id, name, type, tags, created_at, updated_at) VALUES ('m1', 'u1', 'web', 'http', 'no-json', 0, 0)"),
      /CHECK/,
    );
  });
});

test("las tablas son STRICT: un ping con decimales no entra en una columna INTEGER", () => {
  withDb((db) => {
    db.run("INSERT INTO series (kind, ref_id) VALUES ('monitor', 'm1')");
    assert.throws(() => db.run("INSERT INTO heartbeats (series_key, ts, status, ping) VALUES (1, 1, 1, 12.5)"), /cannot store REAL/);
    db.run("INSERT INTO heartbeats (series_key, ts, status, ping) VALUES (1, 1, 1, 12)");
  });
});

test("heartbeats: un beat por serie y milisegundo", () => {
  withDb((db) => {
    db.run("INSERT INTO series (kind, ref_id) VALUES ('monitor', 'm1')");
    db.run("INSERT INTO heartbeats (series_key, ts, status) VALUES (1, 1000, 1)");
    assert.throws(() => db.run("INSERT INTO heartbeats (series_key, ts, status) VALUES (1, 1000, 0)"), /UNIQUE|PRIMARY KEY/);
    assert.throws(() => db.run("INSERT INTO heartbeats (series_key, ts, status) VALUES (1, 2000, 7)"), /CHECK/);
  });
});

test("auth_sessions: legacy_token_hash único solo cuando existe", () => {
  withDb((db) => {
    const insert = (id: string, legacy: string | null) =>
      db.run("INSERT INTO auth_sessions (id, user_id, current_jti, expires_at, last_used_at, legacy_token_hash, created_at) VALUES (?, 'u', 'j', 1, 0, ?, 0)", [id, legacy]);
    insert("s1", null);
    insert("s2", null);
    insert("s3", "h");
    assert.throws(() => insert("s4", "h"), /UNIQUE/);
  });
});

test("audit_logs: monitorId de metadata indexable y targets que se borran con su registro", () => {
  withDb((db) => {
    db.run("INSERT INTO audit_logs (id, action, target_type, metadata, created_at) VALUES ('a1', 'MONITOR_UPDATE', 'monitor', ?, 0)", [
      JSON.stringify({ monitorId: "m1" }),
    ]);
    db.run("INSERT INTO audit_log_targets (audit_log_id, position, target_id) VALUES ('a1', 0, 'm1'), ('a1', 1, 'm2')");
    assert.equal(db.get<{ id: string }>("SELECT id FROM audit_logs WHERE metadata_monitor_id = 'm1'")?.id, "a1");
    db.run("DELETE FROM audit_logs WHERE id = 'a1'");
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM audit_log_targets")?.n, 0);
  });
});

test("singletons: solo admiten su ID fijo de 1.x", () => {
  withDb((db) => {
    db.run("INSERT INTO app_smtp_settings (id, updated_by_id, updated_at) VALUES ('000000000000000000000002', 'u', 0)");
    assert.throws(() => db.run("INSERT INTO app_smtp_settings (id, updated_by_id, updated_at) VALUES ('000000000000000000000009', 'u', 0)"), /CHECK/);
  });
});

test("instance_identity: instance_id es inmutable", () => {
  withDb((db) => {
    db.run("INSERT INTO instance_identity (id, instance_id, created_at, updated_at) VALUES ('000000000000000000000006', 'abc', 0, 0)");
    db.run("UPDATE instance_identity SET sponsor_button_unlocked = 1, instance_id = 'abc'");
    assert.throws(() => db.run("UPDATE instance_identity SET instance_id = 'otro'"), /inmutable/);
  });
});

test("federated_monitor_links: un solo vínculo por monitor local, instancia y monitor remoto", () => {
  withDb((db) => {
    const insert = (id: string) =>
      db.run(
        "INSERT INTO federated_monitor_links (id, local_monitor_id, federated_instance_id, remote_monitor_id, remote_monitor_label, created_by_id, created_at) VALUES (?, 'm1', 'f1', 'r1', 'Remoto', 'u', 0)",
        [id],
      );
    insert("l1");
    assert.throws(() => insert("l2"), /UNIQUE/);
  });
});
