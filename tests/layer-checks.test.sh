#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for tooling/layer-checks.sh and the `localChecks` key of a layer manifest (Task #1135, Issue #1130 item 3).
# Every case runs the REAL script (the working-tree copy, placed where a consumer has it: .claude/tooling/) against a
# fixture consumer tree built fresh for this run, and the REAL preflight of tooling/layer-roles.cjs against a fixture
# source repository. The real `bootstrap.sh` refusal is tests/layer-local-checks-bootstrap.test.sh.
#
#   A  the runner on a consumer with stack/docs and stack/ui selected and a third layer present but not selected:
#      all pass; one fails and the others still run; two fail; a check of the unselected layer never runs;
#      no declaration at all; an extra key in an entry is ignored; the order is layer order, then declaration order
#   B  exit 2 naming the file: no instructions.yml, a manifest that is not JSON, every invalid entry shape,
#      a duplicate name in a layer and across layers; the manifest of an unselected layer is never read
#   C  the preflight refuses an invalid `localChecks` before anything is planned, naming the layer and the entry
#   D  the shipped declarations: stack/docs, stack/ui and stack/angular declare exactly their cheap checks, each the
#      command of its CI job, none needing an installed tool or the network; the READMEs name them
#
# Docs facts this file checks, named by ID:
#   TLS-27  the script runs the local checks of the selected layers, read from the `# layers:` line; an unselected
#           layer's manifest is never read
#   TLS-28  every check runs, one line per check, the failing check's output before its line, the verdict line
#   TLS-29  exit 0 all passed, 1 a check failed, 2 an input unreadable or invalid
#   VEN-LCHK-3  a declared check is the command its CI job runs and needs Node or sh alone: no installed tool, no network
#   VEN-LCHK-5  a check name already taken, in its own layer or by another selected layer, is refused in the preflight
#               before anything is planned (cases B3 duplicate-in-layer / duplicate-across-layers, C2 lcdup / lcclash)
#   VEN-LCHK-4  stack/docs, stack/ui, stack/angular and stack/react declare their checks and their READMEs name them
#
# Lives at the repository ROOT, outside every vendored layer; picked up by a CI test-group job (core.list).
# Needs bash, git, node; no network.
#
# Usage: bash tests/layer-checks.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
LAYER_ROLES="$REPO_ROOT/tooling/layer-roles.cjs"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$REPO_ROOT/tooling/layer-checks.sh" ] || { echo "ERROR: tooling/layer-checks.sh not found" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-checks-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }
last_line() { printf '%s\n' "$1" | tail -n 1; }

# ---- A: the runner ------------------------------------------------------------------------------------------
# new_consumer <name> <layers line>: a consumer tree whose .claude/tooling/ holds the working-tree script and reader.
new_consumer() {
  C="$WORK_DIR/$1"
  mkdir -p "$C/.claude/tooling"
  cp "$REPO_ROOT/tooling/layer-checks.sh" "$REPO_ROOT/tooling/layer-roles.cjs" "$C/.claude/tooling/"
  printf '# layers: %s\nfiles:\n' "$2" > "$C/.claude/instructions.yml"
}
# put_manifest <consumer> <layer name> <json>
put_manifest() {
  mkdir -p "$1/.claude/stack/$2"
  printf '%s\n' "$3" > "$1/.claude/stack/$2/layer.json"
}
# run_checks <consumer>: sets RC and OUT (stdout and stderr, from the repository root of the consumer).
run_checks() {
  RC=0
  OUT="$(cd "$1" && sh .claude/tooling/layer-checks.sh 2>&1)" || RC=$?
}

# The commands are plain sh: each leaves a marker so the test sees what ran.
DOCS='{"localChecks": [{"name": "docs-facts-check", "command": "echo docs-ran >> ran.log"}]}'
UI='{"localChecks": [{"name": "ui-linkage-check", "command": "echo linkage-ran >> ran.log"}, {"name": "ui-locale-check", "command": "echo locale-ran >> ran.log"}], "roles": []}'
OTHER='{"localChecks": [{"name": "other-check", "command": "echo other-ran >> ran.log; touch other-marker"}]}'

