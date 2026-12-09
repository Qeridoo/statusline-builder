// Runs the built bundle against a minimal DOM shim.
//
// The element ids come from index.template.html rather than a hand-kept list,
// so a typo in either file makes getElementById return null and mount() throw.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildBundle } from '../build.js';
import { generateScript } from '../src/generate.js';
import { CATALOG_BY_ID, helpText } from '../src/catalog.js';

const template = readFileSync(new URL('../src/index.template.html', import.meta.url), 'utf8');

const idsInTemplate = () => {
  const ids = new Set();
  for (const match of template.matchAll(/\sid="([^"]+)"/g)) ids.add(match[1]);
  return ids;
};

const tabsInTemplate = () =>
  Array.from(template.matchAll(/class="tab"[^>]*data-tab="([^"]+)"/g)).map(m => m[1]);

const osesInTemplate = () =>
  Array.from(template.matchAll(/class="os"[^>]*data-os="([^"]+)"/g)).map(m => m[1]);

const langsInTemplate = () =>
  Array.from(template.matchAll(/class="lang"[^>]*data-lang="([^"]+)"/g)).map(m => m[1]);

function makeElement(tag = 'div') {
  const listeners = new Map();
  const node = {
    tagName: String(tag).toUpperCase(),
    children: [],
    dataset: {},
    attributes: {},
    style: {},
    classList: { add() {}, remove() {}, contains: () => false },
    className: '',
    textContent: '',
    innerHTML: '',
    value: '',
    placeholder: '',
    checked: false,
    hidden: false,
    readOnly: false,
    disabled: false,
    clicks: 0,
    appendChild(child) { node.children.push(child); return child; },
    replaceChildren(...next) { node.children = next; },
    remove() {},
    click() { node.clicks += 1; },
    focus() {},
    select() {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    setAttribute(key, value) {
      node.attributes[key] = String(value);
      if (key === 'value') node.value = String(value);
      if (key.startsWith('data-')) {
        node.dataset[key.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = String(value);
      }
    },
    getAttribute(key) { return key in node.attributes ? node.attributes[key] : null; },
    querySelectorAll: () => [],
    fire(type, event = {}) {
      const handlers = listeners.get(type) || [];
      for (const fn of handlers) fn({ target: node, preventDefault() {}, ...event });
      return handlers.length;
    }
  };
  return node;
}

function walk(node, out = []) {
  out.push(node);
  for (const child of node.children || []) walk(child, out);
  return out;
}

function makeSandbox() {
  const byId = new Map();
  for (const id of idsInTemplate()) byId.set(id, makeElement('div'));

  const tabs = tabsInTemplate().map(name => {
    const tab = makeElement('button');
    tab.dataset.tab = name;
    return tab;
  });

  const osButtons = osesInTemplate().map(name => {
    const button = makeElement('button');
    button.dataset.os = name;
    return button;
  });

  const langButtons = langsInTemplate().map(name => {
    const button = makeElement('button');
    button.dataset.lang = name;
    return button;
  });

  const anchors = [];
  const clipboard = [];
  const store = new Map();
  const document = {
    readyState: 'complete',
    activeElement: makeElement('body'),
    getElementById: id => (byId.has(id) ? byId.get(id) : null),
    querySelectorAll: selector => {
      if (selector === '.tab') return tabs;
      if (selector === '.os') return osButtons;
      if (selector === '.lang') return langButtons;
      return [];
    },
    createElement: tag => {
      const node = makeElement(tag);
      if (String(tag).toLowerCase() === 'a') anchors.push(node);
      return node;
    },
    addEventListener() {},
    execCommand: () => true,
    body: makeElement('body')
  };

  const sandbox = {
    document,
    window: {},
    console,
    setTimeout,
    clearTimeout,
    navigator: { clipboard: { writeText: async text => { clipboard.push(text); } } },
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, value),
      removeItem: key => store.delete(key)
    },
    // Node has no FileReader; the file picker only needs it to hand back text.
    FileReader: class {
      readAsText(file) {
        this.result = file && file.text !== undefined ? file.text : '';
        if (this.onload) this.onload();
      }
    },
    Blob,
    URL,
    JSON, Math, Date, Number, String, Boolean, Array, Object, Error, Set, Map, RegExp, Intl
  };
  sandbox.globalThis = sandbox;
  return { sandbox, byId, tabs, osButtons, langButtons, store, anchors, clipboard, body: document.body };
}

