// The run's report: .argent/artifacts/<date>_<time>_<branch>_<sha>/
//
//   index.html       open in a browser: every test, grouped by platform; failed
//                    snapshots as baseline / current / diff, side by side or on
//                    a slider; other failures with their message and last screen
//   report.json      the same data, for tools
//   <platform>/...   the images argent exported, and the run logs
//
// Locally the newest KEEP_RUNS runs are kept, and `latest` points at the newest.

import fs from 'node:fs';
import path from 'node:path';

import { ARTIFACTS_DIR } from './util.mjs';
import { platformLabel } from './ui.mjs';

const KEEP_RUNS = 10;

export function createRunDir({ branch, sha, startedAt }) {
  const pad = (n) => String(n).padStart(2, '0');
  const d = startedAt;
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  const safeBranch = (branch || 'detached')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const dir = path.join(
    ARTIFACTS_DIR,
    [stamp, safeBranch, sha].filter(Boolean).join('_')
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function pruneRuns(keepDir) {
  if (!fs.existsSync(ARTIFACTS_DIR)) return;
  const runs = fs
    .readdirSync(ARTIFACTS_DIR)
    .filter((d) => /^\d{4}-\d{2}-\d{2}_/.test(d))
    .sort()
    .reverse();
  for (const d of runs.slice(KEEP_RUNS)) {
    const full = path.join(ARTIFACTS_DIR, d);
    if (full !== keepDir) fs.rmSync(full, { recursive: true, force: true });
  }
  const latest = path.join(ARTIFACTS_DIR, 'latest');
  try {
    fs.rmSync(latest, { force: true });
    fs.symlinkSync(path.basename(keepDir), latest);
  } catch {
    /* not important */
  }
}

export function counts(tests) {
  const n = { passed: 0, failed: 0, error: 0, skipped: 0 };
  for (const t of tests) n[t.status] = (n[t.status] ?? 0) + 1;
  return n;
}

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const anchorOf = (platform, testId) =>
  `${platform}-${testId}`.replace(/[^A-Za-z0-9_-]+/g, '-');

function fmt(ms) {
  if (ms == null) return '';
  const s = ms / 1000;
  if (s < 59.95) return `${s.toFixed(1)} s`;
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

function img(runDir, file, alt) {
  if (!file) return '<div class="missing">not available</div>';
  const rel = path
    .relative(runDir, file)
    .split(path.sep)
    .map(encodeURIComponent)
    .join('/');
  return `<a href="${rel}" target="_blank"><img src="${rel}" alt="${esc(alt)}" loading="lazy"></a>`;
}

function snapshotHtml(runDir, snap) {
  const rel = (f) =>
    f
      ? path
          .relative(runDir, f)
          .split(path.sep)
          .map(encodeURIComponent)
          .join('/')
      : '';
  const slider =
    snap.baseline && snap.current
      ? `<div class="slider" style="--pos:50%">
           <img src="${rel(snap.baseline)}" alt="baseline">
           <img class="top" src="${rel(snap.current)}" alt="current">
           <input type="range" min="0" max="100" value="50" aria-label="Slide between baseline and current">
         </div>`
      : '';
  return `<div class="snapshot">
    <div class="snap-head"><span class="snap-name">snapshot ${esc(snap.name)}</span>
      <span class="modes"><button class="on" data-mode="sbs">Side by side</button><button data-mode="slider"${slider ? '' : ' disabled'}>Slider</button></span></div>
    <div class="mode sbs"><figure><figcaption>Baseline</figcaption>${img(runDir, snap.baseline, 'baseline')}</figure>
      <figure><figcaption>Current</figcaption>${img(runDir, snap.current, 'current')}</figure>
      <figure><figcaption>Diff</figcaption>${img(runDir, snap.diff, 'diff')}</figure></div>
    <div class="mode slider-mode" hidden><p class="hint">Left: baseline · right: current</p>${slider}</div>
  </div>`;
}

function testHtml(runDir, platform, t) {
  const status = {
    passed: 'pass',
    failed: 'fail',
    error: 'fail',
    skipped: 'skip',
  }[t.status];
  const glyph = { pass: '✓', fail: '✗', skip: '–' }[status];
  const badges = [
    t.accessibility ? '<span class="badge">large text</span>' : '',
    t.retried ? '<span class="badge warn">2nd attempt</span>' : '',
    t.device ? `<span class="badge">device ${t.device}</span>` : '',
  ].join('');
  let body = '';
  if (t.failure) {
    const where = t.failure.step
      ? `Step ${t.failure.step}: <code>${esc(t.failure.label)}</code>`
      : '';
    body += `<div class="failure">${where ? `<div class="where">${where}</div>` : ''}<pre>${esc(t.failure.message)}</pre></div>`;
  }
  for (const snap of t.artifacts?.snapshots ?? [])
    body += snapshotHtml(runDir, snap);
  if (
    t.failure &&
    !(t.artifacts?.snapshots ?? []).length &&
    (t.artifacts?.screens ?? []).length
  ) {
    body += `<div class="screens">${t.artifacts.screens.map((s) => `<figure><figcaption>Screen when it failed</figcaption>${img(runDir, s, 'screen')}</figure>`).join('')}</div>`;
  }
  if (t.baselineWrites?.length) {
    body += `<div class="writes"><div class="where">Baselines written</div><ul>${t.baselineWrites.map((w) => `<li><code>${esc(w.path)}</code>${w.error ? ` — <span class="err">${esc(w.error)}</span>` : ''}</li>`).join('')}</ul></div>`;
  }
  const open = status === 'fail' ? ' open' : '';
  return `<details class="test ${status}" id="${anchorOf(platform, t.id)}"${open}>
    <summary><span class="glyph">${glyph}</span><span class="tid">${esc(t.id)}</span>${badges}<span class="dur">${fmt(t.durationMs)}</span></summary>
    ${body || '<p class="ok">Passed.</p>'}
  </details>`;
}

function platformHtml(runDir, platform, p) {
  const n = counts(p.tests);
  const info = p.info
    ? `${esc(p.info.device)} · ${esc(p.info.runtime)}${p.devices > 1 ? ` · ${p.devices} devices` : ''}`
    : '';
  const app = p.app
    ? ` · app: ${p.app.source === 'cache' ? 'cached native build + this JS' : 'full native build'}`
    : '';
  // A device that failed while others carried on is shown too.
  const errors = p.error
    ? [p.error]
    : (p.laneErrors ?? []).map((e) => ({
        ...e,
        message: `Device ${e.device}: ${e.message}`,
      }));
  const error = errors
    .map(
      (e) =>
        `<div class="failure platform-error"><pre>${esc(e.message)}${e.hint ? `\n\n${esc(e.hint)}` : ''}</pre></div>`
    )
    .join('\n');
  const failed = p.tests.filter(
    (t) => t.status === 'failed' || t.status === 'error'
  );
  const others = p.tests.filter(
    (t) => !(t.status === 'failed' || t.status === 'error')
  );
  return `<section class="platform">
    <h2>${platformLabel(platform)} <span class="counts"><span class="pass">${n.passed} passed</span> · <span class="fail">${n.failed + n.error} failed</span>${n.skipped ? ` · ${n.skipped} not run` : ''}</span></h2>
    <p class="meta">${info}${app}${p.durationMs ? ` · ${fmt(p.durationMs)}` : ''}</p>
    ${error}
    ${failed.map((t) => testHtml(runDir, platform, t)).join('\n')}
    ${others.map((t) => testHtml(runDir, platform, t)).join('\n')}
  </section>`;
}

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1d1d1f;--muted:#6e6e73;--card:#f5f5f7;--line:#d2d2d7;--pass:#1a7f37;--fail:#cf222e;--warn:#9a6700}
@media (prefers-color-scheme:dark){:root{--bg:#161618;--fg:#f5f5f7;--muted:#a1a1a6;--card:#232326;--line:#3a3a3d;--pass:#3fb950;--fail:#f85149;--warn:#d29922}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:1200px;margin:0 auto;padding:24px}
header h1{font-size:22px;margin:0 0 4px}header .meta{color:var(--muted);margin:0}
.verdict{display:inline-block;font-weight:600;padding:2px 10px;border-radius:999px;margin-right:8px;color:#fff}
.verdict.pass{background:var(--pass)}.verdict.fail{background:var(--fail)}
h2{font-size:18px;margin:32px 0 4px;display:flex;gap:12px;align-items:baseline}
.counts{font-size:14px;font-weight:400;color:var(--muted)}.counts .pass{color:var(--pass)}.counts .fail{color:var(--fail)}
.meta{color:var(--muted);margin:0 0 12px}
details.test{background:var(--card);border:1px solid var(--line);border-radius:10px;margin:8px 0;padding:0 14px}
details.test summary{cursor:pointer;padding:10px 0;display:flex;gap:10px;align-items:center;list-style:none}
details.test summary::-webkit-details-marker{display:none}
.glyph{font-weight:700;width:1em}.pass .glyph{color:var(--pass)}.fail .glyph{color:var(--fail)}.skip .glyph{color:var(--warn)}
.tid{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}.dur{margin-left:auto;color:var(--muted)}
.badge{font-size:12px;border:1px solid var(--line);border-radius:999px;padding:0 8px;color:var(--muted)}.badge.warn{color:var(--warn);border-color:var(--warn)}
.failure pre{white-space:pre-wrap;background:var(--bg);border-left:3px solid var(--fail);padding:10px 12px;margin:0 0 12px;border-radius:4px;font-size:13px}
.where{color:var(--muted);margin-bottom:6px}.ok{color:var(--muted);margin:0 0 12px}
.snapshot{margin:0 0 16px}.snap-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.snap-name{font-family:ui-monospace,Menlo,monospace}
.modes button{font:inherit;border:1px solid var(--line);background:var(--bg);color:var(--fg);padding:2px 10px;cursor:pointer}
.modes button:first-child{border-radius:6px 0 0 6px}.modes button:last-child{border-radius:0 6px 6px 0}.modes button.on{background:var(--fg);color:var(--bg)}
.sbs,.screens{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
figure{margin:0}figcaption{color:var(--muted);font-size:12px;margin-bottom:4px}
img{max-width:100%;border:1px solid var(--line);border-radius:6px;display:block;background:repeating-conic-gradient(#8882 0 25%,transparent 0 50%) 0 0/16px 16px}
.missing{color:var(--muted);font-style:italic}
.slider{position:relative;display:inline-block;max-width:420px}.slider img{display:block}
.slider .top{position:absolute;inset:0;clip-path:inset(0 0 0 var(--pos))}
.slider input{position:absolute;left:0;right:0;bottom:-28px;width:100%}
.slider-mode{padding-bottom:32px}.hint{color:var(--muted);font-size:12px}
.writes ul{margin:4px 0 12px}.err{color:var(--fail)}
`;

const JS = `
document.querySelectorAll('.snapshot').forEach(function (el) {
  el.querySelectorAll('.modes button').forEach(function (b) {
    b.addEventListener('click', function () {
      el.querySelectorAll('.modes button').forEach(function (x) { x.classList.toggle('on', x === b); });
      el.querySelector('.sbs').hidden = b.dataset.mode !== 'sbs';
      el.querySelector('.slider-mode').hidden = b.dataset.mode !== 'slider';
    });
  });
  var s = el.querySelector('.slider');
  if (s) s.querySelector('input').addEventListener('input', function (e) { s.style.setProperty('--pos', e.target.value + '%'); });
});
if (location.hash) { var t = document.getElementById(location.hash.slice(1)); if (t) { t.open = true; t.scrollIntoView(); } }
`;

export function writeReport(run) {
  const all = Object.values(run.platforms).flatMap((p) => p.tests);
  const n = counts(all);
  const ok = run.ok;
  const title =
    `e2e ${ok ? 'passed' : 'failed'} — ${run.branch ?? ''} ${run.sha ?? ''}`.trim();
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head>
<body><main>
<header><h1><span class="verdict ${ok ? 'pass' : 'fail'}">${ok ? 'PASS' : 'FAIL'}</span>Argent e2e run</h1>
<p class="meta">${esc(run.startedAt.toLocaleString())} · ${esc(run.branch)} @ ${esc(run.sha)}${run.pr ? ` · PR #${esc(run.pr)}` : ''} · ${n.passed} passed, ${n.failed + n.error} failed${n.skipped ? `, ${n.skipped} not run` : ''} · ${fmt(run.durationMs)}${run.updateBaselines ? ' · <strong>recorded baselines</strong>' : ''}</p></header>
${Object.entries(run.platforms)
  .map(([p, data]) => platformHtml(run.runDir, p, data))
  .join('\n')}
</main><script>${JS}</script></body></html>
`;
  const file = path.join(run.runDir, 'index.html');
  fs.writeFileSync(file, html);
  const json = { ...run, startedAt: run.startedAt.toISOString() };
  fs.writeFileSync(
    path.join(run.runDir, 'report.json'),
    `${JSON.stringify(json, null, 2)}\n`
  );
  return file;
}

/** Markdown for the GitHub Actions job summary. */
export function githubSummary(run) {
  const lines = [`## Argent e2e: ${run.ok ? '✅ passed' : '❌ failed'}`, ''];
  for (const [p, data] of Object.entries(run.platforms)) {
    const n = counts(data.tests);
    lines.push(`### ${platformLabel(p)}`, '');
    if (data.info)
      lines.push(
        `${data.info.device} · ${data.info.runtime}${data.devices > 1 ? ` · ${data.devices} devices` : ''}`,
        ''
      );
    const errors = data.error
      ? [data.error]
      : (data.laneErrors ?? []).map((e) => ({
          ...e,
          message: `Device ${e.device}: ${e.message}`,
        }));
    for (const e of errors)
      lines.push(
        `> **${e.message.split('\n')[0]}**${e.hint ? `  \n> ${e.hint}` : ''}`,
        ''
      );
    lines.push(
      `${n.passed} passed · ${n.failed + n.error} failed${n.skipped ? ` · ${n.skipped} not run` : ''} · ${fmt(data.durationMs)}`,
      ''
    );
    if (data.tests.length) {
      lines.push('| | Test | Time | Failure |', '|---|---|---|---|');
      for (const t of data.tests) {
        const g = { passed: '✅', failed: '❌', error: '❌', skipped: '➖' }[
          t.status
        ];
        const why = t.failure
          ? `${t.failure.step ? `step ${t.failure.step} \`${t.failure.label}\`: ` : ''}${t.failure.message.split('\n')[0]}`.replace(
              /\|/g,
              '\\|'
            )
          : '';
        lines.push(
          `| ${g} | \`${t.id}\`${t.retried ? ' (2nd attempt)' : ''} | ${fmt(t.durationMs)} | ${why} |`
        );
      }
      lines.push('');
    }
  }
  lines.push(
    'The `argent-e2e-report-…` artifact holds the HTML report with the screenshots: download it and open `index.html`.'
  );
  return `${lines.join('\n')}\n`;
}
