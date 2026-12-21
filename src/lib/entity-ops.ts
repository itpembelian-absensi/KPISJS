import { randomUUID } from "crypto";
import { boolToInt, getDb, intToBool } from "./db";
import { activityCompanyName } from "./work-report";
import type { MasterEntity } from "./types";

type EntityRow = {
  id: string;
  name: string;
  sort_order: number;
  active: number;
};

function mapEntity(row: EntityRow): MasterEntity {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sort_order,
    active: intToBool(row.active),
  };
}

function normalizeName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

/** Tambahkan menu master ke user Admin/IT yang punya allowlist kustom. */
export function seedEntityMenuIfMissing() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, role, allowed_menus_json FROM users
       WHERE allowed_menus_json IS NOT NULL AND trim(allowed_menus_json) != ''`,
    )
    .all() as Array<{ id: string; role: string; allowed_menus_json: string }>;
  const update = db.prepare(
    "UPDATE users SET allowed_menus_json = ? WHERE id = ?",
  );
  for (const row of rows) {
    if (row.role !== "admin" && row.role !== "it_staff") continue;
    let menus: unknown;
    try {
      menus = JSON.parse(row.allowed_menus_json);
    } catch {
      continue;
    }
    if (!Array.isArray(menus) || menus.includes("/master/entities")) continue;
    update.run(JSON.stringify([...menus, "/master/entities"]), row.id);
  }
}

export function listEntities(activeOnly = false): MasterEntity[] {
  seedEntitiesIfEmpty();
  const sql = activeOnly
    ? `SELECT id, name, sort_order, active FROM entities
       WHERE active = 1 ORDER BY sort_order ASC, name COLLATE NOCASE ASC`
    : `SELECT id, name, sort_order, active FROM entities
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC`;
  return (getDb().prepare(sql).all() as EntityRow[]).map(mapEntity);
}

export function getEntity(id: string): MasterEntity | null {
  seedEntitiesIfEmpty();
  const row = getDb()
    .prepare(`SELECT id, name, sort_order, active FROM entities WHERE id = ?`)
    .get(id) as EntityRow | undefined;
  return row ? mapEntity(row) : null;
}

/** Jumlah kegiatan yang memakai nama company ini. */
export function countEntityUsage(name: string): number {
  const needle = normalizeName(name).toLowerCase();
  if (!needle) return 0;
  const rows = getDb()
    .prepare(`SELECT description FROM kpi_activities`)
    .all() as Array<{ description: string | null }>;
  let count = 0;
  for (const row of rows) {
    if (activityCompanyName(row.description || "").toLowerCase() === needle) {
      count += 1;
    }
  }
  return count;
}

export function listEntitiesWithUsage(): Array<MasterEntity & { usageCount: number }> {
  return listEntities().map((item) => ({
    ...item,
    usageCount: countEntityUsage(item.name),
  }));
}

export function deleteEntity(id: string): { ok: true } | { error: string } {
  const entity = getEntity(id);
  if (!entity) return { error: "Entity tidak ditemukan" };
  const usage = countEntityUsage(entity.name);
  if (usage > 0) {
    return {
      error: `Entity "${entity.name}" sudah dipakai di ${usage} kegiatan, tidak bisa dihapus`,
    };
  }
  getDb().prepare(`DELETE FROM entities WHERE id = ?`).run(id);
  return { ok: true };
}

export function findEntityByName(name: string): MasterEntity | null {
  seedEntitiesIfEmpty();
  const needle = normalizeName(name);
  if (!needle) return null;
  const row = getDb()
    .prepare(
      `SELECT id, name, sort_order, active FROM entities
       WHERE lower(name) = lower(?)
       ORDER BY active DESC
       LIMIT 1`,
    )
    .get(needle) as EntityRow | undefined;
  return row ? mapEntity(row) : null;
}

export function upsertEntity(input: {
  id?: string;
  name: string;
  sortOrder?: number;
  active?: boolean;
}): { error: string } | MasterEntity {
  const name = normalizeName(input.name);
  if (!name) return { error: "Nama entity wajib diisi" };
  if (name.length > 80) return { error: "Nama entity terlalu panjang" };

  const db = getDb();
  const duplicate = db
    .prepare(
      `SELECT id FROM entities
       WHERE lower(name) = lower(?) AND id != ?`,
    )
    .get(name, input.id || "") as { id: string } | undefined;
  if (duplicate) return { error: "Nama entity sudah ada" };

  const now = new Date().toISOString();
  const active = input.active === false ? 0 : 1;
  let sortOrder = Number(input.sortOrder);
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) {
    const next = db
      .prepare(`SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM entities`)
      .get() as { max_order: number };
    sortOrder = input.id ? 0 : next.max_order + 1;
  }

  if (input.id) {
    const existing = db
      .prepare(`SELECT id FROM entities WHERE id = ?`)
      .get(input.id) as { id: string } | undefined;
    if (!existing) return { error: "Entity tidak ditemukan" };
    db.prepare(
      `UPDATE entities
       SET name = ?, sort_order = ?, active = ?, updated_at = ?
       WHERE id = ?`,
    ).run(name, sortOrder, active, now, input.id);
    const row = db
      .prepare(`SELECT id, name, sort_order, active FROM entities WHERE id = ?`)
      .get(input.id) as EntityRow;
    return mapEntity(row);
  }

  const id = randomUUID();
  db.prepare(
    `INSERT INTO entities (id, name, sort_order, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, name, sortOrder, boolToInt(active === 1), now, now);
  return { id, name, sortOrder, active: active === 1 };
}

/** Isi awal dari company yang sudah dipakai di kegiatan, plus SJS. */
export function seedEntitiesIfEmpty() {
  const db = getDb();
  const count = db.prepare(`SELECT COUNT(*) AS n FROM entities`).get() as {
    n: number;
  };
  if (count.n > 0) return;

  const names = new Set<string>(["SJS"]);
  const rows = db
    .prepare(`SELECT description FROM kpi_activities`)
    .all() as Array<{ description: string }>;
  for (const row of rows) {
    const company = activityCompanyName(row.description || "");
    if (company) names.add(company);
  }

  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO entities (id, name, sort_order, active, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, ?)`,
  );
  let order = 1;
  for (const name of names) {
    insert.run(randomUUID(), name, order, now, now);
    order += 1;
  }
}
