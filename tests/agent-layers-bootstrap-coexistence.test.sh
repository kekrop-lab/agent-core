#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Table-driven oracle for agent-core Task #652's item 4: proves, against the
# REAL bootstrap.sh (never a reimplementation of its own vendoring/prune
# logic), that a consumer's `# agent-layers:` line and the
# .claude/stack/<artifactId>/ trees stack/java's own agent-layers-sync.sh
# populates BOTH survive a re-vendor untouched, and that
# stack/java/ci/agent-layers-sync.yml itself passes bootstrap.sh's own
# CI-fragment preflight (job namespacing, no duplicate top-level keys) the
# moment the `stack/java` layer is selected — never assumed from reading the
# fragment by eye.
#
# Drives a REAL `bash bootstrap.sh --layers core,tooling,stack/java --tag
# HEAD` against a scratch target, twice, exactly the way a consumer's own
# `chore/agent-core-vX.Y.Z` re-sync branch would. `--tag HEAD` (not a real
# `vX.Y.Z` tag) is the same "vendor from the local working tree" shape
# `revendor-rehearsal` (.gitlab-ci.yml) already uses for the identical
# reason: this file needs to exercise whatever THIS commit's own
# bootstrap.sh/stack/java content actually is, not a previously-tagged
# snapshot that predates the change under test.
#
# Deliberately at the repository ROOT, outside every vendored layer, per
# this directory's own table-driven convention; nothing here grows
# .claude/instructions.yml's own drift manifest.
#
# Needs git and bash on PATH; no mvn/jar/network (unlike
# tests/agent-layers-sync.test.sh) — this file never resolves or downloads
# an actual Maven artifact, it only proves bootstrap.sh's own file-list
# handling around a directory shaped like one agent-layers-sync.sh would
# have already populated.
#
# Usage: bash tests/agent-layers-bootstrap-coexistence.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-STK-5 (a re-vendor keeps the manifest line and a foreign agent-layer directory)
#   TOOL-VEND-5 (the prune candidate set is the old manifest, nothing the consumer owns)
#   TOOL-CIFRAG-2 (the java fragment job is namespaced)
#   TOOL-CIFRAG-3 (no duplicate top-level key; the real preflight accepts the fragment)
#   VEN-BOOT-14 (the fragment preflight)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

assert_eq() {
  if [ "$3" = "$2" ]; then return 0; fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]:
  expected [$2]
  got      [$3]"
}

assert_contains() {
  case "$2" in
    *"$3"*) return 0 ;;
  esac
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: expected output to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    | /')"
}

TARGET="$WORK_DIR/target"
mkdir -p "$TARGET"
( cd "$TARGET" && git -c init.defaultBranch=main init -q )

# ---------------------------------------------------------------------------
# Run 1: first vendor, selecting stack/java. Proves the CI-fragment
# preflight accepts ci/agent-layers-sync.yml (job namespaced java-, no
# collision) -- a run that fails that preflight exits non-zero and writes
# nothing at all, so a plain successful run IS the proof.
# ---------------------------------------------------------------------------
RUN1_RC=0
RUN1_OUT="$(bash "$BOOTSTRAP_SH" --target "$TARGET" --layers core,tooling,stack/java --tag HEAD --source "$REPO_ROOT" 2>&1)" || RUN1_RC=$?
assert_eq "run1: bootstrap.sh exit code (stack/java layer, including the new CI fragment)" "0" "$RUN1_RC"
if [ "$RUN1_RC" != 0 ]; then
  printf '%s\n' "$RUN1_OUT" | sed 's/^/    | /' >&2
fi

assert_eq "run1: java-agent-layers-check job spliced into .gitlab-ci.yml" "yes" "$(grep -q '^java-agent-layers-check:' "$TARGET/.gitlab-ci.yml" 2>/dev/null && echo yes || echo no)"
assert_eq "run1: stack/java's own tooling script vendored" "yes" "$([ -f "$TARGET/.claude/stack/java/tooling/agent-layers-sync.sh" ] && echo yes || echo no)"
assert_eq "run1: no '# agent-layers:' line yet (never declared)" "" "$(awk '/^#[[:space:]]*agent-layers:/{print;exit}' "$TARGET/.claude/instructions.yml" 2>/dev/null || true)"

# ---------------------------------------------------------------------------
# Simulate a consumer opting in: hand-edit the manifest's own
# '# agent-layers:' line (exactly the way agent-layers.md §1 describes),
# and simulate agent-layers-sync.sh having already populated a FOREIGN
# .claude/stack/somelib/ tree for it -- committed to git, per that script's
# own contract, never left untracked.
# ---------------------------------------------------------------------------
awk '{
  print
  if ($0 ~ /^# layers:/) print "# agent-layers: com.example:somelib"
}' "$TARGET/.claude/instructions.yml" > "$TARGET/.claude/instructions.yml.new"
mv "$TARGET/.claude/instructions.yml.new" "$TARGET/.claude/instructions.yml"

mkdir -p "$TARGET/.claude/stack/somelib"
printf '# somelib agent-layer index (simulated agent-layers-sync.sh output)\n' > "$TARGET/.claude/stack/somelib/index.md"
( cd "$TARGET" && git add -A && git -c user.name=fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false commit -q -m "simulate an opted-in # agent-layers: line plus a synced foreign tree" )

# ---------------------------------------------------------------------------
# Run 2: re-vendor at the SAME tag/layers, the ordinary re-sync shape.
# Proves BOTH halves of item 4 at once: the '# agent-layers:' line survives
# untouched, and the foreign stack/somelib/ tree is neither pruned nor
# rewritten.
# ---------------------------------------------------------------------------
RUN2_RC=0
RUN2_OUT="$(bash "$BOOTSTRAP_SH" --target "$TARGET" --layers core,tooling,stack/java --tag HEAD --source "$REPO_ROOT" 2>&1)" || RUN2_RC=$?
assert_eq "run2: bootstrap.sh exit code (re-vendor after opting in)" "0" "$RUN2_RC"
if [ "$RUN2_RC" != 0 ]; then
  printf '%s\n' "$RUN2_OUT" | sed 's/^/    | /' >&2
fi

assert_eq "run2: '# agent-layers:' line preserved verbatim" "com.example:somelib" "$(awk '/^#[[:space:]]*agent-layers:/{sub(/^#[[:space:]]*agent-layers:[[:space:]]*/,"");print;exit}' "$TARGET/.claude/instructions.yml")"
assert_eq "run2: foreign .claude/stack/somelib/index.md survives untouched" "# somelib agent-layer index (simulated agent-layers-sync.sh output)" "$(cat "$TARGET/.claude/stack/somelib/index.md" 2>/dev/null || echo MISSING)"
assert_eq "run2: no 'stale' removal message naming stack/somelib" "no" "$(text_has "$RUN2_OUT" 'stack/somelib' && echo yes || echo no)"
assert_eq "run2: stack/java's own genuinely vendored layer is untouched too" "yes" "$([ -f "$TARGET/.claude/stack/java/tooling/agent-layers-sync.sh" ] && echo yes || echo no)"

# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: bootstrap.sh coexists with stack/java's agent-layers feature (agent-core Task #652) -- ci/agent-layers-sync.yml passes the real CI-fragment preflight, a consumer's own '# agent-layers:' line survives a re-vendor verbatim, and a foreign .claude/stack/<artifactId>/ tree it names is neither pruned nor rewritten across that same re-vendor"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
