#!/usr/bin/env node
// Argent e2e tests on Argent Cloud devices.
//
// Usage:
//   yarn e2e [test ...] [options]
//
//   test ...              Test files or directories under .argent/e2e (default: all).
//   --platform <p>        ios or android. Default: both, at the same time.
//   --update-baselines    Record snapshot baselines instead of comparing them.
//   --rebuild             Full native build, even if a cached one fits.
//   --pr <number>         Run a pull request's code from a temporary worktree,
//                         without switching your checkout.
//   --held                Run on the devices `yarn e2e hold` holds, instead of
//                         leasing new ones (the app is reinstalled each run).
//   --ci                  CI mode: plain output, GitHub job summary, and no
//                         native builds (the workflow's build jobs make them).
//   -h, --help            Show this help.
//
// Writing tests:
//   yarn e2e hold [--platform <p>]
//                         Lease and prepare the devices once and keep them (up
//                         to 3 h) until you press Ctrl-C. Meanwhile, run
//                         `yarn e2e --held <test>` as often as you like: no
//                         leasing or device setup per run.
//
// Skipping CI's iOS build (its macOS machines can take hours to get):
//   yarn e2e upload-ios-app [--pr <number>] [--rebuild]
//                         Upload this checkout's (or the PR's) iOS app for CI,
//                         building it if no cached build fits. Do it before
//                         the CI run starts. Needs the pinned Xcode and write
//                         access to the repository.
//
// Each run leases iOS simulators and/or Android emulators from Argent Cloud
// (see .argent/e2e.config.json for the pinned versions and how many), installs the
// example app (a cached native build with this checkout's JS swapped in, or a
// full build when the native code changed), runs the tests, and releases the
// devices. The report goes to .argent/artifacts/<date>_<time>_<branch>_<sha>/.
//
// CI subcommands (used by .github/workflows/e2e-argent.yml):
//   fingerprint           Print the native build cache keys and the pins, as
//                         key=value lines for $GITHUB_OUTPUT.
//   build --platform <p>  Build the native app into .argent/cache.
//   wait --platform <p>   Wait until no other run's e2e job holds Argent Cloud
//                         devices for the platform (see core/queue.mjs).
//   find-ios-upload       Print whether the iOS app this commit needs has been
//                         uploaded, as key=value lines for $GITHUB_OUTPUT.
//   download-ios-upload   Put that app into .argent/cache.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildIntoCache, prepareApp } from './core/app.mjs';
import { Argent } from './core/argent.mjs';
import { createDevice } from './core/devices.mjs';
import { fingerprint } from './core/fingerprint.mjs';
import { cleanupWorktree, preparePrWorktree } from './core/pr.mjs';
import { waitForCi, waitForTurnInCi } from './core/queue.mjs';
import {
  anchorOf,
  counts,
  createRunDir,
  githubSummary,
  pruneRuns,
  writeReport,
} from './core/report.mjs';
import {
  collectArtifacts,
  discoverTests,
  isInfraFailure,
  runTest,
} from './core/tests.mjs';
import { createReporter, platformLabel } from './core/ui.mjs';
import { downloadUpload, printUpload, uploadIosApp } from './core/upload.mjs';
import {
  CACHE_DIR,
  PLATFORMS,
  REPO_ROOT,
  RunError,
  UsageError,
  c,
  children,
  compareVersions,
  fileUrl,
  formatDuration,
  gitInfo,
  link,
  loadConfig,
  run,
  sleep,
  tailOfFile,
} from './core/util.mjs';

function help() {
  const lines = fs
    .readFileSync(fileURLToPath(import.meta.url), 'utf8')
    .split('\n')
    .slice(1);
  const end = lines.findIndex((l) => !l.startsWith('//'));
  console.log(
    lines
      .slice(0, end)
      .map((l) => l.replace(/^\/\/ ?/, ''))
      .join('\n')
  );
}

