// Reads the first number in an element's text, saves it as output and checks
// it, like Maestro's copyTextFrom + evalScript + assertTrue.
//
// env:
//   TARGET        test ID of the element
//   LABEL_PREFIX  also take the element whose text starts with this (on iOS
//                 `describe` leaves the test ID off some text elements)
//   SAVE_AS       output name to save the number under (read it later as
//                 {{output:NAME}}, or compare against it below)
//   GREATER_THAN  optional: a number, or the name of an earlier SAVE_AS
//   LESS_THAN     optional: the same
//   EQUALS        optional: the same
//   WAIT_MS       keep reading until the checks pass, up to this long
//                 (default 3000)

import { env, findElement } from './lib.mjs';

const target = env('TARGET');
const saveAs = env('SAVE_AS');
const waitMs = Number(env('WAIT_MS', '3000'));
globalThis.output ??= {};

function resolve(ref) {
  if (ref == null || ref === '') return undefined;
  if (!Number.isNaN(Number(ref))) return Number(ref);
  const v = globalThis.output[ref];
  if (typeof v !== 'number')
    throw new Error(`no saved number "${ref}" (save it first with SAVE_AS)`);
  return v;
}
const checks = [
  ['GREATER_THAN', '>', (a, b) => a > b],
  ['LESS_THAN', '<', (a, b) => a < b],
  ['EQUALS', '=', (a, b) => a === b],
]
  .map(([name, sign, ok]) => [process.env[name], sign, ok])
  .filter(([ref]) => ref != null && ref !== '')
  .map(([ref, sign, ok]) => ({ ref, sign, ok, value: resolve(ref) }));

const deadline = Date.now() + waitMs;
let value;
let failed = [];
for (;;) {
  const { label } = findElement(target, waitMs, 0, env('LABEL_PREFIX', ''));
  const m = label.match(/-?\d+(?:\.\d+)?/);
  if (!m) throw new Error(`no number in "${label}" (${target})`);
  value = Number(m[0]);
  failed = checks.filter((c) => !c.ok(value, c.value));
  if (!failed.length || Date.now() >= deadline) break;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
}
globalThis.output[saveAs] = value;
if (failed.length)
  throw new Error(
    `${target}: ${value}, expected ` +
      failed.map((c) => `${c.sign} ${c.ref} (${c.value})`).join(' and ')
  );
console.log(
  `${saveAs} = ${value}` +
    checks.map((c) => `, ${c.sign} ${c.ref} (${c.value})`).join('')
);
