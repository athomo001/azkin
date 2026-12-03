// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import crypto from "crypto";
import { IFederationEnrollmentTokenRepository } from "../../ports/repositories/federation-enrollment-token-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { ValidationError } from "../../../domain/errors/domain-error";
import { sha256Hex } from "../../services/hashing";

const TOKEN_TTL_MS = 20 * 60 * 1000; // 20 minutos

export interface CreateEnrollmentTokenInput {
  actorId: string;
}

export interface CreateEnrollmentTokenOutput {
  /** Código opaco (base64url de `{ url, token }`) que el Admin de la otra instancia pega una
   * sola vez para unirse — el Admin solo copia "un código", no dos datos separados. */
  code: string;
  expiresAt: Date;
}

/**
 * Genera un token de enrollment de un solo uso para invitar a otra instancia Azkin a federarse
 * (AZ-049). Mismo patrón que `RequestPasswordResetUseCase`: solo se persiste el hash SHA-256 y
 * la expiración; el token crudo se devuelve una única vez y nunca se guarda en texto plano.
 */
export class CreateEnrollmentTokenUseCase {
  constructor(
    private readonly tokens: IFederationEnrollmentTokenRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly resolveOwnUrl: () => Promise<string | null>,
  ) {}

  async execute(input: CreateEnrollmentTokenInput): Promise<CreateEnrollmentTokenOutput> {
    const ownUrl = await this.resolveOwnUrl();
    if (!ownUrl) {
      throw new ValidationError(
        "Configura la dirección pública de esta instancia en /settings → Multi-Región antes de generar un código",
      );
    }

    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = sha256Hex(token);
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

    await this.tokens.create({ tokenHash, createdById: input.actorId, expiresAt });

    const code = Buffer.from(JSON.stringify({ url: ownUrl, token, label: ownUrl })).toString("base64url");

    await this.auditLog.record({
      actorId: input.actorId,
      action: "FEDERATION_TOKEN_CREATED",
      targetType: "federation-enrollment-token",
    });

    return { code, expiresAt };
  }
}
