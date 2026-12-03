// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorDebugTraceRepository } from "../../ports/repositories/monitor-debug-trace-repository";
import { IMonitorDebugTrace } from "../../../domain/entities/monitor-debug-trace";
import { test } from "node:test";
import assert from "node:assert/strict";
import { ExecuteCheckUseCase } from "./execute-check.usecase";
import { ICheckerRegistry, ICheckStrategy, CheckResult } from "../../ports/services/check-strategy";
import { IHeartbeatRepository, HeartbeatSummary } from "../../ports/repositories/heartbeat-repository";
import { IRealtimePublisher } from "../../ports/services/realtime-publisher";
import { INotifier, NotificationEvent } from "../../ports/services/notifier";
import { IMaintenanceRepository } from "../../ports/repositories/maintenance-repository";
import { IMonitoringEngineConfigResolver } from "../../ports/services/monitoring-engine-config-resolver";
import { IMaintenanceWindow } from "../../../domain/entities/maintenance-window";
import { IMonitor } from "../../../domain/entities/monitor";
import { IHeartbeat } from "../../../domain/entities/heartbeat";
import { MonitorStatus } from "../../../domain/value-objects/monitor-status";
import { NetworkDiagnostics } from "../../../infrastructure/services/network-diagnostics";
import { stub } from "../../../test-support/stub";

// `NetworkDiagnostics.checkIsLocalNetworkDown()` hace una resolución DNS real (ver
// infrastructure/services/network-diagnostics.ts) — en un entorno de test sin egress de DNS
// (sandbox/CI restringido) siempre reportaría "red local caída" y suprimiría las alertas que
// estos tests verifican, sin relación alguna con la lógica bajo prueba. Se precarga su caché
// interna (privada, de ahí el cast) para simular "red arriba" sin depender de conectividad real.
(NetworkDiagnostics as unknown as { lastCheckTime: number; cachedIsLocalDown: boolean }).lastCheckTime = Date.now();
(NetworkDiagnostics as unknown as { lastCheckTime: number; cachedIsLocalDown: boolean }).cachedIsLocalDown = false;

const DEGRADED_LATENCY_MS = 5000;
const ACCELERATED_INTERVAL_SECONDS = 15;
// Umbral/ventana de la guarda anti-flapping deliberadamente enormes por defecto: los tests que no
// prueban esa guarda específicamente (la mayoría) no deben verse afectados por ella.
const FLAP_THRESHOLD = 100;
const FLAP_WINDOW_SECONDS = 100_000;

function makeConfigResolver(overrides: { flapThreshold?: number; flapWindowSeconds?: number } = {}): IMonitoringEngineConfigResolver {
  return {
    resolve: async () => ({
      degradedLatencyMs: DEGRADED_LATENCY_MS,
      acceleratedIntervalSeconds: ACCELERATED_INTERVAL_SECONDS,
      flapThreshold: overrides.flapThreshold ?? FLAP_THRESHOLD,
      flapWindowSeconds: overrides.flapWindowSeconds ?? FLAP_WINDOW_SECONDS,
    }),
  };
}

