#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the explicit layer set of the sync path (Task #763):
# tooling/sync-instructions.sh accepts `--layers <set>` (local command) or the
# AGENT_CORE_LAYERS variable (the CI button's way in), passes it to apply.sh,
# so a newly adopted layer and its seeded files land in the one sync commit; a
# set that drops a layer already in the manifest is refused before anything is
# written; without the argument nothing changes.
#
# Runs the REAL tooling/sync-instructions.sh in its AGENT_CORE_SYNC_DRY_RUN
# rehearsal mode (no token, no push, no MR) and the REAL tooling/apply.sh,
# against a scratch file:// "agent-core" repository with two tags and a scratch
# consumer, all under mktemp -d (never this working tree). Only bootstrap.sh is
# a stub: it writes the manifest `# layers:` line from --layers and seeds one
# file per layer, which is all the oracle needs to observe.
#
# The CI button runs the same script and receives the pipeline variable as an
# ordinary environment variable, so the AGENT_CORE_LAYERS case below is the
# test of that path; the job definition itself (a generated block) is not run.
#
# Lives at the repository root, outside every vendored layer. Needs bash, git,
# awk, sed. CI job: tests-core (.gitlab-ci.yml).
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-SYNC-8 (the explicit layer set: adopted in one commit, refused when it drops or invents a layer)
#   VEN-SYNC-2 (apply.sh works on chore/agent-core-<tag> and refuses a dirty working tree)
#   VEN-SYNC-3 (apply.sh delegates vendoring, commits with the pin and layer set, never pushes)
#   VEN-SEAM-13 (apply.sh prints the adoption notes of the applied range, oldest first, or nothing)
#   VEN-SYNC-22 (apply.sh reports the range and the restart notice from the pin and commit the caller names)
#   TLS-1 (docs/tooling) - apply.sh refuses a bad layer set, prints adoption notes (OMITTED on a marker collision) and stays silent when up to date
# Usage: bash tests/sync-instructions-layer-argument.test.sh
# Optional: SYNC=<path to a sync-instructions.sh> to run an older copy.
# Exit: 0 and one OK line; otherwise a FAIL block per failed case, non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SYNC="${SYNC:-$REPO_ROOT/tooling/sync-instructions.sh}"
APPLY="$REPO_ROOT/tooling/apply.sh"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$2" = "$3" ] || fail "$1" "expected '$2' -- got '$3'"; }
assert_contains() { case "$3" in *"$2"*) ;; *) fail "$1" "expected to contain: $2 -- got: $3" ;; esac; }
assert_absent() { case "$3" in *"$2"*) fail "$1" "expected NOT to contain: $2 -- got: $3" ;; esac; }

GIT_ID=(-c user.name=oracle -c user.email=oracle@example.invalid)

# --- the scratch "agent-core" source: v1.0.0 has stack/java, v1.1.0 adds stack/extra
SRC="$WORK_DIR/src"
mkdir -p "$SRC/tooling" "$SRC/core" "$SRC/stack/java"
cp "$APPLY" "$SRC/tooling/apply.sh"
echo core > "$SRC/core/a.md"
echo java > "$SRC/stack/java/a.md"
cat > "$SRC/bootstrap.sh" <<'STUB'
#!/usr/bin/env bash
# Test stub: manifest with the requested layer set + one seeded file per layer.
set -eu
target=""; layers=""; tag=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) target="$2" ;; --layers) layers="$2" ;; --tag) tag="$2" ;;
    --source-url) url="$2" ;; esac
  shift 2
done
mkdir -p "$target/.claude"
printf '# source: %s\n# tag: %s\n# layers: %s\n' "$url" "$tag" "$layers" > "$target/.claude/instructions.yml"
for l in $(printf '%s' "$layers" | tr ',' ' '); do
  echo "seeded by $l" > "$target/.claude/seed-$(printf '%s' "$l" | tr '/' '_').txt"
