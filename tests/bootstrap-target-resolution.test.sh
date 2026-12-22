#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Fact checked here (docs/tooling/hooks-runtime.md): the arming half of TOOL-HOOKRT-8 -- gitlab-fence.cjs and
# gitlab-secrets-file-fence.cjs are wired only when the target's committed .mcp.json names a determinable
# GitLab host (the ARMED / NOT wired cases below), and a previously wired entry is removed otherwise.
# The unconditional list of the other shipped hooks is tests/bootstrap-vendoring-ci-fragments.test.sh.
# ---------------------------------------------------------------------------
# Table-driven oracle for two things Task #275 fixed in bootstrap.sh:
#
#   1. --target is canonicalized to an absolute path immediately after
#      argument parsing (`TARGET="$(cd "$TARGET" && pwd)"`), instead of
#      staying whatever string the caller passed. Before the fix, a relative
#      --target (the exact form README shows, `--target .`) worked
#      everywhere in the script EXCEPT wire_settings_json()'s embedded Node
#      script, which passes $TARGET into a SEPARATE process (a mktemp file)
#      whose own require() resolves a relative specifier against ITS OWN
#      directory, never against $TARGET — so require() threw, and the
#      gitlab-fence arming check reported "NOT wired" unconditionally, even
#      for a consumer with a correctly committed, single-host .mcp.json.
#
#   2. mcpJsonCommitted() (inside that same embedded Node script) reports
#      "the check could not run at all" as a DISTINCT, differently-worded
#      outcome from "the check ran and genuinely found no determinable
#      host" — before the fix both collapsed to the identical NOT-wired
#      line, which is exactly why the #1 defect went unnoticed: a
#      security-relevant check that failed to run borrowed the wording of an
#      ordinary negative result.
#
#   3. (Rework r1, MR !305) Wording alone was not enough: the "check could
#      not run" outcome must also be visible in the PROCESS EXIT STATUS, not
#      only in one stdout line among dozens — otherwise a consumer running
#      bootstrap.sh from CI or a script (the point of the sync button) never
#      sees the loud message at all. Part B below now asserts the exit status
#      of every arming-check outcome, not only its wording: non-zero for both
#      "check could not run" cases, and — just as load-bearing — a pinned
#      zero for both genuine-negative cases (NOT wired, DISARMED), so that
#      outcome can never regress into failing an ordinary unadopted
#      consumer's pipeline without this oracle catching it.
#
# Neither piece has a home test suite yet — bootstrap.sh is the installer a
# CONSUMER runs, not a vendored file, so the drift guard
# (tests/*, .claude/tooling/instructions-drift.sh) has nothing to say about
# it, and no existing tests/*.test.sh file targets it. This file is placed
# here, at the repository root tests/ directory, alongside every other
# table-driven oracle in this repository (sync-instructions-layers,
# merge-gate-legs, closing-keyword-guard, ...) — the established home for a
# script's own behavioural proof here, even though this is the first one to
# target bootstrap.sh itself.
#
# Both parts extract the REAL text out of the REAL bootstrap.sh — Part A a
# shell snippet by anchor-line range, Part B the embedded Node script by
# heredoc-boundary range — rather than pasting a hand-copied lookalike, same
# technique already established by sync-instructions-layers.test.sh and
# merge-gate-legs.test.sh: a change to the real fix (the canonicalization
# line moves, the arming-check function is reshaped) is picked up here
# automatically on the next run instead of this oracle quietly testing a
# stale copy of itself.
#
# BOOTSTRAP_SH may be set to point at an alternate copy of bootstrap.sh —
# used only for the mutation-proof rehearsal recorded in Task #275's own
# closing report; CI never sets it, so it always defaults to the real,
# current bootstrap.sh.
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-ROW-8, VEN-ROW-10, VEN-ROW-11 (Part E: the retired subagentStatusLine key and a mod switched off)
#   VEN-WIRE-9 (a settings.json that is not valid JSON, or not a JSON object, is refused and never overwritten; a non-canonical hook path is left untouched, Part D)
#
# Usage: bash tests/bootstrap-target-resolution.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (what was fed, what was expected, what the extracted code actually
# produced) and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REG-10 — the arming check reads the committed .mcp.json
#   MCP-REG-11 — the committed settings.json gets the explicit enabledMcpjsonServers list
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"
GITLAB_HOST_DISCOVERY_SRC="$REPO_ROOT/tooling/hooks/gitlab-host-discovery.cjs"
# Task #301 — the embedded merge_js script now ALSO requires the real
# tooling/mcp-gitlab/policy.cjs (for its ROLES export, the MCP-approval
# name list), which itself requires tooling/check-status-transitions.cjs
# (a real, existing sibling dependency, not a test-only stub) — both copied
# into a fixture the SAME way gitlab-host-discovery.cjs already is above,
# for the identical reason: a change to either real file is picked up here
# automatically, never a hand-copied lookalike that could quietly drift.
MCP_GITLAB_POLICY_SRC="$REPO_ROOT/tooling/mcp-gitlab/policy.cjs"
CHECK_STATUS_TRANSITIONS_SRC="$REPO_ROOT/tooling/check-status-transitions.cjs"
# Task #303 rework round 2 — the merge_js heredoc now ALSO requires the real
# tooling/deep-equal.cjs UNCONDITIONALLY (no ran/armed gate: `tooling` is
# always the effective layer set for a real bootstrap.sh run, so this file
# is always present in a real target by the time either merge step runs —
# see merge_js's own header comment for the "why unconditional" rationale).
# Copied into every fixture below the SAME way gitlab-host-discovery.cjs and
# policy.cjs already are, for the identical reason: a real bootstrap run
# vendors this file into EVERY target regardless of which arming-check case
# is under test, so a fixture that omits it is not a faithful stand-in for
# a real target — it is the synthetic gap that produced the raw
# MODULE_NOT_FOUND this round exists to close.
DEEP_EQUAL_SRC="$REPO_ROOT/tooling/deep-equal.cjs"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -f "$GITLAB_HOST_DISCOVERY_SRC" ] || { echo "ERROR: gitlab-host-discovery.cjs not found at $GITLAB_HOST_DISCOVERY_SRC" >&2; exit 1; }
RELEASE_PLAN_STEPS_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs"
[ -f "$RELEASE_PLAN_STEPS_SRC" ] || { echo "ERROR: release-plan-steps.cjs not found at $RELEASE_PLAN_STEPS_SRC" >&2; exit 1; }
FACTS_FIELD_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/facts-field.cjs"
[ -f "$FACTS_FIELD_SRC" ] || { echo "ERROR: facts-field.cjs not found at $FACTS_FIELD_SRC" >&2; exit 1; }
UI_ELEMENTS_FIELD_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/ui-elements-field.cjs"
[ -f "$UI_ELEMENTS_FIELD_SRC" ] || { echo "ERROR: ui-elements-field.cjs not found at $UI_ELEMENTS_FIELD_SRC" >&2; exit 1; }
REQUIREMENTS_FIELD_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/requirements-field.cjs"
[ -f "$REQUIREMENTS_FIELD_SRC" ] || { echo "ERROR: requirements-field.cjs not found at $REQUIREMENTS_FIELD_SRC" >&2; exit 1; }
TOKEN_TYPES_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/token-types.cjs"
[ -f "$TOKEN_TYPES_SRC" ] || { echo "ERROR: token-types.cjs not found at $TOKEN_TYPES_SRC" >&2; exit 1; }
[ -f "$MCP_GITLAB_POLICY_SRC" ] || { echo "ERROR: policy.cjs not found at $MCP_GITLAB_POLICY_SRC" >&2; exit 1; }
[ -f "$CHECK_STATUS_TRANSITIONS_SRC" ] || { echo "ERROR: check-status-transitions.cjs not found at $CHECK_STATUS_TRANSITIONS_SRC" >&2; exit 1; }
[ -f "$DEEP_EQUAL_SRC" ] || { echo "ERROR: deep-equal.cjs not found at $DEEP_EQUAL_SRC" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-target-resolution-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

# === Part A — --target is canonicalized to an absolute path ================
#
# Extract the shell snippet from bootstrap.sh, by anchor line, that
# validates --target/--tag and then canonicalizes TARGET. Anchored on two
# literal, load-bearing lines rather than a line-number range, so an
# unrelated edit above this block does not silently desync the extraction.
START_MARK='[ -n "$TARGET" ] || { echo "ERROR: --target is required" >&2; exit 1; }'
END_MARK='TARGET="$(cd "$TARGET" && pwd)"'
# `|| true` on each: under `set -o pipefail`, grep finding NO match (exit 1)
# would otherwise fail the whole pipeline and, being a plain assignment,
# silently kill this script via `set -e` before the explicit, informative
# check just below ever runs — this file wants THAT check's clear message,
# not an unexplained early exit, when bootstrap.sh has genuinely been
# reshaped (verified: this is exactly what a first draft of this file did).
START_LINE="$(grep -n -F -x "$START_MARK" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
END_LINE="$(grep -n -F -x "$END_MARK" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$START_LINE" ] && [ -n "$END_LINE" ] || {
  echo "ERROR: could not locate the TARGET-canonicalization snippet in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
TARGET_SNIPPET_FILE="$WORK_DIR/target-snippet.sh"
sed -n "${START_LINE},${END_LINE}p" "$BOOTSTRAP_SH" > "$TARGET_SNIPPET_FILE"

# resolve_target <target-arg> <run-cwd>
# Runs the extracted snippet in a subshell cd'd to <run-cwd>, with TARGET set
# to <target-arg> and TAG set to a dummy non-empty value (the snippet's own
# --tag check needs something there; its value plays no role in what this
# file tests). Prints the resulting $TARGET. Every case fed to this function
# passes a real, existing directory, so the snippet's own `[ -d "$TARGET" ]`
# guard never fires here — this function does not need to handle that exit
# path.
resolve_target() {
  local target_arg="$1" run_cwd="$2"
  (
    cd "$run_cwd"
    TARGET="$target_arg"
    TAG="v0.0.0-test"
    # shellcheck disable=SC1090
    . "$TARGET_SNIPPET_FILE"
    printf '%s' "$TARGET"
  )
}

assert_resolved() {
  local label="$1" target_arg="$2" run_cwd="$3" expected_abs="$4" got
  got="$(resolve_target "$target_arg" "$run_cwd")"
  if [ "$got" = "$expected_abs" ]; then
    return 0
  fi
  fail "$label" "TARGET=\"$target_arg\" from cwd \"$run_cwd\": expected \"$expected_abs\", got \"$got\""
}

TARGET_FIXTURE="$WORK_DIR/target-fixture"
mkdir -p "$TARGET_FIXTURE"
FIXTURE_ABS="$(cd "$TARGET_FIXTURE" && pwd)"
mkdir -p "$WORK_DIR/elsewhere"

# Shape 1: relative --target . — the exact form README shows, and the exact
# reproduction the Reviewer of #274 ran.
assert_resolved "relative --target ." "." "$TARGET_FIXTURE" "$FIXTURE_ABS"

# Shape 2: relative --target ../something, run from a sibling directory.
assert_resolved "relative --target ../$(basename "$TARGET_FIXTURE")" \
  "../$(basename "$TARGET_FIXTURE")" "$WORK_DIR/elsewhere" "$FIXTURE_ABS"

# Shape 3: absolute --target — must be an identity transform (already the
# expected value, nothing left for the fix to change).
assert_resolved "absolute --target" "$FIXTURE_ABS" "$WORK_DIR" "$FIXTURE_ABS"

# === Part B — the two arming-check outcomes stay distinct ==================
#
# Extract the embedded Node script wire_settings_json() writes to a mktemp
# file and runs (the merge_js heredoc), by heredoc-boundary range.
HEREDOC_START_LINE="$(grep -n -F "cat > \"\$merge_js\" <<'NODE_EOF'" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
HEREDOC_END_LINE="$(grep -n -x 'NODE_EOF' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$HEREDOC_START_LINE" ] && [ -n "$HEREDOC_END_LINE" ] || {
  echo "ERROR: could not locate the merge_js NODE_EOF heredoc in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
MERGE_JS_FILE="$WORK_DIR/merge.cjs"
sed -n "$((HEREDOC_START_LINE + 1)),$((HEREDOC_END_LINE - 1))p" "$BOOTSTRAP_SH" > "$MERGE_JS_FILE"
node --check "$MERGE_JS_FILE" || {
  echo "ERROR: the extracted merge_js script is not valid JavaScript — has the heredoc been reshaped?" >&2
  exit 1
}

VALID_MCP='{"mcpServers":{"gitlab":{"command":"node","args":[],"env":{"MCP_GITLAB_HOST":"http://localhost:8929"}}}}'

# make_git_target <name> <mcp-json-content-or-empty> <copy-discovery-file: yes|no> [<copy-policy: yes|no>]
# Builds a scratch git repository (one commit, at HEAD) under $WORK_DIR,
# optionally carrying a committed .mcp.json, the real
# gitlab-host-discovery.cjs at .claude/tooling/hooks/, and (Task #301) the
# real policy.cjs (plus its own real check-status-transitions.cjs
# dependency) at .claude/tooling/mcp-gitlab/ and .claude/tooling/ resp. —
# the SAME files the real wire_settings_json() vendors into a target before
# ever calling mcpJsonCommitted() / loading MCP_APPROVAL_ROLES (Step 2 of
# the real bootstrap.sh run). <copy-policy> defaults to "yes" when omitted,
# so every PRE-EXISTING call site below (none of which is testing the new
# policy-load failure) keeps carrying it without having to be touched.
# deep-equal.cjs (Task #303 rework round 2) is copied UNCONDITIONALLY, never
# gated on a parameter the way discovery/policy are: the real require() for
# it in merge_js sits AFTER both of their try/catch blocks with no ran/armed
# gate of its own (`tooling` is always the effective layer set for a real
# run — see merge_js's own header comment), so every case this function
# builds — ARMED, NOT wired, and both ARMING CHECK FAILED cases alike —
# reaches that unconditional require in the real script and needs the file
# present, not only the "happy path" cases.
# Prints the resulting absolute directory path.
make_git_target() {
  local name="$1" mcp_json="$2" copy_discovery="$3" copy_policy="${4:-yes}" dir
  dir="$WORK_DIR/nodecase-$name"
  rm -rf "$dir"
  mkdir -p "$dir/.claude/tooling/hooks" "$dir/.claude/tooling/mcp-gitlab"
  cp "$DEEP_EQUAL_SRC" "$dir/.claude/tooling/deep-equal.cjs"
  if [ "$copy_discovery" = "yes" ]; then
    cp "$GITLAB_HOST_DISCOVERY_SRC" "$dir/.claude/tooling/hooks/gitlab-host-discovery.cjs"
  fi
  if [ "$copy_policy" = "yes" ]; then
    cp "$MCP_GITLAB_POLICY_SRC" "$dir/.claude/tooling/mcp-gitlab/policy.cjs"
    cp "$CHECK_STATUS_TRANSITIONS_SRC" "$dir/.claude/tooling/check-status-transitions.cjs"
    # policy.cjs builds its role set from layer-roles.cjs (the core roles plus the roles of selected layers).
    cp "$REPO_ROOT/tooling/layer-roles.cjs" "$dir/.claude/tooling/layer-roles.cjs"
    # policy.cjs also require()s tools/lib/release-plan-steps.cjs at load; a real bootstrap run vendors it.
    mkdir -p "$dir/.claude/tooling/mcp-gitlab/tools/lib"
    cp "$RELEASE_PLAN_STEPS_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs"
    # Likewise tools/lib/facts-field.cjs (the Facts block format policy.cjs renders and parses).
    cp "$FACTS_FIELD_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/facts-field.cjs"
    # And tools/lib/ui-elements-field.cjs (the UI-elements block format, required by facts-field.cjs).
    cp "$UI_ELEMENTS_FIELD_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/ui-elements-field.cjs"
    # And tools/lib/requirements-field.cjs (the Issue requirement block format, required by policy.cjs the same way).
    cp "$REQUIREMENTS_FIELD_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/requirements-field.cjs"
    # And tools/lib/token-types.cjs (the token type table policy.cjs narrows DevOps by).
    cp "$TOKEN_TYPES_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/token-types.cjs"
  fi
  if [ -n "$mcp_json" ]; then
    printf '%s' "$mcp_json" > "$dir/.mcp.json"
  fi
  (
    cd "$dir"
    git init --quiet
    git -c user.name=t -c user.email=t@example.com add -A
    git -c user.name=t -c user.email=t@example.com commit --quiet -m init
  )
  printf '%s' "$dir"
}

# run_arming_check <settings-json-path> <target-dir-arg> <node-cwd>
# Runs the extracted merge_js against a (possibly not-yet-existing)
# settings.json path, with the given targetDir argument, from the given
# cwd — cwd matters ONLY for the relative-targetDir reproduction case below;
# every other case passes an absolute targetDir, for which cwd is inert.
# Prints just the one gitlab-fence-hooks report line, and leaves the real
# `node` process's own exit status in $LAST_ARMING_EXIT_FILE (Task #275
# rework r1 — before that round, node always exited 0 here regardless of
# outcome, so there was nothing meaningful to capture; the ARMING CHECK
# FAILED branch now sets `process.exitCode = 1`).
#
# The exit status is captured via `out="$(...)" && rc=0 || rc=$?` rather than
# a bare `out="$(...)"` immediately followed by `$?`: this file runs under
# `set -euo pipefail` (line 53), and a bare assignment whose RHS is a command
# substitution DOES trip errexit when that substitution's last command exits
# non-zero (verified empirically — a first draft of this helper died right
# here, silently, on the very first ARMING CHECK FAILED case, with no output
# at all) — a `&&`/`||` pair is a context set -e already exempts, which is
# exactly why every other non-zero-tolerant line in this file already uses
# `|| true` (see the two `grep -n` calls near the top).
#
# The exit code is written to a FILE, not a global variable that the function
# assigns directly: every call site below invokes this function inside
# `$(...)` to capture the printed report line, and `$(...)` is itself a
# subshell — an assignment made inside it never reaches the parent shell's
# variable at all. A first draft used a plain global and every "must exit
# non-zero" assertion silently passed anyway, for the wrong reason: the
# uncaptured global stayed at its initial empty string, and empty happens to
# satisfy a naive `[ "$got" != "0" ]` "nonzero" check just as well as a real
# nonzero value would — caught only because the "must exit 0" assertions
# require an exact "0" match and failed loudly instead. A file survives the
# subshell boundary; a shell variable does not.
LAST_ARMING_EXIT_FILE="$WORK_DIR/last-arming-exit"
# Task #301 — the full raw output is now ALSO saved (LAST_ARMING_OUT_FILE),
# so the MCP-approval report line can be read back by
# last_arming_approval_line() without a second `node` invocation (which
# would double-mutate the same settings.json and desync the DISARM/reuse
# cases' own careful one-call-per-transition sequencing above).
LAST_ARMING_OUT_FILE="$WORK_DIR/last-arming-out"
run_arming_check() {
  local settings_abs="$1" target_arg="$2" node_cwd="$3" out rc
  out="$(
    cd "$node_cwd"
    node "$MERGE_JS_FILE" "$settings_abs" "$target_arg" 2>&1
  )" && rc=0 || rc=$?
  printf '%s' "$rc" > "$LAST_ARMING_EXIT_FILE"
  printf '%s\n' "$out" > "$LAST_ARMING_OUT_FILE"
  printf '%s\n' "$out" | grep -F 'gitlab-fence hooks (gitlab-fence.cjs + gitlab-secrets-file-fence.cjs):' | head -1
}

