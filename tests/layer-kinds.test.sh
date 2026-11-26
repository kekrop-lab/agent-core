#!/bin/sh
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the layer-declared `kind::` values (Task #927, Issue #920): a stack layer adds kinds in the
# `kinds` key of its manifest stack/<layer>/layer.json, and every reader of `kind::` accepts the core kinds
# plus the kinds of the SELECTED layers, never a list of its own. Fast node-level cases against a fixture
# layer kind `design` (follows `feature`, route tech-writer then coder), plus one real bootstrap run and one
# provisioning dry run.
#
# Cases:
#   A  bootstrap: a valid kind installs with its layer; a colliding or invalid one is refused before
#      anything is written (VEN-KIND-6, VEN-KIND-7, VEN-KIND-12)
#   B  the manifest reader: every refusal cause of the `kinds` block, entry and field, the collision
#      sources, the route check against core + layer roles (VEN-KIND-1, -2, -3, -6, -7)
#   C  the accepted set: core + selected layers only, from the one reader, in a consumer and in a source
#      tree; a broken or unselected manifest contributes nothing (VEN-KIND-8)
#   D  policy: validateKind / validateLabelSet refuse an undeclared kind naming where kinds are declared;
#      the followed kind; the tool parameter description is generated; no layer kind = no change
#      (VEN-KIND-9, VEN-KIND-10, VEN-KIND-12, MCP-POL-9)
#   E  labels_ensure creates the layer kind label with its description, only while the layer is selected,
#      and a second run creates nothing (VEN-KIND-11); the provisioning script lists it (VEN-KIND-11)
#   F  the docs layer decides by the followed kind: the Facts admission into ready, the handoff warnings
#      and the merge gate legs (VEN-KIND-4, VEN-KIND-5, MCP-MR-16)
#   G  the three item tools advertise the accepted set in their `kind` parameter description (VEN-KIND-10)
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/coreutils.list
# (job tests-core-coreutils). The shell part is POSIX, but the bootstrap and provisioning scripts it runs need
# bash. Needs git and node on PATH; no network.
#
# Usage: sh tests/layer-kinds.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/vendoring, docs/mcp):
#   VEN-KIND-1 — the optional `kinds` key; an absent or empty one declares nothing; core kinds are never declared
#   VEN-KIND-2 — entry fields name, follows, route, description; foreign keys neither an error nor interpreted
#   VEN-KIND-3 — a route element is a role of the project: core, or declared by a selected layer
#   VEN-KIND-4 — a layer kind follows exactly one core kind, which selects its doc-first behaviour
#   VEN-KIND-5 — the followed kind has effect only while the docs layer is on
#   VEN-KIND-6 — an invalid kinds block, entry or field is refused before anything is written
#   VEN-KIND-7 — a kind name already taken is refused before anything is written
#   VEN-KIND-8 — the accepted set is core + selected layers, read from one place
#   VEN-KIND-9 — a kind outside the accepted set is refused, naming where kinds are declared
#   VEN-KIND-10 — item tools accept a layer kind only while its layer is selected
#   VEN-KIND-11 — label provisioning creates a kind label for every accepted kind
#   VEN-KIND-12 — no layer kind: the accepted set, labels, descriptions and bootstrap output are unchanged
#   VEN-KIND-13 — every refusal and warning about an undeclared kind lists the accepted set and names where kinds are declared
#   MCP-POL-9 — the core kinds are accepted in every project; the accepted set is listed in the descriptions
#   MCP-MR-16 — the doc-first gate takes the kind of the branch's Task; a layer kind selects the legs it follows
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-kinds-test.$$)"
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

# ---- A: bootstrap against a fixture source ---------------------------------------------------------
SRC="$WORK_DIR/src"
make_role_source "$SRC"