done
STUB
git init -q -b main "$SRC"
git -C "$SRC" add -A
git -C "$SRC" "${GIT_ID[@]}" commit -q -m v1.0.0
git -C "$SRC" tag v1.0.0
mkdir -p "$SRC/stack/extra" "$SRC/adoption"
echo extra > "$SRC/stack/extra/a.md"
# Adoption notes (VEN-SEAM-13): v1.0.0 is the consumers' own pin (not newer), v1.2.0 is beyond the tag
# being applied; only v1.0.5 and v1.1.0 are in range.
for v in v1.0.0 v1.0.5 v1.1.0 v1.2.0; do echo "note text of $v" > "$SRC/adoption/$v.md"; done
git -C "$SRC" add -A
git -C "$SRC" "${GIT_ID[@]}" commit -q -m v1.1.0
git -C "$SRC" tag v1.1.0

# fresh_consumer <name> — a consumer vendored at v1.0.0 with layers core,tooling.
fresh_consumer() {
  local dir="$WORK_DIR/consumer-$1"
  mkdir -p "$dir/.claude"
  git init -q -b main "$dir"
  printf '# source: file://%s\n# tag: v1.0.0\n# layers: core,tooling\n' "$SRC" > "$dir/.claude/instructions.yml"
  echo "seeded by core" > "$dir/.claude/seed-core.txt"
  echo "seeded by tooling" > "$dir/.claude/seed-tooling.txt"
  git -C "$dir" add -A >/dev/null 2>&1
  git -C "$dir" "${GIT_ID[@]}" commit -q -m seed
  printf '%s' "$dir"
}

# run_sync <consumer-dir> [sync args...] — sets OUT and RC; the environment is
# the CI-shaped one the real entry points provide, in rehearsal mode.
run_sync() {
  local dir="$1"; shift
  RC=0
  OUT="$(cd "$dir" && \
    CI_SERVER_URL=https://ci.example.invalid CI_API_V4_URL=https://ci.example.invalid/api/v4 \
    CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
    AGENT_CORE_TAG=v1.1.0 AGENT_CORE_SYNC_DRY_RUN=1 \
    GITLAB_USER_NAME=oracle GITLAB_USER_EMAIL=oracle@example.invalid \
    bash "$SYNC" "$@" 2>&1)" || RC=$?
}
layers_line() { awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$1/.claude/instructions.yml"; }

# --- case 1: --layers adopts the new layer in the one sync commit ----------
C1="$(fresh_consumer flag)"
BEFORE1="$(git -C "$C1" rev-parse HEAD)"
run_sync "$C1" --layers core,tooling,stack/extra
assert_eq "flag/exit" 0 "$RC"
assert_eq "flag/layers-line" "core,tooling,stack/extra" "$(layers_line "$C1")"
assert_eq "flag/one-commit" 1 "$(git -C "$C1" rev-list --count "$BEFORE1"..HEAD)"
assert_contains "flag/seeded-in-commit" ".claude/seed-stack_extra.txt" "$(git -C "$C1" show --name-only --format= HEAD)"
assert_absent "flag/not-reported-as-new" "New layer -- stack/extra" "$OUT"

# --- case 2: the CI button's variable does the same ------------------------
C2="$(fresh_consumer var)"
RC=0
OUT="$(cd "$C2" && AGENT_CORE_LAYERS=core,tooling,stack/extra \
  CI_SERVER_URL=https://ci.example.invalid CI_API_V4_URL=https://ci.example.invalid/api/v4 \
  CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
  AGENT_CORE_TAG=v1.1.0 AGENT_CORE_SYNC_DRY_RUN=1 \
  bash "$SYNC" 2>&1)" || RC=$?
assert_eq "var/exit" 0 "$RC"
assert_eq "var/layers-line" "core,tooling,stack/extra" "$(layers_line "$C2")"
assert_contains "var/seeded-in-commit" ".claude/seed-stack_extra.txt" "$(git -C "$C2" show --name-only --format= HEAD)"
assert_absent "var/not-reported-as-new" "New layer -- stack/extra" "$OUT"

# --- case 2b: the flag wins over the variable ------------------------------
C2B="$(fresh_consumer precedence)"
RC=0
OUT="$(cd "$C2B" && AGENT_CORE_LAYERS=core,tooling \
  CI_SERVER_URL=https://ci.example.invalid CI_API_V4_URL=https://ci.example.invalid/api/v4 \
  CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
  AGENT_CORE_TAG=v1.1.0 AGENT_CORE_SYNC_DRY_RUN=1 \
  bash "$SYNC" --layers core,tooling,stack/extra 2>&1)" || RC=$?
