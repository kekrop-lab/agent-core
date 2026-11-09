#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the structure checker of `stack/angular` (agent-core Task #1009; facts UI-ANG-42 to UI-ANG-51; the
# edited facts UI-ANG-9, UI-ANG-26, UI-ANG-33, UI-ANG-36).
#
#   A — one clean tree exits 0 and prints the OK line alone; it holds the borderline cases of every rule that must NOT
#       be reported (5 files in a palette folder, a `_support/` subfolder over the count, a node_modules folder,
#       specs with host components, unrelated and blanket disables, a disable in a string, an unexported component).
#   B — one fixture per rule: a copy of the clean tree with one change, the stdout is exactly the finding line and the
#       summary line, the exit code is 1. `disable-ban` covers the block, `-line`, `-next-line`, `//`, top-of-file
#       and HTML forms, naming the ban rule and a boundaries rule.
#   C — the order of findings, the count in the summary, and a usage error (no argument, two, a file, a missing
#       directory) exits 2 with nothing on stdout.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs bash and node on PATH; no network, no npm package.
#
# Usage: bash tests/ui-angular-structure.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
CHECKER="$SCRIPT_DIR/../stack/angular/tooling/angular-structure.mjs"
[ -f "$CHECKER" ] || { echo "ERROR: angular-structure.mjs not found at $CHECKER" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-angular-structure-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }

# put <path>: writes stdin to the file, creating its folders.
put() { mkdir -p "$(dirname "$1")"; cat > "$1"; }

