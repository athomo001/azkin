// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IInstanceIdentityRepository } from "../../ports/repositories/instance-identity-repository";
import { generateBase62InstanceId } from "../../services/sponsor-unlock";

export interface SponsorStatusOutput {
  visible: boolean;
  failedAttempts: number;
}

export class GetSponsorStatusUseCase {
  constructor(private readonly instanceIdentity: IInstanceIdentityRepository) {}

  async execute(): Promise<SponsorStatusOutput> {
    const current = await this.instanceIdentity.getOrCreate(() => generateBase62InstanceId());
    const visible = !current.sponsorButtonUnlocked;
    return {
      visible,
      failedAttempts: visible ? Math.max(0, current.unlockFailedAttempts ?? 0) : 0,
    };
  }
}
