// Finding the tests to run and running one of them.
//
// Layout: tests live under .argent/e2e/. Tests under an `accessibility/`
// directory run with a large system text size. A test runs on both platforms
// unless its `requires:` block names one.

import fs from 'node:fs';
import path from 'node:path';

import {
  E2E_DIR,
  REPO_ROOT,
  RunError,
  UsageError,
  parseJson,
} from './util.mjs';

// Errors of Argent Cloud's infrastructure, not of the test: such a test runs
// once more, and if that fails too the runner gives the device a pause (see
// isInfraFailure). The remote simulator commands of an iOS machine have failed
// for minutes at a time ("Terminating iOS app … failed, so it was not
// restarted"). On a simulator that just booted, argent's accessibility service
// can start too slowly for the first test, even after the warm-up.
const INFRA_ERROR =
  /port forwarder|Service dependency failed|HTTP 50[234]|MoQ connect|tool-server unreachable|ECONNRESET|socket hang up|failed, so it was not restarted|Failed to restart iOS app|Timed out waiting for ax-service to connect/i;

/** Whether a test failed because of Argent Cloud rather than the app. */
export const isInfraFailure = (result) =>
  result.status !== 'passed' &&
  INFRA_ERROR.test(`${result.failure?.message ?? ''}`);

/** The platforms a test's top-level `requires:` block allows, or null for any. */
export function requiredPlatforms(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const start = lines.findIndex(
    (l) => /^requires:\s*(#.*)?$/.test(l) || /^requires:\s*\{/.test(l)
  );
  if (start < 0) return null;
  const inline = lines[start].match(/platform:\s*([^,}]+|\[[^\]]*\])/);
  const block = [];
  if (!inline) {
    for (
      let i = start + 1;
      i < lines.length && (/^\s/.test(lines[i]) || lines[i].trim() === '');
      i++
    )
      block.push(lines[i]);
  }
  const text = inline ? `platform: ${inline[1]}` : block.join('\n');
  const m = text.match(/platform:\s*(\[[^\]]*\]|[^\n#]+)?/);
  if (!m) return null;
  let values = [];
  if (m[1] && m[1].trim()) {
    values = m[1].replace(/[[\]'"]/g, '').split(',');
  } else {
    // block list under `platform:`
    const after = text.slice(m.index + m[0].length).split('\n');
    for (const l of after) {
      const item = l.match(/^\s*-\s*([\w-]+)/);
      if (item) values.push(item[1]);
      else if (l.trim()) break;
    }
  }
  const set = new Set(values.map((v) => v.trim()).filter(Boolean));
  return set.size ? set : null;
}

/**
 * The tests for each platform. `targets` are files or directories, relative to
 * `cwd` (where you ran yarn); default: every test.
 */
export async function discoverTests({ argent, root, cwd, targets, platforms }) {
  const listed = await argent.json(
    ['e2e', 'list', E2E_DIR, '-r'],
    'argent e2e list'
  );
  const all = (listed.e2eTests ?? [])
    .filter((t) => !t.warning)
    .map((t) => path.relative(root, path.resolve(root, t.path)));

  let wanted = all;
  if (targets.length) {
    const prefixes = targets.map((t) => {
      // Paths are relative to where you ran yarn, in your checkout; with --pr
      // the same relative path is looked up in the PR's worktree.
      const normalized = path
        .relative(REPO_ROOT, path.resolve(cwd, t))
        .replace(/\/$/, '');
      if (normalized !== E2E_DIR && !normalized.startsWith(`${E2E_DIR}/`))
        throw new UsageError(`${t} is not under ${E2E_DIR}/`);
      if (!fs.existsSync(path.join(root, normalized)))
        throw new UsageError(`${t} does not exist`);
      return normalized;
    });
    wanted = all.filter((f) =>
      prefixes.some((p) => f === p || f.startsWith(`${p}/`))
    );
    if (!wanted.length)
      throw new UsageError(`no e2e tests in ${targets.join(', ')}`);
  }

  const result = Object.fromEntries(platforms.map((p) => [p, []]));
  for (const file of wanted.sort()) {
    const req = requiredPlatforms(path.join(root, file));
    const id = file.slice(E2E_DIR.length + 1).replace(/\.yaml$/, '');
    const test = {
      file,
      id,
      name: path.basename(id),
      accessibility: id.split('/').includes('accessibility'),
      needsPhotos: fs
        .readFileSync(path.join(root, file), 'utf8')
        .includes('insert_image.yaml'),
    };
    for (const p of platforms) if (!req || req.has(p)) result[p].push(test);
  }
  // Default text size first, then the accessibility tests.
  for (const p of platforms)
    result[p].sort(
      (a, b) =>
        Number(a.accessibility) - Number(b.accessibility) ||
        a.id.localeCompare(b.id)
    );
  return result;
}

function failureOf(report, error) {
  if (error) return { message: error };
  const steps = report?.steps ?? [];
  let n = 0;
  for (const s of steps) {
    if (s.kind !== 'echo') n++;
    if (s.status === 'fail' || s.status === 'error') {
      const what = s.tool ?? s.target;
      return {
        step: n,
        label: what ? `${s.kind} ${what}` : s.kind,
        message: String(s.reason ?? s.status),
        kind: s.kind,
      };
    }
  }
  return { message: report?.ok === false ? 'failed' : 'did not finish' };
}

/**
 * Runs one test with `argent e2e run --json-stream`. Calls onStep(step) for
 * every finished step. Returns { status: 'passed' | 'failed' | 'error', report,
 * failure, durationMs, retried }.
 */
export async function runTest({
  argent,
  root,
  test,
  device,
  outDir,
  updateBaselines,
  onStep,
  logFile,
}) {
  const attempt = async () => {
    const args = [
      'e2e',
      'run',
      test.file,
      '--platform',
      device.argentPlatform,
      '--device',
      device.id,
      '--output',
      outDir,
      '--json-stream',
      // Step scripts (.argent/fragments/scripts) drive the device through the
      // argent CLI, which has to reach this run's tool-server. Argent leaves
      // ARGENT_HOME_DIR out of a script's environment; test vars get in.
      '--var',
      `ARGENT_E2E_HOME=${argent.env.ARGENT_HOME_DIR}`,
    ];
    if (updateBaselines) args.push('--update-baselines');
    let report = null;
    let error = null;
    const started = Date.now();
    const res = await argent.run(args, {
      cwd: root,
      logFile,
      onStdoutLine: (line) => {
        if (!line.startsWith('{')) return;
        let rec;
        try {
          rec = JSON.parse(line);
        } catch {
          return;
        }
        if (rec.event === 'progress') onStep?.(rec.data);
        else if (rec.event === 'result') report = rec.data;
        else if (rec.event === 'error') error = rec.error;
      },
    });
    if (!report && !error)
      error = (
        res.stderr.trim() ||
        `argent exited with code ${res.code} without a report`
      )
        .split('\n')
        .slice(-5)
        .join('\n');
    const status = report?.ok ? 'passed' : report ? 'failed' : 'error';
    return {
      status,
      report,
      failure: status === 'passed' ? null : failureOf(report, error),
      durationMs: report?.durationMs ?? Date.now() - started,
    };
  };

  let result = await attempt();
  if (isInfraFailure(result)) {
    onStep?.({
      kind: 'echo',
      text: `Argent Cloud error, running the test once more: ${result.failure.message.split('\n')[0]}`,
    });
    result = { ...(await attempt()), retried: true };
  }
  return result;
}

/** Image files argent exported for a failed test, by role. */
export function collectArtifacts(dir) {
  const out = { snapshots: [], screens: [] };
  if (!fs.existsSync(dir)) return out;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png'));
  const snaps = new Map();
  for (const f of files) {
    const m = f.match(/^(.*?)(-remote)?-(baseline|current|diff)\.png$/);
    if (m) {
      const key = m[1];
      if (!snaps.has(key)) snaps.set(key, { name: key });
      snaps.get(key)[m[3]] = path.join(dir, f);
    } else if (/^step-\d+-screen\.png$/.test(f)) {
      out.screens.push(path.join(dir, f));
    }
  }
  out.snapshots = [...snaps.values()];
  return out;
}

export function assertTestsFound(byPlatform) {
  if (Object.values(byPlatform).every((list) => list.length === 0))
    throw new RunError('No e2e tests to run for the chosen platforms.');
}

export { parseJson };
