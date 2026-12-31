#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the bootstrap.sh contract documented as facts in docs/vendoring/ (agent-core Task #781, parent
# Issue #766). Drives the REAL bootstrap.sh against scratch consumers and a scratch clone of this repository
# used as --source (so a --source with uncommitted edits, an unnamespaced CI fragment or an unseedable
# template can be arranged without touching this working tree). Three kinds of case:
#
#   Part A - argument and preflight refusals, each before anything is written into the target (a real run
#     that fails early costs seconds).
#   Part B - small pieces of the real script extracted by anchor (the technique tests/bootstrap-mcp-json.test.sh
#     uses, never a hand-copied lookalike): the effective layer set, the manifest read, the toolchain
#     preflight under an empty PATH, the CI stage choice, the seeding guards.
#   Part C - real end-to-end runs: a consumer that already owns files and wiring (A), the same consumer
#     re-run without --layers (A2), the same consumer with its stack layers dropped (A4), and a minimal fresh
#     consumer with the default source URL (B), and one consumer with a job but no stages: key, run three times (C).
#     A real run vendors ~300 files in batches per layer, so
#     only a handful are made.
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-WIRE-9 (run A: merged with node, a non-canonical entry left untouched and reported, own keys kept; the refusal of a non-object file is checked in tests/bootstrap-target-resolution.test.sh)
#   VEN-BOOT-3 (Part A: a missing --target/--tag, a missing target directory, an unknown argument, -h)
#   VEN-BOOT-4 (Part B: core and tooling are always effective; Part C: --layers names stack layers only)
#   VEN-BOOT-5 (Part B and run A2: an omitted or empty --layers reads the manifest's set)
#   VEN-BOOT-6 (run A4: an explicit --layers is the full set and prunes a layer left out)
#   VEN-BOOT-7 (Part A: a tag that does not exist, a layer empty at the tag)
#   VEN-BOOT-9 (runs A and B: userinfo stripped, the origin remote never used)
#   VEN-BOOT-12 (Part B: every missing tool reported in one pass, curl only warned about)
#   VEN-BOOT-13 (Part A: half-deleted markers, a consumer job of a managed name, a fragment key collision)
#   VEN-BOOT-14 (Part A: an unnamespaced runnable job, a duplicate top-level key across fragments)
#   VEN-BOOT-15 (run A: read from the tag's git objects, from a dirty source, core/ stripped, tooling/commands relocated)
#   VEN-BOOT-16 (run A: the manifest verifies with sha256sum -c --strict)
#   VEN-BOOT-17 (run A2: a re-run at the same tag changes no byte)
#   VEN-SEED-1 (run A: an existing destination is left untouched)
#   VEN-SEED-3 (run A and Part B: header and fill-in preamble dropped from seeded copies)
#   VEN-SEED-4 (runs A and B: CLAUDE.md written as a fixed import, an existing one never merged)
#   VEN-SEED-5 (Part B: an absent template is skipped silently, a malformed one with a warning)
#   VEN-SEED-6 (run A: no seeded file is listed in the manifest)
#   VEN-WIRE-2 (runs A and B: the managed block, its two fixed jobs, consumer jobs untouched)
#   VEN-WIRE-3 (runs A and A4: layer fragments spliced verbatim in layer order, dropped with the layer)
#   VEN-WIRE-4 (Part A: a fragment stage the consumer's stages: lacks is refused; Part B; runs A, B and C: the stage of the block's jobs, the stages: it declares, repeated runs identical)
#   VEN-WIRE-6 (run A: the .gitattributes block lines)
#   VEN-WIRE-7 (run A: the six .gitignore entries)
#   VEN-WIRE-8 (run A: consumer .gitignore and .gitattributes content kept)
#   VEN-WIRE-12 (run A: notification and model keys defaulted only when absent)
#   VEN-ROW-1, VEN-ROW-3, VEN-ROW-4 (run A: the mod's folder, its headers and loadability, no role seeding)
#   VEN-ROW-2 (run A: listed in the manifest; run A4: a file that left the source is removed)
#   VEN-ROW-5 (Part A: a mod folder the previous sync did not write is refused before any write)
#   VEN-ROW-8 (runs A and A4: a mod switched off stays off, neither settings file has the choice changed)
#   VEN-ROW-10, VEN-ROW-11 (run A4: our old status line key removed and reported; run B: never added)
#   TOOL-PHOOK-5 (run C: seeded hooks never flip the stage plan, runs 2 and 3 repeat run 1)
#   VEN-SEAM-11 (runs A, A2 and A4: a missing project-owned CI hook seeded once, never again)
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core-coreutils CI job.
# Needs bash, git, node and GNU coreutils (sha256sum --strict) on PATH; no network.
#
# Usage: bash tests/vendoring-bootstrap.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
# GNU coreutils: BusyBox sha256sum has no --strict, which VEN-BOOT-16 is about.
# Captured first, never piped to `grep -q`: with pipefail the early-closing reader made this a flaky SIGPIPE red.
SHA_VERSION_TEXT="$(sha256sum --version 2>&1 || true)"
case "$SHA_VERSION_TEXT" in *GNU*) true ;; *) false ;; esac \
  || { echo "ERROR: GNU coreutils sha256sum required (the manifest is checked with sha256sum -c --strict)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/vendoring-bootstrap-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "unexpectedly has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }
