#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the structure checker of `stack/angular` (agent-core Task #1009; facts UI-ANG-42 to UI-ANG-51; the
# edited facts UI-ANG-9, UI-ANG-26, UI-ANG-33, UI-ANG-36; the screen stylesheet of a page and the template rule of Task #1142,
# facts UI-ANG-25, UI-ANG-61 to UI-ANG-64).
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

# feature-styles: a page may link one screen stylesheet (UI-ANG-25, UI-ANG-47, UI-ANG-63). From a page folder
# `src/features/orders/pages/list/` the repository root is five folders up.
SCREEN="../../../../../design/style/screens/home.css"
page_with() { # page_with <metadata properties>: the list page with one more `@Component` property block
  printf '%s\n' "/** The order list page. */" "@Component({ selector: 'app-list', templateUrl: './list.html'," "  $1 })" "export class List {}" > src/features/orders/pages/list/list.ts
}

new_case
page_with "styleUrl: '$SCREEN'"
run
assert_eq "UI-ANG-63 a page that links one stylesheet under screenStyles gives no finding (styleUrl)" "angular-structure: OK" "$OUT"

new_case
page_with "styleUrls: ['$SCREEN']"
run
assert_eq "UI-ANG-63 a page that links one stylesheet under screenStyles gives no finding (styleUrls)" "angular-structure: OK" "$OUT"

new_case
page_with "styleUrl: '../../../../../design/style/screens/deep/home.css'"
run
assert_eq "UI-ANG-63 a stylesheet below the screens directory counts" "angular-structure: OK" "$OUT"

new_case
page_with "styleUrl: './list.css'"
expect_one "UI-ANG-63 a page that links a stylesheet beside it is a finding" "src/features/orders/pages/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
page_with "styleUrl: '../../../../../design/style/other/home.css'"
expect_one "UI-ANG-63 a page that links a stylesheet outside screenStyles is a finding" "src/features/orders/pages/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
page_with "styleUrl: '../../../../../design/style/screens-extra/home.css'"
expect_one "UI-ANG-63 a directory that only starts with the screens directory name is not under it" "src/features/orders/pages/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
page_with "styleUrls: ['$SCREEN', '../../../../../design/style/screens/two.css']"
expect_one "UI-ANG-63 a page that links two stylesheets is a finding" "src/features/orders/pages/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "/** The order list page. */" "@Component({ selector: 'app-list', templateUrl: './list.html'," "  styleUrl: '$SCREEN'," "  styleUrls: ['$SCREEN'] })" "export class List {}" > src/features/orders/pages/list/list.ts
run
assert_eq "UI-ANG-63 styleUrl and styleUrls together link two stylesheets: a finding on each property" "src/features/orders/pages/list/list.ts:3: [angular-structure/feature-styles] styles in the component metadata
src/features/orders/pages/list/list.ts:4: [angular-structure/feature-styles] styles in the component metadata
angular-structure: 2 findings" "$OUT"

new_case
page_with "styleUrl: '$SCREEN', styles: ['a{}']"
expect_one "UI-ANG-63 a page with inline styles is a finding, its screen stylesheet is not" "src/features/orders/pages/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "<div></div>" "<style>div { color: red }</style>" > src/features/orders/pages/list/list.html
page_with "styleUrl: '$SCREEN'"
expect_one "UI-ANG-63 a page with a <style> element is a finding, its screen stylesheet is not" "src/features/orders/pages/list/list.html:2" feature-styles "<style> element in a template"

new_case
page_with "styleUrl: someConstant"
expect_one "UI-ANG-63 a styleUrl that is no string literal is not the exception" "src/features/orders/pages/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
mkdir -p .claude
printf '%s\n' '{"screenStyles": "app/screens"}' > .claude/ui-linkage.json
page_with "styleUrl: '../../../../../app/screens/home.css'"
run
assert_eq "UI-ANG-63 the screenStyles key of the linkage config moves the directory" "angular-structure: OK" "$OUT"
page_with "styleUrl: '$SCREEN'"
expect_one "UI-ANG-63 the default directory is no longer the screens directory once the key moves it" "src/features/orders/pages/list/list.ts:3" feature-styles "styles in the component metadata"

new_case
mkdir -p .claude
printf '%s\n' '{"screenStyles": 5}' > .claude/ui-linkage.json
RC=0
OUT="$(node "$CHECKER" src 2> "$WORK_DIR/stderr")" || RC=$?
assert_eq "UI-ANG-63 UI-ANG-68 a screenStyles key that is not a string is a config error: exit 2" "2" "$RC"
assert_eq "UI-ANG-63 a config error prints nothing on stdout" "" "$OUT"
case "$(cat "$WORK_DIR/stderr")" in *'key "screenStyles" must be a non-empty string'*) ;; *) fail "UI-ANG-63 the message names the key" "$(cat "$WORK_DIR/stderr")" ;; esac

