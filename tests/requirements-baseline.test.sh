#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for the adoption baseline of the requirements check (Task #960), implemented in
# stack/docs/tooling/docs-facts.cjs behind the config key requirements.baseline and the command
# `baseline`; the shipped adoption text is in stack/requirements/requirements.md.
#
# Every case builds a small fixture repository under a scratch directory and runs the REAL script
# against it with --root. The base-vs-head comparison runs in scratch git repositories (identity given
# inline per commit, nothing written to any git config). The CI variable is forced for every run, so
# a CI job running this file cannot change a case: CI= is "not in a CI job", CI=1 is "in a CI job"; a
# merge-request pipeline is CI=1 plus CI_MERGE_REQUEST_DIFF_BASE_SHA (the function mrpipe).
#
# Lives at the repository ROOT, outside every vendored layer. Runs the WORKING-TREE copy of the
# script (DOCS_FACTS_SCRIPT overrides the path, used to prove each red assertion fails on an unfixed
# tool).
#
# Needs: node and git (both present in the agent-core-ci image); no network, no token.
# Usage: sh tests/requirements-baseline.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
#
# Docs facts (docs/requirements) checked here:
#   REQ-CHK-8 - an implementation fact file with a req fact must carry implements (unless the baseline lists it)
#   REQ-BASE-1 - the baseline location is the config key requirements.baseline
#   REQ-BASE-2 - the command baseline records the baseline once
#   REQ-BASE-3 - the baseline file is a sorted list of file paths and is not in the lock
#   REQ-BASE-4 - a file in the baseline is exempt and the number of entries is reported
#   REQ-BASE-5 - a stale baseline entry fails check
#   REQ-BASE-6 - a baseline entry that the base baseline lacks fails check
#   REQ-BASE-7 - a file outside the baseline is never exempt
#   REQ-BASE-8 - the using section states the adoption flow
#   REQ-BASE-9 - a base that cannot be read fails the comparison closed in a merge-request pipeline
#   REQ-BASE-10 - the using section states the CI setup of the base comparison
#   REQ-BASE-11 - the base commit of the comparison in a merge-request pipeline is the diff base of the merge request
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="${DOCS_FACTS_SCRIPT:-$REPO_ROOT/stack/docs/tooling/docs-facts.cjs}"
LAYER_DOC="$REPO_ROOT/stack/requirements/requirements.md"
[ -f "$SCRIPT" ] || { echo "ERROR: docs-facts.cjs not found at $SCRIPT" >&2; exit 1; }
[ -f "$LAYER_DOC" ] || { echo "ERROR: layer document not found at $LAYER_DOC" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/requirements-baseline-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0
N=0
D=""
OUT=""
RC=0
CIV=""
MRT=""
MRB=""
BL=".claude/req-baseline.json"

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2
--- output (rc=$RC) ---
$OUT
-----------------------"
}
assert_rc() { # name expected
  CASES=$((CASES + 1))
  [ "$RC" -eq "$2" ] || fail "$1" "expected exit $2, got $RC"
}
assert_contains() { # name needle
  CASES=$((CASES + 1))
  case "$OUT" in *"$2"*) ;; *) fail "$1" "output lacks: $2" ;; esac
}
assert_not_contains() { # name needle
  CASES=$((CASES + 1))
  case "$OUT" in *"$2"*) fail "$1" "output unexpectedly contains: $2" ;; *) ;; esac
}
assert_eq() { # name expected actual
  CASES=$((CASES + 1))
  [ "$2" = "$3" ] || fail "$1" "expected [$2] got [$3]"
}

# CIV is the value of the CI variable for the run: empty = outside a CI job. MRT is the target branch of a
# merge-request pipeline (CI_MERGE_REQUEST_TARGET_BRANCH_NAME, which the check no longer reads) and MRB the diff
# base of the merge request (CI_MERGE_REQUEST_DIFF_BASE_SHA); all forced for every run for the same reason.
run() { OUT="$(env CI="$CIV" CI_MERGE_REQUEST_TARGET_BRANCH_NAME="$MRT" CI_MERGE_REQUEST_DIFF_BASE_SHA="$MRB" node "$SCRIPT" --root "$D" "$@" 2>&1)" && RC=0 || RC=$?; }
expect_red() { # name needle
  run check
  assert_rc "$1 (red)" 1
  assert_contains "$1 (red message)" "$2"
}
expect_green() { # name
  run check
  assert_rc "$1 (green)" 0
  assert_contains "$1 (green ok line)" "OK:"
}

