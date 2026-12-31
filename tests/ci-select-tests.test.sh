#!/bin/sh
# tests/ci-select-tests.test.sh - Task #945: oracle for scripts/ci-select-tests.sh, the selector
# that decides which CI test groups a merge-request change can affect (mapping:
# scripts/ci-test-groups/selection.map). Every case runs the REAL script as a child process.
#   Part A - the real map: changed paths -> run/skip per group, including the FAIL-SAFE cases
#            (.gitlab-ci.yml, scripts/ci-*, tests/lib/**, bootstrap.sh, an unclaimed path, a new
#            stack layer, an empty change list all run EVERY group).
#   Part B - fixture maps: list-claimed tests (glob), CRLF map, a broken map (watch for an
#            undeclared group, a missing list file) is exit 2, never a "skip".
#   Part C - the --ci mode: FORCE_FULL_TESTS, a non-MR pipeline (tag, release branch), a merge
#            request from a release branch, a missing target, an uncomputable diff all run the full
#            set; a real diff in a scratch git repository is selected.
# Needs sh, git. No network, no token, no real bootstrap.sh install.
# Usage: sh tests/ci-select-tests.test.sh
# Exit : 0 and one OK line; otherwise every failed case is listed, non-zero.

# Execution-evidence marker (Task #333) - see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
set -u

SELECT="${CI_SELECT_TESTS_SCRIPT:-$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)/scripts/ci-select-tests.sh}"
[ -f "$SELECT" ] || { echo "ERROR: selector not found at $SELECT" >&2; exit 1; }

W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
FAILS=0
fail() { FAILS=$((FAILS + 1)); echo "FAIL [$1]: $2"; }

ALL="tests-core tests-core-coreutils tests-core-curl tests-alpine tests-maven tests-maven-jdk25 agent-layers-sync-test tests-playwright tests-eslint tests-readers"
CU="tests-core tests-core-coreutils"   # the two groups that always run

# sel <paths-with-newlines-or-empty> [extra selector args...] - sets RC and OUT
sel() {
  _paths="$1"; shift
  RC=0
  OUT="$(printf '%s' "$_paths" | sh "$SELECT" --changed - "$@" 2>&1)" || RC=$?
}
# runs <label> <expected "run" groups, space separated, in map order>
runs() {
  [ "$RC" -eq 0 ] || { fail "$1" "exit $RC: $OUT"; return; }
  got="$(printf '%s\n' "$OUT" | sed -n 's/^run //p' | tr '\n' ' ' | sed 's/ $//')"
  [ "$got" = "$2" ] || fail "$1" "expected run [$2], got [$got] ($(printf '%s' "$OUT" | head -n 1))"
}

