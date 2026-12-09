// The builder runs as a plain web page, or inside an editor that hosts it in a
// webview (vibe-code). A host announces itself by setting STATUSLINE_HOST
// before the bundle runs, and takes messages through acquireVsCodeApi(). With
// both in place the builder keeps its state with the host and installs through
// it; without them nothing here changes the page.

import { generateScript, generateSettingsSnippet } from './generate.js';

const HOST_OSES = ['windows', 'macos', 'linux'];
// The settings keys the builder decides on. The host builds the command itself.
const HOST_EXTRAS = ['refreshInterval', 'hideVimModeIndicator', 'padding'];

let hostApi = null;

export function hostInfo() {
  const raw = globalThis.STATUSLINE_HOST;
  if (!raw || typeof raw !== 'object' || typeof globalThis.acquireVsCodeApi !== 'function') return null;
  const installed = raw.installed && typeof raw.installed === 'object' && typeof raw.installed.script === 'string'
    ? { script: raw.installed.script, mtime: Number(raw.installed.mtime) || 0 }
    : null;
  return {
    name: typeof raw.name === 'string' && raw.name ? raw.name : 'host',
    os: HOST_OSES.indexOf(raw.os) !== -1 ? raw.os : 'windows',
    installPath: typeof raw.installPath === 'string' ? raw.installPath : '',
    state: raw.state && typeof raw.state === 'object' ? raw.state : null,
    stateAt: Number(raw.stateAt) || 0,
    installed
  };
}

// VS Code hands out its API once per page; a second call throws.
export function postToHost(message) {
  if (!hostInfo()) return false;
  if (!hostApi) hostApi = globalThis.acquireVsCodeApi();
  hostApi.postMessage(message);
  return true;
}

export function onHostMessage(fn) {
  if (!hostInfo() || typeof globalThis.addEventListener !== 'function') return;
  globalThis.addEventListener('message', event => {
    const data = event && event.data;
    if (data && typeof data === 'object' && typeof data.type === 'string') fn(data);
  });
}

export function installMessage(config, os, installPath) {
  const { statusLine } = JSON.parse(generateSettingsSnippet(installPath, os, config));
  const extras = {};
  for (const key of HOST_EXTRAS) {
    if (key in statusLine) extras[key] = statusLine[key];
  }
  return { type: 'install', script: generateScript(config), statusLine: extras };
}
