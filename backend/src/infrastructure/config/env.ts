// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import path from "path";
import dotenv from "dotenv";
import { z } from "zod";
import { resolveTlsEncryptionKey } from "./resolve-tls-encryption-key";
import { resolveDefaultTimeZone, isValidTimeZone } from "../../application/services/report-schedule";
import { isValidCidr } from "../../application/services/egress-policy";

dotenv.config({ quiet: true });

// Docker Compose sustituye una variable no definida en .env por una cadena vacía ("") en el
// contenedor, en vez de omitirla — por eso los campos opcionales con formato (email, hex, min
// length) deben tratar "" como "ausente" antes de validarse, o rechazan un valor que en la
// práctica significa "no configurado".
const emptyToUndefined = (val: unknown): unknown => (val === "" ? undefined : val);

/**
 * Booleano de entorno. `z.coerce.boolean()` no sirve: convierte cualquier texto no vacío en true,
 * incluido "false". Un valor no reconocido hace fallar el arranque en vez de adivinar.
 */
const envBoolean = (defaultValue: boolean) =>
  z.preprocess((val) => {
    if (val === undefined || val === "") return defaultValue;
    const normalized = String(val).trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "off"].includes(normalized)) return false;
    return val;
  }, z.boolean());

const cidrList = z.preprocess(
  (val) =>
    String(val ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  z.array(z.string().refine(isValidCidr, { error: (issue) => `CIDR inválido: '${String(issue.input)}' (ej. 10.20.0.0/16)` })),
);

const schema = z.object({
  AZKIN_PORT: z.coerce.number().int().positive().default(3000),
  // Solo para actualizar desde 1.x: la herramienta de migración lee de aquí, y el backend se niega
  // a arrancar con una base SQLite nueva y vacía si esta variable sigue definida (spec 10 §3.6).
  AZKIN_MONGO_URI: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  AZKIN_JWT_SECRET: z
    .string()
    .min(32, "AZKIN_JWT_SECRET debe tener al menos 32 caracteres (ej. 'openssl rand -hex 32') — de él se deriva también la clave de cifrado en reposo de TLS/federación"),
  AZKIN_JWT_EXPIRES_IN: z.coerce.number().int().positive().default(7200),
  AZKIN_CHECK_CONCURRENCY: z.coerce.number().int().positive().default(50),
  AZKIN_FIRST_CHECK_DELAY_MS: z.coerce.number().int().nonnegative().default(1000),
  // Umbral de latencia (ms) sobre el cual un monitor HTTP que responde OK pasa a DEGRADED
  // en vez de UP, sin esperar a que falle por timeout.
  AZKIN_DEGRADED_LATENCY_MS: z.coerce.number().int().positive().default(5000),
  // Intervalo de chequeo (segundos) mientras un monitor está DOWN o DEGRADED — permite
  // registrar la curva de recuperación sin esperar el intervalo normal configurado.
  AZKIN_ACCELERATED_INTERVAL_SECONDS: z.coerce.number().int().positive().default(15),
  // Guarda anti-flapping: más de este número de transiciones UP/DOWN/DEGRADADO
  // confirmadas dentro de AZKIN_FLAP_WINDOW_SECONDS suprime nuevas alertas (el heartbeat sigue
  // guardándose) hasta que el monitor se estabiliza por una ventana completa. Pensado para
  // sitios detrás de un CDN/WAF (Cloudflare, Vercel) cuyo borde puede oscilar por ruido propio
  // sin que el origen real esté afectado.
  AZKIN_FLAP_THRESHOLD: z.coerce.number().int().positive().default(4),
  AZKIN_FLAP_WINDOW_SECONDS: z.coerce.number().int().positive().default(300),
  // Sin default permisivo — se exige configuración explícita (puede ser "*" a propósito
  // en desarrollo, pero debe ser una decisión consciente, no un fallback silencioso del código).
  AZKIN_CORS_ORIGIN: z.string().min(1, "AZKIN_CORS_ORIGIN es requerido (usa '*' solo si es intencional)"),
  // Costo de bcrypt configurable por entorno (ej. reducirlo en tests, subirlo en prod).
  AZKIN_BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(10),
  // Credenciales de /metrics — sin fallback hardcodeado; si no están configuradas,
  // el endpoint queda inaccesible en vez de aceptar una contraseña conocida de antemano.
  AZKIN_PROMETHEUS_USER: z.preprocess(emptyToUndefined, z.string().optional()),
  AZKIN_PROMETHEUS_PASS: z.preprocess(emptyToUndefined, z.string().optional()),
  AZKIN_PROMETHEUS_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  // Variables del seeder: opcionales; si están presentes se crea el primer admin al arrancar
  AZKIN_FIRST_ADMIN_NAME: z.string().optional(),
  AZKIN_FIRST_ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.string().email().optional()),
  AZKIN_FIRST_ADMIN_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
  // Clave de 32 bytes en hex (64 caracteres) para cifrar la clave privada TLS en reposo. Opcional:
  // si se deja vacía, se deriva automáticamente de AZKIN_JWT_SECRET (ver resolve-tls-encryption-key.ts)
  // para que el cifrado en reposo funcione en cada nodo sin ningún paso manual. Fijarla solo si
  // se quiere una clave independiente del JWT secret. Sin restricción de formato aquí a propósito
  //: un valor explícito mal formado no debe poder tumbar el arranque completo del
  // backend — se valida por separado más abajo, con una advertencia en vez de `process.exit(1)`.
  AZKIN_TLS_ENCRYPTION_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  // SMTP a nivel de aplicación para correos transaccionales (recuperación de contraseña).
  AZKIN_SMTP_HOST: z.string().optional(),
  AZKIN_SMTP_PORT: z.coerce.number().int().positive().default(587),
  AZKIN_SMTP_SECURE: envBoolean(false),
  AZKIN_SMTP_USER: z.string().optional(),
  AZKIN_SMTP_PASSWORD: z.string().optional(),
  AZKIN_SMTP_FROM: z.string().optional(),
  // URL pública del frontend, usada para construir el enlace de recuperación de contraseña.
  AZKIN_APP_URL: z.string().optional(),
  // Carpeta que contiene las subcarpetas de Modos Temáticos (assets/huevo/<id>/*.gif), servida
  // públicamente en /theme-assets y escaneada en caliente por FsThemeModesScanner (spec/07-modos-tematicos.md).
  // Default relativo al working dir del proceso backend; en Docker se fija como ruta absoluta
  // vía compose (AZKIN_THEME_MODES_PATH=/app/assets/huevo).
  AZKIN_THEME_MODES_PATH: z.string().min(1).default("../assets/huevo"),
  // Zona horaria IANA por defecto de los informes programados, ej. "America/Lima".
  // Solo aplica a informes sin zona propia (definidos sin zona horaria, p. ej. vía API sin `timezone`).
  // Si se omite: la zona del proceso (TZ), y si tampoco hay, UTC.
  AZKIN_TIMEZONE: z.string().optional(),
  // API key de NVD para las alertas de CVE (spec 11 §5.1). La que guarde el Admin en el panel de
  // Seguridad tiene prioridad. Sin key NVD permite 5 peticiones cada 30 s; con key, 50.
  AZKIN_NVD_API_KEY: z.string().trim().optional(),
  // Política de conexiones salientes (checkers, webhooks, federación). La metadata de la nube y
  // las direcciones link-local/multicast se bloquean siempre.
  //   BLOCK_INTERNAL: loopback y red propia del contenedor. "auto" = solo si corre en Docker.
  //   BLOCK_PRIVATE: también las redes privadas (para instancias que no monitorean una LAN).
  //   BLOCKED_CIDRS: lista adicional separada por comas.
  AZKIN_EGRESS_BLOCK_INTERNAL: z.preprocess(
    (val) => (val === undefined || val === "" ? "auto" : String(val).trim().toLowerCase()),
    z.enum(["auto", "true", "false"]),
  ),
  AZKIN_EGRESS_BLOCK_PRIVATE: envBoolean(false),
  AZKIN_EGRESS_BLOCKED_CIDRS: cidrList,
  // Días que se guarda la auditoría. 0 = sin límite.
  AZKIN_AUDIT_RETENTION_DAYS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(3650).default(180)),
  // Archivo de la base SQLite. Relativo al directorio de trabajo: en Docker (/app) queda en
  // /app/data/azkin.db, el volumen persistente. Nunca en NFS/SMB ni compartido entre instancias.
  AZKIN_SQLITE_PATH: z.preprocess(emptyToUndefined, z.string().min(1).default("data/azkin.db")),
  // Copias diarias de la base que se conservan. 0 = sin copias.
  AZKIN_DB_BACKUP_KEEP: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(365).default(7)),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Fail-fast: sin configuración válida el proceso no arranca.
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

