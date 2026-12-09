// The host bridge: how the builder notices that an editor (vibe-code) hosts it,
// and what it sends there.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { hostInfo, postToHost, installMessage } from '../src/host.js';
import { CATALOG_BY_ID } from '../src/catalog.js';

const posted = [];

beforeEach(() => {
  delete globalThis.STATUSLINE_HOST;
  delete globalThis.acquireVsCodeApi;
  posted.length = 0;
});

const announce = host => {
  globalThis.STATUSLINE_HOST = host;
  globalThis.acquireVsCodeApi = () => ({ postMessage: message => posted.push(message) });
};

const configOf = ids => ({
  segments: ids.map(id => ({ ...CATALOG_BY_ID[id] })),
  separator: ' | ',
  dimSeparator: true,
  lineCount: 1
});

test('there is no host without STATUSLINE_HOST', () => {
  globalThis.acquireVsCodeApi = () => ({ postMessage: message => posted.push(message) });
  assert.equal(hostInfo(), null);
  assert.equal(postToHost({ type: 'state' }), false);
  assert.equal(posted.length, 0);
});

test('there is no host without a way to post to it', () => {
  globalThis.STATUSLINE_HOST = { name: 'vibe-code', os: 'windows' };
  assert.equal(hostInfo(), null);
});

test('hostInfo hands back what the host announced', () => {
  announce({
    name: 'vibe-code',
    os: 'macos',
    installPath: '/Users/a/.claude/statusline.js',
    state: { lineCount: 2 },
    stateAt: 5,
    installed: { script: '#!/usr/bin/env node', mtime: 9 }
  });
  assert.deepEqual(hostInfo(), {
    name: 'vibe-code',
    os: 'macos',
    installPath: '/Users/a/.claude/statusline.js',
    state: { lineCount: 2 },
    stateAt: 5,
    installed: { script: '#!/usr/bin/env node', mtime: 9 }
  });
});

test('hostInfo falls back for fields it cannot use', () => {
  announce({ os: 'beos', state: 'nope', stateAt: 'later', installed: { script: 42 } });
  assert.deepEqual(hostInfo(), {
    name: 'host',
    os: 'windows',
    installPath: '',
    state: null,
    stateAt: 0,
    installed: null
  });
});

test('postToHost delivers through acquireVsCodeApi', () => {
  announce({ name: 'vibe-code', os: 'windows' });
  assert.equal(postToHost({ type: 'copy', text: 'x' }), true);
  assert.deepEqual(posted, [{ type: 'copy', text: 'x' }]);
});

test('installMessage carries the script and only the statusLine extras', () => {
  const message = installMessage(configOf(['model', 'limit_5h_reset']), 'windows', 'C:/Users/a/.claude/statusline.js');
  assert.equal(message.type, 'install');
  assert.match(message.script, /^#!\/usr\/bin\/env node/);
  assert.match(message.script, /const CFG/);
  assert.deepEqual(message.statusLine, { refreshInterval: 10 });
});

test('installMessage asks to hide the vim indicator when the line shows the mode', () => {
  const message = installMessage(configOf(['model', 'vim_mode']), 'linux', '~/.claude/statusline.js');
  assert.deepEqual(message.statusLine, { hideVimModeIndicator: true });
});
