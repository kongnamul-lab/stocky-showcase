import { createHash } from 'node:crypto';
import type { Db } from '../../src/lib/db.ts';
import { columnNames } from '../../src/lib/pg/meta.ts';

/**
 * Safety rules for team.db, the one file that the live and dev apps both open.
 *
 * Dev runs code nobody has approved yet, two minutes after a push, against the same file live uses. So:
 * 1. The schema may only add things (CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS). No DROP, RENAME, DROP COLUMN,
 *    table rebuild or data change in the schema, so the older live code can always keep reading the file.
 *    New columns: ALTER TABLE … ADD COLUMN in addColumn() below, never by rebuilding a table.
 * 2. (SQLite only, gone with the move to Postgres) a full copy of the file before a new schema version. Use the
 *    database provider's backups before a risky change.
 */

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

/**
 * With SQLite this saved a copy of team.db before a schema version it had never seen was applied.
 * The Team data now lives in the Postgres schema "team": there is no file to copy, and the copy before a risky
 * change is the database provider's backup (point-in-time restore). Kept so callers and the version record stay as they were.
 */
export async function backupBeforeNewSchema(_db: Db, _file: string, _sql: string, _now = new Date()): Promise<string | null> {
  return null;
}

/** Records that this schema version has been applied (after the backup). */
export async function markSchema(db: Db, sql: string): Promise<void> {
  await db.prepare('INSERT INTO team_meta (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING').run(`schema:${schemaVersion(sql)}`, new Date().toISOString());
}

/** The only allowed way to give an existing team table a new column. */
export async function addColumn(db: Db, table: string, column: string, decl: string): Promise<boolean> {
  if (!/^\w+$/.test(table) || !/^\w+$/.test(column)) throw new Error('bad name');
  const has = (await columnNames(db, table)).includes(column);
  if (has) return false;
  const stmt = `ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`;
  assertAdditive(stmt);
  await db.exec(stmt);
  return true;
}
