#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# End-to-end oracle for the layers a layer requires (the `requires` key of stack/<name>/layer.json), as
# handled by bootstrap.sh: REAL `bootstrap.sh --tag HEAD --source <fixture repo>` runs against scratch
# consumer repositories. The resolution rules themselves (transitive order, every refusal cause, the
# real docs/java/modules layers) are tests/layer-requires-resolve.test.sh; this file keeps to what only a
# real run shows, with as few full runs as possible (each is slow): three.
#
# Facts covered:
#   VEN-LREQ-4   the run prints one line naming the auto-included layer and its requirer
#   VEN-LREQ-5   the auto-included layer joins the set as an ordinary member (vendored, hashed)
#   VEN-LREQ-6   an explicit selection dropping a vendored required layer is refused, the target untouched
#   VEN-LREQ-7   an unknown required layer is refused before anything is written
#   VEN-LREQ-8   a cycle is refused before anything is written
#   VEN-LREQ-9   the refusals happen before the first byte, the role plan included: a requirement that
#                is refused hides a role-name collision of the layer, which would otherwise fail first
#   VEN-LREQ-10  the `# layers:` line records the effective set; a re-run without --layers reproduces it,
#                announcing nothing (sync-instructions / apply.sh only pass that recorded set to bootstrap.sh)
#   VEN-LREQ-11  a run whose layers declare no requirement prints no auto line and records the set as given
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core-coreutils CI job
# (the drift guard needs GNU sha256sum). Needs bash, git, node and GNU coreutils on PATH; no network.
#
# Usage: bash tests/layer-requires-bootstrap.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
SHA_VERSION_TEXT="$(sha256sum --version 2>&1 || true)"
case "$SHA_VERSION_TEXT" in *GNU*) true ;; *) false ;; esac \
  || { echo "ERROR: GNU coreutils sha256sum required (the drift guard runs sha256sum -c --strict)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-requires-bootstrap-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }
exists() { [ -e "$1" ] && echo yes || echo no; }

# The fixture source of the layer-role tests plus the requirement layers (committed as a second commit,
# so the role fixtures stay byte-for-byte the shared ones):
#   lreqbase   an ordinary layer, the required one
#   lreqweb    requires lreqbase
#   lreqnone   requires nothing (its manifest has no requires key)
#   lrequnk    requires a layer that does not exist
#   lreqcyc    requires itself
#   lreqclash  requires lreqbase AND ships a role named like a core role: the requirement refusal wins
SRC="$WORK_DIR/src"
make_role_source "$SRC"
mkdir -p "$SRC/stack/lreqbase" "$SRC/stack/lreqweb" "$SRC/stack/lreqnone" "$SRC/stack/lrequnk" "$SRC/stack/lreqcyc"
printf '# base\n' > "$SRC/stack/lreqbase/note.md"
printf '# web\n' > "$SRC/stack/lreqweb/note.md"
printf '{"requires": ["stack/lreqbase"]}\n' > "$SRC/stack/lreqweb/layer.json"
printf '# none\n' > "$SRC/stack/lreqnone/note.md"
printf '{"roles": []}\n' > "$SRC/stack/lreqnone/layer.json"
printf '# unk\n' > "$SRC/stack/lrequnk/note.md"
printf '{"requires": ["stack/lreqmissing"]}\n' > "$SRC/stack/lrequnk/layer.json"
printf '# cyc\n' > "$SRC/stack/lreqcyc/note.md"
printf '{"requires": ["stack/lreqcyc"]}\n' > "$SRC/stack/lreqcyc/layer.json"
mk_role_files "$SRC" lreqclash coder
printf '{"requires": ["stack/lreqmissing"], "roles": [{"name": "coder", "skill": "roles/coder/SKILL.md", "agent": "roles/coder/agent.md", "patterns": "roles/coder/patterns.md"}]}\n' \
  > "$SRC/stack/lreqclash/layer.json"
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "requirement layers"

new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
# run <target> [bootstrap args...]: sets OUT and RC; the caller asserts.
run() {
  local t="$1"
  shift
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$t" --tag HEAD --source "$SRC" "$@" 2>&1)" || RC=$?
}
layers_line() { grep '^# layers:' "$1/.claude/instructions.yml" || true; }
drift() { ( cd "$1" && sh .claude/tooling/instructions-drift.sh 2>&1 ); }

# ---- A: the refusals happen before anything is written (VEN-LREQ-7, 8, 9) ---------------------------
new_target unk
run "$T" --layers stack/lrequnk
assert_eq "A1 an unknown required layer is refused" "1" "$RC"
assert_has "A1 the message names the declaring layer and the unknown name" "$OUT" 'stack/lrequnk/layer.json requires "stack/lreqmissing"'
assert_eq "A1 nothing was written" "no" "$(exists "$T/.claude")"

new_target cyc
run "$T" --layers stack/lreqcyc
assert_eq "A2 a cycle is refused" "1" "$RC"
assert_has "A2 the message names the layers in order" "$OUT" "stack/lreqcyc -> stack/lreqcyc"
assert_eq "A2 nothing was written" "no" "$(exists "$T/.claude")"

new_target clash
run "$T" --layers stack/lreqclash
assert_eq "A3 a refused requirement stops the run" "1" "$RC"
assert_has "A3 before the role plan: the requirement is the reported cause" "$OUT" 'stack/lreqclash/layer.json requires "stack/lreqmissing"'
assert_lacks "A3 the role-name collision of the same layer is never reached" "$OUT" 'role name "coder"'
assert_eq "A3 nothing was written" "no" "$(exists "$T/.claude")"

# ---- B: auto-include, the recorded set, a re-run (VEN-LREQ-4, 5, 10) -------------------------------------
new_target web
run "$T" --layers stack/lreqweb
assert_eq "B1 exit" "0" "$RC"
assert_has "B1 one line names the auto-included layer and its requirer" "$OUT" "Layer stack/lreqbase auto-included: required by stack/lreqweb"
assert_eq "B1 the line is printed once" "1" "$(printf '%s\n' "$OUT" | grep -c 'auto-included' || true)"
assert_eq "B2 the manifest records the effective set" "# layers: core,tooling,stack/lreqweb,stack/lreqbase" "$(layers_line "$T")"
assert_eq "B3 the auto-included layer is vendored like any other" "yes" "$(exists "$T/.claude/stack/lreqbase/note.md")"
assert_eq "B3 the requiring layer is vendored" "yes" "$(exists "$T/.claude/stack/lreqweb/note.md")"
assert_has "B3 the drift guard tracks the auto-included layer" "$(grep 'stack/lreqbase/note.md' "$T/.claude/instructions.yml" || true)" "stack/lreqbase/note.md"
assert_has "B3 and passes" "$(drift "$T")" "OK"
SUM_B="$(cd "$T" && find .claude -type f | sort | while read -r f; do sha256sum "$f"; done)"
WEB="$T"

# A re-run at the same tag without --layers reads the recorded set back and reproduces it. The sync-instructions
# and apply.sh routes hand that recorded set to bootstrap.sh as --layers, so the same call is made explicit too.
run "$WEB"
assert_eq "B4 re-run exit" "0" "$RC"
assert_lacks "B4 a recorded layer is not announced again" "$OUT" "auto-included"
assert_eq "B4 the recorded set is unchanged" "# layers: core,tooling,stack/lreqweb,stack/lreqbase" "$(layers_line "$WEB")"
assert_eq "B4 every vendored file is byte-identical" "$SUM_B" "$(cd "$WEB" && find .claude -type f | sort | while read -r f; do sha256sum "$f"; done)"

# ---- C: orphaning against the recorded set (VEN-LREQ-6) ----------------------------------------------
run "$WEB" --layers stack/lreqweb
assert_eq "C1 an explicit selection that drops the vendored required layer is refused" "1" "$RC"
assert_has "C1 the message names the dependent" "$OUT" "keeps stack/lreqweb"
assert_has "C1 the message names the required layer" "$OUT" "drops stack/lreqbase"
assert_eq "C1 the target is untouched: manifest" "# layers: core,tooling,stack/lreqweb,stack/lreqbase" "$(layers_line "$WEB")"
assert_eq "C1 the target is untouched: files" "$SUM_B" "$(cd "$WEB" && find .claude -type f | sort | while read -r f; do sha256sum "$f"; done)"

# The same refusal when the recorded manifest has CRLF line endings (a Windows checkout with autocrlf):
# the last recorded layer must not lose its place to a trailing CR. The refusal writes nothing, so the target stays usable.
sed 's/$/\r/' "$WEB/.claude/instructions.yml" > "$WEB/.claude/instructions.crlf"
mv "$WEB/.claude/instructions.crlf" "$WEB/.claude/instructions.yml"
run "$WEB" --layers stack/lreqweb
assert_eq "C2 the orphaning refusal also holds against a CRLF manifest" "1" "$RC"
assert_has "C2 the message names the required layer" "$OUT" "drops stack/lreqbase"

# ---- D: a layer without requirements is unchanged (VEN-LREQ-11) ---------------------------------------
new_target none
run "$T" --layers stack/lreqnone
assert_eq "D1 exit" "0" "$RC"
assert_lacks "D1 no auto-include line" "$OUT" "auto-included"
assert_eq "D1 the manifest records the set as given" "# layers: core,tooling,stack/lreqnone" "$(layers_line "$T")"
assert_eq "D1 no other stack layer is vendored" "lreqnone" "$(cd "$T/.claude/stack" && ls | tr '\n' ' ' | sed 's/ $//')"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: a required layer is auto-included, announced and recorded; a re-run reproduces it; orphaning, unknown and cyclic requirements are refused before anything is written; a layer without requirements is unchanged (cases A-D)"