# last_arming_exit — reads back what the most recent run_arming_check call
# wrote to $LAST_ARMING_EXIT_FILE. Call this immediately after capturing that
# call's report line, before any other run_arming_check call overwrites it.
last_arming_exit() {
  cat "$LAST_ARMING_EXIT_FILE"
}

# last_arming_approval_line — the MCP-approval sibling of run_arming_check's
# own gitlab-fence-line return value, read back from the SAME call's saved
# full output (Task #301). Same "call immediately, before the next
# run_arming_check overwrites it" contract as last_arming_exit().
last_arming_approval_line() {
  grep -F 'MCP server pre-approval (.claude/settings.json enabledMcpjsonServers):' "$LAST_ARMING_OUT_FILE" | head -1
}

# last_settings_top_line — the Task #303 sibling of the two helpers above:
# the ONE line that reports whether settings.json itself was written this
# run ("already up to date (unchanged)" / "created ..." / "updated ..." /
# "hook entries already up to date"), read back from the same saved full
# output. head -1 matters: "hook wiring: .claude/settings.json ..." also
# prefixes any further report about the same file, and this must return the
# FIRST one (the top-level unchanged/created/updated verdict).
last_settings_top_line() {
  grep -F 'hook wiring: .claude/settings.json' "$LAST_ARMING_OUT_FILE" | head -1
}

