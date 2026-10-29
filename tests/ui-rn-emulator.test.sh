#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the emulator leg of stack/ui-react-native (agent-core Task #932; facts UI-RN-21, UI-RN-29..34, UI-RN-41,
# UI-RN-42). Neither KVM nor an emulator is needed:
#   * the job body (tooling/ui-rn-emulator-job.sh) is RUN with stand-ins for sdkmanager, avdmanager, emulator, adb,
#     maestro, curl, unzip and node on PATH: a missing /dev/kvm ends green with the one line of the facts before anything
#     is downloaded or started, a present but unusable device has its own line, a usable one starts the emulator with
#     acceleration required and never without, and the emulator is stopped on a clean run, a failing leg, a failed step,
#     a refused start and a termination;
#   * the leg (tooling/ui-rn-emulator.cjs) is driven with a stand-in for adb and maestro: the Maestro flows, a capture of
#     every state and of every component's state story compared with the emulator baselines within the tolerance (a
#     size difference is a difference at any tolerance), react-native-web baselines never read, nothing written into
#     the baselines directory, and the findings (MISSING-BASELINE, STALE-BASELINE, MISMATCH, MISSING-STORY, NO-ROOT,
#     FLOW-FAILED) in byte order or the OK line.
# The cases live in tests/lib/ui-rn-emulator-cases.cjs. The real emulator was not run: this instance's runner has no
# /dev/kvm.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network. The cases that start stand-in processes with
# signals run on POSIX systems only.
#
# Usage: sh tests/ui-rn-emulator.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-emulator-job.sh" ] || { echo "ERROR: ui-rn-emulator-job.sh not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-emulator-cases.cjs"
