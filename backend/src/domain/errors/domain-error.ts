// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Error de dominio: expone un `code` estable y su equivalente HTTP.
 * El `errorHandler` de la capa HTTP lo traduce al envelope de error de la API.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly httpStatus: number;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  readonly code = "VALIDATION_ERROR";
  readonly httpStatus = 400;

  constructor(
    message = "Validation failed",
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export class UnauthorizedError extends DomainError {
  readonly code = "UNAUTHORIZED";
  readonly httpStatus = 401;

  constructor(message = "Unauthorized") {
    super(message);
  }
}

export class InvalidCredentialsError extends DomainError {
  readonly code = "INVALID_CREDENTIALS";
  readonly httpStatus = 401;

  constructor(message = "Invalid email or password") {
    super(message);
  }
}

export class EmailTakenError extends DomainError {
  readonly code = "EMAIL_TAKEN";
  readonly httpStatus = 409;

  constructor(message = "Email already registered") {
    super(message);
  }
}

export class ForbiddenError extends DomainError {
  readonly code = "FORBIDDEN";
  readonly httpStatus = 403;

  constructor(message = "No tiene permisos para realizar esta acción") {
    super(message);
  }
}

export class AccountBlockedError extends DomainError {
  readonly code = "ACCOUNT_BLOCKED";
  readonly httpStatus = 403;

  constructor(message = "Esta cuenta ha sido bloqueada por un administrador") {
    super(message);
  }
}

export class NotFoundError extends DomainError {
  readonly code = "NOT_FOUND";
  readonly httpStatus = 404;

  constructor(message = "Resource not found") {
    super(message);
  }
}

export class QuotaExceededError extends DomainError {
  // Código propio (antes reutilizaba "VALIDATION_ERROR"), para que el frontend pueda
  // distinguir "cuota de 50 monitores superada" de un error de validación de campos sin parsear el mensaje.
  readonly code = "QUOTA_EXCEEDED";
  readonly httpStatus = 400;

  constructor(message = "Se ha superado el límite máximo de 50 monitores por cuenta") {
    super(message);
  }
}

export class TooManyAttemptsError extends DomainError {
  readonly code = "TOO_MANY_ATTEMPTS";
  readonly httpStatus = 429;

  constructor(
    public readonly retryAfterSeconds: number,
    message = "Demasiados intentos. Espera un momento antes de volver a intentarlo.",
  ) {
    super(message);
  }
}

/** El recurso choca con otro que ya existe (ej. el mismo componente dos veces en un monitor). */
export class ConflictError extends DomainError {
  readonly code = "CONFLICT";
  readonly httpStatus = 409;

  constructor(message = "El recurso ya existe") {
    super(message);
  }
}
