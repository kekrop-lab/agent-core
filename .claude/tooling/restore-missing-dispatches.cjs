#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
// restore-missing-dispatches.cjs — repairs an ALREADY-FINALIZED
// `kekrop-task-report/1` report whose `dispatches[]` is EMPTY despite a
// real shipped diff (`code.commits > 0`): either RESTORES the missing
// entries from local Claude Code session transcripts (measured, never
// invented), or, when no local record can be attributed at all, RECORDS
// that confirmed unrecoverability machine-readably.
//
// WHY THIS EXISTS (agent-core Task #544 rework r1, Issue #537 item 4).
// Investigation round 1 (docs/decisions/task-close.md's own "Task #544"
// record) established the cause — `report_append_dispatch` was documented
// in docs/task-report.md since Task #254 but not wired into the live
// round-loop procedure (core/workflow.md §11) until Task #365, six days
// later — and measured, per Task, which of the 21 zero-dispatch-but-real-
// diff population is recoverable from surviving local transcripts:
//   - 12 Tasks (#305-311, #321, #325, #326, #362, #363): every dispatch
//     cleanly re-attributable via `mine-dispatch-tokens.cjs`'s own exact
//     `<task-notification>` join. This is the RESTORE half.
//   - 9 Tasks (#388-390, #392-394, #397-399): the join resolves to ZERO
//     attributed dispatches even though the underlying session transcripts
//     still exist — one session's own report_finalize note admits outright
//     "this report was opened at close rather than at first dispatch, so
//     dispatches[] is empty". This is the MARK-UNAVAILABLE half — and the
//     live pass on exactly this 9-Task remainder (Task #544 own follow-up)
//     is what exposed `attribution-unresolvable`, the reason value naming
//     this specific evidentiary shape (transcripts and sub-agent transcripts
//     both present, the join simply never named these Tasks) as distinct
//     from `transcript-gone` (the join succeeded, the file is missing) and
//     `dispatch-interrupted-unreadable` (nothing at all was found) — see
//     `tools/lib/token-split-reason.cjs`'s own header.
// Sibling Task #540 shipped the closed vocabulary this tool's second half
// reuses (`tools/lib/token-split-reason.cjs`'s own
// TOKEN_SPLIT_UNMEASURABLE_REASON) rather than inventing a second one, and
// this repository's own `kekrop-task-report-1.schema.json` now carries the
// report-level `dispatchesUnavailable: {reason}` field the mark-unavailable
// half writes (Task #544 rework r1's own schema addition, sibling to
// `outcome`/`tokensUnavailable`).
//
// NO SHIPPED PATH WRITES EITHER HALF TODAY, checked directly before this
// file was written, the same audit `apply-measured-token-splits.cjs`'s own
// header already performed for its narrower case:
//   - `report_append_dispatch`/`report_open` only ever operate on a DRAFT
//     report (`draft === true`) — every Task in this population is already
//     finalized.
//   - `report_correct_mined_fields` only accepts `route`/`timing`/`review`/
//     `qa`/`pipelines`/`code` — `dispatches` is not a mined top-level field,
//     and `dispatchesUnavailable` is not one of the six either.
//   - `report_correct_dispatch_entry` only touches an EXISTING entry's
//     `role`/`kind`/`model` — there is no entry to touch when the array is
//     empty.
//   - `outcome` (via `report_finalize`/`report_correct_mined_fields`) is
//     gated on `code.commits === 0` — the exact OPPOSITE of this
//     population (1-9 real commits each).
//
// METHOD — RESTORE (`--restore <iid>`, repeatable, needs `--transcripts-dir`):
//   1. Read the report; must already be finalized (`draft === false`) and
//      `dispatches` must already be EMPTY — a report that already carries
//      entries is out of this tool's scope (use
//      `apply-measured-token-splits.cjs`/`report_correct_dispatch_entry`
//      instead).
//   2. Scan every top-level `*.jsonl` session under every
//      `--transcripts-dir`, running `mine-dispatch-tokens.cjs --session
//      <path> --all` (NO `--windows-file` — there is nothing to window
//      against yet, since no entry exists) for every session that carries a
//      sibling `<session-id>/subagents/` directory — a session with none is
//      the ordinary shape of a session that dispatched no sub-agent at all,
//      contributes zero dispatches, and is never treated as an error (the
//      identical tolerance `backfill-dispatch-tokens.cjs`'s own
//      `mineSession()` already applies) — and collecting every ATTRIBUTED
//      dispatch (`mined.dispatches`, the exact `<task-notification>` join,
//      never the time-window heuristic `apply-measured-token-splits.cjs`
//      falls back to for an unattributed agent — that heuristic exists to
//      disambiguate among SEVERAL candidates for a KNOWN entry; here there
//      is no known entry yet, so a bare time-window guess would be
//      exactly the "plausible fill" this Task's own brief forbids) whose
//      own `task` field matches a `--restore` target.
//   3. For each target with at least one attributed dispatch: sort
//      ascending by `started` (the ordering rule docs/task-report.md names —
//      "(role, kind, order) within the Task"), assign `seq` 1..N in that
//      order, and resolve each entry's `model` — the one field
//      `mine-dispatch-tokens.cjs` never reports — by reading the FIRST
//      `"model":"..."` value straight out of that entry's own sub-agent
//      transcript (`<sessionDir>/<sessionId>/subagents/agent-<agentId>.jsonl`,
//      the exact path convention `mine-dispatch-tokens.cjs` itself uses) and
//      deriving `family` as whichever of `policy.cjs`'s own
//      `MODEL_FAMILIES` appears as a substring of that raw id — never
//      hand-typed, never guessed: a raw id matching none of them fails
//      that ONE entry closed, which fails the WHOLE target closed (a
//      partial `dispatches[]` — some entries measured, one invented or
//      omitted — misrepresents reality exactly as badly as a wrong number
//      would; see "NO AVERAGES, NO PLAUSIBLE FILLS" below).
//   4. Every entry's token split is checked against the same invariants a
//      live measurement already satisfies
//      (`tokens === input+output+cache_read+cache_write`, `cache_write_1h
//      <= cache_write`) via `apply-measured-token-splits.cjs`'s own
//      exported `validateTokenSplitInvariants` — reused, never
//      re-implemented a second time in this file.
//   5. A target where EVERY check above passes gets ONE `corrections[]`
//      entry naming, per restored seq, the session id + agentId the value
//      came from; `dispatches[]` itself is replaced wholesale (it was
//      empty, so there is no prior value to diff field-by-field the way
//      `apply-measured-token-splits.cjs` diffs an EXISTING entry).
//      A target where mining found ZERO attributed dispatches, or where
//      any entry failed model/invariant resolution, is reported
//      UNRESOLVED and named — never silently retried with a looser method,
//      never auto-converted to `--mark-unavailable` (that is this
//      operator's own separate, deliberate decision — see next section).
//
// METHOD — MARK-UNAVAILABLE (`--mark-unavailable <iid>=<reason>`,
// repeatable, no `--transcripts-dir` needed):
//   1. `<reason>` must be one of `tools/lib/token-split-reason.cjs`'s own
//      closed `TOKEN_SPLIT_UNMEASURABLE_REASON` set — imported, never
//      restated as a literal string in this file (Task #540's own
//      instruction to every consumer of that module).
//   2. Read the report; must already be finalized and `dispatches` must
//      already be EMPTY (`tools/lib/report-schema.cjs`'s own
//      `validateDispatchesUnavailable` enforces the identical precondition
//      a second time, at write time, so this tool is never the only place
//      that rule lives).
//   3. A report already carrying the SAME `dispatchesUnavailable.reason` is
//      left untouched (`nothingToDo: true`, the same idiom every sibling
//      report-repair script uses for "already correct"). A report already
//      carrying a DIFFERENT reason is refused outright — this tool never
//      silently overwrites a prior, possibly deliberate, answer.
//   4. One `corrections[]` entry records the new `dispatchesUnavailable`
//      value, `from: null` (or the superseded value, on a re-run after a
//      refused mismatch was fixed by hand).
//
// THIS IS DELIBERATELY TWO MODES IN ONE INVOCATION-CAPABLE TOOL, NEVER ONE
// MODE FALLING BACK TO THE OTHER AUTOMATICALLY. Which of the two halves
// applies to which Task is a fact THIS INVESTIGATION already established
// (docs/decisions/task-close.md) — letting a `--restore` target that
// happens to find nothing THIS run silently convert itself into a
// PERMANENT `dispatchesUnavailable` marker would record "confirmed
// unrecoverable" on the strength of one run's own `--transcripts-dir`
// argument, never a genuine confirmation. An operator names each Task
// explicitly, on the mode its own investigation already decided.
//
// NO AVERAGES, NO PLAUSIBLE FILLS (this Task's own repeated instruction,
// after the #508 computed-average pass already produced 106 such records
// indistinguishable from measurement at the field level). Every number
// this script ever writes came out of `mine-dispatch-tokens.cjs`'s own
// stdout or a session transcript's own literal `"model"` field — nothing
// computed, rounded, or invented here.
//
// REUSE, NEVER A SECOND IMPLEMENTATION. Credential resolution
// (`architect.pat`, falling back to `agent.pat`, NO WIDER) and the GitLab
// client are `gitlab.cjs`'s own `createClient()`. Report discovery
// (`listNotes` + `findReportNote`) and the persisted document shape
// (`persistReport`, the ONE chokepoint every report write goes through,
// agent-core Task #486) are the exact same `tools/lib/` functions every
// sibling script in this family already uses. Token-split invariant
// checking is `apply-measured-token-splits.cjs`'s own exported
// `validateTokenSplitInvariants`. The mining itself is NEVER
// re-implemented — every dispatch's role/kind/subject/token-split came out
// of `mine-dispatch-tokens.cjs`'s own stdout, parsed as JSON.
//
// ENDPOINTS REACHED — never a literal URL built in THIS file; every one
// goes through `gitlab.cjs`/`notes.cjs`/`report-persist.cjs`'s own
// already-built REST calls: `GET /projects/:id/issues/:iid/notes`
// (paginated, `listNotes`), `PUT /projects/:id/issues/:iid/notes/:noteId`
// (`persistReport`'s own `updateNote`), `GET
// /projects/:id/issues/:iid/notes/:noteId` (the SAME call's own post-write
// verify read).
//
// DRY-RUN IS THE DEFAULT — the identical discipline every sibling script
// in this family uses. Neither mode writes anything without an explicit
// `--write`; a dry run still performs every read and every mining
// subprocess call needed to compute and validate the result. `--write`
// persists one Task at a time and HARD-STOPS on the first write-verify
// failure, exactly like `remine-report-fields.cjs`/
// `apply-measured-token-splits.cjs`.
//
// CREDENTIALS — `architect.pat`, falling back to `agent.pat`, NO WIDER
// (same reasoning as every sibling script's own header: a Coder identity
// does not hold edit rights on a report note authored under the Architect
// identity, and this family deliberately never tries every role's
// credential in turn). Token never accepted as a CLI argument, never
// printed, never written to `--out`/`--log`.
//
// WHO RUNS THIS: the Architect, not a dispatched Coder session — it
// resolves `architect.pat`, and `tooling/hooks/script-allowlist-guard.cjs`
// (agent-core Task #547, merged into master ahead of this file) enforces
// this the same way it already narrows `remine-report-fields.cjs`/
// `apply-measured-token-splits.cjs`/`apply-token-split-averages.cjs`/
// `fix-pipeline-kind-and-code.cjs`/`report-schema-normalize.cjs` from
// `agent-facing` to `architect-only`: a Bash call whose own cwd sits
// inside a dispatched sub-session's linked worktree is denied outright. A
// Coder session may run this in DRY-RUN only, as proof the plan is
// correct, from the main checkout's own cwd (the guard's own measured
// blind spot); `--write` is refused there regardless, since the fake
// credential its dry-run proof used never reaches this script's own
// `architect.pat`/`agent.pat` resolution in a real dispatched session.
//
// Node built-ins plus this repository's own tooling/mcp-gitlab/ library
// modules and this file's own sibling `apply-measured-token-splits.cjs`
// (for its exported `validateTokenSplitInvariants` only) — no npm
// dependency, no second GitLab client.
//
// Usage:
//   node tooling/restore-missing-dispatches.cjs --host <base-url> \
//     --project <path-or-id> \
//     [--restore <iid> [--restore <iid> ...] --transcripts-dir <dir> [--transcripts-dir <dir> ...]] \
//     [--mark-unavailable <iid>=<reason> [--mark-unavailable <iid>=<reason> ...]] \
//     [--write] [--out <path>] [--log <path>] [--secrets-dir <path>]
//
// Flags:
//   --host <base-url>        REQUIRED. GitLab base URL, e.g. http://localhost:8929.
//   --project <path-or-id>   REQUIRED. The project to read/write reports on.
//   --restore <iid>          Repeatable. A Task to attempt RESTORATION on.
//                            Requires at least one --transcripts-dir.
//   --transcripts-dir <dir>  Repeatable. A directory of top-level `*.jsonl`
//                            Claude Code session transcripts (each with an
//                            optional sibling `<session-id>/subagents/`
//                            directory) to mine. Required when any
//                            --restore is given; ignored otherwise. A
//                            session with no sibling subagents/ directory
//                            contributes zero dispatches and is not an
//                            error — it dispatched no sub-agent.
//   --mark-unavailable <iid>=<reason>
//                            Repeatable. A Task to mark permanently
//                            unrecoverable, with a reason from
//                            tools/lib/token-split-reason.cjs's own closed
//                            set (transcript-gone,
//                            dispatch-interrupted-unreadable,
//                            attribution-unresolvable, no-dispatches).
//   --write                  Explicit write-pass flag. Absent: dry-run.
//   --out <path>             Where the machine-readable per-task
//                            plan/result is written (JSON). Default: a
//                            FRESH directory OUTSIDE the repository working
//                            tree (`fs.mkdtempSync(path.join(os.tmpdir(),
//                            'restore-missing-dispatches-'))`, per
//                            core/field-notes.md §13), holding
//                            restore-missing-dispatches.out.json.
//   --log <path>             Durable per-write record, flushed BEFORE each
//                            live write is attempted. Default: the SAME
//                            fresh scratch directory --out defaults into.
//   --secrets-dir <path>     TEST-ONLY escape hatch, passed straight
//                            through to gitlab.cjs's own createClient().
//
// Classified architect-only, Task #544 rework r1 — Issue #537's third,
// separate gap: 21 Tasks that shipped commits but recorded zero
// dispatches[] entries at all.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const { createClient, GitlabTokenError } = require(path.join(__dirname, 'mcp-gitlab', 'gitlab.cjs'));
const { MODEL_FAMILIES, validateModel } = require(path.join(__dirname, 'mcp-gitlab', 'policy.cjs'));
const { listNotes } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'notes.cjs'));
const { verifyTranscriptsDirsBelongToProject, describeTranscriptsDirEvidence } = require(
  path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'transcripts-dir-project-check.cjs'),
);
const {
  findReportNote,
  nowIso,
  validateDispatchesUnavailable,
  validateFinalizedCompleteness,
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
const { validateTokenSplitInvariants } = require(path.join(__dirname, 'apply-measured-token-splits.cjs'));

const MINE_SCRIPT = path.join(__dirname, 'mine-dispatch-tokens.cjs');
const DEFAULT_OUT_FILE = 'restore-missing-dispatches.out.json';
const DEFAULT_LOG_FILE = 'restore-missing-dispatches.log.json';

let scratchDirCache = null;
function scratchDir() {
  if (!scratchDirCache) {
    scratchDirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-missing-dispatches-'));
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

/**
 * Derives `{family, id}` from a raw model id string (the literal value of
 * a sub-agent transcript's own `"model"` field, e.g. "claude-sonnet-5") by
 * checking which of `policy.cjs`'s own `MODEL_FAMILIES` appears as a
 * substring — never a hand-typed table of every possible id, so a future
 * model naming scheme is picked up automatically as long as it still
 * spells its family out. Returns `null` (never a guessed family) when none
 * matches; the raw id itself is passed straight through as `id`, verbatim,
 * never altered.
 */
function deriveModelFromRawId(rawId) {
  if (typeof rawId !== 'string' || rawId.length === 0) return null;
  const family = MODEL_FAMILIES.find((f) => rawId.includes(f));
  if (!family) return null;
  const candidate = { family, id: rawId };
  const check = validateModel(candidate);
  return check.ok ? candidate : null;
}

/**
 * Reads the FIRST `"model":"..."` occurrence out of one sub-agent
 * transcript file — the literal raw model id `mine-dispatch-tokens.cjs`
 * itself never reports (it only ever mines token usage/attribution). A
 * missing file, or a file with no `"model"` key at all, returns `null`
 * rather than throwing — the caller treats that identically to an
 * unresolvable family (fail this one entry, fail the whole target).
 */
function readFirstModelId(subagentTranscriptPath) {
  if (!fs.existsSync(subagentTranscriptPath)) return null;
  const text = fs.readFileSync(subagentTranscriptPath, 'utf8');
  // A RegExp built from a single-quoted string, deliberately never a bare
  // /"model":"([^"]+)"/  regex LITERAL: the embedded double-quote
  // characters inside that literal defeat scripts/check-default-output-
  // paths.cjs's own naive comment/string stripper (it has no real
  // regex-vs-division tokenizer), which then reads the REST OF THIS FILE
  // as "inside a string" and reports every later DEFAULT_* constant as
  // unused — measured directly, not a style preference.
  const modelFieldRe = new RegExp('"model":"([^"]+)"');
  const m = modelFieldRe.exec(text);
  return m ? m[1] : null;
}

/** The exact sub-agent transcript path convention mine-dispatch-tokens.cjs itself uses. */
function subagentTranscriptPath(sessionPath, agentId) {
  const sessionId = path.basename(sessionPath, '.jsonl');
  return path.join(path.dirname(sessionPath), sessionId, 'subagents', `agent-${agentId}.jsonl`);
}

// ---------------------------------------------------------------------
// Mining phase — reuses mine-dispatch-tokens.cjs via spawnSync (argv
// array, no shell), never re-implements it.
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

/**
 * Scans every top-level `*.jsonl` session under every `transcriptsDirs`
 * entry, mining each with `--all` (no `--windows-file` — see this file's
 * own header for why), and returns a Map `iid -> [candidate, ...]` for
 * every `--restore` target whose own attributed dispatches were found —
 * `candidate` carries everything `applyRestoration` needs: `sessionPath`,
 * `agentId`, `role`, `kind`, `subject`, the five-way split, `started`,
 * `ended`.
 *
 * A session with no sibling `<session-id>/subagents/` directory is the
 * perfectly ordinary shape of a session that never dispatched a sub-agent —
 * it contributes zero dispatches and is NOT an error, exactly the tolerance
 * `backfill-dispatch-tokens.cjs`'s own `mineSession()` already applies (see
 * its header's "REPEATABLE --transcripts-dir" flag description). This is
 * checked HERE, before ever invoking `mine-dispatch-tokens.cjs`, rather than
 * relying on that script's own `--all` mode, which refuses outright ("no
 * subagents directory found") when asked to mine a session with none — that
 * refusal is correct for a caller that already knows a sub-agent transcript
 * should exist (`--agent-id`/`--task` mode), but wrong for this blind sweep
 * over an entire transcripts directory, where "no sub-agent this session" is
 * the overwhelmingly common case, not a defect. Reusing the check rather
 * than reimplementing it, `mineSession()`'s own path convention
 * (`<sessionDir>/<sessionId>/subagents`) is followed verbatim. A session
 * skipped this way is counted in `sessionsSkippedNoSubagents`, reported by
 * the caller — a silent skip in a measurement tool is how under-counts
 * start. Any OTHER failure — a malformed transcript, an unreadable file, or
 * `mine-dispatch-tokens.cjs` exiting non-zero for any other reason — still
 * propagates as a thrown error and aborts the whole run; this is not a
 * blanket try/catch.
 *
 * Each candidate also carries its own `transcriptsDir` (agent-core Task
 * #601, auditing the SAME bare-Task-iid cross-project join agent-core Task
 * #600 fixed in `tools/lib/token-split-resolve.cjs`: a Task iid is unique
 * only WITHIN one GitLab project, and this machine routinely holds
 * transcripts for several projects whose numbering overlaps). This tool's
 * own match here is `d.task === <restore target>` — a bare-iid join,
 * exactly the shape #600 found unsafe once it is trusted across MORE THAN
 * ONE local directory — so the caller (the main loop below) can refuse to
 * pool two directories' own candidates for the same target together,
 * reusing #600's own "never trust a pool spanning more than one project
 * directory" rule verbatim rather than inventing a second one.
 */
function scanForMissingDispatches(transcriptsDirs, targetIids) {
  const byIid = new Map();
  let sessionsScanned = 0;
  let sessionsSkippedNoSubagents = 0;

  for (const transcriptsDir of transcriptsDirs) {
    const files = fs
      .readdirSync(transcriptsDir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => path.join(transcriptsDir, f));

    for (const sessionPath of files) {
      sessionsScanned += 1;
      const sessionId = path.basename(sessionPath, '.jsonl');
      const subagentsDir = path.join(path.dirname(sessionPath), sessionId, 'subagents');
      if (!fs.existsSync(subagentsDir)) {
        sessionsSkippedNoSubagents += 1;
        continue;
      }
      const mined = runMineScript(['--session', sessionPath, '--all']);
      for (const d of mined.dispatches || []) {
        if (!targetIids.has(d.task)) continue;
        if (!byIid.has(d.task)) byIid.set(d.task, []);
        byIid.get(d.task).push({
          sessionPath,
          transcriptsDir,
          agentId: d.agentId,
          role: d.role,
          kind: d.kind,
          subject: d.subject,
          started: d.started,
          ended: d.ended,
          input: d.input,
          output: d.output,
          cache_read: d.cache_read,
          cache_write: d.cache_write,
          cache_write_1h: d.cache_write_1h,
          tokens: d.tokens,
        });
      }
    }
  }

  return { byIid, sessionsScanned, sessionsSkippedNoSubagents };
}

/**
 * PROJECT-DIRECTORY SPAN GUARD (agent-core Task #601), reusing agent-core
 * Task #600's own rule verbatim: a bare Task-iid join (`scanForMissing
 * Dispatches()`'s own `d.task === <target>` match, above) is unique only
 * WITHIN one GitLab project, so a candidate pool for one `--restore` target
 * that traces back to MORE THAN ONE distinct `--transcripts-dir` is exactly
 * as untrustworthy as the cross-project collision #600 measured live (two
 * different local project directories, agent-core Task #320 and
 * kekrop-framework-back Task #320, both existing on the SAME machine at
 * once) — never resolved by picking one directory over the other, or by
 * pooling both, the same "never a guess" discipline every sibling script in
 * this family already applies to an unattributed candidate. Returns the
 * `Set` of distinct `transcriptsDir` values the candidates trace back to;
 * the caller refuses the target outright when this set's own `size` is
 * greater than 1.
 *
 * RESIDUAL GAP, CLOSED SEPARATELY (agent-core Task #605): this guard has
 * nothing to compare when an operator names a SINGLE --transcripts-dir that
 * belongs, in its entirety, to a DIFFERENT GitLab project -- the span set
 * has size 1. main() closes that gap on its own, before any scan happens,
 * via tools/lib/transcripts-dir-project-check.cjs's own live web_url
 * verification against --project -- see that module's own header for the
 * mechanism and its limits.
 */
function candidateProjectDirs(candidates) {
  return new Set(candidates.map((c) => c.transcriptsDir));
}

/**
 * Builds the RESTORED `dispatches[]` array for one Task from its own
 * `candidates` (already filtered to this iid, unsorted) — pure, no
 * network. Returns `{ok: true, dispatches, detail}` when EVERY candidate
 * resolves cleanly (model derivable, token split internally consistent),
 * or `{ok: false, reason}` naming the FIRST candidate that did not — never
 * a partial array with some entries measured and one invented/omitted.
 */
function buildRestoredDispatches(candidates) {
  const sorted = candidates.slice().sort((a, b) => Date.parse(a.started) - Date.parse(b.started));
  const dispatches = [];
  const detail = [];

  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    const seq = i + 1;

    const rawModelId = readFirstModelId(subagentTranscriptPath(c.sessionPath, c.agentId));
    const model = deriveModelFromRawId(rawModelId);
    if (!model) {
      return {
        ok: false,
        reason:
          `candidate seq ${seq} (role="${c.role}", agentId=${c.agentId}, session=${path.basename(c.sessionPath)}): ` +
          `could not resolve a recognized model family from its own sub-agent transcript (raw model id: ${JSON.stringify(rawModelId)})`,
      };
    }

    const values = {
      input: c.input,
      output: c.output,
      cache_read: c.cache_read,
      cache_write: c.cache_write,
      cache_write_1h: c.cache_write_1h,
      tokens: c.tokens,
    };
    const invariant = validateTokenSplitInvariants(values);
    if (!invariant.ok) {
      return {
        ok: false,
        reason: `candidate seq ${seq} (role="${c.role}", agentId=${c.agentId}): measured split failed invariant check: ${invariant.reason}`,
      };
    }

    dispatches.push({
      seq,
      role: c.role,
      kind: c.kind,
      model,
      started: c.started,
      ended: c.ended,
      input: values.input,
      output: values.output,
      cache_read: values.cache_read,
      cache_write: values.cache_write,
      cache_write_1h: values.cache_write_1h,
      tokens: values.tokens,
    });
    detail.push(
      `seq ${seq}: role=${c.role} kind=${c.kind} model=${model.id} session=${path.basename(c.sessionPath)} agentId=${c.agentId}` +
        (c.subject ? ` subject="${c.subject}"` : ''),
    );
  }

  return { ok: true, dispatches, detail };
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
  const args = { restoreTargets: [], transcriptsDirs: [], markUnavailable: [] };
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
      case '--restore':
        args.restoreTargets.push(Number(argv[++i]));
        break;
      case '--transcripts-dir':
        args.transcriptsDirs.push(argv[++i]);
        break;
      case '--mark-unavailable': {
        const raw = argv[++i];
        const eq = raw ? raw.indexOf('=') : -1;
        if (eq <= 0) {
          process.stderr.write(`ERROR: --mark-unavailable expects "<iid>=<reason>", got: ${JSON.stringify(raw)}\n`);
          usage();
        }
        args.markUnavailable.push({ iid: Number(raw.slice(0, eq)), reason: raw.slice(eq + 1) });
        break;
      }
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
  if (args.restoreTargets.length === 0 && args.markUnavailable.length === 0) {
    process.stderr.write('ERROR: at least one --restore or --mark-unavailable is required\n');
    usage();
  }
  if (args.restoreTargets.some((t) => !Number.isInteger(t) || t <= 0)) {
    process.stderr.write('ERROR: every --restore value must be a positive integer Task iid\n');
    usage();
  }
  if (args.restoreTargets.length > 0 && args.transcriptsDirs.length === 0) {
    process.stderr.write('ERROR: --restore requires at least one --transcripts-dir\n');
    usage();
  }
  for (const dir of args.transcriptsDirs) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      process.stderr.write(`ERROR: --transcripts-dir not found or not a directory: ${dir}\n`);
      process.exit(1);
    }
  }
  for (const m of args.markUnavailable) {
    if (!Number.isInteger(m.iid) || m.iid <= 0) {
      process.stderr.write(`ERROR: --mark-unavailable iid must be a positive integer, got: ${JSON.stringify(m.iid)}\n`);
      usage();
    }
    if (!isKnownTokenSplitUnmeasurableReason(m.reason)) {
      process.stderr.write(
        `ERROR: --mark-unavailable reason "${m.reason}" is not one of tools/lib/token-split-reason.cjs's own closed set\n`,
      );
      process.exit(1);
    }
  }

  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  if (!args.log) args.log = path.join(scratchDir(), DEFAULT_LOG_FILE);

  const projectEncoded = encodeURIComponent(args.project);

  let client;
  try {
    client = resolveClient(args.host, args.secretsDir);
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exit(1);
  }

  // PROJECT-DIRECTORY MEMBERSHIP CHECK (agent-core Task #605, Issue #595 --
  // the residual gap candidateProjectDirs()'s own header admits: a SINGLE
  // --transcripts-dir belonging wholly to a DIFFERENT GitLab project has
  // span 1, so that guard never fires against it). Only meaningful when
  // --restore is actually in play -- --mark-unavailable needs no
  // --transcripts-dir at all. Verify every named directory against
  // --project's own live web_url BEFORE any scan happens -- see
  // tools/lib/transcripts-dir-project-check.cjs's own header for the
  // verification mechanism and, just as important, what it does NOT prove.
  if (args.transcriptsDirs.length > 0) {
    let expectedProjectWebUrl;
    try {
      const projectRes = await client.rest({ method: 'GET', path: `/projects/${projectEncoded}` });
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

  async function fetchFinalized(iid) {
    let notes;
    try {
      notes = await listNotes(client, projectEncoded, iid);
    } catch (e) {
      return { ok: false, reason: `could not list notes: ${e.message}` };
    }
    const found = findReportNote(notes);
    if (!found) return { ok: false, reason: `Task #${iid} carries no kekrop-task-report/1 report note` };
    if (found.report.draft !== false) {
      return { ok: false, reason: `Task #${iid}'s report is still a draft (draft=true) — out of this tool's scope` };
    }
    return { ok: true, found };
  }

  const results = [];
  let hadError = false;

  async function writeOrPreview(iid, corrected, entry, noteId) {
    if (!args.write) {
      results.push({ iid, ok: true, wrote: false, changedFields: entry.fields, reasonPreview: entry.reason });
      return true;
    }
    const logEntries = fs.existsSync(args.log) ? JSON.parse(fs.readFileSync(args.log, 'utf8')) : [];
    logEntries.push({ iid, noteId, fields: entry.fields, reason: entry.reason, at: entry.at });
    fs.writeFileSync(args.log, JSON.stringify(logEntries, null, 2), 'utf8');

    const persisted = await persistReport(client, projectEncoded, iid, noteId, corrected);
    if (!persisted.ok) {
      results.push({ iid, ok: false, reason: `write refused: ${persisted.rule}: ${persisted.reason}` });
      hadError = true;
      process.stderr.write(`ERROR: task #${iid}: write refused: ${persisted.reason}\n`);
      process.stderr.write('HARD STOP: refusing to touch any further Task after a write-time failure.\n');
      return false;
    }
    results.push({ iid, ok: true, wrote: true, changedFields: entry.fields, noteId });
    process.stdout.write(`TASK ${iid}: WROTE (${Object.keys(entry.fields).join(', ')})\n`);
    return true;
  }

  // -----------------------------------------------------------------
  // RESTORE mode
  // -----------------------------------------------------------------
  if (args.restoreTargets.length > 0) {
    const reportsByIid = new Map();
    for (const iid of args.restoreTargets) {
      const fetched = await fetchFinalized(iid);
      if (!fetched.ok) {
        results.push({ iid, ok: false, reason: fetched.reason });
        continue;
      }
      const dispatches = Array.isArray(fetched.found.report.dispatches) ? fetched.found.report.dispatches : [];
      if (dispatches.length !== 0) {
        results.push({
          iid,
          ok: false,
          reason: `report already carries ${dispatches.length} dispatches[] entr${dispatches.length === 1 ? 'y' : 'ies'} — --restore is for a genuinely empty array only`,
        });
        continue;
      }
      reportsByIid.set(iid, fetched.found);
    }

    if (reportsByIid.size > 0) {
      const targetIids = new Set(reportsByIid.keys());
      process.stdout.write(`Scanning ${args.transcriptsDirs.length} transcripts director${args.transcriptsDirs.length === 1 ? 'y' : 'ies'} for ${targetIids.size} --restore target(s)...\n`);
      const { byIid, sessionsScanned, sessionsSkippedNoSubagents } = scanForMissingDispatches(args.transcriptsDirs, targetIids);
      process.stdout.write(
        `Scanned ${sessionsScanned} session(s) (${sessionsSkippedNoSubagents} contributed zero dispatches — no subagents/ directory); ` +
          `attributed dispatches found for ${byIid.size} of ${targetIids.size} target(s).\n`,
      );

      for (const [iid, found] of reportsByIid.entries()) {
        const candidates = byIid.get(iid) || [];
        if (candidates.length === 0) {
          results.push({
            iid,
            ok: false,
            reason:
              'no attributed dispatch found across the given --transcripts-dir(s) for this Task — if this ' +
              'is genuinely unrecoverable, use --mark-unavailable <iid>=<reason> instead; this tool never ' +
              'auto-converts a failed restore into a permanent marker',
          });
          if (hadError) break;
          continue;
        }

        // PROJECT-DIRECTORY SPAN GUARD (agent-core Task #601/#600) — see
        // candidateProjectDirs()'s own header. Refuse rather than pool
        // candidates that trace back to more than one distinct
        // --transcripts-dir for the SAME Task iid: a bare-iid match spanning
        // two directories can never be told apart, from this data alone,
        // from two different GitLab projects' own dispatches coincidentally
        // sharing the same iid.
        const spanningDirs = candidateProjectDirs(candidates);
        if (spanningDirs.size > 1) {
          results.push({
            iid,
            ok: false,
            reason:
              `candidates for this Task span ${spanningDirs.size} distinct --transcripts-dir directories ` +
              `(${[...spanningDirs].join(', ')}) — refusing to pool them: a bare Task-iid match cannot tell ` +
              'a single GitLab project legitimately split across directories apart from two different ' +
              'GitLab projects coincidentally sharing this iid (agent-core Task #600/#601). Re-run with ' +
              '--transcripts-dir limited to directories that genuinely belong to --project, one at a time ' +
              'if needed, and inspect each result before combining them by hand.',
          });
          if (hadError) break;
          continue;
        }

        const built = buildRestoredDispatches(candidates);
        if (!built.ok) {
          results.push({ iid, ok: false, reason: `restoration failed, no partial write: ${built.reason}` });
          continue;
        }

        const corrected = Object.assign({}, found.report, { dispatches: built.dispatches });
        const shapeCheck = validateFinalizedReport(corrected);
        if (!shapeCheck.ok) {
          results.push({ iid, ok: false, reason: `restored report fails the finalized schema: ${shapeCheck.reason}` });
          hadError = true;
          continue;
        }
        const completenessCheck = validateFinalizedCompleteness(corrected);
        if (!completenessCheck.ok) {
          results.push({ iid, ok: false, reason: `restored report fails completeness: ${completenessCheck.reason}` });
          hadError = true;
          continue;
        }

        const entry = {
          at: nowIso(),
          reason:
            `dispatches[] restored: ${built.dispatches.length} missing entr` +
            `${built.dispatches.length === 1 ? 'y' : 'ies'} recovered — this report's own dispatches[] was empty, ` +
            'with no per-round entry ever appended live. Rebuilt via tooling/mine-dispatch-tokens.cjs\'s exact ' +
            `task-notification join against local Claude Code session transcripts. ${built.detail.join('; ')}.`,
          fields: { dispatches: { from: [], to: built.dispatches } },
        };
        const withCorrection = Object.assign({}, corrected, {
          corrections: (Array.isArray(found.report.corrections) ? found.report.corrections : []).concat([entry]),
        });

        const ok = await writeOrPreview(iid, withCorrection, entry, found.note.id);
        if (!ok) break;
      }
    }
  }

  // -----------------------------------------------------------------
  // MARK-UNAVAILABLE mode
  // -----------------------------------------------------------------
  if (!hadError) {
    for (const { iid, reason } of args.markUnavailable) {
      const fetched = await fetchFinalized(iid);
      if (!fetched.ok) {
        results.push({ iid, ok: false, reason: fetched.reason });
        continue;
      }
      const report = fetched.found.report;
      const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
      if (dispatches.length !== 0) {
        results.push({
          iid,
          ok: false,
          reason: `report already carries ${dispatches.length} dispatches[] entr${dispatches.length === 1 ? 'y' : 'ies'} — nothing for dispatchesUnavailable to explain`,
        });
        continue;
      }
      const existing = report.dispatchesUnavailable;
      if (existing && typeof existing === 'object' && existing.reason === reason) {
        results.push({ iid, ok: true, nothingToDo: true, reason: 'already carries this exact dispatchesUnavailable reason' });
        continue;
      }
      if (existing && typeof existing === 'object' && existing.reason !== reason) {
        results.push({
          iid,
          ok: false,
          reason: `report already carries dispatchesUnavailable.reason="${existing.reason}" — this tool never silently overwrites a different prior answer`,
        });
        continue;
      }

      const corrected = Object.assign({}, report, { dispatchesUnavailable: { reason } });
      const fieldCheck = validateDispatchesUnavailable(corrected.dispatchesUnavailable, corrected.dispatches);
      if (!fieldCheck.ok) {
        results.push({ iid, ok: false, reason: `dispatchesUnavailable failed validation: ${fieldCheck.reason}` });
        hadError = true;
        continue;
      }
      const shapeCheck = validateFinalizedReport(corrected);
      if (!shapeCheck.ok) {
        results.push({ iid, ok: false, reason: `corrected report fails the finalized schema: ${shapeCheck.reason}` });
        hadError = true;
        continue;
      }

      const entry = {
        at: nowIso(),
        reason:
          `dispatches[] confirmed permanently unrecoverable (reason="${reason}") — tooling/mine-dispatch-tokens.cjs's ` +
          'exact task-notification join against local Claude Code session transcripts resolved to zero attributed ' +
          'dispatches for this report, across every transcripts directory this run scanned.',
        fields: { dispatchesUnavailable: { from: existing || null, to: { reason } } },
      };
      const withCorrection = Object.assign({}, corrected, {
        corrections: (Array.isArray(report.corrections) ? report.corrections : []).concat([entry]),
      });

      const ok = await writeOrPreview(iid, withCorrection, entry, fetched.found.note.id);
      if (!ok) break;
    }
  }

  fs.writeFileSync(args.out, JSON.stringify({ generatedAt: nowIso(), results }, null, 2), 'utf8');
  process.stdout.write(
    `${args.write ? 'WRITE' : 'DRY-RUN'}: results=${results.length} errors=${results.filter((r) => !r.ok).length} out=${args.out}\n`,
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
    deriveModelFromRawId,
    readFirstModelId,
    subagentTranscriptPath,
    buildRestoredDispatches,
    scanForMissingDispatches,
    candidateProjectDirs,
  };
}
