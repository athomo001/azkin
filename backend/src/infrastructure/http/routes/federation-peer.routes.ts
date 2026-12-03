// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, RequestHandler, Response, Router } from "express";
import { FederationPeerController } from "../controllers/federation-peer.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { validateBody } from "../middlewares/validate";
import { peerRegisterLinkSchema, peerSponsorUnlockedSchema } from "../schemas/bulk.schema";

/**
 * Endpoints peer-to-peer (AZ-049) — corren sobre el mismo `app`/puerto que el resto de la API, no
 * un listener dedicado. Todas las rutas requieren `verifyPeerSecret` montado antes (adjunta
 * `req.federatedInstance` tras validar el header `X-Federation-Secret`).
 */
export function federationPeerRoutes(controller: FederationPeerController, verifyPeerSecret: RequestHandler): Router {
  const router = Router();
  router.use(verifyPeerSecret);
  router.get("/ping", (req: Request, res: Response) => {
    res.status(200).json({ ok: true, peerLabel: req.federatedInstance?.label ?? null });
  });
  router.get("/monitors", asyncHandler(controller.monitors));
  router.get("/sync", asyncHandler(controller.sync));
  router.post("/notify-revocation", asyncHandler(controller.notifyRevocation));
  router.post("/notify-deletion", asyncHandler(controller.notifyDeletion));
  router.post("/links", validateBody(peerRegisterLinkSchema), asyncHandler(controller.registerLink));
  router.get("/sponsor-proof", asyncHandler(controller.getSponsorProof));
  router.post("/sponsor-unlocked", validateBody(peerSponsorUnlockedSchema), asyncHandler(controller.receiveSponsorUnlocked));
  return router;
}
