#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Fast oracle for VEN-WIRE-4 (agent-core Task #948, part of Issue #946): the managed block's jobs and the
# spliced layer fragments always use a declared stage, and a run never writes a .gitlab-ci.yml where one is
# undeclared.
#
# THE DEFECT: with the consumer owning jobs but no `stages:` key, the block used `test` and emitted no
# `stages:`, while every layer fragment stays on `verify` - GitLab then creates no pipeline at all. Because
# the fragments sit INSIDE the managed block, only the consumer's content may decide the stage plan.
#
# Why this file exists next to tests/vendoring-bootstrap.test.sh: that one drives a real install (CI-proven,
# minutes locally). This one extracts the REAL functions from bootstrap.sh by anchor (never a hand-copied
# lookalike, the technique of tests/bootstrap-gitlab-ci-crlf.test.sh) and runs wire_gitlab_ci() and
# preflight_ci_stages() against scratch consumers with the REAL stack/docs and stack/ui-web fragments read with
# `git show HEAD:<path>` from this repository. Seconds, no network.
#
# Proving the reproduction red on older code: BOOTSTRAP_SH=<an older bootstrap.sh> bash tests/bootstrap-ci-stage-plan.test.sh
# (plan_ci_stages / ci_declared_stages / preflight_ci_stages are extracted only when present, so an older
# script still loads and the cases then fail on what it writes).
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-WIRE-4 (own content without stages: the block declares them; own stages: kept and a missing fragment stage refused, except the built-in .pre and .post which are never refused; repeated runs identical)
#   VEN-WIRE-14 (a top-level include: without stages: - the block writes no stages: key and warns)
#   TOOL-PHOOK-5 (a seeded project hook never flips the stage plan between runs)
#   TOOL-TEST-16 (the weakened-tests fragment names no stage and asks for no job the file lacks)
# Needs bash, git, awk. Usage: bash tests/bootstrap-ci-stage-plan.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"
[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-ci-stage-plan-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] && return 0; fail "$1" "expected \"$2\", got \"$3\""; }
assert_has() { case "$3" in *"$2"*) return 0 ;; esac; fail "$1" "expected to contain \"$2\" - got: $3"; }
assert_same_file() { cmp -s "$2" "$3" && return 0; fail "$1" "$3 differs from $2"; }

# --- extraction of the real functions -------------------------------------------------------------------
extract_fn() { # <anchor> <outfile> <required|optional>
  local anchor="$1" outfile="$2" mode="$3" start end
  start="$(grep -n -F -x "$anchor" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
  if [ -z "$start" ]; then
    [ "$mode" = optional ] && return 0
    echo "ERROR: could not locate '$anchor' in $BOOTSTRAP_SH - has it been reshaped?" >&2; exit 1
  fi
  end="$(awk -v s="$start" 'NR > s && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
  [ -n "$end" ] || { echo "ERROR: could not locate the end of '$anchor'" >&2; exit 1; }
  sed -n "${start},${end}p" "$BOOTSTRAP_SH" >> "$outfile"
  printf '\n' >> "$outfile"
}
FNS="$WORK_DIR/fns.sh"
: > "$FNS"
# CI_BEGIN .. ci_strip_managed_block (markers, strip_managed_block, ci_strip_managed_block)
MARK_START="$(grep -n -F -x 'CI_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$MARK_START" ] || { echo "ERROR: could not locate CI_BEGIN in $BOOTSTRAP_SH" >&2; exit 1; }
CS_START="$(grep -n -F -x 'ci_strip_managed_block() {' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$CS_START" ] || { echo "ERROR: could not locate ci_strip_managed_block()" >&2; exit 1; }
CS_END="$(awk -v s="$CS_START" 'NR > s && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
sed -n "${MARK_START},${CS_END}p" "$BOOTSTRAP_SH" > "$FNS"
extract_fn 'ci_declared_stages() {' "$FNS" optional
extract_fn 'detect_ci_stage() {' "$FNS" required
extract_fn 'ci_content_without_project_hooks() {' "$FNS" required
extract_fn 'plan_ci_stages() {' "$FNS" optional
extract_fn 'ci_fragment_stages() {' "$FNS" optional
extract_fn 'preflight_ci_stages() {' "$FNS" optional
extract_fn 'seed_ci_project_hooks() {' "$FNS" required
extract_fn 'wire_gitlab_ci() {' "$FNS" required