# ---- the clean tree -----------------------------------------------------------------------------------------------
BASE="$WORK_DIR/base"
mkdir -p "$BASE"
(
  cd "$BASE"
  # a palette element with exactly 5 files (the limit itself is no finding)
  put src/ui/inputs/button/button.ts <<'EOF'
/**
 * A button. Input: label. Output: pressed.
 */
@Component({ selector: 'ds-button', template: '<button>//{{ label }}</button>' })
export class Button {}
EOF
  put src/ui/inputs/button/button.spec.ts <<'EOF'
describe('button', () => {});
EOF
  put src/ui/inputs/button/button.stories.ts <<'EOF'
export default {};
EOF
  put src/ui/inputs/button/button.html <<'EOF'
<!-- eslint-disable-line no-console -->
<button></button>
EOF
  put src/ui/inputs/button/button.scss <<'EOF'
button { color: var(--ds-color); }
EOF
  # the helper subfolder is outside the count, whatever it holds and however deep
  mkdir -p src/ui/inputs/_support/deep
  for i in 1 2 3 4 5 6 7; do : > "src/ui/inputs/_support/s$i.txt"; : > "src/ui/inputs/_support/deep/d$i.txt"; done
  # a second group with a component (a palette folder needs one), and a directive and a pipe: a folder and a test
  # each, no story, no description
  put src/ui/layout/gap/gap.ts <<'EOF'
/**
 * A gap. Input: size.
 */
@Component({ selector: 'ds-gap', template: '' })
export class Gap {}
EOF
  put src/ui/layout/gap/gap.spec.ts <<'EOF'
describe('gap', () => {});
EOF
  put src/core/format/format.ts <<'EOF'
@Pipe({ name: 'format' })
export class Format {}
EOF
  put src/core/format/format.spec.ts <<'EOF'
describe('format', () => {});
EOF
  # every benign comment form: nothing here may be reported
  # regular expressions and divisions: none of them opens a comment or a string
  put src/core/regex.ts <<'EOF'
export const slashes = /^https?:\/\//;
export const klass = /[/*]/g;
export const half = (a: number, b: number) => a / b / 2;
export const quote = /["'`]/;
EOF
  put src/core/notes.ts <<'EOF'
// @Component( in a comment is no unit
/* eslint-disable no-console */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/* eslint-disable */
/* eslint-enable boundaries/dependencies */
/* eslint boundaries/dependencies: "off" */
// eslint-disable-line no-console -- boundaries/dependencies is only named in the reason
const inString = '/* eslint-disable boundaries/dependencies */';
// @ts-ignore
const x: number = inString.length;
export { x };
EOF
  # a package folder that is never read
  put src/node_modules/pkg/bad.ts <<'EOF'
/* eslint-disable boundaries/dependencies */
@Component({ selector: 'bad', styles: [] })
export class Bad {}
EOF
  # a feature with pages, components and routing
  put src/features/orders/index.ts <<'EOF'
export * from './pages/list/list';
EOF
  put src/features/orders/pages/list/list.ts <<'EOF'
/**
 * The order list page.
 */
@Component({ selector: 'app-list', templateUrl: './list.html' })
export class List {}
EOF
  put src/features/orders/pages/list/list.spec.ts <<'EOF'
describe('list', () => {});
EOF
  put src/features/orders/pages/list/list.html <<'EOF'
<!-- a <style> inside a comment is no style -->
<div [style.color]="c" style="color: red"></div>
EOF
  # a regular expression holding `/*` ahead of a described component must not swallow the description
  put src/features/orders/components/row/row.ts <<'EOF'
export const trim = (u: string) => u.replace(/\/*/, '');
/**
 * An order row.
 */
@Component({ selector: 'app-row', template: '', host: { style: 'display: block' } })
export class Row {}

@Component({ selector: 'app-hidden', template: '' })
class Hidden {}
EOF
  # a spec may carry a host component with styles: a spec is no unit
  put src/features/orders/components/row/row.spec.ts <<'EOF'
@Component({ selector: 'host', styles: ['x{}'], template: '<style></style>' })
class Host {}
describe('row', () => {});
EOF
  put src/features/orders/routing/routes.ts <<'EOF'
export const routes = [];
EOF
  # a feature with no pages and no routing: only index.ts stays
  put src/features/session/index.ts <<'EOF'
export * from './session';
EOF
  put src/features/session/session.ts <<'EOF'
export class Session {}
EOF
)

CASE_N=0
# new_case: a fresh copy of the clean tree in $CASE; the current directory is the copy.
new_case() {
  CASE_N=$((CASE_N + 1))
  CASE="$WORK_DIR/case$CASE_N"
  cp -r "$BASE" "$CASE"
  cd "$CASE"
}
# run: the checker on `src` of the current directory; stdout in OUT, exit code in RC, stderr in ERR.
run() {
  RC=0
  OUT="$(node "$CHECKER" src 2> "$WORK_DIR/stderr")" || RC=$?
  ERR="$(cat "$WORK_DIR/stderr")"
}
# expect_one <label> <path[:line]> <rule> <message>: exactly one finding and exit 1.
expect_one() {
  run
  assert_eq "$1 exit" "1" "$RC"
  assert_eq "$1 output" "$2: [angular-structure/$3] $4
angular-structure: 1 findings" "$OUT"
}

# ---- A: the clean tree --------------------------------------------------------------------------------------------
new_case
run
assert_eq "UI-ANG-42 the clean tree exits 0" "0" "$RC"
assert_eq "UI-ANG-43 the clean tree prints the OK line alone" "angular-structure: OK" "$OUT"
assert_eq "UI-ANG-42 a clean run writes nothing to stderr" "" "$ERR"
case "$OUT" in *"[angular-structure/"*) fail "UI-ANG-43 the summary line is no finding" "$OUT" ;; esac
BEFORE="$(cd src && find . -type f | sort | tr '\n' ' ')"
run
assert_eq "UI-ANG-42 the checker writes nothing into the tree" "$BEFORE" "$(cd src && find . -type f | sort | tr '\n' ' ')"
# a trailing slash and a backslash-free relative path print the same paths
RC=0; OUT="$(node "$CHECKER" src/ 2>/dev/null)" || RC=$?
assert_eq "UI-ANG-42 an argument with a trailing slash exits 0" "0" "$RC"

# ---- B: one fixture per rule --------------------------------------------------------------------------------------
new_case
put src/ui/inputs/button/other.ts <<'EOF'
@Directive({ selector: '[other]' })
export class Other {}
EOF
put src/ui/inputs/button/other.spec.ts <<'EOF'
describe('other', () => {});
EOF
rm src/ui/inputs/button/button.scss src/ui/inputs/button/button.html
expect_one "UI-ANG-44 unit-folder: two units in one folder" "src/ui/inputs/button" unit-folder "holds 2 components, directives or pipes, one per folder"

new_case
rm src/ui/inputs/button/button.spec.ts
expect_one "UI-ANG-44 unit-test: a palette unit without its spec" "src/ui/inputs/button/button.ts" unit-test "no button.spec.ts beside it"

new_case
rm src/core/format/format.spec.ts
expect_one "UI-ANG-44 unit-test: a pipe without its spec" "src/core/format/format.ts" unit-test "no format.spec.ts beside it"

new_case
rm src/features/orders/components/row/row.spec.ts
expect_one "UI-ANG-44 unit-test: a feature component without its spec" "src/features/orders/components/row/row.ts" unit-test "no row.spec.ts beside it"

new_case
rm src/features/orders/pages/list/list.spec.ts
expect_one "UI-ANG-44 page-test: a page without its spec" "src/features/orders/pages/list/list.ts" page-test "no list.spec.ts beside it"

new_case
: > src/ui/inputs/button/extra.txt
expect_one "UI-ANG-45 palette-size: 6 files in a palette folder" "src/ui/inputs/button" palette-size "6 files, at most 5"

new_case
for i in 1 2 3 4 5 6; do : > "src/ui/inputs/g$i.txt"; done
expect_one "UI-ANG-45 palette-size: the group folder counts too, the folders below it do not" "src/ui/inputs" palette-size "6 files, at most 5"

new_case
rm src/features/session/index.ts
expect_one "UI-ANG-45 feature-index: a feature without index.ts" "src/features/session" feature-index "no index.ts"

new_case
mkdir -p src/features/orders/helpers/box
cp src/features/orders/components/row/row.ts src/features/orders/helpers/box/box.ts
cp src/features/orders/components/row/row.spec.ts src/features/orders/helpers/box/box.spec.ts
expect_one "UI-ANG-45 feature-layout: a component outside pages/ and components/" "src/features/orders/helpers/box/box.ts" feature-layout "component outside pages/ and components/"

new_case
cp src/features/orders/components/row/row.ts src/features/orders/box.ts
cp src/features/orders/components/row/row.spec.ts src/features/orders/box.spec.ts
expect_one "UI-ANG-45 feature-layout: a component directly in the feature folder" "src/features/orders/box.ts" feature-layout "component outside pages/ and components/"

new_case
mv src/features/orders/pages/list/list.ts src/features/orders/pages/list.ts
mv src/features/orders/pages/list/list.spec.ts src/features/orders/pages/list.spec.ts
rm -rf src/features/orders/pages/list
expect_one "UI-ANG-45 feature-layout: a component directly in pages/" "src/features/orders/pages/list.ts" feature-layout "component directly in pages/, not in its own folder"

# palette (UI-ANG-51)
PALETTE_MSG="folder holds no palette element; non-element helpers belong in _support/"
new_case
put src/ui/kit/some-helper/some-helper.ts <<'EOF'
export const helper = 1;
EOF
expect_one "UI-ANG-51 palette: a helper folder outside _support/" "src/ui/kit/some-helper" palette "$PALETTE_MSG"

new_case
put src/ui/kit/_support/some-helper/some-helper.ts <<'EOF'
export const helper = 1;
EOF
put src/ui/kit/_support/some-helper.ts <<'EOF'
export const helper = 1;
EOF
run
assert_eq "UI-ANG-51 palette: the same helper folder under _support/ exits 0" "0" "$RC"
assert_eq "UI-ANG-51 palette: the same helper folder under _support/ is clean" "angular-structure: OK" "$OUT"

new_case
put src/ui/kit/chip/chip.ts <<'EOF'
/**
 * A chip.
 */
@Component({ selector: 'ds-chip', template: '' })
export class Chip {}
EOF
put src/ui/kit/chip/chip.spec.ts <<'EOF'
describe('chip', () => {});
EOF
put src/ui/kit/chip/parts/part.ts <<'EOF'
export const part = 1;
EOF
run
assert_eq "UI-ANG-51 palette: an element folder with a component file, and a folder nested below it, exit 0" "0" "$RC"
assert_eq "UI-ANG-51 palette: an element folder is clean" "angular-structure: OK" "$OUT"

new_case
put src/ui/_support/foo/foo.ts <<'EOF'
export const foo = 1;
EOF
run
assert_eq "UI-ANG-51 palette: a _support directly in ui/ is no group, nothing below it is reported" "angular-structure: OK" "$OUT"

# several groups, mixed folders: only the helper folders are reported, sorted by path, counted in the summary; a file
# lying directly in a group and a spec holding a host component do not make a folder an element
new_case
put src/ui/kit/some-helper/some-helper.ts <<'EOF'
export const helper = 1;
EOF
put src/ui/kit/_support/x/x.ts <<'EOF'
export const x = 1;
EOF
put src/ui/inputs/id-gen/id-gen.ts <<'EOF'
export const id = 1;
EOF
put src/ui/layout/host-only/host-only.spec.ts <<'EOF'
@Component({ selector: 'host', template: '' })
class Host {}
EOF
: > src/ui/layout/loose.txt
run
assert_eq "UI-ANG-51 palette: several groups exit 1" "1" "$RC"
assert_eq "UI-ANG-51 UI-ANG-43 palette: the helper folders of every group, sorted, and counted" "src/ui/inputs/id-gen: [angular-structure/palette] $PALETTE_MSG
src/ui/kit/some-helper: [angular-structure/palette] $PALETTE_MSG
src/ui/layout/host-only: [angular-structure/palette] $PALETTE_MSG
angular-structure: 3 findings" "$OUT"

row_ts() { # row_ts <text before the decorator> [<extra metadata line>]: the row component with that prefix
  {
    printf '%s\n' "$1"
    printf '%s\n' "@Component({ selector: 'app-row', template: '',"
    printf '%s\n' "${2:- host: {} }) export class Row {}"
  } > src/features/orders/components/row/row.ts
}
for variant in 'none|' 'a line comment|// An order row.' 'a one-star block|/* An order row. */' 'an empty doc block|/** */' 'the empty block /**/|/**/' 'a doc block of tags only|/** @input x */' 'a doc block of stars only|/**
 *
 */'; do
  new_case
  row_ts "${variant#*|}"
  # the decorator stands on the line after the prefix
  PREFIX_LINES="$(printf '%s\n' "${variant#*|}" | wc -l)"
  expect_one "UI-ANG-46 description: ${variant%%|*}" "src/features/orders/components/row/row.ts:$((PREFIX_LINES + 1))" description "public component has no description comment"
done
new_case
{
  printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '' })" "export default class Row {}"
} > src/features/orders/components/row/row.ts
run
assert_eq "UI-ANG-46 description: a described default export is clean" "angular-structure: OK" "$OUT"
new_case
{
  printf '%s\n' "@Component({ selector: 'app-row', template: '' })" "export abstract class Row {}"
} > src/features/orders/components/row/row.ts
expect_one "UI-ANG-46 description: an abstract exported component needs one" "src/features/orders/components/row/row.ts:1" description "public component has no description comment"
new_case
{
  printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '' })" "export class Row {}" "" "@Component({ selector: 'app-two', template: '' })" "export class Two {}"
} > src/features/orders/components/row/row.ts
expect_one "UI-ANG-46 description: only the class without a description is reported, at its decorator line" "src/features/orders/components/row/row.ts:5" description "public component has no description comment"