function parseArgs(argv) {
  const opts = {
    command: 'run',
    tests: [],
    platform: null,
    updateBaselines: false,
    rebuild: false,
    pr: null,
    ci: false,
    held: false,
  };
  const commands = [
    'fingerprint',
    'build',
    'hold',
    'wait',
    'upload-ios-app',
    'find-ios-upload',
    'download-ios-upload',
  ];
  if (commands.includes(argv[0])) opts.command = argv.shift();
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let inline = null;
    if (a.startsWith('--') && a.includes('='))
      [a, inline] = [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)];
    const value = () => {
      const v = inline ?? argv[++i];
      if (v == null) throw new UsageError(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case '--platform':
        opts.platform = value();
        if (!PLATFORMS.includes(opts.platform))
          throw new UsageError('--platform must be ios or android');
        break;
      case '--update-baselines':
        opts.updateBaselines = true;
        break;
      case '--rebuild':
        opts.rebuild = true;
        break;
      case '--pr':
        opts.pr = value().replace(/^#/, '');
        if (!/^\d+$/.test(opts.pr))
          throw new UsageError('--pr takes a pull request number');
        break;
      case '--ci':
        opts.ci = true;
        break;
      case '--held':
        opts.held = true;
        break;
      case '-h':
      case '--help':
        help();
        process.exit(0);
        break;
      default:
        if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
        opts.tests.push(a);
    }
  }
  if (opts.pr && opts.updateBaselines)
    throw new UsageError(
      '--update-baselines cannot be used with --pr: the baselines would be written into a temporary worktree.'
    );
  if (['build', 'wait'].includes(opts.command) && !opts.platform)
    throw new UsageError(`${opts.command} needs --platform`);
  if (opts.held && (opts.pr || opts.ci))
    throw new UsageError('--held cannot be used with --pr or --ci.');
  return opts;
}

// --- CI subcommands ------------------------------------------------------------------

async function cmdFingerprint() {
  const config = loadConfig();
  const out = {
    'ios-key': await fingerprint('ios', config, REPO_ROOT),
    'android-key': await fingerprint('android', config, REPO_ROOT),
    'xcode-version': config.ios.xcodeVersion,
    'argent-version': config.argent.version,
    'min-node': config.argent.minNode,
  };
  for (const [k, v] of Object.entries(out)) console.log(`${k}=${v}`);
}

async function cmdBuild(opts) {
  const config = loadConfig();
  const res = await buildIntoCache(opts.platform, {
    config,
    root: REPO_ROOT,
    stream: true,
    onPhase: (t) => console.error(`=== ${t} ===`),
    warn: (m) => console.error(`::warning::${m}`),
  });
  console.log(`Built ${res.path} (${res.key})`);
}

/**
 * CI: the e2e job's first step. Waits for its turn for Argent Cloud devices,
 * and, on a PR run, shows the run it waits for in the e2e status (its Details
 * link opens that run).
 */
async function cmdWait(opts) {
  const repo = process.env.GITHUB_REPOSITORY;
  const runId = process.env.GITHUB_RUN_ID;
  if (!repo || !runId)
    throw new UsageError('wait runs in GitHub Actions (the e2e workflow).');
  const sha = process.env.STATUS_SHA; // set on runs that report a PR status
  const label = platformLabel(opts.platform);
  const setStatus = async (description, url) => {
    if (!sha) return;
    const res = await run('gh', [
      'api',
      '-X',
      'POST',
      `repos/${repo}/statuses/${sha}`,
      '-f',
      'state=pending',
      '-f',
      `context=${process.env.STATUS_CONTEXT}`,
      '-f',
      `description=${description.slice(0, 140)}`,
      '-f',
      `target_url=${url}`,
    ]);
    if (res.code !== 0)
      console.log(
        `::warning::Could not set the e2e status: ${res.stderr.trim()}`
      );
  };
  await waitForTurnInCi({
    repo,
    runId,
    platform: opts.platform,
    maxMinutes: Number(process.env.WAIT_MAX_MINUTES || 120),
    onWait: (blocker) =>
      blocker
        ? setStatus(
            `${label} queued behind the e2e run of ${blocker.what}: Details opens that run`,
            blocker.url
          )
        : setStatus(
            `Running the tests (${label} got its turn)`,
            process.env.RUN_URL
          ),
  });
}

// --- the iOS app for CI (`yarn e2e upload-ios-app`) -----------------------------------

