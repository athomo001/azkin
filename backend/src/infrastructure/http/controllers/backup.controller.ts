// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { CreateBackupUseCase } from "../../../application/use-cases/backup/create-backup.usecase";
import { ListBackupsUseCase } from "../../../application/use-cases/backup/list-backups.usecase";
import { GetBackupUseCase } from "../../../application/use-cases/backup/get-backup.usecase";
import { ImportBackupUseCase } from "../../../application/use-cases/backup/import-backup.usecase";
import { PurgeInstanceUseCase } from "../../../application/use-cases/backup/purge-instance.usecase";
import { GetPurgePreviewUseCase } from "../../../application/use-cases/backup/get-purge-preview.usecase";
import { DeleteBackupUseCase } from "../../../application/use-cases/backup/delete-backup.usecase";
import {
  assertBackupPassphrase,
  decryptBackupFile,
  encryptBackupFile,
  isEncryptedBackupFile,
} from "../../../application/services/backup-file-envelope";

/** Si llegó una contraseña, el respaldo sale cifrado; sin ella, en claro (compatibilidad con la API). */
function hasPassphrase(passphrase: unknown): boolean {
  return passphrase !== undefined && passphrase !== null && passphrase !== "";
}

async function asDownload(payload: unknown, passphrase: unknown): Promise<unknown> {
  if (!hasPassphrase(passphrase)) return payload;
  return encryptBackupFile(payload, passphrase as string);
}

export class BackupController {
  constructor(
    private readonly createUseCase: CreateBackupUseCase,
    private readonly listUseCase: ListBackupsUseCase,
    private readonly getUseCase: GetBackupUseCase,
    private readonly importUseCase: ImportBackupUseCase,
    private readonly purgeUseCase: PurgeInstanceUseCase,
    private readonly purgePreviewUseCase: GetPurgePreviewUseCase,
    private readonly deleteUseCase: DeleteBackupUseCase,
    private readonly firstAdminEmail: string | undefined,
    private readonly firstAdminName: string | undefined,
  ) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const userId = req.adminId!;
    const strategy = req.body.strategy === "replace" ? "replace" : "accumulate";
    // Se valida antes de crear: con una contraseña inválida no debe quedar un respaldo a medias.
    if (hasPassphrase(req.body.passphrase)) assertBackupPassphrase(req.body.passphrase);
    const result = await this.createUseCase.execute({ userId, strategy });
    res.status(201).json({
      id: result.backup.id,
      strategy: result.backup.strategy,
      createdAt: result.backup.createdAt,
      deletedCount: result.deletedCount,
      payload: await asDownload(result.backup.payload, req.body?.passphrase),
    });
  };

  list = async (_req: Request, res: Response): Promise<void> => {
    const backups = await this.listUseCase.execute();
    res.status(200).json(backups.map((b) => ({ id: b.id, strategy: b.strategy, createdAt: b.createdAt })));
  };

  download = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    const backup = await this.getUseCase.execute(req.adminId!, id);
    res.status(200).json(await asDownload(backup.payload, req.body?.passphrase));
  };

  import = async (req: Request, res: Response): Promise<void> => {
    const userId = req.adminId!;
    // Un respaldo cifrado llega como { file, passphrase }; uno en claro, como el payload directo.
    const body: Request["body"] = isEncryptedBackupFile(req.body?.file)
      ? await decryptBackupFile(req.body.file, req.body.passphrase)
      : req.body;
    const result = await this.importUseCase.execute({
      userId,
      monitors: body?.monitors,
      notifications: body?.notifications,
      admins: body?.admins,
      viewers: body?.viewers,
      vulnerabilities: body?.vulnerabilities,
    });
    res.status(200).json(result);
  };

  purge = async (req: Request, res: Response): Promise<void> => {
    const result = await this.purgeUseCase.execute({
      firstAdminEmail: this.firstAdminEmail,
      firstAdminName: this.firstAdminName,
      actorId: req.userId!,
      currentPassword: req.body?.currentPassword,
      ip: req.ip,
    });
    res.status(200).json(result);
  };

  purgePreview = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.purgePreviewUseCase.execute({
      firstAdminEmail: this.firstAdminEmail,
      firstAdminName: this.firstAdminName,
    });
    res.status(200).json(result);
  };

  delete = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    await this.deleteUseCase.execute(req.adminId!, id);
    res.status(204).send();
  };
}
