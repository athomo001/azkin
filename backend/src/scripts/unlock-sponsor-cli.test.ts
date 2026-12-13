// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseUnlockSponsorCliOptions } from "./unlock-sponsor-cli";

describe("unlock-sponsor CLI parser", () => {
  it("acepta un token posicional y toma AZKIN_SQLITE_PATH por defecto", () => {
    const opts = parseUnlockSponsorCliOptions(["AZK1.abc"], {
      AZKIN_SQLITE_PATH: "/app/data/azkin.db",
    });
    assert.equal(opts.token, "AZK1.abc");
    assert.equal(opts.dbPath, "/app/data/azkin.db");
    assert.equal(opts.status, false);
    assert.equal(opts.help, false);
  });

  it("acepta --status y --db-path explícito", () => {
    const opts = parseUnlockSponsorCliOptions(["--status", "--db-path", "/tmp/otra.db"], {});
    assert.equal(opts.status, true);
    assert.equal(opts.token, null);
    assert.equal(opts.dbPath, "/tmp/otra.db");
  });

  it("sin variable ni opción usa data/azkin.db", () => {
    assert.equal(parseUnlockSponsorCliOptions(["--status"], {}).dbPath, "data/azkin.db");
  });

  it("falla si faltan argumentos o si se mezcla --status con token", () => {
    assert.throws(() => parseUnlockSponsorCliOptions([], {}), /token/);
    assert.throws(() => parseUnlockSponsorCliOptions(["--status", "AZK1.abc"], {}), /combinar/);
  });
});
