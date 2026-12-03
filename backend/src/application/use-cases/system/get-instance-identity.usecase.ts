// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IInstanceIdentityRepository } from "../../ports/repositories/instance-identity-repository";
import { generateBase62InstanceId } from "../../services/sponsor-unlock";

export interface InstanceIdentityOutput {
  instanceId: string;
  sponsorUnlocked: boolean;
  unlockedAt: Date | null;
}

export class GetInstanceIdentityUseCase {
  constructor(private readonly instanceIdentity: IInstanceIdentityRepository) {}

  async execute(): Promise<InstanceIdentityOutput> {
    const current = await this.instanceIdentity.getOrCreate(() => generateBase62InstanceId());
    return {
      instanceId: current.instanceId,
      sponsorUnlocked: current.sponsorButtonUnlocked,
      unlockedAt: current.sponsorUnlockedAt,
    };
  }
}
