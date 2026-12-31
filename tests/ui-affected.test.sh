#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for `stack/ui/tooling/ui-affected.cjs` (agent-core Task #928; the UI-AFF facts in docs/ui/affected.md):
# which components a merge request must screenshot. Every rule has a case: the changed paths (rename,
# deletion, a path with a space), the three verdicts and their text and JSON bytes, the transitive and
# cyclic composition closure, element styles and specs, the global base, tokens, the conservative
# fallback for an unclassifiable path under a UI root, ignored and test paths, a path matching two
# config entries, the config file, `--map`, `--full`, and the exit codes. Fixture projects come from
# tests/lib/ui-fixture.sh and live in a throwaway git repository; the script runs against its
# WORKING-TREE copy.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node, git and cmp on PATH; no network. Git identity is
# set inline on every commit (no global config is read or written).
#
# Usage: sh tests/ui-affected.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
AFF="$REPO_ROOT/stack/ui/tooling/ui-affected.cjs"

[ -f "$AFF" ] || { echo "ERROR: ui-affected.cjs not found at $AFF" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v cmp >/dev/null 2>&1 || { echo "ERROR: cmp not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-affected-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

. "$SCRIPT_DIR/lib/ui-fixture.sh"

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }

# NL-joined lines, for expected values
nl() { _first=1; for _l in "$@"; do if [ "$_first" = 1 ]; then printf '%s' "$_l"; _first=0; else printf '\n%s' "$_l"; fi; done; }

# git in the fixture repo; identity inline, never global config
G() {
  _gr="$1"; shift
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
    git -C "$_gr" -c core.autocrlf=false -c core.quotepath=true "$@"
}
commit_all() { G "$R" add -A; G "$R" commit -q -m change; }
reset_base() { G "$R" reset -q --hard base; G "$R" clean -fdq; }

# aff <args...>: runs against $R; sets OUT (stdout), ERR (stderr), RC
aff() {
  RC=0
  node "$AFF" --root "$R" "$@" > "$WORK_DIR/out" 2> "$WORK_DIR/err" || RC=$?
  OUT="$(cat "$WORK_DIR/out")"
  ERR="$(cat "$WORK_DIR/err")"
}
# check <label> <expected stdout> [args]: --target base unless the args say otherwise
check() {
  _label="$1"; _exp="$2"; shift 2
  aff --target base "$@"
  assert_eq "$_label (exit)" "0" "$RC"
  assert_eq "$_label" "$_exp" "$OUT"
}

CFG='{
  "globalBase": ["design/base/"],
  "tokens": ["design/tokens/t.css"],
  "ignore": ["src/ignored", "design/base/ignored.css"],
  "roots": ["lib/ui"]
}'

# ---- the fixture project ---------------------------------------------------------------------
R="$(new_root proj)"
G "$R" init -q
spec "$R" DS-BUTTON 1
spec "$R" DS-FIELD-TEXT 1
spec "$R" DS-CHIP 1
spec "$R" DS-CARD 1
# DS-CARD shares a style file with DS-BUTTON
put "$R" src/ui/base/controls/ds-card/design/ds-card.json '{
  "level": "base", "id": "DS-CARD", "version": 1, "sizes": [], "variants": [],
  "states": [{ "name": "default", "sample": "src/ui/base/controls/ds-card/design/samples/default.html" }],
  "events": [], "textSlots": [],
  "styles": ["src/ui/base/controls/ds-card/design/ds-card.css", "design/styles/shared.css"]
}'
put "$R" src/ui/base/controls/ds-button/design/ds-button.json '{
  "level": "base", "id": "DS-BUTTON", "version": 1, "sizes": [], "variants": [],
  "states": [{ "name": "default", "sample": "src/ui/base/controls/ds-button/design/samples/default.html" }],
  "events": [], "textSlots": [],
  "styles": ["src/ui/base/controls/ds-button/design/ds-button.css", "design/styles/shared.css"]
}'
put "$R" design/styles/shared.css "x"
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 1;"
put "$R" src/field/field.tsx "// implements DS-FIELD-TEXT@1
export const F = 1;"
put "$R" src/card/card.tsx "// implements DS-CARD@1
export const C = 1;"
put "$R" src/form/login.tsx "// implements DS-LOGIN@1
import { B } from '../button';
import { F } from '../field/field';"
put "$R" src/page/page.tsx "// implements DS-PAGE@1
import { L } from '../form/login';"
put "$R" src/loop/a.ts "// implements DS-LOOPA@1
import { b } from './b';"
put "$R" src/loop/b.ts "// implements DS-LOOPB@1
import { a } from './a';"
put "$R" "src/sp ace/c.tsx" "// implements DS-SPACE@1
export const S = 1;"
put "$R" src/helper.ts "export const h = 1;"
put "$R" src/ignored/story.ts "export const s = 1;"
put "$R" design/base/reset.css "x"
put "$R" design/base/ignored.css "x"
put "$R" design/base-extra/a.css "x"
put "$R" design/tokens/t.css "x"
put "$R" design/tokens/other.css "x"
put "$R" README.md "x"
put "$R" .claude/ui-affected.json "$CFG"
G "$R" add -A
G "$R" commit -q -m base
G "$R" tag base

# ---- A: components and the closure (UI-AFF-11, UI-AFF-4, UI-AFF-5) ------------------------------
reset_base
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 2;"
commit_all
check "UI-AFF-11 a changed component selects itself and every composer, transitively (button -> login -> page)" \
  "$(nl components src/button/index.tsx src/form/login.tsx src/page/page.tsx)"

reset_base
put "$R" src/page/page.tsx "// implements DS-PAGE@1
import { L } from '../form/login';
export const P = 2;"
commit_all
check "UI-AFF-11 a composer on top of the chain selects only itself" "$(nl components src/page/page.tsx)"

reset_base
put "$R" src/loop/a.ts "// implements DS-LOOPA@1
import { b } from './b';
export const a = 2;"
commit_all
check "UI-AFF-11 a cycle terminates and lists each component once" "$(nl components src/loop/a.ts src/loop/b.ts)"

