# Script → GitLab-API declaration — agent-core / instructions

**Project-owned. Not vendored, not drift-guarded.** Split out of `.claude/project_params.md` §4 (the
`### Script → GitLab-API declaration` block): the declared block is parsed by
`scripts/check-script-api-facts-drift.cjs` and read by no role as prose, so it lives apart from the file
every role reads whole. Nothing in a consumer reads this file — no vendored tool parses it.

Every script under `tooling/` or `scripts/` that reaches this project's own GitLab API directly (never
through the MCP server, `docs/mcp-gitlab.md`) has exactly one entry below. `scripts/check-script-api-facts-drift.cjs`
reads this fenced block and nothing else in this document — see that script's own header for the full
sweep/comparison model, its documented detection limits, and its own explicit "what this does not
verify" list. Same shape as `ci-job-facts` above: DECLARED FIELDS ONLY, no prose fallback.

**`executionContext` is read from the script's own header, never re-derived or hand-transcribed.** For a
`tooling/*.sh`/`tooling/*.cjs` entry it is one of the six bucket words `Classified <bucket>, Task
#<iid> — <reason>.` (#445, widened by #547's `architect-only`) uses, and the checker re-greps that exact marker on every run — the header is
authoritative, this table is its derivative, exactly the posture `docs/decisions/tooling-execution-contexts.md`
already states for #445's own table. `scripts/` was deliberately never marked by #445 (it is this
repository's own never-vendored release/CI-publish tier — path alone already declares who runs it, see
that decision record's "Already correctly separated"); a `scripts/*` entry below therefore carries the
fixed sentinel `"ci-only-by-directory"` instead, with nothing to cross-check a marker against.

`reasonKind` is the Task's own two-word vocabulary: `"no-tool-possible"` ("no tool CAN exist here" — CI
with no MCP server reachable, a different GitLab project than this server is pinned to, a standalone CLI
script invoked outside any agent session, or a script whose whole point is to independently verify what
an MCP tool's own transport returns) or `"no-tool-yet"` (a plain, coverable operation with no tool for it
— debt, `trackedBy` names the Task).

