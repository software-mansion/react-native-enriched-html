// Runs the argent CLI with a Node it supports, and checks the environment
// (Node, argent version, tool-server, Argent Cloud login) before a run.
//
// Argent needs a newer Node than the rest of the repository (.nvmrc). Only
// argent gets it: E2E_NODE, else this process's Node if it is new enough, else
// the newest suitable Node installed with nvm.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  RunError,
  c,
  compareVersions,
  parseJson,
  run,
  runOk,
} from './util.mjs';

function nodeVersion(bin) {
  return run(bin, ['-v'])
    .then((r) => (r.code === 0 ? r.stdout.trim() : null))
    .catch(() => null);
}

async function findNode(minNode, warn) {
  if (process.env.E2E_NODE) {
    const v = await nodeVersion(process.env.E2E_NODE);
    if (!v)
      throw new RunError(
        `E2E_NODE (${process.env.E2E_NODE}) is not a working Node binary.`
      );
    if (compareVersions(v, minNode) < 0)
      warn(
        `E2E_NODE is Node ${v}; argent needs ${minNode} or newer. Going on anyway.`
      );
    return { bin: process.env.E2E_NODE, version: v };
  }
  if (compareVersions(process.version, minNode) >= 0)
    return { bin: process.execPath, version: process.version };
  const nvmDir = process.env.NVM_DIR || path.join(os.homedir(), '.nvm');
  const versionsDir = path.join(nvmDir, 'versions/node');
  const candidates = fs.existsSync(versionsDir)
    ? fs
        .readdirSync(versionsDir)
        .filter((v) => compareVersions(v, minNode) >= 0)
        .sort(compareVersions)
        .reverse()
    : [];
  for (const v of candidates) {
    const bin = path.join(versionsDir, v, 'bin/node');
    if (fs.existsSync(bin)) return { bin, version: v };
  }
  throw new RunError(
    `Argent needs Node ${minNode} or newer, and none was found (this shell runs ${process.version}).`,
    {
      hint: `Install one once with \`nvm install 22\` (your default Node stays as it is), or point E2E_NODE at a Node ${minNode}+ binary.`,
    }
  );
}

async function findArgentScript() {
  const res = await run('sh', ['-c', 'command -v argent']);
  const found = res.stdout.trim();
  if (res.code !== 0 || !found) {
    throw new RunError('argent not found on PATH.', {
      hint: 'Install it with `npm install -g @swmansion/argent`.',
    });
  }
  return fs.realpathSync(found);
}

function runnerHome() {
  const dir = path.join(os.homedir(), '.argent-e2e');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export class Argent {
  constructor({ node, script, cwd }) {
    this.node = node;
    this.script = script;
    this.cwd = cwd;
    // Argent's tool-server is spawned by the CLI with the same Node; keep it
    // first on PATH for anything argent starts. The API key never reaches the
    // tool-server: CI logs in before the runner starts and passes the key to
    // that step alone.
    //
    // The runner uses an Argent home of its own, so it gets a tool-server of
    // its own. The default one is shared with every agent on this machine, and
    // any of them (an `argent mcp` on an older Node, say) may restart it on a
    // Node that cannot reach remote simulators. The Argent Cloud sign-in lives
    // outside the Argent home, so it still applies. An ARGENT_HOME_DIR that is
    // already set (CI sets one for all its argent steps) is kept.
    const env = {
      ...process.env,
      PATH: `${path.dirname(node.bin)}${path.delimiter}${process.env.PATH}`,
      ARGENT_HOME_DIR: process.env.ARGENT_HOME_DIR || runnerHome(),
    };
    delete env.ARGENT_CLOUD_API_KEY;
    delete env.ARGENT_CLOUD_URL;
    this.env = env;
  }

  static async create({ config, cwd, warn }) {
    const node = await findNode(config.argent.minNode, warn);
    const script = await findArgentScript();
    return new Argent({ node, script, cwd });
  }

  /** The same Argent, with every call's output appended to logFile. */
  withLog(logFile) {
    const scoped = Object.create(this);
    scoped.logFile = logFile;
    return scoped;
  }

  run(args, opts = {}) {
    return run(this.node.bin, [this.script, ...args], {
      cwd: this.cwd,
      env: this.env,
      logFile: this.logFile,
      ...opts,
    });
  }

  runOk(args, opts = {}) {
    return runOk(this.node.bin, [this.script, ...args], {
      cwd: this.cwd,
      env: this.env,
      logFile: this.logFile,
      what: `argent ${args.slice(0, 2).join(' ')}`,
      ...opts,
    });
  }

  async json(args, what) {
    const res = await this.runOk([...args, '--json'], { what });
    return parseJson(res.stdout, what ?? `argent ${args.join(' ')}`);
  }

  async version() {
    const res = await this.runOk(['--version']);
    return res.stdout.trim().replace(/^v/, '');
  }

  /**
   * The runner's own tool-server (see the constructor) may still run on an
   * older Node from an earlier run with another E2E_NODE, and that Node cannot
   * reach remote simulators. Stop it so the next call starts one on our Node.
   * Only the runner's Argent home is looked at: other tool-servers are left
   * alone.
   */
  async ensureToolServer(minNode, note) {
    const res = await this.run(['server', 'status', '--json']);
    let status;
    try {
      status = JSON.parse(res.stdout);
    } catch {
      return;
    }
    if (!status?.running || !status.pid) return;
    const ps = await run('ps', ['-o', 'command=', '-p', String(status.pid)]);
    const bin = ps.stdout.trim().split(/\s+/)[0];
    const v = bin ? await nodeVersion(bin) : null;
    // Only when a restart helps: the new one runs on this.node.
    if (
      v &&
      compareVersions(v, minNode) < 0 &&
      compareVersions(v, this.node.version) < 0
    ) {
      note(
        `Restarting argent's tool-server: it runs on Node ${v}, and argent needs ${minNode}+.`
      );
      await this.run(['server', 'stop']);
    }
  }

  /** Checks the Argent Cloud login and that it may lease these platforms. */
  async checkCloud(platforms, attempt = 1) {
    const res = await this.run(['cloud', 'status', '--json']);
    if (res.code !== 0) {
      const msg = (res.stderr || res.stdout).trim();
      if (/not logged in|no longer valid/i.test(msg)) {
        throw new RunError('Not logged in to Argent Cloud.', {
          hint:
            process.env.GITHUB_ACTIONS === 'true'
              ? 'The workflow logs in with the ARGENT_CLOUD_API_KEY secret before this step.'
              : 'Run `argent cloud login` (it opens the browser), then try again.',
        });
      }
      throw new RunError(`argent cloud status failed: ${msg}`);
    }
    const status = parseJson(res.stdout, 'argent cloud status');
    const allowed = status.platforms ?? [];
    const missing = platforms.filter((p) => !allowed.includes(p));
    // Argent Cloud has now and then left a platform out of the list for a
    // moment; ask again before giving up.
    if (missing.length && attempt < 3) {
      await new Promise((r) => setTimeout(r, 3000 * attempt));
      return this.checkCloud(platforms, attempt + 1);
    }
    if (missing.length) {
      throw new RunError(
        `This Argent Cloud login may not lease ${missing.join(' or ')} devices (it may lease: ${allowed.join(', ') || 'none'}).`,
        {
          hint: 'Run with --platform for the other platform, or ask the Argent team to enable it for your account.',
        }
      );
    }
    return status;
  }
}

export const describeNode = (argent) =>
  `${c.dim(`argent on Node ${argent.node.version}`)}`;
