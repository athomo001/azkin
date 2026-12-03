// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
/**
 * Doble de prueba parcial: el test implementa solo los métodos que su caso usa, con sus tipos
 * verificados. Un método no implementado queda `undefined` y falla al llamarse.
 */
export function stub<T>(members: Partial<T>): T {
  return members as T;
}
