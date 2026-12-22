#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for the `projectFiles` key of a layer manifest (stack/<name>/layer.json, Task #947,
# Issue #946): the project-owned files a layer asks the consumer to create. No bootstrap run here (the real
# install of the #946 reproduction is tests/layer-project-files-bootstrap.test.sh):
#   A  the manifest reader tooling/layer-roles.cjs validateProjectFiles(): every accepted and refused shape
#   B  `layer-roles.cjs preflight` against a synthetic source repository: the refusals that need the tag's
#      tree (a vendored destination, a path two layers declare) and that a layer which is not selected is
#      never read
#   C  tooling/instructions-drift.sh against synthetic consumer repositories: a declared file of a selected
#      layer is not drift; an undeclared file, a file only an unselected layer declares, a malformed entry,
#      a nested or repeated key and an unlisted manifest still are
#   D  the UI layers declare their files, and no classifier names one of them in code (VEN-PFILE-8)
#
# Docs facts this file checks, named by ID:
#   VEN-PFILE-1  the key, an array of strings; absent or empty declares nothing; a manifest with no roles is valid
#   VEN-PFILE-2  bootstrap never lists a declared file (here: the preflight plan carries no line for it)
#   VEN-PFILE-3  the path shape: normalized, forward slashes, under .claude/
#   VEN-PFILE-4  never a vendored destination, never declared twice
#   VEN-PFILE-5  refused in the preflight, naming the layer, the key and the entry
#   VEN-PFILE-6  the guard exempts a declared file of a selected layer, reading the vendored manifests
#   VEN-PFILE-7  an unselected layer's file and an undeclared file are still reported
#   VEN-PFILE-8  no classifier keeps a layer-specific list
#   UI-LAY-6     the three UI layers declare their config files
#   VEN-SYNC-4   the guard still fails on an extra file
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core-coreutils CI job (the
# drift guard needs GNU sha256sum). Needs bash, git, node and GNU coreutils on PATH; no network.
#
# Usage: bash tests/layer-project-files.test.sh
#        DRIFT_SH=<path> bash tests/layer-project-files.test.sh   (run another copy of the guard, e.g. the unfixed one)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
LAYER_ROLES="$REPO_ROOT/tooling/layer-roles.cjs"
GUARD="${DRIFT_SH:-$REPO_ROOT/tooling/instructions-drift.sh}"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v sha256sum >/dev/null 2>&1 || { echo "ERROR: sha256sum not found on PATH" >&2; exit 1; }
[ -f "$GUARD" ] || { echo "ERROR: guard script not found at $GUARD" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-project-files-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }

# ---- A: the manifest reader ----------------------------------------------------------------------------
# validate <json>: prints "ok <paths joined by ,>" or "refused: <message>".
validate() {
  node -e '
    const { validateProjectFiles } = require(process.argv[1]);
    try {
      process.stdout.write("ok " + validateProjectFiles("stack/x", process.argv[2]).join(","));
    } catch (e) {
      process.stdout.write("refused: " + e.message);
    }
  ' "$LAYER_ROLES" "$1"
}
assert_eq "A1 an absent key declares nothing (VEN-PFILE-1)" "ok " "$(validate '{"requires": []}')"
assert_eq "A1 an empty array declares nothing" "ok " "$(validate '{"projectFiles": []}')"
assert_eq "A1 a manifest with projectFiles and no roles is valid" "ok .claude/a.json,.claude/sub/b.json" \
  "$(validate '{"projectFiles": [".claude/a.json", ".claude/sub/b.json"]}')"
assert_eq "A1 the key sits beside roles without disturbing them" "ok .claude/a.json" \
  "$(validate '{"roles": [], "projectFiles": [".claude/a.json"], "requires": []}')"
# Each row: <label> <json value of the key> <fragment the refusal must contain>.
refuse() {
  local out
  out="$(validate "{\"projectFiles\": $2}")"
  case "$out" in
    refused:*) ;;
    *) fail "A2 $1" "expected a refusal, got [$out]"; return 0 ;;
  esac
  assert_has "A2 $1 names the layer manifest" "$out" "stack/x/layer.json"
  assert_has "A2 $1 names the key" "$out" "projectFiles"
  assert_has "A2 $1 names the entry" "$out" "$3"
}
refuse "not an array" '".claude/a.json"' "must be an array"
refuse "a non-string entry" '[1]' "must be a non-empty string"
refuse "an empty string" '[""]' "must be a non-empty string"
refuse "an absolute path" '["/etc/passwd"]' "/etc/passwd"
refuse "a drive path" '["C:/x/.claude/a.json"]' "C:/x/.claude/a.json"
refuse "another top-level directory" '["docs/a.json"]' "docs/a.json"
refuse "a leading ./" '["./.claude/a.json"]' "./.claude/a.json"
refuse "the directory itself" '[".claude"]' '".claude"'
refuse "the directory with a slash" '[".claude/"]' '".claude/"'
refuse "a path through .." '[".claude/../a.json"]' ".claude/../a.json"
refuse "a path that leaves .claude/ and returns" '[".claude/x/../../a.json"]' ".claude/x/../../a.json"
refuse "a . segment" '[".claude/./a.json"]' ".claude/./a.json"
refuse "an empty segment" '[".claude//a.json"]' ".claude//a.json"
refuse "a trailing slash" '[".claude/sub/"]' ".claude/sub/"
refuse "a backslash" '[".claude\\a.json"]' "separator"
refuse "a repeated entry" '[".claude/a.json", ".claude/a.json"]' "declared twice"
refuse "a bad entry after a good one" '[".claude/a.json", "/abs"]' "/abs"
assert_has "A3 invalid JSON is refused" "$(validate '{ "projectFiles": [')" "refused:"

