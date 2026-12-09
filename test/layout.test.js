// The install steps sit in wrappers that only the host mode needs. jsdom has
// no layout, so these pin the CSS that keeps the wrappers out of the way of
// the .install flex column (gap and align-self of the steps).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
const rule = selector => {
  const match = new RegExp(selector.replace(/[#.]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css);
  return match ? match[1] : '';
};

test('the manual install steps stay flex items of .install', () => {
  assert.match(rule('#manual-install'), /display:\s*contents/);
});

test('the host install block lays out like .install', () => {
  const body = rule('#host-install');
  assert.match(body, /display:\s*flex/);
  assert.match(body, /flex-direction:\s*column/);
  assert.match(body, /gap:\s*7px/);
});
