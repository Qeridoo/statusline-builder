import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  generateScript, generatePrompt, generateConfigJson, parseConfigJson,
  parseAnyConfig, extractCfgLiteral, generateSettingsSnippet
} from '../src/generate.js';
import { CATALOG, CATALOG_BY_ID, REFERENCE_ORDER, makeBlock } from '../src/catalog.js';
import { setLang } from '../src/i18n.js';
import { renderAnsi } from '../src/render.js';

const payloadText = readFileSync(new URL('../sample-payload.json', import.meta.url), 'utf8');
const payload = JSON.parse(payloadText);
const FROZEN_NOW = 1786442400000;

const configOf = ids => ({
  segments: ids.map(id => ({ ...CATALOG_BY_ID[id] })),
  separator: ' | ',
  dimSeparator: true,
  lineCount: 1
});

const run = (script, input, env = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'sl-'));
  const file = join(dir, 'statusline.js');
  writeFileSync(file, script);
  return execFileSync(process.execPath, [file], {
    input,
    encoding: 'utf8',
    env: { ...process.env, ...env }
  });
};

test('the generated script renders the sample payload', () => {
  const cfg = configOf(['model', 'project_dir', 'ctx_used', 'limit_7d']);
  const out = run(generateScript(cfg), payloadText).replace(/\[[0-9;]*m/g, '');
  assert.match(out, /Opus 5/);
  assert.match(out, /Claude Code/);
  assert.match(out, /10%/);
  assert.match(out, /32%/);
});

test('the generated script matches the preview renderer byte for byte', () => {
  const cfg = configOf(REFERENCE_ORDER);
  const fromScript = run(generateScript(cfg), payloadText, { SL_NOW: String(FROZEN_NOW) });
  const fromRenderer = renderAnsi(cfg, payload, FROZEN_NOW) + '\n';
  assert.equal(fromScript, fromRenderer);
});

test('parity holds for every segment in the catalogue', () => {
  const cfg = { ...configOf(CATALOG.map(s => s.id)), lineCount: 2 };
  cfg.segments.forEach((s, i) => { s.line = i % 2; });
  const fromScript = run(generateScript(cfg), payloadText, { SL_NOW: String(FROZEN_NOW) });
  const fromRenderer = renderAnsi(cfg, payload, FROZEN_NOW) + '\n';
  assert.equal(fromScript, fromRenderer);
});

test('the generated script survives empty stdin', () => {
  const out = run(generateScript(configOf(['model'])), '');
  assert.equal(out, '\n');
});

test('the generated script survives malformed json', () => {
  const out = run(generateScript(configOf(['model'])), '{not json');
  assert.equal(typeof out, 'string');
});

test('the generated script survives a payload with the wrong types', () => {
  const broken = JSON.stringify({
    model: 'a string, not an object',
    context_window: null,
    rate_limits: { seven_day: { used_percentage: 'oops', resets_at: 'never' } },
    cost: []
  });
  assert.doesNotThrow(() => run(generateScript(configOf(CATALOG.map(s => s.id))), broken));
});

test('config round-trips', () => {
  const cfg = configOf(['model', 'ctx_used']);
  const back = parseConfigJson(generateConfigJson(cfg));
  assert.deepEqual(back.segments.map(s => s.id), ['model', 'ctx_used']);
  assert.equal(back.separator, ' | ');
  assert.equal(back.lineCount, 1);
});

test('an abbreviated config is rehydrated from the catalogue', () => {
  const back = parseConfigJson(JSON.stringify({ segments: [{ id: 'model' }], lineCount: 1 }));
  assert.equal(back.segments[0].source.path, 'model.display_name');
});

test('a config without segments is rejected', () => {
  assert.throws(() => parseConfigJson('{}'), /segments/);
});

test('the prompt names every chosen segment and carries the config', () => {
  const prompt = generatePrompt(configOf(['model', 'limit_5h']));
  assert.match(prompt, /`model`/);
  assert.match(prompt, /`limit_5h`/);
  assert.match(prompt, /rate_limits\.five_hour\.used_percentage/);
  assert.match(prompt, /statusLine/);
});

test('the settings snippet is valid json pointing at node', () => {
  const parsed = JSON.parse(generateSettingsSnippet('C:/x/statusline.js'));
  assert.equal(parsed.statusLine.type, 'command');
  assert.equal(parsed.statusLine.command, 'node C:/x/statusline.js');
});

// ---- blocks, per-line separators, custom labels ----

const richConfig = () => {
  const cfg = configOf(['model', 'project_dir', 'ctx_used', 'limit_7d', 'limit_5h_reset']);
  cfg.segments.splice(2, 0, makeBlock('block_1', '::'));
  cfg.segments[0].showLabel = true;
  cfg.segments[0].label = 'mein modell';
  cfg.segments[4].line = 1;
  cfg.segments[5].line = 1;
  cfg.lineCount = 2;
  cfg.separators = [' ~ ', ' # '];
  return cfg;
};

test('blocks, per-line separators and custom labels reach the generated script', () => {
  const cfg = richConfig();
  const out = run(generateScript(cfg), payloadText, { SL_NOW: String(FROZEN_NOW) });
  const clean = out.replace(/\u001b\[[0-9;]*m/g, '');
  assert.match(clean, /mein modell: Opus 5/);
  assert.match(clean, /::/);
  assert.match(clean.split('\n')[0], / ~ /);
  assert.match(clean.split('\n')[1], / # /);
});

test('the rich config keeps byte parity with the preview renderer', () => {
  const cfg = richConfig();
  assert.equal(
    run(generateScript(cfg), payloadText, { SL_NOW: String(FROZEN_NOW) }),
    renderAnsi(cfg, payload, FROZEN_NOW) + '\n'
  );
});

test('a generated script can be read back into the same config', () => {
  const cfg = richConfig();
  const back = parseAnyConfig(generateScript(cfg));
  assert.deepEqual(back.segments.map(s => s.id), cfg.segments.map(s => s.id));
  assert.deepEqual(back.separators, [' ~ ', ' # ', ' ~ '].slice(0, 2).concat([' | ']));
  assert.equal(back.lineCount, 2);
  assert.equal(back.segments[0].label, 'mein modell');
  assert.equal(back.segments[2].source.value, '::');
});

test('re-reading a script and regenerating it produces the identical file', () => {
  const first = generateScript(richConfig());
  const second = generateScript(parseAnyConfig(first));
  assert.equal(second, first);
});

test('extractCfgLiteral copes with braces inside strings', () => {
  const script = 'const CFG = {"a":"}{","b":{"c":1}};\nconst rest = 2;';
  assert.deepEqual(JSON.parse(extractCfgLiteral(script)), { a: '}{', b: { c: 1 } });
});

test('parseAnyConfig also takes a plain config json', () => {
  const back = parseAnyConfig(generateConfigJson(configOf(['model'])));
  assert.deepEqual(back.segments.map(s => s.id), ['model']);
});

const BASH = '#!/usr/bin/env bash\ninput=$(cat)\nmodel=$(echo "$input" | jq -r .model.display_name)\n';

test('parseAnyConfig explains itself when handed a bash statusline', () => {
  setLang('en');
  assert.throws(() => parseAnyConfig(BASH), /bash status line/);
  setLang('de');
  assert.throws(() => parseAnyConfig(BASH), /Bash-Statusline/);
  setLang('en');
});

test('parseAnyConfig rejects unrelated text and empty input', () => {
  setLang('en');
  assert.throws(() => parseAnyConfig('good morning'), /CFG block/);
  assert.throws(() => parseAnyConfig('   '), /Nothing to read/);
});

test('the prompt is written in the requested language', () => {
  const cfg = configOf(['model', 'limit_5h']);
  const english = generatePrompt(cfg, { lang: 'en' });
  const german = generatePrompt(cfg, { lang: 'de' });

  assert.match(english, /^Please set up my Claude Code status line\./);
  assert.match(english, /## Rules/);
  assert.match(german, /^Bitte richte meine Claude Code Statusline ein\./);
  assert.match(german, /## Regeln/);

  // The structural parts stay identical whichever language is chosen.
  for (const text of [english, german]) {
    assert.match(text, /`model`/);
    assert.match(text, /rate_limits\.five_hour\.used_percentage/);
    assert.match(text, /"statusLine"/);
  }
});

test('a block survives a config round-trip without a catalogue entry', () => {
  const cfg = { ...configOf(['model']), segments: [makeBlock('block_9', '>>')] };
  const back = parseConfigJson(generateConfigJson(cfg));
  assert.equal(back.segments.length, 1);
  assert.equal(back.segments[0].source.value, '>>');
});

// ---- display forms, meter colours and settings ----

test('display forms and meter colours survive the CFG round-trip', () => {
  const cfg = configOf(['ctx_used', 'limit_5h']);
  cfg.segments[0] = { ...cfg.segments[0], widget: 'bar', barStyle: 'smooth', cells: 12 };
  cfg.segments[1] = { ...cfg.segments[1], widget: 'pace' };
  cfg.meterTrack = '#111111';
  cfg.meterElapsed = '#222222';
  const back = parseAnyConfig(generateScript(cfg));
  assert.equal(back.segments[0].widget, 'bar');
  assert.equal(back.segments[0].barStyle, 'smooth');
  assert.equal(back.segments[0].cells, 12);
  assert.equal(back.segments[1].window, 'five_hour');
  assert.equal(back.meterTrack, '#111111');
  assert.equal(back.meterElapsed, '#222222');
});

test('a meter colour that is not a plain hex falls back to the default', () => {
  const back = parseConfigJson(JSON.stringify({ segments: [{ id: 'model' }], meterTrack: 'red;x' }));
  assert.match(back.meterTrack, /^#[0-9a-f]{6}$/);
});

test('a script with the old repo format is upgraded when read back', () => {
  const cfg = configOf(['repo']);
  cfg.segments[0] = { ...cfg.segments[0], format: { type: 'text' } };
  const back = parseAnyConfig(generateScript(cfg));
  assert.equal(back.segments[0].format.type, 'repo');
});

test('the settings snippet asks for a timer only when something counts down', () => {
  const still = JSON.parse(generateSettingsSnippet('C:/x/statusline.js', 'windows', configOf(['model'])));
  assert.equal(still.statusLine.refreshInterval, undefined);
  for (const id of ['limit_5h_reset', 'cache_timer', 'weekly_even_burn', 'run_out']) {
    const ticking = JSON.parse(generateSettingsSnippet('C:/x/statusline.js', 'windows', configOf([id])));
    assert.equal(ticking.statusLine.refreshInterval, 10, id);
  }
  const paced = configOf(['limit_7d']);
  paced.segments[0].widget = 'pace';
  assert.equal(JSON.parse(generateSettingsSnippet('C:/x/s.js', 'windows', paced)).statusLine.refreshInterval, 10);
});

test('the settings snippet hides the built-in vim indicator when the line shows it', () => {
  const parsed = JSON.parse(generateSettingsSnippet('C:/x/statusline.js', 'windows', configOf(['vim_mode'])));
  assert.equal(parsed.statusLine.hideVimModeIndicator, true);
});

test('the prompt describes graphs and the newer payload fields', () => {
  const cfg = configOf(['ctx_used', 'limit_7d']);
  cfg.segments[0].widget = 'bar';
  cfg.segments[1].widget = 'pace';
  const prompt = generatePrompt(cfg, { lang: 'en' });
  assert.match(prompt, /`shapes` bar of 8 cells/);
  assert.match(prompt, /pace bar over `rate_limits.seven_day`/);
  assert.match(prompt, /spend_limit/);
  assert.match(prompt, /"refreshInterval": 10/);
});

// ---- limit log ----

const logDir = () => mkdtempSync(join(tmpdir(), 'sl-log-'));
const withLog = (ids, path) => ({ ...configOf(ids), usageLog: path });
const readLines = file => readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));

test('the limit log writes the line format the usage dashboard reads', () => {
  const file = join(logDir(), 'usage-log.jsonl');
  run(generateScript(withLog(['model'], file)), payloadText, { SL_NOW: String(FROZEN_NOW) });
  run(generateScript(withLog(['model'], file)), payloadText, { SL_NOW: String(FROZEN_NOW) });
  const lines = readLines(file);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0], {
    ts: FROZEN_NOW,
    five: { p: 1.2, r: 1786460040 },
    seven: { p: 32.4, r: 1786788000 },
    model: 'Opus 5',
    ctx: 10.4,
    repo: { host: 'github.com', owner: 'example', name: 'statusline' },
    v: '2.1.311',
    spend: { p: 38, r: 1787900000 }
  });
});

test('the limit log leaves out fields the payload lacks instead of writing null', () => {
  const file = join(logDir(), 'usage-log.jsonl');
  const bare = JSON.stringify({ rate_limits: { seven_day: { used_percentage: 5, resets_at: 1786788000 } } });
  run(generateScript(withLog(['model'], file)), bare, { SL_NOW: String(FROZEN_NOW) });
  const [line] = readLines(file);
  assert.deepEqual(Object.keys(line), ['ts', 'five', 'seven', 'repo']);
  assert.equal(line.five, null);
});

test('without rate limits, or with the log off, nothing is written', () => {
  const dir = logDir();
  const file = join(dir, 'usage-log.jsonl');
  run(generateScript(withLog(['model'], file)), JSON.stringify({ model: { display_name: 'x' } }));
  run(generateScript(withLog(['model'], false)), payloadText);
  assert.equal(existsSync(file), false);
});

test('the limit log does not change what the script prints', () => {
  const file = join(logDir(), 'usage-log.jsonl');
  const cfg = withLog(REFERENCE_ORDER, file);
  assert.equal(
    run(generateScript(cfg), payloadText, { SL_NOW: String(FROZEN_NOW) }),
    renderAnsi(cfg, payload, FROZEN_NOW) + '\n'
  );
});

test('a full log is rotated to .1.jsonl before the next line', () => {
  const file = join(logDir(), 'usage-log.jsonl');
  writeFileSync(file, 'x'.repeat(5 * 1024 * 1024 + 10));
  run(generateScript(withLog(['model'], file)), payloadText);
  assert.equal(readLines(file).length, 1);
  assert.ok(existsSync(file.replace(/\.jsonl$/, '.1.jsonl')));
});

test('a leading tilde means the home directory, and missing folders are created', () => {
  const home = logDir();
  run(generateScript(withLog(['model'], '~/.claude/usage-log.jsonl')), payloadText,
    { HOME: home, USERPROFILE: home });
  assert.equal(readLines(join(home, '.claude', 'usage-log.jsonl')).length, 1);
});

test('a log that cannot be written never blanks the status line', () => {
  const dir = logDir();
  // A directory where the file should be makes every write fail.
  const file = join(dir, 'blocked.jsonl');
  mkdirSync(file);
  const out = run(generateScript(withLog(['model'], file)), payloadText);
  assert.match(out, /Opus 5/);
});

test('the log setting survives the round-trip and true means the default file', () => {
  const back = parseAnyConfig(generateScript(withLog(['model'], '~/logs/limits.jsonl')));
  assert.equal(back.usageLog, '~/logs/limits.jsonl');
  assert.equal(parseConfigJson(JSON.stringify({ segments: [{ id: 'model' }], usageLog: true })).usageLog,
    '~/.claude/usage-log.jsonl');
  assert.equal(parseConfigJson(JSON.stringify({ segments: [{ id: 'model' }] })).usageLog, false);
});

test('the prompt asks for the log only when it is on', () => {
  assert.match(generatePrompt(withLog(['model'], '~/x.jsonl'), { lang: 'en' }), /## Limit log[\s\S]*~\/x\.jsonl/);
  assert.doesNotMatch(generatePrompt(configOf(['model']), { lang: 'en' }), /Limit log/);
});
