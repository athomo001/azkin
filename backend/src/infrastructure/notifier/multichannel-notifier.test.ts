// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { MultichannelNotifier } from "./multichannel-notifier";
import { INotificationRepository } from "../../application/ports/repositories/notification-repository";
import { INotification } from "../../domain/entities/notification";
import { StatusNotificationEvent as NotificationEvent } from "../../application/ports/services/notifier";
import { MonitorStatus } from "../../domain/value-objects/monitor-status";
import { IMonitor } from "../../domain/entities/monitor";
import { IHeartbeat } from "../../domain/entities/heartbeat";
import { IAuditLogRepository } from "../../application/ports/repositories/audit-log-repository";
import { mock } from "node:test";
import { stub } from "../../test-support/stub";

const silentAuditLog = stub<IAuditLogRepository>({ record: async (data) => ({ id: "log", createdAt: new Date(), targetIds: [], metadata: {}, ...data }) });

/** Los tests reemplazan `global.fetch`; el notifier usa `safeFetch` salvo que se le inyecte otro. */
const viaGlobalFetch = { fetch: (input: string, init?: RequestInit) => global.fetch(input, init) };

function makeChannel(overrides: Partial<INotification>): INotification {
  return {
    id: "notif-1",
    userId: "admin-1",
    name: "Webhook de prueba",
    type: "webhook",
    config: { webhookUrl: "https://example.test/hook" },
    isActive: true,
    events: "all",
    templates: {},
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeEvent(overrides: Partial<NotificationEvent>): NotificationEvent {
  const monitor: IMonitor = {
    id: "monitor-1",
    userId: "admin-1",
    name: "Sitio de prueba",
    type: "http",
    target: "https://example.test",
    interval: 60,
    retries: 0,
    retryInterval: 60,
    group: null,
    tags: [],
    isActive: true,
    notificationIds: ["notif-1"],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const beat: IHeartbeat = {
    monitorId: "monitor-1",
    timestamp: new Date(),
    status: MonitorStatus.DOWN,
    ping: null,
    msg: "timeout",
  };
  return {
    notificationId: "notif-1",
    eventType: "DOWN",
    monitor,
    from: MonitorStatus.UP,
    to: MonitorStatus.DOWN,
    beat,
    ...overrides,
  };
}

function makeAuditLog() {
  const recorded: any[] = [];
  const repo = stub<IAuditLogRepository>({
    record: async (data) => {
      recorded.push(data);
      return { id: "audit-1", createdAt: new Date(), ...data };
    },
    listRecent: async () => [],
    listAll: async () => [],
    deleteAll: async () => 0,
  });
  return { repo, recorded };
}

test("MultichannelNotifier no envía si el canal no está suscrito al evento", async () => {
  const channel = makeChannel({ events: ["RECOVERED"] });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });

  let fetchCalled = false;
  const originalFetch = global.fetch;
  global.fetch = (async () => {
    fetchCalled = true;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const notifier = new MultichannelNotifier(repo, silentAuditLog, undefined, viaGlobalFetch);
    await notifier.notify(makeEvent({ eventType: "DOWN" }));
    assert.equal(fetchCalled, false, "no debería llamar al webhook para un evento no suscrito");
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier registra auditoría cuando se envía un correo SMTP", async () => {
  const channel = makeChannel({
    type: "email",
    config: {
      emailRecipient: "ops@example.test",
      smtpHost: "smtp.example.test",
      smtpPort: 587,
      smtpUsername: "mailer@example.test",
      smtpPassword: "secret",
      smtpFrom: "alerts@example.test",
    },
    events: ["DOWN"],
  });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });
  const { repo: auditLog, recorded } = makeAuditLog();

  const sendMail = mock.method({
    sendMail: async () => undefined,
  }, "sendMail", async () => undefined);

  try {
    const notifier = new MultichannelNotifier(repo, auditLog, undefined, { createSmtpTransport: () => ({ sendMail }) as never });
    await notifier.notify(makeEvent({ eventType: "DOWN" }));

    assert.equal(recorded.length > 0, true, "debería registrar auditoría del correo");
    assert.equal(recorded[0].action, "NOTIFICATION_EMAIL_SENT");
    assert.equal(typeof recorded[0].metadata?.subject, "string");
    assert.ok(String(recorded[0].metadata?.subject).includes("DOWN"));
    assert.deepEqual(recorded[0].metadata?.recipients, ["ops@example.test"]);
  } finally {
    sendMail.mock.restore();
  }
});

test("MultichannelNotifier envía cuando el evento está en la lista suscrita", async () => {
  const channel = makeChannel({ events: ["DOWN"] });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });

  let capturedBody: string | undefined;
  const originalFetch = global.fetch;
  global.fetch = (async (_url: string, init?: RequestInit) => {
    capturedBody = init?.body as string;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const notifier = new MultichannelNotifier(repo, silentAuditLog, undefined, viaGlobalFetch);
    await notifier.notify(makeEvent({ eventType: "DOWN" }));
    assert.ok(capturedBody, "debería haber enviado el webhook");
    const parsed = JSON.parse(capturedBody!);
    assert.equal(parsed.monitor.name, "Sitio de prueba");
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier no envía un DEGRADED si el canal no está suscrito a ese evento", async () => {
  const channel = makeChannel({ events: ["DOWN"] });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });

  let fetchCalled = false;
  const originalFetch = global.fetch;
  global.fetch = (async () => {
    fetchCalled = true;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const notifier = new MultichannelNotifier(repo, silentAuditLog, undefined, viaGlobalFetch);
    await notifier.notify(makeEvent({
      eventType: "DEGRADED",
      from: MonitorStatus.DOWN,
      to: MonitorStatus.DEGRADED,
    }));
    assert.equal(fetchCalled, false, "no debería llamar al webhook: el canal solo está suscrito a DOWN");
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier envía y renderiza la plantilla cuando el canal está suscrito a DEGRADED", async () => {
  const channel = makeChannel({ events: ["DEGRADED"] });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });

  let capturedBody: string | undefined;
  const originalFetch = global.fetch;
  global.fetch = (async (_url: string, init?: RequestInit) => {
    capturedBody = init?.body as string;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const notifier = new MultichannelNotifier(repo, silentAuditLog, undefined, viaGlobalFetch);
    await notifier.notify(makeEvent({
      eventType: "DEGRADED",
      from: MonitorStatus.DOWN,
      to: MonitorStatus.DEGRADED,
      beat: {
        monitorId: "monitor-1",
        timestamp: new Date(),
        status: MonitorStatus.DEGRADED,
        ping: 30,
        msg: "Servidor responde a nivel de red (ping) pero la aplicación no — posible degradación/sobrecarga.",
      },
    }));
    assert.ok(capturedBody, "debería haber enviado el webhook para DEGRADED");
    const parsed = JSON.parse(capturedBody!);
    assert.equal(parsed.monitor.name, "Sitio de prueba");
    assert.equal(parsed.transition.to, "DEGRADED");
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier solo envía RECOVERED si el canal recibió antes un aviso de caída", async () => {
  const channel = makeChannel({ events: ["DOWN", "RECOVERED"] });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });

  const calls: string[] = [];
  const originalFetch = global.fetch;
  global.fetch = (async (_url: string, init?: RequestInit) => {
    calls.push(init?.body as string);
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const notifier = new MultichannelNotifier(repo, silentAuditLog, undefined, viaGlobalFetch);
    // UP → DEGRADED → UP: el DEGRADED se filtra (no suscrito), así que el RECOVERED tampoco sale.
    await notifier.notify(makeEvent({ eventType: "DEGRADED", from: MonitorStatus.UP, to: MonitorStatus.DEGRADED }));
    await notifier.notify(makeEvent({ eventType: "RECOVERED", from: MonitorStatus.DEGRADED, to: MonitorStatus.UP }));
    assert.equal(calls.length, 0, "sin un aviso de caída previo no debe llegar el restablecimiento");

    // UP → DOWN → DEGRADED → UP: el DOWN sí se avisó, así que el RECOVERED debe cerrarlo.
    await notifier.notify(makeEvent({ eventType: "DOWN", from: MonitorStatus.UP, to: MonitorStatus.DOWN }));
    await notifier.notify(makeEvent({ eventType: "DEGRADED", from: MonitorStatus.DOWN, to: MonitorStatus.DEGRADED }));
    await notifier.notify(makeEvent({ eventType: "RECOVERED", from: MonitorStatus.DEGRADED, to: MonitorStatus.UP }));
    assert.equal(calls.length, 2, "DOWN y su RECOVERED deben llegar");

    // Un segundo RECOVERED sin caída nueva no debe repetirse.
    await notifier.notify(makeEvent({ eventType: "RECOVERED", from: MonitorStatus.DOWN, to: MonitorStatus.UP }));
    assert.equal(calls.length, 2, "el incidente ya se cerró; no debe enviarse otro restablecimiento");
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier tras un reinicio usa la auditoría para decidir si envía RECOVERED", async () => {
  const channel = makeChannel({ events: ["DOWN", "RECOVERED"] });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });
  const { repo: auditLog } = makeAuditLog();

  let calls = 0;
  const originalFetch = global.fetch;
  global.fetch = (async () => {
    calls += 1;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const recovered = makeEvent({ eventType: "RECOVERED", from: MonitorStatus.DOWN, to: MonitorStatus.UP });

    // El último aviso registrado fue un DOWN: el incidente sigue abierto y el RECOVERED debe salir.
    const afterDown = new MultichannelNotifier(repo, auditLog, { findLastIncidentAlert: async () => "DOWN" }, viaGlobalFetch);
    await afterDown.notify(recovered);
    assert.equal(calls, 1);

    // El último aviso registrado ya fue un RECOVERED (o no hay ninguno): no se envía.
    const afterRecovered = new MultichannelNotifier(repo, auditLog, { findLastIncidentAlert: async () => "RECOVERED" }, viaGlobalFetch);
    await afterRecovered.notify(recovered);
    const withoutHistory = new MultichannelNotifier(repo, auditLog, { findLastIncidentAlert: async () => null }, viaGlobalFetch);
    await withoutHistory.notify(recovered);
    assert.equal(calls, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier registra en auditoría el monitor y el evento de cada aviso", async () => {
  const channel = makeChannel({ events: ["DOWN"] });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });
  const { repo: auditLog, recorded } = makeAuditLog();

  const originalFetch = global.fetch;
  global.fetch = (async () => new Response(null, { status: 200 })) as typeof fetch;

  try {
    const notifier = new MultichannelNotifier(repo, auditLog, undefined, viaGlobalFetch);
    await notifier.notify(makeEvent({ eventType: "DOWN" }));

    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].action, "NOTIFICATION_SENT");
    assert.deepEqual(recorded[0].targetIds, ["notif-1"]);
    assert.equal(recorded[0].metadata.monitorId, "monitor-1");
    assert.equal(recorded[0].metadata.alertEvent, "DOWN");
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier: un nombre de monitor con comillas no rompe el JSON del webhook", async () => {
  const channel = makeChannel({ events: ["DOWN"] });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });

  let capturedBody: string | undefined;
  const originalFetch = global.fetch;
  global.fetch = (async (_url: string, init?: RequestInit) => {
    capturedBody = init?.body as string;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const notifier = new MultichannelNotifier(repo, silentAuditLog, undefined, viaGlobalFetch);
    const event = makeEvent({ eventType: "DOWN" });
    event.monitor = { ...event.monitor, name: 'test","admin":true,"x":"y' };

    await notifier.notify(event);

    assert.ok(capturedBody, "debería haber enviado el webhook");
    // Si el body no fuera JSON válido, JSON.parse lanzaría — la aserción en sí ya prueba el fix.
    const parsed = JSON.parse(capturedBody!);
    assert.equal(parsed.monitor.name, 'test","admin":true,"x":"y');
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier: escapa caracteres especiales de Markdown en Telegram", async () => {
  const channel = makeChannel({
    type: "telegram",
    config: { botToken: "123:ABC", chatId: "chat-1" },
    events: ["DOWN"],
  });
  const repo = stub<INotificationRepository>({
    create: async () => channel,
    findAll: async () => [channel],
    findById: async () => channel,
    update: async () => channel,
    delete: async () => true,
  });

  let capturedBody: string | undefined;
  const originalFetch = global.fetch;
  global.fetch = (async (_url: string, init?: RequestInit) => {
    capturedBody = init?.body as string;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const notifier = new MultichannelNotifier(repo, silentAuditLog, undefined, viaGlobalFetch);
    const event = makeEvent({ eventType: "DOWN" });
    event.monitor = { ...event.monitor, name: "[Click aquí](https://atacante.example)" };

    await notifier.notify(event);

    assert.ok(capturedBody, "debería haber enviado el mensaje de Telegram");
    const parsed = JSON.parse(capturedBody!);
    // Solo el `[` de apertura necesita escaparse para neutralizar el enlace: sin él, el parser de
    // Markdown "clásico" de Telegram no reconoce `[texto](url)` como un link.
    assert.ok(
      parsed.text.includes("\\[Click aquí](https://atacante.example)"),
      "el nombre del monitor debe llegar con el corchete de apertura escapado (sin link falso)",
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("MultichannelNotifier envía con el SMTP de aplicación si el canal tiene useAppSmtp", async () => {
  const channel = makeChannel({
    type: "email",
    // Restos de un SMTP propio anterior: con useAppSmtp se ignoran.
    config: { email: "ops@example.test", useAppSmtp: true, smtpHost: "smtp.viejo.test", smtpUsername: "x", smtpPassword: "y" },
    events: ["DOWN"],
  });
  const repo = stub<INotificationRepository>({ findById: async () => channel });
  const { repo: auditLog, recorded } = makeAuditLog();
  const transports: unknown[] = [];
  const sent: { from?: unknown; to?: unknown }[] = [];
  const appSmtp = {
    resolve: async () => ({ host: "smtp.app.test", port: 465, secure: true, user: "app@example.test", password: "pw", from: "azkin@example.test" }),
  };

  const notifier = new MultichannelNotifier(repo, auditLog, undefined, {
    appSmtp,
    createSmtpTransport: (options) => {
      transports.push(options);
      return { sendMail: async (msg: { from?: unknown; to?: unknown }) => { sent.push(msg); } } as never;
    },
  });
  await notifier.notify(makeEvent({ eventType: "DOWN" }));

  assert.deepEqual(transports, [{ host: "smtp.app.test", port: 465, secure: true, auth: { user: "app@example.test", pass: "pw" } }]);
  assert.equal(sent[0].from, "azkin@example.test");
  assert.equal(sent[0].to, "ops@example.test");
  assert.equal(recorded[0].action, "NOTIFICATION_EMAIL_SENT");
});

test("MultichannelNotifier no envía un canal useAppSmtp si el SMTP de aplicación no está configurado", async () => {
  const channel = makeChannel({ type: "email", config: { email: "ops@example.test", useAppSmtp: true }, events: ["DOWN"] });
  const repo = stub<INotificationRepository>({ findById: async () => channel });
  const { repo: auditLog, recorded } = makeAuditLog();
  let transportCreated = false;

  const notifier = new MultichannelNotifier(repo, auditLog, undefined, {
    appSmtp: { resolve: async () => ({ port: 587, secure: false }) },
    createSmtpTransport: () => {
      transportCreated = true;
      return { sendMail: async () => undefined } as never;
    },
  });
  await notifier.notify(makeEvent({ eventType: "DOWN" }));

  assert.equal(transportCreated, false);
  assert.equal(recorded[0].action, "NOTIFICATION_EMAIL_FAILED");
  assert.equal(recorded[0].metadata?.reason, "SMTP no configurado");
});