# --- fixture writers ----------------------------------------------------------------------------
write_req() {
  cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved

The user logs in.
EOF
}
write_linked() { # file id
  cat > "$D/docs/$1" <<EOF
implements: RQ-1

### $2 — Linked implementation
- **kind:** req

Implemented against the requirement.
EOF
}
write_old() { # file id: a req fact without implements
  cat > "$D/docs/$1" <<EOF
### $2 — Old area
- **kind:** req

Behaviour that existed before the layer was adopted.
EOF
}
write_info() {
  cat > "$D/docs/inf.md" <<'EOF'
### IN-1 — Background
- **kind:** info

Some background.
EOF
}
write_baseline() { # entries...
  mkdir -p "$D/.claude"
  { printf '{\n  "files": ['
    first=1
    for e in "$@"; do
      if [ "$first" -eq 1 ]; then printf '\n'; first=0; else printf ',\n'; fi
      printf '    "%s"' "$e"
    done
    if [ "$first" -eq 0 ]; then printf '\n  '; fi
    printf ']\n}\n'
  } > "$D/$BL"
}
setconfig() { printf '%s\n' "$1" > "$D/.claude/docs-facts.json"; }
cfg_with_baseline() {
  setconfig "{ \"testPaths\": [\"tests\"], \"baseRef\": \"base\", \"requirements\": { \"path\": \"docs/req\", \"baseline\": \"$BL\" } }"
}

# fresh: the layer configured with the baseline key; the baseline file does not exist yet
fresh() {
  N=$((N + 1))
  D="$WORK_DIR/case$N"
  CIV=""
  MRT=""
  MRB=""
  mkdir -p "$D/docs/req" "$D/tests" "$D/.claude"
  cfg_with_baseline
  write_req
  printf 'covers IM-1 OLD-1 OLD-2 NEW-1\n' > "$D/tests/t.txt"
}
# adopted: a linked file, two unlinked old files, an info-only file, baseline recorded by the command
adopted() {
  fresh
  write_linked impl.md IM-1
  write_old old1.md OLD-1
  write_old old2.md OLD-2
  write_info
  run baseline
  run init
}
gitc() { # args: git inside $D with an inline identity (no git config is written)
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
    git -C "$D" "$@" >/dev/null 2>&1
}
# mrpipe: a merge-request pipeline whose diff base is the tip of the branch `base` (where `head` forked)
mrpipe() { CIV=1; MRB="$(git -C "$D" rev-parse base)"; }
# repo: commit the current tree on the branch `base` (the baseRef of the fixture), then continue on `head`
repo() {
  gitc init -q
  gitc checkout -q -b base
  gitc add -A
  gitc commit -q -m base
  gitc checkout -q -b head
}

# ================================================================ REQ-BASE-1 config key
fresh
cfg_red() { # name json needle
  setconfig "$2"
  run check
  assert_rc "config error: $1" 1
  assert_contains "config error message: $1" "$3"
}
cfg_red "baseline is not a string" '{ "requirements": { "path": "docs/req", "baseline": 5 }, "testPaths": ["tests"] }' 'config: requirements.baseline must be a non-empty string path'
cfg_red "baseline is empty" '{ "requirements": { "path": "docs/req", "baseline": "" }, "testPaths": ["tests"] }' 'config: requirements.baseline must be a non-empty string path'
mkdir -p "$D/some-dir"
cfg_red "baseline names a directory" '{ "requirements": { "path": "docs/req", "baseline": "some-dir" }, "testPaths": ["tests"] }' 'requirements.baseline "some-dir" is a directory'
cfg_red "baseline under the package" '{ "requirements": { "path": "docs/req", "baseline": "docs/req/b.json" }, "testPaths": ["tests"] }' 'requirements.baseline "docs/req/b.json" lies under the requirements package'
cfg_red "baseline is a governed file" '{ "requirements": { "path": "docs/req", "baseline": "docs/b.md" }, "testPaths": ["tests"] }' 'requirements.baseline "docs/b.md" would be governed as a docs file'
setconfig '{ "requirements": { "path": "docs/req", "baseline": "docs/xmd" }, "testPaths": ["tests"] }'
run check
assert_not_contains "a path ending md without the dot is not a Markdown file" "would be governed"
cfg_with_baseline
write_linked impl.md IM-1
run init
rm -f "$D/$BL"
run check
assert_not_contains "a missing baseline file is no config error" "config:"
expect_green "a missing baseline file is an empty baseline"
assert_contains "a missing baseline file counts zero" "baseline: 0 file(s)"
write_old old1.md OLD-1
expect_red "a missing baseline file exempts nothing" "docs/old1.md holds req fact OLD-1 but has no \"implements:\" line"
# without the key there is no baseline: no count line, and the command refuses naming the key
setconfig '{ "requirements": { "path": "docs/req" }, "testPaths": ["tests"] }'
write_info
run baseline
assert_rc "no key: baseline command refuses" 1
assert_contains "no key: the refusal names the key" "requirements.baseline"
assert_eq "no key: nothing is written" "no" "$([ -e "$D/$BL" ] && echo yes || echo no)"
rm -f "$D/docs/old1.md"
run init
expect_green "no key: check green"
assert_not_contains "no key: no count line" "baseline:"

