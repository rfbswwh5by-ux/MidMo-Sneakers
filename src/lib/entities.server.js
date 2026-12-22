// Server-only data layer with a simple entity API (Product.filter, .create, …)
// on one Postgres table (see db.server.js). It supports exactly what this app
// uses: list, filter, get, create, bulkCreate, update, delete, deleteMany,
// updateMany and bulkUpdate. Results come back as { items }.
import { getSql } from "@/lib/db.server";

const SYSTEM_SORT = new Set(["created_date", "updated_date", "id"]);

function newId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toRecord(row) {
  if (!row) return null;
  const data = typeof row.data === "string" ? JSON.parse(row.data) : row.data || {};
  const iso = (value) => (value instanceof Date ? value.toISOString() : value ? new Date(value).toISOString() : null);
  return { ...data, id: row.id, created_date: iso(row.created_date), updated_date: iso(row.updated_date) };
}

function stripSystem(values) {
  const { id, created_date, updated_date, ...rest } = values || {};
  return rest;
}

function safeKey(key) {
  if (!/^[A-Za-z0-9_]+$/.test(key)) throw new Error(`Invalid field name: ${key}`);
  return key;
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// Text form of a stored field, used for comparisons.
const fieldText = (key) => (key === "id" ? "id" : `data->>'${safeKey(key)}'`);

// Builds a WHERE clause: equality on fields, plus { $in }, { $nin }, { $gte },
// { $gt }, { $lte }, { $lt } and { $regex, $options: "i" }. `id` is matched
// against the id column.
function where(entity, query, params) {
  params.push(entity);
  const parts = [`entity = $${params.length}`];
  const equals = {};
  for (const [key, value] of Object.entries(query || {})) {
    if (isObject(value) && "$in" in value) {
      const list = (value.$in || []).map((item) => (key === "id" ? String(item) : JSON.stringify(item)));
      if (!list.length) return { sql: "FALSE", params };
      params.push(list);
      parts.push(
        key === "id"
          ? `id = ANY($${params.length}::text[])`
          : `(data->'${safeKey(key)}')::text = ANY($${params.length}::text[])`,
      );
    } else if (isObject(value) && "$nin" in value) {
      const list = (value.$nin || []).map((item) => (key === "id" ? String(item) : JSON.stringify(item)));
      if (!list.length) continue;
      params.push(list);
      parts.push(
        key === "id"
          ? `NOT (id = ANY($${params.length}::text[]))`
          : `(data->'${safeKey(key)}' IS NULL OR NOT ((data->'${safeKey(key)}')::text = ANY($${params.length}::text[])))`,
      );
    } else if (isObject(value) && "$regex" in value) {
      const insensitive = String(value.$options || "").includes("i");
      params.push(String(value.$regex));
      parts.push(`${fieldText(key)} ${insensitive ? "~*" : "~"} $${params.length}`);
    } else if (isObject(value) && ["$gte", "$gt", "$lte", "$lt"].some((op) => op in value)) {
      const ops = { $gte: ">=", $gt: ">", $lte: "<=", $lt: "<" };
      for (const [op, symbol] of Object.entries(ops)) {
        if (!(op in value)) continue;
        const bound = value[op];
        if (typeof bound === "number") {
          params.push(bound);
          parts.push(
            `(CASE WHEN jsonb_typeof(data->'${safeKey(key)}') = 'number' THEN (data->>'${safeKey(key)}')::double precision END) ${symbol} $${params.length}`,
          );
        } else {
          params.push(String(bound));
          parts.push(`${fieldText(key)} ${symbol} $${params.length}`);
        }
      }
    } else if (key === "id") {
      params.push(String(value));
      parts.push(`id = $${params.length}`);
    } else {
      equals[key] = value;
    }
  }
  if (Object.keys(equals).length) {
    params.push(JSON.stringify(equals));
    parts.push(`data @> $${params.length}::jsonb`);
  }
  return { sql: parts.join(" AND "), params };
}

function orderBy(sort) {
  const raw = String(sort || "created_date");
  const desc = raw.startsWith("-");
  const key = safeKey(desc ? raw.slice(1) : raw);
  const dir = desc ? "DESC" : "ASC";
  if (SYSTEM_SORT.has(key)) return `${key} ${dir}, id ASC`;
  // Numbers sort numerically, everything else as text; missing values last.
  return `CASE WHEN jsonb_typeof(data->'${key}') = 'number' THEN (data->>'${key}')::double precision END ${dir} NULLS LAST, data->>'${key}' ${dir} NULLS LAST, created_date ASC`;
}

function limitOf(options) {
  const n = Number(options?.limit);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 20000) : 500;
}