assert_eq "precedence/exit" 0 "$RC"
assert_eq "precedence/layers-line" "core,tooling,stack/extra" "$(layers_line "$C2B")"

# --- case 3b: a layer the tag does not ship is refused, working copy untouched
C3B="$(fresh_consumer unknown)"
BEFORE3B="$(git -C "$C3B" rev-parse HEAD)"
run_sync "$C3B" --layers core,tooling,stack/jva
[ "$RC" -ne 0 ] || fail "unknown/exit" "expected a non-zero exit"
assert_contains "unknown/names-layer" "layer 'stack/jva' does not exist at v1.1.0" "$OUT"
assert_eq "unknown/head-unchanged" "$BEFORE3B" "$(git -C "$C3B" rev-parse HEAD)"
assert_eq "unknown/branch" main "$(git -C "$C3B" symbolic-ref --short HEAD)"
assert_eq "unknown/tree-clean" "" "$(git -C "$C3B" status --porcelain)"
assert_eq "unknown/layers-line" "core,tooling" "$(layers_line "$C3B")"

# --- case 3: a set dropping an existing layer is refused, nothing written --
C3="$(fresh_consumer drop)"
BEFORE3="$(git -C "$C3" rev-parse HEAD)"
run_sync "$C3" --layers core,stack/extra
[ "$RC" -ne 0 ] || fail "drop/exit" "expected a non-zero exit"
assert_contains "drop/names-layer" "tooling" "$OUT"
assert_contains "drop/says-refused" "drops layer(s)" "$OUT"
assert_eq "drop/head-unchanged" "$BEFORE3" "$(git -C "$C3" rev-parse HEAD)"
assert_eq "drop/branch" main "$(git -C "$C3" symbolic-ref --short HEAD)"
assert_eq "drop/tree-clean" "" "$(git -C "$C3" status --porcelain)"
assert_eq "drop/layers-line" "core,tooling" "$(layers_line "$C3")"

# --- case 4: no argument -> today's behaviour ------------------------------
C4="$(fresh_consumer none)"
run_sync "$C4"
assert_eq "none/exit" 0 "$RC"
assert_eq "none/layers-line" "core,tooling" "$(layers_line "$C4")"
[ ! -e "$C4/.claude/seed-stack_extra.txt" ] || fail "none/seeded" "new layer must not be vendored without the argument"
assert_contains "none/reports-new-layer" "New layer -- stack/extra" "$OUT"
assert_contains "none/points-at-argument" "--layers core,tooling,stack/extra" "$OUT"
assert_contains "none/points-at-variable" "AGENT_CORE_LAYERS" "$OUT"

# --- apply.sh route: the OLD (pre-layer-argument) sync script ignores the
# variable, but runs the target tag's own apply.sh, which honours it. Fixture =
# the script as it was on master before the layer argument existed.
OLD_SYNC="$REPO_ROOT/tests/fixtures/sync-instructions-pre-layers.sh"
# run_old_sync <consumer-dir> <layers-or-empty> — sets OUT and RC.
run_old_sync() {
  local dir="$1" layers="$2"
  RC=0
  OUT="$(cd "$dir" && AGENT_CORE_LAYERS="$layers" \
    CI_SERVER_URL=https://ci.example.invalid CI_API_V4_URL=https://ci.example.invalid/api/v4 \
    CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
    AGENT_CORE_TAG=v1.1.0 AGENT_CORE_SYNC_DRY_RUN=1 \
    GITLAB_USER_NAME=oracle GITLAB_USER_EMAIL=oracle@example.invalid \
    bash "$OLD_SYNC" 2>&1)" || RC=$?
}

# --- case 5: old sync + variable -> adopted in the one commit via apply.sh ---
C5="$(fresh_consumer oldvar)"
BEFORE5="$(git -C "$C5" rev-parse HEAD)"
run_old_sync "$C5" core,tooling,stack/extra
assert_eq "oldvar/exit" 0 "$RC"
assert_eq "oldvar/layers-line" "core,tooling,stack/extra" "$(layers_line "$C5")"
assert_eq "oldvar/one-commit" 1 "$(git -C "$C5" rev-list --count "$BEFORE5"..HEAD)"
assert_contains "oldvar/seeded-in-commit" ".claude/seed-stack_extra.txt" "$(git -C "$C5" show --name-only --format= HEAD)"

