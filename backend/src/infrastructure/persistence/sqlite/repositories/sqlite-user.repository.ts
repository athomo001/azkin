// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateUserData,
  CreateViewerData,
  IUserRepository,
  UpdateViewerPermissionsData,
} from "../../../../application/ports/repositories/user-repository";
import { IUser, IUserPermission } from "../../../../domain/entities/user";
import { fromBool, fromJson, fromMsRequired, toBool, toJson } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

interface UserRow {
  id: string;
  email: string | null;
  username: string | null;
  password_hash: string;
  role: IUser["role"];
  admin_id: string | null;
  permissions: string;
  is_tv_session_enabled: number;
  reset_password_token_hash: string | null;
  reset_password_expires_at: number | null;
  is_blocked: number;
  token_version: number;
  preferences: string;
  created_at: number;
  updated_at: number;
}

interface StoredPreferences {
  /** Campo legado previo a los Modos Temáticos (spec/07-modos-tematicos.md §5.4). */
  nyanCatMode?: boolean;
  themeMode?: string | null;
}

/**
 * Igual que en Mongo (`select: false`), el hash de contraseña solo se entrega donde hace falta:
 * login (findByEmail/findByIdentifier) y respaldo completo (findAllAdmins/findAllViewersGlobal).
 * El resto de las lecturas lo devuelve como "".
 */
type HashMode = "withHash" | "withoutHash";

