// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  ConsumedFederationEnrollmentToken,
  CreateFederationEnrollmentTokenData,
  IFederationEnrollmentTokenRepository,
} from "../../../../application/ports/repositories/federation-enrollment-token-repository";
import { newId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

export class SqliteFederationEnrollmentTokenRepository implements IFederationEnrollmentTokenRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateFederationEnrollmentTokenData): Promise<void> {
    this.db.run("INSERT INTO federation_enrollment_tokens (id, token_hash, created_by_id, expires_at) VALUES (?, ?, ?, ?)", [
      newId(this.now()),
      data.tokenHash,
      requireId(data.createdById, "createdById"),
      data.expiresAt.getTime(),
    ]);
  }

  async consumeValid(tokenHash: string): Promise<ConsumedFederationEnrollmentToken | null> {
    // DELETE … RETURNING: buscar y borrar en una sola sentencia garantiza el uso único.
    const row = this.db.get<{ created_by_id: string }>(
      "DELETE FROM federation_enrollment_tokens WHERE token_hash = ? AND expires_at > ? RETURNING created_by_id",
      [tokenHash, this.now()],
    );
    return row ? { createdById: row.created_by_id } : null;
  }
}
