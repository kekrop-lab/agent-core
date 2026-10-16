#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for wiring this project's own machine-readable config file into the
# MCP server (agent-core Task #565, made MANDATORY by Task #578): policy.cjs's
# PROJECT_CONFIG_SCHEMA/validateProjectConfig/loadProjectConfig already
# existed with zero call sites outside its own schema; Task #565 gave it
# one — context.cjs's loadAndCacheProjectConfig()/getProjectConfig() pair,
# called exactly once from server.cjs's own main(), before the server ever
# answers a "tools/call". Task #578 then reversed the original "absent is
# tolerated" doctrine: absent is now FATAL, exactly like invalid. Same shape
# and spirit as tests/mine-severity.test.sh and its siblings: deliberately
# at the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — nothing here is added to .claude/instructions.yml and the
# drift manifest does not grow. Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/context.cjs and server.cjs, not a vendored one.
# Self-contained: no network call, no real GitLab token — every fixture
# config file is a throwaway JSON document this script writes itself (except
# the fourth branch below, which reads the REAL core/templates/mcp-gitlab-
# config.json seed, on purpose — see that branch's own comment).
#
# THE FOUR BRANCHES THIS TASK'S OWN "Done when" NAMES, each covered twice —
# once against context.cjs's own API directly (Scenario 1, a single Node
# process, no subprocess), once against the REAL server.cjs subprocess
# (Scenario 2/3), so a defect in either the library function or its ONE call
# site in main() is caught:
#
#   1. Config PRESENT AND USABLE — loadAndCacheProjectConfig() returns the
#      validated object; a second call (and getProjectConfig()) return the
#      SAME cached value without re-reading the file (proven by mutating the
#      file on disk between the two calls and asserting the second call still
#      sees the FIRST read). Against the real server: a stub tool
#      ("config-probe", registered via a scratch MCP_GITLAB_TOOLS_DIR) calls
#      context.cjs's own getProjectConfig() from inside a real "tools/call"
#      handler and returns it — the server starts, and the loaded value is
#      genuinely reachable from tool-handler code, not merely "did not crash".
#   2. Config ABSENT — MCP_GITLAB_PROJECT_CONFIG unset (or blank): since
#      Task #578, this is FATAL, not tolerated. Both APIs THROW, naming the
#      env var and (for the genuinely-unset case) the default path a
#      project's own bootstrap.sh wiring uses. Against the real server: the
#      identical "missing or invalid configuration" fail-stop non-zero exit,
#      empty stdout, one stderr ERROR line — the server never starts, and
#      never gets the chance to answer a single "tools/call".
#   3. Config PRESENT BUT INVALID — three sub-cases against loadAndCache-
#      ProjectConfig() directly (file does not exist, file is not valid
#      JSON, file is valid JSON but fails validateProjectConfig's own schema
#      check), each a thrown Error naming MCP_GITLAB_PROJECT_CONFIG and the
#      underlying reason. Against the real server: the identical "missing or
#      invalid configuration" fail-stop tests/mcp-gitlab-server.test.sh's own
#      Scenario 2/3 already pins for a bad tools directory — non-zero exit,
#      EMPTY stdout (the process never speaks a single protocol frame), one
#      stderr line carrying an ERROR marker and naming the env var.
#   4. A SEEDED-BUT-BLANK config — the REAL core/templates/mcp-gitlab-
#      config.json, byte-for-byte, every field still in <...> placeholder
#      form — produces the identical "invalid" fail-stop (branch 3 above),
#      not the "absent" one (branch 2): once wired, a still-blank config is
#      present, just unusable. Reading this fixture from the real source
#      file (not a hand-typed copy) proves the actual seeded template fails
#      exactly the way this Task's own "Done when" requires, rather than a
#      stand-in that could silently drift from what bootstrap.sh really
#      ships.
#
# Scenario 0 (agent-core Task #579): policy.cjs's validateProjectConfig()
# directly, covering the "naming" key's OWN optionality (as opposed to
# `naming["extra-branches"]`'s pre-existing one) — absent, null, {} and a
# populated extra-branches array are all accepted; a malformed
# extra-branches entry and a non-object naming value are both still
# refused, unchanged.
#
# Scenario 0b (agent-core Task #624, child of Issue #620): the same
# validateProjectConfig() shape check for the "barrier" key mr-merge.cjs's
# own declared-barrier-jobs leg reads — absent, null, {} and a populated
# "jobs" array are all accepted (an empty "jobs" array too, meaning "no
# barrier declared", the same as absent); a blank-string entry, a
# duplicate job name, a non-array "jobs" and a non-object "barrier" are all
# refused.
#
# Usage: sh tests/mcp-gitlab-project-config.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-CONF-1 — the project config is loaded and validated once per process
#   MCP-CONF-2 — an absent project config is fatal at startup
#   MCP-CONF-3 — an invalid project config is fatal and names the field
#   MCP-CONF-12 — reviewNotApplicable.logicPaths declares the diff leg's logic paths
#   MCP-CONF-13 — an invalid reviewNotApplicable.logicPaths is refused, naming the rule
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SERVER="$REPO_ROOT/tooling/mcp-gitlab/server.cjs"
CONTEXT_CJS="$REPO_ROOT/tooling/mcp-gitlab/context.cjs"
POLICY_CJS="$REPO_ROOT/tooling/mcp-gitlab/policy.cjs"
BLANK_TEMPLATE="$REPO_ROOT/core/templates/mcp-gitlab-config.json"

