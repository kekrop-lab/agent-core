#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for `stack/ui/tooling/ui-linkage.cjs map` (agent-core Task #923; facts
# UI-LNK-10..14, UI-LNK-32 keys): the exact bytes of the linkage map of a fixture project, its determinism, what it
# does not judge, the composition rules (relative specifiers in the four import forms, the extension
# and index resolution, self-import, chains through undeclared files, barrels and cycles) and the malformed-spec
# refusal. Fixture projects come from tests/lib/ui-fixture.sh; the script runs against its
# WORKING-TREE copy.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and cmp on PATH; no network.
#
# Usage: sh tests/ui-linkage-map.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
UI="$REPO_ROOT/stack/ui/tooling/ui-linkage.cjs"

[ -f "$UI" ] || { echo "ERROR: ui-linkage.cjs not found at $UI" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v cmp >/dev/null 2>&1 || { echo "ERROR: cmp not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-linkage-map-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

. "$SCRIPT_DIR/lib/ui-fixture.sh"

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }

# runmap <root> <outfile>: stdout of `map` into <outfile>, sets RC
runmap() {
  RC=0
  node "$UI" --root "$1" map > "$2" 2> "$WORK_DIR/stderr" || RC=$?
}

# ---- A: the shape, byte for byte -------------------------------------------------------
R="$(new_root a-map)"
spec "$R" DS-FIELD-TEXT 3
spec "$R" DS-BUTTON 1
put "$R" src/ui/base/controls/ds-chip/design/z.css "x"
put "$R" src/ui/base/controls/ds-chip/design/ds-chip.json '{
  "level": "base", "id": "DS-CHIP", "version": 1, "sizes": [], "variants": [],
  "states": [{ "name": "default", "sample": "src/ui/base/controls/ds-button/design/samples/default.html" }],
  "events": [], "textSlots": [],
  "styles": ["src/ui/base/controls/ds-chip/design/z.css", "src/ui/base/controls/ds-button/design/ds-button.css"]
}'
put "$R" src/field/field-text.component.ts "// implements DS-FIELD-TEXT@3
export class FieldText {}"
put "$R" src/field/index.ts "export * from './field-text.component';"
put "$R" src/button/index.tsx "// implements DS-BUTTON@1
export const Button = () => null;"
put "$R" src/button/Button.tsx "// implements DS-BUTTON@1
export const B = 1;"
put "$R" src/form/lazy.ts "// implements DS-BUTTON@2
export const lazy = 1;"
put "$R" src/form/login-extra.js "// implements DS-FIELD-TEXT@3
module.exports = {};"
put "$R" src/form/helper.ts "import { Button } from '../button';
export const h = Button;"
put "$R" src/form/login.tsx "// implements DS-LOGIN@1
import {
  A,
  B
} from '../field/field-text.component';
import type { T } from '../field/field-text.component';
import { Button } from '../button';
import react from 'react';
import './side-effect';
import self from './login';
export * from './helper';
export { lazy } from './lazy';
const extra = require('./login-extra');
const later = () => import('./lazy');"

