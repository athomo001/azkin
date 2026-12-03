// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { HeartbeatAudience } from "../../application/ports/services/realtime-publisher";
import { IUserPermission } from "../../domain/entities/user";

/** Room única de todos los Admins: comparten el pool global de monitores (spec/03 §8). */
export const ADMINS_ROOM = "role:admin";
const ALL_MONITORS_ROOM = "viewer:all";
const monitorRoom = (id: string) => `monitor:${id}`;
const groupRoom = (group: string) => `group:${group}`;

/**
 * Rooms de un socket según su rol y permisos. Traduce a rooms la misma regla que
 * `filterMonitorsByPermission`: un viewer recibe un heartbeat si comparte al menos una room con él.
 */
export function roomsForSession(role: string, permissions: IUserPermission[]): Set<string> {
  if (role === "admin") return new Set([ADMINS_ROOM]);
  if (role !== "viewer") return new Set();
  const rooms = new Set<string>();
  for (const permission of permissions) {
    if (permission.type === "all") rooms.add(ALL_MONITORS_ROOM);
    else if (permission.type === "monitor" && permission.value) rooms.add(monitorRoom(permission.value));
    else if (permission.type === "group" && permission.value) rooms.add(groupRoom(permission.value));
  }
  return rooms;
}

/** Rooms que deben recibir el heartbeat de un monitor. */
export function roomsForHeartbeat(monitor: HeartbeatAudience): string[] {
  const rooms = [ADMINS_ROOM, ALL_MONITORS_ROOM, monitorRoom(monitor.id)];
  if (monitor.group) rooms.push(groupRoom(monitor.group));
  return rooms;
}
