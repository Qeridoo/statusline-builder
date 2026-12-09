import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOG, CATALOG_BY_ID, USAGE } from '../src/catalog.js';
import {
  PALETTES, ROLES, paletteById, recolor, applyPalette, PRESETS, presetLayout
} from '../src/presets.js';
import { renderAnsi } from '../src/render.js';

const payload = JSON.parse(readFileSync(new URL('../sample-payload.json', import.meta.url)));
const NOW = 1786442400000;
const HEX = /^#[0-9a-f]{6}$/;

const hexesOf = spec => {
  if (!spec) return [];
  if (spec.mode === 'static') return [spec.value];
  if (spec.mode === 'threshold') return spec.stops.map(s => s[1]);
  if (spec.mode === 'gradient') return [spec.from, spec.to];
  return [];
};

test('every palette defines every role with a distinct hex', () => {
  for (const p of PALETTES) {
    const values = ROLES.map(role => p.colors[role]);
    for (const v of values) assert.match(v, HEX, p.id);
    assert.equal(new Set(values).size, values.length, p.id + ' reuses a colour');
  }
});

test('the default palette covers every catalogue colour', () => {
  const known = new Set(Object.values(paletteById('default').colors));
  for (const s of CATALOG) {
    for (const hex of hexesOf(s.color)) assert.ok(known.has(hex), s.id + ' uses ' + hex);
  }
});

test('switching palettes swaps role colours and keeps hand-picked ones', () => {
  const segments = [
    { ...CATALOG_BY_ID.model },
    { ...CATALOG_BY_ID.ctx_used },
    { ...CATALOG_BY_ID.session_id, color: { mode: 'static', value: '#123456' } }
  ];
  const nord = applyPalette(segments, 'default', 'nord');
  assert.equal(nord[0].color.value, paletteById('nord').colors.accent);
  assert.deepEqual(nord[1].color.stops.map(s => s[1]),
    ['green', 'yellow', 'orange', 'red'].map(r => paletteById('nord').colors[r]));
  assert.equal(nord[2].color.value, '#123456');
});

test('a round trip through another palette restores the original colours', () => {
  const segments = CATALOG.map(s => ({ ...s }));
  for (const p of PALETTES) {
    const back = applyPalette(applyPalette(segments, 'default', p.id), p.id, 'default');
    assert.deepEqual(back.map(s => s.color), segments.map(s => s.color), p.id);
  }
});

test('recolouring never touches the shared catalogue specs', () => {
  const before = JSON.stringify(USAGE);
  recolor(USAGE, 'default', 'dracula');
  applyPalette([{ ...CATALOG_BY_ID.ctx_used }], 'default', 'gruvbox');
  assert.equal(JSON.stringify(USAGE), before);
  assert.equal(JSON.stringify(CATALOG_BY_ID.ctx_used.color), before);
});

test('every preset uses known segments and renders the sample payload', () => {
  for (const preset of PRESETS) {
    const layout = presetLayout(preset, 'default');
    const expected = preset.lines.reduce((n, ids) => n + ids.length, 0);
    assert.equal(layout.segments.length, expected, preset.id + ' names an unknown segment');
    assert.equal(layout.lineCount, preset.lines.length);
    const out = renderAnsi({ segments: layout.segments, lineCount: layout.lineCount }, payload, NOW);
    assert.ok(out.trim().length > 0, preset.id + ' renders nothing');
  }
});

test('a preset is coloured for the active palette', () => {
  const layout = presetLayout(PRESETS[0], 'tokyo-night');
  const model = layout.segments.find(s => s.id === 'model');
  assert.equal(model.color.value, paletteById('tokyo-night').colors.accent);
});

test('an unknown palette id falls back to the default', () => {
  assert.equal(paletteById('nope').id, 'default');
});