cat > "$WORK_DIR/expected-a.json" <<'EOF'
{
  "components": {
    "src/button/Button.tsx": {
      "composes": [],
      "implements": {
        "DS-BUTTON": 1
      }
    },
    "src/button/index.tsx": {
      "composes": [],
      "implements": {
        "DS-BUTTON": 1
      }
    },
    "src/field/field-text.component.ts": {
      "composes": [],
      "implements": {
        "DS-FIELD-TEXT": 3
      }
    },
    "src/form/lazy.ts": {
      "composes": [],
      "implements": {
        "DS-BUTTON": 2
      }
    },
    "src/form/login-extra.js": {
      "composes": [],
      "implements": {
        "DS-FIELD-TEXT": 3
      }
    },
    "src/form/login.tsx": {
      "composes": [
        "src/button/index.tsx",
        "src/field/field-text.component.ts",
        "src/form/lazy.ts",
        "src/form/login-extra.js"
      ],
      "implements": {
        "DS-LOGIN": 1
      }
    }
  },
  "elements": {
    "DS-BUTTON": {
      "components": [
        "src/button/Button.tsx",
        "src/button/index.tsx",
        "src/form/lazy.ts"
      ],
      "derived": [],
      "events": [
        {
          "meaning": "the user changed the text",
          "name": "change",
          "payload": "value"
        }
      ],
      "extends": null,
      "states": [
        {
          "name": "default",
          "sample": "src/ui/base/controls/ds-button/design/samples/default.html"
        }
      ],
      "styles": [
        "src/ui/base/controls/ds-button/design/ds-button.css"
      ],
      "textSlots": [
        {
          "name": "label",
          "purpose": "the caption"
        }
      ],
      "version": 1
    },
    "DS-CHIP": {
      "components": [],
      "derived": [],
      "events": [],
      "extends": null,
      "states": [
        {
          "name": "default",
          "sample": "src/ui/base/controls/ds-button/design/samples/default.html"
        }
      ],
      "styles": [
        "src/ui/base/controls/ds-button/design/ds-button.css",
        "src/ui/base/controls/ds-chip/design/z.css"
      ],
      "textSlots": [],
      "version": 1
    },
    "DS-FIELD-TEXT": {
      "components": [
        "src/field/field-text.component.ts",
        "src/form/login-extra.js"
      ],
      "derived": [],
      "events": [
        {
          "meaning": "the user changed the text",
          "name": "change",
          "payload": "value"
        }
      ],
      "extends": null,
      "states": [
        {
          "name": "default",
          "sample": "src/ui/base/controls/ds-field-text/design/samples/default.html"
        }
      ],
      "styles": [
        "src/ui/base/controls/ds-field-text/design/ds-field-text.css"
      ],
      "textSlots": [
        {
          "name": "label",
          "purpose": "the caption"
        }
      ],
      "version": 3
    }
  },
  "version": 1
}
EOF
runmap "$R" "$WORK_DIR/out-a1.json"
assert_eq "UI-LNK-10 map exit, although the tree holds a stale (DS-BUTTON@2) and an unknown (DS-LOGIN) declaration" "0" "$RC"
if cmp -s "$WORK_DIR/expected-a.json" "$WORK_DIR/out-a1.json"; then :; else
  fail "UI-LNK-10 UI-LNK-11 UI-LNK-12 UI-LNK-13 UI-LNK-14 map bytes" "differs from expected: $(node -e 'process.stdout.write(require("fs").readFileSync(process.argv[1],"utf8"))' "$WORK_DIR/out-a1.json")"
fi
runmap "$R" "$WORK_DIR/out-a2.json"
if cmp -s "$WORK_DIR/out-a1.json" "$WORK_DIR/out-a2.json"; then :; else
  fail "UI-LNK-10 equal trees give identical bytes" "two runs differ"
fi
assert_eq "UI-LNK-10 the output ends with exactly one newline" "1" "$(tail -c 2 "$WORK_DIR/out-a1.json" | wc -l | tr -d ' ')"
assert_eq "UI-LNK-11 an element nobody declares has an empty components array (DS-CHIP)" "[]" "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).elements["DS-CHIP"].components))' "$WORK_DIR/out-a1.json")"
assert_eq "UI-LNK-12 a file without a declaration has no entry (field/index.ts, form/helper.ts)" "0" "$(grep -c 'helper.ts\|field/index.ts' "$WORK_DIR/out-a1.json" || true)"

# ---- B: an empty tree -------------------------------------------------------------------
R="$(new_root b-empty)"
runmap "$R" "$WORK_DIR/out-b.json"
printf '{\n  "components": {},\n  "elements": {},\n  "version": 1\n}\n' > "$WORK_DIR/expected-b.json"
assert_eq "UI-LNK-10 empty tree exit" "0" "$RC"
if cmp -s "$WORK_DIR/expected-b.json" "$WORK_DIR/out-b.json"; then :; else
  fail "UI-LNK-10 empty tree map" "differs: $(cat "$WORK_DIR/out-b.json")"
fi

# ---- C: composition rules ---------------------------------------------------------------
R="$(new_root c-compose)"
put "$R" src/a.ts "// implements DS-X@1
import { b } from './b';
import './c';"
put "$R" src/b.ts "// implements DS-X@1
import { u } from './undeclared';"
put "$R" src/c.ts "// implements DS-X@1"
put "$R" src/undeclared.ts "import { a } from './d/index';
export const u = 1;"
put "$R" src/d/index.ts "// implements DS-X@1"
put "$R" src/e.ts "// implements DS-X@1
import { f } from './b.ts';
import { g } from '../outside';
const t = Array.from('./c');"
runmap "$R" "$WORK_DIR/out-c.json"
COMPOSES="$(node -e '
  const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const o = {};
  for (const [k, v] of Object.entries(m.components)) o[k] = v.composes;
  process.stdout.write(JSON.stringify(o));
