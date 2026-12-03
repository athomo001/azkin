// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, Types, model } from "mongoose";

export interface UserDoc {
  email?: string;
  username?: string;
  passwordHash: string;
  role: "admin" | "viewer";
  adminId: Types.ObjectId | null;
  permissions: {
    type: "all" | "group" | "monitor";
    value?: string;
  }[];
  isTvSessionEnabled: boolean;
  resetPasswordTokenHash?: string | null;
  resetPasswordExpiresAt?: Date | null;
  isBlocked: boolean;
  tokenVersion: number;
  preferences: {
    // Campo legado (pre Modos Temáticos, spec/07-modos-tematicos.md) — se mantiene declarado en
    // el schema SOLO para que documentos viejos con este campo sigan siendo legibles al hacer
    // `.toDomain()` (fallback de compatibilidad en mongoose-user.repository.ts). Ninguna escritura
    // nueva lo usa: los writes actuales siempre van por `themeMode`.
    nyanCatMode?: boolean;
    themeMode: string | null;
  };
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    email: { type: String, required: false, unique: true, sparse: true, lowercase: true, trim: true },
    username: { type: String, required: false, unique: true, sparse: true, trim: true },
    // select:false → el hash nunca vuelve en queries por defecto (seguridad).
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ["admin", "viewer"], default: "admin", required: true },
    adminId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
      required: function (this: { role?: string }): boolean {
        return this.role === "viewer";
      },
    },
    permissions: [
      {
        type: { type: String, enum: ["all", "group", "monitor"], required: true },
        value: { type: String }, // Nombre del Monitor Group o ID del monitor individual
      },
    ],
    isTvSessionEnabled: { type: Boolean, default: false },
    resetPasswordTokenHash: { type: String, default: null, select: false, index: true },
    resetPasswordExpiresAt: { type: Date, default: null },
    isBlocked: { type: Boolean, default: false },
    // QA-004: ver IUser.tokenVersion. Documentos viejos sin el campo se leen como 0.
    tokenVersion: { type: Number, default: 0 },
    preferences: {
      // Sin `default`: solo debe existir en documentos viejos ya persistidos con este campo (ver
      // comentario en la interfaz `UserDoc` arriba) — nunca lo escribe código nuevo.
      nyanCatMode: { type: Boolean },
      themeMode: { type: String, default: null },
    },
  },
  { timestamps: true, versionKey: false },
);

export const UserModel = model<UserDoc>("User", userSchema);
