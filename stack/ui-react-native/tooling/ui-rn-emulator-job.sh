#!/bin/sh
# ui-rn-emulator-job.sh — the body of the emulator CI job (ci/ui-rn-emulator.yml; facts UI-RN-29..32, UI-RN-34).
# Written once here so the job and a run by hand cannot drift apart.
#
#   sh ui-rn-emulator-job.sh [--device <path>]
#
# 1. The device gate (UI-RN-30), before anything is downloaded or started: when `/dev/kvm` does not exist, or exists
#    and cannot be opened for reading and writing, the script prints one line,
#      ui-rn-emulator: skipped (/dev/kvm is missing)
#      ui-rn-emulator: skipped (/dev/kvm is not readable and writable)
#    and exits 0. A skipped job hides no finding: the release checkpoint's react-native-web run (UI-RN-26) is
#    independent of it.
# 2. Otherwise: install the recorded Android system image and Maestro, check that the installed emulator and
#    platform-tools are the recorded versions (a mismatch fails the job naming both), build the app with $UI_RN_APP_BUILD (when
#    set), start an emulator with hardware acceleration REQUIRED (`-accel on` makes the emulator exit with its
#    message when it cannot accelerate; there is no unaccelerated mode, UI-RN-31), install the APK
#    ($UI_RN_APK, default below), set the viewport of the config, run `ui-rn-emulator.cjs run`, and stop the
#    emulator in every exit path (normal end, failure, interrupt, termination), so nothing outlives the job.
# Everything lands in ui-rn-emulator/ (the job's artifact): the proposed emulator baselines (<ID>/<state>.png), the
# story captures and the difference images. The script never writes into the baselines directory.
# Exit: the exit status of `ui-rn-emulator.cjs run` (0 clean, 1 findings, 2 bad config), 1 when the emulator or a
# tool fails.
#
# --device <path> replaces /dev/kvm for the tests of the layer only (UI-RN-34); no environment variable selects
# it and the CI job never passes the flag. POSIX sh only (BusyBox-safe). The versions are those of the table in
# ../README.md.
set -eu

MAESTRO_VERSION=2.12.0
EMULATOR_VERSION=37.2.12
PLATFORM_TOOLS_VERSION=37.0.1
SYSTEM_IMAGE='system-images;android-36;google_apis;x86_64'

OUT=ui-rn-emulator
TOOL=.claude/stack/ui-react-native/tooling/ui-rn-emulator.cjs
APK="${UI_RN_APK:-android/app/build/outputs/apk/debug/app-debug.apk}"
DEVICE=/dev/kvm

if [ "${1:-}" = "--device" ]; then
  if [ "$#" -lt 2 ] || [ -z "$2" ]; then
    echo "ui-rn-emulator: --device needs a path" >&2
    exit 2
  fi
  DEVICE="$2"
  shift 2
fi
if [ "$#" -gt 0 ]; then
  echo "usage: sh ui-rn-emulator-job.sh [--device <path>]" >&2
  exit 2
fi

if [ ! -e "$DEVICE" ]; then
  echo "ui-rn-emulator: skipped ($DEVICE is missing)"
  exit 0
fi
# Opening it for reading and writing is what the emulator will do; a mere mode test would pass for root on a
# device the container has no access to.
if ! ( : <> "$DEVICE" ) 2>/dev/null; then
  echo "ui-rn-emulator: skipped ($DEVICE is not readable and writable)"
  exit 0
fi

mkdir -p "$OUT"
EMU_PID=""

# Stops the emulator in every exit path. SIGTERM and SIGINT turn into an exit so this runs for them too.
stop_emulator() {
  if [ -n "$EMU_PID" ]; then
    adb emu kill >/dev/null 2>&1 || true
    kill "$EMU_PID" 2>/dev/null || true
    sleep 1
    if kill -0 "$EMU_PID" 2>/dev/null; then
      kill -9 "$EMU_PID" 2>/dev/null || true
    fi
    wait "$EMU_PID" 2>/dev/null || true
    EMU_PID=""
  fi
}
trap stop_emulator EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

yes | sdkmanager --licenses >/dev/null 2>&1 || true
sdkmanager --install platform-tools emulator "$SYSTEM_IMAGE"
# sdkmanager can only install the newest revision of its channel, so the recorded versions are CHECKED, not requested
# (UI-RN-35): the emulator build behind the emulator baselines must not change unseen. A different version fails the
# job, naming both, before an emulator starts.
installed_version() {
  sdkmanager --list_installed 2>/dev/null | awk -F"|" -v p="$1" '{ gsub(/ /, "", $1); gsub(/ /, "", $2) } $1 == p { print $2; exit }'
}
for pkg_want in "emulator:$EMULATOR_VERSION" "platform-tools:$PLATFORM_TOOLS_VERSION"; do
  pkg="${pkg_want%%:*}"
  want="${pkg_want#*:}"
  have="$(installed_version "$pkg")"
  if [ "$have" != "$want" ]; then
    echo "ui-rn-emulator: $pkg version mismatch: installed ${have:-none}, recorded $want in the README table" >&2
    exit 1
  fi
done
if ! command -v maestro >/dev/null 2>&1; then
  curl -fsSL -o maestro.zip "https://github.com/mobile-dev-inc/maestro/releases/download/cli-$MAESTRO_VERSION/maestro.zip"
  unzip -q -o maestro.zip -d "$PWD/.maestro-cli"
  PATH="$PWD/.maestro-cli/maestro/bin:$PATH"
  export PATH
fi

echo no | avdmanager create avd --force --name ui-rn --package "$SYSTEM_IMAGE" --device pixel_6 >/dev/null

# -accel on: the emulator refuses to start without hardware acceleration instead of falling back to software.
emulator -avd ui-rn -accel on -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -no-metrics >"$OUT/emulator.log" 2>&1 &
EMU_PID=$!

# No `adb wait-for-device`: it would wait forever on an emulator that has died. Polling the boot flag does not, and the
# liveness check below turns a refused (unaccelerated) start into a failure with the emulator's own message.
tries=0
until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do
  tries=$((tries + 1))
  if ! kill -0 "$EMU_PID" 2>/dev/null; then
    echo "ui-rn-emulator: the emulator exited before it booted:" >&2
    tail -n 5 "$OUT/emulator.log" >&2
    EMU_PID=""
    exit 1
  fi
  if [ "$tries" -gt 150 ]; then
    echo "ui-rn-emulator: the emulator did not boot within 300 seconds" >&2
    exit 1
  fi
  sleep 2
done
# A boot flag read from an emulator that died in the meantime proves nothing.
if ! kill -0 "$EMU_PID" 2>/dev/null; then
  echo "ui-rn-emulator: the emulator exited before it booted:" >&2
  tail -n 5 "$OUT/emulator.log" >&2
  EMU_PID=""
  exit 1
fi

# One point is one pixel at 160 dpi, so the capture size is the viewport of the config on every emulator.
viewport="$(node "$TOOL" viewport)"
adb shell wm size "$viewport"
adb shell wm density 160

if [ -n "${UI_RN_APP_BUILD:-}" ]; then
  eval "$UI_RN_APP_BUILD"
fi
adb install -r "$APK"

rc=0
node "$TOOL" run --out "$OUT" || rc=$?
exit "$rc"
