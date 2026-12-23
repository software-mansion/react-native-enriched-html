// Argent Cloud devices: lease, check against the pins in .argent/e2e.config.json,
// prepare (a lease is a wiped device), install the app, release.
//
// A run uses one or more devices per platform (devicesPerPlatform in the
// config). Android leases one emulator per device; iOS leases one machine and
// boots that many simulators on it. Every lease is released when the run ends, also on Ctrl-C; Argent
// Cloud's own idle timeout (15 min) is the safety net.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { REPO_ROOT, RunError, parseJson, run, runOk, sleep } from './util.mjs';

const SAMPLE_IMAGE = path.join(REPO_ROOT, '.argent/assets/sample_image.jpg');
const PIN_HINT =
  'Snapshot baselines belong to the pinned device. Update the pin in .argent/e2e.config.json on purpose, then re-record the baselines with `yarn e2e --update-baselines`.';

function adbBin() {
  const sdk =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    [
      path.join(os.homedir(), 'Library/Android/sdk'),
      path.join(os.homedir(), 'Android/Sdk'),
    ].find((d) => fs.existsSync(d));
  const candidate = sdk ? path.join(sdk, 'platform-tools/adb') : null;
  return candidate && fs.existsSync(candidate) ? candidate : 'adb';
}

class CloudDevice {
  constructor({ argent, config, log, logFile, lane = 1 }) {
    // Every command for this device goes to the platform's run log.
    this.argent = logFile ? argent.withLog(logFile) : argent;
    this.logFile = logFile;
    this.config = config;
    this.log = log; // (message) => void, for the run log
    this.lane = lane; // 1, 2, …: which of the platform's devices this is
    this.leaseId = null;
  }

  async release() {
    if (!this.leaseId) return;
    const id = this.leaseId;
    this.leaseId = null;
    await this.argent.run(['cloud', 'release', '--lease', id]);
  }

  /**
   * Installs the app, once more if that fails: a device that was just booted
   * can be too slow ("the install took longer than the install service allows").
   */
  async cloudInstall(args) {
    const install = () =>
      this.argent.runOk(['cloud', 'install', ...args], {
        what: 'argent cloud install',
      });
    try {
      await install();
    } catch (err) {
      this.log(`Installing the app failed, trying again: ${err.message}`);
      await sleep(10_000);
      await install();
    }
  }

  /** Makes sure that the photo a test may pick is in the device's library. */
  async photosReady() {}

  /** What `yarn e2e hold` saves, so later runs can use the held device. */
  toState() {
    return { platform: this.platform, leaseId: this.leaseId, info: this.info };
  }

  restore(state) {
    Object.assign(this, state);
    return this;
  }
}

export class IosDevice extends CloudDevice {
  platform = 'ios';
  argentPlatform = 'ios-remote';

  get id() {
    return `remote:${this.udid}`;
  }

  async acquire(onPhase) {
    await this.lease(onPhase);
    await this.setup(onPhase);
  }

  /**
   * Another simulator on the machine `host` leased: no lease of its own (so
   * release() leaves the machine to the host), only setup() to follow.
   */
  shareLease(host) {
    this.machine = host.machine;
    this.info = host.info;
    return this;
  }