# ================================================================ REQ-BASE-2 the command records once
fresh
write_linked impl.md IM-1
write_old old2.md OLD-2
write_old old1.md OLD-1
write_info
run baseline
assert_rc "baseline command records" 0
assert_contains "baseline command reports the count" "baseline: wrote $BL (2 file(s))"
assert_eq "exactly the unlinked req files, not the linked or info-only file" '{
  "files": [
    "docs/old1.md",
    "docs/old2.md"
  ]
}' "$(cat "$D/$BL")"
BEFORE="$(cat "$D/$BL")"
write_old old3.md OLD-3
run baseline
assert_rc "baseline command refuses an existing file" 1
assert_contains "the refusal says the file exists" "$BL exists already"
assert_eq "an existing baseline is left unchanged" "$BEFORE" "$(cat "$D/$BL")"
# a corpus the tool cannot read reliably is not recorded
fresh
printf 'stray text before the first fact\n' > "$D/docs/old1.md"
run baseline
assert_rc "baseline command refuses an unreadable corpus" 1
assert_eq "an unreadable corpus writes no baseline" "no" "$([ -e "$D/$BL" ] && echo yes || echo no)"
# an empty corpus of unlinked files records an empty list
fresh
write_linked impl.md IM-1
run baseline
assert_rc "baseline command with nothing to record" 0
assert_eq "an empty baseline is an empty array" '{
  "files": []
}' "$(cat "$D/$BL")"

# ================================================================ REQ-BASE-3 format, not in the lock
adopted
expect_green "adopted corpus"
assert_eq "the file ends with one line break" "}" "$(tail -c 2 "$D/$BL" | tr -d '\n')"
assert_eq "init does not put the baseline into the lock" "0" "$(grep -c -F -e "req-baseline" -e "old1.md" "$D/docs/facts.lock" || true)"
LOCK_BEFORE="$(cat "$D/docs/facts.lock")"
write_baseline docs/old1.md
run accept OLD-1
assert_eq "accept neither reads nor writes the baseline (the lock is unchanged)" "$LOCK_BEFORE" "$(cat "$D/docs/facts.lock")"
printf 'not json' > "$D/$BL"
run init
assert_rc "init ignores a malformed baseline" 0
run accept OLD-1
assert_rc "accept ignores a malformed baseline" 0
expect_red "a baseline that is not JSON" "requirements.baseline"
printf '{ "files": ["docs/old1.md"], "extra": 1 }\n' > "$D/$BL"
expect_red "a baseline with another key" "requirements.baseline"
printf '[ "docs/old1.md" ]\n' > "$D/$BL"
expect_red "a baseline that is not an object" "requirements.baseline"
printf '{ "files": "docs/old1.md" }\n' > "$D/$BL"
expect_red "a baseline whose files is not an array" "requirements.baseline"
printf '{ "files": ["docs/old1.md", "docs/old1.md", "docs/old2.md"] }\n' > "$D/$BL"
expect_red "a baseline with a duplicate entry" "requirements.baseline: the file holds the entry docs/old1.md twice"
write_baseline docs/old1.md docs/old2.md
expect_green "a well-formed baseline"

# ================================================================ REQ-BASE-4 / REQ-CHK-8 exempt and counted
adopted
expect_green "a listed file is not red"
assert_contains "the number of entries is reported" "baseline: 2 file(s) still without implements"
write_baseline docs/old1.md
expect_red "a file the baseline does not list stays red (REQ-CHK-8)" "docs/old2.md holds req fact OLD-2 but has no \"implements:\" line"
assert_contains "the count is printed also on a red check" "baseline: 1 file(s) still without implements"
assert_not_contains "the listed file is not named" "docs/old1.md holds req fact"
write_baseline
rm -f "$D/docs/old1.md" "$D/docs/old2.md"
run init
expect_green "an empty baseline"
assert_contains "the count is printed also when it is zero" "baseline: 0 file(s) still without implements"

