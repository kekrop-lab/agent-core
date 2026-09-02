#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/script-allowlist-guard.cjs (Task #438) — the
# PreToolUse Bash hook that turns the script fence into an ALLOWLIST: an
# invocation of a script directly under a `tooling`/`.claude/tooling`
# directory is denied unless that script's own header carries a
# `Classified agent-facing`/`Classified hybrid` marker (Task #445's format).
# A script anywhere else (`tests/`, `scripts/`, a nested `tooling/hooks/`)
# is not this guard's concern and always passes through untouched.
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Bash","tool_input":{"command":"..."}}` payload on stdin —
# built with `JSON.stringify()` itself, the same convention every sibling in
# this hook family already establishes — with `CLAUDE_PROJECT_DIR` pinned to
# a THROWAWAY scratch project directory (`FIXTURE_DIR` below, under this
# file's own `WORK_DIR`) carrying its own small `tooling/`/`.claude/tooling/`
# fixture tree, never this repository's own real `tooling/`. This keeps the
# table-driven cases below independent of whatever this repository's own
# scripts happen to be classified as today — a future re-classification of a
# real script never silently breaks this oracle. Two additional cases at the
# end DO run against this repository's own real, live tree (mirroring
# `tests/hook-tokenizers.test.sh`'s own gitlab-fence.cjs cases that read this
# repository's own committed `.mcp.json`) — a live regression lock that a
# real, currently-`ci-only` script is denied and a real, currently-`hybrid`
# script is permitted, proving the guard works end to end against the actual
# shipped tree, not only against synthetic fixtures.
#
# Verdict is read from stdout: `allow()` writes nothing and exits 0;
# `deny()` writes a JSON body (with `"permissionDecision":"deny"`) and ALSO
# exits 0 — the exit code is never the signal here.
#
# Usage: sh tests/script-allowlist-guard.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/script-allowlist-guard.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

# The path Node itself is actually TOLD to run — deliberately pre-resolved to
# NATIVE form once, here, rather than left as $HOOK's own POSIX form (MR !482
# rework round 2). `$HOOK` is POSIX-form on Git Bash/MSYS (built from `pwd`);
# below, several invocations set `MSYS_NO_PATHCONV=1` so that a DELIBERATE
# POSIX-form test value (a fixture cwd/project dir) survives unconverted —
# but that same env var suppresses MSYS's OWN argv conversion for every
# argument on that command line, `$HOOK` included, and Node's own module
# loader does not understand POSIX/MSYS notation (`node:internal/modules/…
# MODULE_NOT_FOUND` reproduces this directly: a raw `/c/dev/...` handed to
# node.exe under MSYS_NO_PATHCONV=1 resolves nowhere, since nothing along the
# way ever translates it, unlike an ordinary MSYS-auto-converted invocation).
# `$HOOK_RUN` is pre-translated once here (via `cygpath -w`, falling back to
# `$HOOK` unchanged off Windows or when `cygpath` is unavailable) precisely
# so it is ALREADY native and therefore untouched by `MSYS_NO_PATHCONV=1`
# either way — the suppression only ever needs to reach the deliberately
# POSIX-form test VALUES, never Node's own entry-script argument.
HOST_PLATFORM="$(node -e 'process.stdout.write(process.platform)')"
if [ "$HOST_PLATFORM" = "win32" ] && command -v cygpath >/dev/null 2>&1; then
  HOOK_RUN="$(cygpath -w "$HOOK")"
else
  HOOK_RUN="$HOOK"
fi

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/script-allowlist-guard-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# ---------------------------------------------------------------------------
# Fixture project — a throwaway tooling/ tree, none of it real repository
# state. One file per bucket, plus the shapes that must stay OUTSIDE this
# guard's governed scope.
# ---------------------------------------------------------------------------
FIXTURE_DIR="$WORK_DIR/script-allowlist-project"
mkdir -p "$FIXTURE_DIR/tooling" "$FIXTURE_DIR/tooling/hooks" \
  "$FIXTURE_DIR/.claude/tooling" "$FIXTURE_DIR/scripts" "$FIXTURE_DIR/tests"

write_fixture() {
  # $1 = relative path under FIXTURE_DIR, $2 = file body
  DEST="$FIXTURE_DIR/$1"
  mkdir -p "$(dirname "$DEST")"
  printf '%s\n' "$2" > "$DEST"
}

