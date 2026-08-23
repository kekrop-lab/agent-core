#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for the role-permission matrix added to
# tooling/mcp-gitlab/policy.cjs by #262 ("the server enforces who may do
# what") — the per-role tool matrix, its deny-by-default posture, and its
# narrowing rules. Same shape and spirit as tests/mcp-gitlab-policy.test.sh:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Drives the WORKING TREE copy of
# tooling/mcp-gitlab/policy.cjs's own `permission` CLI subcommand, never a
# vendored one. Self-contained: no token, no network, no GitLab API call —
# every case below is a literal CLI argument, never a live fetch.
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#262's own
# "Oracle" text).
#
# Scenarios (per #262's own Oracle section):
#   1. Per role, one ALLOWED and one REFUSED call.
#   2. Deny-by-default: an unregistered/unknown tool name is refused for
#      every non-Architect role, and allowed for the Architect.
#   3. The narrowing case: an execution/review role signalling handoff on
#      someone else's Task is refused, even though the tool itself is on
#      that role's own matrix entry.
#   4. mr_create/mr_update draft-only narrowing: refused without draft:true.
#   5. mr_label_verify add-only narrowing: refused on action:"remove", even
#      for the role's own, otherwise-valid approval label.
#   6. mr_thread_resolve own-thread narrowing: threadAuthorRole is read from
#      the trusted session CONTEXT, never from the call's own args — a
#      mismatched context is refused, and an args-only claim is ignored.
#   7. #257's routing: a read-only tool (branch_get/pipeline_list) reachable
#      by every role via READ_TOOLS, an Architect-only tool (branch_create)
#      refused for a non-Architect role by the default-deny posture.
#   8. ARCHITECT_ONLY_TOOLS consistency (#257 review, MR !282, Major
#      finding): checkArchitectOnlyToolsConsistency fails in BOTH
#      directions -- a listed name reachable by a non-Architect role, and a
#      real, unreachable tool name missing from the list -- and passes
#      against both the module's own real data and this repository's
#      actual, currently-registered tools/*.cjs inventory.
#   9. #254's routing (execution-report/park/comment tools): report_get and
#      comments_list (READS) reachable by every role via READ_TOOLS; the
#      seven WRITE tools (report_open, report_append_dispatch,
#      report_finalize, park_ask, park_answer, comment_post, comment_update)
#      refused for a non-Architect role, per the Architect's own routing
#      decision (core/task-close.md, workflow.md §3/§11).
#  10. #270's permanent cross-check (checkToolModulesRegistered /
#      "tool-modules-consistency"): every name in READ_TOOLS,
#      ARCHITECT_ONLY_TOOLS or any ROLE_TOOL_MATRIX entry has a REAL,
#      registered tools/*.cjs module behind it — the permanent form of the
#      sweep that found mr_label_verify routed with no module ever
#      registered. Exercised against a mutation of EACH of the three
#      sources in turn (READ_TOOLS, ARCHITECT_ONLY_TOOLS, and a
#      ROLE_TOOL_MATRIX entry — the exact source mr_label_verify's own gap
#      lived in) -> each refused, naming the missing tool; plus the
#      no-inventory-supplied skip case, and the REAL, current tools/*.cjs
#      inventory -> consistent.
#
# Every narrowing rule above is exercised in BOTH directions (allow and
# refuse), and each refusal case is one that would flip to "ok":true if its
# narrowing function were simply deleted from ROLE_TOOL_MATRIX — not merely
# a case the rule happens to also cover (mcp-gitlab review, MR !278: the
# oracle previously exercised only the allowing direction of some rules).
#
# Usage: sh tests/mcp-gitlab-permissions.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/mcp-gitlab/policy.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: policy script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

FAIL_COUNT=0
FAILURES=""

# assert_contains <label> <needle> <haystack>
assert_contains() {
  A_LABEL="$1"
  A_NEEDLE="$2"
  A_HAYSTACK="$3"

  if printf '%s\n' "$A_HAYSTACK" | grep -qF "$A_NEEDLE"; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected output to contain [$A_NEEDLE], got:
$(printf '%s\n' "$A_HAYSTACK" | sed 's/^/    | /')"
}

