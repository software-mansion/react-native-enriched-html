// --pr <n>: run a pull request's code without switching your checkout. The PR
// head goes into a temporary git worktree with its own node_modules; the native
// build cache and the report stay in your checkout.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { REPO_ROOT, RunError, parseJson, run, runOk } from './util.mjs';

export async function preparePrWorktree(pr, { onPhase, logFile }) {
  onPhase(`looking up PR #${pr}`);
  const view = await run(
    'gh',
    ['pr', 'view', String(pr), '--json', 'number,title,headRefName,headRefOid'],
    { cwd: REPO_ROOT }
  );
  if (view.code !== 0) {
    throw new RunError(`Could not look up PR #${pr}: ${view.stderr.trim()}`, {
      hint: 'This needs the GitHub CLI, logged in (`gh auth login`).',
    });
  }
  const info = parseJson(view.stdout, 'gh pr view');
  onPhase(`fetching PR #${pr} (${info.headRefName})`);
  await runOk('git', ['fetch', '--quiet', 'origin', `pull/${pr}/head`], {
    cwd: REPO_ROOT,
    what: 'git fetch',
    logFile,
  });
  const sha = info.headRefOid;
  const dir = path.join(os.tmpdir(), `enriched-e2e-pr${pr}-${sha.slice(0, 9)}`);
  if (fs.existsSync(dir)) await cleanupWorktree(dir);
  await runOk('git', ['worktree', 'add', '--detach', dir, sha], {
    cwd: REPO_ROOT,
    what: 'git worktree add',
    logFile,
  });
  onPhase(`installing the PR's dependencies`);
  await runOk('yarn', ['install', '--immutable'], {
    cwd: dir,
    what: 'yarn install',
    logFile,
    env: { ...process.env, YARN_ENABLE_PROGRESS_BARS: 'false' },
  });
  return {
    dir,
    sha: sha.slice(0, 9),
    branch: info.headRefName,
    title: info.title,
  };
}

export async function cleanupWorktree(dir) {
  await run('git', ['worktree', 'remove', '--force', dir], { cwd: REPO_ROOT });
  fs.rmSync(dir, { recursive: true, force: true });
  await run('git', ['worktree', 'prune'], { cwd: REPO_ROOT });
}