new_consumer ok "core,tooling,stack/docs,stack/ui"
put_manifest "$C" docs "$DOCS"
put_manifest "$C" ui "$UI"
put_manifest "$C" other "$OTHER"
OK_C="$C"
run_checks "$OK_C"
assert_eq "A1 all pass: exit 0 (TLS-29)" "0" "$RC"
assert_eq "A1 all pass: last line (TLS-28)" "layer-checks: OK (3/3 checks passed)" "$(last_line "$OUT")"
assert_eq "A1 one line per check, layer order then declaration order" \
  "ok   docs-facts-check
ok   ui-linkage-check
ok   ui-locale-check
layer-checks: OK (3/3 checks passed)" "$OUT"
assert_eq "A1 the checks ran in that order from the repository root" "docs-ran linkage-ran locale-ran" "$(tr '\n' ' ' < "$OK_C/ran.log" | sed 's/ $//')"
assert_eq "A2 the unselected layer's check never ran (TLS-27)" "no" "$([ -e "$OK_C/other-marker" ] && echo yes || echo no)"
assert_lacks "A2 and is not listed" "$OUT" "other-check"

# One check fails, the ones after it still run; its output precedes its line.
new_consumer fail1 "core,tooling,stack/docs,stack/ui"
put_manifest "$C" docs "$DOCS"
put_manifest "$C" ui '{"localChecks": [{"name": "ui-linkage-check", "command": "echo boom-output; exit 3"}, {"name": "ui-locale-check", "command": "echo locale-ran >> ran.log"}]}'
put_manifest "$C" other "$OTHER"
F1="$C"
run_checks "$F1"
assert_eq "A3 one failure: exit 1 (TLS-29)" "1" "$RC"
assert_eq "A3 last line names the failed check (TLS-28)" "layer-checks: FAILED (1 of 3: ui-linkage-check)" "$(last_line "$OUT")"
assert_eq "A3 the failing check's output comes before its FAIL line, the later check still ran" \
  "ok   docs-facts-check
boom-output
FAIL ui-linkage-check (exit 3)
ok   ui-locale-check
layer-checks: FAILED (1 of 3: ui-linkage-check)" "$OUT"
assert_eq "A3 the check after the failure ran" "docs-ran locale-ran" "$(tr '\n' ' ' < "$F1/ran.log" | sed 's/ $//')"
assert_eq "A3 the unselected layer's check still never ran" "no" "$([ -e "$F1/other-marker" ] && echo yes || echo no)"

# Two failures: both named, in order; a failing check without output prints only its line.
new_consumer fail2 "core,tooling,stack/docs,stack/ui"
put_manifest "$C" docs '{"localChecks": [{"name": "docs-facts-check", "command": "exit 1"}]}'
put_manifest "$C" ui '{"localChecks": [{"name": "ui-linkage-check", "command": "true"}, {"name": "ui-locale-check", "command": "exit 7"}]}'
run_checks "$C"
assert_eq "A4 two failures: exit 1" "1" "$RC"
assert_eq "A4 the verdict names both" "layer-checks: FAILED (2 of 3: docs-facts-check, ui-locale-check)" "$(last_line "$OUT")"
assert_has "A4 the exit code of each is printed" "$OUT" "FAIL ui-locale-check (exit 7)"

# A check cannot swallow the list: it reads stdin, the rest still runs.
new_consumer stdin "core,tooling,stack/docs"
put_manifest "$C" docs '{"localChecks": [{"name": "reads-stdin", "command": "cat > /dev/null"}, {"name": "second-check", "command": "true"}]}'
run_checks "$C"
assert_eq "A5 a check that reads stdin does not eat the list" "layer-checks: OK (2/2 checks passed)" "$(last_line "$OUT")"

