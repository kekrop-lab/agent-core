#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CORR-3 - report_correct_mined_fields is Architect-only (section 10)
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
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#262's own
# "Oracle" text).
#
# Scenarios (per #262's own Oracle section):
#   1. Per role, one ALLOWED and one REFUSED call.
#   2. Deny-by-default: an unregistered/unknown tool name is refused for
#      every non-Architect role, and allowed for the Architect.
#   3. FINAL, #335 (deleted narrowHandoffOwnTaskOnly outright — see
#      policy.cjs's own comment where that function used to live, right
#      above ROLE_TOOL_MATRIX): handoff_signal has no argument-level
#      narrowing at all any more, permanently — there is no live GitLab-side
#      fact this server could ever check "the session's own Task" against.
#      This section pins that boundary: handoff_signal is allowed for a role
#      that carries the tool at all, REGARDLESS of taskIid or ownTaskIid
#      context (own Task, someone else's Task, or no context at all) —
#      proving the TOOL-level grant is everything this tool is gated by.
#   4. mr_create/mr_update draft-only narrowing: refused without draft:true.
#   5. mr_label_verify add-only narrowing: refused on action:"remove", even
#      for the role's own, otherwise-valid approval label.
#   5b. #516: review::not-applicable (the Architect-only merge-gate carve-out
#      alongside review::approved) is refused for Reviewer AND QA via the
#      SAME narrowApprovalLabelOnly function (neither maps to it in
#      APPROVAL_LABEL_BY_ROLE), refused for Coder via the plain default-deny
#      path (mr_label_verify is not on its matrix at all), and allowed for
#      the Architect (FULL_ACCESS_ROLES bypasses narrowing entirely).
#   6. UPDATED, #335 (replacing #334 rework r1's "deliberately NOT wired"
#      holding position — reversed for THIS rule specifically):
#      mr_thread_resolve's own-thread-only narrowing (narrowResolveOwnThreadOnly)
#      is NOW ENFORCED. Unlike handoff_signal's rule, a real per-call fact
#      exists for thread authorship (server.cjs's own
#      resolveThreadAuthorRoleContext resolves it live from GitLab — see its
#      own header), so #335 wired this one into ROLE_TOOL_MATRIX for real.
#      This section drives checkToolPermission DIRECTLY with an explicit
#      context.threadAuthorRole claim (proving the FUNCTION enforces it
#      correctly, independent of how server.cjs produces that context in
#      production): own-thread allowed, the other role's thread refused,
#      and — a REVERSAL from the #334 rework r1 behaviour this file used to
#      pin — no context supplied at all is now refused too, not allowed.
#   7. #257's routing: a read-only tool (branch_get/pipeline_list) reachable
#      by every role via READ_TOOLS, an Architect-only tool (branch_create)
#      refused for a non-Architect role by the default-deny posture. #361
#      extends this same section with pipeline_cancel/job_cancel, the same
#      shape as pipeline_retry/job_retry already carry via
#      ARCHITECT_ONLY_TOOLS — refused for coder, allowed for architect. #427
#      extends it again with job_play, the identical shape; #428 extends it
#      once more with release_update, the identical shape beside
#      release_create/release_delete. #429 extends it with release_get/
#      release_list — the OPPOSITE shape: READ, not Architect-only, so both
#      are proven reachable via READ_TOOLS instead.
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
#      decision (REP-DISP-1, REP-DISP-2, workflow.md §3/§11).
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
# Every WIRED narrowing rule above (narrowMrDraftOnly, narrowApprovalLabelOnly,
# and — as of #335 — narrowResolveOwnThreadOnly) is exercised in BOTH
# directions (allow and refuse), and each refusal case is one that would flip
# to "ok":true if its narrowing function were simply deleted from
# ROLE_TOOL_MATRIX — not merely a case the rule happens to also cover
# (mcp-gitlab review, MR !278: the oracle previously exercised only the
# allowing direction of some rules). Item 3 above (handoff_signal) is the one
# rule with NO narrowing function at all any more (#335 deleted it outright,
# see policy.cjs's own comment) and is exercised the opposite way on purpose:
# proving the "on someone else's Task" case is ALLOWED, not refused — the
# permanent state, not a placeholder for a future rewiring.
#
# SCOPE, MADE EXPLICIT (#334, still true): every case in this file drives
# policy.cjs's own `checkToolPermission` DIRECTLY, via its `permission` CLI
# subcommand — it proves the FUNCTION decides correctly, never that
# anything on a real server's own call path actually invokes it (including,
# for item 6's mr_thread_resolve cases, that the LIVE context resolution in
# server.cjs actually produces the `threadAuthorRole` claims this file feeds
# in by hand). The BEHAVIOURAL counterpart — real "tools/call" requests
# driven through a real `server.cjs` subprocess, asserting the actual
# refusal a non-Architect role gets, AND (as of #335) that
# `resolveThreadAuthorRoleContext`'s own live GitLab lookups actually gate
# `mr_thread_resolve` end to end — lives in `tests/mcp-gitlab-server.test.sh`'s
# own permission-gate section.
# Keep both: this file is still the right place for exhaustive per-rule
# coverage (every narrowing function, both directions, consistency checks);
# the server test is the right place for "is the gate actually wired", a
# question this file's own shape cannot answer.
#
# Usage: sh tests/mcp-gitlab-permissions.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-ID-10 — the role-to-tool matrix is enforced
#   MCP-ADM-21 — the DevOps server serves variable_list, variable_set and variable_delete for the project and never variable_get
#   MCP-ADM-22 — DevOps is the one execution role provisioned as a project Maintainer
#   MCP-ADM-24 — the DevOps Maintainer role requires the default branch to allow push to No one
#   MCP-MR-19 — mr_label_verify is add-only: action "remove" is refused for Reviewer and QA
#   MCP-MR-24 — the Reviewer may add review::no-behaviour-change via mr_label_verify, QA may not
#   MCP-MR-31 — the Reviewer may add review::bug-confirmed via mr_label_verify, QA may not
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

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
# 3. NOT ENFORCED (#334 rework r1, Architect decision — see the file header
#    for the full record): handoff_signal is allowed for a role that carries
#    the tool at all, REGARDLESS of taskIid/ownTaskIid — own Task, someone
#    else's Task, or no context supplied at all. Every case below WOULD flip
#    to "ok":false if narrowHandoffOwnTaskOnly were rewired back into
#    ROLE_TOOL_MATRIX for this tool — that is exactly what this section pins
#    against regressing silently.
# =====================================================================
for ROLE in coder devops tech-writer reviewer qa; do
  run_cli "$ROLE" handoff_signal '{"taskIid":262}' '{"ownTaskIid":262}'
  assert_contains "tool-level: $ROLE allowed handoff_signal on its own Task" '"ok":true' "$CLI_OUT"

  run_cli "$ROLE" handoff_signal '{"taskIid":999}' '{"ownTaskIid":262}'
  assert_contains "not-enforced: $ROLE allowed handoff_signal on a DIFFERENT Task too (own-Task narrowing is not applied)" '"ok":true' "$CLI_OUT"