assert_file() { [ -e "$2" ] || fail "$1" "missing: $2"; }
assert_no_file() { [ ! -e "$2" ] || fail "$1" "unexpectedly present: $2"; }
# count_line <file> <exact line> -> how many lines of the file are exactly that
count_line() { grep -cxF -- "$2" "$1" || true; }
jsget() { node -e 'const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const v = eval(process.argv[2]); process.stdout.write(v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));' "$1" "$2"; }
# snap <dir> -> a content fingerprint of every file but .git
snap() { ( cd "$1" && find . -path ./.git -prune -o -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum ); }
layers_of() { awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$1/.claude/instructions.yml"; }
GIT_ID=(-c user.name=oracle -c user.email=oracle@example.invalid -c commit.gpgsign=false -c core.autocrlf=false)

# The real marker text, read from the script itself.
eval "$(grep -E '^(CI_BEGIN|CI_END)=' "$BOOTSTRAP_SH")"
[ -n "${CI_BEGIN:-}" ] && [ -n "${CI_END:-}" ] || { echo "ERROR: CI_BEGIN/CI_END not found in bootstrap.sh" >&2; exit 1; }

# --- the scratch --source: a clone of this repository (HEAD), its origin carrying credentials, one core file
# edited WITHOUT being committed (VEN-BOOT-15: the tag's contents are read, never the checked-out files).
SRC="$WORK_DIR/src"
git clone -q --no-hardlinks "$REPO_ROOT" "$SRC" 2>/dev/null
git -C "$SRC" remote set-url origin "https://tok:secret@ci.example.invalid/leak.git"
printf '\nDIRTY-MARKER-never-vendored\n' >> "$SRC/core/manifesto.md"

# run_bs <target> <source> [bootstrap args...] -> OUT, RC (stdout and stderr together)
run_bs() {
  local target="$1" source="$2"; shift 2
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$target" --source "$source" --tag HEAD "$@" 2>&1)" || RC=$?
}
# empty_dir <name> -> a fresh empty directory under WORK_DIR, path in $D
empty_dir() { D="$WORK_DIR/$1"; rm -rf "$D"; mkdir -p "$D"; }

# ================================ Part A - refusals before any write =======================================
empty_dir a-usage
USAGE_T="$D"
OUT="$(bash "$BOOTSTRAP_SH" 2>&1)" && RC=0 || RC=$?
assert_eq "VEN-BOOT-3 no arguments: exit" "1" "$RC"
assert_has "VEN-BOOT-3 no arguments: names --target" "$OUT" "ERROR: --target is required"
OUT="$(bash "$BOOTSTRAP_SH" --target "$USAGE_T" 2>&1)" && RC=0 || RC=$?
assert_eq "VEN-BOOT-3 no --tag: exit" "1" "$RC"
assert_has "VEN-BOOT-3 no --tag: names --tag" "$OUT" "ERROR: --tag is required"
OUT="$(bash "$BOOTSTRAP_SH" --target "$WORK_DIR/does-not-exist" --tag HEAD 2>&1)" && RC=0 || RC=$?
assert_eq "VEN-BOOT-3 missing target directory: exit" "1" "$RC"
assert_has "VEN-BOOT-3 missing target directory: message" "$OUT" "ERROR: target repo not found"
OUT="$(bash "$BOOTSTRAP_SH" --target "$USAGE_T" --tag HEAD --source "$SRC" --no-such-flag 2>&1)" && RC=0 || RC=$?
assert_eq "VEN-BOOT-3 unknown argument: exit" "1" "$RC"
assert_has "VEN-BOOT-3 unknown argument: message" "$OUT" "ERROR: unknown argument: --no-such-flag"
OUT="$(bash "$BOOTSTRAP_SH" -h 2>&1)" && RC=0 || RC=$?
assert_eq "VEN-BOOT-3 -h: exit" "0" "$RC"
assert_has "VEN-BOOT-3 -h: prints the usage block" "$OUT" "Usage:"
assert_eq "VEN-BOOT-3 nothing written by any of those" "" "$(ls -A "$USAGE_T")"

# VEN-BOOT-7: a tag that does not exist, and a layer that is empty at the tag - nothing written.
empty_dir a-tag
OUT="$(bash "$BOOTSTRAP_SH" --target "$D" --source "$SRC" --tag no-such-tag-v9 2>&1)" && RC=0 || RC=$?
assert_eq "VEN-BOOT-7 unknown tag: exit" "1" "$RC"
assert_has "VEN-BOOT-7 unknown tag: message" "$OUT" "tag 'no-such-tag-v9' not found"
assert_eq "VEN-BOOT-7 unknown tag: nothing written" "" "$(ls -A "$D")"
empty_dir a-layer
run_bs "$D" "$SRC" --layers stack/no-such-layer
assert_eq "VEN-BOOT-7 empty layer: exit" "1" "$RC"
assert_has "VEN-BOOT-7 empty layer: message" "$OUT" "ERROR: layer 'stack/no-such-layer' is empty (or does not exist) at tag HEAD"
assert_eq "VEN-BOOT-7 empty layer: nothing written" "" "$(ls -A "$D")"

# VEN-BOOT-13: hard stops that leave the target untouched.
# half-deleted block in each of the three wired files
for f in .gitlab-ci.yml .gitattributes .gitignore; do
  empty_dir "a-half-$f"
  printf 'own-line\n%s\nstuff inside a block nobody closed\n' "$CI_BEGIN" > "$D/$f"
  BEFORE="$(cat "$D/$f")"
  run_bs "$D" "$SRC"
  assert_eq "VEN-BOOT-13 $f with a begin marker and no end marker: exit" "1" "$RC"
  assert_has "VEN-BOOT-13 $f half block: message" "$OUT" "has the agent-core begin marker but no end marker"
  assert_eq "VEN-BOOT-13 $f half block: file untouched" "$BEFORE" "$(cat "$D/$f")"
  assert_no_file "VEN-BOOT-13 $f half block: no .claude written" "$D/.claude"
done
# a consumer job of a managed name outside the block
for job in instructions-drift sync-instructions .agent-core-stage; do
  empty_dir "a-own-$job"
  printf '%s:\n  script:\n    - echo mine\n' "$job" > "$D/.gitlab-ci.yml"
  run_bs "$D" "$SRC"
  assert_eq "VEN-BOOT-13 own $job job: exit" "1" "$RC"
  assert_has "VEN-BOOT-13 own $job job: message" "$OUT" "already defines its own '$job' job outside the"
  assert_no_file "VEN-BOOT-13 own $job job: no .claude written" "$D/.claude"
done
# a fragment top-level key colliding with a key the consumer defines outside the block
empty_dir a-own-fragment-key
printf 'docs-facts-check:\n  script:\n    - echo mine\n' > "$D/.gitlab-ci.yml"
run_bs "$D" "$SRC" --layers stack/docs
assert_eq "VEN-BOOT-13 own fragment key: exit" "1" "$RC"
assert_has "VEN-BOOT-13 own fragment key: message" "$OUT" "already defines its own top-level 'docs-facts-check' key"
assert_no_file "VEN-BOOT-13 own fragment key: no .claude written" "$D/.claude"
# VEN-WIRE-4: the consumer's own stages: list lacks a stage a fragment uses (every fragment is on verify)
empty_dir a-stage-undeclared
printf 'stages:\n  - build\n  - test\n\nmy-own-job:\n  stage: build\n  script:\n    - echo mine\n' > "$D/.gitlab-ci.yml"
cp "$D/.gitlab-ci.yml" "$WORK_DIR/a-stage-undeclared.before"
run_bs "$D" "$SRC" --layers stack/docs
assert_eq "VEN-WIRE-4 undeclared fragment stage: exit" "1" "$RC"
assert_has "VEN-WIRE-4 undeclared fragment stage: names the stage" "$OUT" "uses stage 'verify'"
assert_has "VEN-WIRE-4 undeclared fragment stage: names the fix" "$OUT" "Add 'verify' to that 'stages:' list"
assert_no_file "VEN-WIRE-4 undeclared fragment stage: no .claude written" "$D/.claude"
assert_eq "VEN-WIRE-4 undeclared fragment stage: the consumer file is untouched" "$(cat "$WORK_DIR/a-stage-undeclared.before")" "$(cat "$D/.gitlab-ci.yml")"

# TOOL-TEST-16: an own stages: without verify and the layers core,tooling alone - no fragment asks for a stage of its own
empty_dir a-stage-tooling
printf 'stages:\n  - build\n  - test\n\nmy-own-job:\n  stage: build\n  script:\n    - echo mine\n' > "$D/.gitlab-ci.yml"
run_bs "$D" "$SRC" --layers core,tooling
assert_eq "TOOL-TEST-16 own stages without verify, core,tooling: exit" "0" "$RC"
assert_eq "TOOL-TEST-16 the hidden job, the drift job and no other stage line name test" ".agent-core-stage instructions-drift sync-instructions" \
  "$(awk '/^[^ #]/ { job = $0; sub(/:.*/, "", job) } /^  stage: test$/ { print job }' "$D/.gitlab-ci.yml" | tr '\n' ' ' | sed 's/ $//')"
assert_eq "TOOL-TEST-16 no job runs in verify" "0" "$(grep -c '^  stage: verify$' "$D/.gitlab-ci.yml" || true)"

# VEN-ROW-5: a mod folder the previous sync did not write is never taken over - without a manifest, and with one
# that lists no file under it.
for case_name in no-manifest unlisted; do
  empty_dir "a-mod-$case_name"
  mkdir -p "$D/.claude/skills/agent-row"
  printf 'mine\n' > "$D/.claude/skills/agent-row/mine.md"
  [ "$case_name" = no-manifest ] || printf '# layers: core,tooling\nabc  .claude/manifesto.md\n' > "$D/.claude/instructions.yml"
  SNAP_MOD="$(snap "$D")"
  run_bs "$D" "$SRC"
  assert_eq "VEN-ROW-5 $case_name: exit" "1" "$RC"
  assert_has "VEN-ROW-5 $case_name: names the folder" "$OUT" ".claude/skills/agent-row already exists"
  assert_has "VEN-ROW-5 $case_name: names the way out" "$OUT" "Rename your folder"
  assert_eq "VEN-ROW-5 $case_name: nothing written" "$SNAP_MOD" "$(snap "$D")"
done

# VEN-ROW-5: a dangling symlink of the mod's name is refused the same way. A shell that cannot make one skips, loudly.
empty_dir a-mod-symlink
mkdir -p "$D/.claude/skills"
ln -s "$D/no-such-target" "$D/.claude/skills/agent-row" 2>/dev/null || true
if [ -L "$D/.claude/skills/agent-row" ]; then
  run_bs "$D" "$SRC"
  assert_eq "VEN-ROW-5 dangling symlink: exit" "1" "$RC"
  assert_has "VEN-ROW-5 dangling symlink: names the folder" "$OUT" ".claude/skills/agent-row already exists"
  assert_eq "VEN-ROW-5 dangling symlink: nothing written" "" "$(find "$D" -type f)"
else
  echo "SKIP: VEN-ROW-5 dangling symlink case - this shell cannot create a symbolic link"
fi

# VEN-BOOT-14: fragments refused in the preflight. A second scratch source carries the bad fragments.
SRC2="$WORK_DIR/src-frag"
git clone -q --no-hardlinks "$SRC" "$SRC2" 2>/dev/null
printf 'bad-job:\n  script:\n    - echo not namespaced\n' > "$SRC2/stack/java/ci/zz-unnamespaced.yml"
git -C "$SRC2" add -A
git -C "$SRC2" "${GIT_ID[@]}" commit -q -m "unnamespaced runnable job"
empty_dir a-unnamespaced
run_bs "$D" "$SRC2" --layers stack/java
assert_eq "VEN-BOOT-14 unnamespaced runnable job: exit" "1" "$RC"
assert_has "VEN-BOOT-14 unnamespaced runnable job: names the job" "$OUT" "defines job 'bad-job', which is not namespaced"
assert_no_file "VEN-BOOT-14 unnamespaced runnable job: no .claude written" "$D/.claude"
git -C "$SRC2" rm -q -f stack/java/ci/zz-unnamespaced.yml
printf '.zz-hidden:\n  variables: {}\n' > "$SRC2/stack/java/ci/zz-dup-1.yml"
printf '.zz-hidden:\n  variables: {}\n' > "$SRC2/stack/java/ci/zz-dup-2.yml"
git -C "$SRC2" add -A
git -C "$SRC2" "${GIT_ID[@]}" commit -q -m "duplicate hidden job across fragments"
empty_dir a-duplicate-key
run_bs "$D" "$SRC2" --layers stack/java
assert_eq "VEN-BOOT-14 duplicate top-level key: exit" "1" "$RC"
assert_has "VEN-BOOT-14 duplicate top-level key: message" "$OUT" "top-level key(s) defined by more than one layer CI fragment"
assert_has "VEN-BOOT-14 duplicate top-level key: names the key" "$OUT" ".zz-hidden"
assert_no_file "VEN-BOOT-14 duplicate top-level key: no .claude written" "$D/.claude"

# ================================ Part B - pieces of the real script =======================================
# extract <start line> <end line> -> the lines of bootstrap.sh from the first line equal to <start line> through
# the first following line equal to <end line> (literal comparison: awk -v would reinterpret backslashes)
extract() { awk -v s="$1" -v e="$2" '$0 == s { on = 1 } on { print } on && $0 == e { exit }' "$BOOTSTRAP_SH"; }

# VEN-BOOT-4: the effective layer set - core and tooling always, requested layers after, deduplicated.
EFFECTIVE_SNIPPET="$WORK_DIR/effective.sh"
extract 'LAYERS_EFFECTIVE="core,tooling"' 'LAYERS="$LAYERS_EFFECTIVE"' > "$EFFECTIVE_SNIPPET"
[ -s "$EFFECTIVE_SNIPPET" ] || { echo "ERROR: could not extract the effective-layer snippet from bootstrap.sh" >&2; exit 1; }
effective_of() { LAYERS="$1" bash -c 'set -euo pipefail; . "$1"; printf "%s" "$LAYERS"' _ "$EFFECTIVE_SNIPPET"; }
assert_eq "VEN-BOOT-4 no layers" "core,tooling" "$(effective_of "")"
assert_eq "VEN-BOOT-4 core alone still brings tooling" "core,tooling" "$(effective_of "core")"
assert_eq "VEN-BOOT-4 tooling,core deduplicated into the fixed order" "core,tooling" "$(effective_of "tooling,core")"
assert_eq "VEN-BOOT-4 explicit core,tooling plus a stack layer" "core,tooling,stack/java" "$(effective_of "core,tooling,stack/java")"
assert_eq "VEN-BOOT-4 a repeated layer and an empty entry" "core,tooling,stack/java,stack/modules" "$(effective_of "stack/java,,stack/modules,stack/java,core")"

# VEN-BOOT-5: an omitted or empty --layers reads the manifest's `# layers:` line; an explicit value wins.
MANIFEST_SNIPPET="$WORK_DIR/manifest-read.sh"
extract 'if [ -z "$LAYERS" ] && [ -f "$MANIFEST_ABS" ]; then' 'fi' > "$MANIFEST_SNIPPET"
[ -s "$MANIFEST_SNIPPET" ] || { echo "ERROR: could not extract the manifest-read snippet from bootstrap.sh" >&2; exit 1; }
printf '# source: x\n# tag: v1\n# layers: core,tooling,stack/java\nabc  .claude/a.md\n' > "$WORK_DIR/m.yml"
manifest_layers() { LAYERS="$1" MANIFEST_ABS="$WORK_DIR/m.yml" MANIFEST_REL=.claude/instructions.yml bash -c 'set -euo pipefail; . "$1"; printf "%s" "$LAYERS"' _ "$MANIFEST_SNIPPET" | tail -n 1; }
assert_eq "VEN-BOOT-5 omitted --layers reads the manifest" "core,tooling,stack/java" "$(manifest_layers "")"
assert_eq "VEN-BOOT-5 an explicit --layers wins over the manifest" "stack/modules" "$(manifest_layers "stack/modules")"

# VEN-BOOT-12: every missing tool in one pass, curl only a warning, nothing installed.
PREFLIGHT_SNIPPET="$WORK_DIR/preflight.sh"
extract 'MISSING_TOOLS=0' 'preflight_tools' > "$PREFLIGHT_SNIPPET"
[ -s "$PREFLIGHT_SNIPPET" ] || { echo "ERROR: could not extract the toolchain preflight from bootstrap.sh" >&2; exit 1; }
EMPTY_PATH_DIR="$WORK_DIR/no-tools"
mkdir -p "$EMPTY_PATH_DIR"
RC=0
OUT="$(PATH="$EMPTY_PATH_DIR" TARGET=/nowhere "$BASH" -c '. "$1"' _ "$PREFLIGHT_SNIPPET" 2>&1)" || RC=$?
assert_eq "VEN-BOOT-12 all tools missing: exit" "1" "$RC"
for tool in git bash sha256sum node; do
  assert_eq "VEN-BOOT-12 $tool reported on its own line" "1" "$(printf '%s\n' "$OUT" | grep -c "^ERROR: missing prerequisite: $tool — " || true)"
done
assert_has "VEN-BOOT-12 one exit for the whole set" "$OUT" "ERROR: 4 prerequisite(s) missing"
assert_has "VEN-BOOT-12 curl only warned about" "$OUT" "WARNING: missing (not fatal): curl"
assert_lacks "VEN-BOOT-12 curl is not counted as a missing prerequisite" "$OUT" "missing prerequisite: curl"
assert_has "VEN-BOOT-12 nothing is installed" "$OUT" "never installs anything itself"
STUB_TOOLS="$WORK_DIR/stub-tools"
mkdir -p "$STUB_TOOLS"
for tool in git bash sha256sum node; do printf '#!/bin/sh\nexit 0\n' > "$STUB_TOOLS/$tool"; chmod +x "$STUB_TOOLS/$tool"; done
RC=0
OUT="$(PATH="$STUB_TOOLS" TARGET=/nowhere "$BASH" -c '. "$1"' _ "$PREFLIGHT_SNIPPET" 2>&1)" || RC=$?
assert_eq "VEN-BOOT-12 only curl missing: the run continues" "0" "$RC"
assert_has "VEN-BOOT-12 only curl missing: warned" "$OUT" "WARNING: missing (not fatal): curl"
printf '#!/bin/sh\nexit 0\n' > "$STUB_TOOLS/curl"; chmod +x "$STUB_TOOLS/curl"
OUT="$(PATH="$STUB_TOOLS" TARGET=/nowhere "$BASH" -c '. "$1"' _ "$PREFLIGHT_SNIPPET" 2>&1)" || true
assert_eq "VEN-BOOT-12 nothing missing: silent" "" "$OUT"

# VEN-WIRE-4: the stage the managed block's jobs run in.
STAGE_FN="$WORK_DIR/stage.sh"
{ extract 'ci_declared_stages() {' '}'; extract 'detect_ci_stage() {' '}'; } > "$STAGE_FN"
[ -s "$STAGE_FN" ] || { echo "ERROR: could not extract detect_ci_stage() from bootstrap.sh" >&2; exit 1; }
stage_of() { printf '%b' "$1" > "$WORK_DIR/stage-in.yml"; bash -c '. "$1"; detect_ci_stage "$2"' _ "$STAGE_FN" "$WORK_DIR/stage-in.yml"; }
assert_eq "VEN-WIRE-4 verify wins when the consumer has it" "verify" "$(stage_of 'stages: [build, test, verify]\nx:\n  script: [a]\n')"
assert_eq "VEN-WIRE-4 test when there is no verify" "test" "$(stage_of 'stages:\n  - build\n  - test\n')"
assert_eq "VEN-WIRE-4 the first stage when neither is there" "build" "$(stage_of 'stages:\n  - build\n  - deploy\n')"
assert_eq "VEN-WIRE-4 no stages key: the helper falls back to verify, the stage the fragments use" "verify" "$(stage_of 'x:\n  script: [a]\n')"
assert_eq "VEN-WIRE-4 an inline list is read in full" "build deploy" "$(printf '%b' 'stages: [build, deploy]\n' > "$WORK_DIR/stage-in.yml"; bash -c '. "$1"; ci_declared_stages "$2"' _ "$STAGE_FN" "$WORK_DIR/stage-in.yml" | tr '\n' ' ' | sed 's/ $//')"

# VEN-SEED-3 / VEN-SEED-5: the seeding functions on hand-built targets.
SEED_FNS="$WORK_DIR/seed-fns.sh"
{ extract 'seed_project_file() {' '}'; extract 'seed_agents_md() {' '}'; extract 'seed_role_project_patterns() {' '}'; } > "$SEED_FNS"
grep -q '^seed_agents_md() {$' "$SEED_FNS" && grep -q '^seed_role_project_patterns() {$' "$SEED_FNS" \
  || { echo "ERROR: could not extract the seeding functions from bootstrap.sh" >&2; exit 1; }
# seed_agents_md derives the seeded text with tooling/layer-roles.cjs read from the pinned tag (the one boundary
# definition shared with the size budget, SCR-3), so the hand-built targets get a one-file tag to read it from.
SEED_SRC="$WORK_DIR/seed-src"
mkdir -p "$SEED_SRC/tooling"
git init -q -b main "$SEED_SRC"
cp "$REPO_ROOT/tooling/layer-roles.cjs" "$SEED_SRC/tooling/layer-roles.cjs"
git -C "$SEED_SRC" add tooling/layer-roles.cjs
git -C "$SEED_SRC" "${GIT_ID[@]}" commit -q -m seed-source
run_seed() { # <target> <function> [args...] -> OUT (stdout+stderr), RC
  local t="$1"; shift
  RC=0
  OUT="$(TARGET="$t" SOURCE_REPO="$SEED_SRC" TAG=HEAD bash -c '. "$1"; shift; "$@"' _ "$SEED_FNS" "$@" 2>&1)" || RC=$?
}
HDR='<!-- VENDORED from agent-core@v0.0.0 — do not edit here; open a task in agent-core -->'
# absent templates: silent, nothing written
empty_dir seed-none
run_seed "$D" seed_role_project_patterns coder
assert_eq "VEN-SEED-5 absent role template: silent" "" "$OUT"
assert_no_file "VEN-SEED-5 absent role template: nothing seeded" "$D/.claude/skills/coder/project_patterns.md"
run_seed "$D" seed_agents_md
assert_eq "VEN-SEED-5 absent AGENTS.md template: silent" "" "$OUT"
assert_no_file "VEN-SEED-5 absent AGENTS.md template: nothing seeded" "$D/.claude/AGENTS.md"
# malformed templates: a warning, never a broken file
empty_dir seed-bad
mkdir -p "$D/.claude/templates/project_patterns"
printf '%s\n# Coder — Project Patterns (TEMPLATE)\nonly a preamble, no section\n' "$HDR" > "$D/.claude/templates/project_patterns/coder.md"
printf '%s\n# <project> Guidelines\nno standalone rule line anywhere\n' "$HDR" > "$D/.claude/templates/AGENTS.md"
run_seed "$D" seed_role_project_patterns coder
assert_has "VEN-SEED-5 role template without H1 plus ##: warning" "$OUT" "WARNING: .claude/templates/project_patterns/coder.md has no H1 + '##' section"
assert_no_file "VEN-SEED-5 role template without H1 plus ##: not seeded" "$D/.claude/skills/coder/project_patterns.md"
run_seed "$D" seed_agents_md
assert_has "VEN-SEED-5 AGENTS.md template without a standalone ---: warning" "$OUT" "has no standalone '---' preamble boundary"
assert_no_file "VEN-SEED-5 AGENTS.md template without a standalone ---: not seeded" "$D/.claude/AGENTS.md"
# well-formed templates: header, preamble and the (TEMPLATE) suffix dropped, the body kept verbatim
empty_dir seed-good
mkdir -p "$D/.claude/templates/project_patterns"
printf '%s\n# Coder — Project Patterns (TEMPLATE)\n\nfill-in preamble line one\nfill-in preamble line two\n\n## Target language\n\nanswer here\n' "$HDR" > "$D/.claude/templates/project_patterns/coder.md"
printf '%s\nhow to use this template\n\n---\n\n# <project> Guidelines\n\nbody line\n' "$HDR" > "$D/.claude/templates/AGENTS.md"
run_seed "$D" seed_role_project_patterns coder
assert_eq "VEN-SEED-3 role patterns: H1 without the suffix, preamble gone, body verbatim" \
  "$(printf '# Coder — Project Patterns\n\n## Target language\n\nanswer here')" "$(cat "$D/.claude/skills/coder/project_patterns.md")"
run_seed "$D" seed_agents_md
assert_eq "VEN-SEED-3 AGENTS.md: everything above the first standalone --- dropped" \
  "$(printf '# <project> Guidelines\n\nbody line')" "$(cat "$D/.claude/AGENTS.md")"
# seed_agents_md takes the seeded text from the tag's own tooling/layer-roles.cjs and from nothing else (SCR-3): a tag
# whose module is a stub printing a marker seeds exactly that marker; a tag without the module refuses and writes nothing.
STUB_SRC="$WORK_DIR/stub-src"
mkdir -p "$STUB_SRC/tooling"
git init -q -b main "$STUB_SRC"
printf '%s\n' "if (process.argv[2] === 'seeded-agents-md') process.stdout.write('STUB-SEEDED\\n');" > "$STUB_SRC/tooling/layer-roles.cjs"
git -C "$STUB_SRC" add tooling/layer-roles.cjs
git -C "$STUB_SRC" "${GIT_ID[@]}" commit -q -m stub-source
empty_dir seed-stub
mkdir -p "$D/.claude/templates"
cp "$WORK_DIR/seed-good/.claude/templates/AGENTS.md" "$D/.claude/templates/AGENTS.md"
RC=0
OUT="$(TARGET="$D" SOURCE_REPO="$STUB_SRC" TAG=HEAD bash -c '. "$1"; seed_agents_md' _ "$SEED_FNS" 2>&1)" || RC=$?
assert_eq "SCR-3 seed_agents_md uses the tag's layer-roles.cjs" "STUB-SEEDED" "$(cat "$D/.claude/AGENTS.md")"
NOMOD_SRC="$WORK_DIR/nomod-src"
mkdir -p "$NOMOD_SRC"
git init -q -b main "$NOMOD_SRC"
printf 'no tooling here\n' > "$NOMOD_SRC/README"
git -C "$NOMOD_SRC" add README
git -C "$NOMOD_SRC" "${GIT_ID[@]}" commit -q -m nomod-source
empty_dir seed-nomod
mkdir -p "$D/.claude/templates"
cp "$WORK_DIR/seed-good/.claude/templates/AGENTS.md" "$D/.claude/templates/AGENTS.md"
RC=0
OUT="$(TARGET="$D" SOURCE_REPO="$NOMOD_SRC" TAG=HEAD bash -c '. "$1"; seed_agents_md' _ "$SEED_FNS" 2>&1)" || RC=$?
assert_eq "SCR-3 seed_agents_md without the module: refused" "1" "$RC"
assert_has "SCR-3 seed_agents_md without the module: names the module" "$OUT" "tooling/layer-roles.cjs is missing"
assert_no_file "SCR-3 seed_agents_md without the module: nothing seeded" "$D/.claude/AGENTS.md"
# seeded with the header stripped, an existing destination untouched (the never-overwrite half of VEN-SEED-1)
printf 'mine\n' > "$D/.claude/AGENTS.md"
run_seed "$D" seed_agents_md
assert_eq "VEN-SEED-1 AGENTS.md: an existing file is byte-for-byte kept" "mine" "$(cat "$D/.claude/AGENTS.md")"
assert_has "VEN-SEED-1 AGENTS.md: reported as left untouched" "$OUT" "already exists — left untouched"

# ================================ Part C - real end-to-end runs ===========================================
# VEN-SYNC-26: apply.sh stages, restores and removes only paths of its SYNC_PATHS, and only what bootstrap.sh
# named as written: a write that is outside the list, or not named, would silently not be committed.
eval "$(grep -E '^SYNC_PATHS=' "$REPO_ROOT/tooling/apply.sh")"
tree_of() { (cd "$1" && find . -path ./.git -prune -o -type f -print0 | xargs -0 -r sha256sum | sed 's/^\([0-9a-f]*\) [ *]\.\//\1\t/' | LC_ALL=C sort); }
assert_written_named() { # <case> <target> <file of written paths>
  local sum path covered sync_path
  while IFS=$'\t' read -r sum path; do
    [ -n "$path" ] || continue
    covered=0
    for sync_path in "${SYNC_PATHS[@]}"; do
      case "$path" in "$sync_path"|"$sync_path"/*) covered=1 ;; esac
    done
    [ "$covered" = 1 ] || fail "VEN-SYNC-26 $1: written inside SYNC_PATHS" "$path"
    assert_eq "VEN-SYNC-26 $1: $path is named as written" "$sum" \
      "$(awk -F'\t' -v p="$path" '$2 == p && $1 != "kept" && $1 != "theirs" { last = $1 } END { print last }' "$3")"
  done <<<"$(tree_of "$2" | LC_ALL=C comm -13 "$WORK_DIR/tree.before" -)"
}

# --- run A: a consumer that already owns files and wiring, vendoring three stack layers from a dirty source.
# The GitLab coordinates are passed as flags: the consumer's own project_params.md below is a one-liner, and
# reading coordinates out of it is not what this file is about.
MCP_FLAGS=(--mcp-host http://gitlab.example.invalid --mcp-project-id 7)
empty_dir run-a
TA="$D"
git init -q -b main "$TA"
mkdir -p "$TA/.claude"
printf 'custom params\n' > "$TA/.claude/project_params.md"
printf 'my own memory\n' > "$TA/CLAUDE.md"
printf 'stages:\n  - build\n  - test\n  - verify\n\nmy-own-job:\n  stage: build\n  script:\n    - echo mine\n' > "$TA/.gitlab-ci.yml"
printf 'node_modules/\n' > "$TA/.gitignore"
printf '*.png binary\n' > "$TA/.gitattributes"
cat > "$TA/.claude/settings.json" <<'JSON'
{
  "customKey": 7,
  "agentPushNotifEnabled": false,
  "model": "sonnet",
  "subagentStatusLine": { "type": "command", "command": "my-own-status.sh" },
  "enabledPlugins": { "agent-row@skills-dir": false },
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/git-bans-guard.cjs\"" } ] }
    ]
  }
}
JSON
printf '{ "enabledPlugins": { "agent-row@skills-dir": false } }\n' > "$TA/.claude/settings.local.json"
cp "$TA/.claude/settings.local.json" "$WORK_DIR/settings.local.before"
tree_of "$TA" > "$WORK_DIR/tree.before"
AGENT_CORE_WRITTEN_FILE="$WORK_DIR/written.a" run_bs "$TA" "$SRC" "${MCP_FLAGS[@]}" --layers stack/modules,stack/docs,stack/java --source-url "https://deploy:s3cret@example.invalid/ac/instructions.git"
assert_eq "run A: exit" "0" "$RC"
[ "$RC" -eq 0 ] || fail "run A output" "$(printf '%s' "$OUT" | tail -n 15)"
OUT_A="$OUT"
MAN_A="$TA/.claude/instructions.yml"
assert_written_named "run A" "$TA" "$WORK_DIR/written.a"

# VEN-BOOT-4: --layers named stack layers only, core and tooling are there anyway
assert_eq "VEN-BOOT-4 manifest records the full effective set" "core,tooling,stack/modules,stack/docs,stack/java" "$(layers_of "$TA")"
assert_file "VEN-BOOT-4 tooling vendored although --layers did not name it" "$TA/.claude/tooling/apply.sh"
# VEN-BOOT-9: userinfo stripped from the recorded URL, the origin remote (with credentials) never used
assert_eq "VEN-BOOT-9 recorded source URL carries no userinfo" "https://example.invalid/ac/instructions.git" \
  "$(awk '/^#[[:space:]]*source:/ { sub(/^#[[:space:]]*source:[[:space:]]*/, ""); print; exit }' "$MAN_A")"
