#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the structure checker of `stack/angular` (agent-core Task #1009; facts UI-ANG-42 to UI-ANG-51; the
# edited facts UI-ANG-9, UI-ANG-26, UI-ANG-33, UI-ANG-36; the screen stylesheet and the template rule of Task #1142,
# facts UI-ANG-25, UI-ANG-61 to UI-ANG-64; the per-entity layout of Task #1176, facts UI-ANG-57, UI-ANG-68, UI-ANG-73 to UI-ANG-76).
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
  put src/ui/base/inputs/button/button.ts <<'EOF'
/**
 * A button. Input: label. Output: pressed.
 */
@Component({ selector: 'ds-button', template: '<button>//{{ label }}</button>' })
export class Button {}
EOF
  put src/ui/base/inputs/button/button.spec.ts <<'EOF'
describe('button', () => {});
EOF
  put src/ui/base/inputs/button/button.stories.ts <<'EOF'
export default {};
EOF
  put src/ui/base/inputs/button/button.html <<'EOF'
<!-- eslint-disable-line no-console -->
<button></button>
EOF
  put src/ui/base/inputs/button/button.scss <<'EOF'
button { color: var(--ds-color); }
EOF
  # the helper subfolder is outside the count, whatever it holds and however deep
  mkdir -p src/ui/base/inputs/_support/deep
  for i in 1 2 3 4 5 6 7; do : > "src/ui/base/inputs/_support/s$i.txt"; : > "src/ui/base/inputs/_support/deep/d$i.txt"; done
  # a second group with a component (a palette folder needs one), and a directive and a pipe: a folder and a test
  # each, no story, no description
  put src/ui/base/layout/gap/gap.ts <<'EOF'
/**
 * A gap. Input: size.
 */
@Component({ selector: 'ds-gap', template: '' })
export class Gap {}
EOF
  put src/ui/base/layout/gap/gap.spec.ts <<'EOF'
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
  # a feature with screens, blocks and routing
  put src/features/orders/index.ts <<'EOF'
export * from './screens/list/list';
EOF
  put src/features/orders/screens/list/list.ts <<'EOF'
/**
 * The order list page.
 */
@Component({ selector: 'app-list', templateUrl: './list.html' })
export class List {}
EOF
  put src/features/orders/screens/list/list.spec.ts <<'EOF'
describe('list', () => {});
EOF
  put src/features/orders/screens/list/list.html <<'EOF'
<!-- a <style> inside a comment is no style -->
<div [style.color]="c" style="color: red"></div>
EOF
  # a regular expression holding `/*` ahead of a described component must not swallow the description
  put src/features/orders/blocks/row/row.ts <<'EOF'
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
  put src/features/orders/blocks/row/row.spec.ts <<'EOF'
@Component({ selector: 'host', styles: ['x{}'], template: '<style></style>' })
class Host {}
describe('row', () => {});
EOF
  put src/features/orders/routing/routes.ts <<'EOF'
export const routes = [];
EOF
  # a feature with no screens and no routing: only index.ts stays
  put src/features/session/index.ts <<'EOF'
export * from './session';
EOF
  put src/features/session/session.ts <<'EOF'
export class Session {}
EOF
  # a block of the palette (ui/blocks/<domain>/<name>) and a layout (app/layouts/<name>): a folder and a test each
  put src/ui/blocks/forms/field/field.ts <<'EOF'
/**
 * A field. Input: label.
 */
@Component({ selector: 'ds-field', template: '' })
export class Field {}
EOF
  put src/ui/blocks/forms/field/field.spec.ts <<'EOF'
describe('field', () => {});
EOF
  put src/app/layouts/shell/shell.ts <<'EOF'
/**
 * The application shell.
 */
@Component({ selector: 'app-shell', template: '<router-outlet />' })
export class Shell {}
EOF
  put src/app/layouts/shell/shell.spec.ts <<'EOF'
describe('shell', () => {});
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
put src/ui/base/inputs/button/other.ts <<'EOF'
@Directive({ selector: '[other]' })
export class Other {}
EOF
put src/ui/base/inputs/button/other.spec.ts <<'EOF'
describe('other', () => {});
EOF
rm src/ui/base/inputs/button/button.scss src/ui/base/inputs/button/button.html
expect_one "UI-ANG-44 unit-folder: two units in one folder" "src/ui/base/inputs/button" unit-folder "holds 2 components, directives or pipes, one per folder"

new_case
rm src/ui/base/inputs/button/button.spec.ts
expect_one "UI-ANG-44 unit-test: a palette unit without its spec" "src/ui/base/inputs/button/button.ts" unit-test "no button.spec.ts beside it"

new_case
rm src/core/format/format.spec.ts
expect_one "UI-ANG-44 unit-test: a pipe without its spec" "src/core/format/format.ts" unit-test "no format.spec.ts beside it"

new_case
rm src/features/orders/blocks/row/row.spec.ts
expect_one "UI-ANG-44 unit-test: a feature component without its spec" "src/features/orders/blocks/row/row.ts" unit-test "no row.spec.ts beside it"

new_case
rm src/features/orders/screens/list/list.spec.ts
expect_one "UI-ANG-44 screen-test: a page without its spec" "src/features/orders/screens/list/list.ts" screen-test "no list.spec.ts beside it"

new_case
: > src/ui/base/inputs/button/extra.txt
expect_one "UI-ANG-45 palette-size: 6 files in a palette folder" "src/ui/base/inputs/button" palette-size "6 files, at most 5"

new_case
for i in 1 2 3 4 5 6; do : > "src/ui/base/inputs/g$i.txt"; done
expect_one "UI-ANG-45 palette-size: the group folder counts too, the folders below it do not" "src/ui/base/inputs" palette-size "6 files, at most 5"

new_case
rm src/features/session/index.ts
expect_one "UI-ANG-45 feature-index: a feature without index.ts" "src/features/session" feature-index "no index.ts"

new_case
mkdir -p src/features/orders/helpers/box
cp src/features/orders/blocks/row/row.ts src/features/orders/helpers/box/box.ts
cp src/features/orders/blocks/row/row.spec.ts src/features/orders/helpers/box/box.spec.ts
expect_one "UI-ANG-74 feature-layout: a component outside screens/ and blocks/" "src/features/orders/helpers/box/box.ts" feature-layout "component outside screens/ and blocks/"

new_case
cp src/features/orders/blocks/row/row.ts src/features/orders/box.ts
cp src/features/orders/blocks/row/row.spec.ts src/features/orders/box.spec.ts
expect_one "UI-ANG-74 feature-layout: a component directly in the feature folder" "src/features/orders/box.ts" feature-layout "component outside screens/ and blocks/"

new_case
mv src/features/orders/screens/list/list.ts src/features/orders/screens/list.ts
mv src/features/orders/screens/list/list.spec.ts src/features/orders/screens/list.spec.ts
rm -rf src/features/orders/screens/list
expect_one "UI-ANG-74 feature-layout: a component directly in screens/" "src/features/orders/screens/list.ts" feature-layout "component directly in screens/, not in its own folder"

new_case
mv src/features/orders/blocks/row/row.ts src/features/orders/blocks/row.ts
mv src/features/orders/blocks/row/row.spec.ts src/features/orders/blocks/row.spec.ts
rm -rf src/features/orders/blocks/row
expect_one "UI-ANG-74 feature-layout: a component directly in blocks/" "src/features/orders/blocks/row.ts" feature-layout "component directly in blocks/, not in its own folder"

new_case
mv src/app/layouts/shell/shell.ts src/app/layouts/shell.ts
mv src/app/layouts/shell/shell.spec.ts src/app/layouts/shell.spec.ts
rm -rf src/app/layouts/shell
expect_one "UI-ANG-74 feature-layout: a layout directly in layouts/, not in its own folder" "src/app/layouts/shell.ts" feature-layout "component directly in layouts/, not in its own folder"

new_case
cp src/app/layouts/shell/shell.ts src/app/layouts/box.ts
cp src/app/layouts/shell/shell.spec.ts src/app/layouts/box.spec.ts
mkdir -p src/app/layouts/box
mv src/app/layouts/box.ts src/app/layouts/box.spec.ts src/app/layouts/box/
run
assert_eq "UI-ANG-74 feature-layout: a layout in its own folder under layouts/ is clean" "angular-structure: OK" "$OUT"

new_case
rm src/app/layouts/shell/shell.spec.ts
expect_one "UI-ANG-44 unit-test: a layout without its spec is judged like any unit outside the screens" "src/app/layouts/shell/shell.ts" unit-test "no shell.spec.ts beside it"