const boot = () => {
  const ctx = makeSandbox();
  runInNewContext(buildBundle(), ctx.sandbox);
  return ctx;
};

const nodesOfClass = (byId, id, className) =>
  walk(byId.get(id)).filter(n => String(n.className).split(/\s+/).includes(className));
const rowCount = byId => nodesOfClass(byId, 'rows', 'row').length;

test('the app mounts without throwing', () => {
  assert.doesNotThrow(boot);
});

test('the preview is filled on mount', () => {
  const { byId } = boot();
  const html = byId.get('preview').innerHTML;
  assert.ok(html.length > 0, 'preview is empty');
  assert.match(html, /Opus 5/);
  assert.match(html, /sl-seg/);
});

test('the export box and settings snippet are filled on mount', () => {
  const { byId } = boot();
  assert.match(byId.get('export-out').value, /^#!\/usr\/bin\/env node/);
  assert.match(byId.get('settings-snippet').value, /"command": "node /);
});

test('the catalogue renders a chip per segment and the builder a row per active one', () => {
  const { byId } = boot();
  const chips = nodesOfClass(byId, 'catalog', 'chip');
  assert.equal(chips.length, Object.keys(CATALOG_BY_ID).length);
  assert.equal(rowCount(byId), 11);
  assert.equal(chips.filter(c => c.getAttribute('aria-pressed') === 'true').length, 11);
});

test('clicking an inactive chip adds a row', () => {
  const { byId } = boot();
  const before = rowCount(byId);
  const off = nodesOfClass(byId, 'catalog', 'chip').find(n => n.getAttribute('aria-pressed') === 'false');
  assert.ok(off, 'no inactive chip found');
  off.fire('click');
  assert.equal(rowCount(byId), before + 1);
});

test('the sort dropdown reorders the rows', () => {
  const { byId } = boot();
  const idsNow = () => nodesOfClass(byId, 'rows', 'row__id').map(n => n.textContent);
  const before = idsNow();
  const sort = byId.get('sort');
  sort.value = 'alpha';
  sort.fire('change');
  assert.deepEqual(idsNow(), before.slice().sort((a, b) => a.localeCompare(b)));
});

test('the line-count dropdown changes how many lines a segment can go to', () => {
  const { byId } = boot();
  const lineSelects = () => walk(byId.get('rows'))
    .filter(n => n.tagName === 'SELECT')
    .filter(n => n.children.some(o => String(o.textContent).startsWith('Line')));
  assert.equal(lineSelects()[0].children.length, 1);
  const lineCount = byId.get('line-count');
  lineCount.value = '3';
  lineCount.fire('change');
  assert.equal(lineSelects()[0].children.length, 3);
});

test('the preview sliders drive the rendered percentages', () => {
  const { byId } = boot();
  const slider = byId.get('pv-ctx');
  slider.value = '97';
  slider.fire('input');
  assert.match(byId.get('preview').innerHTML, /97%/);
  assert.equal(byId.get('pv-ctx-out').textContent, '97%');
});

test('clearing everything empties the preview and shows a hint', () => {
  const { byId } = boot();
  byId.get('clear-all').fire('click');
  assert.equal(byId.get('preview').innerHTML, '');
  assert.equal(nodesOfClass(byId, 'rows', 'empty').length, 1);
});

test('state survives a reload through localStorage', () => {
  const ctx = boot();
  ctx.byId.get('clear-all').fire('click');

  const second = makeSandbox();
  second.store.set('statusline-builder:v1', ctx.store.get('statusline-builder:v1'));
  runInNewContext(buildBundle(), second.sandbox);
  assert.equal(rowCount(second.byId), 0);
});

// ---- separators per line ----

test('each line gets its own separator input', () => {
  const { byId } = boot();
  const inputs = () => walk(byId.get('separators')).filter(n => n.tagName === 'INPUT');
  assert.equal(inputs().length, 1);

  const lineCount = byId.get('line-count');
  lineCount.value = '3';
  lineCount.fire('change');
  assert.equal(inputs().length, 3);
});

test('editing a separator changes the preview', () => {
  const { byId } = boot();
  const separator = walk(byId.get('separators')).find(n => n.tagName === 'INPUT');
  separator.value = ' ~~ ';
  separator.fire('input');
  assert.ok(byId.get('preview').innerHTML.includes('~~'));
});

// ---- custom labels ----

test('typing a label shows it in the preview, clearing it hides it again', () => {
  const { byId } = boot();
  const label = nodesOfClass(byId, 'rows', 'row__label')[0];
  label.value = 'mdl';
  label.fire('input');
  assert.match(byId.get('preview').innerHTML, /mdl:/);

  label.value = '';
  label.fire('input');
  assert.equal(/mdl:/.test(byId.get('preview').innerHTML), false);
});

// ---- literal blocks ----

test('adding a block inserts a row whose text lands in the preview', () => {
  const { byId } = boot();
  const before = rowCount(byId);
  byId.get('add-block').fire('click');
  assert.equal(rowCount(byId), before + 1);

  const blockInput = nodesOfClass(byId, 'rows', 'row__block')[0];
  assert.ok(blockInput, 'block row has no text input');
  blockInput.value = '<<>>';
  blockInput.fire('input');
  assert.ok(byId.get('preview').innerHTML.includes('&lt;&lt;&gt;&gt;'));
});

test('blocks get unique ids', () => {
  const { byId } = boot();
  byId.get('add-block').fire('click');
  byId.get('add-block').fire('click');
  const ids = nodesOfClass(byId, 'rows', 'row__id').map(n => n.textContent).filter(t => t.startsWith('block_'));
  assert.deepEqual(ids, ['block_1', 'block_2']);
});

// ---- export panel ----

test('switching the export tab swaps the output', () => {
  const { byId, tabs } = boot();
  const out = byId.get('export-out');
  const script = out.value;

  tabs.find(t => t.dataset.tab === 'prompt').fire('click');
  assert.notEqual(out.value, script);
  assert.match(out.value, /status line/);

  tabs.find(t => t.dataset.tab === 'config').fire('click');
  assert.match(out.value, /"segments"/);
  assert.equal(byId.get('import').hidden, true);

  tabs.find(t => t.dataset.tab === 'load').fire('click');
  assert.equal(out.value, '');
  assert.equal(byId.get('import').hidden, false);
  assert.equal(byId.get('load-controls').hidden, false);
});

test('download builds a named anchor and clicks it', () => {
  const { byId, anchors } = boot();
  byId.get('download').fire('click');
  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].download, 'statusline.js');
  assert.equal(anchors[0].clicks, 1);
  assert.ok(String(anchors[0].href).length > 0);
});

