#!/bin/bash
set -euo pipefail

API_LEVEL="36"
DEVICE_ID="pixel_9"
ARCH=$(uname -m)
if [ "$ARCH" = "arm64" ] || [ "$ARCH" = "aarch64" ]; then
  ABI="arm64-v8a"
else
  ABI="x86_64"
fi
TAG="google_apis_playstore"
SYSTEM_IMAGE="system-images;android-${API_LEVEL};${TAG};${ABI}"
AVD_NAME="Pixel9-API${API_LEVEL}-Enriched"
PORT=5570
SERIAL="emulator-${PORT}"

if [ -z "${ANDROID_HOME:-}" ]; then
  echo "Error: ANDROID_HOME is not set. Set it to your Android SDK directory."
  exit 1
fi

for tool in sdkmanager avdmanager adb; do
  if ! command -v "$tool" &>/dev/null; then
    echo "Error: '$tool' not found. Ensure Android SDK tools are installed and in PATH."
    exit 1
  fi
done

EMULATOR="$ANDROID_HOME/emulator/emulator"
if [ ! -x "$EMULATOR" ]; then
  echo "Error: emulator not found at '$EMULATOR'. Install the Android Emulator package via sdkmanager."
  exit 1
fi

yes | sdkmanager --licenses > /dev/null 2>&1 || true

if ! sdkmanager --list_installed 2>/dev/null | grep -q "system-images;android-${API_LEVEL};"; then
  echo "Installing system image '$SYSTEM_IMAGE'..."
  sdkmanager "$SYSTEM_IMAGE"
fi

if ! avdmanager list device -c | grep -qx "$DEVICE_ID"; then
  echo "Error: Device definition '$DEVICE_ID' not found."
  exit 1
fi

if ! avdmanager list avd -c | grep -qx "${AVD_NAME}"; then
  echo "Creating AVD '$AVD_NAME'..."
  echo "no" | avdmanager create avd \
    --name "$AVD_NAME" \
    --device "$DEVICE_ID" \
    --package "$SYSTEM_IMAGE" \
    --skin "$DEVICE_ID"
fi

AVD_CONFIG="$HOME/.android/avd/${AVD_NAME}.avd/config.ini"
if [ -f "$AVD_CONFIG" ]; then
  sed -i '' 's/^hw\.keyboard=.*/hw.keyboard=yes/' "$AVD_CONFIG"
  grep -q "^hw.keyboard=" "$AVD_CONFIG" || echo "hw.keyboard=yes" >> "$AVD_CONFIG"
  sed -i '' 's/^hw\.mainKeys=.*/hw.mainKeys=yes/' "$AVD_CONFIG"
  grep -q "^hw.mainKeys=" "$AVD_CONFIG" || echo "hw.mainKeys=yes" >> "$AVD_CONFIG"
fi

wait_for_boot() {
  echo "Waiting for emulator to finish booting..."
  until adb -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | grep -q "^1$"; do
    sleep 2
  done
}

disable_keyboard_features() {
  for pkg in $(adb -s "$SERIAL" shell ime list -a -s | tr -d '\r' | cut -d/ -f1 | sort -u); do
    adb -s "$SERIAL" shell pm disable-user --user 0 "$pkg" > /dev/null
  done
  adb -s "$SERIAL" shell settings put secure spell_checker_enabled 0
}

SAMPLE_IMAGE="$(cd "$(dirname "$0")/../assets" && pwd)/sample_image.jpg"
SEED_PATH="/sdcard/Pictures/sample_image_seed.jpg"

reset_gallery() {
  adb -s "$SERIAL" shell content delete --uri content://media/external/images/media > /dev/null
  adb -s "$SERIAL" shell 'rm -rf /sdcard/DCIM/* /sdcard/Pictures/*'
  adb -s "$SERIAL" push "$SAMPLE_IMAGE" "$SEED_PATH" > /dev/null
  adb -s "$SERIAL" shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file://$SEED_PATH" > /dev/null
}

find_running_serial() {
  for serial in $(adb devices | awk '$1 ~ /^emulator-/ && $2 == "device" {print $1}'); do
    if [ "$(adb -s "$serial" emu avd name 2>/dev/null | head -n 1 | tr -d '\r')" = "$AVD_NAME" ]; then
      echo "$serial"
      return 0
    fi
  done
  return 0
}

if pgrep -f "emulator.*${AVD_NAME}" > /dev/null 2>&1; then
  SERIAL=$(find_running_serial)
  if [ -z "$SERIAL" ]; then
    echo "Error: Emulator '$AVD_NAME' is running but isn't connected to ADB yet. Wait for it to boot and retry."
    exit 1
  fi
  echo "Emulator already running: $AVD_NAME ($SERIAL)"
  wait_for_boot
  disable_keyboard_features
  reset_gallery
  echo "DEVICE_ID=$SERIAL"
  exit 0
fi

echo "Starting emulator '$AVD_NAME'..."
"$EMULATOR" "@${AVD_NAME}" -port "$PORT" > /dev/null 2>&1 &

echo "Waiting for emulator ($SERIAL) to connect to ADB..."
if ! timeout 120 adb -s "$SERIAL" wait-for-device; then
  echo "Error: Emulator did not connect to ADB after 120s."
  exit 1
fi

wait_for_boot
disable_keyboard_features
reset_gallery

echo "Emulator ready: $AVD_NAME ($SERIAL)"
echo "DEVICE_ID=$SERIAL"
