#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the design merge request checklist of the `stack/ui` layer: the reviewer index row and the
# `review-diff` section of stack/ui/design.md. Node-level, no bootstrap run (the one real install is
# tests/ui-designer-install.test.sh, which checks the row and the section land in a consumer), no network.
#
#   A  exactly one reviewer row for design.md, on-demand, its trigger names kind::design, its anchor exists
#   B  the section holds the write-set item first, then each checklist item, then the inline-finding rule
#   C  the row and the section live in the layer only: no core file and no other layer carries them
#   D  a real bootstrap with the layer installs .claude/stack/ui/index.md and design.md; the same bootstrap
#      with `core,tooling` (stack/ui present in the source, not selected) installs neither
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/core.list.
# Needs bash, git and node on PATH.
#
# Usage: bash tests/ui-design-review.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/ui/designer.md):
#   UI-DSG-24 — one reviewer row routes a kind::design merge request to review-diff; the write-set check stays first
#   UI-DSG-25 — the checklist checks the state matrix, the tokens and the accessibility
#   UI-DSG-26 — the checklist checks the element tags, the estimate, the screen coverage and the version linkage
#   UI-DSG-27 — the checklist checks that baselines change only in the design Task and come from the CI artifact
#   UI-DSG-28 — a failed checklist item is an ordinary inline finding of the merge request
#   UI-DSG-29 — the checklist checks the accessibility rules in every state and palette, with a logical keyboard order and visible focus
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-design-review-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# D: two real bootstrap runs from one scratch source (the working-tree copy of core/, tooling/ and stack/ui).
SRC="$WORK_DIR/src"
mkdir -p "$SRC/stack"
cp -R "$REPO_ROOT/core" "$SRC/core"
cp -R "$REPO_ROOT/tooling" "$SRC/tooling"
cp -R "$REPO_ROOT/stack/ui" "$SRC/stack/ui"
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid \
  GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "fixture source"
for variant in with without; do
  T="$WORK_DIR/consumer-$variant"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
  LAYERS="core,tooling"
  [ "$variant" = with ] && LAYERS="core,tooling,stack/ui"
  RC=0
  OUT="$(bash "$REPO_ROOT/bootstrap.sh" --target "$T" --layers "$LAYERS" --tag HEAD --source "$SRC" 2>&1)" || RC=$?
  if [ "$RC" -ne 0 ]; then
    printf '%s\n' "$OUT" | tail -n 30
    echo "FAIL: ui-design-review.test.sh (bootstrap $variant exit $RC)"
    exit 1
  fi
done

cat > "$WORK_DIR/harness.cjs" <<'JS'
'use strict';
const fs = require('fs');
const path = require('path');

