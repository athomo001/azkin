// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

/** Tiempo máximo de una petición saliente que no es un chequeo (webhooks, federación). */
export const OUTBOUND_REQUEST_TIMEOUT_MS = 10_000;

export class ResponseTooLargeError extends Error {
  readonly code = "RESPONSE_TOO_LARGE";
  constructor(maxBytes: number) {
    super(`La respuesta supera el máximo permitido (${maxBytes} bytes)`);
    this.name = "ResponseTooLargeError";
  }
}

type BodyHolder = { body: ReadableStream<Uint8Array> | null };

/** Lee como mucho `maxBytes` del body y libera el resto de la conexión. */
export async function readBodySnippet(res: BodyHolder, maxBytes: number): Promise<{ text: string; truncated: boolean; bytes: number }> {
  if (!res.body) return { text: "", truncated: false, bytes: 0 };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  try {
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
    if (size >= maxBytes) truncated = true;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ya cerrado
    }
  }
  const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c))).subarray(0, maxBytes);
  return { text: buffer.toString("utf8"), truncated, bytes: buffer.byteLength };
}

/** Parsea el body como JSON; si pasa de `maxBytes` aborta la lectura y lanza `ResponseTooLargeError`. */
export async function readJsonLimited(res: BodyHolder, maxBytes: number): Promise<unknown> {
  const { text, truncated } = await readBodySnippet(res, maxBytes + 1);
  if (truncated) throw new ResponseTooLargeError(maxBytes);
  return JSON.parse(text);
}

/** Descarta el body sin leerlo, para liberar la conexión. */
export async function discardBody(res: BodyHolder): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    // ya cerrado
  }
}