function notFound(entity, id) {
  const error = new Error(`${entity} ${id} not found`);
  error.status = 404;
  return error;
}

function makeEntity(entity) {
  const api = {
    async filter(query = {}, sortOrOptions, maybeLimit) {
      // Accept both filter(query, { sort, limit }) and filter(query, sort, limit).
      const options =
        typeof sortOrOptions === "string" || typeof sortOrOptions === "number"
          ? { sort: typeof sortOrOptions === "string" ? sortOrOptions : undefined, limit: maybeLimit ?? (typeof sortOrOptions === "number" ? sortOrOptions : undefined) }
          : sortOrOptions || {};
      const sql = await getSql();
      const w = where(entity, query, []);
      const params = [...w.params, limitOf(options)];
      const rows = await sql.query(
        `SELECT * FROM records WHERE ${w.sql} ORDER BY ${orderBy(options?.sort)} LIMIT $${params.length}`,
        params,
      );
      return { items: rows.map(toRecord) };
    },
    list(sortOrOptions, limit) {
      return api.filter({}, sortOrOptions, limit);
    },
    async get(id) {
      const sql = await getSql();
      const rows = await sql.query(`SELECT * FROM records WHERE entity = $1 AND id = $2`, [entity, String(id)]);
      if (!rows[0]) throw notFound(entity, id);
      return toRecord(rows[0]);
    },
    async create(values = {}) {
      const sql = await getSql();
      const rows = await sql.query(`INSERT INTO records (entity, id, data) VALUES ($1, $2, $3::jsonb) RETURNING *`, [
        entity,
        newId(),
        JSON.stringify(stripSystem(values)),
      ]);
      return toRecord(rows[0]);
    },
    async bulkCreate(list = []) {
      const out = [];
      for (const values of list) out.push(await api.create(values));
      return out;
    },
    async update(id, patch = {}) {
      const sql = await getSql();
      const rows = await sql.query(
        `UPDATE records SET data = data || $3::jsonb, updated_date = now() WHERE entity = $1 AND id = $2 RETURNING *`,
        [entity, String(id), JSON.stringify(stripSystem(patch))],
      );
      if (!rows[0]) throw notFound(entity, id);
      return toRecord(rows[0]);
    },
    async delete(id) {
      const sql = await getSql();
      await sql.query(`DELETE FROM records WHERE entity = $1 AND id = $2`, [entity, String(id)]);
      return { ok: true };
    },
    async deleteMany(query = {}) {
      const sql = await getSql();
      const w = where(entity, query, []);
      const rows = await sql.query(`DELETE FROM records WHERE ${w.sql} RETURNING id`, w.params);
      return { deleted: rows.length };
    },
    async updateMany(query = {}, update = {}) {
      const sql = await getSql();
      const patch = update?.$set ? update.$set : update;
      const w = where(entity, query, []);
      const params = [...w.params, JSON.stringify(stripSystem(patch))];
      const rows = await sql.query(
        `UPDATE records SET data = data || $${params.length}::jsonb, updated_date = now() WHERE ${w.sql} RETURNING id`,
        params,
      );
      return { updated: rows.length };
    },
    async bulkUpdate(rows = []) {
      const out = [];
      for (const row of rows) {
        if (!row?.id) continue;
        const { id, ...patch } = row;
        out.push(await api.update(id, patch));
      }
      return out;
    },
  };
  return api;
}

const cache = new Map();
const entities = new Proxy(
  {},
  {
    get(_target, name) {
      if (typeof name !== "string") return undefined;
      if (!cache.has(name)) cache.set(name, makeEntity(name));
      return cache.get(name);
    },
  },
);

export const serviceClient = { entities };