new_case
put src/features/orders/screens/list/extra.ts <<'EOF'
@Directive({ selector: '[extra]' })
export class Extra {}
EOF
put src/features/orders/screens/list/extra.spec.ts <<'EOF'
describe('extra', () => {});
EOF
expect_one "UI-ANG-44 unit-folder: two units in the folder of a screen" "src/features/orders/screens/list" unit-folder "holds 2 components, directives or pipes, one per folder"

# palette (UI-ANG-51)
PALETTE_MSG="folder holds no palette element; non-element helpers belong in _support/"
new_case
put src/ui/base/kit/some-helper/some-helper.ts <<'EOF'
export const helper = 1;
EOF
expect_one "UI-ANG-51 palette: a helper folder outside _support/" "src/ui/base/kit/some-helper" palette "$PALETTE_MSG"

new_case
put src/ui/base/kit/_support/some-helper/some-helper.ts <<'EOF'
export const helper = 1;
EOF
put src/ui/base/kit/_support/some-helper.ts <<'EOF'
export const helper = 1;
EOF
run
assert_eq "UI-ANG-51 palette: the same helper folder under _support/ exits 0" "0" "$RC"
assert_eq "UI-ANG-51 palette: the same helper folder under _support/ is clean" "angular-structure: OK" "$OUT"

new_case
put src/ui/base/kit/chip/chip.ts <<'EOF'
/**
 * A chip.
 */
@Component({ selector: 'ds-chip', template: '' })
export class Chip {}
EOF
put src/ui/base/kit/chip/chip.spec.ts <<'EOF'
describe('chip', () => {});
EOF
put src/ui/base/kit/chip/parts/part.ts <<'EOF'
export const part = 1;
EOF
run
assert_eq "UI-ANG-51 palette: an element folder with a component file, and a folder nested below it, exit 0" "0" "$RC"
assert_eq "UI-ANG-51 palette: an element folder is clean" "angular-structure: OK" "$OUT"

for fixed in base blocks; do
  new_case
  put "src/ui/$fixed/_support/foo/foo.ts" <<'EOF'
export const foo = 1;
EOF
  run
  assert_eq "UI-ANG-51 palette: a _support directly in ui/$fixed/ is no group, nothing below it is reported" "angular-structure: OK" "$OUT"
done

new_case
put src/ui/blocks/forms/some-helper/some-helper.ts <<'EOF'
export const helper = 1;
EOF
expect_one "UI-ANG-51 palette: a helper folder in a domain of ui/blocks/ is reported like one of ui/base/" "src/ui/blocks/forms/some-helper" palette "$PALETTE_MSG"

# UI-ANG-75: a component outside its element folder: directly in a group, in ui/base/, in ui/blocks/ or in ui/
OUTSIDE_MSG="component outside its element folder <group>/<name>/"
for where in src/ui/base/kit src/ui/blocks/forms src/ui/base src/ui/blocks src/ui; do
  new_case
  put "$where/loose.ts" <<'EOF'
/**
 * A loose component.
 */
@Component({ selector: 'ds-loose', template: '' })
export class Loose {}
EOF
  put "$where/loose.spec.ts" <<'EOF'
describe('loose', () => {});
EOF
  expect_one "UI-ANG-75 palette: a component directly in $where/" "$where/loose.ts" palette "$OUTSIDE_MSG"
done
new_case
put src/ui/base/kit/_support/loose.ts <<'EOF'
/**
 * A helper component.
 */
@Component({ selector: 'ds-loose', template: '' })
export class Loose {}
EOF
put src/ui/base/kit/_support/loose.spec.ts <<'EOF'
describe('loose', () => {});
EOF
run
assert_eq "UI-ANG-75 palette: a component below _support/ is never reported" "angular-structure: OK" "$OUT"
new_case
put src/ui/base/kit/loose.spec.ts <<'EOF'
@Component({ selector: 'host', template: '' })
class Host {}
describe('loose', () => {});
EOF
put src/ui/base/kit/loose.stories.ts <<'EOF'
@Component({ selector: 'story-host', template: '' })
class Host {}
export default {};
EOF
run
assert_eq "UI-ANG-75 palette: a spec or a story with the decorator text directly in a group is no component" "angular-structure: OK" "$OUT"

# several groups, mixed folders: only the helper folders are reported, sorted by path, counted in the summary; a file
# lying directly in a group and a spec holding a host component do not make a folder an element
new_case
put src/ui/base/kit/some-helper/some-helper.ts <<'EOF'
export const helper = 1;
EOF
put src/ui/base/kit/_support/x/x.ts <<'EOF'
export const x = 1;
EOF
put src/ui/base/inputs/id-gen/id-gen.ts <<'EOF'
export const id = 1;
EOF
put src/ui/base/layout/host-only/host-only.spec.ts <<'EOF'
@Component({ selector: 'host', template: '' })
class Host {}
EOF
: > src/ui/base/layout/loose.txt
run
assert_eq "UI-ANG-51 palette: several groups exit 1" "1" "$RC"
assert_eq "UI-ANG-51 UI-ANG-43 palette: the helper folders of every group, sorted, and counted" "src/ui/base/inputs/id-gen: [angular-structure/palette] $PALETTE_MSG
src/ui/base/kit/some-helper: [angular-structure/palette] $PALETTE_MSG
src/ui/base/layout/host-only: [angular-structure/palette] $PALETTE_MSG
angular-structure: 3 findings" "$OUT"

row_ts() { # row_ts <text before the decorator> [<extra metadata line>]: the row component with that prefix
  {
    printf '%s\n' "$1"
    printf '%s\n' "@Component({ selector: 'app-row', template: '',"
    printf '%s\n' "${2:- host: {} }) export class Row {}"
  } > src/features/orders/blocks/row/row.ts
}
for variant in 'none|' 'a line comment|// An order row.' 'a one-star block|/* An order row. */' 'an empty doc block|/** */' 'the empty block /**/|/**/' 'a doc block of tags only|/** @input x */' 'a doc block of stars only|/**
 *
 */'; do
  new_case
  row_ts "${variant#*|}"
  # the decorator stands on the line after the prefix
  PREFIX_LINES="$(printf '%s\n' "${variant#*|}" | wc -l)"
  expect_one "UI-ANG-46 description: ${variant%%|*}" "src/features/orders/blocks/row/row.ts:$((PREFIX_LINES + 1))" description "public component has no description comment"
done
new_case
{
  printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '' })" "export default class Row {}"
} > src/features/orders/blocks/row/row.ts
run
assert_eq "UI-ANG-46 description: a described default export is clean" "angular-structure: OK" "$OUT"
new_case
{
  printf '%s\n' "@Component({ selector: 'app-row', template: '' })" "export abstract class Row {}"
} > src/features/orders/blocks/row/row.ts
expect_one "UI-ANG-46 description: an abstract exported component needs one" "src/features/orders/blocks/row/row.ts:1" description "public component has no description comment"
new_case
{
  printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '' })" "export class Row {}" "" "@Component({ selector: 'app-two', template: '' })" "export class Two {}"
} > src/features/orders/blocks/row/row.ts
expect_one "UI-ANG-46 description: only the class without a description is reported, at its decorator line" "src/features/orders/blocks/row/row.ts:5" description "public component has no description comment"

new_case
: > src/features/orders/blocks/row/row.scss
expect_one "UI-ANG-47 feature-styles: a style file" "src/features/orders/blocks/row/row.scss" feature-styles "style file in a feature"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: ''," "  styles: ['a { color: red }'] })" "export class Row {}" > src/features/orders/blocks/row/row.ts
expect_one "UI-ANG-47 feature-styles: a styles property" "src/features/orders/blocks/row/row.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: ''," "  styleUrl: './row.css' })" "export class Row {}" > src/features/orders/blocks/row/row.ts
expect_one "UI-ANG-47 feature-styles: a styleUrl property" "src/features/orders/blocks/row/row.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: ''," "  'styleUrls': ['./row.css'] })" "export class Row {}" > src/features/orders/blocks/row/row.ts
expect_one "UI-ANG-47 feature-styles: a quoted styleUrls property" "src/features/orders/blocks/row/row.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "<div></div>" "<style>div { color: red }</style>" > src/features/orders/screens/list/list.html
expect_one "UI-ANG-47 feature-styles: a <style> element in an HTML template" "src/features/orders/screens/list/list.html:2" feature-styles "<style> element in a template"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row',"  "  template: '<style>a{}</style>' })" "export class Row {}" > src/features/orders/blocks/row/row.ts
expect_one "UI-ANG-47 feature-styles: a <style> element in an inline template" "src/features/orders/blocks/row/row.ts:3" feature-styles "<style> element in a template"

new_case
printf '%s\n' "/** A button. */" "@Component({ selector: 'ds-button', styles: ['a{}'], template: '<style></style>' })" "export class Button {}" > src/ui/base/inputs/button/button.ts
run
assert_eq "UI-ANG-47 feature-styles: a palette component is not a feature component" "angular-structure: OK" "$OUT"