[ -f "$SERVER" ] || { echo "ERROR: server script not found at $SERVER" >&2; exit 1; }
[ -f "$CONTEXT_CJS" ] || { echo "ERROR: context.cjs not found at $CONTEXT_CJS" >&2; exit 1; }
[ -f "$POLICY_CJS" ] || { echo "ERROR: policy.cjs not found at $POLICY_CJS" >&2; exit 1; }
[ -f "$BLANK_TEMPLATE" ] || { echo "ERROR: blank project-config template not found at $BLANK_TEMPLATE" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-project-config-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected [$A_EXPECT], got [$A_ACTUAL]"
}

# assert_contains <label> <needle> <haystack>
assert_contains() {
  B_LABEL="$1"
  B_NEEDLE="$2"
  B_HAYSTACK="$3"

  case "$B_HAYSTACK" in
    *"$B_NEEDLE"*) return 0 ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$B_LABEL]:
  expected haystack to contain: $B_NEEDLE
  actual haystack: $B_HAYSTACK"
}

# =====================================================================
# Fixtures — a valid config, a schema-invalid one (well-formed JSON,
# fails validateProjectConfig), a not-even-valid-JSON one, and (branch 4)
# the REAL blank template this repository ships.
# =====================================================================

VALID_CONFIG="$WORK_DIR/valid-config.json"
cat > "$VALID_CONFIG" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 42,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": { "coder": { "username": "probe-coder", "patFile": ".claude/secrets/gitlab/coder.pat" } },
  "naming": {}
}
EOF

SCHEMA_INVALID_CONFIG="$WORK_DIR/schema-invalid-config.json"
cat > "$SCHEMA_INVALID_CONFIG" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": { "coder": { "username": "probe-coder", "patFile": ".claude/secrets/gitlab/coder.pat" } },
  "naming": {}
}
EOF

NOT_JSON_CONFIG="$WORK_DIR/not-json-config.json"
printf '{ this is not valid json' > "$NOT_JSON_CONFIG"

MISSING_CONFIG="$WORK_DIR/does-not-exist-config.json"

# Branch 4's own fixture: a literal COPY of the real shipped template, never
# a hand-typed stand-in — see the header's own reasoning.
BLANK_SEEDED_CONFIG="$WORK_DIR/blank-seeded-config.json"
cp "$BLANK_TEMPLATE" "$BLANK_SEEDED_CONFIG"

# A fifth fixture, dedicated to Scenario 0 below (agent-core Task #579): the
# same shape as VALID_CONFIG, but with NO "naming" key at all — the shape
# this repository's own template already recommends ("delete this whole
# naming object") and the validator used to refuse.
NO_NAMING_CONFIG="$WORK_DIR/no-naming-config.json"
cat > "$NO_NAMING_CONFIG" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 42,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": { "coder": { "username": "probe-coder", "patFile": ".claude/secrets/gitlab/coder.pat" } }
}
EOF

# =====================================================================
# Scenario 0 — policy.cjs's own validateProjectConfig(), the "naming" key's
# optionality (agent-core Task #579). The validator used to refuse a config
# with no "naming" key at all ("\"naming\" is required and must be an
# object"), contradicting both the shipped template
# (core/templates/mcp-gitlab-config.json's own "_comment": "OPTIONAL. Delete
# this whole \"naming\" object (an empty {} is also fine) ...") and
# validateBranchName's own runtime tolerance for a missing/null/empty naming
# value, in the SAME file. Covers all four shapes this Task's own "Done
# when" names — absent, null, {} (empty), and a populated
# "extra-branches" — plus two negative controls proving the pre-existing
# validation is genuinely UNCHANGED, not merely bypassed now that the outer
# key itself is optional: a malformed "extra-branches" entry is still
# refused, and a "naming" value present but not an object at all
# (a string) is still refused too.
# =====================================================================

NAMING_SHAPES_OUT="$(node -e '
  const policy = require(process.argv[1]);
  const base = {
    schema: "kekrop-mcp-gitlab-config/1",
    host: "http://example.invalid",
    projectPath: "group/project",
    projectId: 42,
    defaultBranch: "main",
    labels: { repo: "repo::example" },
    roles: { coder: { username: "probe-coder", patFile: ".claude/secrets/gitlab/coder.pat" } },
  };

  function withNaming(naming, hasKey) {
    const config = Object.assign({}, base);
    if (hasKey) config.naming = naming;
    return config;
  }

  // 1. Absent — no "naming" key at all.
  const absent = policy.validateProjectConfig(withNaming(undefined, false));
  console.log("absent-ok=" + absent.ok);

  // 2. Explicit null.
  const isNull = policy.validateProjectConfig(withNaming(null, true));
  console.log("null-ok=" + isNull.ok);

  // 3. Empty object.
  const empty = policy.validateProjectConfig(withNaming({}, true));
  console.log("empty-ok=" + empty.ok);

  // 4. Populated, valid extra-branches — still accepted, unchanged.
  const populated = policy.validateProjectConfig(withNaming({ "extra-branches": ["^spike/.+$"] }, true));
  console.log("populated-ok=" + populated.ok);

  // 5. Populated but malformed extra-branches entry — still refused, unchanged.
  const malformed = policy.validateProjectConfig(withNaming({ "extra-branches": ["("] }, true));
  console.log("malformed-ok=" + malformed.ok);
  console.log("malformed-reason=" + malformed.reason);

  // 6. "naming" present but not an object at all — still refused.
  const notObject = policy.validateProjectConfig(withNaming("nope", true));
  console.log("not-object-ok=" + notObject.ok);
' "$POLICY_CJS")"

