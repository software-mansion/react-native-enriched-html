#!/bin/bash
# build-ios-app.sh - build the example app for the iOS simulator.
#
# Release, unsigned. The e2e runner (.argent/scripts/e2e) caches the result by a
# fingerprint of the native code, and repack-ios-app.sh swaps in the JS of each
# run, so one build serves every JS change. Unsigned keeps the app's resources
# unsealed, which the swap needs; a simulator runs unsigned apps. Needs macOS
# with Xcode. Logs go to stderr; stdout gets `APP_PATH=<path>`.
#
# REPO_ROOT overrides the checkout to build (the runner's --pr worktree).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="${REPO_ROOT:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
IOS_DIR="$REPO_ROOT/apps/example/ios"
DERIVED_DATA="$IOS_DIR/build/argent"
CONFIGURATION="${CONFIGURATION:-Release}"
APP_PATH="$DERIVED_DATA/Build/Products/${CONFIGURATION}-iphonesimulator/EnrichedTextInputExample.app"

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "Error: xcodebuild not found. Building the iOS app needs macOS with Xcode." >&2
  exit 1
fi

# Every time, as pods only see files added to ios/ after a pod install. With the
# CocoaPods of apps/example/Gemfile.lock: another version changes Podfile.lock,
# and with it the fingerprint.
echo "=== Installing pods ===" >&2
(
  export LANG=en_US.UTF-8 BUNDLE_FROZEN=true
  cd "$IOS_DIR"
  bundle check >/dev/null 2>&1 || bundle install
  # After a React Native upgrade, pod install stops over the old version's specs
  # it kept in Pods; without them it reads the new ones
  if ! bundle exec pod install; then
    rm -rf 'Pods/Local Podspecs'
    bundle exec pod install
  fi
) >&2

echo "=== Building EnrichedTextInputExample ($CONFIGURATION, iphonesimulator) ===" >&2
# Argent Cloud's machines are Apple Silicon, so arm64 is the only slice we need.
# No debug info, and source paths (__FILE__) relative to the checkout: the app
# can be uploaded for CI (yarn e2e upload-ios-app), where anyone can download it,
# and must not carry the paths of the computer that built it.
PATH_MAP="\"-ffile-prefix-map=$REPO_ROOT=.\""
xcodebuild \
  -workspace "$IOS_DIR/EnrichedTextInputExample.xcworkspace" \
  -scheme EnrichedTextInputExample \
  -configuration "$CONFIGURATION" \
  -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$DERIVED_DATA" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=NO COMPILER_INDEX_STORE_ENABLE=NO \
  CODE_SIGNING_ALLOWED=NO \
  GCC_GENERATE_DEBUGGING_SYMBOLS=NO \
  OTHER_CFLAGS="\$(inherited) $PATH_MAP" \
  OTHER_CPLUSPLUSFLAGS="\$(inherited) $PATH_MAP" \
  build >&2

[ -d "$APP_PATH" ] || { echo "Error: build finished but $APP_PATH is missing" >&2; exit 1; }
echo "APP_PATH=$APP_PATH"