assert_contains() {
  local label="$1" needle="$2" haystack="$3"
  case "$haystack" in
    *"$needle"*) return 0 ;;
  esac
  fail "$label" "expected output to contain \"$needle\" — got: $haystack"
}

assert_not_contains() {
  local label="$1" needle="$2" haystack="$3"
  case "$haystack" in
    *"$needle"*) fail "$label" "expected output NOT to contain \"$needle\" — got: $haystack" ;;
  esac
}

# assert_exit_code <label> <expected: zero|nonzero> <got>
# <got> must be a real captured integer — never merely "not literally 0" —
# so a broken capture (an empty string, e.g. from the subshell-escape bug
# this file's own history section above describes) fails LOUDLY under EITHER
# expectation instead of vacuously satisfying "nonzero".
assert_exit_code() {
  local label="$1" expected="$2" got="$3"
  case "$got" in
    '' | *[!0-9]*)
      fail "$label" "expected a captured integer exit code, got \"$got\" (empty or non-numeric — the capture itself is broken)"
      return
      ;;
  esac
  case "$expected" in
    zero)
      [ "$got" = "0" ] && return 0
      fail "$label" "expected node to exit 0, got $got"
      ;;
    nonzero)
      [ "$got" != "0" ] && return 0
      fail "$label" "expected node to exit non-zero (the check-could-not-run signal), got 0"
      ;;
    *)
      fail "$label" "assert_exit_code: unknown expectation \"$expected\""
      ;;
  esac
}