# ================================================================ REQ-BASE-5 stale entries
adopted
write_baseline docs/old1.md docs/old2.md docs/gone.md
expect_red "an entry naming no file of the corpus" "stale baseline entry docs/gone.md names no implementation fact file of the corpus; remove it from the baseline"
write_baseline docs/old1.md docs/old2.md docs/req/r.md
expect_red "an entry naming a requirement file" "stale baseline entry docs/req/r.md"
write_baseline docs/old1.md docs/old2.md
expect_green "no stale entry"
rm -f "$D/docs/old2.md"
expect_red "an entry whose file was removed" "stale baseline entry docs/old2.md names no implementation fact file of the corpus; remove it from the baseline"
write_baseline docs/old1.md
run init
expect_green "the entry removed"
{ printf 'implements: RQ-1\n\n'; cat "$D/docs/old1.md"; } > "$D/docs/old1.tmp" && mv "$D/docs/old1.tmp" "$D/docs/old1.md"
run accept OLD-1
expect_red "an entry whose file now carries implements" "stale baseline entry docs/old1.md now carries an implements: line; remove it from the baseline"
write_baseline
run init
expect_green "linked file, entry removed"
assert_contains "the count is zero" "baseline: 0 file(s)"

# ================================================================ REQ-BASE-6 base comparison
# the head baseline lists an entry the base baseline lacks: old2 is created at head and listed at once
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
write_baseline docs/old1.md
run init
repo
write_old old2.md OLD-2
write_baseline docs/old1.md docs/old2.md
run init
expect_red "an entry the base lacks" "baseline entry docs/old2.md is not in the baseline .claude/req-baseline.json at the base of \"base\""
assert_not_contains "the entry the base has is not named" "baseline entry docs/old1.md is not"
assert_contains "the count is printed" "baseline: 2 file(s)"
write_baseline docs/old1.md
rm -f "$D/docs/old2.md"
run init
expect_green "head baseline equal to the base"
write_baseline
rm -f "$D/docs/old1.md"
run init
expect_green "head baseline shrunk"
# the comparison is on the merge base: a later commit of the base branch does not count
gitc checkout -q base
write_baseline docs/old1.md docs/old2.md
gitc add -A
gitc commit -q -m "base grows later"
gitc checkout -q head
write_old old2.md OLD-2
write_baseline docs/old1.md docs/old2.md
run init
expect_red "the merge base is compared, not the tip of the base ref" "baseline entry docs/old2.md is not in the baseline"
# the recording: the base config does not name a baseline, so nothing is compared (also in a CI job)
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
setconfig '{ "testPaths": ["tests"], "baseRef": "base", "requirements": { "path": "docs/req" } }'
repo
cfg_with_baseline
run baseline
run init
mrpipe
expect_green "recording commit in a CI job"
assert_not_contains "recording is not a skip" "did not run"
CIV=""
expect_green "recording commit outside a CI job"
assert_not_contains "recording outside CI is not a skip" "did not run"
# outside CI an unresolvable merge base of baseRef skips the comparison with one line
setconfig "{ \"testPaths\": [\"tests\"], \"baseRef\": \"origin/nowhere\", \"requirements\": { \"path\": \"docs/req\", \"baseline\": \"$BL\" } }"
CIV=""
run check
assert_rc "outside CI: an unresolvable merge base is skipped" 0
assert_contains "outside CI: one line says the comparison did not run" "baseline: comparison with the base did not run"
assert_contains "outside CI: the skip line names baseRef" "baseRef is \"origin/nowhere\""
# REQ-BASE-9: in a merge-request pipeline a diff base that is not in the clone fails naming the variable
CIV=1
MRB=0123456789abcdef0123456789abcdef01234567
run check
assert_rc "MR pipeline: a base commit absent from the clone fails" 1
assert_contains "MR pipeline: the failure names the variable" "CI_MERGE_REQUEST_DIFF_BASE_SHA"
assert_contains "MR pipeline: the failure says history has to be fetched" "fetch enough history"
assert_not_contains "MR pipeline: baseRef is not named as the base" "baseRef is"
MRB="--all"
run check
assert_rc "MR pipeline: a value that is no object name fails" 1
assert_contains "MR pipeline: the bad value failure names the variable" "CI_MERGE_REQUEST_DIFF_BASE_SHA"
# REQ-BASE-11: in any other CI job nothing names a base, so the comparison does not run and does not fail
MRB=""
run check
assert_rc "CI without the diff base variable: not a failure" 0
assert_contains "CI without the diff base variable: one line says it did not run" "baseline: comparison with the base did not run"
assert_contains "CI without the diff base variable: the line names the variable" "CI_MERGE_REQUEST_DIFF_BASE_SHA"
assert_eq "CI without the diff base variable: exactly one such line" "1" "$(printf '%s\n' "$OUT" | grep -c 'comparison with the base did not run')"
CIV=""
# a directory that is no git repository at all behaves the same
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
write_baseline docs/old1.md
run init
CIV=1
MRB=0123456789abcdef0123456789abcdef01234567
expect_red "CI: no repository fails" "fetch enough history"
CIV=""
expect_green "outside CI: no repository is skipped"
assert_contains "outside CI: no repository, one skip line" "comparison with the base did not run"
# the baseline at the base cannot be read
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
printf 'not json' > "$D/$BL"
repo
write_baseline docs/old1.md
run init
mrpipe
expect_red "CI: an unreadable base baseline fails" "CI_MERGE_REQUEST_DIFF_BASE_SHA"
assert_contains "CI: the unreadable base failure says history" "fetch enough history"
CIV=""
expect_green "outside CI: an unreadable base baseline is skipped"
assert_contains "outside CI: the unreadable base is one skip line" "comparison with the base did not run"
# a base baseline that is the exact shape does compare in a CI job
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
write_baseline docs/old1.md
repo
write_old old2.md OLD-2
write_baseline docs/old1.md docs/old2.md
run init
mrpipe
expect_red "CI: a growing baseline fails" "baseline entry docs/old2.md is not in the baseline"