// Validación no fatal de AZKIN_TLS_ENCRYPTION_KEY — ver resolve-tls-encryption-key.ts.
// Si no está configurada, se deriva de AZKIN_JWT_SECRET (siempre presente, ver schema arriba).
const { value: tlsEncryptionKey, warning: tlsEncryptionKeyWarning } = resolveTlsEncryptionKey(
  raw.AZKIN_TLS_ENCRYPTION_KEY,
  raw.AZKIN_JWT_SECRET,
);
if (tlsEncryptionKeyWarning) {
  console.warn(tlsEncryptionKeyWarning);
}

export interface Env {
  port: number;
  mongoUri?: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  checkConcurrency: number;
  firstCheckDelayMs: number;
  degradedLatencyMs: number;
  acceleratedIntervalSeconds: number;
  flapThreshold: number;
  flapWindowSeconds: number;
  corsOrigin: string;
  bcryptCost: number;
  prometheusUser?: string;
  prometheusPass?: string;
  prometheusApiKey?: string;
  // Datos del primer administrador para el seeder automático al arrancar
  firstAdminName?: string;
  firstAdminEmail?: string;
  firstAdminPassword?: string;
  tlsEncryptionKey?: string;
  smtp: {
    host?: string;
    port: number;
    secure: boolean;
    user?: string;
    password?: string;
    from?: string;
  };
  appUrl?: string;
  themeModesPath: string;
  reportsDefaultTimeZone: string;
  /** `AZKIN_NVD_API_KEY` (spec 11 §5.1); la que guarde el Admin tiene prioridad. */
  nvdApiKey: string | null;
  /** Días que se conserva la auditoría; 0 = sin límite. */
  auditRetentionDays: number;
  sqlitePath: string;
  /** Copias diarias de la base que se conservan; 0 = sin copias. */
  dbBackupKeep: number;
  egress: {
    blockInternal: "auto" | boolean;
    blockPrivate: boolean;
    blockedCidrs: string[];
  };
}

