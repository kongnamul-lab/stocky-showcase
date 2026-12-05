import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../src/lib/db.ts';
import { signUp } from '../src/lib/accounts.ts';
import { cachedDashboard, clearDashCache } from '../src/lib/dashcache.ts';

test('the same dashboard comes back from memory until something is written', () => {
  clearDashCache();
  const db = openDb(':memory:');
  const { tenantId } = signUp(db, { name: 'A', email: 'a@x.com', password: 'password1', brandName: 'Cafe' });
  const o = { days: 30, asOf: '2026-12-05' };
  const a = cachedDashboard(db, tenantId, o);
  assert.equal(cachedDashboard(db, tenantId, o), a);                       // same object: no recompute
  assert.notEqual(cachedDashboard(db, tenantId, { ...o, days: 7 }), a);   // other filters, other entry
  db.prepare("UPDATE tenants SET memo = 'x' WHERE id = ?").run(tenantId);
  assert.notEqual(cachedDashboard(db, tenantId, o), a);                    // any write makes it stale
  const b = cachedDashboard(db, tenantId, o);
  assert.notEqual(cachedDashboard(db, tenantId, o, Date.now() + 11 * 60_000), b); // and 10 minutes
});
