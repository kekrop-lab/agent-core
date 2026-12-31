#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for where the sync's bump branch starts and what a run by hand reads from
# the remote (Task #1488). The same through the sync script, and how the token
# reaches git and curl: tests/sync-bump-branch-script.test.sh.
#
# It runs the REAL tooling/apply.sh by hand against scratch repositories
# whose `origin` is a local bare repository. Only bootstrap.sh is a stub (it
# writes the manifest and one file).
#
# Lives at the repository root, outside every vendored layer. Needs bash, git,
# awk, sed. CI job: tests-core (.gitlab-ci.yml).
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-SYNC-2 (apply.sh works on chore/agent-core-<tag>)
#   VEN-SYNC-25 (a new or finished bump branch starts from the remote default tip)
#   VEN-SYNC-26 (no local branch but the bump branch moves; no ignored file is overwritten or committed)
#   VEN-SYNC-27 (apply.sh finds the default branch itself when run by hand)
#   VEN-SYNC-28 (the left-tag block, the line for a continued branch)
#   VEN-SYNC-31 (refused before the working copy changes; a switch that leaves dirt is undone)
#   TLS-1 (docs/tooling) - apply.sh refuses a bad layer set before any write
#
# Usage: bash tests/sync-bump-branch.test.sh
# Exit: 0 and one OK line; otherwise a FAIL block per failed case, non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APPLY="$REPO_ROOT/tooling/apply.sh"
SYNC="$REPO_ROOT/tooling/sync-instructions.sh"

. "$SCRIPT_DIR/lib/sync-bump-branch.sh"

# ================================ Part A - apply.sh by hand ===============================================
# from a feature branch with a commit of its own, and a local main behind origin with a detached HEAD
consumer feature
git -C "$D" checkout -q -b feature/x
FEATURE="$(commit_file "$D" feature.txt)"
TIP="$(git -C "$D" rev-parse main)"
apply "$D"
assert_eq "feature branch: exit" 0 "$RC"
assert_eq "feature branch: the bump starts at origin's main" "$TIP" "$(parent_of_bump "$D")"
assert_eq "feature branch: keeps its commit" "$FEATURE" "$(git -C "$D" rev-parse feature/x)"

consumer behind
OLD="$(git -C "$D" rev-parse HEAD)"
TIP="$(commit_file "$D" ahead.txt)"
git -C "$D" push -q origin main
git -C "$D" reset -q --hard "$OLD"
git -C "$D" checkout -q --detach
apply "$D"
assert_eq "behind and detached: exit" 0 "$RC"
assert_eq "behind and detached: the bump starts at origin's main" "$TIP" "$(parent_of_bump "$D")"
assert_eq "behind and detached: local main stays" "$OLD" "$(git -C "$D" rev-parse main)"

# a shallow detached checkout of a CI job needs no setting
consumer shallow
SHALLOW="$WORK_DIR/c-shallow-clone"
git clone -q --depth 1 "file://$D.git" "$SHALLOW"
git -C "$SHALLOW" checkout -q --detach
TIP="$(commit_file "$D" ahead.txt)"
git -C "$D" push -q origin main
apply "$SHALLOW"
assert_eq "shallow: exit" 0 "$RC"
assert_eq "shallow: the bump starts at origin's main" "$TIP" "$(parent_of_bump "$SHALLOW")"

# no origin, and an origin with no branch: the checked-out commit, said aloud
for how in none empty; do
  consumer "$how-origin"
  git -C "$D" remote remove origin
  if [ "$how" = empty ]; then
    git init -q --bare "$D.empty"
    git -C "$D" remote add origin "$D.empty"
  fi
  git -C "$D" checkout -q -b feature/x
  HERE="$(commit_file "$D" feature.txt)"
  apply "$D"
  assert_eq "$how origin: exit" 0 "$RC"
  assert_eq "$how origin: the bump starts at HEAD" "$HERE" "$(parent_of_bump "$D")"
  assert_contains "$how origin: says so" "starts at the checked-out commit" "$OUT"
done

# origin cannot be read: the last fetched state, with a warning; nothing fetched: refused, nothing changed
consumer offline
git -C "$D" fetch -q origin
git -C "$D" remote set-head origin main
TIP="$(git -C "$D" rev-parse origin/main)"
git -C "$D" remote set-url origin "$WORK_DIR/nowhere.git"
git -C "$D" checkout -q -b feature/x
commit_file "$D" feature.txt >/dev/null
apply "$D"
assert_eq "offline: exit" 0 "$RC"
assert_eq "offline: the bump starts at the last fetched main" "$TIP" "$(parent_of_bump "$D")"
assert_contains "offline: warns" "may be behind" "$OUT"