# ---- B: the preflight against the tag's tree --------------------------------------------------------------
SRC="$WORK_DIR/src"
make_role_source "$SRC"
# mk_pf_layer <name> <manifest json>: a layer with one ordinary file, committed below.
mk_pf_layer() {
  mkdir -p "$SRC/stack/$1"
  printf '%s\n' "$2" > "$SRC/stack/$1/layer.json"
  printf '# note of %s\n' "$1" > "$SRC/stack/$1/note.md"
}
mk_pf_layer pfok '{"projectFiles": [".claude/pf-a.json", ".claude/sub/pf-b.json"]}'
mk_pf_layer pfabs '{"projectFiles": ["/etc/pf.json"]}'
mk_pf_layer pfdots '{"projectFiles": [".claude/../pf.json"]}'
mk_pf_layer pfother '{"projectFiles": ["docs/pf.json"]}'
mk_pf_layer pfvend '{"projectFiles": [".claude/stack/pfvend/note.md"]}'
mk_pf_layer pfmanifest '{"projectFiles": [".claude/stack/pfmanifest/layer.json"]}'
mk_pf_layer pfcore '{"projectFiles": [".claude/workflow.md"]}'
mk_pf_layer pftool '{"projectFiles": [".claude/tooling/layer-roles.cjs"]}'
mk_pf_layer pfcmd '{"projectFiles": [".claude/commands/dispatch.md"]}'
mk_pf_layer pfmod '{"projectFiles": [".claude/skills/pf-mod/hooks/register.mjs"]}'
mkdir -p "$SRC/tooling/mods/pf-mod/hooks"
printf 'export default 1\n' > "$SRC/tooling/mods/pf-mod/hooks/register.mjs"
mk_pf_layer pfdup1 '{"projectFiles": [".claude/pf-shared.json"]}'
mk_pf_layer pfdup2 '{"projectFiles": [".claude/pf-shared.json"]}'
mk_pf_layer pfself '{"projectFiles": [".claude/pf-s.json", ".claude/pf-s.json"]}'
mk_pf_layer pfstr '{"projectFiles": ".claude/pf.json"}'
mk_pf_layer pfmixed '{"projectFiles": [".claude/pf-m.json", 7]}'
# A layer whose role files land at a path of a core role: a declared path equal to one is a vendored destination too.
mk_role_files "$SRC" pfrole pfr
mk_role_manifest "$SRC" pfrole pfr
sed -i 's#"requires": \[\],#"requires": [], "projectFiles": [".claude/skills/pfr/SKILL.md"],#' "$SRC/stack/pfrole/layer.json"
# Both of these are valid on their own; the pair is the collision.
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "project files fixture layers"