assert_lacks "VEN-BOOT-9 the password is nowhere in the output" "$OUT_A" "s3cret"
assert_eq "VEN-BOOT-9 the password is nowhere in the manifest" "0" "$(grep -c 's3cret\|leak.git' "$MAN_A" || true)"
# VEN-BOOT-15: read from the tag's git objects (the uncommitted edit of the source never arrives), core/ stripped,
# tooling/commands relocated to .claude/commands/
assert_file "VEN-BOOT-15 core/ prefix stripped: .claude/manifesto.md" "$TA/.claude/manifesto.md"
assert_no_file "VEN-BOOT-15 no .claude/core/ directory" "$TA/.claude/core"
assert_eq "VEN-BOOT-15 the dirty edit of the source working copy is not vendored" "0" "$(grep -c 'DIRTY-MARKER' "$TA/.claude/manifesto.md" || true)"
assert_eq "VEN-BOOT-15 the source working copy still has its dirty edit (nothing was checked out over it)" "1" "$(grep -c 'DIRTY-MARKER' "$SRC/core/manifesto.md" || true)"
assert_file "VEN-BOOT-15 tooling/commands/* lands at .claude/commands/" "$TA/.claude/commands/sync-instructions.md"
assert_no_file "VEN-BOOT-15 not under .claude/tooling/commands/" "$TA/.claude/tooling/commands"
assert_file "VEN-BOOT-15 other tooling files keep their path" "$TA/.claude/tooling/instructions-drift.sh"
# VEN-BOOT-16: sha256sum-compatible manifest, header comments, the hashes verify on disk
assert_eq "VEN-BOOT-16 the three header lines" "3" "$(grep -c '^# \(source\|tag\|layers\):' "$MAN_A" || true)"
assert_eq "VEN-BOOT-16 every other line is '<sha256>  <path>'" "0" "$(grep -v '^#' "$MAN_A" | grep -v '^$' | grep -vc -E '^[0-9a-f]{64}  [^ ]+$' || true)"
SUM_RC=0
( cd "$TA" && sha256sum -c --strict .claude/instructions.yml >/dev/null 2>&1 ) || SUM_RC=$?
assert_eq "VEN-BOOT-16 sha256sum -c --strict verifies the manifest" "0" "$SUM_RC"
HASHED="$(grep -v '^#' "$MAN_A" | grep -c '\.claude/manifesto\.md$' || true)"
assert_eq "VEN-BOOT-16 a vendored file is listed" "1" "$HASHED"
# the hash is of the file as it lies on disk, VENDORED header included
assert_eq "VEN-BOOT-16 the vendored copy carries the VENDORED header the hash covers" "1" "$(head -n 1 "$TA/.claude/manifesto.md" | grep -c 'VENDORED from agent-core@HEAD' || true)"
# VEN-SEED-1: the existing project_params.md and CLAUDE.md are left alone
assert_eq "VEN-SEED-1 an existing project_params.md is byte-for-byte kept" "custom params" "$(cat "$TA/.claude/project_params.md")"
assert_has "VEN-SEED-1 reported as left untouched" "$OUT_A" "project file: .claude/project_params.md already exists — left untouched"
# VEN-SEED-4: an existing CLAUDE.md is never merged, a reminder is printed
assert_eq "VEN-SEED-4 an existing CLAUDE.md is kept" "my own memory" "$(cat "$TA/CLAUDE.md")"
assert_has "VEN-SEED-4 the reminder names the import line" "$OUT_A" 'CLAUDE.md already exists — left untouched; add "@.claude/AGENTS.md" to it by hand'
# VEN-SEED-3: seeded copies carry no VENDORED header and no fill-in preamble
assert_eq "VEN-SEED-3 AGENTS.md starts at the contract heading" "# <project> Guidelines" "$(head -n 1 "$TA/.claude/AGENTS.md")"
assert_eq "VEN-SEED-3 AGENTS.md carries no VENDORED header" "0" "$(grep -c 'VENDORED from agent-core' "$TA/.claude/AGENTS.md" || true)"
assert_eq "VEN-SEED-3 a role file loses the (TEMPLATE) suffix" "# Coder — Project Patterns" "$(head -n 1 "$TA/.claude/skills/coder/project_patterns.md")"
assert_eq "VEN-SEED-3 a role file goes from the H1 straight to the first ## section" "1" "$(sed -n 3p "$TA/.claude/skills/coder/project_patterns.md" | grep -c '^## ' || true)"
assert_eq "VEN-SEED-3 a role file carries no VENDORED header" "0" "$(grep -c 'VENDORED from agent-core' "$TA/.claude/skills/coder/project_patterns.md" || true)"
assert_eq "VEN-SEED-3 workflow_overrides.md carries no VENDORED header" "0" "$(grep -c 'VENDORED from agent-core' "$TA/.claude/workflow_overrides.md" || true)"
assert_eq "VEN-SEED-3 .worktreeinclude carries no '# VENDORED' header" "0" "$(grep -c 'VENDORED from agent-core' "$TA/.worktreeinclude" || true)"
# VEN-SEED-6: no seeded file is in the manifest
for seeded in .claude/workflow_overrides.md .claude/project_params.md .claude/AGENTS.md .claude/mcp-gitlab-config.json \
    .claude/module-lifecycle_overrides.md .claude/docs-facts.json .worktreeinclude CLAUDE.md \
    .claude/skills/architect/project_patterns.md .claude/skills/coder/project_patterns.md .claude/skills/tech-writer/project_patterns.md; do
  assert_file "VEN-SEED-6 $seeded exists in the consumer" "$TA/$seeded"
  assert_eq "VEN-SEED-6 $seeded is not in the manifest" "0" "$(awk 'NF >= 2 && $1 !~ /^#/ { print $2 }' "$MAN_A" | grep -cxF "$seeded" || true)"