consumer unfetched
git -C "$D" remote set-url origin "$WORK_DIR/nowhere.git"
apply "$D"
assert_eq "nothing fetched: exit" 1 "$RC"
assert_eq "nothing fetched: no bump branch" "" "$(git -C "$D" branch --list "$BRANCH")"
assert_eq "nothing fetched: still on main" main "$(git -C "$D" symbolic-ref --short HEAD)"

# a finished local bump branch starts anew; an unfinished one is continued
consumer finished
git -C "$D" branch "$BRANCH"
TIP="$(commit_file "$D" ahead.txt)"
git -C "$D" push -q origin main
git -C "$D" checkout -q "$BRANCH"
apply "$D"
assert_eq "finished branch: exit" 0 "$RC"
assert_eq "finished branch: starts anew at origin's main" "$TIP" "$(parent_of_bump "$D")"

consumer unfinished
git -C "$D" checkout -q -b "$BRANCH"
PERSON="$(commit_file "$D" person.txt)"
git -C "$D" checkout -q main
apply "$D"
assert_eq "unfinished branch: exit" 0 "$RC"
assert_eq "unfinished branch: continued" "$PERSON" "$(parent_of_bump "$D")"
assert_absent "unfinished branch, tag never left: no block" "=== agent-core left tag ===" "$OUT"

# a dry run reads no remote
consumer dry
git -C "$D" remote set-url origin "$WORK_DIR/nowhere.git"
git -C "$D" checkout -q -b feature/x
HERE="$(commit_file "$D" feature.txt)"
apply "$D" AGENT_CORE_SYNC_DRY_RUN=1
assert_eq "dry run: exit" 0 "$RC"
assert_eq "dry run: starts at HEAD" "$HERE" "$(parent_of_bump "$D")"

# an ignored file is not overwritten by the switch
consumer ignored
git -C "$D" checkout -q -b feature/y
echo /local.txt >> "$D/.git/info/exclude"
commit_file "$D" local.txt >/dev/null
git -C "$D" push -q origin HEAD:main
git -C "$D" reset -q --hard HEAD~1
echo precious > "$D/local.txt"
apply "$D"
[ "$RC" -ne 0 ] || fail "VEN-SYNC-31 ignored file: exit" "apply.sh succeeded"
assert_eq "ignored file: kept" precious "$(cat "$D/local.txt")"
assert_eq "ignored file: still on the feature branch" feature/y "$(git -C "$D" symbolic-ref --short HEAD)"

# the layer set comes from the manifest where the bump starts, the refusal of a dropped layer too
consumer layers
git -C "$D" checkout -q -b feature/x
sed -i 's/^# layers:.*/# layers: core/' "$D/.claude/instructions.yml"
git -C "$D" commit -q -am narrower
apply "$D"
assert_eq "layers: exit" 0 "$RC"
assert_contains "layers: the default branch's set" "# layers: core,tooling" "$(cat "$D/.claude/instructions.yml")"
git -C "$D" checkout -q feature/x
git -C "$D" branch -q -D "$BRANCH"
apply "$D" AGENT_CORE_LAYERS=core
assert_eq "dropped layer: exit" 1 "$RC"
assert_contains "dropped layer: named" "drops layer(s)" "$OUT"
assert_eq "dropped layer: nothing changed" feature/x "$(git -C "$D" symbolic-ref --short HEAD)"
assert_eq "dropped layer: no bump branch" "" "$(git -C "$D" branch --list "$BRANCH")"

# a tag the default branch left is named, on stdout, also by apply.sh
consumer left
sed -i 's/^# tag:.*/# tag: v1.1.0/' "$D/.claude/instructions.yml"
git -C "$D" commit -q -am took
sed -i 's/^# tag:.*/# tag: v1.0.0/' "$D/.claude/instructions.yml"
git -C "$D" commit -q -am reverted
LEFT="$(git -C "$D" rev-parse HEAD)"
git -C "$D" push -q origin main
apply "$D"
assert_eq "left tag: exit" 0 "$RC"
assert_contains "left tag: block" "=== agent-core left tag ===" "$OUT"
assert_contains "left tag: block closes" "=== end agent-core left tag ===" "$OUT"
assert_contains "left tag: the commit" "$LEFT" "$OUT"
assert_contains "left tag: the tag it records now" "records v1.0.0" "$OUT"
assert_absent "left tag, new branch: no continued line" "continues the existing" "$OUT"
apply "$D"
assert_contains "left tag, second run: the continued branch is named" "continues the existing $BRANCH" "$OUT"