# --- Case: ARMED — committed single-host .mcp.json, absolute targetDir ----
TARGET_ARMED="$(make_git_target armed "$VALID_MCP" yes)"
LINE_ARMED="$(run_arming_check "$WORK_DIR/settings-armed.json" "$TARGET_ARMED" "$WORK_DIR")"
assert_contains "armed: committed single-host .mcp.json" "ARMED" "$LINE_ARMED"
assert_exit_code "armed: node exits 0 (the check ran and found a host)" zero "$(last_arming_exit)"
# Task #301 — the sibling MCP-approval report, same call, same fixture (which
# now also carries the real policy.cjs — make_git_target's copy_policy
# defaults to "yes"): ARMED alongside the fence, all 7 canonical role names
# actually written into settings.json, exit still 0 (a genuine ARMED is not
# a failure).
LINE_APPROVAL_ARMED="$(last_arming_approval_line)"
assert_contains "armed: MCP-approval line reports ARMED too" "ARMED" "$LINE_APPROVAL_ARMED"
assert_contains "armed: MCP-approval line names 7 role entries" "7 mcp-gitlab-<role>" "$LINE_APPROVAL_ARMED"
SETTINGS_ARMED_CONTENT="$(cat "$WORK_DIR/settings-armed.json")"
for role in architect coder devops tech-writer reviewer qa runner; do
  assert_contains "armed: settings.json enabledMcpjsonServers carries mcp-gitlab-$role" \
    "\"mcp-gitlab-$role\"" "$SETTINGS_ARMED_CONTENT"
done
assert_exit_code "armed: node still exits 0 with the real policy.cjs present" zero "$(last_arming_exit)"

# --- Case: NOT wired — the check RAN, and genuinely found nothing to arm on
# (no .mcp.json committed at all), absolute targetDir. Must say NOT wired,
# and must NOT be mistaken for the check-could-not-run outcome below. This is
# the ordinary, common case (a consumer who has simply not adopted
# tooling/mcp-gitlab/ yet) and MUST keep exiting 0 — asserted explicitly here
# (Task #275 rework r1) so a later change cannot turn this into a non-zero
# exit and start failing every unadopted consumer's CI without anyone
# noticing the regression in this oracle.
TARGET_NOHOST="$(make_git_target nohost "" yes)"
LINE_NOHOST="$(run_arming_check "$WORK_DIR/settings-nohost.json" "$TARGET_NOHOST" "$WORK_DIR")"
assert_contains "not-wired: ran fine, no committed .mcp.json" "NOT wired" "$LINE_NOHOST"
assert_not_contains "not-wired: must not read as a failed check" "ARMING CHECK FAILED" "$LINE_NOHOST"
assert_exit_code "not-wired: node exits 0 (a genuine negative, not a failed check)" zero "$(last_arming_exit)"
# Task #301 — the MCP-approval sibling stays a genuine negative here too.
LINE_APPROVAL_NOHOST="$(last_arming_approval_line)"
assert_contains "not-wired: MCP-approval line also reports NOT wired" "NOT wired" "$LINE_APPROVAL_NOHOST"
assert_not_contains "not-wired: MCP-approval line must not read as a failed check" \
  "ARMING CHECK FAILED" "$LINE_APPROVAL_NOHOST"

# --- Case: the check itself could NOT run — gitlab-host-discovery.cjs is
# simply not present at .claude/tooling/hooks/ (a broken/partial vendor),
# even though .mcp.json is perfectly valid. Task #275's whole point: this
# must NOT read as "NOT wired" / "not adopted". Since rework r1 this must ALSO
# be visible in the exit status alone, not only in the wording of one stdout
# line among dozens (the reviewer's finding on this same round).
TARGET_NODISCOVERY="$(make_git_target nodiscovery "$VALID_MCP" no)"
LINE_NODISCOVERY="$(run_arming_check "$WORK_DIR/settings-nodiscovery.json" "$TARGET_NODISCOVERY" "$WORK_DIR")"
assert_contains "arming check failed: gitlab-host-discovery.cjs missing" "ARMING CHECK FAILED" "$LINE_NODISCOVERY"
assert_not_contains "arming check failed: must not read as an ordinary negative result" "NOT wired" "$LINE_NODISCOVERY"
assert_exit_code "arming check failed: gitlab-host-discovery.cjs missing must exit non-zero" nonzero "$(last_arming_exit)"
# Task #301 — the MCP-approval check shares mcpJsonResult.ran, so a shared
# host-discovery failure is reported as ITS OWN "the shared check could not
# run" outcome too — never silently left touched, never mistaken for its own
# distinct policy.cjs-load failure (the dedicated case further below).
LINE_APPROVAL_NODISCOVERY="$(last_arming_approval_line)"
assert_contains "arming check failed: MCP-approval line also reports ARMING CHECK FAILED" \
  "ARMING CHECK FAILED" "$LINE_APPROVAL_NODISCOVERY"
assert_contains "arming check failed: MCP-approval line names the shared check, not its own policy.cjs load" \
  "shared host-discovery check" "$LINE_APPROVAL_NODISCOVERY"

# --- Case: the check could not run because targetDir itself is relative —
# the EXACT #275 reproduction, reproduced directly at this layer: a relative
# specifier with no leading "./"/"../" is a bare module name to require(),
# not a path, so it fails to resolve regardless of what .mcp.json says. This
# proves the distinguishing wording holds even if a relative targetDir ever
# reaches this script again (defense in depth on top of Part A's shell-side
# fix, not a substitute for it) — and, since rework r1, that the non-zero
# exit status holds too.
mkdir -p "$WORK_DIR/elsewhere-node-cwd"
LINE_RELATIVE="$(run_arming_check "$WORK_DIR/settings-relative.json" "." "$WORK_DIR/elsewhere-node-cwd")"
assert_contains "arming check failed: relative targetDir reproduces #275's own require() failure" "ARMING CHECK FAILED" "$LINE_RELATIVE"
assert_exit_code "arming check failed: relative targetDir must exit non-zero" nonzero "$(last_arming_exit)"
# Task #301 — same shared-check-failed outcome, reported for the MCP-approval
# sibling too.
LINE_APPROVAL_RELATIVE="$(last_arming_approval_line)"
assert_contains "arming check failed: MCP-approval line also reports ARMING CHECK FAILED for a relative targetDir" \
  "ARMING CHECK FAILED" "$LINE_APPROVAL_RELATIVE"

