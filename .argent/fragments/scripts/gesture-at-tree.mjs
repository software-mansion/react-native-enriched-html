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

import { argentTool, env, findInTree } from './lib.mjs';

const target = env('TARGET');
const fx = Number(env('X', '0.5'));
const fy = Number(env('Y', '0.5'));
const gesture = env('GESTURE', 'tap');
if (![fx, fy].every((v) => v >= 0 && v <= 1))
  throw new Error('X and Y must be fractions between 0 and 1');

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