async function cmdUploadIosApp(opts) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argent-e2e-upload-'));
  let prInfo = null;
  const cleanup = async () => {
    if (prInfo) await cleanupWorktree(prInfo.dir).catch(() => {});
    fs.rmSync(workDir, { recursive: true, force: true });
  };
  process.on('SIGINT', async () => {
    for (const child of children) child.kill('SIGTERM');
    await cleanup();
    process.exit(130);
  });
  const say = (m) => console.log(m);
  try {
    if (opts.pr)
      prInfo = await preparePrWorktree(opts.pr, {
        onPhase: say,
        logFile: path.join(workDir, 'pr.log'),
      });
    await uploadIosApp({
      config: loadConfig(),
      root: prInfo?.dir ?? REPO_ROOT,
      rebuild: opts.rebuild,
      workDir,
      say,
    });
  } catch (err) {
    // The log goes away with the work folder.
    if (err.log) console.error(c.dim(tailOfFile(err.log, 25)));
    err.log = undefined;
    throw err;
  } finally {
    await cleanup();
  }
}

// --- held devices (`yarn e2e hold`) ---------------------------------------------------

const HELD_DIR = path.join(CACHE_DIR, 'held');
const HOLD_MAX_MS = 3 * 60 * 60 * 1000;

function heldFile(p) {
  return path.join(HELD_DIR, `${p}.json`);
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The device `yarn e2e hold` holds for this platform, or null. */
function readHeld(p) {
  try {
    const state = JSON.parse(fs.readFileSync(heldFile(p), 'utf8'));
    if (isAlive(state.pid)) return state;
  } catch {
    /* none */
  }
  fs.rmSync(heldFile(p), { force: true });
  return null;
}

async function preflight(config, platforms, note) {
  const argent = await Argent.create({
    config,
    cwd: REPO_ROOT,
    warn: (m) => note(null, m),
  });
  const version = await argent.version();
  if (version !== config.argent.version) {
    note(
      null,
      `argent ${version} is installed; the e2e setup is pinned to ${config.argent.version} (npm install -g @swmansion/argent@${config.argent.version}).`
    );
  }
  if (compareVersions(version, '0.38.0') < 0)
    throw new RunError(
      `argent ${version} is too old for this runner (needs 0.38.0+).`
    );
  await argent.ensureToolServer(config.argent.minNode, (m) => note(null, m));
  await argent.checkCloud(platforms);
  return argent;
}

async function cmdHold(opts) {
  const config = loadConfig();
  const platforms = opts.platform ? [opts.platform] : [...PLATFORMS];
  for (const p of platforms)
    if (readHeld(p))
      throw new UsageError(
        `${platformLabel(p)} is already held by another \`yarn e2e hold\`.`
      );
  const say = (p, m) => console.log(`${p ? `[${platformLabel(p)}] ` : ''}${m}`);
  const argent = await preflight(config, platforms, say);
  let lastPhase = null;
  await waitForCi({
    platforms,
    onPhase: (t) => t !== lastPhase && say(null, (lastPhase = t)),
    note: say,
  });
  fs.mkdirSync(HELD_DIR, { recursive: true });
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argent-e2e-hold-'));
  const devices = [];
  let done = false;
  const releaseAll = async () => {
    if (done) return;
    done = true;
    clearInterval(pinger);
    for (const d of devices) fs.rmSync(heldFile(d.platform), { force: true });
    await Promise.all(devices.map((d) => d.release().catch(() => {})));
    console.log('Released the devices.');
  };
  let pinger = null;
  const onSignal = async () => {
    await releaseAll();
    process.exit(0);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  try {
    await Promise.all(
      platforms.map(async (p) => {
        const logFile = path.join(logDir, `${p}.log`);
        const device = createDevice(p, {
          argent,
          config,
          log: (m) => say(p, m),
          logFile,
        });
        devices.push(device);
        await device.acquire((t) => say(p, t));
        await device.photosReady();
        fs.writeFileSync(
          heldFile(p),
          JSON.stringify({ ...device.toState(), pid: process.pid }, null, 2)
        );
        say(p, `holding ${device.info.device} · ${device.info.runtime}`);
      })
    );
  } catch (err) {
    await releaseAll();
    throw err;
  }
  console.log(
    `\nHolding the devices for up to ${HOLD_MAX_MS / 3600000} h. Run tests with \`yarn e2e --held <test>\`; press Ctrl-C here to release them.`
  );
  pinger = setInterval(
    () => devices.forEach((d) => d.ping().catch(() => {})),
    4 * 60 * 1000
  );
  await new Promise((resolve) => setTimeout(resolve, HOLD_MAX_MS));
  await releaseAll();
}

// --- the run --------------------------------------------------------------------

async function cmdRun(opts) {
  const config = loadConfig();
  const startedAt = new Date();
  const cwd = process.env.INIT_CWD || process.cwd();
  let platforms = opts.platform ? [opts.platform] : [...PLATFORMS];
  const held = {};
  if (opts.held) {
    for (const p of platforms) held[p] = readHeld(p);
    if (opts.platform && !held[opts.platform])
      throw new UsageError(
        `No ${platformLabel(opts.platform)} device is held. Start \`yarn e2e hold --platform ${opts.platform}\` first.`
      );
    platforms = platforms.filter((p) => held[p]);
    if (!platforms.length)
      throw new UsageError(
        'No device is held. Start `yarn e2e hold` in another terminal first.'
      );
  }
  // Devices per platform (devicesPerPlatform in .argent/e2e.config.json; no
  // option changes it, so nobody fills Argent Cloud's queue by accident).
  // Argent Cloud lets the project hold maxDevices at once, across every run
  // (CI runs one job per platform at a time). A platform never leases more
  // devices than it has tests.
  const devicesFor = (p) =>
    opts.held
      ? 1
      : typeof config.devicesPerPlatform === 'object'
        ? (config.devicesPerPlatform[p] ?? 1)
        : (config.devicesPerPlatform ?? 1);
  const total = platforms.reduce((n, p) => n + devicesFor(p), 0);
  if (total > config.maxDevices)
    throw new UsageError(
      `devicesPerPlatform asks for ${total} devices, more than the ${config.maxDevices} Argent Cloud devices this project may hold at once (maxDevices in .argent/e2e.config.json).`
    );
  const reporter = createReporter({
    platforms,
    lanes: Math.max(...platforms.map(devicesFor)),
  });
  const note = (p, text) => reporter.note(p, text);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'argent-e2e-'));

  let root = REPO_ROOT;
  let prInfo = null;
  const devices = new Set();
  let aborting = false;
  let runState = null;

  const cleanup = async () => {
    await Promise.all([...devices].map((d) => d.release().catch(() => {})));
    devices.clear();
    if (prInfo) await cleanupWorktree(prInfo.dir).catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };

  const onSignal = async (signal) => {
    if (aborting) process.exit(130);
    aborting = true;
    reporter.stop();
    console.error(
      c.yellow(
        `\n${signal}: stopping the tests and releasing the devices (press again to quit now)…`
      )
    );
    for (const child of children) child.kill('SIGTERM');
    await cleanup();
    if (runState) {
      runState.ok = false;
      runState.durationMs = Date.now() - startedAt.getTime();
      const file = writeReport(runState);
      console.error(`Partial report: ${link(fileUrl(file), file)}`);
    }
    process.exit(130);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  try {
    // --- preflight
    reporter.phase('setup', 'checking argent and Argent Cloud');
    // Held devices are leased already: only the login matters for them.
    const argent = await preflight(config, opts.held ? [] : platforms, note);
    // Take turns with CI for Argent Cloud's devices (held ones are leased).
    if (!opts.held && !opts.ci)
      await waitForCi({
        platforms,
        onPhase: (t) => reporter.phase('setup', t),
        note,
      });

    if (opts.pr) {
      prInfo = await preparePrWorktree(opts.pr, {
        onPhase: (t) => reporter.phase('setup', t),
        logFile: path.join(tmpDir, 'pr.log'),
      });
      root = prInfo.dir;
      argent.cwd = root;
    }

    const git = prInfo
      ? { branch: `pr${opts.pr}-${prInfo.branch}`, sha: prInfo.sha }
      : await gitInfo(root);
    const byPlatform = await discoverTests({
      argent,
      root,
      cwd,
      targets: opts.tests,
      platforms,
    });
    const runDir = createRunDir({
      branch: git.branch,
      sha: git.sha,
      startedAt,
    });
    reporter.platformDone('setup');

    runState = {
      startedAt,
      branch: git.branch,
      sha: git.sha,
      pr: opts.pr,
      updateBaselines: opts.updateBaselines,
      runDir,
      platforms: Object.fromEntries(
        platforms.map((p) => [
          p,
          {
            tests: byPlatform[p].map((t) => ({
              id: t.id,
              file: t.file,
              accessibility: t.accessibility,
              status: 'skipped',
            })),
            info: null,
            app: null,
            error: null,
          },
        ])
      ),
    };

    const runPlatform = async (p) => {
      const data = runState.platforms[p];
      const tests = byPlatform[p];
      const started = Date.now();
      const onPhase = (t) => reporter.phase(p, t);
      const logFile = path.join(runDir, p, 'run.log');
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      if (!tests.length) {
        note(p, 'no tests for this platform');
        reporter.platformDone(p);
        return;
      }
      // One lane per device: `ios`, or `ios#1`, `ios#2`, … with more devices,
      // each with its own log (the app build logs to run.log).
      const count = Math.min(devicesFor(p), tests.length);
      const lanes = Array.from({ length: count }, (_, i) => ({
        n: i + 1,
        key: count > 1 ? `${p}#${i + 1}` : p,
        log: count > 1 ? path.join(runDir, p, `device-${i + 1}.log`) : logFile,
      }));
      data.devices = count;
      const made = [];
      const showError = (key, err) => {
        note(key, `✗ ${err.message}`);
        if (err.hint) note(key, err.hint);
        if (err.log) {
          const tail = tailOfFile(err.log, 25);
          if (tail)
            reporter.note(
              key,
              `${c.dim(tail)}\n${c.dim(`full log: ${err.log}`)}`
            );
        }
      };
      const release = async (device, key) => {
        if (held[p] || !devices.has(device)) return;
        devices.delete(device);
        await device
          .release()
          .catch((e) =>
            note(key, `could not release the device: ${e.message}`)
          );
      };
      try {
        const app = await prepareApp(p, {
          config,
          root,
          rebuild: opts.rebuild,
          ci: opts.ci,
          workDir: tmpDir,
          logFile,
          onPhase,
          warn: (m) => note(p, m),
        });
        data.app = { source: app.source, key: app.key };
        if (aborting) return;
        for (const lane of lanes) {
          const device = createDevice(p, {
            argent,
            config,
            log: (m) => note(lane.key, m),
            logFile: lane.log,
            lane: lane.n,
          });
          made.push(device);
          if (!held[p]) devices.add(device);
        }
        if (held[p]) {
          // `yarn e2e hold` owns the lease and releases it.
          made[0].restore(held[p]);
        } else if (p === 'ios') {
          // One machine for all the simulators (setup() boots each).
          await made[0].lease(onPhase);
          for (const d of made.slice(1)) d.shareLease(made[0]);
        }
        if (count > 1) reporter.platformDone(p);

        // Longest tests first (a test file's size goes with its running time),
        // so no device is left with a long one at the end. The accessibility
        // tests come last: a device switches to the large text size for them
        // and stays there.
        const size = (t) => fs.statSync(t.file).size;
        const queue = tests
          .map((t, i) => i)
          .sort(
            (a, b) =>
              (tests[a].accessibility ? 1 : 0) -
                (tests[b].accessibility ? 1 : 0) ||
              size(tests[b]) - size(tests[a])
          );
        let begun = 0;
        // Tests put back after an Argent Cloud error (at most twice each).
        const putBack = new Map();

        const work = async (device, lane) => {
          const phase = (t) => reporter.phase(lane.key, t);
          try {
            if (!held[p]) {
              if (p === 'ios') await device.setup(phase);
              else await device.acquire(phase);
            }
            data.info ??= device.info;
            reporter.device(lane.key, device.info);
            await device.install(app.path, phase);
            // The first tap on a fresh device can get lost, and the tests tap
            // right after they open their screen. A failure here is not a
            // test's: the tests show what is wrong.
            const warmUp = path.join(root, '.argent/fragments/warm_up.yaml');
            if (fs.existsSync(warmUp)) {
              phase('warming up the app');
              const r = await runTest({
                argent,
                root,
                test: { id: 'warm_up', file: warmUp },
                device,
                outDir: path.join(runDir, p),
                logFile: lane.log,
              });
              if (r.status !== 'passed')
                note(
                  lane.key,
                  `The warm-up failed: ${r.failure?.message.split('\n')[0]}`
                );
            }
            let scale = 'default';
            await device.setFontScale(scale);
            // A device that hits Argent Cloud errors pauses (30 s, doubling to
            // 4 min) instead of failing the rest of the queue in seconds; after
            // 10 min of that it is given up, and the others carry on.
            let pauses = 0;
            let pausedMs = 0;
            while (queue.length && !aborting) {
              const i = queue.shift();
              const test = tests[i];
              if (test.accessibility && scale !== 'large') {
                try {
                  scale = 'large';
                  await device.setFontScale(scale);
                } catch (err) {
                  queue.unshift(i); // for another device
                  throw err;
                }
              }
              if (test.needsPhotos) await device.photosReady();
              reporter.testStart(lane.key, test, ++begun, tests.length);
              const r = await runTest({
                argent,
                root,
                test,
                device,
                outDir: path.join(runDir, p, path.dirname(test.id)),
                updateBaselines: opts.updateBaselines,
                logFile: lane.log,
                onStep: (s) => reporter.step(lane.key, test, s),
              });
              if (isInfraFailure(r) && (putBack.get(i) ?? 0) < 2) {
                putBack.set(i, (putBack.get(i) ?? 0) + 1);
                queue.unshift(i);
                begun--;
                const pause = Math.min(30_000 * 2 ** pauses++, 240_000);
                if (pausedMs + pause > 600_000)
                  throw new RunError(
                    `This device kept failing with Argent Cloud errors for ${formatDuration(pausedMs)}; the other devices take its tests. Last: ${r.failure.message.split('\n')[0]}`
                  );
                pausedMs += pause;
                reporter.testRequeued(lane.key, test);
                if (
                  device.diagnoseRestart &&
                  /not restarted|Failed to restart/.test(r.failure.message)
                )
                  note(
                    lane.key,
                    await device
                      .diagnoseRestart()
                      .catch((e) => `simctl terminate by hand: ${e.message}`)
                  );
                note(
                  lane.key,
                  `Argent Cloud error: ${test.id} goes back in the queue, and this device pauses for ${formatDuration(pause)}.`
                );
                phase(`paused after an Argent Cloud error`);
                await sleep(pause);
                continue;
              }
              if (!isInfraFailure(r)) pauses = 0;
              Object.assign(data.tests[i], {
                status: r.status,
                durationMs: r.durationMs,
                failure: r.failure,
                retried: r.retried ?? false,
                device: count > 1 ? lane.n : undefined,
                baselineWrites: r.report?.baselineWrites ?? [],
                artifacts: collectArtifacts(path.join(runDir, p, test.id)),
              });
              reporter.testEnd(lane.key, test, r);
            }
          } catch (err) {
            // The other devices carry on with the queue.
            (data.laneErrors ??= []).push({
              device: lane.n,
              message: err.message,
              hint: err.hint,
            });
            showError(lane.key, err);
          } finally {
            // An iOS machine is released once all its simulators are done.
            if (p !== 'ios') {
              phase('releasing the device');
              await release(device, lane.key);
            }
            if (count > 1) reporter.platformDone(lane.key);
          }
        };
        await Promise.all(made.map((d, i) => work(d, lanes[i])));
        // Every device failed: the platform's run failed, not its tests.
        if ((data.laneErrors?.length ?? 0) === count)
          data.error = data.laneErrors[0];
      } catch (err) {
        data.error = { message: err.message, hint: err.hint };
        showError(p, err);
      } finally {
        if (made.some((d) => devices.has(d))) {
          onPhase('releasing the device');
          for (const d of made) await release(d, p);
        }
        data.durationMs = Date.now() - started;
        reporter.platformDone(p);
      }
    };

    await Promise.all(platforms.map(runPlatform));
    reporter.stop();

    const all = Object.values(runState.platforms).flatMap((d) => d.tests);
    runState.ok =
      all.length > 0 &&
      all.every((t) => t.status === 'passed') &&
      Object.values(runState.platforms).every((d) => !d.error);
    runState.durationMs = Date.now() - startedAt.getTime();
    const reportFile = writeReport(runState);
    if (!opts.ci) pruneRuns(runDir);
    if (process.env.GITHUB_STEP_SUMMARY)
      fs.appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        githubSummary(runState)
      );

    printSummary(runState, reportFile);
    if (opts.updateBaselines) await printBaselineChanges(root);
    return runState.ok ? 0 : 1;
  } finally {
    reporter.stop();
    await cleanup();
  }
}