# --- VEN-SYNC-31 / VEN-SYNC-26: what the switch or the staging could take from the user ---
# env_on_feature <name>: a feature branch that alone ignores /.env, and the file
env_on_feature() {
  consumer "$1"
  git -C "$D" checkout -q -b feature/x
  echo /.env > "$D/.gitignore"
  git -C "$D" add .gitignore
  git -C "$D" commit -q -m ignore
  echo SECRET=1 > "$D/.env"
}
env_on_feature exposed
apply "$D"
assert_eq "VEN-SYNC-31 exposed .env: exit" 1 "$RC"
assert_contains "exposed .env: named" ".env" "$OUT"
assert_contains "exposed .env: says why" "does not ignore them" "$OUT"
assert_contains "exposed .env: found before the switch" "Nothing was changed" "$OUT"
assert_eq "exposed .env: kept" SECRET=1 "$(cat "$D/.env")"
assert_untouched "exposed .env" feature/x

# a directory that ignores itself (a virtualenv) and one ignored everywhere are not exposed
consumer selfignored
echo '*.log' > "$D/.gitignore"; git -C "$D" add .gitignore; git -C "$D" commit -q -m ignore; git -C "$D" push -q origin main
git -C "$D" checkout -q -b feature/x
commit_file "$D" feature.txt >/dev/null
mkdir -p "$D/.venv/lib" "$D/logs"
echo '*' > "$D/.venv/.gitignore"; echo v > "$D/.venv/lib/v"; echo l > "$D/logs/a.log"
apply "$D"
assert_eq "ignored on both sides: exit" 0 "$RC"
[ "$RC" -eq 0 ] || fail "ignored on both sides: output" "$OUT"
assert_eq "ignored on both sides: the commit" ".claude/instructions.yml .claude/seed.txt " "$(bump_files "$D")"

# VEN-SYNC-31: dirt the switch itself made is undone, the bump branch gone
consumer hooked
git -C "$D" checkout -q -b feature/x
commit_file "$D" feature.txt >/dev/null
printf '#!/bin/sh\necho made > made-by-hook.txt\n' > "$D/.git/hooks/post-checkout"
chmod +x "$D/.git/hooks/post-checkout"
apply "$D"
assert_eq "VEN-SYNC-31 dirt after the switch: exit" 1 "$RC"
assert_contains "dirt after the switch: named" "made-by-hook.txt" "$OUT"
assert_contains "dirt after the switch: says it went back" "You are back on feature/x" "$OUT"
assert_untouched "dirt after the switch" feature/x

# the vendoring rewrites .gitignore: a file it no longer covers is still not committed
consumer unignore
echo /.env > "$D/.gitignore"; git -C "$D" add .gitignore; git -C "$D" commit -q -m ignore; git -C "$D" push -q origin main
echo SECRET=1 > "$D/.env"
apply "$D" STUB_DROP_IGNORE=1
assert_eq "rule dropped by the vendoring: exit" 0 "$RC"
assert_eq "rule dropped by the vendoring: the commit" ".claude/instructions.yml .claude/seed.txt .gitignore " "$(bump_files "$D")"
assert_eq "rule dropped by the vendoring: kept" SECRET=1 "$(cat "$D/.env")"

# a failure of the vendoring is cleaned up and returns the user to where they stood
consumer broken
git -C "$D" checkout -q -b feature/x
apply "$D" STUB_FAIL=1
[ "$RC" -ne 0 ] || fail "failed vendoring: exit" "apply.sh succeeded"
assert_contains "failed vendoring: back" "You are back on feature/x" "$OUT"
assert_untouched "failed vendoring" feature/x
assert_eq "failed vendoring: clean" "" "$(git -C "$D" status --porcelain)"

# submodules: a moved one and one only the feature branch has are never staged and block nothing
with_submodule submoved
PINNED="$(git -C "$D" rev-parse main:lib)"
git -C "$D" checkout -q -b feature/x
commit_file "$D/lib" two >/dev/null
git -C "$D" commit -q -am moved
apply "$D"
assert_eq "moved submodule: exit" 0 "$RC"
[ "$RC" -eq 0 ] || fail "moved submodule: output" "$OUT"
assert_eq "moved submodule: not staged" "$PINNED" "$(git -C "$D" rev-parse "$BRANCH:lib")"
assert_eq "moved submodule: the commit" ".claude/instructions.yml .claude/seed.txt " "$(bump_files "$D")"

