// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import crypto from "crypto";

/** SHA-256 en hex. Para tokens de alta entropía (no para contraseñas: esas van con bcrypt). */
export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** Comparación en tiempo constante; con longitudes distintas hace el mismo trabajo antes de fallar. */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
