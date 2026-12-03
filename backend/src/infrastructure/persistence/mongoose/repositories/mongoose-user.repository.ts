// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateUserData,
  CreateViewerData,
  IUserRepository,
  UpdateViewerPermissionsData,
} from "../../../../application/ports/repositories/user-repository";
import { IUser } from "../../../../domain/entities/user";
import { UserDoc, UserModel } from "../schemas/user.schema";
import { HydratedDocument, Types } from "mongoose";
import { toDomainId } from "../to-domain-id";

export class MongooseUserRepository implements IUserRepository {
  async create(data: CreateUserData): Promise<IUser> {
    const doc = await UserModel.create({
      email: data.email.toLowerCase(),
      username: data.username?.toLowerCase().trim() || undefined,
      passwordHash: data.passwordHash,
      role: "admin",
      adminId: null,
      permissions: [],
      isTvSessionEnabled: false,
      preferences: { themeMode: null },
    });
    return this.toDomain(doc);
  }

  async findByEmail(email: string): Promise<IUser | null> {
    const doc = await UserModel.findOne({ email: email.toLowerCase() }).select("+passwordHash");
    return doc ? this.toDomain(doc) : null;
  }

  async findByIdentifier(identifier: string): Promise<IUser | null> {
    const clean = identifier.toLowerCase().trim();
    const doc = await UserModel.findOne({
      $or: [
        { email: clean },
        { username: clean }
      ]
    }).select("+passwordHash");
    return doc ? this.toDomain(doc) : null;
  }

