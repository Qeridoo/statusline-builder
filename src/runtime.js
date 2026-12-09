// The engine that ships inside the generated statusline.js.
//
// It deliberately repeats the logic of format.js, derive.js, color.js and
// render.js instead of importing them: the generated file lives in ~/.claude and
// must stand alone. test/generate.test.js renders the same config through both
// paths and asserts byte equality, so the two cannot drift apart unnoticed.
//
// Constraints for anything written inside this string: no backticks and no
// dollar-brace sequences, because the whole body is a raw template literal.

export const RUNTIME_SOURCE = String.raw`
'use strict';

const ESC = String.fromCharCode(27);
const WINDOW_MS = 7 * 24 * 3600 * 1000;
// SL_NOW makes the output reproducible for tests.
const NOW = Number(process.env.SL_NOW) || Date.now();

function parseResetsAt(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e11 ? Math.round(v * 1000) : Math.round(v);
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (/^\d+$/.test(trimmed)) return parseResetsAt(Number(trimmed));
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function fmtPercent(n, opts) {
  const f = opts || {};
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  const decimals = f.decimals || 0;
  const prefix = f.sign && v > 0 ? '+' : '';
  return prefix + v.toFixed(decimals) + '%';
}

function fmtNumber(n, opts) {
  const f = opts || {};
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  if (f.abbrev === false) return String(Math.round(v));
  const abs = Math.abs(v);
  const divisor = abs >= 1e6 ? 1e6 : abs >= 1e3 ? 1e3 : 1;
  const suffix = abs >= 1e6 ? 'M' : abs >= 1e3 ? 'k' : '';
  const scaled = v / divisor;
  const decimals = suffix && Math.abs(scaled) < 10 ? 1 : 0;
  return scaled.toFixed(decimals) + suffix;
}

function fmtDuration(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v) || v < 0) return null;
  const totalMinutes = Math.floor(v / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return days + 'd' + hours + 'h';
  if (hours > 0) return hours + 'h' + String(minutes).padStart(2, '0') + 'm';
  return minutes + 'm';
}

function fmtCountdown(resetsAtMs, nowMs) {
  const target = Number(resetsAtMs);
  const now = Number(nowMs);
  if (!Number.isFinite(target) || !Number.isFinite(now)) return null;
  return target - now <= 0 ? 'now' : fmtDuration(target - now);
}

function fmtTimer(seconds, opts) {
  const f = opts || {};
  const v = Number(seconds);
  if (!Number.isFinite(v)) return null;
  if (v <= 0) return f.coldLabel || 'cold';
  if (v < 60) return Math.ceil(v) + 's';
  return fmtDuration(v * 1000);
}

function fmtCurrency(usd) {
  const v = Number(usd);
  return Number.isFinite(v) ? '$' + v.toFixed(2) : null;
}

function fmtMoney(usd) {
  const v = Number(usd);
  if (!Number.isFinite(v)) return null;
  return '$' + (Number.isInteger(v) ? String(v) : v.toFixed(2));
}

function fmtPath(p, opts) {
  const f = opts || {};
  if (typeof p !== 'string' || p === '') return null;
  const mode = f.mode || 'basename';
  if (mode === 'full') return p;
  const normalised = p.replace(/\\/g, '/').replace(/\/+$/, '');
  if (mode === 'tilde') return normalised.replace(/^(?:[A-Za-z]:)?\/(?:Users|home)\/[^/]+/, '~');
  const parts = normalised.split('/').filter(Boolean);
  if (!parts.length) return normalised;
  if (mode === 'last2') return parts.slice(-2).join('/');
  return parts[parts.length - 1];
}

function fmtText(s, opts) {
  const f = opts || {};
  if (s === null || s === undefined) return null;
  const str = String(s);
  const max = Number(f.max) || 0;
  if (!max || str.length <= max) return str;
  return str.slice(0, max - 1) + '…';
}

function fmtBool(v, opts) {
  const f = opts || {};
  if (v === null || v === undefined) return null;
  const hideWhenFalse = f.hideWhenFalse === undefined ? true : f.hideWhenFalse;
  if (!v) return hideWhenFalse ? null : (f.offLabel || '');
  return f.onLabel || 'on';
}

function weeklyWindow(payload) {
  const bucket = payload && payload.rate_limits && payload.rate_limits.seven_day;
  if (!bucket) return null;
  const resetsAt = parseResetsAt(bucket.resets_at);
  const used = Number(bucket.used_percentage);
  if (resetsAt === null || !Number.isFinite(used)) return null;
  const start = resetsAt - WINDOW_MS;
  const elapsedFraction = Math.min(1, Math.max(0, (NOW - start) / WINDOW_MS));
  const daysLeft = Math.max((resetsAt - NOW) / 86400000, 1 / 24);
  return { used: used, resetsAt: resetsAt, elapsedFraction: elapsedFraction, daysLeft: daysLeft };
}

function worstMeter(payload) {
  const out = [];
  const push = v => { const n = Number(v); if (Number.isFinite(n)) out.push(n); };
  push(payload && payload.context_window && payload.context_window.used_percentage);
  push(payload && payload.rate_limits && payload.rate_limits.five_hour && payload.rate_limits.five_hour.used_percentage);
  push(payload && payload.rate_limits && payload.rate_limits.seven_day && payload.rate_limits.seven_day.used_percentage);
  return out.length ? Math.max.apply(null, out) : null;
}

const HOUR_MS = 3600 * 1000;
const WINDOW_LENGTHS = { five_hour: 5 * HOUR_MS, seven_day: WINDOW_MS };
const SPEND_PERIODS = { daily: 24 * HOUR_MS, weekly: WINDOW_MS, monthly: 30 * 24 * HOUR_MS };
const RUN_OUT_MIN_ELAPSED_MS = 10 * 60 * 1000;
const RUN_OUT_LABELS = { five_hour: '5h', seven_day: '7d', spend_limit: '$' };

function present(v) {
  if (v === null || v === undefined || v === '') return null;
  return Number.isFinite(Number(v)) ? Number(v) : null;
}

function bucketWindow(payload, name) {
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
  const elapsedMs = Math.min(length, Math.max(0, length - (resetsAt - NOW)));
  return { used: used, resetsAt: resetsAt, length: length, elapsedMs: elapsedMs, elapsed: (elapsedMs / length) * 100 };
}

function runOut(payload) {
  let best = null;
  const names = ['five_hour', 'seven_day', 'spend_limit'];
  for (let i = 0; i < names.length; i++) {
    const w = bucketWindow(payload, names[i]);
    if (!w || w.used <= 0 || w.used >= 100 || w.elapsedMs < RUN_OUT_MIN_ELAPSED_MS) continue;
    const at = NOW + (100 - w.used) * (w.elapsedMs / w.used);
    if (at >= w.resetsAt) continue;
    if (!best || at < best.at) best = { name: names[i], at: at };
  }
  if (!best) return null;
  return { value: RUN_OUT_LABELS[best.name] + ' ' + fmtDuration(best.at - NOW), meter: (best.at - NOW) / 60000 };
}

function derivedValue(fn, payload) {
  if (fn === 'evenBurn') {
    const w = weeklyWindow(payload);
    return w ? w.used - w.elapsedFraction * 100 : null;
  }
  if (fn === 'pace') {
    const w = weeklyWindow(payload);
    return w ? (100 - w.used) / w.daysLeft : null;
  }
  if (fn === 'todayLeft') {
    const w = weeklyWindow(payload);
    if (!w) return null;
    const slice = 100 / 7;
    const dayIndex = Math.floor(w.elapsedFraction * 7);
    const usedToday = w.used - dayIndex * slice;
    return Math.min(100, ((slice - usedToday) / slice) * 100);
  }
  if (fn === 'mood') return worstMeter(payload);
  if (fn === 'linesDelta') {
    const added = Number(payload && payload.cost && payload.cost.total_lines_added);
    const removed = Number(payload && payload.cost && payload.cost.total_lines_removed);
    if (!Number.isFinite(added) && !Number.isFinite(removed)) return null;
    return '+' + (Number.isFinite(added) ? added : 0) + '/-' + (Number.isFinite(removed) ? removed : 0);
  }
  if (fn === 'contextLeftTokens') {
    const size = Number(payload && payload.context_window && payload.context_window.context_window_size);
    const pct = Number(payload && payload.context_window && payload.context_window.remaining_percentage);
    if (!Number.isFinite(size) || !Number.isFinite(pct)) return null;
    return (size * pct) / 100;
  }
  if (fn === 'evenBurn5h') {
    const w = bucketWindow(payload, 'five_hour');
    return w ? w.used - w.elapsed : null;
  }
  if (fn === 'runOut') return runOut(payload);
  if (fn === 'costRate') {
    const cost = payload && payload.cost;
    const usd = present(cost && cost.total_cost_usd);
    const ms = present(cost && cost.total_duration_ms);
    if (usd === null || ms === null || ms < 60000) return null;
    return usd / (ms / HOUR_MS);
  }
  if (fn === 'spendUsd') {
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
  if (fn === 'cacheTimer') {
    const pc = payload && payload.prompt_cache;
    if (!pc || typeof pc !== 'object' || pc.caching_observed !== true) return null;
    const ttl = pc.ttl === '1h' ? 3600 : 300;
    const expires = parseResetsAt(pc.expires_at);
    const left = pc.warm === true && expires !== null ? Math.max(0, (expires - NOW) / 1000) : 0;
    return { value: left, meter: Math.min(100, (left / ttl) * 100) };
  }
  if (fn === 'cacheHit') {
    const pc = payload && payload.prompt_cache;
    if (!pc || typeof pc !== 'object') return null;
    const ratio = present(pc.hit_ratio);
    if (ratio === null || !(Number(pc.requests) > 1)) return null;
    return ratio * 100;
  }
  if (fn === 'cacheCause') {
    const cause = payload && payload.prompt_cache && payload.prompt_cache.last_miss_cause;
    const first = cause && Array.isArray(cause.causes) ? cause.causes[0] : null;
    return typeof first === 'string' && first ? first.replace(/_/g, ' ') : null;
  }
  if (fn === 'prRef') {
    const pr = payload && payload.pr;
    if (!pr || typeof pr !== 'object') return null;
    const n = present(pr.number);
    if (n === null) return null;
    return (pr.kind === 'mr' ? '!' : '#') + n;
  }
  return null;
}

function getPath(obj, path) {
  if (!obj || !path) return null;
  let cur = obj;
  const keys = path.split('.');
  for (let i = 0; i < keys.length; i++) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return null;
    cur = cur[keys[i]];
  }
  return cur === undefined ? null : cur;
}

const MOOD_STOPS = [[0, '\u{1F63A}'], [30, '\u{1F63C}'], [50, '\u{1F640}'], [70, '\u{1F63E}']];

function applyFormat(raw, format) {
  const f = format || {};
  const type = f.type || 'text';
  let out = null;

  if (type === 'raw') {
    out = raw === null || raw === undefined ? null : String(raw);
  } else if (type === 'path') {
    out = fmtPath(raw, { mode: f.mode || 'basename' });
  } else if (type === 'percent') {
    out = fmtPercent(raw, f);
  } else if (type === 'number') {
    out = fmtNumber(raw, f);
  } else if (type === 'duration') {
    out = fmtDuration(raw);
  } else if (type === 'countdown') {
    out = fmtCountdown(parseResetsAt(raw), NOW);
  } else if (type === 'currency') {
    out = fmtCurrency(raw);
  } else if (type === 'timer') {
    out = fmtTimer(raw, f);
  } else if (type === 'repo') {
    if (typeof raw === 'string') out = raw;
    else if (raw && typeof raw === 'object') {
      const name = raw.name ? String(raw.name) : '';
      out = f.mode === 'name' ? name : [raw.owner ? String(raw.owner) : '', name].filter(Boolean).join('/');
    }
  } else if (type === 'bool') {
    out = fmtBool(raw, f);
  } else if (type === 'count') {
    const n = Array.isArray(raw) ? raw.length : Number(raw);
    out = Number.isFinite(n) && n > 0 ? String(n) : null;
  } else if (type === 'arrow') {
    const v = Number(raw);
    if (Number.isFinite(v)) {
      const glyphs = f.glyphs === 'pace' ? ['⇣', '⇡', '±'] : ['▼', '▲', '▬'];
      const arrow = v < -0.5 ? glyphs[0] : v > 0.5 ? glyphs[1] : glyphs[2];
      out = arrow + Math.abs(v).toFixed(f.decimals || 0);
    }
  } else if (type === 'emojiScale') {
    const v = Number(raw);
    if (Number.isFinite(v)) {
      const stops = (f.stops || MOOD_STOPS).slice().sort((a, b) => a[0] - b[0]);
      out = stops[0][1];
      for (let i = 0; i < stops.length; i++) if (v >= stops[i][0]) out = stops[i][1];
    }
  } else if (!(raw && typeof raw === 'object')) {
    let s = raw === null || raw === undefined ? null : String(raw);
    if (s !== null && f.slice) s = s.slice(0, f.slice);
    out = s === null ? null : fmtText(s, { max: f.max });
  }

  if (out === null || out === undefined || out === '') return null;
  if (f.prefix) out = f.prefix + out;
  if (f.suffix) out = out + f.suffix;
  return out;
}

function getValue(segment, payload) {
  if (!segment || !segment.source) return null;
  let raw = null;
  let meter = null;
  try {
    if (segment.source.kind === 'literal') raw = segment.source.value;
    else if (segment.source.kind === 'derived') {
      raw = derivedValue(segment.source.fn, payload);
      if (raw && typeof raw === 'object' && 'value' in raw) {
        meter = raw.meter;
        raw = raw.value;
      }
    } else raw = getPath(payload, segment.source.path);
  } catch (e) {
    return null;
  }
  if (raw === null || raw === undefined) return null;
  if (segment.hideValues && segment.hideValues.indexOf(String(raw)) !== -1) return null;

  const display = applyFormat(raw, segment.format);
  if (display === null) return null;

  let colorValue = meter === null || meter === undefined ? Number(raw) : Number(meter);
  if (!Number.isFinite(colorValue)) {
    const scale = segment.scaleMap;
    colorValue = scale && scale[String(raw)] !== undefined ? scale[String(raw)] : null;
  }
  return { raw: raw, display: display, colorValue: colorValue };
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex === null || hex === undefined ? '' : hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(rgb) {
  const channel = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + rgb.map(channel).join('');
}

function resolveColor(spec, value) {
  if (!spec || typeof spec !== 'object') return null;
  if (spec.mode === 'static') return spec.value || null;
  const v = Number(value);
  if (spec.mode === 'threshold') {
    const stops = (spec.stops || []).slice().sort((a, b) => a[0] - b[0]);
    if (!stops.length) return null;
    if (!Number.isFinite(v)) return stops[0][1];
    let picked = stops[0][1];
    for (let i = 0; i < stops.length; i++) if (v >= stops[i][0]) picked = stops[i][1];
    return picked;
  }
  if (spec.mode === 'gradient') {
    const from = hexToRgb(spec.from);
    const to = hexToRgb(spec.to);
    if (!from || !to) return null;
    const min = Number(spec.min === undefined ? 0 : spec.min);
    const max = Number(spec.max === undefined ? 100 : spec.max);
    const t = max === min ? 0 : Math.min(1, Math.max(0, (v - min) / (max - min)));
    return rgbToHex(from.map((c, i) => c + (to[i] - c) * t));
  }
  return null;
}

function hexToAnsi(hex) {
  const rgb = hexToRgb(hex);
  return rgb ? '38;2;' + rgb.join(';') : null;
}

function ansiWrap(text, hex, opts) {
  const o = opts || {};
  const codes = [];
  if (o.bold) codes.push('1');
  if (o.dim) codes.push('2');
  const colour = hexToAnsi(hex);
  if (colour) codes.push(colour);
  const background = hexToRgb(o.bg);
  if (background) codes.push('48;2;' + background.join(';'));
  if (!codes.length) return text;
  return ESC + '[' + codes.join(';') + 'm' + text + ESC + '[0m';
}

function safeHex(hex) {
  return /^#[0-9a-f]{6}$/i.test(String(hex)) ? String(hex) : null;
}

function segmentText(segment, value) {
  const pieces = [];
  if (segment.showEmoji !== false && segment.emoji) pieces.push(segment.emoji);
  if (segment.showLabel && segment.label) pieces.push(segment.label + ':');
  pieces.push(value.display);
  return pieces.join(' ');
}

const BAR_STYLES = {
  shapes: { full: '▰', empty: '▱' },
  blocks: { full: '█', empty: '░' },
  dots: { full: '●', empty: '○' },
  braille: { full: '⣿', empty: '⣀' },
  smooth: { full: '█', empty: ' ', solid: true, partials: ['▏', '▎', '▍', '▌', '▋', '▊', '▉'] },
  ascii: { full: '=', empty: '-', open: '[', close: ']' }
};
const GAUGE_STEPS = ['○', '◔', '◑', '◕', '●'];

function widgetRuns(segment, value, hex, payload) {
  const kind = segment.widget;
  if (!kind || kind === 'text') return null;
  const meter = Number(value.colorValue);
  if (value.colorValue === null || !Number.isFinite(meter)) return null;

  const ratio = Math.min(1, Math.max(0, meter / 100));
  const track = safeHex(CFG.meterTrack) || '#3e4451';
  const cells = Math.max(1, Math.min(40, Math.round(Number(segment.cells) || 8)));

  if (kind === 'gauge') {
    const step = Math.min(GAUGE_STEPS.length - 1, Math.floor(ratio * GAUGE_STEPS.length));
    return [{ text: GAUGE_STEPS[step], hex: hex }];
  }

  if (kind === 'pace') {
    const w = bucketWindow(payload, segment.window);
    if (!w) return null;
    const passedHex = safeHex(CFG.meterElapsed) || '#7f848e';
    const used = Math.round(ratio * cells);
    const passed = Math.round(Math.min(1, Math.max(0, w.elapsed / 100)) * cells);
    const pace = [];
    for (let i = 0; i < cells; i++) {
      pace.push({ text: '▀', hex: i < used ? hex : track, bg: i < passed ? passedHex : track });
    }
    return pace;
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
    runs.push({ text: text, hex: on ? hex : track, bg: style.solid ? track : undefined });
  }
  if (style.close) runs.push({ text: style.close, hex: track });
  return runs;
}

function mergeRuns(runs) {
  const out = [];
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    const last = out[out.length - 1];
    if (last && last.hex === run.hex && last.bg === run.bg) last.text += run.text;
    else out.push({ text: run.text, hex: run.hex, bg: run.bg });
  }
  return out;
}

function segmentRuns(segment, value, hex, payload) {
  const graph = widgetRuns(segment, value, hex, payload);
  if (!graph) return [{ text: segmentText(segment, value), hex: hex }];
  const head = [];
  if (segment.showEmoji !== false && segment.emoji) head.push(segment.emoji);
  if (segment.showLabel && segment.label) head.push(segment.label + ':');
  const runs = [];
  if (head.length) runs.push({ text: head.join(' ') + ' ', hex: hex });
  for (let i = 0; i < graph.length; i++) runs.push(graph[i]);
  runs.push({ text: ' ' + value.display, hex: hex });
  return mergeRuns(runs);
}

function separatorFor(index) {
  const perLine = CFG.separators;
  if (Array.isArray(perLine) && typeof perLine[index] === 'string') return perLine[index];
  return CFG.separator === undefined ? ' | ' : CFG.separator;
}

function render(payload) {
  const lineCount = Math.max(1, Math.min(3, Number(CFG.lineCount) || 1));
  const lines = [];
  for (let i = 0; i < lineCount; i++) lines.push({ line: i, parts: [] });

  const segments = CFG.segments || [];
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const value = getValue(segment, payload);
    if (!value) continue;
    const index = Math.min(lineCount - 1, Math.max(0, Number(segment.line) || 0));
    const hex = safeHex(resolveColor(segment.color, value.colorValue));
    lines[index].parts.push({ segment: segment, runs: segmentRuns(segment, value, hex, payload) });
  }

  return lines
    .filter(entry => entry.parts.length > 0)
    .map(entry => {
      const joiner = ansiWrap(separatorFor(entry.line), null, { dim: CFG.dimSeparator !== false });
      return entry.parts
        .map(p => p.runs
          .map(run => ansiWrap(run.text, run.hex, { bold: p.segment.bold, dim: p.segment.dim, bg: run.bg }))
          .join(''))
        .join(joiner);
    })
    .join('\n');
}

function fallback(payload) {
  const model = getPath(payload, 'model.display_name');
  const dir = fmtPath(getPath(payload, 'workspace.current_dir') || getPath(payload, 'cwd'), { mode: 'basename' });
  return [model, dir].filter(Boolean).join(' | ');
}

// Claude Code hands rate_limits to the status line only, and only while a
// session runs. With CFG.usageLog set to a path, every render that carries them
// appends one JSON line there, so a dashboard can read the limits later.
const USAGE_LOG_MAX_BYTES = 5 * 1024 * 1024;

function usageLogFile(p) {
  // A leading ~ means the home directory on every platform, not only in a shell.
  return require('node:path').resolve(require('node:os').homedir(), String(p).replace(/^~(?=$|[\\/])/, '.'));
}

function logUsage(payload) {
  if (typeof CFG.usageLog !== 'string' || !CFG.usageLog) return;
  const limits = payload && payload.rate_limits;
  if (!limits || typeof limits !== 'object') return;
  if (!limits.five_hour && !limits.seven_day && !limits.spend_limit) return;

  // The line format of the original usage-display hook, field for field: a
  // missing field is left out rather than written as null, which a reader
  // could take for zero.
  const pick = b => (b && typeof b === 'object' ? { p: b.used_percentage, r: b.resets_at } : null);
  const entry = {
    ts: NOW,
    five: pick(limits.five_hour),
    seven: pick(limits.seven_day),
    model: payload.model && payload.model.display_name,
    ctx: payload.context_window && payload.context_window.used_percentage,
    repo: (payload.workspace && payload.workspace.repo) || null,
    v: payload.version
  };
  if (limits.spend_limit) entry.spend = pick(limits.spend_limit);

  const fs = require('node:fs');
  const file = usageLogFile(CFG.usageLog);
  try {
    if (fs.statSync(file).size > USAGE_LOG_MAX_BYTES) {
      fs.renameSync(file, /\.jsonl$/.test(file) ? file.replace(/\.jsonl$/, '.1.jsonl') : file + '.1');
    }
  } catch (e) {
    // No file yet: the append below creates it.
  }
  const line = JSON.stringify(entry) + '\n';
  try {
    fs.appendFileSync(file, line);
  } catch (e) {
    fs.mkdirSync(require('node:path').dirname(file), { recursive: true });
    fs.appendFileSync(file, line);
  }
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  let payload = {};
  try {
    payload = JSON.parse(raw || '{}') || {};
  } catch (e) {
    payload = {};
  }
  let out;
  try {
    out = render(payload);
  } catch (e) {
    try { out = fallback(payload); } catch (e2) { out = ''; }
  }
  process.stdout.write(out + '\n');
  // After the line is out, so a slow or failing disk never delays or blanks it.
  try { logUsage(payload); } catch (e) {}
});
`;
