// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "stream";
import zlib from "zlib";
import { ZipStreamWriter } from "./zip-stream-writer";

test("QA-036: ZipStreamWriter genera un ZIP válido con varios archivos (central directory + datos deflate)", async () => {
  const chunks: Buffer[] = [];
  const out = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(Buffer.from(chunk));
      cb();
    },
  });
  const zip = new ZipStreamWriter(out);
  await zip.addFile("monitor-a.ndjson", ['{"a":1}\n', '{"a":2}\n']);
  await zip.addFile("resumen.json", ["{}"]);
  await zip.finish();
  const buf = Buffer.concat(chunks);

  // End of central directory al final: 2 entradas.
  const eocd = buf.subarray(buf.length - 22);
  assert.equal(eocd.readUInt32LE(0), 0x06054b50);
  assert.equal(eocd.readUInt16LE(10), 2);
  const cdOffset = eocd.readUInt32LE(16);
  assert.equal(buf.readUInt32LE(cdOffset), 0x02014b50);

  // Primer archivo: descomprime al contenido original y el CRC coincide.
  const nameLen = buf.readUInt16LE(26);
  const compSize = buf.readUInt32LE(cdOffset + 20);
  const data = buf.subarray(30 + nameLen, 30 + nameLen + compSize);
  const content = zlib.inflateRawSync(data).toString("utf8");
  assert.equal(content, '{"a":1}\n{"a":2}\n');
  assert.equal(buf.readUInt32LE(cdOffset + 16), zlib.crc32(Buffer.from(content)) >>> 0);
});
