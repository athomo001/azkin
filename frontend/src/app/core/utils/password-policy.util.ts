// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
/**
 * Espejo en el cliente de backend/src/application/services/password-policy.ts (QA-012): mínimo 8
 * caracteres, con al menos una letra y un número. El backend sigue siendo quien decide; esto solo
 * evita que el usuario se entere de la regla recién por el error del servidor.
 */
const HAS_LETTER = /[a-zA-Z]/;
const HAS_DIGIT = /[0-9]/;

export function isPasswordStrong(password: string | null | undefined): boolean {
  return !!password && password.length >= 8 && HAS_LETTER.test(password) && HAS_DIGIT.test(password);
}
