// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { resolveTlsEncryptionKey } from "../infrastructure/config/resolve-tls-encryption-key";

/** Mismo valor por defecto que `AZKIN_SQLITE_PATH` en env.ts. */
export const DEFAULT_DB_PATH = "data/azkin.db";

export interface ReencryptCliOptions {
  /** Archivo de la base SQLite. */
  dbPath: string;
  oldKeyHex: string;
  newKeyHex: string;
  dryRun: boolean;
  help: boolean;
}

export const REENCRYPT_CLI_USAGE = `Uso:
  node dist/scripts/reencrypt-federation.js [opciones]

Re-cifra en la base todo lo cifrado en reposo (secretos de federación, de canales de
notificación, credenciales SNMP, cabeceras de monitores y respaldos guardados) cuando fijas
AZKIN_TLS_ENCRYPTION_KEY por primera vez, la rotas o rotas AZKIN_JWT_SECRET.

Opciones:
  --old-jwt-secret <texto>  AZKIN_JWT_SECRET anterior (si antes no había AZKIN_TLS_ENCRYPTION_KEY)
  --old-key <64-hex>        AZKIN_TLS_ENCRYPTION_KEY anterior explícita (64 hex)
  --new-jwt-secret <texto>  AZKIN_JWT_SECRET nuevo (opcional; por defecto toma process.env.AZKIN_JWT_SECRET)
  --new-key <64-hex>        AZKIN_TLS_ENCRYPTION_KEY nueva explícita (opcional; por defecto toma process.env.AZKIN_TLS_ENCRYPTION_KEY)
  --db-path <archivo>       Base SQLite (por defecto process.env.AZKIN_SQLITE_PATH o data/azkin.db)
  --dry-run                 Verifica descifrado sin escribir cambios en la base
  -h, --help                Muestra esta ayuda

Variables de entorno equivalentes (para evitar pasar secretos por argumentos):
  AZKIN_OLD_JWT_SECRET, AZKIN_OLD_TLS_ENCRYPTION_KEY,
  AZKIN_NEW_JWT_SECRET, AZKIN_NEW_TLS_ENCRYPTION_KEY

Ejemplos:
  # Caso 1: ya actualizaste .env con AZKIN_TLS_ENCRYPTION_KEY (o nuevo AZKIN_JWT_SECRET) y reiniciaste:
  docker compose exec -e AZKIN_OLD_JWT_SECRET="<jwt-anterior>" backend node dist/scripts/reencrypt-federation.js

  # Caso 2: antes de reiniciar el contenedor, pasando la clave nueva por variable/flag:
  docker compose exec -e AZKIN_NEW_TLS_ENCRYPTION_KEY="<nueva-clave-64-hex>" backend node dist/scripts/reencrypt-federation.js --dry-run
`;

function readFlagValue(argv: string[], index: number, flag: string): string {
  const val = argv[index + 1];
  if (!val || val.startsWith("-")) {
    throw new Error(`Falta el valor para ${flag}`);
  }
  return val;
}

function resolveKeyFromInputs(
  explicitKey: string | undefined,
  jwtSecret: string | undefined,
  label: string,
): string {
  if (explicitKey !== undefined && explicitKey !== "") {
    const resolved = resolveTlsEncryptionKey(explicitKey, jwtSecret ?? "");
    if (!resolved.value) {
      throw new Error(`${label} inválida: debe tener exactamente 64 caracteres hexadecimales (32 bytes)`);
    }
    return resolved.value;
  }

  if (jwtSecret !== undefined && jwtSecret !== "") {
    const resolved = resolveTlsEncryptionKey(undefined, jwtSecret);
    if (!resolved.value) {
      throw new Error(`No se pudo derivar la ${label} desde el JWT secret`);
    }
    return resolved.value;
  }

  throw new Error(`Falta especificar ${label} (clave hexadecimal o AZKIN_JWT_SECRET)`);
}

/**
 * Parsea argumentos CLI y variables de entorno para resolver las claves anterior y nueva
 * de cifrado de federación sin depender del arranque completo de Express ni de `env.ts`.
 */
export function parseReencryptCliOptions(
  argv: string[],
  envVars: Record<string, string | undefined>,
): ReencryptCliOptions {
  let oldKeyArg: string | undefined = envVars.AZKIN_OLD_TLS_ENCRYPTION_KEY || undefined;
  let oldJwtArg: string | undefined = envVars.AZKIN_OLD_JWT_SECRET || undefined;
  let newKeyArg: string | undefined = envVars.AZKIN_NEW_TLS_ENCRYPTION_KEY || undefined;
  let newJwtArg: string | undefined = envVars.AZKIN_NEW_JWT_SECRET || undefined;
  let dbPathArg: string = envVars.AZKIN_SQLITE_PATH || DEFAULT_DB_PATH;
  let dryRun = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--old-key") {
      oldKeyArg = readFlagValue(argv, i++, arg);
    } else if (arg === "--old-jwt-secret") {
      oldJwtArg = readFlagValue(argv, i++, arg);
    } else if (arg === "--new-key") {
      newKeyArg = readFlagValue(argv, i++, arg);
    } else if (arg === "--new-jwt-secret") {
      newJwtArg = readFlagValue(argv, i++, arg);
    } else if (arg === "--db-path") {
      dbPathArg = readFlagValue(argv, i++, arg);
    } else {
      throw new Error(`Opción desconocida: ${arg}`);
    }
  }

  if (help) {
    return { dbPath: dbPathArg, oldKeyHex: "", newKeyHex: "", dryRun, help: true };
  }

  const hasExplicitOld = Boolean(oldKeyArg || oldJwtArg);
  const hasExplicitNew = Boolean(newKeyArg || newJwtArg);

  if (!hasExplicitOld && !hasExplicitNew) {
    throw new Error(
      "Debes indicar la clave/JWT anterior (--old-jwt-secret / --old-key) o la nueva (--new-key / --new-jwt-secret).",
    );
  }

  // Si no se indicó el origen anterior pero sí el nuevo explícito, asumimos que el entorno actual
  // todavía conserva la configuración anterior (flujo previo al reinicio con nuevo .env).
  const oldKeyHex = hasExplicitOld
    ? resolveKeyFromInputs(oldKeyArg, oldJwtArg, "clave anterior")
    : resolveKeyFromInputs(envVars.AZKIN_TLS_ENCRYPTION_KEY, envVars.AZKIN_JWT_SECRET, "clave anterior (desde .env actual)");

  // Si no se indicó el destino nuevo, tomamos la configuración actual del entorno (flujo posterior
  // a actualizar .env y reiniciar el backend).
  const newKeyHex = hasExplicitNew
    ? resolveKeyFromInputs(newKeyArg, newJwtArg, "clave nueva")
    : resolveKeyFromInputs(envVars.AZKIN_TLS_ENCRYPTION_KEY, envVars.AZKIN_JWT_SECRET, "clave nueva (desde .env actual)");

  return {
    dbPath: dbPathArg,
    oldKeyHex,
    newKeyHex,
    dryRun,
    help: false,
  };
}
