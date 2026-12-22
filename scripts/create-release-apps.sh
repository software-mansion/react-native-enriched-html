#!/usr/bin/env bash
#
# Creates two throwaway apps (a bare React Native app and a Vite React app)
# next to a built library .tgz artifact, links the artifact into both, and
# swaps in known-good test content so the artifact can be smoke-tested
# end-to-end before a release.
#
# The mobile app uses the newest React Native version that the docs
# compatibility table lists as supported for the tarball's library version. If
# nvm is available, Node is switched to a version that React Native accepts. If
# Node still isn't supported, the nvm command to run is printed.
#
# Apps left over from a previous run are replaced. If the script fails midway,
# the partially created apps are removed.
#
# Usage:
#   scripts/create-release-apps.sh /path/to/react-native-enriched-html-package.tgz

set -euo pipefail

if [ $# -ne 1 ]; then
  echo "Usage: $0 <path-to-tgz>" >&2
  exit 1
fi

TGZ_INPUT="$1"

if [ ! -f "$TGZ_INPUT" ]; then
  echo "error: tarball not found: $TGZ_INPUT" >&2
  exit 1
fi

TGZ_PATH="$(cd "$(dirname "$TGZ_INPUT")" && pwd)/$(basename "$TGZ_INPUT")"
TARGET_DIR="$(dirname "$TGZ_PATH")"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATES_DIR="$SCRIPT_DIR/release-templates"
COMPATIBILITY_FILE="$SCRIPT_DIR/../docs/src/components/Compatibility/EnrichedCompatibility.tsx"

MOBILE_APP_NAME="MyMobileApp"
WEB_APP_NAME="my-react-app"
MOBILE_APP_DIR="$TARGET_DIR/$MOBILE_APP_NAME"
WEB_APP_DIR="$TARGET_DIR/$WEB_APP_NAME"

NVM_ROOT="${NVM_DIR:-$HOME/.nvm}"

remove_apps() {
  rm -rf "$MOBILE_APP_DIR" "$WEB_APP_DIR"
}

on_exit() {
  local status=$? range
  if [ "$status" -ne 0 ]; then
    echo "error: failed, removing partially created apps" >&2
    remove_apps
    range="$(sed -nE 's/.*engine "node" is incompatible.*Expected version "([^"]+)".*/\1/p' "$ERROR_LOG" | head -n 1)"
    if [ -n "$range" ]; then
      print_node_help "$range"
    fi
  fi
  rm -f "$ERROR_LOG"
}

# Runs yarn and keeps a copy of its errors, so that on_exit can recognise an
# unsupported Node version.
run_yarn() {
  { yarn "$@" 2>&1 1>&3 | tee -a "$ERROR_LOG" >&2; } 3>&1
}

# Prints the newest supported React Native minor (e.g. 0.88) for the given
# library version. Versions without their own row in the table (nightlies, or a
# new minor that isn't documented yet) use the "nightly" row.
supported_rn_minor() {
  node - "$COMPATIBILITY_FILE" "$1" <<'EOF'
const [file, libraryVersion] = process.argv.slice(2);
const source = require('fs').readFileSync(file, 'utf8');
const rowPattern =
  /version:\s*'([^']+)',\s*supportedFrom:\s*'[^']+',\s*supportedTo:\s*'(\d+\.\d+)'/g;
const rows = new Map(
  [...source.matchAll(rowPattern)].map(([, version, to]) => [version, to])
);
const minor = libraryVersion.split('.').slice(0, 2).join('.');
const row =
  (!libraryVersion.includes('nightly') && rows.get(`${minor}.x`)) ||
  rows.get('nightly');
if (!row) {
  console.error(`error: no React Native version for ${libraryVersion} in ${file}`);
  process.exit(1);
}
console.log(row);
EOF
}

# Prints the newest stable patch of the given React Native minor.
latest_rn_patch() {
  npm view "react-native@$1" version --json | node -e '
    const versions = [JSON.parse(require("fs").readFileSync(0, "utf8"))].flat();
    versions.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    console.log(versions.at(-1));
  '
}

# Prints the newest of the given Node versions that satisfies the semver range,
# or nothing if none does.
newest_matching_node() {
  local range="$1"
  shift
  [ $# -eq 0 ] || npx --yes semver --range "$range" "$@" | tail -n 1 || true
}

installed_node_for() {
  newest_matching_node "$1" $(ls "$NVM_ROOT/versions/node" 2>/dev/null)
}

lowest_major() {
  echo "$1" | grep -oE '[0-9]+' | head -n 1
}

# Tells the user how to switch to a Node version from the given semver range.
print_node_help() {
  local range="$1" red="" bold="" reset="" version command=""
  if [ -t 2 ]; then
    red=$'\033[31m'; bold=$'\033[1m'; reset=$'\033[0m'
  fi

  version="$(installed_node_for "$range")"
  if [ -s "$NVM_ROOT/nvm.sh" ]; then
    if [ -n "$version" ]; then
      command="nvm use $version"
    else
      version="$(lowest_major "$range")"
      command="nvm install $version && nvm use $version"
    fi
  fi

  {
    echo ""
    echo "${red}${bold}✗ Unsupported Node version: $(node -v)${reset}"
    echo "  Required: $range"
    echo ""
    if [ -n "$command" ]; then
      echo "  Run this in $TARGET_DIR:"
      echo "    ${bold}$command${reset}"
    else
      echo "  nvm wasn't found, install and activate Node $(lowest_major "$range") yourself"
    fi
    echo "  and then, in the same terminal, run the script again:"
    echo "    ${bold}cd $(dirname "$SCRIPT_DIR") && yarn create-release-apps $TGZ_PATH${reset}"
    echo ""
  } >&2
}

# Makes `node` satisfy the given semver range: keeps the current version if it
# already does, otherwise switches to the newest matching version installed in
# nvm, installing one if needed. Exits with instructions if that's not possible.
use_supported_node() {
  local range="$1" version

  if [ -n "$(newest_matching_node "$range" "$(node -v)")" ]; then
    return
  fi

  if [ -s "$NVM_ROOT/nvm.sh" ]; then
    # `yarn <script>` puts node and yarn wrappers bound to the original Node
    # first in PATH and nvm leaves them there, so they have to be dropped.
    if [ -n "${BERRY_BIN_FOLDER:-}" ]; then
      PATH="${PATH//"$BERRY_BIN_FOLDER:"/}"
    fi

    # nvm isn't written to run under `set -eu`.
    set +eu
    . "$NVM_ROOT/nvm.sh" --no-use
    version="$(installed_node_for "$range")"
    if [ -z "$version" ]; then
      version="$(lowest_major "$range")"
      nvm install "$version"
    fi
    nvm use "$version" && PATH="$(dirname "$(nvm which "$version")"):$PATH"
    set -eu
    export PATH
    hash -r
  fi

  if [ -z "$(newest_matching_node "$range" "$(node -v)")" ]; then
    print_node_help "$range"
    exit 1
  fi
}

LIBRARY_VERSION="$(tar -xzOf "$TGZ_PATH" package/package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version')"
RN_MINOR="$(supported_rn_minor "$LIBRARY_VERSION")"
RN_VERSION="$(latest_rn_patch "$RN_MINOR")"

echo "==> Using tarball: $TGZ_PATH"
echo "==> Library version: $LIBRARY_VERSION, newest supported React Native: $RN_VERSION"
echo "==> Creating apps in: $TARGET_DIR"

cd "$TARGET_DIR"
use_supported_node "$(npm view "react-native@$RN_VERSION" engines.node)"
NODE_VERSION="$(node -v)"
echo "==> Using Node: $NODE_VERSION"

remove_apps
ERROR_LOG="$(mktemp)"
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

echo "==> [1/6] Creating mobile app ($MOBILE_APP_NAME)"
(cd "$TARGET_DIR" && npx @react-native-community/cli init "$MOBILE_APP_NAME" --version "$RN_VERSION" --skip-install)

echo "==> [2/6] Creating web app ($WEB_APP_NAME)"
(cd "$TARGET_DIR" && npm create vite@latest "$WEB_APP_NAME" -- --template react --eslint --no-immediate)

echo "==> [3/6] Linking tarball into mobile app"
(cd "$MOBILE_APP_DIR" && run_yarn add "$TGZ_PATH")

echo "==> [3/6] Linking tarball into web app"
(cd "$WEB_APP_DIR" && run_yarn add "$TGZ_PATH")

echo "==> [4/6] Writing test content"
cp "$TEMPLATES_DIR/App.native.tsx" "$MOBILE_APP_DIR/App.tsx"
cp "$TEMPLATES_DIR/App.web.jsx" "$WEB_APP_DIR/src/App.jsx"
cp "$TEMPLATES_DIR/App.web.css" "$WEB_APP_DIR/src/App.css"

echo "==> [5/6] Installing mobile app"
(
  cd "$MOBILE_APP_DIR"
  run_yarn
  if [ "$(uname -s)" = "Darwin" ]; then
    cd ios
    bundle install
    bundle exec pod install
  fi
)

echo "==> [6/6] Installing web app"
(cd "$WEB_APP_DIR" && run_yarn)

if [ -t 1 ]; then
  BOLD=$'\033[1m'; GREEN=$'\033[32m'; CYAN=$'\033[36m'; RESET=$'\033[0m'
else
  BOLD=""; GREEN=""; CYAN=""; RESET=""
fi

echo ""
echo "${GREEN}${BOLD}✓ Apps are ready!${RESET}"
echo "${BOLD}Mobile app:${RESET} ${CYAN}$MOBILE_APP_DIR${RESET}"
echo "${BOLD}Web app:   ${RESET} ${CYAN}$WEB_APP_DIR${RESET}"
echo "${BOLD}Node:      ${RESET} ${CYAN}$NODE_VERSION${RESET} (run 'nvm use $NODE_VERSION' if your shell uses an unsupported one)"
