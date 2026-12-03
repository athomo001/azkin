// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import zlib from "zlib";
import { Writable } from "stream";

interface CentralEntry {
  name: Buffer;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
  time: number;
  date: number;
}

function dosDateTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Bit 3: CRC y tamaños van en un "data descriptor" después de los datos (permite streaming). Bit 11: nombres UTF-8. */
const FLAGS = 0x0808;
const METHOD_DEFLATE = 8;

/**
 * QA-036: generador ZIP en streaming (deflate + data descriptors), sin dependencias externas.
 * Escribe cada archivo a medida que llegan los datos: nunca arma el ZIP completo en memoria.
 * Sin ZIP64: cada archivo y el total deben quedar por debajo de 4 GB (de sobra para las trazas:
 * el tope es 100.000 por monitor).
 */
export class ZipStreamWriter {
  private offset = 0;
  private readonly entries: CentralEntry[] = [];

  constructor(private readonly out: Writable) {}

  async addFile(name: string, chunks: AsyncIterable<string | Buffer> | Iterable<string | Buffer>): Promise<void> {
    const nameBuf = Buffer.from(name, "utf8");
    const { time, date } = dosDateTime(new Date());
    const headerOffset = this.offset;

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(FLAGS, 6);
    header.writeUInt16LE(METHOD_DEFLATE, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    // CRC y tamaños en 0: van en el data descriptor.
    header.writeUInt16LE(nameBuf.length, 26);
    header.writeUInt16LE(0, 28);
    await this.write(Buffer.concat([header, nameBuf]));

    let crc = 0;
    let size = 0;
    let compressedSize = 0;
    const deflate = zlib.createDeflateRaw();
    const pending: Promise<void>[] = [];
    deflate.on("data", (data: Buffer) => {
      compressedSize += data.length;
      pending.push(this.write(data));
    });
    const ended = new Promise<void>((resolve, reject) => {
      deflate.on("end", () => resolve());
      deflate.on("error", reject);
    });

    for await (const chunk of chunks as AsyncIterable<string | Buffer>) {
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      if (buf.length === 0) continue;
      crc = zlib.crc32(buf, crc);
      size += buf.length;
      if (!deflate.write(buf)) await new Promise((resolve) => deflate.once("drain", resolve));
    }
    deflate.end();
    await ended;
    await Promise.all(pending);

    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc >>> 0, 4);
    descriptor.writeUInt32LE(compressedSize, 8);
    descriptor.writeUInt32LE(size, 12);
    await this.write(descriptor);

    this.entries.push({ name: nameBuf, crc: crc >>> 0, compressedSize, size, offset: headerOffset, time, date });
  }

  async finish(): Promise<void> {
    const cdOffset = this.offset;
    for (const e of this.entries) {
      const rec = Buffer.alloc(46);
      rec.writeUInt32LE(0x02014b50, 0);
      rec.writeUInt16LE(20, 4);
      rec.writeUInt16LE(20, 6);
      rec.writeUInt16LE(FLAGS, 8);
      rec.writeUInt16LE(METHOD_DEFLATE, 10);
      rec.writeUInt16LE(e.time, 12);
      rec.writeUInt16LE(e.date, 14);
      rec.writeUInt32LE(e.crc, 16);
      rec.writeUInt32LE(e.compressedSize, 20);
      rec.writeUInt32LE(e.size, 24);
      rec.writeUInt16LE(e.name.length, 28);
      rec.writeUInt32LE(e.offset, 42);
      await this.write(Buffer.concat([rec, e.name]));
    }
    const cdSize = this.offset - cdOffset;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(cdSize, 12);
    end.writeUInt32LE(cdOffset, 16);
    await this.write(end);
  }

  private write(buf: Buffer): Promise<void> {
    this.offset += buf.length;
    if (this.out.write(buf)) return Promise.resolve();
    return new Promise((resolve) => this.out.once("drain", () => resolve()));
  }
}