done

# Even with no session context at all, the call is allowed — the tool-level
# grant no longer depends on ownTaskIid ever being supplied.
run_cli coder handoff_signal '{"taskIid":262}'
assert_contains "not-enforced: missing session context (ownTaskIid) no longer refused" '"ok":true' "$CLI_OUT"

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
# 5b. #516: review::not-applicable is the Architect-only carve-out
#    narrowApprovalLabelOnly must keep off Reviewer AND QA — neither maps to
#    it in APPROVAL_LABEL_BY_ROLE, so it is refused for both exactly like any
#    other label that is not the calling role's own (this is the SAME
#    narrowing function as section 1/5 above, exercised against a THIRD
#    label neither role may ever add). Coder has no mr_label_verify entry on
#    its matrix at all, so it hits the plain default-deny path, never the
#    narrowing function — both refusal paths are exercised so a future
#    change wiring mr_label_verify onto Coder's own matrix (which would
#    skip this narrowing function) is caught here too. Architect bypasses
#    ROLE_TOOL_MATRIX/narrowing entirely (FULL_ACCESS_ROLES) and is allowed.
# =====================================================================
run_cli reviewer mr_label_verify '{"action":"add","label":"review::not-applicable"}'
assert_contains "narrowing: reviewer refused adding review::not-applicable" '"ok":false' "$CLI_OUT"
assert_contains "narrowing: reviewer refusal names the narrowing rule" '"rule":"permission-narrow"' "$CLI_OUT"

run_cli qa mr_label_verify '{"action":"add","label":"review::not-applicable"}'
assert_contains "narrowing: qa refused adding review::not-applicable" '"ok":false' "$CLI_OUT"
assert_contains "narrowing: qa refusal names the narrowing rule" '"rule":"permission-narrow"' "$CLI_OUT"