# preflight <layers>: sets PF_RC, PF_OUT (stdout) and PF_ERR (stderr).
preflight() {
  PF_RC=0
  PF_ERR="$WORK_DIR/pf.err"
  PF_OUT="$(node "$LAYER_ROLES" preflight --source "$SRC" --tag HEAD --layers "core,tooling,$1" 2>"$PF_ERR")" || PF_RC=$?
  PF_ERR="$(cat "$PF_ERR")"
}
preflight "stack/pfok"
assert_eq "B1 a valid declaration passes the preflight" "0" "$PF_RC"
assert_eq "B1 bootstrap plans no file for a declared path (VEN-PFILE-2)" "" "$PF_OUT"
preflight "stack/pfok,stack/fixrole"
assert_eq "B1 a declaring layer beside a role layer passes" "0" "$PF_RC"
# Refusals: <layer> <fragment of the message>. Each names the layer manifest and the key (VEN-PFILE-5).
preflight_refuses() {
  preflight "stack/$1"
  assert_eq "B2 $1 is refused (exit)" "1" "$PF_RC"
  assert_eq "B2 $1 prints no install plan" "" "$PF_OUT"
  assert_has "B2 $1 names the layer manifest" "$PF_ERR" "stack/$1/layer.json"
  assert_has "B2 $1 names the key" "$PF_ERR" "projectFiles"
  assert_has "B2 $1 names the cause" "$PF_ERR" "$2"
}
preflight_refuses pfabs "/etc/pf.json"
preflight_refuses pfdots ".claude/../pf.json"
preflight_refuses pfother "docs/pf.json"
preflight_refuses pfself "declared twice"
preflight_refuses pfstr "must be an array"
preflight_refuses pfmixed "must be a non-empty string"
preflight_refuses pfvend ".claude/stack/pfvend/note.md"
preflight_refuses pfmanifest ".claude/stack/pfmanifest/layer.json"
preflight_refuses pfcore ".claude/workflow.md"
preflight_refuses pftool ".claude/tooling/layer-roles.cjs"
preflight_refuses pfcmd ".claude/commands/dispatch.md"
preflight_refuses pfrole ".claude/skills/pfr/SKILL.md"
preflight_refuses pfmod ".claude/skills/pf-mod/hooks/register.mjs"
preflight "stack/pfdup1,stack/pfdup2"
assert_eq "B3 a path two layers declare is refused" "1" "$PF_RC"
assert_has "B3 it names the second layer" "$PF_ERR" "stack/pfdup2/layer.json"
assert_has "B3 it names the first layer" "$PF_ERR" "stack/pfdup1"
assert_has "B3 it names the path" "$PF_ERR" ".claude/pf-shared.json"
# A layer that is not selected is never read, however malformed its manifest.
preflight "stack/pfok"
assert_eq "B4 a malformed manifest of an unselected layer does not matter" "0" "$PF_RC"
preflight "stack/pfdup1"
assert_eq "B4 half of a colliding pair is fine on its own" "0" "$PF_RC"

