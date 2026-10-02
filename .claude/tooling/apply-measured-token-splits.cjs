#!/usr/bin/env node
// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
// apply-measured-token-splits.cjs — writes a MEASURED (never averaged, never
// hand-typed) `dispatches[]` five-way token split onto an ALREADY-FINALIZED
// `kekrop-task-report/1` report, sourced from LOCAL Claude Code session
// transcripts via `tooling/mine-dispatch-tokens.cjs`.
//
// WHY THIS EXISTS (agent-core Task #542, Issue #537). Tasks #516/#518/#519/
// #520 each carry a `tokensUnavailable` reason asserting that the harness
// never provides the per-bucket token split — a claim Issue #537's own
// SETTLED section falsified by measurement: the complete five-way split for
// every one of those Tasks' dispatches was still sitting in local
// transcripts, minable by `mine-dispatch-tokens.cjs` in seconds. Writing that
// measured value back onto an ALREADY-FINALIZED report has NO shipped path,
// for ANY role, checked directly against the live tool set before this file
// was written:
//   - `report_patch_dispatch` refuses outright once `draft === false`
//     (`tools/report-patch-dispatch.cjs`'s own declared behaviour).
//   - `report_correct_dispatch_entry` only ever touches `role`/`kind`/
//     `model` — the six token-split fields are refused outright
//     (`tools/lib/report-schema.cjs`'s own `DISPATCH_ENTRY_CORRECTION_FIELDS`).
//   - `report_correct_mined_fields` only accepts `route`/`timing`/`review`/
//     `qa`/`pipelines`/`code` (`tools/lib/report-schema.cjs`'s own
//     `MINED_FIELDS`) — `dispatches[]` is not a mined top-level field, and a
//     `"dispatches[N].<field>"` key is refused as unrecognized.
//   - `tooling/backfill-dispatch-tokens.cjs` CAN write this, but its own
//     header marks it human-only — no agent session may invoke it directly.
//   - `tooling/apply-token-split-averages.cjs` (a sibling script in this
//     same family, never required or reused by this file — this script's
//     own MEASURED-value job needs none of its arithmetic) is deliberately
//     bound to COMPUTED AVERAGES, never a measurement — Task #508's own
//     one-time, explicitly-scoped user decision, and (Task #552, a SECOND,
//     separately named and separately bounded decision under Issue #537's
//     own closing pass) still never a general permission after either one:
//     each pass names its own population by iid, and a Task not named by
//     either decision is not a valid `--target` for that tool. THIS script
//     stays exactly what it always was regardless of either decision — a
//     MEASURED-value tool, never an averaging one; it is named here only
//     because an earlier reader of this header could otherwise mistake the
//     two scripts' roles for interchangeable.
// This script is the missing sibling: a MEASURED five-way split, sourced
// from the miner every other report-repair path in this family already
// treats as ground truth, written through the identical persist chokepoint.
//
// METHOD. For each `--target <iid>` (required, repeatable — this script
// never sweeps a project on its own, the same discipline
// `apply-token-split-averages.cjs`/`remine-report-fields.cjs` already use):
//   1. Read the report (must already be finalized — `draft === false`; a
//      still-draft report is out of this tool's scope, use
//      `report_append_dispatch`/`report_finalize` instead).
//   2. Build ONE combined windows-file object across every target's own
//      `dispatches[]` entries (`{seq, role, kind, started, ended}`, the exact
//      shape `mine-dispatch-tokens.cjs --all --windows-file` already
//      documents) — this is the SAME per-round attribution boundary a real
//      `dispatches[]` array already records, never re-derived.
//   3. Walk every `--transcripts-dir` (required, repeatable — the identical
//      REPEATABLE flag `backfill-dispatch-tokens.cjs`'s own #469 part E
//      already established), spawning `mine-dispatch-tokens.cjs --session
//      <path> --all --windows-file <combined>` on every top-level `*.jsonl`
//      session file (argv array via `spawnSync`, no shell — never a second
//      copy of the mining logic, never a hand-typed number). Every
//      `windowed` contribution the miner returns is summed into a
//      `task|seq` map (a resumed agentId can legitimately split across two
//      sessions after a compaction, the identical reason
//      `backfill-dispatch-tokens.cjs`'s own `mergeWindowed` sums rather than
//      picks one).
//   4. A dispatch entry the miner's own PARENT-SESSION notification could
//      not attribute at all (no `<role> · #<iid> · <subject>` label found —
//      `mine-dispatch-tokens.cjs`'s own `unattributed_agent_ids`) is not
//      simply given up on: this script re-mines that agentId's own whole-
//      transcript usage (`--agent-id <id>`) and checks whether its own
//      `[started, ended]` interval overlaps the UNRESOLVED report entry's
//      own declared window. A plain "exactly one overlap" rule is NOT
//      enough on its own — measured directly against this project's own
//      history: a genuine batch of near-simultaneous dispatches leaves
//      several candidates overlapping several distinct entries' windows at
//      once. So every (entry, candidate) pair across the WHOLE run is
//      scored by the gap between the entry's own declared `started` and the
//      candidate's own MEASURED `started`, and assigned nearest-gap-first,
//      one candidate to at most one entry (`resolveUnattributedEntriesJointly`'s
//      own header has the full account). An entry left unassigned after
//      that — no candidate ever overlapped it, or every overlapping
//      candidate was claimed by a nearer-matching entry — is left
//      UNRESOLVED and named, never guessed.
//   5. Every RESOLVED entry (windowed match, or the unique time-window
//      match) is checked against the same invariants a live measurement
//      already satisfies (`tokens === input+output+cache_read+cache_write`,
//      `cache_write_1h <= cache_write`) — a resolved value that fails either
//      check is treated as UNRESOLVED for this run, never forced through.
//      A resolved entry whose measured value already EQUALS the entry's own
//      currently-stored value (the ordinary case for an entry this script
//      has already fixed on an earlier run) is left untouched — no
//      redundant `corrections[]` entry for a value that would not actually
//      change.
//   6. AN ALREADY-COMPLETE entry (`tools/lib/token-split-completeness.cjs`'s
//      own `isCompleteSplit()` — the SAME shared predicate
//      `backfill-dispatch-tokens.cjs` uses to PROTECT such an entry
//      unconditionally, Task #466) is never silently overwritten here either
//      (agent-core Task #549, reviewer-found on Task #545's own run: this
//      script used to overwrite one on sight, with nothing recording that
//      the difference from `backfill-dispatch-tokens.cjs`'s own blanket
//      protection was intentional). A RESOLVED entry (step 5) whose own
//      stored value is already a complete split, and whose measured value
//      genuinely differs from it, is refused rather than written UNLESS its
//      Task is named in `--allow-overwrite <iid>` (below) — see that flag's
//      own description for what the refusal names and what the explicit
//      authorization then does.
//   7. Every entry this run actually changes is folded into ONE
//      `corrections[]` entry per report — `{at, reason, fields}`, the exact
//      shape `applyMinedFieldsCorrection`/`applyTokenSplitAverageCorrection`
//      already use — naming, per seq, the measurement's own source (session
//      id + agentId) and what the superseded value was (`null` or a named
//      prior value). Where step 6's own overwrite happened (`--allow-
//      overwrite` was given and used), the SAME reason ALSO carries a
//      computed conservation result per group of entries sharing a resumed
//      session's own agentId — never asserted, never left to a human
//      re-adding sums by hand: every TOKEN_FIELDS total across the group's
//      OLD stored values (0 for an entry that was previously unmeasured) is
//      compared against the SAME total across the group's NEW measured
//      values, and the reason states, in words a later reader can grep for,
//      whether that comparison came out CONSERVING (the totals match
//      exactly — the shape Task #545's own two overwrites both had) or NOT
//      CONSERVING (they do not — not itself a refusal, since a genuinely
//      wrong stored value need not conserve anything, but a fact recorded
//      distinctly rather than folded silently into the conserving case). If
//      the report also carries a non-empty `tokensUnavailable` string AND
//      this run wrote at least one entry, that claim is cleared to `null` in
//      the SAME correction, with the correction's own `reason` quoting what
//      it said and why it no longer holds — the superseded claim is
//      retained in the correction record, only its status as the report's
//      live answer is removed (Task #542's own explicit instruction).
//   8. `--mark-unresolved <iid>=<reason>` (agent-core Task #545, Issue #537
//      suggestion 2/3's residual — the "MIXED report" case: some entries
//      recoverable this run, some genuinely not). AFTER step 6 above has
//      already written back every entry this run's own mining COULD
//      resolve, a Task named here whose `dispatches[]` STILL carries at
//      least one entry `isEntryUnmeasured` names — all-null, OR the LEGACY
//      SCALAR-ONLY shape widened in by agent-core Task #550 (see that
//      function's own header) — gets its report's OWN `tokensUnavailable`
//      field set to the caller-supplied `<reason>` — a single report-level
//      string, never a per-entry one (`report-schema.cjs`'s own
//      `validateTokenSplitPresence` header: "a recorded reason covers EVERY
//      unmeasured entry at once ... this stays a single report-level field
//      rather than a per-entry one"), so ALL still-unmeasured entries on
//      that report are covered by the one value, whatever their own
//      individual cause. `<reason>` MUST be one of
//      `tools/lib/token-split-reason.cjs`'s own closed set — this script
//      NEVER chooses the value itself, the identical restraint
//      `tools/lib/token-split-resolve.cjs`'s own header states for why a
//      LIVE `report_finalize` call never picks `ATTRIBUTION_UNRESOLVABLE`
//      on its own: telling `TRANSCRIPT_GONE`/`DISPATCH_INTERRUPTED_UNREADABLE`
//      apart from `ATTRIBUTION_UNRESOLVABLE` needs secondary, out-of-band
//      correlation (e.g. grepping local sub-agent transcripts for the
//      Task's own branch name) that only a human investigator performs —
//      the same reasoning `tooling/restore-missing-dispatches.cjs`'s own
//      `--mark-unavailable` flag already applies to the sibling
//      `dispatchesUnavailable` field. A report whose mining pass leaves
//      ZERO entries unmeasured ignores this flag outright (nothing to
//      mark, never an error); a report that already carries a DIFFERENT
//      non-empty `tokensUnavailable` value refuses the whole target rather
//      than silently overwriting it, mirroring `--mark-unavailable`'s own
//      refusal for that field. Folded into the SAME `corrections[]` entry
//      step 6 would otherwise write for that report when both apply in one
//      run (never a second, competing correction); a report with nothing
//      recoverable at all still gets its own dedicated correction entry
//      when only this flag applies to it.
//
// REUSE, NEVER A SECOND IMPLEMENTATION — the identical pattern
// `apply-token-split-averages.cjs`'s own header already states: credential
// resolution (`architect.pat`, falling back to `agent.pat`, NO WIDER — the
// #491 precedent) and the GitLab client are `gitlab.cjs`'s own
// `createClient()` — the SAME client the MCP server itself uses. Report
// discovery (`listNotes` + `findReportNote`) and the persisted document
// shape (`persistReport`, the ONE chokepoint every report write goes
// through, agent-core Task #486) are the exact same `tools/lib/` functions
// every sibling script in this family already uses. The mining itself is
// NEVER re-implemented — every number this script ever writes came out of
// `mine-dispatch-tokens.cjs`'s own stdout, parsed as JSON, nothing computed
// or rounded here the way the averages script's own arithmetic mean is.
//
// ENDPOINTS REACHED — never a literal URL built in THIS file; every one goes
// through `gitlab.cjs`/`notes.cjs`/`report-persist.cjs`'s own already-built
// REST calls: `GET /projects/:id/issues/:iid/notes` (paginated, `listNotes`,
// locates each target report note), `PUT /projects/:id/issues/:iid/notes/:noteId`
// (`persistReport`'s own `updateNote`), `GET /projects/:id/issues/:iid/notes/:noteId`
// (the SAME call's own post-write verify read).
//
// DRY-RUN IS THE DEFAULT — the identical discipline every sibling script in
// this family uses. Neither mode writes anything without an explicit
// `--write`; a dry run still performs every read and every mining subprocess
// call needed to compute and validate the result. `--write` persists one
// report at a time and HARD-STOPS on the first write-verify failure, exactly
// like `remine-report-fields.cjs`/`apply-token-split-averages.cjs`.
//
// CREDENTIALS — `architect.pat`, falling back to `agent.pat`, NO WIDER (same
// reasoning as every sibling script's own header: a Coder identity does not
// hold edit rights on a report note authored under the Architect identity,
// and this family deliberately never tries every role's credential in
// turn). Token never accepted as a CLI argument, never printed, never
// written to --log/--out.
//
// WHO RUNS THIS: the Architect, not a dispatched Coder session — it resolves
// `architect.pat`, and this whole family is the Architect's own
// report-repair tier (`remine-report-fields.cjs`'s own header already states
// this). A Coder session may run this in DRY-RUN only, as proof the plan is
// correct, expecting credential resolution to refuse it outright if no
// `architect.pat`/`agent.pat` is reachable from its own identity.
//
// Node built-ins plus this repository's own tooling/mcp-gitlab/ library
// modules only — no npm dependency, no second GitLab client.
//
// Usage:
//   node tooling/apply-measured-token-splits.cjs --host <base-url> \
//     --project <path-or-id> --target <iid> [--target <iid> ...] \
//     --transcripts-dir <dir> [--transcripts-dir <dir> ...] \
//     [--mark-unresolved <iid>=<reason> [--mark-unresolved <iid>=<reason> ...]] \
//     [--allow-overwrite <iid> [--allow-overwrite <iid> ...]] \
//     [--write] [--out <path>] [--log <path>] [--secrets-dir <path>]
//
// Flags:
//   --host <base-url>       REQUIRED. GitLab base URL, e.g. http://localhost:8929.
//   --project <path-or-id>  REQUIRED. The project to read/write reports on.
//   --target <iid>          REQUIRED, repeatable. One Task iid this run is
//                            authorized to write a measured split onto. A
//                            target whose report is not finalized, or that
//                            carries no report note at all, is skipped and
//                            named, never forced.
//   --transcripts-dir <dir> REQUIRED, repeatable. A directory of top-level
//                            `*.jsonl` Claude Code session transcripts (each
//                            with an optional sibling `<session-id>/subagents/`
//                            directory) to mine — the same shape
//                            `backfill-dispatch-tokens.cjs`'s own
//                            `--transcripts-dir` already takes.
//   --mark-unresolved <iid>=<reason>
//                            OPTIONAL, repeatable (Task #545). AFTER this
//                            run's own mining has resolved everything it
//                            can for Task <iid>, record why whatever
//                            `dispatches[]` entries `isEntryUnmeasured`
//                            still names — an all-null split, OR the legacy
//                            scalar-only shape (Task #550) — could not be
//                            recovered. <iid> MUST
//                            already be one of this run's own --target
//                            values. <reason> MUST be one of
//                            tools/lib/token-split-reason.cjs's own closed
//                            set, on the wire (e.g. "transcript-gone",
//                            "dispatch-interrupted-unreadable",
//                            "attribution-unresolvable" — "no-dispatches"
//                            is never applicable here, since a target this
//                            script even considers already has at least one
//                            dispatches[] entry). Writes the report's own
//                            single `tokensUnavailable` field — covering
//                            EVERY still-unmeasured entry on that report at
//                            once, never only one named seq — never chosen
//                            by this script itself; see this file's own
//                            header, point 7, for why that choice is always
//                            the caller's. A no-op (never an error) when
//                            this run's mining already resolved every
//                            entry for that Task; a hard refusal for that
//                            one target (never a silent overwrite) when the
//                            report already carries a DIFFERENT non-empty
//                            tokensUnavailable value.
//   --allow-overwrite <iid> OPTIONAL, repeatable (agent-core Task #549).
//                            Without this flag, a RESOLVED entry whose own
//                            stored value is ALREADY a complete six-field
//                            split (`tools/lib/token-split-completeness.cjs`'s
//                            own `isCompleteSplit()` — the same predicate
//                            `backfill-dispatch-tokens.cjs` uses to PROTECT
//                            such an entry unconditionally) is never written
//                            even when this run's own mining genuinely
//                            disagrees with it: the WHOLE target is refused,
//                            naming every such seq and its currently stored
//                            value, never partially applied and never
//                            silently overwritten. <iid> MUST already be one
//                            of this run's own --target values. Passing it
//                            authorizes overwriting EVERY already-complete
//                            entry this run resolves for that one Task — this
//                            script does not ask which seq, since the
//                            resumed-session redistribution this flag exists
//                            for (Task #545: a whole sub-session's usage
//                            wrongly folded into its own first round) always
//                            touches every entry sharing that session's own
//                            agentId together. Once authorized, the write
//                            proceeds regardless of whether the corrected
//                            values actually conserve the superseded total —
//                            see this file's own header, point 7, for what
//                            gets recorded either way; this flag is never
//                            itself a correctness check, only a considered
//                            "yes, overwrite this Task's stored values" from
//                            the caller.
//   --write                 Explicit write-pass flag. Absent: dry-run.
//   --out <path>            Where the machine-readable per-task plan/result
//                            is written (JSON). Default: a FRESH directory
//                            OUTSIDE the repository working tree
//                            (`fs.mkdtempSync(path.join(os.tmpdir(),
//                            'apply-measured-token-splits-'))`, the same
//                            idiom every sibling script in this family uses,
//                            per core/field-notes.md §13), holding
//                            apply-measured-token-splits.out.json.
//   --log <path>            Durable per-write record, flushed BEFORE each
//                            live write is attempted. Default: the SAME
//                            fresh scratch directory --out defaults into,
//                            holding apply-measured-token-splits.log.json.
//   --secrets-dir <path>    TEST-ONLY escape hatch, passed straight through
//                            to gitlab.cjs's own createClient().
//
// Classified architect-only, Task #547 -- narrowed from agent-facing (Task
// #542 — Issue #537's tokensUnavailable-false-claim repair): this is a
// WRITE-capable report-repair tool and must run only from the Architect's
// own interactive, main-checkout session, never from a dispatched
// sub-session's isolated worktree. Same architect.pat/agent.pat resolution
// as report-schema-normalize.cjs/remine-report-fields.cjs/
// apply-token-split-averages.cjs; not wired into any CI job or role's
// routine duties.
//
// PROJECT-DIRECTORY SPAN GUARD (agent-core Task #601, Issue #595 — auditing
// the SAME bare-Task-iid cross-project join agent-core Task #600 fixed in
// tools/lib/token-split-resolve.cjs, for every other tool that walks local
// Claude Code session transcripts). PHASE 1's own `windowedByTaskSeq` match
// (mergeWindowedContribution/classifyByWindow above) is keyed by bare Task
// iid+seq, via mine-dispatch-tokens.cjs's own `--windows-file` -- unique
// only WITHIN one GitLab project, exactly the premise #600 measured false
// (agent-core Task #320 and kekrop-framework-back Task #320 both existing
// on the SAME machine, at once, with overlapping numbering). This tool's
// own REQUIRED, REPEATABLE --transcripts-dir already differs from
// token-split-resolve.cjs's own PRE-#600 defect in one load-bearing way --
// there is no default/automatic discovery of ~/.claude/projects anywhere in
// this file (no os.homedir() call exists here), every directory scanned is
// one an Architect explicitly named -- but an explicit argument alone does
// not by itself rule out an operator naming a directory that genuinely
// belongs to a DIFFERENT GitLab project than --project. distinctProject
// DirsForWindowed() therefore reuses #600's own rule verbatim: a (task,
// seq) match whose contributions trace back to more than one distinct
// --transcripts-dir is never finalized from PHASE 1 -- it falls through to
// PHASE 2 instead, deferring rather than pooling a pair of directories this
// tool cannot tell "one project split across directories" apart from "two
// different projects colliding on this iid".
//
// PROJECT-DIRECTORY MEMBERSHIP CHECK (agent-core Task #605, Issue #595) --
// the residual gap the paragraph above admits and this Task closes: a
// SINGLE --transcripts-dir belonging wholly to a DIFFERENT GitLab project
// has span 1, so the guard above never compares it against anything and
// never fires. main() now verifies every --transcripts-dir against
// --project's own live web_url before any mining happens -- see
// tools/lib/transcripts-dir-project-check.cjs's own header for the
// verification mechanism and, just as important, what it does NOT prove.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const { createClient, GitlabTokenError } = require(path.join(__dirname, 'mcp-gitlab', 'gitlab.cjs'));
const { listNotes } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'notes.cjs'));
const { verifyTranscriptsDirsBelongToProject, describeTranscriptsDirEvidence } = require(
  path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'transcripts-dir-project-check.cjs'),
);
const {
  findReportNote,
  TOKEN_FIELDS,
  nowIso,
} = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));
const { validateFinalizedReport } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'report-schema-store.cjs',
));
const { persistReport } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-persist.cjs'));
const { isKnownTokenSplitUnmeasurableReason } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'token-split-reason.cjs',
));
const { isUsableWindow } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'window-usability.cjs'));
const { isCompleteSplit, isLegacyScalarOnly } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'token-split-completeness.cjs',
));