function printSummary(run, reportFile) {
  const url = fileUrl(reportFile);
  console.log('');
  console.log(
    c.bold(
      `${run.ok ? c.green('PASS') : c.red('FAIL')} · ${formatDuration(run.durationMs)}`
    )
  );
  for (const [p, data] of Object.entries(run.platforms)) {
    const n = counts(data.tests);
    const parts = [
      n.passed && c.green(`${n.passed} passed`),
      n.failed + n.error && c.red(`${n.failed + n.error} failed`),
      n.skipped && c.yellow(`${n.skipped} not run`),
    ].filter(Boolean);
    const info = data.info
      ? c.dim(`  ${data.info.device} · ${data.info.runtime}`)
      : '';
    console.log(
      `  ${c.bold(platformLabel(p).padEnd(8))} ${parts.join(', ') || c.dim('no tests')}${info}`
    );
    if (data.error)
      console.log(`    ${c.red(data.error.message.split('\n')[0])}`);
    for (const t of data.tests.filter(
      (x) => x.status === 'failed' || x.status === 'error'
    )) {
      const why = t.failure
        ? (t.failure.label
            ? `${t.failure.label}: ${t.failure.message}`
            : t.failure.message
          ).split('\n')[0]
        : '';
      console.log(
        `    ${c.red('✗')} ${link(`${url}#${anchorOf(p, t.id)}`, t.id)} ${c.dim(why)}`
      );
      const diff = t.artifacts?.snapshots?.find((s) => s.diff)?.diff;
      if (diff)
        console.log(`        ${c.dim('diff:')} ${link(fileUrl(diff), diff)}`);
    }
  }
  console.log('');
  console.log(`Report: ${link(url, reportFile)}`);
}

