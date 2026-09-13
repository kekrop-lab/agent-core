# Workflow Overrides — agent-core / instructions

**Project-owned. Not vendored, not drift-guarded.** This project's deviations from the vendored
methodology, written from the shipped template (`core/templates/workflow_overrides.md`, vendored to a
consumer as `.claude/templates/workflow_overrides.md` and seeded by `bootstrap.sh` to
`.claude/workflow_overrides.md`). Because this repository is its own first consumer, this file is both
the live override set every agent working here obeys **and** a filled-in worked example of that
template — one that answers the awkward questions (a project with no compiler, no test framework and no
module map) rather than the easy ones.

Its companions: the vendored methodology (`.claude/workflow.md`) and this project's coordinates
(`.claude/project_params.md`).

**The two rules that make this file work, restated because they are load-bearing:**

1. **Precedence is absolute and unconditional: this file always wins.** A section here replaces the
   vendored section of the same number **wholesale**. Where this file is silent, `workflow.md` is the
   contract verbatim.
2. **Sections are numbered by the vendored section they replace**, not by their own sequence — hence the
   gaps below. §1, §4, §7, §8, §9 and §10 are not overridden: they apply as written.

---

## 2. Work-Item Taxonomy — override

`module::*` labels: **none exist, and none may be invented.** This repository has no module map — it is
not a multi-module codebase, and `.claude/module-lifecycle_overrides.md` §0 switches the vendored
Active/Frozen model off wholesale ("not applicable — no modules here"). The
vendored §2 bullet about creating one organically per module therefore does not apply: an agent that
believes it needs a `module::*` label here has misread the repository, not found a gap.

Everything else in §2 stands. The concrete label spellings actually provisioned are values, not
deviations — they live in `project_params.md` §2, the single place that enumerates them, and are not
repeated here to avoid the two places drifting apart again.

## 3. Status Lifecycle — override