const MINE_SCRIPT = path.join(__dirname, 'mine-dispatch-tokens.cjs');
const DEFAULT_OUT_FILE = 'apply-measured-token-splits.out.json';
const DEFAULT_LOG_FILE = 'apply-measured-token-splits.log.json';

// The default --out/--log location — a FRESH directory OUTSIDE the
// repository working tree (core/field-notes.md §13), the same
// os.tmpdir()+fs.mkdtempSync idiom every sibling script in this family
// already uses. Lazily created and memoized — see
// apply-token-split-averages.cjs's own scratchDir() for the full reasoning.
let scratchDirCache = null;
function scratchDir() {
  if (!scratchDirCache) {
    scratchDirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-measured-token-splits-'));
  }
  return scratchDirCache;
}

// ---------------------------------------------------------------------
// Credentials — architect.pat, falling back to agent.pat, NO WIDER. See
// this file's own header.
// ---------------------------------------------------------------------

function resolveClient(host, secretsDir) {
  for (const role of ['architect', 'agent']) {
    try {
      return createClient({ host, role, secretsDir });
    } catch (e) {
      if (!(e instanceof GitlabTokenError)) throw e;
    }
  }
  throw new Error(
    'no GitLab PAT file found for role "architect" or "agent" — this script deliberately never falls back to ' +
      'coder.pat or any other role',
  );
}