# the rename-and-re-record attack: one change moves the configured path, deletes the old file and
# records a new list holding a new unlinked file. The base config still names the old path, so the
# head is compared with the file there (REQ-BASE-6), in a CI job and outside it
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
write_baseline docs/old1.md
run init
repo
OLD_BL="$BL"
BL=".claude/bl2.json"
cfg_with_baseline
rm -f "$D/$OLD_BL"
write_old new1.md NEW-1
write_baseline docs/old1.md docs/new1.md
run init
expect_red "renamed baseline with a new entry" "baseline entry docs/new1.md is not in the baseline $OLD_BL at the base"
assert_not_contains "the entry the base has is not named" "baseline entry docs/old1.md is not"
mrpipe
expect_red "CI: renamed baseline with a new entry" "baseline entry docs/new1.md is not in the baseline $OLD_BL at the base"
CIV=""
rm -f "$D/docs/new1.md"
write_baseline docs/old1.md
run init
expect_green "a moved path that keeps the entries only is not growth"
BL="$OLD_BL"
# the base config names a baseline whose file is absent at the base: an empty baseline, all growth
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
repo
run baseline
run init
expect_red "a baseline file the base config names but the base lacks" "baseline entry docs/old1.md is not in the baseline $BL at the base"
mrpipe
expect_red "CI: a baseline file the base config names but the base lacks" "baseline entry docs/old1.md is not in the baseline"
CIV=""
# a base without a config file is the recording
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
rm -f "$D/.claude/docs-facts.json"
repo
cfg_with_baseline
run baseline
run init
mrpipe
expect_green "CI: a base without a config file is the recording"
assert_not_contains "no config at the base is not a skip" "did not run"
CIV=""
# REQ-BASE-9: a config at the base that cannot be parsed
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
printf 'not json' > "$D/.claude/docs-facts.json"
repo
cfg_with_baseline
run baseline
run init
mrpipe
expect_red "CI: an unparsable base config fails" "CI_MERGE_REQUEST_DIFF_BASE_SHA"
assert_contains "CI: the unparsable base config failure says history" "fetch enough history"
CIV=""
expect_green "outside CI: an unparsable base config is skipped"
assert_contains "outside CI: the unparsable base config is one skip line" "baseline: comparison with the base did not run (the config at the base could not be read or parsed"
# REQ-BASE-9: a base config that names a baseline that is not a usable path
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
setconfig '{ "testPaths": ["tests"], "baseRef": "base", "requirements": { "path": "docs/req", "baseline": 5 } }'
repo
cfg_with_baseline
run baseline
run init
mrpipe
expect_red "CI: an unusable baseline path in the base config fails" "CI_MERGE_REQUEST_DIFF_BASE_SHA"
CIV=""
expect_green "outside CI: an unusable baseline path in the base config is skipped"

