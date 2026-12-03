// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { GetMetricsUseCase } from "../../../application/use-cases/system/get-metrics.usecase";

export class MetricsController {
  constructor(private readonly getMetricsUseCase: GetMetricsUseCase) {}

  handle = async (_req: Request, res: Response): Promise<void> => {
    const responseText = await this.getMetricsUseCase.execute();
    res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    res.status(200).send(responseText);
  };
}
