// The payload fields added in Claude Code 2.1.25x–2.1.31x — prompt cache, spend
// limit, PR review state, repo as an object — and the values derived from them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOG_BY_ID, getValue, applyFormat, upgradeSegment, widgetsFor } from '../src/catalog.js';
import {
  bucketWindow, evenBurn5h, runOut, costRate, spendUsd, cacheTimer, cacheHit, cacheCause, prRef
} from '../src/derive.js';
import { fmtTimer, fmtMoney } from '../src/format.js';

const payload = JSON.parse(readFileSync(new URL('../sample-payload.json', import.meta.url)));
const NOW = 1786442400000;
const HOUR = 3600 * 1000;
const show = (id, p = payload) => {
  const value = getValue(CATALOG_BY_ID[id], p, NOW);
  return value ? value.display : null;
};

// ---- formatters ----

test('the timer counts down in minutes, then seconds, then says cold', () => {
  assert.equal(fmtTimer(2160), '36m');
  assert.equal(fmtTimer(3600), '1h00m');
  assert.equal(fmtTimer(42.2), '43s');
  assert.equal(fmtTimer(0), 'cold');
  assert.equal(fmtTimer(-5, { coldLabel: 'kalt' }), 'kalt');
  assert.equal(fmtTimer('soon'), null);
});

test('money keeps round amounts round', () => {
  assert.equal(fmtMoney(50), '$50');
  assert.equal(fmtMoney(19.5), '$19.50');
  assert.equal(fmtMoney('x'), null);
});

// ---- repo ----

test('repo reads the owner/name object Claude Code sends', () => {
  assert.equal(show('repo'), 'example/statusline');
  const nameOnly = { ...CATALOG_BY_ID.repo, format: { type: 'repo', mode: 'name' } };
  assert.equal(getValue(nameOnly, payload, NOW).display, 'statusline');
});

test('repo still takes the plain string older versions sent', () => {
  const old = { ...payload, workspace: { ...payload.workspace, repo: 'statusline' } };
  assert.equal(show('repo', old), 'statusline');
});

test('a repo segment saved with the old text format is upgraded', () => {
  const saved = { ...CATALOG_BY_ID.repo, format: { type: 'text' } };
  assert.equal(getValue(upgradeSegment(saved), payload, NOW).display, 'example/statusline');
});

test('the text format never prints an object', () => {
  assert.equal(applyFormat({ a: 1 }, { type: 'text' }, NOW), null);
});

// ---- pull request ----

test('a PR reads #N, a GitLab merge request !N', () => {
  assert.equal(show('pr'), '#42');
  assert.equal(prRef({ pr: { number: 7, kind: 'mr' } }), '!7');
  assert.equal(prRef({ pr: { url: 'x' } }), null);
});

test('the review state is coloured by how far it is from approved', () => {
  const state = s => getValue(CATALOG_BY_ID.pr_state, { pr: { number: 1, review_state: s } }, NOW).colorValue;
  assert.equal(state('approved'), 0);
  assert.equal(state('changes_requested'), 3);
  assert.equal(show('pr_state'), 'pending');
});

// ---- rate-limit windows ----

test('bucketWindow knows the length of every bucket', () => {
  assert.equal(bucketWindow(payload, 'five_hour', NOW).length, 5 * HOUR);
  assert.equal(bucketWindow(payload, 'seven_day', NOW).length, 7 * 24 * HOUR);
  assert.equal(bucketWindow(payload, 'spend_limit', NOW).length, 30 * 24 * HOUR);
  const daily = { rate_limits: { spend_limit: { used_percentage: 5, resets_at: NOW / 1000 + 3600, period: 'daily' } } };
  assert.equal(bucketWindow(daily, 'spend_limit', NOW).elapsed.toFixed(2), (23 / 24 * 100).toFixed(2));
  assert.equal(bucketWindow(payload, 'five_day', NOW), null);
});

test('a missing used_percentage is not read as zero', () => {
  const p = { rate_limits: { five_hour: { used_percentage: null, resets_at: NOW / 1000 + 60 } } };
  assert.equal(bucketWindow(p, 'five_hour', NOW), null);
});

test('the five-hour pace arrow compares usage with the clock', () => {
  // 1.2% used, 6 minutes of 300 gone: 0.8 points behind the clock.
  assert.equal(evenBurn5h(payload, NOW).toFixed(1), '-0.8');
  assert.equal(show('limit_5h_burn'), '⇣1');
  const ahead = { rate_limits: { five_hour: { used_percentage: 60, resets_at: (NOW + 2.5 * HOUR) / 1000 } } };
  assert.equal(show('limit_5h_burn', ahead), '⇡10');
});