# ---------------------------------------------------------------------------------- Part A: real map
sel ".gitlab-ci.yml
"; runs "A1 .gitlab-ci.yml runs everything" "$ALL"
sel "scripts/ci-run-test-group.sh
"; runs "A2 scripts/ci-run-test-group.sh runs everything" "$ALL"
sel "scripts/ci-select-tests.sh
"; runs "A2 scripts/ci-select-tests.sh runs everything" "$ALL"
sel "scripts/ci-helper.sh
"; runs "A2 scripts/ci-helper.sh runs everything" "$ALL"
sel "scripts/ci-test-groups/selection.map
"; runs "A2 selection.map runs everything" "$ALL"
sel "tests/lib/mark-ran.sh
"; runs "A3 tests/lib/** runs everything" "$ALL"
sel "tests/lib/deep/er/file.cjs
"; runs "A3 tests/lib/** (nested) runs everything" "$ALL"
sel "bootstrap.sh
"; runs "A4 bootstrap.sh runs everything" "$ALL"
sel "tests/fixtures/x.txt
"; runs "A4 tests/fixtures/** runs everything" "$ALL"
sel "brand-new-dir/file.txt
"; runs "A5 an unclaimed path runs everything" "$ALL"
sel "NEWFILE
"; runs "A5 an unclaimed top-level file runs everything" "$ALL"
sel "stack/some-new-layer/index.md
"; runs "A5 a new stack layer is unclaimed: runs everything" "$ALL"
sel "docs/a.md
brand-new-dir/x
"; runs "A5 one unclaimed path among claimed ones runs everything" "$ALL"
sel "docs/a.md
.gitlab-ci.yml
"; runs "A5 one fail-safe path among claimed ones runs everything" "$ALL"
sel ""; runs "A6 an empty change list runs everything" "$ALL"
sel "

"; runs "A6 only blank lines runs everything" "$ALL"
case "$OUT" in *"empty change list"*) ;; *) fail "A6 reason" "reason does not say empty: $OUT" ;; esac
sel "docs/x.md
"; runs "A7 docs only: only the always-run groups" "$CU"
sel "scripts/core-budgets.json
"; runs "A7 scripts data only: only the always-run groups" "$CU"
sel ".claude/settings.json
"; runs "A7b .claude/settings.json: coreutils always runs (ui-translator-layer reads it)" "$CU"
sel ".claude/tooling/hooks/x.cjs
"; runs "A7b re-vendored hooks: coreutils always runs" "$CU"
sel "stack/java/foo.md
"; runs "A8 stack/java: always-run + maven" "$CU tests-maven"
sel "pom.xml
"; runs "A8 pom.xml: always-run + both maven groups" "$CU tests-maven tests-maven-jdk25"
sel "tooling/provision-identities.sh
"; runs "A9 tooling: always-run + curl + alpine" "$CU tests-core-curl tests-alpine"
sel "tests/agent-layer-check.test.sh
"; runs "A10 a test file runs its own group (+ always-run)" "$CU tests-maven"
sel "tests/java-format-gate.test.sh
"; runs "A10 the JDK 25 format-gate test runs its own group (+ always-run)" "$CU tests-maven-jdk25"
sel "tests/java-format-gate-jdk17.test.sh
"; runs "A10 the JDK 17 format-gate test runs tests-maven" "$CU tests-maven"
sel "tests/provision-identities-expiry.test.sh
"; runs "A10 a curl-group test" "$CU tests-core-curl"
sel "tests/mcp-gitlab-merge.test.sh
"; runs "A10 a globbed test in tests-core" "$CU"
sel "scripts/ci-test-groups/coreutils.list
"; runs "A11 a list file runs its own group, not everything" "$CU"
sel "scripts/ci-test-groups/curl.list
"; runs "A11 curl.list: curl + always-run, not everything" "$CU tests-core-curl"
sel "scripts/ci-timing.sh
"; runs "A11b a NEW scripts/ci-* helper (name starting with t) runs everything" "$ALL"
sel "scripts/ci-test-report.sh
"; runs "A11b scripts/ci-test-report.sh runs everything" "$ALL"
sel "stack/ui/design.md
docs/ui/designer.md
"; runs "A12 ui layer: always-run only" "$CU"
sel "scripts/publish-release.sh
"; runs "A13 publish script: always-run + alpine" "$CU tests-alpine"
sel "stack/java/tooling/agent-layers-sync.sh
"; runs "A17 the sync script runs agent-layers-sync-test (+ java groups)" "$CU tests-maven agent-layers-sync-test"
sel "stack/java/tooling/AgentLayerCheck.java
"; runs "A17 the shared check runs agent-layers-sync-test" "$CU tests-maven agent-layers-sync-test"
sel "tests/agent-layers-sync.test.sh
"; runs "A17 its own test file" "$CU agent-layers-sync-test"
sel "scripts/ci-test-groups/agent-layers-sync.list
"; runs "A17 its list file" "$CU agent-layers-sync-test"
sel "stack/java/index.md
tooling/x.sh
docs/a.md
"; runs "A17 unrelated java docs/tooling skip agent-layers-sync-test" "$CU tests-core-curl tests-alpine tests-maven"
sel "stack/ui-react-native/tooling/ui-rn-renderer.cjs
"; runs "A18 the RN renderer runs tests-playwright" "$CU tests-playwright"
sel "stack/ui/tooling/ui-browser.cjs
"; runs "A18 ui-browser.cjs runs tests-playwright" "$CU tests-playwright"
sel "stack/ui/tooling/ui-determinism.js
"; runs "A18 ui-determinism.js runs tests-playwright" "$CU tests-playwright"
sel "stack/ui/tooling/prettier.config.cjs
"; runs "A18 the prettier config alone runs tests-playwright" "$CU tests-playwright"
sel "stack/ui/tooling/prettierignore.txt
"; runs "A18 the prettier ignore template alone runs tests-playwright" "$CU tests-playwright"
sel "stack/ui/tooling/ui-board.cjs
"; runs "A18 the board generator runs tests-playwright" "$CU tests-playwright"
sel "stack/ui/tooling/ui-board-reporter.js
"; runs "A18 the board reporter runs tests-playwright" "$CU tests-playwright"
sel "stack/ui/tooling/ui-png.cjs
"; runs "A18 ui-png.cjs runs tests-playwright, tests-eslint (the RN config reads it) and tests-readers" "$CU tests-playwright tests-eslint tests-readers"
sel "stack/ui/tooling/ui-a11y-core.cjs
"; runs "A18 the shared a11y engine runs tests-playwright" "$CU tests-playwright"
sel "stack/ui-react-native/tooling/ui-rn-a11y.cjs
"; runs "A18 the RN a11y gate runs tests-playwright" "$CU tests-playwright"
sel "tests/ui-rn-renderer.test.sh
"; runs "A18 its own test file" "$CU tests-playwright"
sel "scripts/ci-test-groups/playwright.list
"; runs "A18 its list file" "$CU tests-playwright"
sel "stack/ui-react-native/style.md
stack/ui/design.md
"; runs "A18 a layer doc / unrelated ui file do not run tests-playwright" "$CU"
sel "stack/ui-react-native/index.md
"; runs "A18 the RN layer is claimed (tests-core), so not a full run" "$CU"
sel "stack/angular/tooling/eslint.boundaries.mjs
"; runs "A19 the boundaries config runs tests-eslint" "$CU tests-eslint"
sel "stack/angular/tooling/angular-no-cycle.mjs
"; runs "A19 the cycle rule runs tests-eslint" "$CU tests-eslint"
sel "stack/angular/README.md
"; runs "A19 the README table of versions runs tests-eslint" "$CU tests-eslint"
sel "tests/ui-angular-boundaries.test.sh
"; runs "A19 its own test file" "$CU tests-eslint"
sel "scripts/ci-test-groups/eslint.list
"; runs "A19 its list file" "$CU tests-eslint"
sel "stack/ui-react-native/tooling/ui-rn-screen-rules.cjs
"; runs "A19 the screen rules run tests-eslint (real parser, tests/ui-rn-screen.test.sh) and tests-playwright (the RN tooling dir)" "$CU tests-playwright tests-eslint"
sel "stack/ui-react-native/README.md
"; runs "A19 the React Native README table of versions runs tests-eslint and, as the pin of the Storybook version of the play-failure test, tests-playwright" "$CU tests-playwright tests-eslint"
sel "tests/ui-rn-screen.test.sh
"; runs "A19 the screen test file runs tests-eslint" "$CU tests-eslint"
sel "stack/angular/structure.md
stack/angular/invariants.md
"; runs "A19 a layer doc of stack/angular does not run tests-eslint" "$CU"
sel "stack/ui-web/tooling/ui-web-shot-key.cjs
"; runs "A20 the picture key runs tests-readers" "$CU tests-playwright tests-readers"
sel "stack/ui/tooling/ui-story-parameters.cjs
"; runs "A20 the tokenizer runs tests-readers" "$CU tests-playwright tests-readers"
sel "tests/reader-parity-known.json
"; runs "A20 the list of known differences runs tests-readers" "$CU tests-readers"
sel "tests/reader-parity.test.sh
"; runs "A20 its own test file" "$CU tests-readers"
sel "scripts/docker/agent-core-own-parsers/fetch.sh
"; runs "A20 its image runs tests-readers" "$CU tests-readers"
sel "stack/ui-web/tooling/ui-web-a11y.cjs
"; runs "A20 a tool that is no reader does not run tests-readers" "$CU tests-playwright"
sel "docs/x.md
stack/java/y
"; runs "A14 union of two changes" "$CU tests-maven"
sel "docs/x.md
" --map "$W/does-not-exist.map"
[ "$RC" -eq 2 ] || fail "A15 missing map" "expected exit 2, got $RC"

# a group in the real map has a job in .gitlab-ci.yml and a list file that exists
ROOT="$(CDPATH= cd -- "$(dirname -- "$SELECT")/.." && pwd)"
for g in $ALL; do
  grep -q "^$g:" "$ROOT/.gitlab-ci.yml" || fail "A16 group $g" "no job $g in .gitlab-ci.yml"
  grep -q "^group $g " "$ROOT/scripts/ci-test-groups/selection.map" || fail "A16 group $g" "no group line in selection.map"
done

# --------------------------------------------------------------------------------- Part B: fixture maps
mkdir -p "$W/fx"
printf 'sh tests/one.test.sh\n# a comment\n\nbash tests/many-*.test.sh\n' > "$W/fx/a.list"
printf 'sh tests/two.test.sh\n' > "$W/fx/b.list"
cat > "$W/fx/map" <<EOF
# comment
group ga $W/fx/a.list
group gb $W/fx/b.list
all   ci.yml
watch ga src/a/*  lib/*
watch gb src/b/*  lib/*
EOF
sel "src/a/x.c
" --map "$W/fx/map"; runs "B1 watch" "ga"
sel "lib/x
" --map "$W/fx/map"; runs "B2 shared watch" "ga gb"
sel "src/b/x
src/a/y
" --map "$W/fx/map"; runs "B3 two groups" "ga gb"
sel "tests/many-xyz.test.sh
" --map "$W/fx/map"; runs "B4 a glob line of a list claims" "ga"
sel "tests/two.test.sh
" --map "$W/fx/map"; runs "B5 an explicit test line claims" "gb"
sel "$W/fx/b.list
" --map "$W/fx/map"; runs "B6 the list file itself is claimed by its group" "gb"
sel "ci.yml
" --map "$W/fx/map"; runs "B7 all" "ga gb"
sel "src/c/x
" --map "$W/fx/map"; runs "B8 unclaimed runs everything" "ga gb"
sel "tests/three.test.sh
" --map "$W/fx/map"; runs "B8 a test in no list is unclaimed: runs everything" "ga gb"
# always / exempt directives
cat > "$W/fx/map2" <<EOF
group ga $W/fx/a.list
group gb $W/fx/b.list
group gc $W/fx/c.list
exempt data/*.list
all   data/*
always gb
watch ga src/a/* data/*.list
watch gb src/b/*
EOF
printf 'sh tests/three.test.sh
' > "$W/fx/c.list"
sel "src/a/x
" --map "$W/fx/map2"; runs "B15 an always group runs on every selection" "ga gb"
sel "data/x.list
" --map "$W/fx/map2"; runs "B16 an exempt path is not an all path: watched by ga only (+ always gb), not gc" "ga gb"
sel "data/x.txt
" --map "$W/fx/map2"; runs "B16 a non-exempt path under all runs everything" "ga gb gc"
printf 'group ga %s/fx/a.list\nalways gz\n' "$W" > "$W/fx/bad4.map"
sel "src/x
" --map "$W/fx/bad4.map"
[ "$RC" -eq 2 ] || fail "B17 always for an undeclared group" "expected exit 2, got $RC: $OUT"
# CRLF map and list
printf 'group ga %s/fx/a.list\r\nwatch ga src/a/*\r\n' "$W" > "$W/fx/crlf.map"
sel "src/a/x
" --map "$W/fx/crlf.map"; runs "B9 CRLF map" "ga"
# a broken map is exit 2, never a skip
printf 'group ga %s/fx/a.list\nwatch gz src/*\n' "$W" > "$W/fx/bad1.map"
sel "src/x
" --map "$W/fx/bad1.map"
[ "$RC" -eq 2 ] || fail "B10 watch for an undeclared group" "expected exit 2, got $RC: $OUT"
printf 'group ga %s/fx/missing.list\n' "$W" > "$W/fx/bad2.map"
sel "src/x
" --map "$W/fx/bad2.map"
[ "$RC" -eq 2 ] || fail "B11 missing list file" "expected exit 2, got $RC: $OUT"
printf 'bogus x y\n' > "$W/fx/bad3.map"
sel "src/x
" --map "$W/fx/bad3.map"
[ "$RC" -eq 2 ] || fail "B12 unknown directive" "expected exit 2, got $RC: $OUT"
RC=0; OUT="$(sh "$SELECT" --map "$W/fx/map" 2>&1)" || RC=$?
[ "$RC" -eq 2 ] || fail "B13 no mode" "expected exit 2, got $RC"
RC=0; OUT="$(sh "$SELECT" --force-full --map "$W/fx/map" 2>&1)" || RC=$?
runs "B14 --force-full" "ga gb"

# ------------------------------------------------------------------------------------- Part C: --ci mode
# ci <env assignments...> - runs the selector in the scratch repository with the CI variables cleared
ci() {
  RC=0
  OUT="$(cd "$W/repo" && env -u FORCE_FULL_TESTS -u CI_PIPELINE_SOURCE -u CI_MERGE_REQUEST_SOURCE_BRANCH_NAME -u CI_MERGE_REQUEST_TARGET_BRANCH_NAME "$@" sh "$SELECT" --ci 2>&1)" || RC=$?
}
mkdir -p "$W/repo/docs"
(
  cd "$W/repo" || exit 1
  git init -q . >/dev/null 2>&1
  echo base > docs/base.md
  git add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t git commit -q -m base >/dev/null 2>&1
  git update-ref refs/remotes/origin/main HEAD
  echo more > docs/more.md
  git add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t git commit -q -m change >/dev/null 2>&1
) || fail "C0" "could not build the scratch repository"

ci CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=task/1-x CI_MERGE_REQUEST_TARGET_BRANCH_NAME=main
runs "C1 a real MR diff (docs only) is selected" "$CU"
ci CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=task/1-x CI_MERGE_REQUEST_TARGET_BRANCH_NAME=main FORCE_FULL_TESTS=1
runs "C2 FORCE_FULL_TESTS=1 runs everything" "$ALL"
ci CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=task/1-x CI_MERGE_REQUEST_TARGET_BRANCH_NAME=main FORCE_FULL_TESTS=0
runs "C3 FORCE_FULL_TESTS=0 does not force" "$CU"
ci CI_PIPELINE_SOURCE=push
runs "C4 a branch/tag pipeline (not a merge request) runs everything" "$ALL"
ci
runs "C4 no CI variables at all runs everything" "$ALL"
ci CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=chore/release-v2.19.0 CI_MERGE_REQUEST_TARGET_BRANCH_NAME=main
runs "C5 an MR from a release branch runs everything" "$ALL"
ci CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=task/1-x
runs "C6 an unknown target branch runs everything" "$ALL"
ci CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=task/1-x CI_MERGE_REQUEST_TARGET_BRANCH_NAME=no-such-branch
runs "C7 a diff that cannot be computed runs everything" "$ALL"
case "$OUT" in *"cannot compute the diff"*) ;; *) fail "C7 reason" "reason does not name the diff failure: $OUT" ;; esac
(cd "$W/repo" && git update-ref refs/remotes/origin/same HEAD) >/dev/null 2>&1
ci CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=task/1-x CI_MERGE_REQUEST_TARGET_BRANCH_NAME=same
runs "C8 an empty diff runs everything" "$ALL"

# C9-C11 renames and deletes: a rename counts as delete(old) + add(new), so a group watching the OLD path runs
mkdir -p "$W/repo2/stack/java/tooling" "$W/repo2/scripts" "$W/repo2/tooling"
(
  cd "$W/repo2" || exit 1
  git init -q . >/dev/null 2>&1
  printf 'sync script body line 1\nline 2\nline 3\nline 4\n' > stack/java/tooling/agent-layers-sync.sh
  printf 'publish body line 1\nline 2\nline 3\nline 4\n' > scripts/publish-release.sh
  printf 'provision body line 1\nline 2\nline 3\nline 4\n' > tooling/provision-identities.sh
  git add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t git commit -q -m base >/dev/null 2>&1
  git update-ref refs/remotes/origin/main HEAD
  git mv stack/java/tooling/agent-layers-sync.sh stack/java/agent-layers-sync.sh
  git mv scripts/publish-release.sh scripts/publish.sh
  git rm -q tooling/provision-identities.sh
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t git commit -q -m moves >/dev/null 2>&1
) || fail "C9" "could not build the rename repository"
ci_in() { RC=0; OUT="$(cd "$1" && shift && env -u FORCE_FULL_TESTS -u CI_PIPELINE_SOURCE -u CI_MERGE_REQUEST_SOURCE_BRANCH_NAME -u CI_MERGE_REQUEST_TARGET_BRANCH_NAME "$@" sh "$SELECT" --ci 2>&1)" || RC=$?; }
ci_in "$W/repo2" CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=task/1-x CI_MERGE_REQUEST_TARGET_BRANCH_NAME=main
got="$(printf '%s\n' "$OUT" | sed -n 's/^run //p' | tr '\n' ' ' | sed 's/ $//')"
for g in agent-layers-sync-test tests-alpine tests-core-curl; do
  case " $got " in *" $g "*) ;; *) fail "C9 rename/delete out of a watched path must run $g" "got [$got]: $OUT" ;; esac
done

# A19: every path the real map names exists. A missing space once fused two paths into one that matches nothing, so a change to
# either stopped selecting its group with no error. A plain path must exist itself; a pattern with a wildcard must have its directory.
ROOT="$(CDPATH= cd -- "$(dirname -- "$SELECT")/.." && pwd)"
MAP="$ROOT/scripts/ci-test-groups/selection.map"
if [ -f "$MAP" ]; then
  missing=""
  while read -r kind rest; do
    case "$kind" in
      watch) rest="${rest#* }" ;;  # the first word after `watch` is the group name
      all|exempt) ;;
      *) continue ;;
    esac
    for pat in $rest; do
      case "$pat" in
        *[*?[]*) base="${pat%%[*?[]*}"; base="${base%/*}"; [ "$base" = "$pat" ] || [ -e "$ROOT/$base" ] || missing="$missing $pat" ;;
        *) [ -e "$ROOT/$pat" ] || missing="$missing $pat" ;;
      esac
    done
  done < "$MAP"
  [ -z "$missing" ] || fail "A19 every path of selection.map exists" "missing:$missing"
else
  fail "A19 selection.map" "not found at $MAP"
fi

if [ "$FAILS" -eq 0 ]; then
  echo "OK: ci-select-tests.sh - paths map to the groups they affect, and the fail-safe holds: .gitlab-ci.yml, scripts/ci-*, tests/lib/**, bootstrap.sh, an unclaimed path, a new layer and an empty change list run every group, as do FORCE_FULL_TESTS, a tag/release-branch pipeline, a release-branch MR and an uncomputable diff; a broken map is exit 2"
  exit 0
fi
echo "FAILED: $FAILS case(s)"
exit 1