reset_base
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 2;"
put "$R" src/field/field.tsx "// implements DS-FIELD-TEXT@1
export const F = 2;"
commit_all
check "UI-AFF-11 UI-AFF-4 two seeds sharing a composer list it once, the list is sorted" \
  "$(nl components src/button/index.tsx src/field/field.tsx src/form/login.tsx src/page/page.tsx)"

reset_base
put "$R" "src/sp ace/c.tsx" "// implements DS-SPACE@1
export const S = 2;"
commit_all
check "UI-AFF-2 a component path with a space is read whole" "$(nl components 'src/sp ace/c.tsx')"

# ---- B: element styles and specs (UI-AFF-14) ----------------------------------------------------
reset_base
put "$R" src/ui/base/controls/ds-button/design/ds-button.css "changed"
commit_all
check "UI-AFF-14 a changed element style selects the element's components and their composers" \
  "$(nl components src/button/index.tsx src/form/login.tsx src/page/page.tsx)"

reset_base
put "$R" design/styles/shared.css "changed"
commit_all
check "UI-AFF-14 a style listed by two elements selects the components of both" \
  "$(nl components src/button/index.tsx src/card/card.tsx src/form/login.tsx src/page/page.tsx)"

reset_base
put "$R" src/ui/base/controls/ds-field-text/design/ds-field-text.json "$(cat "$R/src/ui/base/controls/ds-field-text/design/ds-field-text.json")
"
commit_all
check "UI-AFF-14 a changed element spec selects the element's components and their composers" \
  "$(nl components src/field/field.tsx src/form/login.tsx src/page/page.tsx)"

reset_base
put "$R" src/ui/base/controls/ds-chip/design/ds-chip.css "changed"
commit_all
check "UI-AFF-14 a style of an element no component declares selects nothing" "none"

reset_base
put "$R" src/ui/base/controls/ds-chip/design/ds-chip.json "$(cat "$R/src/ui/base/controls/ds-chip/design/ds-chip.json")
"
commit_all
check "UI-AFF-14 the spec of an element no component declares selects nothing" "none"

reset_base
put "$R" design/styles/unlisted.css "x"
commit_all
check "UI-AFF-14 UI-AFF-17 a style file no element lists, outside every root, is not UI-relevant" "none"

# ---- C: global base, tokens, config entries (UI-AFF-8, UI-AFF-9, UI-AFF-12, UI-AFF-13, UI-AFF-16) -
reset_base
put "$R" design/base/reset.css "changed"
commit_all
check "UI-AFF-12 a path under a global base directory forces a full run, naming path and entry" \
  "$(nl 'full run' 'reason: design/base/reset.css: global base (design/base)')"

reset_base
put "$R" design/base/reset.inline.css "changed"
commit_all
check "UI-AFF-23 UI-AFF-12 a changed generated copy under a global base is judged as its source: full run naming the source path" \
  "$(nl 'full run' 'reason: design/base/reset.css: global base (design/base)')"

reset_base
put "$R" "$(edir DS-BUTTON)/design/ds-button.inline.css" "changed"
commit_all
check "UI-AFF-23 UI-AFF-14 a changed generated copy selects what its source stylesheet selects (the element's components and their composers)" \
  "$(nl components src/button/index.tsx src/form/login.tsx src/page/page.tsx)"

reset_base
put "$R" design/tokens/t.inline.css "changed"
commit_all
check "UI-AFF-23 a copy of a token stylesheet is judged as the token entry of its source" \
  "$(nl 'full run' 'reason: design/tokens/t.css: token (design/tokens/t.css)')"

reset_base
put "$R" design/base/ignored.inline.css "changed"
commit_all
check "UI-AFF-23 UI-AFF-10 a copy of a file in both globalBase and ignore is judged as its source: full run" \
  "$(nl 'full run' 'reason: design/base/ignored.css: global base (design/base)')"

reset_base
put "$R" "$(edir DS-CHIP)/design/ds-chip.inline.css" "changed"
commit_all
check "UI-AFF-23 UI-AFF-14 a copy of a style no component declares selects nothing, like its source" "none"

# The frame stylesheet of an entity (`design/<name>.frame.css`) is a file of its design/ subfolder like any other: it selects the entity and its hosts.
for _f in ds-button.frame.css ds-button.frame.inline.css; do
  reset_base
  put "$R" "$(edir DS-BUTTON)/design/$_f" ".stage { margin: 0; }"
  commit_all
  check "UI-WEB-620 UI-AFF-14 a changed $_f selects the element and its hosts and nothing else" \
    "$(nl components src/button/index.tsx src/form/login.tsx src/page/page.tsx)"
done

reset_base
put "$R" design/tokens/t.css "changed"
commit_all
check "UI-AFF-13 a token path forces a full run, naming path and entry" \
  "$(nl 'full run' 'reason: design/tokens/t.css: token (design/tokens/t.css)')"

reset_base
put "$R" design/tokens/other.css "changed"
commit_all
check "UI-AFF-9 a file entry matches only that file (design/tokens/other.css is no token)" "none"

reset_base
put "$R" design/base-extra/a.css "changed"
commit_all
check "UI-AFF-9 a directory entry matches below it, never a sibling that shares the prefix (design/base-extra)" "none"

reset_base
put "$R" design/base/ignored.css "changed"
commit_all
check "UI-AFF-10 a path in both globalBase and ignore forces a full run (the stricter outcome first)" \
  "$(nl 'full run' 'reason: design/base/ignored.css: global base (design/base)')"

reset_base
put "$R" design/b/x.css "x"
commit_all
put "$R" .claude/ui-affected.json '{ "globalBase": ["design/b", "design"], "tokens": ["design/b"] }'
check "UI-AFF-9 UI-AFF-10 UI-AFF-21 a path matching two entries names the first in byte order, and globalBase before tokens" \
  "$(nl 'full run' 'reason: design/b/x.css: global base (design)')"

reset_base
put "$R" design/tokens/t.css "changed"
put "$R" design/base/reset.css "changed"
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 3;"
commit_all
check "UI-AFF-16 UI-AFF-4 a full run lists one sorted reason per causing path and none for paths that only selected components" \
  "$(nl 'full run' 'reason: design/base/reset.css: global base (design/base)' 'reason: design/tokens/t.css: token (design/tokens/t.css)')"

reset_base
put "$R" design/base/reset.css "changed"
commit_all
put "$R" .claude/ui-affected.json '{}'
check "UI-AFF-12 UI-AFF-8 an empty config has no global base: the reset file is outside every root" "none"

