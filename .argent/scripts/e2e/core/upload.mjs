// iOS apps built on a developer's Mac, for CI: GitHub's macOS machines can take
// hours to get. `yarn e2e upload-ios-app` puts the app on the UPLOADS_TAG
// pre-release of the repository, named after its fingerprint (GitHub takes no
// cache entries or artifacts from outside Actions). A CI run that finds the
// app it needs there skips its iOS build. Pushes to main never use an upload:
// main's cached app always comes from CI (see the workflow).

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
import { CACHE_DIR, RunError, parseJson, run, runOk } from './util.mjs';

const UPLOADS_TAG = 'e2e-apps';
const APP = 'EnrichedTextInputExample.app';
const assetName = (key) => `${key}.tar.gz`;

async function repoName() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const res = await run('gh', ['repo', 'view', '--json', 'nameWithOwner']);
  if (res.code !== 0)
    throw new RunError(
      `Could not look up the GitHub repository: ${res.stderr.trim()}`,
      { hint: 'This needs the GitHub CLI, logged in (`gh auth login`).' }
    );
  return parseJson(res.stdout, 'gh repo view').nameWithOwner;
}

/** The uploads' release ({ id, html_url }), or null when there is none yet. */
async function uploadsRelease(repo) {
  const res = await run('gh', [
    'api',
    `repos/${repo}/releases/tags/${UPLOADS_TAG}`,
  ]);
  if (res.code === 0) return parseJson(res.stdout, 'gh api');
  if (/HTTP 404/.test(res.stderr)) return null;
  throw new RunError(`Could not look up the uploads: ${res.stderr.trim()}`);
}

/** The uploaded app for `key`: { by, at }, or null. */
async function findUpload(repo, key) {
  const release = await uploadsRelease(repo);
  if (!release) return null;
  const res = await runOk('gh', [
    'api',
    '--paginate',
    `repos/${repo}/releases/${release.id}/assets?per_page=100`,
    '--jq',
    `.[] | select(.state == "uploaded") | [.name, .uploader.login, .created_at] | @tsv`,
  ]);
  const row = res.stdout
    .split('\n')
    .map((l) => l.split('\t'))
    .find(([name]) => name === assetName(key));
  return row ? { by: row[1], at: row[2] } : null;
}

/** CI: whether the iOS build can be skipped, for $GITHUB_OUTPUT. */
export async function printUpload(config, root) {
  const key = await fingerprint('ios', config, root);
  let upload = null;
  try {
    upload = await findUpload(await repoName(), key);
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
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'argent-e2e-upload-'));
  try {
    await runOk(
      'gh',
      [
        'release',
        'download',
        UPLOADS_TAG,
        '--repo',
        await repoName(),
        '--pattern',
        assetName(key),
        '--dir',
        tmp,
      ],
      { what: 'Downloading the uploaded iOS app' }
    );
    await runOk('tar', ['-xzf', path.join(tmp, assetName(key)), '-C', tmp], {
      what: 'Unpacking the uploaded iOS app',
    });
    const dir = path.join(tmp, key);
    const meta = readMeta(dir);
    if (
      meta?.key !== key ||
      meta.xcodeVersion !== config.ios.xcodeVersion ||
      !fs.existsSync(path.join(dir, APP, 'Info.plist'))
    )
      throw new RunError(
        `The uploaded iOS app ${assetName(key)} is not a build for this run (Xcode ${config.ios.xcodeVersion}, ${key}).`,
        { hint: 'Upload it again: yarn e2e upload-ios-app --rebuild' }
      );
    const dest = path.join(CACHE_DIR, 'ios', key);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(dir, dest, { recursive: true, verbatimSymlinks: true });
    console.log(`Using the uploaded app ${key}, built ${meta.builtAt}.`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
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

  const repo = await repoName();
  let key = await fingerprint('ios', config, root);
  const dir = () => path.join(CACHE_DIR, 'ios', key);
  if (!rebuild) {
    const upload = await findUpload(repo, key);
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

  const pack = path.join(workDir, key);
  fs.mkdirSync(pack, { recursive: true });
  fs.cpSync(app, path.join(pack, APP), {
    recursive: true,
    verbatimSymlinks: true,
  });
  fs.copyFileSync(path.join(dir(), 'meta.json'), path.join(pack, 'meta.json'));
  const file = path.join(workDir, assetName(key));
  await runOk(
    'tar',
    [
      '--no-xattrs',
      '--no-mac-metadata',
      // Not this computer's user name either.
      ...['--uid', '0', '--gid', '0', '--uname', '', '--gname', ''],
      ...['-czf', file, '-C', workDir, key],
    ],
    { what: 'tar', env: { ...process.env, COPYFILE_DISABLE: '1' } }
  );
  say(`Uploading ${(fs.statSync(file).size / 2 ** 20).toFixed(0)} MB`);
  const hint = `This needs write access to ${repo}.`;
  if (!(await uploadsRelease(repo))) {
    const res = await run('gh', [
      'release',
      'create',
      UPLOADS_TAG,
      '--repo',
      repo,
      '--prerelease',
      '--latest=false',
      '--title',
      'iOS test apps for CI (not a release)',
      '--notes',
      'The example app, built for the iOS simulator by `yarn e2e upload-ios-app`. The Mobile E2E workflow uses these instead of waiting for a macOS machine. Not for use in apps. See `.argent/README.md`.',
    ]);
    if (res.code !== 0)
      throw new RunError(
        `Could not create the ${UPLOADS_TAG} release: ${res.stderr.trim()}`,
        { hint }
      );
  }
  const up = await run('gh', [
    'release',
    'upload',
    UPLOADS_TAG,
    file,
    '--repo',
    repo,
    ...(rebuild ? ['--clobber'] : []),
  ]);
  if (up.code !== 0)
    throw new RunError(`The upload failed: ${up.stderr.trim()}`, { hint });
  say(
    `Uploaded ${key}. CI runs that start from now on skip the iOS build for this native code. A run that already waits for its iOS build does not notice: start it again (on a PR, add the run-e2e label again).`
  );
}