// ---------------------------------------------------------------------
// Pure helpers — no network, no subprocess, exported for testing.
// ---------------------------------------------------------------------

/** Picks the six token-split fields off a dispatches[] entry, absent -> null. */
function pickTokenFields(entry) {
  const out = {};
  for (const f of TOKEN_FIELDS) out[f] = entry && entry[f] !== undefined ? entry[f] : null;
  return out;
}

/** Whether `values` (an object carrying the six TOKEN_FIELDS) is internally consistent. */
function validateTokenSplitInvariants(values) {
  for (const f of TOKEN_FIELDS) {
    if (typeof values[f] !== 'number' || !Number.isFinite(values[f])) {
      return { ok: false, reason: `"${f}" is not a finite number: ${JSON.stringify(values[f])}` };
    }
  }
  const expectedTokens = values.input + values.output + values.cache_read + values.cache_write;
  if (values.tokens !== expectedTokens) {
    return { ok: false, reason: `tokens (${values.tokens}) !== input+output+cache_read+cache_write (${expectedTokens})` };
  }
  if (values.cache_write_1h > values.cache_write) {
    return { ok: false, reason: `cache_write_1h (${values.cache_write_1h}) exceeds cache_write (${values.cache_write})` };
  }
  return { ok: true };
}

/** Whether `entry`'s own six stored token fields already equal `values`. */
function sameSplit(entry, values) {
  return TOKEN_FIELDS.every((f) => (entry && entry[f] !== undefined ? entry[f] : null) === values[f]);
}

/**
 * Builds this report's own windows-file contribution — `mine-dispatch-
 * tokens.cjs --windows-file`'s exact per-Task array shape
 * (`{seq, role, kind, started, ended, excluded}`) — straight from
 * `dispatches[]`. An entry missing `started`/`role`/`kind` (should not occur
 * on an already-finalized report, but never assumed) is skipped rather than
 * sent as a malformed window.
 *
 * `excluded` (agent-core Task #545 rework round 1 — see `tools/lib/window-
 * usability.cjs`'s own header for the full account): an entry whose own
 * window `isUsableWindow()` rejects — today, only a zero-length `autoClosed`
 * sweep artifact — is still SENT, so it still cuts its neighbours' own
 * boundaries correctly, but marked `excluded: true` so mine-dispatch-
 * tokens.cjs's own half-open partition walk never lets it absorb a
 * neighbouring or trailing message as if it were a real completed dispatch.
 * Before this fix, EVERY window this function built was implicitly
 * `excluded: false` — a zero-length window, being routinely the LAST window
 * in its own (role, kind) partition, absorbed every trailing message in the
 * transcript, producing a real, non-zero, entirely plausible-looking token
 * count for a round that never actually ran a sub-agent process at all.
 * Measured directly against this project's own 15-mixed-report population:
 * seven such entries (#450 seq6, #451 seq5, #454 seq8, #456 seq4, #457
 * seq6, #458 seq4, #463 seq2) each produced exactly this shape of false
 * positive before this fix, and correctly resolve to UNRESOLVED after it —
 * see `docs/residual-token-split-repair-run.md`'s own corrected account.
 */
function buildWindowsForReport(report) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  return dispatches
    .filter((d) => typeof d.started === 'string' && typeof d.role === 'string' && typeof d.kind === 'string' && Number.isInteger(d.seq))
    .map((d) => ({
      seq: d.seq,
      role: d.role,
      kind: d.kind,
      started: d.started,
      ended: typeof d.ended === 'string' ? d.ended : null,
      excluded: !isUsableWindow(d),
    }));
}

/** Builds the COMBINED windows-file object mine-dispatch-tokens.cjs expects, across every target. */
function buildWindowsFileObject(reportsByIid) {
  const out = {};
  for (const [iid, found] of reportsByIid.entries()) {
    const windows = buildWindowsForReport(found.report);
    if (windows.length > 0) out[String(iid)] = windows;
  }
  return out;
}

/**
 * Folds ONE `mine-dispatch-tokens.cjs --all --windows-file` `windowed`
 * contribution into `map` (mutated in place), keyed by `"<task>|<seq>"` —
 * SUMMED across however many agentIds/sessions contribute to the same
 * (task, seq), the identical reasoning `backfill-dispatch-tokens.cjs`'s own
 * `mergeWindowed` already applies (a resumed agentId can legitimately split
 * across two sessions after a compaction). `tokens` is left uncomputed here
 * — see `finalizeWindowedMap` below, called once after every contribution
 * has been folded in, so a sum-in-progress is never read as a final value.
 *
 * Each provenance entry also carries its own `transcriptsDir` (agent-core
 * Task #601, reusing Task #600's own rule verbatim). This match is keyed by
 * bare Task iid (`w.task`, via `windowsFile`'s own `--windows-file` keying
 * in `mine-dispatch-tokens.cjs`) — unique only WITHIN one GitLab project,
 * exactly the premise #600 found false for `token-split-resolve.cjs`'s own
 * pre-fix journal/transcript joins. `distinctProjectDirsForWindowed()` below
 * is the caller's own hook to refuse a `(task, seq)` whose contributions
 * trace back to more than one distinct `--transcripts-dir`, the identical
 * "PROJECT-DIRECTORY SPAN" guard #600 added to that module's own steps 1/2.
 */
