// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { roomsForHeartbeat, roomsForSession } from "./heartbeat-rooms";
import { filterMonitorsByPermission } from "../../application/services/monitor-access-policy";
import { IUserPermission } from "../../domain/entities/user";

const receives = (role: string, permissions: IUserPermission[], monitor: { id: string; group: string | null }) => {
  const rooms = roomsForSession(role, permissions);
  return roomsForHeartbeat(monitor).some((room) => rooms.has(room));
};

test("las rooms dan exactamente el mismo resultado que el filtro de permisos de la API", () => {
  const monitors = [
    { id: "m1", group: "Netics" },
    { id: "m2", group: "Clientes" },
    { id: "m3", group: null },
  ];
  const cases: IUserPermission[][] = [
    [],
    [{ type: "all" }],
    [{ type: "group", value: "Netics" }],
    [{ type: "monitor", value: "m3" }],
    [{ type: "group", value: "Clientes" }, { type: "monitor", value: "m1" }],
    [{ type: "group", value: "Inexistente" }],
    [{ type: "group" }, { type: "monitor" }],
  ];
  for (const permissions of cases) {
    for (const monitor of monitors) {
      const expected = filterMonitorsByPermission([monitor], "viewer", permissions).length > 0;
      assert.equal(receives("viewer", permissions, monitor), expected, `${JSON.stringify(permissions)} / ${monitor.id}`);
    }
  }
});

test("los admins reciben todo y un viewer nunca entra a la room de admins", () => {
  assert.ok(receives("admin", [], { id: "m1", group: null }));
  assert.ok(!roomsForSession("viewer", [{ type: "all" }]).has("role:admin"));
  assert.equal(roomsForSession("desconocido", [{ type: "all" }]).size, 0);
});