new_case
: > src/features/orders/components/row/row.scss
expect_one "UI-ANG-47 feature-styles: a style file" "src/features/orders/components/row/row.scss" feature-styles "style file in a feature"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: ''," "  styles: ['a { color: red }'] })" "export class Row {}" > src/features/orders/components/row/row.ts
expect_one "UI-ANG-47 feature-styles: a styles property" "src/features/orders/components/row/row.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: ''," "  styleUrl: './row.css' })" "export class Row {}" > src/features/orders/components/row/row.ts
expect_one "UI-ANG-47 feature-styles: a styleUrl property" "src/features/orders/components/row/row.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: ''," "  'styleUrls': ['./row.css'] })" "export class Row {}" > src/features/orders/components/row/row.ts
expect_one "UI-ANG-47 feature-styles: a quoted styleUrls property" "src/features/orders/components/row/row.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "<div></div>" "<style>div { color: red }</style>" > src/features/orders/pages/list/list.html
expect_one "UI-ANG-47 feature-styles: a <style> element in an HTML template" "src/features/orders/pages/list/list.html:2" feature-styles "<style> element in a template"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row',"  "  template: '<style>a{}</style>' })" "export class Row {}" > src/features/orders/components/row/row.ts
expect_one "UI-ANG-47 feature-styles: a <style> element in an inline template" "src/features/orders/components/row/row.ts:3" feature-styles "<style> element in a template"