# #801 (MCP-MR-24): the Reviewer may add the chore verdict label; QA may not.
run_cli reviewer mr_label_verify '{"action":"add","label":"review::no-behaviour-change"}'
assert_contains "narrowing: reviewer allowed adding review::no-behaviour-change" '"ok":true' "$CLI_OUT"
run_cli qa mr_label_verify '{"action":"add","label":"review::no-behaviour-change"}'
assert_contains "narrowing: qa refused adding review::no-behaviour-change" '"rule":"permission-narrow"' "$CLI_OUT"

# #818 (MCP-MR-19, MCP-MR-31): the Reviewer may add the bug verdict label; QA may not.
run_cli reviewer mr_label_verify '{"action":"add","label":"review::bug-confirmed"}'
assert_contains "narrowing: reviewer allowed adding review::bug-confirmed" '"ok":true' "$CLI_OUT"
run_cli qa mr_label_verify '{"action":"add","label":"review::bug-confirmed"}'
assert_contains "narrowing: qa refused adding review::bug-confirmed" '"rule":"permission-narrow"' "$CLI_OUT"

run_cli coder mr_label_verify '{"action":"add","label":"review::not-applicable"}'
assert_contains "coder: refused review::not-applicable (not on this role's matrix at all)" '"ok":false' "$CLI_OUT"
assert_contains "coder: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

run_cli architect mr_label_verify '{"action":"add","label":"review::not-applicable"}'
assert_contains "architect: allowed adding review::not-applicable (full access, unnarrowed)" '"ok":true' "$CLI_OUT"

# #899 (MCP-ADM-21): the DevOps server serves variable_list and variable_set and never
# variable_get (it returns a value); no other execution role gains either tool.
run_cli devops variable_list
assert_contains "devops: allowed variable_list" '"ok":true' "$CLI_OUT"
run_cli devops variable_set '{"key":"SOME_KEY","value":"x"}'
assert_contains "devops: allowed variable_set" '"ok":true' "$CLI_OUT"
run_cli devops variable_delete '{"key":"SOME_KEY"}'
assert_contains "devops: allowed variable_delete (MCP-ADM-25)" '"ok":true' "$CLI_OUT"
run_cli devops group_variable_delete '{"key":"SOME_KEY"}'
assert_contains "devops: refused group_variable_delete (Architect-only, MCP-ADM-26)" '"ok":false' "$CLI_OUT"
run_cli devops variable_get '{"key":"SOME_KEY"}'
assert_contains "devops: refused variable_get (returns a value)" '"ok":false' "$CLI_OUT"
assert_contains "devops: variable_get refusal names the tool" '"tool":"variable_get"' "$CLI_OUT"
for ROLE in coder reviewer qa runner tech-writer; do
  for TOOL in variable_list variable_set variable_get variable_delete group_variable_delete; do
    run_cli "$ROLE" "$TOOL"
    assert_contains "$ROLE: refused $TOOL (only DevOps and the Architect reach variables)" '"ok":false' "$CLI_OUT"
  done
done
run_cli architect variable_get
assert_contains "architect: still allowed variable_get" '"ok":true' "$CLI_OUT"
run_cli architect variable_delete
assert_contains "architect: allowed variable_delete" '"ok":true' "$CLI_OUT"
run_cli architect group_variable_delete
assert_contains "architect: allowed group_variable_delete" '"ok":true' "$CLI_OUT"

# #899 (MCP-ADM-22, MCP-ADM-24): the shipped contract text states DevOps as the one Maintainer
# execution role and the default-branch push precondition. Each needle is a phrase of the
# vendored source, so deleting the sentence turns the case red.
WF_TEXT="$(cat "$REPO_ROOT/core/workflow.md")"
assert_contains "contract: workflow.md names DevOps as the one Maintainer execution role" \
  'DevOps is the one execution role provisioned as a project Maintainer' "$WF_TEXT"
assert_contains "contract: workflow.md states the push-to-No-one precondition" \
  'allows push to **No one**' "$WF_TEXT"
TEMPLATE_TEXT="$(cat "$REPO_ROOT/core/templates/project_params.md")"
assert_contains "contract: project_params template records Maintainer (40) for DevOps" \
  'Maintainer (40) for DevOps' "$TEMPLATE_TEXT"
assert_contains "contract: project_params template records the push-to-No-one precondition" \
  'allows push to "No one"' "$TEMPLATE_TEXT"