# feature-styles: a screen may link its own stylesheet `design/<screen>.css` (UI-ANG-25, UI-ANG-47, UI-ANG-63): the
# folder of the screen is `src/features/orders/screens/list/`, the stylesheet `design/list.css` in it.
SCREEN="./design/list.css"
screen_with() { # screen_with <metadata properties>: the list screen with one more `@Component` property block
  printf '%s\n' "/** The order list screen. */" "@Component({ selector: 'app-list', templateUrl: './list.html'," "  $1 })" "export class List {}" > src/features/orders/screens/list/list.ts
}

new_case
screen_with "styleUrl: '$SCREEN'"
run
assert_eq "UI-ANG-63 a screen that links its own stylesheet gives no finding (styleUrl)" "angular-structure: OK" "$OUT"

new_case
screen_with "styleUrls: ['$SCREEN']"
run
assert_eq "UI-ANG-63 a screen that links its own stylesheet gives no finding (styleUrls)" "angular-structure: OK" "$OUT"

new_case
screen_with "styleUrl: 'design/list.css'"
run
assert_eq "UI-ANG-63 the link is compared as a normalized path, so design/list.css is the same file as ./design/list.css" "angular-structure: OK" "$OUT"

new_case
screen_with "styleUrl: '../../../../../design/style/screens/home.css'"
expect_one "UI-ANG-63 the old shared screens directory is not the stylesheet of a screen" "src/features/orders/screens/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
screen_with "styleUrl: './design/other.css'"
expect_one "UI-ANG-63 a stylesheet of the design/ folder with another name is a finding" "src/features/orders/screens/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
screen_with "styleUrl: './list.css'"
expect_one "UI-ANG-63 a screen that links a stylesheet beside it is a finding" "src/features/orders/screens/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
screen_with "styleUrl: '../detail/design/detail.css'"
expect_one "UI-ANG-63 the stylesheet of another screen is a finding" "src/features/orders/screens/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
screen_with "styleUrls: ['$SCREEN', './design/two.css']"
expect_one "UI-ANG-63 a screen that links two stylesheets is a finding" "src/features/orders/screens/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "/** The order list screen. */" "@Component({ selector: 'app-list', templateUrl: './list.html'," "  styleUrl: '$SCREEN'," "  styleUrls: ['$SCREEN'] })" "export class List {}" > src/features/orders/screens/list/list.ts
run
assert_eq "UI-ANG-63 styleUrl and styleUrls together link two stylesheets: a finding on each property" "src/features/orders/screens/list/list.ts:3: [angular-structure/feature-styles] styles in the component metadata
src/features/orders/screens/list/list.ts:4: [angular-structure/feature-styles] styles in the component metadata
angular-structure: 2 findings" "$OUT"

new_case
screen_with "styleUrl: '$SCREEN', styles: ['a{}']"
expect_one "UI-ANG-63 a screen with inline styles is a finding, its own stylesheet is not" "src/features/orders/screens/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "<div></div>" "<style>div { color: red }</style>" > src/features/orders/screens/list/list.html
screen_with "styleUrl: '$SCREEN'"
expect_one "UI-ANG-63 a screen with a <style> element is a finding, its own stylesheet is not" "src/features/orders/screens/list/list.html:2" feature-styles "<style> element in a template"

new_case
screen_with "styleUrl: someConstant"
expect_one "UI-ANG-63 a styleUrl that is no string literal is not the exception" "src/features/orders/screens/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
mkdir -p src/features/orders/screens/list/nested
printf '%s\n' "/** A nested part. */" "@Component({ selector: 'app-nested', template: '', styleUrl: '../design/list.css' })" "export class Nested {}" > src/features/orders/screens/list/nested/nested.ts
printf '%s\n' "export {};" > src/features/orders/screens/list/nested/nested.spec.ts
expect_one "UI-ANG-63 a component below the folder of a screen is not the screen, its link is a finding" "src/features/orders/screens/list/nested/nested.ts:2" feature-styles "styles in the component metadata"

# UI-ANG-57 UI-ANG-63 UI-ANG-68: no config file is read, so a leftover key or a broken file of the linkage config ends nothing
new_case
mkdir -p .claude
printf '%s\n' '{"screenStyles": 5, "palette": ""}' > .claude/ui-linkage.json
screen_with "styleUrl: '$SCREEN'"
run
assert_eq "UI-ANG-57 UI-ANG-68 a leftover palette or screenStyles key is not this script's business: exit 0" "0" "$RC"
assert_eq "UI-ANG-57 UI-ANG-68 the run with a leftover key prints the OK line" "angular-structure: OK" "$OUT"
printf '%s\n' '{ "palette": ' > .claude/ui-linkage.json
run
assert_eq "UI-ANG-57 a linkage config that is no JSON is not read: exit 0" "0" "$RC"

# UI-ANG-76: nothing in a design/ folder is read by feature-styles
new_case
mkdir -p src/features/orders/screens/list/design src/features/orders/blocks/row/design
: > src/features/orders/screens/list/design/list.css
: > src/features/orders/blocks/row/design/row.scss
printf '%s\n' "<div></div>" "<style>div { color: red }</style>" > src/features/orders/screens/list/design/default.html
run
assert_eq "UI-ANG-76 a stylesheet and a <style> sample in a design/ folder of a feature are never reported" "angular-structure: OK" "$OUT"
new_case
mkdir -p src/features/orders/screens/list/design
: > src/features/orders/screens/list/design/list.css
: > src/features/orders/screens/list/extra.css
expect_one "UI-ANG-76 UI-ANG-47 a style file beside the code is reported while the one in design/ is not" "src/features/orders/screens/list/extra.css" feature-styles "style file in a feature"

# UI-ANG-45 UI-STR-8: the design/ subfolder of an element is outside the count of palette-size, whatever it holds
new_case
mkdir -p src/ui/base/inputs/button/design/deep
for i in 1 2 3 4 5 6 7; do : > "src/ui/base/inputs/button/design/d$i.txt"; : > "src/ui/base/inputs/button/design/deep/e$i.txt"; done
run
assert_eq "UI-ANG-45 palette-size: a design/ subfolder over the count, at any depth, is not counted" "angular-structure: OK" "$OUT"

# UI-ANG-73 UI-ANG-47: a block of a feature that declares an element is judged by palette-styles, not by feature-styles
new_case
mkdir -p src/features/orders/blocks/row/design
printf '%s\n' "/**" " * An order row." " * implements DS-ROW@1" " */" "@Component({ selector: 'app-row', template: '', styleUrl: './design/row.css'," "  encapsulation: ViewEncapsulation.None })" "export class Row {}" > src/features/orders/blocks/row/row.ts
: > src/features/orders/blocks/row/design/row.css
: > src/features/orders/blocks/row/design/default.html
printf '%s\n' '{ "id": "DS-ROW", "level": "block", "version": 1, "builtFrom": ["DS-BUTTON"], "sizes": [], "variants": [], "states": [{ "name": "default", "sample": "src/features/orders/blocks/row/design/default.html" }], "events": [], "textSlots": [], "styles": ["src/features/orders/blocks/row/design/row.css"] }' > src/features/orders/blocks/row/design/row.json
run
assert_eq "UI-ANG-73 a block of a feature linking the stylesheets of its element with ViewEncapsulation.None gives no finding" "angular-structure: OK" "$OUT"
printf '%s\n' "/**" " * An order row." " * implements DS-ROW@1" " */" "@Component({ selector: 'app-row', template: '', styleUrl: './row.css'," "  encapsulation: ViewEncapsulation.None })" "export class Row {}" > src/features/orders/blocks/row/row.ts
expect_one "UI-ANG-73 a block of a feature linking another stylesheet is a palette-styles finding, not a feature-styles one" "src/features/orders/blocks/row/row.ts:5" palette-styles "linked styles differ from the spec: missing src/features/orders/blocks/row/design/row.css; extra src/features/orders/blocks/row/row.css"
printf '%s\n' "/**" " * An order row." " * implements DS-ROW@1" " */" "@Component({ selector: 'app-row', templateUrl: './row.html', styleUrl: './design/row.css'," "  encapsulation: ViewEncapsulation.None })" "export class Row {}" > src/features/orders/blocks/row/row.ts
printf '%s\n' "<div></div>" "<style>a{}</style>" > src/features/orders/blocks/row/row.html
expect_one "UI-ANG-73 a <style> element in the template file of such a block is reported once, by palette-styles" "src/features/orders/blocks/row/row.html:2" palette-styles "<style> element in a template"