function mergeWindowedContribution(map, w, sessionId, transcriptsDir) {
  const key = `${w.task}|${w.seq}`;
  if (!map.has(key)) {
    map.set(key, { values: { input: 0, output: 0, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 0 }, provenance: [] });
  }
  const acc = map.get(key);
  acc.values.input += w.input;
  acc.values.output += w.output;
  acc.values.cache_read += w.cache_read;
  acc.values.cache_write += w.cache_write;
  acc.values.cache_write_1h += w.cache_write_1h;
  acc.provenance.push({ sessionId, agentId: w.agentId, transcriptsDir });
}

/**
 * PROJECT-DIRECTORY SPAN GUARD (agent-core Task #601/#600) — the Set of
 * distinct `transcriptsDir` values a `windowedByTaskSeq` accumulator's own
 * `provenance` traces back to. A `size` greater than 1 means this
 * `(task, seq)`'s own bare-iid match cannot be trusted: exactly the shape
 * two different GitLab projects' own transcripts coincidentally sharing a
 * Task iid+seq would produce, indistinguishable from a single project's own
 * transcripts legitimately split across directories (its own checkout path
 * changed — see `backfill-dispatch-tokens.cjs`'s own "REPEATABLE
 * --transcripts-dir" header section) without a stronger signal than the
 * bare match itself. `classifyByWindow()` below refuses to finalize a
 * decision from an accumulator whose `size` here is greater than 1 — the
 * entry falls through to PHASE 2 (the unattributed-candidate joint match)
 * instead, never silently pooled.
 */
function distinctProjectDirsForWindowed(acc) {
  return new Set((acc && Array.isArray(acc.provenance) ? acc.provenance : []).map((p) => p.transcriptsDir));
}

/** Recomputes `tokens` as the sum of the four stored fields for every entry of `map`, in place. */
function finalizeWindowedMap(map) {
  for (const acc of map.values()) {
    acc.values.tokens = acc.values.input + acc.values.output + acc.values.cache_read + acc.values.cache_write;
  }
  return map;
}

/** True when [aStart,aEnd] and [bStart,bEnd] (ISO8601 strings) overlap at all. Never throws on a bad string — returns false instead. */
function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
  if (!aStart || !aEnd || !bStart || !bEnd) return false;
  const as = Date.parse(aStart);
  const ae = Date.parse(aEnd);
  const bs = Date.parse(bStart);
  const be = Date.parse(bEnd);
  if ([as, ae, bs, be].some((n) => Number.isNaN(n))) return false;
  return as <= be && bs <= ae;
}

/** A candidate's own dedup key — one candidate agent transcript is matched to at most one report entry per run. */
function candidateKey(c) {
  return `${c.sessionId}|${c.agentId}`;
}

/**
 * The set of session ids that already contributed at least one ATTRIBUTED
 * (`windowed`) dispatch for `iid` — the strong prior a bare time-window
 * overlap alone cannot see. Measured empirically against this project's own
 * live history (agent-core Task #542): pooling EVERY unattributed candidate
 * across a whole `--transcripts-dir` sweep (132 sessions, 370 candidates)
 * made three genuinely resolvable entries look ambiguous purely because
 * OTHER, wholly unrelated Tasks happened to dispatch sub-agents in the same
 * broad time-of-day window on a different session — while the correct
 * candidate, in every one of those three cases, sat in the SAME session that
 * had already supplied one of this exact Task's own attributed entries.
 */
function knownSessionsForTask(windowedByTaskSeq, iid) {
  const sessions = new Set();
  const prefix = `${iid}|`;
  for (const [key, acc] of windowedByTaskSeq.entries()) {
    if (!key.startsWith(prefix)) continue;
    for (const p of acc.provenance) sessions.add(p.sessionId);
  }
  return sessions;
}

/**
 * Finalizes ONE entry's decision once a candidate token-split `values`
 * object has been chosen (windowed match or joint-assignment match alike) —
 * the invariant check and the "already correct, nothing to write" check are
 * identical either way, so this is the single place both resolution paths
 * below converge on.
 *
 * OVERWRITE GUARD (agent-core Task #549, reviewer-found on Task #545's own
 * run). An entry whose own STORED value is already a complete six-field
 * split (`isCompleteSplit()`, `tools/lib/token-split-completeness.cjs`'s own
 * shared predicate — the identical check `backfill-dispatch-tokens.cjs`
 * uses to PROTECT such an entry unconditionally, Task #466) and whose
 * measured value genuinely differs is never silently written: without
 * `allowOverwrite` (this run's own `--allow-overwrite <iid>` for this
 * entry's Task) it comes back `status: 'refusedOverwrite'`, naming the
 * entry's own currently stored value (`from`) so the caller can refuse the
 * whole target and name exactly what it would have overwritten — never
 * decided per-field, never guessed. `allowOverwrite` true turns this into an
 * ordinary `toWrite`, marked `overwrite: true` so `applyMeasuredSplitCorrection`
 * knows to run and record the conservation check this file's own header,
 * point 7, describes.
 */
function finalizeDecision(entry, values, via, provenance, allowOverwrite) {
  const invariant = validateTokenSplitInvariants(values);
  if (!invariant.ok) {
    return { status: 'unresolved', reason: `measured split failed invariant check: ${invariant.reason}` };
  }
  if (sameSplit(entry, values)) {
    return { status: 'alreadyCorrect', values };
  }
  if (isCompleteSplit(entry)) {
    if (!allowOverwrite) {
      return { status: 'refusedOverwrite', from: pickTokenFields(entry), via, provenance };
    }
    return { status: 'toWrite', values, from: pickTokenFields(entry), via, provenance, overwrite: true };
  }
  return { status: 'toWrite', values, from: pickTokenFields(entry), via, provenance };
}

/**
 * PHASE 1 — resolves every `dispatches[]` entry of `report` that already has
 * an ATTRIBUTED `windowed` match (an unambiguous, per-entry decision — no
 * joint reasoning needed). Every entry with NO windowed match is instead
 * returned as a `pending` descriptor (`{iid, seq, entry}`), to be resolved
 * in PHASE 2 (`resolveUnattributedEntriesJointly`) — see that function's own
 * header for why an unattributed match can never be decided per-entry in
 * isolation. Returns `{bySeq, pending}`. `allowOverwrite` (agent-core Task
 * #549) is this ONE Task's own `--allow-overwrite` bit, forwarded verbatim
 * into every `finalizeDecision` call this function makes and stashed on
 * every `pending` descriptor so PHASE 2 below can apply the identical
 * per-Task authorization to a match it resolves later.
 */
function classifyByWindow(report, iid, windowedByTaskSeq, allowOverwrite) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  const bySeq = new Map();
  const pending = [];

  for (const entry of dispatches) {
    const key = `${iid}|${entry.seq}`;
    const windowed = windowedByTaskSeq.get(key);
    if (!windowed) {
      pending.push({ iid, seq: entry.seq, entry, allowOverwrite: Boolean(allowOverwrite) });
      continue;
    }
    // PROJECT-DIRECTORY SPAN GUARD (agent-core Task #601/#600) — see
    // distinctProjectDirsForWindowed()'s own header. A windowed match whose
    // own contributions trace back to more than one --transcripts-dir is
    // never finalized here: it falls through to PHASE 2 instead, exactly
    // like an entry with no windowed match at all, rather than trusting a
    // bare Task-iid+seq join pooled across directories that may belong to
    // different GitLab projects.
    if (distinctProjectDirsForWindowed(windowed).size > 1) {
      pending.push({ iid, seq: entry.seq, entry, allowOverwrite: Boolean(allowOverwrite) });
      continue;
    }
    bySeq.set(entry.seq, finalizeDecision(entry, windowed.values, 'windowed', windowed.provenance, allowOverwrite));
  }

  return { bySeq, pending };
}

/**
 * Every (pending entry, overlapping candidate) pair across the WHOLE run —
 * never per-report, never per-Task — scored by `gap`: the absolute
 * difference between the entry's own declared `started` (the dispatch
 * notification's timestamp) and the candidate's own MEASURED `started` (the
 * sub-agent process's actual startup instant). For each entry INDEPENDENTLY,
 * candidates are first restricted to `knownSessionsForTask` (see that
 * function's own header); the FULL, unscoped pool is used instead ONLY when
 * that scoped restriction overlaps NOTHING for this particular entry —
 * measured directly against this project's own history (agent-core Task
 * #542): a Task whose EVERY attributed entry happens to sit in a later
 * "rework batch" session never learns its own EARLIER "initial batch"
 * session is also its own, so the narrow scope alone would wrongly starve
 * that one entry — falling back per-entry (never once for the whole run)
 * keeps the tight scope's disambiguating power for every other entry
 * unaffected.
 */
function collectUnattributedPairs(pending, candidatePool, knownSessionsByIid) {
  const pairs = [];
  for (const p of pending) {
    const known = (knownSessionsByIid && knownSessionsByIid.get(p.iid)) || new Set();
    const scopedPool = known.size > 0 ? candidatePool.filter((c) => known.has(c.sessionId)) : [];
    const scopedOverlaps = scopedPool.filter((c) => intervalsOverlap(p.entry.started, p.entry.ended, c.started, c.ended));
    const overlapping =
      scopedOverlaps.length > 0
        ? scopedOverlaps
        : candidatePool.filter((c) => intervalsOverlap(p.entry.started, p.entry.ended, c.started, c.ended));
    for (const c of overlapping) {
      pairs.push({
        entryKey: `${p.iid}|${p.seq}`,
        candidateKey: candidateKey(c),
        candidate: c,
        gap: Math.abs(Date.parse(p.entry.started) - Date.parse(c.started)),
      });
    }
  }
  return pairs;
}

