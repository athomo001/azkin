// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import fs from "fs";
import path from "path";
import { DatabaseSync, backup, type SQLInputValue, type StatementSync } from "node:sqlite";

/** Parámetros de una sentencia: posicionales (`?`) o con nombre (`:nombre`, sin el prefijo en la clave). */
export type SqlParams = readonly SQLInputValue[] | Record<string, SQLInputValue>;

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

/** Tiempo que una escritura espera a que se libere el lock antes de fallar con SQLITE_BUSY. */
const BUSY_TIMEOUT_MS = 5000;
/** Páginas (4 KB) que copia el backup antes de ceder el event loop: ~2 MB por paso. */
const BACKUP_PAGES_PER_STEP = 500;

/**
 * Acceso a la base SQLite. Es el único lugar que conoce `node:sqlite`: si hubiera que cambiar a
 * `better-sqlite3`, solo cambia este archivo.
 *
 * Todo es síncrono: una consulta larga bloquea el event loop y retrasa los chequeos. Cada consulta
 * debe usar un índice, y los recorridos grandes van con `iterate()` en tandas.
 */
export class SqliteDb {
  private readonly statements = new Map<string, StatementSync>();
  private transactionDepth = 0;

  private constructor(
    private readonly db: DatabaseSync,
    readonly filePath: string,
  ) {}

  /** Abre (o crea) la base y aplica los PRAGMAs. `":memory:"` para una base temporal en memoria. */
  static open(filePath: string): SqliteDb {
    const inMemory = filePath === ":memory:";
    if (!inMemory) fs.mkdirSync(path.dirname(filePath), { recursive: true });

    const db = new DatabaseSync(filePath, { timeout: BUSY_TIMEOUT_MS, enableForeignKeyConstraints: true });
    try {
      // auto_vacuum solo se puede fijar antes de crear la primera tabla.
      const pageCount = (db.prepare("PRAGMA page_count").get() as { page_count: number }).page_count;
      if (pageCount === 0) db.exec("PRAGMA auto_vacuum = INCREMENTAL");

      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};
        PRAGMA cache_size = -32000;
        PRAGMA temp_store = MEMORY;
      `);
    } catch (err) {
      db.close();
      throw err;
    }
    return new SqliteDb(db, inMemory ? filePath : path.resolve(filePath));
  }

  /** Sentencia preparada y cacheada por texto SQL: se compila una sola vez. */
  prepare(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }

  run(sql: string, params?: SqlParams): RunResult {
    const result = bind(this.prepare(sql), params, (s, args) => s.run(...args));
    return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
  }

  get<T>(sql: string, params?: SqlParams): T | undefined {
    return bind(this.prepare(sql), params, (s, args) => s.get(...args)) as T | undefined;
  }

  all<T>(sql: string, params?: SqlParams): T[] {
    return bind(this.prepare(sql), params, (s, args) => s.all(...args)) as T[];
  }

  /** Recorre filas sin cargarlas todas en memoria. */
  iterate<T>(sql: string, params?: SqlParams): IterableIterator<T> {
    return bind(this.prepare(sql), params, (s, args) => s.iterate(...args)) as IterableIterator<T>;
  }

  /** Ejecuta uno o más comandos sin parámetros ni cache (DDL, PRAGMAs, migraciones). */
  exec(sql: string): void {
    this.db.exec(sql);
  }

  /**
   * Ejecuta `fn` en una transacción. La externa es `BEGIN IMMEDIATE` (toma el lock de escritura de
   * entrada, sin carreras entre leer y escribir); las anidadas usan SAVEPOINT. Si `fn` lanza, se
   * deshace todo lo de su nivel. `fn` debe ser síncrona: una promesa dejaría la transacción abierta
   * mientras corre otro código.
   */
  transaction<T>(fn: () => T): T {
    const depth = this.transactionDepth;
    const savepoint = `sp_${depth}`;
    this.db.exec(depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${savepoint}`);
    this.transactionDepth = depth + 1;
    try {
      const result = fn();
      if (result instanceof Promise) {
        throw new Error("SqliteDb.transaction: la función debe ser síncrona");
      }
      this.db.exec(depth === 0 ? "COMMIT" : `RELEASE ${savepoint}`);
      return result;
    } catch (err) {
      this.db.exec(depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
      throw err;
    } finally {
      this.transactionDepth = depth;
    }
  }

  /**
   * Copia consistente de la base a `destPath` con la API de backup de SQLite. Copia de a tandas de
   * páginas y cede el event loop entre una y otra, así que no frena los chequeos. Devuelve las
   * páginas copiadas.
   */
  async backupTo(destPath: string): Promise<number> {
    return backup(this.db, destPath, { rate: BACKUP_PAGES_PER_STEP });
  }

  get isOpen(): boolean {
    return this.db.isOpen;
  }

  close(): void {
    if (!this.db.isOpen) return;
    this.statements.clear();
    this.db.close();
  }
}

/** Argumentos para `run`/`get`/`all`/`iterate`: los posicionales se expanden; el objeto con nombre va primero. */
type StatementArgs = [Record<string, SQLInputValue>] | SQLInputValue[];

function bind<R>(statement: StatementSync, params: SqlParams | undefined, call: (s: StatementSync, args: SQLInputValue[]) => R): R {
  const args: StatementArgs = params === undefined ? [] : Array.isArray(params) ? [...(params as readonly SQLInputValue[])] : [params as Record<string, SQLInputValue>];
  return call(statement, args as SQLInputValue[]);
}