# run_cli <args...> -- runs the CLI, captures stdout into CLI_OUT.
run_cli() {
  CLI_OUT="$(node "$SCRIPT" permission "$@")"
}

# =====================================================================
# 1. Per role, one ALLOWED and one REFUSED call.
# =====================================================================

# Architect — everything, including a tool nothing else even lists.
run_cli architect status_transition
assert_contains "architect: allowed status_transition (blanket access)" '"ok":true' "$CLI_OUT"
run_cli architect made_up_tool_never_registered
assert_contains "architect: allowed even an unregistered tool name" '"ok":true' "$CLI_OUT"

# Coder — reads (health) allowed; an approval-label tool (Reviewer/QA-only) refused.
run_cli coder health
assert_contains "coder: allowed health (reads)" '"ok":true' "$CLI_OUT"
run_cli coder mr_label_verify '{"action":"add","label":"review::approved"}'
assert_contains "coder: refused mr_label_verify (not on this role's matrix)" '"ok":false' "$CLI_OUT"
assert_contains "coder: refusal names the role" '"role":"coder"' "$CLI_OUT"
assert_contains "coder: refusal names the tool" '"tool":"mr_label_verify"' "$CLI_OUT"

# DevOps — reads allowed; mr_thread_resolve (Reviewer/QA-only) refused.
run_cli devops health
assert_contains "devops: allowed health (reads)" '"ok":true' "$CLI_OUT"
run_cli devops mr_thread_resolve '{"threadAuthorRole":"devops"}'
assert_contains "devops: refused mr_thread_resolve (not on this role's matrix)" '"ok":false' "$CLI_OUT"

# Tech-Writer — reads allowed; mr_label_verify refused.
run_cli tech-writer health
assert_contains "tech-writer: allowed health (reads)" '"ok":true' "$CLI_OUT"
run_cli tech-writer mr_label_verify '{"action":"add","label":"qa::passed"}'
assert_contains "tech-writer: refused mr_label_verify (not on this role's matrix)" '"ok":false' "$CLI_OUT"

# Reviewer — its own approval label allowed; the other role's own label refused.
run_cli reviewer mr_label_verify '{"action":"add","label":"review::approved"}'
assert_contains "reviewer: allowed own approval label" '"ok":true' "$CLI_OUT"
run_cli reviewer mr_label_verify '{"action":"add","label":"qa::passed"}'
assert_contains "reviewer: refused qa's own approval label" '"ok":false' "$CLI_OUT"

# QA — its own approval label allowed; mr_create (execution-role-only) refused.
run_cli qa mr_label_verify '{"action":"add","label":"qa::passed"}'
assert_contains "qa: allowed own approval label" '"ok":true' "$CLI_OUT"
run_cli qa mr_create '{"draft":true}'
assert_contains "qa: refused mr_create (not on this role's matrix)" '"ok":false' "$CLI_OUT"

# Runner — reads allowed; everything else, even handoff_signal, refused.
run_cli runner health
assert_contains "runner: allowed health (reads only)" '"ok":true' "$CLI_OUT"
run_cli runner handoff_signal '{"taskIid":262}' '{"ownTaskIid":262}'
assert_contains "runner: refused handoff_signal (reads only, no carve-out)" '"ok":false' "$CLI_OUT"

# =====================================================================
# 2. Deny-by-default: an unregistered tool name is refused for every
#    non-Architect role, allowed for the Architect (already asserted above).
# =====================================================================
for ROLE in coder devops tech-writer reviewer qa runner; do
  run_cli "$ROLE" made_up_tool_never_registered
  assert_contains "deny-by-default: $ROLE refused on an unregistered tool" '"ok":false' "$CLI_OUT"
  assert_contains "deny-by-default: $ROLE refusal names the default posture" 'default posture is deny' "$CLI_OUT"
done

