// Helpers for the e2e step scripts in this folder. A `script:` step runs on the
// computer that runs the tool-server, with the test's device in
// ARGENT_DEVICE_ID; these helpers drive that device through the argent CLI.

import { spawnSync } from 'node:child_process';

export function env(name, fallback) {
  const v = process.env[name];
  if (v == null || v === '') {
    if (fallback !== undefined) return fallback;
    throw new Error(`${name} is not set (set it in the step's env map)`);
  }
  return v;
}

export function deviceId() {
  return env('ARGENT_DEVICE_ID');
}

// The runner passes its Argent home as the ARGENT_E2E_HOME test var, so these
// calls reach the tool-server that runs the test (not the default one).
function argentEnv() {
  const home = process.env.ARGENT_E2E_HOME;
  return home ? { ...process.env, ARGENT_HOME_DIR: home } : process.env;
}

/** Runs `argent run <tool> --udid <device> ...` and returns its JSON result. */
export function argentTool(tool, args = {}) {
  const res = spawnSync(
    'argent',
    [
      'run',
      tool,
      '--json',
      '--args',
      JSON.stringify({ udid: deviceId(), ...args }),
    ],
    { encoding: 'utf8', env: argentEnv(), maxBuffer: 32 * 1024 * 1024 }
  );
  if (res.error) throw res.error;
  if (res.status !== 0)
    throw new Error(
      `argent run ${tool} failed (exit ${res.status}): ${(res.stderr || res.stdout).trim()}`
    );
  return JSON.parse(res.stdout);
}

/**
 * The lines of a `describe` result, without the test screen's `editor-status`
 * label: it repeats the text before the caret, so a check of the text on screen
 * would find it there too.
 */
export function screenLines(description) {
  return String(description)
    .split('\n')
    .filter((l) => !/(focused|blurred), values set: \d+, caret after/.test(l));
}

/** Whether an element with this text comes on screen within timeoutMs. */
export function textAppears(text, timeoutMs) {
  try {
    argentTool('await-ui-element', {
      condition: 'visible',
      selector: { text },
      timeoutMs,
    });
    return true;
  } catch (e) {
    // The CLI exits with an error when the element does not appear in time.
    if (/condition not met/.test(String(e.message))) return false;
    throw e;
  }
}

/**
 * An element with this test ID on screen: its frame as screen fractions
 * { x, y, w, h } and its label. `labelPrefix` also accepts an element whose
 * label starts with it (iOS leaves the test ID off some text elements). `index` picks among several matches in
 * reading order: a number from 0, or "last". Looks again until timeoutMs has
 * passed. Uses `describe`, which on iOS also sees system UI that runs out of
 * the app's process (the photo picker), unlike the e2e selectors.
 */
export function findElement(id, timeoutMs = 0, index = 0, labelPrefix = '') {
  const needle = `id="${id}"`;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { description } = argentTool('describe', { raw: true });
    const found = [];
    for (const line of String(description).split('\n')) {
      const m = line.match(/\(([\d.]+),([\d.]+),([\d.]+),([\d.]+)\)\s*$/);
      if (!m) continue;
      const label = line.match(/^\s*\S+\s+"((?:[^"\\]|\\.)*)"/)?.[1] ?? '';
      if (
        !line.includes(needle) &&
        !(labelPrefix && label.startsWith(labelPrefix))
      )
        continue;
      const [x, y, w, h] = m.slice(1).map(Number);
      found.push({ x, y, w, h, label });
    }
    const el = index === 'last' ? found.at(-1) : found[Number(index)];
    if (el) return el;
    if (Date.now() >= deadline)
      throw new Error(`no element with id "${id}" on screen`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
}

/**
 * Like findElement, but looks in the tree the e2e selectors use, which also has
 * plain Views with a test ID (`enriched-text`). Returns { x, y, w, h }.
 */
export function findInTree(id, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { tree } = argentTool('e2e-tree');
    for (const line of String(tree).split('\n')) {
      if (!line.includes(` id=${id} `)) continue;
      const m = line.match(/\(([\d.]+),([\d.]+),([\d.]+),([\d.]+)\)\s*$/);
      if (!m) continue;
      const [x, y, w, h] = m.slice(1).map(Number);
      return { x, y, w, h };
    }
    if (Date.now() >= deadline)
      throw new Error(`no element with id "${id}" in the e2e tree`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
}
