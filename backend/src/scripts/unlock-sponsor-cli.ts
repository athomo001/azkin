// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
export interface UnlockSponsorCliOptions {
  mongoUri: string;
  token: string | null;
  status: boolean;
  help: boolean;
}

export const UNLOCK_SPONSOR_CLI_USAGE = `Uso:
  node dist/scripts/unlock-sponsor.js <TOKEN> [--mongo-uri <uri>]
  node dist/scripts/unlock-sponsor.js --status [--mongo-uri <uri>]

Opciones:
  --status            Muestra el instanceId actual (64 chars) y si está desbloqueado
  --mongo-uri <uri>   URI de MongoDB (por defecto process.env.AZKIN_MONGO_URI)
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
  let mongoUri = envVars.AZKIN_MONGO_URI || "mongodb://localhost:27017/azkin";
  let token: string | null = null;
  let status = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "--status") {
      status = true;
    } else if (arg === "--mongo-uri") {
      mongoUri = readFlagValue(argv, i++, arg);
    } else if (arg.startsWith("-")) {
      throw new Error(`Opción desconocida: ${arg}`);
    } else if (!token) {
      token = arg.trim();
    } else {
      throw new Error(`Argumento inesperado: ${arg}`);
    }
  }

  if (help) {
    return { mongoUri, token: null, status: false, help: true };
  }

  if (!status && !token) {
    throw new Error("Debes indicar un token de desbloqueo o --status.");
  }

  if (status && token) {
    throw new Error("No puedes combinar --status con un token al mismo tiempo.");
  }

  return { mongoUri, token, status, help: false };
}
