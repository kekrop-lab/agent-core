#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Table-driven oracle for agent-core Task #622 (Issue #619's Proposal 2):
# proves the vendored OUTPUT bootstrap.sh actually writes still parses as
# whatever structured format it claims to be — the second, complementary
# half of #622's own guard pair. tests/bootstrap-header-for-extension-
# coverage.test.sh proves header_for() has an explicit case for every
# vendored extension; this file proves the CONSEQUENCE of that case being
# right actually holds, by running the REAL bootstrap.sh end to end (never
# an extracted snippet, unlike most of this suite's siblings — the point
# here is the full pipeline's own output, not one function in isolation)
# and parsing every `.json` file it wrote.
#
# THE RUN. --source points at THIS repository's own current checkout and
# --tag HEAD (a form bootstrap.sh's own SIGPIPE-fix comment near its tag
# preflight already anticipates by name) — so the run vendors the CURRENT,
# working-tree state of core/stack/tooling, not a historical tag, into a
# throwaway `mktemp -d` target. No git repo is initialized at the target:
# TARGET never needs to be a git checkout for bootstrap.sh to run (only
# SOURCE does) — see its own `TARGET_IS_GIT` probe, which every write path
# this run exercises tolerates being unset.
#
# THE CHECK. Every `*.json` file found anywhere under the target after the
# run is parsed with `node -e 'JSON.parse(...)'` — no new dependency, the
# same mechanism tests/bootstrap-mcp-gitlab-config-seed.test.sh's own
# template-fixture assertion already uses. A run that finds ZERO `.json`
# files is a FAILURE, not a silent pass — the exact class of hole Issue
# #619 is about: a check that can pass by looking at nothing proves
# nothing. Structured so a second format could be added later (the Task's
# own explicit ask) without a rewrite: PARSER_FOR() below dispatches by
# extension, and an extension with no parser registered is SKIPPED
# EXPLICITLY, with its own count printed, never silently ignored — `.yml`
# is named as the deliberately-not-yet-wired case (no YAML parser exists in
# this repository's toolchain; wiring one is explicitly out of this Task's
# scope), so a later Task can add a `yml` arm to PARSER_FOR() without
# touching anything else in this file.
#
# WHY THIS GOES RED AGAINST THE PRE-#621 bootstrap.sh, VERIFIED DIRECTLY
# (not merely argued): run this exact file with BOOTSTRAP_SH pointed at
# `git show 463fa47d:bootstrap.sh` (the commit immediately before #621's
# fix) — every `.json` file the run writes comes out prefixed with the
# guessed `<!-- VENDORED ... -->` HTML-comment header (the pre-#621 default
# arm's own behaviour, #619's own bug), and `JSON.parse` fails on every one
# of them, so this file's own FAIL_COUNT goes non-zero and it exits
# non-zero. Against today's fixed bootstrap.sh (post-#621) it is green: see
# this Task's own closing report for the transcript of both runs.
#
# Usage: bash tests/bootstrap-vendored-json-parses.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# or missing case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   TOOL-VEND-2 (every vendored .json file parses)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-vendored-json-parses-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

# === Run the REAL bootstrap.sh end to end into a scratch target ===========
TARGET="$WORK_DIR/target"
mkdir -p "$TARGET"

BOOT_OUT="$WORK_DIR/bootstrap-run.out"
BOOT_RC=0
bash "$BOOTSTRAP_SH" \
  --target "$TARGET" \
  --tag HEAD \
  --source "$REPO_ROOT" \
  --layers core,tooling \
  --source-url "file://$REPO_ROOT" \
  > "$BOOT_OUT" 2>&1 || BOOT_RC=$?

if [ "$BOOT_RC" -ne 0 ]; then
  echo "ERROR: bootstrap.sh itself exited non-zero ($BOOT_RC) — cannot check output that was never written" >&2
  cat "$BOOT_OUT" >&2
  exit 1
fi

# === PARSER_FOR() — extensible dispatch table, one arm per known format.
# `json` is wired today (its arm names the parser to run); `yml`/`yaml` are
# named explicitly as NOT wired (no YAML parser exists in this repository's
# own toolchain, POSIX sh/bash + Node core modules only, no third-party
# dependency per coder/project_patterns.md — and wiring one is explicitly
# out of this Task's own "Out of scope" section) rather than silently
# unhandled. A future format gets its own `printf 'node-json'`-shaped arm
# here — nothing else in this file changes. Prints the parser's name, or
# nothing for a known-but-unwired (or genuinely unknown) extension. ========
parser_for() {
  case "$1" in
    json) printf 'node-json' ;;
    yml|yaml) printf '' ;;
    *) printf '' ;;
  esac
}

