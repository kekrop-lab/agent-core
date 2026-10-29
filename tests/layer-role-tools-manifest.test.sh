#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Table-driven oracle for the `tools` key of a layer role's manifest entry (stack/<name>/layer.json): its
# syntax, its resolution to a tool set, and every refusal of the bootstrap preflight. Node-level against the
# WORKING-TREE tooling/layer-roles.cjs, plus the preflight CLI and one real `bootstrap.sh` refusal run (which
# stops at the preflight, before anything is written) against a fixture source repository.
#
# Facts covered:
#   MCP-LROLE-1  `tools` is an optional object with the optional keys like / add / remove; an empty object is
#                valid; an entry without `tools` declares no write tool
#   MCP-LROLE-2  the declared set is the base set of `like`, plus `add`, minus `remove`; a read tool in `add`
#                is no new grant
#   MCP-LROLE-3  every refusal, naming the layer, the entry, the key and the offending name: a non-object, an
#                unknown key, a `like` that is not a core role other than the Architect (a layer role is never
#                a base), a malformed `add` / `remove`, a tool no registered module carries, an `add` of an
#                Architect-only tool, a `remove` outside the write tools of the base
#   VEN-ROLE-3   the optional `tools` key of an entry
#   VEN-ROLE-4   the keys the role mechanism does not own still reach the consumer unchanged
#   VEN-ROLE-5   the refusal stops the run before anything is written, the target untouched
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core CI job (POSIX tools
# only). Needs bash, git, node, tar on PATH; no network.
#
# Usage: bash tests/layer-role-tools-manifest.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
LAYER_ROLES="$REPO_ROOT/tooling/layer-roles.cjs"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"
. "$SCRIPT_DIR/lib/layer-role-runtime-fixture.sh"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-role-tools-manifest-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }

# ---- A: syntax, semantics and resolution, in one node process ---------------------------------------------
cat > "$WORK_DIR/harness.cjs" <<'JS'
'use strict';
const path = require('path');
const root = process.argv[2];
const lr = require(path.join(root, 'tooling', 'layer-roles.cjs'));
const policy = require(path.join(root, 'tooling', 'mcp-gitlab', 'policy.cjs'));
const fs = require('fs');

const matrix = {};
for (const r of lr.CORE_ROLES) if (policy.ROLE_TOOL_MATRIX[r]) matrix[r] = Object.keys(policy.ROLE_TOOL_MATRIX[r].tools);
const toolsDir = path.join(root, 'tooling', 'mcp-gitlab', 'tools');
const registered = fs.readdirSync(toolsDir).filter((n) => n.endsWith('.cjs')).map((n) => require(path.join(toolsDir, n)).name);
const ctx = () => ({ matrix, architectOnlyTools: policy.ARCHITECT_ONLY_TOOLS, readTools: policy.READ_TOOLS, registered: () => registered });

const failures = [];
const fail = (label, msg) => failures.push(`FAIL [${label}]: ${msg}`);
const eq = (label, want, got) => { if (JSON.stringify(want) !== JSON.stringify(got)) fail(label, `expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`); };

function manifest(tools) {
  const e = { name: 'r1', skill: 's.md', agent: 'a.md', patterns: 'p.md' };
  if (tools !== undefined) e.tools = tools;
  return JSON.stringify({ roles: [e] });
}
// run(tools, withCtx) -> { entry } or { error }
function run(tools, withCtx) {
  try {
    return { entry: lr.validateManifest('stack/x', manifest(tools), null, withCtx === false ? null : ctx)[0] };
  } catch (e) {
    return { error: e.message };
  }
}
function refused(label, tools, fragments) {
  const r = run(tools);
  if (!r.error) return fail(label, `expected a refusal, got ${JSON.stringify(r.entry.tools)}`);
  for (const f of ['stack/x/layer.json', 'role entry "r1"', 'tools'].concat(fragments)) {
    if (!r.error.includes(f)) fail(label, `refusal lacks [${f}]: ${r.error}`);
  }
}

