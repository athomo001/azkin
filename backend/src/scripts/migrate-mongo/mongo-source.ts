// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Db, MongoClient } from "mongodb";

/** Documento tal como lo entrega el driver (ObjectId, Date, arreglos y objetos anidados). */
export type MongoDoc = Record<string, unknown>;

/**
 * Filtro de lectura. La herramienta solo usa igualdad y rangos sobre un campo, así la fuente en
 * memoria de los tests puede interpretarlo sin reimplementar el lenguaje de consultas de Mongo.
 */
export type MongoFilter = Record<string, unknown>;

export interface FindOptions {
  /** Campo por el que ordenar de forma ascendente (con índice en Mongo). */
  sortBy?: string;
  batchSize?: number;
}

/**
 * Lectura de la base 1.x. Solo lectura: la migración nunca escribe en Mongo, así un fallo deja
 * la instalación anterior intacta.
 */
export interface MongoSource {
  find(collection: string, filter: MongoFilter, options?: FindOptions): AsyncIterable<MongoDoc>;
  findOne(collection: string, filter: MongoFilter): Promise<MongoDoc | null>;
  count(collection: string, filter?: MongoFilter): Promise<number>;
  close(): Promise<void>;
}

/** Fuente real: el driver `mongodb` directo (sin Mongoose, sin hidratar documentos). */
export class MongoDriverSource implements MongoSource {
  private constructor(
    private readonly client: MongoClient,
    private readonly db: Db,
  ) {}

  static async connect(uri: string): Promise<MongoDriverSource> {
    // Lecturas largas y secuenciales: un solo socket alcanza; promoteLongs devuelve number.
    const client = new MongoClient(uri, { maxPoolSize: 2, readPreference: "primaryPreferred" });
    await client.connect();
    return new MongoDriverSource(client, client.db());
  }

  async *find(collection: string, filter: MongoFilter, options: FindOptions = {}): AsyncIterable<MongoDoc> {
    let cursor = this.db.collection(collection).find(filter, { batchSize: options.batchSize ?? 10_000 });
    if (options.sortBy) cursor = cursor.sort({ [options.sortBy]: 1 });
    try {
      for await (const doc of cursor) yield doc as MongoDoc;
    } finally {
      await cursor.close();
    }
  }

  async findOne(collection: string, filter: MongoFilter): Promise<MongoDoc | null> {
    return (await this.db.collection(collection).findOne(filter)) as MongoDoc | null;
  }

  async count(collection: string, filter: MongoFilter = {}): Promise<number> {
    return this.db.collection(collection).countDocuments(filter);
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}
