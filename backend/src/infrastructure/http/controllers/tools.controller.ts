// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { DnsLookupUseCase } from "../../../application/use-cases/tools/dns-lookup.usecase";
import { DnsReverseLookupUseCase } from "../../../application/use-cases/tools/dns-reverse-lookup.usecase";
import { ForbiddenError } from "../../../domain/errors/domain-error";

/**
 * QA-024: elegir el servidor DNS a consultar permite usar el backend para sondear la red interna
 * (qué hosts responden DNS, qué nombres internos existen). Solo un Admin puede elegir resolver;
 * un Viewer consulta siempre contra el resolver del sistema.
 */
function assertResolverAllowed(req: Request): void {
  if (req.body?.resolver && req.userRole !== "admin") {
    throw new ForbiddenError("Solo un Admin puede elegir el servidor DNS a consultar");
  }
}

/** Herramientas de diagnóstico puntuales (no persistidas), disponibles para cualquier rol logueado. */
export class ToolsController {
  constructor(
    private readonly dnsLookupUseCase: DnsLookupUseCase,
    private readonly dnsReverseLookupUseCase: DnsReverseLookupUseCase,
  ) {}

  dnsLookup = async (req: Request, res: Response): Promise<void> => {
    assertResolverAllowed(req);
    const result = await this.dnsLookupUseCase.execute(req.body);
    res.status(200).json(result);
  };

  dnsReverseLookup = async (req: Request, res: Response): Promise<void> => {
    assertResolverAllowed(req);
    const result = await this.dnsReverseLookupUseCase.execute(req.body);
    res.status(200).json(result);
  };
}
