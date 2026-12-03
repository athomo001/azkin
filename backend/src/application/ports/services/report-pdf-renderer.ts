// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IReportData } from "../../dto/report-data.dto";

/**
 * Puerto (interfaz) para el generador de PDF de informes (AZ-045). Implementación de referencia:
 * `PdfmakeReportRenderer` (pdfmake, dibujo vectorial nativo — sin Puppeteer/Chromium ni el
 * paquete nativo `canvas`).
 */
export interface IReportPdfRenderer {
  render(data: IReportData): Promise<Buffer>;
}