consumer subadded
git -C "$D" checkout -q -b feature/x
git -C "$D" submodule --quiet add "$SUB" lib 2>/dev/null
git -C "$D" commit -q -m lib
apply "$D"
assert_eq "submodule of the feature branch: exit" 0 "$RC"
[ "$RC" -eq 0 ] || fail "submodule of the feature branch: output" "$OUT"
assert_eq "submodule of the feature branch: the commit" ".claude/instructions.yml .claude/seed.txt " "$(bump_files "$D")"
[ -f "$D/lib/one" ] || fail "submodule of the feature branch: files" "lib/one is gone"

# VEN-SYNC-31: a bump branch another worktree holds is not moved from under it
for held in finished unfinished; do
  consumer "held-$held"
  git -C "$D" branch "$BRANCH"
  OTHER="$WORK_DIR/wt-$held"
  git -C "$D" worktree add -q "$OTHER" "$BRANCH"
  if [ "$held" = unfinished ]; then
    commit_file "$OTHER" person.txt >/dev/null
  else
    commit_file "$D" ahead.txt >/dev/null
    git -C "$D" push -q origin main
  fi
  BEFORE="$(git -C "$D" rev-parse "$BRANCH")"
  apply "$D"
  assert_eq "VEN-SYNC-31 held $held branch: exit" 1 "$RC"
  assert_contains "held $held branch: the other worktree is named" "checked out in another worktree: " "$OUT"
  assert_contains "held $held branch: its path" "wt-$held" "$OUT"
  assert_eq "held $held branch: not moved" "$BEFORE" "$(git -C "$D" rev-parse "$BRANCH")"
  assert_eq "held $held branch: the user stays" main "$(head_of "$D")"
done

# VEN-SYNC-31: a merge in progress with a clean tree is not dropped by a switch
consumer merging
git -C "$D" checkout -q -b other
commit_file "$D" other.txt >/dev/null
git -C "$D" checkout -q main
git -C "$D" merge -q -s ours --no-commit other >/dev/null 2>&1
apply "$D"
assert_eq "VEN-SYNC-31 merge in progress: exit" 1 "$RC"
assert_contains "merge in progress: said" "is in progress" "$OUT"
[ -f "$D/.git/MERGE_HEAD" ] || fail "merge in progress: kept" "MERGE_HEAD is gone"
assert_untouched "merge in progress" main

# untracked files count whatever status.showUntrackedFiles says
consumer hidden-untracked
git -C "$D" config status.showUntrackedFiles no
echo mine > "$D/mine.txt"
apply "$D"
assert_eq "showUntrackedFiles=no: exit" 1 "$RC"
assert_untouched "showUntrackedFiles=no" main

# VEN-SYNC-31: a path the sync writes that git was told not to look at
for flag in assume-unchanged skip-worktree; do
  consumer "$flag"
  git -C "$D" update-index "--$flag" .claude/seed.txt
  apply "$D"
  assert_eq "VEN-SYNC-31 $flag: exit" 1 "$RC"
  assert_contains "$flag: named" ".claude/seed.txt" "$OUT"
  assert_untouched "$flag" main
done

# a CRLF checkout the vendoring rewrites with LF is left clean, so the next run is not refused
consumer crlf
git -C "$D" config core.autocrlf true
rm "$D/.claude/seed.txt" "$D/.claude/instructions.yml"
git -C "$D" checkout -q -- .claude
apply "$D"
git -C "$D" checkout -q main
git -C "$D" merge -q --ff-only "$BRANCH"
git -C "$D" push -q origin main
rm "$D/.claude/seed.txt" "$D/.claude/instructions.yml"
git -C "$D" checkout -q -- .claude
apply "$D"
assert_eq "crlf rewrite: exit" 0 "$RC"
assert_eq "crlf rewrite: left clean" "" "$(git -C "$D" status --porcelain 2>/dev/null)"

# --- a second run of the same sync, from wherever the first one left the user ----
again() { # <case>: the run just made, once more
  apply "$D"
  assert_eq "$1, second run: exit" 0 "$RC"
  [ "$RC" -eq 0 ] || fail "$1, second run: output" "$OUT"
}
with_submodule again-moved
git -C "$D" checkout -q -b feature/x
commit_file "$D/lib" three >/dev/null
git -C "$D" commit -q -am moved
apply "$D"
again "VEN-SYNC-26 moved submodule"
# and once more after the default branch moved, so the finished branch starts anew from the lag
git -C "$D" push -q origin "$BRANCH:main" || fail "$sublib bump pushed" "no bump branch"
again "VEN-SYNC-26 moved submodule, finished branch"