# =====================================================================
# 3. Narrowing: handoff_signal on the session's OWN Task is allowed; on
#    someone else's Task it is refused — for every role that carries the
#    carve-out at all (Runner deliberately excluded, asserted above).
# =====================================================================
for ROLE in coder devops tech-writer reviewer qa; do
  run_cli "$ROLE" handoff_signal '{"taskIid":262}' '{"ownTaskIid":262}'
  assert_contains "narrowing: $ROLE allowed handoff_signal on its own Task" '"ok":true' "$CLI_OUT"

  run_cli "$ROLE" handoff_signal '{"taskIid":999}' '{"ownTaskIid":262}'
  assert_contains "narrowing: $ROLE refused handoff_signal on someone else's Task" '"ok":false' "$CLI_OUT"
  assert_contains "narrowing: $ROLE refusal names the narrowing rule" '"rule":"permission-narrow"' "$CLI_OUT"
done

# A call with no ownTaskIid context at all is refused too, not waved through.
run_cli coder handoff_signal '{"taskIid":262}'
assert_contains "narrowing: missing session context (ownTaskIid) refused, not assumed" '"ok":false' "$CLI_OUT"

# =====================================================================
# 4. Narrowing: mr_create/mr_update draft-only, per role that carries the
#    tool at all — draft:true is allowed; draft:false/omitted is REFUSED.
#    Each refusal case below would pass through as "ok":true if
#    narrowMrDraftOnly were deleted (the tool would still match the role's
#    own matrix entry with no narrowing function), so it genuinely exercises
#    the refusing branch, not just the allowing one.
# =====================================================================
for ROLE in coder devops tech-writer; do
  for TOOL in mr_create mr_update; do
    run_cli "$ROLE" "$TOOL" '{"draft":true}'
    assert_contains "narrowing: $ROLE allowed $TOOL with draft:true" '"ok":true' "$CLI_OUT"

    run_cli "$ROLE" "$TOOL" '{"draft":false}'
    assert_contains "narrowing: $ROLE refused $TOOL with draft:false" '"ok":false' "$CLI_OUT"
    assert_contains "narrowing: $ROLE refusal names the narrowing rule" '"rule":"permission-narrow"' "$CLI_OUT"

    run_cli "$ROLE" "$TOOL"
    assert_contains "narrowing: $ROLE refused $TOOL with no draft argument at all" '"ok":false' "$CLI_OUT"
  done
done

# =====================================================================
# 5. Narrowing: mr_label_verify is add-only — Reviewer/QA may ADD their own
#    approval label but may never REMOVE it either. This exercises the
#    add-only branch specifically (action:"remove" on the role's OWN,
#    otherwise-valid label) rather than only the own-label branch already
#    covered in section 1 above; deleting the `action !== 'add'` check would
#    turn this refusal into an "ok":true.
# =====================================================================
run_cli reviewer mr_label_verify '{"action":"remove","label":"review::approved"}'
assert_contains "narrowing: reviewer refused removing its own approval label" '"ok":false' "$CLI_OUT"
assert_contains "narrowing: reviewer add-only refusal names the narrowing rule" '"rule":"permission-narrow"' "$CLI_OUT"

run_cli qa mr_label_verify '{"action":"remove","label":"qa::passed"}'
assert_contains "narrowing: qa refused removing its own approval label" '"ok":false' "$CLI_OUT"
assert_contains "narrowing: qa add-only refusal names the narrowing rule" '"rule":"permission-narrow"' "$CLI_OUT"

# =====================================================================
# 6. Narrowing: mr_thread_resolve own-thread-only. threadAuthorRole is a
#    session CONTEXT fact (never a call argument — mcp-gitlab review, MR
#    !278, Blocker finding): a role may resolve a thread whose resolved
#    author role (in context) matches its own, and is refused otherwise,
#    even though a call could freely CLAIM any threadAuthorRole in args.
# =====================================================================
run_cli reviewer mr_thread_resolve '{}' '{"threadAuthorRole":"reviewer"}'
assert_contains "narrowing: reviewer allowed resolving its own thread" '"ok":true' "$CLI_OUT"

run_cli reviewer mr_thread_resolve '{}' '{"threadAuthorRole":"qa"}'
assert_contains "narrowing: reviewer refused resolving qa's thread" '"ok":false' "$CLI_OUT"
assert_contains "narrowing: reviewer mr_thread_resolve refusal names the narrowing rule" '"rule":"permission-narrow"' "$CLI_OUT"

run_cli qa mr_thread_resolve '{}' '{"threadAuthorRole":"qa"}'
assert_contains "narrowing: qa allowed resolving its own thread" '"ok":true' "$CLI_OUT"