  /** Leases a machine and checks its runtime against the pin. */
  async lease(onPhase) {
    const pin = this.config.ios;
    onPhase('waiting for an Argent Cloud iOS machine');
    const res = await this.argent.run([
      'cloud',
      'acquire',
      '--platform',
      'ios',
      '--timeout',
      String(pin.acquireTimeoutMinutes * 60),
      '--json',
    ]);
    const out = `${res.stdout}\n${res.stderr}`.trim();
    if (res.code !== 0)
      throw new RunError(
        `Could not lease an iOS machine: ${out.split('\n').pop()}`
      );
    let lease = null;
    try {
      lease = parseJson(res.stdout, 'argent cloud acquire');
    } catch {
      /* older clients print text */
    }
    this.leaseId =
      lease?.lease_id ??
      lease?.lease ??
      out.match(/lease ([0-9a-f-]{16,})/)?.[1] ??
      null;
    if (!this.leaseId)
      throw new RunError(
        `Leased an iOS machine but could not read its lease id:\n${out}`
      );
    this.machine =
      lease?.machine_id ??
      lease?.machine ??
      out.match(/machine (\S+)/)?.[1] ??
      '';
    this.keepalive = spawn(
      this.argent.node.bin,
      [this.argent.script, 'cloud', 'keepalive', '3h'],
      { env: this.argent.env, stdio: 'ignore' }
    );

    onPhase('checking the iOS runtime against the pin');
    const { runtimes } = await this.simctlJson(['list', 'runtimes']);
    const runtime = runtimes.find((r) => r.identifier === pin.runtime);
    if (!runtime || runtime.buildversion !== pin.runtimeBuild) {
      const available = runtimes
        .map((r) => `${r.identifier} (${r.buildversion})`)
        .join(', ');
      throw new RunError(
        runtime
          ? `The Argent Cloud machine has ${pin.runtime} as build ${runtime.buildversion}, but the pin is build ${pin.runtimeBuild}.`
          : `The Argent Cloud machine has no ${pin.runtime} (build ${pin.runtimeBuild}). Available: ${available}.`,
        { hint: PIN_HINT }
      );
    }
    const { devicetypes } = await this.simctlJson(['list', 'devicetypes']);
    if (!devicetypes.some((d) => d.identifier === pin.deviceType)) {
      throw new RunError(
        `The Argent Cloud machine has no ${pin.deviceType} device type.`,
        { hint: PIN_HINT }
      );
    }
    this.info = {
      device: pin.deviceType.split('.').pop(),
      runtime: `${runtime.name} (${runtime.buildversion})`,
      machine: this.machine,
    };
  }

  /** Creates, boots and prepares this device's simulator on the machine. */
  async setup(onPhase) {
    const pin = this.config.ios;
    const name =
      this.lane > 1 ? `${pin.simulatorName}-${this.lane}` : pin.simulatorName;
    onPhase('creating and booting the simulator');
    const { devices } = await this.simctlJson(['list', 'devices']);
    const existing = Object.values(devices)
      .flat()
      .find((d) => d.name === name && d.isAvailable !== false);
    this.udid =
      existing?.udid ??
      (
        await this.simctl(['create', name, pin.deviceType, pin.runtime])
      ).stdout.trim();
    await this.simctl(['bootstatus', this.udid, '-b']);

    onPhase('preparing the simulator');
    // Same keyboard settings as the Maestro setup: no autocorrection, spell
    // checking or auto-capitalization. Argent types with key events (Maestro
    // used XCUITest), so also no smart quotes or dashes (they would turn the
    // quotes of a typed HTML attribute into curly ones) and no ". " for a
    // double space. No predictive text bar either, so the keyboard looks the
    // same on every run. Written through `defaults` inside the simulator, as a
    // hosted machine's files are out of reach.
    // One command for all of them: right after the boot each takes 2-30 s.
    const off = [
      'KeyboardAutocorrection',
      'KeyboardCheckSpelling',
      'KeyboardAutocapitalization',
      'KeyboardPrediction',
      'KeyboardPeriodShortcut',
      'SmartQuotesEnabled',
      'SmartDashesEnabled',
    ];
    await this.writeDefaults(
      'com.apple.keyboard.preferences',
      `<dict>${off.map((key) => `<key>${key}</key><false/>`).join('')}</dict>`
    );
    // Without this iOS asks "Open in EnrichedTextInputExample?" for the links
    // that set a screen's value (.argent/fragments/set_*_value.yaml).
    await this.writeDefaults(
      'com.apple.launchservices.schemeapproval',
      `<dict><key>com.apple.CoreSimulator.CoreSimulatorBridge--&gt;enriched-example</key><string>${this.config.ios.bundleId}</string></dict>`
    );
  }

  // Can take 2 min on a fresh simulator and slows down what runs next to it, so
  // it is not part of the setup: only a device that gets a test with photos
  // adds one.
  photosReady() {
    this.photos ??= this.argent
      .run(['cloud', 'simctl', 'addmedia', this.udid, SAMPLE_IMAGE])
      .then((media) => {
        if (media.code !== 0)
          this.log(
            `Could not add the sample image to the photo library: ${(media.stderr || media.stdout).trim()}`
          );
      });
    return this.photos;
  }