for sublib in lib libs/lib "a lib"; do
  consumer "again-added-${sublib//[ \/]/-}"
  git -C "$D" checkout -q -b feature/x
  git -C "$D" submodule --quiet add "$SUB" "$sublib" 2>/dev/null
  git -C "$D" commit -q -m lib
  apply "$D"
  assert_eq "VEN-SYNC-26 submodule $sublib of the feature branch: exit" 0 "$RC"
  again "VEN-SYNC-26 submodule $sublib of the feature branch"
  assert_eq "VEN-SYNC-26 submodule $sublib: never committed" ".claude/instructions.yml .claude/seed.txt " "$(bump_files "$D")"
  git -C "$D" push -q origin "$BRANCH:main" || fail "$sublib bump pushed" "no bump branch"
  again "VEN-SYNC-26 submodule $sublib, finished branch"
done

# on a bump branch a plain untracked repository or file is still dirt
consumer bump-dirt
apply "$D"
git init -q "$D/vendor"; commit_file "$D/vendor" n >/dev/null
apply "$D"
assert_eq "a repository no branch records: exit" 1 "$RC"
assert_contains "a repository no branch records: named" "vendor/" "$OUT"

# a consumer that is itself a submodule is not refused by its own checkout
consumer inner
SUPER="$WORK_DIR/super"
git init -q "$SUPER"
commit_file "$SUPER" s >/dev/null
git -C "$SUPER" submodule --quiet add "$D.git" mod 2>/dev/null
INNER="$SUPER/mod"
apply "$INNER"
assert_eq "VEN-SYNC-31 consumer as submodule: exit" 0 "$RC"
commit_file "$D" ahead.txt >/dev/null
git -C "$D" push -q origin main:main
git -C "$INNER" push -q origin "$BRANCH:refs/heads/other"
git -C "$D" fetch -q origin
git -C "$D" merge -q --no-edit origin/other
git -C "$D" push -q origin main
apply "$INNER"
assert_eq "VEN-SYNC-31 consumer as submodule, from the bump branch: exit" 0 "$RC"
[ "$RC" -eq 0 ] || fail "VEN-SYNC-31 consumer as submodule: output" "$OUT"

# a post-checkout hook that fails: back where the user stood, and said
consumer badhook
git -C "$D" checkout -q -b feature/x
failing_hook
apply "$D"
[ "$RC" -ne 0 ] || fail "failing post-checkout: exit" "apply.sh succeeded"
assert_contains "failing post-checkout: said" "post-checkout" "$OUT"
assert_contains "failing post-checkout: back" "You are back on feature/x" "$OUT"
assert_untouched "failing post-checkout" feature/x
rm "$D/.git/hooks/post-checkout"
again "failing post-checkout, hook removed"

# a vendoring or a commit that fails: cleaned up, the user where they stood, and the next run works
for how in vendoring commit; do
  for from in feature/x bump; do
    consumer "again-$how-${from%/x}"
    git -C "$D" checkout -q -b feature/x
    stood=feature/x
    if [ "$from" = bump ]; then
      git -C "$D" checkout -q -b "$BRANCH"
      commit_file "$D" person.txt >/dev/null
      stood="$BRANCH"
    fi
    TIP="$(git -C "$D" rev-parse HEAD)"
    if [ "$how" = commit ]; then
      printf '#!/bin/sh\nexit 1\n' > "$D/.git/hooks/pre-commit"; chmod +x "$D/.git/hooks/pre-commit"
      apply "$D" STUB_MORE=1
      rm "$D/.git/hooks/pre-commit"
    else
      apply "$D" STUB_MORE=1 STUB_FAIL=1
    fi
    [ "$RC" -ne 0 ] || fail "failed $how from $from: exit" "apply.sh succeeded"
    assert_eq "VEN-SYNC-26 failed $how from $from: where the user stood" "$stood" "$(head_of "$D")"
    assert_eq "failed $how from $from: no commit" "$TIP" "$(git -C "$D" rev-parse HEAD)"
    assert_eq "failed $how from $from: clean" "" "$(git -C "$D" status --porcelain --untracked-files=all)"
    assert_no_discard "failed $how from $from" "$OUT"
    again "failed $how from $from"
  done
done

# --- the clean-up and the refusals never discard anything of the user's -----
# a successful sync, then edits on the bump branch: the refusal names them and offers to keep them
consumer notes
mkdir "$D/config"; echo base > "$D/config/local.yml"; git -C "$D" add config; git -C "$D" commit -q -m config
git -C "$D" push -q origin main
apply "$D"
echo mine > "$D/config/local.yml"; echo note > "$D/my-notes.txt"
apply "$D"
assert_eq "VEN-SYNC-26 edits on the bump branch: exit" 1 "$RC"
assert_contains "edits on the bump branch: the edit is named" "config/local.yml" "$OUT"
assert_contains "edits on the bump branch: the new file is named" "my-notes.txt" "$OUT"
assert_contains "edits on the bump branch: keeping is offered" "git stash push -u" "$OUT"
assert_no_discard "edits on the bump branch" "$OUT"
assert_eq "edits on the bump branch: kept" "mine note" "$(cat "$D/config/local.yml") $(cat "$D/my-notes.txt")"
git -C "$D" stash push -q -u
again "edits on the bump branch, stashed"