SKILL_TEXT="$(cat "$REPO_ROOT/core/skills/devops/SKILL.md")"
# "Never read a value" is no longer retold in the skill: the matrix refuses variable_get (asserted above), so
# the skill keeps the identity line and the rule the matrix cannot enforce (set only a value the Task hands over).
assert_contains "contract: devops SKILL states the Maintainer identity" \
  'Your identity is a project Maintainer' "$SKILL_TEXT"
assert_contains "contract: devops SKILL says to set only a value the Task hands over" \
  'Set only a value the Task hands you' "$SKILL_TEXT"

# =====================================================================
# 6. ENFORCED (#335, replacing #334 rework r1's "not enforced" — see the
#    file header for the full record). mr_thread_resolve's own-thread-only
#    narrowing (threadAuthorRole, a session CONTEXT fact — mcp-gitlab
#    review, MR !278, Blocker finding) is now wired into ROLE_TOOL_MATRIX:
#    a role resolving its OWN thread is allowed, the OTHER role's thread is
#    refused, and no context at all is refused too (production never omits
#    it for this tool — server.cjs's resolveThreadAuthorRoleContext always
#    supplies one, even when it is `{}` on a lookup failure — so a missing
#    context here means "cannot verify the claim", refused exactly like an
#    explicit mismatch). Each refusal below would flip to "ok":true if
#    narrowResolveOwnThreadOnly were deleted from ROLE_TOOL_MATRIX.
# =====================================================================
run_cli reviewer mr_thread_resolve '{}' '{"threadAuthorRole":"reviewer"}'
assert_contains "enforced: reviewer allowed resolving its own thread" '"ok":true' "$CLI_OUT"

run_cli reviewer mr_thread_resolve '{}' '{"threadAuthorRole":"qa"}'
assert_contains "enforced: reviewer refused resolving qa's thread" '"ok":false' "$CLI_OUT"
assert_contains "enforced: refusal names the narrowing rule" '"rule":"permission-narrow"' "$CLI_OUT"

run_cli qa mr_thread_resolve '{}' '{"threadAuthorRole":"qa"}'
assert_contains "enforced: qa allowed resolving its own thread" '"ok":true' "$CLI_OUT"

run_cli qa mr_thread_resolve '{}' '{"threadAuthorRole":"reviewer"}'
assert_contains "enforced: qa refused resolving reviewer's thread" '"ok":false' "$CLI_OUT"

# No context at all is refused too — a REVERSAL from the #334 rework r1
# behaviour this file used to pin (that version allowed a missing context).
run_cli reviewer mr_thread_resolve '{"threadAuthorRole":"reviewer"}'
assert_contains "enforced: mr_thread_resolve refused with no session context at all" '"ok":false' "$CLI_OUT"
assert_contains "enforced: missing-context refusal names the reason" 'requires the session context' "$CLI_OUT"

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

# #429's release_get/release_list -- READ, not Architect-only (deliberately
# diverging from release_create/release_update/release_delete right beside
# them): reachable by every role via READ_TOOLS, proven here with Runner,
# the most restricted role, the same way branch_get is proven just above.
run_cli runner release_get '{"tagName":"v1.0.0"}'
assert_contains "routing: runner allowed release_get (reads)" '"ok":true' "$CLI_OUT"
run_cli runner release_list
assert_contains "routing: runner allowed release_list (reads)" '"ok":true' "$CLI_OUT"

run_cli coder branch_create '{"name":"x"}'
assert_contains "routing: coder refused branch_create (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

# #361's pipeline_cancel/job_cancel — Architect-only, same authority as
# pipeline_retry/job_retry right beside them: a non-Architect role is
# refused by the same default-deny posture, the Architect is allowed.
run_cli coder pipeline_cancel '{"pipelineId":1}'
assert_contains "routing: coder refused pipeline_cancel (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

run_cli coder job_cancel '{"jobId":1}'
assert_contains "routing: coder refused job_cancel (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

run_cli architect pipeline_cancel '{"pipelineId":1}'
assert_contains "routing: architect allowed pipeline_cancel" '"ok":true' "$CLI_OUT"
run_cli architect job_cancel '{"jobId":1}'
assert_contains "routing: architect allowed job_cancel" '"ok":true' "$CLI_OUT"