' "$WORK_DIR/out-c.json")"
assert_eq "UI-LNK-13 a side-effect import composes (a.ts -> c.ts); a call spelled Array.from and a path leaving the root do not; the path as written does (e.ts -> b.ts); b.ts reaches d/index.ts through the undeclared helper" \
  '{"src/a.ts":["src/b.ts","src/c.ts"],"src/b.ts":["src/d/index.ts"],"src/c.ts":[],"src/d/index.ts":[],"src/e.ts":["src/b.ts"]}' "$COMPOSES"
assert_eq "UI-LNK-14 a chain through an undeclared helper is followed (b.ts -> undeclared.ts -> d/index.ts lists d/index.ts)" \
  '["src/d/index.ts"]' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components["src/b.ts"].composes))' "$WORK_DIR/out-c.json")"

# ---- C1: chains through files without a declaration (UI-LNK-13, UI-LNK-14) -----------------
R="$(new_root c1-chains)"
# a barrel: A imports ./index which re-exports B
put "$R" src/ui/A.ts "// implements DS-X@1
import { B } from './index';"
put "$R" src/ui/index.ts "export { B } from './B';"
put "$R" src/ui/B.ts "// implements DS-X@1"
# a chain through a wrapper outside the components directories and a scan-skipped file
put "$R" src/chain/Top.ts "// implements DS-X@1
import { w } from '../../lib/wrap';"
put "$R" lib/wrap.ts "import { s } from '../src/chain/skipped.stories';
export const w = s;"
put "$R" src/chain/skipped.stories.ts "import { d } from './Deep';
export const s = d;"
put "$R" src/chain/Deep.ts "// implements DS-X@1"
# a cycle of undeclared files, and a way back to the declaring file itself
put "$R" src/cyc/Start.ts "// implements DS-X@1
import { p } from './p';"
put "$R" src/cyc/p.ts "import { q } from './q';
import { Start } from './Start';"
put "$R" src/cyc/q.ts "import { p } from './p';
import { End } from './End';"
put "$R" src/cyc/End.ts "// implements DS-X@1"
# the walk stops at a declaring file: Entry lists Stop only, Stop lists Beyond
put "$R" src/stop/Entry.ts "// implements DS-X@1
import { s } from './Stop';"
put "$R" src/stop/Stop.ts "// implements DS-X@1
import { b } from './Beyond';"
put "$R" src/stop/Beyond.ts "// implements DS-X@1"
runmap "$R" "$WORK_DIR/out-c1.json"
assert_eq "UI-LNK-13 UI-LNK-14 barrel, wrapper outside the components directories, scan-skipped file, undeclared cycle (self edge ignored), stop at a declaring file" \
  '{"src/chain/Deep.ts":[],"src/chain/Top.ts":["src/chain/Deep.ts"],"src/cyc/End.ts":[],"src/cyc/Start.ts":["src/cyc/End.ts"],"src/stop/Beyond.ts":[],"src/stop/Entry.ts":["src/stop/Stop.ts"],"src/stop/Stop.ts":["src/stop/Beyond.ts"],"src/ui/A.ts":["src/ui/B.ts"],"src/ui/B.ts":[]}' \
  "$(node -e '
  const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const o = {};
  for (const [k, v] of Object.entries(m.components)) o[k] = v.composes;
  process.stdout.write(JSON.stringify(o));
' "$WORK_DIR/out-c1.json")"

# ---- C2: first declaration wins; an import in a comment counts ------------------------------
R="$(new_root c2)"
spec "$R" DS-A 2
put "$R" src/dup.ts "// implements DS-A@1
// implements DS-A@2
// import { x } from './target';"
put "$R" src/target.ts "// implements DS-A@2"
runmap "$R" "$WORK_DIR/out-c2.json"
assert_eq "UI-LNK-12 the same element declared twice in a file: implements keeps the first declaration in file order" \
  '{"DS-A":1}' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components["src/dup.ts"].implements))' "$WORK_DIR/out-c2.json")"