/**
 * Greedy nearest-gap assignment: sort every (entry, candidate) pair
 * ascending by `gap`, then walk the list claiming the first pair for any
 * entry/candidate not already claimed — the standard heuristic for "match
 * the closest pairs first, then work outward" one-to-one assignment.
 * Deliberately NOT a globally-optimal (Hungarian-algorithm) assignment: the
 * greedy answer already reproduces this project's own measured ground truth
 * (Task #542's own verification run, three simultaneously-ambiguous entries,
 * three candidates, resolved correctly) at a fraction of the complexity, and
 * a case where greedy and optimal genuinely disagree is not something this
 * run's own evidence has ever produced. Returns a Map `entryKey ->` the
 * winning pair (never bare values — the caller still needs `.candidate`).
 *
 * AN EXACT `gap` TIE IS NOT A DELIBERATE RULE — worth stating plainly rather
 * than leaving a future reader to assume otherwise: `Array.prototype.sort`
 * is stable, so two pairs with the IDENTICAL gap keep their original
 * (entry-then-candidate enumeration) order, and the first one wins by
 * insertion order alone, not by any judgement this function makes about
 * which is the better match. Millisecond-resolution timestamps make a
 * genuine tie practically unreachable in this script's own real data, which
 * is why this is left as-is rather than given an explicit "top-two gaps
 * equal -> unresolved" rule of its own (MR !578 review round 1, thread 2 —
 * non-blocking).
 */
function greedyAssign(pairs) {
  const sorted = pairs.slice().sort((a, b) => a.gap - b.gap);
  const usedEntries = new Set();
  const usedCandidates = new Set();
  const assignment = new Map();
  for (const p of sorted) {
    if (usedEntries.has(p.entryKey) || usedCandidates.has(p.candidateKey)) continue;
    usedEntries.add(p.entryKey);
    usedCandidates.add(p.candidateKey);
    assignment.set(p.entryKey, p);
  }
  return assignment;
}

/**
 * PHASE 2 — resolves every entry `classifyByWindow` could not attribute via
 * a parent-session notification, JOINTLY across every target in this run
 * (never independently per entry, and never independently per report).
 * WHY JOINT, NOT PER-ENTRY (the empirical finding this function exists to
 * act on, agent-core Task #542): a genuine batch of near-simultaneous
 * dispatches leaves MULTIPLE unattributed candidates overlapping MULTIPLE
 * distinct entries' windows at once — plain interval overlap cannot tell
 * them apart on its own, since the SAME three candidates were each found to
 * overlap all THREE of this project's own three genuinely-ambiguous
 * entries. What does distinguish them is each candidate's own measured
 * `started` (the sub-agent process's actual startup instant), which lags
 * its own dispatch notification's `started` by a short, small delay — close
 * for the TRUE match, far for every other overlapping one. Scoring every
 * pair by that gap and assigning nearest-first (`greedyAssign`) reproduces
 * the correct three-way assignment exactly, where a per-entry "exactly one
 * overlap or refuse" rule could only ever report a false ambiguity.
 * Returns a Map `"<iid>|<seq>" -> decision`, covering every `pending` entry
 * (assigned and unassigned alike).
 */
function resolveUnattributedEntriesJointly(pending, candidatePool, knownSessionsByIid) {
  const pairs = collectUnattributedPairs(pending, candidatePool, knownSessionsByIid);
  const assignment = greedyAssign(pairs);
  const overlappedEntryKeys = new Set(pairs.map((p) => p.entryKey));
  const resultBySeqKey = new Map();

  for (const p of pending) {
    const entryKey = `${p.iid}|${p.seq}`;
    const assigned = assignment.get(entryKey);
    if (!assigned) {
      const reason = overlappedEntryKeys.has(entryKey)
        ? "candidate(s) overlapped this entry's window but were each claimed by a nearer-matching entry in the same joint resolution"
        : "no unattributed candidate transcript overlaps this entry's [started, ended] window";
      resultBySeqKey.set(entryKey, { status: 'unresolved', reason });
      continue;
    }
    const c = assigned.candidate;
    resultBySeqKey.set(
      entryKey,
      finalizeDecision(p.entry, c.values, 'unattributed-time-match', { sessionId: c.sessionId, agentId: c.agentId }, p.allowOverwrite),
    );
  }

  return resultBySeqKey;
}

/**
 * The full two-phase resolution, across every target report in this run —
 * see `classifyByWindow` (phase 1) and `resolveUnattributedEntriesJointly`
 * (phase 2) for why phase 2 must run JOINTLY, after every report's own
 * phase 1 has already run, rather than per-report. Returns a Map
 * `iid -> Map(seq -> decision)`. `allowOverwriteIids` (agent-core Task #549,
 * OPTIONAL — defaults to an empty Set, so an existing caller passing only
 * three arguments keeps its old, no-overwrite-ever behaviour unchanged) is
 * the Set of Task iids this run's own `--allow-overwrite` named.
 */
function resolveAllTargets(reportsByIid, windowedByTaskSeq, candidatePool, allowOverwriteIids) {
  const allowOverwrite = allowOverwriteIids || new Set();
  const bySeqByIid = new Map();
  const knownSessionsByIid = new Map();
  const allPending = [];

  for (const [iid, found] of reportsByIid.entries()) {
    const { bySeq, pending } = classifyByWindow(found.report, iid, windowedByTaskSeq, allowOverwrite.has(iid));
    bySeqByIid.set(iid, bySeq);
    knownSessionsByIid.set(iid, knownSessionsForTask(windowedByTaskSeq, iid));
    for (const p of pending) allPending.push(p);
  }

  const jointResults = resolveUnattributedEntriesJointly(allPending, candidatePool, knownSessionsByIid);
  for (const p of allPending) {
    bySeqByIid.get(p.iid).set(p.seq, jointResults.get(`${p.iid}|${p.seq}`));
  }

  return bySeqByIid;
}

/**
 * True iff `dispatchEntry` is "unmeasured" for the purposes of THIS
 * script's own `--mark-unresolved` annotation: either its six token-split
 * fields are ALL null/absent — the identical all-or-nothing rule
 * `token-split-resolve.cjs`'s own `isUnmeasured` already applies (that
 * module checks only the five raw fields, since `report-schema.cjs`'s own
 * write-time validators already guarantee a FRESHLY-WRITTEN entry can never
 * carry `tokens` alone) — OR it carries the LEGACY SCALAR-ONLY shape
 * (`isLegacyScalarOnly()`, `tools/lib/token-split-completeness.cjs`'s own
 * shared predicate, imported rather than repeated: agent-core Task #550,
 * Issue #537). Before that widening, this function used ONLY the all-null
 * test, so a legacy scalar-only entry (real `tokens` total, all five raw
 * fields null — 37 of them across two sibling projects, all permanently
 * unrecoverable, Task #546's own measured finding) never counted as
 * "unmeasured" here: `--mark-unresolved` silently no-op'd on every report
 * whose own residual gap was entirely this shape, with no way to record why.
 * `report-schema.cjs`'s own `validateTokenSplitPresence` makes the identical
 * widening, from the SAME shared predicate, for the close gate's own
 * reasons — see that function's own header, "THE LEGACY SCALAR-ONLY
 * DECISION", for why accepting a recorded reason (rather than refusing this
 * shape outright) is this project's answer.
 */
function isEntryUnmeasured(dispatchEntry) {
  return TOKEN_FIELDS.every((f) => dispatchEntry[f] === null || dispatchEntry[f] === undefined) || isLegacyScalarOnly(dispatchEntry);
}

/**
 * The set of agentIds a "toWrite" decision's own provenance names — one
 * array entry per contributing session for a `via: 'windowed'` decision
 * (`mergeWindowedContribution` sums a resumed agentId split across sessions
 * into ONE entry, see that function's own header), or the single agentId a
 * `via: 'unattributed-time-match'` decision names. Used only by the
 * overwrite-conservation grouping below (agent-core Task #549).
 */
function decisionAgentIds(res) {
  if (!res || !res.provenance) return [];
  return res.via === 'windowed' ? res.provenance.map((p) => p.agentId) : [res.provenance.agentId];
}

/**
 * Groups every `"toWrite"` entry of `bySeq` into connected components
 * sharing at least one agentId (union-find over `seq`, the standard
 * disjoint-set idiom) — agent-core Task #549's own conservation check needs
 * to span exactly the entries a resumed session's usage was ever split
 * across, however many there are, never just a hard-coded pair: Task #545's
 * own two overwrites each redistributed ONE stale entry's usage across TWO
 * entries sharing its agentId (seq1+seq3, seq2+seq4 on Task #313; seq1+seq2
 * on Task #320), but nothing about the shape guarantees exactly two. An
 * entry with no provenance at all (should not occur for a `"toWrite"`
 * status, but never assumed) sits in its own singleton group. Returns an
 * array of `seq` arrays, each sorted ascending.
 */