// MCP-LROLE-1: shapes that are valid
eq('1 an entry without tools declares none', null, run(undefined).entry.tools);
eq('1 an empty tools object is valid', { like: null, add: [], remove: [] }, run({}).entry.tools);
eq('1 each key alone is valid (like)', { like: 'coder', add: [], remove: [] }, run({ like: 'coder' }).entry.tools);
eq('1 each key alone is valid (add)', { like: null, add: ['mr_create'], remove: [] }, run({ add: ['mr_create'] }).entry.tools);
eq('1 all three keys', { like: 'tech-writer', add: ['mr_thread_create'], remove: ['mr_update'] },
  run({ like: 'tech-writer', add: ['mr_thread_create'], remove: ['mr_update'] }).entry.tools);
// the syntax is checked even where no policy context is available (a consumer-side read)
eq('1 syntax-only read accepts a well-formed object', { like: 'zzz', add: [], remove: [] }, run({ like: 'zzz' }, false).entry.tools);
if (!run('x', false).error) fail('1 syntax-only read still refuses a non-object', 'accepted');

// MCP-LROLE-3: every refusal names the layer, the entry, the key and the offending name
refused('3 a string is not an object', 'x', ['must be an object']);
refused('3 an array is not an object', [], ['must be an object']);
refused('3 null is not an object', null, ['must be an object']);
refused('3 an unknown key', { like: 'coder', extra: 1 }, ['unknown key "extra"']);
refused('3 like must be a string', { like: 5 }, ['"like"']);
refused('3 like must not be empty', { like: '' }, ['"like"']);
refused('3 like names no role', { like: 'nobody' }, ['"like"', '"nobody"', 'core role other than the Architect']);
refused('3 like never names the Architect', { like: 'architect' }, ['"like"', '"architect"']);
refused('3 like never names a layer role', { like: 'scribe' }, ['"like"', '"scribe"']);
refused('3 add must be an array', { add: 'mr_create' }, ['tools.add', 'array']);
refused('3 add must hold strings', { add: [1] }, ['tools.add', 'array']);
refused('3 add must not hold an empty name', { add: [''] }, ['tools.add']);
refused('3 remove must be an array', { remove: 'mr_update' }, ['tools.remove', 'array']);
refused('3 remove must hold strings', { like: 'coder', remove: [{}] }, ['tools.remove']);
refused('3 add of a tool no module carries', { add: ['no_such_tool'] }, ['"add"', '"no_such_tool"', 'no registered tool module']);
refused('3 remove of a tool no module carries', { like: 'coder', remove: ['no_such_tool'] }, ['"remove"', '"no_such_tool"', 'no registered tool module']);
for (const t of ['status_transition', 'mr_merge', 'work_item_create']) {
  refused(`3 add of the Architect-only ${t}`, { like: 'coder', add: [t] }, ['"add"', `"${t}"`, 'reserved to the Architect']);
}
refused('3 remove of a read tool', { like: 'coder', remove: ['work_item_get'] }, ['"remove"', '"work_item_get"', 'not a write tool of the base role']);
refused('3 remove of a tool the base does not hold', { like: 'reviewer', remove: ['mr_create'] }, ['"remove"', '"mr_create"', '"reviewer"']);
refused('3 remove without a base', { remove: ['mr_create'] }, ['"remove"', '"mr_create"', 'no "like"']);

// MCP-LROLE-2: the declared write set is base + add - remove
const writes = (tools) => lr.declaredWriteTools(run(tools).entry.tools, matrix, policy.READ_TOOLS);
eq('2 no tools: no write tool', [], lr.declaredWriteTools(null, matrix, policy.READ_TOOLS));
eq('2 an empty object: no write tool', [], writes({}));
eq('2 like alone is the write set of the base role', matrix['tech-writer'], writes({ like: 'tech-writer' }));
eq('2 like, add and remove', ['handoff_signal', 'mr_create', 'mr_thread_reply', 'mr_thread_create'],
  writes({ like: 'tech-writer', add: ['mr_thread_create'], remove: ['mr_update'] }));
