// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import mongoose from "mongoose";
import { logger } from "../../logger";

const DEFAULT_MAX_ATTEMPTS = 15;
const DEFAULT_RETRY_DELAY_MS = 2000;

export async function connectMongo(
  uri: string,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
): Promise<void> {
  mongoose.set("strictQuery", true);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await mongoose.connect(uri);
      return;
    } catch (error) {
      if (attempt >= maxAttempts) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      logger.warn(
        `[MongoDB] Intento ${attempt}/${maxAttempts} fallido (${message}). Reintentando en ${retryDelayMs}ms...`,
      );
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
}