# REQ-BASE-11: in a merge-request pipeline the base is the commit in CI_MERGE_REQUEST_DIFF_BASE_SHA, whatever baseRef
# or the target branch variable say. The head config sets baseRef to HEAD (the merge request neutralising its own
# comparison) and adds a baseline entry.
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
write_baseline docs/old1.md
run init
repo
write_old old2.md OLD-2
write_baseline docs/old1.md docs/old2.md
setconfig "{ \"testPaths\": [\"tests\"], \"baseRef\": \"HEAD\", \"requirements\": { \"path\": \"docs/req\", \"baseline\": \"$BL\" } }"
run init
gitc add -A
gitc commit -q -m "head grows the baseline and sets baseRef to HEAD"
BASE_SHA="$(git -C "$D" rev-parse base)"
CIV=1
MRB=""
expect_green "CI outside a merge-request pipeline: nothing is compared"
assert_contains "CI outside a merge-request pipeline: one line says so" "baseline: comparison with the base did not run"
mrpipe
expect_red "MR pipeline: the diff base is the base although baseRef is HEAD" "baseline entry docs/old2.md is not in the baseline $BL at the base of \"$BASE_SHA\""
# the target branch variable is not read: a ref of that name pointing at HEAD changes nothing
gitc update-ref refs/remotes/origin/main HEAD
MRT=main
expect_red "MR pipeline: the target branch variable is not read" "baseline entry docs/old2.md is not in the baseline $BL at the base of \"$BASE_SHA\""
MRT=""
# an abbreviated diff base resolves as well
MRB="$(printf '%s' "$BASE_SHA" | cut -c1-12)"
expect_red "MR pipeline: an abbreviated diff base" "baseline entry docs/old2.md is not in the baseline"
CIV=""
expect_green "outside a CI job the diff base variable is not read"
assert_not_contains "outside a CI job there is no failure line" "$BASE_SHA"
CIV=""
MRB=""
MRT=""

