// One state object, one persistence key, one notification channel.

import { CATALOG_BY_ID, REFERENCE_ORDER, isBlock, upgradeSegment } from './catalog.js';
import { DEFAULT_INSTALL_PATH, MAX_LINES, INSTALL_PATHS, DEFAULT_USAGE_LOG, parseAnyConfig } from './generate.js';
import { hostInfo, postToHost } from './host.js';
import { DEFAULT_SEPARATOR, DEFAULT_TRACK, DEFAULT_ELAPSED } from './render.js';
import { detectLang, setLang, LANGS } from './i18n.js';

const KEY = 'statusline-builder:v1';

export function detectOs() {
  try {
    const ua = String((navigator.userAgent || '') + ' ' + (navigator.platform || '')).toLowerCase();
    if (ua.includes('mac')) return 'macos';
    if (ua.includes('win')) return 'windows';
    if (ua.includes('linux') || ua.includes('x11') || ua.includes('android')) return 'linux';
  } catch {
    // No navigator (tests, odd embeddings) — Windows is the safe default here.
  }
  return 'windows';
}

export function defaultState() {
  const os = detectOs();
  return {
    os,
    lang: detectLang(),
    segments: REFERENCE_ORDER.map(id => ({ ...CATALOG_BY_ID[id] })),
    separator: DEFAULT_SEPARATOR,
    separators: Array.from({ length: MAX_LINES }, () => DEFAULT_SEPARATOR),
    dimSeparator: true,
    lineCount: 1,
    palette: 'default',
    meterTrack: DEFAULT_TRACK,
    meterElapsed: DEFAULT_ELAPSED,
    sort: 'manual',
    preview: { ctx: 10, fiveHour: 1, sevenDay: 32 },
    installPath: INSTALL_PATHS[os] || DEFAULT_INSTALL_PATH,
    // The path is kept while the log is off, so switching it back on restores it.
    usageLog: false,
    usageLogPath: DEFAULT_USAGE_LOG,
    tab: 'script',
    loadDraft: ''
  };
}

// Catalogue fields win for anything the user never touched, so an old saved
// state still picks up catalogue fixes. Blocks are user-made and carry
// themselves — they have no catalogue entry to merge with.
function rehydrate(segments) {
  if (!Array.isArray(segments)) return defaultState().segments;
  return segments
    .filter(s => s && (isBlock(s) || CATALOG_BY_ID[s.id]))
    .map(s => (isBlock(s) ? { ...s } : upgradeSegment({ ...CATALOG_BY_ID[s.id], ...s })));
}

function normaliseSeparators(stored, fallback) {
  const given = Array.isArray(stored) ? stored : [];
  return Array.from({ length: MAX_LINES }, (_, i) =>
    (typeof given[i] === 'string' ? given[i] : fallback));
}

// The layout fields a loaded config replaces; everything else (language, tab,
// install target) stays as the user left it.
export function configToState(config, current) {
  return {
    segments: config.segments,
    separator: config.separator,
    separators: config.separators,
    dimSeparator: config.dimSeparator,
    lineCount: config.lineCount,
    meterTrack: config.meterTrack,
    meterElapsed: config.meterElapsed,
    usageLog: Boolean(config.usageLog),
    usageLogPath: config.usageLog || (current && current.usageLogPath) || DEFAULT_USAGE_LOG,
    sort: 'manual'
  };
}

// A host keeps the state for us. If the script it found installed is newer
// than that state and came from this builder, the installed line wins: it was
// changed elsewhere since, and it is what Claude Code shows right now.
function hostStored(host) {
  let stored = host.state ? { ...host.state } : null;
  if (host.installed && host.installed.mtime > host.stateAt) {
    try {
      stored = { ...(stored || {}), ...configToState(parseAnyConfig(host.installed.script), stored) };
    } catch {
      // Not a script this builder wrote: nothing to read back.
    }
  }
  return { ...(stored || {}), os: host.os, installPath: host.installPath || INSTALL_PATHS[host.os] };
}

function load() {
  const base = defaultState();
  try {
    const host = hostInfo();
    const stored = host ? hostStored(host) : JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!stored) return base;
    if (LANGS.indexOf(stored.lang) === -1) stored.lang = base.lang;
    const separator = typeof stored.separator === 'string' ? stored.separator : base.separator;
    return {
      ...base,
      ...stored,
      separator,
      separators: normaliseSeparators(stored.separators, separator),
      segments: rehydrate(stored.segments),
      preview: { ...base.preview, ...(stored.preview || {}) }
    };
  } catch {
    return base;
  }
}

let state = null;
const listeners = new Set();

export function getState() {
  if (!state) {
    state = load();
    setLang(state.lang);
  }
  return state;
}

export function setLanguage(value) {
  patch({ lang: setLang(value) });
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function commit() {
  const current = getState();
  if (postToHost({ type: 'state', state: current })) {
    listeners.forEach(fn => fn(current));
    return;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private mode or a full quota: the app still works, it just forgets.
  }
  listeners.forEach(fn => fn(current));
}

export function patch(values) {
  Object.assign(getState(), values);
  commit();
}

export function reset() {
  state = defaultState();
  commit();
}

export function toConfig() {
  const s = getState();
  return {
    segments: s.segments,
    separator: s.separator,
    separators: s.separators,
    dimSeparator: s.dimSeparator,
    lineCount: s.lineCount,
    meterTrack: s.meterTrack,
    meterElapsed: s.meterElapsed,
    usageLog: s.usageLog ? (s.usageLogPath || DEFAULT_USAGE_LOG) : false
  };
}