done
# VEN-WIRE-2: one managed block, the consumer job above it untouched, the two fixed jobs inside
CI_A="$TA/.gitlab-ci.yml"
assert_eq "VEN-WIRE-2 one begin marker" "1" "$(count_line "$CI_A" "$CI_BEGIN")"
assert_eq "VEN-WIRE-2 one end marker" "1" "$(count_line "$CI_A" "$CI_END")"
assert_eq "VEN-WIRE-2 the consumer job is above the block" "1" "$(awk -v b="$CI_BEGIN" '$0 == b { exit } /^my-own-job:/ { n++ } END { print n + 0 }' "$CI_A")"
BLOCK_A="$(awk -v b="$CI_BEGIN" -v e="$CI_END" '$0 == b { on = 1 } on { print } $0 == e { exit }' "$CI_A")"
assert_has "VEN-WIRE-2 instructions-drift job" "$BLOCK_A" "instructions-drift:"
assert_has "VEN-WIRE-2 instructions-drift runs the vendored guard" "$BLOCK_A" "- sh .claude/tooling/instructions-drift.sh"
assert_has "VEN-WIRE-2 sync-instructions job" "$BLOCK_A" "sync-instructions:"
assert_has "VEN-WIRE-2 sync-instructions is manual" "$BLOCK_A" "    - when: manual"
assert_has "VEN-WIRE-2 sync-instructions runs the vendored script" "$BLOCK_A" "- bash .claude/tooling/sync-instructions.sh"
# VEN-WIRE-4 end to end: the consumer's stages list has verify, so the fixed jobs run there and no stages: is added
assert_eq "VEN-WIRE-4 both fixed jobs in the verify stage" "2" "$(printf '%s\n' "$BLOCK_A" | awk '/^(instructions-drift|sync-instructions):/ { j = 1; next } /^[^ #]/ { j = 0 } j && /^  stage: verify$/ { n++ } END { print n + 0 }')"
assert_eq "VEN-WIRE-4 the block adds no stages: key of its own" "1" "$(grep -c '^stages:' "$CI_A" || true)"
# VEN-WIRE-3: fragments of the selected layers in layer order, then file name, each spliced verbatim
EXPECTED_MARKERS=""
for l in core tooling stack/docs stack/java; do
  for f in $(git -C "$SRC" ls-tree --name-only HEAD "$l/ci/" | grep '\.yml$' | LC_ALL=C sort); do
    EXPECTED_MARKERS="$EXPECTED_MARKERS# --- CI fragment from layer '$l': $f (spliced verbatim) ---
