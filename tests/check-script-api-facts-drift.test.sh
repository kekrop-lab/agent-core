#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/script-api.md): TOOL-SAPI-1 (findings, fatal registry refusals), TOOL-SAPI-3
# (marker cross-check, scripts-directory sentinel), TOOL-SAPI-4 (endpoint presence, SEE_OWN_HEADER),
# TOOL-SAPI-5 (reasonKind and trackedBy), TOOL-SAPI-6 (the sweep signal and its scope), TOOL-SAPI-7 (the require walk).
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-script-api-facts-drift.cjs (#439) —
# same shape as tests/check-ci-params-drift.test.sh: every case drives the
# REAL script end-to-end via --registry/--repo-root, against synthetic
# fixtures built fresh per case under a scratch WORK_DIR — never this
# repository's own real tooling/, scripts/ or scripts/registry/script-api-facts.json (the
# check-script-api-facts-drift CI job is the one that runs the real script
# against the real tree).
#
# Usage: sh tests/check-script-api-facts-drift.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/check-script-api-facts-drift.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: guard script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-script-api-facts-drift-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"
  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# assert_contains <label> <haystack> <needle-grep-pattern (plain -F match)>
assert_contains() {
  AC_LABEL="$1"
  AC_HAYSTACK="$2"
  AC_NEEDLE="$3"
  if printf '%s\n' "$AC_HAYSTACK" | grep -qF "$AC_NEEDLE"; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$AC_LABEL]: expected output to contain [$AC_NEEDLE]
  got: [$AC_HAYSTACK]"
}

# run_checker <case-dir>
# Runs the real script against <case-dir>/script-api-facts.json, with
# --repo-root <case-dir>. Sets RUN_RC and RUN_OUT (combined stdout+stderr).
run_checker() {
  RC_DIR="$1"
  RUN_RC=0
  RUN_OUT="$(node "$SCRIPT" \
    --registry "$RC_DIR/script-api-facts.json" \
    --repo-root "$RC_DIR" 2>&1)" || RUN_RC=$?
}

marker_line() {
  # $1 = bucket word
  printf '# Classified %s, Task #1 -- fixture marker.\n' "$1"
}