# find_by_ext <ext> — every file under $TARGET with that extension,
# newline-separated, empty string if none. Captured into a variable first,
# never piped straight into something that could exit early under
# `set -o pipefail` (the exact SIGPIPE trap bootstrap.sh's own layer
# preflight documents for `git ls-tree | grep -q`).
find_by_ext() {
  find "$TARGET" -type f -name "*.$1" 2>/dev/null
}

count_lines() {
  # Empty input -> 0, never `grep -c .`'s own "1" for a lone blank line.
  local text="$1"
  [ -n "$text" ] || { printf '0'; return; }
  printf '%s\n' "$text" | grep -c .
}

run_node_json_parser() {
  local f="$1"
  node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$f" 2>"$WORK_DIR/parse-err.txt"
}

JSON_COUNT=0

# Every extension this check knows about, wired or not — walked once so
# adding a future extension to KNOWN_EXTS + parser_for() is the whole change.
KNOWN_EXTS="json yml yaml"
for ext in $KNOWN_EXTS; do
  PARSER="$(parser_for "$ext")"
  FILES="$(find_by_ext "$ext")"
  COUNT="$(count_lines "$FILES")"

  if [ "$COUNT" -eq 0 ]; then
    continue
  fi

  if [ -z "$PARSER" ]; then
    echo "SKIPPED: $COUNT .$ext file(s) found under the scratch target — no parser wired for this format yet (deliberately out of this Task's scope; see parser_for() above)"
    continue
  fi

  case "$ext" in
    json) JSON_COUNT="$COUNT" ;;
  esac

  while IFS= read -r f; do
    [ -n "$f" ] || continue
    case "$PARSER" in
      node-json)
        if ! run_node_json_parser "$f"; then
          ERR_TEXT="$(cat "$WORK_DIR/parse-err.txt" 2>/dev/null || true)"
          fail "vendored .$ext parses" "$f is not valid $ext: $ERR_TEXT"
        fi
        ;;
      *)
        fail "parser_for() dispatch" "unrecognized parser name '$PARSER' for extension .$ext — parser_for()/the dispatch below have desynced"
        ;;
    esac
  done <<EOF_FILES
$FILES
EOF_FILES
  echo "checked $COUNT .$ext file(s) under the scratch target"
done

# The Task's own explicit demand: a run that finds ZERO .json files to check
# is a FAILURE, not a silent pass — the same hole Issue #619 is about. Kept
# as an assertion of its own, after the loop, so it fires even if a future
# edit to KNOWN_EXTS/parser_for() ever reordered or restructured the walk
# above.
if [ "$JSON_COUNT" -eq 0 ]; then
  fail "the check actually saw .json files to parse" \
    "found ZERO .json files under $TARGET after a real bootstrap.sh run — a check that can pass by looking at nothing proves nothing"
fi

# Task #694: the parked-tasks SessionStart hook is wired on exactly the
# `startup|clear` matcher in its OWN group (after /clear the parked list is
# gone from context, and an answer may have arrived since startup; `compact`
# fires mid-task and must stay out).
WIRED_MATCHER="$(node -e '
const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const g = ((s.hooks || {}).SessionStart || []).filter((x) => (x.hooks || []).some((h) => String(h.command).includes("parked-tasks.cjs")));
process.stdout.write(g.length === 1 && g[0].hooks.length === 1 ? String(g[0].matcher) : "NOT-ONE-OWN-GROUP:" + g.length);
' "$TARGET/.claude/settings.json" 2>&1 || true)"
if [ "$WIRED_MATCHER" != "startup|clear" ]; then
  fail "parked-tasks.cjs is wired on SessionStart startup|clear in its own group" "found: $WIRED_MATCHER"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: a real end-to-end bootstrap.sh run (--tag HEAD against this repository's own current checkout) vendors output whose .json files all parse — never zero, a run that finds none is itself a failure — and a .yml/.yaml file found under the same target is reported SKIPPED explicitly rather than silently ignored, since no parser is wired for that format yet"
