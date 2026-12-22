#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the shipped shape of the `stack/angular` layer (agent-core Tasks #990, #991; facts UI-ANG-2 to UI-ANG-4,
# UI-ANG-6 to UI-ANG-25, MAP-STK-7, MAP-LAY-1).
#
#   A — the source tree: the manifest has the single requirement `stack/ui-web` and no `roles` key; `index.md`
#       and `README.md` exist; the layer ships no role (it does ship `templates/`, case E), and one CI fragment: the blocking job
#       `angular-structure` with no `rules:` filter (UI-ANG-5, UI-ANG-49).
#   B — resolution through `node tooling/layer-roles.cjs resolve` against a fixture source holding the REAL
#       manifests of stack/angular, stack/ui-web and stack/ui (no bootstrap run, so it is fast): selecting
#       stack/angular alone resolves stack/ui-web and stack/ui, one announcement line each; a selection that
#       keeps stack/angular and drops the vendored stack/ui-web is refused.
#   C — `structure.md` holds the nine conventions, each under its stable anchor, in the agreed wording; the
#       index routes coder, reviewer and tech-writer to those anchors; `invariants.md` holds the ten invariants
#       under their anchors in the agreed wording, and the coder and the reviewer read it always (UI-ANG-16..25).
#   D — the layer is listed: the README and the facts of the layout name `angular` next to `ui-web` and
#       `ui-react-native`; the CI test selection watches the layer.
#   E — the Storybook-on-Angular defaults (UI-ANG-37..41): the build script run on fixture angular.json files
#       with a stand-in npx (missing, none, several, wrong outputDir, one good), the target and preview
#       templates, and the README table and install command.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core CI job (POSIX tools
# only). Needs bash, git, node on PATH; no network.
#
# Usage: bash tests/ui-angular-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
LAYER="$REPO_ROOT/stack/angular"
READER="$REPO_ROOT/tooling/layer-roles.cjs"