# UI-ANG-68: a directory of the old layout under the current directory is a usage error, with the message of the discovery
for old in design/palette design/samples design/style/screens src/features/orders/pages src/features/orders/components src/ui/inputs; do
  new_case
  mkdir -p "$old"
  run
  assert_eq "UI-ANG-68 the old-layout directory $old ends the run with exit 2" "2" "$RC"
  assert_eq "UI-ANG-68 the old-layout directory $old prints no finding on stdout" "" "$OUT"
  case "$ERR" in *"the old UI layout is not supported"*"Migrating from the old layout"*) ;; *) fail "UI-ANG-68 the old-layout directory $old" "stderr does not carry the message of the discovery: $ERR" ;; esac
  case "$ERR" in *"$old"*) ;; *) fail "UI-ANG-68 the old-layout directory $old" "stderr does not name it: $ERR" ;; esac
done

# screen-template (UI-ANG-61, UI-ANG-62): the template of every feature component.
LIST_HTML=src/features/orders/screens/list/list.html
ROW_TS=src/features/orders/blocks/row/row.ts
TAG_MSG() { printf 'element <%s> is not allowed in a feature template' "$1"; }

new_case
cat > $LIST_HTML <<'EOF'
<!-- a <p> and some text in a comment are nothing -->
<main>
  <section class="orders" id="list">
    <ds-gap [size]="'large'" title="a title is an input of a component" aria-label="so is this"></ds-gap>
    <app-row />
    <app-row></app-row>
    <ul><li><app-row /></li></ul>
    <nav><ol><li></li></ol></nav>
    <header></header><footer></footer><aside></aside><article></article>
    <ng-container *ngIf="shown"><div [class]="a"></div></ng-container>
    <ng-template #empty><div></div></ng-template>
  </section>
</main>
@if (a > 1 && b < 2) {
  <div></div>
} @else if (c) {
  <app-row />
} @else {
  <ds-gap />
}
@for (item of items; track item.id) {
  <app-row [row]="item" />
} @empty {
  <div></div>
}
@switch (kind) {
  @case ('a') { <div></div> }
  @default { <div></div> }
}
@defer (on viewport) { <app-row /> } @placeholder (minimum 500ms) { <div></div> } @loading { <div></div> }
@let total = items.length + ')' ;
<router-outlet />
EOF
run
assert_eq "UI-ANG-61 a page of containers, palette and feature components, router-outlet and control flow gives no finding" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "<main>" "  <section><ds-gap [size]=\"'m'\" /><app-row /></section>" "</main>" "@if (a) {" "  <div></div>" "}" > $LIST_HTML
run
assert_eq "UI-ANG-61 the page of the oracle (palette component, same-feature component, @if) gives no finding" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "/** The order list page. */" "@Component({ selector: 'app-list', template: \`" "  <main><ds-gap /><app-row /></main>" "  @if (x) { <div></div> }" "\` })" "export class List {}" > src/features/orders/screens/list/list.ts
run
assert_eq "UI-ANG-61 an inline template is read too, and a clean one gives no finding" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "<div></div>" "<p>Hello</p>" > $LIST_HTML
expect_one "UI-ANG-62 a <p> with its text is one finding with the file and the line" "src/features/orders/screens/list/list.html:2" screen-template "$(TAG_MSG p) | text \"Hello\" in a feature template"

for tag in h1 h2 h6 span button input img svg a label form table video; do
  new_case
  printf '%s\n' "<div></div>" "<$tag></$tag>" > $LIST_HTML
  expect_one "UI-ANG-62 a <$tag> is a finding" "src/features/orders/screens/list/list.html:2" screen-template "$(TAG_MSG "$tag")"
done

new_case
printf '%s\n' "<div></div>" "<h1></h1>" > $LIST_HTML
expect_one "UI-ANG-62 an empty <h1> is a finding" "src/features/orders/screens/list/list.html:2" screen-template "$(TAG_MSG h1)"

new_case
printf '%s\n' "<div>" "  Hello world" "</div>" > $LIST_HTML
expect_one "UI-ANG-62 a bare text node is a finding on its own line" "src/features/orders/screens/list/list.html:2" screen-template 'text "Hello world" in a feature template'

new_case
printf '%s\n' "<main>" "  <div></div> Hello" "</main>" > $LIST_HTML
expect_one "UI-ANG-62 a text node after a tag is a finding" "src/features/orders/screens/list/list.html:2" screen-template 'text "Hello" in a feature template'

new_case
printf '%s\n' "<div>" "  {{ title }}" "</div>" > $LIST_HTML
expect_one "UI-ANG-62 an interpolation in a text position is a finding" "src/features/orders/screens/list/list.html:2" screen-template 'interpolation {{ title }} in a text position'

new_case
printf '%s\n' "<div>" "  Hello {{ title }}" "</div>" > $LIST_HTML
expect_one "UI-ANG-62 UI-ANG-67 a text node and an interpolation on one line are one finding naming both" "src/features/orders/screens/list/list.html:2" screen-template 'text "Hello" in a feature template | interpolation {{ title }} in a text position'

new_case
printf '%s\n' "@if (x) {" "  Loading" "}" > $LIST_HTML
expect_one "UI-ANG-62 a text node inside a block is a finding" "src/features/orders/screens/list/list.html:2" screen-template 'text "Loading" in a feature template'

new_case
printf '%s\n' "@if (x) {" "  <div></div>" "} @else {" "  Empty" "}" > $LIST_HTML
expect_one "UI-ANG-62 a text node in an @else block is a finding" "src/features/orders/screens/list/list.html:4" screen-template 'text "Empty" in a feature template'

new_case
printf '%s\n' "<div></div>" "<div title=\"x\"></div>" > $LIST_HTML
expect_one "UI-ANG-62 a title on a container is a finding" "src/features/orders/screens/list/list.html:2" screen-template 'attribute title on <div> holds visible text'

for attr in placeholder alt aria-label label '[title]' '[attr.aria-label]'; do
  new_case
  printf '%s\n' "<div></div>" "<section $attr=\"x\"></section>" > $LIST_HTML
  expect_one "UI-ANG-62 UI-ANG-67 $attr on a container is a finding" "src/features/orders/screens/list/list.html:2" screen-template "attribute $attr on <section> holds visible text"
done

new_case
printf '%s\n' "<div></div>" "<ds-gap title=\"x\" placeholder=\"y\" label=\"z\" alt=\"w\" aria-label=\"v\" />" > $LIST_HTML
run
assert_eq "UI-ANG-62 the visible-text attributes on a component are its inputs and allowed" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "<div></div>" "<app-unknown></app-unknown>" > $LIST_HTML
expect_one "UI-ANG-61 a component that is no palette or feature component is a finding" "src/features/orders/screens/list/list.html:2" screen-template "$(TAG_MSG app-unknown)"

new_case
printf '%s\n' "<div></div>" "<DS-GAP></DS-GAP>" > $LIST_HTML
expect_one "UI-ANG-61 UI-ANG-66 a selector is case-sensitive" "src/features/orders/screens/list/list.html:2" screen-template "$(TAG_MSG DS-GAP)"

new_case
printf '%s\n' "/** A button. */" "@Component({ selector: 'button[ds-button]', template: '' })" "export class Button {}" > src/ui/base/inputs/button/button.ts
printf '%s\n' "<div></div>" "<button ds-button></button>" > $LIST_HTML
expect_one "UI-ANG-61 UI-ANG-66 a component with an attribute selector does not make its host tag allowed" "src/features/orders/screens/list/list.html:2" screen-template "$(TAG_MSG button)"