# Real fragments of the layers named in the Issue: docs and ui-web (all on stage verify).
FRAG_PATHS=(stack/docs/ci/docs-facts.yml stack/ui-web/ci/ui-web-screenshots.yml stack/ui-web/ci/ui-web-stylelint.yml stack/ui-web/ci/ui-web-tokens.yml)
FRAG_LAYERS=(stack/docs stack/ui-web stack/ui-web stack/ui-web)
HOOKS=(.ui-web-screenshots-project .ui-web-screenshots-release-project .ui-web-stylelint-project .ui-web-tokens-project)
for p in "${FRAG_PATHS[@]}"; do
  git -C "$REPO_ROOT" cat-file -e "HEAD:$p" 2>/dev/null || { echo "ERROR: fragment $p missing at HEAD" >&2; exit 1; }
done

# run_fn <target> <function> [with-fragments=1]; stdout+stderr in OUT, exit code in RC.
run_fn() {
  local target="$1" fn="$2" frags="${3:-1}"
  RC=0
  OUT="$(TARGET="$target" TAG=HEAD SOURCE_REPO="$REPO_ROOT" WITH_FRAGS="$frags" FN="$fn" \
    FRAG_PATHS_S="${FRAG_PATHS[*]}" FRAG_LAYERS_S="${FRAG_LAYERS[*]}" HOOKS_S="${HOOKS[*]}" \
    bash -c '
      set -eu
      . "'"$FNS"'"
      CI_FRAGMENT_PATHS=(); CI_FRAGMENT_LAYERS=(); CI_PROJECT_HOOKS=()
      if [ "$WITH_FRAGS" = 1 ]; then
        read -r -a CI_FRAGMENT_PATHS <<<"$FRAG_PATHS_S"
        read -r -a CI_FRAGMENT_LAYERS <<<"$FRAG_LAYERS_S"
        read -r -a CI_PROJECT_HOOKS <<<"$HOOKS_S"
      fi
      "$FN"
    ' 2>&1)" || RC=$?
}