eq('2 add without a base grants exactly the added tool', ['mr_create'], writes({ add: ['mr_create'] }));
eq('2 an added tool the base already holds is listed once', matrix.coder, writes({ like: 'coder', add: ['mr_create'] }));
eq('2 a read tool in add is no new grant', matrix.coder, writes({ like: 'coder', add: ['work_item_get'] }));
eq('2 a tool in neither add nor the base is never granted', false, writes({ like: 'coder' }).includes('mr_thread_resolve'));
eq('2 remove takes a tool out of the base', matrix.devops.filter((t) => t !== 'variable_set'), writes({ like: 'devops', remove: ['variable_set'] }));
eq('2 the base follows the policy: every write tool of the base is granted', matrix.reviewer, writes({ like: 'reviewer' }));

// VEN-ROLE-4: keys the mechanism does not own are neither an error nor interpreted
{
  const text = JSON.stringify({ requires: ['stack/y'], futureKey: 1, roles: [{ name: 'r1', skill: 's.md', agent: 'a.md', patterns: 'p.md', mcpTools: ['x'], tools: { like: 'coder' } }] });
  const e = lr.validateManifest('stack/x', text, null, ctx)[0];
  eq('VEN-ROLE-4 foreign keys are ignored beside tools', 'coder', e.tools.like);
}

if (failures.length) { process.stderr.write(failures.join('\n') + '\n'); process.exit(1); }
JS
HARNESS_OUT="$(node "$WORK_DIR/harness.cjs" "$REPO_ROOT" 2>&1)" || fail "A node harness" "$HARNESS_OUT"

# ---- B: the preflight CLI against a fixture source repository (the tag's own policy decides) ------------
SRC="$WORK_DIR/src"
mkdir -p "$SRC/stack"
cp -R "$REPO_ROOT/core" "$SRC/core"
cp -R "$REPO_ROOT/tooling" "$SRC/tooling"
rt_layers "$SRC"
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
commit_src() {
  git -C "$SRC" add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid \
    GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
    git -C "$SRC" -c commit.gpgsign=false commit -q --allow-empty -m "$1"
}
commit_src "fixture source"
preflight() { RC=0; OUT="$(node "$LAYER_ROLES" preflight --source "$SRC" --tag HEAD --layers "$1" 2>&1)" || RC=$?; }

preflight "core,tooling,stack/fixtools,stack/fixtools2"
assert_eq "B1 valid tools declarations pass the preflight" "0" "$RC"
assert_has "B1 a layer role's files are planned" "$OUT" ".claude/skills/scribe/SKILL.md"
assert_has "B1 the other layer's role too" "$OUT" ".claude/skills/labeler/SKILL.md"

# refuse <case> <layer> <role-entry-json> <fragment>...: rewrites stack/<layer>/layer.json with one entry, commits, expects a refusal.
refuse() {
  _case="$1"; _lay="$2"; _entry="$3"; shift 3
  rt_manifest "$SRC" "$_lay" "$_entry"
  commit_src "$_case"
  preflight "core,tooling,stack/$_lay"
  assert_eq "$_case exit" "1" "$RC"
  assert_has "$_case names the layer" "$OUT" "stack/$_lay/layer.json"
  for _f in "$@"; do assert_has "$_case" "$OUT" "$_f"; done
}
refuse "B2 an unregistered tool in add" fixtools "$(rt_entry scribe '{"like":"tech-writer","add":["no_such_tool"]}')" \
  'role entry "scribe"' '"add"' '"no_such_tool"' 'no registered tool module'
refuse "B3 an Architect-only tool in add" fixtools "$(rt_entry scribe '{"add":["status_transition"]}')" \
  'role entry "scribe"' '"add"' '"status_transition"' 'reserved to the Architect'
refuse "B4 a read tool in remove" fixtools "$(rt_entry scribe '{"like":"tech-writer","remove":["work_item_get"]}')" \
  'role entry "scribe"' '"remove"' '"work_item_get"'
