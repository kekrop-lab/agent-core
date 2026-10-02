# Closing the one-off §7 override — deletion + widening audit (Task #504, Issue #480)

The §7 cross-project-write override recorded on Issue #480 (comments 2026-09-04 13:22 and 13:31,
extending the earlier declared-script-channel decision of 2026-09-03 21:55) was granted for the
Issue #480 backfill and nothing else. This document is this Task's own artefact: what was deleted,
and — the half that actually matters — what was checked, and how, to confirm nothing permanent
widened. Every claim below names the command or diff that was actually run; a claim with no
attached evidence is not made.

## Half one — the throwaway is gone

Deleted, this Task's own commit:

* `tooling/cross-project-write-probe.cjs` (#499) — its own header: "Runs exactly once ... not
  expected to run again once its own verdict is recorded."
* `tooling/repair-502-token-splits.cjs` (#502) — its own header: "Task #502's own ONE-OFF repair
  script."
* `tooling/repair-505-started.cjs` (#505) — its own header: "Task #505's own ONE-OFF repair
  script."
* The `tooling/cross-project-write-probe.cjs` entry in `.claude/project_params.md`'s
  `script-api-facts` block (the only one of the three that ever had a declared entry —
  `repair-502-token-splits.cjs` and `repair-505-started.cjs` were never declared there at all,
  which is exactly what made them the undeclared candidates #506 measured).

Verified after deletion, from the repository root:

* `grep -rn "cross-project-write-probe\|repair-502-token-splits\|repair-505-started"` across
  `tooling/`, `.gitlab-ci.yml`, `tests/` and `.claude/project_params.md` finds nothing left except
  prose references inside the permanent run-report docs (`docs/group-token-split-repair-run.md`,
  `docs/sibling-started-repair-run.md`) and one historical-context comment inside
  `tooling/backfill-dispatch-tokens.cjs` naming `repair-502-token-splits.cjs` by name — the exact
  same shape `tooling/repair-502-token-splits.cjs` itself already used to cite the now-deleted
  `repair-492.cjs`, and left as-is for the identical reason (a comment recording defect/design
  provenance, not a live reference to a file that must exist).
* `node scripts/check-script-api-facts-drift.cjs` — `OK: 14 script-api-facts entries match the real
  tree exactly` (down from 15 before this Task's deletion + declaration removal). Green **before**
  #506 lands — its own blind spot (grep-only detection, blind to a script that reaches GitLab
  through `gitlab.cjs` instead of raw HTTP) never flagged `repair-502-token-splits.cjs`/
  `repair-505-started.cjs` at all; the files are simply gone now, not un-flagged.
* `sh tooling/instructions-drift.sh` — `OK: vendored hashes and file list match
  .claude/instructions.yml` (unaffected either way: `.claude/project_params.md` is project-owned,
  never vendored).
* `sh tests/check-script-api-facts-drift.test.sh` — all table-driven cases pass, unchanged by this
  Task (the checker itself was not touched).

## Half two — what was actually checked, per point

### 1. `tooling/mcp-gitlab/` gained no cross-project capability

Checked: `grep -n "MCP_GITLAB_PROJECT_ID" tooling/mcp-gitlab/*.cjs` — the single read site is
`context.cjs`'s `requireEnv('MCP_GITLAB_PROJECT_ID')`, unchanged. `grep -rln
"sibling_issue_create\|sibling-issue-create" tooling/mcp-gitlab/tools/` finds exactly one tool file,
`tools/sibling-issue-create.cjs` (the other hit, in `status-transition.cjs`, is a doc-comment cross
reference, not a second implementation). `git log --oneline --since="2026-09-04 13:00" --
tooling/mcp-gitlab/` shows the only files touched in the whole override window are
`tooling/mcp-gitlab/schemas/kekrop-task-report-1{,-finalized}.schema.json` and
`tools/lib/report-schema.cjs` (Task #496, making `followUpsText` nullable — unrelated to project
scoping). The server is still pinned to one `MCP_GITLAB_PROJECT_ID` for its process lifetime, and
`sibling_issue_create` is still the only cross-project write in the tool family.

### 2. No credential resolution order was widened

Checked every standalone script's own declared/commented resolution: `remine-report-fields.cjs`
("architect.pat, falling back to agent.pat, NO WIDER ... Deliberately does NOT try this role's own
coder.pat first: Task #491 tried exactly that widening ... and it was reverted as a defect") and
`report-schema-normalize.cjs` (`architect.pat`, falling back to `agent.pat`, same header language) —
both unchanged in this override window. `git log --since="2026-09-04 13:00" --
tooling/mcp-gitlab/gitlab.cjs tooling/mcp-gitlab/context.cjs` shows zero commits — the shared client
and its own credential logic were never touched. The one pre-existing `coder.pat`-first script,
`tooling/inventory-report-gaps.cjs`, predates this override entirely (Task #481, landed
2026-09-03 before the override existed) and is read-only (`GET` endpoints only, per its own
declared entry) — a separate, earlier decision, not something this override widened or that this
Task's remit covers.

### 3. `tooling/hooks/gitlab-fence.cjs` and the other guards are unchanged

`git log --oneline --since="2026-09-04 13:00" -- tooling/hooks/` — zero commits in the entire
override window. `grep -rn "499\|502\|505\|480" tooling/hooks/*.cjs` finds nothing — no new
exemption naming any of this override's Tasks was added to any guard. **Caveat, stated rather than
glossed over:** `gitlab-fence.cjs` polices the interactive session's own shell/CLI escape route (a
`git`/`glab`/`curl` command referencing another project or a secrets path); it was never the
mechanism keeping a standalone declared Node script off another project's tracker — that boundary
was always the credential + `--host`/`--project` design of the script itself, plus the "own account,
explicitly declared" discipline `field-notes.md` §1 states for that channel. Nothing about the fence
changed; its scope was never wider than this to begin with.

### 4. No script left in `tooling/` writes to another project — status, not a clean "none"

This is the one point that cannot be answered "clean" without overstating it, and is reported
honestly rather than asserted:

* `grep -n "'--host'\|'--project'" tooling/*.cjs` after this Task's deletions:
  `report-schema-normalize.cjs`, `backfill-dispatch-tokens.cjs` and `remine-report-fields.cjs` all
  three still accept `--host`/`--project` and, given `architect.pat`/`agent.pat` write access, can
  write to any project on the host — none of the three deleted throwaways were the only place this
  capability lived.
* `report-schema-normalize.cjs`'s `--host` flag was added 2026-08-31 (`git log -S "'--host'"`,
  commit `1f21f16`) and `backfill-dispatch-tokens.cjs`'s 2026-08-22 (commit `09ed3e3`) — both **before
  Issue #480 existed** (2026-09-03). These are pre-existing, already-declared general maintenance
  tools (`docs/script-api.md`'s own `script-api-facts` entries for both, `reasonKind:
  no-tool-possible`, unchanged by this Task), not something the override created. Whether their
  standing cross-project reach is itself something this project wants is a question that predates
  this Task and is out of its scope to relitigate.
* `remine-report-fields.cjs` is different, and is named here as a genuine finding rather than
  quietly kept: it was added on 2026-09-04 (commit `aadecd3`, Task #493), and its own header says
  outright — "this script is meant to be run against any of them via `--host`/`--project`, never
  hardcoded to this one." It is declared in `docs/script-api.md` (`reasonKind: no-tool-possible`,
  same `architect.pat`→`agent.pat` credential as above) and it was actually exercised, under this
  override, to write into three sibling projects' trackers
  (`docs/group-remine-report-fields-run.md`: `kekrop-framework/back/core`, `dnd-helper/back/core`,
  `dashboards/dashboard`). Unlike the three deleted scripts, its own header never calls itself a
  one-off — it reads as a deliberately reusable tool. **This is exactly the shape Task #504's own
  text warns about ("a permanent widening smuggled in under a one-off authorization"): it is not
  quietly kept here as settled. Whether `remine-report-fields.cjs` should remain a permanently
  declared cross-project tool, be narrowed to this project only, or be deleted now that the backfill
  is done, is not this Task's call — it needs its own Task and its own decision.**

So: `no script capable of writing to another project's tracker exists anywhere on master` is
**not** true as of this Task. It was true of the three deleted throwaways specifically. It is not
true of `remine-report-fields.cjs`, and — as a standing, pre-Issue-#480 fact this Task did not
create and is not scoped to fix — not true of `report-schema-normalize.cjs`/
`backfill-dispatch-tokens.cjs` either.

### 5. `core/workflow.md` §7 was never edited

`git log --oneline --since="2026-09-03 15:00" -- core/workflow.md` shows five commits, all about
§11 (dispatch/resume isolation wording, Task-number cleanup), and all timestamped **before** the
13:22 UTC override grant (`c4b88ec`, the latest of the five, committed 2026-09-04 07:31 UTC — read
`git log -1 --format=%ad --date=iso` in `+05:00` and converted). Zero commits touch the file after
the override was granted. Read directly: the shipped "Cross-project tracker boundary" paragraph
still states the suspended rule as written — `sibling_issue_create` the only cross-project write,
the server pinned to one project, `gitlab-fence.cjs` denying the CLI escape route — confirming the
suspension was always a recorded decision on Issue #480, never a change to the shipped text.

## What deliberately stays (not this Task's to remove)

The override comment thread on #480, the per-class decisions on #481, and every run report produced
by #499-#505 (`docs/group-report-form-repair-run.md`, `docs/group-remine-report-fields-run.md`,
`docs/group-token-split-repair-run.md`, `docs/group-report-final-residual.md`,
`docs/sibling-started-repair-run.md`, plus the pre-existing `docs/dispatch-windows-token-split-repair-run.md`
and `docs/token-split-backfill-audit-run.md`) — the protocol explaining why a set of historical
reports looks the way it does, kept permanently, the same distinction already drawn on #492.

## Open finding carried out of this Task, not resolved by it

`tooling/remine-report-fields.cjs` remains on `master` as a declared, general, cross-project-write-
capable script (§4 above). It is not deleted here because it is not one of the three named
throwaways, is fully built/tested/declared as a reusable tool by its own design, and unilaterally
narrowing or deleting it is a decision this Task's own scope does not authorize. It is named here,
explicitly, rather than left to be discovered later.