# Nothing declared: absent key, empty array, a layer without a manifest, a non-stack entry.
new_consumer none "core,tooling,stack/docs,stack/ui,stack/java"
put_manifest "$C" docs '{"localChecks": []}'
put_manifest "$C" ui '{"roles": []}'
run_checks "$C"
assert_eq "A6 no declaration: exit 0 (TLS-28)" "0" "$RC"
assert_eq "A6 no declaration: the zero line" "layer-checks: OK (0/0 checks passed)" "$OUT"

# An extra key inside an entry is ignored, as the role entries do.
new_consumer extra "core,tooling,stack/docs"
put_manifest "$C" docs '{"localChecks": [{"name": "docs-facts-check", "command": "true", "futureKey": {"a": 1}}]}'
run_checks "$C"
assert_eq "A7 an unknown key of an entry is ignored" "layer-checks: OK (1/1 checks passed)" "$(last_line "$OUT")"

# The order is the `# layers:` order, not the alphabet of the directories.
new_consumer order "core,tooling,stack/ui,stack/docs"
put_manifest "$C" docs "$DOCS"
put_manifest "$C" ui "$UI"
run_checks "$C"
assert_eq "A8 layer order is the order of the layers line" \
  "ok   ui-linkage-check
ok   ui-locale-check
ok   docs-facts-check
layer-checks: OK (3/3 checks passed)" "$OUT"

# ---- B: exit 2, naming the file -------------------------------------------------------------------------------
new_consumer noyml "core,tooling,stack/docs"
rm -f "$C/.claude/instructions.yml"
put_manifest "$C" docs "$DOCS"
run_checks "$C"
assert_eq "B1 no instructions.yml: exit 2 (TLS-29)" "2" "$RC"
assert_has "B1 the message names the file" "$OUT" ".claude/instructions.yml"
assert_lacks "B1 no verdict line" "$OUT" "layer-checks:"

new_consumer notjson "core,tooling,stack/docs"
put_manifest "$C" docs '{ "localChecks": [ '
run_checks "$C"
assert_eq "B2 a manifest that is not JSON: exit 2" "2" "$RC"
assert_has "B2 the message names the file" "$OUT" ".claude/stack/docs/layer.json"

# refuses_entry <label> <localChecks json value> <fragment of the message>
refuses_entry() {
  new_consumer "bad-$1" "core,tooling,stack/docs,stack/ui"
  put_manifest "$C" docs "$DOCS"
  put_manifest "$C" ui "{\"localChecks\": $2}"
  run_checks "$C"
  assert_eq "B3 $1: exit 2" "2" "$RC"
  assert_has "B3 $1 names the file" "$OUT" ".claude/stack/ui/layer.json"
  assert_has "B3 $1 names the cause" "$OUT" "$3"
  assert_eq "B3 $1 ran nothing, not even the valid layer before it" "no" "$([ -e "$C/ran.log" ] && echo yes || echo no)"
}
refuses_entry "not-an-array" '"x"' "must be an array"
refuses_entry "an-object" '{"name": "a", "command": "true"}' "must be an array"
refuses_entry "entry-not-object" '["true"]' "must be a JSON object"
refuses_entry "no-name" '[{"command": "true"}]' 'lacks the required field "name"'
refuses_entry "no-command" '[{"name": "a-check"}]' 'lacks the required field "command"'
refuses_entry "name-not-string" '[{"name": 1, "command": "true"}]' 'field "name"'
refuses_entry "empty-name" '[{"name": "", "command": "true"}]' 'field "name"'
refuses_entry "name-with-space" '[{"name": "a check", "command": "true"}]' 'field "name"'
refuses_entry "name-uppercase" '[{"name": "Check", "command": "true"}]' 'field "name"'
refuses_entry "command-not-string" '[{"name": "a-check", "command": ["true"]}]' 'field "command" must be a non-empty string'
refuses_entry "empty-command" '[{"name": "a-check", "command": ""}]' 'field "command" must be a non-empty string'
refuses_entry "blank-command" '[{"name": "a-check", "command": "   "}]' 'field "command" must be a non-empty string'
refuses_entry "multi-line-command" '[{"name": "a-check", "command": "true\nfalse"}]' 'single line'
refuses_entry "duplicate-in-layer" '[{"name": "a-check", "command": "true"}, {"name": "a-check", "command": "true"}]' "declared twice"
refuses_entry "duplicate-across-layers" '[{"name": "docs-facts-check", "command": "true"}]' 'collides with the check declared by .claude/stack/docs/layer.json'
refuses_entry "bad-entry-after-good" '[{"name": "a-check", "command": "true"}, 7]' "check entry #2"

