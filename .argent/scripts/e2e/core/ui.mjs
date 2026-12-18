// Terminal output. In a terminal: finished tests scroll by, and a live footer
// shows what each platform is doing. In CI or a pipe: one plain line per event
// (GitHub Actions also gets a foldable group of steps per test and an error
// annotation per failure).

import { c, formatDuration, isCI, isTTY } from './util.mjs';

const LABEL = { ios: 'iOS', android: 'Android' };
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const GLYPH = {
  passed: c.green('✓'),
  failed: c.red('✗'),
  error: c.red('✗'),
  skipped: c.yellow('–'),
};

// `p` is a platform, or one of its devices when a run has several (`ios#2`
// prints as `iOS 2`).
export const platformLabel = (p) => {
  const [platform, n] = String(p).split('#');
  return `${LABEL[platform] ?? platform}${n ? ` ${n}` : ''}`;
};
const pad = (p) => platformLabel(p).padEnd(9);

function stepText(s) {
  if (!s) return '';
  if (s.kind === 'echo') return s.text ?? s.message ?? '';
  const what = s.tool ?? s.target;
  return what ? `${s.kind} ${what}` : s.kind;
}

function firstLine(text) {
  return String(text ?? '').split('\n')[0];
}

class LiveReporter {
  constructor() {
    this.state = {};
    this.footerLines = 0;
    this.frame = 0;
    this.timer = setInterval(() => this.redraw(), 120);
    this.timer.unref();
  }

  clearFooter() {
    if (this.footerLines)
      process.stdout.write(`\x1b[${this.footerLines}A\x1b[0J`);
    this.footerLines = 0;
  }

  redraw() {
    this.clearFooter();
    const now = Date.now();
    const width = (process.stdout.columns || 120) - 1;
    const visible = (l) => l.replace(/\x1b\[[0-9;]*m/g, '').length;
    // A footer line must not wrap, or clearing it would miss a line.
    const fit = (full, short) =>
      visible(full) <= width
        ? full
        : visible(short) <= width
          ? short
          : short.replace(/\x1b\[[0-9;]*m/g, '').slice(0, width);
    const out = Object.entries(this.state)
      .filter(([, s]) => !s.done)
      .map(([p, s]) => {
        const spin = c.cyan(SPINNER[this.frame % SPINNER.length]);
        const elapsed = c.dim(formatDuration(now - s.since));
        if (s.test) {
          const head = `${spin} ${c.bold(pad(p))} ${c.dim(`[${s.index}/${s.total}]`)} ${s.test.id}`;
          const step = s.step ? c.dim(` · ${stepText(s.step)}`) : '';
          return fit(`${head}${step} ${elapsed}`, `${head} ${elapsed}`);
        }
        return fit(
          `${spin} ${c.bold(pad(p))} ${s.phase ?? ''} ${elapsed}`,
          `${spin} ${c.bold(pad(p))} ${s.phase ?? ''}`
        );
      });
    if (out.length) process.stdout.write(`${out.join('\n')}\n`);
    this.footerLines = out.length;
    this.frame++;
  }

  print(line) {
    this.clearFooter();
    process.stdout.write(`${line}\n`);
    this.redraw();
  }

  phase(p, text) {
    this.state[p] = {
      ...this.state[p],
      phase: text,
      test: null,
      since: Date.now(),
    };
    this.redraw();
  }

  device(p, info) {
    this.print(
      `${c.bold(pad(p))} ${c.dim(`${info.device} · ${info.runtime}`)}`
    );
  }

  testStart(p, test, index, total) {
    this.state[p] = {
      ...this.state[p],
      test,
      index,
      total,
      step: null,
      since: Date.now(),
    };
  }

  step(p, test, s) {
    if (this.state[p]) this.state[p].step = s;
    if (s.kind === 'echo' && /once more/.test(s.text ?? ''))
      this.print(`  ${c.yellow('↻')} ${pad(p)} ${test.id} ${c.dim(s.text)}`);
  }

  testEnd(p, test, r) {
    if (this.state[p]) this.state[p].test = null;
    const retried = r.retried ? c.yellow(' (2nd attempt)') : '';
    this.print(
      `  ${GLYPH[r.status]} ${pad(p)} ${test.id} ${c.dim(formatDuration(r.durationMs))}${retried}`
    );
    if (r.failure)
      this.print(
        `      ${c.red(firstLine(r.failure.label ? `${r.failure.label}: ${r.failure.message}` : r.failure.message))}`
      );
  }

  note(p, text) {
    this.print(`${p ? `${c.bold(pad(p))} ` : ''}${c.yellow(text)}`);
  }

  testRequeued(p) {
    if (this.state[p]) this.state[p].test = null;
  }

  platformDone(p) {
    this.state[p] = { ...this.state[p], done: true };
    this.redraw();
  }

  stop() {
    clearInterval(this.timer);
    this.clearFooter();
  }
}

class PlainReporter {
  constructor({ groups }) {
    this.groups = groups && process.env.GITHUB_ACTIONS === 'true';
  }

  line(p, text) {
    const stamp = new Date().toISOString().slice(11, 19);
    console.log(`${c.gray(stamp)} ${p ? `[${platformLabel(p)}] ` : ''}${text}`);
  }

  phase(p, text) {
    this.line(p, text);
  }

  device(p, info) {
    this.line(p, `device: ${info.device} · ${info.runtime}`);
  }

  testStart(p, test, index, total) {
    if (this.groups)
      console.log(
        `::group::${platformLabel(p)} · ${test.id} (${index}/${total})`
      );
    else this.line(p, `▶ ${test.id} (${index}/${total})`);
  }

  step(p, test, s) {
    if (s.kind === 'echo') {
      if (s.text || s.message)
        this.line(p, `   ${c.dim(`# ${s.text ?? s.message}`)}`);
      return;
    }
    const glyph = s.status === 'pass' ? '✓' : s.status === 'skip' ? '–' : '✗';
    const reason =
      s.reason && s.status !== 'pass' ? ` — ${firstLine(s.reason)}` : '';
    this.line(
      p,
      `   ${glyph} ${stepText(s)} ${c.dim(formatDuration(s.durationMs))}${reason}`
    );
  }

  testEnd(p, test, r) {
    if (this.groups) console.log('::endgroup::');
    const retried = r.retried ? ' (2nd attempt)' : '';
    this.line(
      p,
      `${GLYPH[r.status]} ${test.id} ${formatDuration(r.durationMs)}${retried}`
    );
    if (r.failure) {
      const msg = r.failure.label
        ? `${r.failure.label}: ${r.failure.message}`
        : r.failure.message;
      this.line(p, `   ${msg.split('\n').join('\n   ')}`);
      if (isCI && process.env.GITHUB_ACTIONS === 'true') {
        console.log(
          `::error title=e2e ${platformLabel(p)}: ${test.id}::${msg.replace(/\n/g, '%0A')}`
        );
      }
    }
  }

  note(p, text) {
    this.line(p, c.yellow(text));
  }

  testRequeued(p, test) {
    if (this.groups) console.log('::endgroup::');
    this.line(p, `↻ ${test.id} (back in the queue)`);
  }

  platformDone() {}
  stop() {}
}

export function createReporter({ platforms, lanes = 1 }) {
  // Log groups only when a single device writes the log: with more, their
  // lines interleave.
  return isTTY
    ? new LiveReporter()
    : new PlainReporter({ groups: platforms.length === 1 && lanes === 1 });
}