run_cli qa mr_thread_resolve '{}' '{"threadAuthorRole":"reviewer"}'
assert_contains "narrowing: qa refused resolving reviewer's thread" '"ok":false' "$CLI_OUT"

# A caller CLAIMING authorship via args (never context) must not be trusted —
# this is the exact defect the Blocker finding named: with no context at
# all, the call is refused even though args names a matching role.
run_cli reviewer mr_thread_resolve '{"threadAuthorRole":"reviewer"}'
assert_contains "narrowing: mr_thread_resolve ignores an args-only authorship claim" '"ok":false' "$CLI_OUT"

# =====================================================================
# 7. Refusal shape: a refusal on an Architect-only tool names the
#    operation the role should have called instead, where one exists.
# =====================================================================
run_cli coder status_transition
assert_contains "suggestion: names the Architect-only rule" "Architect's sole authority" "$CLI_OUT"
assert_contains "suggestion: points at handoff_signal instead" 'handoff_signal' "$CLI_OUT"

# =====================================================================
# 8. A recognized role but an empty/missing tool argument is a CLI-level
#    usage refusal, never a silent allow.
# =====================================================================
run_cli not-a-real-role health
assert_contains "unrecognized role refused, names allowed roles" '"ok":false' "$CLI_OUT"
assert_contains "unrecognized role refusal names the allowed set" '"architect"' "$CLI_OUT"

# =====================================================================
# 9. Routing for #257's branches/tags/pipelines/milestones/label-events
#    tools: a read-only one is reachable by every role (Runner included —
#    the most restricted role, so this also proves it is genuinely on
#    READ_TOOLS rather than on some role-specific carve-out), and an
#    Architect-only one (branch creation, workflow.md §3) is refused for a
#    non-Architect role, per the default-deny posture, exactly like any
#    other tool absent from that role's own matrix entry.
# =====================================================================
run_cli runner branch_get
assert_contains "routing: runner allowed branch_get (reads)" '"ok":true' "$CLI_OUT"
run_cli coder pipeline_list
assert_contains "routing: coder allowed pipeline_list (reads)" '"ok":true' "$CLI_OUT"

run_cli coder branch_create '{"name":"x"}'
assert_contains "routing: coder refused branch_create (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

# =====================================================================
# 10. Routing for #254's execution-report/park/comment tools: report_get
#    and comments_list (the two READS) are reachable by every role via
#    READ_TOOLS -- proven here with Runner, the most restricted role, the
#    same way section 9 above proves branch_get with Runner rather than a
#    role that might carry its own carve-out. The seven WRITE tools are
#    Architect-only (core/task-close.md's "dispatches ... known only to the
#    orchestrating Architect"; workflow.md §11's "an execution role stops
#    and returns its question") -- refused for a non-Architect role by the
#    same default-deny posture as any other tool absent from that role's
#    own matrix entry. One write tool (report_open) is exercised here; all
#    seven are covered together by section 11's real-tool-inventory case
#    (d) below, which discovers every registered tools/*.cjs name and would
#    go red if any of the seven lost its ARCHITECT_ONLY_TOOLS entry (proven
#    by hand while implementing this section: temporarily removing
#    'report_open' from ARCHITECT_ONLY_TOOLS in policy.cjs turned case (d)
#    red with a "stale by omission" reason naming it; restoring the entry
#    turned it green again).
# =====================================================================
run_cli runner report_get
assert_contains "routing: runner allowed report_get (reads)" '"ok":true' "$CLI_OUT"
run_cli coder comments_list
assert_contains "routing: coder allowed comments_list (reads)" '"ok":true' "$CLI_OUT"

run_cli coder report_open '{}'
assert_contains "routing: coder refused report_open (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

