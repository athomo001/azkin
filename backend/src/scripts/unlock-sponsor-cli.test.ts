// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseUnlockSponsorCliOptions } from "./unlock-sponsor-cli";

describe("unlock-sponsor CLI parser", () => {
  it("acepta un token posicional y toma AZKIN_MONGO_URI por defecto", () => {
    const opts = parseUnlockSponsorCliOptions(["AZK1.abc"], {
      AZKIN_MONGO_URI: "mongodb://mongo:27017/azkin",
    });
    assert.equal(opts.token, "AZK1.abc");
    assert.equal(opts.mongoUri, "mongodb://mongo:27017/azkin");
    assert.equal(opts.status, false);
    assert.equal(opts.help, false);
  });

  it("acepta --status y --mongo-uri explícito", () => {
    const opts = parseUnlockSponsorCliOptions(["--status", "--mongo-uri", "mongodb://custom:27017/db"], {});
    assert.equal(opts.status, true);
    assert.equal(opts.token, null);
    assert.equal(opts.mongoUri, "mongodb://custom:27017/db");
  });

  it("falla si faltan argumentos o si se mezcla --status con token", () => {
    assert.throws(() => parseUnlockSponsorCliOptions([], {}), /token/);
    assert.throws(() => parseUnlockSponsorCliOptions(["--status", "AZK1.abc"], {}), /combinar/);
  });
});
