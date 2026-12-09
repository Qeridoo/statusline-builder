// Metrics that are not present in the payload and have to be computed from it.
// All of them return null when the fields they need are absent.
//
// A derived value is a number or a string, or { value, meter } when what is
// shown and what drives the colour differ — a countdown that is coloured by
// the share of its window that is left, say.

import { parseResetsAt, fmtDuration, fmtMoney } from './format.js';

export const WINDOW_MS = 7 * 24 * 3600 * 1000;

export function weeklyWindow(payload, now) {
  const bucket = payload && payload.rate_limits && payload.rate_limits.seven_day;
  if (!bucket) return null;
  const resetsAt = parseResetsAt(bucket.resets_at);
  const used = Number(bucket.used_percentage);
  if (resetsAt === null || !Number.isFinite(used)) return null;
  const start = resetsAt - WINDOW_MS;
  const elapsedFraction = Math.min(1, Math.max(0, (now - start) / WINDOW_MS));
  // Floor at one hour so pace never divides by zero right before the reset.
  const daysLeft = Math.max((resetsAt - now) / 86400000, 1 / 24);
  return { used, resetsAt, elapsedFraction, daysLeft };
}

// Signed percentage points away from a perfectly even burn.
// Negative means under the line, positive means ahead of it.
export function evenBurn(payload, now) {
  const w = weeklyWindow(payload, now);
  return w ? w.used - w.elapsedFraction * 100 : null;
}

// Percent of the weekly allowance that can be spent per day from now on.
export function pace(payload, now) {
  const w = weeklyWindow(payload, now);
  return w ? (100 - w.used) / w.daysLeft : null;
}

// Percent of today's slice still available. Capped at a full slice, but allowed
// to go negative: below zero means today is eating into tomorrow.
//
// This is stateless and therefore an approximation. It assumes usage before
// today tracked the even-burn line, because the payload carries no history.
export function todayLeft(payload, now) {
  const w = weeklyWindow(payload, now);
  if (!w) return null;
  const slice = 100 / 7;
  const dayIndex = Math.floor(w.elapsedFraction * 7);
  const usedToday = w.used - dayIndex * slice;
  return Math.min(100, ((slice - usedToday) / slice) * 100);
}

// The worst of the three meters, so a single emoji can stand in for all of them.
export function worstMeter(payload) {
  const candidates = [
    payload && payload.context_window && payload.context_window.used_percentage,
    payload && payload.rate_limits && payload.rate_limits.five_hour && payload.rate_limits.five_hour.used_percentage,
    payload && payload.rate_limits && payload.rate_limits.seven_day && payload.rate_limits.seven_day.used_percentage
  ].map(Number).filter(Number.isFinite);
  return candidates.length ? Math.max(...candidates) : null;
}

export function mood(payload) {
  return worstMeter(payload);
}

// ---- any rate-limit bucket ----
//
// The weekly helpers above predate the five-hour and spend buckets. The ones
// below work on all three: five_hour, seven_day and the gateway spend_limit,
// whose window length follows its period.

const HOUR_MS = 3600 * 1000;

export const WINDOW_LENGTHS = { five_hour: 5 * HOUR_MS, seven_day: WINDOW_MS };
const SPEND_PERIODS = { daily: 24 * HOUR_MS, weekly: WINDOW_MS, monthly: 30 * 24 * HOUR_MS };

// A value that is really there. Number(null) is 0, which would turn a missing
// field into a confident zero.
const present = v => (v === null || v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));

export function bucketWindow(payload, name, now) {
  const limits = payload && payload.rate_limits;
  const bucket = limits && typeof limits === 'object' ? limits[name] : null;
  if (!bucket || typeof bucket !== 'object') return null;
  const resetsAt = parseResetsAt(bucket.resets_at);
  const used = present(bucket.used_percentage);
  if (resetsAt === null || used === null) return null;
  const length = name === 'spend_limit'
    ? (SPEND_PERIODS[bucket.period] || SPEND_PERIODS.monthly)
    : WINDOW_LENGTHS[name];
  if (!length) return null;
  const elapsedMs = Math.min(length, Math.max(0, length - (resetsAt - now)));
  return { used, resetsAt, length, elapsedMs, elapsed: (elapsedMs / length) * 100 };
}

