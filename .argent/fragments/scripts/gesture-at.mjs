// A gesture at a point inside an element, like Maestro's `point:` on a
// selector: Argent's own gestures only take a whole element or a point on the
// screen. Use it where the point inside the element is what the test is about
// (placing the caret, tapping a checkbox in the editor) and say so in an echo.
//
// env:
//   TARGET   test ID of the element
//   X, Y     the point as fractions of the element's width and height (0..1,
//            default 0.5: the centre)
//   GESTURE  tap (default), double-tap or long-press
//   HOLD_MS  long-press duration (default 800)
//   WAIT_MS  how long to wait for the element to appear (default 0)
//   SETTLE_MS  once the element is there, wait this long and find it again,
//            for UI that animates in (default 0)
//   UNTIL    text the gesture must bring on screen (e.g. Copy, from the menu a
//            double-tap opens). Without it the gesture is made again, up to 3
//            times: argent sends the two taps of a double-tap one by one, and
//            on a slow connection the device can take them for single taps
//   INDEX    which element when several have the ID, in reading order: a
//            number from 0 (default 0) or "last"

import { argentTool, env, findElement, textAppears } from './lib.mjs';

const target = env('TARGET');
const fx = Number(env('X', '0.5'));
const fy = Number(env('Y', '0.5'));
const gesture = env('GESTURE', 'tap');
if (![fx, fy].every((v) => v >= 0 && v <= 1))
  throw new Error('X and Y must be fractions between 0 and 1');

let el = findElement(target, Number(env('WAIT_MS', '0')), env('INDEX', '0'));
const settle = Number(env('SETTLE_MS', '0'));
if (settle > 0) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, settle);
  el = findElement(target, 0, env('INDEX', '0'));
}
const x = el.x + el.w * fx;
const y = el.y + el.h * fy;
const at = { x: +x.toFixed(4), y: +y.toFixed(4) };

function make() {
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
}

const until = env('UNTIL', '');
const attempts = until ? 3 : 1;
for (let attempt = 1; attempt <= attempts; attempt++) {
  make();
  if (!until) break;
  if (textAppears(until, 3000)) break;
  if (attempt === attempts)
    throw new Error(
      `no "${until}" on screen after ${attempts} times ${gesture} at ${at.x}, ${at.y}`
    );
  console.log(`no "${until}" after ${gesture} number ${attempt}; once more`);
}

console.log(`${gesture} at ${at.x}, ${at.y} (${fx}, ${fy} of ${target})`);
