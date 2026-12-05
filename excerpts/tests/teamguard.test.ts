import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TEAM_SCHEMA } from '../src/lib/teamschema.ts';
import { openTeamDb } from '../src/lib/teamdb.ts';
import { addColumn, assertAdditive, backupBeforeNewSchema, markSchema, schemaProblems } from '../src/lib/teamguard.ts';

test('the shared team schema only adds things (live and dev open the same file)', () => {
  assert.deepEqual(schemaProblems(TEAM_SCHEMA), []);
});

test('team code outside the schema does not drop, rename or rebuild tables', () => {
  const dir = path.join(process.cwd(), 'src', 'lib');
  const files = fs.readdirSync(dir).filter((f) => /^team.*\.ts$/.test(f) || f === 'patchimport.ts').filter((f) => f !== 'teamguard.ts');
  // one-time cleanup of a dev-only table from the first patch-note importer, before live ever had the Team area
  const allowed = ['DROP TABLE team_patch_imports'];
  for (const f of files) {
    let src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const a of allowed) src = src.split(a).join('');
    assert.doesNotMatch(src, /\bDROP\s+(TABLE|INDEX|COLUMN|TRIGGER)\b|\bRENAME\s+(TO|COLUMN)\b/i, f);
  }
});

test('refuses statements that remove or rewrite', () => {
  for (const s of ['DROP TABLE team_posts', 'ALTER TABLE team_posts RENAME TO x', 'ALTER TABLE team_posts DROP COLUMN body', 'CREATE TABLE team_x (id INTEGER)', 'DELETE FROM team_posts', 'UPDATE team_people SET is_master = 1']) {
    assert.throws(() => assertAdditive(s), /only additive/, s);
  }
  assert.doesNotThrow(() => assertAdditive('CREATE TABLE IF NOT EXISTS t (a INTEGER); -- note\nCREATE INDEX IF NOT EXISTS i ON t(a); ALTER TABLE t ADD COLUMN b TEXT'));
});

test('a new schema version saves a copy first, once, and keeps the last five', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamguard-'));
  const file = path.join(dir, 'team.db');
  const db = openTeamDb(file); // new file: no copy
  assert.equal(fs.existsSync(path.join(dir, 'backups')), false);
  db.prepare("INSERT INTO team_posts (title) VALUES ('kept')").run();
  for (let i = 0; i < 7; i++) {
    const sql = `${TEAM_SCHEMA}\nCREATE TABLE IF NOT EXISTS team_extra_${i} (id INTEGER);`;
    const copy = backupBeforeNewSchema(db, file, sql, new Date(Date.UTC(2026, 11, 5, 10, i)));
    assert.ok(copy && fs.existsSync(copy));
    db.exec(sql); markSchema(db, sql);
    assert.equal(backupBeforeNewSchema(db, file, sql), null, 'same version again: no copy');
  }
  const left = fs.readdirSync(path.join(dir, 'backups'));
  assert.equal(left.length, 5);
  assert.equal(backupBeforeNewSchema(db, file, TEAM_SCHEMA), null, 'an older version already seen (live) makes no copy');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('addColumn adds once and only adds', () => {
  const db = openTeamDb(':memory:');
  assert.equal(addColumn(db, 'team_posts', 'pinned_note', "TEXT NOT NULL DEFAULT ''"), true);
  assert.equal(addColumn(db, 'team_posts', 'pinned_note', "TEXT NOT NULL DEFAULT ''"), false);
  assert.throws(() => addColumn(db, 'team_posts; DROP TABLE x', 'a', 'TEXT'));
});
