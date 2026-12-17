#!/bin/bash
# repack-android-app.sh - put this checkout's JS into a prebuilt Release APK.
#
# Usage: repack-android-app.sh <source.apk> <output.apk> <assets-hash>
#
# The Android counterpart of repack-ios-app.sh. The cached Release APK
# (build-android-app.sh, cached by a fingerprint of the native code) carries the
# JS bundle of the checkout it was built from. This script rebuilds the bundle
# from the current checkout, compiles it to Hermes bytecode as the React Native
# Gradle plugin does, swaps it in, and signs the APK again with the example's
# debug keystore.
#
# <assets-hash> is the ASSETS_HASH that build-android-app.sh printed for the
# source APK. Android compiles the JS image assets into its resource table, so a
# JS change that adds, removes or edits one needs a full build: the script then
# exits with code 3 and the runner rebuilds.
#
# REPO_ROOT overrides the checkout whose JS goes in (the runner's --pr worktree).
# Runs on Linux and macOS. Needs the Android SDK build-tools (zipalign, apksigner).

set -euo pipefail

[ $# -eq 3 ] || { echo "Usage: $0 <source.apk> <output.apk> <assets-hash>" >&2; exit 2; }
SRC_APK="$1"
OUT_APK="$2"
EXPECTED_ASSETS_HASH="$3"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="${REPO_ROOT:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
PROJECT_ROOT="$REPO_ROOT/apps/example"
KEYSTORE="$PROJECT_ROOT/android/app/debug.keystore"

die() { echo "Error: $*" >&2; exit 1; }

[ -f "$SRC_APK" ] || die "$SRC_APK not found"
[ -f "$KEYSTORE" ] || die "$KEYSTORE not found"

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$SDK" ]; then
  for d in "$HOME/Library/Android/sdk" "$HOME/Android/Sdk"; do [ -d "$d" ] && SDK="$d" && break; done
fi
[ -n "$SDK" ] && [ -d "$SDK/build-tools" ] || die "Android SDK not found. Set ANDROID_HOME."
BUILD_TOOLS="$(ls -d "$SDK"/build-tools/*/ 2>/dev/null | grep -v -- '-rc' | sort -V | tail -1)"
[ -x "$BUILD_TOOLS/zipalign" ] && [ -x "$BUILD_TOOLS/apksigner" ] || die "zipalign or apksigner not found in $BUILD_TOOLS"

RN_DIR="$(cd "$PROJECT_ROOT" && node -p "require('path').dirname(require.resolve('react-native/package.json'))")"
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) HERMES_BIN=linux64-bin ;;
  Darwin-*)     HERMES_BIN=osx-bin ;;
  *) die "no hermesc for $(uname -s) $(uname -m)" ;;
esac
HERMESC="$(cd "$PROJECT_ROOT" && RN_DIR="$RN_DIR" node -p "require('path').join(require('path').dirname(require.resolve('hermes-compiler/package.json', {paths: [process.env.RN_DIR]})), 'hermesc', '$HERMES_BIN', 'hermesc')")"
[ -x "$HERMESC" ] || die "hermesc not found at $HERMESC"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "=== Bundling the JS (Release, android) ===" >&2
# Same arguments as the React Native Gradle plugin's release bundle task.
(
  cd "$PROJECT_ROOT"
  node "$RN_DIR/scripts/bundle.js" bundle \
    --entry-file index.js \
    --platform android \
    --dev false \
    --reset-cache \
    --bundle-output "$TMP/index.android.bundle.js" \
    --assets-dest "$TMP/res" \
    --minify false \
    --config-cmd "'node' '$RN_DIR/cli.js' config"
) >&2

# An empty or missing directory hashes like no files at all. (GNU xargs, on
# Linux, runs shasum on empty stdin when find lists nothing; BSD xargs does not.)
hash_dir() {
  if [ -d "$1" ] && [ -n "$(find "$1" -type f -print -quit)" ]; then
    (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 2>/dev/null) | shasum -a 256 | cut -d' ' -f1
  else
    printf '' | shasum -a 256 | cut -d' ' -f1
  fi
}
if [ "$(hash_dir "$TMP/res")" != "$EXPECTED_ASSETS_HASH" ]; then
  echo "The JS image assets differ from the ones built into $SRC_APK: a full build is needed." >&2
  exit 3
fi

echo "=== Compiling it to Hermes bytecode ===" >&2
mkdir -p "$TMP/apk/assets"
"$HERMESC" -emit-binary -max-diagnostic-width=80 -O -out "$TMP/apk/assets/index.android.bundle" "$TMP/index.android.bundle.js" >&2

hbc_version() {
  node -e '
    const b = require("fs").readFileSync(process.argv[1]);
    const MAGIC = 0x1f1903c103bc1fc6n;
    if (b.length < 12 || b.readBigUInt64LE(0) !== MAGIC) { console.log("not-hbc"); process.exit(0); }
    console.log(b.readUInt32LE(8));
  ' "$1"
}
unzip -p "$SRC_APK" assets/index.android.bundle > "$TMP/old.bundle" || die "$SRC_APK has no assets/index.android.bundle. Is it a Release build?"
OLD_VERSION="$(hbc_version "$TMP/old.bundle")"
NEW_VERSION="$(hbc_version "$TMP/apk/assets/index.android.bundle")"
[ "$OLD_VERSION" != "not-hbc" ] || die "the bundle in $SRC_APK is not Hermes bytecode. Is Hermes off?"
if [ "$OLD_VERSION" != "$NEW_VERSION" ]; then
  die "hermesc ($HERMESC) makes bytecode version $NEW_VERSION, but the app's Hermes engine expects $OLD_VERSION. The npm hermes-compiler and the app's hermes-android differ: rebuild the app (yarn e2e --rebuild)."
fi

echo "=== Writing $OUT_APK (bytecode version $NEW_VERSION) ===" >&2
mkdir -p "$(dirname "$OUT_APK")"
cp "$SRC_APK" "$TMP/unsigned.apk"
# Drop the old bundle and the old v1 signature; apksigner writes the new ones.
for entry in assets/index.android.bundle 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/*.EC' 'META-INF/MANIFEST.MF'; do
  zip -q -d "$TMP/unsigned.apk" "$entry" >/dev/null 2>&1 || true # no match is fine
done
(cd "$TMP/apk" && zip -q -0 "$TMP/unsigned.apk" assets/index.android.bundle)
"$BUILD_TOOLS/zipalign" -p -f 4 "$TMP/unsigned.apk" "$TMP/aligned.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey \
  --out "$OUT_APK" "$TMP/aligned.apk"
rm -f "$OUT_APK.idsig"
echo "Repacked $(basename "$OUT_APK") with the JS of $(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo 'this checkout')." >&2
