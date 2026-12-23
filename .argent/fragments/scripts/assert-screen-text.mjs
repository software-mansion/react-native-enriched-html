// Checks the text on screen through `describe`, like Maestro's
// assertVisible / assertNotVisible with a `text` regex. For text the e2e
// selectors do not see: on iOS the lines of the read-only multiline
// `html-output` TextInput show in `describe` as separate AXStaticText values
// without the test ID, while the selectors read the field's text as empty.
//
// env:
//   CONTAINS      some element's line on screen must contain this text
//   NOT_CONTAINS  no element's line on screen may contain this text
//   WAIT_MS       keep looking until the checks pass, up to this long
//                 (default 3000)
//
// Matching is a plain, case-sensitive substring of a `describe` line (its
// label or value, quotes unescaped as `describe` prints them).

import { argentTool, env, screenLines } from './lib.mjs';

const contains = process.env.CONTAINS || '';
const notContains = process.env.NOT_CONTAINS || '';
if (!contains && !notContains)
  throw new Error('set CONTAINS and/or NOT_CONTAINS in the step env map');
const waitMs = Number(env('WAIT_MS', '3000'));

const deadline = Date.now() + waitMs;
let problems = [];
for (;;) {
  const { description } = argentTool('describe', { raw: true });
  const lines = screenLines(description);
  problems = [];
  if (contains && !lines.some((l) => l.includes(contains)))
    problems.push(`no line on screen contains "${contains}"`);
  const bad = notContains && lines.find((l) => l.includes(notContains));
  if (bad)
    problems.push(`a line on screen contains "${notContains}": ${bad.trim()}`);
  if (!problems.length || Date.now() >= deadline) break;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
}
if (problems.length) throw new Error(problems.join('; '));
console.log(
  [contains && `contains "${contains}"`, notContains && `no "${notContains}"`]
    .filter(Boolean)
    .join(', ')
);