"
  done
done
ACTUAL_MARKERS="$(grep '^# --- CI fragment from layer' "$CI_A" || true)"
assert_eq "VEN-WIRE-3 fragment order: layer order, then file name" "$(printf '%s' "$EXPECTED_MARKERS")" "$ACTUAL_MARKERS"
[ -n "$ACTUAL_MARKERS" ] || fail "VEN-WIRE-3 there are fragments to splice" "no fragment marker found"
DOCS_FRAG="$(git -C "$SRC" show HEAD:stack/docs/ci/docs-facts.yml)"
CI_TEXT_A="$(cat "$CI_A")"
assert_has "VEN-WIRE-3 the docs fragment is spliced byte for byte" "$CI_TEXT_A" "$DOCS_FRAG"
# VEN-SEAM-11: the project-owned hook a java fragment extends is seeded once, outside the block, as a no-op
assert_eq "VEN-SEAM-11 .java-verify-project seeded exactly once" "1" "$(grep -c '^\.java-verify-project:' "$CI_A" || true)"
assert_eq "VEN-SEAM-11 seeded outside the managed block" "0" "$(printf '%s\n' "$BLOCK_A" | grep -c '^\.java-verify-project:' || true)"
assert_eq "VEN-SEAM-11 seeded as a no-op variables stub" "1" "$(grep -A1 '^\.java-verify-project:' "$CI_A" | grep -c '^  variables: {}$' || true)"
assert_has "VEN-SEAM-11 reported as seeded" "$OUT_A" "seeded project-owned hook '.java-verify-project' outside the managed block"
# VEN-WIRE-6 / VEN-WIRE-8: the .gitattributes block, the consumer line kept
assert_eq "VEN-WIRE-6 * text=auto eol=lf" "1" "$(count_line "$TA/.gitattributes" '* text=auto eol=lf')"
assert_eq "VEN-WIRE-6 *.sh text eol=lf" "1" "$(count_line "$TA/.gitattributes" '*.sh text eol=lf')"
assert_eq "VEN-WIRE-6 no *.bat line without a .bat file" "0" "$(count_line "$TA/.gitattributes" '*.bat text eol=crlf')"
assert_eq "VEN-WIRE-8 the consumer .gitattributes line is first, unchanged" "*.png binary" "$(head -n 1 "$TA/.gitattributes")"
# VEN-WIRE-7 / VEN-WIRE-8: the six .gitignore entries, the consumer line kept
for entry in '.claude/worktrees/' '.claude/version-check-cache.json' '.claude/.version-check-cache.json.*.tmp' 'temp_md/' '.claude/secrets/' '.claude/agent_config.md'; do
  assert_eq "VEN-WIRE-7 .gitignore entry $entry" "1" "$(count_line "$TA/.gitignore" "$entry")"
