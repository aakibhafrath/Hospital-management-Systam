import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';

let clientType = env.dbClient;
let sqliteDb = null;
let mysqlPool = null;
let pgPool = null;

function convertPlaceholdersToPg(sql) {
  let idx = 0;
  let inSingleQuote = false;
  let result = '';
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingleQuote = !inSingleQuote;
      result += ch;
    } else if (ch === '?' && !inSingleQuote) {
      idx += 1;
      result += `$${idx}`;
    } else {
      result += ch;
    }
  }
  return result;
}

export async function initDb() {
  if (sqliteDb || mysqlPool || pgPool) return;

  if (clientType === 'mysql' || clientType === 'mysql2') {
    clientType = 'mysql2';
    const mysql = await import('mysql2/promise');
    mysqlPool = mysql.createPool({
      host: env.dbHost,
      port: env.dbPort,
      database: env.dbName,
      user: env.dbUser,
      password: env.dbPassword,
      waitForConnections: true,
      connectionLimit: 10,
      namedPlaceholders: false,
    });
    return;
  }

  if (clientType === 'pg' || clientType === 'postgres' || clientType === 'postgresql') {
    clientType = 'pg';
    const pg = await import('pg');
    const { Pool } = pg.default || pg;
    pgPool = new Pool({
      host: env.dbHost,
      port: env.dbPort,
      database: env.dbName,
      user: env.dbUser,
      password: env.dbPassword,
      max: 10,
    });
    return;
  }

  clientType = 'sqlite';
  const dir = path.dirname(env.dbSqlitePath);
  fs.mkdirSync(dir, { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  sqliteDb = new DatabaseSync(env.dbSqlitePath);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
}

export function getDbClientType() {
  return clientType;
}

export async function all(sql, params = []) {
  await initDb();
  if (clientType === 'sqlite') {
    return sqliteDb.prepare(sql).all(...params);
  }
  if (clientType === 'mysql2') {
    const [rows] = await mysqlPool.execute(sql, params);
    return rows;
  }
  const pgSql = convertPlaceholdersToPg(sql);
  const res = await pgPool.query(pgSql, params);
  return res.rows;
}

export async function get(sql, params = []) {
  await initDb();
  if (clientType === 'sqlite') {
    return sqliteDb.prepare(sql).get(...params) || null;
  }
  if (clientType === 'mysql2') {
    const [rows] = await mysqlPool.execute(sql, params);
    return rows[0] || null;
  }
  const pgSql = convertPlaceholdersToPg(sql);
  const res = await pgPool.query(pgSql, params);
  return res.rows[0] || null;
}

export async function run(sql, params = []) {
  await initDb();
  if (clientType === 'sqlite') {
    const info = sqliteDb.prepare(sql).run(...params);
    return {
      lastInsertRowid: Number(info.lastInsertRowid || 0),
      changes: Number(info.changes || 0),
    };
  }
  if (clientType === 'mysql2') {
    const [result] = await mysqlPool.execute(sql, params);
    return {
      lastInsertRowid: Number(result.insertId || 0),
      changes: Number(result.affectedRows || 0),
    };
  }
  let pgSql = convertPlaceholdersToPg(sql);
  const isInsert = /^\s*insert\s+/i.test(pgSql) && !/\breturning\b/i.test(pgSql);
  if (isInsert) {
    pgSql = `${pgSql.replace(/;\s*$/, '')} RETURNING id`;
  }
  const res = await pgPool.query(pgSql, params);
  return {
    lastInsertRowid: res.rows?.[0]?.id ? Number(res.rows[0].id) : 0,
    changes: Number(res.rowCount || 0),
  };
}

export async function exec(sql) {
  await initDb();
  if (clientType === 'sqlite') {
    sqliteDb.exec(sql);
    return;
  }
  if (clientType === 'mysql2') {
    const statements = sql
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await mysqlPool.query(stmt);
    }
    return;
  }
  await pgPool.query(sql);
}

export async function transaction(fn) {
  await initDb();
  if (clientType === 'sqlite') {
    sqliteDb.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn({ all, get, run });
      sqliteDb.exec('COMMIT');
      return result;
    } catch (err) {
      sqliteDb.exec('ROLLBACK');
      throw err;
    }
  }
  if (clientType === 'mysql2') {
    const conn = await mysqlPool.getConnection();
    await conn.beginTransaction();
    try {
      const txDb = {
        all: async (s, p = []) => (await conn.execute(s, p))[0],
        get: async (s, p = []) => (await conn.execute(s, p))[0][0] || null,
        run: async (s, p = []) => {
          const [r] = await conn.execute(s, p);
          return { lastInsertRowid: Number(r.insertId || 0), changes: Number(r.affectedRows || 0) };
        },
      };
      const result = await fn(txDb);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }
  const client = await pgPool.connect();
  await client.query('BEGIN');
  try {
    const txDb = {
      all: async (s, p = []) => (await client.query(convertPlaceholdersToPg(s), p)).rows,
      get: async (s, p = []) => (await client.query(convertPlaceholdersToPg(s), p)).rows[0] || null,
      run: async (s, p = []) => {
        let pgSql = convertPlaceholdersToPg(s);
        if (/^\s*insert\s+/i.test(pgSql) && !/\breturning\b/i.test(pgSql)) {
          pgSql = `${pgSql.replace(/;\s*$/, '')} RETURNING id`;
        }
        const res = await client.query(pgSql, p);
        return {
          lastInsertRowid: res.rows?.[0]?.id ? Number(res.rows[0].id) : 0,
          changes: Number(res.rowCount || 0),
        };
      },
    };
    const result = await fn(txDb);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function closeDb() {
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
  if (mysqlPool) {
    await mysqlPool.end();
    mysqlPool = null;
  }
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
}

export default { initDb, getDbClientType, all, get, run, exec, transaction, closeDb };
