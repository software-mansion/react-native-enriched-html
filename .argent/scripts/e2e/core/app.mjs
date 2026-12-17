// The app under test: a cached native build with this checkout's JS swapped in.
//
//   .argent/cache/<platform>/<fingerprint>/   the cached native build (+ meta.json)
//
// Cache hit: repack (seconds). Cache miss or --rebuild: full native build,
// which is then cached. In CI (--ci) the workflow's build jobs fill the cache,
// so a miss there is an error instead of a build.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { fingerprint } from './fingerprint.mjs';
import { CACHE_DIR, RunError, SCRIPTS_DIR, run } from './util.mjs';

const KEEP_PER_PLATFORM = 2;

const ARTIFACT = {
  ios: {
    file: 'EnrichedTextInputExample.app',
    build: 'build-ios-app.sh',
    repack: 'repack-ios-app.sh',
    outKey: 'APP_PATH',
  },
  android: {
    file: 'app-release.apk',
    build: 'build-android-app.sh',
    repack: 'repack-android-app.sh',
    outKey: 'APK_PATH',
  },
};

function readMeta(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

function prune(platformDir, keep) {
  if (!fs.existsSync(platformDir)) return;
  const dirs = fs
    .readdirSync(platformDir)
    .map((d) => path.join(platformDir, d))
    .filter((d) => d !== keep && fs.statSync(d).isDirectory())
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const d of dirs.slice(KEEP_PER_PLATFORM - 1))
    fs.rmSync(d, { recursive: true, force: true });
}

function scriptEnv(root, config) {
  const env = { ...process.env, REPO_ROOT: root };
  env.ANDROID_ABI = config.android.abi;
  return env;
}

function parseOut(stdout, key) {
  const line = stdout.split('\n').find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim() : null;
}

/** Full native build into the cache. Returns { path, meta }. */
async function build(
  platform,
  { config, root, key, logFile, onPhase, stream, warn }
) {
  const spec = ARTIFACT[platform];
  if (platform === 'ios') {
    if (process.platform !== 'darwin')
      throw new RunError('Building the iOS app needs macOS with Xcode.');
    // The SDK an app is built with changes some UIKit behaviour, so local and
    // CI builds should come from the same Xcode.
    const xcode = (await run('xcodebuild', ['-version'])).stdout.match(
      /Xcode (\S+)/
    )?.[1];
    if (xcode && xcode !== config.ios.xcodeVersion) {
      warn?.(
        `Building with Xcode ${xcode}, but the e2e setup is pinned to Xcode ${config.ios.xcodeVersion} (.argent/e2e.config.json). Screenshots may differ from CI's.`
      );
    }
  }
  onPhase?.('building the native app (full build, this takes a while)');
  const res = await run(path.join(SCRIPTS_DIR, spec.build), [], {
    cwd: root,
    env: scriptEnv(root, config),
    logFile,
    stream,
  });
  const built = parseOut(res.stdout, spec.outKey);
  if (res.code !== 0 || !built) {
    throw new RunError(`The ${platform} build failed (exit ${res.code}).`, {
      log: logFile,
    });
  }
  const dir = path.join(CACHE_DIR, platform, key);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, spec.file);
  fs.cpSync(built, dest, { recursive: true, verbatimSymlinks: true });
  const meta = {
    key,
    builtAt: new Date().toISOString(),
    assetsHash: parseOut(res.stdout, 'ASSETS_HASH'),
  };
  fs.writeFileSync(
    path.join(dir, 'meta.json'),
    `${JSON.stringify(meta, null, 2)}\n`
  );
  prune(path.join(CACHE_DIR, platform), dir);
  return { path: dest, meta };
}

/** Builds the native app into the cache (CI's build jobs). */
export async function buildIntoCache(platform, opts) {
  const key = await fingerprint(platform, opts.config, opts.root);
  const res = await build(platform, { ...opts, key });
  return { key, ...res };
}

/**
 * The app to install for this run. Returns { path, key, source: 'cache' | 'build' }.
 * opts: config, root, rebuild, ci, workDir, logFile, onPhase, warn.
 */
export async function prepareApp(platform, opts) {
  const { config, root, rebuild, ci, workDir, logFile, onPhase, warn } = opts;
  const spec = ARTIFACT[platform];
  onPhase?.('fingerprinting the native code');
  const key = await fingerprint(platform, config, root);
  const dir = path.join(CACHE_DIR, platform, key);
  const cached = path.join(dir, spec.file);
  const meta = readMeta(dir);

  if (!rebuild && fs.existsSync(cached) && meta) {
    onPhase?.('swapping this checkout’s JS into the cached app');
    const out = path.join(
      workDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'argent-e2e-')),
      platform,
      spec.file
    );
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const args =
      platform === 'android'
        ? [cached, out, meta.assetsHash ?? '']
        : [cached, out];
    const res = await run(path.join(SCRIPTS_DIR, spec.repack), args, {
      cwd: root,
      env: scriptEnv(root, config),
      logFile,
    });
    if (res.code === 0) {
      fs.utimesSync(dir, new Date(), new Date()); // keep recently used builds when pruning
      return { path: out, key, source: 'cache' };
    }
    if (!(platform === 'android' && res.code === 3)) {
      throw new RunError(
        `Swapping the JS into the cached ${platform} app failed (exit ${res.code}).`,
        {
          log: logFile,
          hint: 'Try again with --rebuild for a full native build.',
        }
      );
    }
    // Exit 3: the JS image assets changed, which needs a full build.
  }

  if (ci) {
    throw new RunError(`No cached ${platform} app for ${key}.`, {
      hint: 'In CI the build jobs fill the cache before the tests run. Check the build job of this run.',
    });
  }
  const res = await build(platform, {
    config,
    root,
    key,
    logFile,
    onPhase,
    warn,
  });
  return { path: res.path, key, source: 'build' };
}