function makeMonitor(overrides: Partial<IMonitor> = {}): IMonitor {
  return {
    id: "m1",
    userId: "admin-1",
    name: "Monitor de prueba",
    type: "http",
    target: "https://example.test",
    interval: 60,
    retries: 0,
    // Por debajo de ACCELERATED_INTERVAL_SECONDS (15) para que las pruebas de aceleración no
    // queden enmascaradas por el piso de retryInterval (ver test dedicado al piso más abajo).
    retryInterval: 10,
    group: null,
    tags: [],
    isActive: true,
    notificationIds: ["n1"],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeRegistry(result: CheckResult): ICheckerRegistry {
  const strategy: ICheckStrategy = { type: "http", check: async () => result };
  return { resolve: () => strategy };
}

/** Como `makeRegistry`, pero devuelve un `CheckResult` distinto en cada llamada sucesiva del
 * checker "http" (según `results`, se queda en el último una vez agotados) — necesario para
 * simular una secuencia de beats que oscilan UP/DOWN al probar la guarda anti-flapping. La
 * heurística post-caída (`runDegradationHeuristic`) resuelve el tipo "port" por separado: debe
 * devolver `ok: false` fijo para que no interfiera avanzando la secuencia ni agregando
 * heartbeats/alertas extra que no está bajo prueba en estos casos. */
function makeSequenceRegistry(results: CheckResult[]): ICheckerRegistry {
  let i = 0;
  return {
    resolve: (type) => {
      if (type !== "http") {
        return { type, check: async () => ({ ok: false, ping: null, msg: "sin mock para este tipo" }) };
      }
      return { type: "http", check: async () => results[Math.min(i++, results.length - 1)] };
    },
  };
}

/** Como `makeRegistry`, pero devuelve un `CheckResult` distinto según el tipo pedido —
 * necesario para probar `runDegradationHeuristic`, que resuelve "ping"/"port" por separado
 * del checker HTTP principal del monitor. */
function makeTypedRegistry(results: Partial<Record<"http" | "ping" | "port", CheckResult>>): ICheckerRegistry {
  return {
    resolve: (type) => ({
      type,
      check: async () => results[type as "http" | "ping" | "port"] ?? { ok: false, ping: null, msg: "sin mock para este tipo" },
    }),
  };
}

function makeHeartbeats(): IHeartbeatRepository & { saved: IHeartbeat[] } {
  const saved: IHeartbeat[] = [];
  return stub<IHeartbeatRepository & { saved: IHeartbeat[] }>({
    saved,
    save: async (beat) => {
      saved.push(beat);
    },
    findLast24h: async () => [],
    findHistory: async () => [],
    findHistoryForMonitors: async () => [],
    deleteByMonitor: async () => undefined,
    getSummaries: async () => ({} as Record<string, HeartbeatSummary>),
    findLastEventsForMonitors: async () => [],
  });
}

function makeRealtime(): IRealtimePublisher & { published: IHeartbeat[] } {
  const published: IHeartbeat[] = [];
  return stub<IRealtimePublisher & { published: IHeartbeat[] }>({
    published,
    publishHeartbeat: (_monitor, beat) => {
      published.push(beat);
    },
  });
}

function makeNotifier(): INotifier & { events: NotificationEvent[] } {
  const events: NotificationEvent[] = [];
  return {
    events,
    notify: async (event) => {
      events.push(event);
    },
  };
}

function makeMaintenanceRepo(activeWindows: IMaintenanceWindow[] = []): IMaintenanceRepository {
  return {
    create: async () => { throw new Error("not implemented"); },
    findAll: async () => [],
    findActive: async () => activeWindows,
    findById: async () => null,
    update: async () => null,
    close: async () => null,
    delete: async () => false,
  };
}

/** La heurística post-caída corre fire-and-forget (no la espera `execute()`) — como todos los
 * mocks del archivo resuelven de inmediato, unas pocas vueltas de `setImmediate` alcanzan para
 * que termine antes de las aserciones. */
function flushAsync(times = 5): Promise<void> {
  return new Promise((resolve) => {
    let count = 0;
    const tick = (): void => {
      count++;
      if (count >= times) resolve();
      else setImmediate(tick);
    };
    setImmediate(tick);
  });
}

function makeWindow(overrides: Partial<IMaintenanceWindow> = {}): IMaintenanceWindow {
  return {
    id: "w1",
    createdBy: "admin-1",
    name: "Migración programada",
    scope: [{ type: "all" }],
    mode: "immediate",
    startAt: null,
    endAt: null,
    closedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

test("sin mantenimiento activo: caída confirmada dispara notify DOWN normalmente", async () => {
  const heartbeats = makeHeartbeats();
  const realtime = makeRealtime();
  const notifier = makeNotifier();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: false, ping: null, msg: "timeout" }),
    heartbeats,
    realtime,
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  const outcome = await useCase.execute(makeMonitor(), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });

  assert.equal(outcome.status, MonitorStatus.DOWN);
  assert.equal(heartbeats.saved.length, 1);
  assert.equal(heartbeats.saved[0].status, MonitorStatus.DOWN);
  assert.equal(notifier.events.length, 1);
  assert.equal(notifier.events[0].eventType, "DOWN");
  assert.equal(outcome.nextDelaySeconds, ACCELERATED_INTERVAL_SECONDS, "un DOWN confirmado acelera el polling");
});

test("con mantenimiento activo (alcance 'all'): no ejecuta el checker real ni notifica", async () => {
  const heartbeats = makeHeartbeats();
  const realtime = makeRealtime();
  const notifier = makeNotifier();
  let checkerCalled = false;
  const registry: ICheckerRegistry = {
    resolve: () => ({
      type: "http",
      check: async () => {
        checkerCalled = true;
        return { ok: false, ping: null, msg: "no debería llamarse" };
      },
    }),
  };

  const useCase = new ExecuteCheckUseCase(
    registry,
    heartbeats,
    realtime,
    notifier,
    makeMaintenanceRepo([makeWindow()]),
    makeConfigResolver(),
  );

  const outcome = await useCase.execute(makeMonitor(), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });

  assert.equal(checkerCalled, false, "el checker real no debe ejecutarse durante mantenimiento");
  assert.equal(outcome.status, MonitorStatus.MAINTENANCE);
  assert.equal(heartbeats.saved.length, 1);
  assert.equal(heartbeats.saved[0].status, MonitorStatus.MAINTENANCE);
  assert.equal(realtime.published.length, 1);
  assert.equal(notifier.events.length, 0, "no debe dispararse ninguna alerta durante mantenimiento");
});

