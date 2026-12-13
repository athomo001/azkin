// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { SqliteDb } from "./sqlite-db";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "azkin-sqlite-"));
}

function withMemoryDb(fn: (db: SqliteDb) => void): void {
  const db = SqliteDb.open(":memory:");
  try {
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL) STRICT");
    fn(db);
  } finally {
    db.close();
  }
}

test("una base nueva en disco queda en WAL, con claves foráneas y vacuum incremental", () => {
  const dir = tempDir();
  try {
    const db = SqliteDb.open(path.join(dir, "sub", "azkin.db"));
    assert.equal(db.get<{ journal_mode: string }>("PRAGMA journal_mode")?.journal_mode, "wal");
    assert.equal(db.get<{ foreign_keys: number }>("PRAGMA foreign_keys")?.foreign_keys, 1);
    assert.equal(db.get<{ auto_vacuum: number }>("PRAGMA auto_vacuum")?.auto_vacuum, 2);
    assert.equal(db.get<{ synchronous: number }>("PRAGMA synchronous")?.synchronous, 1);
    db.close();
    assert.equal(db.isOpen, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("parámetros posicionales y con nombre", () => {
  withMemoryDb((db) => {
    db.run("INSERT INTO t (id, name) VALUES (?, ?)", [1, "uno"]);
    db.run("INSERT INTO t (id, name) VALUES (:id, :name)", { id: 2, name: "dos" });
    assert.deepEqual(
      db.all<{ id: number; name: string }>("SELECT id, name FROM t ORDER BY id").map((r) => ({ ...r })),
      [
        { id: 1, name: "uno" },
        { id: 2, name: "dos" },
      ],
    );
    assert.equal(db.get<{ name: string }>("SELECT name FROM t WHERE id = :id", { id: 2 })?.name, "dos");
    assert.equal(db.get("SELECT name FROM t WHERE id = 99"), undefined);
    assert.deepEqual(
      [...db.iterate<{ id: number }>("SELECT id FROM t ORDER BY id")].map((r) => r.id),
      [1, 2],
    );
  });
});

test("run devuelve las filas cambiadas y el último rowid", () => {
  withMemoryDb((db) => {
    assert.deepEqual(db.run("INSERT INTO t (name) VALUES ('a')"), { changes: 1, lastInsertRowid: 1 });
    db.run("INSERT INTO t (name) VALUES ('b')");
    assert.equal(db.run("UPDATE t SET name = 'z'").changes, 2);
  });
});

test("las sentencias se preparan una sola vez", () => {
  withMemoryDb((db) => {
    assert.equal(db.prepare("SELECT 1"), db.prepare("SELECT 1"));
  });
});

test("transaction confirma si la función termina y deshace todo si lanza", () => {
  withMemoryDb((db) => {
    const value = db.transaction(() => {
      db.run("INSERT INTO t (name) VALUES ('ok')");
      return 42;
    });
    assert.equal(value, 42);

    assert.throws(
      () =>
        db.transaction(() => {
          db.run("INSERT INTO t (name) VALUES ('se deshace')");
          throw new Error("falla");
        }),
      /falla/,
    );
    assert.deepEqual(db.all<{ name: string }>("SELECT name FROM t").map((r) => r.name), ["ok"]);
  });
});

test("una transacción anidada que falla deshace solo lo suyo", () => {
  withMemoryDb((db) => {
    db.transaction(() => {
      db.run("INSERT INTO t (name) VALUES ('externa')");
      assert.throws(() =>
        db.transaction(() => {
          db.run("INSERT INTO t (name) VALUES ('interna')");
          throw new Error("interna falla");
        }),
      );
      db.run("INSERT INTO t (name) VALUES ('externa 2')");
    });
    assert.deepEqual(db.all<{ name: string }>("SELECT name FROM t ORDER BY id").map((r) => r.name), ["externa", "externa 2"]);
  });
});

test("transaction rechaza una función asíncrona y no deja nada escrito", () => {
  withMemoryDb((db) => {
    assert.throws(
      () =>
        db.transaction(() => {
          db.run("INSERT INTO t (name) VALUES ('x')");
          return Promise.resolve();
        }),
      /síncrona/,
    );
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM t")?.n, 0);
    // La base sigue usable: no quedó una transacción abierta.
    db.transaction(() => db.run("INSERT INTO t (name) VALUES ('y')"));
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM t")?.n, 1);
  });
});

test("backupTo deja una copia consistente que se puede abrir", async () => {
  const dir = tempDir();
  try {
    const db = SqliteDb.open(path.join(dir, "azkin.db"));
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT) STRICT");
    db.transaction(() => {
      for (let i = 0; i < 1000; i++) db.run("INSERT INTO t (name) VALUES (?)", [`fila ${i}`]);
    });
    const pages = await db.backupTo(path.join(dir, "copia.db"));
    assert.ok(pages > 0);
    db.close();

    const copy = SqliteDb.open(path.join(dir, "copia.db"));
    assert.equal(copy.get<{ n: number }>("SELECT count(*) AS n FROM t")?.n, 1000);
    copy.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