assert_contains "naming absent: config accepted" "absent-ok=true" "$NAMING_SHAPES_OUT"
assert_contains "naming null: config accepted" "null-ok=true" "$NAMING_SHAPES_OUT"
assert_contains "naming {}: config accepted" "empty-ok=true" "$NAMING_SHAPES_OUT"
assert_contains "naming populated with valid extra-branches: config accepted" "populated-ok=true" "$NAMING_SHAPES_OUT"
assert_contains "naming populated with malformed extra-branches entry: still refused" "malformed-ok=false" "$NAMING_SHAPES_OUT"
assert_contains "naming populated with malformed extra-branches entry: reason names extra-branches" "extra-branches" "$NAMING_SHAPES_OUT"
assert_contains "naming present but not an object at all: still refused" "not-object-ok=false" "$NAMING_SHAPES_OUT"

# --- Same "absent naming key" shape, through the FULL loader (context.cjs) -
# Closes the loop between the unit-level check above and this Task's own
# "Done when": "A config with no naming key loads successfully" — this is
# the exact fixture this repository's own .claude/mcp-gitlab-config.json no
# longer needs a ceremonial "naming": {} to satisfy.
NO_NAMING_OUT="$(MCP_GITLAB_PROJECT_CONFIG="$NO_NAMING_CONFIG" node -e '
  const ctx = require(process.argv[1]);
  try {
    const cfg = ctx.loadAndCacheProjectConfig();
    console.log("LOADED: naming=" + JSON.stringify(cfg.naming));
  } catch (e) {
    console.log("THREW: " + e.message);
  }
' "$CONTEXT_CJS")"
assert_contains "config with no naming key at all: loads successfully through the full loader (#579)" "LOADED:" "$NO_NAMING_OUT"

# =====================================================================
# Scenario 0b — policy.cjs's own validateProjectConfig(), the "barrier" key
# (agent-core Task #624, child of Issue #620). Mirrors Scenario 0's own
# "naming" coverage exactly: absent, null, {}, and a populated "jobs" array
# are all accepted; a duplicate/empty-string job name and a non-object
# "barrier" value are both refused.
# =====================================================================

BARRIER_SHAPES_OUT="$(node -e '
  const policy = require(process.argv[1]);
  const base = {
    schema: "kekrop-mcp-gitlab-config/1",
    host: "http://example.invalid",
    projectPath: "group/project",
    projectId: 42,
    defaultBranch: "main",
    labels: { repo: "repo::example" },
    roles: { coder: { username: "probe-coder", patFile: ".claude/secrets/gitlab/coder.pat" } },
  };

  function withBarrier(barrier, hasKey) {
    const config = Object.assign({}, base);
    if (hasKey) config.barrier = barrier;
    return config;
  }

  // 1. Absent — no "barrier" key at all.
  const absent = policy.validateProjectConfig(withBarrier(undefined, false));
  console.log("absent-ok=" + absent.ok);

  // 2. Explicit null.
  const isNull = policy.validateProjectConfig(withBarrier(null, true));
  console.log("null-ok=" + isNull.ok);

  // 3. Empty object.
  const empty = policy.validateProjectConfig(withBarrier({}, true));
  console.log("empty-ok=" + empty.ok);

  // 4. Populated, valid jobs array.
  const populated = policy.validateProjectConfig(withBarrier({ jobs: ["build-e2e", "verify-contract"] }, true));
  console.log("populated-ok=" + populated.ok);

  // 5. Empty jobs array — legal, means "no barrier declared" (same as
  // absent/null/{}), per the barrier leg mr-merge.cjs implements.
  const emptyJobs = policy.validateProjectConfig(withBarrier({ jobs: [] }, true));
  console.log("empty-jobs-ok=" + emptyJobs.ok);

  // 6. A blank-string job name — refused.
  const blankName = policy.validateProjectConfig(withBarrier({ jobs: ["build-e2e", "   "] }, true));
  console.log("blank-name-ok=" + blankName.ok);
  console.log("blank-name-reason=" + blankName.reason);

  // 7. A duplicate job name — refused.
  const duplicate = policy.validateProjectConfig(withBarrier({ jobs: ["build-e2e", "build-e2e"] }, true));
  console.log("duplicate-ok=" + duplicate.ok);
  console.log("duplicate-reason=" + duplicate.reason);

  // 8. "barrier" present but not an object at all — refused.
  const notObject = policy.validateProjectConfig(withBarrier("nope", true));
  console.log("not-object-ok=" + notObject.ok);

  // 9. "barrier.jobs" present but not an array — refused.
  const jobsNotArray = policy.validateProjectConfig(withBarrier({ jobs: "build-e2e" }, true));
  console.log("jobs-not-array-ok=" + jobsNotArray.ok);
' "$POLICY_CJS")"

assert_contains "barrier absent: config accepted" "absent-ok=true" "$BARRIER_SHAPES_OUT"
assert_contains "barrier null: config accepted" "null-ok=true" "$BARRIER_SHAPES_OUT"
assert_contains "barrier {}: config accepted" "empty-ok=true" "$BARRIER_SHAPES_OUT"
assert_contains "barrier populated with valid jobs: config accepted" "populated-ok=true" "$BARRIER_SHAPES_OUT"
assert_contains "barrier with an empty jobs array: config accepted (means no barrier declared)" "empty-jobs-ok=true" "$BARRIER_SHAPES_OUT"
assert_contains "barrier.jobs with a blank-string entry: refused" "blank-name-ok=false" "$BARRIER_SHAPES_OUT"
assert_contains "barrier.jobs with a blank-string entry: reason names barrier.jobs" "barrier.jobs" "$BARRIER_SHAPES_OUT"
assert_contains "barrier.jobs with a duplicate entry: refused" "duplicate-ok=false" "$BARRIER_SHAPES_OUT"
assert_contains "barrier.jobs with a duplicate entry: reason names the duplicate" "duplicate job name" "$BARRIER_SHAPES_OUT"
assert_contains "barrier present but not an object at all: refused" "not-object-ok=false" "$BARRIER_SHAPES_OUT"
assert_contains "barrier.jobs present but not an array: refused" "jobs-not-array-ok=false" "$BARRIER_SHAPES_OUT"

