// iOS apps built on a developer's Mac, for CI: GitHub's macOS machines can take
// hours to get. `yarn e2e upload-ios-app` pushes the app to the repository as
// the git ref refs/e2e-ios-apps/<fingerprint>, and a CI run that needs that
// fingerprint uses it and skips its iOS build. (GitHub takes no cache entries
// or artifacts from outside Actions.) Clones and pulls only get branches and
// tags, so nobody downloads the apps by accident, and pushing such a ref
// starts no workflow. Each ref is one commit without a parent: the app and its
// meta.json. Files that did not change between apps (fonts, React Native) are
// the same git objects, stored once.
//
// Pushes to main never use an upload: main's cached app always comes from CI
// (see the workflow).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  dependencyProblem,
  localXcodeVersion,
  prepareApp,
  readMeta,
} from './app.mjs';
import { fingerprint, nativeChanges } from './fingerprint.mjs';
import { CACHE_DIR, RunError, run, runOk } from './util.mjs';

const REFS = 'refs/e2e-ios-apps';
const APP = 'EnrichedTextInputExample.app';

/**
 * Runs `task` with git() for an empty temporary repository, so that no upload
 * ends up in the checkout's own repository. Its `origin` is the checkout's.
 */
async function withGit(task) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'argent-e2e-git-'));
  const remote = await run('git', ['remote', 'get-url', 'origin']);
  if (remote.code !== 0)
    throw new RunError('This checkout has no git remote "origin".');
  const git = (args, opts = {}) =>
    runOk(
      'git',
      [
        `--git-dir=${tmp}/git`,
        // The app byte for byte, and no hooks of the user's.
        ...['-c', 'core.autocrlf=false', '-c', 'core.hooksPath=/dev/null'],
        ...args,
      ],
      { what: `git ${args[0]}`, cwd: tmp, ...opts }
    );
  try {
    await git(['init', '--quiet', '--bare']);
    await git(['remote', 'add', 'origin', remote.stdout.trim()]);
    return await task(git);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The uploads, newest first: { ref, key, sha, by, at }. Gets no files. */
async function listUploads(git) {
  // A shallow fetch fails when no ref matches.
  const found = await git(['ls-remote', 'origin', `${REFS}/*`]);
  if (!found.stdout.trim()) return [];
  await git([
    'fetch',
    '--quiet',
    '--no-tags',
    '--depth=1',
    '--filter=tree:0',
    'origin',
    `+${REFS}/*:${REFS}/*`,
  ]);
  const { stdout } = await git([
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname)%09%(objectname)%09%(committerdate:iso-strict)%09%(authorname)',
    REFS,
  ]);
  return stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ref, sha, at, by] = line.split('\t');
      return { ref, key: ref.slice(REFS.length + 1), sha, at, by };
    });
}

/** CI: whether the iOS build can be skipped, for $GITHUB_OUTPUT. */
export async function printUpload(config, root) {
  const key = await fingerprint('ios', config, root);
  let upload = null;
  try {
    upload = await withGit(async (git) =>
      (await listUploads(git)).find((u) => u.key === key)
    );
  } catch (err) {
    // CI can still build the app itself.
    console.error(`::warning::${err.message}`);
  }
  console.log(`ios-uploaded=${Boolean(upload)}`);
  if (upload) console.log(`ios-uploaded-by=${upload.by}, ${upload.at}`);
}

/** CI: puts the uploaded app into the cache folder, where the runner looks. */
export async function downloadUpload(config, root) {
  const key = await fingerprint('ios', config, root);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argent-e2e-upload-'));
  try {
    await withGit(async (git) => {
      // git checks every object against its hash.
      await git(['fetch', '--quiet', '--depth=1', 'origin', `${REFS}/${key}`], {
        what: 'Downloading the uploaded iOS app',
      });
      await git([`--work-tree=${dir}`, 'checkout', 'FETCH_HEAD', '--', '.']);
    });
    const meta = readMeta(dir);
    if (
      meta?.key !== key ||
      meta.xcodeVersion !== config.ios.xcodeVersion ||
      !fs.existsSync(path.join(dir, APP, 'Info.plist'))
    )
      throw new RunError(
        `The uploaded iOS app ${REFS}/${key} is not a build for this run (Xcode ${config.ios.xcodeVersion}, ${key}).`,
        { hint: 'Upload it again: yarn e2e upload-ios-app --rebuild' }
      );
    const dest = path.join(CACHE_DIR, 'ios', key);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(dir, dest, { recursive: true, verbatimSymlinks: true });
    console.log(`Using the uploaded app ${key}, built ${meta.builtAt}.`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Files under `dir` that contain `text`. */
function filesWith(dir, text) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name))
    .filter((f) => fs.readFileSync(f).includes(text));
}

/**
 * Builds the iOS app (or takes the cached build) and uploads it for CI.
 * opts: config, root (a checkout or a --pr worktree), rebuild, workDir, say.
 */