# --- case 5b: old sync, no variable -> unchanged ---------------------------
C5B="$(fresh_consumer oldnone)"
run_old_sync "$C5B" ""
assert_eq "oldnone/exit" 0 "$RC"
assert_eq "oldnone/layers-line" "core,tooling" "$(layers_line "$C5B")"

# --- case 5c: old sync, set dropping a layer -> refused by apply.sh, untouched
C5C="$(fresh_consumer olddrop)"
BEFORE5C="$(git -C "$C5C" rev-parse HEAD)"
run_old_sync "$C5C" core,stack/extra
[ "$RC" -ne 0 ] || fail "olddrop/exit" "expected a non-zero exit"
assert_contains "olddrop/says-refused" "drops layer(s) this repository already vendors: tooling" "$OUT"
assert_eq "olddrop/head-unchanged" "$BEFORE5C" "$(git -C "$C5C" rev-parse HEAD)"
assert_eq "olddrop/branch" main "$(git -C "$C5C" symbolic-ref --short HEAD)"
assert_eq "olddrop/tree-clean" "" "$(git -C "$C5C" status --porcelain)"

# --- case 5d: old sync, unknown layer -> refused by apply.sh, untouched ----
C5D="$(fresh_consumer oldunknown)"
BEFORE5D="$(git -C "$C5D" rev-parse HEAD)"
run_old_sync "$C5D" core,tooling,stack/jva
[ "$RC" -ne 0 ] || fail "oldunknown/exit" "expected a non-zero exit"
assert_contains "oldunknown/names-layer" "layer 'stack/jva' does not exist at v1.1.0" "$OUT"
assert_contains "oldunknown/wording-utf8" "layer 'stack/jva' does not exist at v1.1.0 — nothing was changed." "$OUT"
assert_eq "oldunknown/head-unchanged" "$BEFORE5D" "$(git -C "$C5D" rev-parse HEAD)"
assert_eq "oldunknown/branch" main "$(git -C "$C5D" symbolic-ref --short HEAD)"
assert_eq "oldunknown/tree-clean" "" "$(git -C "$C5D" status --porcelain)"

# --- case 5e: apply.sh directly, --layers wins over the variable -----------
C5E="$(fresh_consumer applyprec)"
RC=0
# apply.sh commits in the consumer, so it needs an identity: sync-instructions.sh
# passes one inline, and a CI container has no global git identity to fall back on.
OUT="$(GIT_AUTHOR_NAME=oracle GIT_AUTHOR_EMAIL=oracle@example.invalid \
  GIT_COMMITTER_NAME=oracle GIT_COMMITTER_EMAIL=oracle@example.invalid \
  AGENT_CORE_LAYERS=core,tooling bash "$APPLY" --target "$C5E" --tag v1.1.0 \
  --source "$SRC" --layers core,tooling,stack/extra 2>&1)" || RC=$?
[ "$RC" -eq 0 ] || fail "applyprec/output" "apply.sh output: $OUT"
assert_eq "applyprec/exit" 0 "$RC"
assert_eq "applyprec/layers-line" "core,tooling,stack/extra" "$(layers_line "$C5E")"

# --- case 5f: apply.sh directly, explicit --layers with an unknown layer -----
# Refused before the branch switch (the typo used to be caught only by
# bootstrap.sh, after the working copy was already on the bump branch).
C5F="$(fresh_consumer applyunknown)"
BEFORE5F="$(git -C "$C5F" rev-parse HEAD)"
RC=0
OUT="$(GIT_AUTHOR_NAME=oracle GIT_AUTHOR_EMAIL=oracle@example.invalid \
  GIT_COMMITTER_NAME=oracle GIT_COMMITTER_EMAIL=oracle@example.invalid \
  bash "$APPLY" --target "$C5F" --tag v1.1.0 \
  --source "$SRC" --layers core,tooling,stack/nope 2>&1)" || RC=$?