function groupToWriteEntriesByAgentId(bySeq) {
  const parent = new Map();
  function find(x) {
    while (parent.get(x) !== x) x = parent.get(x);
    return x;
  }
  function union(a, b) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }

  const toWriteSeqs = [];
  for (const [seq, res] of bySeq.entries()) {
    if (res && res.status === 'toWrite') {
      parent.set(seq, seq);
      toWriteSeqs.push(seq);
    }
  }

  const agentIdOwner = new Map();
  for (const seq of toWriteSeqs) {
    for (const agentId of decisionAgentIds(bySeq.get(seq))) {
      if (agentIdOwner.has(agentId)) union(seq, agentIdOwner.get(agentId));
      else agentIdOwner.set(agentId, seq);
    }
  }

  const groups = new Map();
  for (const seq of toWriteSeqs) {
    const root = find(seq);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(seq);
  }
  return Array.from(groups.values()).map((seqs) => seqs.slice().sort((a, b) => a - b));
}

/**
 * The conservation check itself (agent-core Task #549's own "computed BY
 * THE TOOL, never asserted" requirement). For one group of `"toWrite"` seqs
 * sharing an agentId (see `groupToWriteEntriesByAgentId`), sums every
 * TOKEN_FIELDS value both BEFORE (each member's own `from` — null/absent
 * treated as 0, the ordinary case for an entry that was previously
 * unmeasured) and AFTER (each member's own newly measured `values`) this
 * correction. Returns `{conserving, before, after}` — `conserving` true iff
 * every field's before/after total matches EXACTLY, the shape Task #545's
 * own two real overwrites both had (agent-core Task #313 seq1+seq3 summing
 * to the superseded seq1 total of 9,984,225; seq2+seq4 to 3,325,230;
 * Task #315 similarly; Task #320 seq1+seq2 to 3,743,311).
 */
function checkGroupConservation(seqs, bySeq) {
  const before = {};
  const after = {};
  for (const f of TOKEN_FIELDS) {
    before[f] = 0;
    after[f] = 0;
  }
  for (const seq of seqs) {
    const res = bySeq.get(seq);
    for (const f of TOKEN_FIELDS) {
      before[f] += res.from && typeof res.from[f] === 'number' ? res.from[f] : 0;
      after[f] += typeof res.values[f] === 'number' ? res.values[f] : 0;
    }
  }
  const conserving = TOKEN_FIELDS.every((f) => before[f] === after[f]);
  return { conserving, before, after };
}

/**
 * Builds the corrected report for `iid` from an already-resolved `bySeq`
 * map (see `resolveAllTargets`) — pure, no network. Only `"toWrite"`
 * entries change `dispatches[]`; a non-empty, string `tokensUnavailable` is
 * cleared to `null` IN THE SAME correction, but only when this call actually
 * wrote at least one entry (Task #542's own instruction: clear the claim on
 * a REPAIRED report, never merely because it disagrees with the schema) AND
 * `markUnresolvedReason` is not itself replacing that claim with a new one
 * (see below — the two are mutually exclusive outcomes for the same field
 * in the same correction).
 *
 * `markUnresolvedReason` (optional, agent-core Task #545): when given, and
 * when at least one `dispatches[]` entry is STILL unmeasured after the
 * mining pass above (`isEntryUnmeasured`), the report's own single
 * `tokensUnavailable` field is set to this value — covering every
 * still-unmeasured entry on the report at once, never only one named seq
 * (`report-schema.cjs`'s own `validateTokenSplitPresence` header states why
 * this stays report-level rather than per-entry). Three outcomes, exactly
 * mirroring `tooling/restore-missing-dispatches.cjs`'s own
 * `--mark-unavailable` discipline for the sibling `dispatchesUnavailable`
 * field:
 *   - zero entries remain unmeasured → the argument is a no-op, never an
 *     error (nothing left for it to explain);
 *   - the report already carries this EXACT reason → also a no-op (already
 *     correct, no redundant `corrections[]` entry for a value that would
 *     not actually change — the same idempotency `sameSplit` already gives
 *     the measured-value side of this function);
 *   - the report already carries a DIFFERENT non-empty `tokensUnavailable`
 *     value → the WHOLE target is refused via the returned `error` string
 *     (never partially applied, never a silent overwrite) — the caller
 *     (`main()`) records this as a failed target and moves on, exactly
 *     like any other per-target refusal in this script.
 *
 * OVERWRITE REFUSAL (agent-core Task #549) — checked FIRST, before anything
 * else in this function: if `bySeq` carries ANY `status: 'refusedOverwrite'`
 * entry (`finalizeDecision`'s own gate — an already-complete stored split
 * this run's `--allow-overwrite` did not authorize touching), the WHOLE
 * target is refused via `error`, naming every such seq and its currently
 * stored value, exactly like the `tokensUnavailable` conflict above — never
 * a partial write for the entries that WERE authorized.
 *
 * OVERWRITE CONSERVATION (agent-core Task #549) — for every `"toWrite"`
 * entry actually written whose own decision carries `overwrite: true`
 * (`finalizeDecision` set this when `--allow-overwrite` authorized touching
 * an already-complete stored split), the reason ALSO records, per
 * agentId-sharing group (`groupToWriteEntriesByAgentId`/
 * `checkGroupConservation`), whether the group's own before/after
 * TOKEN_FIELDS totals conserve exactly — CONSERVING or NOT CONSERVING,
 * computed by this function, never asserted by the caller. NOT CONSERVING
 * is never itself a second refusal (a genuinely wrong stored value need not
 * conserve anything) — only a distinctly recorded fact.
 *
 * Returns `{report, entry, wroteSeqs, error}` — `entry` is `null` when
 * nothing was written (every entry already correct/unresolved and no
 * unresolved-reason change applies either) or when `error` is set (a
 * refusal is never accompanied by a write); `error` is `undefined` in
 * every other case.
 */