# the vendored job (stack/docs/ci/docs-facts.yml) on a SHALLOW clone: its script steps after the `apk` line run
# against a fixture clone made with depth 1, with `apk` and `git` replaced by logging shims (the test host is
# no alpine), HOME in the scratch directory (`git config --global` writes there) and the CI variables of a
# merge-request pipeline. The checker is copied into the clone where the job's own line expects it.
FRAGMENT="$REPO_ROOT/stack/docs/ci/docs-facts.yml"
[ -f "$FRAGMENT" ] || { echo "ERROR: CI fragment not found at $FRAGMENT" >&2; exit 1; }
REAL_GIT="$(command -v git)"
SHIM="$WORK_DIR/shim"
mkdir -p "$SHIM" "$WORK_DIR/home"
printf '#!/bin/sh\necho "$*" >> "$SHIM_APK_LOG"\n' > "$SHIM/apk"
printf '#!/bin/sh\necho "$*" >> "$SHIM_GIT_LOG"\nexec "%s" "$@"\n' "$REAL_GIT" > "$SHIM/git"
chmod +x "$SHIM/apk" "$SHIM/git"
# script items of the job: the block scalar after the apk line is item 2 (indent 6), the check line item 3
STEPS_BLOCK="$WORK_DIR/steps-block.sh"
STEPS_CHECK="$WORK_DIR/steps-check.sh"
awk '/^  script:/ {s=1; next} s && /^    - \|/ {b=1; next} s && /^    - / {b=0} b {sub(/^      /, ""); print}' "$FRAGMENT" > "$STEPS_BLOCK"
awk '/^  script:/ {s=1; next} s && /^    - node / {sub(/^    - /, ""); print}' "$FRAGMENT" > "$STEPS_CHECK"
assert_eq "fragment: the block step was extracted" "1" "$([ -s "$STEPS_BLOCK" ] && echo 1 || echo 0)"
assert_eq "fragment: the check step was extracted" "1" "$([ -s "$STEPS_CHECK" ] && echo 1 || echo 0)"
APK_LOG="$WORK_DIR/apk.log"
GIT_LOG="$WORK_DIR/git.log"
# run_job <clone dir> <diff base or empty>: block step, then check step; sets OUT and RC
run_job() {
  : > "$APK_LOG"; : > "$GIT_LOG"
  OUT="$(cd "$1" && env -u REQUIREMENTS_CHANGE_GATE -u DOCS_LINKED_REPOSITORIES PATH="$SHIM:$PATH" HOME="$WORK_DIR/home" SHIM_APK_LOG="$APK_LOG" SHIM_GIT_LOG="$GIT_LOG" \
    CI=true CI_PROJECT_DIR="$1" CI_MERGE_REQUEST_TARGET_BRANCH_NAME=main CI_MERGE_REQUEST_DIFF_BASE_SHA="$2" \
    sh -c "sh '$STEPS_BLOCK' && sh '$STEPS_CHECK'" 2>&1)" && RC=0 || RC=$?
}
# a source repository: base (the recorded baseline) -> feat-ok (an unrelated info fact) and base -> feat-grown (a baseline entry added)
fresh
write_linked impl.md IM-1
write_old old1.md OLD-1
write_baseline docs/old1.md
run init
gitc init -q
gitc checkout -q -b base
gitc add -A
gitc commit -q -m base
gitc checkout -q -b feat-ok
write_info
run init
gitc add -A
gitc commit -q -m "head: unrelated change"
gitc checkout -q base
gitc checkout -q -b feat-grown
write_old old2.md OLD-2
write_baseline docs/old1.md docs/old2.md
run init
gitc add -A
gitc commit -q -m "grown: baseline entry added"
SRC="$D"
JOB_BASE="$(git -C "$SRC" rev-parse base)"
shallow_clone() { # branch name -> prints the clone dir
  C="$WORK_DIR/clone-$1"
  rm -rf "$C"
  "$REAL_GIT" clone -q --depth 1 --branch "$1" "file://$SRC" "$C" >/dev/null 2>&1
  mkdir -p "$C/.claude/stack/docs/tooling"
  cp "$SCRIPT" "$C/.claude/stack/docs/tooling/docs-facts.cjs"
}
shallow_clone feat-ok
assert_eq "fixture: the clone is shallow" "true" "$(git -C "$C" rev-parse --is-shallow-repository)"
assert_eq "fixture: the diff base is not in the shallow clone" "missing" "$(git -C "$C" cat-file -e "$JOB_BASE^{commit}" 2>/dev/null && echo present || echo missing)"
run_job "$C" "$JOB_BASE"
assert_rc "job (a): a shallow clone with a baseline is green" 0
assert_contains "job (a): green ok line" "OK:"
OUT="$(cat "$APK_LOG")"; assert_contains "job (a): git is installed" "add --no-cache git"
OUT="$(cat "$GIT_LOG")"; assert_contains "job (a): the checkout is a safe directory" "config --global --add safe.directory"
assert_eq "job (a): the clone is complete afterwards" "false" "$(git -C "$C" rev-parse --is-shallow-repository)"
run_job "$C" "$JOB_BASE"
assert_rc "job (a): a complete clone is not an error" 0
shallow_clone feat-grown
run_job "$C" "$JOB_BASE"
assert_rc "job (a): a grown baseline entry is red" 1
assert_contains "job (a): the grown entry is named" "baseline entry docs/old2.md is not in the baseline $BL at the base of"
# (b) the diff base names a commit the clone does not have, whatever the unshallowing did
shallow_clone feat-ok
run_job "$C" "0123456789abcdef0123456789abcdef01234567"
assert_rc "job (b): a diff base absent from the clone is red" 1
assert_contains "job (b): the variable is named" "CI_MERGE_REQUEST_DIFF_BASE_SHA"
assert_contains "job (b): history has to be fetched" "fetch enough history"
# (c) a CI job that is no merge-request pipeline: green, one note line
shallow_clone feat-ok
run_job "$C" ""
assert_rc "job (c): CI without the diff base is green" 0
assert_eq "job (c): exactly one note line" "1" "$(printf '%s\n' "$OUT" | grep -c 'comparison with the base did not run')"
assert_eq "job (c): no git is invoked" "" "$(cat "$GIT_LOG")"
assert_eq "job (c): no apk add is run beyond the interpreter" "" "$(cat "$APK_LOG")"
assert_eq "job (c): the clone stays shallow" "true" "$(git -C "$C" rev-parse --is-shallow-repository)"
# (d) no requirements.baseline: the steps run no git and install no git
shallow_clone feat-ok
cat > "$C/.claude/docs-facts.json" <<'EOF'
{ "testPaths": ["tests"], "baseRef": "base", "requirements": { "path": "docs/req" } }
EOF
rm -f "$C/$BL"
: > "$APK_LOG"; : > "$GIT_LOG"
OUT="$(cd "$C" && env -u REQUIREMENTS_CHANGE_GATE -u DOCS_LINKED_REPOSITORIES PATH="$SHIM:$PATH" HOME="$WORK_DIR/home" SHIM_APK_LOG="$APK_LOG" SHIM_GIT_LOG="$GIT_LOG" CI=true CI_PROJECT_DIR="$C" \
  sh "$STEPS_BLOCK" 2>&1)" && RC=0 || RC=$?