new_case
printf '%s\n' "/** A button. */" "@Component({ selector: 'ds-button, ds-legacy-button', template: '' })" "export class Button {}" > src/ui/base/inputs/button/button.ts
printf '%s\n' "<ds-button></ds-button><ds-legacy-button></ds-legacy-button>" > $LIST_HTML
run
assert_eq "UI-ANG-61 UI-ANG-66 every selector of a list counts as a tag" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: ''," "  styleUrl: '$SCREEN' })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-63 a feature component that is not a page linking a screen stylesheet is a finding" "src/features/orders/blocks/row/row.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '<div></div><p>Hello</p>' })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-62 a <p> in the inline template of a feature component (blocks/) is a finding" "src/features/orders/blocks/row/row.ts:2" screen-template "$(TAG_MSG p) | text \"Hello\" in a feature template"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', templateUrl: './row.html' })" "export class Row {}" > $ROW_TS
printf '%s\n' "<div></div>" "<p>x</p>" > src/features/orders/blocks/row/row.html
expect_one "UI-ANG-62 a <p> in the template file of a feature component (blocks/) is a finding" "src/features/orders/blocks/row/row.html:2" screen-template "$(TAG_MSG p) | text \"x\" in a feature template"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: \`" "  <div></div>" "  <h1>" "  </h1>" "\` })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-62 the line of a finding in an inline template is the line in the file" "src/features/orders/blocks/row/row.ts:4" screen-template "$(TAG_MSG h1)"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '<div></div>\\n<p></p>' })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-62 an escape in an inline template is no text" "src/features/orders/blocks/row/row.ts:2" screen-template "$(TAG_MSG p)"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', templateUrl: TEMPLATE_URL })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-67 a templateUrl that is no string literal cannot be read: a finding" "src/features/orders/blocks/row/row.ts:2" screen-template "templateUrl is not a string literal, so it cannot be read"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', templateUrl: './absent.html' })" "export class Row {}" > $ROW_TS
run
assert_eq "UI-ANG-67 a templateUrl whose file is absent from the tree is skipped" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "<DIV><Section></Section></DIV>" > $LIST_HTML
run
assert_eq "UI-ANG-66 container tag names match case-insensitively" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: TEMPLATE })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-61 UI-ANG-67 an inline template that is no string literal cannot be read: a finding" "src/features/orders/blocks/row/row.ts:2" screen-template "template is not a string literal, so it cannot be read"

new_case
mkdir -p src/ui/base/layout/card
printf '%s\n' "/** A card. */" "@Component({ selector: 'ds-card', template: '<p>Hello</p>' })" "export class Card {}" > src/ui/base/layout/card/card.ts
printf '%s\n' "export {};" > src/ui/base/layout/card/card.spec.ts
run
assert_eq "UI-ANG-61 a palette component template is not a feature template: no finding" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '<div></div>' })" "export class Row { readonly title = 'Orders'; readonly label = \`Hello \${1}\`; }" > $ROW_TS
printf '%s\n' "<div></div>" "<!-- <p>Hello</p> -->" > $LIST_HTML
run
assert_eq "UI-ANG-64 literal text outside a template is no finding of the checker (it stays with ui-locale-check)" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "<div></div>" "<p>Hello</p>" "<h1></h1>" "<div title=\"x\"></div>" > $LIST_HTML
run
assert_eq "UI-ANG-43 screen-template findings are sorted by line, one line each, and counted" "src/features/orders/screens/list/list.html:2: [angular-structure/screen-template] $(TAG_MSG p) | text \"Hello\" in a feature template
src/features/orders/screens/list/list.html:3: [angular-structure/screen-template] $(TAG_MSG h1)
src/features/orders/screens/list/list.html:4: [angular-structure/screen-template] attribute title on <div> holds visible text
angular-structure: 3 findings" "$OUT"

new_case
printf '%s\n' "<div></div>" "<style>div { color: red }</style>" > $LIST_HTML
expect_one "UI-ANG-47 UI-ANG-67 a <style> element is the finding of feature-styles alone, screen-template does not report it twice" "src/features/orders/screens/list/list.html:2" feature-styles "<style> element in a template"

new_case
printf '%s\n' "<div></div>" "<script>var a = 'x'; <p>Hello</p></script>" > $LIST_HTML
expect_one "UI-ANG-62 the content of a <script> element is not read as text" "src/features/orders/screens/list/list.html:2" screen-template "$(TAG_MSG script)"


# palette-styles (UI-ANG-54 to UI-ANG-56, UI-ANG-69 to UI-ANG-71): a palette component declares an element in a comment,
# and the entities (the passport and the stylesheets in the `design/` subfolder of the element) are found by
# ui-entities.cjs from the repository root, which is the current directory of the run.
BTN_DIR=src/ui/base/inputs/button
GAP_DIR=src/ui/base/layout/gap
LOC="$BTN_DIR/button.ts"
# the stylesheets as the component links them, and as the entities name them (repo-root-relative)
BTN="./design/button.css"
GAP="../../layout/gap/design/gap.css"
EXP_BTN="$BTN_DIR/design/button.css"
EXP_GAP="$GAP_DIR/design/gap.css"
# mk_entity <folder> <ID> <extends: empty or DS-X@1>: the passport of a base element in <folder>/design, with its
# stylesheet <name>.css and its sample; `styles` names the stylesheet
mk_entity() {
  local dir="$1" id="$2" ext="$3" name extends=""
  name="$(basename "$dir")"
  mkdir -p "$dir/design"
  : > "$dir/design/$name.css"
  : > "$dir/design/default.html"
  [ -n "$ext" ] && extends="\"extends\": \"$ext\", "
  printf '%s\n' "{ \"id\": \"$id\", \"level\": \"base\", \"version\": 1, ${extends}\"sizes\": [], \"variants\": [], \"states\": [{ \"name\": \"default\", \"sample\": \"$dir/design/default.html\" }], \"events\": [], \"textSlots\": [], \"styles\": [\"$dir/design/$name.css\"] }" > "$dir/design/$name.json"
}
# mk_unit <folder> <name>: a described component and its spec, so the folder is a palette element folder
mk_unit() {
  mkdir -p "$1"
  printf '%s\n' "/** A $2. */" "@Component({ selector: 'ds-$2', template: '' })" "export class X$2 {}" > "$1/$2.ts"
  printf '%s\n' "export {};" > "$1/$2.spec.ts"
}
# pal_button <declaration text> <metadata>: the button component, the declaration on line 3, the metadata on line 6
pal_button() {
  printf '%s\n' "/**" " * A button." " * $1" " */" "@Component({ selector: 'ds-button', template: ''," "  $2 })" "export class Button {}" > "$LOC"
}
# pal_case <metadata of the button component>: a fresh copy with two elements, their entities and their stylesheets.
# The metadata gets `encapsulation: ViewEncapsulation.None` appended unless it names an `encapsulation` itself
# (UI-ANG-52), so a case about another rule is not also a case about a missing encapsulation; pal_case_raw adds nothing.
pal_case() {
  case "$1" in
    *encapsulation*) pal_case_raw "$1" ;;
    *) pal_case_raw "$1, encapsulation: ViewEncapsulation.None" ;;
  esac
}
pal_case_raw() {
  new_case
  mk_entity "$BTN_DIR" DS-BUTTON ""
  mk_entity "$GAP_DIR" DS-GAP ""
  pal_button "implements DS-BUTTON@1" "$1"
}
# the element of a block entity, for the cross-level case and for a block that declares its element
mk_block_entity() { # mk_block_entity <folder> <ID>
  local dir="$1" name
  name="$(basename "$1")"
  mkdir -p "$dir/design"
  : > "$dir/design/$name.css"
  : > "$dir/design/default.html"
  printf '%s\n' "{ \"id\": \"$2\", \"level\": \"block\", \"version\": 1, \"builtFrom\": [\"DS-BUTTON\"], \"sizes\": [], \"variants\": [], \"states\": [{ \"name\": \"default\", \"sample\": \"$dir/design/default.html\" }], \"events\": [], \"textSlots\": [], \"styles\": [\"$dir/design/$name.css\"] }" > "$dir/design/$name.json"
}

pal_case "styleUrl: '$BTN'"
run
assert_eq "UI-ANG-54 palette-styles: a component linking exactly its element's stylesheet through styleUrl passes" "angular-structure: OK" "$OUT"
pal_case "styleUrls: ['$BTN']"
run
assert_eq "UI-ANG-54 palette-styles: the same stylesheet through styleUrls passes" "angular-structure: OK" "$OUT"
pal_case "styleUrl: '$BTN', encapsulation: ViewEncapsulation.None"
run
assert_eq "UI-ANG-55 palette-styles: an explicit ViewEncapsulation.None with the stylesheet of the entity is not reported" "angular-structure: OK" "$OUT"

pal_case "styleUrls: []"
expect_one "UI-ANG-54 palette-styles: a missing stylesheet, at the styleUrls property" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_BTN"
pal_case "selector: 'x'"
expect_one "UI-ANG-54 palette-styles: no styleUrl at all, at the @Component line" "$LOC:5" palette-styles "linked styles differ from the spec: missing $EXP_BTN"
pal_case "styleUrl: '$BTN', styleUrls: ['./extra.css']"
expect_one "UI-ANG-54 palette-styles: an extra stylesheet, resolved repo-relative from the component folder" "$LOC:6" palette-styles "linked styles differ from the spec: extra $BTN_DIR/extra.css"
pal_case "styleUrl: './button.scss'"
expect_one "UI-ANG-54 palette-styles: another stylesheet is both missing and extra, each list named" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_BTN; extra $BTN_DIR/button.scss"
pal_case "styleUrls: ['./z.css', './a.css']"
expect_one "UI-ANG-54 palette-styles: the extra files are sorted" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_BTN; extra $BTN_DIR/a.css, $BTN_DIR/z.css"

pal_case "styleUrl: '$BTN', styles: ['a { color: red }']"
expect_one "UI-ANG-55 palette-styles: an inline styles property" "$LOC:6" palette-styles "inline styles in the component metadata"
pal_case "styleUrl: '$BTN', template: '<style>a{}</style>'"
expect_one "UI-ANG-55 palette-styles: a <style> element in an inline template" "$LOC:6" palette-styles "<style> element in a template"
pal_case "styleUrl: '$BTN', templateUrl: './button.html'"
printf '%s\n' "<!-- <style> in a comment is none -->" "<style>a{}</style>" > "$BTN_DIR/button.html"
expect_one "UI-ANG-55 palette-styles: a <style> element in the template file, outside a comment" "$BTN_DIR/button.html:2" palette-styles "<style> element in a template"
pal_case_raw "styleUrl: '$BTN'"
expect_one "UI-ANG-55 palette-styles: no encapsulation, at the @Component line" "$LOC:5" palette-styles "encapsulation is not ViewEncapsulation.None"
pal_case "styleUrl: '$BTN', encapsulation: ViewEncapsulation.Emulated"
expect_one "UI-ANG-55 palette-styles: encapsulation Emulated, at the encapsulation line" "$LOC:6" palette-styles "encapsulation is not ViewEncapsulation.None"
pal_case "styleUrl: '$BTN', encapsulation: ViewEncapsulation.ShadowDom"
expect_one "UI-ANG-55 palette-styles: encapsulation ShadowDom, at the encapsulation line" "$LOC:6" palette-styles "encapsulation is not ViewEncapsulation.None"

# a component declaring several elements links the union of their stylesheets
pal_case "styleUrls: ['$BTN', '$GAP']"
pal_button "implements DS-BUTTON@1 and implements DS-GAP@2" "styleUrls: ['$BTN', '$GAP'], encapsulation: ViewEncapsulation.None"
run
assert_eq "UI-ANG-54 palette-styles: two declared elements, the union linked, passes" "angular-structure: OK" "$OUT"
pal_button "implements DS-BUTTON@1 and implements DS-GAP@2" "styleUrls: ['$BTN'], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-54 palette-styles: two declared elements, one stylesheet of the union missing" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_GAP"

# UI-ANG-57: a block is an entity too, found by its ID wherever its folder lies
new_case
mk_block_entity src/ui/blocks/forms/field DS-FIELD
printf '%s\n' "/**" " * A field." " * implements DS-FIELD@1" " */" "@Component({ selector: 'ds-field', template: '', styleUrl: './design/field.css'," "  encapsulation: ViewEncapsulation.None })" "export class Field {}" > src/ui/blocks/forms/field/field.ts
run
assert_eq "UI-ANG-57 palette-styles: a block of ui/blocks found by its ID, its stylesheet linked, passes" "angular-structure: OK" "$OUT"
printf '%s\n' "/**" " * A field." " * implements DS-FIELD@1" " */" "@Component({ selector: 'ds-field', template: '', styleUrl: './field.css'," "  encapsulation: ViewEncapsulation.None })" "export class Field {}" > src/ui/blocks/forms/field/field.ts
expect_one "UI-ANG-57 UI-ANG-54 palette-styles: the stylesheet of a block is the one of its own design/ folder" "src/ui/blocks/forms/field/field.ts:5" palette-styles "linked styles differ from the spec: missing src/ui/blocks/forms/field/design/field.css; extra src/ui/blocks/forms/field/field.css"

# error paths: a finding with the component file, and no comparison (styleUrls: [] would differ)
pal_case "styleUrls: []"
rm -r "$BTN_DIR/design"
expect_one "UI-ANG-56 palette-styles: no entity carries the ID, the comparison not made" "$LOC" palette-styles "no entity with id DS-BUTTON"
pal_case "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ' > "$BTN_DIR/design/button.json"
expect_one "UI-ANG-56 palette-styles: a passport that is no JSON carries no ID, so no entity has it" "$LOC" palette-styles "no entity with id DS-BUTTON"
pal_case "styleUrls: []"
printf '%s\n' '{ "id": "DS-OTHER", "level": "base", "version": 1 }' > "$BTN_DIR/design/button.json"
expect_one "UI-ANG-56 palette-styles: the passport of the element carries another ID: no entity has the declared one" "$LOC" palette-styles "no entity with id DS-BUTTON"
pal_case "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "level": "base", "version": 1, "sizes": [], "variants": [], "states": [{ "name": "default", "sample": "src/ui/base/inputs/button/design/default.html" }], "events": [], "textSlots": [] }' > "$BTN_DIR/design/button.json"
expect_one "UI-ANG-70 palette-styles: a passport that is malformed, the module's code and reason named" "$LOC" palette-styles 'entity of DS-BUTTON has a problem: malformed: missing required key "styles"'
pal_case "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "level": "base", "version": 1, "sizes": [], "variants": [], "states": [{ "name": "default", "sample": "src/ui/base/inputs/button/design/default.html" }], "events": [], "textSlots": [], "styles": ["src/ui/base/inputs/button/design/gone.css"] }' > "$BTN_DIR/design/button.json"
expect_one "UI-ANG-70 palette-styles: a styles pointer to a missing file is a malformed passport" "$LOC" palette-styles 'entity of DS-BUTTON has a problem: malformed: "styles" pointer "src/ui/base/inputs/button/design/gone.css" names no existing file'
pal_case "styleUrls: []"
sed -i 's/"level": "base"/"level": "block"/' "$BTN_DIR/design/button.json"
expect_one "UI-ANG-70 palette-styles: a level that differs from the one of the path is a level-mismatch" "$LOC" palette-styles 'entity of DS-BUTTON has a problem: level-mismatch: "level" "block" differs from the level "base" that the path gives'
pal_case "styleUrl: STYLE"
expect_one "UI-ANG-56 palette-styles: a styleUrl that is an identifier" "$LOC:6" palette-styles "styleUrl is not a string literal"
pal_case "styleUrl: '$BTN' + '?v=1'"
expect_one "UI-ANG-56 palette-styles: a styleUrl that is a concatenation" "$LOC:6" palette-styles "styleUrl is not a string literal"
pal_case "styleUrls: ['$BTN', STYLE]"
expect_one "UI-ANG-56 palette-styles: an entry of styleUrls that is no literal" "$LOC:6" palette-styles "styleUrl is not a string literal"
pal_case "styleUrls: STYLES"
expect_one "UI-ANG-56 palette-styles: styleUrls that is no array" "$LOC:6" palette-styles "styleUrl is not a string literal"
pal_case "styleUrl: '$BTN'"
rm -r "$GAP_DIR/design"
pal_button "implements DS-BUTTON@1 and implements DS-GAP@2" "styleUrl: '$BTN', encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-56 palette-styles: the missing entity of one of two elements is named" "$LOC" palette-styles "no entity with id DS-GAP"

# UI-ANG-69 UI-ANG-54: the expected set is the union of the resolved styles of the extends chain, the base first.
# DS-CHILD (child.css) extends DS-BUTTON (button.css); the element folder of the child holds a component of its own.
CHILD_DIR=src/ui/base/inputs/child
CHILD="../child/design/child.css"
EXP_CHILD="$CHILD_DIR/design/child.css"
LEAF_DIR=src/ui/base/inputs/leaf
LEAF="../leaf/design/leaf.css"
# pal_child <metadata>: the component declares DS-CHILD only
pal_child() {
  pal_case "$1"
  mk_unit "$CHILD_DIR" child
  mk_entity "$CHILD_DIR" DS-CHILD "DS-BUTTON@1"
  pal_button "implements DS-CHILD@1" "$1, encapsulation: ViewEncapsulation.None"
}
pal_child "styleUrls: ['$BTN', '$CHILD']"
run
assert_eq "UI-ANG-69 palette-styles: a derived element declared alone, its own and its base's stylesheets linked, passes" "angular-structure: OK" "$OUT"
pal_child "styleUrls: ['$BTN', '$CHILD', 'extra.css']"
expect_one "UI-ANG-69 palette-styles: a stylesheet outside the resolved set is extra" "$LOC:6" palette-styles "linked styles differ from the spec: extra $BTN_DIR/extra.css"
pal_child "styleUrls: ['$CHILD']"
expect_one "UI-ANG-69 palette-styles: the stylesheet of the base is missing" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_BTN"
pal_child "styleUrls: ['$BTN']"
expect_one "UI-ANG-69 palette-styles: the own stylesheet of the derived element is missing" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_CHILD"
pal_child "styleUrls: ['$BTN', '$CHILD']"
pal_button "implements DS-CHILD@1 and implements DS-BUTTON@1" "styleUrls: ['$BTN', '$CHILD'], encapsulation: ViewEncapsulation.None"
run
assert_eq "UI-ANG-69 palette-styles: declaring both the derived element and its base is a union and passes" "angular-structure: OK" "$OUT"
# the pinned base version is not compared here
mk_entity "$CHILD_DIR" DS-CHILD "DS-BUTTON@99"
run
assert_eq "UI-ANG-69 palette-styles: the pinned base version of extends is not compared" "angular-structure: OK" "$OUT"

# a three-level chain: DS-LEAF extends DS-CHILD extends DS-BUTTON
pal_child "styleUrls: ['$BTN', '$CHILD', '$LEAF']"
mk_unit "$LEAF_DIR" leaf
mk_entity "$LEAF_DIR" DS-LEAF "DS-CHILD@1"
pal_button "implements DS-LEAF@1" "styleUrls: ['$BTN', '$CHILD', '$LEAF'], encapsulation: ViewEncapsulation.None"
run
assert_eq "UI-ANG-69 palette-styles: a three-level chain resolves all three stylesheets" "angular-structure: OK" "$OUT"
pal_button "implements DS-LEAF@1" "styleUrls: ['$BTN', '$LEAF'], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-69 palette-styles: the middle level of a three-level chain is missing" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_CHILD"

# UI-ANG-70: a broken chain is a finding with the component file and no set comparison (styleUrls: [] would differ)
CHILD_MISSING='entity of DS-CHILD has a problem: extends-missing: DS-CHILD extends DS-BUTTON@1, which names no usable palette element'
pal_child "styleUrls: []"
rm -r "$BTN_DIR/design"
expect_one "UI-ANG-70 palette-styles: a base absent from the palette is an extends-missing of the declared element, the comparison not made" "$LOC" palette-styles "$CHILD_MISSING"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ' > "$BTN_DIR/design/button.json"
expect_one "UI-ANG-70 palette-styles: a base whose passport is no JSON is an extends-missing as well" "$LOC" palette-styles "$CHILD_MISSING"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "level": "base", "version": 1, "sizes": [], "variants": [], "states": [{ "name": "default", "sample": "src/ui/base/inputs/button/design/default.html" }], "events": [], "textSlots": [] }' > "$BTN_DIR/design/button.json"
expect_one "UI-ANG-70 palette-styles: a base with a malformed passport is reported with the problem of the base and the one of the declared element, each its own message" "$LOC" palette-styles "$CHILD_MISSING | entity of DS-CHILD has a problem: malformed: missing required key \"styles\""
pal_child "styleUrls: []"
mk_entity "$CHILD_DIR" DS-CHILD ""
sed -i 's/"version": 1, /"version": 1, "extends": "DS-BUTTON", /' "$CHILD_DIR/design/child.json"
expect_one "UI-ANG-70 UI-STP-9 palette-styles: an extends without @version is a malformed passport of the declared element" "$LOC" palette-styles 'entity of DS-CHILD has a problem: malformed: "extends" must be a string DS-<BASE>@<version>, got "DS-BUTTON"'
pal_child "styleUrls: []"
sed -i 's/"extends": "DS-BUTTON@1"/"extends": 5/' "$CHILD_DIR/design/child.json"
expect_one "UI-ANG-70 UI-STP-9 palette-styles: an extends that is no string is a malformed passport" "$LOC" palette-styles 'entity of DS-CHILD has a problem: malformed: "extends" must be a string DS-<BASE>@<version>, got 5'
pal_child "styleUrls: []"
sed -i 's/"extends": "DS-BUTTON@1"/"extends": "DS-FIELD@1"/' "$CHILD_DIR/design/child.json"
mk_block_entity src/ui/blocks/forms/field DS-FIELD
expect_one "UI-ANG-70 UI-STR-15 palette-styles: an extends across levels (a base extending a block)" "$LOC" palette-styles 'entity of DS-CHILD has a problem: cross-level-extends: DS-CHILD extends DS-FIELD@1, an entity of the level block, but extends stays within the level base'
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "level": "base", "version": 1, "extends": "ds-gap@1", "sizes": [], "variants": [], "states": [{ "name": "default", "sample": "src/ui/base/inputs/button/design/default.html" }], "events": [], "textSlots": [], "styles": ["src/ui/base/inputs/button/design/button.css"] }' > "$BTN_DIR/design/button.json"
expect_one "UI-ANG-70 palette-styles: a malformed extends in a base is reported with the problem of the base and the one of the declared element" "$LOC" palette-styles "$CHILD_MISSING | entity of DS-CHILD has a problem: malformed: \"extends\" must be a string DS-<BASE>@<version>, got \"ds-gap@1\""

# UI-ANG-71: an extends cycle
set_extends() { # set_extends <folder> <extends value>: the passport of the entity in <folder> with another extends
  local name
  name="$(basename "$1")"
  sed -i "s/\"version\": 1, \(\"extends\": \"[^\"]*\", \)\{0,1\}/\"version\": 1, \"extends\": \"$2\", /" "$1/design/$name.json"
}
pal_child "styleUrls: []"
set_extends "$BTN_DIR" "DS-CHILD@1"
CYCLE='extends forms a cycle: DS-BUTTON -> DS-CHILD -> DS-BUTTON'
expect_one "UI-ANG-71 palette-styles: a two-element cycle, one problem naming the chain, reported for the declared element" "$LOC" palette-styles "entity of DS-CHILD has a problem: extends-cycle: $CYCLE"
pal_child "styleUrls: []"
set_extends "$BTN_DIR" "DS-BUTTON@1"
expect_one "UI-ANG-71 palette-styles: a chain that ends in a self-extending base: the declared element cannot be resolved, the cycle is named" "$LOC" palette-styles "entity of DS-CHILD has a problem: extends-missing: DS-CHILD extends DS-BUTTON@1, whose contract cannot be resolved | entity of DS-CHILD has a problem: extends-cycle: extends forms a cycle: DS-BUTTON -> DS-BUTTON"
pal_child "styleUrls: []"
set_extends "$BTN_DIR" "DS-CHILD@1"
pal_button "implements DS-BUTTON@1 and implements DS-CHILD@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-71 palette-styles: a cycle declared from both of its elements gets a finding for each" "$LOC" palette-styles "entity of DS-BUTTON has a problem: extends-cycle: $CYCLE | entity of DS-CHILD has a problem: extends-cycle: $CYCLE"

# UI-ANG-58: the order of the messages at one place is that of the facts (54, 55, 56, 70, 71, 59), not the order of discovery
pal_child "styleUrls: []"
set_extends "$GAP_DIR" "DS-NOPE@1"
pal_button "implements DS-CHILD@1 and implements DS-GAP@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
rm -r "$BTN_DIR/design"
expect_one "UI-ANG-58 palette-styles: the problems of two declared elements, in the order of the ID list: each is its own message" "$LOC" palette-styles "$CHILD_MISSING | entity of DS-GAP has a problem: extends-missing: DS-GAP extends DS-NOPE@1, which names no usable palette element"
pal_child "styleUrls: []"
pal_button "implements DS-CHILD@1 and implements DS-GAP@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
rm -r "$GAP_DIR/design"
rm -r "$BTN_DIR/design"
expect_one "UI-ANG-58 UI-ANG-56 palette-styles: a missing entity of UI-ANG-56 comes before a base problem of UI-ANG-70, not in the order of discovery" "$LOC" palette-styles "no entity with id DS-GAP | $CHILD_MISSING"
pal_child "styleUrls: []"
set_extends "$BTN_DIR" "DS-CHILD@1"
mk_entity "$GAP_DIR" DS-GAP "DS-NOPE@1"
pal_button "implements DS-CHILD@1 and implements DS-GAP@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-58 UI-ANG-71 palette-styles: a problem of UI-ANG-70 comes before a cycle of UI-ANG-71, not in the order of discovery" "$LOC" palette-styles "entity of DS-GAP has a problem: extends-missing: DS-GAP extends DS-NOPE@1, which names no usable palette element | entity of DS-CHILD has a problem: extends-cycle: $CYCLE"

# a declaration in code, not in a comment, declares nothing: the component is no palette component
pal_case "styles: ['a{}']"
printf '%s\n' "/** A button. */" "@Component({ selector: 'ds-button', template: '', styles: ['a{}'] })" "export class Button implements DS-BUTTON@1 {}" > "$LOC"
run
assert_eq "UI-ANG-54 palette-styles: a component with no declaration in a comment is not a palette component" "angular-structure: OK" "$OUT"

# UI-ANG-43 UI-ANG-58: one place and rule is one line; the problems of palette-styles at one place are joined with ` | `
new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '<style>a{}</style>', styles: ['a{}'] })" "export class Row {}" > src/features/orders/blocks/row/row.ts
expect_one "UI-ANG-43 feature-styles: a styles property and a <style> element on one line are one finding" "src/features/orders/blocks/row/row.ts:2" feature-styles "styles in the component metadata"
pal_case "styleUrl: '$BTN', encapsulation: ViewEncapsulation.Emulated, styles: ['a{}'], template: '<style></style>'"
expect_one "UI-ANG-58 palette-styles: several problems on one line are one finding, in the order of the facts" "$LOC:6" palette-styles "inline styles in the component metadata | <style> element in a template | encapsulation is not ViewEncapsulation.None"
pal_case_raw "styleUrl: '$BTN', styles: ['a{}'], template: '<style></style>'"
printf '%s\n' "/**" " * A button." " * implements DS-BUTTON@1" " */" "@Component({ selector: 'ds-button', template: '<style></style>', styleUrl: '$BTN', styles: ['a{}'] })" "export class Button {}" > "$LOC"
expect_one "UI-ANG-58 palette-styles: inline styles and a missing encapsulation at one line are one merged line" "$LOC:5" palette-styles "inline styles in the component metadata | <style> element in a template | encapsulation is not ViewEncapsulation.None"
pal_case "styleUrl: '$BTN'"
pal_button "implements DS-BUTTON@1 and implements DS-GAP@1 and implements DS-NOPE@1" "styleUrl: '$BTN', encapsulation: ViewEncapsulation.None"
rm -r "$BTN_DIR/design" "$GAP_DIR/design"
expect_one "UI-ANG-58 palette-styles: two problems at a path with no line are one finding" "$LOC" palette-styles "no entity with id DS-BUTTON | no entity with id DS-GAP | no entity with id DS-NOPE"
pal_case "styleUrl: STYLE, styles: ['a{}'], encapsulation: ENC"
expect_one "UI-ANG-58 palette-styles: the order is that of UI-ANG-54, 55, 56, 59, not that of the lines" "$LOC:6" palette-styles "inline styles in the component metadata | styleUrl is not a string literal | encapsulation is not ViewEncapsulation.<name>"
pal_case "styleUrls: [], styles: ['a{}']"
expect_one "UI-ANG-58 palette-styles: a set difference comes first at its line" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_BTN | inline styles in the component metadata"
pal_case "styleUrl: '$BTN',
  styles: ['a{}']"
expect_one "UI-ANG-58 palette-styles: problems at two lines stay two lines" "$LOC:7" palette-styles "inline styles in the component metadata"

# UI-ANG-60: a styleUrl is compared as a normalized repo-root-relative path, the resolved styles are one already
pal_case "styleUrl: './../../../../../$BTN_DIR/./design/button.css'"
run
assert_eq "UI-ANG-60 palette-styles: a styleUrl with ./ and .. segments is normalized to the same file" "angular-structure: OK" "$OUT"
pal_case "styleUrl: '$BTN_DIR/design/button.css'"
expect_one "UI-ANG-60 palette-styles: a repo-relative path is resolved from the component folder, so it is another file" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_BTN; extra $BTN_DIR/$BTN_DIR/design/button.css"

# UI-ANG-59: metadata that cannot be read statically
pal_case "...base, styleUrl: '$BTN'"
expect_one "UI-ANG-59 palette-styles: a spread in the metadata" "$LOC:6" palette-styles "metadata has a spread, not statically readable"
pal_case "styleUrl: '$BTN', encapsulation: VE.None"
expect_one "UI-ANG-59 palette-styles: an aliased encapsulation" "$LOC:6" palette-styles "encapsulation is not ViewEncapsulation.<name>"
pal_case "styleUrl: '$BTN', encapsulation"
expect_one "UI-ANG-59 palette-styles: a shorthand encapsulation" "$LOC:6" palette-styles "encapsulation is not ViewEncapsulation.<name>"
pal_case "styleUrl: '$BTN', templateUrl: TEMPLATE"
expect_one "UI-ANG-59 palette-styles: a templateUrl that is no literal" "$LOC:6" palette-styles "templateUrl is not a string literal"
pal_case "styleUrl: '$BTN', note: '...' + 'x'"
run
assert_eq "UI-ANG-59 palette-styles: dots in a string are no spread" "angular-structure: OK" "$OUT"

# UI-ANG-56: a backslash in a literal has its own message
pal_case "styleUrl: '..\\\\button.css'"
expect_one "UI-ANG-56 palette-styles: a backslash in a styleUrl literal" "$LOC:6" palette-styles "styleUrl uses \\ and must use /: ..\\\\button.css"
pal_case "styleUrls: ['$BTN', '.\\\\gap.css']"
expect_one "UI-ANG-56 palette-styles: a backslash in an entry of styleUrls" "$LOC:6" palette-styles "styleUrl uses \\ and must use /: .\\\\gap.css"

# UI-ANG-60: a styleUrl leaving the repository is not read and shows as an extra file
pal_case "styleUrls: ['$BTN', '../../../../../../outside.css']"
expect_one "UI-ANG-60 palette-styles: a styleUrl outside the repository root is one extra file" "$LOC:6" palette-styles "linked styles differ from the spec: extra ../outside.css"
pal_case "styleUrl: '../../../../../../outside.css'"
expect_one "UI-ANG-60 palette-styles: a styleUrl outside the root in place of the stylesheet is missing and extra" "$LOC:6" palette-styles "linked styles differ from the spec: missing $EXP_BTN; extra ../outside.css"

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
rm src/ui/base/inputs/button/button.spec.ts src/features/orders/blocks/row/row.spec.ts
printf '%s\n' "export {};" "// eslint-disable-line boundaries/dependencies" > src/core/bad.ts
printf '%s\n' "@Component({ selector: 'app-row', template: ''," "  styleUrl: './row.css' })" "export class Row {}" > src/features/orders/blocks/row/row.ts
run
assert_eq "UI-ANG-43 several findings exit 1" "1" "$RC"
assert_eq "UI-ANG-43 findings are sorted by path, then line, then rule, and counted" "src/core/bad.ts:2: [angular-structure/disable-ban] inline disable names boundaries/dependencies
src/features/orders/blocks/row/row.ts: [angular-structure/unit-test] no row.spec.ts beside it" "$(printf '%s\n' "$OUT" | sed -n '1,2p')"
assert_eq "UI-ANG-43 the sort puts a line after the same path without one" "src/features/orders/blocks/row/row.ts:1: [angular-structure/description] public component has no description comment
src/features/orders/blocks/row/row.ts:2: [angular-structure/feature-styles] styles in the component metadata" "$(printf '%s\n' "$OUT" | sed -n '3,4p')"
assert_eq "UI-ANG-43 the fifth finding is the palette unit, the last line the count" "src/ui/base/inputs/button/button.ts: [angular-structure/unit-test] no button.spec.ts beside it
angular-structure: 5 findings" "$(printf '%s\n' "$OUT" | sed -n '5,6p')"

# a folder that holds only design waits for its code (UI-ANG-82)
LABEL=src/ui/base/display/label
DEMO=src/features/demo
design_only() {
  new_case
  put $LABEL/design/label.json <<'EOF'
{}
EOF
  put $DEMO/screens/start/design/a/start.json <<'EOF'
{}
EOF
}
BOTH="waiting for code: 2 ($DEMO, $LABEL)"
DEMO_FINDINGS="$DEMO: [angular-structure/feature-index] no index.ts
$LABEL: [angular-structure/palette] $PALETTE_MSG
angular-structure: 2 findings"

design_only
run
assert_eq "UI-ANG-82 only design/ exits 0" "0" "$RC"
assert_eq "UI-ANG-82 only design/ in a palette folder and in a feature" "$BOTH
angular-structure: OK" "$OUT"

for other in helper.ts label.spec.ts label.stories.ts label.d.ts README.md .gitkeep node_modules/pkg/a.js sub/a.ts; do
  design_only
  : | put "$LABEL/$other"
  : | put "$DEMO/$other"
  run
  assert_eq "UI-ANG-82 design/ and $other exits 1" "1" "$RC"
  assert_eq "UI-ANG-82 design/ and $other" "$DEMO_FINDINGS" "$OUT"
done

for sub in . design; do
  new_case
  mkdir -p "$LABEL/$sub" "$DEMO/$sub"
  run
  assert_eq "UI-ANG-82 an empty folder ($sub) exits 1" "1" "$RC"
  assert_eq "UI-ANG-82 an empty folder ($sub)" "$DEMO_FINDINGS" "$OUT"
done

design_only
rm src/features/orders/index.ts
run
assert_eq "UI-ANG-82 a waiting folder next to a finding exits 1" "1" "$RC"
assert_eq "UI-ANG-82 a waiting folder next to a finding" "src/features/orders: [angular-structure/feature-index] no index.ts
$BOTH
angular-structure: 1 findings" "$OUT"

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
echo "OK: the structure checker of stack/angular stays silent on a clean tree, reports each of its twelve rules as one exact line, orders and counts findings, and refuses a bad argument with exit 2 (cases A-C)"