test("mantenimiento activo preserva lastStatus/retryAttempts para la transición posterior", async () => {
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: false, ping: null, msg: "no debería llamarse" }),
    makeHeartbeats(),
    makeRealtime(),
    makeNotifier(),
    makeMaintenanceRepo([makeWindow()]),
    makeConfigResolver(),
  );

  const outcome = await useCase.execute(makeMonitor(), { lastStatus: MonitorStatus.DOWN, retryAttempts: 2 });

  assert.equal(outcome.lastStatus, MonitorStatus.DOWN);
  assert.equal(outcome.retryAttempts, 2);
  assert.equal(outcome.nextDelaySeconds, 60);
});

test("mantenimiento por alcance 'group' no afecta a un monitor de otro grupo", async () => {
  const heartbeats = makeHeartbeats();
  const notifier = makeNotifier();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: false, ping: null, msg: "timeout" }),
    heartbeats,
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([makeWindow({ scope: [{ type: "group", value: "otro-grupo" }] })]),
    makeConfigResolver(),
  );

  const outcome = await useCase.execute(
    makeMonitor({ group: "grupo-a" }),
    { lastStatus: MonitorStatus.UP, retryAttempts: 0 },
  );

  assert.equal(outcome.status, MonitorStatus.DOWN);
  assert.equal(notifier.events.length, 1);
});

test("HTTP con latencia bajo el umbral: UP normal, intervalo estándar", async () => {
  const heartbeats = makeHeartbeats();
  const notifier = makeNotifier();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: true, ping: DEGRADED_LATENCY_MS - 1, msg: "200 OK" }),
    heartbeats,
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  const outcome = await useCase.execute(makeMonitor(), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });

  assert.equal(outcome.status, MonitorStatus.UP);
  assert.equal(outcome.nextDelaySeconds, 60, "bajo el umbral, usa el intervalo configurado del monitor");
  assert.equal(heartbeats.saved[0].status, MonitorStatus.UP);
  assert.equal(notifier.events.length, 0, "sin transición real (UP -> UP), no debe alertar");
});

test("HTTP con latencia sobre el umbral: DEGRADADO directo, sin pasar por PENDING", async () => {
  const heartbeats = makeHeartbeats();
  const notifier = makeNotifier();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: true, ping: DEGRADED_LATENCY_MS + 1, msg: "200 OK" }),
    heartbeats,
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  const outcome = await useCase.execute(makeMonitor(), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });

  assert.equal(outcome.status, MonitorStatus.DEGRADED);
  assert.equal(outcome.retryAttempts, 0, "no pasa por la máquina de reintentos, es una transición directa");
  assert.equal(outcome.nextDelaySeconds, ACCELERATED_INTERVAL_SECONDS);
  assert.equal(heartbeats.saved[0].status, MonitorStatus.DEGRADED);
  assert.match(heartbeats.saved[0].msg ?? "", /Latencia alta/);
  assert.equal(notifier.events.length, 1);
  assert.equal(notifier.events[0].eventType, "DEGRADED");
  assert.equal(notifier.events[0].to, MonitorStatus.DEGRADED);
});

