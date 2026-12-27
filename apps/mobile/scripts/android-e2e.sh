#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$HOME/.maestro/bin:$PATH"
avd="${ANDROID_AVD:-Medium_Phone_API_36.0}"
email="${MOBILE_TEST_EMAIL:-}"
password="${MOBILE_TEST_PASSWORD:-}"
unset MOBILE_TEST_EMAIL MOBILE_TEST_PASSWORD
fail() { echo "$*" >&2; exit 1; }
if [[ -n "$email$password" ]]; then
  [[ -n "$email" && -n "$password" && -n "${EXPO_PUBLIC_SERVER_URL:-}" ]] ||
    fail "Authenticated tests require a staging origin, test email and test password."
  node -e 'const s=process.env.EXPO_PUBLIC_SERVER_URL,u=new URL(s);if(u.origin!==s||u.protocol!=="https:")process.exit(1)'
fi
for tool in adb emulator java node; do command -v "$tool" >/dev/null || fail "Missing $tool"; done
adb start-server || fail "ADB cannot start. Check local socket permissions."
emulator -list-avds | grep -Fx "$avd" || fail "Missing AVD $avd"
serial=emulator-5580
if adb devices | grep -q "^$serial[[:space:]]"; then fail "$serial already occupied"; fi
emulator -avd "$avd" -port 5580 -read-only -no-snapshot -no-audio &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
device() { adb -s "$serial" "$@"; }
for ((i=0;i<150;i++)); do
  kill -0 "$pid" 2>/dev/null || fail "Emulator stopped during startup"
  boot=$(device shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
  [[ "$boot" == 1 ]] && break
  sleep 2
done
[[ "$boot" == 1 ]] || fail "Emulator boot timed out"
[[ "$(device emu avd name | head -1 | tr -d '\r')" == "$avd" ]] || fail "Unexpected device"
abi=$(device shell getprop ro.product.cpu.abi | tr -d '\r')
case "$abi" in arm64-v8a|x86_64) ;; *) fail "Unsupported emulator ABI $abi";; esac
export NODE_ENV=production
node_modules/.bin/expo prebuild --platform android --no-install
node scripts/check-android.mjs
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures="$abi")
device install -r android/app/build/outputs/apk/release/app-release.apk
device shell am start -W -n com.vibesboard.mobile/.MainActivity
command -v maestro >/dev/null || fail "Maestro is required for UI tests"
maestro --device "$serial" test maestro/signed-out.yaml
if [[ -n "$email" ]]; then
  MAESTRO_MOBILE_TEST_EMAIL="$email" MAESTRO_MOBILE_TEST_PASSWORD="$password" maestro --device "$serial" test maestro/smoke.yaml
else
  echo "Signed-out checks only. Authenticated workflows skipped."
fi
