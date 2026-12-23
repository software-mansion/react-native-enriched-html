# Argent mobile e2e tests

Mobile e2e tests that run with [Argent](https://docs.swmansion.com/argent/docs/features/e2e)
on iOS simulators and Android emulators from
[Argent Cloud](https://docs.swmansion.com/argent/docs/cloud/fundamentals/getting-started).
They replace the Maestro suite in `.maestro/`, which stays until the port is done.

Every run, on your computer and in CI, uses the same pinned Argent Cloud devices
(`.argent/e2e.config.json`), so a test gives the same screenshots wherever it runs. You run
the tests from your terminal with `yarn e2e`; CI runs the same runner to check a branch or a
PR without checking it out.

## Running the tests: `yarn e2e`

```
yarn e2e [test ...] [--platform ios|android] [--update-baselines] [--rebuild] [--pr <number>]
yarn e2e upload-ios-app [--pr <number>] [--rebuild]
```

| Argument / option    | Effect                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `test ...`           | Test files or directories under `.argent/e2e/`, relative to where you run `yarn`. Default: every test.                                      |
| `--platform <p>`     | Only `ios` or only `android`. Default: both, at the same time (two devices each).                                                           |
| `--update-baselines` | Record snapshot baselines instead of comparing them. They go straight into `__baselines__/`: review them with `git diff` before committing. |
| `--rebuild`          | Full native build, even if a cached one fits.                                                                                               |
| `--pr <number>`      | Run a pull request's code from a temporary git worktree, without switching your checkout. Needs the GitHub CLI (`gh auth login`).           |
| `-h`, `--help`       | Show the help.                                                                                                                              |

Examples:

```sh
yarn e2e                                                   # everything, iOS and Android
yarn e2e --platform android .argent/e2e/enrichedInput      # one directory, Android only
yarn e2e --update-baselines .argent/e2e/enrichedInput/inline_styles_visual.yaml
yarn e2e --pr 912                                          # check a PR
```

A local run never sets a PR's e2e status, also not with `--pr`: only a full CI run does
(see **CI** below).

While it runs, finished tests scroll by and a live line per platform shows the test and
step in progress. At the end you get a summary per platform with a link to each failed test
and a link to the report.

### Requirements (once)

- **Argent** `npm install -g @swmansion/argent@<version>` (the version pinned in
  `.argent/e2e.config.json`).
- **Node 22.18 or newer for Argent.** The repository itself stays on `.nvmrc`; the runner
  starts Argent with the newest Node 22.18+ installed with nvm. Install one with
  `nvm install 22` (your default Node does not change), or point `E2E_NODE` at a Node binary.
- **An Argent Cloud login**: `argent cloud login` (opens the browser). Your account needs
  access to iOS and Android devices; `argent cloud status` lists what it may lease.
- **Building the app**: Xcode (the version pinned in `.argent/e2e.config.json`) for iOS; a
  JDK 17 and the Android SDK for Android. `adb` comes from the Android SDK.

### The report

Each run writes `.argent/artifacts/<date>_<time>_<branch>_<sha>/` (gitignored):

- `index.html`: open it in a browser. Every test, grouped by platform. A failed snapshot
  shows the baseline, the current screen and the diff side by side, or on a slider. Other
  failures show the failing step, its message and the screen when it failed.
- `report.json`: the same data.
- `<platform>/run.log`: the build and device log; `<platform>/<test>/`: the exported images.

The newest 10 runs are kept; `.argent/artifacts/latest` points at the newest.

## CI: the Mobile E2E (Argent Cloud) workflow

`.github/workflows/e2e-argent.yml` runs the same runner on the same devices. It only
checks: baselines are recorded locally and committed.

### On a pull request

Every PR gets a **Mobile E2E (Argent Cloud)** status, and `main` requires it to pass. The
tests run only when someone asks for them, because the project shares 4 Argent Cloud
devices. Nobody has to approve a run: GitHub lets only people with triage access or higher
add labels, and only people with write access start the workflow by hand.

1. A push sets the status to pending: "Not run yet: add the run-e2e label".
2. When the PR is ready to test, add the **`run-e2e`** label. The workflow starts a run for
   the PR's current commit, removes the label again, builds the apps it has no cached
   build for, and runs the tests. Each platform's tests wait only for that platform's
   build, so Android results do not wait for a macOS machine.
3. Across the repository, one test job per platform holds Argent Cloud devices at a time
   (they share 4). A job that has to wait says so in its first step, **Wait for Argent
   Cloud devices**, with a link to the run it waits for; on a PR, the e2e status says
   "queued behind …" and its Details link opens that run. Jobs take turns in the order
   their runs started; a job gives up after 2 hours of waiting.
4. When the tests finish, the status turns green or red and links to the run.

The label asks for one run of one commit. A new push cancels a run that has not finished
and sets the status back to pending; to test the new commit, add the label again. Other
labels start nothing.

A PR that changes nothing the tests cover (docs, the web example, `.maestro/`, GitHub
templates, ...) gets a passing status straight away, without a run. The covered paths are
the ones `ci.yml` uses for its iOS and Android builds, plus `.argent/` and this workflow.

### Skipping the iOS build: `yarn e2e upload-ios-app`

When the native code changed, CI has to build the iOS app first, and GitHub's macOS
machines can take hours to get. If you have a Mac with the pinned Xcode, upload the app
instead, **before** you start the CI run:

```sh
yarn e2e upload-ios-app             # the app of your checkout
yarn e2e upload-ios-app --pr 912    # the app of a PR
```

It takes the cached build of your last `yarn e2e` run, or builds the app, and pushes it to
the repository as the git ref `refs/e2e-ios-apps/<fingerprint>`. That is neither a branch
nor a tag: clones and pulls do not download it, and it starts no workflow. A CI run that
needs exactly that fingerprint uses it and skips the iOS build; the JS still comes from the
commit it tests, so one upload lasts until the native code changes. This is optional:
without an upload CI builds the app itself. A run that already waits for its iOS build does
not notice an upload; start it again (on a PR, add the label again).

- It needs write access to the repository and the Xcode version in `e2e.config.json`. With
  another Xcode it stops: either switch, or move the pin for everyone.
- The fingerprint covers the lockfiles, not what is installed, so before it builds, the
  command installs the npm packages of `yarn.lock`.
- The uploads are public. The command stops if the app contains your home folder's path.
- Pushes to `main` ignore uploads, so the app `main` caches always comes from CI.
- Every upload deletes the oldest ones, so that the newest 10 stay (`keepIosUploads` in
  `e2e.config.json`). `git ls-remote origin 'refs/e2e-ios-apps/*'` lists them.

### PRs from forks

A fork's PR gets no secrets, so nothing runs for it and its e2e status never appears:
it cannot be merged yet. A maintainer reviews its code first, including `.argent/` and
`.github/`, because that code then runs with the Argent Cloud key. Then they start it for
the commit they reviewed (copy its full SHA from the PR's **Commits** tab):

```sh
gh workflow run e2e-argent.yml -f pr=<number> -f sha=<full commit SHA>
```

That run uses `main`'s workflow, tests that commit and sets the PR's status. If the PR has
newer commits by then, the run stops with an error, so code nobody reviewed never runs.
`upload-ios-app --pr` runs the PR's code on your Mac, so review it before that too. A
new push to the PR needs a new review and a new run.

### Running it by hand

From the Actions tab (**Mobile E2E (Argent Cloud)** → **Run workflow**, pick the branch) or with
`gh workflow run e2e-argent.yml --ref <branch> -f platform=both -f tests=...`. It needs
write access to the repository.

| Input      | Default | Meaning                                                                          |
| ---------- | ------- | -------------------------------------------------------------------------------- |
| `pr`       | empty   | A PR number: test its head commit and, for a full run, set its status.           |
| `sha`      | empty   | With `pr`: the full SHA of the commit you reviewed. Required for PRs from forks. |
| `tests`    | empty   | Test files or directories, space separated. Empty runs every test.               |
| `platform` | `both`  | `both`, `ios` or `android`.                                                      |

### Results, caching and the key

Each platform gets a job summary with a table of the tests, and an
`argent-e2e-report-<platform>-run<n>` artifact with the HTML report (download it and open
`index.html`).

A push to `main` that changes native code only builds and caches the apps, so branches
start with a cache hit.

The Argent Cloud API key is the `ARGENT_CLOUD_API_KEY` secret of the `argent-cloud`
environment, and only the test jobs' login step gets it. Anyone with write access can push
a workflow that reads it, so give write access only to people you would give the key to.
It is not in the repository and nobody needs it locally.

## How it works

### Devices and pins

`.argent/e2e.config.json` pins the devices:

- **iOS**: the runtime by identifier and build (`com.apple.CoreSimulator.SimRuntime.iOS-27-2`,
  build `24B8117`) and the device type (iPhone 17). The runner creates its own simulator on
  the leased machine.
- **Android**: the Argent Cloud preset and API level (`pixel_7`, API 36) and the system
  image's build fingerprint. API 36 has no prebooted snapshot on Argent Cloud yet (only API
  35 does), so leasing the emulator takes about 40 s instead of 2 s.

Before it leases, the runner checks that Argent Cloud still offers the pinned device; after
leasing, that the device has the pinned runtime build or system image. If not, the run
fails and says what it found. That is on purpose: snapshot baselines belong to the pinned
devices. To move to a new device, update the pin and re-record the baselines with
`yarn e2e --update-baselines`.

A run uses the number of devices `devicesPerPlatform` gives per platform (there is no
option for more, so nobody fills Argent Cloud's queue by accident), and never more than it
has tests (one test: one device). Both use two: Android two emulators, each its own lease;
iOS two simulators on one leased machine. In CI the suite
takes about 20 min on Android and 16 to 19 min on iOS.

On 2026-12-18 two CI runs with two iOS simulators failed after 8 to 10 minutes: app
restarts kept failing with `Terminating iOS app … failed, so it was not restarted`. We reported it
to the Argent team, and a full run on 2026-12-21 was clean. If it comes back, the run log
has a `simctl terminate by hand` line with the actual error; setting `ios` to 1 works around
it.

With more than one device, the tests are shared out as they go: each device takes the next
test when it is free, longest first (a test file's size goes with its running time), and
the `accessibility/` tests last, as a device that switches to the large text size stays
there. Each device has its own log in the run's folder (`device-1.log`, …), and the report
says which device ran each test.

When a test fails with an Argent Cloud error (not the app's), it runs once more at once. If
that fails too, it goes back in the queue (at most twice) and the device pauses, 30 s
doubling to 4 min, so a device with a broken connection does not fail the rest of the queue
in seconds. After 10 min of such errors the device is given up and the others take its
tests.

The project may hold at most 4 Argent Cloud devices at once (`maxDevices`), across every run
by anyone. Nothing on Argent Cloud enforces that, so the runs take turns through GitHub:
CI's e2e jobs queue (one per platform at a time; see the CI section), and a local
run first waits while a CI job holds devices for its platforms, saying
which run (this needs the GitHub CLI, logged in; without it the run goes ahead and says
so). CI cannot see local runs, so a CI job started during your run does not wait for it:
keep long local runs for when CI is idle.

A run releases its devices when it ends, also on Ctrl-C. Argent Cloud releases a forgotten
lease after 15 idle minutes.

Every lease is a wiped device, so the runner prepares it each time: keyboard settings (no
autocorrection, spell checking or auto-capitalization on iOS; no soft keyboard and no spell
checker on Android, no animations), the sample image in the gallery (on iOS only
on a simulator that gets a test with photos), and the app. Tests
under `accessibility/` run with a large system text size.

### The app: a cached native build plus this checkout's JS

Building the native app takes minutes; swapping in new JS takes seconds. So the runner
fingerprints everything that changes the native build (native sources, the example's native
projects, `package.json`, `yarn.lock`, for iOS the example's `Gemfile.lock` with the
CocoaPods version, the build scripts, the pinned Xcode or ABI) and keeps
the build in `.argent/cache/<platform>/<fingerprint>/`:

- **Cache hit**: `repack-ios-app.sh` / `repack-android-app.sh` bundle this checkout's JS,
  compile it to Hermes bytecode and put it into the cached Release app (the Android APK is
  signed again with the example's debug keystore).
- **Cache miss**, or `--rebuild`: `build-ios-app.sh` / `build-android-app.sh` make a full
  Release build (iOS: unsigned simulator build, arm64; Android: one ABI, x86_64, the one
  Argent Cloud's emulators run), which is then cached. The iOS build first runs
  `bundle exec pod install`, which uses the CocoaPods version of `Gemfile.lock` (not the
  `pod` you have installed) and picks up files added to `ios/`.

A JS change that adds or changes an image asset needs a full Android build; the runner
notices and builds. CI uses the same fingerprint for its GitHub Actions cache: its build
jobs fill it (iOS on macOS, Android on Linux), or an uploaded iOS app replaces the build
(`yarn e2e upload-ios-app`, see **CI**), and the test jobs only repack. The cache
keeps the last two builds per platform.

Both test jobs run on Linux: GitHub's macOS machines can take hours to get. iOS screenshots
come from the simulator itself, so they match the baselines there. Android's do not quite:
Argent takes them through its own screen server, built separately per OS, and the Linux
build's frames differ at text edges from the macOS one's that recorded the baselines (by up
to 1.9% of a snapshot). Until Argent takes lossless Android screenshots, the Android job
allows every snapshot 2.5% (the step "Allow for Android frames decoded on Linux"), so a small
Android-only drawing change can pass CI. `yarn e2e --platform android` on a Mac compares with
the tests' own limits.

Argent Cloud has more than one Android emulator host, and they draw the edges of strongly
coloured text a little differently. `custom_style_colors_visual` (red text) differs by up to
about 0.9% between hosts, so its snapshot allows `maxMismatch: 1.5`; text in a wrong colour
still changes far more than that. Raise a snapshot's limit only for a difference like this,
after looking at the diff image (see **How strict a snapshot is** in Writing tests).

### Argent's tool-server

The runner runs Argent with an Argent home of its own, `~/.argent-e2e` (`ARGENT_HOME_DIR`;
CI sets one for the whole job), so it gets its own tool-server on the Node it chose. The
default tool-server is shared with every agent on the machine, and one started on an older
Node cannot reach remote simulators. The runner never stops that one. Your Argent Cloud
sign-in is not in the Argent home, so it applies to both.

### When Argent Cloud errors

A test that fails with an Argent Cloud infrastructure error (an HTTP 50x from its port
forwarder, a dropped stream, an accessibility service that did not start) runs once more,
and the report marks it "2nd attempt". A test that fails for any other reason is never
retried.

## Layout

```
.argent/
  e2e.config.json                    pinned devices, Xcode, Argent and Node versions
  e2e/<suite>/*.yaml                 tests that run with the default text size
  e2e/<suite>/accessibility/*.yaml   tests that run with a large text size
  e2e/<suite>/__baselines__/<test>/  snapshot baselines (written by Argent)
  fragments/*.yaml                   shared steps the tests `run:` (open a screen, set a value…)
  fragments/scripts/                 step scripts for what the YAML steps cannot do
  assets/                            files the device setup puts on the device
  scripts/e2e/index.mjs              the runner (`yarn e2e`, and CI)
  scripts/e2e/core/                  app cache, devices, tests, terminal output, report
  scripts/build-ios-app.sh           full Release simulator build (macOS)
  scripts/build-android-app.sh       full Release APK build
  scripts/repack-ios-app.sh          swap this checkout's JS into the cached iOS app
  scripts/repack-android-app.sh      swap this checkout's JS into the cached APK
  cache/                             cached native builds (gitignored)
  artifacts/                         run reports (gitignored)
```

## Writing tests

See the [E2E YAML reference](https://docs.swmansion.com/argent/docs/reference/e2e-yaml).
Test files and fragments hold steps and `echo` labels only. How to run, record or port them belongs in
this README, not in comments in the YAML.

### Keeping tests fast

Every test runs on both platforms in every CI run, on two devices each, so a minute more in
one test is about half a minute more for everybody. How long a test should take, without the
slow first app start on a fresh iOS simulator (up to 30 s more for the first test on it):

| Test                                            | Aim for                                                       |
| ----------------------------------------------- | ------------------------------------------------------------- |
| sets content, compares one snapshot or the HTML | 5 to 12 s                                                     |
| types, taps the toolbar, uses menus             | up to 40 s                                                    |
| anything over 60 s                              | split the idea, cut steps, or say in the PR why it needs them |

What the steps cost in CI (medians of a full run):

| Step                                             | iOS   | Android      |
| ------------------------------------------------ | ----- | ------------ |
| `swipe`                                          | 3.2 s | 4.1 s        |
| `scroll-to`                                      |       | 3.4 s        |
| opening a screen (app start and the wait for it) | 3.1 s | 2.1 s        |
| `await: { idle: true }`                          | 2.2 s | 3.0 s        |
| a toolbar button and the wait for it             | 1.8 s | 2.9 s        |
| typing a word and the wait for it                | 2.3 s | 1.7 s        |
| `snapshot`                                       | 1.7 s | 1.7 s        |
| `await` for an element or a text                 | 0.4 s | 1.1 to 1.4 s |
| setting the whole content through a link         | 0.7 s | 1.3 s        |

Do:

- **Set content through a link**, with all styles in the HTML. Type or tap the toolbar only
  when typing, the button or the caret is what the test checks.
- **Look for a test to extend first.** Another case of the same feature is often one more
  paragraph in an existing test's `VALUE` and a new baseline, which costs almost nothing. A
  test of its own costs an app start, a value and a snapshot on both platforms.
- **Put all cases into one screen and one snapshot** when they can stand side by side, like
  `image_width_clamping`: every list type and the blockquote in one image.
- **Make the content fit without scrolling**: short texts, low images, `size-max-button`
  for the editor. A clipped snapshot does not test what it cuts off.
- **Wait for the exact thing** the next step needs: a text in `editor-status`, a
  `selected` button, an element. See the table under "Let the editor catch up".
- **Check HTML with one assertion** instead of a snapshot when the output is what matters.

Do not:

- use `wait:` with a fixed time, or a longer `stableFor` to make a flaky test pass. Find
  what it should wait for; for images from the network that is `await-painted.mjs`.
- add an `idle` after every step. It belongs before a snapshot or a gesture at a point, and
  where the app reports nothing (see "Wait for a change").
- open the Set Value dialog, start on DevScreen and tap through to a screen, or start the
  app again to reset it. Use the fragments; for a second value see "Type, or set through a
  link".
- blur, snapshot and focus again between steps when the last snapshot shows the same thing.
- test in an e2e test what a unit test can check (the parser, the normalizer).

Before you commit, run the test on both platforms and read its steps: `yarn e2e <test>`
prints the time of every step and of the test. Look at each step over 3 s.

### Rules for this repo

- **Opening a screen.** Start every test with a fragment from `.argent/fragments/`:
  `run: ../../fragments/open_test_screen.yaml` (the EnrichedTextInput test screen),
  `open_scroll_offset_test_screen.yaml` (the same with the editor's scroll offset shown) or
  `open_enriched_text_screen.yaml` (the EnrichedText test screen). They launch the app
  straight on that screen and wait for a control only it has (the app's usual start screen,
  DevScreen, has an `editor-input` too). The example app reads the screen's name from the
  `initialScreen` launch argument on iOS (`SceneDelegate.swift`). Argent cannot pass
  launch arguments on Android, so there the fragments start an activity alias named after
  the screen (`AndroidManifest.xml`, `MainActivity.kt`). A new screen needs its name in
  `App.tsx` and an alias.
- **The first tap on a fresh device** can get lost. The runner runs
  `.argent/fragments/warm_up.yaml` on each device before its first test, so the tests do
  not wait for that themselves.
- **Fragments.** `run:` paths are relative to the file that has the step; from a test in
  `<suite>/` that is `../../fragments/…`, from `<suite>/accessibility/` `../../../fragments/…`.
  A fragment sees the test's `vars:`, which is how the fragments below take their input; a
  test that needs two different values inlines the fragment's steps for the second one.

  | Fragment                       | Does                                                             | Vars                    |
  | ------------------------------ | ---------------------------------------------------------------- | ----------------------- |
  | `set_editor_value.yaml`        | opens a link that sets the test screen's editor HTML             | `VALUE`                 |
  | `set_enriched_text_value.yaml` | the same on the EnrichedText screen                              | `VALUE`                 |
  | `insert_link.yaml`             | toolbar link button, fills the link modal and submits            | `LINK_TEXT`, `LINK_URL` |
  | `insert_image.yaml`            | toolbar image button, picks the sample image in the photo picker | none                    |
  | `blur_editor.yaml`             | taps Blur and waits until the screen settles, for a snapshot     | none                    |

  The photo picker: the device setup adds `.argent/assets/sample_image.jpg` to the library.
  On Android the fragment taps the photo by its label (`Photo taken on …`). On iOS the
  picker runs out of the app's process, where the e2e selectors do not see it, so a step
  script finds it with `describe`. The iOS library also has the simulator's stock photos;
  the sample image sorts first once the grid has finished sliding in.

- **Typing into the editor.** Use `tool: keyboard` with `args: { text: ... }` or
  `args: { key: enter }` / `{ key: backspace }`. It types into whatever has focus, like
  Maestro's `inputText`. Do not use `type:` on the editor: it taps the centre of its target
  first, which moves the caret inside the editor. `type:` is right for the modals' text
  fields (the fragments use it).
- **Type, or set through a link.** What a user would type into the editor is always typed,
  one key at a time: reacting to key presses is what those tests check. HTML that a test
  only needs as content goes in through `setValue`: the `set_*_value` fragments open
  `enriched-example://set-value?<html>`, which the example app handles on the test and
  EnrichedText screens (`useSetValueLink.ts`). That takes about 1 s, the Set Value dialog
  took 8 to 10 s and now and then lost the pasted text. The editor fragment waits for
  `values set: 1` in the `editor-status` label, so it works once per launch of the app; for
  another value wait for `values set: 2`. iOS would ask "Open in EnrichedTextInputExample?"
  first; the device setup approves the link in advance.
- **No on-screen keyboard tricks.** Argent cannot tell whether a keyboard is up, so a test
  never depends on it. Tap `blur-button` (top of the test screen) before a snapshot. The
  device setup turns off autocorrection, spell checking, auto-capitalization, predictive
  text, the ". " shortcut and smart quotes and dashes on iOS (the Android emulator has no
  on-screen keyboard at all): typed text arrives exactly as written, quotes in HTML included.
- **A point inside an element.** Maestro's `tapOn: { id, point: "x%,y%" }` (placing the
  caret, tapping a checkbox inside the editor) has no YAML form. Use the step script:
  `script: { path: ../../fragments/scripts/gesture-at.mjs, env: { TARGET: editor-input, X: "0.05", Y: "0.5" } }`.
  `X` and `Y` are fractions of the element's width and height; `GESTURE` is `tap` (default),
  `double-tap` or `long-press` (`HOLD_MS`). Give a double-tap `UNTIL: Copy`: it makes the
  gesture again if the selection menu did not open, as on a slow connection the device can
  take the two taps for single ones. Use it only where the point is what the test is
  about; a plain `tap: { id }` hits the centre. Step scripts run on the computer that runs
  the tool-server and drive the device through the argent CLI (`fragments/scripts/lib.mjs`);
  the runner passes them its Argent home as the `ARGENT_E2E_HOME` test var.
- **Numbers on screen.** Maestro's `copyTextFrom` + `evalScript` + `assertTrue` (the scroll
  offset) become `fragments/scripts/read-number.mjs`: it reads the first number in an
  element's text, saves it (`SAVE_AS`) and checks it against a number or an earlier saved one
  (`GREATER_THAN`, `LESS_THAN`, `EQUALS`), reading again for up to `WAIT_MS` until the check
  holds.
- **Text the selectors cannot read.** On iOS the e2e selectors read the test screen's
  `html-output` as empty, and they do not match the EnrichedText's text (it is in the
  element's value). There, check text with `fragments/scripts/assert-screen-text.mjs`
  (`CONTAINS`, `NOT_CONTAINS`, `WAIT_MS`), which reads the screen through `describe`; on
  Android use the normal selectors, in `when: { platform }` blocks. Blur the editor first so
  the keyboard does not cover `html-output`. The scripts skip the `editor-status` label, which
  repeats the text before the caret. Prove an absence check once with an inverted
  probe, so it cannot pass vacuously.
- **Points inside elements `describe` does not list.** `enriched-text` is a plain View that
  only the e2e selectors see; `fragments/scripts/gesture-at-tree.mjs` takes the same env as
  `gesture-at.mjs` and finds the element in their tree instead.
- **Images.** Inline images come from the network and nothing in the element tree says that
  one has arrived, so `idle` can pass while its place is still empty, and a baseline recorded
  then has no images. Wait with `fragments/scripts/await-painted.mjs` before the snapshot:
  `env: { TARGET: editor-input, ROWS: "0.12,0.32" }`, with one height (as a fraction of the
  element's) per image URL. Use few different URLs.
- **Scrolling back to a known offset.** `fragments/scripts/swipe-until-number.mjs` swipes
  inside an element until a number on screen (the scroll offset) reaches a value, like
  Maestro's `repeat` / `while`. On Android a swipe with nothing left to scroll acts as a tap
  and moves the caret, so a fixed number of swipes is flaky.
- **`selected`, `disabled` and `equals` selectors** need `version: 3` at the top of the test file.
- **Let the editor catch up.** On an Argent Cloud simulator the keyboard step returns once
  the keystrokes are sent, not once the app has them, so without a wait a following tap
  overtakes them: styles land on the wrong words, and Enter presses go missing. So after
  every tap on the editor or a toolbar button, and after every `tool: keyboard` step, wait
  for what the app reports (0.2 to 1 s; an `idle` costs about 2 s in CI):

  | After                        | Wait for                                                                                   |
  | ---------------------------- | ------------------------------------------------------------------------------------------ |
  | the first tap on the editor  | `await: { text: { in: { id: editor-status }, contains: focused } }`                        |
  | typing `Item`                | `await: { text: { in: { id: editor-status }, contains: 'Item"' } }`                        |
  | Enter after `Item`           | `await: { text: { in: { id: editor-status }, contains: 'Item⏎"' } }`                       |
  | a toolbar button             | `await: { visible: { id: toolbar-bold, selected: true } }` (`false` when it was on)        |
  | a colour or font button      | `await: { visible: { id: color-swatch-clear } }` (`font-size-clear`, `font-family-clear`)  |
  | a colour or font in the list | `await: { visible: { id: toolbar-text-color, selected: true } }` (`false` after `…-clear`) |

  `editor-status` is a small label at the top of the test screen (`useEditorStatus.ts`):
  `focused, values set: 1, caret after "Hello⏎World"`. It shows the last 40 characters before
  the caret, with `⏎` for a new line. The closing quote in the examples makes sure that the
  caret is right after the text.

- **Wait for a change.** Such a wait only works when its condition is false before the step:
  otherwise it passes at once and the next step overtakes the app. Matching ignores case. When
  the state before is not certain, use `await: { idle: true, stableFor: 500 }`: after
  backspace, a second Enter in an empty list item (it ends the list, the text stays the
  same), a gesture that moves the caret, or a paste, and before a gesture that aims at a
  point in the editor. `idle` reports the blinking caret as "a small part kept moving"; that
  warning is expected.
- **Do not wait twice.** After opening another screen of the example app,
  `await: { visible: ... }` for one of its controls is enough: the app swaps screens without
  an animation. The app's dialogs do slide in, so wait for one with `visible` and then an
  `idle` before tapping its fields. The `set_enriched_text_value`, `insert_link` and
  `insert_image` fragments already end with an `idle`. `set_editor_value` ends once the
  editor has reported the new HTML; before a snapshot or a gesture, add an `idle`.
- **Toolbar buttons.** On the test screen the toolbar is a grid inside the `full-screen`
  scroll view, below the editor, and nearly always on screen, also with the keyboard up.
  Tap a button directly: a `tap` on a target that is covered or off screen fails and says
  so. Only then put
  `scroll-to: { target: { id: toolbar-… }, direction: down, within: { id: full-screen } }`
  before it (Argent does not scroll on its own); elsewhere it only costs about 1 s. Today
  just `custom_style_fonts_visual` needs it, on Android, where its tall text pushes the
  toolbar down. To only check that buttons are rendered, use `assert: { exists: ... }`.
- **Snapshots.** `run: ../../fragments/blur_editor.yaml`, then
  `snapshot: { name: ..., cropOn: { id: editor-input } }`. That is what Maestro's
  `capture_or_assert_screenshot` subflow did. On the EnrichedText screen crop on
  `enriched-text`. Always crop: a whole-screen snapshot has the status bar clock in it. Baselines are written to
  `<suite>/__baselines__/<test>/` and belong to the pinned devices
  (`.argent/e2e.config.json`). Argent names and finds them itself, so do not rename
  the folder or the files: `<snapshot name>__<platform>-<width>x<height>.png`, plus
  `-crop-<hash>` when the snapshot has `cropOn` (the hash identifies the crop selector, so a
  changed `cropOn` gets a new baseline instead of being compared with the old one).
- **How strict a snapshot is.** Give every snapshot `maxMismatch: 0.1` (percent of its pixels;
  Argent's default is 0.5). A single wrong digit or letter is about 0.2% of a small editor,
  so the default lets it through. iOS frames repeat exactly and most Android ones stay under
  0.1%; the few snapshots without the option are those with more noise than that on Android
  (up to 0.3%, at the edges of bold or coloured text).
- **Recording a baseline.** A new snapshot step fails until it has a baseline. Record it with
  `yarn e2e --update-baselines <test file>`, then compare each image with the Maestro
  screenshot of the same name in `.maestro/<suite>/screenshots/ios/`: the text and styles
  must match (the rendering may differ slightly, the device does). Commit the images,
  then run the test normally once to see it pass.
- **Comments.** A Maestro flow's `# PR #… – …` header becomes the test's first step,
  `echo: "PR #421: fix(iOS): prevent extending link styles"`, so it shows in the report.
- **Platform-only steps** go in `when: { platform: ios }` / `when: { platform: android }`.
  A test for one platform only gets a top-level `requires: { platform: ios }`; the runner
  skips it on the other platform.

## Ported tests

All 77 Maestro flows are ported: 70 as an Argent test with the same name, and 7 as part of
another test (listed below the table). Every snapshot keeps
the Maestro screenshot's name. Each baseline was compared with the
Maestro screenshot of the same name and platform when it was recorded. A test for one platform
only is one whose Maestro flow was tagged that way, or only checked something on that
platform.

| Argent test                                                           | Maestro source                                                                       | Platforms    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------ |
| `enrichedInput/accessibility/font_scaling.yaml`                       | `.maestro/enrichedInput/flows/font_scaling.yaml`                                     | both         |
| `enrichedInput/adjacent_links_kept.yaml`                              | `.maestro/enrichedInput/flows/adjacent_links_kept.yaml`                              | both         |
| `enrichedInput/checkbox_after_images.yaml`                            | `.maestro/enrichedInput/flows/checkbox_after_images.yaml`                            | iOS only     |
| `enrichedInput/checkbox_toggle.yaml`                                  | `.maestro/enrichedInput/flows/checkbox_toggle.yaml`                                  | both         |
| `enrichedInput/codeblock_br_preservation.yaml`                        | `.maestro/enrichedInput/flows/codeblock_br_preservation.yaml`                        | iOS only     |
| `enrichedInput/codeblock_style_blocking.yaml`                         | `.maestro/enrichedInput/flows/codeblock_style_blocking.yaml`                         | both         |
| `enrichedInput/conflicting_paragraph_merge.yaml`                      | `.maestro/enrichedInput/flows/conflicting_paragraph_merge.yaml`                      | both         |
| `enrichedInput/core_controls_smoke.yaml`                              | `.maestro/enrichedInput/flows/core_controls_smoke.yaml`                              | both         |
| `enrichedInput/cut_keeps_formatting.yaml`                             | `.maestro/enrichedInput/flows/cut_keeps_formatting.yaml`                             | both         |
| `enrichedInput/custom_style_colors_visual.yaml`                       | `.maestro/enrichedInput/flows/custom_style_colors_visual.yaml`                       | both         |
| `enrichedInput/custom_style_fonts_visual.yaml`                        | `.maestro/enrichedInput/flows/custom_style_fonts_visual.yaml`                        | both         |
| `enrichedInput/empty_element_parsing.yaml`                            | `.maestro/enrichedInput/flows/empty_element_parsing.yaml`                            | both         |
| `enrichedInput/empty_html_block_parsing.yaml`                         | `.maestro/enrichedInput/flows/empty_html_block_parsing.yaml`                         | both         |
| `enrichedInput/empty_lists_parsing.yaml`                              | `.maestro/enrichedInput/flows/empty_lists_parsing.yaml`                              | both         |
| `enrichedInput/extending_paragraph_style_on_paste_after_copy.yaml`    | `.maestro/enrichedInput/flows/extending_paragraph_style_on_paste_after_copy.yaml`    | Android only |
| `enrichedInput/extending_paragraph_style_on_paste_after_cut.yaml`     | `.maestro/enrichedInput/flows/extending_paragraph_style_on_paste_after_cut.yaml`     | Android only |
| `enrichedInput/html_link_not_extended.yaml`                           | `.maestro/enrichedInput/flows/html_link_not_extended.yaml`                           | both         |
| `enrichedInput/image_inside_list_parsing.yaml`                        | `.maestro/enrichedInput/flows/image_inside_list_parsing.yaml`                        | both         |
| `enrichedInput/image_position_stability.yaml`                         | `.maestro/enrichedInput/flows/image_position_stability.yaml`                         | both         |
| `enrichedInput/image_width_clamping.yaml`                             | `.maestro/enrichedInput/flows/image_width_clamping.yaml`                             | both         |
| `enrichedInput/image_width_clamping_list_toggle.yaml`                 | `.maestro/enrichedInput/flows/image_width_clamping_list_toggle.yaml`                 | both         |
| `enrichedInput/initial_html_parsing.yaml`                             | `.maestro/enrichedInput/flows/initial_html_parsing.yaml`                             | both         |
| `enrichedInput/inline_code_blocking_styles.yaml`                      | `.maestro/enrichedInput/flows/inline_code_blocking_styles.yaml`                      | both         |
| `enrichedInput/inline_code_paste_into_codeblock.yaml`                 | `.maestro/enrichedInput/flows/inline_code_paste_into_codeblock.yaml`                 | both         |
| `enrichedInput/inline_styles_merge.yaml`                              | `.maestro/enrichedInput/flows/inline_styles_merge.yaml`                              | both         |
| `enrichedInput/inline_styles_removal.yaml`                            | `.maestro/enrichedInput/flows/inline_styles_removal.yaml`                            | both         |
| `enrichedInput/inline_styles_survive_block_toggle.yaml`               | `.maestro/enrichedInput/flows/inline_styles_survive_block_toggle.yaml`               | both         |
| `enrichedInput/inline_styles_visual.yaml`                             | `.maestro/enrichedInput/flows/inline_styles_visual.yaml`                             | both         |
| `enrichedInput/line_overlapping.yaml`                                 | `.maestro/enrichedInput/flows/line_overlapping.yaml`                                 | both         |
| `enrichedInput/link_href_attribute_escaping.yaml`                     | `.maestro/enrichedInput/flows/link_href_attribute_escaping.yaml`                     | both         |
| `enrichedInput/link_not_extended.yaml`                                | `.maestro/enrichedInput/flows/link_not_extended.yaml`                                | both         |
| `enrichedInput/links_visual.yaml`                                     | `.maestro/enrichedInput/flows/links_visual.yaml`                                     | both         |
| `enrichedInput/list_enter_at_item_start.yaml`                         | `.maestro/enrichedInput/flows/list_enter_at_item_start.yaml`                         | Android only |
| `enrichedInput/list_newline_insertion.yaml`                           | `.maestro/enrichedInput/flows/list_newline_insertion.yaml`                           | both         |
| `enrichedInput/mention_background_mixed_fonts.yaml`                   | `.maestro/enrichedInput/flows/mention_background_mixed_fonts.yaml`                   | both         |
| `enrichedInput/mention_parsing_handles_single_quoted_attributes.yaml` | `.maestro/enrichedInput/flows/mention_parsing_handles_single_quoted_attributes.yaml` | both         |
| `enrichedInput/mention_parsing_keeps_hyphenated_attribute_names.yaml` | `.maestro/enrichedInput/flows/mention_parsing_keeps_hyphenated_attribute_names.yaml` | both         |
| `enrichedInput/mention_popup_closing_on_cursor_travel.yaml`           | `.maestro/enrichedInput/flows/mention_popup_closing_on_cursor_travel.yaml`           | both         |
| `enrichedInput/on_scroll_event.yaml`                                  | `.maestro/enrichedInput/flows/on_scroll_event.yaml`                                  | both         |
| `enrichedInput/ordered_list_renumbering.yaml`                         | `.maestro/enrichedInput/flows/ordered_list_renumbering.yaml`                         | both         |
| `enrichedInput/paragraph_style_removal.yaml`                          | `.maestro/enrichedInput/flows/paragraph_style_removal.yaml`                          | both         |
| `enrichedInput/paragraph_style_toggle.yaml`                           | `.maestro/enrichedInput/flows/paragraph_style_toggle.yaml`                           | both         |
| `enrichedInput/paragraph_styles_alignment_visual.yaml`                | `.maestro/enrichedInput/flows/paragraph_styles_alignment_visual.yaml`                | both         |
| `enrichedInput/paragraph_styles_blocks_visual.yaml`                   | `.maestro/enrichedInput/flows/paragraph_styles_blocks_visual.yaml`                   | both         |
| `enrichedInput/paragraph_styles_headings_visual.yaml`                 | `.maestro/enrichedInput/flows/paragraph_styles_headings_visual.yaml`                 | both         |
| `enrichedInput/paragraph_styles_lists_visual.yaml`                    | `.maestro/enrichedInput/flows/paragraph_styles_lists_visual.yaml`                    | both         |
| `enrichedInput/paragraph_styles_no_crash.yaml`                        | `.maestro/enrichedInput/flows/paragraph_styles_no_crash.yaml`                        | both         |
| `enrichedInput/preserve_typing_attributes_on_selection_change.yaml`   | `.maestro/enrichedInput/flows/preserve_typing_attributes_on_selection_change.yaml`   | both         |
| `enrichedInput/scrolling_set_value.yaml`                              | `.maestro/enrichedInput/flows/scrolling_set_value.yaml`                              | both         |
| `enrichedInput/scrolling_with_paragraph_styles.yaml`                  | `.maestro/enrichedInput/flows/scrolling_with_paragraph_styles.yaml`                  | both         |
| `enrichedInput/set_value_detects_links.yaml`                          | `.maestro/enrichedInput/flows/set_value_detects_links.yaml`                          | both         |
| `enrichedText/accessibility/font_scaling.yaml`                        | `.maestro/enrichedText/flows/font_scaling.yaml`                                      | both         |
| `enrichedText/alignment_visual.yaml`                                  | `.maestro/enrichedText/flows/alignment_visual.yaml`                                  | both         |
| `enrichedText/custom_style_colors_visual.yaml`                        | `.maestro/enrichedText/flows/custom_style_colors_visual.yaml`                        | both         |
| `enrichedText/custom_style_fonts_visual.yaml`                         | `.maestro/enrichedText/flows/custom_style_fonts_visual.yaml`                         | both         |
| `enrichedText/custom_styles_display.yaml`                             | `.maestro/enrichedText/flows/custom_styles_display.yaml`                             | both         |
| `enrichedText/ellipsize_mode.yaml`                                    | `.maestro/enrichedText/flows/ellipsize_mode.yaml`                                    | both         |
| `enrichedText/empty_list_elements_display.yaml`                       | `.maestro/enrichedText/flows/empty_list_elements_display.yaml`                       | both         |
| `enrichedText/external_html_full_document.yaml`                       | `.maestro/enrichedText/flows/external_html_full_document.yaml`                       | both         |
| `enrichedText/external_html_parsing.yaml`                             | `.maestro/enrichedText/flows/external_html_parsing.yaml`                             | both         |
| `enrichedText/external_html_short.yaml`                               | `.maestro/enrichedText/flows/external_html_short.yaml`                               | both         |
| `enrichedText/image_attribute_entity_decoding.yaml`                   | `.maestro/enrichedText/flows/image_attribute_entity_decoding.yaml`                   | both         |
| `enrichedText/image_press.yaml`                                       | `.maestro/enrichedText/flows/image_press.yaml`                                       | both         |
| `enrichedText/image_wrap.yaml`                                        | `.maestro/enrichedText/flows/image_wrap.yaml`                                        | both         |
| `enrichedText/inline_styles_display.yaml`                             | `.maestro/enrichedText/flows/inline_styles_display.yaml`                             | both         |
| `enrichedText/link_attribute_entity_decoding.yaml`                    | `.maestro/enrichedText/flows/link_attribute_entity_decoding.yaml`                    | both         |
| `enrichedText/mention_attribute_entity_decoding.yaml`                 | `.maestro/enrichedText/flows/mention_attribute_entity_decoding.yaml`                 | both         |
| `enrichedText/mention_background_mixed_fonts.yaml`                    | `.maestro/enrichedText/flows/mention_background_mixed_fonts.yaml`                    | both         |
| `enrichedText/named_html_entities.yaml`                               | `.maestro/enrichedText/flows/named_html_entities.yaml`                               | both         |
| `enrichedText/paragraph_styles_display.yaml`                          | `.maestro/enrichedText/flows/paragraph_styles_display.yaml`                          | both         |

Maestro flows without a test of their own:

| Maestro flow                                  | Covered by                                            | How                                                                                                                      |
| --------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `enrichedInput/codeblock_no_link_detection`   | `enrichedInput/codeblock_style_blocking.yaml`         | It types the same kind of link-like word in a code block and checks the link button too.                                 |
| `enrichedInput/image_width_clamping_indented` | `enrichedInput/image_width_clamping.yaml`             | Its snapshot has the images in a paragraph and in the blockquote and every list type, with lower images so that all fit. |
| `enrichedInput/placeholder_visual`            | `enrichedInput/core_controls_smoke.yaml`              | It ends with the placeholder snapshot.                                                                                   |
| `enrichedInput/scrolling_after_typing`        | `enrichedInput/scrolling_with_paragraph_styles.yaml`  | It checks that the editor follows the caret, then scrolls up and back down.                                              |
| `enrichedText/image_wrap_indented`            | `enrichedText/image_wrap.yaml`                        | The same, on the EnrichedText screen.                                                                                    |
| `enrichedText/link_press`                     | `enrichedText/link_attribute_entity_decoding.yaml`    | It presses a link and checks the whole message.                                                                          |
| `enrichedText/mention_press`                  | `enrichedText/mention_attribute_entity_decoding.yaml` | It presses a mention and checks its text, indicator and attributes.                                                      |

The Maestro suite stays until the port is reviewed; it goes in a separate change.

## Porting Maestro flows

| Maestro                                      | Argent                                                           |
| -------------------------------------------- | ---------------------------------------------------------------- |
| `launchApp`                                  | `launch: swmansion.enriched.example`                             |
| `tapOn: { id }` / `{ text: 'regex' }`        | `tap: { id }` / `tap: { text: { matches: 'regex' } }`            |
| `doubleTapOn`                                | `tap: { on: <selector>, times: 2 }`                              |
| `longPressOn`                                | `long-press: <selector>`                                         |
| `tapOn` with `point` relative to an element  | `script:` `fragments/scripts/gesture-at.mjs` (see Writing tests) |
| `inputText`                                  | `tool: keyboard` + `args: { text }`                              |
| `pressKey: Enter` / `Backspace`              | `tool: keyboard` + `args: { key: enter }` / `{ key: backspace }` |
| `assertVisible`                              | `assert: { visible: <selector> }`                                |
| `extendedWaitUntil`                          | `await: { visible: <selector>, timeout }`                        |
| `waitForAnimationToEnd`                      | `await: { idle: true }`                                          |
| `swipe` / `scroll`                           | `swipe:` / `scroll-to:`                                          |
| `runFlow` without `env`                      | `run: <fragment>.yaml`                                           |
| `runFlow` with `env`                         | test `vars:` + `run: <fragment>.yaml`, or inline the steps       |
| `runFlow: when: platform`                    | `when: { platform }` + `steps:`                                  |
| `takeScreenshot` / `assertScreenshot`        | `snapshot:` (+ `--update-baselines`)                             |
| `addMedia`                                   | the device setup seeds `.argent/assets/sample_image.jpg`         |
| launch argument `showScrollOffset`           | `run: ../../fragments/open_scroll_offset_test_screen.yaml`       |
| `copyTextFrom` + `evalScript` + `assertTrue` | `script:` `fragments/scripts/read-number.mjs`                    |
| tag `accessibility`                          | put the test in `<suite>/accessibility/`                         |
| tags `android-only` / `ios-only`             | `requires: { platform }` (whole test) or `when: { platform }`    |