# ---- D: the conservative fallback (UI-AFF-15) -----------------------------------------------------
reset_base
put "$R" src/helper.ts "export const h = 2;"
commit_all
check "UI-AFF-15 UI-AFF-26 a helper without a declaration under a component directory forces a full run, with the reason" \
  "$(nl 'full run' 'reason: src/helper.ts: unknown entry (src/helper.ts)')"

reset_base
put "$R" src/helper.ts "export const h = 2;"
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 4;"
commit_all
check "UI-AFF-4 a full run wins over a list" \
  "$(nl 'full run' 'reason: src/helper.ts: unknown entry (src/helper.ts)')"

reset_base
G "$R" rm -q src/card/card.tsx
G "$R" commit -q -m delete
check "UI-AFF-2 UI-AFF-3 UI-AFF-15 a deleted component is in no map entry: its old path is unclassified, a full run" \
  "$(nl 'full run' 'reason: src/card/card.tsx: unclassified under UI root (src)')"

reset_base
G "$R" mv src/card/card.tsx src/card/card2.tsx
G "$R" commit -q -m rename
check "UI-AFF-2 a rename contributes both paths: the old one forces a full run, the new one is a component" \
  "$(nl 'full run' 'reason: src/card/card.tsx: unclassified under UI root (src)')"

reset_base
G "$R" mv src/helper.ts "src/sp ace/helper moved.ts"
G "$R" commit -q -m rename2
check "UI-AFF-2 UI-AFF-15 both sides of a rename are reported, a space in the path kept whole (sorted)" \
  "$(nl 'full run' 'reason: src/helper.ts: unclassified under UI root (src)' 'reason: src/sp ace/helper moved.ts: unknown entry (src/sp ace/helper moved.ts)')"

reset_base
put "$R" lib/ui/x.ts "x"
commit_all
check "UI-AFF-15 UI-AFF-8 a file under an extra root forces a full run" \
  "$(nl 'full run' 'reason: lib/ui/x.ts: unknown entry (lib/ui/x.ts)')"

reset_base
put "$R" lib/ui/x.ts "x"
commit_all
put "$R" .claude/ui-affected.json '{}'
check "UI-AFF-17 the same file without the extra root lies under no root: not UI-relevant" "none"

reset_base
put "$R" "$(edir DS-BUTTON)/notes.md" "x"
commit_all
check "UI-AFF-15 a stray file in an entity folder, outside its design subfolder, is unclassified" \
  "$(nl 'full run' "reason: $(edir DS-BUTTON)/notes.md: unclassified under UI root (src)")"

# ---- E: not UI-relevant (UI-AFF-17) -----------------------------------------------------------------
reset_base
put "$R" README.md "changed"
put "$R" docs/x.md "x"
commit_all
check "UI-AFF-17 UI-AFF-26 paths outside every UI root are not UI-relevant: none" "none"

reset_base
put "$R" src/button/index.spec.tsx "x"
put "$R" src/helper.test.ts "x"
commit_all
check "UI-AFF-17 UI-AFF-26 *.spec.* and *.test.* files under a root are not UI-relevant" "none"

reset_base
put "$R" src/ignored/story.ts "changed"
commit_all
check "UI-AFF-17 an ignored directory under a root is not UI-relevant" "none"

reset_base
check "UI-AFF-17 UI-AFF-4 an empty list of changed paths is none, exit 0 (a skipped job, not a failed one)" "none"

reset_base
put "$R" README.md "changed"
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 5;"
commit_all
check "UI-AFF-4 a list wins over none" "$(nl components src/button/index.tsx src/form/login.tsx src/page/page.tsx)"

# ---- F: output bytes (UI-AFF-5, UI-AFF-6) -------------------------------------------------------------
reset_base
put "$R" src/loop/b.ts "// implements DS-LOOPB@1
import { a } from './a';
export const b = 2;"
commit_all
aff --target base
[ -n "$(cat "$WORK_DIR/out")" ] && [ -z "$(tail -c 1 "$WORK_DIR/out")" ] || fail "UI-AFF-5 every line ends with a line feed" "the output does not end with one"
assert_eq "UI-AFF-5 nothing but the verdict lines on stdout, nothing on stderr" "" "$ERR"
aff --target base --json
cat > "$WORK_DIR/expected-components.json" <<'EOF'
{
  "version": 1,
  "verdict": "components",
  "components": [
    "src/loop/a.ts",
    "src/loop/b.ts"
  ],
  "reasons": []
}
EOF
cmp -s "$WORK_DIR/out" "$WORK_DIR/expected-components.json" || fail "UI-AFF-6 components JSON bytes" "$(cat "$WORK_DIR/out")"

reset_base
put "$R" design/tokens/t.css "changed"
commit_all
aff --target base --json
cat > "$WORK_DIR/expected-full.json" <<'EOF'
{
  "version": 1,
  "verdict": "full",
  "components": [],
  "reasons": [
    "design/tokens/t.css: token (design/tokens/t.css)"
  ]
}
EOF
cmp -s "$WORK_DIR/out" "$WORK_DIR/expected-full.json" || fail "UI-AFF-6 full JSON bytes (verdict word full, not full run)" "$(cat "$WORK_DIR/out")"

reset_base
aff --target base --json
cat > "$WORK_DIR/expected-none.json" <<'EOF'
{
  "version": 1,
  "verdict": "none",
  "components": [],
  "reasons": []
}
EOF
cmp -s "$WORK_DIR/out" "$WORK_DIR/expected-none.json" || fail "UI-AFF-6 none JSON bytes" "$(cat "$WORK_DIR/out")"
assert_eq "UI-AFF-7 UI-AFF-4 none exits 0" "0" "$RC"