# =====================================================================
# 11. ARCHITECT_ONLY_TOOLS consistency (#257 review, MR !282, Major
#    finding): the list is otherwise pure documentation -- nothing in
#    checkToolPermission reads it -- so this oracle drives the dedicated
#    `architect-only-consistency` CLI subcommand
#    (checkArchitectOnlyToolsConsistency in policy.cjs) and asserts it
#    fails in BOTH directions:
#      a) a name in ARCHITECT_ONLY_TOOLS reachable by a non-Architect role
#         (the list would be lying about being Architect-only);
#      b) a genuinely registered tool name unreachable by any
#         non-Architect role but absent from ARCHITECT_ONLY_TOOLS (stale
#         by omission).
#    Cases (b) and (c) below use the `options` override parameters
#    (readTools/architectOnlyTools/toolNames) to synthesize each
#    inconsistent scenario WITHOUT ever editing policy.cjs's own real
#    data -- each would flip to "ok":true if the corresponding check in
#    checkArchitectOnlyToolsConsistency were deleted. Case (d) then runs
#    the check against this repository's REAL, currently-registered tool
#    inventory (tools/*.cjs), proving the actual, present-day wiring is
#    consistent -- not merely that the function can theoretically fail.
# =====================================================================
run_cli_consistency() {
  CLI_OUT="$(node "$SCRIPT" architect-only-consistency "$@")"
}

# (a) No overrides at all: the module's own real data, no tool-name
#     inventory supplied -- the staleness direction is vacuously skipped
#     (toolNames defaults to []), but direction (a) still runs against the
#     real READ_TOOLS/ROLE_TOOL_MATRIX/ARCHITECT_ONLY_TOOLS and passes.
run_cli_consistency
assert_contains "architect-only-consistency: real data, no inventory supplied -> consistent" '"ok":true' "$CLI_OUT"

# (b) Direction 1 mutation: claim a READ_TOOLS name ("health", reachable by
#     every role) is Architect-only. Deleting the "reachable" check in
#     checkArchitectOnlyToolsConsistency would turn this into "ok":true.
run_cli_consistency '{"architectOnlyTools":["health"]}'
assert_contains "architect-only-consistency: a READ_TOOLS name claimed Architect-only -> refused" '"ok":false' "$CLI_OUT"
assert_contains "architect-only-consistency: names the reachable-but-listed problem" 'reachable by a non-Architect role' "$CLI_OUT"

# (c) Direction 2 mutation: a real-looking tool name unreachable by any
#     role and absent from ARCHITECT_ONLY_TOOLS -- stale by omission.
#     Deleting the "stale" check would turn this into "ok":true.
run_cli_consistency '{"toolNames":["totally_fake_tool_never_routed_anywhere"]}'
assert_contains "architect-only-consistency: unreachable+unlisted tool name -> refused" '"ok":false' "$CLI_OUT"
assert_contains "architect-only-consistency: names the stale-by-omission problem" 'stale by omission' "$CLI_OUT"

# (d) The real, currently-registered tool-name inventory (tools/*.cjs),
#     read the same way server.cjs's own auto-discovery does (by name
#     only -- this oracle does not duplicate server.cjs's shape
#     validation). Proves TODAY's actual wiring is consistent, not just
#     that the function can be made to fail on synthetic data.
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
REGISTERED_TOOL_NAMES_JSON="$(node -e '
  const fs = require("fs");
  const path = require("path");
  const dir = process.argv[1];
  const names = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".cjs"))
    .map((f) => require(path.join(dir, f)).name);
  process.stdout.write(JSON.stringify(names));
' "$TOOLS_DIR")"
run_cli_consistency "$(printf '{"toolNames":%s}' "$REGISTERED_TOOL_NAMES_JSON")"
assert_contains "architect-only-consistency: real tools/*.cjs inventory -> consistent" '"ok":true' "$CLI_OUT"

# =====================================================================
# 12. #270's permanent cross-check: every name policy.cjs actually routes
#    (READ_TOOLS/ARCHITECT_ONLY_TOOLS/ROLE_TOOL_MATRIX) has a REAL,
#    registered tools/*.cjs module behind it -- the exact gap that left
#    mr_label_verify routed with no module until this Task. Drives the
#    dedicated `tool-modules-consistency` CLI subcommand
#    (checkToolModulesRegistered in policy.cjs).
# =====================================================================
run_cli_tool_modules() {
  CLI_OUT="$(node "$SCRIPT" tool-modules-consistency "$@")"
}

