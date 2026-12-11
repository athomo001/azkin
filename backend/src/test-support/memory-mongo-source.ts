// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ObjectId } from "mongodb";
import { FindOptions, MongoDoc, MongoFilter, MongoSource } from "../scripts/migrate-mongo/mongo-source";

/** Valor comparable: ObjectId → hex, Date → ms. */
function comparable(value: unknown): unknown {
  if (value instanceof ObjectId) return value.toHexString();
  if (value instanceof Date) return value.getTime();
  return value;
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  const v = comparable(value);
  if (condition && typeof condition === "object" && !(condition instanceof ObjectId) && !(condition instanceof Date)) {
    return Object.entries(condition as Record<string, unknown>).every(([op, arg]) => {
      const a = comparable(arg);
      switch (op) {
        case "$gt": return v !== undefined && v !== null && (v as number) > (a as number);
        case "$gte": return v !== undefined && v !== null && (v as number) >= (a as number);
        case "$lt": return v !== undefined && v !== null && (v as number) < (a as number);
        case "$lte": return v !== undefined && v !== null && (v as number) <= (a as number);
        case "$nin": return !(arg as unknown[]).map(comparable).includes(v);
        default: throw new Error(`Operador no soportado por la fuente en memoria: ${op}`);
      }
    });
  }
  return v === comparable(condition);
}

function matches(doc: MongoDoc, filter: MongoFilter): boolean {
  return Object.entries(filter).every(([field, condition]) => matchesCondition(doc[field], condition));
}

/**
 * Fuente Mongo en memoria con el subconjunto de filtros que usa la migración (igualdad, rangos,
 * `$nin`). Registra las lecturas para comprobar que nunca se escribe.
 */
export class MemoryMongoSource implements MongoSource {
  closed = false;

  constructor(private readonly collections: Record<string, MongoDoc[]>) {}

  async *find(collection: string, filter: MongoFilter, options: FindOptions = {}): AsyncIterable<MongoDoc> {
    let docs = (this.collections[collection] ?? []).filter((d) => matches(d, filter));
    if (options.sortBy) {
      const field = options.sortBy;
      docs = docs.slice().sort((a, b) => (comparable(a[field]) as number) - (comparable(b[field]) as number));
    }
    for (const doc of docs) yield structuredCloneDoc(doc);
  }

  async findOne(collection: string, filter: MongoFilter): Promise<MongoDoc | null> {
    const doc = (this.collections[collection] ?? []).find((d) => matches(d, filter));
    return doc ? structuredCloneDoc(doc) : null;
  }

  async count(collection: string, filter: MongoFilter = {}): Promise<number> {
    return (this.collections[collection] ?? []).filter((d) => matches(d, filter)).length;
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

/** Copia superficial: el migrador no debe poder alterar los documentos de origen. */
function structuredCloneDoc(doc: MongoDoc): MongoDoc {
  return { ...doc };
}