```script-api-facts
[
  {
    "script": "tooling/backfill-dispatch-tokens.cjs",
    "executionContext": "human-only",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "GITLAB_TOKEN, read from the environment ONLY — no architect.pat/agent.pat fallback on purpose (its own Classified human-only marker, Task #318): a maintenance backfill tool, never invoked from a role's routine session.",
    "reasonKind": "no-tool-possible",
    "reason": "Human-invoked maintenance tool, run outside any agent/MCP session (its own Classified human-only marker) — no role's SKILL.md or agent-def ever names it. report_patch_dispatch refuses outright on an already-finalized report and report_correct_mined_fields only round-trips unknown keys verbatim; neither reaches the one-shot dispatches[]-token backfill this script performs (its own header, PROBLEM).",
    "trackedBy": null
  },
  {
    "script": "tooling/closing-keyword-guard.sh",
    "executionContext": "hybrid",
    "endpoints": [
      "GET /projects/:id/merge_requests/:iid"
    ],
    "credential": "GITLAB_TOKEN env var (the CI leg never sets it — the MR channel is never opened in CI, §4 above); when unset on the manual leg, a same-host architect.pat/agent.pat file read (git rev-parse --git-common-dir, field-notes.md §7).",
    "reasonKind": "no-tool-possible",
    "reason": "The CI-run commit-channel scan is pure `git log`, no API call at all. The MR title/description channel is opened only by the Architect's own manual pre-merge check, sharing ONE code path with the (currently unwired) CI leg on purpose — branching in an MCP-tool call for just the manual half would fork that single script the opposite way #437 found necessary. For an in-session caller only, the identical read is already covered by mr_get.",
    "trackedBy": null
  },
  {
    "script": "tooling/merge-gate-legs.sh",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id",
      "GET /projects/:id/protected_branches/:branch"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — the local slash-command path; never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "A standalone shell script the Architect runs directly (release-checklist step 2), not an MCP tool call — and its real value is the ENFORCED/DISCIPLINE-ONLY classification against --role-level plus the --accept-discipline / CI-wireable exit-code reconciliation, which no single tool call reproduces. FINDING (not fixed by this Task): the script's own header still claims 'no MCP tool exposes' the protected_branches read, citing #282 closed-without-adding — that is now stale, since protected_branches_list/protected_tags_list (#430, child of #426) landed on master since. The raw leg-3 read is therefore reachable via protected_branches_list for an in-session caller now; this script still runs its own curl because it is a non-session CLI tool and the classification/exit-code logic still has no tool-level equivalent — see this Task's own Follow-up.",
    "trackedBy": null
  },
  {
    "script": "tooling/pipeline-wait.sh",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/merge_requests/:iid (only when --mr-iid is given, to resolve its head pipeline)",
      "GET /projects/:id/pipelines/:pipeline_id (polled repeatedly, once per --poll-interval, until terminal or --timeout)"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — the same fallback and the same order as merge-gate-legs.sh/milestone-reconcile.sh, deliberately not widened to try a different role's PAT first (#491's widening was reverted as a defect); never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "pipeline_get (the MCP tool) answers instantly from whatever state the pipeline is in right now — it has no BLOCKING/wait capability at all, and adding one to an MCP tool would hold a call open for minutes, which the transport this project's MCP tools ride is not built for. This script's whole point is exactly that blocking wait, launched as a standalone background process whose own EXIT is the wake-up event, so its two GET endpoints are read the identical way pipeline_get/mr_get already do for a single in-session read, but the repeated-poll-until-terminal loop itself has no tool equivalent and is not something the MCP channel is well suited to (#497's own description).",
    "trackedBy": null
  },
  {
    "script": "tooling/milestone-reconcile.sh",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id (default_branch only, skipped when --target-branch is given)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "GET /projects/:id/merge_requests (paginated, per target branch)"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — the local slash-command path (core/workflow.md §12 step 8); never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "A standalone shell script the Architect runs directly for the release-checklist's milestone-wide sweep — comments_list/report_get cover a SINGLE Task's notes/report for an in-session caller, but this script needs every 'milestoned but not merged' item across a whole milestone plus its own four-rule outcome decision (milestone-reconcile-outcome.cjs) in one pass, which no tool batches. FINDING (not fixed here): the plain GET /projects/:id read (default_branch only) is otherwise already covered, for an in-session caller, by project_settings_get — this script keeps its own call because it is a non-session CLI tool, not because no tool exists for that one field.",
    "trackedBy": null
  },
  {
    "script": "tooling/milestone-reconcile-adoption.sh",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated)"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — the local slash-command path (docs/task-report.md); never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "Same reasoning as milestone-reconcile.sh: a standalone shell script performing a milestone-wide adoption-notes reconciliation sweep (docs/task-report.md) no single tool call batches; report_get covers one Task's report at a time for an in-session caller, not the whole-milestone cross-check this script performs.",
    "trackedBy": null
  },
  {
    "script": "tooling/post-mr-note.sh",
    "executionContext": "human-only",
    "endpoints": [
      "GET /projects/:id/merge_requests/:iid",
      "POST /projects/:id/merge_requests/:iid/discussions",
      "POST /projects/:id/merge_requests/:iid/discussions/:id/notes",
      "GET /projects/:id/merge_requests/:iid/notes/:id"
    ],
    "credential": "GITLAB_TOKEN, required, read from the environment only — its own header states no PAT-file fallback (Classified human-only marker, Task #318).",
    "reasonKind": "no-tool-possible",
    "reason": "Human escape hatch for when the MCP channel itself is unreachable (the `health` tool: call it before calling the channel down) — a human at a bare terminal has no agent session to call mr_thread_create/mr_thread_reply from at all. For an in-session caller, the identical reads/writes are already covered by mr_thread_create, mr_thread_reply and mr_thread_list.",
    "trackedBy": null
  },
  {
    "script": "tooling/provision-identities.sh",
    "executionContext": "human-only",
    "endpoints": [
      "GET /user (admin-check, before anything else)",
      "GET /users (?username=, existence lookup)",
      "POST /users (create, admin-only)",
      "GET /projects/:id/members/:user_id (membership lookup)",
      "POST /projects/:id/members (add member)",
      "POST /users/:id/personal_access_tokens (mint token, admin-only)"
    ],
    "credential": "GITLAB_ADMIN_TOKEN, required for a real run — read from the environment only, no architect.pat/agent.pat fallback (no execution role's own PAT is ever admin-scoped); --dry-run without a working admin token skips every endpoint above and prints the manual recipe instead.",
    "reasonKind": "no-tool-possible",
    "reason": "One-shot, per-consumer onboarding, symmetric with provision-tracker.sh above — run BEFORE any project MCP server or per-role secrets exist for that consumer, so there is no session to call a tool from. Independently of that timing: creating ANOTHER GitLab user and minting a personal access token FOR that user are both admin-only GitLab operations on any edition, permanently out of scope for a project-scoped MCP server whose own credential is never an instance administrator's — no tool could cover this even inside an established session.",
    "trackedBy": null
  },
  {
    "script": "tooling/provision-tracker.sh",
    "executionContext": "human-only",
    "endpoints": [
      "GET /projects/:id/labels (paginated)",
      "POST /projects/:id/labels"
    ],
    "credential": "GITLAB_TOKEN, required for a real run — read from the environment only; --dry-run works without a token.",
    "reasonKind": "no-tool-possible",
    "reason": "One-shot, per-consumer onboarding, run BEFORE any project MCP server or secrets exist for that consumer at all — there is no session, and so no MCP tool, to call yet. Its own header already names labels_ensure as the in-session equivalent once a project IS established; this script exists specifically for the moment before that is true.",
    "trackedBy": null
  },
  {
    "script": "tooling/report-schema-normalize.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "--host/--project required flags; GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — same resolution as the release-checklist scripts; never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "Its own header states the point directly: none of report_correct_mined_fields (round-trips unknown keys verbatim), report_patch_dispatch (refuses outright on an already-finalized report) or comment_update (refuses a report note outright) can reach the defect class this script exists for — a stray non-schema key surviving on an already-finalized report. Occasional maintainer tool, not wired into any role's routine duties.",
    "trackedBy": null
  },
  {
    "script": "tooling/sync-instructions.sh",
    "executionContext": "hybrid",
    "endpoints": [
      "GET /projects/:id/merge_requests (search for an existing sync MR)",
      "POST /projects/:id/merge_requests (create)"
    ],
    "credential": "AGENT_CORE_SYNC_TOKEN (masked, group-level CI/CD variable in CI); falling back, when unset, to a same-host architect.pat/agent.pat file read — the local slash-command path (its own header, Credentials).",
    "reasonKind": "no-tool-possible",
    "reason": "The CI leg has no MCP server reachable at all. The local leg is deliberately the SAME script as the CI button, zero logic fork (its own header, and #437's own finding) — mr_create/mr_update already cover the identical MR search/create/update for an in-session caller, but branching this script to use them only on the local leg would break the single-code-path guarantee that makes /sync-instructions trustworthy as the CI button's documented local counterpart.",
    "trackedBy": null
  },
  {
    "script": "scripts/contract-check.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": [
      "SEE_OWN_HEADER: CONTRACT_POINTS"
    ],
    "credential": "GITLAB_TOKEN env var, required for a live run (CI: CONTRACT_CHECK_TOKEN, a masked+protected read_api project access token, exported into GITLAB_TOKEN by the contract-check job); --self-test-only needs neither.",
    "reasonKind": "no-tool-possible",
    "reason": "Its entire purpose is to independently verify the SHAPE and VALUE VOCABULARY the live GitLab instance actually returns, against which every tests/mcp-gitlab-*.test.sh fake is checked (#289's own #286 defect class) — routing that verification THROUGH the MCP tool under test would be circular and prove nothing. Also CI-only in practice (the contract-check job, tag/release-branch pipelines only) — no MCP server is reachable there either.",
    "trackedBy": null
  },
  {
    "script": "scripts/check-merge-gate-legs.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": [
      "GET /projects/:id",
      "GET /projects/:id/protected_tags"
    ],
    "credential": "GITLAB_TOKEN env var, required for a live run (CI: CONTRACT_CHECK_TOKEN, shared with contract-check.cjs — no new variable provisioned); --self-test-only needs neither.",
    "reasonKind": "no-tool-possible",
    "reason": "Its whole point is to independently compare project_params.md §5's own declared block against what the LIVE host answers, the same non-circular reasoning contract-check.cjs's own entry above already states for its own live checks — routing this THROUGH project_settings_get/protected_tags_list (the in-session MCP equivalents of these same two reads, already used for this project's own release-checklist re-check, §5) would check the record against a tool result rather than against the platform the record is supposed to describe. Also CI-only in practice (the check-merge-gate-legs job, tag/release-branch pipelines only, §4) — no MCP server is reachable there either.",
    "trackedBy": null
  },
  {
    "script": "scripts/publish-release.sh",
    "executionContext": "ci-only-by-directory",
    "endpoints": [
      "GET /projects/:id/releases/:tag (this project, private — Release existence/description precondition)",
      "GET /projects/:id/releases/:tag (public mirror project)",
      "POST /projects/:id/releases (public mirror project)",
      "POST /projects/:id/releases/:tag/assets/links (public mirror project)"
    ],
    "credential": "PUBLIC_PUBLISH_TOKEN (masked+protected CI/CD variable, api + write_repository on the public mirror project) for every public-mirror call; CI_JOB_TOKEN or PRIVATE_API_TOKEN for the private-project release read.",
    "reasonKind": "no-tool-yet",
    "reason": "Runs only in the publish-release CI job (no MCP server reachable there either way). Three of the four endpoints target the PUBLIC MIRROR project on gitlab.com — a DIFFERENT project than this server is pinned to (project 3) — permanently no-tool-possible. The fourth, THIS project's own private releases/:tag read, is the one #429 (release_get/release_list) exists to close: workflow_overrides.md §12 needs to verify 'does the private Release exist before the tag pipeline fires' as an Architect-driven precondition check, and currently has no MCP tool for it at all (#429's own description). #429 is not yet merged to master as of this Task — carried here as the one genuine no-tool-yet row this declaration found.",
    "trackedBy": 429
  },
  {
    "script": "tooling/inventory-report-gaps.cjs",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "GET /projects/:id (sibling/group-member project access probe)",
      "GET /projects/:id/issues (sibling/group-member project access probe, per_page=1)",
      "GET /groups/:id/projects (include_subgroups=true, paginated, group mode project discovery)",
      "GET /projects/:id/labels (paginated, group mode workflow-adoption status::* check)"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host coder.pat/architect.pat/agent.pat file read (this role's own PAT tried first) — never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "Same bulk-sweep reasoning as tooling/milestone-reconcile.sh's own declared entry: report_get/work_item_list cover ONE Task at a time for an in-session caller, but this Task's own inventory needs every Task-type work item plus every one of its notes on a whole project (or, in group mode, every project in a whole GitLab group) in one pass, which no MCP tool batches. The sibling/group-member project access is permanently no-tool-possible for a distinct, structural reason: mcp-gitlab-coder is pinned to exactly one MCP_GITLAB_PROJECT_ID and cannot address any other project in the kekrop-lab group at all (docs/mcp-gitlab.md) — establishing what this role's own identity can read there has no tool-backed path by construction, which is exactly the finding Task #481 exists to produce.",
    "trackedBy": null
  },
  {
    "script": "tooling/remine-report-fields.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated, locates the report note)",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/resource_label_events (paginated, route/timing mining)",
      "GET /projects/:id/issues/:iid (state/closed_at, timing.closed)",
      "GET /projects/:id/pipelines (ref filter, paginated, pipelines mining)",
      "GET /projects/:id/pipelines/:id (per-pipeline duration)",
      "GET /projects/:id/merge_requests/:iid/diffs (paginated, --remine-code, code mining for an mr-backed report — the REAL, non-collapsing count Task #525's rework switched to)",
      "GET /projects/:id/merge_requests/:iid/commits (paginated, --remine-code, code mining commit count for an mr-backed report)",
      "GET /projects/:id/repository/compare (--remine-code, code mining fallback only when the report carries no mr)",
      "GET /projects/:id (--remine-code, default_branch, code mining fallback only when the report carries no mr)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — Task #491's own reverted coder.pat-first widening is deliberately never repeated here. Built directly on gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses, including its byte-safe post-write verify), never a second hand-rolled HTTP client — the one declared script in this family that reuses gitlab.cjs rather than hand-rolling its own apiCall, precisely so a mined-field correction goes through the identical applyMinedFieldsCorrection + persistReport pair report_correct_mined_fields.cjs's own handler calls.",
    "reasonKind": "no-tool-possible",
    "reason": "report_correct_mined_fields (the only tool that can correct a mined field on an already-finalized report) is a PER-REPORT MCP call, reachable only from an interactive Architect session. Task #493's own inventory recorded 28 corrections (route/timing/pipelines across gap classes 5/24/25/26 of Task #481's table) as exactly the 'no batch tool exists yet' repair cost those classes were left with — 28 hand-made MCP calls nobody could reproduce or re-run is the wrong shape, and #491 already set the precedent (a declared script the Architect runs, dry-run/--write split) one Task earlier. The same batching gap applies to the other GitLab-lab projects carrying the identical gap shape (kekrop-framework, dashboard, dnd-helper) — this script takes --host/--project as arguments and an explicit --task iid list rather than sweeping, precisely so it runs against any of them without a project-specific fork.",
    "trackedBy": null
  },
  {
    "script": "tooling/apply-token-split-averages.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated, full-project corpus scan)",
      "GET /projects/:id/issues/:iid/notes (paginated, locates each report note)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution and the same reasoning as remine-report-fields.cjs's own declared entry (Task #491's reverted coder.pat-first widening never repeated here). Reaches GitLab indirectly, through tools/lib/token-split-average-corpus.cjs's own scanProjectForCorpus (agent-core Task #552 extraction — this script no longer builds the corpus scan or the REST calls itself) and report-persist.cjs's own persistReport, both of which are built on tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client. Persists through the identical applyTokenSplitAverageCorrection + persistReport pair, mirroring remine-report-fields.cjs's own applyMinedFieldsCorrection + persistReport shape for the one field class that tool cannot reach (dispatches[]'s flat token-split fields, never a mined top-level field).",
    "reasonKind": "no-tool-possible",
    "reason": "No MCP tool can write dispatches[]'s six token-split fields onto an ALREADY-FINALIZED report at all: report_patch_dispatch refuses outright once draft=false (its own declared behaviour), and report_correct_dispatch_entry only ever touches role/kind/model, never the token split (tools/lib/report-schema.cjs's own DISPATCH_ENTRY_CORRECTION_FIELDS). Task #508's own user decision (Issue #480's residual, reversing decision №23 for one named batch) needed exactly this write, across three different GitLab-lab projects (agent-core, dnd-helper, kekrop-framework) — this script takes --host/--project/--target as arguments rather than sweeping, the same shape remine-report-fields.cjs already established for the identical cross-project need. Task #552 (Issue #537's closing pass) re-authorized a SECOND, separately-named batch under the same script and extracted its corpus/averaging arithmetic into tools/lib/token-split-average-corpus.cjs so tooling/apply-legacy-scalar-token-split.cjs (below) could reuse the identical logic — the endpoints/credential above are unchanged by that extraction, only where in the source they are issued from.",
    "trackedBy": null
  },
  {
    "script": "tooling/apply-legacy-scalar-token-split.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated, full-project corpus scan)",
      "GET /projects/:id/issues/:iid/notes (paginated, locates each report note)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — the identical resolution and reasoning as apply-token-split-averages.cjs's own declared entry immediately above (Task #491's reverted coder.pat-first widening never repeated here). Reaches GitLab exclusively through tools/lib/token-split-average-corpus.cjs's own scanProjectForCorpus and report-persist.cjs's own persistReport — this script builds no REST call of its own at all, the same shared plumbing apply-token-split-averages.cjs reuses, so the two scripts' declared endpoints above are identical by construction, not merely by coincidence.",
    "reasonKind": "no-tool-possible",
    "reason": "agent-core Task #552 (Issue #537's closing pass). No MCP tool can write dispatches[]'s six token-split fields onto an ALREADY-FINALIZED report at all — the identical gap apply-token-split-averages.cjs's own entry above states. This script is that script's own strictly-separate sibling for the 37 legacy scalar-only entries Task #550 named (tools/lib/token-split-completeness.cjs's own isLegacyScalarOnly shape): those already carry a REAL, measured tokens grand total, so filling them with apply-token-split-averages.cjs's own wholesale average would discard a real measurement in favour of a synthetic one it does not need. Kept as a genuinely separate file (this Task's own explicit instruction, \"keep it separate code\") rather than a second branch inside apply-token-split-averages.cjs's own target check, while sharing every piece of corpus/averaging/persist plumbing through tools/lib/token-split-average-corpus.cjs so the two scripts can never compute two different answers for the same (role, kind) average.",
    "trackedBy": null
  },
  {
    "script": "tooling/apply-measured-token-splits.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated, locates each target report note)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution and the same reasoning as remine-report-fields.cjs's/apply-token-split-averages.cjs's own declared entries (Task #491's reverted coder.pat-first widening never repeated here). Reaches GitLab indirectly, through tooling/mcp-gitlab/gitlab.cjs's own createClient() (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and persists through the identical persistReport chokepoint every sibling script in this family already uses. The token-split VALUES it writes are never computed here at all — every one comes from spawning tooling/mine-dispatch-tokens.cjs as a subprocess (argv array via spawnSync, no shell) against LOCAL Claude Code session transcripts, never a second copy of that mining logic.",
    "reasonKind": "no-tool-possible",
    "reason": "agent-core Task #542 (Issue #537): no MCP tool can write dispatches[]'s six token-split fields onto an ALREADY-FINALIZED report at all, checked directly against the live tool set before this script was written — report_patch_dispatch refuses outright once draft=false, report_correct_dispatch_entry only ever touches role/kind/model (tools/lib/report-schema.cjs's own DISPATCH_ENTRY_CORRECTION_FIELDS), and report_correct_mined_fields only accepts route/timing/review/qa/pipelines/code (its own MINED_FIELDS) — dispatches[] is not a mined top-level field. tooling/backfill-dispatch-tokens.cjs can write this but is Classified human-only (no agent session may invoke it); tooling/apply-token-split-averages.cjs is deliberately bound to COMPUTED AVERAGES (Task #508's own one-time decision) and must stay that way. This script is the missing MEASURED-value sibling, reusing every other script's own credential/persist/discovery plumbing rather than re-deriving it. Task #545 (Issue #537's own MIXED-report residual) widened this same script with a `--mark-unresolved <iid>=<reason>` mode, reusing the identical endpoints/credential/persist chokepoint above — no MCP tool accepts a machine-readable tools/lib/token-split-reason.cjs value for a report's own `tokensUnavailable` field either (report_correct_mined_fields's own MINED_FIELDS names neither dispatches nor tokensUnavailable) — the caller supplies the reason itself, mirroring restore-missing-dispatches.cjs's own --mark-unavailable discipline for the sibling dispatchesUnavailable field, since only a human-directed correlation pass can tell TRANSCRIPT_GONE/DISPATCH_INTERRUPTED_UNREADABLE apart from ATTRIBUTION_UNRESOLVABLE.",
    "trackedBy": null
  },
  {
    "script": "tooling/restore-missing-dispatches.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated, locates each target report note)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution and the same reasoning as remine-report-fields.cjs's/apply-measured-token-splits.cjs's own declared entries (Task #491's reverted coder.pat-first widening never repeated here). Reaches GitLab indirectly, through tooling/mcp-gitlab/gitlab.cjs's own createClient() (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and persists through the identical persistReport chokepoint every sibling script in this family already uses. Neither the restored token split nor the model family it writes is computed here: the split comes from spawning tooling/mine-dispatch-tokens.cjs as a subprocess against LOCAL Claude Code session transcripts, and the model family is derived from that same transcript's own literal \"model\" field — never a second copy of either.",
    "reasonKind": "no-tool-possible",
    "reason": "agent-core Task #544 rework r1 (Issue #537's third, separate gap): no MCP tool can append a BRAND-NEW dispatches[] entry to an ALREADY-FINALIZED report at all (report_append_dispatch/report_open only ever operate on a draft), and no tool can write the new dispatchesUnavailable field either (report_correct_mined_fields's own MINED_FIELDS names neither dispatches nor dispatchesUnavailable). This script is the missing retroactive-repair sibling to apply-measured-token-splits.cjs, one level up: that script patches an EXISTING entry's token split, this one restores or explains the ENTIRE array's own absence. Declared \"architect-only\" from the start (Task #547's own bucket, merged into master before this Task's own MR) rather than \"agent-facing\" plus a later migration commit, on the Architect's own explicit instruction.",
    "trackedBy": null
  },
  {
    "script": "tooling/fix-pipeline-kind-and-code.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated, locates the report note)",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/resource_label_events (paginated, mineReportFields's own route/timing mining)",
      "GET /projects/:id/issues/:iid (state/closed_at, timing.closed)",
      "GET /projects/:id/merge_requests/:iid/discussions (paginated, review/qa mining, only when the report carries an mr)",
      "GET /projects/:id/pipelines (ref filter, paginated, pipelines mining)",
      "GET /projects/:id/pipelines/:id (per-pipeline duration)",
      "GET /projects/:id/merge_requests/:iid/diffs (paginated, code mining for an mr-backed report — the REAL, non-collapsing count Task #526 switched mineReportFields itself to)",
      "GET /projects/:id/merge_requests/:iid/commits (paginated, code mining commit count for an mr-backed report)",
      "GET /projects/:id/repository/compare (from/to, code mining fallback only when the report carries no mr)",
      "GET /projects/:id (default_branch, code mining fallback only when the report carries no mr)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution as remine-report-fields.cjs's own declared entry, for the identical reason (Task #491's reverted coder.pat-first widening never repeated). Reaches GitLab indirectly, through tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated PLUS tools/lib/report-mining.cjs's own mineReportFields orchestrator — the SAME function report_finalize.cjs's handler calls, unchanged — never a second mining implementation, and persists through the identical applyMinedFieldsCorrection + persistReport pair report_correct_mined_fields.cjs's own handler calls.",
    "reasonKind": "no-tool-possible",
    "reason": "The identical per-report batching gap remine-report-fields.cjs's own declared entry already states, widened to two detection triggers that tool's own narrower pipelinesNeedsRemining() does not cover: an out-of-enum pipelines[].kind (Task #508 Part 2, checked against the live pipelines API rather than assumed) and a null code.files_changed (Task #508 Part 3, kekrop-framework #243 — code was previously never re-mined by any repair script at all, only pipelines[].seconds was). report_correct_mined_fields remains the only tool that can correct a mined field on an already-finalized report, and it is a per-report, interactive-session-only MCP call — this script exists for the same cross-project, no-batch-tool-yet reason, and reuses mineReportFields's own already-fixed MR-backed code path (agent-core Task #487, moved off repository/compare entirely onto the MR's own /diffs+/commits by Task #526) rather than re-deriving it.",
    "trackedBy": null
  },
  {
    "script": "tooling/measure-shadowed-report-notes.cjs",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "GET /groups/:id/projects (include_subgroups=true, paginated, group mode project discovery)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution as remine-report-fields.cjs's own declared entry, for the identical reason (Task #491's reverted coder.pat-first widening never repeated here). Built directly on tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and locates/reads each note through the identical listNotes (tools/lib/notes.cjs) + extractReport (tools/lib/report-schema.cjs) pair findReportNote itself calls — never a second, hand-rolled schema detector. Read-only, unconditionally: this script makes no POST/PUT/PATCH/DELETE call anywhere in its own source.",
    "reasonKind": "no-tool-possible",
    "reason": "Same bulk-sweep reasoning as tooling/inventory-report-gaps.cjs's own declared entry: report_get/comments_list cover ONE Task's notes at a time for an in-session caller, but this Task's own measurement needs EVERY note on EVERY Task-type work item across a whole GitLab group in one pass, checking each one against extractReport() individually (never stopping at the first or newest match the way findReportNote itself deliberately does) — no MCP tool batches that, and none could without abandoning findReportNote's own single-note contract.",
    "trackedBy": null
  },
  {
    "script": "tooling/detect-timing-closed-drop.cjs",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution as remine-report-fields.cjs's own declared entry, for the identical reason (Task #491's reverted coder.pat-first widening never repeated here). Built directly on tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and locates/reads each note through the identical listNotes (tools/lib/notes.cjs) + findReportNote (tools/lib/report-schema.cjs) pair every sibling script in this family already uses — never a second, hand-rolled note scanner. Read-only, unconditionally: this script makes no POST/PUT/PATCH/DELETE call anywhere in its own source.",
    "reasonKind": "no-tool-possible",
    "reason": "Task #531's own sizing pass: is a corrections[] entry's own from.timing.closed ever present while the report's CURRENT timing carries no closed at all (the CARRY_FORWARD_MERGE_KEYS gap the Reviewer asked about for timing, established unreachable through every live mining caller but sized here regardless, per this Task's own instruction)? report_get covers one Task at a time for an in-session caller; this needs every already-finalized report on the whole project swept and diffed against its own correction history in one pass — no MCP tool batches that, the identical cross-Task sweep gap remine-report-fields.cjs/measure-shadowed-report-notes.cjs already declare for their own reasons.",
    "trackedBy": null
  },
  {
    "script": "tooling/report-completeness-oracle.cjs",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "GET /groups/:id/projects (include_subgroups=true, paginated, group mode project discovery)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution as measure-shadowed-report-notes.cjs's own declared entry, for the identical reason (Task #491's reverted coder.pat-first widening never repeated here). Built directly on tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and locates/reads each note through the identical listNotes (tools/lib/notes.cjs) + extractReport (tools/lib/report-schema.cjs) pair findReportNote itself calls — never a second, hand-rolled schema detector, and never validateTokenSplitPresence (Task #543's own independence requirement). Read-only, unconditionally: this script makes no POST/PUT/PATCH/DELETE call anywhere in its own source.",
    "reasonKind": "no-tool-possible",
    "reason": "Same bulk-sweep reasoning as tooling/inventory-report-gaps.cjs's/tooling/measure-shadowed-report-notes.cjs's own declared entries: report_get/comments_list cover ONE Task at a time for an in-session caller, but this Task's own completeness oracle needs every FINALIZED report-shaped note on every Task-type work item across a whole GitLab group, classified per dispatches[] entry rather than per report, in one pass — no MCP tool batches that, and reusing the existing gate's own per-report validateTokenSplitPresence would defeat the independence this Task exists to provide (Issue #537's own measured finding: the gate's per-report shortcut is the defect this oracle checks for, not a dependency it can safely take).",
    "trackedBy": null
  },
  {
    "script": "scripts/check-mcp-coverage-matrix-drift.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": [
      "SEE_OWN_HEADER: NOT A LIVE GITLAB CALL"
    ],
    "credential": "None — this script issues no GitLab API request of its own. It require()s check-script-api-facts-drift.cjs to reuse its listCandidateFiles()/detectApiReaching() helpers (Task #591, deliberate reuse rather than a second heuristic); that sibling's own header text literally quotes the API_SIGNAL_RE strings it documents (\"api/v4\", \"PRIVATE-TOKEN\"), which its own require()-graph walk (Task #506) cannot tell apart from a genuine call site (its own documented blind spot #2, code vs. comment) — so this transitive require trips the sweep, the exact cost that sweep's own header names, as a hypothetical, for scripts/install.sh.in.",
    "reasonKind": "no-tool-possible",
    "reason": "Not a GitLab-reaching script at all — a declared, accepted false positive of the require()-graph walk's own stated, permanent limit (blind spot #2). There is no GitLab operation here to route through an MCP tool.",
    "trackedBy": null
  }
]
```
