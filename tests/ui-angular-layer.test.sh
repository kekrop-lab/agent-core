#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the shipped shape of the `stack/angular` layer (agent-core Tasks #990, #991; facts UI-ANG-2 to UI-ANG-4,
# UI-ANG-6 to UI-ANG-25, MAP-STK-7, MAP-LAY-1).
#
#   A — the source tree: the manifest has the single requirement `stack/ui-web` and no `roles` key; `index.md`
#       and `README.md` exist; the layer ships no CI fragment, no template and no role.
#   B — resolution through `node tooling/layer-roles.cjs resolve` against a fixture source holding the REAL
#       manifests of stack/angular, stack/ui-web and stack/ui (no bootstrap run, so it is fast): selecting
#       stack/angular alone resolves stack/ui-web and stack/ui, one announcement line each; a selection that
#       keeps stack/angular and drops the vendored stack/ui-web is refused.
#   C — `structure.md` holds the nine conventions, each under its stable anchor, in the agreed wording; the
#       index routes coder, reviewer and tech-writer to those anchors; `invariants.md` holds the ten invariants
#       under their anchors in the agreed wording, and the coder and the reviewer read it always (UI-ANG-16..25).
#   D — the layer is listed: the README and the facts of the layout name `angular` next to `ui-web` and
#       `ui-react-native`; the CI test selection watches the layer.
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
assert_eq "UI-ANG-2 the manifest has the key requires with the single entry stack/ui-web and no roles key" 'requires|["stack/ui-web"]' "$MANIFEST"
for d in ci templates roles; do
  assert_eq "UI-ANG-5 the layer ships no $d directory" "no" "$(exists "$LAYER/$d")"
done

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
assert_has "UI-ANG-7 B1 the palette lives only in src/ui/<group>/<element>/" "$(section_body palette)" 'Palette components live only in `src/ui/<group>/<element>/`.'
assert_has "UI-ANG-7 B1 nothing else lives in src/ui/" "$(section_body palette)" 'Nothing else lives in `src/ui/`.'
assert_has "UI-ANG-8 B2 a folder per unit" "$(section_body unit-folder)" 'Each component, directive or pipe has its own folder: `<name>.ts`, `<name>.spec.ts`'
assert_has "UI-ANG-8 B2 a component has a story, a directive or a pipe has none" "$(section_body unit-folder)" 'a directive or a pipe has no story. Tests sit next to the unit.'
assert_has "UI-ANG-9 B3 at most 5 files per palette folder" "$(section_body palette-size)" 'At most 5 files per palette folder. More means splitting into subfolders.'
assert_has "UI-ANG-9 B3 an instruction with no mechanical check" "$(section_body palette-size)" 'instruction only, with no mechanical check'
assert_has "UI-ANG-9 B3 a wish for the rest of the code" "$(section_body palette-size)" 'a wish, not a rule'
assert_has "UI-ANG-10 B4 a feature and its only entry" "$(section_body feature)" '`src/features/<feature>/{pages,components,routing}/` plus `index.ts`, its only entry from outside.'
assert_has "UI-ANG-10 B4 a page has its own folder and test" "$(section_body feature)" 'A page also has its own folder with its own test.'
assert_has "UI-ANG-10 B4 a feature with no pages holds only the folders it needs" "$(section_body feature)" 'A feature holds only the folders it needs: a feature with no pages, such as a service, a pipe or a signal bridge, has no `pages/` and no `routing/`, and `index.ts` stays.'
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
assert_has "UI-ANG-18 B10.1 the four layers" "$(section_body layers)" 'Four layers: `core` (the model, stores, commands and adapters, no Angular), `ui` (the palette, presentational components only), `features` (the pages and smart components of features), `app` (the shell: routing, layout, i18n, wiring).'
assert_has "UI-ANG-18 B10.1 imports only go down" "$(section_body layers)" 'Imports only go down: `features` imports `ui` and `core`; `ui` imports neither `core`, `features` nor `app`; `core` imports none of them and no `@angular/*`.'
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
assert_has "UI-ANG-25 B10.9 styles and behaviour" "$(section_body styles-and-behaviour)" "Styles are the Designer's, behaviour the Coder's. Feature components carry no styles."
assert_has "UI-ANG-16 B10.10 the linter config under .claude" "$(section_body linter)" 'The layer ships an extendable `eslint.boundaries` config under `.claude/`'
assert_has "UI-ANG-16 B10.10 every violation message names its rule" "$(section_body linter)" 'Every violation message names its rule.'
STRUCTURE="$(tr -d '\r' < "$LAYER/structure.md")"
assert_eq "UI-ANG-16 structure.md is unchanged: still the nine anchors only" "9" "$(printf '%s\n' "$STRUCTURE" | grep -c '^<!-- id: ' || true)"

INDEX="$(tr -d '\r' < "$LAYER/index.md")"
row() { printf '%s\n' "$INDEX" | grep "^| $1 | structure.md |" || true; }
assert_eq "UI-ANG-4 the index has three rows for structure.md" "3" "$(printf '%s\n' "$INDEX" | grep -c '^| \(coder\|reviewer\|tech-writer\) | structure.md |' || true)"
assert_eq "UI-ANG-17 the index has five rows in all" "5" "$(printf '%s\n' "$INDEX" | grep -c '^| \(coder\|reviewer\|tech-writer\) | ' || true)"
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

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: stack/angular requires stack/ui-web (resolves it and stack/ui, refuses dropping it), ships index.md and README.md, holds B1-B9 by anchor, routes the three roles, and is listed (cases A-D)"
