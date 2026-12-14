import db from '../db/index.js';

export async function generateCode(prefix, table, column) {
  const year = new Date().getFullYear();
  const base = `${prefix}-${year}-`;
  const row = await db.get(
    `SELECT COUNT(*) AS cnt FROM ${table} WHERE ${column} LIKE ?`,
    [`${base}%`]
  );
  const next = Number(row?.cnt || 0) + 1;
  let candidate = `${base}${String(next).padStart(4, '0')}`;
  // Ensure uniqueness even if rows were deleted
  let attempt = next;
  while (await db.get(`SELECT id FROM ${table} WHERE ${column} = ?`, [candidate])) {
    attempt += 1;
    candidate = `${base}${String(attempt).padStart(4, '0')}`;
  }
  return candidate;
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function nowISO() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}
