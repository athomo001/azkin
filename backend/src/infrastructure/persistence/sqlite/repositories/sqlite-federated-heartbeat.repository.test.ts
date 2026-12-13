// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteFederatedHeartbeatRepository } from "./sqlite-federated-heartbeat.repository";
import { SqliteHeartbeatRepository } from "./sqlite-heartbeat.repository";

const LINK = "507f1f77bcf86cd7994390aa";
const OTHER_LINK = "507f1f77bcf86cd7994390bb";
const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const MIN = 60_000;

test("heartbeats federados: lote con duplicados y fuera de rango, último y ventana de historial", async () => {
  const db = openTestDb();
  try {
    const repo = new SqliteFederatedHeartbeatRepository(db, () => NOW);
    await repo.insertMany([]);
    await repo.insertMany([
      { federatedMonitorLinkId: LINK.toUpperCase(), timestamp: new Date(NOW - 40 * MIN), status: 1, ping: 10.4 },
      { federatedMonitorLinkId: LINK, timestamp: new Date(NOW - 20 * MIN), status: 0, ping: null },
      { federatedMonitorLinkId: LINK, timestamp: new Date(NOW - 20 * MIN), status: 1, ping: 5 }, // mismo instante: se descarta
      { federatedMonitorLinkId: LINK, timestamp: new Date(NOW - 15 * MIN), status: 9, ping: 5 }, // estado inválido: se descarta
      { federatedMonitorLinkId: OTHER_LINK, timestamp: new Date(NOW - MIN), status: 1, ping: 7 },
    ]);
    // Reenvío del mismo lote (sincronización repetida): no duplica.
    await repo.insertMany([{ federatedMonitorLinkId: LINK, timestamp: new Date(NOW - 40 * MIN), status: 1, ping: 10 }]);

    assert.deepEqual(await repo.findLatest(LINK), { timestamp: new Date(NOW - 20 * MIN), status: 0, ping: null });
    assert.equal(await repo.findLatest("basura"), null);
    assert.equal(await repo.findLatest("507f1f77bcf86cd799439099"), null);

    assert.deepEqual(await repo.findHistory(LINK), [{ timestamp: new Date(NOW - 20 * MIN), status: 0, ping: null }]);
    assert.deepEqual(await repo.findHistory(LINK, 60 * MIN), [
      { timestamp: new Date(NOW - 40 * MIN), status: 1, ping: 10 },
      { timestamp: new Date(NOW - 20 * MIN), status: 0, ping: null },
    ]);
    assert.deepEqual(await repo.findHistory("basura"), []);
    await assert.rejects(
      repo.insertMany([{ federatedMonitorLinkId: "x", timestamp: new Date(NOW), status: 1, ping: 1 }]),
      /federatedMonitorLinkId no es un ID válido/,
    );
  } finally {
    db.close();
  }
});

test("heartbeats federados: una serie de vínculo no se mezcla con la de un monitor", async () => {
  const db = openTestDb();
  try {
    const fed = new SqliteFederatedHeartbeatRepository(db, () => NOW);
    const local = new SqliteHeartbeatRepository(db, () => NOW);
    await fed.insertMany([{ federatedMonitorLinkId: LINK, timestamp: new Date(NOW), status: 1, ping: 1 }]);
    await assert.rejects(local.save({ monitorId: LINK, timestamp: new Date(NOW), status: 1, ping: 1, msg: null }), /ya existe como federated_link/);
  } finally {
    db.close();
  }
});