[ -d "$LAYER" ] || { echo "ERROR: stack/angular not found at $LAYER" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-angular-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
exists() { [ -e "$1" ] && echo yes || echo no; }

# ---- A: the source tree -----------------------------------------------------------------------
for f in index.md README.md structure.md invariants.md layer.json; do
  assert_eq "UI-ANG-3 UI-ANG-2 shipped file stack/angular/$f" "yes" "$(exists "$LAYER/$f")"
done
MANIFEST="$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(Object.keys(m).join(",")+"|"+JSON.stringify(m.requires))' "$LAYER/layer.json")"
assert_eq "UI-ANG-2 the manifest has the key requires with the single entry stack/ui-web and no roles key (its other keys are compositionAdapter, UI-SCK-44, storybookBuild, UI-ANG-77, prettierOverrides, UI-ANG-80, and localChecks)" 'requires,compositionAdapter,storybookBuild,prettierOverrides,localChecks|["stack/ui-web"]' "$MANIFEST"
for d in roles; do
  assert_eq "UI-ANG-5 the layer ships no $d directory" "no" "$(exists "$LAYER/$d")"
done
# The CI fragment (UI-ANG-5, UI-ANG-49): one file, one blocking job, no rules: filter, no report-only mode.
FRAGMENT="$LAYER/ci/angular-structure.yml"
assert_eq "UI-ANG-49 the layer ships exactly one fragment, angular-structure.yml" "angular-structure.yml" "$(ls "$LAYER/ci" 2>/dev/null | tr '\n' ' ' | sed 's/ $//')"
FRAG_CODE="$(tr -d '\r' < "$FRAGMENT" | grep -v '^[[:space:]]*#')"
assert_eq "UI-ANG-49 the fragment defines the one runnable job angular-structure, carrying the layer prefix" "angular-structure:" "$(printf '%s\n' "$FRAG_CODE" | grep '^[a-z][^ ]*:' || true)"
FRAG_JOB="$(printf '%s\n' "$FRAG_CODE" | awk '/^angular-structure:/ { on = 1; next } on && /^[^ ]/ { on = 0 } on { print }')"
FRAG_DEFAULTS="$(printf '%s\n' "$FRAG_CODE" | awk '/^\.angular-structure-defaults:/ { on = 1; next } on && /^[^ ]/ { on = 0 } on { print }')"
assert_has "UI-ANG-49 the job is in the verify stage" "$FRAG_JOB" "  stage: verify"
assert_has "UI-ANG-49 the job is interruptible" "$FRAG_JOB" "  interruptible: true"
assert_has "UI-ANG-49 the job extends the defaults first and the project hook last" "$FRAG_JOB" "  extends: [.angular-structure-defaults, .angular-structure-project]"
assert_has "UI-ANG-49 the image is the base image variable" "$FRAG_DEFAULTS" '  image: $AGENT_CORE_BASE_IMAGE'
assert_has "UI-ANG-49 the script runs the vendored checker on src" "$FRAG_DEFAULTS" "    - node .claude/stack/angular/tooling/angular-structure.mjs src"
assert_eq "UI-ANG-49 the job installs nothing" "0" "$(printf '%s\n' "$FRAG_CODE" | grep -c 'npm\|apk\|apt\|pip' || true)"
for key in allow_failure only except; do
  assert_eq "UI-ANG-49 the job is blocking: no $key: key in the fragment" "0" "$(printf '%s\n' "$FRAG_CODE" | grep -c "^[[:space:]]*$key:" || true)"
done
# The only rules the job carries: the exclusion rule of the on-demand API pipeline first, then `- when: on_success`; nothing else filters it.
assert_eq "UI-ANG-49 UI-WEB-142 the rules of the job are the exclusion rule, then when: on_success, exactly" "  rules:
    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'
      when: never
    - when: on_success" "$(printf '%s\n' "$FRAG_JOB" | sed -n '/^  rules:/,$p')"
assert_eq "UI-ANG-49 no other when: key in the fragment than those two" "2" "$(printf '%s\n' "$FRAG_CODE" | grep -c "when:" || true)"
assert_eq "UI-ANG-42 the checker ships under tooling/" "yes" "$(exists "$LAYER/tooling/angular-structure.mjs")"

# ---- B: requirement resolution with the real manifests -------------------------------------------
SRC="$WORK_DIR/src"
for l in angular ui-web ui; do
  mkdir -p "$SRC/stack/$l"
  cp "$REPO_ROOT/stack/$l/layer.json" "$SRC/stack/$l/layer.json"
  printf '# %s\n' "$l" > "$SRC/stack/$l/note.md"
done
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "fixture source"

resolve() { # <layers> [current]
  RC=0
  if [ $# -ge 2 ]; then
    OUT="$(node "$READER" resolve --source "$SRC" --tag HEAD --layers "core,tooling,$1" --current "$2" 2>&1)" || RC=$?
  else
    OUT="$(node "$READER" resolve --source "$SRC" --tag HEAD --layers "core,tooling,$1" 2>&1)" || RC=$?
  fi
}
TAB="$(printf '\t')"

resolve "stack/angular"
assert_eq "UI-ANG-2 resolve exit" "0" "$RC"
assert_eq "UI-ANG-2 the effective set holds stack/ui-web and stack/ui" "core,tooling,stack/angular,stack/ui-web,stack/ui" "$(printf '%s\n' "$OUT" | sed -n 1p)"
assert_eq "UI-ANG-2 one line per auto-included layer, ui-web by angular, ui by ui-web" \
  "auto${TAB}stack/ui-web${TAB}stack/angular
auto${TAB}stack/ui${TAB}stack/ui-web" "$(printf '%s\n' "$OUT" | sed -n '2,$p')"

resolve "stack/angular,stack/ui" "core,tooling,stack/angular,stack/ui-web,stack/ui"
assert_eq "UI-ANG-2 a selection keeping stack/angular and dropping the vendored stack/ui-web is refused" "1" "$RC"
assert_has "UI-ANG-2 the refusal names the dependent" "$OUT" "keeps stack/angular"
assert_has "UI-ANG-2 the refusal names the dropped layer" "$OUT" "drops stack/ui-web"

# ---- C: the topic file and the index -----------------------------------------------------------------
STRUCTURE="$(tr -d '\r' < "$LAYER/structure.md")"
# section_body <anchor>: the lines between the anchor comment and the next anchor comment (or the end).
# awk reads its whole input and never `exit`s early: an early exit closes the pipe while printf is still
# writing, and printf then dies of SIGPIPE, which pipefail turns into exit 141 (#992).
section_body() {
  printf '%s\n' "$STRUCTURE" | awk -v a="<!-- id: $1 -->" '
    $0 == a && !done { on = 1; next }
    on && /^<!-- id: / { on = 0; done = 1 }
    on { print }'
}
ANCHORS="palette unit-folder palette-size feature no-shared-feature routing backend-map description stack"
assert_eq "UI-ANG-3 the topic file holds exactly the nine anchors" "9" "$(printf '%s\n' "$STRUCTURE" | grep -c '^<!-- id: ' || true)"
for a in $ANCHORS; do
  body="$(section_body "$a")"
  assert_eq "UI-ANG-3 the anchor [$a] sits above its own heading" "1" "$(printf '%s\n' "$body" | sed -n '1,2p' | grep -c '^## ' || true)"
done
assert_has "UI-ANG-7 B1 the palette lives only in src/ui/base/ and src/ui/blocks/" "$(section_body palette)" 'Palette components live only in `src/ui/base/<group>/<element>/` (base elements) and `src/ui/blocks/<domain>/<element>/` (blocks)'
assert_has "UI-ANG-7 B1 nothing else lives in src/ui/" "$(section_body palette)" 'Nothing else lives in `src/ui/`, with one exception'
assert_has "UI-ANG-7 B1 the one exception is the helpers of a group" "$(section_body palette)" 'with one exception: the helpers of a group.'
assert_has "UI-ANG-7 B1 the helpers live in _support/ of a group or a domain and nowhere else" "$(section_body palette)" 'They live in one dedicated subfolder, `_support/`, of the group or domain folder, and nowhere else in `src/ui/`. It holds no palette element.'
assert_has "UI-ANG-7 B1 the helpers are non-element code of that group alone" "$(section_body palette)" 'are the non-element code of that group or domain alone'
assert_has "UI-ANG-7 UI-SCK-30 no component in _support/ draws a palette entity, the structure check reports one" "$(section_body palette)" 'No component in it draws a palette entity: `ui-structure-check` reports one that does (`support-palette`, UI-SCK-30)'
assert_has "UI-ANG-51 B1 the angular-structure job reports a non-element folder under the rule palette" "$(section_body palette)" 'The `angular-structure` job reports, under the rule `palette`, a folder of a group that holds no component and is not `_support/`.'
assert_has "UI-ANG-8 B2 a folder per unit" "$(section_body unit-folder)" 'Each component, directive or pipe has its own folder: `<name>.ts`, `<name>.spec.ts`'
assert_has "UI-ANG-8 B2 a story file is required for a palette element only" "$(section_body unit-folder)" 'A palette element (a base element or a block, wherever its folder lies) also has `<name>.stories.ts`, required for a palette element only;'
assert_has "UI-ANG-8 B2 a directive and a pipe have no story; a screen or a layout story is optional and marked by screen" "$(section_body unit-folder)" 'a directive and a pipe have no story; a screen or a layout needs none, and one that has a story for the UI board marks it by `screen` instead of `ds` (UI-WEB-123). Tests sit next to the unit.'
STYLE_STORIES="$(tr -d '\r' < "$REPO_ROOT/stack/ui-web/style.md" | awk '$0 == "<!-- id: stories -->" && !d { on = 1; next } on && /^<!-- id: / { on = 0; d = 1 } on { print }')"
assert_has "UI-WEB-15 style.md#stories requires stories for a palette element only" "$STYLE_STORIES" 'Stories are required for a palette element only, a base element or a block wherever its folder lies; a screen and a layout need none, and one that has a story for the UI board marks it by `screen` instead of `ds`'
assert_has "UI-WEB-15 style.md#stories names the story file of a palette element" "$STYLE_STORIES" 'The stories of a palette element sit in `<stem>.stories.<ext>` beside'
assert_has "UI-WEB-15 the ui-web README setup step names the stories of a palette element" "$(tr -d '\r' < "$REPO_ROOT/stack/ui-web/README.md")" 'Write the stories of a palette element in `<stem>.stories.<ext>` beside it, with `parameters: { ds, state }` on each state story (a base element or a block wherever its folder lies has stories; a screen and a layout need none, and one that has a story for the UI board marks it with `parameters: { screen, state }`, step 9).'
assert_has "UI-RN-15 the ui-react-native README setup step names the stories of a palette element" "$(tr -d '\r' < "$REPO_ROOT/stack/ui-react-native/README.md")" 'Write the stories of a palette element in `<stem>.stories.tsx` beside it'
assert_has "UI-RN-15 the ui-react-native style.md requires stories for a palette element only" "$(tr -d '\r' < "$REPO_ROOT/stack/ui-react-native/style.md")" 'Stories are required for a palette element only, a base element or a block wherever its folder lies; a screen and a layout have none. The stories of a palette element sit in `<stem>.stories.tsx`'
assert_has "UI-ANG-9 B3 at most 5 files per palette folder" "$(section_body palette-size)" 'At most 5 files per palette folder. More means splitting into subfolders.'
assert_has "UI-ANG-9 B3 the _support/ subfolder is outside the 5-file count" "$(section_body palette-size)" 'The helper subfolder `_support/` of a group or a domain (see `palette`) is outside this count.'
assert_has "UI-ANG-9 B3 the angular-structure job reports a folder over the count" "$(section_body palette-size)" 'The `angular-structure` job reports a folder over the count.'
assert_eq "UI-ANG-9 B3 the text no longer says there is no mechanical check" "0" "$(section_body palette-size | grep -c 'no mechanical check' || true)"
assert_has "UI-ANG-9 B3 a wish for the rest of the code" "$(section_body palette-size)" 'a wish, not a rule'
assert_has "UI-ANG-10 B4 a feature and its only entry" "$(section_body feature)" '`src/features/<feature>/{screens,blocks,routing}/` plus `index.ts`, its only entry from outside'
assert_has "UI-ANG-10 B4 a screen and a block have their own folder and test" "$(section_body feature)" 'each have their own folder with their own test'
assert_has "UI-ANG-10 B4 a feature with no screens holds only the folders it needs" "$(section_body feature)" 'A feature holds only the folders it needs: a feature with no screens, such as a service, a pipe or a signal bridge, has no `screens/` and no `routing/`, and `index.ts` stays.'
assert_has "UI-ANG-11 B5 a grab-bag shared package stays forbidden" "$(section_body no-shared-feature)" 'A grab-bag package (`shared`, `common`, `utils`, or any feature that mixes unrelated things) stays forbidden.'
assert_has "UI-ANG-11 B5 a named capability feature is allowed" "$(section_body no-shared-feature)" 'allowed when it is one concrete capability, in its own package named after that capability (`src/features/<capability>/`'
assert_has "UI-ANG-11 B5 a capability feature is reached only through its index.ts" "$(section_body no-shared-feature)" 'other features reach it only through its `index.ts`.'
assert_has "UI-ANG-11 B5 the rest goes to the palette, core or testing" "$(section_body no-shared-feature)" 'UI to the palette, logic to `core`, test helpers to `src/testing/`.'
assert_has "UI-ANG-11 B5 no new layer is added" "$(section_body no-shared-feature)" 'No new layer is added and the layer arrows do not change.'
assert_has "UI-ANG-12 B6 application routes and guards" "$(section_body routing)" 'live in `src/app/routing/`'
assert_has "UI-ANG-12 B6 a feature keeps its own lazy routes" "$(section_body routing)" 'a feature keeps its own lazy routes and paths in its own `routing/`.'
assert_has "UI-ANG-13 B7 the backend map table" "$(section_body backend-map)" '`core/adapters/api/README.md` holds a table: port method -> HTTP method and path -> the refusal codes it maps.'
assert_has "UI-ANG-14 B8 the description of a public component" "$(section_body description)" 'Every public component starts with a short description: what it is, its inputs, its outputs.'
assert_has "UI-ANG-15 B9 the stack" "$(section_body stack)" 'Signals, standalone components, OnPush, Angular CDK headless primitives with an own visual design, Transloco keys only, Vitest, Playwright.'
assert_has "UI-ANG-15 B9 Storybook is not part of the application build" "$(section_body stack)" 'is not part of the application build.'

# ---- C2: the invariants (UI-ANG-16, UI-ANG-18..25) ----------------------------------------------------
STRUCTURE="$(tr -d '\r' < "$LAYER/invariants.md")"
INV_ANCHORS="layers feature-entry adapter-wiring data-flow own-model no-literal-text hide-not-deny heavy-islands styles-and-behaviour linter"
assert_eq "UI-ANG-16 the invariants file holds exactly the ten anchors" "10" "$(printf '%s\n' "$STRUCTURE" | grep -c '^<!-- id: ' || true)"
for a in $INV_ANCHORS; do
  assert_eq "UI-ANG-16 the anchor [$a] sits above its own heading" "1" "$(section_body "$a" | sed -n '1,2p' | grep -c '^## ' || true)"
done
assert_has "UI-ANG-18 B10.1 the four layers" "$(section_body layers)" 'Four layers: `core` (the model, stores, commands and adapters, no Angular), `ui` (the palette: base elements in `src/ui/base/` and the blocks that need nothing from a feature in `src/ui/blocks/`), `features` (the screens and the blocks of features), `app` (the shell: routing, layouts, i18n, wiring).'
assert_has "UI-ANG-18 B10.1 imports only go down" "$(section_body layers)" 'Imports only go down: `features` imports `ui` and `core`; `core` imports none of them and no `@angular/*`; `ui` never imports `features` or `app`. Within `ui`, a block (`src/ui/blocks/`) may import `core`, its store signals and commands only, never adapters, HTTP, routes or permission logic (UI-STR-7), and a base element (`src/ui/base/`) imports no `core`.'
assert_has "UI-ANG-18 B10.1 palette groups import each other without cycles" "$(section_body layers)" 'Palette groups may import each other, without cycles.'
assert_has "UI-ANG-19 B10.2 features among themselves only through index.ts" "$(section_body feature-entry)" 'Features among themselves go only through `index.ts`, without cycles.'
assert_has "UI-ANG-19 B10.3 only app wires adapters" "$(section_body adapter-wiring)" 'Only `app` wires adapters: only the shell decides whether the real API or a mock backs a store.'
assert_has "UI-ANG-20 B10.4 server state in core stores as signals" "$(section_body data-flow)" 'Server state lives in `core` stores keyed by entity id and reaches views as signals.'
assert_has "UI-ANG-20 B10.4 inputs down, outputs and commands up" "$(section_body data-flow)" 'Data goes down through inputs, events go up through outputs and commands into `core`.'
assert_has "UI-ANG-20 B10.4 the stores accept server pushes" "$(section_body data-flow)" 'Where the server pushes updates itself, the stores accept them too, not only responses to their own requests.'
assert_has "UI-ANG-21 B10.5 DTOs live only in core/adapters/api" "$(section_body own-model)" 'Backend DTOs live only in `core/adapters/api` and are mapped there; nothing outside sees a DTO shape.'
assert_has "UI-ANG-22 B10.6 translation keys only" "$(section_body no-literal-text)" 'Templates and code carry translation keys only.'
assert_has "UI-ANG-22 B10.6 the error is chosen by a machine-readable code" "$(section_body no-literal-text)" 'Backend error text is never shown; the error shown is chosen by a machine-readable code.'
assert_has "UI-ANG-23 B10.7 hiding is not denying" "$(section_body hide-not-deny)" "Data a user must not see is never sent to that user's client; the front never relies on hiding it in the UI."
assert_has "UI-ANG-24 B10.8 heavy islands" "$(section_body heavy-islands)" 'Heavy islands (canvas/WebGL, voice and the like) are `core` code behind a thin Angular wrapper, so they do not depend on the framework.'
assert_has "UI-ANG-25 B10.9 styles and behaviour" "$(section_body styles-and-behaviour)" "Styles are the Designer's, behaviour the Coder's."
assert_has "UI-ANG-25 B10.9 a feature component carries no styles, a page links its screen stylesheet" "$(section_body styles-and-behaviour)" 'A feature component carries no styles, with one exception: a screen'
assert_has "UI-ANG-25 the screen links exactly one stylesheet, its own in design/" "$(section_body styles-and-behaviour)" 'links exactly one stylesheet, its own, in the `design/` subfolder of its folder'
assert_has "UI-ANG-25 the components of a feature are part of its screen" "$(section_body styles-and-behaviour)" 'The blocks of a feature under `blocks/` follow the same template rule as its screens.'
for item in '`div`, `section`, `main`, `nav`, `header`, `footer`, `aside`, `article`, `ul`, `ol`, `li`, `ng-container` and `ng-template`' '`router-outlet`' '(`@if`, `@for`, `@switch`, `@defer`, `@let`)' '`title`, `placeholder`, `alt`, `aria-label` and `label` on a container'; do
  assert_has "UI-ANG-61 UI-ANG-62 the section states $item" "$(section_body styles-and-behaviour)" "$item"
done
assert_has "UI-ANG-52 a palette component links the stylesheets of its element through styleUrl or styleUrls and writes no CSS of its own" "$(section_body styles-and-behaviour)" 'through `styleUrl` or `styleUrls`, writes no CSS of its own,'
assert_has "UI-ANG-81 a palette component links the stylesheets of its element through styleUrl or styleUrls in the object passed to @Component(" "$(section_body styles-and-behaviour)" 'A palette component links the stylesheet or stylesheets of its element (the `styles` of its spec) through `styleUrl` or `styleUrls`, writes no CSS of its own, and writes `encapsulation: ViewEncapsulation.None` explicitly in the object passed to `@Component(`.'
assert_has "UI-ANG-52 a palette component writes encapsulation: ViewEncapsulation.None explicitly" "$(section_body styles-and-behaviour)" 'writes `encapsulation: ViewEncapsulation.None` explicitly in the object passed to `@Component(`'
assert_has "UI-ANG-52 the element stylesheet is bounded by its @scope block, not by Angular" "$(section_body styles-and-behaviour)" 'The boundary of the element'"'"'s styles is the `@scope` block of the element stylesheet'
assert_has "UI-ANG-16 B10.10 the linter config under .claude" "$(section_body linter)" 'The layer ships an extendable `eslint.boundaries` config under `.claude/`'
assert_has "UI-ANG-16 B10.10 every violation message names its rule" "$(section_body linter)" 'Every violation message names its rule.'
assert_has "UI-ANG-33 the linter section says the angular-structure job reports the block and -line disable" "$(section_body linter)" 'and the `angular-structure` job reports it'
assert_eq "UI-ANG-33 the linter section no longer leaves that disable to the Reviewer" "0" "$(section_body linter | grep -c 'until a check covers it' || true)"
STRUCTURE="$(tr -d '\r' < "$LAYER/structure.md")"
assert_eq "UI-ANG-16 structure.md is unchanged: still the nine anchors only" "9" "$(printf '%s\n' "$STRUCTURE" | grep -c '^<!-- id: ' || true)"

INDEX="$(tr -d '\r' < "$LAYER/index.md")"
# row ROLE [N]: the Nth (default first) structure.md row of a role; the second coder and reviewer rows
# carry #description and #backend-map (UI-ANG-4)
row() { printf '%s\n' "$INDEX" | grep "^| $1 | structure.md |" | sed -n "${2:-1}p" || true; }
assert_eq "UI-ANG-4 the index has five rows for structure.md besides the two of the structure checker" "5" "$(printf '%s\n' "$INDEX" | grep '^| \(coder\|reviewer\|tech-writer\) | structure.md |' | grep -vc 'angular-structure' || true)"
assert_eq "UI-ANG-17 the index has seven coder, reviewer and tech-writer rows besides the two of the structure checker" "7" "$(printf '%s\n' "$INDEX" | grep '^| \(coder\|reviewer\|tech-writer\) | ' | grep -vc 'angular-structure' || true)"
assert_eq "UI-ANG-50 the index has nine coder, reviewer and tech-writer rows in all" "9" "$(printf '%s\n' "$INDEX" | grep -c '^| \(coder\|reviewer\|tech-writer\) | ' || true)"
# UI-ANG-50: the third structure.md row of coder and of reviewer routes the findings of the job to the sections.
for r in coder reviewer; do
  assert_eq "UI-ANG-50 the $r has exactly one row naming the job angular-structure" "1" "$(printf '%s\n' "$INDEX" | grep -c "^| $r | structure.md | on-demand: .*angular-structure" || true)"
  ROW3="$(row $r 3)"
  assert_has "UI-ANG-50 the third $r row names the job being red" "$ROW3" "when the CI job \`angular-structure\` is red"
  for pair in 'unit-folder:structure.md#unit-folder' 'unit-test:structure.md#unit-folder' 'screen-test:structure.md#unit-folder' 'palette-size:structure.md#palette-size' 'palette:structure.md#palette,' 'feature-index:structure.md#feature' 'feature-layout:structure.md#feature' 'description:structure.md#description' 'feature-styles:invariants.md#styles-and-behaviour' 'screen-template:invariants.md#styles-and-behaviour' 'palette-styles:invariants.md#styles-and-behaviour' 'disable-ban:invariants.md#linter'; do
    assert_has "UI-ANG-50 the third $r row maps the rule ${pair%%:*}" "$ROW3" "\`${pair%%:*}\`"
    assert_has "UI-ANG-50 the third $r row names ${pair#*:}" "$ROW3" "${pair#*:}"
  done
done
for r in coder reviewer; do
  assert_eq "UI-ANG-17 the $r row names invariants.md with always" "| $r | invariants.md | always |" "$(printf '%s\n' "$INDEX" | grep "^| $r | invariants.md |" || true)"
done
assert_eq "UI-ANG-17 the tech-writer has no row for invariants.md" "0" "$(printf '%s\n' "$INDEX" | grep -c '^| tech-writer | invariants.md' || true)"
for r in coder reviewer; do
  for a in palette unit-folder palette-size feature no-shared-feature routing stack; do
    assert_has "UI-ANG-4 the $r row names structure.md#$a" "$(row $r)" "structure.md#$a"
  done
  assert_eq "UI-ANG-4 the $r row does not route the tech-writer sections" "0" "$(row $r | grep -c 'structure.md#\(backend-map\|description\)' || true)"
done
for r in coder reviewer; do
  for a in description backend-map; do
    assert_has "UI-ANG-4 the second $r row names structure.md#$a" "$(row $r 2)" "structure.md#$a"
  done
  assert_eq "UI-ANG-4 the second $r row names only the two sections" "0" "$(row $r 2 | grep -c 'structure.md#\(palette\|unit-folder\|palette-size\|feature\|no-shared-feature\|routing\|stack\)' || true)"
  assert_has "UI-ANG-4 the second $r row is on-demand" "$(row $r 2)" "| on-demand: "
done
assert_has "UI-ANG-4 the second coder row says when" "$(row coder 2)" "creating or changing a public component or a port method of the backend map"
assert_has "UI-ANG-4 the second reviewer row says when" "$(row reviewer 2)" "adds or changes a public component or touches the backend map"
QA_ROWS="$(printf '%s\n' "$INDEX" | grep '^| qa | ' || true)"
assert_eq "UI-ANG-31 the index has exactly one qa row" "1" "$(printf '%s\n' "$QA_ROWS" | grep -c '^| qa | invariants.md | on-demand: .\+' || true)"
for a in linter layers feature-entry adapter-wiring; do
  assert_has "UI-ANG-31 the qa row names invariants.md#$a" "$QA_ROWS" "invariants.md#$a"
done
assert_has "UI-ANG-31 the qa row says when" "$QA_ROWS" "when verifying that the application code keeps its layer boundaries"
assert_eq "UI-ANG-31 the qa row is not always" "0" "$(printf '%s\n' "$QA_ROWS" | grep -c '| always |' || true)"
assert_eq "UI-ANG-31 qa has no row for structure.md" "0" "$(printf '%s\n' "$INDEX" | grep -c '^| qa | structure.md' || true)"
assert_eq "UI-LAY-7 the angular layer has a qa row" "1" "$(printf '%s\n' "$QA_ROWS" | grep -c '^| qa | ' || true)"
assert_has "UI-ANG-4 the coder row says when" "$(row coder)" "creating a unit"
assert_has "UI-ANG-4 the reviewer row says when" "$(row reviewer)" "adds or moves files under \`src/\`"
for a in backend-map description; do
  assert_has "UI-ANG-4 the tech-writer row names structure.md#$a" "$(row tech-writer)" "structure.md#$a"
done

# ---- D: the layer is listed (UI-ANG-6, MAP-STK-7, MAP-LAY-1) -----------------------------------------
assert_has "UI-ANG-6 README.md names stack/angular next to stack/ui-web and stack/ui-react-native" "$(tr '\n' ' ' < "$REPO_ROOT/README.md")" '`stack/angular`'
assert_has "MAP-LAY-1 the layout fact names angular among the layers" "$(cat "$REPO_ROOT/docs/map/layout.md")" '`ui-react-native`, `angular`, `requirements`'
assert_has "MAP-STK-7 the stack-layers fact names angular among the layers" "$(cat "$REPO_ROOT/docs/map/stack-layers.md")" '`ui-react-native`, `angular` and `requirements`'
assert_has "UI-ANG-6 the CI test selection watches the layer" "$(cat "$REPO_ROOT/scripts/ci-test-groups/selection.map")" 'stack/angular/*'

# ---- E: the Storybook-on-Angular defaults shipped as files (UI-ANG-37 to UI-ANG-41) ------------------------------
for f in tooling/angular-storybook-build.sh templates/storybook-target.json templates/storybook-preview.ts; do
  assert_eq "UI-ANG-37 UI-ANG-38 UI-ANG-39 shipped file stack/angular/$f" "yes" "$(exists "$LAYER/$f")"
done

assert_has "UI-ANG-77 the manifest declares the build script under storybookBuild" "$(cat "$LAYER/layer.json")" '"storybookBuild": "tooling/angular-storybook-build.sh"'

# UI-ANG-37: the build script, run against fixture angular.json files with a stand-in npx that logs its arguments.
BIN="$WORK_DIR/bin"
mkdir -p "$BIN"
printf '#!/bin/sh\necho "npx $*" >> "$STUB_LOG"\n' > "$BIN/npx"
chmod +x "$BIN/npx"
build_in() { # <name> <angular.json content, or "-" for none>; sets RC OUT CALLS
  local d="$WORK_DIR/ws-$1"
  mkdir -p "$d"
  [ "$2" = "-" ] || printf '%s' "$2" > "$d/angular.json"
  STUB_LOG="$d/stub.log"; : > "$STUB_LOG"
  RC=0
  OUT="$(cd "$d" && PATH="$BIN:$PATH" STUB_LOG="$STUB_LOG" sh "$LAYER/tooling/angular-storybook-build.sh" 2>&1)" || RC=$?
  CALLS="$(cat "$STUB_LOG")"
}
target() { printf '"architect":{"build-storybook":{"builder":"@storybook/angular:build-storybook","options":{"outputDir":"%s"}}}' "$1"; }
build_in none "-"
assert_eq "UI-ANG-37 no angular.json: exit 2" "2" "$RC"
assert_has "UI-ANG-37 no angular.json: the message names the file" "$OUT" "angular.json not found"
assert_eq "UI-ANG-37 no angular.json: nothing is run" "" "$CALLS"
build_in zero '{"projects":{"app":{"architect":{"build":{}}}}}'
assert_eq "UI-ANG-37 no project has the target: exit 2" "2" "$RC"
assert_has "UI-ANG-37 no project has the target: the message names the target" "$OUT" "no project in angular.json has the target build-storybook"
assert_eq "UI-ANG-37 no project has the target: nothing is run" "" "$CALLS"
build_in many "{\"projects\":{\"app\":{$(target storybook-static)},\"lib\":{$(target storybook-static)}}}"
assert_eq "UI-ANG-37 two projects have the target: exit 2" "2" "$RC"
assert_has "UI-ANG-37 two projects have the target: the message lists both" "$OUT" "(app, lib)"
assert_eq "UI-ANG-37 two projects have the target: nothing is run" "" "$CALLS"
build_in outdir "{\"projects\":{\"app\":{$(target dist/sb)}}}"
assert_eq "UI-ANG-37 outputDir is not storybook-static: exit 2" "2" "$RC"
assert_has "UI-ANG-37 outputDir is not storybook-static: the message names the value" "$OUT" '"dist/sb"'
assert_eq "UI-ANG-37 outputDir is not storybook-static: nothing is run" "" "$CALLS"
build_in noout '{"projects":{"app":{"architect":{"build-storybook":{"options":{}}}}}}'
assert_eq "UI-ANG-37 outputDir absent counts as storybook-static: exit 0" "0" "$RC"
assert_eq "UI-ANG-37 outputDir absent: the Angular builder target is run" "npx ng run app:build-storybook" "$CALLS"
build_in malformed '{"projects": { /* comment */ "app": {} }}'
assert_eq "UI-ANG-37 angular.json with a comment: exit 2" "2" "$RC"
assert_has "UI-ANG-37 angular.json with a comment: the message names the cause" "$OUT" "angular.json is not valid JSON"
assert_eq "UI-ANG-37 angular.json with a comment: nothing is run" "" "$CALLS"
build_in good "{\"projects\":{\"lib\":{\"architect\":{\"build\":{}}},\"my-app\":{$(target storybook-static)}}}"
assert_eq "UI-ANG-37 one good project: exit 0" "0" "$RC"
assert_eq "UI-ANG-37 one good project: the Angular builder target of that project is run" "npx ng run my-app:build-storybook" "$CALLS"

# UI-ANG-38: the target template.
TARGET_CHECK="$(node -e '
const t = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const o = t.options || {};
const s = o.styles || [];
// UI-WEB-73: the entries after the token CSS are exactly the shipped global list (today the base), so no element
// stylesheet (the components link those) is loaded by the target.
console.log([t.builder, o.configDir, o.outputDir, o.compodoc === false, s[0], JSON.stringify(s.slice(1)) === JSON.stringify(["design/style/base.css"])].join("|"));
' "$LAYER/templates/storybook-target.json")"
assert_eq "UI-ANG-38 the target uses the Angular builder, .storybook, storybook-static and sets compodoc false and loads the token CSS first, then global stylesheets only" \
  "@storybook/angular:build-storybook|.storybook|storybook-static|true|design/style/tokens.css|true" "$TARGET_CHECK"

# UI-ANG-39: the preview template.
PREVIEW="$(tr -d '\r' < "$LAYER/templates/storybook-preview.ts")"
assert_eq "UI-ANG-39 the preview has no CSS import" "0" "$(printf '%s\n' "$PREVIEW" | grep -c "^import .*css['\"]" || true)"
assert_has "UI-ANG-39 the preview imports the pseudo-locale of stack/ui" "$PREVIEW" "import '../.claude/stack/ui/tooling/ui-pseudo-locale.js';"
assert_has "UI-ANG-39 UI-WEB-123 the preview keeps the decorator on ds, screen and state" "$PREVIEW" "set('data-ui-web-screen', screen);"
assert_has "UI-ANG-39 UI-WEB-123 the preview removes the attribute of a parameter that is no string" "$PREVIEW" "else body.removeAttribute(name);"
assert_has "UI-ANG-39 the preview exports the decorators" "$PREVIEW" "export default { decorators };"
assert_has "UI-ANG-39 UI-WEB-73 the preview comment says the token CSS and the global stylesheets are loaded by the styles option" "$(printf '%s\n' "$PREVIEW" | tr '\n' ' ' | sed 's|// ||g; s|  *| |g')" "so the token CSS and the global stylesheets are loaded by \`styles\` in angular.json"
ANG_README_FLAT="$(tr -d '\r' < "$LAYER/README.md" | tr '\n' ' ')"
assert_has "UI-ANG-38 UI-WEB-73 the README step 2 says the styles option loads the token CSS first, then the global stylesheets only" "$ANG_README_FLAT" "first and then the global stylesheets only (the components link their own element stylesheets)"

# UI-ANG-40, UI-ANG-41: the README table and the install command.
README_TXT="$(tr -d '\r' < "$LAYER/README.md")"
tv() { printf '%s\n' "$README_TXT" | grep -F "| $1 | " | head -n 1 | awk '{ print $(NF - 1) }'; }
SB="$(tv '@storybook/angular')"
UW_SB="$(tr -d '\r' < "$REPO_ROOT/stack/ui-web/README.md" | sed -n 's/^| Storybook | \([0-9.]*\) |$/\1/p')"
assert_eq "UI-ANG-40 UI-WEB-22 @storybook/angular is at the Storybook version of the stack/ui-web table" "$UW_SB" "$SB"
assert_eq "UI-ANG-40 the Storybook version is 10.6.5" "10.6.5" "$SB"
EXPECT="npm install --save-dev storybook@$SB @storybook/angular@$SB @angular-devkit/build-angular@$(tv '@angular-devkit/build-angular') @angular-devkit/architect@$(tv '@angular-devkit/architect') @angular-devkit/core@$(tv '@angular-devkit/core') @angular/compiler-cli@$(tv '@angular/compiler-cli')"
assert_eq "UI-ANG-40 the table holds the four peers at the named versions" "22.2.6 0.2202.6 22.2.6 22.2.5" "$(tv '@angular-devkit/build-angular') $(tv '@angular-devkit/architect') $(tv '@angular-devkit/core') $(tv '@angular/compiler-cli')"
assert_has "UI-ANG-40 the README install command repeats the table, every package exact" "$README_TXT" "$EXPECT"
assert_has "UI-ANG-41 the README says the consumer's own Angular pins win within the peer ranges" "$README_TXT" "your own pins win as long as they stay within the peer ranges"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: stack/angular requires stack/ui-web (resolves it and stack/ui, refuses dropping it), ships index.md and README.md, holds B1-B9 by anchor, routes the three roles, is listed (cases A-D) and ships the Storybook-on-Angular defaults: build script, target and preview templates, pinned install command (case E)"
