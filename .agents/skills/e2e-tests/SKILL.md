---
name: e2e-tests
description: >
  Rules for mobile e2e tests in react-native-enriched (`.argent/e2e/**`, run with `yarn e2e`): how
  to write them so that they are fast and stable. Read it before you create, port, change, repair
  or review a mobile e2e test, also when you load `argent-create-e2e`; where the two differ, this
  one wins.
---

# Mobile e2e tests

[`.argent/README.md`](../../../.argent/README.md), section "Writing tests", is the source of
truth. **Read that section before you write a step**: it has the time each kind of step costs, the
fragments and scripts to use, and what to wait for after every action. New mobile tests go in
`.argent/e2e/`, not in `.maestro/`.

## Before you write

1. Can a unit test check it (parser, normalizer, web formats)? Then write that instead.
2. Is there a test to extend? Search `.argent/e2e/` for the feature. One more paragraph in its
   `VALUE` is almost free; a new test costs an app start on both platforms.
3. Copy the closest existing test. Do not start from a recording: recordings tap through screens
   that the fragments open directly.

## Time limits

- Sets content and compares one snapshot or the HTML: 5 to 12 s.
- Types, taps the toolbar, uses menus: up to 40 s.
- Over 60 s: cut steps, or give the reason in the PR.

The first test on a fresh iOS simulator can take 30 s more; that is not the test's fault.

## Do

- Open the screen with `open_test_screen`, `open_enriched_text_screen` or
  `open_scroll_offset_test_screen`; set content with `set_editor_value` or
  `set_enriched_text_value`.
- Type and tap the toolbar only when that is what the test checks.
- Put all cases that can stand side by side into one snapshot, and make them fit without
  scrolling.
- After each action wait for the exact result (`editor-status`, a `selected` button, an element).
- Use `await-painted.mjs` before a snapshot with images.

## Do not

- `wait:` with a fixed time, or raise `stableFor` or a timeout to hide a flaky step.
- Add `idle` after every step, or wait twice for the same thing.
- Use the Set Value dialog, or tap from the start screen to the test screen.
- Swipe or `scroll-to` when smaller content or a direct tap does it.
- Relaunch the app or take a snapshot in the middle without a check that needs it.
- Weaken a check to save time: a removed step must not be the thing the test is about.

## Before you finish

1. `yarn e2e --update-baselines <test>`, then **open every new image** on both platforms: nothing
   clipped, no missing image, no caret.
2. Run `yarn e2e <test>` twice without the flag. Both must pass on both platforms.
3. Read the printed step times. Look at every step over 3 s and at the total.
4. A port of a Maestro flow also gets its row in "Ported tests" in the README.

Each run leases Argent Cloud devices that the whole team shares: run only the tests you changed.