// Percentage points ahead of (positive) or behind (negative) the clock in the
// five-hour window — the same idea as evenBurn, for the shorter bucket.
export function evenBurn5h(payload, now) {
  const w = bucketWindow(payload, 'five_hour', now);
  return w ? w.used - w.elapsed : null;
}

// Ten minutes into a window the average rate still says little.
const RUN_OUT_MIN_ELAPSED_MS = 10 * 60 * 1000;
export const RUN_OUT_LABELS = { five_hour: '5h', seven_day: '7d', spend_limit: '$' };

// The bucket that hits 100% first at the average rate since its window opened,
// if that happens before it resets. Stateless, so the rate is the window's
// average, not the last few minutes'. The meter is the minutes left, which is
// what the colour thresholds look at.
export function runOut(payload, now) {
  let best = null;
  for (const name of ['five_hour', 'seven_day', 'spend_limit']) {
    const w = bucketWindow(payload, name, now);
    if (!w || w.used <= 0 || w.used >= 100 || w.elapsedMs < RUN_OUT_MIN_ELAPSED_MS) continue;
    const at = now + (100 - w.used) * (w.elapsedMs / w.used);
    if (at >= w.resetsAt) continue;
    if (!best || at < best.at) best = { name, at };
  }
  if (!best) return null;
  return { value: RUN_OUT_LABELS[best.name] + ' ' + fmtDuration(best.at - now), meter: (best.at - now) / 60000 };
}

// Dollars per wall-clock hour. Under a minute the rate is mostly noise.
export function costRate(payload) {
  const cost = payload && payload.cost;
  const usd = present(cost && cost.total_cost_usd);
  const ms = present(cost && cost.total_duration_ms);
  if (usd === null || ms === null || ms < 60000) return null;
  return usd / (ms / HOUR_MS);
}

export function spendUsd(payload) {
  const s = payload && payload.rate_limits && payload.rate_limits.spend_limit;
  if (!s || typeof s !== 'object') return null;
  const used = present(s.used_usd);
  if (used === null) return null;
  const limit = present(s.limit_usd);
  return {
    value: fmtMoney(used) + (limit === null ? '' : '/' + fmtMoney(limit)),
    meter: present(s.used_percentage)
  };
}

// ---- prompt cache ----

// Seconds until the cached prefix goes cold, zero once it has. The meter is
// the share of the TTL that is left, so a 5m and a 1h cache colour alike.
export function cacheTimer(payload, now) {
  const pc = payload && payload.prompt_cache;
  // Without observed caching there is nothing to go cold — the provider simply
  // does not report cache tokens.
  if (!pc || typeof pc !== 'object' || pc.caching_observed !== true) return null;
  const ttl = pc.ttl === '1h' ? 3600 : 300;
  const expires = parseResetsAt(pc.expires_at);
  const left = pc.warm === true && expires !== null ? Math.max(0, (expires - now) / 1000) : 0;
  return { value: left, meter: Math.min(100, (left / ttl) * 100) };
}

export function cacheHit(payload) {
  const pc = payload && payload.prompt_cache;
  if (!pc || typeof pc !== 'object') return null;
  const ratio = present(pc.hit_ratio);
  // The first request only writes the cache, so its 0% says nothing yet.
  if (ratio === null || !(Number(pc.requests) > 1)) return null;
  return ratio * 100;
}

// "tools_changed" reads better as "tools changed".
export function cacheCause(payload) {
  const cause = payload && payload.prompt_cache && payload.prompt_cache.last_miss_cause;
  const first = cause && Array.isArray(cause.causes) ? cause.causes[0] : null;
  return typeof first === 'string' && first ? first.replace(/_/g, ' ') : null;
}

// ---- pull request ----

// GitLab merge requests are conventionally written !N, GitHub PRs #N.
export function prRef(payload) {
  const pr = payload && payload.pr;
  if (!pr || typeof pr !== 'object') return null;
  const n = present(pr.number);
  if (n === null) return null;
  return (pr.kind === 'mr' ? '!' : '#') + n;
}