write_fixture "tooling/agent-only.sh" \
  "#!/bin/sh
# Classified agent-facing, Task #999 -- fixture, agent-facing bucket
echo agent-only"

write_fixture "tooling/hybrid-only.sh" \
  "#!/bin/sh
# Classified hybrid (ci + agent), Task #999 -- fixture, hybrid bucket
echo hybrid-only"

write_fixture "tooling/human-only.sh" \
  "#!/bin/sh
# Classified human-only, Task #999 -- fixture, human-only bucket
echo human-only"

write_fixture "tooling/ci-only.cjs" \
  "// Classified ci-only, Task #999 -- fixture, ci-only bucket
console.log('ci-only');"

write_fixture "tooling/vendoring-engine.cjs" \
  "// Classified vendoring-engine, Task #999 -- fixture, vendoring-engine bucket
console.log('vendoring-engine');"

write_fixture "tooling/unclassified.sh" \
  "#!/bin/sh
# no Classified marker at all
echo unclassified"

write_fixture "tooling/decoy-enforced.sh" \
  "#!/bin/sh
# Classified ENFORCED -- an unrelated marker (real shape borrowed from this
# repository's own merge-gate-legs.sh) that must NOT be mistaken for a real
# execution-context bucket word.
echo decoy-enforced"

# A same-named agent-facing script sitting one level DEEPER than this
# guard's own governed depth (tooling/hooks/, never governed) — proves the
# depth check, not merely the marker check, gates coverage.
write_fixture "tooling/hooks/nested-agent-facing.sh" \
  "#!/bin/sh
# Classified agent-facing, Task #999 -- fixture, nested (must NOT be governed)
echo nested"

# The vendored mirror path this guard also recognizes.
write_fixture ".claude/tooling/agent-only.sh" \
  "#!/bin/sh
# Classified agent-facing, Task #999 -- fixture, vendored-path mirror
echo agent-only-vendored"

# No marker, vendored path — proves the deny message's vendored-vs-source
# split (MR !482 rework r1's second blocking finding): "add the marker to
# its own header" is wrong advice for a path `vendored-file-write-fence.cjs`
# would itself refuse to let anyone hand-edit.
write_fixture ".claude/tooling/unclassified.sh" \
  "#!/bin/sh
# no Classified marker at all -- vendored copy
echo unclassified-vendored"

# Outside tooling/ entirely — carries a marker on purpose, to prove PATH
# scope (not marker presence) is what makes a script this guard's concern.
write_fixture "scripts/unrelated.sh" \
  "#!/bin/sh
# Classified ci-only, Task #999 -- fixture, outside tooling/ -- must be allowed
echo unrelated"

write_fixture "tests/some.test.sh" \
  "#!/bin/sh
echo some-test"

# ---------------------------------------------------------------------------
# Case runner
#
# MSYS_NO_PATHCONV=1 (MR !482 rework round 2): on Git Bash/MSYS, an argv or
# env-var value handed to a NATIVE (non-MSYS) executable like `node.exe` that
# LOOKS like a POSIX absolute path (`/c/dev/...`, `/tmp/...`) is silently
# rewritten to its native win32 form before Node ever sees it (the same
# well-known quirk `MSYS_NO_PATHCONV` exists to suppress for `docker run -v
# /c/...`). Every `node -e`/`node "$HOOK"` call below that passes a
# project-dir/cwd VALUE this way is therefore wrapped in
# `MSYS_NO_PATHCONV=1` — without it, `$project_dir`/`$call_cwd` (both
# genuinely POSIX-form here: `$FIXTURE_DIR`/`$WORK_DIR` come from `mktemp -d`
# under Git Bash, `$REPO_ROOT` from `pwd`) arrive at the real hook already
# silently converted to native form, so every "cwd-tracking" case below would
# only ever exercise the ALREADY-NATIVE-cwd path — never the genuinely
# POSIX-form `cwd` a real Bash-tool hook payload on this project's own win32
# environment actually delivers, and never the round-2 defect the Reviewer
# found: a POSIX-form `cwd` breaking `path.resolve()` on win32 and silently
# reopening the exact bypass this cwd-tracking code exists to close (see the
# hook's own header, "MSYS/POSIX-FORM PATHS ON WIN32"). Off Windows, or where
# `$project_dir`/`$call_cwd` do not look like a POSIX path at all (never the
# case here), `MSYS_NO_PATHCONV` is simply inert.
# ---------------------------------------------------------------------------
payload_for() {
  # $1 = command
  MSYS_NO_PATHCONV=1 node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: process.argv[1] },
    }));
  ' "$1"
}