new_case
mkdir -p .claude
printf '%s\n' '{"screenStyles": "../outside"}' > .claude/ui-linkage.json
RC=0
OUT="$(node "$CHECKER" src 2> "$WORK_DIR/stderr")" || RC=$?
assert_eq "UI-ANG-68 a screenStyles value that leaves the repository is a config error: exit 2" "2" "$RC"
assert_eq "UI-ANG-68 that config error prints nothing on stdout" "" "$OUT"
case "$(cat "$WORK_DIR/stderr")" in *'key "screenStyles" must be a directory below the repository root'*) ;; *) fail "UI-ANG-68 the message names the key" "$(cat "$WORK_DIR/stderr")" ;; esac

# screen-template (UI-ANG-61, UI-ANG-62): the template of every feature component.
LIST_HTML=src/features/orders/pages/list/list.html
ROW_TS=src/features/orders/components/row/row.ts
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
printf '%s\n' "/** The order list page. */" "@Component({ selector: 'app-list', template: \`" "  <main><ds-gap /><app-row /></main>" "  @if (x) { <div></div> }" "\` })" "export class List {}" > src/features/orders/pages/list/list.ts
run
assert_eq "UI-ANG-61 an inline template is read too, and a clean one gives no finding" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "<div></div>" "<p>Hello</p>" > $LIST_HTML
expect_one "UI-ANG-62 a <p> with its text is one finding with the file and the line" "src/features/orders/pages/list/list.html:2" screen-template "$(TAG_MSG p) | text \"Hello\" in a feature template"

for tag in h1 h2 h6 span button input img svg a label form table video; do
  new_case
  printf '%s\n' "<div></div>" "<$tag></$tag>" > $LIST_HTML
  expect_one "UI-ANG-62 a <$tag> is a finding" "src/features/orders/pages/list/list.html:2" screen-template "$(TAG_MSG "$tag")"
done

new_case
printf '%s\n' "<div></div>" "<h1></h1>" > $LIST_HTML
expect_one "UI-ANG-62 an empty <h1> is a finding" "src/features/orders/pages/list/list.html:2" screen-template "$(TAG_MSG h1)"

new_case
printf '%s\n' "<div>" "  Hello world" "</div>" > $LIST_HTML
expect_one "UI-ANG-62 a bare text node is a finding on its own line" "src/features/orders/pages/list/list.html:2" screen-template 'text "Hello world" in a feature template'

new_case
printf '%s\n' "<main>" "  <div></div> Hello" "</main>" > $LIST_HTML
expect_one "UI-ANG-62 a text node after a tag is a finding" "src/features/orders/pages/list/list.html:2" screen-template 'text "Hello" in a feature template'

new_case
printf '%s\n' "<div>" "  {{ title }}" "</div>" > $LIST_HTML
expect_one "UI-ANG-62 an interpolation in a text position is a finding" "src/features/orders/pages/list/list.html:2" screen-template 'interpolation {{ title }} in a text position'

new_case
printf '%s\n' "<div>" "  Hello {{ title }}" "</div>" > $LIST_HTML
expect_one "UI-ANG-62 UI-ANG-67 a text node and an interpolation on one line are one finding naming both" "src/features/orders/pages/list/list.html:2" screen-template 'text "Hello" in a feature template | interpolation {{ title }} in a text position'

new_case
printf '%s\n' "@if (x) {" "  Loading" "}" > $LIST_HTML
expect_one "UI-ANG-62 a text node inside a block is a finding" "src/features/orders/pages/list/list.html:2" screen-template 'text "Loading" in a feature template'

new_case
printf '%s\n' "@if (x) {" "  <div></div>" "} @else {" "  Empty" "}" > $LIST_HTML
expect_one "UI-ANG-62 a text node in an @else block is a finding" "src/features/orders/pages/list/list.html:4" screen-template 'text "Empty" in a feature template'

new_case
printf '%s\n' "<div></div>" "<div title=\"x\"></div>" > $LIST_HTML
expect_one "UI-ANG-62 a title on a container is a finding" "src/features/orders/pages/list/list.html:2" screen-template 'attribute title on <div> holds visible text'

for attr in placeholder alt aria-label label '[title]' '[attr.aria-label]'; do
  new_case
  printf '%s\n' "<div></div>" "<section $attr=\"x\"></section>" > $LIST_HTML
  expect_one "UI-ANG-62 UI-ANG-67 $attr on a container is a finding" "src/features/orders/pages/list/list.html:2" screen-template "attribute $attr on <section> holds visible text"
done

new_case
printf '%s\n' "<div></div>" "<ds-gap title=\"x\" placeholder=\"y\" label=\"z\" alt=\"w\" aria-label=\"v\" />" > $LIST_HTML
run
assert_eq "UI-ANG-62 the visible-text attributes on a component are its inputs and allowed" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "<div></div>" "<app-unknown></app-unknown>" > $LIST_HTML
expect_one "UI-ANG-61 a component that is no palette or feature component is a finding" "src/features/orders/pages/list/list.html:2" screen-template "$(TAG_MSG app-unknown)"