# 'git stash' overwrites an assume-unchanged edit, so it is not offered then
git -C "$D" update-index --assume-unchanged config/local.yml
echo note > "$D/my-notes.txt"
apply "$D"
assert_eq "assume-unchanged on a dirty tree: exit" 1 "$RC"
assert_contains "assume-unchanged on a dirty tree: says not to stash" "Do not stash" "$OUT"
assert_absent "assume-unchanged on a dirty tree: no stash offered" "git stash push -u" "$OUT"

# an edit hidden by assume-unchanged, outside the sync paths, survives the clean-up
consumer hidden-edit
commit_file "$D" local.cfg >/dev/null
git -C "$D" push -q origin main
git -C "$D" checkout -q -b feature/x
git -C "$D" update-index --assume-unchanged local.cfg
echo HIDDEN > "$D/local.cfg"
apply "$D" STUB_FAIL=1
assert_contains "assume-unchanged edit: the vendoring ran and died" "stub bootstrap fails" "$OUT"
assert_eq "VEN-SYNC-26 assume-unchanged edit: kept" HIDDEN "$(cat "$D/local.cfg")"
assert_eq "assume-unchanged edit: back" feature/x "$(head_of "$D")"
again "assume-unchanged edit, failed vendoring"
assert_eq "assume-unchanged edit, second run: kept" HIDDEN "$(cat "$D/local.cfg")"

# uncommitted work inside a submodule survives, submodule.recurse=true included
with_submodule recurse
git -C "$D" checkout -q -b "$BRANCH"
git -C "$D" config submodule.recurse true
echo WORK > "$D/lib/one"
apply "$D" STUB_FAIL=1
[ "$RC" -ne 0 ] || fail "submodule.recurse: exit" "apply.sh succeeded"
assert_eq "VEN-SYNC-26 submodule.recurse: the work inside is kept" WORK "$(cat "$D/lib/one")"
again "submodule.recurse, failed vendoring"
assert_eq "submodule.recurse, second run: kept" WORK "$(cat "$D/lib/one")"

# the vendoring dies in the middle: changed, removed and new files go back; ignored files and a nested
# repository are not touched
consumer midway
commit_file "$D/.claude" gone.txt >/dev/null
git -C "$D" push -q origin main
git -C "$D" checkout -q -b feature/x
printf '/keep.ignored\n/nested/\n' >> "$D/.git/info/exclude"
echo keep > "$D/keep.ignored"
git init -q "$D/nested"; commit_file "$D/nested" n >/dev/null
apply "$D" STUB_MORE=1 STUB_FAIL=1
[ "$RC" -ne 0 ] || fail "died midway: exit" "apply.sh succeeded"
assert_eq "died midway: back" feature/x "$(head_of "$D")"
assert_eq "died midway: clean" "" "$(git -C "$D" status --porcelain --untracked-files=all)"
assert_eq "died midway: the removed file is back" gone.txt "$(cat "$D/.claude/gone.txt")"
assert_eq "died midway: the changed file is back" "vendored at v1.0.0" "$(cat "$D/.claude/seed.txt")"
[ ! -e "$D/.claude/new/tool.txt" ] || fail "died midway: the new file" "still there"
assert_eq "died midway: ignored file and nested repository" "keep n" "$(cat "$D/keep.ignored") $(cat "$D/nested/n")"
again "died midway"

# a path changed after the vendoring wrote it is left, and named; no command
consumer changed-after
git -C "$D" checkout -q -b feature/x
printf '#!/bin/sh\necho theirs > .claude/seed.txt\nexit 1\n' > "$D/.git/hooks/pre-commit"; chmod +x "$D/.git/hooks/pre-commit"
apply "$D"
assert_eq "changed after the vendoring: kept" theirs "$(cat "$D/.claude/seed.txt")"
assert_contains "changed after the vendoring: named" ".claude/seed.txt (changed after the vendoring wrote it, left as it is)" "$OUT"
assert_absent "changed after the vendoring: no command" "git checkout" "$OUT"
assert_no_discard "changed after the vendoring" "$OUT"

