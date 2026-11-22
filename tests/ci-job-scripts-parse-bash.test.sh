#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for fact TOOL-LCI-5 (Task #1119): every job script (`before_script`, `script`, `after_script`) of every CI
# YAML this repository owns or ships parses under bash (`bash -n`). The GitLab runner runs a job's script with bash
# whenever the job's image has it, and the images of this project do; a line valid for busybox `sh` but not for bash
# (an apostrophe in the word of a double-quoted `${VAR:?word}`) fails the job before any command runs, and a job that
# runs on no MR pipeline (a release-only job) is never parsed by one. This test is that parse, run on every MR.
#
# Files read (by glob, never a name list): `.gitlab-ci.yml`, `.gitlab/*.yml`, `<layer>/ci/*.yml` of core, tooling
# and every stack/<name>, and the managed-block job template that bootstrap.sh writes with `echo` lines (the static
# lines are un-escaped and read as YAML). Each job's entries of one key are joined with LF, as the runner joins them,
# and the joined text is checked with `bash -n`. Hidden templates (`.foo:`) and `default:` count too.
# The reader is tests/lib/mini-yaml.cjs; the cases are in tests/lib/ci-job-scripts-parse-bash-cases.cjs.
#
# Lives at the repository ROOT; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh, node and bash on PATH (the core group image has all three); no network, no git.
#
# Usage: sh tests/ci-job-scripts-parse-bash.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v bash >/dev/null 2>&1 || { echo "ERROR: bash not found on PATH (TOOL-LCI-5 needs it for bash -n)" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ci-job-scripts-parse-bash-cases.cjs"
