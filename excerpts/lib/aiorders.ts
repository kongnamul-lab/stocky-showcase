/**
 * AI order suggestions, step 1: forecast daily use two ways (AI and the current method), mask days that ran out,
 * and decide per item whether the AI may be shown at all.
 *
 * For six months the AI forecasts silently next to the current method and is scored against what was actually used.
 * Only items where it is clearly better, without more waste or more stock-outs, are unlocked. Pure functions, no database.
 */
/** Minimum learning period (days). Passing it does not switch anything on: each item must also pass verdict() below. */
export const READY_DAYS = 180;
/** Window used for the verdict (days); with fewer compared days than MIN_COMPARED the item is still learning (8 per weekday). */
export const SCORE_DAYS = 90;
export const MIN_COMPARED = 56;
/** The AI error must be at least 10% smaller than the current method's. */
export const ERROR_GAIN = 0.9;
/** History used for a forecast (days): 8 of each weekday. The current method is the last-28-day average (same as the stock screen). */
export const HISTORY_DAYS = 56;
/** How long comparison rows are kept (days): 90 for the verdict, a year for a same-period-last-year check later. Sales are never deleted. */
export const KEEP_DAYS = 400;
const BASE_DAYS = 28;
const BASE_MIN_DAYS = 14;

/** One day with uploaded sales: the amount used, and out when the item ran out (sales understate demand, so the AI skips it). */
export type UseDay = { day: string; used: number; out?: boolean };

const dayNo = (d: string) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Expected use on the target day. base = current method (last-28-day average, none under 14 days).
 * ai = same-weekday average × the last two weeks' trend against each weekday's norm (0.8–1.25×), stock-out days left out,
 * none with fewer than 3 of that weekday. history holds only days with uploaded sales within HISTORY_DAYS before target.
 */
export function forecastDay(history: UseDay[], target: string): { ai: number | null; base: number | null } {
  const t = dayNo(target);
  const ago = (d: UseDay) => t - dayNo(d.day);
  const past = history.filter((d) => ago(d) >= 1 && ago(d) <= HISTORY_DAYS);
  const recent = past.filter((d) => ago(d) <= BASE_DAYS);
  const base = recent.length >= BASE_MIN_DAYS ? r3(mean(recent.map((d) => d.used))) : null;
  const clean = past.filter((d) => !d.out);
  const same = clean.filter((d) => ago(d) % 7 === 0);
  if (same.length < 3) return { ai: null, base };
  // trend: the last two weeks against each day's own weekday average, so a missing busy day does not read as a drop
  const wd = (w: number) => mean(clean.filter((d) => ago(d) % 7 === w).map((d) => d.used));
  const ratios = clean.filter((d) => ago(d) <= 14 && wd(ago(d) % 7) > 0).map((d) => d.used / wd(ago(d) % 7));
  const trend = ratios.length ? Math.min(1.25, Math.max(0.8, mean(ratios))) : 1;
  return { ai: r3(mean(same.map((d) => d.used)) * trend), base };
}

/** Stock-out: no stock when the forecast was made, or the day used all of it, so sales may understate demand. */
export const stockedOut = (stockStart: number, actual: number) => stockStart <= 0 || actual >= stockStart;

export type Compared = { ai: number | null; base: number | null; actual: number | null; out: boolean };
export type Verdict = {
  status: 'learning' | 'passed' | 'failed';
  /** Compared days (an actual, no stock-out, both forecasts present) */
  n: number;
  /** Mean daily error */
  errAi: number;
  errBase: number;
  /** Total over-forecast (waste risk) */
  overAi: number;
  overBase: number;
  /** Days under-forecast (stock-out risk) */
  shortAi: number;
  shortBase: number;
  /** Mean actual use on compared days (accuracy = 1 − error ÷ this) */
  meanActual: number;
};

/**
 * Verdict for one item and store over the last SCORE_DAYS. Passed = error at least 10% smaller, and neither
 * over-forecast (waste) nor short days (stock-outs) worse than the current method. One bad number keeps it locked:
 * a wrong suggestion costs the owner real money.
 */
export function verdict(rows: Compared[]): Verdict {
  const use = rows.filter((r) => r.actual !== null && !r.out && r.ai !== null && r.base !== null) as {
    ai: number;
    base: number;
    actual: number;
  }[];
  const err = (k: 'ai' | 'base') => mean(use.map((r) => Math.abs(r[k] - r.actual)));
  const over = (k: 'ai' | 'base') => use.reduce((a, r) => a + Math.max(r[k] - r.actual, 0), 0);
  const short = (k: 'ai' | 'base') => use.filter((r) => r[k] < r.actual).length;
  const v = {
    n: use.length,
    errAi: r3(err('ai')),
    errBase: r3(err('base')),
    overAi: r3(over('ai')),
    overBase: r3(over('base')),
    shortAi: short('ai'),
    shortBase: short('base'),
    meanActual: r3(mean(use.map((r) => r.actual))),
  };
  if (v.n < MIN_COMPARED) return { status: 'learning', ...v };
  const pass = v.errAi <= v.errBase * ERROR_GAIN && v.overAi <= v.overBase && v.shortAi <= v.shortBase;
  return { status: pass ? 'passed' : 'failed', ...v };
}

/**
 * The reason shown next to a suggestion, with its number. In order: recent stock-out correction → one day more than 25%
 * above the week (day = days from today) → trend more than 10% above/below the current method → steady. week = next 7 days.
 */
export type Why = { k: 'out' | 'peak' | 'up' | 'down' | 'steady'; pct: number; day: number };
export function why(ai: number, base: number, wasOut: boolean, week: number[]): Why {
  if (wasOut) return { k: 'out', pct: 0, day: 0 };
  const avg = mean(week);
  const top = week.indexOf(Math.max(...week));
  if (avg > 0 && week[top] >= avg * 1.25) return { k: 'peak', pct: Math.round((week[top] / avg - 1) * 100), day: top };
  const pct = base > 0 ? Math.round((ai / base - 1) * 100) : 0;
  if (pct > 10) return { k: 'up', pct, day: 0 };
  if (pct < -10) return { k: 'down', pct: -pct, day: 0 };
  return { k: 'steady', pct: 0, day: 0 };
}

/** Accuracy (%): 1 − mean daily error ÷ mean daily use, floored at 0. null without use. */
export const accuracy = (err: number, meanActual: number) =>
  meanActual > 0 ? Math.max(0, Math.round((1 - err / meanActual) * 100)) : null;

/** Order quantity: daily use × (lead time + 7 days) − stock − on order. Rounded up to 0.1 for kg and L, to 1 otherwise. */
export function orderQty(daily: number, leadDays: number, stock: number, onOrder: number, unit: string): number {
  const fine = unit === 'kg' || unit === 'l' ? 10 : 1;
  return Math.max(0, Math.ceil((daily * (leadDays + 7) - stock - onOrder) * fine - 1e-9) / fine);
}

/** Event/holiday days needed before their effect is learned, and normal days needed */
export const LIFT_MIN = 2;
const LIFT_NORMAL_MIN = 7;
/**
 * Event/holiday multiplier: mean(actual ÷ current-method forecast on such days) ÷ the same ratio on normal days, 0.5–2×.
 * The current method (28-day average) is never multiplied, so it serves as the yardstick. null with too few samples.
 */
export function lift(special: number[], normal: number[]): number | null {
  if (special.length < LIFT_MIN || normal.length < LIFT_NORMAL_MIN || mean(normal) <= 0) return null;
  return r3(Math.min(2, Math.max(0.5, mean(special) / mean(normal))));
}