test('run-out projects the first limit to fill before its reset', () => {
  // Five hours, half gone, 80% used: 100% after another 37.5 minutes.
  const p = { rate_limits: {
    five_hour: { used_percentage: 80, resets_at: (NOW + 2.5 * HOUR) / 1000 },
    seven_day: { used_percentage: 20, resets_at: (NOW + 3.5 * 24 * HOUR) / 1000 }
  } };
  const out = runOut(p, NOW);
  assert.equal(out.value, '5h 37m');
  assert.equal(Math.round(out.meter), 38);
  assert.equal(getValue(CATALOG_BY_ID.run_out, p, NOW).display, '5h 37m');
});

test('run-out stays quiet when every limit outlasts its window', () => {
  assert.equal(runOut(payload, NOW), null);
  assert.equal(show('run_out'), null);
});

test('run-out waits ten minutes into a window before projecting', () => {
  const early = { rate_limits: { five_hour: { used_percentage: 30, resets_at: (NOW + 4.9 * HOUR) / 1000 } } };
  assert.equal(runOut(early, NOW), null);
});

// ---- cost and spend ----

test('cost per hour averages over the wall-clock session', () => {
  assert.equal(costRate(payload).toFixed(2), '4.91');
  assert.equal(show('cost_rate'), '$4.91/h');
  assert.equal(costRate({ cost: { total_cost_usd: 1, total_duration_ms: 30000 } }), null);
});

test('the spend limit shows the share, the dollars and the reset', () => {
  assert.equal(show('spend'), '38%');
  assert.equal(show('spend_usd'), '$19/$50');
  assert.match(show('spend_reset'), /^\d+d\d+h$/);
  assert.equal(getValue(CATALOG_BY_ID.spend_usd, payload, NOW).colorValue, 38);
  assert.equal(spendUsd({ rate_limits: { spend_limit: { used_percentage: 10 } } }), null);
});

// ---- prompt cache ----

test('the cache timer counts down while warm and reads cold after', () => {
  assert.equal(show('cache_timer'), '36m');
  assert.equal(getValue(CATALOG_BY_ID.cache_timer, payload, NOW).colorValue, 60);
  const cold = { prompt_cache: { ...payload.prompt_cache, warm: false } };
  assert.equal(show('cache_timer', cold), 'cold');
  assert.equal(getValue(CATALOG_BY_ID.cache_timer, cold, NOW).colorValue, 0);
});

test('a 5-minute cache is measured against its own TTL', () => {
  const short = { prompt_cache: { ...payload.prompt_cache, ttl: '5m', expires_at: NOW / 1000 + 150 } };
  assert.equal(show('cache_timer', short), '2m');
  assert.equal(cacheTimer(short, NOW).meter, 50);
});

test('without observed caching there is no cache to go cold', () => {
  const off = { prompt_cache: { ...payload.prompt_cache, caching_observed: false, warm: false } };
  assert.equal(cacheTimer(off, NOW), null);
  assert.equal(show('cache_timer', {}), null);
});

test('the hit ratio waits for a second request', () => {
  assert.equal(show('cache_hit'), '94%');
  assert.equal(cacheHit({ prompt_cache: { hit_ratio: 0, requests: 1 } }), null);
});

test('misses and their cause appear only when there are some', () => {
  assert.equal(show('cache_misses'), '1');
  assert.equal(show('cache_cause'), 'tools changed');
  const clean = { prompt_cache: { ...payload.prompt_cache, misses: 0, last_miss_cause: null } };
  assert.equal(show('cache_misses', clean), null);
  assert.equal(cacheCause(clean), null);
});

// ---- which segments can be drawn ----

test('meters offer bar and gauge, windows also the pace bar', () => {
  assert.deepEqual(widgetsFor(CATALOG_BY_ID.model), ['text']);
  assert.deepEqual(widgetsFor(CATALOG_BY_ID.ctx_used), ['text', 'bar', 'gauge']);
  assert.deepEqual(widgetsFor(CATALOG_BY_ID.limit_5h), ['text', 'bar', 'gauge', 'pace']);
  assert.deepEqual(widgetsFor(CATALOG_BY_ID.spend), ['text', 'bar', 'gauge', 'pace']);
});

test('no new segment throws on an empty or hostile payload', () => {
  const hostile = {
    rate_limits: { spend_limit: 'x', five_hour: [] },
    prompt_cache: { last_miss_cause: { causes: 'nope' }, expires_at: 'soon', caching_observed: true, warm: true },
    pr: 5,
    workspace: { repo: 42 }
  };
  for (const id of ['repo', 'pr', 'pr_state', 'spend', 'spend_usd', 'spend_reset', 'cache_timer',
    'cache_hit', 'cache_misses', 'cache_cause', 'cost_rate', 'limit_5h_burn', 'run_out']) {
    assert.doesNotThrow(() => getValue(CATALOG_BY_ID[id], hostile, NOW), id);
    assert.doesNotThrow(() => getValue(CATALOG_BY_ID[id], {}, NOW), id);
  }
});