[ "$RC" -ne 0 ] || fail "applyunknown/exit" "expected a non-zero exit"
assert_contains "applyunknown/names-layer" "layer 'stack/nope' does not exist at v1.1.0" "$OUT"
assert_eq "applyunknown/head-unchanged" "$BEFORE5F" "$(git -C "$C5F" rev-parse HEAD)"
assert_eq "applyunknown/branch" main "$(git -C "$C5F" symbolic-ref --short HEAD)"
assert_eq "applyunknown/tree-clean" "" "$(git -C "$C5F" status --porcelain)"

# --- case 5h: apply.sh directly, explicit --layers with a glob / invalid char --
# One shared charset check for both routes, before any write or branch switch;
# an unquoted `*` must never reach the per-layer loop, where it would expand
# against the working directory.
for variant in "glob|core,tooling,stack/*" 'badchar|core,tooling,stack/ja$va' "empty|core,,tooling"; do
  vname="${variant%%|*}"; vset="${variant#*|}"
  CH="$(fresh_consumer "apply$vname")"
  BEFOREH="$(git -C "$CH" rev-parse HEAD)"
  RC=0
  OUT="$(GIT_AUTHOR_NAME=oracle GIT_AUTHOR_EMAIL=oracle@example.invalid \
    GIT_COMMITTER_NAME=oracle GIT_COMMITTER_EMAIL=oracle@example.invalid \
    bash "$APPLY" --target "$CH" --tag v1.1.0 --source "$SRC" --layers "$vset" 2>&1)" || RC=$?
  [ "$RC" -ne 0 ] || fail "apply$vname/exit" "expected a non-zero exit"
  assert_contains "apply$vname/says-invalid" "invalid layer set" "$OUT"
  assert_eq "apply$vname/head-unchanged" "$BEFOREH" "$(git -C "$CH" rev-parse HEAD)"
  assert_eq "apply$vname/branch" main "$(git -C "$CH" symbolic-ref --short HEAD)"
  assert_eq "apply$vname/tree-clean" "" "$(git -C "$CH" status --porcelain)"
  assert_eq "apply$vname/layers-line" "core,tooling" "$(layers_line "$CH")"
done

# --- case 5g: apply.sh directly, --layers may still drop a layer -----------
# The dropped-layer refusal is deliberately not applied to the explicit flag.
C5G="$(fresh_consumer applydrop)"
RC=0
OUT="$(GIT_AUTHOR_NAME=oracle GIT_AUTHOR_EMAIL=oracle@example.invalid \
  GIT_COMMITTER_NAME=oracle GIT_COMMITTER_EMAIL=oracle@example.invalid \
  bash "$APPLY" --target "$C5G" --tag v1.1.0 \
  --source "$SRC" --layers core 2>&1)" || RC=$?
[ "$RC" -eq 0 ] || fail "applydrop/output" "apply.sh output: $OUT"
assert_eq "applydrop/layers-line" "core" "$(layers_line "$C5G")"

# --- apply.sh, the sync entry point (VEN-SYNC-2, VEN-SYNC-3, VEN-SEAM-13) ----------------------
# run_apply <consumer-dir> [extra apply.sh args...] -- sets OUT and RC; the identity apply.sh's commit needs is
# passed inline, as the real sync entry point does.
run_apply() {
  local dir="$1"; shift
  RC=0
  OUT="$(GIT_AUTHOR_NAME=oracle GIT_AUTHOR_EMAIL=oracle@example.invalid \
    GIT_COMMITTER_NAME=oracle GIT_COMMITTER_EMAIL=oracle@example.invalid \
    bash "$APPLY" --target "$dir" --tag v1.1.0 --source "$SRC" "$@" 2>&1)" || RC=$?
}