refuse "B5 a layer role as the base" fixtools "$(rt_entry scribe '{"like":"lurker"}')" \
  'role entry "scribe"' '"like"' '"lurker"'
refuse "B6 an unknown key" fixtools "$(rt_entry scribe '{"grant":["mr_create"]}')" \
  'role entry "scribe"' 'unknown key "grant"'

# ---- B7-B9: the steps that read the tag's policy fail with a message naming the step, and are time-limited -------
preflight_in() { RC=0; OUT="$(node "$LAYER_ROLES" preflight --source "$1" --tag HEAD --layers "$2" 2>&1)" || RC=$?; }
mk_small_src() { # <dir> <with-tooling: yes|no|broken>
  mkdir -p "$1/stack" "$1/core/skills"
  mk_role_files "$1" fixtools scribe
  rt_manifest "$1" fixtools "$(rt_entry scribe '{"add":["mr_create"]}')"
  case "$2" in
    yes) cp -R "$REPO_ROOT/tooling" "$1/tooling" ;;
    broken) mkdir -p "$1/tooling/mcp-gitlab"; printf 'throw new Error("boom in policy");\n' > "$1/tooling/mcp-gitlab/policy.cjs" ;;
  esac
  git -C "$1" init -q
  git -C "$1" config core.autocrlf false
  git -C "$1" add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
    git -C "$1" -c commit.gpgsign=false commit -q -m small
}
mk_small_src "$WORK_DIR/src-notooling" no
preflight_in "$WORK_DIR/src-notooling" "core,tooling,stack/fixtools"
assert_eq "B7 a tag without tooling/ fails the check" "1" "$RC"
assert_has "B7 the message names the step" "$OUT" 'a "tools" declaration cannot be checked: extracting tooling/ of tag HEAD failed'
mk_small_src "$WORK_DIR/src-broken" broken
preflight_in "$WORK_DIR/src-broken" "core,tooling,stack/fixtools"
assert_eq "B8 a policy that does not load fails the check" "1" "$RC"
assert_has "B8 the message names the step and the reason" "$OUT" 'loading tooling/mcp-gitlab/policy.cjs of tag HEAD failed'
assert_has "B8 the reason is the child's own" "$OUT" "boom in policy"
mk_small_src "$WORK_DIR/src-ok" yes
RC=0
OUT="$(LAYER_ROLES_STEP_TIMEOUT_MS=1 node "$LAYER_ROLES" preflight --source "$WORK_DIR/src-ok" --tag HEAD --layers "core,tooling,stack/fixtools" 2>&1)" || RC=$?
assert_eq "B9 a step that exceeds its time limit fails the check" "1" "$RC"
assert_has "B9 the message names the step and the limit" "$OUT" 'failed (timed out after 1 ms)'
preflight_in "$WORK_DIR/src-ok" "core,tooling,stack/fixtools"
assert_eq "B10 the same source with the default limit passes" "0" "$RC"

# ---- C: a real bootstrap run stops at the preflight and writes nothing (VEN-ROLE-5) ----------------------
TGT="$WORK_DIR/target"
mkdir -p "$TGT"
git -C "$TGT" -c init.defaultBranch=main init -q
BOOT_RC=0
BOOT_OUT="$(bash "$REPO_ROOT/bootstrap.sh" --target "$TGT" --layers "core,tooling,stack/fixtools" --tag HEAD --source "$SRC" 2>&1)" || BOOT_RC=$?
assert_eq "C1 bootstrap refuses an invalid tools declaration" "1" "$BOOT_RC"
assert_has "C1 the message names the layer, the entry and the key" "$BOOT_OUT" 'stack/fixtools/layer.json: role entry "scribe" field "tools"'
assert_has "C1 and says nothing was written" "$BOOT_OUT" "Nothing has been written"
assert_eq "C1 the target is untouched" "" "$(ls -A "$TGT" | grep -v '^\.git$' || true)"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: the tools key of a layer role manifest entry: syntax, resolution (base + add - remove) and every preflight refusal (cases A-C)"
