// Swipes inside an element until a number on screen reaches a value, like
// Maestro's `repeat: { while: notVisible: ..., commands: [swipe] }`. For
// scrolling the editor back to the top on Android: a swipe that has nothing
// left to scroll acts as a tap there and moves the caret, so stop as soon as
// the number is reached instead of swiping a fixed number of times.
//
// env:
//   TARGET        test ID of the element to swipe in (starts at its centre)
//   BY_Y          vertical travel as a signed fraction of the screen height
//                 (positive: finger moves down)
//   DURATION_MS   swipe duration (default 300)
//   NUMBER        test ID of the element with the number
//   LABEL_PREFIX  also take the element whose text starts with this (see
//                 read-number.mjs)
//   EQUALS        stop once the first number in its text equals this
//   MAX_SWIPES    give up after this many swipes (default 10)
//   SETTLE_MS     after each swipe, read the number for up to this long
//                 (default 1500)

import { argentTool, env, findElement } from './lib.mjs';

const target = env('TARGET');
const byY = Number(env('BY_Y'));
const durationMs = Number(env('DURATION_MS', '300'));
const numberId = env('NUMBER');
const prefix = env('LABEL_PREFIX', '');
const want = Number(env('EQUALS'));
const maxSwipes = Number(env('MAX_SWIPES', '10'));
const settleMs = Number(env('SETTLE_MS', '1500'));
const sleep = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function read() {
  const { label } = findElement(numberId, 3000, 0, prefix);
  const m = label.match(/-?\d+(?:\.\d+)?/);
  if (!m) throw new Error(`no number in "${label}" (${numberId})`);
  return Number(m[0]);
}

const seen = [];
let value = read();
let swipes = 0;
while (value !== want && swipes < maxSwipes) {
  const el = findElement(target);
  const x = +(el.x + el.w / 2).toFixed(4);
  const y = +(el.y + el.h / 2).toFixed(4);
  const toY = +Math.min(1, Math.max(0, y + byY)).toFixed(4);
  argentTool('gesture-swipe', { fromX: x, fromY: y, toX: x, toY, durationMs });
  swipes++;
  const deadline = Date.now() + settleMs;
  do {
    sleep(300);
    value = read();
  } while (value !== want && Date.now() < deadline);
  seen.push(value);
}
if (value !== want)
  throw new Error(
    `${numberId}: ${value} after ${swipes} swipes (${seen.join(', ')}), expected ${want}`
  );
console.log(
  `${numberId} = ${value} after ${swipes} swipes (${seen.join(', ')})`
);