# case 6: a re-sync from the pin v1.0.0 -- own branch, one commit, nothing pushed, in-range notes printed oldest first
C6="$(fresh_consumer apply)"
REMOTE6="$WORK_DIR/remote6.git"
git init -q --bare "$REMOTE6"
git -C "$C6" remote add origin "file://$REMOTE6"
BEFORE6="$(git -C "$C6" rev-parse HEAD)"
run_apply "$C6"
assert_eq "apply/exit" 0 "$RC"
assert_eq "apply/branch" "chore/agent-core-v1.1.0" "$(git -C "$C6" symbolic-ref --short HEAD)"
assert_eq "apply/one-commit" 1 "$(git -C "$C6" rev-list --count "$BEFORE6"..HEAD)"
MSG6="$(git -C "$C6" log -1 --format=%B)"
assert_contains "apply/commit-subject" "chore: sync agent-core instructions to v1.1.0" "$MSG6"
assert_contains "apply/commit-pin" "Pin: v1.0.0 -> v1.1.0" "$MSG6"
assert_contains "apply/commit-layers" "Layers: core,tooling" "$MSG6"
assert_eq "apply/nothing-pushed" "" "$(git -C "$REMOTE6" for-each-ref)"
assert_eq "apply/tree-clean-after-commit" "" "$(git -C "$C6" status --porcelain)"
NOTES_BEGIN="=== agent-core adoption notes ==="
NOTES_END="=== end agent-core adoption notes ==="
assert_contains "adoption/begin-marker" "$NOTES_BEGIN" "$OUT"
assert_contains "adoption/end-marker" "$NOTES_END" "$OUT"
assert_contains "adoption/v1.0.5-in-range" "note text of v1.0.5" "$OUT"
assert_contains "adoption/v1.1.0-in-range-inclusive" "note text of v1.1.0" "$OUT"
assert_absent "adoption/pin-itself-excluded" "note text of v1.0.0" "$OUT"
assert_absent "adoption/beyond-tag-excluded" "note text of v1.2.0" "$OUT"
ORDER6="$(printf '%s\n' "$OUT" | awk -v b="$NOTES_BEGIN" -v e="$NOTES_END" '
  $0 == b { printf "B "; next } $0 == e { printf "E "; next }
  /^note text of / { printf "%s ", $4 }')"
assert_eq "adoption/order-oldest-first-between-markers" "B v1.0.5 v1.1.0 E " "$ORDER6"

# case 7: an idempotent re-press (the pin already equals the tag) commits nothing and prints no notes block
BEFORE7="$(git -C "$C6" rev-parse HEAD)"
run_apply "$C6"
assert_eq "repress/exit" 0 "$RC"
assert_eq "repress/no-commit" "$BEFORE7" "$(git -C "$C6" rev-parse HEAD)"
assert_absent "repress/no-notes-block" "$NOTES_BEGIN" "$OUT"

# case 7b (VEN-SEAM-13, VEN-SYNC-22): a caller reporting for a bump MR names the earlier pin itself; the range starts
# there and is printed without a commit. An empty pin means no range.
AGENT_CORE_REPORT_FROM=v1.0.5 run_apply "$C6"
assert_eq "report/exit" 0 "$RC"
assert_eq "report/no-commit" "$BEFORE7" "$(git -C "$C6" rev-parse HEAD)"
assert_contains "report/begin-marker" "$NOTES_BEGIN" "$OUT"
assert_contains "report/in-range" "note text of v1.1.0" "$OUT"
assert_absent "report/given-pin-excluded" "note text of v1.0.5" "$OUT"
AGENT_CORE_REPORT_FROM= run_apply "$C6"
assert_eq "report/empty-pin-exit" 0 "$RC"
assert_absent "report/empty-pin-no-notes-block" "$NOTES_BEGIN" "$OUT"
# TLS-1, VEN-SYNC-22: the restart notice lists what merging the branch into the given commit would change.
C7B="$(fresh_consumer restart)"
BASE7B="$(git -C "$C7B" rev-parse HEAD)"
run_apply "$C7B"
mkdir -p "$C7B/.claude/tooling/hooks"
echo hook > "$C7B/.claude/tooling/hooks/x.cjs"
git -C "$C7B" add -A
git -C "$C7B" "${GIT_ID[@]}" commit -q -m hook
AGENT_CORE_REPORT_FROM=v1.0.0 AGENT_CORE_REPORT_BASE="$BASE7B" run_apply "$C7B"
assert_eq "report-restart/exit" 0 "$RC"
assert_contains "report-restart/lists-file" "- .claude/tooling/hooks/x.cjs" "$OUT"
# the same on a git before 2.38, which has no `merge-tree --write-tree`
mkdir -p "$WORK_DIR/old-git"
cat > "$WORK_DIR/old-git/git" <<'STUB'
#!/bin/sh
case " $* " in *" merge-tree --write-tree "*) : > "$OLD_GIT_HIT"; exit 128 ;; esac
exec "$REAL_GIT" "$@"
STUB
chmod +x "$WORK_DIR/old-git/git"
REAL_GIT="$(command -v git)" OLD_GIT_HIT="$WORK_DIR/old-git/hit" PATH="$WORK_DIR/old-git:$PATH" \
  AGENT_CORE_REPORT_FROM=v1.0.0 AGENT_CORE_REPORT_BASE="$BASE7B" run_apply "$C7B"
