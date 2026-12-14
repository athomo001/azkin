// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import http from "http";
import cors from "cors";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import pLimit from "p-limit";
import cron from "node-cron";
import { Server } from "socket.io";
import { logger } from "./infrastructure/logger";
import { getErrorMessage } from "./application/services/get-error-message";

import { Env } from "./infrastructure/config/env";
import { IScheduler } from "./application/ports/services/scheduler";

// Repositories
import { StoredSecrets } from "./infrastructure/persistence/stored-secrets";
import { SqliteDb } from "./infrastructure/persistence/sqlite/sqlite-db";
import { defaultBackupDir, scheduleDatabaseJobs } from "./infrastructure/persistence/sqlite/database-jobs";
import { SqliteUserRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-user.repository";
import { SqliteMonitorRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-monitor.repository";
import { SqliteHeartbeatRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-heartbeat.repository";
import { SqliteNotificationRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-notification.repository";
import { SqliteBackupRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-backup.repository";
import { SqliteAttemptThrottleRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-attempt-throttle.repository";
import { SqliteAuditLogRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-audit-log.repository";
import { SqliteApiKeyRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-api-key.repository";
import {
  SqliteAppSmtpSettingsRepository,
  SqliteFederationSettingsRepository,
  SqliteMonitoringEngineSettingsRepository,
  SqliteThemeModeSettingsRepository,
} from "./infrastructure/persistence/sqlite/repositories/sqlite-settings.repositories";
import { SqliteMaintenanceRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-maintenance.repository";
import { SqliteReportDefinitionRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-report-definition.repository";
import { SqliteMonitorComponentRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-monitor-component.repository";
import { SqliteMonitorFingerprintRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-monitor-fingerprint.repository";
import { SqliteCveFindingRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-cve-finding.repository";
import {
  SqliteCpeLookupCache,
  SqliteVulnerabilitySettingsRepository,
} from "./infrastructure/persistence/sqlite/repositories/sqlite-vulnerability.repositories";
import { HttpFingerprinter } from "./infrastructure/vulnerability/http-fingerprinter";
import { SnmpFingerprinter } from "./infrastructure/vulnerability/snmp-fingerprinter";
import { NvdCpeDictionary } from "./infrastructure/vulnerability/nvd-cpe-dictionary";
import { NvdClient } from "./infrastructure/vulnerability/nvd-client";
import { NvdCveSource } from "./infrastructure/vulnerability/nvd-cve-source";
import { EuvdCveSource } from "./infrastructure/vulnerability/euvd-cve-source";
import { CisaKevCatalog } from "./infrastructure/vulnerability/kev-catalog";
import { OpenCtiClient } from "./infrastructure/vulnerability/opencti-client";
import { CveAlertSender } from "./infrastructure/notifier/cve-alert-sender";
import { RunVulnCheckUseCase } from "./application/use-cases/vulnerabilities/run-vuln-check.usecase";
import { VulnerabilityAdminUseCase } from "./application/use-cases/vulnerabilities/vulnerability-admin.usecase";
import { VulnerabilityController } from "./infrastructure/http/controllers/vulnerability.controller";
import { monitorComponentRoutes, vulnerabilityRoutes } from "./infrastructure/http/routes/vulnerability.routes";
import { buildCpe } from "./infrastructure/vulnerability/cpe";
import { MonitorFingerprinter } from "./infrastructure/vulnerability/monitor-fingerprinter";
import { loadDefaultCatalog } from "./infrastructure/vulnerability/fingerprint-catalog";
import { RunFingerprintsUseCase } from "./application/use-cases/vulnerabilities/run-fingerprints.usecase";
import { SqliteFederatedInstanceRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-federated-instance.repository";
import { SqliteFederationEnrollmentTokenRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-federation-enrollment-token.repository";
import { SqliteFederatedMonitorLinkRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-federated-monitor-link.repository";
import { SqliteFederatedHeartbeatRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-federated-heartbeat.repository";
import { SqliteInstanceIdentityRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-instance-identity.repository";
import { SqliteMonitorDebugTraceRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-monitor-debug-trace.repository";
import { SqliteAuthSessionRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-auth-session.repository";
import { FieldCipher } from "./infrastructure/security/field-cipher";
import { PurgeOldAuditLogsUseCase } from "./application/use-cases/audit-log/purge-old-audit-logs.usecase";
import { AttemptThrottle, LOGIN_ATTEMPT_POLICY, PASSWORD_RESET_EMAIL_POLICY } from "./application/services/attempt-throttle";

// Services
import { JwtTokenService } from "./infrastructure/security/jwt-token-service";
import { BcryptPasswordHasher } from "./infrastructure/security/bcrypt-password-hasher";
import { SocketIoGateway } from "./infrastructure/realtime/socketio.gateway";
import { SetMonitorDebugUseCase } from "./application/use-cases/debug/set-monitor-debug.usecase";
import { ExpireDebugModesUseCase } from "./application/use-cases/debug/expire-debug-modes.usecase";
import { DeleteDebugTracesUseCase } from "./application/use-cases/debug/delete-debug-traces.usecase";
import { CheckNowUseCase } from "./application/use-cases/debug/check-now.usecase";
import { GetDebugDataUseCase } from "./application/use-cases/debug/get-debug-data.usecase";
import { DebugController } from "./infrastructure/http/controllers/debug.controller";
import { GetMonitorFlappingUseCase } from "./application/use-cases/stats/get-monitor-flapping.usecase";
import { debugRoutes } from "./infrastructure/http/routes/debug.routes";
import { MultichannelNotifier } from "./infrastructure/notifier/multichannel-notifier";
import { CheckerRegistry } from "./infrastructure/checkers/registry";
import { HttpChecker } from "./infrastructure/checkers/http.checker";
import { PingChecker } from "./infrastructure/checkers/ping.checker";
import { PortChecker } from "./infrastructure/checkers/port.checker";
import { DnsChecker } from "./infrastructure/checkers/dns.checker";
import { SnmpChecker } from "./infrastructure/checkers/snmp.checker";
import { InMemoryScheduler } from "./infrastructure/scheduler/in-memory-scheduler";
// encryptPrivateKey/decryptPrivateKey: cifrado AES-256-GCM compartido, usado por la federación de
// instancias para cifrar en reposo el secreto compartido entre pares — no queda nada más
// que lo use desde que se eliminó el listener HTTPS nativo del backend.
import { encryptPrivateKey, decryptPrivateKey } from "./infrastructure/security/tls-key-cipher";
import { SmtpMailer } from "./infrastructure/notifier/smtp-mailer";
import { loadAzkinLogo } from "./infrastructure/assets/load-logo";
import { ResolveAppSmtpConfig } from "./application/services/resolve-app-smtp-config";
import { ResolveMonitoringEngineConfig } from "./application/services/resolve-monitoring-engine-config";
import { ResolveDefaultAlertRecipients } from "./application/services/resolve-default-alert-recipients";
import { PdfmakeReportRenderer } from "./infrastructure/reporting/pdfmake-report-renderer";
import { FederationFetchClient } from "./infrastructure/security/federation-fetch-client";
import { FsThemeModesScanner } from "./infrastructure/theme-modes/fs-theme-modes-scanner";

// Use cases
import { RegisterUseCase } from "./application/use-cases/auth/register.usecase";
import { LoginUseCase } from "./application/use-cases/auth/login.usecase";
import { RefreshUseCase } from "./application/use-cases/auth/refresh.usecase";
import { LogoutUseCase } from "./application/use-cases/auth/logout.usecase";
import { AuthSessionService } from "./application/services/auth-sessions";
import { RequestPasswordResetUseCase } from "./application/use-cases/auth/request-password-reset.usecase";
import { ResetPasswordUseCase } from "./application/use-cases/auth/reset-password.usecase";
import { CreateMonitorUseCase } from "./application/use-cases/monitors/create-monitor.usecase";
import { ListMonitorsUseCase } from "./application/use-cases/monitors/list-monitors.usecase";
import { UpdateMonitorUseCase } from "./application/use-cases/monitors/update-monitor.usecase";
import { DeleteMonitorUseCase } from "./application/use-cases/monitors/delete-monitor.usecase";
import { BulkDeleteMonitorsUseCase } from "./application/use-cases/monitors/bulk-delete-monitors.usecase";
import { ExecuteCheckUseCase } from "./application/use-cases/monitoring/execute-check.usecase";
import { GetHistoryUseCase } from "./application/use-cases/stats/get-history.usecase";
import { GetGroupsUseCase } from "./application/use-cases/stats/get-groups.usecase";
import { GetGroupOverviewUseCase } from "./application/use-cases/stats/get-group-overview.usecase";
import { GetRecentEventsUseCase } from "./application/use-cases/stats/get-recent-events.usecase";
import { GetMonitorEventsUseCase } from "./application/use-cases/stats/get-monitor-events.usecase";
import { GetGroupEventsUseCase } from "./application/use-cases/stats/get-group-events.usecase";
import { CreateMaintenanceWindowUseCase } from "./application/use-cases/maintenance/create-maintenance-window.usecase";
import { ListMaintenanceWindowsUseCase } from "./application/use-cases/maintenance/list-maintenance-windows.usecase";
import { UpdateMaintenanceWindowUseCase } from "./application/use-cases/maintenance/update-maintenance-window.usecase";
import { EndMaintenanceWindowUseCase } from "./application/use-cases/maintenance/end-maintenance-window.usecase";
import { DeleteMaintenanceWindowUseCase } from "./application/use-cases/maintenance/delete-maintenance-window.usecase";
import { CreateReportDefinitionUseCase } from "./application/use-cases/reports/create-report-definition.usecase";
import { ListReportDefinitionsUseCase } from "./application/use-cases/reports/list-report-definitions.usecase";
import { UpdateReportDefinitionUseCase } from "./application/use-cases/reports/update-report-definition.usecase";
import { DeleteReportDefinitionUseCase } from "./application/use-cases/reports/delete-report-definition.usecase";
import { GenerateReportDataUseCase } from "./application/use-cases/reports/generate-report-data.usecase";
import { SendReportEmailUseCase } from "./application/use-cases/reports/send-report-email.usecase";
import { SendTestReportUseCase } from "./application/use-cases/reports/send-test-report.usecase";
import { DownloadReportPdfUseCase } from "./application/use-cases/reports/download-report-pdf.usecase";
import { RunScheduledReportsUseCase } from "./application/use-cases/reports/run-scheduled-reports.usecase";

// Use cases de Viewers y Backup
import { ListViewersUseCase } from "./application/use-cases/users/list-viewers.usecase";
import { CreateViewerUseCase } from "./application/use-cases/users/create-viewer.usecase";
import { CreateAdminUseCase } from "./application/use-cases/users/create-admin.usecase";
import { ListAdminsUseCase } from "./application/use-cases/users/list-admins.usecase";
import { UpdateAdminUseCase } from "./application/use-cases/users/update-admin.usecase";
import { SetAdminBlockedUseCase } from "./application/use-cases/users/set-admin-blocked.usecase";
import { DeleteAdminUseCase } from "./application/use-cases/users/delete-admin.usecase";
import { UpdateViewerPermissionsUseCase } from "./application/use-cases/users/update-viewer-permissions.usecase";
import { DeleteViewerUseCase } from "./application/use-cases/users/delete-viewer.usecase";
import { PromoteViewerToAdminUseCase } from "./application/use-cases/users/promote-viewer-to-admin.usecase";
import { CreateBackupUseCase } from "./application/use-cases/backup/create-backup.usecase";
import { ListBackupsUseCase } from "./application/use-cases/backup/list-backups.usecase";
import { GetBackupUseCase } from "./application/use-cases/backup/get-backup.usecase";
import { ImportBackupUseCase } from "./application/use-cases/backup/import-backup.usecase";
import { PurgeInstanceUseCase } from "./application/use-cases/backup/purge-instance.usecase";
import { GetPurgePreviewUseCase } from "./application/use-cases/backup/get-purge-preview.usecase";
import { DeleteBackupUseCase } from "./application/use-cases/backup/delete-backup.usecase";
import { BulkImportMonitorsFromCsvUseCase } from "./application/use-cases/backup/bulk-import-monitors-from-csv.usecase";
import { ExportMonitorAssetsUseCase } from "./application/use-cases/monitors/export-monitor-assets.usecase";
import { ImportMonitorAssetsUseCase } from "./application/use-cases/monitors/import-monitor-assets.usecase";
import { BulkAssignNotificationUseCase } from "./application/use-cases/monitors/bulk-assign-notification.usecase";
import { BulkUpdateMonitorsUseCase } from "./application/use-cases/monitors/bulk-update-monitors.usecase";

// Use cases de Notificaciones
import { CreateNotificationUseCase } from "./application/use-cases/notifications/create-notification.usecase";
import { ListNotificationsUseCase } from "./application/use-cases/notifications/list-notifications.usecase";
import { UpdateNotificationUseCase } from "./application/use-cases/notifications/update-notification.usecase";
import { DeleteNotificationUseCase } from "./application/use-cases/notifications/delete-notification.usecase";
import { TestNotificationUseCase } from "./application/use-cases/notifications/test-notification.usecase";

// Use cases de Sistema (SMTP de aplicación / motor de monitoreo)
import { GetSmtpStatusUseCase } from "./application/use-cases/system/get-smtp-status.usecase";
import { SendTestEmailUseCase } from "./application/use-cases/system/send-test-email.usecase";
import { GetAppSmtpChannelUseCase } from "./application/use-cases/system/get-app-smtp-channel.usecase";
import { SetAppSmtpChannelUseCase } from "./application/use-cases/system/set-app-smtp-channel.usecase";
import { GetMonitoringEngineSettingsUseCase } from "./application/use-cases/system/get-monitoring-engine-settings.usecase";
import { SetMonitoringEngineSettingsUseCase } from "./application/use-cases/system/set-monitoring-engine-settings.usecase";
import { GetSponsorStatusUseCase } from "./application/use-cases/system/get-sponsor-status.usecase";
import { GetInstanceIdentityUseCase } from "./application/use-cases/system/get-instance-identity.usecase";
import { PropagateSponsorUnlockUseCase } from "./application/use-cases/system/propagate-sponsor-unlock.usecase";

// Use cases de Modos Temáticos (spec/07-modos-tematicos.md)
import { ListThemeModesUseCase } from "./application/use-cases/theme-modes/list-theme-modes.usecase";
import { SetThemeModeSettingsUseCase } from "./application/use-cases/theme-modes/set-theme-mode-settings.usecase";

// Use cases de API Keys (API pública)
import { CreateApiKeyUseCase } from "./application/use-cases/api-keys/create-api-key.usecase";
import { ListApiKeysUseCase } from "./application/use-cases/api-keys/list-api-keys.usecase";
import { RevokeApiKeyUseCase } from "./application/use-cases/api-keys/revoke-api-key.usecase";
import { DeleteApiKeyUseCase } from "./application/use-cases/api-keys/delete-api-key.usecase";
import { ListAuditLogUseCase } from "./application/use-cases/audit-log/list-audit-log.usecase";

// Use cases de Herramientas de diagnóstico (DNS Lookup / Reverse, no persistidas)
import { DnsLookupUseCase } from "./application/use-cases/tools/dns-lookup.usecase";
import { DnsReverseLookupUseCase } from "./application/use-cases/tools/dns-reverse-lookup.usecase";

// Use cases de Federación de instancias
import { CreateEnrollmentTokenUseCase } from "./application/use-cases/federation/create-enrollment-token.usecase";
import { JoinFederationUseCase } from "./application/use-cases/federation/join-federation.usecase";
import { AcceptEnrollmentUseCase } from "./application/use-cases/federation/accept-enrollment.usecase";
import { GetFederationOwnUrlUseCase } from "./application/use-cases/federation/get-federation-own-url.usecase";
import { SetFederationOwnUrlUseCase } from "./application/use-cases/federation/set-federation-own-url.usecase";
import { TestAddressConnectionUseCase } from "./application/use-cases/federation/test-address-connection.usecase";
import { TestFederatedInstanceConnectionUseCase } from "./application/use-cases/federation/test-federated-instance-connection.usecase";
import { ListFederatedInstancesUseCase } from "./application/use-cases/federation/list-federated-instances.usecase";
import { RevokeFederatedInstanceUseCase } from "./application/use-cases/federation/revoke-federated-instance.usecase";
import { ReactivateFederatedInstanceUseCase } from "./application/use-cases/federation/reactivate-federated-instance.usecase";
import { DeleteFederatedInstanceUseCase } from "./application/use-cases/federation/delete-federated-instance.usecase";
import { ListLocalMonitorsForPeerUseCase } from "./application/use-cases/federation/list-local-monitors-for-peer.usecase";
import { ListRemoteMonitorsUseCase } from "./application/use-cases/federation/list-remote-monitors.usecase";
import { CreateFederatedMonitorLinkUseCase } from "./application/use-cases/federation/create-federated-monitor-link.usecase";
import { AutoLinkFederatedMonitorsUseCase } from "./application/use-cases/federation/auto-link-federated-monitors.usecase";
import { ListFederatedMonitorLinksUseCase } from "./application/use-cases/federation/list-federated-monitor-links.usecase";
import { DeleteFederatedMonitorLinkUseCase } from "./application/use-cases/federation/delete-federated-monitor-link.usecase";
import { RegisterPeerMonitorLinkUseCase } from "./application/use-cases/federation/register-peer-monitor-link.usecase";
import { RunFederationSyncUseCase } from "./application/use-cases/federation/run-federation-sync.usecase";
import { RespondToSyncRequestUseCase } from "./application/use-cases/federation/respond-to-sync-request.usecase";
import { GetFederatedComparisonUseCase } from "./application/use-cases/federation/get-federated-comparison.usecase";
import { FEDERATION_SYNC_INTERVAL_MINUTES } from "./application/use-cases/federation/federation-limits";

// HTTP
import { AuthController } from "./infrastructure/http/controllers/auth.controller";
import { MonitorController } from "./infrastructure/http/controllers/monitor.controller";
import { StatsController } from "./infrastructure/http/controllers/stats.controller";
import { UserController } from "./infrastructure/http/controllers/user.controller";
import { BackupController } from "./infrastructure/http/controllers/backup.controller";
import { NotificationController } from "./infrastructure/http/controllers/notification.controller";
import { SystemController } from "./infrastructure/http/controllers/system.controller";
import { ApiKeyController } from "./infrastructure/http/controllers/api-key.controller";
import { AuditLogController } from "./infrastructure/http/controllers/audit-log.controller";
import { MaintenanceController } from "./infrastructure/http/controllers/maintenance.controller";
import { ReportController } from "./infrastructure/http/controllers/report.controller";
import { FederationController } from "./infrastructure/http/controllers/federation.controller";
import { FederationPeerController } from "./infrastructure/http/controllers/federation-peer.controller";
import { ThemeModeController } from "./infrastructure/http/controllers/theme-mode.controller";
import { ToolsController } from "./infrastructure/http/controllers/tools.controller";

import { authRoutes } from "./infrastructure/http/routes/auth.routes";
import { monitorRoutes } from "./infrastructure/http/routes/monitor.routes";
import { statsRoutes } from "./infrastructure/http/routes/stats.routes";
import { userRoutes } from "./infrastructure/http/routes/user.routes";
import { backupRoutes } from "./infrastructure/http/routes/backup.routes";
import { notificationRoutes } from "./infrastructure/http/routes/notification.routes";
import { systemRoutes } from "./infrastructure/http/routes/system.routes";
import { apiKeyRoutes } from "./infrastructure/http/routes/api-key.routes";
import { auditLogRoutes } from "./infrastructure/http/routes/audit-log.routes";
import { maintenanceRoutes } from "./infrastructure/http/routes/maintenance.routes";
import { reportRoutes } from "./infrastructure/http/routes/report.routes";
import { federationRoutes } from "./infrastructure/http/routes/federation.routes";
import { federationPeerRoutes } from "./infrastructure/http/routes/federation-peer.routes";
import { themeModeRoutes } from "./infrastructure/http/routes/theme-mode.routes";
import { toolsRoutes } from "./infrastructure/http/routes/tools.routes";
import { makeVerifyPeerSecret } from "./infrastructure/http/middlewares/verify-peer-secret";

import { makeAuthGuard } from "./infrastructure/http/middlewares/auth-guard";
import { makeApiKeyAuth } from "./infrastructure/http/middlewares/api-key-auth";
import { makeCredentialRateLimiter } from "./infrastructure/http/middlewares/rate-limit";
import {
  assertLiteralAllowed,
  configureEgressPolicy,
  isRunningInContainer,
  localInterfaceCidrs,
  safeLookup,
} from "./infrastructure/security/safe-egress";
import { ReceivePushHeartbeatUseCase } from "./application/use-cases/push/receive-push-heartbeat.usecase";
import { PushController } from "./infrastructure/http/controllers/push.controller";
import { pushRoutes } from "./infrastructure/http/routes/push.routes";
import { makeMetricsAuth } from "./infrastructure/http/middlewares/metrics-auth";
import { errorHandler } from "./infrastructure/http/middlewares/error-handler";
import { licenseNotice } from "./infrastructure/http/middlewares/license-notice";
import { asyncHandler } from "./infrastructure/http/middlewares/async-handler";
import { GetMetricsUseCase } from "./application/use-cases/system/get-metrics.usecase";
import { MetricsController } from "./infrastructure/http/controllers/metrics.controller";
// package.json queda fuera de rootDir: se lee en ejecución en vez de importarlo.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const packageVersion: string = require("../package.json").version;
/** La imagen publicada trae su versión (incluidas las de prueba, `X.Y.Z-dev.N`); un build local, no. */
const appVersion: string =
  process.env.AZKIN_APP_VERSION && process.env.AZKIN_APP_VERSION !== "local" ? process.env.AZKIN_APP_VERSION : packageVersion;

/** Tope de body para las rutas de importación (ver el express.json de esas rutas). */
const IMPORT_BODY_LIMIT = "10mb";

export interface AppContainer {
  server: http.Server;
  scheduler: IScheduler;
  /** Detiene las tareas periódicas y cierra Socket.IO (apagado ordenado). */
  stopBackgroundWork: () => Promise<void>;
}

/**
 * Composition root: instancia y cablea todas las dependencias (DI manual).
 * El orden respeta la regla: io necesita el server; el resto se construye después
 * y las rutas se montan sobre el app ya creado.
 */
/** Fija la política de conexiones salientes antes de construir cualquier checker. */
function applyEgressPolicy(env: Env): void {
  const blockInternal = env.egress.blockInternal === "auto" ? isRunningInContainer() : env.egress.blockInternal;
  const internalCidrs = blockInternal ? localInterfaceCidrs() : [];
  configureEgressPolicy({
    blockLoopback: blockInternal,
    blockPrivate: env.egress.blockPrivate,
    internalCidrs,
    extraCidrs: env.egress.blockedCidrs,
  });
  logger.info(
    `[Egress] Bloqueado: metadata de la nube y link-local` +
      (blockInternal ? `, loopback y red interna (${internalCidrs.join(", ") || "sin interfaces"})` : "") +
      (env.egress.blockPrivate ? ", redes privadas" : "") +
      (env.egress.blockedCidrs.length ? `, ${env.egress.blockedCidrs.join(", ")}` : ""),
  );
}

export function buildContainer(env: Env, db: SqliteDb): AppContainer {
  applyEgressPolicy(env);
  const app = express();
  // Confía en el primer hop (nginx del contenedor frontend) para resolver la IP real del
  // cliente desde X-Forwarded-For — requerido para que express-rate-limit limite
  // por IP de cliente real y no por la IP interna del proxy.
  app.set("trust proxy", 1);
  // Cabeceras de seguridad básicas. El backend solo sirve JSON (nunca HTML), así que una
  // CSP `default-src 'none'` es segura de aplicar sin romper nada; `frameAncestors: 'none'` cubre
  // clickjacking. HSTS queda con el default de helmet (inofensivo sobre HTTP plano, solo tiene
  // efecto si el cliente llega por HTTPS).
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
    }),
  );
  app.use(cors({ origin: env.corsOrigin }));
  // Las importaciones (respaldo completo, CSV de monitores, JSON de activos) superan con
  // facilidad los 100 KB por defecto y fallaban con 413. Solo esas rutas aceptan hasta 10 MB; el
  // resto de la API mantiene el límite chico. Al quedar el body ya parseado, el express.json()
  // global de abajo no lo vuelve a procesar.
  app.use(
    [
      "/api/v1/backup/import",
      "/api/v1/monitors/bulk-import",
      "/api/v1/monitors/import-assets",
      "/api/public/v1/monitors/bulk-import",
      "/api/public/v1/monitors/import-assets",
    ],
    express.json({ limit: IMPORT_BODY_LIMIT }),
  );
  app.use(express.json());
  app.use(cookieParser());
  app.use(licenseNotice);
  // Servido público (sin JWT, mismo nivel de exposición que tenía antes 'nyan-cat.gif' en
  // frontend/public) de los GIFs de Modos Temáticos — ver spec/07-modos-tematicos.md §5.1.
  // Cache agresivo porque el contenido de cada archivo es efectivamente inmutable (agregar un
  // modo nuevo es agregar un archivo, no reescribir uno existente).
  app.use("/theme-assets", express.static(env.themeModesPath, { maxAge: "365d", immutable: true }));

  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: env.corsOrigin } });

  // Seguridad
  const tokens = new JwtTokenService(env.jwtSecret, env.jwtExpiresInSeconds);
  const hasher = new BcryptPasswordHasher(env.bcryptCost);

  // Repositorios. Los secretos de canales, monitores y respaldos se cifran en reposo.
  const storedSecrets = new StoredSecrets(env.tlsEncryptionKey ? new FieldCipher(env.tlsEncryptionKey) : null);
  const users = new SqliteUserRepository(db);
  const monitors = new SqliteMonitorRepository(db, storedSecrets);
  const heartbeats = new SqliteHeartbeatRepository(db);
  const notifications = new SqliteNotificationRepository(db, storedSecrets);
  const backupsRepo = new SqliteBackupRepository(db, storedSecrets);
  const auditLog = new SqliteAuditLogRepository(db);
  const apiKeysRepo = new SqliteApiKeyRepository(db);
  const appSmtpSettingsRepo = new SqliteAppSmtpSettingsRepository(db);
  const maintenanceRepo = new SqliteMaintenanceRepository(db);
  const monitoringEngineSettingsRepo = new SqliteMonitoringEngineSettingsRepository(db);
  const reportDefinitionsRepo = new SqliteReportDefinitionRepository(db, env.reportsDefaultTimeZone);
  const federatedInstancesRepo = new SqliteFederatedInstanceRepository(db);
  const federationTokensRepo = new SqliteFederationEnrollmentTokenRepository(db);
  const federatedMonitorLinksRepo = new SqliteFederatedMonitorLinkRepository(db);
  const federatedHeartbeatsRepo = new SqliteFederatedHeartbeatRepository(db);
  const federationSettingsRepo = new SqliteFederationSettingsRepository(db);
  const themeModeSettingsRepo = new SqliteThemeModeSettingsRepository(db);
  const instanceIdentityRepo = new SqliteInstanceIdentityRepository(db);
  // Dirección pública guardada una sola vez por el Admin (ver SetFederationOwnUrlUseCase) — se
  // reutiliza al invitar y al unirse, en vez de pedirla a mano en cada una. `null` si todavía no
  // se configuró (los use-cases que la necesitan lanzan un error claro pidiendo configurarla).
  const resolveOwnUrl = async (): Promise<string | null> => (await federationSettingsRepo.getActive())?.ownUrl ?? null;
  // Federación de instancias: el secreto compartido de cada par se cifra en reposo con
  // AZKIN_TLS_ENCRYPTION_KEY (derivada sola de AZKIN_JWT_SECRET si no se configuró explícita) —
  // reutiliza tls-key-cipher.ts tal cual.
  const federationEncryptionKey = env.tlsEncryptionKey ?? "";
  const federationClient = new FederationFetchClient();
  // Escaneo en caliente de assets/huevo/ (D1 de spec/07-modos-tematicos.md) — TTL de 60s
  // aplicado dentro de la propia clase, ver fs-theme-modes-scanner.ts.
  const themeModesScanner = new FsThemeModesScanner(env.themeModesPath);

  // SMTP de aplicación: por defecto AZKIN_SMTP_* del .env, o el de un canal de notificación
  // "email" reutilizado si el admin eligió uno (ver ResolveAppSmtpConfig).
  const smtpConfigResolver = new ResolveAppSmtpConfig(appSmtpSettingsRepo, notifications, env.smtp);
  const mailer = new SmtpMailer(smtpConfigResolver);
  // "Correo de alertas global" para informes: reutiliza el mismo canal ya elegido como
  // SMTP de Aplicación, tomando su destinatario configurado (ver ResolveDefaultAlertRecipients).
  const defaultAlertRecipients = new ResolveDefaultAlertRecipients(appSmtpSettingsRepo, notifications);
  const reportPdfRenderer = new PdfmakeReportRenderer();

  // Configuración del motor de monitoreo: por defecto AZKIN_DEGRADED_LATENCY_MS/
  // AZKIN_ACCELERATED_INTERVAL_SECONDS del .env, o el override que haya guardado un Admin
  // desde /settings (ver ResolveMonitoringEngineConfig).
  const monitoringConfigResolver = new ResolveMonitoringEngineConfig(monitoringEngineSettingsRepo, {
    degradedLatencyMs: env.degradedLatencyMs,
    acceleratedIntervalSeconds: env.acceleratedIntervalSeconds,
    flapThreshold: env.flapThreshold,
    flapWindowSeconds: env.flapWindowSeconds,
  });

  // Tiempo real + alertas
  const authSessions = new AuthSessionService(tokens, new SqliteAuthSessionRepository(db));
  const publisher = new SocketIoGateway(io, tokens, users, authSessions);
  const notifier = new MultichannelNotifier(notifications, auditLog, auditLog, { appSmtp: smtpConfigResolver });

  // Checkers + concurrencia
  const limit = pLimit(env.checkConcurrency);
  const registry = new CheckerRegistry(
    [new HttpChecker(), new PingChecker(), new PortChecker(), new DnsChecker(), new SnmpChecker()],
    limit,
  );

  // Motor de monitoreo
  // Trazas del modo debug (tabla propia, se purgan a los 15 días).
  const debugTracesRepo = new SqliteMonitorDebugTraceRepository(db);
  const executeCheck = new ExecuteCheckUseCase(
    registry,
    heartbeats,
    publisher,
    notifier,
    maintenanceRepo,
    monitoringConfigResolver,
    debugTracesRepo,
  );
  const scheduler = new InMemoryScheduler(monitors, executeCheck, heartbeats, publisher, notifier, env.firstCheckDelayMs);

  // Casos de uso
  const register = new RegisterUseCase(users, hasher, authSessions);
  const attemptThrottles = new SqliteAttemptThrottleRepository(db);
  const login = new LoginUseCase(users, hasher, authSessions, auditLog, new AttemptThrottle(attemptThrottles, LOGIN_ATTEMPT_POLICY));
  const refresh = new RefreshUseCase(users, tokens, authSessions, auditLog);
  const requestPasswordReset = new RequestPasswordResetUseCase(
    users,
    mailer,
    auditLog,
    new AttemptThrottle(attemptThrottles, PASSWORD_RESET_EMAIL_POLICY),
    loadAzkinLogo(),
  );
  const resetPassword = new ResetPasswordUseCase(users, hasher, auditLog);
  const monitorComponentsRepo = new SqliteMonitorComponentRepository(db);
  const monitorFingerprintsRepo = new SqliteMonitorFingerprintRepository(db);
  const cveFindingsRepo = new SqliteCveFindingRepository(db);
  const monitorVulnCleanup = {
    deleteFingerprint: (monitorId: string) => monitorFingerprintsRepo.deleteByMonitor(monitorId),
    resolveByMonitor: (monitorId: string, reason: string) => cveFindingsRepo.resolveByMonitor(monitorId, reason),
    resetCveChecks: (monitorId: string) => monitorComponentsRepo.resetCveChecksByMonitor(monitorId),
  };
  const createMonitor = new CreateMonitorUseCase(monitors, scheduler, auditLog);
  const listMonitors = new ListMonitorsUseCase(monitors, heartbeats);
  const updateMonitor = new UpdateMonitorUseCase(monitors, scheduler, auditLog, monitorVulnCleanup);
  // Modo debug y "Probar ahora".
  const expireDebugModes = new ExpireDebugModesUseCase(monitors, scheduler, auditLog);
  const debugController = new DebugController(
    new SetMonitorDebugUseCase(monitors, scheduler, auditLog, debugTracesRepo),
    new DeleteDebugTracesUseCase(debugTracesRepo, monitors, auditLog),
    new CheckNowUseCase(monitors, registry, monitoringConfigResolver, debugTracesRepo),
    new GetDebugDataUseCase(monitors, debugTracesRepo),
    updateMonitor,
    debugTracesRepo,
    auditLog,
    users,
    appVersion,
  );
  const deleteMonitor = new DeleteMonitorUseCase(monitors, heartbeats, scheduler, auditLog);
  const bulkDeleteMonitors = new BulkDeleteMonitorsUseCase(monitors, heartbeats, scheduler, auditLog);
  const bulkImportMonitorsFromCsv = new BulkImportMonitorsFromCsvUseCase(monitors, scheduler, auditLog);
  const exportMonitorAssets = new ExportMonitorAssetsUseCase(monitors);
  const importMonitorAssets = new ImportMonitorAssetsUseCase(monitors, scheduler, auditLog, monitorVulnCleanup);
  const bulkAssignNotification = new BulkAssignNotificationUseCase(monitors, scheduler, auditLog);
  const bulkUpdateMonitors = new BulkUpdateMonitorsUseCase(monitors, scheduler, auditLog, monitorVulnCleanup);
  const getHistory = new GetHistoryUseCase(monitors, heartbeats);
  const getGroups = new GetGroupsUseCase(monitors);
  const getGroupOverview = new GetGroupOverviewUseCase(monitors, heartbeats);
  const getRecentEvents = new GetRecentEventsUseCase(monitors, heartbeats);
  const getMonitorEvents = new GetMonitorEventsUseCase(monitors, heartbeats);
  const getGroupEvents = new GetGroupEventsUseCase(monitors, heartbeats);
  const createMaintenanceWindow = new CreateMaintenanceWindowUseCase(maintenanceRepo, auditLog);
  const listMaintenanceWindows = new ListMaintenanceWindowsUseCase(maintenanceRepo);
  const updateMaintenanceWindow = new UpdateMaintenanceWindowUseCase(maintenanceRepo, auditLog);
  const endMaintenanceWindow = new EndMaintenanceWindowUseCase(maintenanceRepo, auditLog);
  const deleteMaintenanceWindow = new DeleteMaintenanceWindowUseCase(maintenanceRepo, auditLog);

  // Informes periódicos de disponibilidad
  const createReportDefinition = new CreateReportDefinitionUseCase(reportDefinitionsRepo, auditLog);
  const listReportDefinitions = new ListReportDefinitionsUseCase(reportDefinitionsRepo);
  const updateReportDefinition = new UpdateReportDefinitionUseCase(reportDefinitionsRepo, auditLog);
  const deleteReportDefinition = new DeleteReportDefinitionUseCase(reportDefinitionsRepo, auditLog);
  const generateReportData = new GenerateReportDataUseCase(
    monitors,
    heartbeats,
    cveFindingsRepo,
    monitorComponentsRepo,
  );
  const sendReportEmail = new SendReportEmailUseCase(
    generateReportData,
    reportPdfRenderer,
    mailer,
    defaultAlertRecipients,
    reportDefinitionsRepo,
  );
  const sendTestReport = new SendTestReportUseCase(reportDefinitionsRepo, sendReportEmail, auditLog);
  const downloadReportPdf = new DownloadReportPdfUseCase(reportDefinitionsRepo, generateReportData, reportPdfRenderer);
  const runScheduledReports = new RunScheduledReportsUseCase(reportDefinitionsRepo, sendReportEmail);

  // Alertas de CVE (spec 11): inventario de software y detección de versiones programada.
  const vulnerabilitySettingsRepo = new SqliteVulnerabilitySettingsRepository(db, storedSecrets);
  // La API key de NVD solo se configura en Ajustes → Seguridad (CVE) y se relee en cada tick: el
  // cliente la pide de forma síncrona. Un solo cliente: el límite de NVD es por proceso, no por consulta.
  let nvdApiKey: string | null = null;
  const nvdClient = new NvdClient({ apiKey: () => nvdApiKey });
  const cpeDictionary = new NvdCpeDictionary(new SqliteCpeLookupCache(db), { client: nvdClient });
  const openCtiClient = new OpenCtiClient();
  const fingerprintCatalog = loadDefaultCatalog();
  const runFingerprints = new RunFingerprintsUseCase(
    monitors,
    monitorFingerprintsRepo,
    monitorComponentsRepo,
    cveFindingsRepo,
    vulnerabilitySettingsRepo,
    new MonitorFingerprinter(new HttpFingerprinter(fingerprintCatalog), new SnmpFingerprinter(fingerprintCatalog), cpeDictionary),
  );
  const runVulnCheck = new RunVulnCheckUseCase({
    settings: vulnerabilitySettingsRepo,
    components: monitorComponentsRepo,
    findings: cveFindingsRepo,
    monitors,
    cveSource: new NvdCveSource(nvdClient),
    euvdSource: new EuvdCveSource(),
    alertSender: new CveAlertSender(mailer, notifier, notifications),
    defaultRecipients: () => defaultAlertRecipients.resolve(),
    timeZone: env.reportsDefaultTimeZone,
    kevCatalog: new CisaKevCatalog(),
    openCti: openCtiClient,
  });
  const vulnerabilityController = new VulnerabilityController(
    new VulnerabilityAdminUseCase({
      settings: vulnerabilitySettingsRepo,
      components: monitorComponentsRepo,
      fingerprints: monitorFingerprintsRepo,
      findings: cveFindingsRepo,
      monitors,
      auditLog,
      runFingerprints,
      runVulnCheck,
      cpeDictionary,
      openCti: openCtiClient,
      smtp: smtpConfigResolver,
      defaultRecipients: () => defaultAlertRecipients.resolve(),
      timeZone: env.reportsDefaultTimeZone,
      buildCpe,
    }),
  );
  const runFingerprintTick = async (): Promise<void> => {
    nvdApiKey = (await vulnerabilitySettingsRepo.get()).nvdApiKey;
    // La detección y la revisión de CVEs no se esperan entre sí: cada una se protege de solaparse.
    await Promise.all([
      runFingerprints.execute().then((results) => {
        // Software nuevo o con otra versión: se cruza ya, sin esperar la próxima revisión.
        if (results.some((r) => r.inventoryChanged)) {
          void runVulnCheck.recheckInventory().catch((err) => {
            logger.error(`[Vulnerabilidades] Fallo inesperado al revisar el inventario: ${getErrorMessage(err)}`);
          });
        }
      }),
      runVulnCheck.tick().catch((err) => {
        logger.error(`[Vulnerabilidades] Fallo inesperado en la revisión de CVEs: ${getErrorMessage(err)}`);
      }),
    ]);
  };

  // Instanciación de Use cases de Viewers y Backup
  const listViewers = new ListViewersUseCase(users);
  const createViewer = new CreateViewerUseCase(users, hasher, auditLog);
  const createAdmin = new CreateAdminUseCase(users, hasher, auditLog);
  const listAdmins = new ListAdminsUseCase(users);
  const updateAdmin = new UpdateAdminUseCase(users, auditLog);
  const setAdminBlocked = new SetAdminBlockedUseCase(users, auditLog);
  const deleteAdmin = new DeleteAdminUseCase(users, auditLog);
  const updateViewerPermissions = new UpdateViewerPermissionsUseCase(users, auditLog);
  const deleteViewer = new DeleteViewerUseCase(users, auditLog);
  const promoteViewerToAdmin = new PromoteViewerToAdminUseCase(users, auditLog, authSessions);
  const backupVulnerabilities = { settings: vulnerabilitySettingsRepo, components: monitorComponentsRepo };
  const createBackup = new CreateBackupUseCase(monitors, backupsRepo, auditLog, notifications, users, backupVulnerabilities);
  const listBackups = new ListBackupsUseCase(backupsRepo);
  const getBackup = new GetBackupUseCase(backupsRepo, auditLog);
  const importBackup = new ImportBackupUseCase(
    monitors,
    scheduler,
    notifications,
    users,
    auditLog,
    backupVulnerabilities,
    monitorVulnCleanup,
  );
  const purgeInstance = new PurgeInstanceUseCase(
    users,
    monitors,
    notifications,
    apiKeysRepo,
    auditLog,
    backupsRepo,
    scheduler,
    hasher,
  );
  const getPurgePreview = new GetPurgePreviewUseCase(users);
  const deleteBackup = new DeleteBackupUseCase(backupsRepo, auditLog);

  // Instanciación de Use cases de Notificaciones
  const listNotifications = new ListNotificationsUseCase(notifications);
  const createNotification = new CreateNotificationUseCase(notifications, auditLog);
  const updateNotification = new UpdateNotificationUseCase(notifications, auditLog);
  const deleteNotification = new DeleteNotificationUseCase(notifications, monitors, scheduler, auditLog);
  const testNotification = new TestNotificationUseCase(notifications, notifier);

  // Instanciación de Use cases de Sistema (SMTP de aplicación / motor de monitoreo)
  const getAppSmtpChannel = new GetAppSmtpChannelUseCase(appSmtpSettingsRepo, notifications);
  const setAppSmtpChannel = new SetAppSmtpChannelUseCase(appSmtpSettingsRepo, notifications, auditLog);
  const getMonitoringEngineSettings = new GetMonitoringEngineSettingsUseCase(monitoringEngineSettingsRepo, {
    degradedLatencyMs: env.degradedLatencyMs,
    acceleratedIntervalSeconds: env.acceleratedIntervalSeconds,
    flapThreshold: env.flapThreshold,
    flapWindowSeconds: env.flapWindowSeconds,
  });
  const setMonitoringEngineSettings = new SetMonitoringEngineSettingsUseCase(monitoringEngineSettingsRepo, auditLog);
  const getSponsorStatus = new GetSponsorStatusUseCase(instanceIdentityRepo);
  const getInstanceIdentity = new GetInstanceIdentityUseCase(instanceIdentityRepo);

  // Instanciación de Use cases de Modos Temáticos (spec/07-modos-tematicos.md)
  const listThemeModes = new ListThemeModesUseCase(themeModesScanner, themeModeSettingsRepo);
  const setThemeModeSettings = new SetThemeModeSettingsUseCase(themeModeSettingsRepo, auditLog);

  // Instanciación de Use cases de API Keys (API pública)
  const createApiKey = new CreateApiKeyUseCase(apiKeysRepo, auditLog);
  const listApiKeys = new ListApiKeysUseCase(apiKeysRepo);
  const revokeApiKey = new RevokeApiKeyUseCase(apiKeysRepo, auditLog);
  const deleteApiKey = new DeleteApiKeyUseCase(apiKeysRepo, auditLog);

  // Controllers
  const authController = new AuthController(
    register,
    login,
    refresh,
    requestPasswordReset,
    resetPassword,
    new LogoutUseCase(tokens, authSessions),
    users,
    smtpConfigResolver,
    env.appUrl,
  );
  const monitorController = new MonitorController(
    createMonitor,
    listMonitors,
    updateMonitor,
    deleteMonitor,
    bulkDeleteMonitors,
    bulkImportMonitorsFromCsv,
    exportMonitorAssets,
    importMonitorAssets,
    bulkAssignNotification,
    bulkUpdateMonitors,
  );
  const statsController = new StatsController(getHistory, getGroups, getGroupOverview, getRecentEvents, getMonitorEvents, getGroupEvents, new GetMonitorFlappingUseCase(monitors, heartbeats));
  const userController = new UserController(
    listViewers,
    createViewer,
    updateViewerPermissions,
    deleteViewer,
    createAdmin,
    listAdmins,
    updateAdmin,
    setAdminBlocked,
    deleteAdmin,
    users,
    hasher,
    auditLog,
    listThemeModes,
    authSessions,
    promoteViewerToAdmin,
  );
  const backupController = new BackupController(
    createBackup,
    listBackups,
    getBackup,
    importBackup,
    purgeInstance,
    getPurgePreview,
    deleteBackup,
    env.firstAdminEmail,
    env.firstAdminName,
  );
  const notificationController = new NotificationController(
    listNotifications,
    createNotification,
    updateNotification,
    deleteNotification,
    testNotification,
  );
  const getSmtpStatus = new GetSmtpStatusUseCase();
  const sendTestEmail = new SendTestEmailUseCase(mailer);
  const systemController = new SystemController(
    getSmtpStatus,
    sendTestEmail,
    smtpConfigResolver,
    getAppSmtpChannel,
    setAppSmtpChannel,
    getMonitoringEngineSettings,
    setMonitoringEngineSettings,
    getSponsorStatus,
    getInstanceIdentity,
  );
  const apiKeyController = new ApiKeyController(createApiKey, listApiKeys, revokeApiKey, deleteApiKey);
  const themeModeController = new ThemeModeController(listThemeModes, setThemeModeSettings, "/theme-assets");
  const listAuditLog = new ListAuditLogUseCase(auditLog, users);
  const auditLogController = new AuditLogController(listAuditLog);

  // Instanciación de Use cases de Herramientas de diagnóstico (DNS Lookup / Reverse)
  const dnsLookup = new DnsLookupUseCase();
  const dnsReverseLookup = new DnsReverseLookupUseCase();
  const toolsController = new ToolsController(dnsLookup, dnsReverseLookup);

  // Instanciación de Use cases de Federación de instancias
  const createEnrollmentToken = new CreateEnrollmentTokenUseCase(federationTokensRepo, auditLog, resolveOwnUrl);
  const joinFederation = new JoinFederationUseCase(
    federatedInstancesRepo,
    federationClient,
    auditLog,
    resolveOwnUrl,
    encryptPrivateKey,
    federationEncryptionKey,
  );
  const acceptEnrollment = new AcceptEnrollmentUseCase(
    federationTokensRepo,
    federatedInstancesRepo,
    auditLog,
    encryptPrivateKey,
    federationEncryptionKey,
    publisher,
  );
  const getFederationOwnUrl = new GetFederationOwnUrlUseCase(federationSettingsRepo);
  const setFederationOwnUrl = new SetFederationOwnUrlUseCase(federationSettingsRepo, auditLog);
  const egressGuard = { assertLiteral: assertLiteralAllowed, lookup: safeLookup };
  const testAddressConnection = new TestAddressConnectionUseCase(egressGuard);
  const testFederatedInstanceConnection = new TestFederatedInstanceConnectionUseCase(federatedInstancesRepo, egressGuard);
  const listFederatedInstances = new ListFederatedInstancesUseCase(federatedInstancesRepo);
  const revokeFederatedInstance = new RevokeFederatedInstanceUseCase(
    federatedInstancesRepo,
    auditLog,
    federationClient,
    decryptPrivateKey,
    federationEncryptionKey,
  );
  const reactivateFederatedInstance = new ReactivateFederatedInstanceUseCase(federatedInstancesRepo, auditLog);
  const deleteFederatedInstance = new DeleteFederatedInstanceUseCase(
    federatedInstancesRepo,
    federatedMonitorLinksRepo,
    monitors,
    deleteMonitor,
    auditLog,
    federationClient,
    decryptPrivateKey,
    federationEncryptionKey,
    publisher,
  );
  // Misma cascada de borrado, pero SIN cliente/clave de federación: la usa el endpoint que recibe
  // el aviso de un par que se borró de su lado, así se limpia la copia local sin volver a notificar
  // hacia afuera (evita un ping-pong infinito entre ambas instancias).
  const handlePeerFederationDeleted = new DeleteFederatedInstanceUseCase(
    federatedInstancesRepo,
    federatedMonitorLinksRepo,
    monitors,
    deleteMonitor,
    auditLog,
    undefined,
    undefined,
    undefined,
    publisher,
  );
  const listLocalMonitorsForPeer = new ListLocalMonitorsForPeerUseCase(monitors, heartbeats);
  const listRemoteMonitors = new ListRemoteMonitorsUseCase(federatedInstancesRepo, federationClient, decryptPrivateKey, federationEncryptionKey);
  const createFederatedMonitorLink = new CreateFederatedMonitorLinkUseCase(
    federatedMonitorLinksRepo,
    federatedInstancesRepo,
    monitors,
    auditLog,
  );
  const listFederatedMonitorLinks = new ListFederatedMonitorLinksUseCase(federatedMonitorLinksRepo);
  const deleteFederatedMonitorLink = new DeleteFederatedMonitorLinkUseCase(federatedMonitorLinksRepo, auditLog);
  const getFederatedComparison = new GetFederatedComparisonUseCase(
    federatedMonitorLinksRepo,
    federatedInstancesRepo,
    federatedHeartbeatsRepo,
    heartbeats,
    monitors,
  );
  const propagateSponsorUnlock = new PropagateSponsorUnlockUseCase(
    instanceIdentityRepo,
    federatedInstancesRepo,
    federationClient,
    decryptPrivateKey,
    federationEncryptionKey,
    auditLog,
  );
  const runFederationSync = new RunFederationSyncUseCase(
    federatedInstancesRepo,
    federatedMonitorLinksRepo,
    federatedHeartbeatsRepo,
    federationClient,
    mailer,
    defaultAlertRecipients,
    decryptPrivateKey,
    federationEncryptionKey,
    heartbeats,
    propagateSponsorUnlock,
  );
  const autoLinkFederatedMonitors = new AutoLinkFederatedMonitorsUseCase(
    federatedInstancesRepo,
    federatedMonitorLinksRepo,
    monitors,
    listRemoteMonitors,
    auditLog,
    heartbeats,
    federationClient,
    decryptPrivateKey,
    federationEncryptionKey,
    publisher,
  );
  autoLinkFederatedMonitors.setSyncTrigger(() => runFederationSync.execute());
  createFederatedMonitorLink.setSyncTrigger(() => runFederationSync.execute());
  acceptEnrollment.setOnEnrolledCallback(async (instanceId, createdById) => {
    await runFederationSync.execute().catch(() => {});
    await autoLinkFederatedMonitors.execute(createdById, instanceId);
  });
  joinFederation.setOnEnrolledCallback(async (instanceId, createdById) => {
    await runFederationSync.execute().catch(() => {});
    await autoLinkFederatedMonitors.execute(createdById, instanceId);
  });

  const federationController = new FederationController(
    createEnrollmentToken,
    joinFederation,
    acceptEnrollment,
    listFederatedInstances,
    revokeFederatedInstance,
    reactivateFederatedInstance,
    deleteFederatedInstance,
    listRemoteMonitors,
    createFederatedMonitorLink,
    autoLinkFederatedMonitors,
    listFederatedMonitorLinks,
    deleteFederatedMonitorLink,
    getFederatedComparison,
    getFederationOwnUrl,
    setFederationOwnUrl,
    testAddressConnection,
    testFederatedInstanceConnection,
  );
  const respondToSyncRequest = new RespondToSyncRequestUseCase(heartbeats);
  const registerPeerMonitorLink = new RegisterPeerMonitorLinkUseCase(federatedMonitorLinksRepo, monitors, auditLog, publisher);
  const federationPeerController = new FederationPeerController(
    listLocalMonitorsForPeer,
    respondToSyncRequest,
    federatedInstancesRepo,
    registerPeerMonitorLink,
    handlePeerFederationDeleted,
    instanceIdentityRepo,
    propagateSponsorUnlock,
  );
  const maintenanceController = new MaintenanceController(
    createMaintenanceWindow,
    listMaintenanceWindows,
    updateMaintenanceWindow,
    endMaintenanceWindow,
    deleteMaintenanceWindow,
  );
  const reportController = new ReportController(
    createReportDefinition,
    listReportDefinitions,
    updateReportDefinition,
    deleteReportDefinition,
    sendTestReport,
    downloadReportPdf,
    env.reportsDefaultTimeZone,
  );
  const getMetrics = new GetMetricsUseCase(monitors, heartbeats);
  const metricsController = new MetricsController(getMetrics);

  // Rutas
  const authGuard = makeAuthGuard(tokens, users, authSessions);
  const apiKeyAuth = makeApiKeyAuth(apiKeysRepo, users);
  // Límites por credencial (ver makeCredentialRateLimiter).
  const publicApiRateLimit = makeCredentialRateLimiter("x-api-key", 300, 1);
  const federationPeerRateLimit = makeCredentialRateLimiter("x-federation-secret", 300, 1);
  const metricsAuth = makeMetricsAuth(env);
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", version: appVersion, uptimeSeconds: Math.floor(process.uptime()) });
  });

  app.get("/metrics", metricsAuth, asyncHandler(metricsController.handle));

  app.use("/api/v1/auth", authRoutes(authController));
  // Monitoreo pasivo — público, el pushToken es la credencial (ver push.routes.ts).
  app.use("/api/v1/push", pushRoutes(new PushController(new ReceivePushHeartbeatUseCase(monitors, scheduler))));
  // Antes que /monitors: el inventario de un monitor es solo de Admin (spec 11 §7).
  app.use("/api/v1/monitors/:id/components", authGuard, monitorComponentRoutes(vulnerabilityController));
  app.use("/api/v1/monitors", authGuard, monitorRoutes(monitorController));
  app.use("/api/v1/vulnerabilities", authGuard, vulnerabilityRoutes(vulnerabilityController));
  app.use("/api/v1/stats", authGuard, statsRoutes(statsController));
  app.use("/api/v1/users", authGuard, userRoutes(userController));
  app.use("/api/v1/backup", authGuard, backupRoutes(backupController));
  app.use("/api/v1/notifications", authGuard, notificationRoutes(notificationController));
  app.use("/api/v1/system", systemRoutes(systemController, authGuard));
  app.use("/api/v1/api-keys", authGuard, apiKeyRoutes(apiKeyController));
  app.use("/api/v1/audit-log", authGuard, auditLogRoutes(auditLogController));
  app.use("/api/v1/maintenance", authGuard, maintenanceRoutes(maintenanceController));
  app.use("/api/v1/reports", authGuard, reportRoutes(reportController));
  app.use("/api/v1/theme-modes", authGuard, themeModeRoutes(themeModeController));
  // Sin requireRole: disponible para cualquier rol autenticado, igual que /monitors.
  app.use("/api/v1/tools", authGuard, toolsRoutes(toolsController));
  // Modo debug y "Probar ahora" (solo Admin, ver debug.routes.ts).
  app.use("/api/v1/debug", authGuard, debugRoutes(debugController));
  // Sin authGuard a nivel de mount: /enrollments es pública (la llama el backend de la instancia
  // remota, no un usuario con sesión); /tokens e /instances aplican authGuard+requireRole("admin")
  // dentro del propio router (ver federation.routes.ts), igual que auth.routes.ts con /login.
  app.use("/api/v1/federation", federationRoutes(federationController, authGuard));
  // Endpoints peer-to-peer: corren sobre el mismo app/puerto que el resto de la API, sin
  // sesión JWT — la autorización es el secreto compartido en el header X-Federation-Secret (ver
  // verify-peer-secret.ts), no un certificado de cliente ni un listener dedicado.
  const verifyPeerSecret = makeVerifyPeerSecret(federatedInstancesRepo, decryptPrivateKey, federationEncryptionKey);
  app.use("/api/v1/federation/peer", federationPeerRateLimit, federationPeerRoutes(federationPeerController, verifyPeerSecret));
  // API pública autenticada por API Key en vez de sesión JWT — reutiliza el mismo
  // MonitorController/monitorRoutes, sin duplicar lógica de negocio.
  app.use("/api/public/v1/monitors", publicApiRateLimit, apiKeyAuth, monitorRoutes(monitorController));
  app.use(errorHandler);

  // Tick del cron de informes periódicos: cada minuto envía las definiciones
  // cuyo `nextRunAt` ya venció — así se respeta la hora EXACTA (hh:mm) configurada, en la zona
  // horaria de cada definición. La consulta es barata (pocas definiciones, índice por nextRunAt).
  // `RunScheduledReportsUseCase` captura errores por definición; este catch es solo una red de
  // seguridad ante un fallo catastrófico (ej. la base sin responder al listar definiciones).
  const minuteTick = cron.schedule("* * * * *", () => {
    runScheduledReports.execute().catch((err) => {
      logger.error(`[Reports] Fallo inesperado en el tick del cron de informes: ${getErrorMessage(err)}`);
    });
    // Mismo tick — detección de versiones de las alertas de CVE (no hace nada si están apagadas).
    runFingerprintTick().catch((err) => {
      logger.error(`[Vulnerabilidades] Fallo inesperado en el tick de detección: ${getErrorMessage(err)}`);
    });
    // Mismo tick — apaga los modos debug vencidos (con registro en la auditoría).
    expireDebugModes.execute().catch((err) => {
      logger.error(`[Debug] Fallo al vencer modos debug: ${getErrorMessage(err)}`);
    });
  });

  // Tick de sondeo periódico de federación: `RunFederationSyncUseCase` ya
  // captura errores por instancia/vínculo individualmente; este catch es solo red de seguridad.
  // Retención de la auditoría: una vez al arrancar y luego todos los días de madrugada.
  const purgeOldAuditLogs = new PurgeOldAuditLogsUseCase(auditLog, env.auditRetentionDays);
  const runAuditPurge = () => {
    purgeOldAuditLogs
      .execute()
      .then((deleted) => {
        if (deleted > 0) logger.info(`[Auditoría] ${deleted} entradas con más de ${env.auditRetentionDays} días eliminadas`);
      })
      .catch((err) => logger.error(`[Auditoría] Fallo al purgar entradas antiguas: ${getErrorMessage(err)}`));
  };
  runAuditPurge();
  const auditPurgeTick = cron.schedule("17 3 * * *", runAuditPurge);

  const federationTick = cron.schedule(`*/${FEDERATION_SYNC_INTERVAL_MINUTES} * * * *`, () => {
    runFederationSync.execute().catch((err) => {
      logger.error(`[Federation] Fallo inesperado en el tick de sondeo: ${getErrorMessage(err)}`);
    });
  });

  // Purga de lo vencido, mantenimiento y copia diaria de la base.
  const stopDatabaseJobs = scheduleDatabaseJobs(db, { backupKeep: env.dbBackupKeep, backupDir: defaultBackupDir(env.sqlitePath) });

  return {
    server,
    scheduler,
    stopBackgroundWork: async () => {
      await Promise.all([minuteTick.stop(), federationTick.stop(), auditPurgeTick.stop(), stopDatabaseJobs()]);
      await new Promise<void>((resolve) => io.close(() => resolve()));
    },
  };
}