# mk_kind_layer <name> <json>: a layer directory holding one manifest.
mk_kind_layer() {
  mkdir -p "$SRC/stack/$1"
  printf '%s\n' "$2" > "$SRC/stack/$1/layer.json"
  printf '# note\n' > "$SRC/stack/$1/note.md"
}
mk_kind_layer kindok '{"kinds":[{"name":"design","follows":"feature","route":["tech-writer","coder"],"description":"UI design work","futureKey":1}],"futureTopKey":["x"]}'
mk_kind_layer kindclash '{"kinds":[{"name":"bug","follows":"bug","route":["coder"]}]}'
mk_kind_layer kinddup '{"kinds":[{"name":"design","follows":"chore","route":["coder"]}]}'
mk_kind_layer kindroute '{"kinds":[{"name":"routed","follows":"chore","route":["coder","ghost"]}]}'
mk_kind_layer kindfollows '{"kinds":[{"name":"orphan","follows":"design","route":["coder"]}]}'
mk_kind_layer kindshape '{"kinds":{"name":"design"}}'
mk_kind_layer kindnone '{"kinds":[]}'
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "kind layers"

new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
run() {
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$2" --tag HEAD --source "$SRC" 2>&1)" || RC=$?
}

# Bootstrap is slow (minutes on a loaded machine): two real runs only -- one valid layer kind, one refused
# collision. Every other refusal is asserted on the preflight step bootstrap runs first (cases B6, node part).
new_target ok
run "$T" "core,tooling,stack/kindok"
assert_eq "A1 a valid kind installs" "0" "$RC"
assert_eq "A1 the manifest is vendored with the layer" "yes" "$(exists "$T/.claude/stack/kindok/layer.json")"
OK_TARGET="$T"

new_target clash
run "$T" "core,tooling,stack/kindclash"
assert_eq "A3 a manifest declaring a core kind is refused" "1" "$RC"
assert_has "A3 the message names the kind and the core owner" "$OUT" 'kind name "bug" declared by stack/kindclash/layer.json collides with the core kind of the same name'
assert_eq "A3 nothing was written" "no" "$(exists "$T/.claude")"

# ---- E (script part): the provisioning script lists the layer kind ----------------------------------
PROV_SCRIPT="$REPO_ROOT/tooling/provision-tracker.sh"
PROV_OUT="$(bash "$PROV_SCRIPT" --project 1 --host http://example.invalid --dry-run --project-dir "$OK_TARGET" 2>&1)" || fail "E1 dry run" "exit non-zero: $PROV_OUT"
assert_has "E1 the layer kind label is planned with its description" "$PROV_OUT" "CREATE : kind::design (#34495E) - UI design work"
assert_has "E1 the core kinds are planned too" "$PROV_OUT" "CREATE : kind::change "
mkdir -p "$WORK_DIR/plain-project"
PROV_BASE="$(bash "$PROV_SCRIPT" --project 1 --host http://example.invalid --dry-run --project-dir "$WORK_DIR/plain-project" 2>&1)" || fail "E2 dry run" "exit non-zero"
assert_lacks "E2 a project without layer kinds plans no layer kind (VEN-KIND-12)" "$PROV_BASE" "kind::design"
assert_has "E2 and the same core set" "$PROV_BASE" "CREATE : kind::chore "

# ---- B-G: node-level cases ---------------------------------------------------------------------------
cat > "$WORK_DIR/runner.cjs" <<'EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const REPO = process.env.REPO_ROOT;
const WORK = process.env.WORK_DIR;
const SRC = process.env.SRC_REPO;
const lr = require(path.join(REPO, 'tooling', 'layer-roles.cjs'));
const policy = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'policy.cjs'));
const labels = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'labels.cjs'));
const factsLayer = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'tools', 'lib', 'facts-layer.cjs'));
const handoffWarn = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'tools', 'lib', 'handoff-doc-first-warnings.cjs'));
const gate = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'tools', 'lib', 'doc-first-gate.cjs'));
const core = policy.KIND_VALUES;