assert_rc "job (d): the block step without the key succeeds" 0
assert_eq "job (d): no git is invoked" "" "$(cat "$GIT_LOG")"
assert_eq "job (d): no apk add is run" "" "$(cat "$APK_LOG")"
assert_eq "job (d): the clone stays shallow" "true" "$(git -C "$C" rev-parse --is-shallow-repository)"
# the same with the key absent because the config file is absent
rm -f "$C/.claude/docs-facts.json"
OUT="$(cd "$C" && env -u REQUIREMENTS_CHANGE_GATE -u DOCS_LINKED_REPOSITORIES PATH="$SHIM:$PATH" HOME="$WORK_DIR/home" SHIM_APK_LOG="$APK_LOG" SHIM_GIT_LOG="$GIT_LOG" CI=true CI_PROJECT_DIR="$C" \
  sh "$STEPS_BLOCK" 2>&1)" && RC=0 || RC=$?
assert_rc "job (d): no config file succeeds too" 0
assert_eq "job (d): no config file, no git" "" "$(cat "$GIT_LOG")"
assert_eq "job (d): no config file, no apk add" "" "$(cat "$APK_LOG")"
CIV=""
MRB=""
MRT=""


# ================================================================ REQ-BASE-7 never exempt outside the baseline
adopted
expect_green "adopted"
write_old new1.md NEW-1
expect_red "a new unlinked file is red although a baseline exists" "docs/new1.md holds req fact NEW-1 but has no \"implements:\" line"
# the entry added after the recording, in a repository whose base holds the recorded baseline
adopted
repo
write_old new1.md NEW-1
write_baseline docs/old1.md docs/old2.md docs/new1.md
run init
expect_red "an entry added after the recording" "baseline entry docs/new1.md is not in the baseline"
write_baseline docs/old1.md docs/old2.md
expect_red "the new file stays red without the entry" "docs/new1.md holds req fact NEW-1 but has no \"implements:\" line"
# no baseline file and the key set: a new file is red as well
fresh
write_old new1.md NEW-1
expect_red "a new unlinked file with the key set and no baseline file" "docs/new1.md holds req fact NEW-1"

# ================================================================ REQ-BASE-8 and REQ-BASE-10 the adoption text
USING="$(awk '/^<!-- id: using -->/ {on=1; next} on && /^<!-- id: / {exit} on {print}' "$LAYER_DOC")"
OUT="$USING"; RC=0
assert_contains "using section: the key" '`requirements.baseline`'
assert_contains "using section: the command, recorded once" 'record the baseline once with `docs-facts.cjs baseline`'
assert_contains "using section: listed files are not red and counted as a debt" "A listed file is not red"
assert_contains "using section: the number is a debt" "that number is a debt"
assert_contains "using section: the list only shrinks" "The baseline only shrinks"
assert_contains "using section: requirements for new features" "requirements are written for new features"
assert_contains "using section: a touched file gets implements and the entry is removed" "When a Task touches a listed file, the file gets an \`implements:\` line and its entry is removed"
assert_contains "using section: old areas may be linked on purpose" "a Task may also link old areas on purpose"
assert_contains "using section: nothing requires the whole corpus" "nothing requires requirements for the whole existing corpus"
assert_contains "using section: the vendored job resolves the base itself" "The vendored job resolves the base of the comparison itself"
assert_contains "using section: the merge-request base is the diff base variable" "that commit is the one in \`CI_MERGE_REQUEST_DIFF_BASE_SHA\`"
assert_contains "using section: baseRef is not used there" "the \`baseRef\` setting is not used there"
assert_contains "using section: only with the key the job installs git and deepens the history" "in a merge-request pipeline and only when \`requirements.baseline\` is set, installs git and makes the history deep enough"
assert_contains "using section: the repository fetches nothing and sets no baseRef" "it fetches no branch and sets no \`baseRef\` for the job"
assert_contains "using section: without the key no git and no fetch" "Without the key, and in any other pipeline, the job installs no git and fetches nothing"
assert_contains "using section: elsewhere the comparison does not run" "In any other pipeline the comparison does not run"
assert_not_contains "using section: no fetch of the target branch is asked for" "fetch the target branch"
assert_contains "using section: a new file is never added" "a new file without \`implements\` is never added to the list"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT of $CASES assertions" >&2
  exit 1
fi
echo "OK: requirements adoption baseline - config key, recording command, format and lock, exemption and count, stale entries, base comparison (merge-request diff base fail-closed, other CI jobs and outside CI skipped, the vendored job on a shallow clone), no exemption outside the baseline, adoption text ($CASES assertions)"