# ---- C: the drift guard ----------------------------------------------------------------------------------
git_commit() {
  ( cd "$1" \
    && git -c core.autocrlf=false -c user.name=pf-test -c user.email=pf@example.invalid add -A \
    && git -c core.autocrlf=false -c user.name=pf-test -c user.email=pf@example.invalid -c commit.gpgsign=false commit -q -m "$2" )
}
# mk_consumer <dir> <layers line> <name>=<manifest json>...: a consumer repository whose instructions.yml lists
# the vendored layer.json of each given layer (hash-checked like the real one) and records the layers line.
mk_consumer() {
  local dir="$1" layers="$2" spec name f
  shift 2
  mkdir -p "$dir/.claude"
  ( cd "$dir" && git -c core.autocrlf=false init -q )
  printf 'vendored content\n' > "$dir/.claude/vendored-one.md"
  {
    echo "# agent-core instructions manifest (test fixture)"
    echo "# layers: $layers"
  } > "$dir/.claude/instructions.yml"
  for spec in "$@"; do
    name="${spec%%=*}"
    mkdir -p "$dir/.claude/stack/$name"
    printf '%s\n' "${spec#*=}" > "$dir/.claude/stack/$name/layer.json"
  done
  ( cd "$dir"
    for f in .claude/vendored-one.md $(find .claude/stack -name layer.json 2>/dev/null | sort); do
      printf '%s  %s\n' "$(sha256sum "$f" | awk '{print $1}')" "$f" >> .claude/instructions.yml
    done )
}
# guard <dir>: sets G_RC and G_OUT.
guard() {
  G_RC=0
  G_OUT="$(cd "$1" && sh "$GUARD" 2>&1)" || G_RC=$?
}
guard_green() {
  guard "$1"
  assert_eq "$2 (exit)" "0" "$G_RC"
  assert_has "$2 (success line)" "$G_OUT" "OK: vendored hashes and file list match"
}
guard_red() {
  guard "$1"
  assert_eq "$2 (exit)" "1" "$G_RC"
  assert_has "$2 (file-list drift)" "$G_OUT" "ERROR: vendored file set on disk does not match"
  assert_has "$2 (path named)" "$G_OUT" "$3"
}

# C1: the reproduction of the Issue, at the guard: a selected layer's declared files, committed.
C1="$WORK_DIR/c1"
mk_consumer "$C1" "core,tooling,stack/pfa" 'pfa={"requires": [], "projectFiles": [".claude/pfa-one.json", ".claude/pfa-two.json"]}'
printf '{}\n' > "$C1/.claude/pfa-one.json"
printf '{}\n' > "$C1/.claude/pfa-two.json"
git_commit "$C1" "consumer with a selected layer and both its declared files"
guard_green "$C1" "C1 declared files of a selected layer are not drift (VEN-PFILE-6)"
# An absent declared file is not an error either.
rm "$C1/.claude/pfa-two.json"
git_commit "$C1" "drop one declared file"
guard_green "$C1" "C1 an absent declared file is no error"
# The guard still fails on an undeclared extra file next to them (VEN-PFILE-7, VEN-SYNC-4).
printf '{}\n' > "$C1/.claude/pfa-undeclared.json"
git_commit "$C1" "add an undeclared file"
guard_red "$C1" "C2 an undeclared extra file is still reported" "+.claude/pfa-undeclared.json"
assert_lacks "C2 the declared file is not reported beside it" "$G_OUT" "+.claude/pfa-one.json"

# C3: a file only an UNSELECTED layer declares. Its manifest is still on disk and listed (a stale vendored tree
# after the layer was dropped from the layers line), and the consumer committed its file.
C3="$WORK_DIR/c3"
mk_consumer "$C3" "core,tooling,stack/pfa" \
  'pfa={"projectFiles": [".claude/pfa-one.json"]}' 'pfb={"projectFiles": [".claude/pfb-one.json"]}'
printf '{}\n' > "$C3/.claude/pfa-one.json"
git_commit "$C3" "selected layer's file only"
guard_green "$C3" "C3 control: the selected layer's file alone is green"
printf '{}\n' > "$C3/.claude/pfb-one.json"
git_commit "$C3" "add the file of the layer that is not selected"
guard_red "$C3" "C3 a file declared only by an unselected layer is still reported (VEN-PFILE-7)" "+.claude/pfb-one.json"

# C4: malformed entries exempt nothing; a valid entry beside them still does.
C4="$WORK_DIR/c4"
mk_consumer "$C4" "core,tooling,stack/pfa" \
  'pfa={"projectFiles": [".claude/pfa-good.json", ".claude/sub/", ".claude/sub/..", ".claude\\sub\\w.json", "/abs/x.json", ".claude/", ".claude"]}'
