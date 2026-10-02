# Decisions & History — role-scoped instruction reads (measurement and recommendation)

Companion decision record for Issue #667 / Task #668. Measurement and analysis only — no loader
(`core/agents/<role>.md`), no instruction text, no tool was changed to produce it, matching the
standard `docs/decisions/*.md` already sets (see `prohibition-mechanism-audit.md`'s own header).

**Question.** Every fresh dispatch's loader (`core/agents/<role>.md`, steps 1-2) names `workflow.md`,
`field-notes.md` and the manifesto as reads. Issue #667 estimated ~220 KB / 50-60k tokens, and proposed
role tags per `##` section so a role reads only its own. Is that worth building?

**Answer in one line.** Tags at `##` granularity: **no-go** (saves 2-4% of a compliant dispatch's cost).
Tags that also split four oversized sections into role-tagged blocks (S2) are **borderline**: with the
Task's own tie-break applied (§10 tagged in for every role when unsure) the Coder saving is **10.0%**
against a 10% threshold — on the line, not clearly over it — and the Reviewer's is 13.4%. S2 also
**costs more than today's actual practice** (+39% of a Coder dispatch, +50% of a Reviewer's; +35% /
+46% with the §10 trim), because dispatches skip `workflow.md` today; it saves only against a
hypothetical compliant read. Details and the threshold are in §3.2 and §5.

Every number below is marked **measured** (source named) or **estimate** (derivation named).

---

## 1. Actual cost today

### 1.1 Sources and method

* **Sub-session transcripts (measured).**
  `~/.claude/projects/C--dev-agent-core/<session>/subagents/agent-<id>.jsonl` — one `usage` object per
  API call (`input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`,
  `output_tokens`) plus every `Read` tool call and its result.
* **SubagentStop token journal (measured, used as a cross-check).**
  `~/.claude/projects/C--dev-agent-core/dispatch-token-journal.jsonl`. For the one dispatch spot-checked
  (agent `a8ffb4bd1a1ef8cfb`) the journal's four totals equal the sum of the transcript's per-call
  usage exactly (input 100, output 47,685, cache_read 10,364,503, cache_write 201,332).
* **Execution reports' `dispatches` token split** carries the same journal values (the resolver reads
  the journal), so it was not mined separately.
* **Tokens of an instruction read = the growth of the context across the call that receives it**
  (this call's `input+cache_read+cache_write`, minus the previous call's, minus the previous call's
  `output`). When several tool results arrive before one call the growth is split by result length.
  This is a delta of billed context, not a character count. Example, measured in this very session's
  transcript: `Read core/workflow.md` (lines 1-706, 61,385 result characters) raised the context by
  **22,107 tokens**.
* **Share of a dispatch.** An instruction read lands once as `cache_write`, then is re-read as
  `cache_read` on every later call, so its cost scales with the number of calls left. Two shares are
  reported: *processed share* = instruction tokens × (1 + calls after the read) ÷ (input + output +
  cache_read + cache_write over the whole dispatch); *weighted share* = the same with cost weights
  input 1, cache_write 1.25, cache_read 0.1, output 5. **The weights are the published relative
  prices of the Sonnet class, an assumption — not measured on this host.** The journal shows
  `cache_write_1h` 0 for every sampled dispatch, so the 5-minute write multiplier applies.