assert_eq "report-restart-old-git/exit" 0 "$RC"
[ -e "$WORK_DIR/old-git/hit" ] || fail "report-restart-old-git/stub" "the stub never refused merge-tree --write-tree"
assert_contains "report-restart-old-git/lists-file" "- .claude/tooling/hooks/x.cjs" "$OUT"

# case 8: a first vendor (no previous pin) prints no notes block either
C8="$WORK_DIR/consumer-first"
mkdir -p "$C8"
git init -q -b main "$C8"
echo seed > "$C8/README.md"
git -C "$C8" add -A
git -C "$C8" "${GIT_ID[@]}" commit -q -m seed
run_apply "$C8" --layers core,tooling
assert_eq "first/exit" 0 "$RC"
assert_eq "first/layers-line" "core,tooling" "$(layers_line "$C8")"
assert_absent "first/no-notes-block" "$NOTES_BEGIN" "$OUT"

# case 9: a dirty working tree is refused before the branch switch, nothing written
C9="$(fresh_consumer dirty)"
echo pending > "$C9/pending.txt"
run_apply "$C9"
[ "$RC" -ne 0 ] || fail "dirty/exit" "expected a non-zero exit"
assert_contains "dirty/says-not-clean" "working tree is not clean" "$OUT"
assert_eq "dirty/branch" main "$(git -C "$C9" symbolic-ref --short HEAD)"

# case 10 (TLS-1): an in-range note containing a line identical to a notes marker is replaced by an OMITTED
# placeholder between the markers; the sync commit itself still lands and apply.sh still exits 0.
cp "$SRC/adoption/v1.0.5.md" "$WORK_DIR/v1.0.5.md.bak"
printf 'text\n%s\nmore\n' "$NOTES_END" > "$SRC/adoption/v1.0.5.md"
C10="$(fresh_consumer omitted)"
BEFORE10="$(git -C "$C10" rev-parse HEAD)"
run_apply "$C10"
assert_eq "omitted/exit" 0 "$RC"
assert_eq "omitted/commit-landed" 1 "$(git -C "$C10" rev-list --count "$BEFORE10"..HEAD)"
assert_contains "omitted/placeholder" "OMITTED" "$OUT"
assert_contains "omitted/begin-marker" "$NOTES_BEGIN" "$OUT"
assert_absent "omitted/note-text-not-spliced" "more" "$OUT"
cp "$WORK_DIR/v1.0.5.md.bak" "$SRC/adoption/v1.0.5.md"

