// Fingerprint of everything that changes a platform's native build. Same key
// locally and in CI (the workflow calls `index.mjs fingerprint`): when it is
// unchanged, the cached app is reused with this checkout's JS swapped in.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { RunError, run } from './util.mjs';

// Bump to throw away every cached app (for example after a change to how it is built).
const CACHE_VERSION = 'v3';

const COMMON = [
  'cpp',
  'src/spec', // codegen
  'package.json', // codegenConfig
  'yarn.lock',
  'react-native.config.js',
  'apps/example/package.json',
  'apps/example/app.json',
  'apps/example/react-native.config.js',
  'apps/example/assets', // fonts linked into the native projects
];

const PLATFORM_PATHS = {
  ios: [
    'ios',
    ':(glob)*.podspec',
    'Package.swift',
    'apps/example/ios',
    'apps/example/Gemfile', // CocoaPods
    'apps/example/Gemfile.lock',
    'apps/example/.bundle/config',
    ':(exclude)apps/example/ios/Pods',
    ':(exclude)apps/example/ios/build',
    '.argent/scripts/build-ios-app.sh',
  ],
  android: [
    'android',
    'apps/example/android',
    ':(exclude)apps/example/android/build',
    ':(exclude)apps/example/android/app/build',
    ':(exclude)apps/example/android/.gradle',
    ':(exclude)apps/example/android/app/.cxx',
    '.argent/scripts/build-android-app.sh',
  ],
};

// Pinned values the build depends on, so a pin change rebuilds.
const PLATFORM_PINS = {
  ios: (config) => [`xcode=${config.ios.xcodeVersion}`],
  android: (config) => [`abi=${config.android.abi}`],
};

/** Uncommitted changes to the files of the fingerprint (`git status` lines). */
export async function nativeChanges(platform, root) {
  const res = await run(
    'git',
    ['status', '--porcelain', '--', ...COMMON, ...PLATFORM_PATHS[platform]],
    { cwd: root }
  );
  return res.stdout.split('\n').filter(Boolean);
}

export async function fingerprint(platform, config, root) {
  const specs = [...COMMON, ...PLATFORM_PATHS[platform]];
  const res = await run(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      ...specs,
    ],
    { cwd: root }
  );
  if (res.code !== 0)
    throw new RunError(`git ls-files failed: ${res.stderr.trim()}`);
  const files = [...new Set(res.stdout.split('\0').filter(Boolean))].sort();
  const hash = crypto.createHash('sha256');
  for (const pin of PLATFORM_PINS[platform](config)) hash.update(`${pin}\0`);
  for (const rel of files) {
    const abs = path.join(root, rel);
    let content;
    try {
      const st = fs.lstatSync(abs);
      content = st.isSymbolicLink()
        ? `symlink:${fs.readlinkSync(abs)}`
        : st.isFile()
          ? fs.readFileSync(abs)
          : null;
    } catch {
      content = null; // tracked but deleted in the working tree
    }
    if (content === null) continue;
    hash.update(`${rel}\0`);
    hash.update(content);
    hash.update('\0');
  }
  return `argent-${platform}-app-${CACHE_VERSION}-${hash.digest('hex').slice(0, 20)}`;
}
