import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './db.ts';

/**
 * Safety rules for team.db, the one file that the live and dev apps both open.
 *
 * Dev runs code nobody has approved yet, two minutes after a push, against the same file live uses. So:
 * 1. The schema may only add things (CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS). No DROP, RENAME, DROP COLUMN,
 *    table rebuild or data change in the schema, so the older live code can always keep reading the file.
 *    New columns: ALTER TABLE … ADD COLUMN in addColumn() below, never by rebuilding a table.
 * 2. The first time a new schema version opens the file, a full copy is saved first (VACUUM INTO), last 5 kept.
 */

const KEEP = 5;

/** Statements that would change or remove what is already there. Comments are stripped first. */
export function schemaProblems(sql: string): string[] {
  const clean = sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  for (const raw of clean.split(';')) {
    const s = raw.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    const u = s.toUpperCase();
    const head = u.slice(0, 80);
    if (/^CREATE (UNIQUE )?INDEX IF NOT EXISTS /.test(u) || /^CREATE TABLE IF NOT EXISTS /.test(u) || /^CREATE TRIGGER IF NOT EXISTS /.test(u)) continue;
    if (/^ALTER TABLE \S+ ADD (COLUMN )?/.test(u)) continue;
    out.push(head);
  }
  return out;
}

export function assertAdditive(sql: string): void {
  const bad = schemaProblems(sql);
  if (bad.length) throw new Error(`team.db is shared by live and dev: only additive schema changes are allowed. Refused: ${bad.join(' | ')}`);
}

export const schemaVersion = (sql: string): string => createHash('sha256').update(sql).digest('hex').slice(0, 12);

/** Saves a copy of the file before a schema version it has never seen is applied. Returns the copy's path, or null. */
export function backupBeforeNewSchema(db: Db, file: string, sql: string, now = new Date()): string | null {
  if (file === ':memory:' || !fs.existsSync(file)) return null;
  const hasMeta = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'team_meta'").get();
  if (!hasMeta) return null; // brand new file: nothing to lose
  const key = `schema:${schemaVersion(sql)}`;
  if (db.prepare('SELECT 1 FROM team_meta WHERE key = ?').get(key)) return null;
  const dir = path.join(path.dirname(file), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const dest = path.join(dir, `team-${stamp}-${schemaVersion(sql)}.db`);
  if (!fs.existsSync(dest)) db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  const old = fs.readdirSync(dir).filter((f) => /^team-.*\.db$/.test(f)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - KEEP))) fs.rmSync(path.join(dir, f), { force: true });
  return dest;
}

/** Records that this schema version has been applied (after the backup). */
export function markSchema(db: Db, sql: string): void {
  db.prepare('INSERT OR IGNORE INTO team_meta (key, value) VALUES (?, ?)').run(`schema:${schemaVersion(sql)}`, new Date().toISOString());
}

/** The only allowed way to give an existing team table a new column. */
export function addColumn(db: Db, table: string, column: string, decl: string): boolean {
  if (!/^\w+$/.test(table) || !/^\w+$/.test(column)) throw new Error('bad name');
  const has = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
  if (has) return false;
  const stmt = `ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`;
  assertAdditive(stmt);
  db.exec(stmt);
  return true;
}
