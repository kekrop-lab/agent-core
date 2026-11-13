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

Precedence and section numbering are the template's own rules (README, "The layer seam"); not repeated here.

---

## 2. Work-Item Taxonomy — override

workflow.md#work-item-taxonomy applies as written.

<!-- id: lifecycle-override -->
## 3. Status Lifecycle — override

The observed route here is `status::backlog` → `status::ready` → `status::impl` → `status::review`,
ending with the terminal step `item_close` performs: at close, the item's current `status::*` label is
removed and no new one is added. `status::awaiting-answer` is also a legitimate stop on this route.

`status::planning` is reachable from `status::backlog`, but is **not** part of this
project's actual route: a sample of this project's own Task history (label-event history on #400, #590,
#600, #607) shows every one of them taking `backlog → ready → impl → review` with `planning` never
entered — an available stage that stays available without being used. `status::tests` and
`status::verify` are never entered either — QA is not dispatched (#dispatch-override).

This project follows `item_close`'s terminal step with no deviation (history of the retired
`status::closed` route: PROC-WF-9). The rest of vendored workflow.md#status-lifecycle (ownership, the handoff
mechanic) applies unchanged.

<!-- id: commit-discipline-override -->
## 5. Commit Discipline & Proof of Work — override

The **cheap leg is `sh scripts/cheap-gate.sh`**, run before every commit. There is no compiler and no
lint gate — this repository ships markdown and shell only, and no shellcheck / markdown-lint command is
wired — so the cheap leg is the set of light checks that otherwise only turn the MR pipeline red: the
drift guard (source copy), `check-task-numbers`, `check-ci-params-drift`,
`check-script-api-facts-drift`, `check-mcp-coverage-matrix-drift`, `check-core-budget`, `check-references`, `check-contract-coverage`, `check-ci-proven-tests` and `docs-facts-check` (`node .claude/stack/docs/tooling/docs-facts.cjs check`: fact size limits, staleness, `req` coverage). It runs all
of them, prints one line each and exits non-zero on any failure; clean-success signature, last line:
`cheap-gate: OK (10/10 checks passed)`. Test suites are not part of it (they stay in the MR pipeline).
The command, its signature and the CRLF known noise are recorded in `project_params.md#quality-gate-commands`.