function applyMeasuredSplitCorrection(report, iid, bySeq, generatedAt, markUnresolvedReason) {
  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  const changedFields = {};
  const reasonParts = [];
  const wroteSeqs = [];

  const refusedOverwriteSeqs = [];
  for (const [seq, res] of bySeq.entries()) {
    if (res && res.status === 'refusedOverwrite') refusedOverwriteSeqs.push(seq);
  }
  if (refusedOverwriteSeqs.length > 0) {
    refusedOverwriteSeqs.sort((a, b) => a - b);
    const details = refusedOverwriteSeqs
      .map((seq) => `seq ${seq} (stored: ${JSON.stringify(bySeq.get(seq).from)})`)
      .join('; ');
    return {
      report,
      entry: null,
      wroteSeqs,
      error:
        `refuses to overwrite ${refusedOverwriteSeqs.length} already-complete dispatches[] ` +
        `entr${refusedOverwriteSeqs.length === 1 ? 'y' : 'ies'} without --allow-overwrite for this target: ${details} — ` +
        're-run with --allow-overwrite <iid> to authorize the overwrite',
    };
  }

  const patched = dispatches.map((entry) => {
    const res = bySeq.get(entry.seq);
    if (!res || res.status !== 'toWrite') return entry;

    const updated = Object.assign({}, entry);
    for (const f of TOKEN_FIELDS) {
      changedFields[`dispatches[${entry.seq}].${f}`] = { from: res.from[f], to: res.values[f] };
      updated[f] = res.values[f];
    }
    wroteSeqs.push(entry.seq);

    const provenanceText =
      res.via === 'windowed'
        ? `session(s) ${res.provenance.map((p) => `${p.sessionId}/${p.agentId}`).join(', ')} (parent-session dispatch notification)`
        : `session ${res.provenance.sessionId}, agentId ${res.provenance.agentId} (time-window match — no parent-session notification for this agentId)`;
    const fromText = TOKEN_FIELDS.every((f) => res.from[f] === null) ? 'null (unmeasured)' : JSON.stringify(res.from);
    const overwriteNote = res.overwrite
      ? ' This entry\'s stored value was already a complete measured split — overwritten under this run\'s own --allow-overwrite authorization.'
      : '';
    reasonParts.push(`seq ${entry.seq} (role="${entry.role}"): re-mined via tooling/mine-dispatch-tokens.cjs against ${provenanceText}; superseded value was ${fromText}.${overwriteNote}`);

    return updated;
  });

  const overwrittenSeqs = new Set(wroteSeqs.filter((seq) => bySeq.get(seq) && bySeq.get(seq).overwrite === true));
  if (overwrittenSeqs.size > 0) {
    const groups = groupToWriteEntriesByAgentId(bySeq).filter((seqs) => seqs.some((seq) => overwrittenSeqs.has(seq)));
    for (const seqs of groups) {
      const { conserving, before, after } = checkGroupConservation(seqs, bySeq);
      reasonParts.push(
        `Overwrite conservation check for seq(s) ${JSON.stringify(seqs)}: superseded total ${JSON.stringify(before)} vs ` +
          `corrected total ${JSON.stringify(after)} — ` +
          (conserving
            ? 'CONSERVING (the corrected values sum exactly to what was superseded).'
            : "NOT CONSERVING (the corrected values do not sum to what was superseded) — overwritten anyway per this run's explicit --allow-overwrite authorization; a non-conserving overwrite is not itself wrong, only recorded distinctly from the conserving case."),
      );
    }
  }

  const stillUnmeasuredSeqs = patched.filter(isEntryUnmeasured).map((e) => e.seq);
  const existingTokensUnavailable =
    typeof report.tokensUnavailable === 'string' && report.tokensUnavailable.length > 0 ? report.tokensUnavailable : null;

  let unresolvedReasonChange = null;
  if (markUnresolvedReason && stillUnmeasuredSeqs.length > 0) {
    if (existingTokensUnavailable === markUnresolvedReason) {
      // Already correct — nothing new to write for this field, mirrored
      // from the "already correct" no-write case the measured-value side
      // already gives via sameSplit.
    } else if (existingTokensUnavailable) {
      return {
        report,
        entry: null,
        wroteSeqs,
        error:
          `report already carries a different "tokensUnavailable" reason ("${existingTokensUnavailable}") — ` +
          'this tool never silently overwrites a different prior answer; resolve the disagreement by hand before ' +
          're-running --mark-unresolved for this target',
      };
    } else {
      unresolvedReasonChange = { from: existingTokensUnavailable, to: markUnresolvedReason };
    }
  }

  if (wroteSeqs.length === 0 && !unresolvedReasonChange) {
    return { report, entry: null, wroteSeqs };
  }

  const out = Object.assign({}, report, { dispatches: patched });

  // The EXISTING "a repaired report's stale claim no longer holds" rule
  // (Task #542) only fires when this run is NOT also replacing that same
  // field with a NEW unresolved-reason value in the same correction
  // (clearing a field and setting it in the same breath would contradict
  // itself), AND only once ZERO entries remain unmeasured (Task #545's own
  // MIXED-report fix on top of #542's original: a report where THIS run
  // measured some entries but others genuinely remain unmeasured must keep
  // whatever "tokensUnavailable" claim it already had — clearing it here
  // would silently reopen exactly the per-entry gap this whole family
  // exists to close, agent-core Issue #537).
  let clearedTokensUnavailable = null;
  if (!unresolvedReasonChange && wroteSeqs.length > 0 && stillUnmeasuredSeqs.length === 0 && existingTokensUnavailable) {
    clearedTokensUnavailable = existingTokensUnavailable;
    changedFields.tokensUnavailable = { from: clearedTokensUnavailable, to: null };
    out.tokensUnavailable = null;
  }

  if (unresolvedReasonChange) {
    changedFields.tokensUnavailable = unresolvedReasonChange;
    out.tokensUnavailable = unresolvedReasonChange.to;
    reasonParts.push(
      `Entr${stillUnmeasuredSeqs.length === 1 ? 'y' : 'ies'} (seq ${JSON.stringify(stillUnmeasuredSeqs)}) remained ` +
        `unmeasured after the mining pass above; marked the report's own "tokensUnavailable" as "${unresolvedReasonChange.to}" ` +
        'per tools/lib/token-split-reason.cjs\'s own closed set, on this run\'s own explicit --mark-unresolved instruction' +
        (unresolvedReasonChange.from ? ` (superseding the prior claim "${unresolvedReasonChange.from}")` : '') +
        '.',
    );
  }

  const reason =
    wroteSeqs.length > 0
      ? `dispatches[] token split re-mined via tooling/mine-dispatch-tokens.cjs from local Claude Code session ` +
        `transcripts. ${reasonParts.join(' ')}` +
        (clearedTokensUnavailable
          ? ` Cleared the report's own "tokensUnavailable" claim ("${clearedTokensUnavailable}") — the claim asserted ` +
            'no dispatches[] entry on this report carries a measured split, which the re-mined value(s) above now ' +
            'contradict; the superseded claim is retained in this correction, only its status as the report\'s own ' +
            'answer is removed.'
          : '')
      : reasonParts.join(' ');

  const entry = { at: nowIso(), reason, fields: changedFields };
  out.corrections = (Array.isArray(report.corrections) ? report.corrections : []).concat([entry]);
  return { report: out, entry, wroteSeqs };
}

// ---------------------------------------------------------------------
// Mining phase — reuses mine-dispatch-tokens.cjs via spawnSync (argv array,
// no shell), never re-implements it. Mirrors backfill-dispatch-tokens.cjs's
// own mineSession() idiom.
// ---------------------------------------------------------------------

