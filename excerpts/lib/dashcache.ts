/**
 * Remembers finished dashboard numbers so opening the dashboard again (or Home, or another tab) is instant.
 *
 * The key is the tenant, the filters and the day. An entry is only used while nothing in the database has
 * changed since it was made: the database's newest write-transaction id moves with every write (from any server
 * instance), so any upload, stock change, order or price edit makes every entry stale. Reads do not move it.
 * Entries also expire after 10 minutes and the oldest go first past 300.
 */
import type { Db } from './db.ts';
import { dashboard, type Dashboard } from './dashboard.ts';

type Opts = Parameters<typeof dashboard>[2];
type Entry = { at: number; ver: number; d: Dashboard };

const MAX = 300;
const TTL = 10 * 60_000;
const g = globalThis as { __stockyDashCache?: Map<string, Entry> };
const cache = (g.__stockyDashCache ??= new Map());

// The newest transaction id any write has used. Reading does not move it; any write anywhere in the database does.
const version = async (db: Db) => Number((await db.prepare('SELECT CAST(CAST(pg_snapshot_xmax(pg_current_snapshot()) AS TEXT) AS BIGINT) AS n').get() as { n: number }).n);

export async function cachedDashboard(db: Db, tenantId: number, o: Opts, now = Date.now()): Promise<Dashboard> {
  const key = JSON.stringify([tenantId, o.days ?? null, o.from ?? null, o.to ?? null, o.locationId ?? null, o.category ?? null, o.asOf, o.scope ?? null, o.country ?? '', !!o.lite]);
  const ver = await version(db);
  const hit = cache.get(key);
  if (hit && hit.ver === ver && now - hit.at < TTL) {
    cache.delete(key); cache.set(key, hit);          // most recently used goes to the end
    return hit.d;
  }
  const d = await dashboard(db, tenantId, o);
  cache.set(key, { at: now, ver: await version(db), d });
  while (cache.size > MAX) cache.delete(cache.keys().next().value as string);
  return d;
}

export function clearDashCache(): void { cache.clear(); }