done
assert_eq "VEN-WIRE-8 the consumer .gitignore line is first, unchanged" "node_modules/" "$(head -n 1 "$TA/.gitignore")"
# VEN-WIRE-12: notification and model keys defaulted only when absent; the rest of settings.json merged with node
SET_A="$TA/.claude/settings.json"
assert_eq "VEN-WIRE-9 settings: a consumer key survives the merge" "7" "$(jsget "$SET_A" 's.customKey')"
# VEN-WIRE-9: an entry at a non-canonical path (the old .claude/hooks/ one included) is left untouched, never
# migrated or duplicated, and reported; the rest of settings.json is merged around it.
assert_eq "VEN-WIRE-9 settings: one bans-guard entry, not two (the existing one is not duplicated)" "1" "$(jsget "$SET_A" 'JSON.stringify(s.hooks).split("bans-guard.cjs").length - 1')"
assert_has "VEN-WIRE-9 settings: an entry at a non-canonical path is left untouched and reported" "$OUT_A" "left untouched (already wired to a non-canonical path"
assert_eq "VEN-WIRE-9 settings: the old-path entry is still at its old path" "1" "$(jsget "$SET_A" 'JSON.stringify(s.hooks).includes(".claude/hooks/git-bans-guard.cjs") ? 1 : 0')"
assert_eq "VEN-WIRE-9 settings: the other vendored hooks are wired" "1" "$(jsget "$SET_A" 'JSON.stringify(s.hooks).includes(".claude/tooling/hooks/session-hygiene.cjs") ? 1 : 0')"
assert_eq "VEN-WIRE-9 settings: a consumer's own subagentStatusLine command is left alone" "my-own-status.sh" "$(jsget "$SET_A" 's.subagentStatusLine.command')"
assert_eq "VEN-WIRE-12 an explicit false is kept" "false" "$(jsget "$SET_A" 's.agentPushNotifEnabled')"
assert_eq "VEN-WIRE-12 an absent notification key is set to true" "true" "$(jsget "$SET_A" 's.inputNeededNotifEnabled')"
assert_eq "VEN-WIRE-12 a consumer's non-opus model is kept" "sonnet" "$(jsget "$SET_A" 's.model')"
# VEN-ROW-1..4: the shipped mod lands in its own folder under .claude/skills/, listed, loadable, and is no role
MOD_A="$TA/.claude/skills/agent-row"
assert_no_file "VEN-ROW-1 nothing under .claude/tooling/mods/" "$TA/.claude/tooling/mods"
for f in $(git -C "$SRC" ls-tree -r --name-only HEAD tooling/mods/agent-row | sed 's|^tooling/mods/agent-row/||'); do
  assert_file "VEN-ROW-1 $f is vendored into the mod's folder" "$MOD_A/$f"
  assert_eq "VEN-ROW-2 $f is listed in the manifest" "1" "$(awk -v p=".claude/skills/agent-row/$f" '$2 == p { n++ } END { print n + 0 }' "$MAN_A")"
  case "$f" in
    *.mjs) assert_eq "VEN-ROW-3 $f carries a // header" "1" "$(head -n 1 "$MOD_A/$f" | grep -c '^// VENDORED from agent-core@HEAD' || true)"
           node --input-type=module -e 'import { pathToFileURL } from "url"; await import(pathToFileURL(process.argv[1]).href);' "$MOD_A/$f" \
             || fail "VEN-ROW-3 $f loads as vendored" "node could not import it" ;;
    *.json) assert_eq "VEN-ROW-3 $f arrives byte for byte" "$(git -C "$SRC" rev-parse "HEAD:tooling/mods/agent-row/$f")" \
              "$(git -C "$SRC" hash-object --no-filters "$MOD_A/$f")" ;;
  esac