# a clean-up that fails names what is left, one path per line
consumer locked
git -C "$D" checkout -q -b feature/x
apply "$D" STUB_LOCK=1 STUB_FAIL=1
assert_contains "clean-up fails: the path and what it is" ".claude/seed.txt (changed by the vendoring, could not be restored)" "$OUT"
assert_contains "clean-up fails: where the user is" "before this run you were on feature/x." "$OUT"
assert_absent "clean-up fails: no command" "git checkout" "$OUT"
assert_no_discard "clean-up fails" "$OUT"

# --- what a person does while the vendoring runs is never the sync's ------
person_consumer() { # <name>: a consumer with an application file and filled project answers
  consumer "$1"
  echo app > "$D/app.txt"; echo params > "$D/.claude/project_params.md"
  git -C "$D" add -A; git -C "$D" commit -q -m app; git -C "$D" push -q origin main
}
assert_persons_work() { # <case>
  assert_eq "$1: the new file is kept" token=abc "$(cat "$D/src-new.txt" 2>/dev/null)"
  assert_eq "$1: the edit is kept" "app mine" "$(tr '\n' ' ' < "$D/app.txt" | sed 's/ $//')"
  assert_eq "$1: the session file is kept" session "$(cat "$D/.claude/settings.local.json" 2>/dev/null)"
  assert_eq "$1: the edit under .claude is kept" "params answers" "$(tr '\n' ' ' < "$D/.claude/project_params.md" | sed 's/ $//')"
}
person_consumer person-fail
apply "$D" STUB_PERSON=1 STUB_FAIL=1
[ "$RC" -ne 0 ] || fail "person, failed vendoring: exit" "apply.sh succeeded"
assert_persons_work "VEN-SYNC-26 person, failed vendoring"
assert_eq "person, failed vendoring: back" main "$(head_of "$D")"
assert_eq "person, failed vendoring: the vendoring is gone" "vendored at v1.0.0" "$(cat "$D/.claude/seed.txt")"

person_consumer person-ok
apply "$D" STUB_PERSON=1
assert_eq "VEN-SYNC-26 person, successful vendoring: exit" 0 "$RC"
assert_eq "person, successful vendoring: only the vendoring is committed" ".claude/instructions.yml .claude/seed.txt " "$(bump_files "$D")"
assert_persons_work "person, successful vendoring"
assert_contains "person, successful vendoring: the edit under .claude is named" "  .claude/project_params.md" "$OUT"

person_consumer person-wrote
apply "$D" STUB_PERSON_WROTE=1
assert_eq "VEN-SYNC-26 a written path a person changed: exit" 1 "$RC"
assert_contains "a written path a person changed: named" ".claude/seed.txt (changed after the vendoring wrote it, left as it is)" "$OUT"
assert_eq "a written path a person changed: kept" "vendored at v1.1.0 mine" "$(tr '\n' ' ' < "$D/.claude/seed.txt" | sed 's/ $//')"
assert_eq "a written path a person changed: nothing committed" "$(git -C "$D" rev-parse main)" "$(git -C "$D" rev-parse "$BRANCH")"

person_consumer person-staged
apply "$D" STUB_PERSON_STAGED=1
assert_eq "VEN-SYNC-26 staged by a person: exit" 1 "$RC"
assert_contains "staged by a person: named" "staged by someone else" "$OUT"
assert_eq "staged by a person: nothing committed" "" "$(bump_files "$D")"
assert_eq "staged by a person: kept in the index" app.txt "$(git -C "$D" diff --cached --name-only)"

person_consumer person-switched
THEIRS="$(git -C "$D" rev-parse HEAD)"
apply "$D" STUB_PERSON_SWITCHED=1
assert_eq "VEN-SYNC-26 a person switched branches meanwhile: exit" 1 "$RC"
assert_eq "switched meanwhile: their branch does not move" "$THEIRS" "$(git -C "$D" rev-parse theirs)"
assert_eq "switched meanwhile: they stay on it, clean" "theirs " "$(head_of "$D") $(git -C "$D" status --porcelain)"

# Ctrl-C and TERM are cleaned up like any failure.
for sig in $SIGNALS; do
  consumer "signal-$sig"
  git -C "$D" checkout -q -b feature/x
  apply "$D" "STUB_SIGNAL=$sig"
  case "$sig" in INT) want=130 ;; *) want=143 ;; esac
  assert_eq "VEN-SYNC-26 $sig during the vendoring: exit" "$want" "$RC"
  assert_eq "$sig during the vendoring: back" feature/x "$(head_of "$D")"
  assert_eq "$sig during the vendoring: clean" "" "$(git -C "$D" status --porcelain --untracked-files=all)"
  again "$sig during the vendoring"
