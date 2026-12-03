// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ITokenService } from "../../ports/services/security";
import { AuthSessionService } from "../../services/auth-sessions";

export interface LogoutInput {
  /** Cookie de refresh, si llegó. */
  refreshToken?: string;
  /** Access token del header Authorization, si llegó. */
  accessToken?: string;
}

/**
 * Cierra la sesión en el servidor (QA-041): al borrarla dejan de valer su refresh token y los
 * access tokens ya emitidos. Basta con uno de los dos tokens; si ninguno es válido no hay nada que
 * cerrar.
 */
export class LogoutUseCase {
  constructor(
    private readonly tokens: ITokenService,
    private readonly sessions: AuthSessionService,
  ) {}

  async execute(input: LogoutInput): Promise<void> {
    const sessionId = this.sessionIdOf(input.refreshToken, "refresh") ?? this.sessionIdOf(input.accessToken, "access");
    if (sessionId) await this.sessions.end(sessionId);
  }

  private sessionIdOf(token: string | undefined, type: "access" | "refresh"): string | undefined {
    if (!token) return undefined;
    try {
      return this.tokens.verify(token, type).sessionId;
    } catch {
      return undefined;
    }
  }
}