# Stages the file declares (first top-level stages: list) and stages its jobs use, one per line, sorted unique.
declared_of() { awk '
  { sub(/\r$/, "") }
  /^stages:[[:space:]]*\[/ { l=$0; sub(/^stages:[[:space:]]*\[/, "", l); sub(/\].*$/, "", l); n=split(l, a, ","); for (i=1;i<=n;i++) { gsub(/[ \t]/, "", a[i]); if (a[i] != "") print a[i] } exit }
  /^stages:[[:space:]]*$/ { inb=1; next }
  inb && /^[[:space:]]*-/ { s=$0; sub(/^[[:space:]]*-[[:space:]]*/, "", s); sub(/[[:space:]]*#.*$/, "", s); print s; next }
  inb && /^[[:space:]]*#/ { next }
  inb && /^[^[:space:]]/ { inb=0 }' "$1" | sort -u; }
used_of() { awk '{ sub(/\r$/, "") } /^[[:space:]]+stage:[[:space:]]*/ { s=$0; sub(/^[[:space:]]+stage:[[:space:]]*/, "", s); sub(/[[:space:]]*#.*$/, "", s); print s }' "$1" | sort -u; }
# Every used stage is declared, or is one of GitLab's defaults when the file has no stages: key at all.
undeclared_of() { # <file> -> used stages that are not declared (empty = valid)
  local f="$1" declared used
  declared="$(declared_of "$f")"
  [ -n "$declared" ] || declared="$(printf 'build\ntest\ndeploy\n.pre\n.post')"
  # GitLab's own `.pre` and `.post` exist in every pipeline and are never listed in a `stages:` key, so a job
  # in either (the shipped image-build jobs sit in `.pre`) is never an undeclared stage.
  used="$(used_of "$f" | grep -vxE '\.pre|\.post' || true)"
  comm -23 <(printf '%s\n' "$used") <(printf '%s\n' "$declared" | sort -u) | tr '\n' ' '
}

OWN_JOB='my-own-job:\n  stage: build\n  script:\n    - echo mine\n'
OWN_JOB_NO_STAGE='my-own-job:\n  script:\n    - echo mine\n'
NO_STAGES_BLOCK_STALE='# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>\nstages:\n  - verify\n\ninstructions-drift:\n  stage: verify\n  script:\n    - echo old\n# <<< agent-core managed block (bootstrap.sh) <<<\n'

new_target() { local d="$WORK_DIR/$1"; mkdir -p "$d"; printf '%b' "$2" > "$d/.gitlab-ci.yml"; printf '%s' "$d"; }

# --- Case 1 (THE REPRODUCTION): own job, no stages:, layers docs + ui-web ----------------------------------
T="$(new_target c1 "$OWN_JOB")"
run_fn "$T" preflight_ci_stages 1; assert_eq "no stages: key: preflight passes" "0" "$RC"
run_fn "$T" wire_gitlab_ci; assert_eq "no stages: key: run 1 exits 0" "0" "$RC"
cp "$T/.gitlab-ci.yml" "$WORK_DIR/c1.run1"
assert_eq "no stages: key: the block declares stages: with verify" "1" "$(declared_of "$T/.gitlab-ci.yml" | grep -cx verify || true)"
assert_eq "no stages: key: every job stage is declared" "" "$(undeclared_of "$T/.gitlab-ci.yml")"
assert_eq "no stages: key: build, test, verify, deploy declared (jobs without a stage: stay valid)" "build deploy test verify" "$(declared_of "$T/.gitlab-ci.yml" | tr '\n' ' ' | sed 's/ $//')"
assert_eq "no stages: key: the two fixed jobs run in verify" "2" "$(awk '/^(instructions-drift|sync-instructions):/ { j=1; next } /^[^ #]/ { j=0 } j && /^  stage: verify$/ { n++ } END { print n+0 }' "$T/.gitlab-ci.yml")"
assert_eq "no stages: key: a single stages: key" "1" "$(grep -c '^stages:' "$T/.gitlab-ci.yml" || true)"
run_fn "$T" wire_gitlab_ci; cp "$T/.gitlab-ci.yml" "$WORK_DIR/c1.run2"
run_fn "$T" wire_gitlab_ci; cp "$T/.gitlab-ci.yml" "$WORK_DIR/c1.run3"
assert_same_file "no stages: key: run 2 writes the same file as run 1" "$WORK_DIR/c1.run1" "$WORK_DIR/c1.run2"
assert_same_file "no stages: key: run 3 writes the same file as run 1" "$WORK_DIR/c1.run1" "$WORK_DIR/c1.run3"
assert_eq "no stages: key: the seeded project hooks never flip the plan (TOOL-PHOOK-5)" "4" "$(grep -c '^\.ui-web-.*-project:' "$T/.gitlab-ci.yml" || true)"

# The same consumer starting from a previous run's block (stages: verify only, stale): converges to the same plan.
T="$(new_target c1b "$OWN_JOB$NO_STAGES_BLOCK_STALE")"
run_fn "$T" wire_gitlab_ci
assert_eq "own job plus a stale verify-only block: every job stage is declared" "" "$(undeclared_of "$T/.gitlab-ci.yml")"
assert_eq "own job plus a stale verify-only block: verify declared" "1" "$(declared_of "$T/.gitlab-ci.yml" | grep -cx verify || true)"

# --- Case 2: own job without any stage:, no stages: key ------------------------------------------------------
T="$(new_target c2 "$OWN_JOB_NO_STAGE")"
run_fn "$T" wire_gitlab_ci
assert_eq "own job without a stage: every stage used is declared" "" "$(undeclared_of "$T/.gitlab-ci.yml")"
assert_eq "own job without a stage: test is declared (GitLab's implicit stage for that job)" "1" "$(declared_of "$T/.gitlab-ci.yml" | grep -cx test || true)"

# --- Case 3: own stages: with verify - the key is never edited --------------------------------------------------
OWN_STAGES='stages:\n  - build\n  - verify\n  - ship\n\nmy-own-job:\n  stage: build\n  script:\n    - echo mine\n'
T="$(new_target c3 "$OWN_STAGES")"
run_fn "$T" preflight_ci_stages 1; assert_eq "own stages with verify: preflight passes" "0" "$RC"
run_fn "$T" wire_gitlab_ci; cp "$T/.gitlab-ci.yml" "$WORK_DIR/c3.run1"
assert_eq "own stages with verify: the consumer's list is untouched" "build ship verify" "$(declared_of "$T/.gitlab-ci.yml" | tr '\n' ' ' | sed 's/ $//')"
assert_eq "own stages with verify: a single stages: key" "1" "$(grep -c '^stages:' "$T/.gitlab-ci.yml" || true)"
assert_eq "own stages with verify: the fixed jobs run in verify" "2" "$(awk '/^(instructions-drift|sync-instructions):/ { j=1; next } /^[^ #]/ { j=0 } j && /^  stage: verify$/ { n++ } END { print n+0 }' "$T/.gitlab-ci.yml")"
assert_eq "own stages with verify: every job stage is declared" "" "$(undeclared_of "$T/.gitlab-ci.yml")"
run_fn "$T" wire_gitlab_ci; assert_same_file "own stages with verify: run 2 writes the same file" "$WORK_DIR/c3.run1" "$T/.gitlab-ci.yml"

# --- Case 4: own stages: WITHOUT verify and fragments - refused before any write ----------------------------------
OWN_STAGES_NO_VERIFY='stages:\n  - build\n  - test\n\nmy-own-job:\n  stage: build\n  script:\n    - echo mine\n'
T="$(new_target c4 "$OWN_STAGES_NO_VERIFY")"
cp "$T/.gitlab-ci.yml" "$WORK_DIR/c4.before"
run_fn "$T" preflight_ci_stages 1
assert_eq "own stages without verify plus fragments: refused" "1" "$RC"
assert_has "own stages without verify plus fragments: names the stage" "'verify'" "$OUT"
assert_has "own stages without verify plus fragments: names the fix" "Add 'verify' to that 'stages:' list" "$OUT"
assert_has "own stages without verify plus fragments: says nothing was written" "written nothing" "$OUT"
assert_same_file "own stages without verify plus fragments: the file is untouched" "$WORK_DIR/c4.before" "$T/.gitlab-ci.yml"
run_fn "$T" preflight_ci_stages 0
assert_eq "own stages without verify and no fragments: not refused" "0" "$RC"
# inline list form
T="$(new_target c4b 'stages: [build, test]\nmy-own-job:\n  script: [a]\n')"
run_fn "$T" preflight_ci_stages 1
assert_eq "own inline stages without verify plus fragments: refused" "1" "$RC"

# --- Case 4c: GitLab built-in stages .pre and .post are never refused; any other undeclared stage still is ---
# (VEN-WIRE-4) Synthetic fragments in a scratch source repo: the real layer fragments all sit on verify.
SRC_SCRATCH="$WORK_DIR/stage-src"
mkdir -p "$SRC_SCRATCH"
git -C "$SRC_SCRATCH" init -q
git -C "$SRC_SCRATCH" config core.autocrlf false
for st in pre post foo; do
  case "$st" in pre) real=.pre ;; post) real=.post ;; *) real=foo ;; esac
  mkdir -p "$SRC_SCRATCH/stack/x/ci"
  printf "x-job-%s:\n  stage: %s\n  script:\n    - echo x\n" "$st" "$real" > "$SRC_SCRATCH/stack/x/ci/$st.yml"
done
GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.local GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.local git -C "$SRC_SCRATCH" add -A
GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.local GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.local git -C "$SRC_SCRATCH" commit -q -m frags
run_stage_frag() { # <target> <fragment file name under stack/x/ci>
  RC=0
  OUT="$(TARGET="$1" TAG=HEAD SOURCE_REPO="$SRC_SCRATCH" FRAG="stack/x/ci/$2" bash -c '
      set -eu
      . "'"$FNS"'"
      CI_FRAGMENT_PATHS=("$FRAG"); CI_FRAGMENT_LAYERS=(stack/x); CI_PROJECT_HOOKS=()
      preflight_ci_stages
    ' 2>&1)" || RC=$?
}
T="$(new_target c4c "$OWN_STAGES_NO_VERIFY")"
cp "$T/.gitlab-ci.yml" "$WORK_DIR/c4c.before"
run_stage_frag "$T" pre.yml
assert_eq "fragment on .pre with an own stages: lacking it: accepted" "0" "$RC"
run_stage_frag "$T" post.yml
assert_eq "fragment on .post with an own stages: lacking it: accepted" "0" "$RC"
assert_same_file "fragments on .pre/.post: the file is untouched" "$WORK_DIR/c4c.before" "$T/.gitlab-ci.yml"
run_stage_frag "$T" foo.yml
assert_eq "fragment on an undeclared foo stage: still refused" "1" "$RC"
assert_has "undeclared foo stage: names the stage" "'foo'" "$OUT"
assert_has "undeclared foo stage: names the fix" "Add 'foo' to that 'stages:' list" "$OUT"
assert_has "undeclared foo stage: says nothing was written" "written nothing" "$OUT"
assert_same_file "undeclared foo stage: the file is untouched" "$WORK_DIR/c4c.before" "$T/.gitlab-ci.yml"

# --- Case 5: comment-only content, and no file at all - exactly stages: verify -----------------------------------
T="$(new_target c5 '# just a note\n')"
run_fn "$T" wire_gitlab_ci; cp "$T/.gitlab-ci.yml" "$WORK_DIR/c5.run1"
assert_eq "comment-only content: stages is exactly verify" "verify" "$(declared_of "$T/.gitlab-ci.yml" | tr '\n' ' ' | sed 's/ $//')"
assert_eq "comment-only content: every job stage is declared" "" "$(undeclared_of "$T/.gitlab-ci.yml")"
run_fn "$T" wire_gitlab_ci; run_fn "$T" wire_gitlab_ci
assert_same_file "comment-only content: run 3 writes the same file as run 1" "$WORK_DIR/c5.run1" "$T/.gitlab-ci.yml"
T="$WORK_DIR/c5b"; mkdir -p "$T"
run_fn "$T" wire_gitlab_ci
assert_eq "no file: stages is exactly verify" "verify" "$(declared_of "$T/.gitlab-ci.yml" | tr '\n' ' ' | sed 's/ $//')"

# --- Case 6 (VEN-WIRE-14): a top-level include: and no stages: - a stages: here would REPLACE the included list ---
INC='include:\n  - local: ci/stages.yml\n\nmy-own-job:\n  script:\n    - echo mine\n'
T="$(new_target c6 "$INC")"
run_fn "$T" preflight_ci_stages 1; assert_eq "include without stages: preflight passes" "0" "$RC"
run_fn "$T" wire_gitlab_ci 1; assert_eq "include without stages: exits 0" "0" "$RC"
cp "$T/.gitlab-ci.yml" "$WORK_DIR/c6.run1"
assert_eq "include without stages: the block writes no stages: key" "0" "$(grep -c '^stages:' "$T/.gitlab-ci.yml" || true)"
assert_eq "include without stages: the fixed jobs run in test" "2" "$(awk '/^(instructions-drift|sync-instructions):/ { j=1; next } /^[^ #]/ { j=0 } j && /^  stage: test$/ { n++ } END { print n+0 }' "$T/.gitlab-ci.yml")"
assert_eq "include without stages: exactly one warning line" "1" "$(printf '%s\n' "$OUT" | grep -c 'WARNING' || true)"
assert_has "include without stages: the warning names the fragment stage" "verify" "$(printf '%s\n' "$OUT" | grep 'WARNING' || true)"
run_fn "$T" wire_gitlab_ci 1; run_fn "$T" wire_gitlab_ci 1
assert_same_file "include without stages: run 3 writes the same file as run 1" "$WORK_DIR/c6.run1" "$T/.gitlab-ci.yml"
T="$(new_target c6b "$INC")"
run_fn "$T" wire_gitlab_ci 0
assert_eq "include without stages and no fragments: no warning" "0" "$(printf '%s\n' "$OUT" | grep -c 'WARNING' || true)"
assert_eq "include without stages and no fragments: no stages: key" "0" "$(grep -c '^stages:' "$T/.gitlab-ci.yml" || true)"
# an include next to the consumer's own stages: key keeps the stages: rule
T="$(new_target c6c "include:\n  - local: x.yml\n\n$OWN_STAGES")"
run_fn "$T" wire_gitlab_ci 1
assert_eq "include next to an own stages:: the key is kept, one stages: key" "1" "$(grep -c '^stages:' "$T/.gitlab-ci.yml" || true)"
assert_eq "include next to an own stages:: no warning" "0" "$(printf '%s\n' "$OUT" | grep -c 'WARNING' || true)"

# .pre and .post exist in every pipeline: the include: warning asks nobody to declare them
T="$(new_target c4d "$INC")"
for st in pre post; do
  RC=0
  OUT="$(TARGET="$T" TAG=HEAD SOURCE_REPO="$SRC_SCRATCH" FRAG="stack/x/ci/$st.yml" bash -c '
      set -eu
      . "'"$FNS"'"
      CI_FRAGMENT_PATHS=("$FRAG"); CI_FRAGMENT_LAYERS=(stack/x); CI_PROJECT_HOOKS=()
      wire_gitlab_ci
    ' 2>&1)" || RC=$?
  warned="$(printf '%s\n' "$OUT" | grep 'WARNING' || true)"
  assert_eq "include without stages, a fragment on .$st: the warning names the stage of the block alone" "declare: test" "${warned##*must }"
done

# --- Case 7 (TOOL-TEST-16): the fragment of tooling-weakened-tests asks the project for no stage and no job ------------------
TOOL_FRAGS=(core/ci/container-image-build.yml tooling/ci/weakened-tests.yml)
WEB_FRAGS=(core/ci/container-image-build.yml tooling/ci/weakened-tests.yml stack/ui-web/ci/ui-web-image.yml stack/ui-web/ci/ui-web-screenshots.yml)
for p in "${TOOL_FRAGS[@]}" "${WEB_FRAGS[@]}"; do
  git -C "$REPO_ROOT" cat-file -e "HEAD:$p" 2>/dev/null || { echo "ERROR: fragment $p missing at HEAD" >&2; exit 1; }
done
# The top-level keys a file names in `extends:` and `needs:` that it does not define (empty = GitLab finds each).
unknown_names_of() { awk '
  { sub(/\r$/, "") }
  /^[^[:space:]#]/ && /:/ { k=$0; sub(/:.*$/, "", k); defined[k]=1 }
  /^[[:space:]]+(extends|needs):/ { s=$0; sub(/^[[:space:]]+(extends|needs):[[:space:]]*/, "", s); sub(/[[:space:]]*#.*$/, "", s); gsub(/[][,"\047]/, " ", s); n=split(s, a, " "); for (i=1;i<=n;i++) named[a[i]]=1 }
  END { for (n in named) if (!(n in defined)) print n }' "$1" | sort | tr '\n' ' '; }
stage_of() { awk -v job="$2" '{ sub(/\r$/, "") } /^[^[:space:]#]/ { on = ($0 == job ":") } on && /^  stage: / { sub(/^  stage: /, ""); print; exit }' "$1"; }
weakened_block() { awk '{ sub(/\r$/, "") } /^[^[:space:]#]/ { on = ($0 == "tooling-weakened-tests:") } on && /^  / { print }' "$1"; }

check_weakened() { # <label> <target> <expected stage>
  local label="$1" f="$2/.gitlab-ci.yml" want="$3"
  assert_eq "$label: every job extends and needs only jobs of the file" "" "$(unknown_names_of "$f")"
  assert_eq "$label: every stage used is declared" "" "$(undeclared_of "$f")"
  assert_eq "$label: the hidden job has the stage of the drift job" "$want $want" "$(stage_of "$f" .agent-core-stage) $(stage_of "$f" instructions-drift)"
  assert_has "$label: the weakened-tests job takes its stage from it" "  extends: [.agent-core-stage]" "$(weakened_block "$f")"
  assert_eq "$label: the weakened-tests job names no stage" "" "$(weakened_block "$f" | grep '^  stage:' || true)"
  assert_eq "$label: the fragment is copied byte for byte" "$(git -C "$REPO_ROOT" show HEAD:tooling/ci/weakened-tests.yml | tr -d '\r')" \
    "$(awk '/^# --- CI fragment from layer .tooling./ { on=1; next } /^# (---|<<<)/ { on=0 } on' "$f" | tr -d '\r')"
}
use_frags() { FRAG_PATHS=("$@"); FRAG_LAYERS=("${FRAG_PATHS[@]%%/ci/*}"); }

use_frags "${TOOL_FRAGS[@]}"; HOOKS=()
T="$(new_target c7 "$OWN_STAGES_NO_VERIFY")"
run_fn "$T" preflight_ci_stages 1; assert_eq "core,tooling, own stages without verify: not refused" "0" "$RC"
run_fn "$T" wire_gitlab_ci; assert_eq "core,tooling, own stages without verify: written" "0" "$RC"
check_weakened "core,tooling, own stages without verify" "$T" test
assert_eq "core,tooling, own stages without verify: the list is untouched" "build test" "$(declared_of "$T/.gitlab-ci.yml" | tr '\n' ' ' | sed 's/ $//')"
T="$(new_target c7b "$OWN_JOB_NO_STAGE")"
run_fn "$T" wire_gitlab_ci
check_weakened "core,tooling, default stages" "$T" verify
T="$(new_target c7c "$INC")"
run_fn "$T" preflight_ci_stages 1; assert_eq "core,tooling, include without stages: preflight passes" "0" "$RC"
run_fn "$T" wire_gitlab_ci
check_weakened_include="$(printf '%s\n' "$OUT" | grep 'WARNING' || true)"
assert_eq "core,tooling, include without stages: the warning names the stage the jobs use" "declare: test" "${check_weakened_include##*must }"
assert_eq "core,tooling, include without stages: the jobs run in test" "test test" "$(stage_of "$T/.gitlab-ci.yml" .agent-core-stage) $(stage_of "$T/.gitlab-ci.yml" instructions-drift)"
assert_eq "core,tooling, include without stages: every job extends and needs only jobs of the file" "" "$(unknown_names_of "$T/.gitlab-ci.yml")"

use_frags "${WEB_FRAGS[@]}"; HOOKS=(.ui-web-image-build-project .ui-web-screenshots-project .ui-web-screenshots-release-project)
T="$(new_target c7d "$OWN_STAGES")"
run_fn "$T" preflight_ci_stages 1; assert_eq "web layer: preflight passes" "0" "$RC"
run_fn "$T" wire_gitlab_ci
check_weakened "web layer" "$T" verify
T="$(new_target c7e "$OWN_STAGES_NO_VERIFY")"
run_fn "$T" preflight_ci_stages 1
assert_eq "web layer without verify: its own stage is still refused" "1" "$RC"
assert_has "web layer without verify: names the stage" "'verify'" "$OUT"
T="$(new_target c7f "$INC")"
run_fn "$T" wire_gitlab_ci
warned="$(printf '%s\n' "$OUT" | grep 'WARNING' || true)"
assert_eq "web layer behind an include: the warning names the stage of the block and those of the fragments" "declare: test verify" "${warned##*must }"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: bootstrap-ci-stage-plan.test.sh - own jobs without stages: get verify and a declared list, an own stages: is kept and a missing fragment stage refused before any write, comment-only content gets stages: verify, and runs 2 and 3 write the same file as run 1"