# ---- G: --map (UI-AFF-3) -----------------------------------------------------------------------------
# A hand-written map: the working tree holds no component at all, only the paths git reports.
M="$(new_root mapproj)"
G "$M" init -q
put "$M" web/lib/a.ts "x"
put "$M" web/lib/b.ts "x"
put "$M" web/lib/c.ts "x"
put "$M" web/lib/d.ts "x"
put "$M" web/theme/s.css "x"
put "$M" .claude/ui-linkage.json '{ "components": ["web/lib"] }'
spec "$M" DS-D 1
spec "$M" DS-GONE 1
G "$M" add -A
G "$M" commit -q -m base
G "$M" tag base
cat > "$WORK_DIR/map.json" <<'EOF'
{
  "components": {
    "web/lib/a.ts": { "composes": [], "implements": { "DS-A": 1 } },
    "web/lib/b.ts": { "composes": ["web/lib/a.ts"], "implements": { "DS-B": 1 } },
    "web/lib/c.ts": { "composes": ["web/lib/b.ts"], "implements": { "DS-C": 1 } },
    "web/lib/d.ts": { "composes": [], "implements": { "DS-D": 1 } }
  },
  "elements": {
    "DS-A": { "components": ["web/lib/a.ts"], "styles": ["web/theme/s.css"], "version": 1 },
    "DS-D": { "components": ["web/lib/d.ts"], "styles": ["web/theme/d.css"], "version": 1 }
  },
  "version": 1
}
EOF
R="$M"
put "$M" web/lib/a.ts "y"
G "$M" commit -q -am a
aff --target base --map "$WORK_DIR/map.json"
assert_eq "UI-AFF-3 UI-AFF-11 --map: the transitive chain a <- b <- c from a fixture map" "$(nl components web/lib/a.ts web/lib/b.ts web/lib/c.ts)" "$OUT"
assert_eq "UI-AFF-3 --map exit" "0" "$RC"
G "$M" reset -q --hard base
put "$M" web/theme/s.css "y"
G "$M" commit -q -am s
aff --target base --map "$WORK_DIR/map.json"
assert_eq "UI-AFF-14 --map: an element style seeds the element's components, composers follow (roots from ui-linkage.json)" "$(nl components web/lib/a.ts web/lib/b.ts web/lib/c.ts)" "$OUT"
G "$M" reset -q --hard base
put "$M" web/lib/new.ts "y"
G "$M" add -A
G "$M" commit -q -m new
aff --target base --map "$WORK_DIR/map.json"
assert_eq "UI-AFF-15 --map: a file the map does not know under the configured component directory is a full run" "$(nl 'full run' 'reason: web/lib/new.ts: unknown entry (web/lib/new.ts)')" "$OUT"
G "$M" reset -q --hard base
put "$M" "$(edir DS-D)/design/samples/default.html" "y"
G "$M" add -A
G "$M" commit -q -m spec
aff --target base --map "$WORK_DIR/map.json"
assert_eq "UI-AFF-14 UI-ENT-3 --map: a file in the design subfolder of the entity whose id is a map element seeds its components" "$(nl components web/lib/d.ts)" "$OUT"
G "$M" reset -q --hard base
put "$M" "$(edir DS-GONE)/design/samples/default.html" "y"
G "$M" add -A
G "$M" commit -q -m spec2
aff --target base --map "$WORK_DIR/map.json"
assert_eq "UI-AFF-14 UI-AFF-15 a file in the design subfolder of an entity whose id the map lacks is unclassified: full run" "$(nl 'full run' "reason: $(edir DS-GONE)/design/samples/default.html: unclassified under UI root ($(edir DS-GONE))")" "$OUT"

printf '%s' '{"version": 2}' > "$WORK_DIR/bad-map.json"
aff --target base --map "$WORK_DIR/bad-map.json"
assert_eq "UI-AFF-3 UI-AFF-7 a --map file of the wrong shape is a usage error" "2" "$RC"
assert_eq "UI-AFF-7 a usage error leaves stdout empty" "" "$OUT"
printf '%s' 'not json' > "$WORK_DIR/bad-map.json"
aff --target base --map "$WORK_DIR/bad-map.json"
assert_eq "UI-AFF-3 UI-AFF-7 an unparsable --map file is a usage error" "2" "$RC"
aff --target base --map "$WORK_DIR/does-not-exist.json"
assert_eq "UI-AFF-3 UI-AFF-7 an unreadable --map file is a usage error" "2" "$RC"

# ---- H: failures and usage errors (UI-AFF-2, UI-AFF-3, UI-AFF-7, UI-AFF-8) ----------------------------
R="$(new_root proj2)"
G "$R" init -q
spec "$R" DS-BUTTON 1
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 1;"
G "$R" add -A
G "$R" commit -q -m base
G "$R" tag base
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 2;"
G "$R" commit -q -am change

aff --target base
assert_eq "UI-AFF-1 UI-AFF-3 without any config file the map is built from the tree" "$(nl components src/button/index.tsx)" "$OUT"

aff --target no-such-ref
assert_eq "UI-AFF-2 UI-AFF-7 an unresolvable ref is a failure, exit 1" "1" "$RC"
assert_eq "UI-AFF-7 a failure leaves stdout empty" "" "$OUT"
case "$ERR" in *no-such-ref*) ;; *) fail "UI-AFF-2 the message names the ref" "$ERR" ;; esac

NOGIT="$(new_root nogit)"
RC=0
node "$AFF" --root "$NOGIT" --target base > "$WORK_DIR/out" 2> "$WORK_DIR/err" || RC=$?
assert_eq "UI-AFF-2 a root that is not a git work tree is a failure, exit 1" "1" "$RC"
assert_eq "UI-AFF-2 and prints no verdict" "" "$(cat "$WORK_DIR/out")"

aff
assert_eq "UI-AFF-7 a missing --target without --full is a usage error" "2" "$RC"
aff --target base --bogus
assert_eq "UI-AFF-7 an unknown option is a usage error" "2" "$RC"
aff --target
assert_eq "UI-AFF-7 --target without a value is a usage error" "2" "$RC"
aff --target --json
assert_eq "UI-AFF-2 a --target that looks like an option is a usage error, never handed to git" "2" "$RC"

# a malformed spec: MALFORMED lines on stderr, no verdict, exit 1
put "$R" src/ui/base/controls/ds-bad/design/ds-bad.json '{ "version": 1 }'
aff --target base
assert_eq "UI-AFF-3 UI-AFF-7 a malformed spec: exit 1" "1" "$RC"
assert_eq "UI-AFF-7 a malformed spec: no verdict on stdout" "" "$OUT"
case "$ERR" in *"MALFORMED src/ui/base/controls/ds-bad/design/ds-bad.json"*) ;; *) fail "UI-AFF-3 the MALFORMED line is printed" "$ERR" ;; esac
rm -f "$R/src/ui/base/controls/ds-bad/design/ds-bad.json"

