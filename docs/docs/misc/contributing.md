---
sidebar_position: 5
---

# Contributing

Contributions are always welcome, no matter how large or small. This page will walk you through the development workflow. Before contributing, please read the
[code of conduct](https://github.com/software-mansion/react-native-enriched-html/blob/main/CODE_OF_CONDUCT.md).

## Development workflow

The project is a monorepo managed with
[Yarn workspaces](https://yarnpkg.com/features/workspaces). It contains four
packages:

- the library package, in the root directory;
- a native example app, in `apps/example/`;
- a web example app, in `apps/example-web/`;
- this documentation site, in `docs/` (a standalone project with its own
  dependencies - see [Documentation](#documentation)).

Install dependencies for the monorepo workspaces by running `yarn` in the root directory:

```sh
yarn
```

The [native example app](https://github.com/software-mansion/react-native-enriched-html/tree/main/apps/example)
demonstrates the library on iOS and Android and is how you test any changes you
make there. The [web example app](https://github.com/software-mansion/react-native-enriched-html/tree/main/apps/example-web)
does the same for the web. Both are configured to use the local version of the
library, so your source changes are reflected there:

- **JavaScript** changes show up without a rebuild.
- **Native** changes (Objective-C, Swift, Java, Kotlin) require rebuilding the
  native example app.

The web example is a [Vite](https://vite.dev/) + [React](https://react.dev/)
app; changes to the library's web source are hot-reloaded by its dev server.

### Editing native code

To edit the native code in an IDE:

- **iOS** - run `yarn xcode` to open
  `apps/example/ios/EnrichedTextInputExample.xcworkspace` in Xcode. Find the
  sources under **Pods > Development Pods > ReactNativeEnrichedHtml**.
- **Android** - run `yarn android-studio` to open `apps/example/android` in
  Android Studio. Find the sources under **react-native-enriched-html** in the
  **Android** view.

### Running the native example app

Start the Metro bundler:

```sh
yarn example start
```

Run the app:

```sh
# Android
yarn example android

# iOS
yarn example ios
```

:::note iOS

Before running the app for the first time - or after updating native
dependencies - install CocoaPods dependencies:

```sh
cd apps/example/ios
pod install
```

:::

### Running the web example app

Start the Vite dev server:

```sh
yarn example-web dev
```

The app is then served at `http://localhost:5173`.

## Linting, types, and tests

Make sure your code passes TypeScript and ESLint:

```sh
yarn typecheck
yarn lint
```

Fix formatting errors automatically:

```sh
yarn lint --fix
```

Add tests for your change where possible, and run the unit tests:

```sh
yarn test
```

The project uses [TypeScript](https://www.typescriptlang.org/) for type
checking, [ESLint](https://eslint.org/) with [Prettier](https://prettier.io/)
for linting and formatting, and [Jest](https://jestjs.io/) for testing.

:::note

Pre-commit hooks verify that the linter and typecheck pass when you commit.

:::

## End-to-end tests

### Mobile (Argent)

New mobile tests are written for [Argent](https://docs.swmansion.com/argent/docs/features/e2e)
and live in `.argent/e2e/`. They run on simulators and emulators in Argent Cloud, which
needs access to Software Mansion's account. If you don't have it, describe in your
pull request what a test should cover, and a maintainer will add or run it.

```sh
# All tests, or one of them, on both platforms
yarn e2e
yarn e2e .argent/e2e/enrichedInput/core_controls_smoke.yaml
```

Before you write or change a test, read _Writing tests_ in
[`.argent/README.md`](https://github.com/software-mansion/react-native-enriched-html/blob/main/.argent/README.md):
it covers setup, how to keep a test fast (what each step costs, and what to do and
avoid) and how to record screenshots.

### Mobile (Maestro)

The older [Maestro](https://maestro.mobile.dev/) suite stays until the Argent one
has fully replaced it. Don't add new flows to it.
Flows live in `.maestro/enrichedInput/flows/` and
`.maestro/enrichedText/flows/`. Shared subflows live in `.maestro/subflows/`,
with component-specific subflows in `.maestro/enrichedInput/subflows/` and
`.maestro/enrichedText/subflows/`.

**Prerequisites:**

- **Maestro CLI** (v2.3.0+) - follow the
  [Getting Started guide](https://github.com/mobile-dev-inc/maestro?tab=readme-ov-file#getting-started),
  then ensure `~/.maestro/bin` is in your `PATH`.
- **iOS** - Xcode, with `xcrun` available (it ships with the Xcode Command Line
  Tools).
- **Android** - the Android SDK with SDK Command-line Tools, Platform-Tools, and
  Emulator. Set `ANDROID_HOME` (typically `$HOME/Library/Android/sdk` on macOS)
  and add these to your `PATH`:
  - `$ANDROID_HOME/cmdline-tools/latest/bin`
  - `$ANDROID_HOME/platform-tools`
  - `$ANDROID_HOME/emulator`

You must run tests on exactly these devices - do not substitute other
simulators or emulators. The suite includes visual regression tests that compare
screenshots against saved baselines, so using the same screen dimensions and
resolution is crucial.

| Platform | Device    | OS                            |
| -------- | --------- | ----------------------------- |
| iOS      | iPhone 17 | iOS 26.2                      |
| Android  | Pixel 9   | API 36 "Baklava" (Android 16) |

**Running the tests** - start the Metro bundler first, then run a suite. Each
command sets up the device and runs all Maestro flows, building only when
necessary:

```sh
yarn example start

# Both platforms sequentially
yarn test:e2e:mobile

# Single platform
yarn test:e2e:ios
yarn test:e2e:android
```

Target a specific flow or force a rebuild:

```sh
# Run a single flow
yarn test:e2e:ios .maestro/enrichedInput/flows/core_controls_smoke.yaml

# Force a fresh build even if the app is already installed
yarn test:e2e:android --rebuild
```

**Visual regression tests** - some flows compare a screenshot of the component
against a saved baseline in `.maestro/enrichedInput/screenshots/` or
`.maestro/enrichedText/screenshots/`. By default the baseline is asserted; pass
`--update-screenshots` to capture new baselines instead:

```sh
# Update baselines on both platforms
yarn test:e2e:mobile --update-screenshots

# Single platform
yarn test:e2e:ios --update-screenshots
yarn test:e2e:android --update-screenshots .maestro/enrichedInput/flows/inline_styles_visual.yaml
```

Always review newly saved screenshots before committing them.

:::note Running Android tests on macOS

macOS may throttle the Android emulator via **App Nap** when its window isn't
visible, which can cause test timeouts. Either keep the emulator window visible
while tests run, or disable App Nap for the emulator:

```sh
defaults write com.google.android.emulator NSAppSleepDisabled -bool YES
```

This requires an emulator restart and may drain your battery, so you may want
to re-enable it afterwards with `-bool NO`.

:::

### Web (Playwright)

We use [Playwright](https://playwright.dev/) for end-to-end testing of the web
example. Tests live in `.playwright/tests/`. The browser runs inside the
official [Playwright Docker image](https://playwright.dev/docs/docker), pinned
in `.playwright/docker-image` (bump it together with `@playwright/test`), so screenshots render identically on
every machine and in CI. Make sure [Docker](https://www.docker.com/) is running
before you start the tests.

Run the suite from the root directory:

```sh
yarn test:e2e:web
```

**Visual regression tests** - some tests compare a screenshot of the component
against a saved baseline in `.playwright/screenshots/`. By default the baseline is asserted; pass
`--update-screenshots` to capture new baselines instead:

```sh
yarn test:e2e:web --update-screenshots
```

Append `--ui` for Playwright's
[UI mode](https://playwright.dev/docs/test-ui-mode) (pick tests, watch runs,
inspect traces). The Playwright config starts the Vite dev server
automatically, so you don't need to run `yarn example-web dev` separately.

Playwright's `--ui` window requires a host browser even when tests use Docker.
Install it once with `yarn playwright install chromium` before running
`yarn test:e2e:web --ui`, and leave `PW_LOCAL_BROWSER` unset to keep tests in Docker.

To debug tests in that locally installed browser (e.g. with `--headed`), set
`PW_LOCAL_BROWSER=1`. Screenshot assertions won't match the baselines in this
mode, so always update baselines through the default Docker setup.

```sh
PW_LOCAL_BROWSER=1 yarn test:e2e:web --headed
```

## Documentation

The site you're reading is built with [Docusaurus](https://docusaurus.io/) and
lives in the `docs/` directory. It's a standalone project with its own
`yarn.lock`, separate from the monorepo workspace, so install its dependencies
from inside the folder:

```sh
cd docs
yarn
```

Then start the local dev server:

```sh
yarn start
```

A few things worth knowing:

- Pages are Markdown / MDX files in `docs/docs/`; the navigation is generated
  from the folder structure and `_category_.json` files. Filenames are
  kebab-case.
- If you make any changes, run `yarn build` before opening a pull request, to make sure the project successfully builds.

:::info

When you change the public API or behaviour, please update the documentation in
the same pull request whenever possible. Keeping the docs in sync with the code
is one of the most valuable ways to contribute.

:::

## AI coding agents

The repository ships shared configuration for AI coding agents (Claude Code,
Codex, Cursor). It wires up [Argent](https://github.com/software-mansion/argent),
which lets agents drive the iOS simulator, Android emulator and web example
app, and a review skill that checks a change's code, feature parity between
iOS, Android and web, and tests it on devices.

| What              | Where                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Argent MCP server | `.mcp.json` (Claude Code), `.codex/config.toml` (Codex), `.cursor/mcp.json` (Cursor)                                                                   |
| Argent rules      | `.claude/rules/`, `.cursor/rules/`, `developer_instructions` in `.codex/config.toml`                                                                   |
| Argent skills     | not committed: installed on your machine by `argent init` (see below)                                                                                  |
| Review skill      | `.agents/skills/review-changes/` (symlinked into `.claude/skills/`), condensed for CodeRabbit PR review in `.github/copilot-instructions.md`           |
| E2E test skill    | `.agents/skills/e2e-tests/` (symlinked into `.claude/skills/`): the rules for writing mobile e2e tests, with `.argent/README.md` as the full reference |
| PR review bot     | [CodeRabbit](https://www.coderabbit.ai), configured in `.coderabbit.yaml`                                                                              |

To use it:

1. Install Argent, then run `argent init -y` from the repo root. It installs
   the skills into the repo, where they're gitignored:

   ```sh
   npm i -g @swmansion/argent
   argent init -y
   ```

2. Approve the project's `argent` MCP server when your agent asks:
   - **Claude Code** prompts on the first start in the repository.
   - **Codex** reads `.codex/config.toml` only for trusted projects, so mark
     the repository as trusted.
   - **Cursor** lists it under _Settings → MCP_; enable it there.

3. Ask the agent to review your change, or invoke the skill directly:
   `/review-changes` in Claude Code, `$review-changes` in Codex. It accepts
   `uncommitted` (default), `branch <name>`, `pr <number>` or `<base>..<head>`,
   plus `--platform ios|android|web` to limit device testing.

Run `argent update` to update Argent and your skills. If it changes the
committed MCP configs or rules, include that in a separate `chore` commit.
Argent writes the Cursor rule as `.cursor/rules/argent.md`, which Cursor
ignores and git ignores too; copy any changes into the committed
`.cursor/rules/argent.mdc`.

:::info

When you change the review rules in `.agents/skills/review-changes/`, update
`.github/copilot-instructions.md` too. CodeRabbit reads that file (despite its
name) as review guidelines for every PR.

:::

## Commit message convention

We follow the
[conventional commits specification](https://www.conventionalcommits.org/en).
Pre-commit hooks verify the format when you commit:

- `fix`: bug fixes, e.g. fix crash due to deprecated method.
- `feat`: new features, e.g. add a new method to the module.
- `refactor`: code refactor, e.g. migrate from class components to hooks.
- `docs`: documentation changes, e.g. add a usage example for the module.
- `test`: adding or updating tests, e.g. add integration tests.
- `chore`: tooling changes, e.g. change CI config.

## Scripts

The `package.json` file contains scripts for common tasks:

- `yarn` - set up the project by installing dependencies.
- `yarn typecheck` - type-check files with TypeScript.
- `yarn lint` - lint files with ESLint.
- `yarn test` - run unit tests with Jest.
- `yarn example start` - start the Metro server for the native example app.
- `yarn example android` - run the native example app on Android.
- `yarn example ios` - run the native example app on iOS.
- `yarn example-web dev` - start the Vite dev server for the web example app.
- `yarn test:e2e` - run all E2E tests (mobile + web) sequentially.
- `yarn test:e2e:mobile` - run mobile E2E tests on iOS and Android sequentially.
- `yarn test:e2e:android` - run E2E tests on Android.
- `yarn test:e2e:ios` - run E2E tests on iOS.
- `yarn test:e2e:web` - run E2E tests on the web example with Playwright.

## Sending a pull request

:::tip

Working on your first pull request? Learn how from this free series:
[How to Contribute to an Open Source Project on GitHub](https://app.egghead.io/playlists/how-to-contribute-to-an-open-source-project-on-github).

:::

:::note

If something is unclear or you're not sure about the correct API, feel free to
open a [GitHub issue](https://github.com/software-mansion/react-native-enriched-html/issues)
or start a [discussion](https://github.com/software-mansion/react-native-enriched-html/discussions).

The maintainers will be happy to help.

:::

When you send a pull request:

- Prefer small pull requests focused on one change.
- Verify that linters and tests are passing.
- Review the documentation to make sure it looks good.
- Follow the pull request template when opening a pull request.
- For pull requests that change the API or implementation, discuss with the
  maintainers first by opening an issue.
