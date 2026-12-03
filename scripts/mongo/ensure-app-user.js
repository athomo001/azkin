// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
// Crea o actualiza el usuario con el que se conecta el backend: solo `readWrite` sobre la base
// `azkin`. El usuario root de Mongo queda para administración manual. Idempotente: se ejecuta en
// cada `docker compose up` (servicio azkin-db-init) y también sirve para instalaciones existentes.
const user = process.env.AZKIN_MONGO_APP_USER;
const pwd = process.env.AZKIN_MONGO_APP_PASSWORD;

if (!user || !pwd) {
  print("Faltan AZKIN_MONGO_APP_USER o AZKIN_MONGO_APP_PASSWORD");
  quit(1);
}
if (user === process.env.MONGO_ROOT_USER) {
  print("AZKIN_MONGO_APP_USER no puede ser el mismo usuario que AZKIN_MONGO_USER (root)");
  quit(1);
}

const azkin = db.getSiblingDB("azkin");
const roles = [{ role: "readWrite", db: "azkin" }];

if (azkin.getUser(user)) {
  azkin.updateUser(user, { pwd, roles });
  print(`Usuario de la aplicación "${user}" actualizado`);
} else {
  azkin.createUser({ user, pwd, roles });
  print(`Usuario de la aplicación "${user}" creado`);
}
