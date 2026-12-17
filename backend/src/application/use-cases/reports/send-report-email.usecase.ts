// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { GenerateReportDataUseCase } from "./generate-report-data.usecase";
import { IReportPdfRenderer } from "../../ports/services/report-pdf-renderer";
import { IMailer } from "../../ports/services/mailer";
import { IReportDefinitionRepository } from "../../ports/repositories/report-definition-repository";
import { ResolveDefaultAlertRecipients } from "../../services/resolve-default-alert-recipients";
import { IReportData } from "../../dto/report-data.dto";
import { IReportDefinition } from "../../../domain/entities/report-definition";
import { ValidationError } from "../../../domain/errors/domain-error";
import {
  formatDateRange,
  formatDurationSeconds,
  formatSignedDurationSeconds,
  formatSignedInteger,
  formatSignedPercentPoints,
  formatUptimePercent,
} from "../../services/report-format";

const HTML_ESCAPE_MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/**
 * Escapa entidades HTML antes de interpolar texto libre (nombre de informe, nombre de
 * monitor) dentro del cuerpo HTML del correo — ninguno de esos campos tiene restricción de
 * caracteres en su schema, así que sin este escape un nombre como
 * `<img src=x onerror="...">` llegaba intacto al cliente de correo del destinatario.
 */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char]);
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita diacríticos tras la normalización NFD
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function buildSummaryText(data: IReportData): string {
  const { uptimeRatio, totalIncidents, totalDowntimeSeconds } = data.kpis;
  const lines = [
    `Informe: ${data.definitionName}`,
    `Periodo: ${formatDateRange(data.from, data.to, data.timezone)}`,
    ``,
    `Uptime del periodo: ${formatUptimePercent(uptimeRatio.current)} (${formatSignedPercentPoints(uptimeRatio.delta)} vs. periodo anterior)`,
    `Incidentes totales: ${totalIncidents.current} (${formatSignedInteger(totalIncidents.delta)} vs. periodo anterior)`,
    `Downtime acumulado: ${formatDurationSeconds(totalDowntimeSeconds.current)} (${formatSignedDurationSeconds(totalDowntimeSeconds.delta)} vs. periodo anterior)`,
  ];

  if (data.vulnerabilities) {
    const { minScore, totalOpen, affectedMonitorsCount, kevCount, items } = data.vulnerabilities;
    lines.push(``);
    lines.push(
      `Seguridad — CVEs activos (CVSS >= ${minScore.toFixed(1)}): ${totalOpen} hallazgo(s) en ${affectedMonitorsCount} sitio(s) (${kevCount} en KEV)`,
    );
    for (const item of items.slice(0, 10)) {
      const id = item.euvdId ? `${item.cveId} / ${item.euvdId}` : item.cveId;
      const baseName = item.componentName ?? "—";
      const comp = item.componentVersion ? `${baseName} ${item.componentVersion}` : baseName;
      const kev = item.kev ? " [KEV]" : "";
      lines.push(`- [CVSS ${item.score.toFixed(1)}${kev}] ${id} — ${comp} (${item.monitorName})`);
    }
    if (items.length > 10) {
      lines.push(`  ... y ${items.length - 10} más (ver detalle completo en el PDF).`);
    }
    lines.push(
      `  Nota: Los sitios detrás de un CDN, WAF o proxy inverso pueden ocultar versiones de software y no mostrar sus vulnerabilidades.`,
    );
  }

  lines.push(``, `Se adjunta el informe completo en PDF.`);
  return lines.join("\n");
}

/** Exportada para poder testear el escape HTML directamente, sin tener que construir
 * todo el árbol de dependencias de SendReportEmailUseCase. */