  writeDefaults(domain, plist) {
    return this.simctl([
      'spawn',
      this.udid,
      'defaults',
      'write',
      domain,
      plist,
    ]);
  }

  simctl(args) {
    return this.argent.runOk(['cloud', 'simctl', ...args], {
      what: `simctl ${args[0]}`,
    });
  }

  async simctlJson(args) {
    const res = await this.simctl([...args, '--json']);
    return parseJson(res.stdout, `simctl ${args.join(' ')}`);
  }

  async install(appPath, onPhase) {
    onPhase('uploading and installing the app');
    await this.cloudInstall([this.udid, appPath]);
  }

  /**
   * After a failed app restart: the same terminate call by hand. The
   * tool-server's error leaves out what the call printed.
   */
  async diagnoseRestart() {
    const res = await this.argent.run([
      'cloud',
      'simctl',
      'terminate',
      this.udid,
      this.config.ios.bundleId,
    ]);
    const out = `${res.stderr}\n${res.stdout}`
      .trim()
      .replace(/\s*\n\s*/g, ' | ');
    return `simctl terminate by hand: exit ${res.code}${out ? `: ${out}` : ''}`;
  }

  async setFontScale(size) {
    await this.simctl([
      'ui',
      this.udid,
      'content_size',
      this.config.fontScales[size].ios,
    ]);
  }

  async release() {
    this.keepalive?.kill();
    await super.release();
  }

  toState() {
    return {
      ...super.toState(),
      udid: this.udid,
      machine: this.machine,
      photos: this.photos ? true : undefined, // already added, do not add again
    };
  }

  /** Resets the idle timeout of the lease (hold mode pings now and then). */
  async ping() {
    await this.argent.run(['cloud', 'keepalive']);
  }
}

export class AndroidDevice extends CloudDevice {
  platform = 'android';
  argentPlatform = 'android';

  get id() {
    return this.serial;
  }

  adb(args, opts = {}) {
    return runOk(adbBin(), ['-s', this.serial, ...args], {
      what: `adb ${args.slice(0, 2).join(' ')}`,
      logFile: this.logFile,
      ...opts,
    });
  }

  async shell(cmd) {
    return (await this.adb(['shell', cmd])).stdout.trim();
  }

