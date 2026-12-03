// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Retención de la auditoría (QA-051): cada login fallido escribe una entrada, así que sin límite
 * la colección crece sin techo y se puede inflar a propósito. Se borra lo que pase de
 * `retentionDays`; con 0 se conserva todo.
 */
export class PurgeOldAuditLogsUseCase {
  constructor(
    private readonly auditLog: IAuditLogRepository,
    private readonly retentionDays: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<number> {
    if (this.retentionDays <= 0) return 0;
    const cutoff = new Date(this.now().getTime() - this.retentionDays * DAY_MS);
    return this.auditLog.deleteOlderThan(cutoff);
  }
}