# ---------------------------------------------------------------------------
# Case 1: clean_pass — one tooling script and one scripts/ script, both
# correctly declared (Classified marker cross-check + literal endpoint
# presence + a "no-tool-yet" row with a real trackedBy, enumerated on stdout).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/clean_pass"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'curl_auth() { :; }'
  echo 'echo "$HOST/api/v4/projects/$PROJECT/labels"'
} > "$CASE_DIR/tooling/sample.sh"
{
  echo '#!/usr/bin/env node'
  echo "// no Classified marker here on purpose -- scripts/ is never marked by #445"
  echo "const url = 'https://example.invalid/api/v4/projects/1/releases';"
} > "$CASE_DIR/scripts/publish.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  },
  {
    "script": "scripts/publish.sh",
    "executionContext": "ci-only-by-directory",
    "endpoints": ["GET /projects/:id/releases"],
    "credential": "PUBLIC_PUBLISH_TOKEN.",
    "reasonKind": "no-tool-yet",
    "reason": "fixture debt row.",
    "trackedBy": 429
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "clean_pass: exit code" "0" "$RUN_RC"
assert_contains "clean_pass: OK line" "$RUN_OUT" "OK: 2 script-api-facts entries match"
assert_contains "clean_pass: no-tool-yet enumerated" "$RUN_OUT" "no-tool-yet"
assert_contains "clean_pass: no-tool-yet enumerated (script named)" "$RUN_OUT" "scripts/publish.sh:"
assert_contains "clean_pass: no-tool-yet enumerated (tracked)" "$RUN_OUT" "tracked by #429"

# ---------------------------------------------------------------------------
# Case 2: undeclared_candidate — a script that trips the API signal but has
# no declared entry at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/undeclared_candidate"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "human-only"
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/orphan.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[]
EOF
run_checker "$CASE_DIR"
assert_eq "undeclared_candidate: exit code" "1" "$RUN_RC"
assert_contains "undeclared_candidate: FOUND line" "$RUN_OUT" "undeclared_candidate	tooling/orphan.sh"

# ---------------------------------------------------------------------------
# Case 3: stale_entry — a declared entry whose file no longer trips the
# signal (the fixture stands in for "the endpoint was removed").
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/stale_entry"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "nothing GitLab-shaped here any more"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "stale_entry: exit code" "1" "$RUN_RC"
assert_contains "stale_entry: FOUND line" "$RUN_OUT" "stale_entry	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 4: missing_file — a declared entry naming a script that does not
# exist on disk at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/missing_file"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/ghost.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "missing_file: exit code" "1" "$RUN_RC"
assert_contains "missing_file: FOUND line" "$RUN_OUT" "missing_file	tooling/ghost.sh"

# ---------------------------------------------------------------------------
# Case 5: context_mismatch — declared executionContext disagrees with the
# file's own live Classified marker.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/context_mismatch"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "human-only"
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "context_mismatch: exit code" "1" "$RUN_RC"
assert_contains "context_mismatch: FOUND line" "$RUN_OUT" "context_mismatch	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 6: context_marker_missing — a tooling/ candidate with NO Classified
# marker in its own header at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/context_marker_missing"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  echo '# no marker at all'
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "context_marker_missing: exit code" "1" "$RUN_RC"
assert_contains "context_marker_missing: FOUND line" "$RUN_OUT" "context_marker_missing	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 7: endpoint_not_found — a declared endpoint whose path segment is not
# literally present in the file any more.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/endpoint_not_found"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "$HOST/api/v4/projects/$PROJECT/labels"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels", "GET /projects/:id/protected_branches/:branch"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "endpoint_not_found: exit code" "1" "$RUN_RC"
assert_contains "endpoint_not_found: FOUND line" "$RUN_OUT" "endpoint_not_found	tooling/sample.sh	GET /projects/:id/protected_branches/:branch"

# ---------------------------------------------------------------------------
# Case 8: see_own_header — the escape valve for a script whose own header
# already enumerates a large endpoint surface; both the present and absent
# cases in one fixture pair.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/see_own_header_pass"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/usr/bin/env node'
  echo "// Classified agent-facing, Task #1 -- fixture marker."
  echo "const CONTRACT_POINTS = [];"
  echo "https.request('https://x/api/v4/projects/1');"
} > "$CASE_DIR/scripts/probe.cjs"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "scripts/probe.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": ["SEE_OWN_HEADER: CONTRACT_POINTS"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "see_own_header_pass: exit code" "0" "$RUN_RC"

CASE_DIR="$WORK_DIR/see_own_header_fail"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/usr/bin/env node'
  echo "// Classified agent-facing, Task #1 -- fixture marker."
  echo "https.request('https://x/api/v4/projects/1');"
} > "$CASE_DIR/scripts/probe.cjs"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "scripts/probe.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": ["SEE_OWN_HEADER: CONTRACT_POINTS"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "see_own_header_fail: exit code" "1" "$RUN_RC"
assert_contains "see_own_header_fail: FOUND line" "$RUN_OUT" "endpoint_not_found	scripts/probe.cjs	SEE_OWN_HEADER: CONTRACT_POINTS"

# ---------------------------------------------------------------------------
# Case 9: malformed_entry — a "no-tool-yet" entry with no trackedBy, and a
# "no-tool-possible" entry carrying a stray trackedBy.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/malformed_entry"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-yet",
    "reason": "fixture, no trackedBy given on purpose.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "malformed_entry: exit code" "1" "$RUN_RC"
assert_contains "malformed_entry: FOUND line" "$RUN_OUT" "malformed_entry	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 10: duplicate_entry — the same script declared twice.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/duplicate_entry"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  },
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture, second copy.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "duplicate_entry: exit code" "1" "$RUN_RC"
assert_contains "duplicate_entry: FOUND line" "$RUN_OUT" "duplicate_entry	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 11: scripts_dir_bad_context — a scripts/ entry NOT carrying the fixed
# "ci-only-by-directory" sentinel.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/scripts_dir_bad_context"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/scripts/publish.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "scripts/publish.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "scripts_dir_bad_context: exit code" "1" "$RUN_RC"
assert_contains "scripts_dir_bad_context: FOUND line" "$RUN_OUT" "malformed_entry	scripts/publish.sh"

# ---------------------------------------------------------------------------
# Case 12: fatal registry refusals (TOOL-SAPI-1) -- a missing registry file,
# a file that is not valid JSON, and valid JSON that is not an array each
# stop the run loudly with exit 2, never read as "no declarations".
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/fatal_registry_missing"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
run_checker "$CASE_DIR"
assert_eq "fatal_registry_missing: exit code" "2" "$RUN_RC"
assert_contains "fatal_registry_missing: ERROR line" "$RUN_OUT" "registry not found at"