export const env: Env = {
  port: raw.AZKIN_PORT,
  mongoUri: raw.AZKIN_MONGO_URI,
  jwtSecret: raw.AZKIN_JWT_SECRET,
  jwtExpiresInSeconds: raw.AZKIN_JWT_EXPIRES_IN,
  checkConcurrency: raw.AZKIN_CHECK_CONCURRENCY,
  firstCheckDelayMs: raw.AZKIN_FIRST_CHECK_DELAY_MS,
  degradedLatencyMs: raw.AZKIN_DEGRADED_LATENCY_MS,
  acceleratedIntervalSeconds: raw.AZKIN_ACCELERATED_INTERVAL_SECONDS,
  flapThreshold: raw.AZKIN_FLAP_THRESHOLD,
  flapWindowSeconds: raw.AZKIN_FLAP_WINDOW_SECONDS,
  corsOrigin: raw.AZKIN_CORS_ORIGIN,
  bcryptCost: raw.AZKIN_BCRYPT_COST,
  prometheusUser: raw.AZKIN_PROMETHEUS_USER,
  prometheusPass: raw.AZKIN_PROMETHEUS_PASS,
  prometheusApiKey: raw.AZKIN_PROMETHEUS_API_KEY,
  firstAdminName: raw.AZKIN_FIRST_ADMIN_NAME,
  firstAdminEmail: raw.AZKIN_FIRST_ADMIN_EMAIL,
  firstAdminPassword: raw.AZKIN_FIRST_ADMIN_PASSWORD,
  tlsEncryptionKey,
  smtp: {
    host: raw.AZKIN_SMTP_HOST,
    port: raw.AZKIN_SMTP_PORT,
    secure: raw.AZKIN_SMTP_SECURE,
    user: raw.AZKIN_SMTP_USER,
    password: raw.AZKIN_SMTP_PASSWORD,
    from: raw.AZKIN_SMTP_FROM,
  },
  // Si no se configuró explícitamente, se deriva de AZKIN_CORS_ORIGIN cuando esta ya es un
  // dominio real (no '*') — evita pedir la misma URL pública dos veces en el .env. Nunca se
  // deriva del request en sí (Host header): eso abriría password-reset poisoning (un atacante
  // podría falsificar el header y hacer que el link del correo apunte a un dominio propio).
  appUrl: raw.AZKIN_APP_URL || (raw.AZKIN_CORS_ORIGIN !== "*" ? raw.AZKIN_CORS_ORIGIN : undefined),
  themeModesPath: raw.AZKIN_THEME_MODES_PATH,
  reportsDefaultTimeZone: resolveDefaultTimeZone(raw.AZKIN_TIMEZONE),
  nvdApiKey: raw.AZKIN_NVD_API_KEY || null,
  auditRetentionDays: raw.AZKIN_AUDIT_RETENTION_DAYS,
  sqlitePath: path.resolve(raw.AZKIN_SQLITE_PATH),
  dbBackupKeep: raw.AZKIN_DB_BACKUP_KEEP,
  egress: {
    blockInternal: raw.AZKIN_EGRESS_BLOCK_INTERNAL === "auto" ? "auto" : raw.AZKIN_EGRESS_BLOCK_INTERNAL === "true",
    blockPrivate: raw.AZKIN_EGRESS_BLOCK_PRIVATE,
    blockedCidrs: raw.AZKIN_EGRESS_BLOCKED_CIDRS,
  },
};