# Same shape as payload_for() but also carries a top-level "cwd" field — the
# Bash call's own effective working directory, which the hook's own
# `input.cwd` reads independently of `CLAUDE_PROJECT_DIR` (see the guard's
# own header, "SCRIPT-PATH DETECTION" cwd note).
payload_for_cwd() {
  # $1 = command, $2 = cwd
  MSYS_NO_PATHCONV=1 node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: process.argv[1] },
      cwd: process.argv[2],
    }));
  ' "$1" "$2"
}

run_case() {
  # $1 = label, $2 = project dir, $3 = command, $4 = expected (allow|deny)
  label="$1"; project_dir="$2"; cmd="$3"; expected="$4"
  output="$(payload_for "$cmd" | MSYS_NO_PATHCONV=1 CLAUDE_PROJECT_DIR="$project_dir" node "$HOOK_RUN" 2>&1)"
  case "$expected" in
    deny)
      case "$output" in
        *'"permissionDecision":"deny"'*) : ;;
        *) fail "$label: expected deny, got: [$output]" ;;
      esac
      ;;
    allow)
      [ -z "$output" ] || fail "$label: expected allow (empty output), got: [$output]"
      ;;
    *)
      fail "$label: bad expected value '$expected' in test itself" ;;
  esac
}

run_case_cwd() {
  # $1 = label, $2 = project dir, $3 = command, $4 = cwd, $5 = expected (allow|deny)
  label="$1"; project_dir="$2"; cmd="$3"; call_cwd="$4"; expected="$5"
  output="$(payload_for_cwd "$cmd" "$call_cwd" | MSYS_NO_PATHCONV=1 CLAUDE_PROJECT_DIR="$project_dir" node "$HOOK_RUN" 2>&1)"
  case "$expected" in
    deny)
      case "$output" in
        *'"permissionDecision":"deny"'*) : ;;
        *) fail "$label: expected deny, got: [$output]" ;;
      esac
      ;;
    allow)
      [ -z "$output" ] || fail "$label: expected allow (empty output), got: [$output]"
      ;;
    *)
      fail "$label: bad expected value '$expected' in test itself" ;;
  esac
}

# Denies AND asserts the deny message contains $5 and does NOT contain $6
# (either may be passed as an empty string to skip that half of the check) —
# used to prove the vendored-vs-source deny message split (MR !482 rework).
run_case_cwd_message() {
  # $1 = label, $2 = project dir, $3 = command, $4 = cwd, $5 = must-contain, $6 = must-not-contain
  label="$1"; project_dir="$2"; cmd="$3"; call_cwd="$4"; must_have="$5"; must_not_have="$6"
  output="$(payload_for_cwd "$cmd" "$call_cwd" | MSYS_NO_PATHCONV=1 CLAUDE_PROJECT_DIR="$project_dir" node "$HOOK_RUN" 2>&1)"
  case "$output" in
    *'"permissionDecision":"deny"'*) : ;;
    *) fail "$label: expected deny, got: [$output]" ;;
  esac
  if [ -n "$must_have" ]; then
    case "$output" in
      *"$must_have"*) : ;;
      *) fail "$label: deny message missing expected text '$must_have': [$output]" ;;
    esac
  fi
  if [ -n "$must_not_have" ]; then
    case "$output" in
      *"$must_not_have"*) fail "$label: deny message unexpectedly contains '$must_not_have': [$output]" ;;
      *) : ;;
    esac
  fi
}

# ---------------------------------------------------------------------------
# Cases — permitted buckets: agent-facing, hybrid (direct exec, sh, bash, node)
# ---------------------------------------------------------------------------
run_case "agent-facing/sh" "$FIXTURE_DIR" "sh tooling/agent-only.sh" allow
run_case "agent-facing/bash" "$FIXTURE_DIR" "bash tooling/agent-only.sh" allow
run_case "agent-facing/direct-exec" "$FIXTURE_DIR" "./tooling/agent-only.sh" allow
run_case "agent-facing/direct-exec-no-dot-slash" "$FIXTURE_DIR" "tooling/agent-only.sh" allow
run_case "agent-facing/vendored-path-mirror" "$FIXTURE_DIR" "sh .claude/tooling/agent-only.sh" allow
run_case "hybrid/sh" "$FIXTURE_DIR" "sh tooling/hybrid-only.sh" allow