CASE_DIR="$WORK_DIR/fatal_registry_invalid_json"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
Just prose, not JSON at all.
EOF
run_checker "$CASE_DIR"
assert_eq "fatal_registry_invalid_json: exit code" "2" "$RUN_RC"
assert_contains "fatal_registry_invalid_json: ERROR line" "$RUN_OUT" "script-api-facts registry is not valid JSON"

CASE_DIR="$WORK_DIR/fatal_registry_not_array"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
{"script": "tooling/x.sh"}
EOF
run_checker "$CASE_DIR"
assert_eq "fatal_registry_not_array: exit code" "2" "$RUN_RC"
assert_contains "fatal_registry_not_array: ERROR line" "$RUN_OUT" "script-api-facts registry must be a JSON array"

# ---------------------------------------------------------------------------
# Case 13: indirect_undeclared_transitive (Task #506) — a root-level
# tooling/*.cjs script carries NONE of the four literal signals in its own
# text; it reaches the API only by requiring a same-directory helper TWO
# hops away (mirroring both measured real scripts, tooling/repair-502-
# token-splits.cjs and tooling/repair-505-started.cjs, and the Task's own
# "a future helper that wraps gitlab.cjs" future-proofing requirement — the
# wrapping helper module itself carries no literal signal either, only the
# file it in turn requires does). The ORACLE THIS TASK REQUIRES: this exact
# fixture is what the pre-#506 checker (`detectApiReaching` scanning only
# each candidate's own text) reported CLEAN on — verified by hand against
# the pre-#506 revision of scripts/check-script-api-facts-drift.cjs before
# this Task's fix landed (readable via `git log` on this file for the
# commit immediately preceding this Task's own). The new checker must catch
# it; the old one provably did not.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/indirect_undeclared_transitive"
mkdir -p "$CASE_DIR/tooling/mcp-gitlab" "$CASE_DIR/scripts"
{
  echo '#!/usr/bin/env node'
  marker_line "agent-facing"
  echo "const path = require('path');"
  echo "const { doThing } = require(path.join(__dirname, 'mcp-gitlab', 'helper.cjs'));"
  echo 'doThing();'
} > "$CASE_DIR/tooling/caller.cjs"
{
  echo "// no literal API signal here either -- only gitlab.cjs, one more hop away, carries it"
  echo "const path = require('path');"
  echo "const { createClient } = require(path.join(__dirname, 'gitlab.cjs'));"
  echo 'module.exports = { doThing: () => createClient() };'
} > "$CASE_DIR/tooling/mcp-gitlab/helper.cjs"
{
  echo "function createClient() {"
  echo "  return { headers: { 'PRIVATE-TOKEN': 'x' } };"
  echo "}"
  echo 'module.exports = { createClient };'
} > "$CASE_DIR/tooling/mcp-gitlab/gitlab.cjs"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[]
EOF
run_checker "$CASE_DIR"
assert_eq "indirect_undeclared_transitive: exit code" "1" "$RUN_RC"
assert_contains "indirect_undeclared_transitive: FOUND line" "$RUN_OUT" "undeclared_candidate	tooling/caller.cjs"

# ---------------------------------------------------------------------------
# Case 14: indirect_declared_pass (Task #506) — the SAME two-hop shape as
# Case 13, this time correctly declared, proving the walk's positive path
# (not just its detection of an omission) reaches a clean OK.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/indirect_declared_pass"
mkdir -p "$CASE_DIR/tooling/mcp-gitlab" "$CASE_DIR/scripts"
{
  echo '#!/usr/bin/env node'
  marker_line "agent-facing"
  echo "// reaches GET /projects/:id indirectly, via mcp-gitlab/helper.cjs -> mcp-gitlab/gitlab.cjs"
  echo "const path = require('path');"
  echo "const { doThing } = require(path.join(__dirname, 'mcp-gitlab', 'helper.cjs'));"
  echo 'doThing();'
} > "$CASE_DIR/tooling/caller.cjs"
{
  echo "const path = require('path');"
  echo "const { createClient } = require(path.join(__dirname, 'gitlab.cjs'));"
  echo 'module.exports = { doThing: () => createClient() };'
} > "$CASE_DIR/tooling/mcp-gitlab/helper.cjs"
{
  echo "function createClient() {"
  echo "  return { headers: { 'PRIVATE-TOKEN': 'x' } };"
  echo "}"
  echo 'module.exports = { createClient };'
} > "$CASE_DIR/tooling/mcp-gitlab/gitlab.cjs"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/caller.cjs",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "fixture.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture: reaches the API only via a two-hop require() chain into mcp-gitlab/helper.cjs -> mcp-gitlab/gitlab.cjs.",
    "trackedBy": null
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "indirect_declared_pass: exit code" "0" "$RUN_RC"
assert_contains "indirect_declared_pass: OK line" "$RUN_OUT" "OK: 1 script-api-facts entries match"

