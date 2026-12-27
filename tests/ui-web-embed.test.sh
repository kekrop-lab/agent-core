#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the instances of other elements in the samples of `stack/ui-web` (agent-core Task #1229; facts UI-WEB-3, UI-WEB-150 to
# UI-WEB-187, UI-DSG-60 to UI-DSG-63): tooling/ui-web-embed.cjs run in process on a fixture project of neutral elements (a button, a
# field, a zone with a slot, a card that embeds a button, a badge, a page, a screen and a layout) with no Storybook, no browser and no
# framework module in it at all. It covers an instance as the sample of its element for a state, text and attribute overrides, slot
# fills, instances nested through fills and through the samples of other elements, parent classes and their ownership, every finding
# (EMBED-UNKNOWN-ELEMENT, -UNKNOWN-STATE, -NO-TARGET, -NO-SLOT, -CYCLE, -FOREIGN-CLASS, -STRAY-CLASS, -SOURCE-UNPARSABLE, -UNPARSABLE) with
# the instance left untouched, extensions, `--only`, `--elements`, idempotence, the check against the refresh, the debt line, the exit
# codes through the real command line, nothing written on exit 2, the config without the key `embedCleanup`, and the text the Designer
# reads. The cases live in tests/lib/ui-web-embed-cases.cjs. The attributes an instance owns, declared by the sample with `data-ds-attr`
# (Task #1242), have their own file, tests/lib/ui-web-embed-attr-cases.cjs; how the reader spells a read with CSS escapes and unusual white
# space (UI-WEB-261, UI-WEB-265) is in tests/lib/ui-web-css-escape-cases.cjs. The white space of HTML in the marks, the id, the state and the
# class of an instance is in tests/lib/ui-web-embed-html-whitespace-cases.cjs. The path scope of `convert` (Task #1294, UI-WEB-320 to
# UI-WEB-328) is in tests/lib/ui-web-embed-convert-scope-cases.cjs. The judgement of the declarations of every sample with no instance
# that reads it (Task #1302) is in tests/lib/ui-web-embed-sample-attr-cases.cjs.
# Two states of one element that differ only at places an instance owns (Task #1315, UI-WEB-390 to UI-WEB-394) are in
# tests/lib/ui-web-embed-indistinct-cases.cjs. The slot of a nested instance that the sample of an element fills itself, `data-ds-closed-slot` (Task #1318,
# UI-WEB-397 to UI-WEB-406, UI-WEB-419, UI-DSG-83 to UI-DSG-85, UI-DSG-89), is in tests/lib/ui-web-embed-closed-slot-cases.cjs, as are the marks of
# the nested instances inside its fill, which stay marks of the element, told by their node (Task #1322, UI-WEB-430 to UI-WEB-436, UI-DSG-91 to UI-DSG-93).
# The attribute that the expansion of an instance writes where that instance stands below the slot of an unmarked copy that another instance passes
# through (UI-WEB-427) is in tests/lib/ui-web-embed-closed-slot-nested-cases.cjs.
# The match of a copy at a closed slot, with or without the attribute and the records that the expansion writes there (Task #1335, UI-WEB-442 to
# UI-WEB-447, UI-DSG-96), is in tests/lib/ui-web-embed-closed-slot-convert-cases.cjs.
# A `data-ds-slot` on a plain element inside a closed fill, a slot of the element told by its node (Task #1361, UI-WEB-499 to UI-WEB-508, UI-DSG-115 to
# UI-DSG-118), is in tests/lib/ui-web-embed-plain-slot-cases.cjs.
# An empty `template` with a slot name, a node slot whose default is nothing (Task #1362, UI-WEB-511 to UI-WEB-524, UI-DSG-119 to UI-DSG-123), is in
# tests/lib/ui-web-embed-template-slot-cases.cjs.
# The same attribute at a node outside the own element of the sample it stands in, in the fill of a layout instance (Task #1336, UI-WEB-427), is in
# tests/lib/ui-web-embed-closed-slot-fill-cases.cjs.
# The invariant of `convert`, that `check --release` reports nothing new after it, with the names of marks across states and the withheld ones (Task #1434,
# UI-WEB-585 to UI-WEB-590, UI-DSG-140), is in tests/lib/ui-web-embed-convert-invariant-cases.cjs.
# The order of the inference of the marks against the copies nested in a copy (Task #1326) is in
# tests/lib/ui-web-embed-convert-nested-order-cases.cjs; a nested copy that only a combination of states matches (Task #1327) is in
# tests/lib/ui-web-embed-convert-nested-combination-cases.cjs.
# The reason of an unmatched copy, the nearest difference before the dropped state and the two class lists of `root class` (Task #1435, UI-WEB-595 to
# UI-WEB-597, UI-DSG-142, UI-DSG-143), is in tests/lib/ui-web-embed-convert-reason-cases.cjs.
# The line numbers `convert` prints, those of the file as it was on disk when the run began (Task #1439, UI-WEB-205, UI-WEB-207), are in
# tests/lib/ui-web-embed-convert-lines-cases.cjs.
# An instance of a combination of states whose text mark inside a closed fill holds the value of the instance, written by `refresh` and read back by `convert` (Task #1360,
# UI-WEB-194, UI-WEB-434, UI-WEB-461), is in tests/lib/ui-web-embed-convert-closed-combination-cases.cjs.
# The owned attributes that a nested instance outside every slot fill passes through to the composite that embeds it (Task #1338, UI-WEB-453 to
# UI-WEB-457, UI-DSG-100, UI-DSG-101) are in tests/lib/ui-web-embed-nested-attr-cases.cjs.
# The optional text-valued attribute, a `<name>@<attr>` entry on an element whose sample lacks `<attr>` (Task #1340, UI-WEB-464 to UI-WEB-470,
# UI-DSG-104), is in tests/lib/ui-web-embed-optional-attr-cases.cjs.
# The nodes a state inserts or changes compared as the expansion of an instance writes them, and the state dropped for a copy no set matches
# (Task #1339, UI-WEB-458 to UI-WEB-463, UI-DSG-102) are in tests/lib/ui-web-embed-convert-marked-insert-cases.cjs.
# A copy that holds the records of its expansion at its inner nodes (Task #1349, UI-WEB-459) is in tests/lib/ui-web-embed-convert-copy-records-cases.cjs.
# The text entries and owned attributes inside an own fill of a nested instance (Task #1348, UI-WEB-471 to UI-WEB-476, UI-DSG-106) are in
# tests/lib/ui-web-embed-convert-fill-places-cases.cjs.
# The key `ownedAttributes` of a passport (Task #1436, UI-WEB-603 to UI-WEB-610, UI-DSG-144, UI-DSG-145) is in
# tests/lib/ui-web-embed-owned-attributes-cases.cjs; the key is read and judged in tests/lib/ui-entities-cases.cjs.
# The custom properties an instance owns in `style` (Task #1314, UI-WEB-380 to UI-WEB-388, UI-PAL-17, UI-PAL-18) are in
# tests/lib/ui-web-embed-style-cases.cjs.
# The root tag an instance owns (Task #1319, UI-WEB-407 to UI-WEB-418, UI-PAL-19, UI-PAL-20, UI-DSG-86 to UI-DSG-88) is in
# tests/lib/ui-web-embed-tags-cases.cjs; the list `ownedTags` of a passport is read and judged in tests/lib/ui-entities-cases.cjs.
# That tag at a nested root inside the fill of a closed slot (Task #1337, UI-WEB-448 to UI-WEB-452, UI-DSG-98, UI-DSG-99) is in
# tests/lib/ui-web-embed-closed-tags-cases.cjs.
# The node slot, `data-ds-slot` on the root of a nested instance whose element marks no slot of that name, the whole nested node being the default that an
# instance replaces with one element of its own (Task #1353, UI-WEB-485 to UI-WEB-492, UI-DSG-110 to UI-DSG-112), is in
# tests/lib/ui-web-embed-node-slot-cases.cjs.
# The node slot inside an own fill of a nested instance, an instance filling it at its place, `convert` matching a copy there (Task #1354, UI-WEB-493 to
# UI-WEB-498, UI-DSG-113, UI-DSG-114), is in tests/lib/ui-web-embed-node-slot-own-fill-cases.cjs.
# The instance of a combination of states whose closed fill holds a nested instance that one state turns off (Task #1363, UI-WEB-224, UI-WEB-432) is in
# tests/lib/ui-web-embed-combination-nested-cases.cjs.
# The own element of a sample inside the slot fill of a stage instance, never judged as an unmarked copy (Task #1359, UI-WEB-152, UI-WEB-175), is in
# tests/lib/ui-web-embed-own-in-fill-cases.cjs.
# The order of the attributes of a start tag in `convert`, a set compared and written in the order of the expansion (Task #1352, UI-WEB-479 to
# UI-WEB-484, UI-DSG-108, UI-DSG-109), is in tests/lib/ui-web-embed-convert-attr-order-cases.cjs.
# The record of the fill of a node slot or a template slot, `data-ds-fill` (Task #1364, UI-WEB-525 to UI-WEB-534, UI-DSG-124 to UI-DSG-127), is in
# tests/lib/ui-web-embed-fill-record-cases.cjs.
# The marks that the lines `EMBED-STATE-INDISTINCT` and `EMBED-DRIFT` name and the `EMBED-NESTED-STATE` line of `refresh` (Task #1462, UI-WEB-665 to
# UI-WEB-669, UI-DSG-150, UI-DSG-151) are in tests/lib/ui-web-embed-mark-hints-cases.cjs.
# The states with an unusable sample named in the reason `no state matches` of `convert` (Task #1351, UI-WEB-205, UI-DSG-67) are in
# tests/lib/ui-web-embed-convert-unusable-reason-cases.cjs.
# An instance that names a state its element drops with `dropStates` (Task #1325, UI-WEB-441, UI-PAL-22, UI-PAL-24, UI-PAL-27) is in
# tests/lib/ui-web-embed-drop-cases.cjs; the key is read and judged in tests/lib/ui-entities-cases.cjs.
#
# Places nested inside a place the neutral form empties, and the exit status 3 of an unexpected exception (Task #1447, UI-WEB-612, UI-WEB-613), are in
# tests/lib/ui-web-embed-nested-places-cases.cjs. The sample that the line of such an exception names in each phase of the three commands is in
# tests/lib/ui-web-embed-phase-exception-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-embed.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-embed.cjs" ] || { echo "ERROR: ui-web-embed.cjs not found" >&2; exit 1; }

node "$SCRIPT_DIR/lib/ui-web-embed-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-combine-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-combine-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-marked-insert-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-copy-records-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-fill-places-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-scope-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-nested-order-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-attr-order-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-unusable-reason-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-reason-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-lines-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-nested-combination-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-closed-combination-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-check-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-invariant-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-attr-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-nested-attr-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-sample-attr-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-owned-attributes-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-indistinct-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-drop-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-optional-attr-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-closed-slot-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-combination-nested-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-closed-slot-nested-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-closed-slot-convert-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-closed-slot-fill-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-plain-slot-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-template-slot-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-style-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-tags-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-closed-tags-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-node-slot-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-node-slot-own-fill-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-mark-hints-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-fill-record-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-own-in-fill-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-css-escape-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-cost-ratio-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-convert-scale-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-lineof-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-lone-cr-html-lines-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-nested-places-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-embed-phase-exception-cases.cjs"
exec node "$SCRIPT_DIR/lib/ui-web-embed-html-whitespace-cases.cjs"