new_case
printf '%s\n' "/** A button. */" "@Component({ selector: 'ds-button', styles: ['a{}'], template: '<style></style>' })" "export class Button {}" > src/ui/inputs/button/button.ts
run
assert_eq "UI-ANG-47 feature-styles: a palette component is not a feature component" "angular-structure: OK" "$OUT"

# disable-ban: line 2 of src/core/bad.ts unless noted
BAN="@eslint-community/eslint-comments/no-restricted-disable"
ban_case() { # ban_case <label> <expected message> <line 2 of bad.ts> [<file>]
  new_case
  printf '%s\n' "export {};" "$3" > "${4:-src/core/bad.ts}"
  expect_one "$1" "${4:-src/core/bad.ts}:2" disable-ban "$2"
}
ban_case "UI-ANG-48 UI-ANG-33 disable-ban: a block naming the ban rule before a boundaries rule" "inline disable names $BAN, boundaries/dependencies" "/* eslint-disable $BAN, boundaries/dependencies */"
ban_case "UI-ANG-48 UI-ANG-33 disable-ban: a block naming a boundaries rule before the ban rule" "inline disable names boundaries/dependencies, $BAN" "/* eslint-disable boundaries/dependencies, $BAN */"
ban_case "UI-ANG-48 UI-ANG-33 disable-ban: a -line directive naming the ban rule" "inline disable names $BAN" "const a = 1; // eslint-disable-line $BAN"
ban_case "UI-ANG-48 UI-ANG-33 disable-ban: a -line directive with the ban rule behind an unrelated one" "inline disable names $BAN" "/* eslint-disable-line no-console, $BAN */"
ban_case "UI-ANG-48 disable-ban: a -next-line directive naming a boundaries rule" "inline disable names boundaries/dependencies" "// eslint-disable-next-line boundaries/dependencies"
ban_case "UI-ANG-48 disable-ban: an angular-boundaries rule" "inline disable names angular-boundaries/no-cycle" "// eslint-disable angular-boundaries/no-cycle"
ban_case "UI-ANG-48 disable-ban: any rule starting with boundaries/" "inline disable names boundaries/anything-new" "/* eslint-disable boundaries/anything-new */"
ban_case "UI-ANG-48 disable-ban: a name written twice is reported once, a reason is cut" "inline disable names boundaries/dependencies" "/* eslint-disable boundaries/dependencies, no-console, boundaries/dependencies -- $BAN */"
ban_case "UI-ANG-48 disable-ban: a list over several lines" "inline disable names boundaries/dependencies, angular-boundaries/no-cycle" "/*
 eslint-disable no-console,
   boundaries/dependencies,
   angular-boundaries/no-cycle
 */"