export class SqliteUserRepository implements IUserRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateUserData): Promise<IUser> {
    const now = this.now();
    const row = this.db.get<UserRow>(
      `INSERT INTO users (id, email, username, password_hash, role, admin_id, created_at, updated_at)
       VALUES (:id, :email, :username, :passwordHash, 'admin', NULL, :now, :now)
       RETURNING *`,
      {
        id: newId(now),
        email: cleanEmail(data.email),
        username: data.username?.toLowerCase().trim() || null,
        passwordHash: data.passwordHash,
        now,
      },
    );
    return toDomain(row!, "withoutHash");
  }

  async findByEmail(email: string): Promise<IUser | null> {
    const row = this.db.get<UserRow>("SELECT * FROM users WHERE email = ?", [cleanEmail(email)]);
    return row ? toDomain(row, "withHash") : null;
  }

  async findByIdentifier(identifier: string): Promise<IUser | null> {
    const clean = identifier.toLowerCase().trim();
    const row = this.db.get<UserRow>("SELECT * FROM users WHERE email = :clean OR username = :clean LIMIT 1", { clean });
    return row ? toDomain(row, "withHash") : null;
  }

  async findById(id: string): Promise<IUser | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<UserRow>("SELECT * FROM users WHERE id = ?", [key]);
    return row ? toDomain(row, "withoutHash") : null;
  }

  async changePassword(id: string, newPasswordHash: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    // Incrementar token_version invalida todos los tokens ya emitidos para esta cuenta.
    return this.db.run(
      "UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?",
      [newPasswordHash, this.now(), key],
    ).changes > 0;
  }

  async incrementTokenVersion(id: string): Promise<void> {
    const key = normalizeId(id);
    if (!key) return;
    this.db.run("UPDATE users SET token_version = token_version + 1, updated_at = ? WHERE id = ?", [this.now(), key]);
  }

  async countAdmins(): Promise<number> {
    return this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'")!.n;
  }

  async findAllAdmins(): Promise<IUser[]> {
    return this.db.all<UserRow>("SELECT * FROM users WHERE role = 'admin' ORDER BY rowid").map((row) => toDomain(row, "withHash"));
  }

  async findAllViewersGlobal(): Promise<IUser[]> {
    return this.db.all<UserRow>("SELECT * FROM users WHERE role = 'viewer' ORDER BY rowid").map((row) => toDomain(row, "withHash"));
  }

  async updateAdminEmail(id: string, email: string): Promise<IUser | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<UserRow>(
      "UPDATE users SET email = ?, updated_at = ? WHERE id = ? AND role = 'admin' RETURNING *",
      [cleanEmail(email), this.now(), key],
    );
    return row ? toDomain(row, "withoutHash") : null;
  }

  async setAdminBlocked(id: string, isBlocked: boolean): Promise<IUser | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<UserRow>(
      "UPDATE users SET is_blocked = ?, updated_at = ? WHERE id = ? AND role = 'admin' RETURNING *",
      [toBool(isBlocked), this.now(), key],
    );
    return row ? toDomain(row, "withoutHash") : null;
  }

  async deleteAdmin(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM users WHERE id = ? AND role = 'admin'", [key]).changes > 0;
  }

  async setPasswordResetToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    const key = normalizeId(userId);
    if (!key) return;
    this.db.run(
      "UPDATE users SET reset_password_token_hash = ?, reset_password_expires_at = ?, updated_at = ? WHERE id = ?",
      [tokenHash, expiresAt.getTime(), this.now(), key],
    );
  }

  async findRoleByValidResetToken(tokenHash: string): Promise<IUser["role"] | null> {
    const row = this.db.get<{ role: IUser["role"] }>(
      "SELECT role FROM users WHERE reset_password_token_hash = ? AND reset_password_expires_at > ? LIMIT 1",
      [tokenHash, this.now()],
    );
    return row?.role ?? null;
  }

  async consumePasswordResetToken(tokenHash: string): Promise<IUser | null> {
    const now = this.now();
    // Un solo UPDATE … RETURNING: de dos peticiones simultáneas con el mismo token, solo una
    // encuentra la fila todavía con el hash puesto.
    const row = this.db.get<UserRow>(
      `UPDATE users SET reset_password_token_hash = NULL, reset_password_expires_at = NULL, updated_at = :now
       WHERE id = (
         SELECT id FROM users WHERE reset_password_token_hash = :tokenHash AND reset_password_expires_at > :now LIMIT 1
       )
       RETURNING *`,
      { tokenHash, now },
    );
    return row ? toDomain(row, "withoutHash") : null;
  }

  async createViewer(data: CreateViewerData): Promise<IUser> {
    const now = this.now();
    const row = this.db.get<UserRow>(
      `INSERT INTO users (id, email, username, password_hash, role, admin_id, permissions, is_tv_session_enabled, created_at, updated_at)
       VALUES (:id, :email, :username, :passwordHash, 'viewer', :adminId, :permissions, :tv, :now, :now)
       RETURNING *`,
      {
        id: newId(now),
        email: data.email ? cleanEmail(data.email) || null : null,
        username: data.username?.trim() || null,
        passwordHash: data.passwordHash,
        adminId: requireId(data.adminId, "adminId"),
        permissions: toJson(cleanPermissions(data.permissions)),
        tv: toBool(data.isTvSessionEnabled ?? false),
        now,
      },
    );
    return toDomain(row!, "withoutHash");
  }

  async findAllViewers(adminId: string): Promise<IUser[]> {
    const admin = normalizeId(adminId);
    if (!admin) return [];
    return this.db
      .all<UserRow>("SELECT * FROM users WHERE role = 'viewer' AND admin_id = ? ORDER BY rowid", [admin])
      .map((row) => toDomain(row, "withoutHash"));
  }

  async findViewerById(adminId: string, id: string): Promise<IUser | null> {
    const key = normalizeId(id);
    const admin = normalizeId(adminId);
    if (!key || !admin) return null;
    const row = this.db.get<UserRow>("SELECT * FROM users WHERE id = ? AND role = 'viewer' AND admin_id = ?", [key, admin]);
    return row ? toDomain(row, "withoutHash") : null;
  }

  async updateViewerPermissions(adminId: string, id: string, data: UpdateViewerPermissionsData): Promise<IUser | null> {
    const key = normalizeId(id);
    const admin = normalizeId(adminId);
    if (!key || !admin) return null;
    const sets = ["updated_at = :now"];
    const params: Record<string, string | number> = { now: this.now(), id: key, admin };
    if (data.permissions !== undefined) {
      sets.push("permissions = :permissions");
      params.permissions = toJson(cleanPermissions(data.permissions));
    }
    if (data.isTvSessionEnabled !== undefined) {
      sets.push("is_tv_session_enabled = :tv");
      params.tv = toBool(data.isTvSessionEnabled);
    }
    const row = this.db.get<UserRow>(
      `UPDATE users SET ${sets.join(", ")} WHERE id = :id AND role = 'viewer' AND admin_id = :admin RETURNING *`,
      params,
    );
    return row ? toDomain(row, "withoutHash") : null;
  }

  async promoteViewerToAdmin(adminId: string, id: string, email: string): Promise<IUser | null> {
    const key = normalizeId(id);
    const admin = normalizeId(adminId);
    if (!key || !admin) return null;
    const row = this.db.get<UserRow>(
      `UPDATE users
          SET role = 'admin',
              email = :email,
              admin_id = NULL,
              permissions = '[]',
              is_tv_session_enabled = 0,
              token_version = token_version + 1,
              updated_at = :now
        WHERE id = :id AND role = 'viewer' AND admin_id = :admin
        RETURNING *`,
      { id: key, admin, email: cleanEmail(email), now: this.now() },
    );
    return row ? toDomain(row, "withoutHash") : null;
  }

  async deleteViewer(adminId: string, id: string): Promise<boolean> {
    const key = normalizeId(id);
    const admin = normalizeId(adminId);
    if (!key || !admin) return false;
    return this.db.run("DELETE FROM users WHERE id = ? AND role = 'viewer' AND admin_id = ?", [key, admin]).changes > 0;
  }

  async updatePreferences(userId: string, prefs: { themeMode: string | null }): Promise<void> {
    const key = normalizeId(userId);
    if (!key) return;
    // json_set conserva el resto de las claves (p. ej. el `nyanCatMode` legado de datos migrados).
    this.db.run(
      "UPDATE users SET preferences = json_set(preferences, '$.themeMode', ?), updated_at = ? WHERE id = ?",
      [prefs.themeMode, this.now(), key],
    );
  }

  async deleteAllUsersExcept(keepUserId: string): Promise<{ deletedAdmins: number; deletedViewers: number }> {
    const keep = requireId(keepUserId, "keepUserId");
    return this.db.transaction(() => ({
      deletedAdmins: this.db.run("DELETE FROM users WHERE role = 'admin' AND id <> ?", [keep]).changes,
      deletedViewers: this.db.run("DELETE FROM users WHERE role = 'viewer' AND id <> ?", [keep]).changes,
    }));
  }
}