The observed route here is `status::backlog` → `status::ready` → `status::impl` → `status::review`,
ending with the vendored terminal step applied exactly as written: at close, the item's current
`status::*` label is removed and no new one is added. `status::ready` is a mandatory stop on this
route: the engine (`tooling/mcp-gitlab/policy.cjs`'s `TASK_GRAPH`, bound to
`tooling/check-status-transitions.cjs`'s `ALLOWED_TRANSITIONS`) refuses `status::backlog` →
`status::impl` directly, naming only `status::planning` and `status::ready` as legal moves from
`status::backlog` (found live during #607's run). `status::awaiting-answer` is also a legitimate stop
on this route, and is load-bearing, exactly as the vendored §3 says.

`status::planning` is reachable from `status::backlog` per the same graph, but is **not** part of this
project's actual route: a sample of this project's own Task history (label-event history on #400, #590,
#600, #607) shows every one of them taking `backlog → ready → impl → review` with `planning` never
entered — an available stage that stays available without being used, exactly the vendored table's own
framing for a stage a project's route skips (vendored §3, "Allowed transitions"). `status::tests` and
`status::verify` are never entered either — QA is not dispatched (§11).

Until the `v1.16.0` self-re-vendor this project deviated here, routing Tasks to `status::closed` as a
terminal label instead of following the vendored terminal step. That deviation was retired at the
`v1.16.0` adoption: `status::closed` and the dead `status::in-progress` were both swept off every
Issue/Task and deleted from the project (`project_params.md` §2 records the label-vocabulary end state
and the history-anonymization cost that deletion accepted). This project now follows the vendored
terminal step with no deviation.

Ownership, the handoff mechanic and the additive-only label rule are NOT overridden: vendored §3 applies
in full.

## 5. Commit Discipline & Proof of Work — override

The **cheap leg is scoped, not universal.** There is no compiler and no lint gate — this repository
ships markdown and shell only, and no shellcheck / markdown-lint command is wired. The one mechanical
gate that exists is the **drift guard**, and it is the cheap leg here:

* it is required before a commit that touches `.claude/` — the only tree it can say anything about;
* a change confined to `core/`, `stack/`, `tooling/`, `docs/` or `README.md` has **no** cheap leg to run,
  and claiming otherwise would assert a gate that reports nothing.

The **expensive leg is N/A for static analysis**: there is no static-analysis / IDE-inspection pass over
this repository's own code, because there is no code to analyse that way. **It is no longer N/A
altogether, as of Task #289**: this repository now has one expensive-leg check, `scripts/contract-check.cjs`
— not a code-quality pass, but the same cadence the vendored §5 reserves for this tier (slow, needs live
state, not run per-MR): it asserts the hand-written GitLab fakes under `tests/mcp-gitlab-*.test.sh` answer
in the shape and value vocabulary the LIVE instance actually uses, the class of check #286 shows this
repository needs (a REST/GraphQL state-vocabulary mismatch hid three dead tools behind a green suite).
See `project_params.md` §4 for the command, its clean-success signature and the CI wiring — this file's
job is only to record that the expensive leg's blanket "N/A" no longer holds, not to restate the command.
The merge/release checkpoints otherwise rest on the drift guard plus review (§6); the contract check gates
a tag/release-branch pipeline, never an ordinary task-branch MR.

Do not invent a gate command to fill the gap. The commands, their clean-success signature and the
Windows CRLF known-noise caveat are in `project_params.md` §4; the escalate-on-warnings rule and the
proof-of-work obligation of vendored §5 are not overridden.

**The per-Task oracle statement (vendored §5, landing here at the next self-re-vendor after Task #238):
this project's existing acceptance-criteria convention IS that statement.** In the record as it
actually stands, a Task the Architect creates closes its description with a block naming the concrete
condition that makes the Task finished — under one of two headings actually in use: a "Done when"
block, or (one recent sibling family of Tasks) an explicit "## Oracle" section. Either shape **is** the
per-Task oracle statement §5 requires — the same obligation already being met, in this project's own
spelling of it, since before the vendored rule existed, whichever of the two spellings a given Task
happens to use. This is decided once, here, and is neither a disclaimer sentence to start writing per
Task, nor an exemption that waives the obligation (Task #241), nor a mandate to converge on a single one
of the two spellings going forward — what §5 actually requires is the concrete, checkable completion
condition itself, not either spelling of its heading, and a Task whose block is missing or too vague to
serve as an oracle has not met §5 any more than a Task lacking the vendored rule's own sentence would,
regardless of which of these two headings (or some future heading naming the same kind of condition) it
was written under.
**The honest limit, recorded rather than implied away:** §5 wires a role-level HALT for a Task found
missing the statement, and that HALT is normally QA's to raise. QA is never dispatched in this
repository (§11 above), so that HALT never fires here — writing this paragraph documents how the
obligation is satisfied, it does not create a mechanical enforcer where none exists. A "Done when"
block that is missing or unusable as an oracle is caught, if at all, by the Architect or the Reviewer
reading the Task, not by an automated gate.

## 6. Merge Requests & the Merge Gate — override

Two deltas, both consequences of QA not being dispatched here (§11):

* Review findings are inline MR threads, as vendored §6 says, but **there is no QA verify pass and no
  committed red test** in this repository.
* The merge gate is therefore: green MR pipeline **+** (`review::approved` **or**
  `review::not-applicable`) **+** zero unresolved threads. `qa::passed` exists as a label and is never
  required, because it is never earned.

**A third leg, added by Task #516 — a checked review-skip carve-out, never a general escape hatch.**
Twice in one run (#511, #512) the Reviewer could not independently re-verify the central claim of an MR
it was auditing, because that MR's entire value **was** a measurement — an independent re-run would be
the same model executing the same measurement a second time, no second pair of eyes to buy. The decision
taken (2026-09-05): **the Reviewer is not given a credential path to re-run one** (no `reviewer.pat` in
any script's PAT resolution order, no cross-project read channel — the precedent of #491 stands
untouched), so a genuinely measurement-only MR is **not reviewed at all**, and that skip is written down
as a rule rather than left as a per-MR judgment call ("skip it by hand this time" is exactly the
unmeasurable gate `workflow.md` §5 warns against).
* **`review::not-applicable`** sits beside `review::approved` on the MR (never the Task —
  `workflow.md` §6's "sign-off labels live on the MR" is unchanged). `mr_merge`'s own approval leg
  accepts either one.
* **Architect-only, and CHECKED against the diff, never taken on trust.** `mr_label_verify`'s own
  `narrowApprovalLabelOnly` keeps it off both Reviewer and QA (neither maps to it in
  `APPROVAL_LABEL_BY_ROLE`), and Coder has no `mr_label_verify` entry on its own matrix at all — only the
  Architect (full tool access, unnarrowed) may ever add it. Whenever it is the label actually satisfying
  the leg (`review::approved` absent), `mr_merge` additionally reads the MR's own changed paths (via its
  `diff_refs.base_sha`/`head_sha`, the same immutable pair `report_finalize`'s own code-mining already
  reads) and refuses, naming the offending path, the moment one falls under `tooling/`, `core/`, `stack/`,
  or is `bootstrap.sh` itself — this repository's own executable-logic surfaces. A measurement MR
  legitimately carries only records produced by running existing scripts: a baseline file, a measured
  population under `docs/`, and the MR's own text. Without this check the label would be a self-signed
  waiver of the merge gate; with it, the carve-out can only ever exempt exactly the class of diff it was
  created for.

Everything else in §6 — Draft MR on handoff, plain `#<iid>`, resolution authority, ready/merge being the
Architect's actions — applies unchanged.

## 11. Orchestrated Dispatch — override

Routing deltas specific to this repository:

* Roles genuinely dispatched here: **Coder**, **DevOps**, **Reviewer**, **Tech-Writer**.
* **QA is not dispatched** — a markdown + shell repository offers no execution oracle to verify against.
  The QA role's `project_patterns.md` records that stance explicitly, because `SKILL.md`'s fail-stop
  cannot tell "not used here" from "forgotten": an explicit stub is the only way to say it.
* **Runner** has never been dispatched for ordinary Task work — the one exception is a single,
  non-isolated probe dispatch under Task #457 (2026-09-02), launched to measure whether
  `CLAUDE_CODE_CHILD_SESSION` reaches `worktree-isolation-guard.cjs`'s own process from a
  non-isolated dispatch (`field-notes.md` §7 records the finding). That probe, not a Task branch, is
  what its report's `dispatches[]` entry records.
* **No `stack/<name>/` layer is selected** for this repository's own `.claude/` — it is markdown + bash.
  The `stack/java/` layer is authored here for other people's projects; it is not a fact about this
  repository's code.
* **The Reviewer is not dispatched for a Task whose MR will be measurement-only** (Task #516, the same
  decision §6 above records the merge-gate side of). When the Architect already knows, at dispatch time,
  that a Task's own output is a measurement with nothing else to review — the entire value of the diff is
  a number an independent re-run could only reproduce, never check, because the Reviewer holds no
  credential to re-run it with — it skips the Reviewer dispatch for that Task and instead adds
  `review::not-applicable` to the MR itself once the diff is in and checked against §6's own path rule.
  This is a narrow, per-Task judgment about what a specific diff actually contains, never a blanket
  license to skip review for a whole class of Task by label alone: a Task whose diff is anything BUT a
  pure measurement still gets the ordinary Reviewer dispatch, unchanged.

The human gates (`/dispatch`, `/close`), the fresh non-inheriting sub-session mechanic, the invariants,
the notification duty, the rework cap of 3 and the escalation rule are NOT overridden.

## 12. Release & Versioning — override

Two deltas to the vendored checklist:

* **Steps 3 and 4 do not apply.** There is no single-source version file to set (the annotated tag *is*
  the release) and no build/verification recipe to run at the target version — there is nothing to
  build. The "dispatched to DevOps" pair is skipped, deliberately and on the record, rather than
  silently.
* **One step is added after the tag is published:** re-vendor this repository's own `.claude/` from the
  **public** mirror at that tag —
  `bootstrap.sh --target . --layers core,tooling --tag v<X.Y.Z> --source-url https://gitlab.com/kekrop-lab/agent-core/instructions.git`
  — on a separate `chore/agent-core-v<X.Y.Z>` branch, merged normally. This keeps
  `.claude/instructions.yml`'s `# source:` line pointing at the canonical public URL rather than the lab
  instance, so the published tree stays a truthful worked example, and it makes this repository a genuine
  consumer of itself — vendoring from the same public URL every other consumer uses, which is the whole
  point of the dogfooding. **The lag this creates is in the tag's own tree, and it is normal, not a
  defect:** the re-vendor commit necessarily lands *after* the tag it vendors, so the snapshot of
  `v<X.Y.Z>` still records the previous tag (and the previous `# source:` value) in its
  `.claude/instructions.yml` — chicken-and-egg, the mirror cannot be vendored from until that tag exists
  there. The working copy is not what trails: on `master`, `.claude/` is at the latest published tag as
  soon as that re-vendor MR merges.
* **Steps 7 and 9 execute in the opposite order from how the vendored checklist lists them, since #81 —
  the tag must not be created before the private Release object it seeds exists.** The vendored checklist
  lists step 7 (tag) before step 9 (release notes), and its own text already covers the "host has no
  Release object at all" case by folding notes-then-tag together for that case. Since #81,
  `scripts/publish-release.sh` fires on the tag pipeline itself and reads THIS (private) project's own
  Release object for that tag to seed the public mirror's Release description (falling back to the concise
  annotated-tag message when none exists — Task #84 fixed the addressing bug in that read, it did not
  change this ordering fact). That means the private Release must already exist by the time the tag
  pipeline runs, or the public mirror gets the terse tag-message fallback instead of the full
  milestone-sourced notes. In practice (as done at the `v1.11.0` cut): assemble and review the release
  notes first (the substance of step 9), then create the tag and this project's own Release **together**,
  in one call to the Releases API (`POST projects/:id/releases`, which creates the annotated tag object and
  the Release atomically) rather than a separate `git tag -a` followed by a later Release creation. The
  vendored checklist's own step 7/9 text now states this exact ordering directly, for the Release-host case
  as well as the no-Release-host one — recorded here not because it is unimplied by the checklist any more,
  but because this project's release route always goes through a Release-host (this branch of the checklist
  is never skipped) and `scripts/publish-release.sh` is the concrete mechanism that depends on the private
  Release existing by tag-pipeline time.

* **A green `revendor-rehearsal` CI job is a precondition for cutting the tag (#392).** That job (`.gitlab-ci.yml`,
  `verify` stage, every MR pipeline) runs the real `bootstrap.sh` against a scratch target seeded from local
  HEAD (never a tag), then runs the drift guard and `tooling/check-hooks-wired.cjs` against the resulting
  copy — the same two checks a downstream consumer's own freshly-vendored tree is held to, exercised here a
  tag early. This is deliberately NOT part of the vendored checklist (`core/workflow.md` §12): rehearsing a
  re-vendor is meaningful only for a project that vendors FROM ITSELF, which is this repository's own
  dogfooding situation (`AGENTS.md` Part 2 §1), not a fact about the portable methodology any other consumer
  runs. In practice this precondition is already met by construction — the job runs on every ordinary MR
  pipeline (`rules: mr`), so by the time a release branch is cut (step 1) the commit it is cut from already
  carries a green run — but it is recorded here explicitly, as its own named precondition, per the same
  discipline step 5 already applies to the expensive tier: a check that gates silently, by construction alone,
  with no line anyone can point to, is one MR pipeline config change away from being quietly dropped.

* **A green LOCAL `scripts/contract-check.cjs` run — on a machine that actually has `~/.claude/projects`
  — is a precondition for cutting the tag (Task #539).** The `contract-check` CI job (`.gitlab-ci.yml`,
  `publish` stage, the tag/release-branch pipeline) always runs in a fresh `alpine:3.20` container that
  has never run Claude Code, so its own "local sub-agent transcript shape" contract point
  (`checkLocalSubagentTranscriptShape()`, guarding the exact field names
  `tooling/hooks/subagent-token-journal.cjs` depends on — Issue #537) can only ever report `SKIP` there,
  by construction, for every tag this project ever cuts: no fixture closes that gap, since a committed
  frozen transcript proves the parser still parses that ONE fixture, never that the LIVE harness still
  writes the same shape. Checking this assumption at all therefore needs a run on a machine that
  genuinely has local transcript history — an Architect's own machine, before cutting the tag — via
  `node scripts/contract-check.cjs --self-test-only` (the self-test proves the detector still catches a
  seeded wrong-shape fixture; the local-transcript section, unlike the GitLab-live legs, always runs even
  under `--self-test-only`, since it needs no host/token) and confirming its own `PASS
  [local-subagent-transcript-usage-shape]` line, not a `SKIP`. This is recorded here explicitly, per the
  same discipline the `revendor-rehearsal` precondition above states for itself: a check that gates
  silently, with no line anyone can point to, is one config change (or one release cut nobody happened to
  run it for) away from being quietly dropped — the CI job's own `NOT COVERED:` line for this point
  (added the same Task) makes the gap visible in the pipeline log, but visibility in a log nobody reads
  before cutting a tag is not the same thing as the precondition actually being met.

Ownership (the Architect owns releases, the cut is the user's call), the branch name, the tag, the release
notes and the SemVer discipline are NOT overridden; the SemVer *policy text* for this project is a value
and lives in `project_params.md` §9.
