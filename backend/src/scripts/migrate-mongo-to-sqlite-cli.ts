// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import path from "path";
import { DEFAULT_DB_PATH } from "./reencrypt-federation-cli";

export const DEFAULT_BATCH_SIZE = 10_000;

export interface MigrateCliOptions {
  mongoUri: string;
  /** Archivo SQLite a crear. */
  dbPath: string;
  dryRun: boolean;
  batchSize: number;
  /** Informe JSON; por defecto junto a la base. */
  reportPath: string;
  help: boolean;
}

export const MIGRATE_CLI_USAGE = `Uso:
  node dist/scripts/migrate-mongo-to-sqlite.js [opciones]

Copia los datos de una instalación 1.x (MongoDB) a la base SQLite de 2.0 y los verifica.
Nunca escribe en MongoDB. Si la base SQLite ya está migrada, no hace nada.

Opciones:
  --mongo-uri <uri>    Origen (por defecto AZKIN_MONGO_URI)
  --db-path <archivo>  Destino (por defecto AZKIN_SQLITE_PATH o data/azkin.db)
  --dry-run            Migra y verifica en un archivo temporal que luego se borra
  --batch-size <n>     Filas por transacción (por defecto 10000)
  --report <archivo>   Informe JSON (por defecto migration-report.json junto a la base)
  -h, --help           Muestra esta ayuda

La clave para verificar los secretos sale de AZKIN_TLS_ENCRYPTION_KEY o AZKIN_JWT_SECRET.
`;

function readFlagValue(argv: string[], index: number, flag: string): string {
  const val = argv[index + 1];
  if (!val || val.startsWith("-")) throw new Error(`Falta el valor para ${flag}`);
  return val;
}

export function parseMigrateCliOptions(argv: string[], envVars: Record<string, string | undefined>): MigrateCliOptions {
  let mongoUri = envVars.AZKIN_MONGO_URI ?? "";
  let dbPath = envVars.AZKIN_SQLITE_PATH || DEFAULT_DB_PATH;
  let dryRun = false;
  let batchSize = DEFAULT_BATCH_SIZE;
  let reportPath: string | null = null;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") help = true;
    else if (arg === "--dry-run") dryRun = true;
    else if (arg === "--mongo-uri") mongoUri = readFlagValue(argv, i++, arg);
    else if (arg === "--db-path") dbPath = readFlagValue(argv, i++, arg);
    else if (arg === "--report") reportPath = readFlagValue(argv, i++, arg);
    else if (arg === "--batch-size") {
      const raw = readFlagValue(argv, i++, arg);
      batchSize = Number(raw);
      if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error(`--batch-size debe ser un entero positivo: ${raw}`);
    } else throw new Error(`Opción desconocida: ${arg}`);
  }

  const resolvedReport = reportPath ?? path.join(path.dirname(dbPath), "migration-report.json");
  if (help) return { mongoUri, dbPath, dryRun, batchSize, reportPath: resolvedReport, help: true };
  if (!mongoUri.trim()) throw new Error("Falta el origen: --mongo-uri o AZKIN_MONGO_URI.");
  return { mongoUri: mongoUri.trim(), dbPath, dryRun, batchSize, reportPath: resolvedReport, help: false };
}