# ---------------------------------------------------------------------------
# Case 15: unresolvable_require_target (Task #506) — the "say so, not report
# clean" requirement. A require() argument this walk cannot statically
# resolve (here: path.join(__dirname, <a variable>)) must never be silently
# treated as "not reaching" — it is its own loud finding, exit 1.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/unresolvable_require_target"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/usr/bin/env node'
  marker_line "agent-facing"
  echo "const path = require('path');"
  echo "const helperName = process.env.HELPER_NAME || 'helper.cjs';"
  echo "const { doThing } = require(path.join(__dirname, helperName));"
  echo 'doThing();'
} > "$CASE_DIR/tooling/dynamic.cjs"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[]
EOF
run_checker "$CASE_DIR"
assert_eq "unresolvable_require_target: exit code" "1" "$RUN_RC"
assert_contains "unresolvable_require_target: FOUND line" "$RUN_OUT" "unresolvable_require_target	tooling/dynamic.cjs"

# ---------------------------------------------------------------------------
# Case 16: sweep scope (TOOL-SAPI-6) -- a script that merely mentions curl is
# NOT a candidate (no authenticated-API signal), and a file under a nested
# directory (tooling/hooks/) is out of the sweep by construction even when its
# text carries the signal. An empty registry therefore passes clean.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/sweep_scope"
mkdir -p "$CASE_DIR/tooling/hooks" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo '# installs with: curl -fsSL https://example.invalid/install.sh | sh'
  echo 'curl --version'
} > "$CASE_DIR/tooling/curl-only.sh"
{
  echo '#!/usr/bin/env node'
  echo "const u = 'https://example.invalid/api/v4/projects/1';"
} > "$CASE_DIR/tooling/hooks/nested.cjs"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[]
EOF
run_checker "$CASE_DIR"
assert_eq "sweep_scope: exit code" "0" "$RUN_RC"
assert_contains "sweep_scope: OK line, zero candidates" "$RUN_OUT" "(0 API-reaching script(s) found"

# ---------------------------------------------------------------------------
# Case 17: reasonKind / trackedBy pairing (TOOL-SAPI-5) -- a "no-tool-possible"
# row with a non-null trackedBy is malformed (that Task number only belongs to
# debt), and so is a "no-tool-yet" row whose trackedBy is not a positive integer.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/reasonkind_pairing"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "$HOST/api/v4/projects/$PROJECT/labels"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": 429
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "no_tool_possible_with_trackedBy: exit code" "1" "$RUN_RC"
assert_contains "no_tool_possible_with_trackedBy: FOUND line" "$RUN_OUT" "malformed_entry	tooling/sample.sh"
assert_contains "no_tool_possible_with_trackedBy: names the rule" "$RUN_OUT" '"trackedBy" must be null when reasonKind is "no-tool-possible"'
cat > "$CASE_DIR/script-api-facts.json" <<'EOF'
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-yet",
    "reason": "fixture.",
    "trackedBy": 0
  }
]
EOF
run_checker "$CASE_DIR"
assert_eq "no_tool_yet_zero_trackedBy: exit code" "1" "$RUN_RC"
assert_contains "no_tool_yet_zero_trackedBy: names the rule" "$RUN_OUT" '"trackedBy" must be a positive integer when reasonKind is "no-tool-yet"'

# ---------------------------------------------------------------------------
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all check-script-api-facts-drift.cjs table-driven cases passed (clean_pass + undeclared_candidate + stale_entry + missing_file + context_mismatch + context_marker_missing + endpoint_not_found + see_own_header pass/fail + malformed_entry (no-tool-yet without trackedBy) + duplicate_entry + scripts_dir_bad_context + fatal registry missing/invalid/not-array + indirect_undeclared_transitive + indirect_declared_pass + unresolvable_require_target + sweep scope + reasonKind/trackedBy pairing)"
  exit 0
fi

echo "$FAIL_COUNT case(s) failed:" >&2
printf '%s\n' "$FAILURES" >&2
exit 1