# config errors
put "$R" .claude/ui-affected.json '{ "globalBases": [] }'
aff --target base
assert_eq "UI-AFF-8 UI-AFF-7 an unknown config key is a usage error" "2" "$RC"
case "$ERR" in *globalBases*) ;; *) fail "UI-AFF-8 the message names the key" "$ERR" ;; esac
put "$R" .claude/ui-affected.json '{ "tokens": "design/tokens" }'
aff --target base
assert_eq "UI-AFF-8 a value of the wrong type is a usage error" "2" "$RC"
case "$ERR" in *tokens*) ;; *) fail "UI-AFF-8 the message names the key (tokens)" "$ERR" ;; esac
put "$R" .claude/ui-affected.json '{ "ignore": [1] }'
aff --target base
assert_eq "UI-AFF-8 a non-string entry is a usage error" "2" "$RC"
put "$R" .claude/ui-affected.json '{ "ignore": ["design\\base"] }'
aff --target base
assert_eq "UI-AFF-8 a Windows separator in an entry is a usage error" "2" "$RC"
put "$R" .claude/ui-affected.json '{ "ignore": ["/abs"] }'
aff --target base
assert_eq "UI-AFF-8 an absolute entry is a usage error" "2" "$RC"
put "$R" .claude/ui-affected.json '[]'
aff --target base
assert_eq "UI-AFF-8 a config that is not an object is a usage error" "2" "$RC"
put "$R" .claude/ui-affected.json '{ nope'
aff --target base
assert_eq "UI-AFF-8 an unreadable config is a usage error" "2" "$RC"
put "$R" .claude/ui-affected.json '{ "globalBase": ["never/matches"], "tokens": [], "roots": [], "ignore": [] }'
aff --target base
assert_eq "UI-AFF-9 UI-AFF-8 a config entry that matches nothing is not an error" "0" "$RC"
rm -f "$R/.claude/ui-affected.json"

# ---- I: --full (UI-AFF-18) -------------------------------------------------------------------------------
check_full() {
  aff "$@"
  assert_eq "UI-AFF-18 --full verdict ($*)" "$(nl 'full run' 'reason: --full: requested')" "$OUT"
  assert_eq "UI-AFF-18 --full exit ($*)" "0" "$RC"
}
check_full --full
check_full --full --target no-such-ref
put "$R" src/ui/base/controls/ds-bad/design/ds-bad.json '{ "version": 1 }'
check_full --full
put "$R" .claude/ui-affected.json '{ nope'
check_full --full
rm -f "$R/src/ui/base/controls/ds-bad/design/ds-bad.json" "$R/.claude/ui-affected.json"
RC=0
node "$AFF" --root "$NOGIT" --full > "$WORK_DIR/out" 2>&1 || RC=$?
assert_eq "UI-AFF-18 --full runs no git command: it works outside a work tree" "0" "$RC"
aff --full --json
cat > "$WORK_DIR/expected-fullflag.json" <<'EOF'
{
  "version": 1,
  "verdict": "full",
  "components": [],
  "reasons": [
    "--full: requested"
  ]
}
EOF
cmp -s "$WORK_DIR/out" "$WORK_DIR/expected-fullflag.json" || fail "UI-AFF-18 UI-AFF-6 --full --json bytes" "$(cat "$WORK_DIR/out")"

# ---- K: non-exclusive seed rules, configuration files, --root below the repository root --------------------
R="$(new_root proj3)"
G "$R" init -q
spec "$R" DS-BUTTON 1
spec "$R" DS-CARD 1
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 1;"
put "$R" src/card/card.tsx "// implements DS-CARD@1
export const C = 1;"
put "$R" src/page/page.tsx "// implements DS-PAGE@1
import { B } from '../button';"
put "$R" src/ui/base/controls/ds-card/design/ds-card.json '{
  "level": "base", "id": "DS-CARD", "version": 1, "sizes": [], "variants": [],
  "states": [{ "name": "default", "sample": "src/ui/base/controls/ds-card/design/samples/default.html" }],
  "events": [], "textSlots": [],
  "styles": ["src/ui/base/controls/ds-card/design/ds-card.css", "src/button/index.tsx"]
}'
put "$R" .claude/ui-affected.json '{ "ignore": [".claude/ui-affected.json", ".claude/ui-linkage.json"] }'
put "$R" .claude/ui-linkage.json '{}'
G "$R" add -A
G "$R" commit -q -m base
G "$R" tag base
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 2;"
commit_all
check "UI-AFF-10 UI-AFF-14 a path that is a component and an element's style pointer seeds itself, its composer and the element's other components" \
  "$(nl components src/button/index.tsx src/card/card.tsx src/page/page.tsx)"

reset_base
put "$R" .claude/ui-linkage.json '{ "components": ["src"] }'
commit_all
check "UI-AFF-19 a changed .claude/ui-linkage.json forces a full run although an ignore entry names it" \
  "$(nl 'full run' 'reason: .claude/ui-linkage.json: configuration (.claude/ui-linkage.json)')"

reset_base
put "$R" .claude/ui-affected.json '{ "ignore": [".claude/ui-affected.json", ".claude/ui-linkage.json"], "roots": [] }'
commit_all
check "UI-AFF-19 a changed .claude/ui-affected.json forces a full run although an ignore entry names it" \
  "$(nl 'full run' 'reason: .claude/ui-affected.json: configuration (.claude/ui-affected.json)')"

reset_base
put "$R" .claude/ui-affected.json '{ "globalBase": [".claude"], "ignore": [".claude/ui-affected.json"], "tokens": [".claude"] }'
put "$R" .claude/ui-linkage.json '{ "components": ["src"] }'
commit_all
check "UI-AFF-19 UI-AFF-16 the configuration reason comes before globalBase and tokens; both files give one reason each, sorted" \
  "$(nl 'full run' 'reason: .claude/ui-affected.json: configuration (.claude/ui-affected.json)' 'reason: .claude/ui-linkage.json: configuration (.claude/ui-linkage.json)')"