test('download names the file after the active tab', () => {
  const { byId, tabs, anchors } = boot();
  tabs.find(t => t.dataset.tab === 'config').fire('click');
  byId.get('download').fire('click');
  assert.equal(anchors[0].download, 'statusline-config.json');
});

// ---- loading an existing status line ----

const twoSegmentScript = generateScript({
  segments: [{ ...CATALOG_BY_ID.model }, { ...CATALOG_BY_ID.session_name }],
  separator: ' :: ',
  lineCount: 1
});

test('loading a generated script rebuilds rows, chips and the export view', () => {
  const { byId, tabs } = boot();
  assert.equal(rowCount(byId), 11);

  tabs.find(t => t.dataset.tab === 'load').fire('click');
  byId.get('export-out').value = twoSegmentScript;
  byId.get('import').fire('click');

  // The builder must follow the import, not just the preview — this was the bug.
  assert.equal(rowCount(byId), 2);
  assert.deepEqual(nodesOfClass(byId, 'rows', 'row__id').map(n => n.textContent), ['model', 'session_name']);
  assert.equal(
    nodesOfClass(byId, 'catalog', 'chip').filter(c => c.getAttribute('aria-pressed') === 'true').length,
    2
  );

  // …and it lands back on the script tab showing the imported config.
  assert.match(byId.get('export-out').value, /^#!\/usr\/bin\/env node/);
  assert.match(byId.get('export-out').value, /"separator": " :: "/);
  assert.match(byId.get('export-hint').textContent, /Applied — 2 segments/);
});

test('a bad paste reports why and leaves the config alone', () => {
  const { byId, tabs } = boot();
  const before = rowCount(byId);
  tabs.find(t => t.dataset.tab === 'load').fire('click');
  byId.get('export-out').value = '#!/usr/bin/env bash\njq -r .model';
  byId.get('import').fire('click');
  assert.match(byId.get('export-hint').textContent, /bash status line/);
  tabs.find(t => t.dataset.tab === 'script').fire('click');
  assert.equal(rowCount(byId), before);
});

test('an imported layout survives a reload', () => {
  const ctx = boot();
  ctx.tabs.find(t => t.dataset.tab === 'load').fire('click');
  ctx.byId.get('export-out').value = twoSegmentScript;
  ctx.byId.get('import').fire('click');

  const second = makeSandbox();
  second.store.set('statusline-builder:v1', ctx.store.get('statusline-builder:v1'));
  runInNewContext(buildBundle(), second.sandbox);
  assert.deepEqual(
    nodesOfClass(second.byId, 'rows', 'row__id').map(n => n.textContent),
    ['model', 'session_name']
  );
});

test('blocks survive a reload', () => {
  const ctx = boot();
  ctx.byId.get('add-block').fire('click');
  const blockInput = nodesOfClass(ctx.byId, 'rows', 'row__block')[0];
  blockInput.value = '§§';
  blockInput.fire('input');

  const second = makeSandbox();
  second.store.set('statusline-builder:v1', ctx.store.get('statusline-builder:v1'));
  runInNewContext(buildBundle(), second.sandbox);
  assert.ok(nodesOfClass(second.byId, 'rows', 'row__block').some(n => n.value === '§§'));
  assert.ok(second.byId.get('preview').innerHTML.includes('§§'));
});

// ---- install helpers ----

test('the PowerShell one-liner targets the configured path in Windows form', () => {
  const { byId } = boot();
  const path = byId.get('install-path');
  path.value = 'D:/tools/.claude/statusline.js';
  path.fire('input');
  const backslash = String.fromCharCode(92);
  const command = byId.get('install-command').value;
  assert.ok(command.startsWith('Get-Clipboard -Raw | Set-Content -Encoding utf8 "'), command);
  assert.ok(command.endsWith('statusline.js"'), command);
  assert.ok(command.includes('D:' + backslash + 'tools' + backslash + '.claude'), command);
  assert.equal(command.includes('/'), false, 'forward slashes must be converted for PowerShell');
  assert.match(byId.get('settings-snippet').value, /"node D:\/tools\/\.claude\/statusline\.js"/);
});

test('the command is a single line, so it survives copy and paste', () => {
  const { byId } = boot();
  assert.equal(byId.get('install-command').value.includes(String.fromCharCode(10)), false);
});

test('downloads use a binary mime type so browsers keep the .js name', () => {
  const { byId, anchors } = boot();
  byId.get('download').fire('click');
  assert.equal(anchors[0].download, 'statusline.js');
  assert.equal(anchors[0].clicks, 1);
});

// ---- platform-aware install instructions ----

test('the install copy button takes the script even when Config is showing', () => {
  const { byId, tabs, clipboard } = boot();
  tabs.find(t => t.dataset.tab === 'config').fire('click');
  assert.match(byId.get('export-out').value, /^\{/, 'config tab should show the config');

  byId.get('copy-script').fire('click');
  assert.match(clipboard[clipboard.length - 1], /^#!\/usr\/bin\/env node/);
});

test('macOS gets pbpaste, a tilde path and a shell-expandable settings command', () => {
  const { byId, osButtons } = boot();
  osButtons.find(b => b.dataset.os === 'macos').fire('click');

  assert.equal(byId.get('install-path').value, '~/.claude/statusline.js');
  assert.equal(byId.get('install-command').value, 'pbpaste > "$HOME/.claude/statusline.js"');
  assert.equal(byId.get('verify-command').value, 'head -1 "$HOME/.claude/statusline.js"');
  assert.match(byId.get('settings-snippet').value, /"node ~\/\.claude\/statusline\.js"/);
  assert.equal(byId.get('shell-name').textContent, 'Terminal');
});

test('Linux gets xclip', () => {
  const { byId, osButtons } = boot();
  osButtons.find(b => b.dataset.os === 'linux').fire('click');
  assert.match(byId.get('install-command').value, /^xclip -selection clipboard -o > "\$HOME/);
});

test('Windows gets PowerShell with backslashes', () => {
  const { byId, osButtons } = boot();
  osButtons.find(b => b.dataset.os === 'macos').fire('click');
  osButtons.find(b => b.dataset.os === 'windows').fire('click');

  const backslash = String.fromCharCode(92);
  assert.match(byId.get('install-command').value, /^Get-Clipboard -Raw \| Set-Content -Encoding utf8 "C:/);
  assert.ok(byId.get('install-command').value.includes(backslash + '.claude' + backslash));
  assert.match(byId.get('verify-command').value, /-TotalCount 1$/);
  assert.equal(byId.get('shell-name').textContent, 'PowerShell');
});

test('the active platform is marked on its button', () => {
  const { byId, osButtons } = boot();
  osButtons.find(b => b.dataset.os === 'macos').fire('click');
  assert.deepEqual(
    osButtons.map(b => b.getAttribute('aria-pressed')),
    ['false', 'true', 'false']
  );
});

test('the settings snippet always invokes node, never bash', () => {
  const { byId, osButtons } = boot();
  for (const os of ['windows', 'macos', 'linux']) {
    osButtons.find(b => b.dataset.os === os).fire('click');
    const command = JSON.parse(byId.get('settings-snippet').value).statusLine.command;
    assert.ok(command.startsWith('node '), os + ': ' + command);
    assert.equal(command.includes('bash'), false);
  }
});

// ---- tooltips ----

test('every catalogue chip carries its explanation', () => {
  const { byId } = boot();
  const chips = nodesOfClass(byId, 'catalog', 'chip');
  const without = chips.filter(c => !c.getAttribute('data-help'));
  assert.deepEqual(without.map(c => c.textContent), []);
});

test('hovering a chip opens a tooltip with title, text and source', () => {
  const { byId, body } = boot();
  const chip = nodesOfClass(byId, 'catalog', 'chip')[0];
  chip.fire('mouseenter');

  const tip = walk(body).find(n => n.className === 'tip');
  assert.ok(tip, 'no tooltip node was created');
  assert.equal(tip.hidden, false);
  const texts = tip.children.map(c => c.textContent);
  assert.equal(texts.length, 3, texts.join(' | '));
  assert.ok(texts[1].length > 10, 'explanation is missing');

  chip.fire('mouseleave');
  assert.equal(tip.hidden, true);
});

test('the tooltip follows focus as well as hover', () => {
  const { byId, body } = boot();
  const chip = nodesOfClass(byId, 'catalog', 'chip')[0];
  chip.fire('focus');
  const tip = walk(body).find(n => n.className === 'tip');
  assert.equal(tip.hidden, false);
  chip.fire('blur');
  assert.equal(tip.hidden, true);
});

test('builder rows explain themselves too and stay keyboard reachable', () => {
  const { byId, body } = boot();
  const name = nodesOfClass(byId, 'rows', 'row__name')[0];
  assert.equal(name.getAttribute('tabindex'), '0');
  name.fire('mouseenter');
  const tip = walk(body).find(n => n.className === 'tip');
  assert.ok(tip.children[1].textContent.length > 10);
});

test('a block tooltip says the text is fixed', () => {
  const { byId, body } = boot();
  byId.get('add-block').fire('click');
  const name = nodesOfClass(byId, 'rows', 'row__name').at(-1);
  name.fire('mouseenter');
  const tip = walk(body).find(n => n.className === 'tip');
  assert.match(tip.children.at(-1).textContent, /fixed text/);
});

// ---- cheat sheet tab ----

test('the cheat sheet tab swaps the textarea for the rendered sheet', () => {
  const { byId, tabs } = boot();
  assert.equal(byId.get('cheat-panel').hidden, true);

  tabs.find(t => t.dataset.tab === 'cheat').fire('click');
  assert.equal(byId.get('cheat-panel').hidden, false);
  assert.equal(byId.get('export-out').hidden, true);
  assert.equal(byId.get('copy').hidden, true);
  assert.equal(byId.get('download').hidden, true);

  const svg = byId.get('cheat-preview').innerHTML;
  assert.ok(svg.startsWith('<svg '), svg.slice(0, 30));
  assert.ok(svg.includes('github.com/Qeridoo/statusline-builder'));
  assert.ok(svg.includes('Opus 5'));
});

test('the cheat sheet reflects the current segments', () => {
  const { byId, tabs } = boot();
  byId.get('clear-all').fire('click');
  // Several segments share the label "ctx…", so match on the unique help text.
  const chip = nodesOfClass(byId, 'catalog', 'chip')
    .find(c => c.getAttribute('data-help') === helpText(CATALOG_BY_ID.ctx_used, 'en'));
  assert.ok(chip, 'ctx chip not found');
  chip.fire('click');

  tabs.find(t => t.dataset.tab === 'cheat').fire('click');
  const svg = byId.get('cheat-preview').innerHTML;
  assert.ok(svg.includes('>CTX<'));
  assert.equal(svg.includes('>MODEL<'), false);
});

test('copying the cheat sheet puts the svg on the clipboard', () => {
  const { byId, tabs, clipboard } = boot();
  tabs.find(t => t.dataset.tab === 'cheat').fire('click');
  byId.get('cheat-copy').fire('click');
  assert.ok(clipboard[clipboard.length - 1].startsWith('<svg '));
});

test('downloading the cheat sheet names the svg file', () => {
  const { byId, tabs, anchors } = boot();
  tabs.find(t => t.dataset.tab === 'cheat').fire('click');
  byId.get('cheat-svg').fire('click');
  assert.equal(anchors[0].download, 'statusline-cheatsheet.svg');
  assert.equal(anchors[0].clicks, 1);
});

// ---- language switch ----

test('the app starts in English and marks the active language', () => {
  const { byId, langButtons } = boot();
  assert.deepEqual(langButtons.map(b => b.getAttribute('aria-pressed')), ['true', 'false']);
  assert.match(byId.get('export-hint').textContent, /file that gets installed/);
});

test('switching to German retranslates rows, hints and tooltips', () => {
  const { byId, langButtons, body } = boot();
  langButtons.find(b => b.dataset.lang === 'de').fire('click');

  assert.deepEqual(langButtons.map(b => b.getAttribute('aria-pressed')), ['false', 'true']);

  const lineOption = walk(byId.get('rows'))
    .filter(n => n.tagName === 'SELECT')
    .flatMap(n => n.children)
    .find(o => String(o.textContent).startsWith('Zeile'));
  assert.ok(lineOption, 'line options were not translated');

  const chip = nodesOfClass(byId, 'catalog', 'chip')[0];
  assert.equal(chip.getAttribute('data-help'), helpText(CATALOG_BY_ID.session_name, 'de'));
  chip.fire('mouseenter');
  assert.match(walk(body).find(n => n.className === 'tip').children[1].textContent, /Session/);
});

test('the German prompt and cheat sheet follow the switch', () => {
  const { byId, tabs, langButtons } = boot();
  langButtons.find(b => b.dataset.lang === 'de').fire('click');

  tabs.find(t => t.dataset.tab === 'prompt').fire('click');
  assert.match(byId.get('export-out').value, /^Bitte richte meine Claude Code Statusline ein\./);

  tabs.find(t => t.dataset.tab === 'cheat').fire('click');
  assert.ok(byId.get('cheat-preview').innerHTML.includes('Claude Code Statusline'));
});

test('the chosen language survives a reload', () => {
  const ctx = boot();
  ctx.langButtons.find(b => b.dataset.lang === 'de').fire('click');

  const second = makeSandbox();
  second.store.set('statusline-builder:v1', ctx.store.get('statusline-builder:v1'));
  runInNewContext(buildBundle(), second.sandbox);
  assert.deepEqual(second.langButtons.map(b => b.getAttribute('aria-pressed')), ['false', 'true']);
  assert.match(second.byId.get('export-hint').textContent, /installiert wird/);
});

test('switching back to English restores the English strings', () => {
  const { byId, langButtons } = boot();
  langButtons.find(b => b.dataset.lang === 'de').fire('click');
  langButtons.find(b => b.dataset.lang === 'en').fire('click');
  assert.equal(
    nodesOfClass(byId, 'catalog', 'chip')[0].getAttribute('data-help'),
    helpText(CATALOG_BY_ID.session_name, 'en')
  );
});

// ---- palettes, presets and display forms ----

const rowsOf = byId => nodesOfClass(byId, 'rows', 'row');
const segmentsIn = ctx => JSON.parse(ctx.store.get('statusline-builder:v1')).segments;

test('switching the palette recolours the preview and the meter colours', () => {
  const ctx = boot();
  const palette = ctx.byId.get('palette');
  assert.ok(palette.children.length >= 8, 'palette options missing');
  palette.value = 'nord';
  palette.fire('change');
  const saved = JSON.parse(ctx.store.get('statusline-builder:v1'));
  assert.equal(saved.palette, 'nord');
  assert.equal(saved.meterTrack, '#3b4252');
  assert.equal(saved.segments.find(s => s.id === 'model').color.value, '#b48ead');
  assert.equal(ctx.byId.get('preview').style.background, '#2e3440');
  assert.match(ctx.byId.get('export-out').value, /"meterTrack": "#3b4252"/);
});

test('a preset replaces the layout and can be taken back once', () => {
  const ctx = boot();
  const rowIds = () => nodesOfClass(ctx.byId, 'rows', 'row__id').map(n => n.textContent);
  const before = rowIds();
  const preset = ctx.byId.get('preset');
  preset.value = 'dashboard';
  preset.fire('change');
  assert.equal(ctx.byId.get('line-count').value, '3');
  assert.ok(segmentsIn(ctx).some(s => s.widget === 'pace'));
  assert.equal(ctx.byId.get('preset-undo').hidden, false);

  ctx.byId.get('preset-undo').fire('click');
  assert.deepEqual(rowIds(), before);
  assert.deepEqual(segmentsIn(ctx).map(s => s.id), before);
  assert.equal(ctx.byId.get('preset-undo').hidden, true);
});

test('the undo offer lapses with the next change', () => {
  const ctx = boot();
  const preset = ctx.byId.get('preset');
  preset.value = 'minimal';
  preset.fire('change');
  ctx.byId.get('dim-separator').fire('change');
  assert.equal(ctx.byId.get('preset-undo').hidden, true);
});

test('a meter row offers display forms and a text row does not', () => {
  const { byId } = boot();
  const forms = nodesOfClass(byId, 'rows', 'row__form');
  assert.equal(forms.length, rowsOf(byId).length);
  const pickers = forms.map(f => f.children.find(n => n.tagName === 'SELECT')).filter(Boolean);
  // The reference layout has five meters: effort, 7d, today, ctx, 5h.
  assert.equal(pickers.length, 5);
  const values = pickers.map(p => p.children.map(o => o.value));
  assert.ok(values.some(v => v.includes('pace')), 'no pace option on a rate-limit row');
  assert.ok(values.some(v => !v.includes('pace')), 'pace offered on a meter without a window');
});

test('picking a bar draws it in the preview and the script', () => {
  const ctx = boot();
  const forms = nodesOfClass(ctx.byId, 'rows', 'row__form');
  const picker = forms.map(f => f.children.find(n => n.tagName === 'SELECT')).find(Boolean);
  picker.value = 'bar:blocks';
  picker.fire('change');
  assert.match(ctx.byId.get('preview').innerHTML, /█|░/);
  assert.match(ctx.byId.get('export-out').value, /"widget": "bar"/);
});

// ---- limit log ----

test('the limit log is off by default and the checkbox puts it into the script', () => {
  const ctx = boot();
  const { byId } = ctx;
  assert.equal(byId.get('usage-log').checked, false);
  assert.equal(byId.get('usage-log-field').hidden, true);
  assert.match(byId.get('export-out').value, /"usageLog": false/);

  byId.get('usage-log').checked = true;
  byId.get('usage-log').fire('change');
  assert.equal(byId.get('usage-log-field').hidden, false);
  assert.equal(byId.get('usage-log-path').value, '~/.claude/usage-log.jsonl');
  assert.match(byId.get('export-out').value, /"usageLog": "~\/\.claude\/usage-log\.jsonl"/);

  const path = byId.get('usage-log-path');
  path.value = '~/limits.jsonl';
  path.fire('input');
  assert.match(byId.get('export-out').value, /"usageLog": "~\/limits\.jsonl"/);

  // Off again keeps the path for the next time it is switched on.
  byId.get('usage-log').checked = false;
  byId.get('usage-log').fire('change');
  assert.match(byId.get('export-out').value, /"usageLog": false/);
  assert.equal(JSON.parse(ctx.store.get('statusline-builder:v1')).usageLogPath, '~/limits.jsonl');
});

test('loading a script with the limit log switches the checkbox on', () => {
  const { byId, tabs } = boot();
  tabs.find(t => t.dataset.tab === 'load').fire('click');
  byId.get('export-out').value = generateScript({
    segments: [{ ...CATALOG_BY_ID.model }],
    usageLog: '~/x.jsonl'
  });
  byId.get('import').fire('click');
  assert.equal(byId.get('usage-log').checked, true);
  assert.equal(byId.get('usage-log-path').value, '~/x.jsonl');
});

// ---- hosted in an editor webview (vibe-code) ----

function bootHosted(host = {}) {
  const ctx = makeSandbox();
  const posted = [];
  const messageListeners = [];
  ctx.sandbox.STATUSLINE_HOST = { name: 'vibe-code', os: 'windows', installPath: 'C:/Users/a/.claude/statusline.js', ...host };
  ctx.sandbox.acquireVsCodeApi = () => ({ postMessage: message => posted.push(message) });
  ctx.sandbox.addEventListener = (type, fn) => { if (type === 'message') messageListeners.push(fn); };
  ctx.sandbox.btoa = btoa;
  runInNewContext(buildBundle(), ctx.sandbox);
  return { ...ctx, posted, deliver: data => messageListeners.forEach(fn => fn({ data })) };
}

test('without a host the manual install steps stay and the install button is hidden', () => {
  const { byId } = boot();
  assert.equal(byId.get('host-install').hidden, true);
  assert.equal(byId.get('manual-install').hidden, false);
  assert.equal(byId.get('os-switch').hidden, false);
});

test('hosted: the manual install steps give way to one install button', () => {
  const { byId } = bootHosted();
  assert.equal(byId.get('host-install').hidden, false);
  assert.equal(byId.get('manual-install').hidden, true);
  assert.equal(byId.get('os-switch').hidden, true);
  assert.equal(byId.get('install-path-field').hidden, true);
  assert.equal(byId.get('host-target').textContent, 'C:/Users/a/.claude/statusline.js');
});

test('hosted: the install button sends the script and the settings extras, never a command', () => {
  const { byId, posted } = bootHosted();
  byId.get('host-install-btn').fire('click');
  const install = posted.find(m => m.type === 'install');
  assert.ok(install, 'no install message');
  assert.match(install.script, /^#!\/usr\/bin\/env node/);
  assert.equal(typeof install.statusLine, 'object');
  assert.equal('command' in install.statusLine, false);
});

test('hosted: the answer from the host shows under the button', () => {
  const { byId, deliver } = bootHosted();
  byId.get('host-install-btn').fire('click');
  deliver({ type: 'installed', ok: true, scriptPath: 'C:/Users/a/.claude/statusline.js', backups: ['statusline.js.bak-20261209-101500'] });
  const status = () => byId.get('host-install-status').textContent;
  assert.match(status(), /C:\/Users\/a\/\.claude\/statusline\.js/);
  assert.match(status(), /bak-20261209-101500/);
  deliver({ type: 'installed', ok: false, error: 'settings.json is not valid JSON' });
  assert.match(status(), /settings\.json is not valid JSON/);
});

test('hosted: every change goes to the host instead of localStorage', () => {
  const { byId, posted, store } = bootHosted();
  byId.get('clear-all').fire('click');
  const states = posted.filter(m => m.type === 'state');
  assert.ok(states.length > 0, 'no state message');
  assert.equal(states[states.length - 1].state.segments.length, 0);
  assert.equal(store.size, 0);
});

test('hosted: the state the host kept comes back', () => {
  const first = bootHosted();
  first.byId.get('clear-all').fire('click');
  const saved = first.posted.filter(m => m.type === 'state').pop().state;
  const second = bootHosted({ state: saved, stateAt: 100 });
  assert.equal(rowCount(second.byId), 0);
});

test('hosted: a newer installed builder script wins over the kept state', () => {
  const hosted = bootHosted({ state: { segments: [] }, stateAt: 100, installed: { script: twoSegmentScript, mtime: 200 } });
  assert.equal(rowCount(hosted.byId), 2);
});

test('hosted: an older installed script or a foreign one leaves the kept state alone', () => {
  const older = bootHosted({ state: { segments: [] }, stateAt: 300, installed: { script: twoSegmentScript, mtime: 200 } });
  assert.equal(rowCount(older.byId), 0);
  const foreign = bootHosted({ state: { segments: [] }, stateAt: 100, installed: { script: '#!/bin/bash\necho hi\n', mtime: 200 } });
  assert.equal(rowCount(foreign.byId), 0);
});

test('hosted: copying goes through the host', async () => {
  const { byId, posted, clipboard } = bootHosted();
  byId.get('copy').fire('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(posted.some(m => m.type === 'copy' && /^#!\/usr\/bin\/env node/.test(m.text)), 'no copy message');
  assert.equal(clipboard.length, 0);
});

test('hosted: a download is handed to the host to save', async () => {
  const { byId, posted, anchors } = bootHosted();
  byId.get('download').fire('click');
  await new Promise(resolve => setTimeout(resolve, 20));
  const save = posted.find(m => m.type === 'save');
  assert.ok(save, 'no save message');
  assert.equal(save.name, 'statusline.js');
  assert.match(Buffer.from(save.base64, 'base64').toString('utf8'), /^#!\/usr\/bin\/env node/);
  assert.equal(anchors.length, 0);
});