done

# a git that fails while the sync stages or lists ends the run: no commit, never "Already in sync"
mkdir -p "$WORK_DIR/broken-git"
cat > "$WORK_DIR/broken-git/git" <<BROKEN
#!/bin/sh
case "\$*" in "\$BROKEN_GIT"*) echo "fatal: Unable to create '.git/index.lock': File exists." >&2; exit 128 ;; esac
exec "$(command -v git)" "\$@"
BROKEN
chmod +x "$WORK_DIR/broken-git/git"
for broken in "update-index --add --remove" "diff-files"; do
  consumer "broken-${broken%% *}"
  git -C "$D" checkout -q -b feature/x
  TIP="$(git -C "$D" rev-parse HEAD)"
  apply "$D" "PATH=$WORK_DIR/broken-git:$PATH" "BROKEN_GIT=$broken" STUB_MORE=1
  [ "$RC" -ne 0 ] || fail "VEN-SYNC-3 failing git $broken: exit" "apply.sh succeeded: $OUT"
  assert_absent "failing git $broken: not called committed" "Committed on" "$OUT"
  assert_absent "failing git $broken: not called in sync" "Already in sync" "$OUT"
  assert_eq "failing git $broken: no commit" "" "$(git -C "$D" log --all --format=%s --grep='sync agent-core')"
  if [ "$broken" != diff-files ]; then
    assert_eq "failing git $broken: back" "feature/x $TIP" "$(head_of "$D") $(git -C "$D" rev-parse HEAD)"
    assert_eq "failing git $broken: clean" "" "$(git -C "$D" status --porcelain --untracked-files=all)"
    assert_eq "failing git $broken: no bump branch" "" "$(git -C "$D" branch --list "$BRANCH")"
  fi
done

# an ignored file of a running tool, gone before it could be hashed, does not end the run
mkdir -p "$WORK_DIR/vanishing"
cat > "$WORK_DIR/vanishing/sha256sum" <<VANISH
#!/bin/sh
for arg in "\$@"; do case "\$arg" in .claude/logs/*) rm -f "\$arg" ;; esac; done
exec "$(command -v sha256sum)" "\$@"
VANISH
chmod +x "$WORK_DIR/vanishing/sha256sum"
consumer vanishing
echo /.claude/logs/ > "$D/.gitignore"; git -C "$D" add .gitignore; git -C "$D" commit -q -m ignore; git -C "$D" push -q origin main
apply "$D" "PATH=$WORK_DIR/vanishing:$PATH" STUB_IGNORED_LOG=1
assert_eq "VEN-SYNC-26 an ignored file that vanishes: exit" 0 "$RC"
assert_eq "an ignored file that vanishes: the vendoring is committed" ".claude/instructions.yml .claude/seed.txt " "$(bump_files "$D")"

# every path bootstrap.sh names as written is one the sync looks at
eval "$(grep -E '^SYNC_PATHS=' "$APPLY")"
NAMED="$( { sed -n 's/^ *journaled "\{0,1\}\([^" ]*\)"\{0,1\} .*/\1/p' "$REPO_ROOT/bootstrap.sh"
  sed -n 's/.*DEST_REL="\([^"$]*\).*/\1/p' "$REPO_ROOT/bootstrap.sh"; } | grep . | sort -u)"
[ "$(wc -l <<<"$NAMED")" -ge 8 ] || fail "sync paths: found the writes of bootstrap.sh" "$NAMED"
while IFS= read -r written; do
  covered=0
  for sync_path in "${SYNC_PATHS[@]}"; do
    case "$written" in "$sync_path"|"$sync_path"/*) covered=1 ;; esac
  done
  [ "$covered" = 1 ] || fail "VEN-SYNC-26 sync paths cover what bootstrap.sh writes" "$written is outside SYNC_PATHS"
done <<<"$NAMED"

# neither script nor command text advises discarding the whole tree
for f in "$APPLY" "$SYNC" "$REPO_ROOT"/tooling/commands/sync-instructions*.md; do
  assert_no_discard "$(basename "$f")" "$(cat "$f")"
done

# the guards of the two scripts are one text
guards() { sed -n '/^# >>> switch guards/,/^# <<< switch guards/p' "$1"; }
[ -n "$(guards "$APPLY")" ] || fail "guards: found" "no block in apply.sh"
assert_eq "guards: the same in both scripts" "$(guards "$APPLY")" "$(guards "$SYNC")"

finish "sync bump branch by hand -- starts from the remote default tip, keeps the user's work, names a left tag"
