// Turns a config plus a payload into either terminal output or preview markup.
// Both renderers share buildLines so the preview cannot drift from the real thing.

import { getValue } from './catalog.js';
import { resolveColor, ansiWrap } from './color.js';
import { bucketWindow } from './derive.js';

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = s => String(s).replace(/[&<>"]/g, c => HTML_ESCAPES[c]);

// Config can arrive from an imported JSON file, so a colour is only ever
// interpolated into markup after it has been checked.
const safeHex = hex => (/^#[0-9a-f]{6}$/i.test(String(hex)) ? String(hex) : null);

export const DEFAULT_SEPARATOR = ' | ';

// Each line carries its own separator; config.separator is the fallback for
// lines that were never given one, and for configs written before per-line
// separators existed.
export function separatorFor(config, index) {
  const perLine = config.separators;
  if (Array.isArray(perLine) && typeof perLine[index] === 'string') return perLine[index];
  return config.separator === undefined ? DEFAULT_SEPARATOR : config.separator;
}

export function segmentText(segment, value) {
  const pieces = [];
  if (segment.showEmoji !== false && segment.emoji) pieces.push(segment.emoji);
  if (segment.showLabel && segment.label) pieces.push(segment.label + ':');
  pieces.push(value.display);
  return pieces.join(' ');
}

// ---- display forms ----
//
// A meter segment can draw its value instead of only printing it. The graph
// sits between the emoji and label and the value, in the segment's colour; the
// unfilled part takes the track colour.

export const BAR_STYLES = {
  shapes: { full: '▰', empty: '▱' },
  blocks: { full: '█', empty: '░' },
  dots: { full: '●', empty: '○' },
  braille: { full: '⣿', empty: '⣀' },
  smooth: { full: '█', empty: ' ', solid: true, partials: ['▏', '▎', '▍', '▌', '▋', '▊', '▉'] },
  ascii: { full: '=', empty: '-', open: '[', close: ']' }
};
export const GAUGE_STEPS = ['○', '◔', '◑', '◕', '●'];
export const DEFAULT_CELLS = 8;
export const MAX_CELLS = 40;
export const DEFAULT_TRACK = '#3e4451';
export const DEFAULT_ELAPSED = '#7f848e';

export function cellCount(segment) {
  const n = Math.round(Number(segment.cells) || DEFAULT_CELLS);
  return Math.max(1, Math.min(MAX_CELLS, n));
}

// Returns the graph as coloured runs, or null when the segment is plain text
// or its value cannot be drawn — the segment then falls back to text.
export function widgetRuns(segment, value, hex, payload, now, config) {
  const kind = segment.widget;
  if (!kind || kind === 'text') return null;
  const meter = Number(value.colorValue);
  if (value.colorValue === null || !Number.isFinite(meter)) return null;

  const ratio = Math.min(1, Math.max(0, meter / 100));
  const track = safeHex(config.meterTrack) || DEFAULT_TRACK;
  const cells = cellCount(segment);

  if (kind === 'gauge') {
    const step = Math.min(GAUGE_STEPS.length - 1, Math.floor(ratio * GAUGE_STEPS.length));
    return [{ text: GAUGE_STEPS[step], hex }];
  }

  if (kind === 'pace') {
    // One row of half blocks drawn as two: the upper half is how much is used,
    // the lower half (the background) how much of the window has passed.
    const w = bucketWindow(payload, segment.window, now);
    if (!w) return null;
    const passedHex = safeHex(config.meterElapsed) || DEFAULT_ELAPSED;
    const used = Math.round(ratio * cells);
    const passed = Math.round(Math.min(1, Math.max(0, w.elapsed / 100)) * cells);
    const runs = [];
    for (let i = 0; i < cells; i++) {
      runs.push({ text: '▀', hex: i < used ? hex : track, bg: i < passed ? passedHex : track });
    }
    return runs;
  }

  if (kind !== 'bar') return null;
  const style = BAR_STYLES[segment.barStyle] || BAR_STYLES.shapes;
  const runs = [];
  if (style.open) runs.push({ text: style.open, hex: track });
  const filled = ratio * cells;
  const whole = Math.round(filled);
  for (let i = 0; i < cells; i++) {
    let text = style.empty;
    let on = false;
    if (style.partials) {
      const amount = Math.min(1, Math.max(0, filled - i));
      if (amount >= 1) {
        text = style.full;
        on = true;
      } else if (amount > 0) {
        const eighth = Math.max(1, Math.min(8, Math.round(amount * 8)));
        text = eighth === 8 ? style.full : style.partials[eighth - 1];
        on = true;
      }
    } else if (i < whole) {
      text = style.full;
      on = true;
    }
    // A solid bar's blank cells would be invisible, so the track shows behind it.
    runs.push({ text, hex: on ? hex : track, bg: style.solid ? track : undefined });
  }
  if (style.close) runs.push({ text: style.close, hex: track });
  return runs;
}

// Neighbouring runs in the same colours become one, so a bar is a handful of
// escape sequences rather than one per cell.
export function mergeRuns(runs) {
  const out = [];
  for (const run of runs) {
    const last = out[out.length - 1];
    if (last && last.hex === run.hex && last.bg === run.bg) last.text += run.text;
    else out.push({ text: run.text, hex: run.hex, bg: run.bg });
  }
  return out;
}

export function segmentRuns(segment, value, hex, payload, now, config) {
  const graph = widgetRuns(segment, value, hex, payload, now, config);
  if (!graph) return [{ text: segmentText(segment, value), hex }];
  const head = [];
  if (segment.showEmoji !== false && segment.emoji) head.push(segment.emoji);
  if (segment.showLabel && segment.label) head.push(segment.label + ':');
  const runs = [];
  if (head.length) runs.push({ text: head.join(' ') + ' ', hex });
  for (const run of graph) runs.push(run);
  runs.push({ text: ' ' + value.display, hex });
  return mergeRuns(runs);
}

// Returns one entry per non-empty line, keeping the original line index so the
// caller can look up that line's separator.
export function buildLines(config, payload, now) {
  const lineCount = Math.max(1, Math.min(3, Number(config.lineCount) || 1));
  const lines = [];
  for (let i = 0; i < lineCount; i++) lines.push({ line: i, parts: [] });

  for (const segment of config.segments || []) {
    const value = getValue(segment, payload, now);
    if (!value) continue;
    const index = Math.min(lineCount - 1, Math.max(0, Number(segment.line) || 0));
    const hex = safeHex(resolveColor(segment.color, value.colorValue));
    const runs = segmentRuns(segment, value, hex, payload, now, config);
    lines[index].parts.push({
      segment,
      value,
      text: runs.map(run => run.text).join(''),
      hex,
      runs
    });
  }
  return lines.filter(entry => entry.parts.length > 0);
}

export function renderAnsi(config, payload, now) {
  const at = now === undefined ? Date.now() : now;
  return buildLines(config, payload, at)
    .map(entry => {
      const joiner = ansiWrap(separatorFor(config, entry.line), null, { dim: config.dimSeparator !== false });
      return entry.parts
        .map(p => p.runs
          .map(run => ansiWrap(run.text, run.hex, { bold: p.segment.bold, dim: p.segment.dim, bg: run.bg }))
          .join(''))
        .join(joiner);
    })
    .join('\n');
}

export function renderHtml(config, payload, now) {
  const at = now === undefined ? Date.now() : now;
  return buildLines(config, payload, at)
    .map(entry => {
      const joiner = '<span class="sl-sep">' +
        escapeHtml(separatorFor(config, entry.line)).replace(/ /g, '&nbsp;') + '</span>';
      return entry.parts
        .map(p => {
          // A graph brings several colours, so they move onto inner spans.
          const graph = p.runs.length > 1;
          const styles = [];
          if (p.hex && !graph) styles.push('color:' + p.hex);
          if (p.segment.bold) styles.push('font-weight:700');
          if (p.segment.dim) styles.push('opacity:.6');
          const attr = styles.length ? ' style="' + styles.join(';') + '"' : '';
          const inner = graph
            ? p.runs.map(run => {
                const own = [];
                if (safeHex(run.hex)) own.push('color:' + run.hex);
                if (safeHex(run.bg)) own.push('background:' + run.bg);
                const text = escapeHtml(run.text);
                return own.length ? '<span style="' + own.join(';') + '">' + text + '</span>' : text;
              }).join('')
            : escapeHtml(p.text);
          return '<span class="sl-seg"' + attr + '>' + inner + '</span>';
        })
        .join(joiner);
    })
    .join('<br>');
}