# ---------------------------------------------------------------------------
# Cases — denied buckets: human-only, ci-only, vendoring-engine
# ---------------------------------------------------------------------------
run_case "human-only/sh" "$FIXTURE_DIR" "sh tooling/human-only.sh" deny
run_case "ci-only/node" "$FIXTURE_DIR" "node tooling/ci-only.cjs" deny
run_case "vendoring-engine/node" "$FIXTURE_DIR" "node tooling/vendoring-engine.cjs" deny

# ---------------------------------------------------------------------------
# Cases — undeclared, unreadable, and the decoy-marker collision
# ---------------------------------------------------------------------------
run_case "unclassified/no-marker-denied" "$FIXTURE_DIR" "sh tooling/unclassified.sh" deny
run_case "missing-file/denied" "$FIXTURE_DIR" "sh tooling/does-not-exist.sh" deny
run_case "decoy-enforced-marker/not-a-real-bucket-denied" "$FIXTURE_DIR" \
  "sh tooling/decoy-enforced.sh" deny

# The "no marker" deny message must not tell the caller to hand-edit a
# VENDORED copy — that is exactly what vendored-file-write-fence.cjs and the
# drift guard exist to stop (MR !482 rework r1's second blocking finding).
# The SOURCE-path message keeps the original "add the marker" advice; the
# VENDORED-path message must not.
run_case_cwd_message "unclassified/vendored-message-no-hand-edit-advice" "$FIXTURE_DIR" \
  "sh .claude/tooling/unclassified.sh" "$FIXTURE_DIR" \
  "VENDORED copy" "add the marker to its own header"
run_case_cwd_message "unclassified/source-message-still-suggests-marker" "$FIXTURE_DIR" \
  "sh tooling/unclassified.sh" "$FIXTURE_DIR" \
  "add the marker to its own header" "VENDORED copy"

# ---------------------------------------------------------------------------
# Cases — effective-cwd tracking (MR !482 rework r1's first blocking
# finding): a RELATIVE candidate script path must resolve against the Bash
# call's own effective cwd, never unconditionally against the project root —
# both disclosed bypass shapes (a `cd` into `tooling/` then a bare relative
# name, and a `cwd` that already sits inside `tooling/` with no `cd` at all)
# must now be denied exactly like the equivalent full-path invocation.
# ---------------------------------------------------------------------------
run_case_cwd "cwd-tracking/cd-then-relative-denied" "$FIXTURE_DIR" \
  "cd tooling && sh human-only.sh" "$FIXTURE_DIR" deny
run_case_cwd "cwd-tracking/cwd-already-inside-tooling-denied" "$FIXTURE_DIR" \
  "sh human-only.sh" "$FIXTURE_DIR/tooling" deny
run_case_cwd "cwd-tracking/cd-then-relative-permitted-bucket-still-allowed" "$FIXTURE_DIR" \
  "cd tooling && sh agent-only.sh" "$FIXTURE_DIR" allow
run_case_cwd "cwd-tracking/cd-into-unrelated-dir-then-relative-not-governed" "$FIXTURE_DIR" \
  "cd scripts && sh unrelated.sh" "$FIXTURE_DIR" allow
run_case_cwd "cwd-tracking/no-cwd-in-payload-falls-back-to-project-root" "$FIXTURE_DIR" \
  "sh tooling/human-only.sh" "" deny

# ---------------------------------------------------------------------------
# Cases — `||`-awareness and `pushd` tracking (MR !482 rework round 2,
# closing two undisclosed bypasses the Reviewer found in round 1's own new
# cwd-tracking code — see the hook's own header, "`||`-AWARE" / the pushd
# note just above it). Both are proven to genuinely FAIL against the round-1
# hook before this fix (verified manually against a throwaway copy of
# round-1's own shipped `script-allowlist-guard.cjs`, MR !482's own commit
# 7dbdb8a) and to pass against the fixed hook here.
# ---------------------------------------------------------------------------