new_case
printf '%s\n' "<div></div>" "<DS-GAP></DS-GAP>" > $LIST_HTML
expect_one "UI-ANG-61 UI-ANG-66 a selector is case-sensitive" "src/features/orders/pages/list/list.html:2" screen-template "$(TAG_MSG DS-GAP)"

new_case
printf '%s\n' "/** A button. */" "@Component({ selector: 'button[ds-button]', template: '' })" "export class Button {}" > src/ui/inputs/button/button.ts
printf '%s\n' "<div></div>" "<button ds-button></button>" > $LIST_HTML
expect_one "UI-ANG-61 UI-ANG-66 a component with an attribute selector does not make its host tag allowed" "src/features/orders/pages/list/list.html:2" screen-template "$(TAG_MSG button)"

new_case
printf '%s\n' "/** A button. */" "@Component({ selector: 'ds-button, ds-legacy-button', template: '' })" "export class Button {}" > src/ui/inputs/button/button.ts
printf '%s\n' "<ds-button></ds-button><ds-legacy-button></ds-legacy-button>" > $LIST_HTML
run
assert_eq "UI-ANG-61 UI-ANG-66 every selector of a list counts as a tag" "angular-structure: OK" "$OUT"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: ''," "  styleUrl: '$SCREEN' })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-63 a feature component that is not a page linking a screen stylesheet is a finding" "src/features/orders/components/row/row.ts:3" feature-styles "styles in the component metadata"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '<div></div><p>Hello</p>' })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-62 a <p> in the inline template of a feature component (components/) is a finding" "src/features/orders/components/row/row.ts:2" screen-template "$(TAG_MSG p) | text \"Hello\" in a feature template"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', templateUrl: './row.html' })" "export class Row {}" > $ROW_TS
printf '%s\n' "<div></div>" "<p>x</p>" > src/features/orders/components/row/row.html
expect_one "UI-ANG-62 a <p> in the template file of a feature component (components/) is a finding" "src/features/orders/components/row/row.html:2" screen-template "$(TAG_MSG p) | text \"x\" in a feature template"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: \`" "  <div></div>" "  <h1>" "  </h1>" "\` })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-62 the line of a finding in an inline template is the line in the file" "src/features/orders/components/row/row.ts:4" screen-template "$(TAG_MSG h1)"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '<div></div>\\n<p></p>' })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-62 an escape in an inline template is no text" "src/features/orders/components/row/row.ts:2" screen-template "$(TAG_MSG p)"

new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', templateUrl: TEMPLATE_URL })" "export class Row {}" > $ROW_TS
expect_one "UI-ANG-67 a templateUrl that is no string literal cannot be read: a finding" "src/features/orders/components/row/row.ts:2" screen-template "templateUrl is not a string literal, so it cannot be read"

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
expect_one "UI-ANG-61 UI-ANG-67 an inline template that is no string literal cannot be read: a finding" "src/features/orders/components/row/row.ts:2" screen-template "template is not a string literal, so it cannot be read"

new_case
mkdir -p src/ui/layout/card
printf '%s\n' "/** A card. */" "@Component({ selector: 'ds-card', template: '<p>Hello</p>' })" "export class Card {}" > src/ui/layout/card/card.ts
printf '%s\n' "export {};" > src/ui/layout/card/card.spec.ts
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
assert_eq "UI-ANG-43 screen-template findings are sorted by line, one line each, and counted" "src/features/orders/pages/list/list.html:2: [angular-structure/screen-template] $(TAG_MSG p) | text \"Hello\" in a feature template
src/features/orders/pages/list/list.html:3: [angular-structure/screen-template] $(TAG_MSG h1)
src/features/orders/pages/list/list.html:4: [angular-structure/screen-template] attribute title on <div> holds visible text
angular-structure: 3 findings" "$OUT"

new_case
printf '%s\n' "<div></div>" "<style>div { color: red }</style>" > $LIST_HTML
expect_one "UI-ANG-47 UI-ANG-67 a <style> element is the finding of feature-styles alone, screen-template does not report it twice" "src/features/orders/pages/list/list.html:2" feature-styles "<style> element in a template"

new_case
printf '%s\n' "<div></div>" "<script>var a = 'x'; <p>Hello</p></script>" > $LIST_HTML
expect_one "UI-ANG-62 the content of a <script> element is not read as text" "src/features/orders/pages/list/list.html:2" screen-template "$(TAG_MSG script)"


# palette-styles (UI-ANG-54 to UI-ANG-56): a palette component declares an element in a comment, and the specs and the
# stylesheets live at the repository root, which is the current directory of the run.
BTN="../../../../design/styles/button.css"
GAP="../../../../design/styles/gap.css"
# pal_button <declaration text> <metadata>: the button component, the declaration on line 3, the metadata on line 6
pal_button() {
  printf '%s\n' "/**" " * A button." " * $1" " */" "@Component({ selector: 'ds-button', template: ''," "  $2 })" "export class Button {}" > src/ui/inputs/button/button.ts
}
# pal_case <metadata of the button component>: a fresh copy with two elements, their specs and their stylesheets.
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
  mkdir -p design/palette design/styles
  printf '%s\n' '{ "id": "DS-BUTTON", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
  printf '%s\n' '{ "id": "DS-GAP", "styles": ["design/styles/gap.css"] }' > design/palette/DS-GAP.json
  : > design/styles/button.css
  : > design/styles/gap.css
  pal_button "implements DS-BUTTON@1" "$1"
}

pal_case "styleUrl: '$BTN'"
run
assert_eq "UI-ANG-54 palette-styles: a component linking exactly its element's stylesheet through styleUrl passes" "angular-structure: OK" "$OUT"
pal_case "styleUrls: ['$BTN']"
run
assert_eq "UI-ANG-54 palette-styles: the same stylesheet through styleUrls passes" "angular-structure: OK" "$OUT"
pal_case "styleUrl: '$BTN', encapsulation: ViewEncapsulation.None"
run
assert_eq "UI-ANG-55 palette-styles: an explicit ViewEncapsulation.None with the spec's stylesheet is not reported" "angular-structure: OK" "$OUT"

pal_case "styleUrls: []"
expect_one "UI-ANG-54 palette-styles: a missing stylesheet, at the styleUrls property" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/button.css"
pal_case "selector: 'x'"
expect_one "UI-ANG-54 palette-styles: no styleUrl at all, at the @Component line" "src/ui/inputs/button/button.ts:5" palette-styles "linked styles differ from the spec: missing design/styles/button.css"
pal_case "styleUrl: '$BTN', styleUrls: ['./extra.css']"
expect_one "UI-ANG-54 palette-styles: an extra stylesheet, resolved repo-relative from the component folder" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: extra src/ui/inputs/button/extra.css"
pal_case "styleUrl: './button.scss'"
expect_one "UI-ANG-54 palette-styles: another stylesheet is both missing and extra, each list named" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/button.css; extra src/ui/inputs/button/button.scss"
pal_case "styleUrls: ['./z.css', './a.css']"
expect_one "UI-ANG-54 palette-styles: the extra files are sorted" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/button.css; extra src/ui/inputs/button/a.css, src/ui/inputs/button/z.css"

pal_case "styleUrl: '$BTN', styles: ['a { color: red }']"
expect_one "UI-ANG-55 palette-styles: an inline styles property" "src/ui/inputs/button/button.ts:6" palette-styles "inline styles in the component metadata"
pal_case "styleUrl: '$BTN', template: '<style>a{}</style>'"
expect_one "UI-ANG-55 palette-styles: a <style> element in an inline template" "src/ui/inputs/button/button.ts:6" palette-styles "<style> element in a template"
pal_case "styleUrl: '$BTN', templateUrl: './button.html'"
printf '%s\n' "<!-- <style> in a comment is none -->" "<style>a{}</style>" > src/ui/inputs/button/button.html
expect_one "UI-ANG-55 palette-styles: a <style> element in the template file, outside a comment" "src/ui/inputs/button/button.html:2" palette-styles "<style> element in a template"
pal_case_raw "styleUrl: '$BTN'"
expect_one "UI-ANG-55 palette-styles: no encapsulation, at the @Component line" "src/ui/inputs/button/button.ts:5" palette-styles "encapsulation is not ViewEncapsulation.None"
pal_case "styleUrl: '$BTN', encapsulation: ViewEncapsulation.Emulated"
expect_one "UI-ANG-55 palette-styles: encapsulation Emulated, at the encapsulation line" "src/ui/inputs/button/button.ts:6" palette-styles "encapsulation is not ViewEncapsulation.None"
pal_case "styleUrl: '$BTN', encapsulation: ViewEncapsulation.ShadowDom"
expect_one "UI-ANG-55 palette-styles: encapsulation ShadowDom, at the encapsulation line" "src/ui/inputs/button/button.ts:6" palette-styles "encapsulation is not ViewEncapsulation.None"

# a component declaring several elements links the union of their stylesheets
pal_case "styleUrls: ['$BTN', '$GAP']"
pal_button "implements DS-BUTTON@1 and implements DS-GAP@2" "styleUrls: ['$BTN', '$GAP'], encapsulation: ViewEncapsulation.None"
run
assert_eq "UI-ANG-54 palette-styles: two declared elements, the union linked, passes" "angular-structure: OK" "$OUT"
pal_button "implements DS-BUTTON@1 and implements DS-GAP@2" "styleUrls: ['$BTN'], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-54 palette-styles: two declared elements, one stylesheet of the union missing" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/gap.css"

# error paths: a finding with the component file, and no comparison
pal_case "styleUrls: []"
rm design/palette/DS-BUTTON.json
expect_one "UI-ANG-56 palette-styles: an unreadable spec, the comparison not made" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"
pal_case "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-56 palette-styles: a spec that is no JSON" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"
pal_case "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ["design/styles/button.css", "design/styles/gone.css"] }' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-56 palette-styles: a pointer to a missing file, the comparison not made" "src/ui/inputs/button/button.ts" palette-styles "styles pointer names no file: design/styles/gone.css"
pal_case "styleUrl: STYLE"
expect_one "UI-ANG-56 palette-styles: a styleUrl that is an identifier" "src/ui/inputs/button/button.ts:6" palette-styles "styleUrl is not a string literal"
pal_case "styleUrl: '$BTN' + '?v=1'"
expect_one "UI-ANG-56 palette-styles: a styleUrl that is a concatenation" "src/ui/inputs/button/button.ts:6" palette-styles "styleUrl is not a string literal"
pal_case "styleUrls: ['$BTN', STYLE]"
expect_one "UI-ANG-56 palette-styles: an entry of styleUrls that is no literal" "src/ui/inputs/button/button.ts:6" palette-styles "styleUrl is not a string literal"
pal_case "styleUrls: STYLES"
expect_one "UI-ANG-56 palette-styles: styleUrls that is no array" "src/ui/inputs/button/button.ts:6" palette-styles "styleUrl is not a string literal"
pal_case "styleUrl: '$BTN'"
rm design/palette/DS-GAP.json
pal_button "implements DS-BUTTON@1 and implements DS-GAP@2" "styleUrl: '$BTN', encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-56 palette-styles: the unreadable spec of one of two elements is named" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-GAP cannot be read: design/palette/DS-GAP.json"

# UI-ANG-69 UI-ANG-54: the expected set is the union of the resolved styles of the extends chain, the base first
CHILD="../../../../design/styles/child.css"
LEAF="../../../../design/styles/leaf.css"
# pal_child <metadata>: the component declares DS-CHILD only; DS-CHILD (child.css) extends DS-BUTTON (button.css)
pal_child() {
  pal_case "$1"
  mkdir -p design/styles
  : > design/styles/child.css
  printf '%s\n' '{ "id": "DS-CHILD", "extends": "DS-BUTTON@1", "styles": ["design/styles/child.css"] }' > design/palette/DS-CHILD.json
  pal_button "implements DS-CHILD@1" "$1, encapsulation: ViewEncapsulation.None"
}
pal_child "styleUrls: ['$BTN', '$CHILD']"
run
assert_eq "UI-ANG-69 palette-styles: a derived element declared alone, its own and its base's stylesheets linked, passes" "angular-structure: OK" "$OUT"
pal_child "styleUrls: ['$BTN', '$CHILD', 'extra.css']"
expect_one "UI-ANG-69 palette-styles: a stylesheet outside the resolved set is extra" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: extra src/ui/inputs/button/extra.css"
pal_child "styleUrls: ['$CHILD']"
expect_one "UI-ANG-69 palette-styles: the stylesheet of the base is missing" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/button.css"
pal_child "styleUrls: ['$BTN']"
expect_one "UI-ANG-69 palette-styles: the own stylesheet of the derived element is missing" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/child.css"
pal_child "styleUrls: ['$BTN', '$CHILD']"
pal_button "implements DS-CHILD@1 and implements DS-BUTTON@1" "styleUrls: ['$BTN', '$CHILD'], encapsulation: ViewEncapsulation.None"
run
assert_eq "UI-ANG-69 palette-styles: declaring both the derived element and its base is a union and passes" "angular-structure: OK" "$OUT"
# the pinned base version is not compared here
printf '%s\n' '{ "id": "DS-CHILD", "extends": "DS-BUTTON@99", "styles": ["design/styles/child.css"] }' > design/palette/DS-CHILD.json
run
assert_eq "UI-ANG-69 palette-styles: the pinned base version of extends is not compared" "angular-structure: OK" "$OUT"

# a three-level chain: DS-LEAF extends DS-CHILD extends DS-BUTTON
pal_child "styleUrls: ['$BTN', '$CHILD', '$LEAF']"
: > design/styles/leaf.css
printf '%s\n' '{ "id": "DS-LEAF", "extends": "DS-CHILD@1", "styles": ["design/styles/leaf.css"] }' > design/palette/DS-LEAF.json
pal_button "implements DS-LEAF@1" "styleUrls: ['$BTN', '$CHILD', '$LEAF'], encapsulation: ViewEncapsulation.None"
run
assert_eq "UI-ANG-69 palette-styles: a three-level chain resolves all three stylesheets" "angular-structure: OK" "$OUT"
pal_button "implements DS-LEAF@1" "styleUrls: ['$BTN', '$LEAF'], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-69 palette-styles: the middle level of a three-level chain is missing" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/child.css"

# UI-ANG-70: a broken chain is a finding with the component file and no set comparison (styleUrls: [] would differ)
pal_child "styleUrls: []"
rm design/palette/DS-BUTTON.json
expect_one "UI-ANG-70 palette-styles: a base spec absent from the palette, named, the comparison not made" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-70 palette-styles: a base spec that is no JSON" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON" }' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-70 palette-styles: a base spec without a styles array" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-CHILD", "extends": "DS-BUTTON", "styles": ["design/styles/child.css"] }' > design/palette/DS-CHILD.json
expect_one "UI-ANG-70 palette-styles: an extends without @version makes the spec of its element unreadable" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-CHILD cannot be read: design/palette/DS-CHILD.json"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-CHILD", "extends": 5, "styles": ["design/styles/child.css"] }' > design/palette/DS-CHILD.json
expect_one "UI-ANG-70 palette-styles: an extends that is no string makes the spec of its element unreadable" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-CHILD cannot be read: design/palette/DS-CHILD.json"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "extends": "ds-gap@1", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-70 palette-styles: a malformed extends in a base names that base" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "extends": "DS-CHILD@1", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-71 palette-styles: a two-element cycle, the path in walk order from the declared element" "src/ui/inputs/button/button.ts" palette-styles "extends chain of DS-CHILD forms a cycle: DS-CHILD -> DS-BUTTON -> DS-CHILD"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "extends": "DS-BUTTON@1", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-71 palette-styles: a chain that ends in a self-extending base is a cycle" "src/ui/inputs/button/button.ts" palette-styles "extends chain of DS-CHILD forms a cycle: DS-CHILD -> DS-BUTTON -> DS-BUTTON"

# UI-ANG-56: a pointer of a base spec naming no file; UI-ANG-58: the order is 56, then 70
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ["design/styles/gone.css"] }' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-56 palette-styles: a styles pointer of a base spec names no file, the comparison not made" "src/ui/inputs/button/button.ts" palette-styles "styles pointer names no file: design/styles/gone.css"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-CHILD", "extends": "DS-NOPE@1", "styles": ["design/styles/gone.css"] }' > design/palette/DS-CHILD.json
expect_one "UI-ANG-58 palette-styles: a pointer problem of UI-ANG-56 comes before a base problem of UI-ANG-70, not in the order of discovery" "src/ui/inputs/button/button.ts" palette-styles "styles pointer names no file: design/styles/gone.css | spec of DS-NOPE cannot be read: design/palette/DS-NOPE.json"
# UI-ANG-70 UI-ANG-71 UI-ANG-58: each declared element walks its own chain; the order is 56, 70 (unreadable, then malformed), 71
LOC="src/ui/inputs/button/button.ts"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "extends": "DS-BUTTON@1", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
printf '%s\n' '{ "id": "DS-GAP", "extends": "DS-BUTTON@1", "styles": ["design/styles/gap.css"] }' > design/palette/DS-GAP.json
pal_button "implements DS-CHILD@1 and implements DS-GAP@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-71 palette-styles: two declared elements reaching one cyclic base get one finding each" "$LOC" palette-styles "extends chain of DS-CHILD forms a cycle: DS-CHILD -> DS-BUTTON -> DS-BUTTON | extends chain of DS-GAP forms a cycle: DS-GAP -> DS-BUTTON -> DS-BUTTON"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "extends": "DS-CHILD@1", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
pal_button "implements DS-BUTTON@1 and implements DS-CHILD@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-71 palette-styles: a cycle declared from both of its elements gets a finding for each lead" "$LOC" palette-styles "extends chain of DS-BUTTON forms a cycle: DS-BUTTON -> DS-CHILD -> DS-BUTTON | extends chain of DS-CHILD forms a cycle: DS-CHILD -> DS-BUTTON -> DS-CHILD"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "extends": "DS-CHILD@1", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
printf '%s\n' '{ "id": "DS-GAP", "extends": "DS-NOPE@1", "styles": ["design/styles/gap.css"] }' > design/palette/DS-GAP.json
pal_button "implements DS-CHILD@1 and implements DS-GAP@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-58 palette-styles: an unreadable base of UI-ANG-70 comes before a cycle of UI-ANG-71, not in the order of discovery" "$LOC" palette-styles "spec of DS-NOPE cannot be read: design/palette/DS-NOPE.json | extends chain of DS-CHILD forms a cycle: DS-CHILD -> DS-BUTTON -> DS-CHILD"
pal_child "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "extends": "bad", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
printf '%s\n' '{ "id": "DS-GAP", "extends": "DS-NOPE@1", "styles": ["design/styles/gap.css"] }' > design/palette/DS-GAP.json
pal_button "implements DS-CHILD@1 and implements DS-GAP@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-70 palette-styles: an absent base comes before a base with a malformed extends, as in the list of the fact" "$LOC" palette-styles "spec of DS-NOPE cannot be read: design/palette/DS-NOPE.json | spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"
pal_case "styleUrls: []"
printf '%s\n' '{ "id": "DS-BUTTON", "extends": "bad", "styles": ["design/styles/button.css"] }' > design/palette/DS-BUTTON.json
printf '%s\n' '{ "id": "DS-GAP", "styles": ["design/styles/gone.css"] }' > design/palette/DS-GAP.json
pal_button "implements DS-BUTTON@1 and implements DS-GAP@1" "styleUrls: [], encapsulation: ViewEncapsulation.None"
expect_one "UI-ANG-58 palette-styles: a malformed extends of a declared element is UI-ANG-70, after the pointer problem of UI-ANG-56" "$LOC" palette-styles "styles pointer names no file: design/styles/gone.css | spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"

# the spec directory is the palette key of the linkage config
pal_case "styleUrl: '$BTN'"
mv design/palette design/ds
mkdir -p .claude
printf '%s\n' '{ "palette": "design/ds" }' > .claude/ui-linkage.json
run
assert_eq "UI-ANG-54 palette-styles: the specs are read from the palette directory of .claude/ui-linkage.json" "angular-structure: OK" "$OUT"
rm .claude/ui-linkage.json
expect_one "UI-ANG-56 palette-styles: without the config the default palette directory is read" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-BUTTON cannot be read: design/palette/DS-BUTTON.json"

# a declaration in code, not in a comment, declares nothing: the component is no palette component
pal_case "styles: ['a{}']"
printf '%s\n' "/** A button. */" "@Component({ selector: 'ds-button', template: '', styles: ['a{}'] })" "export class Button implements DS-BUTTON@1 {}" > src/ui/inputs/button/button.ts
run
assert_eq "UI-ANG-54 palette-styles: a component with no declaration in a comment is not a palette component" "angular-structure: OK" "$OUT"

# UI-ANG-43 UI-ANG-58: one place and rule is one line; the problems of palette-styles at one place are joined with ` | `
new_case
printf '%s\n' "/** An order row. */" "@Component({ selector: 'app-row', template: '<style>a{}</style>', styles: ['a{}'] })" "export class Row {}" > src/features/orders/components/row/row.ts
expect_one "UI-ANG-43 feature-styles: a styles property and a <style> element on one line are one finding" "src/features/orders/components/row/row.ts:2" feature-styles "styles in the component metadata"
pal_case "styleUrl: '$BTN', encapsulation: ViewEncapsulation.Emulated, styles: ['a{}'], template: '<style></style>'"
expect_one "UI-ANG-58 palette-styles: several problems on one line are one finding, in the order of the facts" "src/ui/inputs/button/button.ts:6" palette-styles "inline styles in the component metadata | <style> element in a template | encapsulation is not ViewEncapsulation.None"
pal_case_raw "styleUrl: '$BTN', styles: ['a{}'], template: '<style></style>'"
printf '%s\n' "/**" " * A button." " * implements DS-BUTTON@1" " */" "@Component({ selector: 'ds-button', template: '<style></style>', styleUrl: '$BTN', styles: ['a{}'] })" "export class Button {}" > src/ui/inputs/button/button.ts
expect_one "UI-ANG-58 palette-styles: inline styles and a missing encapsulation at one line are one merged line" "src/ui/inputs/button/button.ts:5" palette-styles "inline styles in the component metadata | <style> element in a template | encapsulation is not ViewEncapsulation.None"
pal_case "styleUrl: '$BTN'"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ["design/styles/gone.css", "design/styles/also-gone.css"] }' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-58 palette-styles: two problems at a path with no line are one finding" "src/ui/inputs/button/button.ts" palette-styles "styles pointer names no file: design/styles/gone.css | styles pointer names no file: design/styles/also-gone.css"
pal_case "styleUrl: STYLE, styles: ['a{}'], encapsulation: ENC"
expect_one "UI-ANG-58 palette-styles: the order is that of UI-ANG-54, 55, 56, 59, not that of the lines" "src/ui/inputs/button/button.ts:6" palette-styles "inline styles in the component metadata | styleUrl is not a string literal | encapsulation is not ViewEncapsulation.<name>"
pal_case "styleUrls: [], styles: ['a{}']"
expect_one "UI-ANG-58 palette-styles: a set difference comes first at its line" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/button.css | inline styles in the component metadata"
pal_case "styleUrl: '$BTN',
  styles: ['a{}']"
expect_one "UI-ANG-58 palette-styles: problems at two lines stay two lines" "src/ui/inputs/button/button.ts:7" palette-styles "inline styles in the component metadata"

# UI-ANG-60: a pointer and a styleUrl are compared as normalized repo-root-relative paths
pal_case "styleUrl: '$BTN'"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ["./design/styles/../styles/button.css/"] }' > design/palette/DS-BUTTON.json
run
assert_eq "UI-ANG-60 palette-styles: a ./ pointer with .. and a trailing slash is the same file as the linked one" "angular-structure: OK" "$OUT"
pal_case "styleUrl: './../../../../design/styles/./button.css'"
run
assert_eq "UI-ANG-60 palette-styles: a styleUrl with ./ segments is normalized" "angular-structure: OK" "$OUT"
pal_case "styleUrl: '$BTN'"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ["../outside.css"] }' > design/palette/DS-BUTTON.json
: > ../outside.css
expect_one "UI-ANG-60 UI-ANG-56 palette-styles: a pointer leaving the repository is not read and names no file" "src/ui/inputs/button/button.ts" palette-styles "styles pointer names no file: ../outside.css"
pal_case "styleUrl: '$BTN'"
printf '%s\n' '{ "id": "DS-BUTTON", "styles": ["design/styles\\button.css"] }' > design/palette/DS-BUTTON.json
expect_one "UI-ANG-60 palette-styles: a pointer with a backslash names no file" "src/ui/inputs/button/button.ts" palette-styles "styles pointer names no file: design/styles\\button.css"

# UI-ANG-59: metadata that cannot be read statically
pal_case "...base, styleUrl: '$BTN'"
expect_one "UI-ANG-59 palette-styles: a spread in the metadata" "src/ui/inputs/button/button.ts:6" palette-styles "metadata has a spread, not statically readable"
pal_case "styleUrl: '$BTN', encapsulation: VE.None"
expect_one "UI-ANG-59 palette-styles: an aliased encapsulation" "src/ui/inputs/button/button.ts:6" palette-styles "encapsulation is not ViewEncapsulation.<name>"
pal_case "styleUrl: '$BTN', encapsulation"
expect_one "UI-ANG-59 palette-styles: a shorthand encapsulation" "src/ui/inputs/button/button.ts:6" palette-styles "encapsulation is not ViewEncapsulation.<name>"
pal_case "styleUrl: '$BTN', templateUrl: TEMPLATE"
expect_one "UI-ANG-59 palette-styles: a templateUrl that is no literal" "src/ui/inputs/button/button.ts:6" palette-styles "templateUrl is not a string literal"
pal_case "styleUrl: '$BTN', note: '...' + 'x'"
run
assert_eq "UI-ANG-59 palette-styles: dots in a string are no spread" "angular-structure: OK" "$OUT"

# UI-ANG-56: a backslash in a literal has its own message
pal_case "styleUrl: '..\\\\button.css'"
expect_one "UI-ANG-56 palette-styles: a backslash in a styleUrl literal" "src/ui/inputs/button/button.ts:6" palette-styles "styleUrl uses \\ and must use /: ..\\\\button.css"
pal_case "styleUrls: ['$BTN', '.\\\\gap.css']"
expect_one "UI-ANG-56 palette-styles: a backslash in an entry of styleUrls" "src/ui/inputs/button/button.ts:6" palette-styles "styleUrl uses \\ and must use /: .\\\\gap.css"

# UI-ANG-57: the config is a fallback only when absent; a bad one is a config error with exit 2
config_case() { # config_case <label> <config text>
  pal_case "styleUrl: '$BTN'"
  mkdir -p .claude
  printf '%s' "$2" > .claude/ui-linkage.json
  run
  assert_eq "UI-ANG-57 $1 exits 2" "2" "$RC"
  assert_eq "UI-ANG-57 $1 prints nothing on stdout" "" "$OUT"
  case "$ERR" in *".claude/ui-linkage.json"*) ;; *) fail "UI-ANG-57 $1" "stderr does not name the file: $ERR" ;; esac
}
config_case "a config that is no JSON" '{ "palette": '
config_case "a config that is no object" '[]'
config_case "a palette key that is a number" '{ "palette": 5 }'
config_case "an empty palette key" '{ "palette": "" }'
pal_case "styleUrl: '$BTN'"
mkdir -p .claude
printf '%s\n' '{ "components": ["src"] }' > .claude/ui-linkage.json
run
assert_eq "UI-ANG-57 palette-styles: a config without the palette key reads the default directory" "angular-structure: OK" "$OUT"

# UI-ANG-60: a styleUrl leaving the repository is not read and shows as an extra file
pal_case "styleUrls: ['$BTN', '../../../../../outside.css']"
expect_one "UI-ANG-60 palette-styles: a styleUrl outside the repository root is one extra file" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: extra ../outside.css"
pal_case "styleUrl: '../../../../../outside.css'"
expect_one "UI-ANG-60 palette-styles: a styleUrl outside the root in place of the stylesheet is missing and extra" "src/ui/inputs/button/button.ts:6" palette-styles "linked styles differ from the spec: missing design/styles/button.css; extra ../outside.css"

# UI-ANG-57: a config that exists but cannot be read is a config error, not the default
pal_case "styleUrl: '$BTN'"
mkdir -p .claude/ui-linkage.json
run
assert_eq "UI-ANG-57 a config that is a directory exits 2" "2" "$RC"
assert_eq "UI-ANG-57 a config that is a directory prints nothing on stdout" "" "$OUT"
case "$ERR" in *".claude/ui-linkage.json"*) ;; *) fail "UI-ANG-57 a config that is a directory" "stderr does not name the file: $ERR" ;; esac

# UI-ANG-57 UI-ANG-56: a palette directory outside the repository is not read; its specs are unreadable
pal_case "styleUrl: '$BTN'"
mkdir -p ../ds
cp design/palette/DS-BUTTON.json ../ds/DS-BUTTON.json
mkdir -p .claude
printf '%s\n' '{ "palette": "../ds" }' > .claude/ui-linkage.json
expect_one "UI-ANG-57 palette-styles: a palette outside the repository is not read" "src/ui/inputs/button/button.ts" palette-styles "spec of DS-BUTTON cannot be read: ../ds/DS-BUTTON.json"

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
echo "OK: the structure checker of stack/angular stays silent on a clean tree, reports each of its twelve rules as one exact line, orders and counts findings, and refuses a bad argument with exit 2 (cases A-C)"
