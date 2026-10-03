#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * backfill-dispatch-tokens — the batch counterpart of mine-dispatch-tokens.cjs
 * (#246): walks EVERY session transcript in one or more Claude Code project
 * transcript directories (~100 sessions on this repository's own machine at
 * the time of writing, #247), builds the agentId -> (role, task, kind)
 * attribution map across ALL of them, and for every Task carrying a
 * FINALIZED `kekrop-task-report/1` comment (schema present, `"draft":
 * false`) maps mined usage onto that report's own existing `dispatches[]`
 * entries.
 *
 * SEQ/WINDOW MAPPING (#469 — replaces the old (role, kind, order) cursor as
 * the rule that decides what gets WRITTEN; see "(role, kind, order) is now
 * DIAGNOSTIC-ONLY" below for what it is still used for). For every
 * NON-protected `dispatches[]` entry whose OWN `started`/`ended` form a
 * USABLE window (see "Usable window" below), this tool asks
 * mine-dispatch-tokens.cjs's own `--windows-file` mode (its header states
 * the BOUNDARY RULE) to bucket every attributed agentId's per-message usage
 * for that entry's Task+role directly into that entry's own `seq` — never a
 * position cursor within a (role, kind) group, never chronological pairing
 * across sessions. This is what actually closes #467's known limitation: a
 * resumed agentId spanning several rounds is sliced by ITS OWN per-message
 * timestamps against each round's own recorded window, so a fresh agentId
 * per round and a single resumed agentId spanning several rounds both
 * resolve to exactly the same per-entry values, with no notion of
 * "resumption" needed anywhere in this tool.
 *
 * Reuse, not reimplementation. Mining a single session's transcripts is NOT
 * re-implemented here: this tool shells out to mine-dispatch-tokens.cjs
 * itself (`node <sibling path> --session <path> --all --windows-file
 * <path>`, no shell involved — spawnSync with an argv array) and consumes
 * its JSON stdout. This also means the two tools share bug-for-bug mining
 * behaviour (dedup by message.id, skip-never-spread on an unattributable
 * agent, the windowed BOUNDARY RULE) by construction rather than by two
 * copies staying in sync by hand.
 *
 * Usable window (the predicate itself, `isUsableWindow()`, now lives in
 * `tools/lib/window-usability.cjs` — agent-core Task #545 rework round 1,
 * extracted once `apply-measured-token-splits.cjs` was found writing
 * plausible-but-unearned values for exactly the zero-length windows this
 * rule exists to exclude; see that module's own header for the full
 * account). An entry's own `started`/`ended` are usable when BOTH are
 * present (non-null, non-missing) AND the entry is not a zero-length
 * `autoClosed` window (`ended === started` together with `autoClosed ===
 * true` — report_finalize's own sweep for a dispatch left open at
 * finalize time, an honest zero-length window, never real usage). An entry
 * whose window is UNUSABLE is never handled by the old cursor/summing rule
 * either — it stays null, same as an entry with a usable window that
 * genuinely matched nothing, and this run's own SUMMARY line reports how
 * many entries were skipped for this reason, as its own
 * `entries_unusable_window` count, never folded into `entries_left_null`
 * silently (AGENTS.md Part 1 §3 — an honest gap, with its own cause named,
 * over a plausible-looking number). This count is for NON-protected entries
 * only — a PROTECTED entry with no usable boundary is a different fact
 * (its value is never nulled) and has its own, separate
 * `entries_protected_unusable_window` count — see "PROTECTED BUT NO
 * BOUNDARY" (#475) below.
 *
 * UNUSABLE STAYS A BOUNDARY, NEVER ABSORBED (#469 round 3, replacing round
 * 2's own SILENT-ABSORPTION defect — reviewer-reproduced on !510 against
 * task#900's own fixture: a message genuinely produced during an excluded
 * round used to be swept into the nearest earlier USABLE window, inflating
 * that window's own count with another round's work while the excluded
 * entry itself stayed an honest `null` — the exact plausible-but-wrong-
 * number defect #469 exists to remove, reproduced in miniature by round 2's
 * own change). buildWindowsFile() below no longer simply OMITS an unusable
 * entry from the windows-file the way round 2 did — omitting it made the
 * excluded round's own timeframe invisible to mine-dispatch-tokens.cjs's
 * partition walk, so a message that genuinely belonged to it got silently
 * reassigned to whichever USABLE window happened to be nearest. An unusable
 * entry is now INCLUDED, marked `excluded: true`, as long as it carries a
 * `started` timestamp — which a genuinely finalized report's entry always
 * does (report_append_dispatch server-stamps `started` at append time;
 * `ended` is the only field report_finalize's own sweep can still leave
 * absent, and even that only for an entry this same sweep marks
 * `autoClosed`). See mine-dispatch-tokens.cjs's own "EXCLUDED WINDOWS"
 * section for what this does to the partition walk on the other side: the
 * excluded entry itself still produces no value and stays null in THIS
 * Task's own report — only NEIGHBOURING windows are affected, and only by
 * having their own boundary correctly cut at the excluded window's edge
 * instead of swallowing it.
 *
 * A COMPLETE six-field split is PROTECTED, never touched — matched or not
 * (#466). A protected entry NEVER becomes a mapping candidate for the
 * seq/window mapping above — it is never a target, never overwritten,
 * whether or not something would have matched it — but since #473 it is no
 * longer OMITTED from the windows-file either: it participates exactly the
 * way an unusable-window entry does (see "UNUSABLE STAYS A BOUNDARY" just
 * above), included and marked `excluded: true`, PROVIDED it carries a
 * `started` timestamp at all (see "PROTECTED BUT NO BOUNDARY" immediately
 * below for the one case it does not). Before #473 this entry was invisible
 * to mine-dispatch-tokens.cjs's partition walk entirely, and every message
 * genuinely belonging to it got silently reassigned to whichever
 * non-excluded neighbour happened to be nearest — a WRONG number in a
 * different entry, the identical silent-absorption shape #469 round 3 had
 * already fixed for the unusable-window case, just not yet applied here.
 * "Complete" is mechanically decidable per entry: all six fields (`input`,
 * `output`, `cache_read`, `cache_write`, `cache_write_1h`, `tokens`) are
 * present and non-null. The predicate itself (`isCompleteSplit()`) is now
 * `tools/lib/token-split-completeness.cjs`'s own shared definition
 * (agent-core Task #549), the same extraction `tools/lib/window-
 * usability.cjs` (Task #545) already did for "usable window" once a SECOND
 * caller needed the identical check: `apply-measured-token-splits.cjs`
 * silently overwrote an already-complete entry for want of this exact test.
 * The POLICY built on top of it still deliberately diverges between the two
 * callers — THIS file never overwrites a PROTECTED entry, under any flag;
 * `apply-measured-token-splits.cjs` may, under its own explicit
 * `--allow-overwrite` flag and a computed conservation check (that script's
 * own header, Task #549) — see that file's header for why the two scripts'
 * PREDICATE must never drift apart while their POLICY legitimately does.
 *
 * PROTECTED BUT NO BOUNDARY (#475 — corrects a false premise #473 itself
 * introduced). #473's own text claimed a protected entry "always carries a
 * `started`, being a real finalized entry" — false, and the claim was the
 * Architect's own, stated in #473's Task description and implemented in
 * good faith; this is a specification defect, not an implementation one. A
 * report finalized before #349 (when `started`/`ended` began to be
 * server-stamped on `dispatches[]`) can carry a COMPLETE six-field split
 * with NO timestamps whatsoever — `started: null`, `ended: null` — and
 * #473's unconditional `excluded: true` push sent that shape straight into
 * the windows-file, which is exactly the malformed-window shape
 * mine-dispatch-tokens.cjs's own `loadWindows()` refuses outright (it
 * requires `started` to be a STRING, never `null` — see its own header,
 * "a window with no timestamp at all cannot act as a boundary and the
 * caller must omit it entirely rather than send one"), aborting the WHOLE
 * run on the first such entry found, anywhere in the batch. There is no
 * available fix that keeps the entry as a boundary: with no `started` there
 * is no edge to cut a partition at. So this entry is routed to the SAME
 * place an ordinary unusable-window entry is (see "UNUSABLE STAYS A
 * BOUNDARY" above) — OMITTED from the windows-file entirely, never sent
 * with a null `started` — but it is NOT the same case: an ordinary
 * unusable-window entry gets NULLED (no value was ever written, so nothing
 * is lost); this one is PROTECTED, so its own stored value is left
 * completely untouched, exactly as #466 already requires. What IS lost is
 * the boundary itself — a neighbouring window can now absorb messages that
 * genuinely belonged to this entry's own (unknown) timeframe, precisely the
 * risk #473 closed for every entry that DOES carry a `started`. That risk
 * cannot be eliminated (the data to place those messages does not exist),
 * so it is surfaced rather than swallowed: counted separately from ordinary
 * unusable-window entries, as its own `entries_protected_unusable_window`
 * SUMMARY count (kept apart from `entries_unusable_window` on purpose —
 * see that field's own header paragraph above for why "unusable" alone is
 * not the same fact once a nulled entry and an untouched-but-boundary-less
 * one are both called "unusable"), and named individually by Task/seq
 * address via a `NOTE:` line (computeForReport() below), so a reader can
 * tell exactly which neighbouring values in that same Task are not
 * trustworthy, rather than merely absent from the log. See
 * lacksBoundary() for the single predicate both buildWindowsFile() (decides
 * push-vs-omit) and computeForReport() (counts and reports the address)
 * share, so the two can never drift on what counts as "no boundary".
 *
 * IDEMPOTENCY (#473). Because a correctly-written entry becomes PROTECTED on
 * the very next run, omitting a protected entry from the windows-file made
 * `--write` non-convergent: a correct first run's own output turned every
 * filled entry protected, and a second `--write` pass then re-proposed the
 * SAME absorbed values for whichever neighbours had been left null, undoing
 * what the first run got right. Once a protected entry is a boundary rather
 * than a gap, a second run over an already-correct Task partitions
 * identically to the first and proposes nothing new — see
 * tests/backfill-dispatch-tokens.test.sh's own double-run fixture.
 *
 * (role, kind, order) is now DIAGNOSTIC-ONLY, kept for exactly one purpose:
 * surfacing a disagreement against an already-PROTECTED entry, unchanged
 * from #466. It is never consulted to decide what gets WRITTEN any more —
 * the seq/window mapping above is authoritative for every non-protected
 * entry. This tool still asks mine-dispatch-tokens.cjs for its plain,
 * whole-agentId `dispatches` aggregate (grouped by (role, kind), ordered by
 * `started` GLOBALLY across every session) purely so a protected entry's
 * stored value can still be compared against what a naive whole-agentId
 * mining run WOULD have produced at that cursor position, and the
 * disagreement (if any) is still printed as a NOTE — see #466's own
 * root-cause account, Task #294, six- and three-fold disagreements traced to
 * a resumed sub-agent whose subject never said "rework r<N>". That
 * diagnostic's own inherited limitation (one agentId is one dispatch) is
 * exactly why it is diagnostic-only now and never load-bearing for a write.
 *
 * Null-on-unattributed, for every NON-protected entry only — never the old
 * `tokens` value carried forward. Where a report entry is not already a
 * complete split, has a usable window, but no mined usage ever landed in
 * it, ALL SIX fields are set to `null` on that entry, REGARDLESS of what was
 * there before — including a legacy blended `tokens` estimate that predates
 * docs/task-report.md's redefinition (#245): a field that silently carries
 * two incommensurable meanings across entries is worse than an honest gap
 * (AGENTS.md Part 1 §3, zero hallucination; see docs/task-report.md's own
 * "dispatches[] token fields" section for the 23x/42x gap that redefinition
 * measured).
 *
 * DEFECT 2 (#469) — `changed:true` on a Task whose every entry was left
 * completely untouched, ROOT-CAUSED AND FIXED, not merely documented.
 * `detectIndent()` below auto-detects the fenced JSON's own indent width
 * from its SECOND line onward — but `renderReportComment` (this project's
 * OWN GitLab MCP server, `tooling/mcp-gitlab/tools/lib/report-schema.cjs`)
 * writes every REAL report's fence as `JSON.stringify(report)` with NO
 * indent argument at all: compact, single-line JSON, not the pretty-printed
 * multi-line shape this tool's OFFLINE test fixtures happen to use. Fed a
 * single-line fence, the old `detectIndent()` found no second line to
 * inspect at all and fell through to its documented "no indented line
 * found" fallback of 2 — so EVERY real report got re-serialized with
 * `JSON.stringify(obj, null, 2)`, a multi-line, 2-space body wholly
 * different byte-for-byte from the compact original, even when not one
 * `dispatches[]` field actually changed. Reproduced directly against a
 * synthetic single-line fence shaped like Task #294's own real report
 * (fully protected, zero fields touched): old `detectIndent()` returned 2,
 * `stripTrailingNewlines(newBody) !== stripTrailingNewlines(body)` came back
 * `true` — the exact false `changed:true` the dry run showed for 113 Tasks.
 * Fixed: `detectIndent()` now checks whether the fence's own JSON text
 * contains a newline at ALL first; a single-line fence returns indent `0`
 * (`JSON.stringify(obj, null, 0)` is byte-identical to `JSON.stringify(obj)`
 * — verified: `node -e` on a nested sample object produced identical output
 * both ways) — matching the real renderer exactly. The multi-line
 * indent-sniffing path (and its 2-space fallback for a multi-line fence with
 * no indented line, e.g. `{}`) is kept for a hand-crafted or historical
 * multi-line fixture, but no longer the path a real report ever takes.
 *
 * Byte-for-byte preservation. A Task's report note body is never rebuilt
 * from scratch: the fenced ```json block is located by regex, its content
 * is JSON.parse()'d, ONLY the six token fields of each `dispatches[]` entry
 * are ever assigned, and the mutated object is re-serialized with
 * JSON.stringify() using the SAME indent width the original fence already
 * used (auto-detected — see DEFECT 2 above for what that detection actually
 * finds on a real report). Every byte of the note OUTSIDE the fence (the
 * prose above it, and anything after the closing fence) is never touched:
 * the new body is built by slicing the original body around the fence
 * boundaries and splicing in only the new JSON text, never by re-emitting
 * the prose through any transform.
 *
 * REPEATABLE --transcripts-dir (#469 part E). A single GitLab project's own
 * local transcripts can legitimately be split across MORE THAN ONE Claude
 * Code project transcript directory — measured on this machine:
 * `~/.claude/projects/C--dev-Java-framework-kekrop-framework` (an OLD
 * checkout path, 39 sessions, whose own transcripts reference
 * `kekrop-lab/kekrop-framework/back/core.git` 219 times) and
 * `~/.claude/projects/C--dev-kekrop-framework-back` (the CURRENT checkout
 * path) both hold transcripts for the identical GitLab project, because the
 * local checkout path changed at some point and Claude Code keys its own
 * transcript directory off the checkout path, not off the project identity.
 * `--transcripts-dir` therefore accepts more than one directory, and every
 * directory's sessions are mined into ONE shared attribution set before any
 * mapping happens — running this tool once per directory instead would have
 * each run NULL the entries the OTHER run had just filled (every
 * non-protected, usable-window entry with no mined match in THAT directory
 * alone is nulled, unconditionally, per "Null-on-unattributed" above), each
 * run reporting success while silently erasing the other's work. The global
 * chronological ordering the (role, kind, order) diagnostic already
 * promised (sorted by each dispatch's own `started`, across every session
 * scanned) holds across directories the same way, for the identical reason.
 *
 * CROSS-PROJECT SAFETY — RECORDED SAFE, ANSWERING THE POINTED QUESTION
 * agent-core Task #601 (Issue #595) asks of this file specifically: does
 * taking `--transcripts-dir` as an explicit CLI argument actually make this
 * tool safe against the bare-Task-iid cross-project collision agent-core
 * Task #600 measured and fixed in `tools/lib/token-split-resolve.cjs` (a
 * Task iid is unique only WITHIN one GitLab project; #600 measured
 * agent-core's own Task #320 and kekrop-framework-back's own Task #320
 * coexisting on the SAME machine, at once), or does it only make the human
 * operator responsible for a rule this file never used to state?
 *
 * ANSWER: yes, genuinely — but because of what the OLD `token-split-
 * resolve.cjs` did that this file has never done, not because "a CLI
 * argument" is by itself a fix. Before #600, that module discovered its own
 * candidate directories AUTOMATICALLY and UNCONDITIONALLY — every
 * subdirectory `~/.claude/projects` happened to hold, on every LIVE
 * `report_finalize` call, with NO human ever choosing or reviewing which
 * directories were searched, and the mined result was persisted straight to
 * GitLab with no review step of any kind. This file has never worked that
 * way and cannot: `os.homedir()` appears nowhere in this file, there is no
 * default and no fallback, `--transcripts-dir` is REQUIRED, and this file is
 * classified `human-only` (see this file's own "Classified" line below) —
 * `tooling/hooks/script-allowlist-guard.cjs` denies it OUTRIGHT to every
 * Claude Code session, dispatched or interactive, Architect included; the
 * only entity that can ever choose which directories get scanned, or ever
 * run `--write`, is a human typing the command at a terminal. Combined with
 * DRY-RUN BY DEFAULT (a human reads the proposed diff before `--write` ever
 * runs), the coincidental-count-match shape #600 measured is, at minimum,
 * reviewable before it is ever persisted — a materially different,
 * human-mediated risk from an automatic server call nobody reviews at all.
 *
 * WHY THE FIX #600 APPLIED TO `token-split-resolve.cjs` (refuse a pool
 * spanning more than one project directory, even at the cost of an
 * occasional legitimate merge going unresolved) is DELIBERATELY NOT applied
 * here. `mergeWindowed()` above exists SPECIFICALLY to fold one project's
 * own transcripts together across MORE THAN ONE directory — the
 * checkout-path-change scenario this section's own opening paragraph
 * measures directly. An unconditional "refuse whenever candidates span more
 * than one directory" guard would silently break this tool's own central,
 * tested, documented purpose for the ordinary case it exists to handle, not
 * merely the adversarial one #600 was filed over.
 *
 * THE RESIDUAL RISK NAMED ABOVE, NOW CLOSED (agent-core Task #605, Issue
 * #595) — LIVE mode only, since OFFLINE mode (`--reports-file`) names no
 * `--project` at all and has nothing to verify a directory against. Before
 * any mining happens, `main()` reads `--project`'s own canonical `web_url`
 * live (`GET /projects/:id`) and verifies every `--transcripts-dir` against
 * it via `tools/lib/transcripts-dir-project-check.cjs` — cross-checking
 * each directory's own genuine GitLab MCP tool-result content (never a bare
 * textual mention of the project's own path, which proves nothing — see
 * that module's own header) against `--project`'s own identity, refusing
 * outright, naming the offending directory, when one traces back to a
 * DIFFERENT project instead. This is deliberately NOT the "refuse whenever
 * candidates span more than one directory" shape #600 applied to
 * `token-split-resolve.cjs` — see "WHY THE FIX #600 APPLIED ... IS
 * DELIBERATELY NOT applied here" above, which still holds: the legitimate
 * multi-directory merge (REPEATABLE --transcripts-dir, this section's own
 * opening paragraph) is untouched, since each directory is checked
 * independently against `--project`, never against each other.
 *
 * Two source/sink modes, chosen by which flags are given — never both:
 *
 *   LIVE mode (--host + --project): reads Task-type work items and their
 *   notes straight from a real GitLab project over the REST API
 *   (GITLAB_TOKEN required, read from the environment only — never a CLI
 *   argument), finds each Task's finalized kekrop-task-report/1 note, and
 *   (with --write) PUTs the recomputed body back to that SAME note via
 *   `PUT .../issues/:issue_iid/notes/:note_id`, then immediately re-fetches
 *   it and asserts the round-trip byte-for-byte (LF-normalized, trailing
 *   newlines stripped per GitLab's own storage behaviour —
 *   docs/gitlab-field-lessons.md's byte-safe-write invariants 2 and 4) before moving to the
 *   next Task. A mismatch is reported and makes the whole run exit non-zero
 *   — it is never treated as a soft warning.
 *
 *   OFFLINE mode (--reports-file <path>): reads a local, self-contained
 *   JSON file — an array of `{"task": <iid>, "noteId": <any>, "body":
 *   "<raw note body text>"}` objects — instead of any network call. This is
 *   the mode the table-driven oracle (tests/backfill-dispatch-tokens.test.sh)
 *   uses: no token, no network, no GitLab API call, ever. With --write, the
 *   recomputed body for each CHANGED Task is written to
 *   `--write-out <dir>/task-<iid>.md` (UTF-8, explicit encode) instead of
 *   PUT — the exact same compute path as LIVE mode, only the sink differs —
 *   and immediately read back and compared byte-for-byte as the same
 *   discipline the live PUT verify applies.
 *
 * Either mode: a Task whose recomputed body is IDENTICAL to what was
 * already stored (every mined value already matches, or the report carries
 * no dispatches at all) is left un-written even when --write is given — no
 * needless note-edit-history churn for a Task that needed no backfill.
 *
 * DRY-RUN IS THE DEFAULT. Neither mode ever writes anything — to GitLab or
 * to disk — unless --write is given explicitly. Every run, dry or not,
 * prints one `TASK <iid>: <json>` line per Task processed (its per-entry
 * seq/role/kind/matched/tokens, plus `protected: true` on an entry
 * isCompleteSplit() left untouched — see this file's own "PROTECTED"
 * section above, and `window: "unusable"` on an entry skipped for that
 * reason, whether or not it is also `protected` — see "Usable window" and
 * "PROTECTED BUT NO BOUNDARY" (#475) above) and a final `SUMMARY: ...` line
 * carrying the headline counts this tool exists to report: Tasks covered,
 * dispatch entries measured, entries left null, entries left protected
 * (already a complete split, never touched regardless of match), entries
 * skipped for an unusable window (never protected — their value IS nulled),
 * entries left protected but with no usable boundary either (#475 — legacy,
 * never nulled, but its own address is named via a `NOTE:` line since a
 * neighbouring value may be untrustworthy), and Tasks skipped for a
 * legacy/non-fenced report shape (`entries_skipped_legacy`, #469 round 2 —
 * see parseReport()'s own "FINDING 2" header section: named via a `NOTE:`
 * line each, never
 * fatal, never folded into the `errors`/exit-1 count).
 *
 * Usage:
 *   node tooling/backfill-dispatch-tokens.cjs --transcripts-dir <dir> [--transcripts-dir <dir> ...] \
 *     (--host <base-url> --project <full-path-or-id> | --reports-file <path>) \
 *     [--task <iid> ...] [--write] [--write-out <dir>]
 *
 *   --transcripts-dir <dir>   REQUIRED, REPEATABLE (#469 part E — see
 *                             "REPEATABLE --transcripts-dir" above for why).
 *                             Every top-level `<session-id>.jsonl` file
 *                             directly under EACH given directory is mined
 *                             via `mine-dispatch-tokens.cjs --session ...
 *                             --all --windows-file <path>` (a session with
 *                             no sibling `<session-id>/subagents/` directory
 *                             at all contributes zero dispatches and is not
 *                             an error — it dispatched no sub-agent), and
 *                             every directory's results are merged into ONE
 *                             attribution set before any mapping happens.
 *   --host <base-url>        LIVE mode: GitLab base URL, e.g.
 *                             http://localhost:8929 (no trailing /api).
 *   --project <path-or-id>   LIVE mode: the project's full path (e.g.
 *                             kekrop-lab/agent-core/instructions) or its
 *                             numeric id.
 *   --reports-file <path>    OFFLINE mode: a local JSON file, see above.
 *   --task <iid>              Repeatable. Scope the run to these Task iids
 *                             only (LIVE mode: skips the notes fetch for
 *                             every other Task; OFFLINE mode: filters the
 *                             --reports-file array). Default: every eligible
 *                             Task found.
 *   --write                   Explicit write-pass flag. Absent: dry-run,
 *                             nothing is ever written, in either mode.
 *   --write-out <dir>         OFFLINE mode only, required together with
 *                             --write in that mode: the directory recomputed
 *                             bodies are written into.
 *
 * GITLAB_TOKEN — required in LIVE mode, read from the environment only (the
 * same inline-per-invocation discipline as every other tool in this
 * repository).
 *
 * Classified human-only, Task #318 — no self-resolving PAT-file fallback
 * here on purpose. Unlike tooling/mine-dispatch-tokens.cjs (the per-Task,
 * per-session measuring procedure docs/task-report.md names as the routine
 * step an Architect runs at every close, entirely local, no GitLab call and
 * no token at all), this is the BATCH counterpart: it walks the ENTIRE
 * local Claude Code project transcript directory (every session, not just
 * the current one) and, in LIVE mode, writes PUTs straight to GitLab note
 * bodies over REST, bypassing the report_patch_dispatch/report_finalize MCP
 * tools that mediate every other report mutation. No role's SKILL.md or
 * agent-def, no slash command, and no routine workflow/release checklist
 * step names this script — it surfaces only in adoption/v2.0.0.md as an
 * optional, decision-gated backfill pass ("What to decide... ready to run")
 * a project's maintainer performs by hand, occasionally, the same
 * occasional/one-shot character as tooling/provision-tracker.sh. If a
 * future change wires this into a role's routine duties, give it the same
 * PAT-file fallback then — not preemptively, on a script no agent runs
 * today.
 *
 * SUBPROCESS INVOCATION FROM AN AGENT-FACING SCRIPT IS ONE OF THIS
 * CLASSIFICATION'S OWN LEGITIMATE CASES, NOT A LOOPHOLE (Task #502,
 * confirmed on Issue #480's chain): `human-only` means this script runs
 * elsewhere — a CI job, a human at a terminal, or only as an internal
 * subprocess of another script — never invoked directly from an agent
 * session itself. `tooling/repair-502-token-splits.cjs` does exactly the
 * third thing: it spawns this file's own OFFLINE path
 * (`--reports-file`/`--write-out`) as a subprocess, which needs no
 * `GITLAB_TOKEN` and makes no network call at all — the untouched axis
 * this classification's own reason above is actually about. Reuse this
 * way, rather than reimplementing the same windows-file mining a second
 * time, is the correct choice here, not an exception to it.
 *
 * Exit codes: 0 clean; 1 a per-Task processing error occurred (bad fence,
 * wrong/missing schema, an un-verified write) — the run still processes
 * every OTHER Task and reports them, this is not a fail-fast abort; 2 usage
 * error (bad/missing flags, --help).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const http = require('http');
const https = require('https');
const { isUsableWindow } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'window-usability.cjs'));
const { isCompleteSplit } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'token-split-completeness.cjs'));
const { verifyTranscriptsDirsBelongToProject, describeTranscriptsDirEvidence } = require(
  path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'transcripts-dir-project-check.cjs'),
);

const MINE_SCRIPT = path.join(__dirname, 'mine-dispatch-tokens.cjs');
const REPORT_SCHEMA = 'kekrop-task-report/1';
// Round 2 (#469, Finding 2) broadens this from a hard-coded "```json\n" tag
// to an OPTIONAL/any fence tag — see extractFences()'s own header for
// why: a real report's fence has always been compact single-line JSON right
// after the opening fence line (renderReportComment's own shape), and the
// tag itself has never been load-bearing for parsing, only for syntax
// highlighting. A genuinely differently-tagged (or bare ```) fence, if one
// exists on disk, is recovered as a normal report by this broadening rather
// than mis-diagnosed as "no fence at all".
//
// DEFECT (#469 round 3, reviewer-reproduced on !510) — broadening the tag
// above, WITHOUT the `g` flag, turned a non-global `.exec()` into "take the
// LEFTMOST fence in the whole body". renderReportComment always puts the
// real report fence LAST, after optional free-prose "Adoption entry"/
// "Follow-ups" paragraphs an Architect writes by hand and which may
// legitimately carry their OWN fenced block (a command example, a code
// snippet) — the old narrow "```json" tag protected against this by
// construction, since prose rarely tags a snippet "json"; the round-2
// broadening removed that accidental protection. The `g` flag here lets
// extractFences() collect EVERY fence in the body so parseReport() can
// walk them last-to-first — see that function's own header.
//
// DEFECT (#469 round 4, measured on live project data, five real Tasks —
// #278/#187/#154/#152/#145, agent-core project, comment 21381 on Task #469;
// reproduced in miniature against the merged round-3 code before writing
// this fix) — round 3's `g`-flagged ANY-TAG scan still hard-errored these
// five, and the failure was NOT "leftmost fence" (round 3 already fixed
// that): `matchAll` found EXACTLY ONE fence in the whole body ("fence 1/1"),
// its content starting with authored prose ("> git clon..." — a quoted
// command-line transcript inside a free-prose "Follow-ups"/"Adoption entry"
// paragraph, the pre-#350 rendering shape these five Tasks predate, where
// that prose sits OUTSIDE the JSON fence as plain paragraphs rather than as
// `report.adoptionEntryText`/`report.followUpsText` fields — see
// report-schema.cjs's own `renderReportComment`/#350 decision record for
// that history), and it did not parse as JSON. Root cause, confirmed by
// reproduction: the prose's own example is fenced with a BARE/untagged
// ``` block that is never explicitly re-closed with its own matching ```
// before the real ```json fence begins further down. Once the tag class was
// widened to accept an EMPTY tag (round 2's own change), that untagged
// opener became a candidate match for THIS regex where it never was
// before — and `[\s\S]*?`'s non-greedy content capture, finding no closer
// nearby, keeps scanning until it hits the very NEXT "\r?\n```" in the
// body, which is the REAL fence's own closing marker. The result is ONE
// bogus match spanning from the prose's opener through the real fence's
// closer, its captured content beginning with the prose text and never
// parsing as JSON — exactly the observed signature. The narrow
// "```json"-only pattern (JSON_TAG_FENCE_RE below, restored as the PRIMARY
// selector by this round — see parseReport()'s own header) never suffers
// this: it does not recognize the untagged prose opener as a fence
// candidate AT ALL (there is no "json" text immediately after those three
// backticks), so its own scan simply skips past it and correctly finds and
// closes only the true fence — exactly why the very first sweep (MR !508's
// code, hard-coded "```json\n") processed these five Tasks cleanly while
// every later any-tag broadening did not. The widened any-tag scan below
// stays as the FALLBACK path (recovers a genuinely differently-tagged or
// bare, but PROPERLY CLOSED, legacy fence — round 2/3's own reason to exist
// — see FENCE_RE's own round-2/round-3 history above), never the primary
// one: the narrow tag is what protects against picking up a prose code
// block in the first place, and only when NO json-tagged fence in the body
// yields a parsing report does control fall through to this broader,
// riskier net.
const JSON_TAG_FENCE_RE = /```json\r?\n([\s\S]*?)\r?\n```/g;
const FENCE_RE = /```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```/g;
const SCHEMA_RE = /"schema"\s*:\s*"kekrop-task-report\/1"/;
const DRAFT_FALSE_RE = /"draft"\s*:\s*false/;
const TOKEN_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h'];

// isCompleteSplit() itself is tools/lib/token-split-completeness.cjs's own
// shared predicate now (agent-core Task #549) — see this file's own header,
// "A COMPLETE six-field split is PROTECTED", for why the predicate must
// never drift apart from apply-measured-token-splits.cjs's own copy even
// though the two scripts' POLICY on top of it deliberately differs.

/**
 * True when a `dispatches[]` entry carries NO `started` timestamp at all —
 * legacy, pre-#349 shape, before `started`/`ended` were server-stamped
 * (see this file's own header, "PROTECTED BUT NO BOUNDARY", #475). Such an
 * entry cannot act as a partition boundary regardless of whether it is
 * PROTECTED or merely unusable — there is no edge to cut at — and must
 * never be sent into the windows-file at all (mine-dispatch-tokens.cjs's
 * own `loadWindows()` requires `started` to be a string, never `null`, and
 * refuses the whole run otherwise). Shared by buildWindowsFile() (decides
 * push-vs-omit) and computeForReport() (counts/reports the address) so the
 * two can never drift on what counts as "no boundary".
 */
function lacksBoundary(d) {
  return d.started == null;
}

/**
 * Prints this file's own header "Usage:"..."Exit codes" block to stderr,
 * stripping the leading " * " comment prefix off each line — same
 * extraction idiom as tooling/mine-dispatch-tokens.cjs's own usage().
 */
function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf('\n */', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function normalizeLF(s) {
  return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function stripTrailingNewlines(s) {
  return s.replace(/\n+$/, '');
}

// ---------------------------------------------------------------------
// Mining phase — reuses mine-dispatch-tokens.cjs, never re-implements it.
// ---------------------------------------------------------------------

/**
 * Runs `node mine-dispatch-tokens.cjs --session <sessionPath> --all
 * [--windows-file <windowsFilePath>]` via spawnSync (argv array, no shell —
 * immune to the quoting traps the after-command-hints.cjs shell-trap hints describe for a
 * shell-mediated invocation) and returns its parsed `{dispatches,
 * unattributed, unattributed_agent_ids, windowed, unbucketed,
 * unbucketed_messages, overlaps}`. `windowsFilePath` is optional — omit it
 * to get the plain aggregate only (used by the table-driven oracle's own
 * legacy-shaped calls, if any remain). A session with no sibling
 * subagents/ directory never even shells out — it dispatched no sub-agent,
 * which is a normal, silent zero, not an error.
 */
function mineSession(sessionPath, windowsFilePath) {
  const sessionId = path.basename(sessionPath, '.jsonl');
  const subagentsDir = path.join(path.dirname(sessionPath), sessionId, 'subagents');
  if (!fs.existsSync(subagentsDir)) {
    return { dispatches: [], unattributed: 0, unattributed_agent_ids: [], windowed: [], unbucketed: 0, unbucketed_messages: [], overlaps: [] };
  }
  const args = [MINE_SCRIPT, '--session', sessionPath, '--all'];
  if (windowsFilePath) args.push('--windows-file', windowsFilePath);
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  if (result.error) {
    process.stderr.write(`ERROR: failed to run mine-dispatch-tokens.cjs on ${sessionPath}: ${result.error.message}\n`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.stderr.write(`ERROR: mine-dispatch-tokens.cjs exited ${result.status} on ${sessionPath}:\n${result.stderr}\n`);
    process.exit(1);
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (e) {
    process.stderr.write(`ERROR: mine-dispatch-tokens.cjs printed non-JSON stdout for ${sessionPath}: ${e.message}\n`);
    process.exit(1);
  }
  return parsed;
}

/**
 * Walks every top-level `*.jsonl` file directly under EACH of
 * `transcriptsDirs` (never descending into a session's own subagents/
 * directory — that is mineSession's job per session), never revisiting a
 * directory twice, and returns the MERGED result across every directory —
 * one shared attribution set, per this file's own "REPEATABLE
 * --transcripts-dir" header section (#469 part E): `allDispatches` (each
 * tagged with its own session id for diagnostics), the total
 * unattributed-agent count, the total session count, and `allWindowed`
 * (every windowed contribution from every session in every directory,
 * unmerged — mergeWindowed() below folds same-(task,seq) contributions
 * together, including two contributions from two DIFFERENT directories for
 * the identical Task).
 */
function mineAllSessions(transcriptsDirs, windowsFilePath) {
  const allDispatches = [];
  const allWindowed = [];
  let unattributedTotal = 0;
  let sessionCount = 0;
  let unbucketedTotal = 0;
  const overlaps = [];

  for (const transcriptsDir of transcriptsDirs) {
    const files = fs
      .readdirSync(transcriptsDir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => path.join(transcriptsDir, f));
    sessionCount += files.length;

    for (const sessionPath of files) {
      const sessionId = path.basename(sessionPath, '.jsonl');
      const mined = mineSession(sessionPath, windowsFilePath);
      for (const d of mined.dispatches) {
        allDispatches.push({ ...d, _session: sessionId });
      }
      for (const w of mined.windowed || []) {
        allWindowed.push({ ...w, _session: sessionId, _dir: transcriptsDir });
      }
      unattributedTotal += mined.unattributed || 0;
      unbucketedTotal += mined.unbucketed || 0;
      for (const o of mined.overlaps || []) overlaps.push({ ...o, _session: sessionId, _dir: transcriptsDir });
    }
  }

  return { allDispatches, allWindowed, unattributedTotal, sessionCount, unbucketedTotal, overlaps };
}

/**
 * Groups every attributed dispatch by Task iid, then within each Task by
 * the (role, kind) pair, sorted by each dispatch's own `started` timestamp
 * — GLOBALLY across every session, never restarted per session. DIAGNOSTIC
 * ONLY (#469 — see this file's own header, "(role, kind, order) is now
 * DIAGNOSTIC-ONLY"): used solely to surface a disagreement against an
 * already-PROTECTED entry, never to decide what a non-protected entry gets
 * written.
 */
function buildTaskGroups(allDispatches) {
  const byTask = new Map();
  for (const d of allDispatches) {
    if (d.task == null || d.role == null || d.kind == null) continue; // unattributed, not this map's concern
    if (!byTask.has(d.task)) byTask.set(d.task, new Map());
    const groups = byTask.get(d.task);
    const key = `${d.role}|${d.kind}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  for (const groups of byTask.values()) {
    for (const arr of groups.values()) {
      arr.sort((a, b) => (a.started < b.started ? -1 : a.started > b.started ? 1 : 0));
    }
  }
  return byTask;
}

/**
 * Folds mine-dispatch-tokens.cjs's own `windowed` contributions (one per
 * agentId per window that received at least one message — see that file's
 * own header) into ONE totals entry per (Task, seq), summing the six token
 * fields across however many agentIds/sessions/directories contributed to
 * that exact window (a resumed agentId spanning the SAME window split
 * across two sessions after a compaction, or — #469 part E — the identical
 * Task's transcripts split across two `--transcripts-dir` directories, are
 * both folded together here the same way, since both are genuinely the
 * SAME round's own usage). Returns a Map keyed by `"<task>|<seq>"`.
 */
function mergeWindowed(allWindowed) {
  const merged = new Map();
  for (const w of allWindowed) {
    const key = `${w.task}|${w.seq}`;
    if (!merged.has(key)) {
      merged.set(key, { task: w.task, seq: w.seq, role: w.role, kind: w.kind, input: 0, output: 0, cache_read: 0, cache_write: 0, cache_write_1h: 0 });
    }
    const acc = merged.get(key);
    acc.input += w.input;
    acc.output += w.output;
    acc.cache_read += w.cache_read;
    acc.cache_write += w.cache_write;
    acc.cache_write_1h += w.cache_write_1h;
  }
  for (const acc of merged.values()) {
    acc.tokens = acc.input + acc.output + acc.cache_read + acc.cache_write;
  }
  return merged;
}

// isUsableWindow() moved to tools/lib/window-usability.cjs (agent-core Task
// #545 rework round 1) — see this file's own header, "Usable window", and
// that module's own header for why it is now the ONE shared definition,
// required above rather than redefined here.

/**
 * Builds the windows-file CONTENT (an in-memory object, written to a real
 * temp file by main() before mining, since mine-dispatch-tokens.cjs's own
 * `--windows-file` flag takes a path) from every eligible report's OWN
 * `dispatches[]`. A PROTECTED entry (isCompleteSplit) is still NEVER a
 * mapping candidate — its own value is never a target and is never
 * overwritten — but it is now INCLUDED, marked `excluded: true`, rather than
 * omitted (#473; see this file's own header, "A COMPLETE six-field split is
 * PROTECTED") PROVIDED it carries a `started` at all — see "PROTECTED BUT NO
 * BOUNDARY" (#475) for the legacy shape that does not and is OMITTED here
 * instead, same as any other boundary-less entry. An entry with an UNUSABLE
 * window is likewise INCLUDED, marked `excluded: true`, rather than omitted
 * — see this file's own header, "UNUSABLE STAYS A BOUNDARY, NEVER ABSORBED"
 * (#469 round 3) — as long as it carries a `started` timestamp at all, since
 * a window with none cannot act as a boundary either. Both included cases
 * share the identical `excluded: true` shape and the identical downstream
 * handling in mine-dispatch-tokens.cjs's bucketAgentMessages() — one code
 * path for one idea, never two. computeForReport() below re-checks the
 * identical `isUsableWindow()`/`lacksBoundary()` predicates per entry and is
 * the SINGLE source of the `entries_unusable_window` and
 * `entries_protected_unusable_window` counts this run reports, so neither
 * count is ever computed twice, in two places, at risk of drifting apart;
 * every entry that reaches the windows-file (usable, unusable-excluded, or
 * protected-excluded) contributes `{seq, role, kind, started, ended,
 * excluded}`. Returns `windowsFile` — `{}` (valid, empty) when no report has
 * any entry that needs a window at all.
 */
function buildWindowsFile(parsedReports) {
  const windowsFile = {};
  for (const [task, pr] of parsedReports) {
    const windows = [];
    for (const d of pr.dispatches) {
      if (isCompleteSplit(d)) {
        // PROTECTED (#466, #473) — the split itself is still never touched
        // or written (computeForReport()'s own isCompleteSplit branch below
        // returns before ever assigning to `d`'s six fields). Since #473 it
        // must no longer be INVISIBLE to the partition walk — reuse the
        // identical `excluded: true` path an unusable-window entry already
        // uses (see "UNUSABLE STAYS A BOUNDARY" above): mine-dispatch-
        // tokens.cjs's bucketAgentMessages() already routes any message
        // whose chosen window is `excluded` to `unbucketed`, never to a
        // neighbour, so a protected entry's own timeframe can no longer be
        // absorbed by whichever non-excluded window happens to be nearest.
        // BUT ONLY when it actually carries a `started` (#475) — a legacy
        // pre-#349 entry with none genuinely cannot act as a boundary, and
        // sending `started: null` here is exactly the malformed shape
        // mine-dispatch-tokens.cjs's own loadWindows() refuses outright,
        // aborting the whole run. Omit it instead — computeForReport()
        // below is the single source of the entries_protected_unusable_
        // window count and the per-address NOTE this produces.
        if (lacksBoundary(d)) continue;
        windows.push({ seq: d.seq, role: d.role, kind: d.kind, started: d.started, ended: d.ended, excluded: true });
        continue;
      }
      const usable = isUsableWindow(d);
      if (lacksBoundary(d)) continue; // no timestamp at all — nothing to draw a boundary from
      windows.push({ seq: d.seq, role: d.role, kind: d.kind, started: d.started, ended: d.ended, excluded: !usable });
    }
    if (windows.length > 0) windowsFile[String(task)] = windows;
  }
  return windowsFile;
}

// ---------------------------------------------------------------------
// Report body handling — fence extraction, mutation, re-splice.
// ---------------------------------------------------------------------

/**
 * Locates EVERY ```-fenced block in a (already LF-normalized) note body
 * matching the given regex `re`, in body order — never just the first one
 * (#469 round 3, see FENCE_RE's own header for why "first" was the defect).
 * Returns an array of `{jsonText, jsonStart, jsonEnd, indent}`, empty when
 * no fence matching `re` is present at all. `re` is expected to carry the
 * `g` flag (both JSON_TAG_FENCE_RE and FENCE_RE do); `body.matchAll(re)`
 * walks a fresh copy of the regex's own match state internally — `re`'s
 * `lastIndex` is never mutated by this call, so back-to-back calls (across
 * different report bodies, or the two different regexes parseReport() now
 * tries in turn — #469 round 4) never interfere with each other the way
 * reusing one module-level `g`-flagged RegExp's own `.exec()` would.
 */
function extractFences(body, re) {
  const fences = [];
  for (const m of body.matchAll(re)) {
    const jsonText = m[1];
    const jsonStart = m.index + m[0].indexOf(jsonText);
    const jsonEnd = jsonStart + jsonText.length;
    fences.push({ jsonText, jsonStart, jsonEnd, indent: detectIndent(jsonText) });
  }
  return fences;
}

/**
 * Walks `fences` LAST TO FIRST (see parseReport()'s own header, "FENCE
 * SELECTION") and returns `{fence, obj}` for the first candidate that both
 * parses as JSON and carries `schema === REPORT_SCHEMA`, or `null` if none
 * does. Every rejected candidate's reason is appended to `attempts`
 * (prefixed with `label`, so a final error message can tell a json-tagged
 * attempt apart from an any-tag fallback attempt — #469 round 4) — the
 * schema check still runs on EVERY candidate, never only the first, exactly
 * as round 3 established.
 */
function selectReportFence(fences, attempts, label) {
  for (let i = fences.length - 1; i >= 0; i--) {
    let candidateObj;
    try {
      candidateObj = JSON.parse(fences[i].jsonText);
    } catch (e) {
      attempts.push(`${label} fence ${i + 1}/${fences.length}: does not parse: ${e.message}`);
      continue;
    }
    if (!candidateObj || typeof candidateObj !== 'object' || candidateObj.schema !== REPORT_SCHEMA) {
      attempts.push(`${label} fence ${i + 1}/${fences.length}: schema is "${candidateObj && candidateObj.schema}", expected "${REPORT_SCHEMA}"`);
      continue;
    }
    return { fence: fences[i], obj: candidateObj };
  }
  return null;
}

/**
 * Detects the indent width a fenced JSON block already uses. DEFECT 2 fix
 * (#469 — see this file's own header for the full byte-level evidence): a
 * REAL report's fence is always COMPACT, SINGLE-LINE JSON
 * (`renderReportComment` writes `JSON.stringify(report)`, no indent
 * argument), so the first check here is simply "does this text contain a
 * newline at all" — if not, indent is `0` (`JSON.stringify(obj, null, 0)`
 * is byte-identical to `JSON.stringify(obj)`), matching the real renderer
 * exactly and never producing a spurious `changed:true` on an untouched
 * report. Only a genuinely MULTI-LINE fence (a hand-crafted or historical
 * fixture — this tool's own OFFLINE test fixtures are pretty-printed this
 * way on purpose, to also exercise this path) falls through to the old
 * first-indented-line sniff, with the old 2-space fallback kept for a
 * multi-line fence with no indented line at all (e.g. `{}`).
 */
function detectIndent(jsonText) {
  if (!jsonText.includes('\n')) return 0;
  for (const line of jsonText.split('\n').slice(1)) {
    const m = /^( +)\S/.exec(line);
    if (m) return m[1].length;
  }
  return 2;
}

/**
 * Parses one raw report (LF-normalizes, extracts+parses the fence, checks
 * schema/draft) into `{task, noteId, body, fence, obj, dispatches}` — the
 * shared parse step BOTH buildWindowsFile() (a pre-pass, before mining) and
 * computeForReport() (the actual mutation pass, after mining) consume, so a
 * report is only ever regex-matched/JSON.parse()'d once per run. Returns
 * null (and appends to `errors`) when the body carries no fence, no fence
 * that parses into a `kekrop-task-report/1` object, or the report fence's
 * own `draft` does not match what a "finalized kekrop-task-report/1
 * comment" requires — the caller's own eligibility filter should already
 * have excluded a draft note, but this is re-checked here too, defensively,
 * for OFFLINE mode's own fixtures.
 *
 * FENCE SELECTION (#469 round 3, see FENCE_RE's own header for the full
 * reproduction) — the body may carry MORE than one fenced block: an
 * Architect's own free-prose "Adoption entry"/"Follow-ups" paragraphs,
 * which precede the JSON fence in `renderReportComment`'s own render order,
 * can legitimately contain their own unrelated ```-block. The real report
 * fence is always the LAST one in the body.
 *
 * TWO-PASS SELECTION (#469 round 4, see JSON_TAG_FENCE_RE's own header for
 * the full reproduction against live project data) — this now runs in TWO
 * passes, never one: PRIMARY collects only ```json-TAGGED fences
 * (JSON_TAG_FENCE_RE) and walks them last-to-first (selectReportFence());
 * only when that pass finds NOTHING that parses into a report object does
 * control fall through to the FALLBACK pass, which collects fences under
 * the widened any-tag pattern (FENCE_RE) and walks THOSE last-to-first the
 * same way. The narrow tag is the PRIMARY selector, not the widened one —
 * an untagged (or differently-tagged) prose code block sitting earlier in
 * the body is never even a candidate in the primary pass, so it can never
 * swallow the real fence's own closing marker into a bogus longer match the
 * way the any-tag-only regex could (round 4's own root cause). The widened
 * pass stays only as a RECOVERY path, for a genuinely differently-tagged or
 * bare (but properly self-closed) legacy report fence — round 2/3's own
 * reason for it to exist at all. Either pass: the primary case (a
 * well-formed report, one fence or several) is satisfied on the very first
 * (last-in-body) candidate; the hardening case (a stray unrelated fence
 * sitting after the real one — should not occur given
 * renderReportComment's own render order, but never assumed) still
 * recovers the real report by walking backward past it; the schema check
 * still runs on EVERY candidate in EVERY pass, never only the first. Only
 * when NEITHER pass finds a fence that parses into a report object does
 * this fall through to the existing fatal-error path below — a genuinely
 * malformed report (no fence parses as JSON, or none carries the report
 * schema, in either pass) still hard-errors, it is never absorbed into the
 * legacy-skip count below, which is reserved for a body with NO fence at
 * all under the WIDENED pattern either (the broadest net this tool has).
 *
 * FINDING 2 (#469 round 2) — a note carrying NO fence at all, but whose raw
 * body text still matches SCHEMA_RE/DRAFT_FALSE_RE (the exact loose
 * substring markers LIVE mode's own loadReportsLive() already used to
 * SELECT it as a candidate report — never re-derived here, the SAME two
 * regexes), is no longer fatal: kekrop-lab/dashboards/dashboard's own Tasks
 * #2/#3/#4/#6/#7 hit exactly this shape (measured 2026-09-03, Task #469
 * comment 21342 — five "no fence found" errors, none of this function's
 * OTHER failure branches ever fired in that run). Whether each is a
 * genuinely pre-fence legacy render or a LIVE-mode false-positive text
 * match cannot be told apart from the body alone — either way it is named,
 * counted (`legacySkips`), and reported, never silently dropped, but never
 * fatal either, so a project with a handful of these can still produce a
 * clean run. A note matching NEITHER marker (nothing here even claims to be
 * a report) stays a hard, fatal `errors` entry below, unchanged — reachable
 * in practice only from OFFLINE mode's own unfiltered --reports-file input,
 * since LIVE mode's own selection already guarantees every candidate that
 * reaches this function matches both markers.
 */
function parseReport(report, errors, legacySkips) {
  const body = normalizeLF(report.body);
  if (body.includes('\u0000')) {
    errors.push(`task #${report.task}: note body contains a NUL byte, refusing to process`);
    return null;
  }
  // TWO-PASS SELECTION (#469 round 4) — see this function's own header.
  // `attempts` accumulates the rejection reason from EVERY candidate in
  // BOTH passes, purely for the final error message if every one fails.
  const attempts = [];
  const jsonTaggedFences = extractFences(body, JSON_TAG_FENCE_RE);
  let selected = selectReportFence(jsonTaggedFences, attempts, 'json-tagged');

  let allFences = null; // only computed when the primary pass finds nothing
  if (!selected) {
    allFences = extractFences(body, FENCE_RE);
    selected = selectReportFence(allFences, attempts, 'any-tag fallback');
  }

  if (!selected) {
    // Neither pass found a fence at all — the widened `allFences` (always
    // computed by this point, since `selected` is still null) is the
    // broadest net this tool has; only ITS zero-count means "no fence in
    // the body", never the primary pass's own narrower zero-count.
    if (allFences.length === 0) {
      if (SCHEMA_RE.test(body) && DRAFT_FALSE_RE.test(body)) {
        // FINDING 2 (#469 round 2) — see this function's own header comment
        // for the full account. Named, counted, never fatal.
        legacySkips.push(
          `task #${report.task}: note body matches the report schema/draft markers but carries no \`\`\`-fenced block at all — treated as a legacy/non-fenced report, skipped (never folded into the fatal error count)`,
        );
        return null;
      }
      errors.push(`task #${report.task}: no \`\`\`json fence found in note body`);
      return null;
    }
    errors.push(
      `task #${report.task}: no fenced block parses into a "${REPORT_SCHEMA}" object (${attempts.join('; ')})`,
    );
    return null;
  }

  const { fence, obj } = selected;
  if (obj.draft !== false) {
    errors.push(`task #${report.task}: report is not finalized ("draft" is not false) — not eligible for backfill`);
    return null;
  }
  return {
    task: report.task,
    noteId: report.noteId,
    body,
    fence,
    obj,
    dispatches: Array.isArray(obj.dispatches) ? obj.dispatches : [],
  };
}

/**
 * Computes one Task's backfill result. Mutates a PARSED COPY of the
 * report's own JSON (`pr.obj`) — every field the report already carried,
 * other than the six token fields on each dispatches[] entry, is left
 * byte-identical by construction (JSON.parse + selective assignment +
 * JSON.stringify, never a rebuild). `windowedMerged` is the Map keyed by
 * `"<task>|<seq>"` mergeWindowed() built; `taskGroups` is the
 * (role,kind,order) DIAGNOSTIC map buildTaskGroups() built (#469 — see this
 * file's own header for why that map is consulted only for the protected
 * disagreement note below, never to decide a write).
 *
 * Per-entry rule (this file's own header, "SEQ/WINDOW MAPPING" /
 * "Usable window" / "PROTECTED BUT NO BOUNDARY" / "Null-on-unattributed"):
 *   1. isCompleteSplit(d): PROTECTED — never touched; the (role,kind,order)
 *      cursor's own candidate (if any) is consulted read-only, purely to
 *      surface a disagreement. If it ALSO lacksBoundary(d) (#475 — a legacy
 *      pre-#349 entry with no `started` at all), it is additionally counted
 *      in `entries_protected_unusable_window` (never folded into
 *      `entries_unusable_window` — a nulled entry and an untouched-but-
 *      boundary-less one are different facts, see this file's own header)
 *      and named by address in its own `NOTE:` line, distinct from the
 *      disagreement note above — its own stored value is still never
 *      touched either way.
 *   2. !isUsableWindow(d): entry's own window is unusable — nulled, counted
 *      separately (never folded into "null-on-unattributed"), and marked
 *      `window: "unusable"` in this Task's own per-entry output line.
 *   3. windowedMerged has `"<task>|<seq>"`: filled from the windowed total.
 *   4. otherwise: a usable window that genuinely matched no mined usage —
 *      nulled, `matched: false`, same as before #469.
 */
function computeForReport(pr, windowedMerged, taskGroups) {
  const groupsForTask = taskGroups.get(pr.task) || new Map();
  const groupCursor = new Map(); // "role|kind" -> next index to consume — DIAGNOSTIC ONLY, see header.
  const entries = [];
  let protectedNotes = null;
  let unusableWindowCount = 0;
  let protectedUnusableWindowCount = 0;

  for (const d of pr.dispatches) {
    const key = `${d.role}|${d.kind}`;
    const idx = groupCursor.get(key) || 0;
    groupCursor.set(key, idx + 1);

    if (isCompleteSplit(d)) {
      // Protected (#466, this file's own header) — never touched, whether
      // or not a mined candidate exists at this cursor position. The
      // candidate is still consulted here, read-only, purely to surface a
      // disagreement to a human — never to decide whether to write.
      const minedGroup = groupsForTask.get(key) || [];
      const mined = minedGroup[idx];
      const noBoundary = lacksBoundary(d); // #475 — legacy pre-#349 entry, no `started` at all
      entries.push({
        seq: d.seq,
        role: d.role,
        kind: d.kind,
        matched: null,
        tokens: d.tokens,
        protected: true,
        ...(noBoundary ? { window: 'unusable' } : {}),
      });
      if (mined && mined.tokens !== d.tokens) {
        protectedNotes = protectedNotes || [];
        protectedNotes.push(
          `${key} seq ${d.seq}: protected, not written — stored tokens=${d.tokens} vs mined candidate tokens=${mined.tokens}`,
        );
      }
      if (noBoundary) {
        protectedUnusableWindowCount++;
        protectedNotes = protectedNotes || [];
        protectedNotes.push(
          `${key} seq ${d.seq}: protected entry has no started timestamp (a legacy entry, from before this ` +
            `schema began server-stamping started/ended) — excluded from the partition entirely, never sent as a ` +
            `boundary; neighbouring windows in this Task may have absorbed messages that genuinely belonged to it`,
        );
      }
      continue;
    }

    if (!isUsableWindow(d)) {
      unusableWindowCount++;
      for (const f of TOKEN_FIELDS) d[f] = null;
      d.tokens = null;
      entries.push({ seq: d.seq, role: d.role, kind: d.kind, matched: false, tokens: null, window: 'unusable' });
      continue;
    }

    const windowed = windowedMerged.get(`${pr.task}|${d.seq}`);
    if (windowed) {
      d.input = windowed.input;
      d.output = windowed.output;
      d.cache_read = windowed.cache_read;
      d.cache_write = windowed.cache_write;
      d.cache_write_1h = windowed.cache_write_1h;
      d.tokens = windowed.tokens;
      entries.push({ seq: d.seq, role: d.role, kind: d.kind, matched: true, tokens: d.tokens });
    } else {
      for (const f of TOKEN_FIELDS) d[f] = null;
      d.tokens = null;
      entries.push({ seq: d.seq, role: d.role, kind: d.kind, matched: false, tokens: null });
    }
  }

  const newJsonText = JSON.stringify(pr.obj, null, pr.fence.indent);
  const newBody = pr.body.slice(0, pr.fence.jsonStart) + newJsonText + pr.body.slice(pr.fence.jsonEnd);

  return {
    task: pr.task,
    noteId: pr.noteId,
    entries,
    newBody,
    changed: stripTrailingNewlines(newBody) !== stripTrailingNewlines(pr.body),
    unusableWindowCount,
    protectedUnusableWindowCount,
    protectedNotes,
  };
}

// ---------------------------------------------------------------------
// LIVE mode — GitLab REST over http(s), no shell, no glab/curl involved.
// ---------------------------------------------------------------------

function apiCall(method, baseUrl, urlPath, token, bodyObj) {
  return new Promise((resolve, reject) => {
    let full;
    try {
      full = new URL(baseUrl.replace(/\/+$/, '') + '/api/v4' + urlPath);
    } catch (e) {
      reject(new Error(`invalid --host/URL: ${e.message}`));
      return;
    }
    const lib = full.protocol === 'https:' ? https : http;
    const payload = bodyObj !== undefined ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : null;
    const headers = { 'PRIVATE-TOKEN': token };
    if (payload) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = String(payload.length);
    }
    const req = lib.request(full, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`HTTP ${res.statusCode} on ${method} ${urlPath}: ${text.slice(0, 500)}`));
          return;
        }
        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch (e) {
          // leave json null; caller decides whether that is fatal
        }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function paginate(baseUrl, urlPath, token) {
  let page = 1;
  const all = [];
  for (;;) {
    const sep = urlPath.includes('?') ? '&' : '?';
    const res = await apiCall('GET', baseUrl, `${urlPath}${sep}per_page=100&page=${page}`, token);
    if (!Array.isArray(res.json)) {
      throw new Error(`expected a JSON array from ${urlPath}, got: ${res.text.slice(0, 200)}`);
    }
    all.push(...res.json);
    const next = res.headers['x-next-page'];
    if (!next) break;
    page = Number(next);
    if (!Number.isInteger(page) || page < 1) break;
  }
  return all;
}

/**
 * LIVE mode source: lists every Task-type work item (or just --task's
 * subset, if given, to skip the notes fetch for everything else), finds
 * each one's finalized kekrop-task-report/1 note (schema present AND
 * "draft": false — a Task with no such note, or only a draft one, is
 * simply not eligible and is silently skipped, not an error), and returns
 * `{reports, errors}` in the same shape computeForReport() expects.
 */
async function loadReportsLive(baseUrl, projectPath, token, onlyTasks) {
  const encodedProject = encodeURIComponent(projectPath);
  const tasks = await paginate(baseUrl, `/projects/${encodedProject}/issues?issue_type=task&state=all`, token);
  const filtered = onlyTasks && onlyTasks.length ? tasks.filter((t) => onlyTasks.includes(t.iid)) : tasks;

  const reports = [];
  const errors = [];
  for (const t of filtered) {
    const notes = await paginate(baseUrl, `/projects/${encodedProject}/issues/${t.iid}/notes`, token);
    const candidates = notes.filter(
      (n) => typeof n.body === 'string' && SCHEMA_RE.test(n.body) && DRAFT_FALSE_RE.test(n.body),
    );
    if (candidates.length === 0) continue; // not eligible — no finalized report
    if (candidates.length > 1) {
      errors.push(`task #${t.iid}: ${candidates.length} notes matched a finalized kekrop-task-report/1 body — ambiguous, skipped`);
      continue;
    }
    reports.push({ task: t.iid, noteId: candidates[0].id, body: candidates[0].body });
  }
  return { reports, errors };
}

/**
 * LIVE write: PUTs the recomputed body to the SAME note it came from, then
 * immediately GETs it back and asserts the round-trip — LF-normalized,
 * trailing newlines stripped (GitLab's own storage transform, see
 * docs/gitlab-field-lessons.md) — before returning. Never treats a 2xx
 * response alone as proof of anything.
 */
async function writeLive(baseUrl, projectPath, token, result) {
  if (result.newBody.includes('\u0000')) {
    return { ok: false, reason: 'refusing to send a body containing a NUL byte' };
  }
  const encodedProject = encodeURIComponent(projectPath);
  const urlPath = `/projects/${encodedProject}/issues/${result.task}/notes/${result.noteId}`;
  await apiCall('PUT', baseUrl, urlPath, token, { body: result.newBody });
  const verify = await apiCall('GET', baseUrl, urlPath, token);
  const fetchedBody = verify.json && typeof verify.json.body === 'string' ? verify.json.body : '';
  const sentNorm = stripTrailingNewlines(normalizeLF(result.newBody));
  const fetchedNorm = stripTrailingNewlines(normalizeLF(fetchedBody));
  if (sentNorm !== fetchedNorm) {
    return { ok: false, reason: 'round-trip mismatch', sentNorm, fetchedNorm };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------
// OFFLINE mode — no network, ever. This is what the table-driven oracle
// (tests/backfill-dispatch-tokens.test.sh) uses.
// ---------------------------------------------------------------------

function loadReportsOffline(reportsFilePath, onlyTasks) {
  const raw = fs.readFileSync(reportsFilePath, 'utf8');
  let arr;
  try {
    arr = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`ERROR: --reports-file is not valid JSON: ${e.message}\n`);
    process.exit(1);
  }
  if (!Array.isArray(arr)) {
    process.stderr.write('ERROR: --reports-file must be a JSON array of {task, noteId, body} objects\n');
    process.exit(1);
  }
  const filtered = onlyTasks && onlyTasks.length ? arr.filter((r) => onlyTasks.includes(r.task)) : arr;
  return filtered.map((r) => ({ task: r.task, noteId: r.noteId != null ? r.noteId : null, body: r.body }));
}

/**
 * OFFLINE write: writes the recomputed body to `<writeOutDir>/task-<iid>.md`
 * (UTF-8, explicit encode), then immediately reads it back (UTF-8, explicit
 * decode) and asserts byte equality — the same discipline writeLive()
 * applies to its own network round-trip, mirrored on the filesystem sink so
 * the two code paths stay symmetric.
 */
function writeOffline(writeOutDir, result) {
  if (result.newBody.includes('\u0000')) {
    return { ok: false, reason: 'refusing to write a body containing a NUL byte' };
  }
  const filePath = path.join(writeOutDir, `task-${result.task}.md`);
  fs.writeFileSync(filePath, result.newBody, 'utf8');
  const readBack = fs.readFileSync(filePath, 'utf8');
  if (readBack !== result.newBody) {
    return { ok: false, reason: 'read-back mismatch', filePath };
  }
  return { ok: true, filePath };
}

// ---------------------------------------------------------------------
// main
// ---------------------------------------------------------------------

function parseArgs(argv) {
  const args = { tasks: [], transcriptsDirs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        usage();
        break;
      case '--transcripts-dir':
        // Repeatable (#469 part E — see this file's own header for why).
        args.transcriptsDirs.push(argv[++i]);
        break;
      case '--host':
        args.host = argv[++i];
        break;
      case '--project':
        args.project = argv[++i];
        break;
      case '--reports-file':
        args.reportsFile = argv[++i];
        break;
      case '--task':
        args.tasks.push(Number(argv[++i]));
        break;
      case '--write':
        args.write = true;
        break;
      case '--write-out':
        args.writeOut = argv[++i];
        break;
      default:
        process.stderr.write(`ERROR: unrecognized argument: ${a}\n`);
        usage();
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.transcriptsDirs.length === 0) {
    process.stderr.write('ERROR: --transcripts-dir is required (repeatable — see this file\'s own header)\n');
    usage();
  }
  for (const dir of args.transcriptsDirs) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      process.stderr.write(`ERROR: --transcripts-dir not found or not a directory: ${dir}\n`);
      process.exit(1);
    }
  }

  const liveMode = Boolean(args.host || args.project);
  const offlineMode = Boolean(args.reportsFile);
  if (liveMode === offlineMode) {
    process.stderr.write('ERROR: pass exactly one of (--host and --project) or --reports-file\n');
    usage();
  }
  if (liveMode && (!args.host || !args.project)) {
    process.stderr.write('ERROR: LIVE mode needs BOTH --host and --project\n');
    usage();
  }
  if (offlineMode && args.write && !args.writeOut) {
    process.stderr.write('ERROR: OFFLINE mode with --write also needs --write-out <dir>\n');
    usage();
  }
  if (liveMode && args.writeOut) {
    process.stderr.write('ERROR: --write-out only applies to OFFLINE mode (--reports-file)\n');
    usage();
  }

  let token = null;
  if (liveMode) {
    token = process.env.GITLAB_TOKEN || '';
    if (!token) {
      process.stderr.write('ERROR: GITLAB_TOKEN is required (and not set) for LIVE mode\n');
      process.exit(1);
    }
  }

  // PROJECT-DIRECTORY MEMBERSHIP CHECK (agent-core Task #605, Issue #595) --
  // LIVE mode only; OFFLINE mode names no --project at all, so there is
  // nothing to verify a directory against (and this file's own section-11
  // test, which never exercises LIVE mode, is therefore untouched by this
  // check -- see this file's own header, "THE RESIDUAL RISK NAMED ABOVE,
  // NOW CLOSED"). Verify every --transcripts-dir against --project's own
  // live web_url BEFORE any mining happens.
  if (liveMode) {
    const encodedProject = encodeURIComponent(args.project);
    let projectRes;
    try {
      projectRes = await apiCall('GET', args.host, `/projects/${encodedProject}`, token);
    } catch (e) {
      process.stderr.write(`ERROR: could not resolve --project's own canonical web_url: ${e.message}\n`);
      process.exit(1);
    }
    const expectedProjectWebUrl = projectRes.json && projectRes.json.web_url;
    if (!expectedProjectWebUrl) {
      process.stderr.write('ERROR: GET /projects/:id returned no web_url for --project\n');
      process.exit(1);
    }
    const dirCheck = verifyTranscriptsDirsBelongToProject(args.transcriptsDirs, expectedProjectWebUrl);
    if (!dirCheck.ok) {
      process.stderr.write(
        `ERROR: --transcripts-dir ${dirCheck.dir} carries GitLab MCP tool-result evidence of a DIFFERENT ` +
          `project (${dirCheck.foreignPrefix}), not --project's own (${dirCheck.expectedPrefix}) -- refusing ` +
          `to scan it. Evidence found: ${dirCheck.foreignUrl}\n`,
      );
      process.exit(1);
    }
    // Blocker 1, reviewer round 1 (MR !647): a zero-evidence directory must
    // never be indistinguishable, in this tool's own output, from one
    // genuinely cross-checked against live GitLab evidence.
    for (const line of describeTranscriptsDirEvidence(dirCheck.evidenceByDir)) process.stderr.write(line + '\n');
  }

  // --- source phase — reports are loaded and PARSED FIRST (#469): the
  // windows-file mining needs each report's own dispatches[] BEFORE any
  // mining happens, since a protected/unusable-window entry is excluded
  // from the windows-file rather than mapped after the fact.
  let rawReports;
  let sourceErrors = [];
  if (liveMode) {
    const loaded = await loadReportsLive(args.host, args.project, token, args.tasks);
    rawReports = loaded.reports;
    sourceErrors = loaded.errors;
  } else {
    rawReports = loadReportsOffline(args.reportsFile, args.tasks);
  }

  const errors = [...sourceErrors];
  const legacySkips = []; // #469 round 2, Finding 2 — named, counted, never fatal.
  const parsedReports = new Map(); // task iid -> parsed report (parseReport() shape)
  for (const raw of rawReports) {
    const pr = parseReport(raw, errors, legacySkips);
    if (pr) parsedReports.set(pr.task, pr);
  }
  for (const s of legacySkips) process.stderr.write(`NOTE: ${s}\n`);

  // --- windows-file build (#469) — one temp file, shared by every
  // mine-dispatch-tokens.cjs invocation below, cleaned up in `finally`.
  const windowsFile = buildWindowsFile(parsedReports);
  const windowsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backfill-dispatch-tokens-windows-'));
  const windowsFilePath = path.join(windowsDir, 'windows.json');
  fs.writeFileSync(windowsFilePath, JSON.stringify(windowsFile), 'utf8');

  let results;
  try {
    // --- mining phase (both modes), across every --transcripts-dir (#469
    // part E) ---
    const { allDispatches, allWindowed, unattributedTotal, sessionCount, unbucketedTotal, overlaps } = mineAllSessions(
      args.transcriptsDirs,
      windowsFilePath,
    );
    const taskGroups = buildTaskGroups(allDispatches); // DIAGNOSTIC ONLY — see this file's own header.
    const windowedMerged = mergeWindowed(allWindowed);

    for (const o of overlaps) {
      process.stderr.write(
        `NOTE: task #${o.task}: agent ${o.agentId} message at ${o.timestamp} matched more than one window — assigned to seq ${o.chosenSeq}, also matched seq(s) ${o.conflictSeqs.join(', ')}\n`,
      );
    }
    if (unbucketedTotal > 0) {
      process.stderr.write(`NOTE: ${unbucketedTotal} message(s) landed in no applicable window and were never folded into anything\n`);
    }

    // --- compute phase ---
    results = [];
    for (const pr of parsedReports.values()) {
      results.push(computeForReport(pr, windowedMerged, taskGroups));
    }

    let entriesMeasured = 0;
    let entriesNull = 0;
    let entriesProtected = 0;
    let entriesUnusableWindow = 0;
    let entriesProtectedUnusableWindow = 0;
    for (const r of results) {
      entriesMeasured += r.entries.length;
      // A protected entry (matched === null, see isCompleteSplit) is neither
      // "matched" nor "left null" — it was never touched at all — so it must
      // not fall into the `!e.matched` bucket, which null would otherwise
      // satisfy.
      entriesNull += r.entries.filter((e) => e.matched === false).length;
      entriesProtected += r.entries.filter((e) => e.protected).length;
      entriesUnusableWindow += r.unusableWindowCount;
      entriesProtectedUnusableWindow += r.protectedUnusableWindowCount;
      process.stdout.write(`TASK ${r.task}: ${JSON.stringify({ entries: r.entries, changed: r.changed })}\n`);
      if (r.protectedNotes) {
        for (const n of r.protectedNotes) process.stderr.write(`NOTE: task #${r.task}: ${n}\n`);
      }
    }

    // --- write phase (opt-in only) ---
    let notesUpdated = 0;
    let writeFailed = false;
    if (args.write) {
      for (const r of results) {
        if (!r.changed) {
          process.stdout.write(`SKIP TASK ${r.task}: no change (mined values already match the stored report)\n`);
          continue;
        }
        const outcome = liveMode
          ? await writeLive(args.host, args.project, token, r)
          : writeOffline(args.writeOut, r);
        if (outcome.ok) {
          notesUpdated++;
          process.stdout.write(
            liveMode
              ? `WROTE TASK ${r.task}: note ${r.noteId} updated, round-trip verified\n`
              : `WROTE TASK ${r.task}: ${outcome.filePath}\n`,
          );
        } else {
          writeFailed = true;
          process.stderr.write(`ERROR: task #${r.task}: write failed: ${outcome.reason}\n`);
        }
      }
    }

    process.stdout.write(
      `SUMMARY: tasks_covered=${results.length} dispatch_entries_measured=${entriesMeasured} ` +
        `entries_left_null=${entriesNull} entries_protected=${entriesProtected} ` +
        `entries_unusable_window=${entriesUnusableWindow} ` +
        `entries_protected_unusable_window=${entriesProtectedUnusableWindow} ` +
        `entries_skipped_legacy=${legacySkips.length} ` +
        `write=${Boolean(args.write)} ` +
        `notes_updated=${notesUpdated} sessions_scanned=${sessionCount} unattributed_agents=${unattributedTotal} ` +
        `unbucketed_messages=${unbucketedTotal}\n`,
    );

    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);
    if (errors.length > 0 || writeFailed) process.exit(1);
  } finally {
    try {
      fs.rmSync(windowsDir, { recursive: true, force: true });
    } catch {
      // best-effort temp cleanup — never mask the run's own real outcome
    }
  }
}

main().catch((e) => {
  process.stderr.write(`ERROR: ${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});
