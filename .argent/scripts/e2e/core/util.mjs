// Shared helpers: paths, config, processes, terminal formatting.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// The checkout this runner lives in. Caches and reports always go here, also
// when the tests run from a --pr worktree.
export const REPO_ROOT = path.resolve(HERE, '../../../..');
export const SCRIPTS_DIR = path.join(REPO_ROOT, '.argent/scripts');
export const CACHE_DIR = path.join(REPO_ROOT, '.argent/cache');
export const ARTIFACTS_DIR = path.join(REPO_ROOT, '.argent/artifacts');
export const CONFIG_PATH = path.join(REPO_ROOT, '.argent/e2e.config.json');
export const E2E_DIR = '.argent/e2e'; // relative to the test root

export const PLATFORMS = ['ios', 'android'];

export function loadConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

export class UsageError extends Error {}
export class RunError extends Error {
  constructor(message, { hint, log } = {}) {
    super(message);
    this.hint = hint;
    this.log = log;
  }
}

// --- terminal -------------------------------------------------------------------

export const isCI =
  process.env.GITHUB_ACTIONS === 'true' || process.env.CI === 'true';
export const isTTY = Boolean(process.stdout.isTTY) && !isCI;
const color = isTTY && !process.env.NO_COLOR;
const wrap = (open, close) => (s) =>
  color ? `\x1b[${open}m${s}\x1b[${close}m` : String(s);
export const c = {
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  cyan: wrap(36, 39),
  gray: wrap(90, 39),
};

// A clickable link in terminals that support OSC 8; plain text elsewhere.
export function link(url, text = url) {
  return isTTY ? `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\` : text;
}
export const fileUrl = (p) => `file://${encodeURI(p)}`;

export function formatDuration(ms) {
  if (ms == null) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 59.95) return `${s.toFixed(1)}s`;
  // Round to whole seconds first, so 179.6 s is 3m 00s, not 2m 60s.
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- processes ------------------------------------------------------------------

// Child processes still running, so Ctrl-C can stop them before releasing devices.
export const children = new Set();

/**
 * Runs a command. Resolves with { code, stdout, stderr } (never rejects on a
 * non-zero exit). Options: cwd, env, input, onStdoutLine, logFile (appends
 * stdout and stderr), stream (also echo both to stderr), timeoutMs.
 */
export function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd ?? REPO_ROOT,
      env: opts.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    children.add(child);
    const log = opts.logFile
      ? fs.createWriteStream(opts.logFile, { flags: 'a' })
      : null;
    const started = Date.now();
    if (log) log.write(`\n$ ${[cmd, ...args].join(' ')}\n`);
    let stdout = '';
    let stderr = '';
    let pending = '';
    child.stdout.setEncoding('utf8').on('data', (d) => {
      stdout += d;
      log?.write(d);
      if (opts.stream) process.stderr.write(d);
      if (opts.onStdoutLine) {
        pending += d;
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines) opts.onStdoutLine(line);
      }
    });
    child.stderr.setEncoding('utf8').on('data', (d) => {
      stderr += d;
      log?.write(d);
      if (opts.stream) process.stderr.write(d);
    });
    let timer = null;
    if (opts.timeoutMs)
      timer = setTimeout(() => child.kill('SIGTERM'), opts.timeoutMs);
    child.on('error', (err) => {
      children.delete(child);
      clearTimeout(timer);
      log?.end();
      reject(
        err.code === 'ENOENT' ? new RunError(`${cmd} not found on PATH`) : err
      );
    });
    child.on('close', (code, signal) => {
      children.delete(child);
      clearTimeout(timer);
      if (opts.onStdoutLine && pending) opts.onStdoutLine(pending);
      log?.end(
        `\n[exit ${code ?? signal}, ${formatDuration(Date.now() - started)}]\n`
      );
      resolve({ code: code ?? (signal ? 128 : 1), stdout, stderr });
    });
    if (opts.input != null) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

/** Like run(), but throws a RunError with the output's tail on a non-zero exit. */
export async function runOk(cmd, args, opts = {}) {
  const res = await run(cmd, args, opts);
  if (res.code !== 0) {
    const tail = (res.stderr.trim() || res.stdout.trim())
      .split('\n')
      .slice(-15)
      .join('\n');
    throw new RunError(
      `${opts.what ?? [path.basename(cmd), ...args.slice(0, 2)].join(' ')} failed (exit ${res.code})${tail ? `:\n${tail}` : ''}`,
      {
        log: opts.logFile,
      }
    );
  }
  return res;
}

export function tailOfFile(file, lines = 30) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .trimEnd()
      .split('\n')
      .slice(-lines)
      .join('\n');
  } catch {
    return '';
  }
}

export function parseJson(text, what) {
  // Some commands print progress lines before their JSON: take the last JSON value.
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = Math.max(
      trimmed.lastIndexOf('\n{'),
      trimmed.lastIndexOf('\n[')
    );
    if (start >= 0) {
      try {
        return JSON.parse(trimmed.slice(start + 1));
      } catch {
        /* fall through */
      }
    }
    throw new RunError(
      `${what} printed no JSON:\n${trimmed.split('\n').slice(-10).join('\n')}`
    );
  }
}

export function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

export function gitInfo(root) {
  const read = (args) => {
    try {
      return run('git', args, { cwd: root }).then((r) =>
        r.code === 0 ? r.stdout.trim() : ''
      );
    } catch {
      return Promise.resolve('');
    }
  };
  return Promise.all([
    read(['rev-parse', '--abbrev-ref', 'HEAD']),
    read(['rev-parse', '--short', 'HEAD']),
  ]).then(([branch, sha]) => ({
    branch:
      process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || branch,
    sha: (process.env.GITHUB_SHA || '').slice(0, 9) || sha,
  }));
}
