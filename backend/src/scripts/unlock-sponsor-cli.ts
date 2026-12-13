// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { DEFAULT_DB_PATH } from "./reencrypt-federation-cli";

export interface UnlockSponsorCliOptions {
  /** Archivo de la base SQLite. */
  dbPath: string;
  token: string | null;
  status: boolean;
  help: boolean;
}

export const UNLOCK_SPONSOR_CLI_USAGE = `Uso:
  node dist/scripts/unlock-sponsor.js <TOKEN> [--db-path <archivo>]
  node dist/scripts/unlock-sponsor.js --status [--db-path <archivo>]

Opciones:
  --status            Muestra el instanceId actual (64 chars) y si está desbloqueado
  --db-path <archivo> Base SQLite (por defecto process.env.AZKIN_SQLITE_PATH o data/azkin.db)
  -h, --help          Muestra esta ayuda
`;

function readFlagValue(argv: string[], index: number, flag: string): string {
  const val = argv[index + 1];
  if (!val || val.startsWith("-")) {
    throw new Error(`Falta el valor para ${flag}`);
  }
  return val;
}

export function parseUnlockSponsorCliOptions(
  argv: string[],
  envVars: Record<string, string | undefined>,
): UnlockSponsorCliOptions {
  let dbPath = envVars.AZKIN_SQLITE_PATH || DEFAULT_DB_PATH;
  let token: string | null = null;
  let status = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "--status") {
      status = true;
    } else if (arg === "--db-path") {
      dbPath = readFlagValue(argv, i++, arg);
    } else if (arg.startsWith("-")) {
      throw new Error(`Opción desconocida: ${arg}`);
    } else if (!token) {
      token = arg.trim();
    } else {
      throw new Error(`Argumento inesperado: ${arg}`);
    }
  }

  if (help) {
    return { dbPath, token: null, status: false, help: true };
  }

  if (!status && !token) {
    throw new Error("Debes indicar un token de desbloqueo o --status.");
  }

  if (status && token) {
    throw new Error("No puedes combinar --status con un token al mismo tiempo.");
  }

  return { dbPath, token, status, help: false };
}