async function printBaselineChanges(root) {
  const res = await run('git', ['status', '--porcelain', '--', '.argent/e2e'], {
    cwd: root,
  });
  const changed = res.stdout
    .split('\n')
    .filter((l) => l.includes('__baselines__'))
    .map((l) => l.slice(3));
  if (!changed.length) {
    console.log(c.dim('No baseline changed.'));
    return;
  }
  console.log(`\nBaselines written (review them before committing):`);
  for (const f of changed)
    console.log(`  ${link(fileUrl(path.join(root, f)), f)}`);
}

// --- main ----------------------------------------------------------------------------

try {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.command === 'fingerprint') await cmdFingerprint();
  else if (opts.command === 'build') await cmdBuild(opts);
  else if (opts.command === 'hold') await cmdHold(opts);
  else if (opts.command === 'wait') await cmdWait(opts);
  else if (opts.command === 'upload-ios-app') await cmdUploadIosApp(opts);
  else if (opts.command === 'find-ios-upload')
    await printUpload(loadConfig(), REPO_ROOT);
  else if (opts.command === 'download-ios-upload')
    await downloadUpload(loadConfig(), REPO_ROOT);
  else process.exitCode = await cmdRun(opts);
} catch (err) {
  if (err instanceof UsageError) {
    console.error(c.red(`Error: ${err.message}`));
    console.error('Run `yarn e2e --help` for the options.');
    process.exitCode = 2;
  } else if (err instanceof RunError) {
    console.error(c.red(`Error: ${err.message}`));
    if (err.hint) console.error(err.hint);
    if (err.log) console.error(c.dim(`log: ${err.log}`));
    process.exitCode = 1;
  } else {
    console.error(err);
    process.exitCode = 1;
  }
}
// Leftover timers or a lingering child must not keep the process alive.
setTimeout(() => process.exit(process.exitCode ?? 0), 200).unref();