test("UP tras DOWN/DEGRADADO restaura el intervalo normal configurado", async () => {
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: true, ping: 20, msg: "200 OK" }),
    makeHeartbeats(),
    makeRealtime(),
    makeNotifier(),
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  const outcome = await useCase.execute(
    makeMonitor({ interval: 60 }),
    { lastStatus: MonitorStatus.DEGRADED, retryAttempts: 0 },
  );

  assert.equal(outcome.status, MonitorStatus.UP);
  assert.equal(outcome.nextDelaySeconds, 60, "al recuperarse, vuelve al intervalo normal del monitor");
});

test("un monitor que sigue DOWN en checks consecutivos (polling acelerado) no repite la alerta", async () => {
  const heartbeats = makeHeartbeats();
  const notifier = makeNotifier();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: false, ping: null, msg: "timeout" }),
    heartbeats,
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  // Simula el scheduler: primer beat confirma el DOWN (dispara 1 alerta), y varios beats
  // subsiguientes al intervalo acelerado (15s) mientras el monitor sigue caído — igual que
  // in-memory-scheduler.ts encadena `outcome.lastStatus` de una llamada a la siguiente.
  let ctx = { lastStatus: MonitorStatus.UP, retryAttempts: 0 };
  const first = await useCase.execute(makeMonitor(), ctx);
  ctx = { lastStatus: first.lastStatus!, retryAttempts: first.retryAttempts };

  for (let i = 0; i < 5; i++) {
    const outcome = await useCase.execute(makeMonitor(), ctx);
    ctx = { lastStatus: outcome.lastStatus!, retryAttempts: outcome.retryAttempts };
  }

  assert.equal(heartbeats.saved.length, 6, "cada beat sigue guardando su heartbeat (para el historial)");
  assert.equal(notifier.events.length, 1, "solo la primera transición a DOWN debe alertar, no cada beat");
  assert.equal(notifier.events[0].eventType, "DOWN");
});

test("un monitor que sigue DEGRADADO (latencia alta) en checks consecutivos no repite la alerta", async () => {
  const notifier = makeNotifier();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: true, ping: DEGRADED_LATENCY_MS + 1, msg: "200 OK" }),
    makeHeartbeats(),
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  let ctx = { lastStatus: MonitorStatus.UP, retryAttempts: 0 };
  for (let i = 0; i < 4; i++) {
    const outcome = await useCase.execute(makeMonitor(), ctx);
    ctx = { lastStatus: outcome.lastStatus!, retryAttempts: outcome.retryAttempts };
  }

  assert.equal(notifier.events.length, 1, "solo la primera transición a DEGRADADO debe alertar");
  assert.equal(notifier.events[0].eventType, "DEGRADED");
});

test("el intervalo acelerado nunca es más rápido que el retryInterval del propio monitor", async () => {
  // retryInterval (30s) > ACCELERATED_INTERVAL_SECONDS (15s): el piso debe ganar, para no
  // revisar más seguido una vez confirmado DOWN que durante la fase de reintentos.
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: false, ping: null, msg: "timeout" }),
    makeHeartbeats(),
    makeRealtime(),
    makeNotifier(),
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  const outcome = await useCase.execute(
    makeMonitor({ retryInterval: 30 }),
    { lastStatus: MonitorStatus.UP, retryAttempts: 0 },
  );

  assert.equal(outcome.status, MonitorStatus.DOWN);
  assert.equal(outcome.nextDelaySeconds, 30, "el retryInterval (30s) del monitor gana sobre el acelerado global (15s)");
});