The **expensive leg is N/A for static analysis**: there is no static-analysis / IDE-inspection pass over
this repository's own code, because there is no code to analyse that way. **It is no longer N/A
altogether, as of Task #289**: this repository now has one expensive-leg check, `scripts/contract-check.cjs`
— not a code-quality pass, but the same cadence the vendored workflow.md#commit-discipline reserves for this tier (slow, needs live
state, not run per-MR): it asserts the hand-written GitLab fakes under `tests/mcp-gitlab-*.test.sh` answer
in the shape and value vocabulary the LIVE instance actually uses, the class of check #286 shows this
repository needs (a REST/GraphQL state-vocabulary mismatch hid three dead tools behind a green suite).
See `project_params.md#quality-gate-commands` for the command, its clean-success signature and the CI wiring — this file's
job is only to record that the expensive leg's blanket "N/A" no longer holds, not to restate the command.
The merge/release checkpoints otherwise rest on the drift guard plus review (#merge-gate-override); the contract check gates
a tag/release-branch pipeline, never an ordinary task-branch MR.

Do not invent a gate command to fill the gap. The commands, their clean-success signature and the
Windows CRLF known-noise caveat are in `project_params.md#quality-gate-commands`. The escalate-on-warnings rule and the
proof-of-work obligation of vendored workflow.md#commit-discipline are not overridden.

**The per-Task oracle statement (vendored workflow.md#commit-discipline): a Task's "Done when" block or, equally, an "## Oracle"
section is that statement.** These are the two headings this project actually uses, and exactly the
default `work_item_create` accepts (`workItems.completionHeadings` is deliberately left undeclared in
`.claude/mcp-gitlab-config.json`); the tool refuses a Task whose body has neither, with an empty one
counting as missing. Neither spelling is mandated going forward — what workflow.md#commit-discipline requires is the concrete,
checkable completion condition itself, not the heading it sits under.
**The honest limit, recorded rather than implied away:** the tool checks that the section exists and is
not empty, not that it is concrete enough to serve as an oracle. QA, whose HALT would otherwise be that
backstop, is never dispatched in this repository (#dispatch-override above), so a vague block is caught, if at all, by
the Architect or the Reviewer reading the Task.

<!-- id: merge-gate-override -->
## 6. Merge Requests & the Merge Gate — override

Two deltas, both consequences of QA not being dispatched here (#dispatch-override):

* Review findings are inline MR threads, as vendored workflow.md#merge-gate says, but **there is no QA verify pass and no
  committed red test** in this repository.
* `qa::passed` exists as a label and is never required, because it is never earned (`mr_merge` is called
  with `requireQaPassed: false`).

**A third leg: a checked review-skip carve-out, never a general escape hatch.** A genuinely
measurement-only MR is **not reviewed at all**: the Reviewer is given no credential path to re-run a
measurement, and that skip is a written rule rather than a per-MR judgment call (the decision and its
history: PROC-WF-10).
* **`review::not-applicable`** sits beside `review::approved` on the MR (never the Task —
  `workflow.md#merge-gate`'s "sign-off labels live on the MR" is unchanged). Only the Architect adds it, and
  `mr_merge` checks it against the diff: a measurement MR legitimately carries only records produced by
  running existing scripts — a baseline file, a measured population under `docs/`, and the MR's own text.

All other vendored workflow.md#merge-gate rules apply unchanged.

<!-- id: dispatch-override -->
## 11. Orchestrated Dispatch — override

Routing deltas specific to this repository:

* Roles genuinely dispatched here: **Coder**, **DevOps**, **Reviewer**, **Tech-Writer**.
* **QA is not dispatched** — a markdown + shell repository offers no execution oracle to verify against.
  The QA role's `project_patterns.md` records that stance explicitly, because `SKILL.md`'s fail-stop
  cannot tell "not used here" from "forgotten": an explicit stub is the only way to say it.
* **Runner** has never been dispatched for ordinary Task work — the one exception is a single,
  non-isolated probe dispatch under Task #457 (2026-09-02), launched to measure whether
  `CLAUDE_CODE_CHILD_SESSION` reaches a hook's own process from a
  non-isolated dispatch (PROC-NOTES-4 records the finding). That probe, not a Task branch, is
  what its report's `dispatches[]` entry records.
* **The `stack/docs` layer is selected** for this repository's own `.claude/` (`.claude/docs-facts.json`
  exists, so the merge gate evaluates the doc-first legs). `stack/java/` and `stack/modules/` are not:
  the `stack/java/` layer is authored here for other people's projects; it is not a fact about this
  repository's code. The route the layer gives by Task kind applies here unchanged (no doc-first leg is
  overridden):
  * `kind::feature`: Tech-Writer (adds at least one new `docs/` fact; may also edit or remove existing ones, each listed in the Task's Facts field) -> Coder (implements) -> Reviewer, in
    the same Task and branch.
  * `kind::change`: Tech-Writer (adds no fact; edits or removes at least one existing `docs/` fact) -> Coder -> Reviewer, in
    the same Task and branch; the Task's Facts field lists those facts.
  * `kind::bug`: no Tech-Writer stage unless the fix needs a metadata change of an existing fact (`info` -> `req`, `depends`, `assets`); then the Tech-Writer makes it first, in its own commit before any code commit, and the route is Tech-Writer -> tests (`status::tests`) -> Coder -> Reviewer. The MR adds no fact, removes none, edits no body and demotes no `req`; at least one new test (under `tests/`)
    references a fact named in the Task's Facts field, and the Reviewer adds `review::bug-confirmed`. A bug no
    existing fact covers is a missing requirement and takes the feature or change route.
  * `kind::chore`: no doc requirement, but a fact file changes only in a commit the Tech-Writer authored.
* **The Reviewer is not dispatched for a Task whose MR will be measurement-only** (Task #516, the same
  decision #merge-gate-override above records the merge-gate side of). When the Architect already knows, at dispatch time,
  that a Task's own output is a measurement with nothing else to review — the entire value of the diff is
  a number an independent re-run could only reproduce, never check, because the Reviewer holds no
  credential to re-run it with — it skips the Reviewer dispatch for that Task and instead adds
  `review::not-applicable` to the MR itself once the diff is in and checked against `mr_merge`'s own path check (#merge-gate-override).
  This is a narrow, per-Task judgment about what a specific diff actually contains, never a blanket
  license to skip review for a whole class of Task by label alone: a Task whose diff is anything BUT a
  pure measurement still gets the ordinary Reviewer dispatch, unchanged.

The human gates (`/dispatch`, `/close`), the fresh non-inheriting sub-session mechanic, the invariants,
the notification duty and the escalation rule are NOT overridden.

<!-- id: release-override -->
## 12. Release & Versioning — override

This repository's release steps are **declared in configuration, not here**: the `releasePlan` block of
`.claude/mcp-gitlab-config.json` records what it removes (the old steps 3 and 4: no version file, nothing to
build), what it adds (the rule-hit report read, `assemble-cores`, the
`revendor-rehearsal` and local `contract-check` preconditions, the re-vendor after the tag) and the
adoption-notes path and merge-gate settings it expects; the `release_plan` tool walks them
(`core/workflow.md#release-and-versioning`). Only the reasons the configuration cannot carry stay here:

* **Why tag and Release are created together, notes first.** `scripts/publish-release.sh` fires on the tag
  pipeline itself and reads THIS (private) project's own Release object for that tag to seed the public
  mirror's Release description (falling back to the terse annotated-tag message when none exists). The
  private Release must therefore already exist by the time the tag pipeline runs, so the plan's
  `tag-and-release` step is one `release_create` call (the Releases API creates the annotated tag and the
  Release atomically) after the notes are reviewed — never a bare tag followed by a later Release.
* **Why the re-vendor comes from the PUBLIC mirror, after the tag.** It keeps `.claude/instructions.yml`'s
  `# source:` line pointing at the canonical public URL, so the published tree stays a truthful worked
  example, and makes this repository a genuine consumer of itself, vendoring from the same URL every other
  consumer uses. **The lag is in the tag's own tree, and it is normal, not a defect:** the re-vendor commit
  necessarily lands *after* the tag it vendors, so the snapshot of `v<X.Y.Z>` still records the previous tag
  in its `.claude/instructions.yml`; the working copy is not what trails — on `master`, `.claude/` is at the
  latest published tag as soon as the re-vendor MR merges.
* **Why the two preconditions are written down at all.** `revendor-rehearsal` (a CI job on every MR
  pipeline, so the release MR carries a green run by construction) and the local `contract-check` (the CI
  job runs in a container that has never run Claude Code and can only ever SKIP its "local sub-agent
  transcript shape" point) are checks that gate silently if nobody names them; a check with no line anyone
  can point to is one config change away from being quietly dropped. Each is a declared step of the plan, so
  the tool names it when it is next.

* **The rule-hit report is READ before the tag is cut (Task #719).** Every hook deny/hint and every MCP tool
  refusal appends one line to the local rule-hit journal (`<main checkout>/.claude/logs/rule-hits.jsonl`,
  git-ignored); `node tooling/rule-hit-report.cjs` prints the rules that fire constantly (a refusal text or
  a core instruction that does not explain itself), a block of protective rules (secrets, identity,
  destructive git, vendored writes) kept regardless of their hits, a "review" list of procedural rules that
  never fire (printed only when the journal spans at least `--min-days`, default 30) and the rules one
  session kept hitting. Run it on the machine that did the release's work and read all the tables as part
  of the release review — act on a finding (reword, remove, or file a Task for it), not on
  the table alone. Unlike the preconditions above it gates nothing mechanically: the journal is local to
  the machine, so no CI job can run it, and "never hit" only means something for the stretch the journal
  covers (the report prints the period, and that rules held only by instruction text are not in it). A release cut without reading it is not blocked, but its
  review is incomplete. The `release_plan` tool lists this step.

Ownership (the Architect owns releases, the cut is the user's call), the branch name, the tag, the release
notes and the SemVer discipline are NOT overridden; the SemVer *policy text* for this project is a value
and lives in `project_params.md#release-and-versioning`.
