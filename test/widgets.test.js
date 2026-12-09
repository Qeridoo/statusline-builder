// Bars, gauges and pace bars: what they draw, and that the generated script
// draws exactly the same.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CATALOG, CATALOG_BY_ID, widgetsFor } from '../src/catalog.js';
import { renderAnsi, renderHtml, buildLines, BAR_STYLES } from '../src/render.js';
import { generateScript } from '../src/generate.js';

const payloadText = readFileSync(new URL('../sample-payload.json', import.meta.url), 'utf8');
const payload = JSON.parse(payloadText);
const NOW = 1786442400000;
const ESC = String.fromCharCode(27);
const strip = s => s.replace(/\u001b\[[0-9;]*m/g, '');

const drawn = (id, extra, p = payload) => {
  const segment = { ...CATALOG_BY_ID[id], showEmoji: false, ...extra };
  const config = { segments: [segment], lineCount: 1 };
  return strip(renderAnsi(config, p, NOW));
};

test('a bar draws the share in cells before the value', () => {
  // 10.4% of eight cells rounds to one.
  assert.equal(drawn('ctx_used', { widget: 'bar' }), '▰▱▱▱▱▱▱▱ 10%');
  assert.equal(drawn('limit_7d', { widget: 'bar', barStyle: 'blocks', cells: 10 }), '███░░░░░░░ 32%');
  assert.equal(drawn('limit_7d', { widget: 'bar', barStyle: 'ascii', cells: 5 }), '[==---] 32%');
});

test('the smooth bar fills partial cells in eighths over a solid track', () => {
  assert.equal(drawn('ctx_used', { widget: 'bar', barStyle: 'smooth' }), '▉        10%');
  const config = { segments: [{ ...CATALOG_BY_ID.ctx_used, showEmoji: false, widget: 'bar', barStyle: 'smooth' }] };
  // The filled eighth and the blank cells all sit on the track colour.
  assert.ok(renderAnsi(config, payload, NOW).includes('38;2;126;198;153;48;2;62;68;81m▉'));
  assert.ok(renderAnsi(config, payload, NOW).includes('48;2;62;68;81m       '));
});

test('every bar style has full and empty cells', () => {
  for (const [name, style] of Object.entries(BAR_STYLES)) {
    assert.ok(style.full && style.empty !== undefined, name);
    const out = drawn('limit_7d', { widget: 'bar', barStyle: name, cells: 4 });
    assert.ok(out.endsWith(' 32%'), name + ': ' + out);
  }
});

test('a gauge is one glyph', () => {
  assert.equal(drawn('ctx_used', { widget: 'gauge' }), '○ 10%');
  assert.equal(drawn('limit_7d', { widget: 'gauge' }), '◔ 32%');
});

test('emoji and label stay in front of the graph', () => {
  const out = drawn('ctx_used', { widget: 'gauge', showEmoji: true, showLabel: true });
  assert.equal(out, '🧠 ctx: ○ 10%');
});

test('the pace bar paints usage on top and elapsed time underneath', () => {
  const config = { segments: [{ ...CATALOG_BY_ID.limit_7d, showEmoji: false, widget: 'pace' }], lineCount: 1 };
  const out = renderAnsi(config, payload, NOW);
  assert.equal(strip(out), '▀▀▀▀▀▀▀▀ 32%');
  // 32.4% used and 3 of 7 days gone: three cells with both halves filled.
  assert.ok(out.includes('48;2;127;132;142m▀▀▀'), 'elapsed background missing');
  assert.ok(out.includes('48;2;62;68;81m▀▀▀▀▀'), 'track background missing');
});

test('the meter colours come from the config', () => {
  const config = {
    segments: [{ ...CATALOG_BY_ID.limit_7d, showEmoji: false, widget: 'pace' }],
    lineCount: 1,
    meterTrack: '#010203',
    meterElapsed: '#040506'
  };
  const out = renderAnsi(config, payload, NOW);
  assert.ok(out.includes('48;2;1;2;3m'));
  assert.ok(out.includes('48;2;4;5;6m'));
});

test('a graph without a number to draw falls back to text', () => {
  // The pace bar needs a reset time; without one the value prints as usual.
  const p = { rate_limits: { seven_day: { used_percentage: 40 } } };
  assert.equal(drawn('limit_7d', { widget: 'pace' }, p), '40%');
  assert.equal(drawn('model', { widget: 'bar' }), 'Opus 5');
});

test('text segments render exactly as they did before graphs existed', () => {
  const segment = { ...CATALOG_BY_ID.ctx_used };
  const out = renderAnsi({ segments: [segment], lineCount: 1 }, payload, NOW);
  assert.equal(out, ESC + '[38;2;126;198;153m🧠 10%' + ESC + '[0m');
});

test('the preview draws the graph with inline colours', () => {
  const config = { segments: [{ ...CATALOG_BY_ID.limit_7d, widget: 'pace' }], lineCount: 1 };
  const html = renderHtml(config, payload, NOW);
  assert.match(html, /background:#7f848e/);
  assert.match(html, /▀/);
  const part = buildLines(config, payload, NOW)[0].parts[0];
  assert.equal(part.text, '🎯 ▀▀▀▀▀▀▀▀ 32%');
});

// ---- parity with the generated script ----

const run = (script, input) => {
  const dir = mkdtempSync(join(tmpdir(), 'sl-widget-'));
  const file = join(dir, 'statusline.js');
  writeFileSync(file, script);
  return execFileSync(process.execPath, [file], {
    input,
    encoding: 'utf8',
    env: { ...process.env, SL_NOW: String(NOW) }
  });
};

// Every meter in every form it offers, every bar style, spread over three lines.
function everyForm() {
  const segments = [];
  for (const base of CATALOG.filter(s => s.meter)) {
    for (const widget of widgetsFor(base)) {
      const styles = widget === 'bar' ? Object.keys(BAR_STYLES) : [undefined];
      for (const barStyle of styles) {
        segments.push({ ...base, widget, barStyle, cells: 3 + (segments.length % 9), line: segments.length % 3 });
      }
    }
  }
  return { segments, lineCount: 3, meterTrack: '#202124', meterElapsed: '#9aa0a6' };
}

test('the generated script draws every form byte for byte like the preview', () => {
  const config = everyForm();
  assert.ok(config.segments.length > 40);
  assert.equal(run(generateScript(config), payloadText), renderAnsi(config, payload, NOW) + '\n');
});

test('parity holds when the windows are full, empty or missing', () => {
  const config = everyForm();
  const full = JSON.parse(payloadText);
  full.context_window.used_percentage = 140;
  full.rate_limits.five_hour.used_percentage = 100;
  full.rate_limits.seven_day.resets_at = NOW / 1000 - 10;
  full.prompt_cache.warm = false;
  const sparse = { model: { display_name: 'x' }, rate_limits: { seven_day: { used_percentage: -5 } } };
  for (const p of [full, sparse]) {
    const text = JSON.stringify(p);
    assert.equal(run(generateScript(config), text), renderAnsi(config, p, NOW) + '\n');
  }
});

test('the cheat sheet draws a graph with its track and backgrounds', async () => {
  const { buildCheatsheetSvg } = await import('../src/cheatsheet.js');
  const measure = (text, size) => Array.from(String(text)).length * size * 0.6;
  const config = {
    segments: [{ ...CATALOG_BY_ID.limit_7d, widget: 'pace' }, { ...CATALOG_BY_ID.ctx_used, widget: 'bar' }],
    lineCount: 1
  };
  const svg = buildCheatsheetSvg(config, payload, measure, { now: NOW });
  assert.match(svg, /<rect [^>]*fill="#7f848e"\/>/);
  assert.match(svg, /fill="#3e4451"[^>]*>▱▱▱▱▱▱▱<\/text>/);
});