# a tsconfig file the linkage reads (UI-AFF-22): the default one even when it does not exist yet, and every
# file of its relative extends chain, whatever the ignore entries say
R="$(new_root proj4)"
G "$R" init -q
spec "$R" DS-BUTTON 1
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 1;"
put "$R" tsconfig.json '{ // comment
  "extends": "./conf/base", }'
put "$R" conf/base.json '{ "extends": "./deeper.json" }'
put "$R" conf/deeper.json '{ "compilerOptions": { "baseUrl": "../src" } }'
put "$R" other/tsconfig.json '{}'
put "$R" .claude/ui-affected.json '{ "ignore": ["tsconfig.json", "conf", "cfg"] }'
G "$R" add -A
G "$R" commit -q -m base
G "$R" tag base
put "$R" conf/deeper.json '{ "compilerOptions": { "baseUrl": "../lib" } }'
commit_all
check "UI-AFF-22 UI-AFF-16 a change to a file deep in the extends chain forces a full run although an ignore entry names it" \
  "$(nl 'full run' 'reason: conf/deeper.json: configuration (conf/deeper.json)')"

reset_base
put "$R" tsconfig.json '{ "extends": "./conf/base", "compilerOptions": {} }'
put "$R" conf/base.json '{ "extends": "./deeper.json", "compilerOptions": {} }'
commit_all
check "UI-AFF-22 a change to the tsconfig and to its direct extends target gives one reason each, sorted" \
  "$(nl 'full run' 'reason: conf/base.json: configuration (conf/base.json)' 'reason: tsconfig.json: configuration (tsconfig.json)')"

reset_base
put "$R" other/tsconfig.json '{ "compilerOptions": {} }'
commit_all
check "UI-AFF-22 a tsconfig the linkage does not read is an ordinary path (outside every root: none)" "none"

reset_base
put "$R" .claude/ui-linkage.json '{ "tsconfig": "cfg/ts.json" }'
put "$R" cfg/ts.json '{}'
G "$R" add -A
G "$R" commit -q -m cfgbase
G "$R" tag base2
put "$R" cfg/ts.json '{ "compilerOptions": {} }'
G "$R" add -A
G "$R" commit -q -m cfgchange
aff --target base2
assert_eq "UI-AFF-22 the tsconfig named by the tsconfig key is read: its change is a full run" \
  "$(nl 'full run' 'reason: cfg/ts.json: configuration (cfg/ts.json)')" "$OUT"
G "$R" reset -q --hard base2
put "$R" tsconfig.json '{ "compilerOptions": {} }'
G "$R" add -A
G "$R" commit -q -m default
put "$R" .claude/ui-affected.json '{}'
aff --target base2
assert_eq "UI-AFF-22 once another tsconfig is configured, the default tsconfig.json is not read: not UI-relevant" "none" "$OUT"
G "$R" reset -q --hard base

# --root below the repository root: paths relative to it, changes outside it dropped
S="$(new_root sub)"
G "$S" init -q
spec "$S/app" DS-BUTTON 1
put "$S" app/src/button/index.tsx "// implements DS-BUTTON@1
export const B = 1;"
put "$S" other/x.ts "x"
G "$S" add -A
G "$S" commit -q -m base
G "$S" tag base
put "$S" app/src/button/index.tsx "// implements DS-BUTTON@1
export const B = 2;"
put "$S" other/x.ts "changed"
G "$S" add -A
G "$S" commit -q -m change
R="$S/app"
aff --target base
assert_eq "UI-AFF-20 UI-AFF-2 --root below the repository root: paths relative to it, the change outside it is not listed" \
  "$(nl components src/button/index.tsx)" "$OUT"
G "$S" reset -q --hard base
put "$S" other/x.ts "again"
G "$S" add -A
G "$S" commit -q -m outside
aff --target base
assert_eq "UI-AFF-20 a change only outside --root is none" "none" "$OUT"
R="$S/app"
aff --target ""
assert_eq "UI-AFF-7 an empty --target is a usage error" "2" "$RC"
aff --target -x
assert_eq "UI-AFF-7 a --target starting with a dash is a usage error" "2" "$RC"
assert_eq "UI-AFF-7 and prints nothing on stdout" "" "$OUT"

# ---- the design subfolder of an entity (UI-AFF-14, UI-AFF-25, UI-AFF-27) ------------------------------------------
R="$(new_root proj5)"
G "$R" init -q
spec "$R" DS-BUTTON 1
screen_spec "$R" home home main '["DS-BUTTON"]'
layout_spec "$R" main
SD="$(sdir home home)"
LD="$(ldir main)"
BD="$(edir DS-BUTTON)"
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 1;"
put "$R" "$BD/design/baselines/default.png" "png"
put "$R" design/style/global.css "x"
G "$R" add -A
G "$R" commit -q -m base
G "$R" tag base

put "$R" "$SD/design/home.css" "changed"
commit_all
check "UI-AFF-27 UI-AFF-25 a change only inside the design subfolder of a screen is none although the path lies under a UI root" "none"

reset_base
put "$R" "$SD/design/home.css" "changed"
put "$R" "$SD/design/samples/new.html" "new"
put "$R" "$SD/design/baselines/default.png" "new"
put "$R" "$SD/design/home.json" "$(cat "$R/$SD/design/home.json")
"
commit_all
check "UI-AFF-27 its stylesheet, passport, samples and baselines are all classified: never a full run" "none"

for _f in home.frame.css home.frame.inline.css; do
  reset_base
  put "$R" "$SD/design/$_f" ".stage { margin: 0; }"
  commit_all
  check "UI-WEB-620 UI-AFF-27 a changed $_f of a screen is its own: no component and no full run" "none"
done

reset_base
put "$R" "$LD/design/main.css" "changed"
commit_all
check "UI-AFF-27 the design subfolder of a layout seeds no component and is never a full run" "none"

reset_base
put "$R" "$SD/design/home.css" "changed"
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 2;"
commit_all
# the button has no importer at all, so it is an unknown entry that a component reaches: every screen and layout (UI-AFF-43, UI-AFF-46)
check "UI-AFF-27 UI-AFF-25 UI-AFF-43 UI-AFF-46 a screen design file adds no element to a component change, and an imported-by-nobody component names every screen" \
  "$(nl components src/button/index.tsx 'layout src/app/layouts/main' 'screen src/features/home/screens/home')"