# A failed `cd` (into a directory that does not exist in the fixture) before
# `||` must NOT move the tracked cwd — the real `cd tooling` on the RIGHT of
# `||` (which only runs because the left side failed) must still resolve
# relative to the ORIGINAL cwd, not relative to whatever bogus path the left
# side's own failed `cd` would have produced.
run_case_cwd "cwd-tracking/or-guarded-failed-cd-then-real-cd-denied" "$FIXTURE_DIR" \
  "cd /nonexistent || cd tooling && sh human-only.sh" "$FIXTURE_DIR" deny
run_case_cwd "cwd-tracking/or-guarded-failed-cd-then-real-cd-permitted-bucket-still-allowed" "$FIXTURE_DIR" \
  "cd /nonexistent || cd tooling && sh agent-only.sh" "$FIXTURE_DIR" allow

# `pushd` must be tracked exactly like `cd` — a plain `pushd <dir>` followed
# by a relative invocation must resolve against the pushed-to directory.
run_case_cwd "cwd-tracking/pushd-then-relative-denied" "$FIXTURE_DIR" \
  "pushd tooling && sh human-only.sh" "$FIXTURE_DIR" deny
run_case_cwd "cwd-tracking/pushd-then-relative-permitted-bucket-still-allowed" "$FIXTURE_DIR" \
  "pushd tooling && sh agent-only.sh" "$FIXTURE_DIR" allow

# ---------------------------------------------------------------------------
# Cases — out of this guard's scope entirely: never touched regardless of
# marker or bucket.
# ---------------------------------------------------------------------------
run_case "nested-tooling-hooks/not-governed-allowed" "$FIXTURE_DIR" \
  "sh tooling/hooks/nested-agent-facing.sh" allow
run_case "outside-tooling/scripts-dir-with-marker-still-allowed" "$FIXTURE_DIR" \
  "sh scripts/unrelated.sh" allow
run_case "outside-tooling/tests-dir-allowed" "$FIXTURE_DIR" \
  "sh tests/some.test.sh" allow

# ---------------------------------------------------------------------------
# Cases — wrapper forms command-resolve.cjs already handles (Task #438's own
# "Done when" requirement).
# ---------------------------------------------------------------------------
run_case "wrapper/env-denied" "$FIXTURE_DIR" "env node tooling/ci-only.cjs" deny
run_case "wrapper/env-permitted" "$FIXTURE_DIR" "env sh tooling/agent-only.sh" allow
run_case "wrapper/timeout-denied" "$FIXTURE_DIR" "timeout 5 node tooling/ci-only.cjs" deny
run_case "wrapper/nice-denied" "$FIXTURE_DIR" "nice -n 10 sh tooling/human-only.sh" deny
run_case "wrapper/var-prefixed-denied" "$FIXTURE_DIR" "FOO=1 node tooling/ci-only.cjs" deny
run_case "wrapper/bare-subshell-denied" "$FIXTURE_DIR" "(node tooling/ci-only.cjs)" deny
run_case "wrapper/sh-dash-c-denied" "$FIXTURE_DIR" 'bash -c "node tooling/ci-only.cjs"' deny
run_case "wrapper/sh-dash-c-permitted" "$FIXTURE_DIR" 'bash -c "sh tooling/agent-only.sh"' allow
run_case "wrapper/eval-denied" "$FIXTURE_DIR" "eval node tooling/ci-only.cjs" deny
run_case "wrapper/substitution-denied" "$FIXTURE_DIR" 'X="$(node tooling/ci-only.cjs)"' deny
run_case "wrapper/backtick-substitution-denied" "$FIXTURE_DIR" 'X=`node tooling/ci-only.cjs`' deny
run_case "wrapper/heredoc-unquoted-body-denied" "$FIXTURE_DIR" \
  "$(printf 'sh <<EOF\nnode tooling/ci-only.cjs\nEOF')" deny
run_case "wrapper/heredoc-quoted-body-denied" "$FIXTURE_DIR" \
  "$(printf "sh <<'EOF'\nnode tooling/ci-only.cjs\nEOF")" deny
run_case "wrapper/chained-segment-denied" "$FIXTURE_DIR" \
  "echo hi && node tooling/ci-only.cjs" deny

# `node -e`/`--eval` runs inline text, never a file — must not be
# misdetected as a script-file invocation even when its inline text
# literally names a denied script path as a plain string argument.
run_case "node-inline-eval/not-detected-as-script-allowed" "$FIXTURE_DIR" \
  "node -e \"require('./tooling/ci-only.cjs')\"" allow