# The manifest of an unselected layer is never read, even when it is broken.
new_consumer unread "core,tooling,stack/docs"
put_manifest "$C" docs "$DOCS"
put_manifest "$C" other '{ not json'
run_checks "$C"
assert_eq "B4 a broken manifest of an unselected layer is never read (TLS-27)" "layer-checks: OK (1/1 checks passed)" "$(last_line "$OUT")"

# ---- C: the preflight refuses before anything is planned ------------------------------------------------------
SRC="$WORK_DIR/src"
make_role_source "$SRC"
# mk_lc_layer <name> <manifest json>: a layer with one ordinary file, committed below.
mk_lc_layer() {
  mkdir -p "$SRC/stack/$1"
  printf '%s\n' "$2" > "$SRC/stack/$1/layer.json"
  printf '# note of %s\n' "$1" > "$SRC/stack/$1/note.md"
}
mk_lc_layer lcok '{"localChecks": [{"name": "lc-a", "command": "true"}, {"name": "lc-b", "command": "true", "future": 1}]}'
mk_lc_layer lcnone '{"localChecks": []}'
mk_lc_layer lcstr '{"localChecks": "true"}'
mk_lc_layer lcnoname '{"localChecks": [{"command": "true"}]}'
mk_lc_layer lcnocmd '{"localChecks": [{"name": "lc-nocmd"}]}'
mk_lc_layer lcbadname '{"localChecks": [{"name": "Lc Bad", "command": "true"}]}'
mk_lc_layer lcemptycmd '{"localChecks": [{"name": "lc-empty", "command": ""}]}'
mk_lc_layer lcdup '{"localChecks": [{"name": "lc-dup", "command": "true"}, {"name": "lc-dup", "command": "true"}]}'
mk_lc_layer lcclash1 '{"localChecks": [{"name": "lc-shared", "command": "true"}]}'
mk_lc_layer lcclash2 '{"localChecks": [{"name": "lc-shared", "command": "true"}]}'
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "local checks fixture layers"

# preflight <layers>: sets PF_RC, PF_OUT (stdout) and PF_ERR (stderr).
preflight() {
  PF_RC=0
  PF_ERR="$WORK_DIR/pf.err"
  PF_OUT="$(node "$LAYER_ROLES" preflight --source "$SRC" --tag HEAD --layers "core,tooling,$1" 2>"$PF_ERR")" || PF_RC=$?
  PF_ERR="$(cat "$PF_ERR")"
}
preflight "stack/lcok,stack/lcnone,stack/fixrole"
assert_eq "C1 valid declarations pass the preflight" "0" "$PF_RC"
preflight_refuses() { # <layer(s)> <layer named in the message> <fragment>
  preflight "$1"
  assert_eq "C2 $1 is refused (exit)" "1" "$PF_RC"
  assert_eq "C2 $1 prints no install plan" "" "$PF_OUT"
  assert_has "C2 $1 names the layer manifest" "$PF_ERR" "$2/layer.json"
  assert_has "C2 $1 names the cause" "$PF_ERR" "$3"
}
preflight_refuses "stack/lcstr" "stack/lcstr" '"localChecks" must be an array'
preflight_refuses "stack/lcnoname" "stack/lcnoname" 'lacks the required field "name"'
preflight_refuses "stack/lcnocmd" "stack/lcnocmd" 'lacks the required field "command"'
preflight_refuses "stack/lcbadname" "stack/lcbadname" 'field "name"'
preflight_refuses "stack/lcemptycmd" "stack/lcemptycmd" 'check entry "lc-empty" field "command"'
preflight_refuses "stack/lcdup" "stack/lcdup" 'check entry "lc-dup" is declared twice'
preflight_refuses "stack/lcclash1,stack/lcclash2" "stack/lcclash2" 'check name "lc-shared"'