# --- Case: DISARMED — a previously-armed settings.json, re-run against a
# target that no longer has a determinable host, removes the entry and says
# so distinctly from both NOT wired and ARMING CHECK FAILED. The check itself
# still RAN (it just found no host this time), so this stays a genuine
# negative and must exit 0, same as NOT wired above.
SETTINGS_DISARM="$WORK_DIR/settings-disarm.json"
run_arming_check "$SETTINGS_DISARM" "$TARGET_ARMED" "$WORK_DIR" >/dev/null
LINE_DISARM="$(run_arming_check "$SETTINGS_DISARM" "$TARGET_NOHOST" "$WORK_DIR")"
assert_contains "disarmed: previously armed, now no committed host" "DISARMED" "$LINE_DISARM"
assert_exit_code "disarmed: node exits 0 (a genuine negative, not a failed check)" zero "$(last_arming_exit)"
# Task #301 — the MCP-approval sibling disarms in lockstep: the 7 canonical
# role names it had written on the first call must be gone from
# settings.json, exit still 0 (a genuine negative, not a failure).
LINE_APPROVAL_DISARM="$(last_arming_approval_line)"
assert_contains "disarmed: MCP-approval line also reports DISARMED" "DISARMED" "$LINE_APPROVAL_DISARM"
SETTINGS_DISARM_CONTENT="$(cat "$SETTINGS_DISARM")"
assert_not_contains "disarmed: settings.json no longer carries mcp-gitlab-devops" \
  "\"mcp-gitlab-devops\"" "$SETTINGS_DISARM_CONTENT"

# --- Case: MCP-approval's OWN, distinct ARMING CHECK FAILED — policy.cjs is
# simply not present at .claude/tooling/mcp-gitlab/ (a broken/partial vendor
# of that one file specifically), even though gitlab-host-discovery.cjs IS
# present and .mcp.json is perfectly valid — so the FENCE still arms
# normally while the MCP-approval sibling, and ONLY that sibling, reports
# its own failure. Proves the two checks are genuinely decoupled, not one
# outcome silently gating the other (Task #301).
TARGET_NOPOLICY="$(make_git_target nopolicy "$VALID_MCP" yes no)"
LINE_NOPOLICY="$(run_arming_check "$WORK_DIR/settings-nopolicy.json" "$TARGET_NOPOLICY" "$WORK_DIR")"
assert_contains "policy.cjs missing: gitlab-fence line still ARMED (unaffected)" "ARMED" "$LINE_NOPOLICY"
LINE_APPROVAL_NOPOLICY="$(last_arming_approval_line)"
assert_contains "policy.cjs missing: MCP-approval line reports its OWN ARMING CHECK FAILED" \
  "ARMING CHECK FAILED" "$LINE_APPROVAL_NOPOLICY"
assert_contains "policy.cjs missing: MCP-approval failure names policy.cjs, not the shared host-discovery check" \
  "policy.cjs could not be loaded" "$LINE_APPROVAL_NOPOLICY"
assert_not_contains "policy.cjs missing: must not read as an ordinary NOT-wired negative" \
  "NOT wired" "$LINE_APPROVAL_NOPOLICY"
assert_exit_code "policy.cjs missing: overall process still exits non-zero (a check failed to run)" \
  nonzero "$(last_arming_exit)"

# --- Case: reuse — TWO calls against the SAME target and the SAME
# settings.json, with the SECOND call a genuine ARMING-CHECK-FAILED outcome
# that needs no other settings.json change, so the unchanged-detection
# early-exit branch (`out === original` before Task #303;
# `deepEqual(data, originalParsed)` since — same branch, its comparison
# swapped for a value-level one; still gated behind
# `process.exit(process.exitCode || 0)` in place of a bare `process.exit(0)`,
# the exact line Task #275 rework r1 had to change) is the one actually
# taken. Every case above runs merge_js exactly ONCE per target/settings.json
# pair, so that specific branch was never reached by this file at all until
# now — the Reviewer had to establish its correctness by hand (MR !305,
# round 2). This is also the ordinary case a real consumer hits on their
# SECOND bootstrap run, not an exotic one.
#
# Run 1: an ORDINARY negative — no committed .mcp.json, discovery script
# present — writes settings.json for the first time (NOT wired, exit 0).
# Run 2: same target dir, same settings.json path; the discovery script is
# then deleted from disk between the two calls (a broken/partial vendor —
# discoverGitlabHostResult() is require()'d from a live filesystem path,
# never read through git, so no re-commit is needed to make it "missing"
# for run 2), so mcpJsonCommitted() cannot run at all this time. Because
# the fence was never armed by run 1, run 2's removeMarker() calls have
# nothing to remove, and every other key (SessionStart hooks, notif
# defaults, model default) is already present from run 1 — so `out` is
# byte-for-byte identical to what run 1 already wrote, and the early-exit
# branch is the one under test.
TARGET_REUSE="$(make_git_target reuse "" yes)"
SETTINGS_REUSE="$WORK_DIR/settings-reuse.json"
run_arming_check "$SETTINGS_REUSE" "$TARGET_REUSE" "$WORK_DIR" >/dev/null
assert_exit_code "reuse run1: ordinary NOT-wired first run exits 0" zero "$(last_arming_exit)"
SETTINGS_REUSE_AFTER_RUN1="$(cat "$SETTINGS_REUSE")"
rm -f "$TARGET_REUSE/.claude/tooling/hooks/gitlab-host-discovery.cjs"
LINE_REUSE_RUN2="$(run_arming_check "$SETTINGS_REUSE" "$TARGET_REUSE" "$WORK_DIR")"
assert_contains "reuse run2: ARMING CHECK FAILED on the second call against the same target" "ARMING CHECK FAILED" "$LINE_REUSE_RUN2"
if [ "$(cat "$SETTINGS_REUSE")" != "$SETTINGS_REUSE_AFTER_RUN1" ]; then
  fail "reuse run2: settings.json must stay byte-identical to run 1's own output" \
    "settings.json changed between run 1 and run 2 — the unchanged-detection early-exit path is not the one under test"
fi
# The load-bearing assertion: specifically the SECOND call's own exit code,
# not merely something true of the pair — a regression that made run 1
# non-zero and run 2 zero would satisfy a pair-level check while missing the
# exact defect this case exists to catch.
assert_exit_code "reuse run2: same-target/same-settings.json ARMING CHECK FAILED still exits non-zero (the unchanged-detection early-exit path, Task #275 rework r1's own fix line)" nonzero "$(last_arming_exit)"