function cleanEmail(email: string): string {
  return email.toLowerCase().trim();
}

function cleanPermissions(permissions: IUserPermission[]): IUserPermission[] {
  return permissions.map((p) => (p.value === undefined ? { type: p.type } : { type: p.type, value: p.value }));
}

/**
 * Compatibilidad hacia atrás (spec/07-modos-tematicos.md §5.4): preferencias previas a la
 * migración de `nyanCatMode: boolean` a `themeMode` no tienen `themeMode`; si el booleano estaba
 * en true se resuelve como el modo `'nyancat'`.
 */
function resolveThemeMode(preferences: StoredPreferences): string | null {
  if (preferences.themeMode === undefined && preferences.nyanCatMode === true) return "nyancat";
  return preferences.themeMode ?? null;
}

function toDomain(row: UserRow, hash: HashMode): IUser {
  return {
    id: row.id,
    email: row.email ?? undefined,
    username: row.username ?? undefined,
    passwordHash: hash === "withHash" ? row.password_hash : "",
    role: row.role,
    adminId: row.admin_id ?? undefined,
    permissions: fromJson<IUserPermission[]>(row.permissions, []),
    isTvSessionEnabled: fromBool(row.is_tv_session_enabled),
    isBlocked: fromBool(row.is_blocked),
    tokenVersion: row.token_version,
    preferences: { themeMode: resolveThemeMode(fromJson<StoredPreferences>(row.preferences, {})) },
    createdAt: fromMsRequired(row.created_at),
    updatedAt: fromMsRequired(row.updated_at),
  };
}
