// Colour palettes and starting layouts.
//
// A palette is a set of roles — text, muted, accent, the meter colours and the
// bar track. Switching palettes swaps every colour that plays one of those
// roles for its counterpart in the new palette, so a colour picked by hand
// stays as it is. Nothing here reaches the generated script: a palette only
// rewrites the colours in the config, and a preset only fills it.

import { CATALOG_BY_ID, REFERENCE_ORDER } from './catalog.js';

export const ROLES = ['text', 'muted', 'accent', 'green', 'red', 'blue', 'yellow', 'orange', 'track', 'elapsed'];

const definePalette = (id, name, bg, colors) => ({ id, name, bg, colors });

// The first entry is the catalogue's own colours. Within a palette no two
// roles share a hex, or switching away from it could not tell them apart.
export const PALETTES = [
  definePalette('default', '', null, {
    text: '#c8ccd4', muted: '#8a90a0', accent: '#a78bfa', green: '#7ec699', red: '#e06c75',
    blue: '#6cb6ff', yellow: '#e0c46c', orange: '#e5a95f', track: '#3e4451', elapsed: '#7f848e'
  }),
  definePalette('catppuccin-mocha', 'Catppuccin Mocha', '#1e1e2e', {
    text: '#cdd6f4', muted: '#9399b2', accent: '#cba6f7', green: '#a6e3a1', red: '#f38ba8',
    blue: '#89b4fa', yellow: '#f9e2af', orange: '#fab387', track: '#45475a', elapsed: '#7f849c'
  }),
  definePalette('dracula', 'Dracula', '#282a36', {
    text: '#f8f8f2', muted: '#6272a4', accent: '#bd93f9', green: '#50fa7b', red: '#ff5555',
    blue: '#8be9fd', yellow: '#f1fa8c', orange: '#ffb86c', track: '#44475a', elapsed: '#7b84b0'
  }),
  definePalette('nord', 'Nord', '#2e3440', {
    text: '#d8dee9', muted: '#7b88a1', accent: '#b48ead', green: '#a3be8c', red: '#bf616a',
    blue: '#88c0d0', yellow: '#ebcb8b', orange: '#d08770', track: '#3b4252', elapsed: '#616e88'
  }),
  definePalette('tokyo-night', 'Tokyo Night', '#1a1b26', {
    text: '#c0caf5', muted: '#737aa2', accent: '#bb9af7', green: '#9ece6a', red: '#f7768e',
    blue: '#7aa2f7', yellow: '#e0af68', orange: '#ff9e64', track: '#3b4261', elapsed: '#565f89'
  }),
  definePalette('gruvbox', 'Gruvbox', '#282828', {
    text: '#ebdbb2', muted: '#928374', accent: '#d3869b', green: '#b8bb26', red: '#fb4934',
    blue: '#83a598', yellow: '#fabd2f', orange: '#fe8019', track: '#504945', elapsed: '#7c6f64'
  }),
  definePalette('rose-pine', 'Rosé Pine', '#191724', {
    text: '#e0def4', muted: '#908caa', accent: '#c4a7e7', green: '#9ccfd8', red: '#eb6f92',
    blue: '#3e8fb0', yellow: '#f6c177', orange: '#ebbcba', track: '#26233a', elapsed: '#6e6a86'
  }),
  definePalette('catppuccin-latte', 'Catppuccin Latte', '#eff1f5', {
    text: '#4c4f69', muted: '#8c8fa1', accent: '#8839ef', green: '#40a02b', red: '#d20f39',
    blue: '#1e66f5', yellow: '#df8e1d', orange: '#fe640b', track: '#ccd0da', elapsed: '#9ca0b0'
  })
];

export const PALETTES_BY_ID = PALETTES.reduce((acc, p) => { acc[p.id] = p; return acc; }, {});

export function paletteById(id) {
  return PALETTES_BY_ID[id] || PALETTES[0];
}

function swapper(fromId, toId) {
  const from = paletteById(fromId).colors;
  const to = paletteById(toId).colors;
  const map = {};
  for (const role of ROLES) map[from[role].toLowerCase()] = to[role];
  return hex => (typeof hex === 'string' && map[hex.toLowerCase()]) || hex;
}

// Returns a new colour spec; the catalogue's specs are shared between
// segments, so they must never be changed in place.
export function recolor(spec, fromId, toId) {
  if (!spec || typeof spec !== 'object' || fromId === toId) return spec;
  const swap = swapper(fromId, toId);
  if (spec.mode === 'static') return { ...spec, value: swap(spec.value) };
  if (spec.mode === 'threshold') {
    return { ...spec, stops: (spec.stops || []).map(stop => [stop[0], swap(stop[1])]) };
  }
  if (spec.mode === 'gradient') return { ...spec, from: swap(spec.from), to: swap(spec.to) };
  return spec;
}

export function applyPalette(segments, fromId, toId) {
  return (segments || []).map(s => ({ ...s, color: recolor(s.color, fromId, toId) }));
}

// ---- starting layouts ----

const layoutItem = (id, extra) => ({ id, ...(extra || {}) });
const paced = id => layoutItem(id, { widget: 'pace' });

export const PRESETS = [
  { id: 'classic', lines: [REFERENCE_ORDER] },
  { id: 'minimal', lines: [['model', 'ctx_used', 'cost_usd']] },
  {
    id: 'budget',
    lines: [
      [paced('limit_5h'), 'limit_5h_reset', paced('limit_7d'), 'weekly_pace', 'run_out'],
      ['cost_usd', 'cost_rate', 'spend_usd', layoutItem('ctx_used', { widget: 'bar' })]
    ]
  },
  {
    id: 'cache',
    lines: [[
      'model', 'current_dir', 'git_worktree', layoutItem('ctx_used', { widget: 'bar' }),
      layoutItem('cache_timer', { widget: 'gauge' }), 'cache_hit', 'cache_misses', 'cache_cause'
    ]]
  },
  {
    id: 'focus',
    lines: [
      ['model', 'effort', 'current_dir'],
      [layoutItem('ctx_used', { widget: 'bar', barStyle: 'smooth', cells: 20 }), 'ctx_left_tokens', 'tokens_cache_read']
    ]
  },
  {
    id: 'dashboard',
    lines: [
      ['model', layoutItem('effort', { widget: 'gauge' }), 'project_dir', 'git_worktree', 'pr', 'pr_state'],
      [layoutItem('ctx_used', { widget: 'bar' }), paced('limit_5h'), paced('limit_7d'), 'cache_timer'],
      ['cost_usd', 'cost_rate', 'lines_delta', 'duration']
    ]
  }
];

export const PRESETS_BY_ID = PRESETS.reduce((acc, p) => { acc[p.id] = p; return acc; }, {});

// The segments and line count a preset stands for, coloured for the palette
// that is active, so picking a preset does not undo a palette choice.
export function presetLayout(preset, paletteId) {
  const segments = [];
  preset.lines.forEach((ids, line) => {
    for (const entry of ids) {
      const spec = typeof entry === 'string' ? { id: entry } : entry;
      const base = CATALOG_BY_ID[spec.id];
      if (!base) continue;
      const segment = { ...base, ...spec, line };
      segment.color = recolor(base.color, 'default', paletteId);
      segments.push(segment);
    }
  });
  return { segments, lineCount: preset.lines.length };
}