  async findById(id: string): Promise<IUser | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await UserModel.findById(id);
    return doc ? this.toDomain(doc) : null;
  }

  async changePassword(id: string, newPasswordHash: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const result = await UserModel.updateOne(
      { _id: id },
      // QA-004: incrementar tokenVersion invalida todos los tokens ya emitidos para esta cuenta.
      { $set: { passwordHash: newPasswordHash }, $inc: { tokenVersion: 1 } }
    );
    return result.modifiedCount > 0;
  }

  async incrementTokenVersion(id: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) return;
    await UserModel.updateOne({ _id: id }, { $inc: { tokenVersion: 1 } });
  }

  async countAdmins(): Promise<number> {
    return UserModel.countDocuments({ role: "admin" });
  }

  async findAllAdmins(): Promise<IUser[]> {
    // `.select("+passwordHash")`: el campo es `select: false` en el schema (nunca vuelve en
    // queries por defecto) — sin este select explícito, el respaldo completo (CreateBackupUseCase)
    // exportaría cada admin con passwordHash vacío, y la importación los rechazaría en bloque.
    const docs = await UserModel.find({ role: "admin" }).select("+passwordHash");
    return docs.map((doc) => this.toDomain(doc));
  }

  async updateAdminEmail(id: string, email: string): Promise<IUser | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await UserModel.findOneAndUpdate(
      { _id: id, role: "admin" },
      { email: email.toLowerCase() },
      { new: true },
    );
    return doc ? this.toDomain(doc) : null;
  }

  async setAdminBlocked(id: string, isBlocked: boolean): Promise<IUser | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await UserModel.findOneAndUpdate(
      { _id: id, role: "admin" },
      { isBlocked },
      { new: true },
    );
    return doc ? this.toDomain(doc) : null;
  }

  async deleteAdmin(id: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const result = await UserModel.deleteOne({ _id: id, role: "admin" });
    return result.deletedCount > 0;
  }

  async setPasswordResetToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await UserModel.findByIdAndUpdate(userId, {
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: expiresAt,
    });
  }

  async findRoleByValidResetToken(tokenHash: string): Promise<IUser["role"] | null> {
    const doc = await UserModel.findOne(
      { resetPasswordTokenHash: tokenHash, resetPasswordExpiresAt: { $gt: new Date() } },
      { role: 1 },
    ).lean();
    return (doc?.role as IUser["role"] | undefined) ?? null;
  }

  async consumePasswordResetToken(tokenHash: string): Promise<IUser | null> {
    const doc = await UserModel.findOneAndUpdate(
      { resetPasswordTokenHash: tokenHash, resetPasswordExpiresAt: { $gt: new Date() } },
      { $set: { resetPasswordTokenHash: null, resetPasswordExpiresAt: null } },
      { new: true },
    );
    return doc ? this.toDomain(doc) : null;
  }

  async createViewer(data: CreateViewerData): Promise<IUser> {
    const doc = await UserModel.create({
      email: data.email?.toLowerCase() || undefined,
      username: data.username || undefined,
      passwordHash: data.passwordHash,
      role: "viewer",
      adminId: new Types.ObjectId(data.adminId),
      permissions: data.permissions.map((p) => ({
        type: p.type,
        value: p.value,
      })),
      isTvSessionEnabled: data.isTvSessionEnabled ?? false,
      preferences: { themeMode: null },
    });
    return this.toDomain(doc);
  }

  async findAllViewers(adminId: string): Promise<IUser[]> {
    const docs = await UserModel.find({ role: "viewer", adminId });
    return docs.map((doc) => this.toDomain(doc));
  }

  async findAllViewersGlobal(): Promise<IUser[]> {
    // Mismo motivo que en `findAllAdmins`: sin este select, el respaldo completo exportaría cada
    // viewer con passwordHash vacío y la importación los rechazaría en bloque.
    const docs = await UserModel.find({ role: "viewer" }).select("+passwordHash");
    return docs.map((doc) => this.toDomain(doc));
  }

  async findViewerById(adminId: string, id: string): Promise<IUser | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await UserModel.findOne({ _id: id, role: "viewer", adminId });
    return doc ? this.toDomain(doc) : null;
  }

  async updateViewerPermissions(
    adminId: string,
    id: string,
    data: UpdateViewerPermissionsData,
  ): Promise<IUser | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const updateData: Record<string, unknown> = {};
    if (data.permissions !== undefined) {
      updateData.permissions = data.permissions.map((p) => ({
        type: p.type,
        value: p.value,
      }));
    }
    if (data.isTvSessionEnabled !== undefined) {
      updateData.isTvSessionEnabled = data.isTvSessionEnabled;
    }

    const doc = await UserModel.findOneAndUpdate(
      { _id: id, role: "viewer", adminId },
      updateData,
      { new: true },
    );
    return doc ? this.toDomain(doc) : null;
  }

  async deleteViewer(adminId: string, id: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const result = await UserModel.deleteOne({ _id: id, role: "viewer", adminId });
    return result.deletedCount > 0;
  }

  private toDomain(doc: HydratedDocument<UserDoc>): IUser {
    return {
      id: toDomainId(doc._id),
      email: doc.email,
      username: doc.username,
      passwordHash: doc.passwordHash ?? "",
      role: doc.role,
      adminId: doc.adminId ? String(doc.adminId) : undefined,
      permissions: (doc.permissions ?? []).map((p) => ({
        type: p.type,
        value: p.value,
      })),
      isTvSessionEnabled: doc.isTvSessionEnabled,
      isBlocked: doc.isBlocked ?? false,
      tokenVersion: doc.tokenVersion ?? 0,
      preferences: {
        themeMode: this.resolveThemeMode(doc.preferences),
      },
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  /**
   * Compatibilidad hacia atrás (spec/07-modos-tematicos.md §5.4): documentos viejos, previos a la
   * migración de `nyanCatMode: boolean` a `themeMode: string | null`, no tienen `themeMode`
   * guardado todavía. Si es el caso y tenían el booleano en `true`, se resuelve como si el modo
   * activo fuera `'nyancat'` — sin necesidad de correr ninguna migración explícita sobre la
   * colección.
   */
  private resolveThemeMode(preferences?: { nyanCatMode?: boolean; themeMode?: string | null }): string | null {
    if (preferences?.themeMode === undefined && preferences?.nyanCatMode === true) {
      return "nyancat";
    }
    return preferences?.themeMode ?? null;
  }

  /**
   * Actualiza las preferencias visuales de un usuario (cualquier rol).
   */
  async updatePreferences(userId: string, prefs: { themeMode: string | null }): Promise<void> {
    await UserModel.findByIdAndUpdate(userId, {
      $set: { 'preferences.themeMode': prefs.themeMode }
    });
  }

  async deleteAllUsersExcept(keepUserId: string): Promise<{ deletedAdmins: number; deletedViewers: number }> {
    const [deletedAdmins, deletedViewers] = await Promise.all([
      UserModel.deleteMany({ role: "admin", _id: { $ne: keepUserId } }),
      UserModel.deleteMany({ role: "viewer", _id: { $ne: keepUserId } }),
    ]);
    return {
      deletedAdmins: deletedAdmins.deletedCount ?? 0,
      deletedViewers: deletedViewers.deletedCount ?? 0,
    };
  }
}
