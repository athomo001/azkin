// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { z } from "zod";

export const updateThemeModeSettingsSchema = z.object({
  disabledModeIds: z.array(z.string().max(100)).max(500),
});