test("heurística post-caída: al concluir DEGRADADO, el heartbeat lleva el ping real medido (no null)", async () => {
  const heartbeats = makeHeartbeats();
  const notifier = makeNotifier();
  const registry = makeTypedRegistry({
    http: { ok: false, ping: null, msg: "timeout" },
    // El puerto TCP exacto de la app SÍ acepta conexión (handshake ok) pero la petición HTTP
    // igual falla — esa es la única señal real de "app viva pero degradada/sobrecargada".
    port: { ok: true, ping: 42, msg: "connected" },
  });
  const useCase = new ExecuteCheckUseCase(
    registry,
    heartbeats,
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  await useCase.execute(makeMonitor(), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });
  await flushAsync();

  assert.equal(heartbeats.saved.length, 2, "el heartbeat DOWN inicial + el DEGRADADO de la heurística");
  const degradedBeat = heartbeats.saved[1];
  assert.equal(degradedBeat.status, MonitorStatus.DEGRADED);
  assert.equal(degradedBeat.ping, 42, "debe llevar el ping real medido por el checker de puerto, no null");
  assert.equal(notifier.events.length, 2, "aviso DOWN inicial + aviso DEGRADADO de la heurística");
  assert.equal(notifier.events[1].eventType, "DEGRADED");
  assert.equal(notifier.events[1].beat.ping, 42);
});

test("heurística post-caída: si el puerto TCP exacto rechaza la conexión, el veredicto queda en DOWN aunque el host responda ping", async () => {
  // Caso real reportado: el host tiene otros servicios y responde ping igual, pero el puerto de
  // la app monitoreada está completamente cerrado (ECONNREFUSED) — eso es una caída real, no
  // "degradación". El ping ICMP ya no participa en absoluto de esta decisión.
  const heartbeats = makeHeartbeats();
  const notifier = makeNotifier();
  const registry = makeTypedRegistry({
    http: { ok: false, ping: null, msg: "timeout" },
    ping: { ok: true, ping: 1, msg: "alive (1 ms)" },
    port: { ok: false, ping: null, msg: "ECONNREFUSED" },
  });
  const useCase = new ExecuteCheckUseCase(
    registry,
    heartbeats,
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );

  await useCase.execute(makeMonitor(), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });
  await flushAsync();

  assert.equal(heartbeats.saved.length, 1, "solo el heartbeat DOWN inicial — la heurística no debe agregar un DEGRADADO");
  assert.equal(heartbeats.saved[0].status, MonitorStatus.DOWN);
  assert.equal(notifier.events.length, 1, "solo el aviso DOWN inicial");
  assert.equal(notifier.events[0].eventType, "DOWN");
});

test("guarda anti-flapping: más de `flapThreshold` transiciones en la ventana suprime nuevas alertas (el heartbeat se sigue guardando)", async () => {
  const heartbeats = makeHeartbeats();
  const notifier = makeNotifier();
  // DOWN, UP, DOWN, UP, DOWN — 5 beats, 5 transiciones confirmadas (retries:0 en makeMonitor()
  // hace que cada fallo confirme DOWN de inmediato, sin pasar por PENDING).
  const registry = makeSequenceRegistry([
    { ok: false, ping: null, msg: "timeout" },
    { ok: true, ping: 20, msg: "200 OK" },
    { ok: false, ping: null, msg: "timeout" },
    { ok: true, ping: 20, msg: "200 OK" },
    { ok: false, ping: null, msg: "timeout" },
  ]);
  // flapThreshold=2: a partir de la 3ra transición dentro de la ventana, se suprime.
  const useCase = new ExecuteCheckUseCase(
    registry,
    heartbeats,
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver({ flapThreshold: 2, flapWindowSeconds: 300 }),
  );

  let ctx: { lastStatus: MonitorStatus | null; retryAttempts: number; recentTransitionTimestamps?: number[]; lastNotifiedStatus?: MonitorStatus | null } =
    { lastStatus: MonitorStatus.UP, retryAttempts: 0 };
  for (let i = 0; i < 5; i++) {
    const outcome = await useCase.execute(makeMonitor(), ctx);
    ctx = {
      lastStatus: outcome.lastStatus,
      retryAttempts: outcome.retryAttempts,
      recentTransitionTimestamps: outcome.recentTransitionTimestamps,
      lastNotifiedStatus: outcome.lastNotifiedStatus,
    };
  }

  assert.equal(heartbeats.saved.length, 5, "cada beat sigue guardando su heartbeat para el historial, aunque la alerta se suprima");
  assert.equal(notifier.events.length, 2, "solo las primeras 2 transiciones (DOWN, luego RECOVERED) alertan; el resto oscila demasiado rápido y se suprime");
  assert.deepEqual(notifier.events.map((e) => e.eventType), ["DOWN", "RECOVERED"]);
});

