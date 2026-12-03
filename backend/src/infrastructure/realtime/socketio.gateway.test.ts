// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * QA-057: con Socket.IO real, cada heartbeat llega una sola vez a quien puede verlo y a nadie más,
 * y un cambio de permisos se refleja en la siguiente revalidación.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, Server as HttpServer } from "http";
import { AddressInfo } from "net";
import { Server } from "socket.io";
import { io as connect, Socket as ClientSocket } from "socket.io-client";
import { SocketIoGateway } from "./socketio.gateway";
import { stub } from "../../test-support/stub";
import { IUserRepository } from "../../application/ports/repositories/user-repository";
import { ITokenService } from "../../application/ports/services/security";
import { AuthSessionService } from "../../application/services/auth-sessions";
import { IUser, IUserPermission } from "../../domain/entities/user";
import { IHeartbeat } from "../../domain/entities/heartbeat";

const users = new Map<string, IUser>();
const user = (id: string, role: "admin" | "viewer", permissions: IUserPermission[] = []): IUser =>
  ({ id, role, permissions, tokenVersion: 0 }) as unknown as IUser;

let http: HttpServer;
let server: Server;
let gateway: SocketIoGateway;
let url: string;
const clients: ClientSocket[] = [];

before(async () => {
  users.set("admin", user("admin", "admin"));
  users.set("netics", user("netics", "viewer", [{ type: "group", value: "Netics" }]));
  users.set("solo-m2", user("solo-m2", "viewer", [{ type: "monitor", value: "m2" }, { type: "group", value: "Netics" }]));
  users.set("nada", user("nada", "viewer", []));

  http = createServer();
  server = new Server(http);
  gateway = new SocketIoGateway(
    server,
    stub<ITokenService>({ verify: (token) => ({ userId: token, role: "", tokenVersion: 0, sessionId: "s" }) }),
    stub<IUserRepository>({ findById: async (id) => users.get(id) ?? null }),
    stub<AuthSessionService>({ isActive: async () => true }),
  );
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

after(async () => {
  for (const client of clients) client.disconnect();
  gateway.close();
  await new Promise((resolve) => server.close(resolve));
});

async function join(userId: string): Promise<IHeartbeat["monitorId"][]> {
  const received: string[] = [];
  const client = connect(url, { auth: { token: userId }, transports: ["websocket"], forceNew: true });
  clients.push(client);
  client.on("heartbeat", (beat: { monitorId: string }) => received.push(beat.monitorId));
  await new Promise<void>((resolve, reject) => {
    client.once("connect", () => resolve());
    client.once("connect_error", reject);
  });
  return received;
}

const beat = (monitorId: string) => ({ monitorId, timestamp: new Date(), status: 1, ping: 10, msg: "" }) as unknown as IHeartbeat;
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

test("cada socket recibe una vez los heartbeats que puede ver", async () => {
  const admin = await join("admin");
  const netics = await join("netics");
  const soloM2 = await join("solo-m2");
  const nada = await join("nada");

  gateway.publishHeartbeat({ id: "m1", group: "Netics" }, beat("m1"));
  gateway.publishHeartbeat({ id: "m2", group: "Netics" }, beat("m2"));
  gateway.publishHeartbeat({ id: "m3", group: null }, beat("m3"));
  await settle();

  assert.deepEqual(admin, ["m1", "m2", "m3"]);
  assert.deepEqual(netics, ["m1", "m2"]);
  assert.deepEqual(soloM2, ["m1", "m2"], "m2 por monitor y por grupo, pero una sola vez");
  assert.deepEqual(nada, []);
});

test("al revalidar, un viewer con permisos recortados deja de recibir", async () => {
  const received = await join("netics");
  users.set("netics", user("netics", "viewer", [{ type: "monitor", value: "m3" }]));
  await (gateway as unknown as { revalidateSessions(): Promise<void> }).revalidateSessions();

  gateway.publishHeartbeat({ id: "m1", group: "Netics" }, beat("m1"));
  gateway.publishHeartbeat({ id: "m3", group: null }, beat("m3"));
  await settle();

  assert.deepEqual(received, ["m3"]);
});
