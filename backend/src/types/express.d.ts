// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import "express";
import { IUserPermission } from "../domain/entities/user";
import { IFederatedInstance } from "../domain/entities/federated-instance";

declare global {
  namespace Express {
    interface Request {
      /** Inyectado por authGuard tras verificar el JWT. */
      userId?: string;
      userRole?: string;
      adminId?: string;
      permissions?: IUserPermission[];
      /** Inyectado por verify-peer-secret.ts tras validar el secreto compartido del par. */
      federatedInstance?: IFederatedInstance;
    }
  }
}
