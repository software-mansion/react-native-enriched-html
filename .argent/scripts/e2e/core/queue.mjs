// Taking turns for Argent Cloud devices. The project may hold maxDevices at
// once (.argent/e2e.config.json) and nothing on Argent Cloud's side enforces
// that, so runs queue here, through the GitHub API:
//
// - A CI e2e job (one platform) starts with the WAIT_STEP step: it waits while
//   another run's e2e job for the same platform holds devices (it is past its
//   own WAIT_STEP), or waits in WAIT_STEP itself from an older run (first come,
//   first served).
// - A local run, before it leases, waits while a CI e2e job for one of its
//   platforms holds devices.
//
// CI cannot see local runs: those only show up on Argent Cloud.

import { platformLabel } from './ui.mjs';
import { RunError, c, formatDuration, parseJson, run, sleep } from './util.mjs';

export const WAIT_STEP = 'Wait for Argent Cloud devices';
const WORKFLOW = 'e2e-argent.yml';
const JOB_NAME = /^E2E tests \((ios|android)\)$/;

async function ghJson(endpoint) {
  const res = await run('gh', ['api', endpoint]);
  if (res.code !== 0)
    throw new Error(
      `gh api ${endpoint.split('?')[0]}: ${(res.stderr || res.stdout).trim().split('\n').pop()}`
    );
  return parseJson(res.stdout, 'gh api');
}

/**
 * Other runs' e2e jobs for `platforms` that are in progress: `holding` when
 * past WAIT_STEP (or from a workflow version without it), else waiting.
 */
export async function e2eJobs({ repo, platforms, exceptRunId }) {
  const { workflow_runs: runs = [] } = await ghJson(
    `repos/${repo}/actions/workflows/${WORKFLOW}/runs?status=in_progress&per_page=50`
  );
  const out = [];
  for (const r of runs) {
    if (String(r.id) === String(exceptRunId)) continue;
    const { jobs = [] } = await ghJson(
      `repos/${repo}/actions/runs/${r.id}/jobs?per_page=100`
    );
    for (const job of jobs) {
      const platform = job.name.match(JOB_NAME)?.[1];
      if (!platform || !platforms.includes(platform)) continue;
      if (job.status !== 'in_progress') continue;
      const wait = job.steps?.find((s) => s.name === WAIT_STEP);
      out.push({
        platform,
        runId: r.id,
        url: r.html_url,
        what: r.pull_requests?.[0]?.number
          ? `PR #${r.pull_requests[0].number}`
          : r.head_branch,
        // When it got a runner (job.started_at includes the approval wait).
        startedAt: job.steps?.[0]?.started_at ?? job.started_at,
        holding: !wait || wait.status === 'completed',
      });
    }
  }
  return out;
}

const since = (j) =>
  j.startedAt
    ? ` (started ${formatDuration(Date.now() - Date.parse(j.startedAt))} ago)`
    : '';
// "run <url> (PR #7)", for messages.
const runText = (j) => `run ${j.url} (${j.what})`;

/**
 * CI: wait in WAIT_STEP for this job's turn. `onWait(blocker)` is called when
 * the job it waits for changes (null: its turn).
 */
export async function waitForTurnInCi({
  repo,
  runId,
  platform,
  maxMinutes,
  onWait,
}) {
  const until = Date.now() + maxMinutes * 60_000;
  let shown = null;
  let failures = 0;
  for (;;) {
    let jobs;
    try {
      jobs = await e2eJobs({ repo, platforms: [platform], exceptRunId: runId });
      failures = 0;
    } catch (err) {
      // Better to go on than to hang on a GitHub API hiccup.
      if (++failures >= 5) {
        console.log(
          `::warning title=Could not check the Argent Cloud queue::${err.message}. Going on without waiting.`
        );
        return;
      }
      await sleep(15_000);
      continue;
    }
    const blocker =
      jobs.find((j) => j.holding) ??
      jobs
        .filter((j) => Number(j.runId) < Number(runId))
        .sort((a, b) => a.runId - b.runId)[0];
    if (!blocker) {
      if (shown) await onWait?.(null);
      console.log(
        shown
          ? `Its turn: no other run holds ${platformLabel(platform)} devices now.`
          : `No other run holds ${platformLabel(platform)} devices.`
      );
      return;
    }
    if (shown?.runId !== blocker.runId) {
      shown = blocker;
      const label = platformLabel(platform);
      const msg = blocker.holding
        ? `Waiting for ${runText(blocker)} to finish its ${label} tests${since(blocker)}: it holds the ${label} Argent Cloud devices.`
        : `Waiting behind ${runText(blocker)}: it started first and also waits for ${label} devices.`;
      console.log(`::notice title=Waiting for Argent Cloud devices::${msg}`);
      await onWait?.(blocker);
    } else {
      console.log(c.dim(`still waiting for run ${blocker.url}`));
    }
    if (Date.now() > until)
      throw new RunError(
        `Waited ${maxMinutes} min for Argent Cloud devices; ${runText(blocker)} is still ahead. Re-run this job later.`
      );
    await sleep(30_000);
  }
}

/**
 * Local runs: wait while CI holds devices for `platforms`. Best effort: without
 * a logged-in GitHub CLI it says so and goes on.
 */
export async function waitForCi({ platforms, onPhase, note }) {
  let first = true;
  for (;;) {
    let holders;
    try {
      holders = (
        await e2eJobs({ repo: '{owner}/{repo}', platforms, exceptRunId: null })
      ).filter((j) => j.holding);
    } catch (err) {
      if (first)
        note(
          null,
          `Could not check whether CI holds Argent Cloud devices (needs the GitHub CLI, logged in): ${err.message}`
        );
      return;
    }
    if (!holders.length) return;
    if (first)
      note(
        null,
        `CI holds Argent Cloud devices this run needs (the project may hold 4 at once):\n${holders.map((h) => `  ${platformLabel(h.platform)}: ${runText(h)}${since(h)}`).join('\n')}\nWaiting until it finishes (Ctrl-C to stop).`
      );
    first = false;
    onPhase(`waiting for CI ${runText(holders[0])} to release its devices`);
    await sleep(30_000);
  }
}