mkdir -p "$C4/.claude/sub"
printf '{}\n' > "$C4/.claude/pfa-good.json"
printf '{}\n' > "$C4/.claude/sub/under-a-bad-entry.json"
git_commit "$C4" "a valid declared file and a file under a directory entry"
guard_red "$C4" "C4 a directory-shaped entry exempts nothing under it" "+.claude/sub/under-a-bad-entry.json"
assert_lacks "C4 the valid entry beside the bad ones still exempts" "$G_OUT" "+.claude/pfa-good.json"
# A declared path with a backslash in the manifest cannot be spelled as a tracked path; the guard must not
# take it for its slash form either.
C4B="$WORK_DIR/c4b"
mk_consumer "$C4B" "core,tooling,stack/pfa" 'pfa={"projectFiles": [".claude\\pfa-bs.json"]}'
printf '{}\n' > "$C4B/.claude/pfa-bs.json"
git_commit "$C4B" "a file whose declaration used a backslash"
guard_red "$C4B" "C4 a backslash entry exempts nothing" "+.claude/pfa-bs.json"

# C5: the key is read at the top level of the manifest only, once.
C5="$WORK_DIR/c5"
mk_consumer "$C5" "core,tooling,stack/pfa" \
  'pfa={"roles": [{"name": "n", "projectFiles": [".claude/pfa-nested.json"]}], "other": {"projectFiles": [".claude/pfa-other.json"]}}'
printf '{}\n' > "$C5/.claude/pfa-nested.json"
printf '{}\n' > "$C5/.claude/pfa-other.json"
git_commit "$C5" "files named under a nested key"
guard_red "$C5" "C5 a projectFiles key below the top level exempts nothing" "+.claude/pfa-nested.json"
assert_has "C5 the second nested file is reported too" "$G_OUT" "+.claude/pfa-other.json"
C5B="$WORK_DIR/c5b"
mk_consumer "$C5B" "core,tooling,stack/pfa" 'pfa={"projectFiles": [".claude/pfa-one.json"], "projectFiles": [".claude/pfa-two.json"]}'
printf '{}\n' > "$C5B/.claude/pfa-one.json"
git_commit "$C5B" "a manifest repeating the key"
guard_red "$C5B" "C5 a manifest that repeats the key exempts nothing" "+.claude/pfa-one.json"
# String content that looks like structure: a ] and a key-like text inside an entry must not end the array early.
C5C="$WORK_DIR/c5c"
mk_consumer "$C5C" "core,tooling,stack/pfa" 'pfa={"note": "a ] and \"projectFiles\": [x", "projectFiles": [".claude/pfa-brk].json", ".claude/pfa-after.json"]}'
printf '{}\n' > "$C5C/.claude/pfa-after.json"
git_commit "$C5C" "an entry after a bracket inside a string"
guard_green "$C5C" "C5 brackets and key-like text inside strings do not confuse the reader"

# C6: a declared path under a vendored layer directory, and a manifest the instructions.yml does not list.
C6="$WORK_DIR/c6"
mk_consumer "$C6" "core,tooling,stack/pfa" 'pfa={"projectFiles": [".claude/stack/pfa/local.json"]}'
printf '{}\n' > "$C6/.claude/stack/pfa/local.json"
git_commit "$C6" "a project file inside a vendored layer directory"
guard_green "$C6" "C6 a declared path under a vendored layer directory is project-owned"
C6B="$WORK_DIR/c6b"
mk_consumer "$C6B" "core,tooling,stack/pfa" 'pfa={"projectFiles": [".claude/pfa-one.json"]}'
grep -v 'stack/pfa/layer.json' "$C6B/.claude/instructions.yml" > "$C6B/.claude/instructions.yml.new"
mv "$C6B/.claude/instructions.yml.new" "$C6B/.claude/instructions.yml"
printf '{}\n' > "$C6B/.claude/pfa-one.json"
git_commit "$C6B" "a layer manifest the instructions.yml does not list"
guard_red "$C6B" "C6 an unlisted manifest exempts nothing" "+.claude/pfa-one.json"