# --- drift guard: apply.sh's AGENT_CORE_LAYERS validation duplicates the one in
# sync-instructions.sh (it cannot share code, see apply.sh). The charset
# pattern, the refusal wording and the excluded top-level directory list must
# stay identical; variable names are normalised, layout is not (same line
# breaks in both copies keeps the extraction a plain grep).
# validation_facts <script> — prints the compared lines, variable names unified.
validation_facts() {
  grep -F -e "*[!A-Za-z0-9_/.,-]*|,*|*,|*,,*)" \
    -e "ERROR: invalid layer set" -e "such as core,tooling,stack/java" \
    -e "drops layer(s) this repository already" -e '"vendors: $DROPPED_LAYERS' \
    -e "never remove them. Current set" \
    -e "does not exist at" -e "Layers shipped at" \
    -e "core|tooling|stack|.claude|adoption|docs|scripts|tests) continue" "$1" \
    | sed -e 's/EXPLICIT_LAYERS/SET/g; s/ENV_LAYERS/SET/g' \
          -e 's/LAYERS_LINE_NORM/CUR/g; s/CURRENT_LAYERS/CUR/g' \
          -e 's/^[[:space:]]*//; s/[[:space:]]*\\$//'
}
REAL_SYNC="${DRIFT_SYNC:-$REPO_ROOT/tooling/sync-instructions.sh}"
REAL_APPLY="${DRIFT_APPLY:-$REPO_ROOT/tooling/apply.sh}"
FACTS_SYNC="$(validation_facts "$REAL_SYNC")"
FACTS_APPLY="$(validation_facts "$REAL_APPLY")"
[ "$(printf '%s\n' "$FACTS_SYNC" | grep -c .)" -ge 9 ] || fail "drift/extraction" "expected at least 9 compared lines from sync-instructions.sh -- got: $FACTS_SYNC"
assert_eq "drift/validation-lockstep" "$FACTS_SYNC" "$FACTS_APPLY"
# apply.sh has ONE shared charset step for --layers and AGENT_CORE_LAYERS, and
# it sits before the shipped-layer check (a second copy on only one route, or a
# check after the loop, is the defect this guards against). Line numbers via grep -n.
CHARSET_LINES="$(grep -nF -e "*[!A-Za-z0-9_/.,-]*|,*|*,|*,,*)" "$REAL_APPLY" | cut -d: -f1)"
SHIPPED_LINE="$(grep -nF -e "does not exist at" "$REAL_APPLY" | head -n1 | cut -d: -f1)"
assert_eq "drift/apply-single-charset-step" 1 "$(printf '%s\n' "$CHARSET_LINES" | grep -c .)"
[ -n "$CHARSET_LINES" ] && [ -n "$SHIPPED_LINE" ] && [ "$CHARSET_LINES" -lt "$SHIPPED_LINE" ] \
  || fail "drift/apply-charset-before-shipped" "charset check line '$CHARSET_LINES' must precede the shipped-layer check line '$SHIPPED_LINE'"
# Both files must also be valid UTF-8 (the refusal text carries an em dash).
for f in "$REAL_SYNC" "$REAL_APPLY"; do
  iconv -f UTF-8 -t UTF-8 "$f" >/dev/null 2>&1 || fail "drift/utf8" "$f is not valid UTF-8"
done

# --- CRLF manifest (a Windows checkout with autocrlf): the recorded source, tag and layer set are read without the
# trailing CR, so the set is reproduced (VEN-LREQ-10, VEN-SYNC-7). Both entry points.
crlf_consumer() {
  local dir
  dir="$(fresh_consumer "$1")"
  printf '# source: file://%s\r\n# tag: v1.0.0\r\n# layers: core,tooling\r\n' "$SRC" > "$dir/.claude/instructions.yml"
  git -C "$dir" add -A >/dev/null 2>&1
  git -C "$dir" "${GIT_ID[@]}" commit -q -m crlf >/dev/null 2>&1 || true
  printf '%s' "$dir"
}
C10="$(crlf_consumer crlf-sync)"
run_sync "$C10"
assert_eq "crlf-sync/exit" 0 "$RC"
assert_contains "crlf-sync/reports-new-layer" "New layer -- stack/extra" "$OUT"
assert_eq "crlf-sync/layers-line" "core,tooling" "$(layers_line "$C10" | tr -d '\r')"
C11="$(crlf_consumer crlf-apply)"
run_apply "$C11"
assert_eq "crlf-apply/exit" 0 "$RC"
MSG11="$(git -C "$C11" log -1 --format=%B)"
assert_eq "crlf-apply/pin-line-exact" 1 "$(printf '%s\n' "$MSG11" | grep -cx 'Pin: v1.0.0 -> v1.1.0')"
assert_eq "crlf-apply/layers-line-exact" 1 "$(printf '%s\n' "$MSG11" | grep -cx 'Layers: core,tooling')"
C12="$(crlf_consumer crlf-apply-explicit)"
run_apply "$C12" --layers core,tooling,stack/extra
assert_eq "crlf-apply-explicit/exit" 0 "$RC"
assert_eq "crlf-apply-explicit/layers-line" 1 "$(git -C "$C12" log -1 --format=%B | grep -cx 'Layers: core,tooling,stack/extra')"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT assertion(s)" >&2
  exit 1
fi
echo "OK: sync layer argument -- flag and variable adopt a layer in one commit (the variable also through an old sync script and the target apply.sh), a dropping or unknown set is refused untouched, no argument unchanged"