const failures = [];
function check(name, cond, detail) {
  if (!cond) failures.push(`FAIL [${name}]: ${detail === undefined ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}
function throwsWith(name, fn, re) {
  try {
    fn();
  } catch (e) {
    check(name, re.test(e.message), e.message);
    return;
  }
  check(name, false, 'did not throw');
}

const DESIGN = { name: 'design', follows: 'feature', route: ['tech-writer', 'coder'], description: 'UI design work' };
function manifest(kinds, extra) {
  return JSON.stringify(Object.assign({ kinds }, extra || {}));
}

// A consumer project: <dir>/.claude/instructions.yml (# layers: line) + vendored manifests.
function consumer(name, layersLine, manifests) {
  const dir = path.join(WORK, name);
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'instructions.yml'), `# layers: ${layersLine}\n`);
  for (const [layer, text] of Object.entries(manifests)) {
    fs.mkdirSync(path.join(dir, '.claude', layer), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', layer, 'layer.json'), text);
  }
  return dir;
}

// ---- B: the manifest reader ----------------------------------------------------------------------
check('B0 an absent kinds key declares nothing', lr.validateKinds('stack/x', '{}', core).length === 0);
check('B0 an empty array declares nothing', lr.validateKinds('stack/x', '{"kinds":[]}', core).length === 0);
const parsed = lr.validateKinds('stack/x', manifest([Object.assign({ foreign: 1 }, DESIGN)]), core);
check('B1 a valid entry is read', parsed.length === 1 && parsed[0].name === 'design' && parsed[0].follows === 'feature' && parsed[0].route.join() === 'tech-writer,coder' && parsed[0].description === 'UI design work', parsed);
check('B1 a foreign key is neither an error nor interpreted', !('foreign' in parsed[0]));
check('B1 description is optional', lr.validateKinds('stack/x', manifest([{ name: 'a', follows: 'chore', route: ['coder'] }]), core)[0].description === null);
const cases = [
  ['not valid JSON', '{ nope', /stack\/x\/layer\.json: not valid JSON/],
  ['top level not an object', '[]', /the top level must be a JSON object/],
  ['kinds not an array', '{"kinds":"design"}', /"kinds" must be an array of kind entries/],
  ['entry not an object', '{"kinds":["design"]}', /kind entry #1 must be a JSON object/],
  ['missing name', manifest([{ follows: 'chore', route: ['coder'] }]), /kind entry #1 lacks the required field "name"/],
  ['missing follows', manifest([{ name: 'a', route: ['coder'] }]), /kind entry #1 lacks the required field "follows"/],
  ['missing route', manifest([{ name: 'a', follows: 'chore' }]), /kind entry #1 lacks the required field "route"/],
  ['bad name', manifest([{ name: 'Bad_Name', follows: 'chore', route: ['coder'] }]), /field "name" \("Bad_Name"\) must match/],
  ['follows not core', manifest([{ name: 'a', follows: 'design', route: ['coder'] }]), /kind entry "a" field "follows" \("design"\) must be one of the core kinds/],
  ['follows not a string', manifest([{ name: 'a', follows: ['chore'], route: ['coder'] }]), /field "follows"/],
  ['route empty', manifest([{ name: 'a', follows: 'chore', route: [] }]), /kind entry "a" field "route" must be a non-empty array of role names/],
  ['route not array', manifest([{ name: 'a', follows: 'chore', route: 'coder' }]), /field "route" must be a non-empty array/],
  ['route element not a name', manifest([{ name: 'a', follows: 'chore', route: ['coder', 3] }]), /field "route" must be a non-empty array/],
  ['description empty', manifest([{ name: 'a', follows: 'chore', route: ['coder'], description: '' }]), /field "description" must be a non-empty string/],
];
for (const [label, text, re] of cases) throwsWith(`B2 refused: ${label}`, () => lr.validateKinds('stack/x', text, core), re);

const e = (layer, name, route) => ({ layer, entries: [{ layer, name, follows: 'chore', route: route || ['coder'], description: null }] });
throwsWith('B3 a core kind is refused', () => lr.checkKindCollisions(core, [e('stack/a', 'change')]), /kind name "change" declared by stack\/a\/layer\.json collides with the core kind of the same name/);
throwsWith('B3 a second layer is refused naming both', () => lr.checkKindCollisions(core, [e('stack/a', 'design'), e('stack/b', 'design')]), /declared by stack\/b\/layer\.json collides with the kind declared by stack\/a\/layer\.json/);
throwsWith('B3 two entries of one layer are refused', () => lr.checkKindCollisions(core, [{ layer: 'stack/a', entries: [e('stack/a', 'x').entries[0], e('stack/a', 'x').entries[0]] }]), /kind name "x" declared by stack\/a\/layer\.json collides with the kind declared by stack\/a\/layer\.json/);
lr.checkKindCollisions(core, [e('stack/a', 'design'), e('stack/b', 'translation')]);
throwsWith('B4 a route element that is no role is refused', () => lr.checkKindRoutes(['coder'], [e('stack/a', 'x', ['coder', 'ghost'])]), /kind entry "x" field "route" names "ghost"/);
lr.checkKindRoutes(['coder', 'designer'], [e('stack/a', 'x', ['designer', 'coder', 'designer'])]);

// The core declaration read as text (bootstrap runs layer-roles alone from the tag) equals the module's own.
check('B5 parseCoreKinds reads the one declaration', lr.parseCoreKinds(fs.readFileSync(path.join(REPO, 'tooling', 'mcp-gitlab', 'policy.cjs'), 'utf8')).join() === core.join());
throwsWith('B5 a missing declaration is refused', () => lr.parseCoreKinds('const KIND_VALUES = someFunction();'), /cannot read the core kinds/);

// preflight against the fixture source: the same checks, on the tag's tree
const pre = (layers) => spawnSync(process.execPath, [path.join(REPO, 'tooling', 'layer-roles.cjs'), 'preflight', '--source', SRC, '--tag', 'HEAD', '--layers', layers], { encoding: 'utf8' });
check('B6 preflight accepts a valid kind', pre('core,tooling,stack/kindok').status === 0);
check('B6 preflight refuses a collision', pre('core,tooling,stack/kindok,stack/kinddup').status === 1);
check('B6 preflight ignores a colliding layer that is not selected', pre('core,tooling,stack/kinddup').status === 0);
check('B6 an empty kinds array installs (VEN-KIND-12)', pre('core,tooling,stack/kindnone').status === 0);
const preErr = (layers) => pre(layers).stderr;
check('B6 two layers declaring one kind: both manifests named', /kind name "design" declared by stack\/kinddup\/layer\.json collides with the kind declared by stack\/kindok\/layer\.json/.test(preErr('core,tooling,stack/kindok,stack/kinddup')), preErr('core,tooling,stack/kindok,stack/kinddup'));
check('B6 a core kind is refused', /collides with the core kind of the same name/.test(preErr('core,tooling,stack/kindclash')));
check('B6 an unknown route role is refused naming layer, entry, field', /stack\/kindroute\/layer\.json: kind entry "routed" field "route" names "ghost"/.test(preErr('core,tooling,stack/kindroute')), preErr('core,tooling,stack/kindroute'));
check('B6 a follows that is no core kind is refused', /kind entry "orphan" field "follows" \("design"\) must be one of the core kinds/.test(preErr('core,tooling,stack/kindfollows')));
check('B6 a kinds value that is no array is refused', /stack\/kindshape\/layer\.json: "kinds" must be an array of kind entries/.test(preErr('core,tooling,stack/kindshape')));

// ---- C: the accepted set -------------------------------------------------------------------------
const sel = consumer('c-sel', 'core,tooling,stack/ui', { 'stack/ui': manifest([DESIGN]) });
const unsel = consumer('c-unsel', 'core,tooling', { 'stack/ui': manifest([DESIGN]) });
const broken = consumer('c-broken', 'core,tooling,stack/ui', { 'stack/ui': '{ nope' });
const plain = consumer('c-plain', 'core,tooling', {});
check('C1 selected layer: core + its kinds', policy.acceptedKinds(sel).join() === core.concat('design').join(), policy.acceptedKinds(sel));
check('C2 unselected layer is never read', policy.acceptedKinds(unsel).join() === core.join());
check('C3 a broken manifest contributes nothing (fails closed)', policy.acceptedKinds(broken).join() === core.join());
check('C4 no layers: exactly the core kinds (VEN-KIND-12)', policy.acceptedKinds(plain).join() === core.join());
check('C4 a directory with no .claude at all', policy.acceptedKinds(path.join(WORK, 'nonexistent')).join() === core.join());
check('C5 layerKinds carries follows and route', policy.layerKinds(sel)[0].follows === 'feature' && policy.layerKinds(sel)[0].route.length === 2);


// ---- D: policy -----------------------------------------------------------------------------------
check('D1 a layer kind is accepted while its layer is selected', policy.validateKind('design', sel).ok === true);
const refused = policy.validateKind('design', unsel);
check('D2 the same kind is refused when the layer is not selected', refused.ok === false && refused.rule === 'kind', refused);
check('D2 the refusal lists the accepted set', refused.allowed.join() === core.join() && refused.reason.includes(core.join(', ')), refused);
check('D2 the refusal says where kinds are declared', /core declaration \(chore, feature, bug, change\)/.test(refused.reason) && /"kinds" key of a selected layer's stack\/<layer>\/layer\.json/.test(refused.reason), refused.reason);
check('D3 a core kind is accepted in every project', core.every((k) => policy.validateKind(k, plain).ok && policy.validateKind(k, sel).ok));
check('D4 effectiveKind: a layer kind is its followed kind', policy.effectiveKind('design', sel) === 'feature');
check('D4 effectiveKind: a core kind follows itself', core.every((k) => policy.effectiveKind(k, plain) === k));
check('D4 effectiveKind: an undeclared kind has none (fail closed)', policy.effectiveKind('design', unsel) === null && policy.effectiveKind('nope', sel) === null);
check('D4 effectiveKindOfLabel', policy.effectiveKindOfLabel('kind::design', sel) === 'feature' && policy.effectiveKindOfLabel('kind::design', unsel) === null && policy.effectiveKindOfLabel('status::ready', sel) === null);

const setOk = policy.validateLabelSet('task', ['kind::design', 'repo::a', 'status::ready'], sel);
check('D5 a full label set with a selected layer kind passes', setOk.ok === true, setOk);
const setBad = policy.validateLabelSet('task', ['kind::design', 'repo::a', 'status::ready'], unsel);
check('D6 a full label set with an undeclared kind is refused', setBad.ok === false && setBad.violations.some((v) => v.rule === 'kind-declared' && /core declaration/.test(v.detail)), setBad);
const setTwo = policy.validateLabelSet('task', ['kind::design', 'kind::bug', 'repo::a', 'status::ready'], sel);
check('D7 exactly one kind still holds', setTwo.ok === false && setTwo.violations.some((v) => v.rule === 'exactly-one-kind'), setTwo);
check('D8 a core-kind label set is unchanged', policy.validateLabelSet('task', ['kind::chore', 'repo::a', 'status::ready'], plain).ok === true);

check('D9 description without layer kinds is the one of a project without layer handling (VEN-KIND-12)', policy.kindParamDescription(plain) === 'One of the portable kind:: values (chore/feature/bug/change).', policy.kindParamDescription(plain));
check('D9 description with a layer kind lists the accepted set', policy.kindParamDescription(sel) === 'One of the accepted kind:: values (chore/feature/bug/change/design).', policy.kindParamDescription(sel));

// the item tools refuse an undeclared kind before any network call, in the project they run in
const cwd = process.cwd();
const createTool = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'tools', 'work-item-create.cjs'));
const updateTool = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'tools', 'work-item-update.cjs'));
const siblingTool = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'tools', 'sibling-issue-create.cjs'));
const text = (res) => (res && res.content && res.content[0] && res.content[0].text) || '';
const createArgs = { type: 'Task', title: 't', kind: 'design', status: 'status::backlog', dependsOn: [], summary: 's\n\n## Done when\n\nx', summaryLanguage: 'en', english: 's\n\n## Done when\n\nx' };
async function toolRefusals() {
  try {
    process.chdir(unsel);
    // sibling_issue_create checks the caller's role first (Architect-only); the kind check follows it.
    process.env.MCP_GITLAB_ROLE = 'architect';
    let res = await createTool.handler(createArgs);
    check('D10 work_item_create refuses an unselected layer kind', res.isError === true && /core declaration/.test(text(res)) && /layer\.json/.test(text(res)), text(res));
    res = await updateTool.handler({ iid: 1, kind: 'design' });
    check('D10 work_item_update refuses an unselected layer kind', res.isError === true && /core declaration/.test(text(res)), text(res));
    res = await siblingTool.handler({ targetPath: 'g/p', kind: 'design', title: 't', english: 'e' });
    check('D10 sibling_issue_create refuses an unselected layer kind', res.isError === true && /core declaration/.test(text(res)), text(res));
  } finally {
    process.chdir(cwd);
  }
}

// ---- E: label provisioning -----------------------------------------------------------------------
function fakeLabelClient(existingNames) {
  const posts = [];
  return {
    posts,
    async rest(req) {
      if (req.method === 'GET') return { json: existingNames.map((name) => ({ name })), headers: { 'x-next-page': '' } };
      posts.push(req.body);
      return { json: {} };
    },
  };
}
async function labelCases() {
  const allCore = labels.MANDATORY_LABEL_NAMES.slice();
  let client = fakeLabelClient(allCore);
  let report = await labels.ensureLabels(client, 1, { projectDir: sel });
  check('E2 a missing layer kind label is created, nothing else', report.created.join() === 'kind::design' && client.posts.length === 1, report);
  check('E2 it carries the manifest description', client.posts[0].description === 'UI design work' && /^#[0-9A-Fa-f]{6}$/.test(client.posts[0].color), client.posts[0]);
  client = fakeLabelClient(allCore.concat('kind::design'));
  report = await labels.ensureLabels(client, 1, { projectDir: sel });
  check('E3 a run with nothing absent changes nothing', report.created.length === 0 && client.posts.length === 0, report);
  client = fakeLabelClient(allCore);
  report = await labels.ensureLabels(client, 1, { projectDir: unsel });
  check('E4 a layer that is not selected gets no label (VEN-KIND-11)', report.created.length === 0 && client.posts.length === 0, report);
  client = fakeLabelClient(allCore.concat('kind::design'));
  report = await labels.ensureLabels(client, 1, { projectDir: unsel });
  check('E4 and an existing one is never touched', client.posts.length === 0, report);
  client = fakeLabelClient([]);
  report = await labels.ensureLabels(client, 1, { projectDir: plain });
  check('E5 core kinds are created in every project, as before', ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change'].every((n) => report.created.includes(n)), report);
  const noDesc = consumer('e-nodesc', 'core,tooling,stack/ui', { 'stack/ui': manifest([{ name: 'design', follows: 'chore', route: ['coder'] }]) });
  check('E6 a kind without description gets a default one', labels.layerKindLabelSpecs(noDesc)[0].description.includes('stack/ui'), labels.layerKindLabelSpecs(noDesc));
}

// ---- F: the docs layer decides by the followed kind ----------------------------------------------
function recordingClient(handlers) {
  const calls = [];
  return {
    calls,
    async rest(req) {
      calls.push(`${req.method} ${req.path}`);
      for (const [re, fn] of handlers) if (re.test(req.path)) return fn(req);
      const err = new Error('not found');
      err.statusCode = 404;
      throw err;
    },
  };
}
async function docsCases() {
  const withKind = (follows) => consumer(`f-${follows}`, 'core,tooling,stack/ui', { 'stack/ui': manifest([{ name: 'design', follows, route: ['coder'] }]) });
  const prevCwd = process.cwd();
  try {
    // Facts admission into ready: bug / change need Facts, a chore or feature does not
    process.chdir(withKind('bug'));
    let client = recordingClient([]);
    let r = await factsLayer.checkAdmission(client, 1, 'main', { iid: 5, to: 'status::ready', kindLabel: 'kind::design', facts: null });
    check('F1 a kind following bug is admitted like a bug (the corpus is read)', client.calls.length > 0 && r.ok === true && r.layerActive === false, { r, calls: client.calls });
    // with the layer on and no Facts, the follower of bug is refused naming its own label
    const docsCfg = { json: {}, text: JSON.stringify({ docsPaths: ['docs'], testPaths: ['tests'], lockPath: 'docs/facts.lock' }) };
    const lockTxt = { json: {}, text: JSON.stringify({ version: 1, facts: {}, tests: {} }) };
    client = recordingClient([[/docs-facts\.json/, () => docsCfg], [/facts\.lock/, () => lockTxt]]);
    r = await factsLayer.checkAdmission(client, 1, 'main', { iid: 5, to: 'status::ready', kindLabel: 'kind::design', facts: null });
    check('F2 a follower of bug without Facts is refused into ready', r.ok === false && /kind::design requires a Facts field/.test(r.reason || ''), r);

    process.chdir(withKind('feature'));
    client = recordingClient([]);
    r = await factsLayer.checkAdmission(client, 1, 'main', { iid: 5, to: 'status::ready', kindLabel: 'kind::design', facts: null });
    check('F3 a kind following feature needs no Facts (nothing is read)', r.ok === true && r.applies === false && client.calls.length === 0, { r, calls: client.calls });

    process.chdir(unsel);
    client = recordingClient([]);
    r = await factsLayer.checkAdmission(client, 1, 'main', { iid: 5, to: 'status::ready', kindLabel: 'kind::design', facts: null });
    check('F4 an undeclared kind is refused into ready, naming where kinds are declared', r.ok === false && /core declaration/.test(r.reason || ''), r);
    r = await factsLayer.checkAdmission(client, 1, 'main', { iid: 5, to: 'status::impl', kindLabel: 'kind::design', facts: null });
    check('F4 only the move into ready is judged', r.ok === true && r.applies === false, r);

    // handoff warnings: the early doc-first check runs for the followers of change/feature only
    process.chdir(withKind('feature'));
    client = recordingClient([[/merge_requests$/, () => ({ json: [], headers: { 'x-next-page': '' } })]]);
    let w = await handoffWarn.docFirstWarnings({ client, projectId: 1, iid: 5, labelTitles: ['kind::design', 'status::impl'] });
    check('F5 a follower of feature gets the early check (the MR list is read)', client.calls.some((c) => /merge_requests/.test(c)) && w.length === 0, { w, calls: client.calls });
    process.chdir(withKind('chore'));
    client = recordingClient([]);
    w = await handoffWarn.docFirstWarnings({ client, projectId: 1, iid: 5, labelTitles: ['kind::design'] });
    check('F6 a follower of chore gets none', w.length === 0 && client.calls.length === 0, { w, calls: client.calls });
    process.chdir(unsel);
    w = await handoffWarn.docFirstWarnings({ client, projectId: 1, iid: 5, labelTitles: ['kind::design'] });
    check('F7 an undeclared kind is a visible warning, not silence', w.length === 1 && w[0].rule === 'kind-declared' && /core declaration/.test(w[0].reason), w);

    // merge gate: MCP-MR-16 — the legs of the followed kind
    const mr = { source_branch: 'task/5-x', target_branch: 'main', sha: 'h1', changes_count: '0', diff_refs: { head_sha: 'h1', base_sha: 'b1' } };
    const gateClient = (labelsOfTask) => recordingClient([
      // The gate resolves the target tip (the docs config there names the requirements package; this one has none).
      [/repository\/branches\/main$/, () => ({ json: { name: 'main', commit: { id: 't1' } } })],
      [/docs-facts\.json/, () => docsCfg],
      [/facts\.lock/, () => lockTxt],
      [/\/issues\/5$/, () => ({ json: { labels: labelsOfTask, description: '' } })],
      [/\/merge_requests\/\d+\/commits/, () => ({ json: [], headers: { 'x-next-page': '' } })],
      // Task #1162: the gate reads the MR's changed paths from the paginated MR diffs, then re-reads the MR to confirm its head.
      [/\/merge_requests\/9\/diffs/, () => ({ json: [], headers: { 'x-next-page': '' } })],
      [/\/merge_requests\/9$/, () => ({ json: { diff_refs: { head_sha: 'h1' } } })],
    ]);
    const legsOf = async (dir, labelsOfTask) => {
      process.chdir(dir);
      return gate.evaluateDocFirstLegs({ client: gateClient(labelsOfTask), projectId: 1, mr, mrIid: 9, naming: {} });
    };
    const rulesActive = (legs) => legs.filter((l) => !l.result.notApplicable).map((l) => l.result.rule).sort().join();
    const asFeature = await legsOf(path.join(WORK, 'f-feature'), ['kind::design', 'repo::a']);
    const realFeature = await legsOf(plain, ['kind::feature', 'repo::a']);
    check('F8 the gate resolves a layer kind (no branch refusal)', asFeature[0].result.ok === true && asFeature[0].result.mode === 'feature', asFeature[0]);
    check('F8 a follower of feature gets exactly the legs of a feature (MCP-MR-16)', rulesActive(asFeature) === rulesActive(realFeature), { asFeature: rulesActive(asFeature), realFeature: rulesActive(realFeature) });
    const asBug = await legsOf(path.join(WORK, 'f-bug'), ['kind::design', 'repo::a']);
    const realBug = await legsOf(plain, ['kind::bug', 'repo::a']);
    check('F9 a follower of bug gets exactly the legs of a bug', rulesActive(asBug) === rulesActive(realBug) && rulesActive(asBug) !== rulesActive(asFeature), { asBug: rulesActive(asBug), realBug: rulesActive(realBug) });
    const undeclared = await legsOf(unsel, ['kind::design', 'repo::a']);
    check('F10 a Task of a layer kind that is not selected is refused', undeclared[0].result.ok === false && /core declaration/.test(undeclared[0].result.reason), undeclared[0]);
    const none = await legsOf(sel, ['kind::nope', 'repo::a']);
    check('F11 a kind declared nowhere is refused', none[0].result.ok === false, none[0]);
    const listsAccepted = (reason, accepted) => accepted.every((k) => reason.includes(k)) && /core declaration/.test(reason) && /layer.json/.test(reason);
    check('F12 VEN-KIND-13: a deselected layer kind is refused with the core set only', listsAccepted(undeclared[0].result.reason, core) && undeclared[0].result.reason.includes('accepted: chore, feature, bug, change)'), undeclared[0].result.reason);
    const noKind = await legsOf(sel, ['repo::a']);
    const fix = noKind[0].result.reason;
    check('F13 VEN-KIND-13: the unresolved-kind refusal lists the accepted set incl. the selected layer kind and where kinds are declared', noKind[0].result.ok === false && listsAccepted(fix, core.concat('design')), fix);
    check('F13 and carries no hand-written kind list', !fix.includes('feature, bug, chore or change'), fix);
    check('F14 VEN-KIND-13: the same refusal in a project without layer kinds lists the core set only', !(await legsOf(plain, ['repo::a']))[0].result.reason.includes('design'));
    const ready = await factsLayer.checkAdmission(recordingClient([]), 1, 'main', { iid: 5, to: 'status::ready', kindLabel: 'kind::design', facts: null });
    check('F15 VEN-KIND-13: the admission refusal lists the accepted set and where kinds are declared', ready.ok === false && listsAccepted(ready.reason, core) && ready.reason.includes('accepted:'), ready.reason);
  } finally {
    process.chdir(prevCwd);
  }
}

// ---- G: tool parameter descriptions are generated from the accepted set --------------------------
function descriptionsIn(dir) {
  const code =
    "const p=require('path');const r=process.argv[1];" +
    "const out={};for(const t of ['work-item-create','work-item-update','sibling-issue-create']){" +
    "out[t]=require(p.join(r,'tooling','mcp-gitlab','tools',t+'.cjs')).inputSchema.properties.kind.description;}" +
    'process.stdout.write(JSON.stringify(out));';
  return JSON.parse(execFileSync(process.execPath, ['-e', code, REPO], { cwd: dir, encoding: 'utf8' }));
}
function descriptionCases() {
  const withLayer = descriptionsIn(sel);
  const without = descriptionsIn(plain);
  for (const t of Object.keys(withLayer)) {
    check(`G1 ${t}: the description lists the layer kind`, withLayer[t] === 'One of the accepted kind:: values (chore/feature/bug/change/design).', withLayer[t]);
    check(`G2 ${t}: no layer kind, the description is unchanged (VEN-KIND-12)`, without[t] === 'One of the portable kind:: values (chore/feature/bug/change).', without[t]);
  }
}

(async () => {
  await toolRefusals();
  await labelCases();
  await docsCases();
  descriptionCases();
  if (failures.length > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.exit(1);
  }
  caseGuard.reached();
})().catch((err) => {
  process.stderr.write(`runner crashed: ${err && err.stack ? err.stack : err}\n`);
  process.exit(2);
});
EOF
mkdir -p "$WORK_DIR/node"
RC=0
NODE_OUT="$(REPO_ROOT="$REPO_ROOT" WORK_DIR="$WORK_DIR/node" SRC_REPO="$SRC" node "$WORK_DIR/runner.cjs" 2>&1)" || RC=$?
if [ "$RC" -ne 0 ]; then fail "B-G node cases" "exit $RC: $NODE_OUT"; fi

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: layer kinds are declared in a manifest, validated before install, accepted only while the layer is selected, provisioned as labels and judged by the followed kind (cases A-G)"