put "$R" src/odd.ts "// implements DS-X@03
// implements DS-Y@3.1
// implements DS-Z@7"
runmap "$R" "$WORK_DIR/out-c2.json"
assert_eq "UI-LNK-12 UI-LNK-16 a canonical integer is a JSON number, any other token is its text as written" \
  '{"DS-X":"03","DS-Y":"3.1","DS-Z":7}' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components["src/odd.ts"].implements))' "$WORK_DIR/out-c2.json")"
assert_eq "UI-LNK-12 the element's components list is unaffected by the duplicate" \
  '["src/dup.ts","src/target.ts"]' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).elements["DS-A"].components))' "$WORK_DIR/out-c2.json")"
assert_eq "UI-LNK-13 import-like text inside a comment counts: composes is an upper bound" \
  '["src/target.ts"]' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components["src/dup.ts"].composes))' "$WORK_DIR/out-c2.json")"

# composes of every component of a map file as one JSON object (sorted by path)
composes_of() {
  node -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const o = {};
    for (const [k, v] of Object.entries(m.components)) o[k] = v.composes;
    process.stdout.write(JSON.stringify(o));
  ' "$1"
}
decl() { printf '// implements DS-X@1\n%s' "${1:-}"; }

# ---- C3: relative resolution order, .js -> .ts, side-effect imports (UI-LNK-17, UI-LNK-13) --------
R="$(new_root c3-resolve)"
put "$R" src/r/A.ts "$(decl "import { b } from './B.js';
import { c } from './C.jsx';
import { d } from './D.mjs';
import { e } from './E.cjs';
import { f } from './dir';
import { g } from './L.js';
import { t } from './T.js';
import { x } from './X';
import { e2 } from './emptydir';
import data from './data.json';
import { nowhere } from './nowhere.js';")"
put "$R" src/r/B.ts "$(decl)"
put "$R" src/r/C.tsx "$(decl)"
put "$R" src/r/D.ts "$(decl)"
put "$R" src/r/E.ts "$(decl)"
put "$R" src/r/dir/index.ts "$(decl)"
put "$R" src/r/L.js "$(decl)"
put "$R" src/r/L.ts "$(decl)"
put "$R" src/r/T.tsx "$(decl)"
put "$R" src/r/X.ts "$(decl)"
put "$R" src/r/X.js "$(decl)"
put "$R" src/r/X/index.ts "$(decl)"
mkdir -p "$R/src/r/emptydir"
put "$R" src/r/data.json "{}"
# through barrels: a .js spelling and a side-effect import inside an undeclared file
put "$R" src/r/Top.ts "$(decl "import { h } from './Bar';
import './fx';
const t = import(\`./Tpl\`);
const u = import(\`./\${name}\`);")"
put "$R" src/r/Tpl.ts "$(decl)"
put "$R" src/r/Bar/index.ts "export * from './H.js';
import \"./side\";"
put "$R" src/r/Bar/H.ts "$(decl)"
put "$R" src/r/Bar/side.tsx "$(decl)"
put "$R" src/r/fx/index.js "import './P1';
import \"./P2\";"
put "$R" src/r/fx/P1.ts "$(decl)"
put "$R" src/r/fx/P2.ts "$(decl)"
runmap "$R" "$WORK_DIR/out-c3.json"
assert_eq "UI-LNK-17 map exit" "0" "$RC"
assert_eq "UI-LNK-17 as written, .js/.jsx/.mjs/.cjs reach .ts/.tsx, a directory reaches index, a literal .js wins over .ts, .ts wins over .js and a directory, a directory without index and a missing file are no edge" \
  '["src/r/B.ts","src/r/C.tsx","src/r/D.ts","src/r/E.ts","src/r/L.js","src/r/T.tsx","src/r/X.ts","src/r/dir/index.ts"]' \
  "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components["src/r/A.ts"].composes))' "$WORK_DIR/out-c3.json")"
assert_eq "UI-LNK-17 UI-LNK-13 UI-LNK-14 a .js spelling and a side-effect import inside a barrel, and a barrel of side-effect imports, are followed" \
  '[["src/r/Bar/H.ts","src/r/Bar/side.tsx"],["src/r/fx/P1.ts","src/r/fx/P2.ts"]]' \
  "$(node -e 'const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const t = m.components["src/r/Top.ts"].composes; process.stdout.write(JSON.stringify([t.filter((p) => p.startsWith("src/r/Bar/")), t.filter((p) => p.startsWith("src/r/fx/"))]))' "$WORK_DIR/out-c3.json")"
assert_eq "UI-LNK-13 a dynamic import of a template literal without substitution is an edge, one with a substitution is none (Top.ts -> Tpl.ts only)" \
  '["src/r/Bar/H.ts","src/r/Bar/side.tsx","src/r/Tpl.ts","src/r/fx/P1.ts","src/r/fx/P2.ts"]' \
  "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components["src/r/Top.ts"].composes))' "$WORK_DIR/out-c3.json")"

# ---- C4: tsconfig aliases (UI-LNK-18, UI-LNK-19, UI-LNK-20) -----------------------------------------
R="$(new_root c4-alias)"
spec "$R" DS-X 1
put "$R" tsconfig.json '// a tsconfig allows comments
{
  "compilerOptions": {
    /* baseUrl is the root */
    "baseUrl": ".",
    "paths": {
      "@ui/*": ["src/ui/*"],
      "@ui/special/*": ["src/special/*", "src/fallback/*"],
      "~exact": ["src/exact/index.ts"],
      "@twice/*/x/*": ["src/never/*"],
    },
  },
  "note": "http://not-a-comment",
}'
put "$R" src/ui/B.ts "$(decl)"
put "$R" src/special/S.ts "$(decl)"
put "$R" src/fallback/F.ts "$(decl)"
put "$R" src/exact/index.ts "$(decl)"
put "$R" src/never/n.ts "$(decl)"
put "$R" src/app/A.ts "$(decl "import { b } from '@ui/B';
import { s } from '@ui/special/S';
import { f } from '@ui/special/F';
import { x } from '~exact';
import { m } from 'src/ui/B';
import { n } from '@twice/a/x/n';
import react from 'react';
import { p } from '@scope/pkg';")"
# an alias through a barrel
put "$R" src/ui/index.ts "export * from '@ui/B';"
put "$R" src/app/ViaBarrel.ts "$(decl "import { b } from '../ui';")"
runmap "$R" "$WORK_DIR/out-c4.json"
assert_eq "UI-LNK-19 UI-LNK-18 a tsconfig with comments, trailing commas and // inside a string is read" "0" "$RC"
assert_eq "UI-LNK-19 longest prefix wins, targets are tried in order, an exact pattern and baseUrl resolve; a pattern with two stars is ignored" \
  '["src/exact/index.ts","src/fallback/F.ts","src/special/S.ts","src/ui/B.ts"]' \
  "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components["src/app/A.ts"].composes))' "$WORK_DIR/out-c4.json")"
assert_eq "UI-LNK-20 a package name, a scoped package and an unmapped specifier are never followed (no edge to anything for react, @scope/pkg)" "0" "$(grep -c 'react\|scope' "$WORK_DIR/out-c4.json" || true)"
assert_eq "UI-LNK-19 UI-LNK-13 an alias inside a barrel is followed" '["src/ui/B.ts"]' \
  "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components["src/app/ViaBarrel.ts"].composes))' "$WORK_DIR/out-c4.json")"
node "$UI" --root "$R" check > "$WORK_DIR/out-c4-check" 2>&1 || true
assert_eq "UI-LNK-20 check is unaffected by an alias or package specifier (OK line)" "ui-linkage: OK (1 elements, 7 components)" "$(cat "$WORK_DIR/out-c4-check")"

# no baseUrl: a paths target is relative to the tsconfig that sets it; a configured tsconfig location
R="$(new_root c4-nobase)"
put "$R" .claude/ui-linkage.json '{ "tsconfig": "cfg/tsconfig.app.json" }'
put "$R" cfg/tsconfig.app.json '{ "compilerOptions": { "paths": { "@a/*": ["../src/a/*"] } } }'
put "$R" tsconfig.json '{ "compilerOptions": { "paths": { "@a/*": ["nowhere/*"] } } }'
put "$R" src/a/Dep.ts "$(decl)"
put "$R" src/User.ts "$(decl "import { d } from '@a/Dep';")"
runmap "$R" "$WORK_DIR/out-c4b.json"
assert_eq "UI-LNK-18 UI-LNK-19 the configured tsconfig is read instead of tsconfig.json; without baseUrl a target is relative to the file setting paths" \
  '{"src/User.ts":["src/a/Dep.ts"],"src/a/Dep.ts":[]}' "$(composes_of "$WORK_DIR/out-c4b.json")"

# extends chain: relative only, nearest wins, paths replaced whole, values relative to the setting file, cycles end
R="$(new_root c4-extends)"
put "$R" tsconfig.json '{ "extends": ["@tsconfig/node16/tsconfig.json", "./conf/base"], "compilerOptions": { "paths": { "@y/*": ["y/*"] } } }'
put "$R" conf/base.json '{ "extends": "./loop.json", "compilerOptions": { "baseUrl": "../src", "paths": { "@x/*": ["x/*"] } } }'
put "$R" conf/loop.json '{ "extends": "./base.json", "compilerOptions": { "baseUrl": "../nowhere" } }'
put "$R" src/x/X.ts "$(decl)"
put "$R" src/y/Y.ts "$(decl)"
put "$R" src/User.ts "$(decl "import { y } from '@y/Y';
import { x } from '@x/X';")"
runmap "$R" "$WORK_DIR/out-c4c.json"
assert_eq "UI-LNK-19 the nearest paths replace the inherited ones whole (@x/ is gone), baseUrl comes from the extended file relative to it, a non-relative extends is ignored, a cycle ends" \
  '{"src/User.ts":["src/y/Y.ts"],"src/x/X.ts":[],"src/y/Y.ts":[]}' "$(composes_of "$WORK_DIR/out-c4c.json")"

# UI-LNK-22: a matching key whose targets all fail falls through to baseUrl; target order; exact key first
R="$(new_root c4-fall)"
put "$R" tsconfig.json '{ "compilerOptions": { "baseUrl": "src", "paths": {
  "*": ["types/*"],
  "@o/*": ["a/*", "b/*"],
  "@e/x": ["e/exact.ts"],
  "@e/x*": ["e/pat/*"],
  "@e/*": ["e/pat/*"]
} } }'
put "$R" src/ui/B.ts "$(decl)"
put "$R" src/types/T.ts "$(decl)"
put "$R" src/T.ts "$(decl)"
put "$R" src/a/X.ts "$(decl)"
put "$R" src/b/X.ts "$(decl)"
put "$R" src/b/Y.ts "$(decl)"
put "$R" src/e/exact.ts "$(decl)"
put "$R" src/e/pat/index.ts "$(decl)"
put "$R" src/e/pat/z.ts "$(decl)"
put "$R" src/FromStar.ts "$(decl "import { b } from 'ui/B';
import { t } from 'T';")"
put "$R" src/Order.ts "$(decl "import { x } from '@o/X';
import { y } from '@o/Y';")"
put "$R" src/Exact.ts "$(decl "import { x } from '@e/x';")"
put "$R" src/Pat.ts "$(decl "import { z } from '@e/z';")"
runmap "$R" "$WORK_DIR/out-c4d.json"
COMP="$(composes_of "$WORK_DIR/out-c4d.json")"
assert_eq "UI-LNK-22 the star pattern matches every bare specifier but its target does not exist: baseUrl is tried next (ui/B -> src/ui/B.ts); a target that resolves wins over baseUrl (T -> src/types/T.ts, not src/T.ts)" \
  '["src/types/T.ts","src/ui/B.ts"]' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(process.argv[1])["src/FromStar.ts"]))' "$COMP")"
assert_eq "UI-LNK-22 targets are tried in the order written (a/X before b/X), a later target resolves when the first fails (b/Y)" \
  '["src/a/X.ts","src/b/Y.ts"]' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(process.argv[1])["src/Order.ts"]))' "$COMP")"
assert_eq "UI-LNK-22 an exact key beats a pattern that is as long (@e/x* and @e/*)" \
  '["src/e/exact.ts"]' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(process.argv[1])["src/Exact.ts"]))' "$COMP")"
assert_eq "UI-LNK-22 a pattern resolves what no exact key names" \
  '["src/e/pat/z.ts"]' "$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(process.argv[1])["src/Pat.ts"]))' "$COMP")"

# UI-LNK-19: a backslash in baseUrl, a paths target and an extends value is a separator
R="$(new_root c4-backslash)"
put "$R" tsconfig.json '{ "extends": ".\\conf\\base.json", "compilerOptions": { "paths": { "@u/*": ["ui\\*"] } } }'
put "$R" conf/base.json '{ "compilerOptions": { "baseUrl": "..\\src" } }'
put "$R" src/ui/B.ts "$(decl)"
put "$R" src/User.ts "$(decl "import { b } from '@u/B';")"
runmap "$R" "$WORK_DIR/out-c4e.json"
assert_eq "UI-LNK-19 backslashes in extends, baseUrl and a paths target are read as slashes" \
  '{"src/User.ts":["src/ui/B.ts"],"src/ui/B.ts":[]}' "$(composes_of "$WORK_DIR/out-c4e.json")"

# UI-LNK-21: one specifier pass and one resolution per file and specifier, however many components reach a barrel
R="$(new_root c5-calls)"
node -e '
  const fs = require("fs"), path = require("path");
  const root = process.argv[1];
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  let barrel = "";
  for (let i = 0; i < 40; i++) {
    fs.writeFileSync(path.join(root, "src", "C" + i + ".ts"), "// implements DS-X@1\nimport { x } from \"./index\";\nimport \"./helper\";\n");
    barrel += "export * from \"./C" + i + "\";\nexport * from \"./helper\";\n";
  }
  fs.writeFileSync(path.join(root, "src", "index.ts"), barrel);
  fs.writeFileSync(path.join(root, "src", "helper.ts"), "export * from \"./index\";\n");
' "$R"
CALLS="$(node -e '
  const ui = require(process.argv[1]);
  const root = process.argv[2];
  const inner = ui.makeResolver(root, { baseUrl: null, patterns: [] });
  const seen = new Map();
  const resolve = (f, s) => { const k = f + "|" + s; seen.set(k, (seen.get(k) || 0) + 1); return inner(f, s); };
  const comps = ui.loadComponents(root, { components: ["src"] }, resolve);
  process.stdout.write(comps.size + " " + Math.max(...seen.values()) + " " + seen.size);
' "$UI" "$R")"
assert_eq "UI-LNK-21 every (file, specifier) pair is resolved exactly once: 40 components, max calls per pair 1, 40*2 component pairs + 41 barrel pairs + 1 helper pair" "40 1 122" "$CALLS"

# errors: exit 2 naming the file
R="$(new_root c4-errors)"
spec "$R" DS-X 1
put "$R" src/a.ts "$(decl)"
put "$R" .claude/ui-linkage.json '{ "tsconfig": "missing.json" }'
RC=0; node "$UI" --root "$R" check > "$WORK_DIR/o" 2> "$WORK_DIR/e" || RC=$?
assert_eq "UI-LNK-18 a tsconfig key naming a missing file exits 2" "2" "$RC"
case "$(cat "$WORK_DIR/e")" in *missing.json*) ;; *) fail "UI-LNK-18 the message names the file" "$(cat "$WORK_DIR/e")" ;; esac
put "$R" .claude/ui-linkage.json '{ "tsconfig": 5 }'
RC=0; node "$UI" --root "$R" map > "$WORK_DIR/o" 2> "$WORK_DIR/e" || RC=$?
assert_eq "UI-LNK-18 a tsconfig key of the wrong type exits 2" "2" "$RC"
rm -f "$R/.claude/ui-linkage.json"
put "$R" tsconfig.json '{ "compilerOptions": '
RC=0; node "$UI" --root "$R" check > "$WORK_DIR/o" 2> "$WORK_DIR/e" || RC=$?
assert_eq "UI-LNK-18 an unparseable default tsconfig exits 2" "2" "$RC"
case "$(cat "$WORK_DIR/e")" in *tsconfig.json*) ;; *) fail "UI-LNK-18 the message names the unparseable file" "$(cat "$WORK_DIR/e")" ;; esac
put "$R" tsconfig.json '{ "extends": "./broken" }'
put "$R" broken.json '[1,'
RC=0; node "$UI" --root "$R" map > "$WORK_DIR/o" 2> "$WORK_DIR/e" || RC=$?
assert_eq "UI-LNK-18 an unparseable extended file exits 2" "2" "$RC"
case "$(cat "$WORK_DIR/e")" in *broken.json*) ;; *) fail "UI-LNK-18 the message names the extended file" "$(cat "$WORK_DIR/e")" ;; esac
rm -f "$R/tsconfig.json" "$R/broken.json"
RC=0; node "$UI" --root "$R" check > "$WORK_DIR/o" 2> "$WORK_DIR/e" || RC=$?
assert_eq "UI-LNK-18 a missing default tsconfig.json is no error" "0" "$RC"

# ---- C5: the walk is linear (UI-LNK-21) ---------------------------------------------------------------
# 1500 components import one barrel that re-exports all of them: quadratic work took minutes. The elapsed
# time is measured by node itself; the bound is generous for a loaded runner, far below the quadratic cost.
R="$(new_root c5-large)"
spec "$R" DS-X 1
node -e '
  const fs = require("fs"), path = require("path");
  const root = process.argv[1], n = Number(process.argv[2]);
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  let barrel = "";
  for (let i = 0; i < n; i++) {
    fs.writeFileSync(path.join(root, "src", "C" + i + ".ts"), "// implements DS-X@1\nimport { x } from \"./index\";\nexport const c" + i + " = 1;\n");
    barrel += "export * from \"./C" + i + "\";\n";
  }
  fs.writeFileSync(path.join(root, "src", "index.ts"), barrel);
' "$R" 1500
TIMING="$(node -e '
  const t0 = Date.now();
  const r = require("child_process").spawnSync(process.execPath, [process.argv[1], "--root", process.argv[2], "check"], { encoding: "utf8" });
  process.stdout.write(r.status + " " + (Date.now() - t0) + " " + r.stdout.trim());
' "$UI" "$R")"
set -- $TIMING
assert_eq "UI-LNK-21 check of a 1500-component tree through one barrel: exit and output" "0 ui-linkage: OK (1 elements, 1500 components)" "$1 $3 $4 $5 $6 $7 $8"
[ "$2" -lt 40000 ] || fail "UI-LNK-21 a 1500-component barrel tree finishes in linear time" "took $2 ms"
echo "ui-linkage-map: large barrel check took $2 ms" >&2
R="$(new_root c5-medium)"
node -e '
  const fs = require("fs"), path = require("path");
  const root = process.argv[1], n = 200;
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  let barrel = "";
  for (let i = 0; i < n; i++) {
    fs.writeFileSync(path.join(root, "src", "C" + i + ".ts"), "// implements DS-X@1\nimport { x } from \"./index\";\n");
    barrel += "export * from \"./C" + i + "\";\n";
  }
  fs.writeFileSync(path.join(root, "src", "index.ts"), barrel);
' "$R"
runmap "$R" "$WORK_DIR/out-c5.json"
assert_eq "UI-LNK-21 map of a 200-component barrel tree: every component composes the other 199, never itself" "199 199 0" \
  "$(node -e 'const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).components; const l = Object.values(m).map((c) => c.composes.length); process.stdout.write(Math.min(...l) + " " + Math.max(...l) + " " + (m["src/C7.ts"].composes.includes("src/C7.ts") ? 1 : 0))' "$WORK_DIR/out-c5.json")"

# ---- D: a malformed spec ----------------------------------------------------------------
R="$(new_root d-malformed)"
spec "$R" DS-OK 1
put "$R" "$(edir DS-BAD)/design/ds-bad.json" '{ "level": "base" }'
put "$R" src/s.ts "// implements DS-BAD@1"
runmap "$R" "$WORK_DIR/out-d.json"
assert_eq "UI-LNK-10 UI-LNK-9 malformed spec: exit" "1" "$RC"
assert_eq "UI-LNK-10 UI-LNK-9 malformed spec: only the MALFORMED lines, no JSON" "MALFORMED $(epass DS-BAD): missing required key \"id\"" "$(cat "$WORK_DIR/out-d.json")"

# ---- E: a layout block with an empty builtFrom (UI-STP-5, UI-STR-18) --------------------
R="$(new_root e-layout-block)"
block_spec "$R" DS-STACK 1 "[]"
runmap "$R" "$WORK_DIR/out-e.json"
assert_eq "UI-STP-5 UI-STR-18 map exit on a tree with a block whose builtFrom is empty" "0" "$RC"
assert_eq "UI-STP-5 UI-STR-18 the block is an element of the map" '["DS-STACK"]' "$(node -e 'process.stdout.write(JSON.stringify(Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).elements)))' "$WORK_DIR/out-e.json")"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "$FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: ui-linkage map - the exact bytes of a fixture map (element entries with sorted styles and components, component entries with implements and composes), identical bytes on a rerun, exit 0 despite stale and unknown declarations, the empty map, composition through the four import forms with extension and index resolution chains through barrels, helpers and scan-skipped files with cycles, and the MALFORMED refusal without JSON"