# =====================================================================
# Scenario 0c — policy.cjs's own validateProjectConfig(), the three close
# blocks "reworkCap", "testsAdded" and "closeSteps" (agent-core Task #702,
# read by tools/lib/close-config.cjs). Each is optional exactly like "naming"
# and "barrier"; a malformed value is refused at startup naming the key.
# =====================================================================

CLOSE_BLOCKS_OUT="$(node -e '
  const policy = require(process.argv[1]);
  const base = {
    schema: "kekrop-mcp-gitlab-config/1",
    host: "http://example.invalid",
    projectPath: "group/project",
    projectId: 42,
    defaultBranch: "main",
    labels: { repo: "repo::example" },
    roles: { coder: { username: "probe-coder", patFile: ".claude/secrets/gitlab/coder.pat" } },
  };
  // [label, extra keys, expected ok, fragment the refusal reason must carry]
  const cases = [
    ["rework-absent", {}, true, ""],
    ["rework-null", { reworkCap: null }, true, ""],
    ["rework-empty", { reworkCap: {} }, true, ""],
    ["rework-both", { reworkCap: { review: 3, qa: 5 } }, true, ""],
    ["rework-comment-key-tolerated", { reworkCap: { _comment: "x", review: 2 } }, true, ""],
    ["rework-not-object", { reworkCap: 3 }, false, "reworkCap"],
    ["rework-zero", { reworkCap: { review: 0 } }, false, "reworkCap.review"],
    ["rework-string", { reworkCap: { qa: "3" } }, false, "reworkCap.qa"],
    ["rework-fraction", { reworkCap: { review: 2.5 } }, false, "reworkCap.review"],
    ["tests-fixed-zero", { testsAdded: { fixed: 0 } }, true, ""],
    ["tests-pattern", { testsAdded: { pattern: "^\\s*it\\(" } }, true, ""],
    ["tests-pattern-paths", { testsAdded: { pattern: "it", paths: "^tests/" } }, true, ""],
    ["tests-undeclared-empty", { testsAdded: {} }, true, ""],
    ["tests-not-object", { testsAdded: 0 }, false, "testsAdded"],
    ["tests-both", { testsAdded: { fixed: 0, pattern: "it" } }, false, "both"],
    ["tests-negative", { testsAdded: { fixed: -1 } }, false, "testsAdded.fixed"],
    ["tests-fixed-string", { testsAdded: { fixed: "0" } }, false, "testsAdded.fixed"],
    ["tests-bad-regex", { testsAdded: { pattern: "(" } }, false, "testsAdded.pattern"],
    ["tests-blank-pattern", { testsAdded: { pattern: "  " } }, false, "testsAdded.pattern"],
    ["tests-bad-paths-regex", { testsAdded: { pattern: "it", paths: "[" } }, false, "testsAdded.paths"],
    ["tests-paths-without-pattern", { testsAdded: { fixed: 0, paths: "^tests/" } }, false, "paths"],
    ["steps-absent-arrays", { closeSteps: {} }, true, ""],
    ["steps-populated", { closeSteps: { afterFinalize: ["a"], afterClose: ["b", "c"] } }, true, ""],
    ["steps-not-object", { closeSteps: ["a"] }, false, "closeSteps"],
    ["steps-not-array", { closeSteps: { afterClose: "b" } }, false, "closeSteps.afterClose"],
    ["steps-blank-entry", { closeSteps: { afterFinalize: ["a", " "] } }, false, "closeSteps.afterFinalize[1]"],
  ];
  for (const [label, extra, expectOk, fragment] of cases) {
    const r = policy.validateProjectConfig(Object.assign({}, base, extra));
    const good = r.ok === expectOk && (expectOk || String(r.reason).includes(fragment));
    console.log((good ? "PASS " : "FAIL ") + label + (good ? "" : " ok=" + r.ok + " reason=" + r.reason));
  }
' "$POLICY_CJS")"

CLOSE_BLOCKS_FAILS="$(printf '%s\n' "$CLOSE_BLOCKS_OUT" | grep '^FAIL' || true)"
CLOSE_BLOCKS_PASSES="$(printf '%s\n' "$CLOSE_BLOCKS_OUT" | grep -c '^PASS' || true)"
assert_eq "close blocks (reworkCap/testsAdded/closeSteps): no case failed" "" "$CLOSE_BLOCKS_FAILS"
assert_eq "close blocks (reworkCap/testsAdded/closeSteps): every one of the 26 cases ran" "26" "$CLOSE_BLOCKS_PASSES"

# =====================================================================
# Scenario 0d — policy.cjs's own validateProjectConfig(), the optional
# "reviewNotApplicable.logicPaths" list (agent-core Task #864, MCP-CONF-12 /
# MCP-CONF-13): absent keeps the built-in list; an invalid value is refused
# naming the rule, never replaced by the default. One case feeds the REAL
# seed template's own block so the example it ships is proven valid.
# =====================================================================