reset_base
put "$R" "$SD/home.html" "changed"
commit_all
check "UI-AFF-27 a file of the screen folder outside its design subfolder is no design file: unclassified under a UI root, full run" \
  "$(nl 'full run' "reason: $SD/home.html: unclassified under UI root (src)")"

reset_base
put "$R" "$BD/design/ds-button.css" "changed"
commit_all
check "UI-AFF-14 the stylesheet in the design subfolder of a base element selects the components declaring it" \
  "$(nl components src/button/index.tsx)"

reset_base
put "$R" "$BD/design/samples/default.html" "changed"
commit_all
check "UI-AFF-14 a sample in the design subfolder of a base element selects the components declaring it" \
  "$(nl components src/button/index.tsx)"

reset_base
put "$R" "$BD/design/baselines/default.png" "changed"
commit_all
check "UI-AFF-14 a baseline in the design subfolder of a base element selects the components declaring it" \
  "$(nl components src/button/index.tsx)"

reset_base
put "$R" "$SD/design/home.css" "changed"
commit_all
put "$R" .claude/ui-affected.json "{ \"tokens\": [\"$SD/design/home.css\"] }"
check "UI-AFF-27 UI-AFF-10 a tokens entry covering a screen design file wins: step 1 comes before step 3, a full run" \
  "$(nl 'full run' "reason: $SD/design/home.css: token ($SD/design/home.css)")"

put "$R" .claude/ui-affected.json "{ \"ignore\": [\"$SD/design\"] }"
check "UI-AFF-27 UI-AFF-10 an ignore entry covering a screen design file hides it: step 2 comes before step 3" "none"

# a globalBase entry that holds or equals the design subfolder of a screen or a layout is a config error naming both
for _gb in 'src/features' "$SD/design" "$LD" 'src' '.'; do
  put "$R" .claude/ui-affected.json "{ \"globalBase\": [\"$_gb\"] }"
  aff --target base
  assert_eq "UI-AFF-27 UI-AFF-12 a globalBase entry [$_gb] over a screen or layout design subfolder: exit 2" "2" "$RC"
  assert_eq "UI-AFF-27 no verdict on stdout for [$_gb]" "" "$OUT"
  case "$ERR" in *"design subfolder"*globalBase*) ;; *) fail "UI-AFF-27 the message names the design subfolder and the globalBase key for [$_gb]" "$ERR" ;; esac
  case "$ERR" in *"\"$_gb\""*) ;; *) fail "UI-AFF-27 the message names the globalBase entry [$_gb]" "$ERR" ;; esac
done
put "$R" .claude/ui-affected.json "{ \"globalBase\": [\"$SD/design-extra\", \"design/style/global.css\", \"$LD/design/main.cssx\"] }"
aff --target base
assert_eq "UI-AFF-27 a globalBase entry that only shares a prefix with a design subfolder, or sits beside it, is no error" "0" "$RC"
put "$R" .claude/ui-affected.json "{ \"globalBase\": [\"$BD/design\"] }"
aff --target base
assert_eq "UI-AFF-27 the error is for the design subfolder of a screen or a layout only: one of a base element under globalBase is none" "0" "$RC"
put "$R" .claude/ui-affected.json '{ "globalBase": ["src"] }'
aff --full
assert_eq "UI-AFF-27 --full reads no config: the conflicting pair does not stop it" "0" "$RC"

# no screen or layout at all: a globalBase entry over the global design files is no error
R="$(new_root proj6)"
G "$R" init -q
put "$R" design/style/other.css "x"
put "$R" .claude/ui-affected.json '{ "globalBase": ["design"] }'
G "$R" add -A
G "$R" commit -q -m base
G "$R" tag base
put "$R" design/style/other.css "changed"
commit_all
aff --target base
assert_eq "UI-AFF-27 with no screen or layout, a globalBase entry over the global design files is no error" "0" "$RC"
assert_eq "UI-AFF-27 UI-AFF-12 and the path is global base as before" "$(nl 'full run' 'reason: design/style/other.css: global base (design)')" "$OUT"

# a directory of the old layout under --root is a usage error of every run that reads the entities (UI-ENT-6, UI-AFF-7)
R="$(new_root proj-old)"
G "$R" init -q
spec "$R" DS-BUTTON 1
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 1;"
put "$R" design/palette/DS-OLD.json "{}"
put "$R" design/style/screens/home.css "x"
G "$R" add -A
G "$R" commit -q -m base
G "$R" tag base
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const B = 2;"
commit_all
aff --target base
assert_eq "UI-ENT-6 UI-AFF-7 a directory of the old layout under --root: usage error, exit 2" "2" "$RC"
assert_eq "UI-ENT-6 UI-AFF-7 no verdict on stdout" "" "$OUT"
case "$ERR" in *design/palette*design/style/screens*"Migrating from the old layout"*"stack/ui/README.md"*) ;; *) fail "UI-ENT-6 the message names every directory found and the migration section" "$ERR" ;; esac
printf '%s' '{"components": {}, "elements": {}, "version": 1}' > "$WORK_DIR/empty-map.json"
aff --target base --map "$WORK_DIR/empty-map.json"
assert_eq "UI-ENT-6 UI-AFF-7 --map reads the entities too: exit 2" "2" "$RC"
aff --full
assert_eq "UI-AFF-18 UI-AFF-7 --full reads no entity: the old layout does not stop it" "0" "$RC"
assert_eq "UI-AFF-18 --full verdict with an old layout on disk" "$(nl 'full run' 'reason: --full: requested')" "$OUT"

