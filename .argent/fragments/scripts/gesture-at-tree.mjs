// gesture-at.mjs for an element that `describe` does not list: finds the
// element in the tree the e2e selectors use (`e2e-tree`) instead. A plain
// View with a testID and nothing accessible about it (the `enriched-text`
// container on the EnrichedText screen) is in that tree but not in
// `describe`. Use it, like gesture-at.mjs, only where the point inside the
// element is what the test is about.
//
// env:
//   TARGET   test ID of the element
//   X, Y     the point as fractions of the element's width and height (0..1,
//            default 0.5: the centre)
//   GESTURE  tap (default), double-tap or long-press
//   HOLD_MS  long-press duration (default 800)
//   WAIT_MS  how long to wait for the element to appear (default 0)

import { argentTool, env } from './lib.mjs';

const target = env('TARGET');
const fx = Number(env('X', '0.5'));
const fy = Number(env('Y', '0.5'));
const gesture = env('GESTURE', 'tap');
if (![fx, fy].every((v) => v >= 0 && v <= 1))
  throw new Error('X and Y must be fractions between 0 and 1');

function findInTree(id, timeoutMs) {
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

const el = findInTree(target, Number(env('WAIT_MS', '0')));
const at = {
  x: +(el.x + el.w * fx).toFixed(4),
  y: +(el.y + el.h * fy).toFixed(4),
};

if (gesture === 'tap') argentTool('gesture-tap', at);
else if (gesture === 'double-tap')
  argentTool('gesture-tap', { ...at, clickCount: 2 });
else if (gesture === 'long-press')
  argentTool('gesture-custom', {
    events: [
      { type: 'Down', ...at },
      { type: 'Move', ...at, delayMs: Number(env('HOLD_MS', '800')) },
      { type: 'Up', ...at, delayMs: 50 },
    ],
  });
else throw new Error(`unknown GESTURE "${gesture}"`);

console.log(`${gesture} at ${at.x}, ${at.y} (${fx}, ${fy} of ${target})`);