done
assert_no_file "VEN-ROW-4 no project_patterns.md seeded into the mod's folder" "$MOD_A/project_patterns.md"
assert_no_file "VEN-ROW-4 the mod's folder holds no role contract" "$MOD_A/SKILL.md"
assert_eq "VEN-ROW-8 the mod switched off in settings.json stays off" '{"agent-row@skills-dir":false}' "$(jsget "$SET_A" 's.enabledPlugins')"
assert_eq "VEN-ROW-8 settings.local.json is never written" "$(cat "$WORK_DIR/settings.local.before")" "$(cat "$TA/.claude/settings.local.json")"

# --- run A2: the same consumer, no --layers at all, the hook hand-filled in between
node -e '
  const fs = require("fs"); const f = process.argv[1];
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^(\.java-verify-project:\n)  variables: \{\}$/m, "$1  variables:\n    MY_OWN_VAR: \"1\""));
' "$CI_A"
assert_eq "VEN-SEAM-11 the hook is hand-filled before the re-run" "1" "$(grep -c 'MY_OWN_VAR' "$CI_A" || true)"
SNAP_BEFORE="$(snap "$TA")"
run_bs "$TA" "$SRC" "${MCP_FLAGS[@]}" --source-url "https://deploy:s3cret@example.invalid/ac/instructions.git"
assert_eq "run A2: exit" "0" "$RC"
assert_eq "VEN-BOOT-5 an omitted --layers keeps the manifest's set" "core,tooling,stack/modules,stack/docs,stack/java" "$(layers_of "$TA")"
assert_has "VEN-BOOT-5 the run says it read the set from the manifest" "$OUT" "Layer set read from .claude/instructions.yml: core,tooling,stack/modules,stack/docs,stack/java"
assert_file "VEN-BOOT-5 the stack layers' files are still vendored" "$TA/.claude/stack/java/index.md"
assert_eq "VEN-BOOT-17 a re-run at the same tag changes no byte" "$SNAP_BEFORE" "$(snap "$TA")"
assert_eq "VEN-SEAM-11 a hand-filled hook survives a re-run verbatim" "1" "$(grep -c 'MY_OWN_VAR' "$CI_A" || true)"
assert_eq "VEN-SEAM-11 and is not seeded a second time" "1" "$(grep -c '^\.java-verify-project:' "$CI_A" || true)"

# --- run A4: an explicit --layers is the full set; the stack layers left out are pruned. The same run stands for a
# sync from a version that wired the old status line, at a source that dropped one file of the mod.
SRC3="$WORK_DIR/src-mod"
git clone -q --no-hardlinks "$SRC" "$SRC3" 2>/dev/null
git -C "$SRC3" rm -q tooling/mods/agent-row/hooks/row.mjs
git -C "$SRC3" "${GIT_ID[@]}" commit -q -m "a mod file leaves the source"
node -e '
  const fs = require("fs"); const f = process.argv[1]; const s = JSON.parse(fs.readFileSync(f, "utf8"));
  s.subagentStatusLine = { type: "command", command: "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/subagent-status-line.cjs\"" };
  fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n");