# === Part C — value-level comparison, not raw-text (Task #303) ============
#
# #301's own reviewer measured wire_settings_json() deciding "changed" by
# `out === original` — raw TEXT — so a consumer's own hand-formatted
# settings.json (different indentation, different key order, but every
# value identical) gets rewritten and reported "updated" on every single
# re-run, even though nothing it actually controls changed. This mirrors
# exactly the class #290 already fixed for .mcp.json's own merge (Part
# further below in the real bootstrap.sh, wire_mcp_json()'s own deepEqual());
# these cases prove wire_settings_json() now gets the same property, for
# every block it writes (hooks, notification defaults, model — armGitlabFence stays false throughout, via a
# never-.mcp.json TARGET_VALCOMPARE target, so enabledMcpjsonServers is
# exercised too by construction: the "genuine change" case below removes and
# restores a plain hooks entry, the cheapest content this fixture can vary
# without re-deriving a second armed/NOT-wired fixture).
#
# All cases below share one target (never armed — no committed .mcp.json)
# and start from a first, ordinary run's own real output, so the "canonical"
# content compared against is never a hand-typed lookalike.
TARGET_VALCOMPARE="$(make_git_target valcompare "" yes)"
SETTINGS_VALCOMPARE_BASE="$WORK_DIR/settings-valcompare-base.json"
run_arming_check "$SETTINGS_VALCOMPARE_BASE" "$TARGET_VALCOMPARE" "$WORK_DIR" >/dev/null
assert_exit_code "valcompare baseline: first run against an absent settings.json exits 0" zero "$(last_arming_exit)"
CANONICAL_CONTENT="$(cat "$SETTINGS_VALCOMPARE_BASE")"

# --- Case: hand-formatted-but-equivalent — same values, 4-space indent, and
# EVERY object's own key order reversed at every nesting level (top-level
# AND inside each hook entry) — must survive a re-run untouched and be
# reported unchanged. Built by re-serializing the real run's own JSON
# (node -e below), never a hand-typed lookalike that could quietly drift
# from what wire_settings_json() actually writes.
SETTINGS_HANDFMT="$WORK_DIR/settings-handfmt.json"
cp "$SETTINGS_VALCOMPARE_BASE" "$SETTINGS_HANDFMT"
node -e '
const fs = require("fs");
const p = process.argv[1];
const data = JSON.parse(fs.readFileSync(p, "utf8"));
function reorder(v) {
  if (Array.isArray(v)) return v.map(reorder);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).reverse()) out[k] = reorder(v[k]);
    return out;
  }
  return v;
}
fs.writeFileSync(p, JSON.stringify(reorder(data), null, 4) + "\n");
' "$SETTINGS_HANDFMT"
HANDFMT_BEFORE="$(cat "$SETTINGS_HANDFMT")"
if [ "$HANDFMT_BEFORE" = "$CANONICAL_CONTENT" ]; then
  fail "valcompare setup: hand-formatted fixture must actually differ in text from the canonical run" \
    "reorder+4-space reformatting produced byte-identical text to the 2-space canonical output — the fixture is not exercising anything"
fi
run_arming_check "$SETTINGS_HANDFMT" "$TARGET_VALCOMPARE" "$WORK_DIR" >/dev/null
assert_contains "hand-formatted: reported unchanged, not rewritten" \
  "already up to date (unchanged)" "$(last_settings_top_line)"
if [ "$(cat "$SETTINGS_HANDFMT")" != "$HANDFMT_BEFORE" ]; then
  fail "hand-formatted: file must stay byte-identical to the consumer's own formatting" \
    "settings.json was rewritten even though every value was already equivalent — the raw-text-compare regression Task #303 exists to fix"
fi
assert_exit_code "hand-formatted: node still exits 0 (a genuine unchanged result)" zero "$(last_arming_exit)"

# --- Case: a consumer's own unrelated top-level key survives, AND its mere
# presence does not itself trip the changed-detection (the key is neither
# added, removed nor touched by wire_settings_json() at all).
SETTINGS_EXTRAKEY="$WORK_DIR/settings-extrakey.json"
node -e '
const fs = require("fs");
const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
data.consumersOwnSetting = { foo: "bar", list: [1, 2, 3] };
fs.writeFileSync(process.argv[2], JSON.stringify(data, null, 2) + "\n");
' "$SETTINGS_VALCOMPARE_BASE" "$SETTINGS_EXTRAKEY"
EXTRAKEY_BEFORE="$(cat "$SETTINGS_EXTRAKEY")"
run_arming_check "$SETTINGS_EXTRAKEY" "$TARGET_VALCOMPARE" "$WORK_DIR" >/dev/null
assert_contains "consumer's own key: reported unchanged" \
  "already up to date (unchanged)" "$(last_settings_top_line)"
if [ "$(cat "$SETTINGS_EXTRAKEY")" != "$EXTRAKEY_BEFORE" ]; then
  fail "consumer's own key: file must stay byte-identical, the unrelated key included" \
    "settings.json was rewritten with a consumer's own unrelated top-level key present"
fi
assert_contains "consumer's own key: survives in the (untouched) file" "consumersOwnSetting" "$(cat "$SETTINGS_EXTRAKEY")"

# --- Case: a genuine change is still detected and written — a real content
# change (the session-hygiene.cjs PreToolUse hook's own statusMessage
# corrupted to a wrong string), starting from CANONICAL_CONTENT itself
# (canonical formatting AND canonical key order — deliberately NOT the
# hand-formatted fixture: JS preserves whatever key order a `data` object
# already has, and this function never reorders keys on an existing
# property, only patches values in place — so starting from a
# ALREADY-reordered fixture would make the written output legitimately
# preserve that reversed key order too, which would conflate "did value
# compare correctly detect and fix a real change" with "does this function
# also normalize key order", the latter of which it correctly does NOT do,
# per Architect decision #4). The hook is mutated IN PLACE (its `command`
# still contains the session-hygiene.cjs marker, so upsert() finds and
# corrects it by identity, at its existing array position, rather than
# appending a fresh group at the end) so the write this triggers lands in
# exactly the position a fresh run would put it — the written result must
# land byte-identical to CANONICAL_CONTENT: the SAME
# out = JSON.stringify(data, null, 2) computation as before Task #303, only
# the changed-decision was touched.
SETTINGS_GENUINE="$WORK_DIR/settings-genuine.json"
node -e '
const fs = require("fs");
const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
for (const key of Object.keys(data.hooks || {})) {
  const groups = data.hooks[key];
  if (!Array.isArray(groups)) continue;
  for (const g of groups) {
    if (!g || !Array.isArray(g.hooks)) continue;
    for (const h of g.hooks) {
      if (h && typeof h.command === "string" && h.command.includes("session-hygiene.cjs")) {
        h.statusMessage = "WRONG — corrupted by the test fixture";
      }
    }
  }
}
fs.writeFileSync(process.argv[2], JSON.stringify(data, null, 2) + "\n");
' "$SETTINGS_VALCOMPARE_BASE" "$SETTINGS_GENUINE"
run_arming_check "$SETTINGS_GENUINE" "$TARGET_VALCOMPARE" "$WORK_DIR" >/dev/null
assert_contains "genuine change: reported updated, not unchanged" \
  "updated with the agent-core hook entries" "$(last_settings_top_line)"
if [ "$(cat "$SETTINGS_GENUINE")" != "$CANONICAL_CONTENT" ]; then
  fail "genuine change: the written file must land byte-identical to the canonical output" \
    "a real content change produced output that differs from what a fresh run writes — the produced content/ordering must stay untouched by Task #303 (decision #4)"
fi

