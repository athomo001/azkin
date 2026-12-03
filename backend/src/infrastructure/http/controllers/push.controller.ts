// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { ReceivePushHeartbeatUseCase } from "../../../application/use-cases/push/receive-push-heartbeat.usecase";

/** QA-020: endpoint público de monitoreo pasivo (spec/04-contratos-api.md §12). */
export class PushController {
  constructor(private readonly receivePushHeartbeat: ReceivePushHeartbeatUseCase) {}

  receive = async (req: Request, res: Response): Promise<void> => {
    const query = req.query as Record<string, unknown>;
    await this.receivePushHeartbeat.execute({
      pushToken: String(req.params.pushToken ?? ""),
      status: typeof query.status === "string" ? query.status : undefined,
      msg: typeof query.msg === "string" ? query.msg : undefined,
      ping: typeof query.ping === "string" ? query.ping : undefined,
    });
    res.status(200).json({ success: true, message: "Heartbeat registered" });
  };
}