function runMineScript(args) {
  const result = spawnSync(process.execPath, [MINE_SCRIPT, ...args], { encoding: 'utf8' });
  if (result.error) {
    throw new Error(`failed to run mine-dispatch-tokens.cjs ${JSON.stringify(args)}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`mine-dispatch-tokens.cjs exited ${result.status} on ${JSON.stringify(args)}:\n${result.stderr}`);
  }
  try {
    return JSON.parse(result.stdout);
  } catch (e) {
    throw new Error(`mine-dispatch-tokens.cjs printed non-JSON stdout for ${JSON.stringify(args)}: ${e.message}`);
  }
}

/** `--session <path> --all --windows-file <path>` — a session with no sibling subagents/ dir is a silent, honest zero. */
function mineSessionAll(sessionPath, windowsFilePath) {
  const sessionId = path.basename(sessionPath, '.jsonl');
  const subagentsDir = path.join(path.dirname(sessionPath), sessionId, 'subagents');
  if (!fs.existsSync(subagentsDir)) {
    return { dispatches: [], unattributed: 0, unattributed_agent_ids: [], windowed: [], unbucketed: 0, unbucketed_messages: [], overlaps: [] };
  }
  return runMineScript(['--session', sessionPath, '--all', '--windows-file', windowsFilePath]);
}

/** `--session <path> --agent-id <id>` — one unattributed agent's own whole-transcript usage + interval. */
function mineAgentIdUsage(sessionPath, agentId) {
  return runMineScript(['--session', sessionPath, '--agent-id', agentId]);
}

/**
 * Scans every top-level `*.jsonl` file under each of `transcriptsDirs`,
 * mining every session against `windowsFilePath` (built from every target's
 * own report), and returns `{windowedByTaskSeq, candidatePool, sessionsScanned,
 * unbucketedTotal, overlaps}` — the two structures `resolveAllTargets`
 * needs, plus a few non-fatal diagnostics worth surfacing to the operator.
 */
function scanTranscripts(transcriptsDirs, windowsFilePath) {
  const windowedByTaskSeq = new Map();
  const candidatePool = [];
  const overlaps = [];
  let sessionsScanned = 0;
  let unbucketedTotal = 0;

  for (const transcriptsDir of transcriptsDirs) {
    const files = fs
      .readdirSync(transcriptsDir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => path.join(transcriptsDir, f));

    for (const sessionPath of files) {
      const sessionId = path.basename(sessionPath, '.jsonl');
      sessionsScanned += 1;
      const mined = mineSessionAll(sessionPath, windowsFilePath);
      for (const w of mined.windowed || []) mergeWindowedContribution(windowedByTaskSeq, w, sessionId, transcriptsDir);
      unbucketedTotal += mined.unbucketed || 0;
      for (const o of mined.overlaps || []) overlaps.push({ ...o, session: sessionId });

      for (const agentId of mined.unattributed_agent_ids || []) {
        const usage = mineAgentIdUsage(sessionPath, agentId);
        candidatePool.push({
          sessionId,
          agentId,
          started: usage.started,
          ended: usage.ended,
          values: {
            input: usage.input,
            output: usage.output,
            cache_read: usage.cache_read,
            cache_write: usage.cache_write,
            cache_write_1h: usage.cache_write_1h,
            tokens: usage.tokens,
          },
        });
      }
    }
  }

  finalizeWindowedMap(windowedByTaskSeq);
  return { windowedByTaskSeq, candidatePool, sessionsScanned, unbucketedTotal, overlaps };
}

// ---------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------

const USAGE_START_MARKER = '// ' + 'Usage:';
const USAGE_END_MARKER = 'Classified ' + 'architect-only';

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(USAGE_START_MARKER);
  const end = src.indexOf(USAGE_END_MARKER);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^\/\/ ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function parseArgs(argv) {
  const args = { targets: [], transcriptsDirs: [], markUnresolved: new Map(), allowOverwrite: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        usage();
        break;
      case '--host':
        args.host = argv[++i];
        break;
      case '--project':
        args.project = argv[++i];
        break;
      case '--target':
        args.targets.push(Number(argv[++i]));
        break;
      case '--transcripts-dir':
        args.transcriptsDirs.push(argv[++i]);
        break;
      case '--mark-unresolved': {
        const raw = argv[++i];
        const eq = typeof raw === 'string' ? raw.indexOf('=') : -1;
        if (eq === -1) {
          process.stderr.write(`ERROR: --mark-unresolved expects "<iid>=<reason>", got: ${JSON.stringify(raw)}\n`);
          usage();
          break;
        }
        args.markUnresolved.set(Number(raw.slice(0, eq)), raw.slice(eq + 1));
        break;
      }
      case '--allow-overwrite':
        args.allowOverwrite.add(Number(argv[++i]));
        break;
      case '--write':
        args.write = true;
        break;
      case '--out':
        args.out = argv[++i];
        break;
      case '--log':
        args.log = argv[++i];
        break;
      case '--secrets-dir':
        args.secretsDir = argv[++i];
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
  if (!args.host || !args.project) {
    process.stderr.write('ERROR: --host and --project are both required\n');
    usage();
  }
  if (args.targets.length === 0 || args.targets.some((t) => !Number.isInteger(t) || t <= 0)) {
    process.stderr.write('ERROR: at least one valid --target <iid> is required — this script never sweeps a project on its own\n');
    usage();
  }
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
  for (const [iid, reason] of args.markUnresolved.entries()) {
    if (!Number.isInteger(iid) || iid <= 0) {
      process.stderr.write(`ERROR: --mark-unresolved iid must be a positive integer, got: ${JSON.stringify(iid)}\n`);
      process.exit(1);
    }
    if (!args.targets.includes(iid)) {
      process.stderr.write(`ERROR: --mark-unresolved names #${iid}, which is not one of this run's own --target iids\n`);
      process.exit(1);
    }
    if (!isKnownTokenSplitUnmeasurableReason(reason)) {
      process.stderr.write(
        `ERROR: --mark-unresolved reason "${reason}" (for #${iid}) is not one of tools/lib/token-split-reason.cjs's own closed set\n`,
      );
      process.exit(1);
    }
  }
  for (const iid of args.allowOverwrite) {
    if (!Number.isInteger(iid) || iid <= 0) {
      process.stderr.write(`ERROR: --allow-overwrite iid must be a positive integer, got: ${JSON.stringify(iid)}\n`);
      process.exit(1);
    }
    if (!args.targets.includes(iid)) {
      process.stderr.write(`ERROR: --allow-overwrite names #${iid}, which is not one of this run's own --target iids\n`);
      process.exit(1);
    }
  }

  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  if (!args.log) args.log = path.join(scratchDir(), DEFAULT_LOG_FILE);

  args.project = encodeURIComponent(args.project);

  let client;
  try {
    client = resolveClient(args.host, args.secretsDir);
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exit(1);
  }

  // PROJECT-DIRECTORY MEMBERSHIP CHECK (agent-core Task #605, Issue #595 —
  // the residual gap this file's own "CROSS-PROJECT SAFETY" header section
  // named but left open: a SINGLE --transcripts-dir belonging wholly to a
  // DIFFERENT GitLab project has span 1, so the PROJECT-DIRECTORY SPAN GUARD
  // above never fires against it). Read the project's OWN canonical
  // web_url live, then verify every --transcripts-dir against it BEFORE any
  // mining happens — see tools/lib/transcripts-dir-project-check.cjs's own
  // header for what this can and cannot prove.
  let expectedProjectWebUrl;
  try {
    const projectRes = await client.rest({ method: 'GET', path: `/projects/${args.project}` });
    expectedProjectWebUrl = projectRes && projectRes.json && projectRes.json.web_url;
    if (!expectedProjectWebUrl) throw new Error('GET /projects/:id returned no web_url');
  } catch (e) {
    process.stderr.write(`ERROR: could not resolve --project's own canonical web_url: ${e.message}\n`);
    process.exit(1);
  }
  const dirCheck = verifyTranscriptsDirsBelongToProject(args.transcriptsDirs, expectedProjectWebUrl);
  if (!dirCheck.ok) {
    process.stderr.write(
      `ERROR: --transcripts-dir ${dirCheck.dir} carries GitLab MCP tool-result evidence of a DIFFERENT ` +
        `project (${dirCheck.foreignPrefix}), not --project's own (${dirCheck.expectedPrefix}) — refusing ` +
        `to mine it. Evidence found: ${dirCheck.foreignUrl}\n`,
    );
    process.exit(1);
  }
  // Blocker 1, reviewer round 1 (MR !647): a zero-evidence directory must
  // never be indistinguishable, in this tool's own output, from one
  // genuinely cross-checked against live GitLab evidence.
  for (const line of describeTranscriptsDirEvidence(dirCheck.evidenceByDir)) process.stderr.write(line + '\n');

  const reportsByIid = new Map();
  const results = [];

  for (const iid of args.targets) {
    let notes;
    try {
      notes = await listNotes(client, args.project, iid);
    } catch (e) {
      results.push({ iid, ok: false, reason: `could not list notes: ${e.message}` });
      continue;
    }
    const found = findReportNote(notes);
    if (!found) {
      results.push({ iid, ok: false, reason: `Task #${iid} carries no kekrop-task-report/1 report note` });
      continue;
    }
    if (found.report.draft !== false) {
      results.push({ iid, ok: false, reason: `Task #${iid}'s report is still a draft (draft=true) — out of this tool's scope` });
      continue;
    }
    reportsByIid.set(iid, found);
  }

  if (reportsByIid.size === 0) {
    process.stderr.write('ERROR: none of the given --target Tasks have a finalized report to repair\n');
    for (const r of results) process.stderr.write(`  #${r.iid}: ${r.reason}\n`);
    process.exit(1);
  }

  const windowsFileObj = buildWindowsFileObject(reportsByIid);
  const windowsFilePath = path.join(scratchDir(), 'windows-file.json');
  fs.writeFileSync(windowsFilePath, JSON.stringify(windowsFileObj, null, 2), 'utf8');

  process.stdout.write(`Scanning ${args.transcriptsDirs.length} transcripts director${args.transcriptsDirs.length === 1 ? 'y' : 'ies'} for ${reportsByIid.size} target report(s)...\n`);
  const { windowedByTaskSeq, candidatePool, sessionsScanned, unbucketedTotal, overlaps } = scanTranscripts(
    args.transcriptsDirs,
    windowsFilePath,
  );
  process.stdout.write(
    `Scanned ${sessionsScanned} session(s); ${windowedByTaskSeq.size} attributed (task,seq) window(s) found; ` +
      `${candidatePool.length} unattributed candidate transcript(s) available for time-window matching; ` +
      `${unbucketedTotal} unbucketed message(s) across every session.\n`,
  );
  for (const o of overlaps) {
    process.stderr.write(`WARN: overlap in session ${o.session}: ${JSON.stringify(o)}\n`);
  }

  const generatedAt = nowIso();
  const bySeqByIid = resolveAllTargets(reportsByIid, windowedByTaskSeq, candidatePool, args.allowOverwrite);
  let hadError = false;

  for (const iid of args.targets) {
    const found = reportsByIid.get(iid);
    if (!found) continue; // already recorded as an error above

    const bySeq = bySeqByIid.get(iid);
    const perSeq = Array.from(bySeq.entries()).map(([seq, r]) => ({ seq, ...r }));
    const markUnresolvedReason = args.markUnresolved.get(iid) || null;

    const { report: corrected, entry, wroteSeqs, error } = applyMeasuredSplitCorrection(
      found.report,
      iid,
      bySeq,
      generatedAt,
      markUnresolvedReason,
    );

    if (error) {
      results.push({ iid, ok: false, reason: error, wroteSeqs, perSeq });
      hadError = true;
      continue;
    }

    if (!entry) {
      results.push({ iid, ok: true, nothingToDo: true, perSeq, reason: 'no entry could be resolved to a NEW measured value on this run, and no --mark-unresolved change applied' });
      continue;
    }

    const check = validateFinalizedReport(corrected);
    if (!check.ok) {
      results.push({ iid, ok: false, reason: `corrected report fails the finalized schema: ${check.reason}`, wroteSeqs, perSeq });
      hadError = true;
      continue;
    }

    if (!args.write) {
      results.push({ iid, ok: true, wrote: false, wroteSeqs, perSeq, changedFields: entry.fields, reasonPreview: entry.reason });
      continue;
    }

    const logEntries = fs.existsSync(args.log) ? JSON.parse(fs.readFileSync(args.log, 'utf8')) : [];
    logEntries.push({ iid, noteId: found.note.id, fields: entry.fields, reason: entry.reason, at: entry.at });
    fs.writeFileSync(args.log, JSON.stringify(logEntries, null, 2), 'utf8');

    const persisted = await persistReport(client, args.project, iid, found.note.id, corrected);
    if (!persisted.ok) {
      results.push({ iid, ok: false, reason: `write refused: ${persisted.rule}: ${persisted.reason}`, wroteSeqs, perSeq });
      hadError = true;
      process.stderr.write(`ERROR: task #${iid}: write refused: ${persisted.reason}\n`);
      process.stderr.write('HARD STOP: refusing to touch any further Task after a write-time failure.\n');
      break;
    }

    results.push({ iid, ok: true, wrote: true, wroteSeqs, perSeq, changedFields: entry.fields, noteId: found.note.id });
    process.stdout.write(`TASK ${iid}: WROTE measured split for seq(s) ${JSON.stringify(wroteSeqs)}\n`);
  }

  fs.writeFileSync(
    args.out,
    JSON.stringify({ generatedAt, sessionsScanned, unbucketedTotal, overlaps, results }, null, 2),
    'utf8',
  );
  process.stdout.write(
    `${args.write ? 'WRITE' : 'DRY-RUN'}: targets=${results.length} errors=${results.filter((r) => !r.ok).length} out=${args.out}\n`,
  );
  if (hadError) process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
} else {
  module.exports = {
    pickTokenFields,
    validateTokenSplitInvariants,
    sameSplit,
    buildWindowsForReport,
    buildWindowsFileObject,
    mergeWindowedContribution,
    distinctProjectDirsForWindowed,
    finalizeWindowedMap,
    intervalsOverlap,
    candidateKey,
    knownSessionsForTask,
    finalizeDecision,
    classifyByWindow,
    collectUnattributedPairs,
    greedyAssign,
    resolveUnattributedEntriesJointly,
    resolveAllTargets,
    isEntryUnmeasured,
    decisionAgentIds,
    groupToWriteEntriesByAgentId,
    checkGroupConservation,
    applyMeasuredSplitCorrection,
  };
}
