// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bumpFor, increment, isNonReleaseFile, isReleaseRequired } from "./version.mjs";

test("feat sube la versión menor; fix y el resto, el parche", () => {
  assert.equal(bumpFor(["fix(api): algo", "chore: limpieza"]), "patch");
  assert.equal(bumpFor(["fix: algo", "feat(ui): pantalla nueva"]), "minor");
});

test("un cambio incompatible sube la mayor", () => {
  assert.equal(bumpFor(["feat(api)!: quita /v0"]), "major");
  assert.equal(bumpFor(["refactor: x\n\nBREAKING CHANGE: cambia el formato del respaldo"]), "major");
});

test("increment reinicia los componentes menores", () => {
  assert.equal(increment("1.5.1", "patch"), "1.5.2");
  assert.equal(increment("1.5.1", "minor"), "1.6.0");
  assert.equal(increment("1.5.1", "major"), "2.0.0");
});

test("isReleaseRequired omite el release cuando solo cambian README, docs o assets de portada", () => {
  assert.equal(isReleaseRequired(["README.md", "README.en.md", "docs/ARCHITECTURE.md", "assets/Azkin_10.png"]), false);
  assert.equal(isReleaseRequired(["CHANGELOG.md", "ISSUES.md", ".github/FUNDING.yml"]), false);
  assert.equal(isReleaseRequired([]), false);
});

test("isReleaseRequired exige release cuando cambia código, docker, scripts o assets del runtime", () => {
  assert.equal(isReleaseRequired(["README.md", "backend/src/main.ts"]), true);
  assert.equal(isReleaseRequired(["frontend/src/app/app.ts"]), true);
  assert.equal(isReleaseRequired(["backend/src/infrastructure/assets/logo-azkin.png"]), true);
  assert.equal(isReleaseRequired(["compose.yaml"]), true);
  assert.equal(isReleaseRequired([".github/workflows/release.yml"]), true);
  assert.equal(isNonReleaseFile("backend/src/infrastructure/assets/logo-azkin.png"), false);
});

test("should-release sobre un repo real: docs no publica, código sí", (t) => {
  const repo = mkdtempSync(path.join(tmpdir(), "azkin-release-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repo, stdio: "pipe" });
  const commit = () => {
    git("add", "-A");
    git("commit", "-qm", "x");
  };
  const script = path.join(repo, "scripts/release/version.mjs");
  const assertRelease = (expected) => {
    for (const channel of ["stable", "dev"]) {
      const out = execFileSync("node", [script, "should-release", "--channel", channel], { encoding: "utf8" });
      assert.equal(out.trim(), expected, channel);
    }
  };
  for (const dir of ["scripts/release", "docs", "backend"]) mkdirSync(path.join(repo, dir), { recursive: true });
  cpSync(fileURLToPath(new URL("./version.mjs", import.meta.url)), script);
  writeFileSync(path.join(repo, "backend/main.ts"), "export {};\n");
  git("init", "-q");
  commit();
  git("tag", "v1.0.0");

  writeFileSync(path.join(repo, "README.md"), ",\n");
  writeFileSync(path.join(repo, "docs/instalación.png"), "x\n");
  commit();
  assertRelease("false");

  git("mv", "backend/main.ts", "docs/main.ts");
  commit();
  assertRelease("true");
});
