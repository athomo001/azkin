#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Calcula la versión a publicar a partir de los commits convencionales desde el último tag estable.
 *
 *   node scripts/release/version.mjs next --channel stable
 *   node scripts/release/version.mjs next --channel dev --build 42
 *   node scripts/release/version.mjs apply 1.6.0          # CHANGELOG + package.json
 *   node scripts/release/version.mjs notes 1.6.0          # notas de la versión (del CHANGELOG)
 *   node scripts/release/version.mjs should-release [--channel stable|dev] [--base <sha>] [--before <sha>]
 *
 * Reglas del salto: `BREAKING CHANGE` o `tipo!:` → mayor; `feat` → menor; el resto → parche.
 * Sin tags previos, la base es la última versión publicada en el CHANGELOG.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CHANGELOG = path.join(ROOT, "CHANGELOG.md");
const PACKAGES = ["backend/package.json", "frontend/package.json"];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const ZERO_SHA = /^0+$/;

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

export function isNonReleaseFile(filePath) {
  const normalized = String(filePath).replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized) return true;
  if (normalized.endsWith(".md")) return true;
  if (normalized.startsWith("docs/")) return true;
  if (normalized.startsWith("assets/")) return true;
  if (normalized === "LICENSE" || normalized.startsWith("LICENSE.") || normalized.startsWith("LICENSE-")) return true;
  if (
    normalized === ".github/FUNDING.yml" ||
    normalized.startsWith(".github/ISSUE_TEMPLATE/") ||
    normalized.startsWith(".github/PULL_REQUEST_TEMPLATE")
  ) {
    return true;
  }
  return false;
}

export function isReleaseRequired(changedFiles) {
  const files = changedFiles.map((f) => f.trim()).filter(Boolean);
  if (files.length === 0) return false;
  return files.some((file) => !isNonReleaseFile(file));
}

function tryGit(...args) {
  try {
    return git(...args);
  } catch {
    return null;
  }
}

function resolveReleaseBase(channel, baseSha, beforeSha) {
  if (baseSha && !ZERO_SHA.test(baseSha) && tryGit("cat-file", "-e", `${baseSha}^{commit}`) !== null) {
    return baseSha;
  }
  if (channel === "stable") {
    const tag = lastStableTag();
    if (tag) return tag;
  } else {
    const devOrStableTag = tryGit("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*", "HEAD");
    if (devOrStableTag) return devOrStableTag;
  }
  if (beforeSha && !ZERO_SHA.test(beforeSha) && tryGit("cat-file", "-e", `${beforeSha}^{commit}`) !== null) {
    return beforeSha;
  }
  return null;
}

export function shouldRelease({ channel = "stable", baseSha, beforeSha } = {}) {
  const base = resolveReleaseBase(channel, baseSha, beforeSha);
  if (!base) return true;
  // -z: sin él git escapa los nombres con tildes; --no-renames: mover código a docs/ también cuenta como cambio.
  const diffOutput = tryGit("diff", "--name-only", "--no-renames", "-z", `${base}..HEAD`);
  if (diffOutput === null) return true;
  const files = diffOutput.split("\0").filter(Boolean);
  return isReleaseRequired(files);
}

function lastStableTag() {
  const tags = git("tag", "--list", "v*", "--sort=-v:refname").split("\n").filter((t) => SEMVER.test(t.slice(1)));
  return tags[0] ?? null;
}

function lastChangelogVersion() {
  const match = readFileSync(CHANGELOG, "utf8").match(/^## \[(\d+\.\d+\.\d+)\]/m);
  if (!match) throw new Error("CHANGELOG.md no tiene ninguna versión publicada");
  return match[1];
}

export function bumpFor(messages) {
  let bump = "patch";
  for (const message of messages) {
    const subject = message.split("\n")[0];
    if (/^[a-z]+(\([^)]*\))?!:/.test(subject) || /^BREAKING[ -]CHANGE:/m.test(message)) return "major";
    if (/^feat(\([^)]*\))?:/.test(subject)) bump = "minor";
  }
  return bump;
}

export function increment(version, bump) {
  const [, major, minor, patch] = version.match(SEMVER).map(Number);
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function nextVersion(channel, build) {
  const tag = lastStableTag();
  const base = tag ? tag.slice(1) : lastChangelogVersion();
  const range = tag ? [`${tag}..HEAD`] : ["HEAD"];
  const log = git("log", ...range, "--no-merges", "--format=%B%x1e");
  const messages = log.split("\x1e").map((m) => m.trim()).filter(Boolean);
  const next = increment(base, bumpFor(messages));
  if (channel === "stable") return next;
  if (!/^\d+$/.test(String(build ?? ""))) throw new Error("--build <número> es obligatorio en el canal dev");
  return `${next}-dev.${build}`;
}

/** Mueve lo de [Unreleased] a la nueva versión y deja [Unreleased] vacía. */
function applyVersion(version) {
  if (!SEMVER.test(version)) throw new Error(`Versión inválida: ${version}`);
  const today = new Date().toISOString().slice(0, 10);
  const changelog = readFileSync(CHANGELOG, "utf8");
  if (!changelog.includes("## [Unreleased]")) throw new Error("CHANGELOG.md no tiene sección [Unreleased]");
  if (changelog.includes(`## [${version}]`)) throw new Error(`CHANGELOG.md ya tiene la versión ${version}`);
  writeFileSync(CHANGELOG, changelog.replace("## [Unreleased]", `## [Unreleased]\n\n## [${version}] - ${today}`));

  for (const file of PACKAGES) {
    const full = path.join(ROOT, file);
    const pkg = JSON.parse(readFileSync(full, "utf8"));
    pkg.version = version;
    writeFileSync(full, `${JSON.stringify(pkg, null, 2)}\n`);
  }
}

function releaseNotes(version) {
  const changelog = readFileSync(CHANGELOG, "utf8");
  const start = changelog.indexOf(`## [${version}]`);
  if (start < 0) throw new Error(`CHANGELOG.md no tiene la versión ${version}`);
  const body = changelog.slice(changelog.indexOf("\n", start) + 1);
  const end = body.search(/^## \[/m);
  return (end < 0 ? body : body.slice(0, end)).trim() || "Sin cambios registrados en el CHANGELOG.";
}

function option(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function main(argv) {
  const [command, ...args] = argv;
  if (command === "next") {
    const channel = option(args, "--channel") ?? "stable";
    if (!["stable", "dev"].includes(channel)) throw new Error(`Canal desconocido: ${channel}`);
    process.stdout.write(`${nextVersion(channel, option(args, "--build"))}\n`);
  } else if (command === "apply") {
    applyVersion(args[0]);
  } else if (command === "notes") {
    process.stdout.write(`${releaseNotes(args[0])}\n`);
  } else if (command === "should-release") {
    const channel = option(args, "--channel") ?? "stable";
    if (!["stable", "dev"].includes(channel)) throw new Error(`Canal desconocido: ${channel}`);
    const baseSha = option(args, "--base");
    const beforeSha = option(args, "--before");
    process.stdout.write(`${shouldRelease({ channel, baseSha, beforeSha }) ? "true" : "false"}\n`);
  } else {
    throw new Error("Uso: version.mjs next|apply|notes|should-release (ver cabecera del archivo)");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
}