const [, , repoRoot, work] = process.argv;
const LAYER = path.join(repoRoot, 'stack', 'ui');
const failures = [];
let cases = 0;
function check(label, ok, detail) {
  cases++;
  if (!ok) failures.push(`FAIL [${label}]: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8').replace(/\r\n/g, '\n');

// ---- A: the row ----
const rows = read(LAYER, 'index.md').split('\n').filter((l) => /^\|/.test(l)).slice(2).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const rr = rows.filter((r) => r[0] === 'reviewer' && r[1] === 'design.md');
check('UI-DSG-24 exactly one reviewer row routes to design.md', rr.length === 1, rows);
check('UI-DSG-24 the row is on-demand and its trigger names kind::design', rr.length === 1 && rr[0][2].startsWith('on-demand:') && rr[0][2].includes('kind::design'), rr);
check('UI-DSG-24 the row routes to design.md#review-diff', rr.length === 1 && rr[0][2].includes('design.md#review-diff'), rr);
const doc = read(LAYER, 'design.md');
check('UI-DSG-24 the anchor review-diff exists once', doc.split('<!-- id: review-diff -->').length === 2, 'anchor');

// ---- B: the checklist ----
const section = doc.split('<!-- id: review-diff -->')[1] || '';
const items = section.split('\n').filter((l) => /^\d+\. /.test(l));
const first = items[0] || '';
check('UI-DSG-24 the write-set item is the first item', /^1\. \*\*Write set\.\*\*/.test(first), first);
check('UI-DSG-24 it keeps the diff-inside-the-allowed-write-set check', /every path the merge request touches lies inside the Designer's allowed write set/.test(first), first);
check('UI-DSG-24 it names the style layer, the design directory and the palette directory', ['style layer', 'design directory', 'palette directory'].every((w) => first.includes(w)), first);
check('UI-DSG-24 it names the shell writes the hook does not judge', /shell command/.test(first), first);
const need = [
  ['UI-DSG-25', 'state matrix: states', /state matrix/i, /empty, loading and error/],
  ['UI-DSG-25', 'state matrix: overflow, permissions, locales, breakpoints', /overflow/, /permission level/, /each locale/, /each breakpoint/],
  ['UI-DSG-25', 'operability of each interaction the Task names, an untriggerable one fails', /Operability/, /interaction the Task's requirements name is operable in the mockup/, /cannot be triggered in the mockup is a failed item/],
  ['UI-DSG-25', 'tokens only, no raw value', /design token/, /raw value/],
  ['UI-DSG-29', 'accessibility in every state and each palette', /every state of the state matrix/, /not in one state or one palette only/, /WCAG AA in every state and in each palette of the project/],
  ['UI-DSG-29', 'keyboard reach and use in a logical order', /reached and used with the keyboard alone, in a logical order/],
  ['UI-DSG-29', 'visible focus in every state that can take it', /focus is visible in every state that can take it/],
  ['UI-DSG-29', 'a rule failing in any state or palette fails the item', /fails in any state or palette is a failed item/],
  ['UI-DSG-26', 'data-ds on palette instances', /`data-ds`/],
  ['UI-DSG-26', 'the estimate is committed and current', /ui-estimate\.cjs/, /design directory/, /current/],
  ['UI-DSG-26', 'screen coverage', /every screen fact the Task names/],
  ['UI-DSG-26', 'version bump with linkage check result', /version bump/, /ui-linkage\.cjs check/],
  ['UI-DSG-26', 'DEBT lines accepted, every other line of the linkage check a failed item', /accepts the `DEBT` lines/, /`STALE`, `NEWER`, `UNKNOWN`, `NEAR-MISS`, `MALFORMED`\) is a failed item/],
  ['UI-DSG-27', 'baselines only in the design Task, from the CI artifact', /baseline/i, /design Task/, /job artifact/, /Designer's machine/],
  ['UI-DSG-28', 'a failed item is an ordinary inline finding', /failed item is an ordinary inline finding/],
];
for (const [id, label, ...res] of need) {
  check(`${id} the checklist covers ${label}`, res.every((re) => re.test(section)), res.filter((re) => !re.test(section)).map(String));
}
check('UI-DSG-25 the matrix, token and accessibility items come after the write-set item', items.length >= 4, items);
check('UI-DSG-28 the checklist adds no verdict, label or step of its own', /adds no verdict, label or step of its own/.test(section), section);

// ---- C: layer only ----
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const outside = [path.join(repoRoot, 'core')]
  .concat(fs.readdirSync(path.join(repoRoot, 'stack')).filter((d) => d !== 'ui').map((d) => path.join(repoRoot, 'stack', d)))
  .flatMap((d) => walk(d, []))
  .filter((f) => /design\.md#review-diff|id: review-diff/.test(fs.readFileSync(f, 'utf8')));
check('UI-DSG-24 no core file and no other layer carries the row or the section', outside.length === 0, outside);

check('UI-DSG-25 the operability item is item 3, right after the state matrix', /^3\. \*\*Operability\.\*\*/.test(items[2] || ''), items[2]);
check('UI-DSG-29 the accessibility item is item 5, after the state matrix, the operability and the tokens', /^5\. \*\*Accessibility\.\*\*/.test(items[4] || ''), items[4]);

// ---- D: installed with the layer, absent without it (real bootstrap runs) ----
const installed = (variant, f) => fs.existsSync(path.join(work, `consumer-${variant}`, '.claude', 'stack', 'ui', f));
for (const f of ['index.md', 'design.md']) {
  check(`UI-DSG-24 installed with the layer: .claude/stack/ui/${f}`, installed('with', f), f);
  check(`UI-DSG-24 absent without the layer: .claude/stack/ui/${f}`, !installed('without', f), f);
}
check('UI-DSG-24 the installed review-diff section is the one of the source', read(work, 'consumer-with', '.claude', 'stack', 'ui', 'design.md').includes(section), 'section');
check('UI-DSG-24 without the layer no installed file carries the review-diff anchor', !walk(path.join(work, 'consumer-without', '.claude'), []).some((f) => /id: review-diff/.test(fs.readFileSync(f, 'utf8'))), 'without');

if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(`${cases} cases`);
JS

OUT="$(node "$WORK_DIR/harness.cjs" "$REPO_ROOT" "$WORK_DIR" 2>&1)" && RC=0 || RC=$?
if [ "$RC" -ne 0 ]; then
  echo "$OUT"
  echo "FAIL: ui-design-review.test.sh"
  exit 1
fi
echo "OK: ui-design-review.test.sh -- $OUT (UI-DSG-24, UI-DSG-25, UI-DSG-26, UI-DSG-27, UI-DSG-28, UI-DSG-29)"