run_case "node-inline-print/not-detected-as-script-allowed" "$FIXTURE_DIR" \
  "node --eval \"1+1\"" allow

# A fix that only adds denials is half-tested — an ordinary command with no
# governed script anywhere in it must stay allowed.
run_case "unrelated-command/allowed" "$FIXTURE_DIR" "echo hello world" allow
run_case "unrelated-command/git-status-allowed" "$FIXTURE_DIR" "git status" allow

# ---------------------------------------------------------------------------
# Live regression lock — this repository's OWN real, currently-shipped tree
# (mirrors tests/hook-tokenizers.test.sh's own gitlab-fence.cjs cases that
# read this repository's own committed .mcp.json). If either of these two
# scripts' own Classified marker is ever changed, this is the sentinel that
# should go red and prompt an update here, not a silent divergence.
# ---------------------------------------------------------------------------
run_case "live-tree/ci-only-script-denied" "$REPO_ROOT" \
  "node tooling/check-hooks-wired.cjs" deny
run_case "live-tree/hybrid-script-permitted" "$REPO_ROOT" \
  "sh tooling/instructions-drift.sh" allow

# The exact two live reproductions the Reviewer used to prove the cwd-bypass
# defect (MR !482 rework r1) — a `cd tooling && node <ci-only>.cjs`, and a
# plain relative invocation whose `cwd` already sits inside `tooling/` —
# against this repository's OWN real `check-hooks-wired.cjs` (`ci-only`).
# `$REPO_ROOT` (from `pwd`) is genuinely POSIX-form here, and `run_case_cwd`
# now genuinely delivers it unconverted (MR !482 rework round 2's
# `MSYS_NO_PATHCONV=1`/`$HOOK_RUN` fix, above) — these two cases are exactly
# the Reviewer's own round-2 repro for the SAME two command shapes, this
# time actually exercising the POSIX-form `cwd` a real Bash-tool hook
# payload delivers, rather than the silently-MSYS-converted native form
# round 1's own test run only ever exercised.
run_case_cwd "live-tree/cd-then-relative-ci-only-denied" "$REPO_ROOT" \
  "cd tooling && node check-hooks-wired.cjs" "$REPO_ROOT" deny
run_case_cwd "live-tree/cwd-already-inside-tooling-ci-only-denied" "$REPO_ROOT" \
  "node check-hooks-wired.cjs" "$REPO_ROOT/tooling" deny

# The Reviewer's own round-2 `||`/`pushd` repros, against this repository's
# real `check-hooks-wired.cjs` (`ci-only`) rather than the fixture — proving
# both new bypasses are closed end to end, not only against the synthetic
# fixture tree above.
run_case_cwd "live-tree/or-guarded-failed-cd-then-real-cd-ci-only-denied" "$REPO_ROOT" \
  "cd /nonexistent || cd tooling && node check-hooks-wired.cjs" "$REPO_ROOT" deny
run_case_cwd "live-tree/pushd-then-relative-ci-only-denied" "$REPO_ROOT" \
  "pushd tooling && node check-hooks-wired.cjs" "$REPO_ROOT" deny

if [ "$FAILED" -ne 0 ]; then
  echo "ERROR: one or more script-allowlist-guard.cjs cases failed" >&2
  exit 1
fi

echo "OK: script-allowlist-guard.cjs denies a governed tooling/.claude/tooling script (direct, sh-c-wrapped, env/timeout/nice/subshell/eval/heredoc/substitution-wrapped alike) unless its own header carries a Classified agent-facing/hybrid marker, denies an undeclared/unreadable/decoy-marker script the same way, leaves a nested tooling/hooks/ script and anything outside tooling/ (scripts/, tests/) untouched regardless of marker, never misreads a node -e/--eval inline-text invocation as a script-file invocation, resolves a relative candidate against the Bash call's own effective cwd (tracked across a cd/pushd segment, and read from the payload's own cwd with no cd at all, delivered genuinely POSIX-form via MSYS_NO_PATHCONV=1 rather than silently MSYS-converted) rather than unconditionally against the project root, does not carry a cd/pushd's own cwd mutation across an || boundary, gives a vendored-path deny message that never advises hand-editing a vendored file, and is proven live against this repository's own real ci-only and hybrid scripts including the cwd-bypass, POSIX-cwd, ||-guarded and pushd shapes"
