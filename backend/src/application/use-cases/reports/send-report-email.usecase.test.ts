// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSummaryHtml } from "./send-report-email.usecase";
import { IReportData } from "../../dto/report-data.dto";
import { PdfmakeReportRenderer } from "../../../infrastructure/reporting/pdfmake-report-renderer";

function makeReportData(overrides: Partial<IReportData> = {}): IReportData {
  return {
    definitionName: "Informe semanal",
    frequency: "weekly",
    timezone: "UTC",
    from: new Date("2026-07-01T00:00:00Z"),
    to: new Date("2026-07-08T00:00:00Z"),
    previousFrom: new Date("2026-06-24T00:00:00Z"),
    previousTo: new Date("2026-07-01T00:00:00Z"),
    monitorRows: [],
    topOffenders: [],
    otherOffendersCount: 0,
    otherOffendersDowntimeSeconds: 0,
    zeroIncidentMonitors: [],
    kpis: {
      uptimeRatio: { current: 0.99, previous: 0.98, delta: 0.01 },
      totalIncidents: { current: 1, previous: 2, delta: -1 },
      totalDowntimeSeconds: { current: 60, previous: 120, delta: -60 },
    },
    bestMonitor: null,
    worstMonitor: null,
    ...overrides,
  };
}

test("buildSummaryHtml escapa HTML en el nombre del informe", () => {
  const html = buildSummaryHtml(makeReportData({ definitionName: '<img src=x onerror="alert(1)">' }));

  assert.ok(!html.includes("<img src=x onerror"), "no debe interpolar el tag crudo");
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"), "debe escapar las entidades HTML");
});

test("buildSummaryHtml escapa HTML en el nombre de un monitor del Top de indisponibilidad", () => {
  const html = buildSummaryHtml(
    makeReportData({
      topOffenders: [
        {
          monitorId: "m-1",
          monitorName: '<script>document.location="https://atacante.example"</script>',
          group: null,
          incidents: 3,
          downtimeSeconds: 900,
          uptimeRatio: 0.5,
        },
      ],
    }),
  );

  assert.ok(!html.includes("<script>"), "no debe interpolar el tag crudo");
  assert.ok(html.includes("&lt;script&gt;"), "debe escapar el nombre del monitor");
});

test("buildSummaryHtml y PdfmakeReportRenderer incluyen la sección de vulnerabilidades cuando está habilitada", async () => {
  const data = makeReportData({
    vulnerabilities: {
      minScore: 6,
      totalOpen: 1,
      affectedMonitorsCount: 1,
      kevCount: 1,
      items: [
        {
          monitorId: "m-1",
          monitorName: '<img src=x onerror="1">Sitio',
          monitorGroup: "Prod",
          componentName: "jQuery",
          componentVersion: "2.1.4",
          cveId: "CVE-2020-11022",
          euvdId: "EUVD-2020-0001",
          score: 6.9,
          kev: true,
          status: "open",
        },
      ],
    },
  });

  const html = buildSummaryHtml(data);
  assert.ok(html.includes("CVSS ≥ 6.0"));
  assert.ok(html.includes("CVE-2020-11022 (EUVD-2020-0001)"));
  assert.ok(html.includes("[KEV]"));
  assert.ok(!html.includes("<img src=x"), "debe escapar nombres en la tabla de vulnerabilidades");

  const renderer = new PdfmakeReportRenderer();
  const pdfBuffer = await renderer.render(data);
  assert.ok(pdfBuffer.length > 0);
  assert.equal(pdfBuffer.subarray(0, 4).toString("ascii"), "%PDF");
});