export async function uploadIosApp({ config, root, rebuild, workDir, say }) {
  if (process.platform !== 'darwin')
    throw new RunError('Building the iOS app needs macOS with Xcode.');
  // The app has to come from the Xcode CI builds with. A normal local run only
  // warns about another one; an upload is used by everyone.
  const pin = config.ios.xcodeVersion;
  const xcode = await localXcodeVersion();
  if (xcode !== pin)
    throw new RunError(
      `This Mac builds with Xcode ${xcode ?? '(none found)'}, but the e2e tests are pinned to Xcode ${pin}.`,
      {
        hint: `Install Xcode ${pin} and select it (sudo xcode-select -s <path to Xcode>). If the project moved to a newer Xcode, update ios.xcodeVersion in .argent/e2e.config.json for everyone.`,
      }
    );

  let key = await fingerprint('ios', config, root);
  const dir = () => path.join(CACHE_DIR, 'ios', key);
  if (!rebuild) {
    const upload = await withGit(async (git) =>
      (await listUploads(git)).find((u) => u.key === key)
    );
    if (upload) {
      say(
        `Already uploaded by ${upload.by} (${upload.at}): ${key}. CI uses it for this native code.`
      );
      return;
    }
  }

  const usable = () => {
    const meta = readMeta(dir());
    return meta?.xcodeVersion === pin && meta.depsInSync === true;
  };
  if (rebuild || !usable()) {
    // The fingerprint has the lockfiles, not what is installed: bring that up
    // to date first.
    if (dependencyProblem(root)) {
      say('Installing the dependencies the lockfiles ask for');
      await runOk('yarn', ['install', '--immutable'], { cwd: root });
      await runOk('pod', ['install'], {
        cwd: path.join(root, 'apps/example/ios'),
      });
      const problem = dependencyProblem(root);
      if (problem) throw new RunError(problem);
      const after = await fingerprint('ios', config, root);
      if (after !== key) {
        say(
          'pod install changed Podfile.lock. Commit it, or CI does not find this app.'
        );
        key = after;
      }
    }
    rebuild = true;
  }
  const logFile = path.join(workDir, 'upload.log');
  const prepare = (again) =>
    prepareApp('ios', {
      config,
      root,
      rebuild: again,
      workDir,
      logFile,
      onPhase: say,
      warn: say,
    });
  if (rebuild) await prepare(true);
  if (!usable())
    throw new RunError(
      `The build is not usable for CI: ${dependencyProblem(root) ?? 'its Xcode version is unknown'}`
    );
  // What CI does with it, so an app that cannot take new JS fails here. It also
  // replaces the bundle Xcode made, which has this computer's paths.
  const { path: app } = await prepare(false);

  const personal = filesWith(app, os.homedir());
  if (personal.length)
    throw new RunError(
      `Not uploading: the app contains your home folder's path, and anyone can download it. In: ${personal.map((f) => path.relative(app, f)).join(', ')}`,
      {
        hint: 'build-ios-app.sh should keep local paths out (-ffile-prefix-map).',
      }
    );

  const changes = await nativeChanges('ios', root);
  if (changes.length)
    say(
      `Uncommitted native changes are in this app; CI uses it once a commit has exactly this code:\n${changes.map((l) => `  ${l}`).join('\n')}`
    );

  say('Uploading the app');
  await withGit(async (git) => {
    const pack = path.join(workDir, 'pack');
    fs.mkdirSync(pack, { recursive: true });
    fs.cpSync(app, path.join(pack, APP), {
      recursive: true,
      verbatimSymlinks: true,
    });
    fs.copyFileSync(
      path.join(dir(), 'meta.json'),
      path.join(pack, 'meta.json')
    );
    // --force: also files a global gitignore names.
    await git([`--work-tree=${pack}`, 'add', '--all', '--force', '.'], {
      cwd: pack,
    });
    const tree = (await git(['write-tree'])).stdout.trim();
    const name =
      (await run('git', ['config', 'user.name'])).stdout.trim() || 'unknown';
    const email = 'e2e-upload@localhost'; // git wants one; nobody needs yours
    const commit = (
      await git(['commit-tree', tree, '-m', `iOS e2e test app ${key}`], {
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: name,
          GIT_AUTHOR_EMAIL: email,
          GIT_COMMITTER_NAME: name,
          GIT_COMMITTER_EMAIL: email,
        },
      })
    ).stdout.trim();
    try {
      await git(['push', '--quiet', 'origin', `+${commit}:${REFS}/${key}`]);
    } catch (err) {
      err.hint = 'This needs write access to the repository.';
      throw err;
    }
    say(
      `Uploaded ${key}. CI runs that start from now on skip the iOS build for this native code. A run that already waits for its iOS build does not notice: start it again (on a PR, add the run-e2e label again).`
    );

    const old = (await listUploads(git)).slice(config.keepIosUploads);
    if (!old.length) return;
    // Only if nobody uploaded that app again in the meantime.
    await git([
      'push',
      '--quiet',
      ...old.map((u) => `--force-with-lease=${u.ref}:${u.sha}`),
      'origin',
      ...old.map((u) => `:${u.ref}`),
    ]);
    say(
      `Deleted ${old.length} old upload${old.length > 1 ? 's' : ''} (the newest ${config.keepIosUploads} stay).`
    );
  });
}