LOGIC_PATHS_OUT="$(node -e '
  const policy = require(process.argv[1]);
  const fs = require("fs");
  const base = {
    schema: "kekrop-mcp-gitlab-config/1",
    host: "http://example.invalid",
    projectPath: "group/project",
    projectId: 42,
    defaultBranch: "main",
    labels: { repo: "repo::example" },
    roles: { coder: { username: "probe-coder", patFile: "pats/coder.pat" } },
  };
  const seeded = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).reviewNotApplicable;
  // [label, extra keys, expected ok, fragment the refusal reason must carry]
  const cases = [
    ["logic-absent", {}, true, ""],
    ["logic-block-null", { reviewNotApplicable: null }, true, ""],
    ["logic-block-empty", { reviewNotApplicable: {} }, true, ""],
    ["logic-paths-null", { reviewNotApplicable: { logicPaths: null } }, true, ""],
    ["logic-valid", { reviewNotApplicable: { logicPaths: ["src/", "build.gradle"] } }, true, ""],
    ["logic-comment-tolerated", { reviewNotApplicable: { _comment: "x", logicPaths: ["src/"] } }, true, ""],
    ["logic-seeded-example", { reviewNotApplicable: seeded }, true, ""],
    ["logic-block-not-object", { reviewNotApplicable: ["src/"] }, false, "reviewNotApplicable"],
    ["logic-empty-array", { reviewNotApplicable: { logicPaths: [] } }, false, "non-empty array"],
    ["logic-not-array", { reviewNotApplicable: { logicPaths: "src/" } }, false, "non-empty array"],
    ["logic-non-string", { reviewNotApplicable: { logicPaths: ["src/", 3] } }, false, "logicPaths[1]"],
    ["logic-blank", { reviewNotApplicable: { logicPaths: [" "] } }, false, "logicPaths[0]"],
    ["logic-dotdot", { reviewNotApplicable: { logicPaths: ["../x"] } }, false, ".."],
    ["logic-dotdot-inner", { reviewNotApplicable: { logicPaths: ["a/../x"] } }, false, ".."],
    ["logic-absolute", { reviewNotApplicable: { logicPaths: ["/abs"] } }, false, "absolute"],
    ["logic-leading-dot-slash", { reviewNotApplicable: { logicPaths: ["./src/"] } }, false, "normalized"],
    ["logic-dot-segment", { reviewNotApplicable: { logicPaths: ["a/./b"] } }, false, "normalized"],
    ["logic-empty-segment", { reviewNotApplicable: { logicPaths: ["a//b"] } }, false, "normalized"],
    ["logic-double-trailing-slash", { reviewNotApplicable: { logicPaths: ["src//"] } }, false, "normalized"],
    ["logic-backslash", { reviewNotApplicable: { logicPaths: ["src\\a.js"] } }, false, "backslash"],
    ["logic-backslash-dir", { reviewNotApplicable: { logicPaths: ["src\\"] } }, false, "backslash"],
    ["logic-leading-space", { reviewNotApplicable: { logicPaths: [" src/"] } }, false, "whitespace"],
    ["logic-trailing-space", { reviewNotApplicable: { logicPaths: ["src/ "] } }, false, "whitespace"],
    ["logic-bare-dir-is-a-file", { reviewNotApplicable: { logicPaths: ["src"] } }, true, ""],
    ["logic-absolute-drive", { reviewNotApplicable: { logicPaths: ["C:/abs"] } }, false, "absolute"],
  ];
  for (const [label, extra, expectOk, fragment] of cases) {
    const r = policy.validateProjectConfig(Object.assign({}, base, extra));
    const good = r.ok === expectOk && (expectOk || String(r.reason).includes(fragment));
    console.log((good ? "PASS " : "FAIL ") + label + (good ? "" : " ok=" + r.ok + " reason=" + r.reason));
  }
' "$POLICY_CJS" "$BLANK_TEMPLATE")"

LOGIC_PATHS_FAILS="$(printf '%s\n' "$LOGIC_PATHS_OUT" | grep '^FAIL' || true)"
LOGIC_PATHS_PASSES="$(printf '%s\n' "$LOGIC_PATHS_OUT" | grep -c '^PASS' || true)"
assert_eq "reviewNotApplicable.logicPaths: no case failed" "" "$LOGIC_PATHS_FAILS"
assert_eq "reviewNotApplicable.logicPaths: every one of the 25 cases ran" "25" "$LOGIC_PATHS_PASSES"

# =====================================================================
# Scenario 1 — context.cjs's own API, one Node harness, no subprocess
# per branch (a fresh `node -e` per branch instead, since the cache is
# process-lifetime and each branch needs its own fresh process).
# =====================================================================

# --- Branch: present and usable, plus the "once per process" cache proof ---
# Uses its OWN copy of the fixture (never $VALID_CONFIG itself) — this
# branch deliberately mutates the file on disk mid-run to prove the cache
# does not re-read it, and $VALID_CONFIG must stay pristine for the later
# real-server scenarios below.
CACHE_PROOF_CONFIG="$WORK_DIR/cache-proof-config.json"
cp "$VALID_CONFIG" "$CACHE_PROOF_CONFIG"
PRESENT_OUT="$(MCP_GITLAB_PROJECT_CONFIG="$CACHE_PROOF_CONFIG" node -e '
  const ctx = require(process.argv[1]);
  const fs = require("fs");
  const first = ctx.loadAndCacheProjectConfig();
  console.log("first-projectId=" + first.projectId);
  console.log("first-coder-username=" + first.roles.coder.username);
  console.log("getProjectConfig-same-ref=" + (ctx.getProjectConfig() === first));
  // Mutate the file on disk, then call again: a genuinely "once per process"
  // cache must NOT see the mutation.
  fs.writeFileSync(process.argv[2], fs.readFileSync(process.argv[2], "utf8").replace("42", "999"));
  const second = ctx.loadAndCacheProjectConfig();
  console.log("second-same-ref=" + (second === first));
  console.log("second-projectId-unchanged=" + (second.projectId === 42));