test("guarda anti-flapping: al estabilizarse tras la ventana, envía una única alerta con el estado ya confirmado (aunque haya quedado rezagada)", async () => {
  const notifier = makeNotifier();
  const registry = makeSequenceRegistry([
    { ok: false, ping: null, msg: "timeout" }, // 1: DOWN  -> notifica DOWN
    { ok: true, ping: 20, msg: "200 OK" },      // 2: UP    -> notifica RECOVERED
    { ok: false, ping: null, msg: "timeout" },  // 3: DOWN  -> flapping, suprimida
    { ok: true, ping: 20, msg: "200 OK" },       // 4: UP    -> flapping, suprimida
    { ok: false, ping: null, msg: "timeout" },  // 5: DOWN  -> flapping, suprimida (queda "rezagado" en DOWN)
    { ok: false, ping: null, msg: "timeout" },  // 6: DOWN  -> sin transición; tras la ventana, dispara la alerta de estado actual
  ]);
  // Ventana muy corta (50ms) para poder esperar su expiración real en el test sin mockear reloj.
  const flapWindowSeconds = 0.05;
  const useCase = new ExecuteCheckUseCase(
    registry,
    makeHeartbeats(),
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver({ flapThreshold: 2, flapWindowSeconds }),
  );

  let ctx: { lastStatus: MonitorStatus | null; retryAttempts: number; recentTransitionTimestamps?: number[]; lastNotifiedStatus?: MonitorStatus | null } =
    { lastStatus: MonitorStatus.UP, retryAttempts: 0 };
  for (let i = 0; i < 5; i++) {
    const outcome = await useCase.execute(makeMonitor(), ctx);
    ctx = {
      lastStatus: outcome.lastStatus,
      retryAttempts: outcome.retryAttempts,
      recentTransitionTimestamps: outcome.recentTransitionTimestamps,
      lastNotifiedStatus: outcome.lastNotifiedStatus,
    };
  }
  assert.equal(notifier.events.length, 2, "tras los primeros 5 beats, sigue solo con las 2 alertas iniciales (flapping en curso)");

  // Deja pasar la ventana completa sin más transiciones para que el flapping se considere calmado.
  await new Promise((resolve) => setTimeout(resolve, flapWindowSeconds * 1000 * 3));

  const finalOutcome = await useCase.execute(makeMonitor(), ctx);

  assert.equal(notifier.events.length, 3, "al estabilizarse, se envía UNA alerta más con el veredicto final");
  assert.equal(notifier.events[2].eventType, "DOWN");
  assert.equal(finalOutcome.lastNotifiedStatus, MonitorStatus.DOWN);
});

/** Fuerza el resultado cacheado de NetworkDiagnostics durante `run` y lo restaura después. */
async function withNetworkDiagnostics<T>(isDown: boolean, run: () => Promise<T>): Promise<T> {
  const nd = NetworkDiagnostics as unknown as { lastCheckTime: number; cachedIsLocalDown: boolean };
  const prev = { lastCheckTime: nd.lastCheckTime, cachedIsLocalDown: nd.cachedIsLocalDown };
  nd.lastCheckTime = Date.now();
  nd.cachedIsLocalDown = isDown;
  try {
    return await run();
  } finally {
    nd.lastCheckTime = prev.lastCheckTime;
    nd.cachedIsLocalDown = prev.cachedIsLocalDown;
  }
}

test("QA-032: objetivo de LAN caído conserva el error real y alerta aunque el diagnóstico diga 'sin Internet'", async () => {
  await withNetworkDiagnostics(true, async () => {
    const heartbeats = makeHeartbeats();
    const notifier = makeNotifier();
    const useCase = new ExecuteCheckUseCase(
      makeRegistry({ ok: false, ping: null, msg: "other side closed" }),
      heartbeats,
      makeRealtime(),
      notifier,
      makeMaintenanceRepo([]),
      makeConfigResolver(),
    );

    await useCase.execute(makeMonitor({ target: "https://172.16.171.40/" }), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });

    assert.equal(heartbeats.saved[0].msg, "other side closed");
    assert.equal(heartbeats.saved[0].isLocalNetworkDown, false);
    assert.equal(notifier.events.length, 1);
    assert.equal(notifier.events[0].eventType, "DOWN");
  });
});