ban_case "UI-ANG-48 disable-ban: an HTML comment" "inline disable names boundaries/dependencies" "<!-- eslint-disable-line boundaries/dependencies -->" src/core/view.html
ban_case "UI-ANG-48 disable-ban: a spec is read too" "inline disable names boundaries/dependencies" "/* eslint-disable boundaries/dependencies */" src/core/bad.spec.ts
ban_case "UI-ANG-48 disable-ban: a story is read too" "inline disable names boundaries/dependencies" "/* eslint-disable boundaries/dependencies */" src/core/bad.stories.ts
ban_case "UI-ANG-48 disable-ban: a .mjs file is read" "inline disable names boundaries/dependencies" "/* eslint-disable boundaries/dependencies */" src/core/bad.mjs
new_case
printf '%s\n' "/* eslint-disable boundaries/dependencies */" "export {};" > src/core/bad.ts
expect_one "UI-ANG-48 disable-ban: a directive at the top of the file reports line 1" "src/core/bad.ts:1" disable-ban "inline disable names boundaries/dependencies"

ban_case "UI-ANG-48 disable-ban: a block directive after a regex holding /* is still read" "inline disable names boundaries/dependencies" "const r = /\\/*/; /* eslint-disable boundaries/dependencies */"
ban_case "UI-ANG-48 disable-ban: a regex after return is a regex" "inline disable names boundaries/dependencies" "const t = (u: string) => { return /\\/*/.test(u); }; /* eslint-disable boundaries/dependencies */"
ban_case "UI-ANG-48 disable-ban: a directive after a regex holding // is still read" "inline disable names boundaries/dependencies" "const r = /[//]/; // eslint-disable-line boundaries/dependencies"
ban_case "UI-ANG-48 disable-ban: a separator of three dashes ends the rule list" "inline disable names boundaries/dependencies" "/* eslint-disable boundaries/dependencies --- $BAN */"
ban_case "UI-ANG-48 disable-ban: a separator of four dashes after a name" "inline disable names boundaries/dependencies" "// eslint-disable-line boundaries/dependencies ---- reason, boundaries/other"
# not reported: a blanket disable, an unrelated rule, enable, an inline setting, a ts directive (the clean tree holds all of them)
new_case
printf '%s\n' "export {};" "/* eslint-disable */" "// eslint-disable-next-line no-console" "/* eslint-enable $BAN */" "/* eslint boundaries/dependencies: \"off\" */" "// @ts-expect-error" "const s = '// eslint-disable-line boundaries/dependencies';" "// eslint-disable-line no-console --- boundaries/dependencies is only the reason" "const r = /[//]/; // eslint-disable-line no-console" > src/core/ok.ts
run
assert_eq "UI-ANG-48 UI-ANG-36 disable-ban: a blanket disable, an unrelated one, enable, an inline setting and a ts directive are not reported" "angular-structure: OK" "$OUT"

