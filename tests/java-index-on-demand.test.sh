#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the on-demand rows of stack/java/index.md. Facts covered:
#   VEN-JIDX-1 - agent-layer.md is on-demand for devops and architect with the publish trigger; agent-layers.md stays always
#   VEN-JIDX-2 - each ci/*.yml file has one devops row, on-demand before changing .gitlab-ci.yml or its own job
#   VEN-JIDX-3 - each ci/*.yml row names the file's job and a non-empty one-line purpose
#
# Lives at the repository ROOT; needs sh, grep and tr only; reads the WORKING-TREE file; no network.
# Usage: sh tests/java-index-on-demand.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
IDX="$SCRIPT_DIR/../stack/java/index.md"
[ -f "$IDX" ] || { echo "ERROR: $IDX not found" >&2; exit 1; }

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]"
}

# rows ROLE FILE: the index rows of one role for one file (CR stripped)
rows() { tr -d '\r' < "$IDX" | grep -F -- "| $1 | $2 |" || true; }

# one_row NAME ROLE FILE: sets ROW to the single matching row, else records a failure
one_row() {
  r="$(rows "$2" "$3")"
  n="$(printf '%s\n' "$r" | grep -c . || true)"
  [ "$n" = "1" ] || { fail "$1 expected 1 $2 row for $3, found $n"; return 1; }
  ROW="$r"
}

TRIGGER="on-demand: the Task concerns publishing this project's own agent layer, or changes its build or publish job"
for role in devops architect; do
  if one_row VEN-JIDX-1 "$role" agent-layer.md; then
    [ "$ROW" = "| $role | agent-layer.md | $TRIGGER |" ] || fail "VEN-JIDX-1 the $role row for agent-layer.md lacks the exact publish trigger"
  fi
done
for role in coder devops; do
  if one_row VEN-JIDX-1 "$role" agent-layers.md; then
    [ "$ROW" = "| $role | agent-layers.md | always |" ] || fail "VEN-JIDX-1 the $role row for agent-layers.md is not always"
  fi
done

# file:job pairs (VEN-JIDX-3)
for pair in java-verify.yml:java-verify qodana.yml:java-qodana verified-tree-probe.yml:java-verified-tree-probe agent-layers-sync.yml:java-agent-layers-check dependency-check.yml:java-dependency-check; do
  f="ci/${pair%%:*}"; job="${pair##*:}"
  one_row VEN-JIDX-2 devops "$f" || continue
  pre="| devops | $f | on-demand: before changing .gitlab-ci.yml or the $job job"
  case "$ROW" in
    "$pre"*) ;;
    *) fail "VEN-JIDX-2 the devops row for $f is not on-demand 'before changing .gitlab-ci.yml or the $job job'"; continue ;;
  esac
  # VEN-JIDX-3: after the job name comes a purpose in parentheses, non-empty
  rest="${ROW#"$pre"}"
  case "$rest" in
    " ("?*") |") ;;
    *) fail "VEN-JIDX-3 the row for $f names no one-line purpose after the $job job" ;;
  esac
  [ -f "$SCRIPT_DIR/../stack/java/$f" ] || fail "VEN-JIDX-2 stack/java/$f does not exist"
done

# no other ci/ row may be left behind unrouted
n_ci="$(tr -d '\r' < "$IDX" | grep -c '^| [a-z-]* | ci/' || true)"
[ "$n_ci" = "5" ] || fail "VEN-JIDX-2 expected 5 ci/ rows, found $n_ci"
if tr -d '\r' < "$IDX" | grep '^| [a-z-]* | ci/' | grep -qv '^| devops | ci/.* | on-demand: before changing'; then
  fail "VEN-JIDX-2 a ci/ row is not a devops on-demand row"
fi

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT failure(s):$FAILURES" >&2
  exit 1
fi
echo "OK: java-index-on-demand - agent-layer.md and the five ci/*.yml rows are on-demand with their triggers, jobs and purposes; agent-layers.md stays always"
