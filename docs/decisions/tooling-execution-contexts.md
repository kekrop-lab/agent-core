# Decisions & History — tooling/ execution-context split (Task #437)

Companion decision record for Task #437 (Issue #433's first move: "the script channel to GitLab is
undeclared and unbounded"). Measurement and analysis only — **no file under `core/`, `stack/` or
`tooling/` was moved to produce this record**, matching the standard `docs/decisions/*.md` already
sets (see `prohibition-mechanism-audit.md`'s own header). Nothing here is read by any checker; a stale
note here blocks no pipeline.

## The problem this Task set out to solve

`tooling/` mixes two different things — a script a consumer's CI runs, and a script an agent runs in a
session — distinguishable today only by reading each file's own header comment. Both the eventual
allowlist hook and the eventual declaration check (#433's own stated goal) need a *mechanical* way to
tell them apart, and a directory split is the cheapest one: the path becomes the declaration.

Dependencies **#434** (retirement) and **#435** (duplicate check) are both closed and merged. #434
deleted three spent one-off scripts and kept `tooling/provision-tracker.sh`. #435 kept **both**
`tooling/post-mr-note.sh` and `tooling/merge-gate-legs.sh` as non-duplicates, recording the justifying
capability in each script's own header. The surviving set below is read from the tree as it stands
after both, not from #437's own (now partially stale) description.

## The decision: scope down — no file physically moved in this Task

`tooling/` is vendored: every consumer's `.claude/instructions.yml` pins it by file SET, so moving a
file inside it reads as a missing entry and an orphan at once, and needs an adoption note. That cost is
warranted once the target shape is settled — it is **not** warranted yet, for two reasons found while
doing this Task's own required analysis:

1. **The blast radius is real but smaller than it first looks, EXCEPT for two scripts.**
   `bootstrap.sh`'s own destination mapping is "keep the file's full relative path under
   `.claude/tooling/`" for everything except `tooling/commands/*` (which drops the `tooling/` prefix,
   landing at `.claude/commands/`) — `tooling/hooks/*` is the live precedent that a subdirectory needs
   **zero** `bootstrap.sh` code change. The exception: `instructions-drift.sh` and `sync-instructions.sh`
   are each referenced by a **literal, hardcoded path** inside `bootstrap.sh`'s own generated
   `.gitlab-ci.yml` managed-block heredoc (`bootstrap.sh` lines ~1596/1604) — moving either would need a
   generator change, not a plain `git mv`. Both are also genuinely hybrid (see next point), so under
   #437's own two-bucket shape neither belongs in the CI-only bucket anyway and both stay where they are
   regardless of this finding.

2. **The material finding: #437's own canonical CI-only example does not hold up.** `closing-keyword-guard.sh`
   — the Task's own first-listed "never run by an agent" example — carries a **second, documented,
   `architect.pat`/`agent.pat`-resolving "local slash-command / Architect manual-check path"**
   (`tooling/closing-keyword-guard.sh` lines 196-200, 302, 346-359), used for exactly the MR
   title/description channel this project's own CI job cannot cover (`.gitlab-ci.yml`'s own comment on
   the `closing-keyword-guard` job: a `CI_JOB_TOKEN` sent with `PRIVATE-TOKEN` gets HTTP 404 against that
   endpoint on this GitLab version, so the description channel is "a manual pre-merge check", recorded in
   `project_params.md` §4). CI is the dominant, mandatory path (the commit-channel scan runs
   unconditionally in every consumer's MR pipeline via the vendored managed-block-adjacent job), but the
   manual path is real, documented, and uses the identical credential-resolution mechanic every
   unambiguous agent-facing script in this tree uses. This means #437's assumed clean binary does not fit
   the actual tree without either inventing a third "hybrid" bucket or deciding to retire the manual path
   — a decision this record surfaces rather than makes.

Given the eventual consumer of this split is a **security-relevant allowlist hook** (#433) that will
mechanically gate real execution capability by path, misfiling a script is worse than leaving it
unfiled: wrongly parking a script in the CI-only bucket would silently deny an already-documented,
legitimate manual-check use; wrongly parking a human-only or CI-only script in the agent-facing bucket
would grant capability nobody intended an agent identity to have. Settling the shape — in particular
whether a third "hybrid" lane is acceptable, and what happens to `closing-keyword-guard.sh`'s manual
path — is recorded here as open for the Architect / Issue #433, not decided by this Coder dispatch.

## Classification (measured against the current tree, root-level `tooling/*` only — `tooling/hooks/**`,
`tooling/mcp-gitlab/**` and `tooling/commands/**` are already unambiguous by directory, see "Already
separated" below)

### CI-only or genuinely CI-dominant (no clean agent-facing case)

| Script | Evidence |
|---|---|
| `check-hooks-wired.cjs` | Wired only in CI (`wire-check` stage job, and `revendor-rehearsal`); needs no GitLab token at all (pure local filesystem/JSON diff between `.claude/settings.json` and the hooks directory listing); not named in `core/workflow.md`, any role `SKILL.md`, or `docs/reference.md` as something a role runs directly. Unambiguous. |
| `closing-keyword-guard.sh` | **Flagged, not clean** — see "The material finding" above. CI-dominant (unconditional commit-channel scan on every consumer's MR pipeline), but carries a documented `architect.pat`-resolving manual-check path for the description channel. |

### Human-only (never CI, never an agent session — a one-shot manual step or an "MCP is down" fallback)

| Script | Evidence |
|---|---|
| `provision-tracker.sh` | One-shot, per-consumer onboarding. Requires a manually exported `GITLAB_TOKEN` — no `architect.pat`/`agent.pat` local-slash-command fallback (the marker every agent-facing script below carries). Its own header states the point directly: a script here is preferred over "an instructed agent step", because a script is "reviewable and re-runnable" and an instructed agent step "is neither". Kept (not retired) by #434 as "one-time per consumer, not one-time overall". Own header carries the explicit self-classification marker: `provision-tracker.sh` line 68, `Classified human-only, Task #318`. |
| `post-mr-note.sh` | Confirmed by #435 and `docs/mcp-coverage-matrix.md` §4: "becomes the human escape hatch only" once the MCP channel (`mr_thread_create`) is unavailable. No role's `SKILL.md` instructs an agent to invoke it in the ordinary path. Own header carries the explicit self-classification marker: `post-mr-note.sh` line 182, `Classified human-only, Task #318`. |
| `backfill-dispatch-tokens.cjs` | **Corrected during rework (MR !472) — previously misfiled under Agent-facing below.** Own header carries the explicit self-classification marker: `backfill-dispatch-tokens.cjs` line 134, `Classified human-only, Task #318 — no self-resolving PAT-file fallback here on purpose`. That marker governs (see "Which marker wins" below) — "machine-local only, structurally cannot run in CI" is true, but it is a fact about where the script *cannot* run, not about who *may* run it; the file's own header already answers the second question directly and the two are not the same axis. No role's `SKILL.md` or agent-def, no slash command, and no routine workflow/release checklist step names this script. |

### Agent-facing (a role runs it directly, in a session — the vendored role-tool layer)

| Script | Evidence |
|---|---|
| `git-credential-agent.sh` | Every role's own documented push recipe (`AGENTS.md`-vendored agent-def "Push credential" step, every role identically). |
| `merge-gate-legs.sh` | The release plan's `merge-gate-settings` mechanical re-check (`core/workflow.md` §12); kept over the narrower `project_settings_get` MCP tool per #435 for the leg-by-leg ENFORCED/DISCIPLINE-ONLY classification, `--accept-discipline` reconciliation and CI-wireable exit code no MCP tool performs — leg 3's own raw branch-protection read gained an MCP counterpart since, `protected_branches_list` (#430), which this script's own header now cites; `architect.pat`/`agent.pat` local-slash-command resolution (own header, "Credentials"). |
| `milestone-reconcile.sh`, `milestone-reconcile-adoption.sh` | The release plan's `milestone-reconciled` and `adoption-notes` steps (`core/workflow.md` §12, `docs/task-report.md`); same `architect.pat`/`agent.pat` resolution, explicitly named "the local slash-command path" in both headers. |
| `milestone-reconcile-outcome.cjs`, `milestone-reconcile-adoption-outcome.cjs` | Pure logic siblings of the two scripts above — never invoked standalone with GitLab access, always fed data the `.sh` sibling already fetched. Travel with their `.sh` sibling. |
| `check-status-transitions.cjs` | The Architect's own mechanical check for `core/workflow.md` §3's status-transition table; pure local JSON tool (caller fetches `resource_label_events`, script reports); not wired into any CI job. |
| `mine-severity.cjs`, `mine-dispatch-tokens.cjs`, `report-schema-normalize.cjs` | Architect's own report-mining/maintenance tools (`docs/task-report.md`); pure local JSON processors; `report-schema-normalize.cjs` carries the same `architect.pat`/`agent.pat` resolution as the release-checklist scripts above. |

### Vendoring engine (neither bucket in the ordinary sense — the machinery the two entry points above run on top of; deliberately excluded from this split, same treatment #437 already gives `sync-instructions.sh`)

| Script | Evidence |
|---|---|
| `apply.sh`, `deep-equal.cjs` | `apply.sh` is the single vendoring entry point every trampoline (CI button or `/sync-instructions`) calls; never named as something a role invokes directly on its own. `deep-equal.cjs` is a library `require()`d only by `apply.sh`'s own embedded node scripts at a fixed relative path — it travels with `apply.sh`, wherever that lands. |
| `instructions-drift.sh` | Genuinely hybrid: agent-run (`coder/project_patterns.md`'s own quality-gate instruction, `sh tooling/instructions-drift.sh`, run from source) **and** CI-run (the `instructions-drift` job); also one of the two scripts `bootstrap.sh`'s managed-block generator hardcodes by literal path (see point 1 above). |
| `sync-instructions.sh` | Already flagged by #437's own text as needing its own answer — the CI `sync-instructions` button and the documented `/sync-instructions` local command are the SAME script, zero logic fork; the other of the two `bootstrap.sh`-hardcoded scripts. |

### Already correctly separated — not this Task's problem

* `tooling/hooks/*` — enforcement mechanisms wired by explicit name into `.claude/settings.json`, never invoked ad hoc by a role.
* `tooling/mcp-gitlab/**` — the MCP server process plus its schemas/tools, launched by the harness's own MCP config, never invoked ad hoc.
* `tooling/commands/*` — already has its own `bootstrap.sh` destination-mapping carve-out (`-> .claude/commands/`).
* `scripts/` (repository root, **not vendored**) — the release/CI-publish tier specific to agent-core's own pipeline (`contract-check.cjs`, `publish-release.sh`, `check-task-numbers.sh`, `check-ci-params-drift.cjs`, `check-contract-coverage.cjs`, `check-tests-wired.cjs`). This is already exactly the "path declares who runs it" shape #437 wants — it simply sits outside the vendored `tooling/` tree entirely. **Note for whoever reads #437's own description next:** its two "never run by an agent" examples `publish-release.sh` and `contract-check.cjs` already live under `scripts/`, not `tooling/`, as of the current tree — only `closing-keyword-guard.sh` (its third example) is still under `tooling/`.

## A reusable mechanical marker, found while doing this classification

An `architect.pat`/`agent.pat` "local slash-command path" credential-resolution block is a reliable,
already-real signal that a script expects to be run from an interactive/dispatched agent session, as
opposed to a human-supplied token or a CI job's own `GITLAB_TOKEN`. `grep -l "architect.pat" tooling/*.sh
tooling/*.cjs` reproduces the first pass of this classification on a fresh tree. It is **not** sufficient
on its own — `closing-keyword-guard.sh` carries it too, for the secondary path flagged above — but it is
a fast triage before reading a script's own header in full, which this record already did for every
script listed above.

**Which marker wins, when both exist (fixed during rework, MR !472 — this is the rule the
`backfill-dispatch-tokens.cjs` misfiling above should already have followed):** a script's own header can
carry two different kinds of signal — an **explicit self-classification** (the literal string
`Classified human-only, Task #318 ...`, a marker Task #318 put there on purpose to answer exactly this
question) and an **inferred** one (does the `architect.pat`/`agent.pat` grep hit, does the script look
structurally agent-only). **The explicit marker always outranks the inferred one.** A grep hit or a
structural argument ("cannot run in CI", "reads a local-only artifact") describes *where a script can
run*; the explicit `Classified` marker answers a different, narrower question the file's own author
already settled — *who is meant to run it* — and a script that cannot run in CI is not thereby
agent-facing; it could just as easily be human-only (`provision-tracker.sh` and `post-mr-note.sh`,
two rows above the fixed one, are exactly that: neither runs in CI, neither is agent-facing). Read every
file's own header for the literal `Classified` marker FIRST; fall back to the grep/structural signal only
where no explicit marker exists.

**How this table was re-verified after the correction (the standard #438/#439 can rely on):** re-ran
`grep -n "Classified" tooling/*.sh tooling/*.cjs` against the current tree (four hits: `post-mr-note.sh`,
`provision-tracker.sh`, `backfill-dispatch-tokens.cjs` — all three now filed Human-only, each row above
citing its own line number and marker text — and `merge-gate-legs.sh` line 31, whose `Classified ENFORCED`
is a branch-protection-outcome marker unrelated to execution context, read in full to confirm it is not a
false positive), then a second, broader pass — `grep -niE
"human-only|agent-facing|ci-only|CI-dominant" tooling/*.sh tooling/*.cjs` — to catch a differently-worded
self-classification the literal string might miss; it turned up no further hit beyond the four already
accounted for. No script currently in the Agent-facing or CI-only tables above carries an explicit
`Classified` marker that disagrees with its placement.

## What remains open for #433 / a follow-up Task

1. Confirm whether a third "hybrid" bucket is acceptable in the eventual directory shape, or whether
   `closing-keyword-guard.sh`'s Architect manual-check path should instead be retired or folded into
   `merge-gate-legs.sh`'s own territory, so the CI-only bucket stays clean.
2. Once the shape is confirmed: the physical move itself needs no `bootstrap.sh` code change for any
   script above except `instructions-drift.sh`/`sync-instructions.sh` (which this record recommends
   leaving in place regardless, as vendoring engine); every `core/*.md` and `docs/*.md` path reference
   must be swept in the same commit as the move, and an adoption note is required.
3. This record does not touch `core/publish-layout.md` — that file is the unrelated `REPORTS_ROOT`
   publish-target contract, not a destination-mapping document for `tooling/`; #437's own text citing it
   appears to be a mis-pointer (`bootstrap.sh`'s own destination-mapping logic, described in its own
   header, is the actual reference for a future physical move).

## Every file's own header now carries the marker — the headers are the source of truth (Task #445)

**Header comments only, no behaviour change, no file moved, no path changed.** Every one of the 19
root-level `tooling/*.sh`/`tooling/*.cjs` files classified above now carries, in its own header comment
block, a one-line, mechanically-matchable marker recording that same classification. The three files
that already carried a `Classified human-only, Task #318 ...` marker (`provision-tracker.sh`,
`post-mr-note.sh`, `backfill-dispatch-tokens.cjs`) were left exactly as they were — their existing
spelling already fits the format decided below, so rewriting them would have been pure churn (and would
have orphaned the Task #318 provenance they cite for no gain). The other 16 files did not carry a marker
before this Task; they do now.

**The format, decided deliberately (this Task's own §1 requirement):**

```
Classified <bucket>[ (<detail>)], Task #<iid> — <one-line reason>.
```

* `<bucket>` is exactly one of six fixed words: `human-only`, `agent-facing`, `ci-only`, `hybrid`,
  `vendoring-engine`, `architect-only` (the sixth, added by Task #547 — see "Architect-only execution
  tier" below). Nothing else is a legal bucket word — a checker built on this format matches against
  this closed vocabulary, never free text.
* `<detail>` is optional, parenthetical, and for a human reader only — e.g. `hybrid (ci + agent)`. A
  checker matches on the bucket word alone; it never needs to parse the parenthetical.
* `Task #<iid>` names the Task that most recently set (or, for the three untouched files, originally
  set) this classification — provenance, not a live dependency.
* The marker line lives anywhere inside the file's own top-of-file header comment block (never in a
  vendored `*.md` file — this format only ever appears in `.sh`/`.cjs` header comments, which
  `coder/project_patterns.md`'s own comment-citation rule already permits to carry a Task reference).

**The mechanical matcher (verified, see "Verification" below; widened by Task #547 to the six-word
vocabulary — the LIVE pattern, kept in sync with `tooling/hooks/script-allowlist-guard.cjs`'s own
`CLASSIFIED_MARKER_RE` and `scripts/check-script-api-facts-drift.cjs`'s own `CLASSIFIED_RE`, never a
second, independently-drifting copy):**

```
grep -noE "Classified (human-only|agent-facing|ci-only|hybrid|vendoring-engine|architect-only)" tooling/*.sh tooling/*.cjs
```

This is deliberately **not** the bare `grep -n "Classified"` this record's own earlier section used for
the first-pass triage: `tooling/merge-gate-legs.sh` line 31 also carries an unrelated `Classified
ENFORCED` marker (a branch-protection-outcome fact, nothing to do with execution context) that a bare
`"Classified"` grep would wrongly fold into this axis. Anchoring the pattern to the closed vocabulary
above is exactly what keeps that collision out of a future checker's own match set — the `ENFORCED` line
matches `grep -n "Classified"` but never the stricter pattern here.

**Bucket assignment (Task #445), by file — the table below is DERIVED from the headers, not the other
way around; if the two ever disagree, the header wins and this table is stale and needs updating, not
the reverse:**

| Bucket | Files |
|---|---|
| `ci-only` | `check-hooks-wired.cjs` |
| `hybrid` | `closing-keyword-guard.sh` (ci + agent-manual), `instructions-drift.sh` (ci + agent), `sync-instructions.sh` (ci + agent) |
| `human-only` | `provision-tracker.sh`, `post-mr-note.sh`, `backfill-dispatch-tokens.cjs` (all three: pre-existing Task #318 markers, format unchanged) |
| `agent-facing` | `git-credential-agent.sh`, `merge-gate-legs.sh`, `milestone-reconcile.sh`, `milestone-reconcile-adoption.sh`, `milestone-reconcile-outcome.cjs`, `milestone-reconcile-adoption-outcome.cjs`, `check-status-transitions.cjs`, `mine-severity.cjs`, `mine-dispatch-tokens.cjs` |
| `vendoring-engine` | `apply.sh`, `deep-equal.cjs` |
| `architect-only` (Task #547 — see "Architect-only execution tier" below) | `report-schema-normalize.cjs` (moved out of `agent-facing`, Task #547 — was listed there at the time this table was first built), `remine-report-fields.cjs`, `apply-token-split-averages.cjs`, `apply-measured-token-splits.cjs`, `fix-pipeline-kind-and-code.cjs` (the latter four added to `tooling/` by Tasks #493/#508/#542, all four Classified `agent-facing` at the time they were added and narrowed to `architect-only` by Task #547) |

**Why headers, not this table, are the source of truth from here on:** the two-copy problem this Task
exists to prevent (a table drifting from the code it describes) does not go away just because the copy
that used to live only in a hand-maintained table now also lives in a hand-maintained header comment —
it moves, unless one of the two is declared authoritative and the other demoted to a cache. The header
is declared authoritative here because it travels with the file: a future edit to
`tooling/mine-severity.cjs` that changes who may run it has no reason to touch this document at all, and
every reason to touch the file's own header (the same discipline that already governs every other
self-describing fact in this tree — `apk-deps:` lines, `Usage:` blocks). This table is a snapshot for a
human skimming this record, refreshed by re-running the grep above; a future #438/#439 checker reads the
headers directly, never this table.

**Verification — the single grep that produces the complete classification, actual output on this tree
after applying the markers above (19 lines: 3 pre-existing human-only + 16 newly added; matches the 19
files `ls tooling/*.sh tooling/*.cjs` lists):**

```
$ grep -noE "Classified (human-only|agent-facing|ci-only|hybrid|vendoring-engine)" tooling/*.sh tooling/*.cjs
tooling/apply.sh:112:Classified vendoring-engine
tooling/backfill-dispatch-tokens.cjs:134:Classified human-only
tooling/check-hooks-wired.cjs:194:Classified ci-only
tooling/check-status-transitions.cjs:97:Classified agent-facing
tooling/closing-keyword-guard.sh:232:Classified hybrid
tooling/deep-equal.cjs:40:Classified vendoring-engine
tooling/git-credential-agent.sh:58:Classified agent-facing
tooling/instructions-drift.sh:169:Classified hybrid
tooling/merge-gate-legs.sh:170:Classified agent-facing
tooling/milestone-reconcile-adoption-outcome.cjs:74:Classified agent-facing
tooling/milestone-reconcile-adoption.sh:221:Classified agent-facing
tooling/milestone-reconcile-outcome.cjs:68:Classified agent-facing
tooling/milestone-reconcile.sh:327:Classified agent-facing
tooling/mine-dispatch-tokens.cjs:88:Classified agent-facing
tooling/mine-severity.cjs:85:Classified agent-facing
tooling/post-mr-note.sh:182:Classified human-only
tooling/provision-tracker.sh:68:Classified human-only
tooling/report-schema-normalize.cjs:199:Classified agent-facing
tooling/sync-instructions.sh:248:Classified hybrid
```

Confirmed against `merge-gate-legs.sh` line 31's unrelated `Classified ENFORCED` marker: it does not
appear above — the stricter pattern excludes it, exactly as designed.

**Superseded for one file, Task #547:** `tooling/report-schema-normalize.cjs`'s own marker above
(`Classified agent-facing`) reflects this Task's own point-in-time tree and is frozen as historical
record, not re-run here — see "Architect-only execution tier — Task #547" below for what it reads now
and why.

## The credential audit, closed — no accidental overlap found (Task #436)

Task #436 (Issue #433's own first move) re-read every CI-run script named above and the two `scripts/`
publish-tier scripts already documented in `project_params.md` §9 (`publish-release.sh`,
`contract-check.cjs`) against one question the classification above never asked: which credential does
each authenticate with, and is that credential reachable from an interactive/dispatched session? "A rule
can be worked around, a missing credential cannot" — the property is the real boundary, the hook is a
convenience error message at best. Full per-script table, with the actual negative-test output quoted:
`project_params.md` §9, "Per-script credential mapping". The finding, in one line: **every CI-run script
already sat on one of two legitimate sides — no token at all (nothing to leak), or a masked+protected CI
variable with no PAT-file fallback (`publish-release.sh`, `contract-check.cjs`, confirmed to fail from a
session) — except the two already-known deliberate `architect.pat`/`agent.pat` fallbacks
(`sync-instructions.sh`, `closing-keyword-guard.sh`'s MR channel), which are the documented local/manual
counterpart to their own CI path, not a gap.** Nothing in `tooling/` or `scripts/` was changed by this
Task — no code fix was needed because no accidental overlap existed; the deliverable is the recorded
mapping and the confirmed negative test, not a diff.

## Architect-only execution tier — Task #547

**The problem.** Five files in the report-repair family — `report-schema-normalize.cjs`,
`remine-report-fields.cjs`, `apply-token-split-averages.cjs`, `apply-measured-token-splits.cjs`,
`fix-pipeline-kind-and-code.cjs` — are all `Classified agent-facing`: unconditionally permitted from any
agent session. All five actually WRITE to GitLab (a `PUT /projects/:id/issues/:iid/notes/:noteId`
against an already-finalized `kekrop-task-report/1` report, confirmed directly by grepping each for
`method: 'PUT'`/`persistReport` — the exact sweep that also confirmed no OTHER `tooling/*.cjs` file does
the same). Every one of the five is a maintainer tool the Architect runs by hand, from the main checkout,
against a report that has already passed through the ordinary MCP-tool close gate — a dispatched
Coder/Reviewer/etc. sub-session has no legitimate reason to invoke one of these directly, and running one
by mistake (confusion, not malice — the same threat model this whole guard already states it is built
for) would silently rewrite report history from inside an isolated worktree, invisible to the very
session whose report it might be touching. `agent-facing` was too wide for this family; `human-only` is
too narrow (the Architect genuinely does need to run these, interactively). Neither of the five existing
buckets fits — hence a sixth.

**What was tried first, and disproven by measurement (not merely considered and rejected on paper).** An
IDENTITY-based check — gate on an environment variable that names which role is running — was the first,
most obvious shape. `MCP_GITLAB_ROLE` was the candidate: `.mcp.json` injects it per MCP-server entry, so
in principle a Coder's own server process carries a different value than the Architect's. Measured
directly: a plain `node -e "console.log(process.env.MCP_GITLAB_ROLE)"` run from a dispatched sub-session's
own Bash tool prints `undefined` — that variable exists ONLY inside the MCP server's own subprocess,
never in an ordinary Bash-tool child process, so it reads `undefined` IDENTICALLY whether the Architect or
a dispatched Coder runs a standalone script. A check keyed on it would be a permanent no-op on the exact
path it was meant to police — worse than no check at all, since it would read as coverage that does not
exist. This is not a one-off surprise: it is the same shape of finding this hook family has already hit
twice before, for the identical underlying reason — `CLAUDE_CODE_CHILD_SESSION` and `CLAUDE_CODE_SESSION_ID`
were BOTH tried and disproven for a DIFFERENT guard (the `checkout`/`switch`/`stash`/`reset`-denying hook,
withdrawn for exactly this reason — see `docs/decisions/field-notes.md` §7's account). No environment
variable, and no `PreToolUse` payload field, has ever been found to distinguish a dispatched sub-session
from the Architect's own interactive one. Identity is simply not a signal this harness exposes to a hook.

**What was chosen instead, and why it holds.** The signal that DOES hold is about LOCATION, not identity.
`project_params.md` §3 sets this project's own isolation mode to `always`: every dispatch, solo or
concurrent, gets its own linked git worktree under `.claude/worktrees/<name>/`, while the Architect's own
interactive session runs in the main checkout. `docs/tooling-authoring.md` §1 already establishes,
independently of this Task, that a dispatched sub-session's own hooks execute with `CLAUDE_PROJECT_DIR`
PINNED to the main checkout (never the worktree) while the Bash tool call's own `cwd` is the worktree.
`path.relative(<projectDir>/.claude/worktrees, cwd)` therefore correctly classifies the main-checkout
root and a plain subdirectory of it as MAIN, and both a genuinely dispatched worktree and any other
currently-live sibling worktree as WORKTREE — verified directly against both shapes before this bucket
was wired into the guard. `architect-only` is PERMITTED when that check finds MAIN, DENIED when it finds
WORKTREE — gated on cwd, never on identity, and reusing the guard's own already-verified
`toNativePath()`/`initialCwd` plumbing rather than a second path-resolution idiom.

**The stated limit — recorded in the same breath as the capability, not left implicit (per this Task's
own instruction).** This check does NOT cover a resumed dispatch that fell back to the shared main
checkout: the harness's resume call carries no `isolation` argument to re-create a lost worktree, and a
session that correctly refuses to improvise one keeps working from wherever it was resumed — the main
checkout. From there, a dispatched session's own `cwd` is BYTE-IDENTICAL to the Architect's own, and no
heuristic over a cwd string can ever tell them apart. This is not hypothetical: it happened twice during
this very Task's own run (Task #542's session, and this Task's own predecessor session). The guard's own
header states this limit directly, in the same register it already uses for the deliberate-workaround
hole in its own threat model — a guard that reads as complete when it is partial is worse than no guard.

**What changed, mechanically.** `tooling/hooks/script-allowlist-guard.cjs` gained the sixth bucket word
(`CLASSIFIED_MARKER_RE`, `ARCHITECT_ONLY_BUCKET`, `isInsideWorktreesTree()`, a dedicated deny message);
the five files above had their own header markers narrowed from `agent-facing` to `architect-only`, Task
#547 cited as the classification's new provenance; `scripts/check-script-api-facts-drift.cjs`'s own
`MARKER_CONTEXTS`/`CLASSIFIED_RE` and `docs/script-api.md` declarations
for the same five files were updated in the same commit so the cross-check between the header and the
declaration keeps agreeing. `tests/script-allowlist-guard.test.sh` gained a dedicated case group proving
the DENY fires for a worktree cwd and the ALLOW still holds for the main-checkout root, a plain
subdirectory of it, and a payload carrying no cwd at all — against both a synthetic fixture and this
repository's own real `remine-report-fields.cjs`.

**Rework round 1 — the bucket was reachable but the invocation it exists to deny could not reach it.**
Round 1's own tests all deliberately invoked the fixture/live script by an ABSOLUTE path, which isolated
the cwd-gate cleanly — and hid a composition defect at the same time. `governedRelativePath()` recognized
a script ONLY when it sat directly under `<projectDir>/tooling` or `<projectDir>/.claude/tooling`, with
`projectDir` pinned to the main checkout. A linked worktree is a FULL checkout: every tracked
`tooling/`/`.claude/tooling/` file is physically present there too, nested one level deeper under
`.claude/worktrees/<name>/`. A dispatched role's own natural invocation — `node tooling/foo.cjs`, a
RELATIVE path, cwd already its own worktree — resolves, by ordinary filesystem semantics, against THAT
worktree's own copy, three path segments deeper than the shape `governedRelativePath()` recognized. That
invocation fell out of "governed" entirely, for every bucket, before any bucket check ever ran — a
pre-existing gap (this project's own isolation mode is `always`, so every dispatched role's Bash calls
have run this way since dispatch isolation began), but a FATAL one for `architect-only` specifically:
the bucket denies exactly the invocation shape this gap made unrecognizable, so the deny could never fire
for the one caller it was built to stop. As shipped in round 1, the bucket denied a case that cannot occur
(an absolute invocation naming the main checkout's own copy, cwd in a worktree — a shape nothing in this
project's own tooling instructs a role to type) and permitted the case that does (a relative invocation
resolving against the worktree's own copy).

**The fix — widen `governedRelativePath()` to recognize the SAME script under any checkout, main or
worktree alike, never widen `architect-only`'s own gate.** A new pattern,
`^\.claude\/worktrees\/[^/]+\/(tooling|\.claude\/tooling)\/([^/]+)$` (matched against the path already
relative to `projectDir`, case-folded and separator-normalized exactly as the two existing patterns
already are), recognizes a worktree-resident copy — any worktree name, one level of `tooling`/
`.claude/tooling` nesting — as the SAME governed script, and the function's own return value is
normalized back to the un-nested `tooling/<file>`/`.claude/tooling/<file>` display form regardless of
which checkout actually answered the read, so a deny message names a script identically either way. Two
consequences, both intended: (1) `architect-only` now actually reaches the invocation shape it was built
to deny — proven by a fixture case using a plain relative path with cwd inside a worktree, denied, versus
the identical relative path with cwd at the main checkout, permitted; (2) the identical widening applies
to EVERY bucket, since `governedRelativePath()` has exactly one caller and no bucket-specific branch of
its own — a `human-only`/`ci-only` script invoked relatively from a worktree cwd was silently PERMITTED
before this fix (never governed at all) and is correctly DENIED now, a quiet pre-existing defect closed
as a side effect of fixing `architect-only`'s own reachability, never a new restriction invented for its
own sake. `agent-facing`/`hybrid` stay unconditionally permitted either way — proven by a fixture case
(direct and vendored-mirror shape alike) showing the relative-from-worktree invocation is now actually
governed AND still correctly allowed, so "never governed, therefore allowed" and "governed, and the
bucket permits it" are indistinguishable from the outside, as they must be.

**What did NOT change.** `architect-only`'s own gate (`isInsideWorktreesTree()`) is untouched by this
fix — it was already correct once the bucket check was actually reached; the defect was entirely in
reachability, not in the gate's own logic. The stated limit — a resumed dispatch that fell back to the
shared main checkout is indistinguishable from the Architect's own session, since its cwd is
byte-identical — is unchanged and still applies identically after this fix; this round closes a
DIFFERENT gap (an invocation shape that used to evade "governed" entirely) and does not touch, weaken, or
retire that one. `architect.pat`→`agent.pat` resolution order and `--secrets-dir` in the five narrowed
scripts were not touched by this round either — this fix is confined to the guard's own path-recognition
logic.

## A sixth report-repair script joins the tier — Task #552 (addendum, table not rewritten)

`tooling/apply-legacy-scalar-token-split.cjs` (new, Task #552, Issue #537's closing pass) is `Classified
architect-only` from the day it shipped — the identical WRITE-capable report-repair shape (a
`PUT`/`persistReport` against an already-finalized `kekrop-task-report/1` report) the "Architect-only
execution tier — Task #547" section above already covers for its five siblings, for the identical
reason. Per this document's own stated policy ("headers, not this table, are the source of truth from
here on" — the frozen Task #547 table above is a point-in-time snapshot, not re-run per addition), the
table itself is left untouched rather than edited to grow a sixth name; `tooling/hooks/script-
allowlist-guard.cjs`'s own `CLASSIFIED_MARKER_RE` reads the marker directly off each invoked script's own
source at runtime, so this new script is already governed the same way its siblings are, with no
allowlist edit needed anywhere. Recorded here only so a future reader of the frozen table is not left
wondering whether the sixth file was overlooked.