test("QA-032: objetivo público con 'sin Internet' conserva el error original y agrega la sospecha", async () => {
  await withNetworkDiagnostics(true, async () => {
    const heartbeats = makeHeartbeats();
    const notifier = makeNotifier();
    const useCase = new ExecuteCheckUseCase(
      makeRegistry({ ok: false, ping: null, msg: "timeout" }),
      heartbeats,
      makeRealtime(),
      notifier,
      makeMaintenanceRepo([]),
      makeConfigResolver(),
    );

    await useCase.execute(makeMonitor({ target: "https://www.google.cl" }), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });

    assert.equal(heartbeats.saved[0].isLocalNetworkDown, true);
    assert.match(heartbeats.saved[0].msg ?? "", /^timeout · posible corte de Internet/);
    assert.equal(notifier.events.length, 0, "para objetivos públicos se mantiene la supresión por ISP Outage");
  });
});

function makeTraceRepo(): IMonitorDebugTraceRepository & { traces: IMonitorDebugTrace[] } {
  const traces: IMonitorDebugTrace[] = [];
  return {
    traces,
    save: async (t) => {
      traces.push(t);
    },
    list: async () => [],
    stream: async function* () {},
    count: async () => 0,
    deleteRange: async () => 0,
  };
}

test("QA-036: en modo debug una caída confirmada NO notifica, marca el heartbeat y guarda la traza con la alerta que se habría enviado", async () => {
  const heartbeats = makeHeartbeats();
  const notifier = makeNotifier();
  const traces = makeTraceRepo();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: false, ping: null, msg: "connect ECONNREFUSED 10.0.0.5:443", detail: { systemCode: "ECONNREFUSED" } }),
    heartbeats,
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
    traces,
  );

  const outcome = await useCase.execute(makeMonitor({ debugMode: true, debugUntil: null }), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });

  assert.equal(outcome.status, MonitorStatus.DOWN);
  assert.equal(notifier.events.length, 0, "el modo debug no envía alertas");
  assert.equal(heartbeats.saved[0].debug, true, "el heartbeat queda fuera del uptime/informes");
  assert.equal(heartbeats.saved[0].errorCode, "CONN_REFUSED");
  assert.equal(traces.traces.length, 1);
  const trace = traces.traces[0];
  assert.equal(trace.decision.status, "DOWN");
  assert.equal(trace.alert.wouldNotify, true);
  assert.equal(trace.alert.eventType, "DOWN");
  assert.equal(trace.alert.suppressedBy, "modo debug");
  assert.equal(trace.result.errorCode, "CONN_REFUSED");
});

test("QA-036: un modo debug vencido vuelve a notificar aunque el cron todavía no lo haya apagado", async () => {
  const notifier = makeNotifier();
  const traces = makeTraceRepo();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: false, ping: null, msg: "timeout" }),
    makeHeartbeats(),
    makeRealtime(),
    notifier,
    makeMaintenanceRepo([]),
    makeConfigResolver(),
    traces,
  );

  await useCase.execute(makeMonitor({ debugMode: true, debugUntil: new Date(Date.now() - 1000) }), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });

  assert.equal(notifier.events.length, 1);
  assert.equal(traces.traces.length, 0);
});

test("QA-035: sin debug, el heartbeat igual lleva el errorCode clasificado", async () => {
  const heartbeats = makeHeartbeats();
  const useCase = new ExecuteCheckUseCase(
    makeRegistry({ ok: false, ping: null, msg: "self-signed certificate" }),
    heartbeats,
    makeRealtime(),
    makeNotifier(),
    makeMaintenanceRepo([]),
    makeConfigResolver(),
  );
  await useCase.execute(makeMonitor(), { lastStatus: MonitorStatus.UP, retryAttempts: 0 });
  assert.equal(heartbeats.saved[0].errorCode, "TLS_SELF_SIGNED");
  assert.equal(heartbeats.saved[0].debug, false);
});