' "$SET_A"
run_bs "$TA" "$SRC3" "${MCP_FLAGS[@]}" --layers core,tooling --source-url "https://deploy:s3cret@example.invalid/ac/instructions.git"
assert_eq "run A4: exit" "0" "$RC"
assert_eq "VEN-BOOT-6 the manifest records core,tooling only" "core,tooling" "$(layers_of "$TA")"
assert_eq "VEN-BOOT-6 no vendored file of a dropped stack layer remains" "0" "$(find "$TA/.claude/stack" -type f 2>/dev/null | wc -l | tr -d ' ')"
assert_eq "VEN-BOOT-6 no manifest line of a dropped layer remains" "0" "$(grep -c '\.claude/stack/' "$MAN_A" || true)"
assert_eq "VEN-WIRE-3 the dropped layers' fragment sections are gone from the block (core's own template stays)" "0" "$(grep -c "^# --- CI fragment from layer 'stack/" "$CI_A" || true)"
assert_eq "VEN-WIRE-3 and their jobs with them" "0" "$(grep -c '^docs-facts-check:' "$CI_A" || true)"
assert_eq "VEN-SEAM-11 the consumer-owned hook stays where it was" "1" "$(grep -c '^\.java-verify-project:' "$CI_A" || true)"
assert_eq "VEN-WIRE-2 the consumer job is still above the single block" "1" "$(count_line "$CI_A" "$CI_BEGIN")"
assert_eq "VEN-ROW-10 our old status line key is removed" "" "$(jsget "$SET_A" 's.subagentStatusLine')"
assert_eq "VEN-ROW-10 the other keys survive" "7" "$(jsget "$SET_A" 's.customKey')"
assert_has "VEN-ROW-11 the removal is reported" "$OUT" "subagentStatusLine removed"
assert_eq "VEN-ROW-8 and the mod stays off" '{"agent-row@skills-dir":false}' "$(jsget "$SET_A" 's.enabledPlugins')"
assert_no_file "VEN-ROW-2 a file that left the source is removed" "$MOD_A/hooks/row.mjs"
assert_eq "VEN-ROW-2 and leaves no manifest line" "0" "$(grep -c 'agent-row/hooks/row.mjs' "$MAN_A" || true)"
assert_file "VEN-ROW-2 the rest of the mod stays" "$MOD_A/hooks/register.mjs"

# --- run B: a minimal fresh consumer, the default source URL
empty_dir run-b
TB="$D"
run_bs "$TB" "$SRC"
assert_eq "run B: exit" "0" "$RC"
assert_eq "VEN-BOOT-9 the default recorded URL is the canonical one, never the origin remote's" \
  "https://gitlab.com/kekrop-lab/agent-core/instructions.git" \
  "$(awk '/^#[[:space:]]*source:/ { sub(/^#[[:space:]]*source:[[:space:]]*/, ""); print; exit }' "$TB/.claude/instructions.yml")"
assert_eq "VEN-SEED-4 a fresh CLAUDE.md is the fixed two-line import" "$(printf '# run-b — Project Memory\n@.claude/AGENTS.md')" "$(cat "$TB/CLAUDE.md")"
assert_eq "VEN-WIRE-2 the file is created, the block first" "$CI_BEGIN" "$(head -n 1 "$TB/.gitlab-ci.yml")"
assert_eq "VEN-WIRE-4 no consumer YAML: the block declares the verify stage itself" "1" "$(awk '/^stages:/ { s = 1; next } s && /^  - verify$/ { n++ } s && /^[^ ]/ { s = 0 } END { print n + 0 }' "$TB/.gitlab-ci.yml")"
# the two fixed jobs and the hidden job from which the tooling layer's own fragment, which every consumer gets, takes its stage
assert_eq "TOOL-TEST-16 the tooling fragment's job extends the hidden stage job" "  extends: [.agent-core-stage]" "$(awk '/^[^ #]/ { on = ($0 == "tooling-weakened-tests:") } on && /^  extends:/' "$TB/.gitlab-ci.yml")"
assert_eq "VEN-WIRE-4 and both fixed jobs and the tooling fragment's stage run in it" ".agent-core-stage instructions-drift sync-instructions" \
  "$(awk '/^[^ #]/ { job = $0; sub(/:.*/, "", job) } /^  stage: verify$/ { print job }' "$TB/.gitlab-ci.yml" | tr '\n' ' ' | sed 's/ $//')"
assert_file "VEN-ROW-1 a fresh install carries the mod" "$TB/.claude/skills/agent-row/.claude-plugin/plugin.json"
assert_eq "VEN-ROW-10 a fresh install gets no subagentStatusLine" "" "$(jsget "$TB/.claude/settings.json" 's.subagentStatusLine')"

# --- run C (VEN-WIRE-4, TOOL-PHOOK-5): the consumer owns a job but no stages: key, with fragments on verify.
# The block must declare stages: (verify among them) so every job stage is declared, and runs 2 and 3 must
# write the very file run 1 wrote.
empty_dir run-c
TC="$D"
printf 'my-own-job:\n  stage: build\n  script:\n    - echo mine\n' > "$TC/.gitlab-ci.yml"
run_bs "$TC" "$SRC" "${MCP_FLAGS[@]}" --layers core,tooling,stack/docs,stack/ui-web
assert_eq "run C: exit" "0" "$RC"
cp "$TC/.gitlab-ci.yml" "$WORK_DIR/run-c.1"
CI_C="$TC/.gitlab-ci.yml"
C_DECLARED="$(awk '/^stages:/ { s = 1; next } s && /^  - / { sub(/^  - /, ""); print; next } s && /^[^ #]/ { s = 0 }' "$CI_C" | sort | tr '\n' ' ')"
C_USED="$(awk '/^[[:space:]]+stage:[[:space:]]/ { sub(/^[[:space:]]+stage:[[:space:]]*/, ""); print }' "$CI_C" | sort -u | grep -vxE '\.pre|\.post' || true)"
# GitLab's own `.pre` and `.post` are never listed in a stages: key; the image-build jobs sit in `.pre`, so they are not undeclared.
assert_eq "VEN-WIRE-4 own job without stages: the block declares the default list plus verify" "build deploy test verify " "$C_DECLARED"
assert_has "VEN-WIRE-4 own job without stages: a fragment job is on verify" "$C_USED" "verify"
assert_eq "VEN-WIRE-4 own job without stages: every job stage is declared" "" "$(printf '%s\n' "$C_USED" | grep -vxF -f <(printf '%s\n' $C_DECLARED) || true)"
assert_eq "VEN-WIRE-4 own job without stages: a single stages: key" "1" "$(grep -c '^stages:' "$CI_C" || true)"
# Runs 2 and 3 read the layer set from the manifest (an explicit --layers is the FULL set, and run 1 added
# stack/ui on its own as the layer stack/ui-web requires).
run_bs "$TC" "$SRC" "${MCP_FLAGS[@]}"
assert_eq "run C2: exit ($OUT)" "0" "$RC"
assert_eq "VEN-WIRE-4 run 2 writes the same .gitlab-ci.yml as run 1" "$(cat "$WORK_DIR/run-c.1")" "$(cat "$CI_C")"
run_bs "$TC" "$SRC" "${MCP_FLAGS[@]}"
assert_eq "run C3: exit ($OUT)" "0" "$RC"
assert_eq "VEN-WIRE-4 run 3 writes the same .gitlab-ci.yml as run 1" "$(cat "$WORK_DIR/run-c.1")" "$(cat "$CI_C")"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: bootstrap.sh refuses a missing argument, an unknown tag or layer, a half-deleted block, a colliding job and a bad CI fragment before writing anything; vendors the effective layer set (core and tooling always, omitted --layers read from the manifest, an explicit set prunes), strips core/, relocates tooling/commands, writes a sha256sum --strict manifest, never records a password, seeds project-owned files once without header or preamble, wires the managed CI block (stages, verbatim fragments in layer order, a seeded no-op hook), .gitattributes, .gitignore and settings.json without touching consumer content, ships the subagent row mod into .claude/skills/ and retires the old status line key, and a re-run at the same tag changes no byte"
  exit 0
fi
printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
