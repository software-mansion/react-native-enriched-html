// Waits until something is painted at given heights of an element. Inline images
// come from the network, and nothing in the element tree says that one has
// arrived: `idle` passes while the space for it is still empty. Use it before
// a snapshot with images; it takes about a second when they are there already.
//
// env:
//   TARGET   test ID of the element
//   ROWS     heights to look at, as fractions of the element's height, e.g.
//            "0.12,0.32": one per image URL (images with the same URL show up
//            together). At each, a pixel in the middle of the element must
//            differ from the background (the element's top padding)
//   WAIT_MS  how long to wait (default 20000)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { argentTool, env, findInTree } from './lib.mjs';

const target = env('TARGET');
const rows = env('ROWS').split(',').map(Number);
const waitMs = Number(env('WAIT_MS', '20000'));
if (!rows.every((v) => v > 0 && v < 1))
  throw new Error('ROWS must be fractions between 0 and 1');

/** Decodes the 8-bit RGB(A) PNGs that `screenshot` makes. */
function decodePng(file) {
  const width = file.readUInt32BE(16);
  const height = file.readUInt32BE(20);
  const channels = { 2: 3, 6: 4 }[file[25]];
  if (file[24] !== 8 || !channels || file[28] !== 0)
    throw new Error('the screenshot is not an 8-bit RGB(A) PNG');
  const idat = [];
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at);
    if (file.toString('latin1', at + 4, at + 8) === 'IDAT')
      idat.push(file.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const at = y * stride + i;
      const left = i >= channels ? data[at - channels] : 0;
      const up = y ? data[at - stride] : 0;
      const upLeft = y && i >= channels ? data[at - stride - channels] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const [a, b, c] = [left, up, upLeft].map((v) => Math.abs(p - v));
        predicted = a <= b && a <= c ? left : b <= c ? up : upLeft;
      }
      data[at] = raw[y * (stride + 1) + 1 + i] + predicted;
    }
  }
  return (x, y) => {
    const at =
      Math.min(height - 1, Math.floor(y * height)) * stride +
      Math.min(width - 1, Math.floor(x * width)) * channels;
    return [data[at], data[at + 1], data[at + 2]];
  };
}

function emptyRows(el) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-painted-'));
  try {
    const out = path.join(dir, 'screen.png');
    argentTool('screenshot', { out });
    const pixel = decodePng(fs.readFileSync(out));
    const at = (fx, fy) => pixel(el.x + el.w * fx, el.y + el.h * fy);
    const background = at(0.5, 0.02);
    return rows.filter((row) => {
      for (let fx = 0.3; fx <= 0.7; fx += 0.01)
        if (at(fx, row).some((v, i) => Math.abs(v - background[i]) > 12))
          return false;
      return true;
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const start = Date.now();
for (;;) {
  const empty = emptyRows(findInTree(target, 0));
  if (!empty.length) break;
  if (Date.now() - start >= waitMs)
    throw new Error(
      `nothing is painted in "${target}" at height ${empty.join(', ')} after ${waitMs} ms (did the image load?)`
    );
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
}
console.log(`painted after ${Date.now() - start} ms`);
