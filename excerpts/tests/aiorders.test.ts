import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from '../src/lib/parse.ts';
import { accuracy, forecastDay, lift, MIN_COMPARED, orderQty, stockedOut, verdict, why, type Compared } from '../src/features/ai-orders/rules.ts';

const T = '2026-12-16'; // Wednesday
const days = (n: number, used: (ago: number) => number, out: (ago: number) => boolean = () => false) =>
  Array.from({ length: n }, (_, i) => ({ day: addDays(T, -(i + 1)), used: used(i + 1), out: out(i + 1) }));

test('forecast: current method is the 28-day average (none under 14 days), AI is same-weekday average × recent trend', () => {
  // Wednesdays sell 30, other days 10
  const h = days(56, (ago) => (ago % 7 === 0 ? 30 : 10));
  const f = forecastDay(h, T);
  assert.equal(f.ai, 30); // flat trend
  assert.equal(f.base, Math.round(((4 * 30 + 24 * 10) / 28) * 1000) / 1000);
  assert.deepEqual(
    forecastDay(
      days(13, () => 5),
      T,
    ),
    { ai: null, base: null },
  );
  // stocked-out Wednesdays are left out of the AI (sales were capped), not of the current method
  const capped = days(
    56,
    (ago) => (ago % 7 === 0 ? (ago <= 14 ? 2 : 30) : 10),
    (ago) => ago % 7 === 0 && ago <= 14,
  );
  assert.equal(forecastDay(capped, T).ai, 30);
  // a rising last two weeks lifts the forecast, at most 1.25×
  assert.equal(
    forecastDay(
      days(56, (ago) => (ago <= 14 ? 100 : 10)),
      T,
    ).ai,
    40.625,
  ); // Wednesday average 32.5 × 1.25
});

test('stock-out: no stock, or the day sold all of it', () => {
  assert.equal(stockedOut(0, 0), true);
  assert.equal(stockedOut(5, 5), true);
  assert.equal(stockedOut(5, 4), false);
});

test('verdict: learning until enough days; passes only 10% better with no more waste or stock-out risk', () => {
  const rows = (ai: number, base: number, actual: number, n = MIN_COMPARED): Compared[] =>
    Array.from({ length: n }, () => ({ ai, base, actual, out: false }));
  assert.equal(verdict(rows(10, 12, 10, MIN_COMPARED - 1)).status, 'learning');
  // stocked-out days and days without an actual are not counted
  assert.equal(
    verdict([
      ...rows(10, 12, 10, MIN_COMPARED - 1),
      { ai: 10, base: 12, actual: 10, out: true },
      { ai: 10, base: 12, actual: null, out: false },
    ]).status,
    'learning',
  );
  assert.equal(verdict(rows(10, 12, 10)).status, 'passed');
  assert.equal(verdict(rows(10.95, 11, 10)).status, 'failed'); // only 5% better
  // smaller error, but short every day where the current method never is: stock-out risk goes up
  assert.equal(verdict(rows(9, 13, 10)).status, 'failed');
  const v = verdict(rows(9, 13, 10));
  assert.deepEqual([v.shortAi, v.shortBase, v.overAi, v.overBase], [MIN_COMPARED, 0, 0, 3 * MIN_COMPARED]);
});


test('reason and order quantity (lead time + 7 days − stock − on order, kg and L rounded up to 0.1)', () => {
  const flat = [5, 5, 5, 5, 5, 5, 5];
  assert.equal(why(10, 10, true, flat).k, 'out');
  assert.deepEqual(why(12, 10, false, flat), { k: 'up', pct: 20, day: 0 });
  assert.deepEqual(why(8, 10, false, flat), { k: 'down', pct: 20, day: 0 });
  assert.equal(why(10.5, 10, false, flat).k, 'steady');
  assert.deepEqual(why(10, 10, false, [4, 4, 4, 4, 10, 4, 4]), { k: 'peak', pct: 106, day: 4 }); // 10 ÷ 4.86
  assert.equal(accuracy(1, 10), 90);
  assert.equal(accuracy(20, 10), 0);
  assert.equal(accuracy(1, 0), null);
  assert.equal(orderQty(10, 1, 30, 20, 'pc'), 30); // 10 × 8 − 30 − 20
  assert.equal(orderQty(0.33, 0, 0, 0, 'kg'), 2.4); // 2.31 → 2.4
  assert.equal(orderQty(1, 1, 100, 0, 'pc'), 0);
});


test('event/holiday multiplier: only with 2 such days and 7 normal days, 0.5–2×', () => {
  const normal = [1, 1, 1, 1, 1, 1, 1];
  assert.equal(lift([1.5], normal), null);
  assert.equal(lift([1.5, 1.5], normal.slice(1)), null);
  assert.equal(lift([1.5, 1.7], normal), 1.6);
  assert.equal(lift([5, 5], normal), 2);
  assert.equal(lift([0, 0.1], normal), 0.5);
});