' "$CONTEXT_CJS" "$CACHE_PROOF_CONFIG")"

assert_contains "present: projectId loaded" "first-projectId=42" "$PRESENT_OUT"
assert_contains "present: nested roles.coder.username loaded" "first-coder-username=probe-coder" "$PRESENT_OUT"
assert_contains "present: getProjectConfig() returns the SAME cached object" "getProjectConfig-same-ref=true" "$PRESENT_OUT"
assert_contains "present: a second load call returns the SAME cached object" "second-same-ref=true" "$PRESENT_OUT"
assert_contains "present: a second load call never re-reads the file (once per process)" "second-projectId-unchanged=true" "$PRESENT_OUT"

# --- Branch: absent (env var unset entirely) — FATAL since Task #578 ------
ABSENT_OUT="$(node -e '
  delete process.env.MCP_GITLAB_PROJECT_CONFIG;
  const ctx = require(process.argv[1]);
  try {
    ctx.loadAndCacheProjectConfig();
    console.log("NO-THROW");
  } catch (e) {
    console.log("THREW: " + e.message);
  }
' "$CONTEXT_CJS")"
assert_contains "absent: loadAndCacheProjectConfig() throws" "THREW:" "$ABSENT_OUT"
assert_contains "absent: throw names the env var" "MCP_GITLAB_PROJECT_CONFIG" "$ABSENT_OUT"
assert_contains "absent: throw names the default path" ".claude/mcp-gitlab-config.json" "$ABSENT_OUT"

# --- Branch: absent (env var set but blank) — same as unset, still FATAL --
BLANK_OUT="$(MCP_GITLAB_PROJECT_CONFIG="   " node -e '
  const ctx = require(process.argv[1]);
  try {
    ctx.loadAndCacheProjectConfig();
    console.log("NO-THROW");
  } catch (e) {
    console.log("THREW: " + e.message);
  }
' "$CONTEXT_CJS")"
assert_contains "blank env value: treated as absent, still throws (not a file path)" "THREW:" "$BLANK_OUT"
assert_contains "blank env value: throw names the env var" "MCP_GITLAB_PROJECT_CONFIG" "$BLANK_OUT"

# --- Branch: invalid — four sub-cases, each a thrown Error -----------------
run_invalid_case() {
  # <label> <config-path>
  local label="$1" config_path="$2" out rc
  set +e
  out="$(MCP_GITLAB_PROJECT_CONFIG="$config_path" node -e '
    const ctx = require(process.argv[1]);
    try {
      ctx.loadAndCacheProjectConfig();
      console.log("NO-THROW");
    } catch (e) {
      console.log("THREW: " + e.message);
    }
  ' "$CONTEXT_CJS" 2>&1)"
  rc=$?
  set -e
  assert_eq "$label: node itself exits 0 (the throw is caught inside the script)" "0" "$rc"
  assert_contains "$label: loadAndCacheProjectConfig() throws" "THREW:" "$out"
  assert_contains "$label: throw names the env var" "MCP_GITLAB_PROJECT_CONFIG" "$out"
}

run_invalid_case "invalid: file does not exist" "$MISSING_CONFIG"
run_invalid_case "invalid: file is not valid JSON" "$NOT_JSON_CONFIG"
run_invalid_case "invalid: file is valid JSON but schema-invalid" "$SCHEMA_INVALID_CONFIG"

# --- Branch 4: the REAL seeded-but-blank template — invalid, not absent ----
BLANK_SEEDED_OUT="$(MCP_GITLAB_PROJECT_CONFIG="$BLANK_SEEDED_CONFIG" node -e '
  const ctx = require(process.argv[1]);
  try {
    ctx.loadAndCacheProjectConfig();
    console.log("NO-THROW");
  } catch (e) {
    console.log("THREW: " + e.message);
  }
' "$CONTEXT_CJS")"
assert_contains "seeded-blank: loadAndCacheProjectConfig() throws" "THREW:" "$BLANK_SEEDED_OUT"
assert_contains "seeded-blank: throw names the env var" "MCP_GITLAB_PROJECT_CONFIG" "$BLANK_SEEDED_OUT"
# projectId is the first field the real template's own placeholder form
# fails validateProjectConfig on (host/projectPath/defaultBranch are all
# still non-empty STRINGS, even in <...> form — projectId is typed as a
# string placeholder too, which fails the positive-integer check first).
assert_contains "seeded-blank: throw names the offending placeholder field" "projectId" "$BLANK_SEEDED_OUT"

# --- getProjectConfig() before any load call: internal-error fail-stop -----
PRE_LOAD_OUT="$(node -e '
  const ctx = require(process.argv[1]);
  try {
    ctx.getProjectConfig();
    console.log("NO-THROW");
  } catch (e) {
    console.log("THREW: " + e.message);
  }
' "$CONTEXT_CJS")"
assert_contains "getProjectConfig() before loadAndCacheProjectConfig(): throws, never silently null" "THREW:" "$PRE_LOAD_OUT"