# (e) Synthetic case: claim a role may call a tool name no module
#     registers, via READ_TOOLS -> refused, naming the missing tool.
#     Deleting the missing-module check in checkToolModulesRegistered
#     would turn this into "ok":true. This is the READ_TOOLS source of
#     the three checkToolModulesRegistered actually sweeps; it alone does
#     NOT prove the other two sources (ARCHITECT_ONLY_TOOLS,
#     ROLE_TOOL_MATRIX) are exercised -- mr_label_verify, the gap this
#     whole Task exists to close, lived in a ROLE_TOOL_MATRIX entry, so
#     (e-arch)/(e-role) below inject the phantom name into each of those
#     two sources in turn, the same way this case does for READ_TOOLS.
run_cli_tool_modules '{"readTools":["totally_unrouted_no_module_ever_registered"],"toolNames":["health"]}'
assert_contains "tool-modules-consistency: a policy name with no module -> refused" '"ok":false' "$CLI_OUT"
assert_contains "tool-modules-consistency: names the missing tool" 'totally_unrouted_no_module_ever_registered' "$CLI_OUT"

# (e-arch) Same mutation, but the phantom name is injected into
#     ARCHITECT_ONLY_TOOLS instead of READ_TOOLS -- proves the sweep
#     actually walks this second source rather than only ever reading
#     READ_TOOLS. Deleting ARCHITECT_ONLY_TOOLS from the `named` set
#     built inside checkToolModulesRegistered would turn this into
#     "ok":true.
run_cli_tool_modules '{"architectOnlyTools":["totally_unrouted_architect_only_no_module_ever_registered"],"toolNames":["health"]}'
assert_contains "tool-modules-consistency: an ARCHITECT_ONLY_TOOLS name with no module -> refused" '"ok":false' "$CLI_OUT"
assert_contains "tool-modules-consistency: names the missing ARCHITECT_ONLY_TOOLS tool" 'totally_unrouted_architect_only_no_module_ever_registered' "$CLI_OUT"

# (e-role) Same mutation again, but the phantom name is injected into one
#     ROLE_TOOL_MATRIX entry's own `tools` keys -- the EXACT source
#     mr_label_verify actually went missing from (it was routed into the
#     reviewer/qa ROLE_TOOL_MATRIX entries with no module ever
#     registered, #270's own dispatch text). Deleting the ROLE_TOOL_MATRIX
#     walk inside checkToolModulesRegistered would turn this into
#     "ok":true -- this is the one case of the three that reproduces the
#     actual historical gap, not merely a structurally similar one.
run_cli_tool_modules '{"roleToolMatrix":{"reviewer":{"tools":{"totally_unrouted_role_matrix_no_module_ever_registered":null}}},"toolNames":["health"]}'
assert_contains "tool-modules-consistency: a ROLE_TOOL_MATRIX name with no module -> refused" '"ok":false' "$CLI_OUT"
assert_contains "tool-modules-consistency: names the missing ROLE_TOOL_MATRIX tool" 'totally_unrouted_role_matrix_no_module_ever_registered' "$CLI_OUT"

# (f) No inventory supplied at all -- vacuously skipped, never reported as
#     "everything is missing".
run_cli_tool_modules
assert_contains "tool-modules-consistency: no inventory supplied -> skipped, not a false failure" '"ok":true' "$CLI_OUT"
assert_contains "tool-modules-consistency: skip is explicit" '"skipped":true' "$CLI_OUT"

# (g) The real, currently-registered tool-name inventory (same
#     REGISTERED_TOOL_NAMES_JSON computed for case (d) above) -> every
#     name policy.cjs routes has a real module behind it today, including
#     mr_label_verify/item_close/item_reopen/release_create (#270).
run_cli_tool_modules "$(printf '{"toolNames":%s}' "$REGISTERED_TOOL_NAMES_JSON")"
assert_contains "tool-modules-consistency: real tools/*.cjs inventory -> consistent" '"ok":true' "$CLI_OUT"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mcp-gitlab-permissions.test.sh cases passed (per-role allow+refuse, deny-by-default, handoff-own-Task/mr-draft-only/mr-label-add-only/thread-resolve-own-thread narrowing, #257 and #254 read-tool/Architect-only-tool routing, ARCHITECT_ONLY_TOOLS consistency both directions, tool-modules-consistency real-inventory sweep)"