# C7: no layers line (an old manifest) and a layers line without the layer: nothing is read.
C7="$WORK_DIR/c7"
mk_consumer "$C7" "core,tooling" 'pfa={"projectFiles": [".claude/pfa-one.json"]}'
printf '{}\n' > "$C7/.claude/pfa-one.json"
git_commit "$C7" "a vendored manifest of a layer the layers line omits"
guard_red "$C7" "C7 a layer missing from the layers line is not read" "+.claude/pfa-one.json"
# Spaces around the commas of the layers line are tolerated like the other readers do.
C7B="$WORK_DIR/c7b"
mk_consumer "$C7B" "core, tooling , stack/pfa" 'pfa={"projectFiles": [".claude/pfa-one.json"]}'
printf '{}\n' > "$C7B/.claude/pfa-one.json"
git_commit "$C7B" "spaced layers line"
guard_green "$C7B" "C7 a spaced layers line selects the layer"

# ---- D: the UI layers and the classifiers ---------------------------------------------------------------
declared() {
  node -e '
    const { validateProjectFiles } = require(process.argv[1]);
    const text = require("fs").readFileSync(process.argv[2], "utf8");
    process.stdout.write(validateProjectFiles(process.argv[3], text).join(" "));
  ' "$LAYER_ROLES" "$REPO_ROOT/$1/layer.json" "$1"
}
assert_eq "D1 stack/ui declares its six config files (UI-LAY-6)" \
  ".claude/ui-linkage.json .claude/ui-affected.json .claude/ui-locale.json .claude/ui-design.json .claude/ui-translator.json .claude/ui-structure.json" \
  "$(declared stack/ui)"
assert_eq "D1 stack/ui-web declares ui-web.json only; ui-affected.json stays with stack/ui" ".claude/ui-web.json" "$(declared stack/ui-web)"
assert_eq "D1 stack/ui-react-native declares ui-react-native.json only" ".claude/ui-react-native.json" "$(declared stack/ui-react-native)"
# Every declaration of the source tree is valid and no two layers declare the same path.
ALL_DECLARED=""
for d in "$REPO_ROOT"/stack/*/; do
  l="stack/$(basename "$d")"
  [ -f "$REPO_ROOT/$l/layer.json" ] || continue
  ALL_DECLARED="$ALL_DECLARED $(declared "$l")"
done
assert_eq "D2 no path is declared by two layers of the source tree" \
  "$(printf '%s\n' $ALL_DECLARED | sort | tr '\n' ' ')" "$(printf '%s\n' $ALL_DECLARED | sort -u | tr '\n' ' ')"
# A declared path never equals a destination of a file the layers ship.
for p in $ALL_DECLARED; do
  case "$p" in
    .claude/stack/*|.claude/tooling/*|.claude/skills/*|.claude/agents/*|.claude/templates/*) fail "D2 $p" "declared inside a vendored destination tree" ;;
  esac
done

# VEN-PFILE-8: the classifiers name no declared file. The pattern is any ui-* config name under .claude/.
for f in tooling/instructions-drift.sh tooling/apply.sh tooling/sync-instructions.sh tooling/layer-roles.cjs bootstrap.sh; do
  hits="$(grep -nE '\.claude/ui-[a-z-]+\.json|ui-(linkage|affected|locale|design|translator|web|react-native)\.json' "$REPO_ROOT/$f" || true)"
  assert_eq "D3 $f names no layer config file" "" "$hits"
done
# And the guard reads the declarations rather than a list: it names the key.
assert_has "D3 the guard reads the projectFiles key" "$(cat "$REPO_ROOT/tooling/instructions-drift.sh")" "projectFiles"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all layer-project-files cases passed (the manifest reader accepts and refuses every shape of VEN-PFILE-3/4, the preflight refuses a vendored destination, a path two layers declare and a malformed entry before any write, the drift guard exempts a declared file of a selected layer and still reports an undeclared file, a file of an unselected layer, a malformed, nested or repeated declaration and an unlisted manifest, and the UI layers declare their files with no classifier naming one)"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