# =====================================================================
# Scenario 2 — the REAL server.cjs subprocess, config PRESENT AND USABLE. A
# scratch MCP_GITLAB_TOOLS_DIR registers ONE stub tool, "config-probe",
# whose handler calls context.cjs's own getProjectConfig() (via the REAL,
# working-tree context.cjs, required by its absolute path so both the server
# process and this stub tool share the SAME require() module-cache entry
# and therefore the SAME cached config object) and returns it as the tool
# result text — proving the value loaded at startup is genuinely reachable
# from a real "tools/call" handler.
# =====================================================================

PROBE_TOOLS_DIR="$WORK_DIR/probe-tools"
mkdir -p "$PROBE_TOOLS_DIR"
cat > "$PROBE_TOOLS_DIR/config-probe.cjs" <<'STUBEOF'
'use strict';
// Test-only stub tool for tests/mcp-gitlab-project-config.test.sh.
// TEST_MCP_GITLAB_CONTEXT_PATH is set by the harness below to the absolute
// path of the REAL, working-tree tooling/mcp-gitlab/context.cjs — required
// here rather than via a relative path, since this stub lives in a scratch
// MCP_GITLAB_TOOLS_DIR with no relationship to that file's own location.
const ctx = require(process.env.TEST_MCP_GITLAB_CONTEXT_PATH);
module.exports = {
  name: 'config-probe',
  description: 'Test-only stub tool: returns this process\'s own cached project config via context.cjs getProjectConfig().',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler() {
    return { isError: false, content: [{ type: 'text', text: JSON.stringify(ctx.getProjectConfig()) }] };
  },
};
STUBEOF

cat > "$WORK_DIR/probe-harness.cjs" <<'HARNESSEOF'
'use strict';
const { spawnSync } = require('child_process');

const serverPath = process.argv[2];
const toolsDir = process.argv[3];
const contextPath = process.argv[4];
const projectConfigValue = process.argv[5];

const requestLines = [
  JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
  JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'config-probe', arguments: {} } }),
];
const input = requestLines.join('\n') + '\n';

// Architect has blanket tool access (policy.cjs's FULL_ACCESS_ROLES) — the
// stub tool name is not routed anywhere in the REAL, unmodified policy.cjs,
// so any other role would be refused by the default-deny posture before its
// handler ever ran, proving nothing about config loading itself.
const env = Object.assign({}, process.env, {
  MCP_GITLAB_TOOLS_DIR: toolsDir,
  MCP_GITLAB_ROLE: 'architect',
  TEST_MCP_GITLAB_CONTEXT_PATH: contextPath,
  MCP_GITLAB_PROJECT_CONFIG: projectConfigValue,
});

const result = spawnSync(process.execPath, [serverPath], { input, encoding: 'utf8', env });

let failCount = 0;
function check(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failCount++;
}

check('exit-code-zero', result.status === 0);
check('stderr-empty', (result.stderr || '').length === 0);

const stdoutLines = result.stdout.split('\n').filter((l) => l.trim().length > 0);
const parsed = stdoutLines.map((l) => JSON.parse(l));
const byId = new Map();
for (const f of parsed) {
  if (f && Object.prototype.hasOwnProperty.call(f, 'id') && f.id !== null) byId.set(f.id, f);
}

check('initialize-succeeded', Boolean(byId.get(1) && byId.get(1).result));

const callFrame = byId.get(2);
check('config-probe-call-succeeded-not-error', Boolean(callFrame && callFrame.result && callFrame.result.isError === false));
const probeText = callFrame && callFrame.result && callFrame.result.content && callFrame.result.content[0] && callFrame.result.content[0].text;
console.log('PROBE-TEXT: ' + probeText);

if (failCount > 0) {
  process.exit(1);
}
console.log('HARNESS-ALL-PASS');
HARNESSEOF

# --- Branch: present and usable, driven through the real server -----------
set +e
PRESENT_SERVER_OUT="$(node "$WORK_DIR/probe-harness.cjs" "$SERVER" "$PROBE_TOOLS_DIR" "$CONTEXT_CJS" "$VALID_CONFIG" 2>&1)"
PRESENT_SERVER_RC=$?
set -e
printf '%s\n' "$PRESENT_SERVER_OUT"
assert_eq "real server, config present: harness exits 0" "0" "$PRESENT_SERVER_RC"
assert_contains "real server, config present: probe tool sees the loaded roles.coder.username" '"username":"probe-coder"' "$PRESENT_SERVER_OUT"
assert_contains "real server, config present: probe tool sees the loaded projectId" '"projectId":42' "$PRESENT_SERVER_OUT"

# =====================================================================
# Scenario 3 — the REAL server.cjs subprocess, config ABSENT or PRESENT BUT
# INVALID: the identical "missing or invalid configuration" fail-stop
# tests/mcp-gitlab-server.test.sh's own Scenario 2/3 already pins for a bad
# tools directory — non-zero exit, EMPTY stdout (never a single protocol
# frame), one stderr line naming both an ERROR marker and the env var.
# Since Task #578, ABSENT joins this scenario (it used to be Scenario 2's
# "starts fine" branch) — the real server never gets the chance to answer a
# single "tools/call" either way.
# =====================================================================

HEALTH_TOOLS_DIR="$WORK_DIR/health-only-tools"
mkdir -p "$HEALTH_TOOLS_DIR"
cp "$REPO_ROOT/tooling/mcp-gitlab/tools/health.cjs" "$HEALTH_TOOLS_DIR/health.cjs"

