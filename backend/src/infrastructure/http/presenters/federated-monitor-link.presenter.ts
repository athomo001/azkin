// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IFederatedMonitorLink } from "../../../domain/entities/federated-monitor-link";

export function toFederatedMonitorLinkResponse(link: IFederatedMonitorLink) {
  return {
    id: link.id,
    localMonitorId: link.localMonitorId,
    federatedInstanceId: link.federatedInstanceId,
    remoteMonitorId: link.remoteMonitorId,
    remoteMonitorLabel: link.remoteMonitorLabel,
    createdAt: link.createdAt.toISOString(),
    lastSyncedAt: link.lastSyncedAt ? link.lastSyncedAt.toISOString() : null,
  };
}