* **Cache effects, stated plainly:** `cache_read` is 77-98% of all tokens processed in every sampled
  dispatch (e.g. 10.36M of 10.61M for the #674 Coder), so a raw token count says little about cost; the
  weighted share is the one to read. Assumes no context compaction inside a dispatch (not checked).
* **Sample:** all 24 Coder / Reviewer / Tech-Writer / DevOps transcripts started on or after 2026-09-27
  (the `v2.10.0` loader generation) that read at least one instruction file — of 563 role transcripts
  on disk for this project. Tech-Writer (2) and DevOps (1) are single digits: read them as examples, not
  medians.

### 1.2 Per-dispatch measurements (measured)

"Instruction tokens" = every read of `SKILL.md`, `project_patterns.md`, `AGENTS.md`, `workflow.md`,
`workflow_overrides.md`, `project_params.md`, `field-notes.md`, `manifesto.md` the dispatch made.

| Role | Task | API calls | Instruction tokens | Processed share | Weighted share |
|---|---|---|---|---|---|
| Coder | #675 | 23 | 38,848 | 28.8% | 27.0% |
| Coder | #674 | 50 | 38,854 | 17.9% | 15.4% |
| Coder | #672 | 30 | 39,007 | 30.0% | 21.1% |
| Coder | #673 | 32 | 40,994 | 26.7% | 20.0% |
| Coder | #657 rework r1 | 135 | 72,071 | 27.2% | 22.4% |
| Coder | #658 | 226 | 52,568 | 16.4% | 14.0% |
| Coder | #664 (read only `SKILL.md`) | 15 | 5,425 | 5.5% | 5.8% |
| Reviewer | #673 | 31 | 35,466 | 27.2% | 25.0% |
| Reviewer | #674 | 15 | 35,431 | 27.9% | 28.5% |
| Reviewer | #664 | 11 | 35,422 | 29.0% | 32.8% |
| Reviewer | #666 | 7 | 35,352 | 30.0% | 40.6% |
| Reviewer | #658 initial | 85 | 46,696 | 26.3% | 21.3% |
| Reviewer | #672 (no `field-notes.md`) | 5 | 9,099 | 9.4% | 9.6% |
| Tech-Writer | release v2.10.0, adoption pass | 5 | 42,974 | 30.5% | 30.6% |
| Tech-Writer | release v2.10.0, step 2 | 31 | 74,446 | 43.2% | 38.8% |
| DevOps | release v2.10.0 self re-vendor | 34 | 96,087 | 50.0% | 46.0% |

Medians over the 24-dispatch sample:

| Role | n | Median calls | Median instruction tokens | Median processed share | Median weighted share |
|---|---|---|---|---|---|
| Coder | 11 | 30 | 38,848 | 16.4% | 14.0% |
| Reviewer | 10 | 15 | 35,431 | 27.2% | 25.0% |
| Tech-Writer | 2 | 31 | (43.0k, 74.4k) | (30.5%, 43.2%) | (30.6%, 38.8%) |
| DevOps | 1 | 34 | 96,087 | 50.0% | 46.0% |

Every sampled dispatch also opens at **61-68k tokens of context before any instruction read**
(first-call `input+cache_read+cache_write`, median 62-67k by role): the harness system prompt, the
tool/MCP schemas and the auto-loaded `CLAUDE.md` chain. That baseline is not part of the shares above.

### 1.3 What the loaders say versus what dispatches do (measured)

Counted over **all 563** role transcripts on disk (Sept 2026), by `Read` calls whose path ends in
`.claude/<file>`:

| Role | Transcripts | Read `field-notes.md` | Read `.claude/workflow.md` |
|---|---|---|---|
| Reviewer | 254 | 250 (98%) | 17 (7%) |
| Coder | 237 | 150 (63%) | 6 (3%) |
| Tech-Writer | 52 | 40 (77%) | 6 (12%) |
| DevOps | 17 | 17 (100%) | 1 (6%) |

(Ranged `sed -n` reads of `core/workflow.md` through Bash also occur, but those are the Coder/Reviewer
working on the file as its subject, not loader reads.) So the cost in §1.2 is **not** the ~220 KB the
Issue describes: in practice `field-notes.md` (~27.8k tokens) plus the role's `SKILL.md` and
`project_patterns.md` is read, and `workflow.md` — the largest file — almost never is. The text that
a compliant dispatch would read is larger than what is paid today:

| Component | Tokens | Basis |
|---|---|---|
| `workflow.md`, whole (136,525 B) | ~50,978 | **estimate**: 136,525 B × 0.3734 tok/B, the ratio measured on the 706-line slice (22,107 tok / 59,207 B) |
| `field-notes.md`, whole (69,537 B) | ~27,850 | **measured** (median 27,852 over 16 single whole-file reads; 11 of them within 26.1-28.5k, the other five 30.2-37.8k where the result shared its call with other tool results, so the split is noisier) |
| manifesto (15,808 B), already in `CLAUDE.md` auto-load | ~6,330 | **estimate**, 0.4 tok/B |
| `AGENTS.md` | 5,610 | **measured** (DevOps read, 13,410 chars) — **a duplicate**: its content is already in the auto-loaded context |
| `workflow_overrides.md` | 8,658 | **measured** (DevOps read, 20,696 chars) |
| `project_params.md` | 19,740 | **measured** (DevOps read, 47,188 chars) |
| `SKILL.md` + `project_patterns.md` | ~10-13k | **measured** per role (4.3-5.5k + 6.7-8.7k) |

Issue #667's "50-60k tokens for ~220 KB" is therefore an **under**-estimate: `workflow.md` +
`field-notes.md` + manifesto is ~85k tokens (estimate for the two non-measured parts), ~79k for the two
files the tags would cover.

Two further measured facts the Issue did not have: `Read` itself caps one call (§4), and the three
project-owned files the tags cannot reach (`AGENTS.md`, `workflow_overrides.md`, `project_params.md`)
cost **34.0k tokens** on the one dispatch that read all three.

---

## 2. Draft role map

Roles: **A** Architect, **C** Coder, **R** Reviewer, **Q** QA, **T** Tech-Writer, **D** DevOps,
**N** Runner. Preamble/seam = the lines before `## 1`.

**Criterion.** A role needs a section when its `SKILL.md` or `agents/<role>.md` cites it, or when it is
the *actor* of a rule in it (an instruction addressed to it, not merely a guard that fires on it). When
unsure the role is tagged in. Evidence: citations in each `SKILL.md` — Coder §3/§4/§6/§7/§11; Reviewer
§3/§6/§7/§10; QA §3/§5/§6; Tech-Writer §3/§12; DevOps §3/§5/§6/§12; Runner §3; Architect §2-§4, §6,
§7, §10-§12 — plus every loader's citations of `field-notes.md` §6 and §7.

### 2.1 `core/workflow.md` (136,525 B, 1,557 lines)

| Section | Lines | Bytes | Roles (S1) | Note |
|---|---|---|---|---|
| preamble + three-file seam | 1-36 | 1,807 | A C R Q T D N | |
| §1 Purpose & Scope | 37-45 | 508 | A C R Q T D N | |
| §2 Taxonomy | 46-115 | 5,368 | A C R Q T D | Runner has no tracker act beyond §3 |
| §3 Status & Handoff | 116-221 | 7,895 | A C R Q T D N | cited by every `SKILL.md` |
| §4 Branch per Task | 222-283 | 5,752 | A C R Q T D | |
| §5 Commit & Proof of Work | 284-344 | 5,770 | A C R Q T D | |
| §6 MRs & Merge Gate | 345-491 | 13,417 | A C R Q T D | |
| §7 Creating Work Items | 492-665 | 15,228 | A C R Q T D | only the loose-end and bug-oracle blocks bind a non-Architect (S2) |
| §8 Durable Documentation | 666-703 | 3,263 | A C R T | Q, D, N write no durable docs |
| §9 Agent Identities | 704-743 | 2,875 | A C R Q T D N | every loader's step 3 |
| §10 Hooks & Session Hygiene | 744-904 | 14,526 | A R | **most debatable call**: C Q T D N are only *subject* to the guards; a denial names its own rule. Reviewer cites the "boundary vs detector" block |
| §11 Orchestrated Dispatch | 905-1368 | 42,323 | A C R Q T D N | Architect's own mechanic, **but** it holds two rules addressed to every execution role (below) |
| §12 Release Checklist | 1369-1557 | 17,794 | A T D | |

§11 is the clearest *missed-rule* hazard in the whole map: the bullet "A dispatched execution role never
ends its own turn with a background process it started still running" (lines 958-968) exists **only**
there — `grep -c background` is 0 in `coder.md`, `coder/SKILL.md` and `reviewer/SKILL.md`. The Escalation
bullet (990-1000) is partly duplicated in each loader's step 7. A `##`-level tag therefore has to keep
all 42 KB of §11 for every execution role.

### 2.2 `core/field-notes.md` (69,537 B, 757 lines; §4, §5 intentionally absent)

| Section | Lines | Bytes | Roles (S1) | Note |
|---|---|---|---|---|
| preamble | 1-31 | 2,559 | A C R Q T D N | states the read gate |
| §1 GitLab work items | 32-47 | 1,165 | A C R Q T D N | |
| §2 Non-ASCII / multiline | 48-59 | 748 | A C R Q T D N | |
| §3 Windows/PowerShell traps | 60-76 | 1,240 | A C R Q T D N | |
| §6 `glab`/token/identity | 77-102 | 2,054 | A C R Q T D N | cited by every loader |
| §7 Git identity & workdir isolation | 103-522 | 41,036 | A C R Q T D N | cited 6× by every loader; 7,301 B of it (lines 354-428: worktree cleanup, `locked`, `MM` status, no manual `worktree add`) is the Architect's own step (S2) |
| §8 Commit-message mechanics | 523-535 | 903 | A C Q T D | R and N do not commit |
| §9 CI-wait & notification | 536-631 | 8,877 | A C R Q T D | Runner waits on no pipeline |
| §10 Git-Bash `find /` | 632-663 | 2,698 | A C R Q T D N | the read gate's own "long-running shell command" trigger |
| §11 MCP server approval | 664-715 | 4,789 | A C R Q T D N | the dispatched role meets a missing tool |
| §12 MCP module loading | 716-741 | 2,208 | A C D | restart rule matters to whoever edits MCP tooling |
| §13 Ad-hoc verification | 742-757 | 1,261 | A C R Q T D N | |

### 2.3 Two granularities, because the result depends on it

* **S1 — `##` granularity**, exactly the tags the Issue proposes (the tables above).
* **S2 — S1 plus role-tagged blocks inside the four oversized sections** (these need `###` headings
  or equivalent markers added in a later Task — a text change, not made here), for execution roles
  C R Q T D N only (the Architect keeps everything):
  * `workflow.md` §7: keep only lines 584-664 (loose ends, who creates one, the bug oracle) for C R Q;
    584-644 for T D; nothing for N.
  * `workflow.md` §10: keep lines 744-750 (one session = one role, session hygiene); Reviewer also
    858-904.
  * `workflow.md` §11: keep lines 905-908, 958-968, 990-1000 (heading, background-process rule,
    escalation).
  * `field-notes.md` §7: drop lines 354-428.

  The block boundaries are read off the real bullet starts in the current text; they are a draft.

---

## 3. Projected saving per role

Today = `workflow.md` + `field-notes.md` in full = **206,062 B (201.2 KiB), ~78,828 tokens** (estimate:
the two per-file ratios in §1.3). Tokens for a block = its bytes × that file's ratio (**estimate**);
bytes are exact counts of the tagged line ranges.

| Role | S1 read | S1 tokens | S1 saving | S2 read | S2 tokens | S2 saving |
|---|---|---|---|---|---|---|
| Architect | 201.2 KiB | 78.8k | 0 | 201.2 KiB | 78.8k | 0 |
| Coder | 169.7 KiB | 66.8k | 31.5 KiB, 12.1k tok (15%) | 115.5 KiB | 45.9k | 85.7 KiB, 33.0k tok (42%) |
| Reviewer | 180.8 KiB | 70.9k | 20.4 KiB, 7.9k tok (10%) | 116.9 KiB | 46.3k | 84.3 KiB, 32.5k tok (41%) |
| QA | 164.3 KiB | 64.7k | 36.9 KiB, 14.2k tok (18%) | 110.2 KiB | 43.7k | 91.0 KiB, 35.1k tok (44%) |
| Tech-Writer | 184.9 KiB | 72.5k | 16.3 KiB, 6.3k tok (8%) | 128.9 KiB | 50.9k | 72.3 KiB, 27.9k tok (35%) |
| DevOps | 183.9 KiB | 72.2k | 17.3 KiB, 6.6k tok (8%) | 127.9 KiB | 50.6k | 73.3 KiB, 28.2k tok (36%) |
| Runner | 110.3 KiB | 43.7k | 90.9 KiB, 35.1k tok (45%) | 64.2 KiB | 25.9k | 137.0 KiB, 52.9k tok (67%) |

Sensitivity: tagging §10 *in* for the five execution roles that S1 leaves it out of adds back 14,526 B
(~5.4k tokens, estimate) per role in S1, and 13,965 B (~5.2k) in S2 (which already keeps lines 744-750).
§3.2 re-runs the cost projection with that tie-break applied.

### 3.1 Saving as a share of a dispatch (estimate on measured inputs)

The saving is only real against a read that actually happens, so it is shown against a
**contract-compliant** dispatch: the §1.3 nominal set (`SKILL.md` + `project_patterns.md` measured per
dispatch, `workflow.md` and `field-notes.md` whole, plus `AGENTS.md`, `workflow_overrides.md`,
`project_params.md` at the §1.3 measured sizes), read at the dispatch's third call, cost model of §1.1.
Median over each role's sampled dispatches; "saving" is the weighted cost removed, as a share of the
compliant dispatch's total weighted cost.

| Role | n | Median calls | Compliant read | S1 saving | S2 saving |
|---|---|---|---|---|---|
| Coder | 11 | 30 | ~125k tok | **4.4%** | **12.0%** |
| Reviewer | 10 | 15 | ~122k tok | **3.7%** | **15.2%** |
| Tech-Writer | 2 | 31 | ~119k tok | 2.8% | 12.4% |
| DevOps | 1 | 34 | ~119k tok | 2.8% | 11.9% |

Runner: not computable — one transcript, no sample. Its token saving in §3 is the largest but it is the
least-dispatched role (1 of 563 transcripts).

**Against what dispatches do today** the picture inverts: a Coder that reads the S2 set instead of what
it reads now would cost **more** (+35% of the dispatch, Reviewer +46%), because today's practice skips
`workflow.md` (§1.3). Tags do not cut today's bill; they make a *compliant* read about 12-15% cheaper (10-13% with §10 tagged in, §3.2)
than the compliant read costs today.

### 3.2 Re-run with the Task's tie-break applied (§10 tagged in)

The Task says to tag a role in when unsure, and §2.1 calls the §10 exclusion for C Q T D N the most
debatable call. No Coder, QA, Tech-Writer, DevOps or Runner `SKILL.md`/loader cites §10 (only the
Reviewer's does), so the exclusion is defensible by the §2 criterion — but the criterion and the
tie-break disagree, and the tie-break is the Task's. Same cost model and sample as §3.1, §10 kept whole
for every role:

| Role | S1 read | S2 read | S2 saving vs today (read) | S1 cost saving | S2 cost saving |
|---|---|---|---|---|---|
| Coder | 183.9 KiB / 72.2k tok | 129.7 KiB / 51.3k tok | 71.5 KiB, 27.6k tok (35%) | 2.4% | **10.0%** (10.03%) |
| Reviewer | 180.8 KiB / 70.9k tok | 126.7 KiB / 50.0k tok | 74.5 KiB, 28.8k tok (37%) | 3.7% | **13.4%** |
| Tech-Writer (n=2) | 199.1 KiB | 143.1 KiB | | 0.4% | 10.0% |
| DevOps (n=1) | 198.0 KiB | 142.1 KiB | | 0.5% | 9.6% |

Maximal-doubt variant (additionally §8, `field-notes` §8/§9/§12 in for every role, Runner given §2, §4-§7):
Coder 10.0% (unchanged — it already carried all of those), Reviewer 12.8%. Against today's actual
practice the S2 read costs +38.7% of a Coder dispatch and +49.6% of a Reviewer's with §10 in (+35.0%
and +46.4% in §3.1's variant). The Coder's 10.03% is a 0.03-point margin over the threshold on 11
dispatches and assumed price weights: inside the measurement noise, so it is **not** a demonstrated
pass.

---

## 4. Feasibility of the mandatory-read property

* **A role can read exactly its sections with ranged `Read` calls — verified in this session.**
  `Read` with `offset`/`limit` returned exactly the requested lines (`offset 958, limit 3` returned
  lines 958-960). Ranged reads are already in use: of the transcripts that read `workflow.md`, 8 of 17
  Reviewers and 6 of 6 Tech-Writers used `offset`/`limit` (measured).
* **Reading a whole file is already multi-call today, and silently so.** One `Read core/workflow.md`
  with no range returned lines 1-706 of 1,558 and ended with a truncation footer ("46,869 tokens, cap
  25000 … Call Read with offset=707 limit=706"). A role must therefore already issue at least three
  calls, and a role that stops after the first has read 45% of the file with no error. Ranged reads
  per tag are therefore not a weaker mandate than the whole-file read; they are the same act with
  honest boundaries. (The harness's own token figure, 46,869, is ~2.1× the measured context growth,
  22,107; the cap is on its own count, so ranges should be sized by lines, ≤ ~600, not by estimated
  tokens.)
* **Finding the ranges reliably.** `workflow.md` and `field-notes.md` contain no fenced code block, so
  `grep -n '^## '` is an exact section index (13 and 11 headings respectively; checked). A section runs
  from its heading to the line before the next heading. Line numbers shift with every edit, so a loader
  must never carry numbers; it needs a **small script** that takes a role, reads the tag lines and
  prints the exact `offset`/`limit` pairs — one command, then those `Read` calls. The tag itself can be
  one line under each heading (e.g. `<!-- roles: C R Q -->`), and the CI guard is "every `## `
  heading is followed by a roles line naming only known roles". S2's blocks need the same marker at a
  finer level (`###` or an inline comment before the block).
* **Loader stays one unambiguous step:** "run `<script> <role>` and `Read` every range it prints" — a
  single instruction that replaces the two whole-file read steps.
* **Optional verification hook is feasible:** the transcript records each `Read`'s `file_path`,
  `offset` and `limit` (the same fields used for the counts above), so a coverage check against the
  printed ranges is computable. Not built or tested here.
* **Not covered by this check:** a role that reads the right ranges and ignores them; and one
  consequence of tags — the manifesto stays whole by design (it is also auto-loaded, §1.3).

---

## 5. Recommendation

**Threshold (stated so it can be overruled; a judgement, not a measured constant).** Go only if
the projected weighted-cost saving against a contract-compliant dispatch is **at least 10% for both
Coder and Reviewer** (87% of all role transcripts: 491 of 563) at the granularity that is actually built,
**and** the map review finds no rule that becomes unreachable for a role that needs it.

* **S1 (`##` tags only): no-go.** Coder 4.4%, Reviewer 3.7%, below the threshold. The cause is
  structural: §11 (42 KB) and §7 (15 KB) each hold one or two blocks addressed to execution roles, so
  `##` granularity must keep them whole. It would also add a CI guard, a loader change and a script for
  an 8-15% *token* saving per role (Coder 15% and Reviewer 10% with §10 out; Coder 8% and Reviewer 10%
  with §10 in) that is a 2-4% *cost* saving.
* **S2 (sub-block tags in `workflow.md` §7, §10, §11 and `field-notes.md` §7): borderline, not a
  clean go.** With the §10 trim (the §2 criterion) Coder 12.0%, Reviewer 15.2%; with §10 tagged in
  (the Task's tie-break, §3.2) **Coder 10.03%, Reviewer 13.4%**. The Reviewer clears the threshold
  either way; the Coder lands on it, by 0.03 points, on 11 dispatches — a pass only in the letter. No
  sentence in §10 is cited by any Coder text, so the 12.0% figure is defensible; but the tie-break was
  not mine to waive, so the honest reading is: **S2 passes for the Reviewer and is level with the
  threshold for the Coder.** The map review found no unreachable rule *provided* §11's
  background-process and escalation blocks are kept for every execution role. **Recommendation: go on
  S2 only if the Architect accepts a threshold met to within noise; otherwise take the two cheaper
  items below first and re-decide with the compliance finding in view.**
* **Cheaper and independent of the decision above — measured, no tagging needed:**
  1. `AGENTS.md` is read by the loader and is already in the auto-loaded context: ~5.6k tokens
     (measured) per dispatch that obeys the loader, for nothing.
  2. `project_params.md` (47 KB, ~19.7k tokens) and `workflow_overrides.md` (~8.7k) are project-owned,
     untagged, and larger together than any block S2 removes from `workflow.md`. They are outside what
     Issue #667 proposes to tag.
* **A finding that changes the Issue's framing:** the dominant defect today is not volume but
  **non-compliance** — `workflow.md` is read in 3-12% of dispatches (§1.3), and the one rule found that
  lives in a single place and is addressed to execution roles (§11, background processes) is therefore
  being skipped by construction. Making a compliant read cost ~51k tokens (§10 in; ~46k with the trim) instead of ~79k is what makes
  enforcing it affordable; that, not the 10-15% cost saving on its own, is the case for S2.

**Proposed next steps if the Architect accepts S2:** (a) tag/split Task for `workflow.md` and
`field-notes.md`, (b) the range script plus loader step, (c) the CI guard. The optional hook stays a
separate decision.

---

## 6. Result of the instruction review: start context before and after (Task #722)

The review (Issue #712) replaced "read these files" loaders with cores the harness delivers itself: the
universal core through `CLAUDE.md`, one assembled core per execution role (`core/agents/<role>.md`), the
Architect's through the `SessionStart` hook. This section measures what that did to the context a role
starts with and the instruction text it reads before work. Nothing under `core/`, `stack/` or `tooling/`
was changed to produce it; the measurement is the committed script `scripts/measure-start-context.cjs`
(oracle: `tests/measure-start-context.test.sh`). Every number is **measured** (source named) or marked
**estimate**.

### 6.1 Method

* **Before, real dispatches (measured).** The method of §1.1 over the sub-session transcripts of the
  `v2.10.0` loader generation: window 2026-09-27 to 2026-10-02 (exclusive), roles coder / reviewer /
  tech-writer / devops, dispatches that read at least one instruction file. Source:
  `~/.claude/projects/C--dev-agent-core/*/subagents/agent-*.jsonl` with its `.meta.json` (the role is its
  `agentType`), read-only; no transcript text is copied anywhere, only aggregates. Command:
  `node scripts/measure-start-context.cjs before --projects-dir <dir> --since 2026-09-27T00:00:00Z --until 2026-10-02T00:00:00Z`.
* **Before, compliant start, and after (measured).** `node scripts/measure-start-context.cjs run --out <dir outside the repository>`:
  per role, two fresh headless `claude -p` sessions (Claude Code 2.1.287, model `claude-sonnet-5-5`,
  launched through the behavioural runner's own `fixture`/`session` code, `--agent <role>`; the Architect as
  a plain top-level session), each in a scratch repository. The **before** tree is this repository's
  vendored `.claude/` as it stands (`v2.10.0`: what consumers run today); the **after** tree is that tree
  with `core/**` laid over it (what a re-vendor of the source tree at master `4bd4f855` would install), plus
  the source `tooling/hooks/architect-default.txt` for the Architect. Both trees get the same stub tracker
  server serving every tool module of the source tree (`tooling/mcp-gitlab/tools/`) with its real schema, the same prompt (do only your role text's
  start-up steps, then stop), the same model, so only the instruction text differs. One run per cell;
  2 x 7 sessions, **$4.84** in total (reported by the sessions' own `result` events).
* **First-call context** = `input + cache_read + cache_write` of the first API call. **Instruction tokens** =
  the context growth across each Read of an instruction file (§1.1). The *compliant start* column is the
  vendored loader followed to the letter by a headless session (it reads `SKILL.md`, `project_patterns.md`,
  `AGENTS.md`, `workflow.md`, the overrides, `project_params.md`, `field-notes.md`), which real dispatches
  mostly do not do (§1.3) — hence both "before" columns.
* **Weighted figures (estimate).** Weights input 1, cache_write 1.25, cache_read 0.1, output 5 (assumed, as in
  §1.1). A token is priced as one cache write on its call plus a cache read on each later call of an
  N-call dispatch, N = the baseline median calls of that role; the first-call part from call 1, reads from
  call 3; denominator = the real dispatches' median weighted cost.

### 6.2 Before: real dispatches (measured)

| Role | n | Median calls | First-call context, median (range) | Instruction tokens read, median (range) | Weighted share of the instruction reads, median (range) |
|---|---|---|---|---|---|
| Coder | 52 | 59 | 64 406 (63 011-67 649) | 13 113 (5 287-72 071) | 6.7% (1.3%-39.1%) |
| Reviewer | 51 | 26 | 63 226 (61 967-65 687) | 9 421 (6 472-47 781) | 9.9% (5.3%-40.8%) |
| Tech-Writer | 2 | 18 | 67 426 (67 117-67 734) | 58 711 (42 975-74 446) | 34.5% (30.6%-38.4%) |
| DevOps | 1 | 34 | 67 090 | 96 087 | 46.0% |

Tech-Writer (2) and DevOps (1) are examples, not medians. QA and Runner have no usable real sample (QA is not
dispatched in this repository; Runner has one transcript), so they appear below with the headless
columns only. Coder instruction reads, by file (dispatches that read it, median tokens): `SKILL.md` 52 of 52
(5 623), `project_patterns.md` 35 of 52 (7 092), `field-notes.md` 19 of 52 (27 322), `workflow_overrides.md` 4
(7 292), `project_params.md` 13 (1 131, ranged reads). Reviewer: `SKILL.md` 51 of 51 (5 997),
`project_patterns.md` 49 (3 150), `field-notes.md` 21 (27 880).

**Against §1.2.** Run over the document's own window (to 2026-10-01T05:29Z) the script gives, per role,
instruction tokens within 1% of §1.2's medians (Coder 38 974 against 38 848, Reviewer 35 626 against 35 431;
Tech-Writer range 42 975-74 446 and DevOps 96 087 equal), first-call 63-67k as in §1.2, Coder weighted share
14.0% (equal) and Reviewer 23.2% (against 25.0%). The differences: the Coder median calls are 58 against 30,
because dispatches that were still running when §1.2 was written have grown since (Coder #675 was 23 calls,
now 77, its weighted share 27.0% then, 16.8% now), and the window cannot be matched to the dozen
transcripts exactly (Coder #657 weighted share 19.2% against 22.4%). The headline above uses the whole
`v2.10.0` window instead (106 dispatches against §1.2's 24) and so differs from §1.2's medians
for a different reason: **most later dispatches read only `SKILL.md` and `project_patterns.md`** (the
median Reviewer reads 9 421 tokens, not 35 431), i.e. the compliance gap of §1.3 is the normal case.

### 6.3 After: what each role starts with and still reads (measured)

One headless session per role from the after tree. Every instruction file it read is listed; the cores
carry no read instruction apart from the project's own `project_patterns.md`.

| Role | First-call context | Reads (tokens) | Compared with the compliant start's first call |
|---|---|---|---|
| Coder | 60 643 | `project_patterns.md` (7 984) | -4 485 |
| Reviewer | 60 311 | `project_patterns.md` (3 077) | -3 792 |
| QA | 60 653 | `project_patterns.md` (760) | -4 331 |
| Tech-Writer | 60 508 | `project_patterns.md` (2 218) | -4 734 |
| DevOps | 60 385 | `project_patterns.md` (4 102) | -4 787 |
| Runner | 58 819 | `project_patterns.md` (1 420) | -5 582 |
| Architect | 36 418 | persisted `SessionStart` text (7 522), `project_patterns.md` (1 928) | -3 169 |

No role read a project overrides file or `project_params.md`: the cores do not tell it to, so the expected
"patterns and overrides" is, as measured, patterns only. The role cores arrive in the first call (the first-call
context is 3.8-5.6k *smaller* than the vendored loader's for the six execution roles; which part of the
text produced that was not isolated here; the Architect's 3.2k is explained in §6.5).

### 6.4 The table: before and after per role

Token columns are first-call context plus instruction tokens read ("start footprint"). *Compliant start* and
*after* are measured on the same launcher, so their difference is a measured difference; *after - real* is an
**estimate**: the headless first-call shift (after - compliant) applied to the real first-call median, plus
the change in reads (after reads - real median reads).

| Role | n | Before: real dispatches, median | Before: compliant start | After | After - compliant (measured) | After - real (estimate) |
|---|---|---|---|---|---|---|
| Coder | 52 | 77 519 (64 406 + 13 113) | 165 788 (65 128 + 100 660) | 68 627 (60 643 + 7 984) | -97 161 (-58.6%) | -9 613 (-12.4%) |
| Reviewer | 51 | 72 647 (63 226 + 9 421) | 155 675 (64 103 + 91 572) | 63 388 (60 311 + 3 077) | -92 287 (-59.3%) | -10 136 (-14.0%) |
| QA | - | n/a | 158 952 (64 984 + 93 968) | 61 413 (60 653 + 760) | -97 539 (-61.4%) | n/a |
| Tech-Writer | 2 | 126 136 (67 426 + 58 711) | 159 181 (65 242 + 93 939) | 62 726 (60 508 + 2 218) | -96 455 (-60.6%) | -61 226 (-48.5%) |
| DevOps | 1 | 163 177 (67 090 + 96 087) | 146 983 (65 172 + 81 811) | 64 487 (60 385 + 4 102) | -82 496 (-56.1%) | -96 772 (-59.3%) |
| Runner | - | n/a | 143 129 (64 401 + 78 728) | 60 239 (58 819 + 1 420) | -82 890 (-57.9%) | n/a |
| Architect | - | n/a | 79 418 (39 587 + 39 831) | 45 868 (36 418 + 9 450) | -33 550 (-42.2%) | n/a |

The Architect's compliant start is the vendored 519-byte `SessionStart` text plus the `SKILL.md` read it
asks for (9 610, measured in the session), the Architect's `project_patterns.md` (2 343, measured in the same
session) and the `field-notes.md` read the core replaces (27 878: **the median of the 43 real baseline
reads, not measured in this session**, which did not read it on its own): 9 610 + 2 343 + 27 878 = 39 831
reads, plus the 39 587 first call, 79 418 in all; against 45 868 after, the difference is -33 550 (-42.2%).

Converted to the weighted share with the baseline's median calls per dispatch (**estimate** throughout
except the "before" share, which is the measured baseline median):

| Role | Median calls | Instruction reads, weighted share: before -> after | Start footprint, weighted saving |
|---|---|---|---|
| Coder | 59 | 6.7% -> 4.2% | 4.9% |
| Reviewer | 26 | 9.9% -> 2.4% | 7.6% |
| Tech-Writer (n=2) | 18 | 34.5% -> 1.8% | 33.7% |
| DevOps (n=1) | 34 | 46.0% -> 3.5% | 45.4% |

### 6.5 Findings

1. **No role's start context grew.** Every role's first-call context is smaller than today's (3.8-5.6k
   for the six execution roles; the Architect's 3.2k only because of finding 3), and every role's reads
   are smaller than the compliant start's. Against what real dispatches read today the Coder and the
   Reviewer start about 12-14% lighter (estimate); the large percentages against the compliant start
   (-56% to -61%) describe a read that real dispatches mostly skip.
2. **Most of the saving is the end of the compliance gap.** Coder and Reviewer are 87% of dispatches (§5)
   and a real dispatch already skipped `workflow.md` and mostly `field-notes.md`; the weighted saving of
   the whole start footprint for them is 4.9% and 7.6% (estimate). The 50-60% figures for Tech-Writer and
   DevOps rest on n=2 and n=1.
3. **The Architect's core does not arrive in the first call** (superseded by Task #728: the core is now an
   output style in the system prompt and arrives whole). `tooling/hooks/architect-default.txt` is 19 433
   bytes; in the after session the harness did not put it in the context but saved the hook output to a file
   under the session's `tool-results/` directory, and the session's first action was to `Read` that file
   (7 522 tokens measured, counted above as the delivery of the core). The first-call context of 36 418
   therefore carries a preview of the text, not the text. The core reaches a session only by a read the model
   chooses to make, which is the property the review set out to remove. Not changed here; a size-capped
   payload (or splitting the Architect core) is a decision for the Architect. The six execution roles showed
   no such read (their sessions read only `project_patterns.md`), so their cores were in the first call.
4. **Small samples.** Tech-Writer n=2, DevOps n=1, one headless run per cell with no repeat (a read's
   cost depends on what the model chooses to read), QA and Runner without a real baseline.

### 6.6 Limits

* A headless session has no project hooks and no user auto-memory; its first call is therefore not
  byte-comparable with a real dispatch's (the headless compliant start is within 1.1% of the real
  first-call median for the Coder: 65 128 against 64 406). The compliant-start control exists to cancel that
  offset; the *after - real* column applies it as a shift.
* The headless prompt asks for the start-up steps only: reads that happen later, during the work, are not
  measured; `project_patterns.md` is read at start in the after sessions, as the cores say.
* Cost weights are assumed relative prices; no compaction inside a dispatch is assumed (not checked); a
  tool result that arrives with hook-injected text is over-attributed by that text (§1.1).
* The tool payload (89 stub tools, source tree) is a constant of both trees and cancels; it is not part of
  the difference. Tool-text size is budgeted separately (`scripts/core-budgets.json`).
* Re-measuring real dispatches after the tag is re-vendored is not part of this Task: live sessions here
  run the vendored copy. After the release it is one command, `before` with `--since <release date>`, and
  `report --before <before.json> --runs <run.json>` rebuilds the two tables above.

---

## Method notes (reproducing the numbers)

§1 to §5 were measured with scratch scripts (outside the repository); §6 and its method are the committed
`scripts/measure-start-context.cjs`, which reproduces §1.1's method (§6.2 compares the two). To redo §1 to §5: walk
`~/.claude/projects/C--dev-agent-core/*/subagents/agent-*.jsonl`; group lines by `message.id` (an API
call is repeated across lines), take its `usage`; attribute `tool_result` lengths to the next call as
in §1.1; classify `Read` paths ending in `.claude/<file>`; section line ranges and byte counts come from
`grep -n '^## '` and the byte length of each line range on `core/workflow.md` and `core/field-notes.md`
at master `2a9957c9`. Limits: 24 dispatches in the token sample (3 roles with n ≤ 2), tokens per read
are context deltas (parallel results apportioned by length), the cost weights are assumed relative
prices, the whole-`workflow.md` token figure is extrapolated from a 706-line slice, and the sample
predates the `workflow.md` growth of #660/#664 by a few KB (immaterial: the file is rarely read).