# ---- L: the import graph (UI-AFF-26, UI-AFF-28, UI-AFF-29, UI-AFF-30) ------------------------------------
# A imports a helper and a barrel that re-exports B; C composes A; D is unrelated; a story imports B; an
# orphan module is imported by nobody.
R="$(new_root proj4)"
G "$R" init -q
spec "$R" DS-A 1
spec "$R" DS-B 1
spec "$R" DS-C 1
spec "$R" DS-D 1
put "$R" src/a/A.tsx "// implements DS-A@1
import { fit } from './_support/fit';
import { B } from './index';"
put "$R" src/a/index.ts "export { B } from '../b/B';"
put "$R" src/a/_support/fit.ts "export const fit = 1;"
put "$R" src/a/_support/unused.ts "export const unused = 1;"
put "$R" src/b/B.tsx "// implements DS-B@1
export const B = 1;"
put "$R" src/b/B.stories.ts "import { B } from './B';"
put "$R" src/b/Bare.stories.ts "export default {};"
put "$R" src/c/C.tsx "// implements DS-C@1
import { A } from '../a/A';"
put "$R" src/d/D.tsx "// implements DS-D@1
export const D = 1;"
G "$R" add -A
G "$R" commit -q -m base
G "$R" tag base

reset_base
put "$R" src/a/_support/fit.ts "export const fit = 2;"
commit_all
check "UI-AFF-29 UI-AFF-11 a changed helper seeds the component that imports it, its composer follows, an unrelated component never" \
  "$(nl components src/a/A.tsx src/c/C.tsx)"

reset_base
put "$R" src/b/B.stories.ts "import { B } from './B'; // changed"
commit_all
check "UI-AFF-28 UI-AFF-11 a changed story seeds the component it imports, and the components that compose it (B, A through the barrel, C)" \
  "$(nl components src/a/A.tsx src/b/B.tsx src/c/C.tsx)"

reset_base
put "$R" src/a/index.ts "export { B } from '../b/B'; // changed"
commit_all
check "UI-AFF-29 a changed barrel is just a module: it seeds the components that import it, and their composers" \
  "$(nl components src/a/A.tsx src/c/C.tsx)"

reset_base
put "$R" src/a/_support/unused.ts "export const unused = 2;"
commit_all
check "UI-AFF-29 UI-AFF-16 UI-AFF-43 a module nothing imports outside features and ui is an unknown entry, a full run that names it" \
  "$(nl 'full run' 'reason: src/a/_support/unused.ts: unknown entry (src/a/_support/unused.ts)')"

reset_base
put "$R" src/b/Bare.stories.ts "export default { changed: 1 };"
commit_all
check "UI-AFF-28 UI-AFF-16 a story that imports no component is a full run, the reason names it" \
  "$(nl 'full run' 'reason: src/b/Bare.stories.ts: story imports no component (src)')"

reset_base
G "$R" rm -q src/a/_support/fit.ts
G "$R" commit -q -m delete
check "UI-AFF-30 a deleted module keeps the full run, though its importer was walked before" \
  "$(nl 'full run' 'reason: src/a/_support/fit.ts: unclassified under UI root (src)')"

reset_base
put "$R" src/a/_support/fit.ts "export const fit = 2;"
put "$R" src/a/_support/unused.ts "export const unused = 2;"
commit_all
check "UI-AFF-4 UI-AFF-29 a full run for one module wins over the components another one selected" \
  "$(nl 'full run' 'reason: src/a/_support/unused.ts: unknown entry (src/a/_support/unused.ts)')"

reset_base
put "$R" src/a/_support/fit.ts "export const fit = 3;"
commit_all
aff --target base --json
assert_eq "UI-AFF-29 --json carries the same selection" "$(nl '{' '  "version": 1,' '  "verdict": "components",' '  "components": [' '    "src/a/A.tsx",' '    "src/c/C.tsx"' '  ],' '  "reasons": []' '}')" "$OUT"

# --map: the map file stays the component list, the import graph is read from the working tree on need
node "$REPO_ROOT/stack/ui/tooling/ui-linkage.cjs" map --root "$R" > "$WORK_DIR/map4.json"
check "UI-AFF-3 UI-AFF-31 UI-AFF-29 --map: a changed helper selects through the import graph of the working tree" \
  "$(nl components src/a/A.tsx src/c/C.tsx)" --map "$WORK_DIR/map4.json"

reset_base
put "$R" src/b/B.stories.mdx "import { B } from './B'"
commit_all
check "UI-AFF-28 UI-AFF-16 a .stories.mdx file cannot be walked: a full run with the unclassified reason" \
  "$(nl 'full run' 'reason: src/b/B.stories.mdx: unclassified under UI root (src)')"

reset_base
put "$R" src/b/B.stories.ts "import { B } from './B';
import z from '@nope/z';"
commit_all
check "UI-AFF-28 a story that reaches a component is not widened by an import it cannot resolve" \
  "$(nl components src/a/A.tsx src/b/B.tsx src/c/C.tsx)"

reset_base
put "$R" src/a/_support/fit.ts "import z from '@nope/z';
export const fit = 4;"
commit_all
check "UI-AFF-29 a module reached by a component is not widened by an import it cannot resolve" \
  "$(nl components src/a/A.tsx src/c/C.tsx)"

# ---- J: shape of the script itself (UI-AFF-1, UI-LAY-3) -----------------------------------------------------
REQUIRES="$(grep -o "require('[^']*')" "$AFF" | sort -u | tr '\n' ' ')"
assert_eq "UI-AFF-1 UI-LAY-3 the script requires only Node built-ins and the siblings ui-linkage.cjs, ui-entities.cjs, ui-root.cjs, ui-story-helpers.cjs, ui-screen-walk.cjs and ui-source-maps.cjs (no second map parser, no second entity finder, no second reader of the layout file)" \
  "require('./ui-entities.cjs') require('./ui-linkage.cjs') require('./ui-root.cjs') require('./ui-screen-walk.cjs') require('./ui-source-maps.cjs') require('./ui-story-helpers.cjs') require('child_process') require('fs') require('path') " "$REQUIRES"
assert_eq "UI-AFF-1 the script ships beside ui-linkage.cjs" "yes" "$([ -f "$REPO_ROOT/stack/ui/tooling/ui-linkage.cjs" ] && echo yes || echo no)"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAILED ($FAIL_COUNT):$FAILURES" >&2
  exit 1
fi
echo "OK: ui-affected - the closure (transitive, cyclic, shared composers), element styles and specs, global base, tokens, the conservative fallback with reasons, ignored and test paths, a path matching two entries, renames, deletions and paths with spaces, text and JSON bytes, --map, --full without git or map, screen stylesheets (never a full run, tokens and ignore keep their step, the globalBase config error), the import graph (stories, helpers, barrels, orphans, deletions), and the exit codes 0/1/2"