# ---- C: order, count and usage errors ---------------------------------------------------------------------------
new_case
rm src/ui/inputs/button/button.spec.ts src/features/orders/components/row/row.spec.ts
printf '%s\n' "export {};" "// eslint-disable-line boundaries/dependencies" > src/core/bad.ts
printf '%s\n' "@Component({ selector: 'app-row', template: ''," "  styleUrl: './row.css' })" "export class Row {}" > src/features/orders/components/row/row.ts
run
assert_eq "UI-ANG-43 several findings exit 1" "1" "$RC"
assert_eq "UI-ANG-43 findings are sorted by path, then line, then rule, and counted" "src/core/bad.ts:2: [angular-structure/disable-ban] inline disable names boundaries/dependencies
src/features/orders/components/row/row.ts: [angular-structure/unit-test] no row.spec.ts beside it" "$(printf '%s\n' "$OUT" | sed -n '1,2p')"
assert_eq "UI-ANG-43 the sort puts a line after the same path without one" "src/features/orders/components/row/row.ts:1: [angular-structure/description] public component has no description comment
src/features/orders/components/row/row.ts:2: [angular-structure/feature-styles] styles in the component metadata" "$(printf '%s\n' "$OUT" | sed -n '3,4p')"
assert_eq "UI-ANG-43 the fifth finding is the palette unit, the last line the count" "src/ui/inputs/button/button.ts: [angular-structure/unit-test] no button.spec.ts beside it
angular-structure: 5 findings" "$(printf '%s\n' "$OUT" | sed -n '5,6p')"

usage_case() { # usage_case <label> <args...>
  local label="$1"; shift
  RC=0
  OUT="$(node "$CHECKER" "$@" 2> "$WORK_DIR/stderr")" || RC=$?
  assert_eq "UI-ANG-42 $label exits 2" "2" "$RC"
  assert_eq "UI-ANG-42 $label prints nothing on stdout" "" "$OUT"
  [ -s "$WORK_DIR/stderr" ] || fail "UI-ANG-42 $label" "no message on stderr"
}
usage_case "no argument"
usage_case "two arguments" src src
usage_case "a file argument" src/core/bad.ts
usage_case "a missing directory" src/nowhere

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: the structure checker of stack/angular stays silent on a clean tree, reports each of its ten rules as one exact line, orders and counts findings, and refuses a bad argument with exit 2 (cases A-C)"
