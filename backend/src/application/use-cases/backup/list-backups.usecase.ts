// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IBackupRepository } from "../../ports/repositories/backup-repository";
import { IBackup } from "../../../domain/entities/backup";

/**
 * Caso de uso para listar los respaldos persistidos de un usuario (metadatos + payload).
 */
export class ListBackupsUseCase {
  constructor(private readonly backups: IBackupRepository) {}

  async execute(): Promise<IBackup[]> {
    return this.backups.findAll();
  }
}
