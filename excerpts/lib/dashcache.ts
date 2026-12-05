/**
 * Remembers finished dashboard numbers so opening the dashboard again (or Home, or another tab) is instant.
 *
 * The key is the tenant, the filters and the day. An entry is only used while nothing in the database has
 * changed since it was made: SQLite's total_changes() counts every row this connection has written, and the
 * app writes through this one connection, so any upload, stock change, order or price edit makes every entry stale.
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

const version = (db: Db) => Number((db.prepare('SELECT total_changes() AS n').get() as { n: number }).n);

export function cachedDashboard(db: Db, tenantId: number, o: Opts, now = Date.now()): Dashboard {
  const key = JSON.stringify([tenantId, o.days ?? null, o.from ?? null, o.to ?? null, o.locationId ?? null, o.category ?? null, o.asOf, o.scope ?? null, o.country ?? '', !!o.lite]);
  const ver = version(db);
  const hit = cache.get(key);
  if (hit && hit.ver === ver && now - hit.at < TTL) {
    cache.delete(key); cache.set(key, hit);          // most recently used goes to the end
    return hit.d;
  }
  const d = dashboard(db, tenantId, o);
  cache.set(key, { at: now, ver: version(db), d });
  while (cache.size > MAX) cache.delete(cache.keys().next().value as string);
  return d;
}

export function clearDashCache(): void { cache.clear(); }