# --- Absent (env var genuinely unset) — real server fail-stop -------------
ABSENT_STDERR_FILE="$WORK_DIR/absent-config-stderr.log"
set +e
ABSENT_STDOUT="$(printf '' | env -u MCP_GITLAB_PROJECT_CONFIG MCP_GITLAB_TOOLS_DIR="$HEALTH_TOOLS_DIR" node "$SERVER" 2>"$ABSENT_STDERR_FILE")"
ABSENT_EXIT=$?
set -e
ABSENT_STDERR="$(cat "$ABSENT_STDERR_FILE")"

assert_eq "absent config: non-zero exit (real server, was tolerated before Task #578)" "1" "$ABSENT_EXIT"
assert_eq "absent config: stdout stays empty (never speaks a single protocol frame)" "" "$ABSENT_STDOUT"
assert_contains "absent config: stderr carries ERROR marker" "ERROR:" "$ABSENT_STDERR"
assert_contains "absent config: stderr names the env var" "MCP_GITLAB_PROJECT_CONFIG" "$ABSENT_STDERR"
assert_contains "absent config: stderr names the default path" ".claude/mcp-gitlab-config.json" "$ABSENT_STDERR"

INVALID_STDERR_FILE="$WORK_DIR/invalid-config-stderr.log"
set +e
INVALID_STDOUT="$(printf '' | env MCP_GITLAB_TOOLS_DIR="$HEALTH_TOOLS_DIR" MCP_GITLAB_PROJECT_CONFIG="$SCHEMA_INVALID_CONFIG" node "$SERVER" 2>"$INVALID_STDERR_FILE")"
INVALID_EXIT=$?
set -e
INVALID_STDERR="$(cat "$INVALID_STDERR_FILE")"

assert_eq "invalid config: non-zero exit" "1" "$INVALID_EXIT"
assert_eq "invalid config: stdout stays empty (never speaks a single protocol frame)" "" "$INVALID_STDOUT"
assert_contains "invalid config: stderr carries ERROR marker" "ERROR:" "$INVALID_STDERR"
assert_contains "invalid config: stderr names the env var" "MCP_GITLAB_PROJECT_CONFIG" "$INVALID_STDERR"

# --- Same fail-stop, not-valid-JSON sub-case ------------------------------
INVALID_JSON_STDERR_FILE="$WORK_DIR/invalid-json-stderr.log"
set +e
INVALID_JSON_STDOUT="$(printf '' | env MCP_GITLAB_TOOLS_DIR="$HEALTH_TOOLS_DIR" MCP_GITLAB_PROJECT_CONFIG="$NOT_JSON_CONFIG" node "$SERVER" 2>"$INVALID_JSON_STDERR_FILE")"
INVALID_JSON_EXIT=$?
set -e
INVALID_JSON_STDERR="$(cat "$INVALID_JSON_STDERR_FILE")"

assert_eq "not-valid-JSON config: non-zero exit" "1" "$INVALID_JSON_EXIT"
assert_eq "not-valid-JSON config: stdout stays empty" "" "$INVALID_JSON_STDOUT"
assert_contains "not-valid-JSON config: stderr carries ERROR marker" "ERROR:" "$INVALID_JSON_STDERR"

# --- Same fail-stop, the REAL seeded-but-blank template -------------------
BLANK_SEEDED_STDERR_FILE="$WORK_DIR/blank-seeded-stderr.log"
set +e
BLANK_SEEDED_STDOUT="$(printf '' | env MCP_GITLAB_TOOLS_DIR="$HEALTH_TOOLS_DIR" MCP_GITLAB_PROJECT_CONFIG="$BLANK_SEEDED_CONFIG" node "$SERVER" 2>"$BLANK_SEEDED_STDERR_FILE")"
BLANK_SEEDED_EXIT=$?
set -e
BLANK_SEEDED_STDERR="$(cat "$BLANK_SEEDED_STDERR_FILE")"

assert_eq "seeded-blank config (real server): non-zero exit" "1" "$BLANK_SEEDED_EXIT"
assert_eq "seeded-blank config (real server): stdout stays empty" "" "$BLANK_SEEDED_STDOUT"
assert_contains "seeded-blank config (real server): stderr carries ERROR marker" "ERROR:" "$BLANK_SEEDED_STDERR"
assert_contains "seeded-blank config (real server): stderr names the env var" "MCP_GITLAB_PROJECT_CONFIG" "$BLANK_SEEDED_STDERR"
assert_contains "seeded-blank config (real server): stderr names the offending placeholder field" "projectId" "$BLANK_SEEDED_STDERR"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mcp-gitlab-project-config.test.sh cases passed (policy.cjs validateProjectConfig: \"naming\" is optional — absent/null/{}/populated all accepted, malformed extra-branches and a non-object naming still refused (#579) / \"barrier\" is optional the same way — absent/null/{}/empty-jobs/populated all accepted, a blank or duplicate job name and a non-array/non-object shape still refused (#624) / the close blocks "reworkCap"/"testsAdded"/"closeSteps" are optional and a malformed value is refused naming the key (#702) / the full loader accepts a config with no naming key at all / context.cjs loadAndCacheProjectConfig/getProjectConfig: present+cached / absent+blank both now FATAL naming the env var and default path / invalid throws (missing file, bad JSON, schema-invalid) / the REAL seeded-but-blank template throws naming its own offending placeholder field / pre-load fail-stop + real server.cjs: present config reachable from a live tool handler / absent now fails startup loudly (Task #578) / invalid config fails startup loudly (schema-invalid, not-valid-JSON and the real seeded-but-blank template))"
