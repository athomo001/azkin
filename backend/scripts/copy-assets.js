// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
// `tsc` no copia archivos que no son TypeScript. Este paso post-build los copia de src/ a dist/.
const fs = require("fs");
const path = require("path");

// Directorios con archivos que no son TypeScript: los assets (logo de los correos) y las migraciones
// de esquema SQLite (.sql), que se leen en tiempo de ejecución.
const DIRS = [
  ["infrastructure", "assets"],
  ["infrastructure", "persistence", "sqlite", "migrations"],
];

for (const parts of DIRS) {
  const src = path.join(__dirname, "..", "src", ...parts);
  const dest = path.join(__dirname, "..", "dist", ...parts);
  if (!fs.existsSync(src)) continue;
  fs.cpSync(src, dest, {
    recursive: true,
    // Los .ts fuente los compila tsc aparte.
    filter: (file) => !file.endsWith(".ts"),
  });
}