# --- Case: not valid JSON at all — the pre-existing guard (unrelated to
# Task #303's own fix, but the fix must not weaken it, per decision #6):
# refuses to touch the file and exits non-zero, exactly as before.
SETTINGS_INVALID="$WORK_DIR/settings-invalid.json"
printf '%s' 'not { valid json at all' > "$SETTINGS_INVALID"
INVALID_BEFORE="$(cat "$SETTINGS_INVALID")"
out_invalid="$(node "$MERGE_JS_FILE" "$SETTINGS_INVALID" "$TARGET_VALCOMPARE" 2>&1)" && rc_invalid=0 || rc_invalid=$?
assert_contains "invalid JSON: refuses with a clear error" "is not valid JSON, refusing to overwrite it" "$out_invalid"
assert_exit_code "invalid JSON: exits non-zero" nonzero "$rc_invalid"
if [ "$(cat "$SETTINGS_INVALID")" != "$INVALID_BEFORE" ]; then
  fail "invalid JSON: file must be left completely untouched" \
    "settings.json content changed even though it was never valid JSON to begin with"
fi

# --- Case: valid JSON that is not an object — refused the same way, untouched.
SETTINGS_ARRAY="$WORK_DIR/settings-array.json"
printf '%s' '[1, 2]' > "$SETTINGS_ARRAY"
out_array="$(node "$MERGE_JS_FILE" "$SETTINGS_ARRAY" "$TARGET_VALCOMPARE" 2>&1)" && rc_array=0 || rc_array=$?
assert_contains "non-object JSON: refuses with a clear error" "is not a JSON object, refusing to overwrite it" "$out_array"
assert_exit_code "non-object JSON: exits non-zero" nonzero "$rc_array"
if [ "$(cat "$SETTINGS_ARRAY")" != "[1, 2]" ]; then
  fail "non-object JSON: file must be left completely untouched" "settings.json content changed although it was not an object"
fi

# === Part D — a non-canonically-repointed hook survives a re-vendor
# untouched (Task #405) ======================================================
#
# Before #405, upsert() matched an existing hook entry by MARKER alone (a
# substring of `command`) and then unconditionally overwrote the WHOLE entry
# — command (hence its path) included — with the canonical
# `.claude/tooling/hooks/...` value. That is exactly what reverted this
# repository's own #392 decision (AGENTS.md Part 2 §1: hooks run from
# `tooling/hooks/...`, the SOURCE tree) on every self-re-vendor. The fix: an
# existing entry is only refreshed when its OWN command already points at the
# canonical path; found at any OTHER path, it is left completely untouched,
# and named in a summary line — "genuinely absent, wire it" and "present at a
# non-canonical path, leave it" must never be conflated. This case starts
# from CANONICAL_CONTENT (a real first run's own output, Part C above) so the
# "canonical path" baseline it repoints away from is never a hand-typed
# lookalike.
SETTINGS_REPOINTED="$WORK_DIR/settings-repointed.json"
node -e '
const fs = require("fs");
const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
function repoint(command) {
  return command.replace(
    "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/",
    "$CLAUDE_PROJECT_DIR/tooling/hooks/",
  );
}
for (const key of Object.keys(data.hooks || {})) {
  const groups = data.hooks[key];
  if (!Array.isArray(groups)) continue;
  for (const g of groups) {
    if (!g || !Array.isArray(g.hooks)) continue;
    for (const h of g.hooks) {
      if (h && typeof h.command === "string" && h.command.includes("session-hygiene.cjs")) {
        h.command = repoint(h.command);
      }
      // A second, already-canonical hook (glab-identity.cjs) is corrupted the
      // SAME way Part C'"'"'s "genuine change" case corrupts session-hygiene.cjs
      // — its statusMessage set to an obviously-wrong string — so this ONE run
      // proves the repoint-detection above and the ordinary canonical-refresh
      // path both fire correctly side by side, not just in isolation.
      if (h && typeof h.command === "string" && h.command.includes("glab-identity.cjs")) {
        h.statusMessage = "WRONG — corrupted by the test fixture";
      }
    }
  }
}
fs.writeFileSync(process.argv[2], JSON.stringify(data, null, 2) + "\n");
' "$SETTINGS_VALCOMPARE_BASE" "$SETTINGS_REPOINTED"
REPOINTED_SESSION_HYGIENE_BEFORE="$(node -e '
const data = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
for (const g of data.hooks.PreToolUse) for (const h of g.hooks) if (h.command.includes("session-hygiene.cjs")) console.log(h.command);
' "$SETTINGS_REPOINTED")"
case "$REPOINTED_SESSION_HYGIENE_BEFORE" in
  *'/tooling/hooks/session-hygiene.cjs"'*) : ;;
  *) fail "repointed setup: session-hygiene.cjs fixture must actually be at the non-canonical path" "got: $REPOINTED_SESSION_HYGIENE_BEFORE" ;;
esac
case "$REPOINTED_SESSION_HYGIENE_BEFORE" in
  *'.claude/tooling/hooks/session-hygiene.cjs'*) fail "repointed setup: fixture must not accidentally still carry the canonical path too" "got: $REPOINTED_SESSION_HYGIENE_BEFORE" ;;
  *) : ;;
esac

run_arming_check "$SETTINGS_REPOINTED" "$TARGET_VALCOMPARE" "$WORK_DIR" >/dev/null

assert_contains "repointed: summary names session-hygiene.cjs as left untouched" \
  "session-hygiene.cjs" "$(grep -F 'left untouched (already wired to a non-canonical path' "$LAST_ARMING_OUT_FILE" || true)"

REPOINTED_SESSION_HYGIENE_AFTER="$(node -e '
const data = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
for (const g of data.hooks.PreToolUse) for (const h of g.hooks) if (h.command.includes("session-hygiene.cjs")) console.log(h.command);
' "$SETTINGS_REPOINTED")"
if [ "$REPOINTED_SESSION_HYGIENE_AFTER" != "$REPOINTED_SESSION_HYGIENE_BEFORE" ]; then
  fail "repointed: session-hygiene.cjs's own command must survive a re-vendor byte-identical" \
    "before: $REPOINTED_SESSION_HYGIENE_BEFORE / after: $REPOINTED_SESSION_HYGIENE_AFTER — the non-canonical path was silently reverted"
fi

REPOINTED_GLAB_STATUS_AFTER="$(node -e '
const data = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
for (const g of data.hooks.PreToolUse) for (const h of g.hooks) if (h.command.includes("glab-identity.cjs")) console.log(h.statusMessage);
' "$SETTINGS_REPOINTED")"
assert_not_contains "repointed: the co-existing ALREADY-canonical hook (glab-identity.cjs) still gets refreshed" \
  "WRONG" "$REPOINTED_GLAB_STATUS_AFTER"

# --- Task #698: after-command-hints.cjs is wired under BOTH failure-capable
# events (a failed Bash call reaches a hook as PostToolUseFailure or as a
# PostToolUse with a non-zero exit code, depending on the harness version) —
# a typo in either event key would silently leave one leg unwired. Reads the
# settings.json the ARMED case above already wrote.
for EVENT in PostToolUse PostToolUseFailure; do
  EVENT_HIT="$(node -e '
const data = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const groups = (data.hooks && data.hooks[process.argv[2]]) || [];
for (const g of groups) for (const h of g.hooks) if (h.command.includes("after-command-hints.cjs")) console.log(g.matcher);
' "$WORK_DIR/settings-armed.json" "$EVENT")"
  assert_contains "after-command-hints.cjs wired under $EVENT on the Bash matcher" "Bash" "$EVENT_HIT"
  # Task #700: the shell-trap rows also apply to PowerShell commands.
  assert_contains "after-command-hints.cjs wired under $EVENT on the PowerShell matcher too" "PowerShell" "$EVENT_HIT"
