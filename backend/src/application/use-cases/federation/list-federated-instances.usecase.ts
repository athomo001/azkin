// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IFederatedInstanceRepository } from "../../ports/repositories/federated-instance-repository";
import { IFederatedInstance } from "../../../domain/entities/federated-instance";

export class ListFederatedInstancesUseCase {
  constructor(private readonly federatedInstances: IFederatedInstanceRepository) {}

  async execute(): Promise<IFederatedInstance[]> {
    return this.federatedInstances.findAll();
  }
}
