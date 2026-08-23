# v2.0.0 Release Notes

## Version Summary

**v2.0.0** is a **major release** — cut as one deliberately, to mark its weight, rather than because anything about vendoring broke. A consumer's re-vendor at this tag succeeds exactly as before. What makes it worth the number is what the tag asks of you afterwards: adopt the MCP GitLab server, read the rewritten instruction text, and move your own tracker items to the machine-readable `depends-on` format. Until you adopt the server, the two new fences stay disarmed and nothing you do today stops working.

## Major Features

### MCP GitLab Server (New)

`tooling/mcp-gitlab/` — a hand-rolled, dependency-free JSON-RPC 2.0 server that routes every GitLab operation through one validating door. Agents running in Claude Code sessions use the MCP tools instead of hand-assembling `glab`/`curl` commands.

- **tooling/mcp-gitlab/server.cjs**: JSON-RPC skeleton, stdio-based, no daemon
- **tooling/mcp-gitlab/policy.cjs**: every methodology rule as validated data
- **tooling/mcp-gitlab/gitlab.cjs**: HTTP client, the one place a token exists
- **tooling/mcp-gitlab/tools/**: work-item creation, status transitions, merge requests, discussion threads, branches, tags, pipelines, milestones, merge gate evaluation
- **docs/mcp-gitlab.md**: consumer-facing operational documentation

### Instruction Rewrite

All seven role SKILL files have been rewritten to reference MCP operations instead of shell recipes. core/field-notes.md, core/task-close.md and core/workflow.md now describe the MCP world where agents live, with shell explanations kept for human reference.

- **core/workflow.md** enhancements: explicit allowed-transition table (§3), branch push discipline (§4), per-Task oracle requirement (§5), MR draft timing moved to Architect (§6), cross-project read-only boundary (§7), multi-channel release publication ordering (§12)
- **core/module-lifecycle.md**: freeze entry criteria, fixed freeze order, Bucket-B decision ledger shape
- **core/task-close.md**: integration with token mining, adoption-entry recording section

### Depends-On Graph Migration

The `depends-on` description field now uses a precise, validated format: bare issue/task iids (#N) and opaque references. This enables the cross-project tracker boundary and MCP work-item inspection.

## Minor Features & Tooling Enhancements

### core/

- **Explicit status transition table** (§3): all allowed transitions, back-edges, park/resume recorded
- **Per-Task oracle requirement** (§5): tasks must name their oracle or state explicitly that none exists
- **Module freeze criteria** (module-lifecycle.md §3): zero open Blocker/Major, public-API review, Bucket-B resolved
- **Module Bucket-B ledger** (module-lifecycle.md §4): decisions recorded with rationale

### tooling/

- **git-credential-agent.sh** (new): read-only credential helper; push token no longer on command line
- **mine-dispatch-tokens.cjs**: measure per-dispatch token split from transcripts
- **backfill-dispatch-tokens.cjs**: batch backfill for older closed Task reports
- **closing-keyword-guard.sh**: breaking change — scans commits AND MR description by default; `--commit-channel-only` for commits-only; uncoordinated calls now error
- **merge-gate-legs.sh** (new): reads live merge-gate settings and reports enforcement vs. discipline-only status
- **check-status-transitions.cjs**: validates Task history against portable transition table

### stack/java/

- **Qodana baseline**: use `QODANA_BASELINE` CI variable instead of dead `baseline:` key
- **Qodana local run**: canonical invocation corrections documented
- **Post-tag version bump**: `${revision}` returns to next `-SNAPSHOT` after release

### CI/CD & Verification

- **check-status-transitions-test** (new job): validates closed Task history
- **merge-gate-legs-test** (new job): oracle for merge-gate classification
- **mine-dispatch-tokens-test**, **backfill-dispatch-tokens-test** (new jobs): token-split mining oracles
- **mcp-gitlab-test** (new job): covers server, policy, client, and tool families

## Consumer Actions Required

1. **Re-vendor at v2.0.0** — bootstrap brings in tooling/mcp-gitlab/ and all rewritten instruction files
2. **Adopt the MCP server** (blocking):
   - Obtain tooling/mcp-gitlab/ (included in re-vendor)
   - Register in your .mcp.json for each dispatched role
   - Commit .mcp.json and re-run bootstrap
3. **Update depends-on format** — migrate tracker items to #N / opaque-reference syntax
4. **If you dispatch QA or have a standing gate**: ensure every Task names its oracle or states none exists
5. **If you freeze modules**: delete local freeze-order and ledger text; update module-lifecycle_overrides.md
6. **If you dispatch pushing roles**: update push recipes to use git-credential-agent invocation

For exact invocations and adoption details, see adoption/v2.0.0.md.

---

## Internal Improvements

- Task-close procedure now integrated with token-split mining
- Adoption entries recorded at close time, not archaeology'd at release
- Cross-project tracker graph made explicit and validated
- Every instruction file mints its own rule in MCP policy, preventing silent mismatches
- All seven role SKILL files harmonized to MCP-first narrative