  async acquire(onPhase) {
    const pin = this.config.android;
    onPhase('checking the Argent Cloud catalog for the pinned emulator');
    // Argent Cloud has now and then answered "Android access is not enabled
    // for this organization" for a moment, to a key that leases Android fine
    // the next minute; ask again before giving up.
    let catalog;
    for (let attempt = 1; ; attempt++) {
      try {
        catalog = await this.argent.json(
          ['cloud', 'configs', '--platform', 'android'],
          'argent cloud configs'
        );
        break;
      } catch (err) {
        if (attempt >= 4) throw err;
        this.log(`argent cloud configs failed, asking again: ${err.message}`);
        await new Promise((r) => setTimeout(r, 10000 * attempt));
      }
    }
    const preset = (catalog.presets ?? []).find((p) => p.id === pin.device);
    if (!preset || !(preset.api_levels ?? []).includes(pin.apiLevel)) {
      const available = (catalog.presets ?? [])
        .map((p) => `${p.id} (API ${(p.api_levels ?? []).join('/')})`)
        .join(', ');
      throw new RunError(
        `Argent Cloud offers no ${pin.device} emulator with API ${pin.apiLevel}. Available: ${available || 'none'}.`,
        { hint: PIN_HINT }
      );
    }

    const fast = (preset.snapshot_api_levels ?? []).includes(pin.apiLevel);
    onPhase(
      `leasing a ${preset.label} (API ${pin.apiLevel}) emulator${fast ? '' : ' — booted on demand, about 40 s'}`
    );
    const res = await this.argent.run([
      'cloud',
      'acquire',
      '--platform',
      'android',
      '--device',
      pin.device,
      '--api-level',
      String(pin.apiLevel),
      '--timeout',
      String(pin.acquireTimeoutMinutes * 60),
      '--json',
    ]);
    if (res.code !== 0)
      throw new RunError(
        `Could not lease an Android emulator: ${`${res.stderr}\n${res.stdout}`.trim().split('\n').pop()}`
      );
    const lease = parseJson(res.stdout, 'argent cloud acquire');
    this.leaseId = lease.lease_id;
    this.serial = lease.adb_serial;
    if (!this.serial)
      throw new RunError(
        'The Android lease has no adb serial (adb connect failed?).'
      );

    onPhase('waiting for the emulator to boot');
    for (let i = 0; ; i++) {
      const r = await run(adbBin(), [
        '-s',
        this.serial,
        'shell',
        'getprop',
        'sys.boot_completed',
      ]);
      if (r.stdout.trim() === '1') break;
      if (i > 120)
        throw new RunError(
          'The emulator did not finish booting within 4 minutes.'
        );
      await sleep(2000);
    }

    onPhase('checking the system image against the pin');
    const fingerprint = await this.shell('getprop ro.build.fingerprint');
    if (fingerprint !== pin.buildFingerprint) {
      throw new RunError(
        `The Argent Cloud emulator runs a different system image than the pin.\n  pinned: ${pin.buildFingerprint}\n  found:  ${fingerprint}`,
        { hint: PIN_HINT }
      );
    }
    this.info = {
      device: `${preset.label} (${preset.width}x${preset.height} @ ${preset.density}dpi)`,
      runtime: `API ${pin.apiLevel} — ${fingerprint}`,
      instance: lease.instance_id,
    };

    onPhase('preparing the emulator');
    // No soft keyboard and no spell checker (as the Maestro setup): typing goes
    // in as key events, so suggestions and IME UI cannot get in the way.
    const imes = (await this.shell('ime list -a -s'))
      .split('\n')
      .map((l) => l.trim().split('/')[0])
      .filter(Boolean);
    for (const pkg of new Set(imes))
      await this.shell(`pm disable-user --user 0 ${pkg}`);
    await this.shell('settings put secure spell_checker_enabled 0');
    for (const s of [
      'window_animation_scale',
      'transition_animation_scale',
      'animator_duration_scale',
    ]) {
      await this.shell(`settings put global ${s} 0`);
    }
    // One known image in the gallery. Shared storage comes up a little after
    // boot_completed, so retry for a while; a test that needs the image fails
    // on its own if this did not work.
    const seed = '/sdcard/Pictures/sample_image_seed.jpg';
    let seeded = false;
    let lastError = '';
    for (let i = 0; i < 15 && !seeded; i++) {
      if (i) await sleep(2000);
      const logFile = this.logFile;
      await run(
        adbBin(),
        [
          '-s',
          this.serial,
          'shell',
          'mkdir -p /sdcard/Pictures; rm -rf /sdcard/DCIM/* /sdcard/Pictures/*',
        ],
        { logFile }
      );
      const push = await run(
        adbBin(),
        ['-s', this.serial, 'push', SAMPLE_IMAGE, seed],
        { logFile }
      );
      seeded = push.code === 0;
      lastError = (push.stderr || push.stdout).trim().split('\n').pop();
    }
    if (seeded) {
      await this.shell(
        `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${seed}`
      );
    } else {
      this.log(`Could not add the sample image to the gallery: ${lastError}`);
    }
  }

  async install(appPath, onPhase) {
    onPhase('uploading and installing the app');
    await this.cloudInstall(['--grant-permissions', this.serial, appPath]);
  }

  async setFontScale(size) {
    await this.shell(
      `settings put system font_scale ${this.config.fontScales[size].android}`
    );
  }

  async release() {
    const serial = this.serial;
    await super.release();
    if (serial) await run(adbBin(), ['disconnect', serial]).catch(() => {});
  }

  toState() {
    return { ...super.toState(), serial: this.serial };
  }

  async ping() {
    await this.argent.run(['cloud', 'keepalive']);
    await run(adbBin(), ['-s', this.serial, 'shell', 'true']);
  }
}

export function createDevice(platform, opts) {
  return platform === 'ios' ? new IosDevice(opts) : new AndroidDevice(opts);
}