export function buildSummaryHtml(data: IReportData): string {
  const { uptimeRatio, totalIncidents, totalDowntimeSeconds } = data.kpis;
  const topRows = data.topOffenders
    .slice(0, 5)
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.monitorName)}</td><td>${row.incidents}</td><td>${formatDurationSeconds(row.downtimeSeconds)}</td></tr>`,
    )
    .join("");

  let vulnSection = "";
  if (data.vulnerabilities) {
    const { minScore, totalOpen, affectedMonitorsCount, kevCount, items } = data.vulnerabilities;
    const caveatHtml = `<p style="color:#6b7280;font-size:12px;"><i>Nota: Si un sitio pasa por un CDN, WAF o proxy inverso, a veces oculta las versiones de software y por eso sus vulnerabilidades pueden no mostrarse automáticamente.</i></p>`;
    if (items.length === 0) {
      vulnSection = `<h3>Seguridad — CVEs activos (CVSS ≥ ${minScore.toFixed(1)})</h3><p>Sin vulnerabilidades activas con CVSS ≥ ${minScore.toFixed(1)} en los sitios del informe.</p>${caveatHtml}`;
    } else {
      const vulnRows = items
        .slice(0, 10)
        .map((item) => {
          const id = item.euvdId ? `${item.cveId} (${item.euvdId})` : item.cveId;
          const baseName = item.componentName ?? "—";
          const comp = item.componentVersion ? `${baseName} ${item.componentVersion}` : baseName;
          const kev = item.kev ? " <b>[KEV]</b>" : "";
          return `<tr><td><b>${item.score.toFixed(1)}</b>${kev}</td><td>${escapeHtml(id)}</td><td>${escapeHtml(comp)}</td><td>${escapeHtml(item.monitorName)}</td></tr>`;
        })
        .join("");
      const moreNote =
        items.length > 10 ? `<p><small>Mostrando 10 de ${items.length}. Detalle completo en el PDF adjunto.</small></p>` : "";
      vulnSection = `<h3>Seguridad — CVEs activos (CVSS ≥ ${minScore.toFixed(1)})</h3><p>${totalOpen} hallazgo(s) en ${affectedMonitorsCount} sitio(s) · ${kevCount} en catálogo KEV</p><table cellpadding="6" style="border-collapse: collapse;"><tr><th align="left">CVSS</th><th align="left">Identificador</th><th align="left">Software</th><th align="left">Sitio</th></tr>${vulnRows}</table>${moreNote}${caveatHtml}`;
    }
  }

  return `
    <div style="font-family: Arial, sans-serif; color: #111827;">
      <h2 style="margin-bottom: 4px;">${escapeHtml(data.definitionName)}</h2>
      <p style="color:#6b7280; margin-top: 0;">${formatDateRange(data.from, data.to, data.timezone)}</p>
      <table cellpadding="6" style="border-collapse: collapse; margin: 12px 0;">
        <tr>
          <td><b>Uptime</b><br>${formatUptimePercent(uptimeRatio.current)}<br><small>${formatSignedPercentPoints(uptimeRatio.delta)}</small></td>
          <td><b>Incidentes</b><br>${totalIncidents.current}<br><small>${formatSignedInteger(totalIncidents.delta)}</small></td>
          <td><b>Downtime</b><br>${formatDurationSeconds(totalDowntimeSeconds.current)}<br><small>${formatSignedDurationSeconds(totalDowntimeSeconds.delta)}</small></td>
        </tr>
      </table>
      ${
        topRows
          ? `<h3>Top de indisponibilidad</h3><table cellpadding="6" style="border-collapse: collapse;"><tr><th align="left">Monitor</th><th align="left">Incidentes</th><th align="left">Downtime</th></tr>${topRows}</table>`
          : "<p>Sin incidentes registrados en este periodo.</p>"
      }
      ${vulnSection}
      <p>El informe completo, con gráficos y detalle por monitor, va adjunto en PDF.</p>
    </div>
  `;
}

export interface SendReportEmailOptions {
  isTest?: boolean;
  now?: Date;
}

/**
 * Genera el `IReportData`, renderiza el PDF, resuelve destinatarios según `recipientMode`, y
 * envía el correo con el PDF adjunto. Reutilizada tanto por el tick del cron
 * (`RunScheduledReportsUseCase`) como por "Enviar prueba" (`SendTestReportUseCase`).
 */
export class SendReportEmailUseCase {
  constructor(
    private readonly generateReportData: GenerateReportDataUseCase,
    private readonly pdfRenderer: IReportPdfRenderer,
    private readonly mailer: IMailer,
    private readonly defaultRecipients: ResolveDefaultAlertRecipients,
    private readonly reports: IReportDefinitionRepository,
  ) {}

  async execute(definition: IReportDefinition, options: SendReportEmailOptions = {}): Promise<void> {
    const now = options.now ?? new Date();

    const data = await this.generateReportData.execute({
      definitionName: definition.name,
      frequency: definition.frequency,
      intervalDays: definition.intervalDays,
      timezone: definition.timezone,
      scope: definition.scope,
      to: now,
      includeVulnerabilities: definition.includeVulnerabilities,
      vulnerabilityMinScore: definition.vulnerabilityMinScore,
    });

    const recipients =
      definition.recipientMode === "custom_list" ? definition.recipientEmails : await this.defaultRecipients.resolve();

    if (recipients.length === 0) {
      throw new ValidationError(
        definition.recipientMode === "custom_list"
          ? "El informe no tiene destinatarios configurados en su lista personalizada."
          : 'No hay un "correo de alertas global" configurado (Settings → Sistema → SMTP de Aplicación) para usar como destinatario por defecto.',
      );
    }

    const pdfBuffer = await this.pdfRenderer.render(data);
    const subjectPrefix = options.isTest ? "[PRUEBA] " : "";

    await this.mailer.send(
      {
        to: recipients.join(", "),
        subject: `${subjectPrefix}${definition.name} — ${formatDateRange(data.from, data.to, data.timezone)}`,
        text: buildSummaryText(data),
        html: buildSummaryHtml(data),
        attachments: [{ filename: `${slugify(definition.name)}.pdf`, content: pdfBuffer, contentType: "application/pdf" }],
      },
      { throwOnFailure: true },
    );

    if (!options.isTest) {
      await this.reports.markSent(definition.id, now);
    }
  }
}
