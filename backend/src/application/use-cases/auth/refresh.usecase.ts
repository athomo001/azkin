// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { IUserRepository } from "../../ports/repositories/user-repository";
import { ITokenService } from "../../ports/services/security";
import { AccountBlockedError, UnauthorizedError } from "../../../domain/errors/domain-error";
import { AuthOutput } from "../../dtos/auth-output";
import { issueSessionTokens, isSessionStillValid } from "../../services/session-tokens";

export interface RefreshInput {
  token: string; // Token de refresco recibido
}

/**
 * Caso de uso para renovar los tokens de acceso a partir de un refresh token válido.
 * Valida la expiración, firma y busca los datos más recientes del usuario.
 */
export class RefreshUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly tokens: ITokenService,
  ) {}

  async execute(input: RefreshInput): Promise<AuthOutput> {
    try {
      const decoded = this.tokens.verify(input.token, "refresh");
      const user = await this.users.findById(decoded.userId);
      if (!user) {
        throw new UnauthorizedError("Usuario inexistente o eliminado");
      }

      if (user.isBlocked) {
        throw new AccountBlockedError();
      }

      // QA-004: la contraseña cambió después de emitido este refresh token → sesión cerrada.
      if (!isSessionStillValid(user, decoded.tokenVersion)) {
        throw new UnauthorizedError("La sesión fue cerrada por un cambio de contraseña");
      }

      // Emite un access token nuevo con los claims vigentes en la BD y rota el refresh token
      // (reduce la ventana de un token filtrado). TV: el refresh conserva su duración de 1 año.
      const { token, refreshToken } = issueSessionTokens(this.tokens, user);

      return {
        token,
        refreshToken,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          adminId: user.adminId,
          permissions: user.permissions,
          isTvSessionEnabled: user.isTvSessionEnabled ?? false,
          preferences: {
            themeMode: user.preferences?.themeMode ?? null,
          },
        },
      };
    } catch (error) {
      if (error instanceof UnauthorizedError || error instanceof AccountBlockedError) throw error;
      throw new UnauthorizedError("Falta token / inválido / expirado");
    }
  }
}