# ---- D: the shipped declarations -----------------------------------------------------------------------------
# shipped <layer>: the `name<TAB>command` lines the SOURCE manifest of stack/<layer> declares.
shipped() {
  node -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    for (const c of m.localChecks || []) process.stdout.write(c.name + "\t" + c.command + "\n");
  ' "$REPO_ROOT/stack/$1/layer.json" | tr -d '\r'
}
TAB="$(printf '\t')"
assert_eq "D1 stack/docs declares docs-facts-check (VEN-LCHK-4)" \
  "docs-facts-check${TAB}node .claude/stack/docs/tooling/docs-facts.cjs check" "$(shipped docs)"
assert_eq "D1 stack/ui declares ui-linkage-check and ui-locale-check, in that order" \
  "ui-linkage-check${TAB}node .claude/stack/ui/tooling/ui-linkage.cjs check
ui-locale-check${TAB}node .claude/stack/ui/tooling/ui-locale.cjs check" "$(shipped ui)"
assert_eq "D1 stack/angular declares angular-structure" \
  "angular-structure${TAB}node .claude/stack/angular/tooling/angular-structure.mjs src" "$(shipped angular)"
assert_eq "D1 stack/react declares react-structure (VEN-LCHK-4)" \
  "react-structure${TAB}node .claude/stack/react/tooling/react-structure.mjs src" "$(shipped react)"
# Every other stack layer's manifest, read as the runner would, declares what is expected and nothing else.
for layer in $(cd "$REPO_ROOT/stack" && ls); do
  case "$layer" in docs|ui|angular|react) continue ;; esac
  [ -f "$REPO_ROOT/stack/$layer/layer.json" ] || continue
  assert_eq "D1 stack/$layer declares no check" "" "$(shipped "$layer")"
done
# Each declared command is a script line of a CI fragment of the same layer (the same command its CI job runs, VEN-LCHK-3),
# and runs with node alone: no installed tool, no network.
for layer in docs ui angular react; do
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    cmd="${line#*"$TAB"}"
    found="no"
    for frag in "$REPO_ROOT/stack/$layer"/ci/*.yml; do
      if grep -qxF "    - $cmd" "$frag"; then found="yes"; fi
    done
    assert_eq "D2 the command of ${line%%"$TAB"*} is a script line of a CI job of stack/$layer (VEN-LCHK-3)" "yes" "$found"
    case "$cmd" in
      "node "*) ;;
      *) fail "D2 ${line%%"$TAB"*} runs with node alone" "command [$cmd] does not start with node" ;;
    esac
    case "$cmd" in
      *linked-fetch*|*stylelint*|*eslint*|*playwright*|*mvn*|*npm*|*pnpm*|*npx*|*curl*)
        fail "D2 ${line%%"$TAB"*} needs no installed tool and no network" "command [$cmd] names one" ;;
    esac
  done <<EOF
$(shipped "$layer")
EOF
done
# The README of each declaring layer names its localChecks (VEN-LCHK-4).
for layer in docs ui angular react; do
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    assert_has "D3 stack/$layer/README.md names the check ${line%%"$TAB"*} (VEN-LCHK-4)" "$(cat "$REPO_ROOT/stack/$layer/README.md")" "\`${line%%"$TAB"*}\`"
    assert_has "D3 stack/$layer/README.md names the command of ${line%%"$TAB"*}" "$(cat "$REPO_ROOT/stack/$layer/README.md")" "\`${line#*"$TAB"}\`"
  done <<EOF
$(shipped "$layer")
EOF
done

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all layer-checks cases passed (the runner prints a line per check and a verdict, runs every check in layer order and never an unselected layer's, exits 0/1/2 as specified, and the preflight refuses an invalid localChecks naming the layer and the entry)"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