done

# --- Task #744: subagent-token-journal.cjs is wired as a SubagentStop hook on the canonical
# vendored path (it was vendored but never wired before; check-hooks-wired reported an orphan).
SUBAGENT_JOURNAL_HITS="$(node -e '
const data = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const groups = (data.hooks && data.hooks.SubagentStop) || [];
for (const g of groups) for (const h of g.hooks) if (h.command.includes("subagent-token-journal.cjs")) console.log(h.command);
' "$WORK_DIR/settings-armed.json")"
assert_contains "subagent-token-journal.cjs wired under SubagentStop on the canonical vendored path" \
  ".claude/tooling/hooks/subagent-token-journal.cjs" "$SUBAGENT_JOURNAL_HITS"

# === Part E - the retired subagentStatusLine key (VEN-ROW-10, VEN-ROW-11, VEN-ROW-8) ====================
# The same extracted merge script. A settings.json is built from the canonical first run's own output plus one
# status line command; what the run does to the key, what it says and what a second run changes are asserted.
assert_not_contains "VEN-ROW-10 a fresh settings.json gets no subagentStatusLine" "subagentStatusLine" "$CANONICAL_CONTENT"

# status_line_fixture <file> <command>
status_line_fixture() {
  node -e '
const fs = require("fs");
const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
data.subagentStatusLine = { type: "command", command: process.argv[3] };
data.enabledPlugins = { "agent-row@skills-dir": false, "other@somewhere": true };
data.consumersOwnSetting = 7;
fs.writeFileSync(process.argv[2], JSON.stringify(data, null, 2) + "\n");
' "$SETTINGS_VALCOMPARE_BASE" "$1" "$2"
}
# json_of <file> <expression over s>
json_of() { node -e 'const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.stdout.write(JSON.stringify(eval(process.argv[2])) || "absent");' "$1" "$2"; }
removed_lines() { grep -cF 'subagentStatusLine removed' "$LAST_ARMING_OUT_FILE" || true; }
kept_lines() { grep -cF 'a script that is not shipped' "$LAST_ARMING_OUT_FILE" || true; }

SL_OURS="$WORK_DIR/settings-sl-ours.json"
status_line_fixture "$SL_OURS" 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/subagent-status-line.cjs"'
run_arming_check "$SL_OURS" "$TARGET_VALCOMPARE" "$WORK_DIR" >/dev/null
assert_exit_code "VEN-ROW-10 our key: exit" zero "$(last_arming_exit)"
[ "$(json_of "$SL_OURS" 's.subagentStatusLine')" = "absent" ] || fail "VEN-ROW-10 our key is removed" "$(cat "$SL_OURS")"
[ "$(removed_lines)" = "1" ] || fail "VEN-ROW-11 the removal is reported once" "$(cat "$LAST_ARMING_OUT_FILE")"
[ "$(kept_lines)" = "0" ] || fail "VEN-ROW-11 a removed key is not reported as kept" "$(cat "$LAST_ARMING_OUT_FILE")"
[ "$(json_of "$SL_OURS" 's.consumersOwnSetting')" = "7" ] || fail "VEN-ROW-10 every other key survives" "$(cat "$SL_OURS")"
[ "$(json_of "$SL_OURS" 's.enabledPlugins')" = '{"agent-row@skills-dir":false,"other@somewhere":true}' ] \
  || fail "VEN-ROW-8 a mod switched off stays off" "$(cat "$SL_OURS")"
SL_AFTER_FIRST="$(cat "$SL_OURS")"
run_arming_check "$SL_OURS" "$TARGET_VALCOMPARE" "$WORK_DIR" >/dev/null
[ "$(cat "$SL_OURS")" = "$SL_AFTER_FIRST" ] || fail "VEN-ROW-11 a second run changes nothing" "$(cat "$SL_OURS")"
[ "$(removed_lines)" = "0" ] || fail "VEN-ROW-11 a second run reports no removal" "$(cat "$LAST_ARMING_OUT_FILE")"
assert_contains "VEN-ROW-11 a second run: unchanged" "already up to date (unchanged)" "$(last_settings_top_line)"

# A consumer's own command (no report); our script repointed, and a wrapper around the shipped command (both
# kept, reported on every run).
for SL_CASE in "own|0|my-own-status.sh" 'repointed|1|node "$CLAUDE_PROJECT_DIR/tooling/hooks/subagent-status-line.cjs"' 'wrapper|1|my-row.sh || node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/subagent-status-line.cjs"'; do
  SL_NAME="${SL_CASE%%|*}"; SL_REST="${SL_CASE#*|}"; SL_REPORTS="${SL_REST%%|*}"; SL_COMMAND="${SL_REST#*|}"
  SL_FILE="$WORK_DIR/settings-sl-$SL_NAME.json"
  status_line_fixture "$SL_FILE" "$SL_COMMAND"
  SL_BEFORE="$(cat "$SL_FILE")"
  for SL_RUN in 1 2; do
    run_arming_check "$SL_FILE" "$TARGET_VALCOMPARE" "$WORK_DIR" >/dev/null
    [ "$(cat "$SL_FILE")" = "$SL_BEFORE" ] || fail "VEN-ROW-10 $SL_NAME command, run $SL_RUN: kept byte for byte" "$(cat "$SL_FILE")"
    [ "$(kept_lines)" = "$SL_REPORTS" ] || fail "VEN-ROW-11 $SL_NAME command, run $SL_RUN: $SL_REPORTS report(s)" "$(cat "$LAST_ARMING_OUT_FILE")"
    [ "$(removed_lines)" = "0" ] || fail "VEN-ROW-11 $SL_NAME command, run $SL_RUN: no removal reported" "$(cat "$LAST_ARMING_OUT_FILE")"
  done
done

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all bootstrap-target-resolution table-driven cases passed (TARGET canonicalization: . / ../x / absolute + arming-check outcomes: ARMED / NOT wired / ARMING CHECK FAILED / DISARMED + exit status: zero for genuine negatives, non-zero for check-could-not-run + reuse: same target/settings.json, second-call ARMING CHECK FAILED via the unchanged-detection early-exit path + #301 MCP-approval sibling: ARMED writes all 7 mcp-gitlab-<role> names / NOT wired / DISARMED removes them / shares the fence's shared-check-failed outcome / its OWN distinct ARMING CHECK FAILED when policy.cjs alone is missing + #303 value-level settings.json comparison: hand-formatted-but-equivalent (4-space, reversed key order) survives untouched / a consumer's own unrelated key survives and does not itself trip changed-detection / a genuine value change is still detected and lands byte-identical to the canonical output / not-valid-JSON still refuses and exits non-zero, file untouched + #698 after-command-hints.cjs wired under both PostToolUse and PostToolUseFailure + #405 a non-canonically-repointed hook survives a re-vendor byte-identical and is named in a summary line, while a co-existing already-canonical hook in the SAME run still gets refreshed + VEN-ROW-8, VEN-ROW-10, VEN-ROW-11 the retired subagentStatusLine: ours removed once and a second run unchanged, an own, a repointed and a wrapper command kept)"
