#!/bin/bash
# build-android-app.sh - build the example app as a Release APK for the e2e tests.
#
# Release, signed with the example's debug keystore (as its release build type
# already is), for one ABI only: the one Argent Cloud's emulators run
# (ANDROID_ABI, default x86_64). The e2e runner (.argent/scripts/e2e) caches the
# APK by a fingerprint of the native code, and repack-android-app.sh swaps in
# the JS of each run, so one build serves every JS change. Runs on macOS and
# Linux. Needs a JDK 17 and the Android SDK.
#
# Logs go to stderr. stdout gets two lines:
#   APK_PATH=<path>        the APK
#   ASSETS_HASH=<sha256>   a hash of the JS image assets compiled into the APK
#                          (repack-android-app.sh refuses a JS change that adds,
#                          removes or edits one: Android compiles them into its
#                          resource table, which only a full build can redo)
#
# REPO_ROOT overrides the checkout to build (the runner's --pr worktree).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="${REPO_ROOT:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
ANDROID_DIR="$REPO_ROOT/apps/example/android"
ABI="${ANDROID_ABI:-x86_64}"
APK_PATH="$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk"
# Where the React Native Gradle plugin puts the bundler's image assets.
GENERATED_RES="$ANDROID_DIR/app/build/generated/res/react/release"

GRADLE_ARGS=(assembleRelease "-PreactNativeArchitectures=$ABI" --console=plain)
# CI runners build once; a local daemon makes the next build faster.
[ "${CI:-}" = "true" ] && GRADLE_ARGS+=(--no-daemon)

echo "=== Building EnrichedTextInputExample (Release, $ABI) ===" >&2
(cd "$ANDROID_DIR" && ./gradlew "${GRADLE_ARGS[@]}") >&2

[ -f "$APK_PATH" ] || { echo "Error: build finished but $APK_PATH is missing" >&2; exit 1; }

# An empty or missing directory hashes like no files at all. (GNU xargs, on
# Linux, runs shasum on empty stdin when find lists nothing; BSD xargs does not.)
hash_dir() {
  if [ -d "$1" ] && [ -n "$(find "$1" -type f -print -quit)" ]; then
    (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 2>/dev/null) | shasum -a 256 | cut -d' ' -f1
  else
    printf '' | shasum -a 256 | cut -d' ' -f1
  fi
}

echo "APK_PATH=$APK_PATH"
echo "ASSETS_HASH=$(hash_dir "$GENERATED_RES")"