# #1081's mr_pipeline_create: starting an MR pipeline is the Architect's act, the
# same default-deny posture as pipeline_retry/pipeline_cancel above.
run_cli coder mr_pipeline_create '{"mrIid":1}'
assert_contains "routing: coder refused mr_pipeline_create (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"
run_cli architect mr_pipeline_create '{"mrIid":1}'
assert_contains "routing: architect allowed mr_pipeline_create" '"ok":true' "$CLI_OUT"

# #427's job_play — Architect-only, same authority as job_retry/job_cancel/
# pipeline_retry/pipeline_cancel right beside it: a non-Architect role is
# refused by the same default-deny posture, the Architect is allowed.
run_cli coder job_play '{"jobId":1}'
assert_contains "routing: coder refused job_play (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

run_cli architect job_play '{"jobId":1}'
assert_contains "routing: architect allowed job_play" '"ok":true' "$CLI_OUT"

# #428's release_update — Architect-only, same authority as
# release_create/release_delete/tag_create: a non-Architect role is refused
# by the same default-deny posture, the Architect is allowed.
run_cli coder release_update '{"tagName":"v1.0.0","description":"x"}'
assert_contains "routing: coder refused release_update (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

run_cli architect release_update '{"tagName":"v1.0.0","description":"x"}'
assert_contains "routing: architect allowed release_update" '"ok":true' "$CLI_OUT"

# #645's work_item_links/work_item_link_remove (child of Issue #643) — the
# SAME split as work_item_get/work_item_update right above them: the read is
# reachable by every role via READ_TOOLS (proven here with Runner, the most
# restricted role, same as release_get/release_list above), the mutation is
# Architect-only, same authority as work_item_create/work_item_update.
run_cli runner work_item_links '{"iid":1}'
assert_contains "routing: runner allowed work_item_links (reads)" '"ok":true' "$CLI_OUT"

run_cli coder work_item_link_remove '{"iid":1,"targetIid":2}'
assert_contains "routing: coder refused work_item_link_remove (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

run_cli architect work_item_link_remove '{"iid":1,"targetIid":2}'
assert_contains "routing: architect allowed work_item_link_remove" '"ok":true' "$CLI_OUT"

# Task #647's protected_branch_protect -- Architect-only, same authority as
# release_update/release_create/release_delete/tag_create right beside it: a
# non-Architect role is refused by the same default-deny posture, the
# Architect is allowed. protected_branches_list/protected_tags_list stay
# READ_TOOLS (proven in section 9 above), unlike this create-only sibling.
run_cli coder protected_branch_protect '{"name":"chore/release-v*","pushAccessLevel":40,"mergeAccessLevel":40}'
assert_contains "routing: coder refused protected_branch_protect (Architect-only)" '"ok":false' "$CLI_OUT"
assert_contains "routing: refusal names the default posture" 'default posture is deny' "$CLI_OUT"

run_cli architect protected_branch_protect '{"name":"chore/release-v*","pushAccessLevel":40,"mergeAccessLevel":40}'
assert_contains "routing: architect allowed protected_branch_protect" '"ok":true' "$CLI_OUT"

# =====================================================================
# 10. Routing for #254's execution-report/park/comment tools: report_get
#    and comments_list (the two READS) are reachable by every role via
#    READ_TOOLS -- proven here with Runner, the most restricted role, the
#    same way section 9 above proves branch_get with Runner rather than a
#    role that might carry its own carve-out. The seven WRITE tools are
#    Architect-only (REP-DISP-1, REP-DISP-2 -- "dispatches ... supplied by the
#    orchestrating Architect at dispatch time"; workflow.md §11's "an execution role stops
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

# REP-CORR-3: report_correct_mined_fields is Architect-only; a role without
# that permission is refused rather than borrowing another identity.
run_cli coder report_correct_mined_fields '{}'
assert_contains "routing: coder refused report_correct_mined_fields (REP-CORR-3)" '"ok":false' "$CLI_OUT"
run_cli architect report_correct_mined_fields '{}'
assert_contains "routing: architect allowed report_correct_mined_fields (REP-CORR-3)" '"ok":true' "$CLI_OUT"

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

echo "OK: all mcp-gitlab-permissions.test.sh cases passed (per-role allow+refuse, deny-by-default, mr-draft-only/mr-label-add-only/thread-resolve-own-thread narrowing enforced, review::not-applicable refused for reviewer/qa/coder and allowed for architect, handoff-own-Task permanently NOT enforced per #335, #257 and #254 read-tool/Architect-only-tool routing, ARCHITECT_ONLY_TOOLS consistency both directions, tool-modules-consistency real-inventory sweep)"