// Advertencia de arranque para configuraciones explícitas pero permisivas —
// no bloquea el arranque (puede ser intencional en desarrollo), pero deja rastro visible.
if (env.corsOrigin === "*") {
  console.warn("[env] AZKIN_CORS_ORIGIN='*' permite cualquier origen. No usar en producción.");
}
if (!env.appUrl) {
  console.warn(
    "[env] AZKIN_APP_URL no configurado ni derivable de AZKIN_CORS_ORIGIN ('*'): el correo de " +
      "'recuperar contraseña' caerá a un modo degradado sin link/botón clicable (solo el token en texto plano).",
  );
}
if (raw.AZKIN_TIMEZONE && !isValidTimeZone(raw.AZKIN_TIMEZONE)) {
  console.warn(
    `[env] AZKIN_TIMEZONE='${raw.AZKIN_TIMEZONE}' no es una zona IANA válida; se usa '${env.reportsDefaultTimeZone}'.`,
  );
}
if (!env.prometheusApiKey && !(env.prometheusUser && env.prometheusPass)) {
  console.warn("[env] /metrics quedará inaccesible: no hay AZKIN_PROMETHEUS_API_KEY ni AZKIN_PROMETHEUS_USER+PASS configurados.");
}
if (env.bcryptCost < 10) {
  console.warn(`[env] AZKIN_BCRYPT_COST=${env.bcryptCost} está por debajo del mínimo recomendado (10) para producción — usar valores bajos solo para acelerar tests.`);
}
if (!(env.smtp.host && env.smtp.user && env.smtp.password)) {
  console.warn(
    "[env] AZKIN_SMTP_HOST/USER/PASSWORD incompletos: los correos (incluida la recuperación de contraseña) se registrarán en el log en vez de enviarse, salvo que configures un canal de notificación tipo Email como fuente de SMTP en /settings → Sistema.",
  );
}

// Credenciales de ejemplo de .env.example son placeholders con forma de contraseña real
// (no un valor obviamente falso como "CHANGE_ME"), así que un despliegue que las copie sin
// cambiarlas no lo nota a simple vista. Se detectan por comparación literal contra los valores
// exactos documentados en .env.example/backend/.env.example y se advierte fuerte al arrancar.
const KNOWN_EXAMPLE_CREDENTIALS = {
  AZKIN_FIRST_ADMIN_PASSWORD: "CambiarEstaContrasenaSegura123!",
  AZKIN_PROMETHEUS_PASS: "PrometheusScraperSecurePass123!",
} as const;

const usedExampleCredentials: string[] = [];
if (env.firstAdminPassword === KNOWN_EXAMPLE_CREDENTIALS.AZKIN_FIRST_ADMIN_PASSWORD) {
  usedExampleCredentials.push("AZKIN_FIRST_ADMIN_PASSWORD");
}
if (env.prometheusPass === KNOWN_EXAMPLE_CREDENTIALS.AZKIN_PROMETHEUS_PASS) {
  usedExampleCredentials.push("AZKIN_PROMETHEUS_PASS");
}
if (usedExampleCredentials.length > 0) {
  console.warn("=".repeat(78));
  console.warn("[env] ¡ADVERTENCIA DE SEGURIDAD! Estás usando credenciales de EJEMPLO del repositorio");
  console.warn(`[env] público sin cambiar: ${usedExampleCredentials.join(", ")}.`);
  console.warn("[env] Cualquiera que haya visto este repo (es público) conoce estos valores. Cámbialos");
  console.warn("[env] antes de exponer esta instancia fuera de tu red local/de confianza.");
  console.warn("=".repeat(78));
}
