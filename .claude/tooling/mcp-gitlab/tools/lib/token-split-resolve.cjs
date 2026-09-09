// VENDORED from agent-core@v2.0.17 — do not edit here; open a task in agent-core
/*
 * tools/lib/token-split-resolve.cjs — `report_finalize`'s own token-split
 * resolution (Task #540, the consuming half of Issue #537's SETTLED
 * design; extended by Task #551's own "Step 0" and Task #554's own
 * time-windowed step 2, both below). Read Issue #537's "SETTLED
 * 2026-09-06" section first.
 *
 * THE CONTRACT THIS MODULE REPLACES. Before this Task, `report_finalize`
 * took a caller-supplied `tokensUnavailable` free-text reason on faith and
 * refused to finalize an all-null `dispatches[]` without one
 * (`validateTokenSplitPresence`, `tools/lib/report-schema.cjs`). That
 * refusal is GONE — Task #540's own "closing must not become harder": a
 * Task whose split is genuinely unrecoverable must still close. What
 * replaces it is this module, called UNCONDITIONALLY by `report-
 * finalize.cjs`, before the report is ever persisted:
 *
 *   0. (Task #551) a `dispatches[]` entry that recorded its OWN `agent_id`
 *      (and `session_id`) at append time resolves DIRECTLY against the
 *      local journal, keyed on that exact pair — no label/notification join
 *      needed at all, since the report itself already names the dispatched
 *      sub-session. Positionally matched, chronologically, the SAME
 *      gap-guarded shape as step 1 below, scoped to the `agent_id` instead
 *      of the role (`resolveTokenSplit`'s own "Step 0"). An entry with no
 *      recorded `agent_id` (every report finalized before this field
 *      existed) is untouched by this step and falls straight through to
 *      step 1, UNCHANGED — "prefers the recorded key, falls back to the
 *      notification join for an entry that has none";
 *   1. the local dispatch-token-journal (Task #539) — entries matching this
 *      Task, by role (Task #548 dropped `kind` from this match — see
 *      "MATCHING, WHEN MORE THAN ONE CANDIDATE EXISTS FOR THE SAME ROLE"
 *      below for why), and ONLY for a role whose local journal-entry count
 *      exactly equals its own `dispatches[]` count (Task #548 rework r1's
 *      "GAP GUARD", inline above `resolveTokenSplit`'s own step 1 — a lost
 *      journal line is otherwise silently folded into the NEXT stop's own
 *      delta, undetectable from the journal's own local history alone).
 *      That equality check is NECESSARY, NOT SUFFICIENT (Task #548 rework
 *      r2, a known, accepted residual — see `dispatch-token-journal.cjs`'s
 *      own "THE COUNT CROSS-CHECK IS NECESSARY, NOT SUFFICIENT" for the
 *      full reasoning): a coincidental loss-plus-duplicate for the SAME
 *      role leaves the count numerically unchanged and is not detected by
 *      this check at all;
 *   2. no journal entry trusted for a given unmeasured dispatch's own role
 *      (step 1's GAP GUARD refused it, or there was no journal entry for it
 *      at all) → the local parent-session transcript(s) this machine holds,
 *      discovered the SAME way `tooling/mine-dispatch-tokens.cjs`'s own
 *      `--task` CLI mode already discovers one for a Task (a
 *      `<task-notification>` naming "<role> · #<iid> · <subject>"), but
 *      split across that role's own several dispatches[] windows by real
 *      per-message TIME (Task #554, replacing this step's own former
 *      role-only POSITIONAL match — see `resolveTokenSplit`'s own step 2 for
 *      the defect that replaced and the fix itself: `bucketAgentMessages()`,
 *      reused verbatim from `mine-dispatch-tokens.cjs`);
 *   3. neither, or more than one distinct transcript survives for the same
 *      role (step 2's own genuinely ambiguous shape, never guessed through)
 *      → this module NEVER refuses; it reports back that the dispatch
 *      stayed unmeasured, and `report-finalize.cjs` writes the
 *      machine-readable reason itself (`tools/lib/token-split-reason.cjs`).
 *
 * STEP 0 DOES NOT REPLACE STEPS 1-3 — IT ONLY SHRINKS WHAT THEY SEE (Task
 * #551's own explicit scope limit). One `agent_id` still serves EVERY round
 * of a resumed sub-session — the id alone can never separate this Task's
 * own seq 1 from its seq 3 of the same agent, only the pair (`agent_id`,
 * chronological order) can, which is exactly what Step 0 reconstructs from
 * `dispatches[]`'s own append order. Task #548's delta computation (the
 * journal's own `deriveRoundUsage()`, `dispatch-token-journal.cjs`) is what
 * makes each journal LINE already carry one round's own usage rather than a
 * cumulative total — Step 0 does not duplicate or replace that; it only
 * picks which journal line belongs to which report entry with a stronger
 * key than role-based attribution ever could.
 *
 * WHY THIS MODULE NEVER CHOOSES `ATTRIBUTION_UNRESOLVABLE` (Task #544).
 * `token-split-reason.cjs`'s closed set also carries a fourth value for a
 * transcript that plainly still exists on disk but that the
 * `<task-notification>` join below simply never named this Task in. This
 * module cannot tell that condition apart from step 3's own
 * `DISPATCH_INTERRUPTED_UNREADABLE` case: both look identical from here —
 * zero notifications naming this `taskIid` anywhere this call searched.
 * Distinguishing them needs secondary, out-of-band correlation this
 * function deliberately does not attempt (e.g. grepping every local
 * sub-agent transcript for the Task's own branch name, the way Task #544's
 * own investigation did by hand — `docs/decisions/task-close.md`) — the
 * exact "reconstruction" class of guess this repository's own investigation
 * record ruled out of scope for automatic tooling. So this function's own
 * step 3 still only ever produces `TRANSCRIPT_GONE` or
 * `DISPATCH_INTERRUPTED_UNREADABLE`; `ATTRIBUTION_UNRESOLVABLE` is written
 * only by a human-directed retroactive repair that has already done that
 * correlation (`tooling/restore-missing-dispatches.cjs`'s own
 * `--mark-unavailable` mode today), never by a live `report_finalize` call.
 *
 * REUSE, NEVER A SECOND IMPLEMENTATION — the explicit requirement both this
 * Task and its sibling #539 state in their own text (and Task #554 after
 * it, for the same reason). Every byte of actual parsing/mining logic here
 * is a call into an ALREADY-SHIPPED function: `tooling/dispatch-token-
 * journal.cjs`'s own `readJournalEntries` (the one journal reader, Task
 * #539) and `tooling/mine-dispatch-tokens.cjs`'s own
 * `parseNotifications`/`subagentsDirFor`/`subagentFilePath`/`bucketAgentMessages`
 * (widened into that file's own exports by this Task and #540 specifically
 * so this module never re-derives any of the four). This file's own job is
 * ORCHESTRATION ONLY: which local directories to look in, and how to match
 * a report's own unmeasured `dispatches[]` entries against what those two
 * modules find — neither module had to auto-discover "every local Claude
 * Code project directory" before, because `mine-dispatch-tokens.cjs` is
 * always invoked with an explicit `--session`, and `dispatch-token-
 * journal.cjs` is always invoked with a transcript path already in hand.
 *
 * WHY THIS MODULE SCANS EVERY LOCAL PROJECT DIRECTORY, NOT JUST ONE. A
 * dispatch's own journal line and parent-session transcript both live under
 * `~/.claude/projects/<sanitized-checkout-path>/` — a directory keyed off
 * the LOCAL CHECKOUT PATH, not off the GitLab project identity
 * (`tooling/backfill-dispatch-tokens.cjs`'s own header records this exact
 * fact: the SAME GitLab project can legitimately have transcripts split
 * across more than one such directory, because the checkout path changed
 * at some point). This MCP server process has no reliable way to know
 * which of those directories corresponds to whichever checkout it happens
 * to be running against right now — so rather than guess one, it searches
 * every directory this machine holds under the projects root and matches
 * by TASK IID (a global, unambiguous key, embedded in the dispatch label
 * itself) rather than by directory identity. This mirrors `backfill-
 * dispatch-tokens.cjs`'s own `mineAllSessions()` merge-first-then-attribute
 * shape (its own header: "one shared attribution set, never NULL what the
 * other run just filled") — the difference is that tool takes its
 * directory list as an explicit CLI argument, while this module, running
 * inside a long-lived MCP server process with no CLI argument to receive,
 * discovers the root itself (default `~/.claude/projects`, overridable via
 * `MCP_GITLAB_CLAUDE_PROJECTS_DIR` for a test fixture — the identical
 * "explicit override wins outright" idiom `tooling/mcp-gitlab/log-paths.cjs`
 * already uses for its own directory).
 *
 * MATCHING, WHEN MORE THAN ONE CANDIDATE EXISTS FOR THE SAME ROLE — BY ROLE
 * ONLY, NEVER ALSO `kind` (Task #548, superseding this section's own
 * original "(role, kind)" design). A Task routinely carries more than one
 * dispatch of the same role across several rounds — the ordinary "rework
 * r<N>" case, or a role resumed several times in a row. `kind` looks like
 * an obvious second matching key, but it is NOT a reliable one on the
 * candidate side: `parseNotifications()` keeps only the LAST
 * `<task-notification>` seen for a given `agent_id` (its own documented
 * rule), so every candidate journal entry or transcript match attributed
 * through that SAME `agent_id` carries the identical `kind` — even though
 * the report's own dispatches[] correctly records some of that agent_id's
 * rounds as "initial" and others as "rework r<N>". Requiring an exact
 * `kind` match would silently strand every round whose kind differs from
 * whichever value the notification happened to freeze — precisely the
 * defect Task #548 measured on a real Task (several rework rounds
 * finalizing `dispatch-interrupted-unreadable` while their own transcripts
 * sat readable on disk, because they could never match the single frozen
 * "initial" kind their shared agent_id's last notification carried).
 * Candidates on BOTH sides are sorted into a single chronological order
 * (journal: its own `ts`, the moment the `SubagentStop` hook appended the
 * line; transcript: the notification's own `notifiedAt`), then matched
 * POSITIONALLY within each ROLE group — the Nth still-unmeasured report
 * entry for a given role is matched against the Nth not-yet-consumed
 * candidate for that same role, `kind` carried along on the matched entry
 * purely as data, never as a filter. This is the SAME role-only filter
 * `tooling/mine-dispatch-tokens.cjs`'s own `--all --windows-file` mode
 * already uses (`roleWindows = taskWindows.filter((w) => w.role ===
 * notif.role)`, no `kind` anywhere in that filter either) — this module's
 * own matching rule now converges with that already-shipped reference
 * design instead of diverging from it.
 *
 * THE ABOVE DESCRIBES STEP 1 (the journal) ONLY, AS OF TASK #554. Step 2
 * (the transcript fallback) no longer matches candidates positionally at
 * all — see `resolveTokenSplit`'s own step 2 comment for why a POSITIONAL
 * match on this side specifically was measured to answer wrong (one
 * candidate's whole-transcript total landed on the wrong round) and what
 * replaced it (per-message TIME windowing via `bucketAgentMessages()`).
 * Step 2 still discovers its CANDIDATE transcripts role-only, exactly as
 * described above — only what it does once a single candidate survives has
 * changed.
 *
 * A JOURNAL MATCH IS ALWAYS "MEASURED", EVEN WHEN ALL-ZERO.
 * `buildJournalEntry` (Task #539) defaults every one of the five numeric
 * fields to `0`, never `null`, when the mined transcript carried no usage
 * at all — a genuine, if unusual, ZERO measurement, never the ABSENCE of
 * one. This module therefore treats every journal entry it finds as a
 * successful resolution, never re-checks it for "was it really measured".
 *
 * AN ENTRY IS "UNMEASURED" BY THE SAME ALL-OR-NOTHING RULE `report-
 * schema.cjs`'s `validateTokenSplit` already enforces on write: a
 * dispatches[] entry's six token fields are either ALL present or ALL
 * null/absent, never partial (`report-append-dispatch.cjs`/`report-patch-
 * dispatch.cjs` refuse a partial split outright) — so checking any ONE of
 * the five raw fields for null/absent is sufficient to classify the whole
 * entry; this module does not re-derive or re-validate that invariant, it
 * relies on it having already been enforced upstream.
 *
 * A JOURNAL ENTRY'S `task`/`role`/`kind` ARE ALMOST ALWAYS NULL ON A REAL
 * LINE — ATTRIBUTED HERE, BY `agent_id`, NEVER LEFT TO THE HOOK (Task #548).
 * `tooling/dispatch-token-journal.cjs`'s own header ("DEFECT 1") records
 * the measurement this fix is built on: the `SubagentStop` hook that writes
 * a journal line never receives a usable dispatch label, from either the
 * payload it is handed or the parent transcript (not yet written at that
 * point) — so `task`/`role`/`kind` are `null` on essentially every real
 * journal line, permanently, by construction, not a defect this module can
 * fix by parsing harder. What EVERY journal line does reliably carry is its
 * own `agent_id` — the same join key `parseNotifications()` already keys its
 * own Map by. `journalEntriesForTask()` below therefore resolves a journal
 * entry's EFFECTIVE `task`/`role`/`kind` as: the entry's own value when
 * present (never overridden — a hand-repaired or future-harness entry that
 * already carries one is trusted as-is), otherwise the value from THIS
 * MACHINE's own local `<task-notification>` history for that same
 * `agent_id` (built once per call by `buildAgentAttributionMap()`, reusing
 * `parseNotifications()` verbatim — no second label-parsing rule). This is
 * the SAME attribution `transcriptMatchesForTask()` below already performs
 * for its own (transcript-fallback) step — the two steps share one notion
 * of "which Task does this agent_id belong to" for DISCOVERY, they simply
 * differ in what they do once a candidate is found: the journal step trusts
 * the journal's own already-measured numbers directly (see
 * `deriveRoundUsage()` in `dispatch-token-journal.cjs` for why those numbers
 * are already this ROUND's own, never a running total, once #548 has
 * shipped), while the transcript-fallback step (Task #554) buckets that
 * transcript's own messages by real time against the role's own
 * dispatches[] windows instead of trusting any journal-derived number at
 * all.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { JOURNAL_FILENAME, readJournalEntries } = require('../../../dispatch-token-journal.cjs');
const { parseNotifications, subagentsDirFor, subagentFilePath, bucketAgentMessages } = require('../../../mine-dispatch-tokens.cjs');
const { TOKEN_SPLIT_UNMEASURABLE_REASON } = require('./token-split-reason.cjs');

const RAW_TOKEN_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h'];

/**
 * Resolves the projects root this module searches — `~/.claude/projects` by
 * default, overridden wholesale (no fallback layered under it) by
 * `MCP_GITLAB_CLAUDE_PROJECTS_DIR` when set — the identical override
 * contract `tooling/mcp-gitlab/log-paths.cjs`'s own `resolveLogDir()`
 * already documents for its sibling directory, and the one a committed
 * test fixture actually needs (this module reads real local files; a test
 * must be able to point it at a scratch tree instead of the real
 * `~/.claude/projects`, which does not exist at all in CI).
 */
function resolveProjectsRoot() {
  const override = process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR;
  if (typeof override === 'string' && override.trim() !== '') {
    return path.resolve(override);
  }
  return path.join(os.homedir(), '.claude', 'projects');
}

/** Every immediate subdirectory of `root` — one per local Claude Code project directory. Returns `[]` when `root` does not exist at all (never an error: a fresh machine with no local transcript history is a legitimate, if unhelpful, state). */
function listProjectDirs(root) {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(root, e.name));
}

/** Every top-level `*.jsonl` session transcript directly under `projectDir` — never descending into a session's own `subagents/` directory, exactly like `backfill-dispatch-tokens.cjs`'s own `mineAllSessions`. */
function listSessionFiles(projectDir) {
  if (!fs.existsSync(projectDir)) return [];
  return fs
    .readdirSync(projectDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.jsonl'))
    .map((e) => path.join(projectDir, e.name));
}

/**
 * Every LOCAL `<task-notification>` this machine holds, across every
 * project directory under `root`, merged into ONE Map `agent_id -> notif`
 * (`{role, task, kind, subject, order, notifiedAt}`, `parseNotifications()`'s
 * own shape) — the join `journalEntriesForTask()` below needs to attribute
 * a real journal line, whose own `task`/`role`/`kind` are almost always
 * `null` (this file's own header, "A JOURNAL ENTRY'S task/role/kind ARE
 * ALMOST ALWAYS NULL"). An `agent_id` already present from an earlier
 * project directory's own session is never overwritten by a later one —
 * a genuine cross-session collision on the SAME `agent_id` has never been
 * observed and would be a fact about the data worth investigating by hand,
 * never something to silently resolve by picking whichever session this
 * scan happened to reach first or last.
 */
function buildAgentAttributionMap(root) {
  const map = new Map();
  for (const projectDir of listProjectDirs(root)) {
    for (const sessionPath of listSessionFiles(projectDir)) {
      for (const [agentId, notif] of parseNotifications(sessionPath)) {
        if (!map.has(agentId)) map.set(agentId, notif);
      }
    }
  }
  return map;
}

/**
 * Every local dispatch-token-journal line attributable to `taskIid`, across
 * EVERY project directory under `root`, sorted ascending by the line's own
 * `ts` (append time) — the chronological order candidates are matched in.
 * Reuses `readJournalEntries` verbatim (Task #539) — an absent journal file
 * for a given project directory contributes nothing, never an error.
 *
 * ATTRIBUTION (Task #548): a raw entry's own `task`/`role`/`kind` are used
 * as-is when present (never overridden); when `null` (the ordinary case for
 * a real line — this file's own header) they are resolved from
 * `buildAgentAttributionMap()`'s own `agent_id -> notif` join instead. An
 * entry whose `agent_id` has no local notification at all (the parent
 * session has since been pruned, or genuinely never existed on this
 * machine) stays unattributed and is correctly excluded below, exactly as
 * before this fix — this function still never guesses a Task for a line it
 * cannot actually place.
 */
function journalEntriesForTask(taskIid, root) {
  const attribution = buildAgentAttributionMap(root);
  const entries = [];
  for (const projectDir of listProjectDirs(root)) {
    const journalPath = path.join(projectDir, JOURNAL_FILENAME);
    for (const entry of readJournalEntries(journalPath)) {
      if (!entry) continue;
      const notif = typeof entry.agent_id === 'string' ? attribution.get(entry.agent_id) : undefined;
      const task = entry.task !== null && entry.task !== undefined ? entry.task : notif ? notif.task : null;
      if (task !== taskIid) continue;
      const role = entry.role !== null && entry.role !== undefined ? entry.role : notif ? notif.role : null;
      const kind = entry.kind !== null && entry.kind !== undefined ? entry.kind : notif ? notif.kind : null;
      entries.push(Object.assign({}, entry, { task, role, kind }));
    }
  }
  entries.sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')));
  return entries;
}

/**
 * Every RAW local dispatch-token-journal line whose own `agent_id` exactly
 * equals `agentId`, across EVERY project directory under `root`, sorted
 * ascending by the line's own `ts` — agent-core Task #551's own "prefer the
 * recorded key" step. Unlike `journalEntriesForTask()` above, this performs
 * NO notification/label attribution at all: `agentId` is already the
 * report's own recorded value (`report_append_dispatch` now requires it),
 * so a raw journal line naming it is already known to belong to this exact
 * dispatched sub-session — there is nothing left to join.
 *
 * `sessionId`, when the caller has one (the report entry's own recorded
 * `session_id`), narrows the match further: a journal line whose own
 * `session_id` is a non-null string must equal it, or the line is not a
 * candidate at all. A journal line whose own `session_id` is `null` (an
 * older or lost value — see `dispatch-token-journal.cjs`'s own "DEFECT 1")
 * is still accepted on `agent_id` alone — this is strictly LESS restrictive
 * than the ordinary case, never more, and is no weaker than
 * `journalEntriesForTask()`'s own long-standing willingness to trust a bare
 * `agent_id` match with no session check at all.
 */
function journalEntriesForAgent(sessionId, agentId, root) {
  const entries = [];
  for (const projectDir of listProjectDirs(root)) {
    const journalPath = path.join(projectDir, JOURNAL_FILENAME);
    for (const entry of readJournalEntries(journalPath)) {
      if (!entry || entry.agent_id !== agentId) continue;
      if (entry.session_id !== null && entry.session_id !== undefined && entry.session_id !== sessionId) continue;
      entries.push(entry);
    }
  }
  entries.sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')));
  return entries;
}

/**
 * Every LOCAL parent-session notification naming `taskIid`, across every
 * project directory under `root`, resolved to its own sub-agent transcript
 * path (`transcriptExists` records whether that file is actually still on
 * disk — the TRANSCRIPT_GONE case) and sorted ascending by the
 * notification's own `notifiedAt` (falling back to the empty string, sorted
 * first, when a notification carried none — the same "never guessed"
 * discipline `parseNotifications` itself already applies to a missing
 * timestamp). Reuses `parseNotifications`/`subagentsDirFor`/
 * `subagentFilePath` verbatim (`tooling/mine-dispatch-tokens.cjs`) — no
 * second label-matching regex, no second directory-derivation rule.
 */
function transcriptMatchesForTask(taskIid, root) {
  const matches = [];
  for (const projectDir of listProjectDirs(root)) {
    for (const sessionPath of listSessionFiles(projectDir)) {
      const notifications = parseNotifications(sessionPath);
      const subagentsDir = subagentsDirFor(sessionPath);
      for (const [agentId, notif] of notifications) {
        if (notif.task !== taskIid) continue;
        const transcriptPath = subagentFilePath(subagentsDir, agentId);
        matches.push({
          agentId,
          role: notif.role,
          kind: notif.kind,
          notifiedAt: notif.notifiedAt,
          sessionPath,
          transcriptPath,
          transcriptExists: fs.existsSync(transcriptPath),
        });
      }
    }
  }
  matches.sort((a, b) => String(a.notifiedAt || '').localeCompare(String(b.notifiedAt || '')));
  return matches;
}

/** True iff `entry` carries no measured token split at all — every one of the five raw fields null/absent (see this file's own header, "AN ENTRY IS 'UNMEASURED'"). */
function isUnmeasured(entry) {
  return RAW_TOKEN_FIELDS.every((f) => entry[f] === null || entry[f] === undefined);
}

/** Writes a measured five-field split (plus the derived `tokens` sum, the identical formula `report-schema.cjs`'s own `validateTokenSplit` checks on write) onto `entry`, in place. */
function applyUsage(entry, usage) {
  for (const f of RAW_TOKEN_FIELDS) entry[f] = typeof usage[f] === 'number' ? usage[f] : 0;
  entry.tokens = entry.input + entry.output + entry.cache_read + entry.cache_write;
}

/**
 * The whole three-step resolution for one report's `dispatches[]`
 * (Task #540's own contract, this file's own header). Never mutates the
 * caller's own array/entries — every entry in the returned `dispatches` is
 * a shallow copy, exactly like `sweepOpenDispatchWindows`'s own contract
 * (`tools/lib/report-schema.cjs`) this module is deliberately modeled on.
 *
 * Returns `{dispatches, reason, resolvedSeqs}`:
 *   - `dispatches` — the same-length array, each entry's token fields
 *     filled in wherever this call could resolve them;
 *   - `reason` — `null` when every entry is now measured (or `dispatches`
 *     was empty to begin with — this module never invents a reason for an
 *     empty list, see `token-split-reason.cjs`'s own header on
 *     `NO_DISPATCHES`), otherwise one of `TOKEN_SPLIT_UNMEASURABLE_REASON`'s
 *     two resolution-outcome values;
 *   - `resolvedSeqs` — the `seq` of every entry this call actually filled
 *     in, `[]` when none — so a caller can log/report what happened without
 *     re-diffing the two arrays itself.
 *
 * NEVER REFUSES — this function has no error return at all; "closing must
 * not become harder" (Task #540) means the caller (`report-finalize.cjs`)
 * always has SOMETHING to persist, measured or explained.
 */
function resolveTokenSplit({ dispatches, taskIid }) {
  const list = Array.isArray(dispatches) ? dispatches.map((d) => Object.assign({}, d)) : [];
  if (list.length === 0) {
    return { dispatches: list, reason: null, resolvedSeqs: [] };
  }

  const unmeasured = list.map((d, index) => ({ d, index })).filter(({ d }) => isUnmeasured(d));
  if (unmeasured.length === 0) {
    return { dispatches: list, reason: null, resolvedSeqs: [] };
  }

  const root = resolveProjectsRoot();
  const resolvedSeqs = [];

  // Step 0 (agent-core Task #551): an entry carrying its OWN recorded
  // `agent_id` (and, when it also has one, `session_id`) resolves directly
  // against the local journal — no label/notification join needed at all,
  // since the report itself already names the exact dispatched sub-session.
  // "Prefers the recorded key, falls back to the notification join for an
  // entry that has none" (this Task's own "Done when"): entries with no
  // `agent_id` recorded (every report finalized before this field existed)
  // are simply never grouped here and fall straight through to Step 1
  // below, UNCHANGED.
  //
  // Grouped and positionally matched exactly like Step 1's own role-based
  // match — chronological order on both sides, the SAME gap-guard
  // discipline (a count mismatch defers rather than guesses) — because an
  // `agent_id` is not by itself enough either: this Task's own honest limit,
  // restated here because it drives this step's own shape, is that ONE
  // `agent_id` serves EVERY round of a resumed sub-session, so the id alone
  // can never tell this entry's own round apart from a sibling round
  // sharing it. What identifies a round is the pair (`agent_id`,
  // chronological order) — and `dispatches[]`'s own append order (already
  // `seq`-ordered, since `list` is exactly the report's own array) IS that
  // chronological order on the report side; the local journal's own `ts`
  // is the matching chronological order on the journal side.
  const agentGroups = new Map(); // agentId -> [{d, index}], in report append order
  for (const item of unmeasured) {
    const agentId = item.d.agent_id;
    if (typeof agentId !== 'string' || agentId === '') continue;
    if (!agentGroups.has(agentId)) agentGroups.set(agentId, []);
    agentGroups.get(agentId).push(item);
  }
  for (const [agentId, items] of agentGroups) {
    const sessionId = items[0].d.session_id;
    // The SAME gap guard as Step 1's own `gapTrustedRoles`, scoped to this
    // exact `agent_id` instead of a whole role: every real round of this
    // agent — measured or not — has exactly one dispatches[] entry, written
    // durably by report_append_dispatch at dispatch time. A mismatch against
    // the local journal's own line count for this (session_id, agent_id)
    // pair is the identical undetectable-loss signature Step 1's own header
    // documents (`dispatch-token-journal.cjs`'s "DEFECT 3") — this step
    // defers those entries to Step 1/2/3 below rather than guess.
    const allForAgentInOrder = list.filter((d) => d.agent_id === agentId);
    const journalForAgent = journalEntriesForAgent(sessionId, agentId, root);
    if (allForAgentInOrder.length !== journalForAgent.length) continue;
    for (const item of items) {
      const position = allForAgentInOrder.indexOf(item.d);
      const journalLine = journalForAgent[position];
      if (!journalLine) continue;
      applyUsage(list[item.index], journalLine);
      resolvedSeqs.push(item.d.seq);
    }
  }

  // Step 1: the local journal (Task #539) — positional match within ROLE
  // ONLY, chronological on the journal side. NEVER also `kind` (Task #548,
  // a deliberate change from this step's own original design): a journal
  // entry's `kind` is either the entry's own explicit value (rare — see
  // this file's own header) or, once attributed via `agent_id`, the SAME
  // Map's single stored notification for that whole agent_id — and
  // `parseNotifications()` keeps only the LAST notification seen for a
  // resumed agent_id (its own documented rule), so every one of that
  // agent_id's rounds carries the SAME `kind`, even when the report's own
  // dispatches[] correctly records some of those rounds as "initial" and
  // others as "rework r<N>". Requiring an exact `kind` match here would
  // silently strand every round whose kind happens to differ from the
  // notification's own last-seen value — precisely the historical failure
  // Task #548 measured (Task #545's own rework rounds finalizing
  // `dispatch-interrupted-unreadable` while their transcripts sat readable
  // on disk). Matching by ROLE alone, positionally in chronological order
  // on both sides, is exactly the filter `tooling/mine-dispatch-tokens.cjs`'s
  // own `--all --windows-file` mode already uses (`roleWindows = taskWindows
  // .filter((w) => w.role === notif.role)` — no `kind` in that filter
  // either) — this is convergence with the existing reference design, not a
  // new rule invented for this step alone.
  // GAP GUARD (Task #548 rework r1) — see `dispatch-token-journal.cjs`'s own
  // header, "DEFECT 3", for the full reasoning this comment only summarizes:
  // a lost/skipped journal APPEND for a resumed `agent_id` is UNDETECTABLE
  // from the journal's own local history alone (there is nothing in `ts`,
  // `session_id`, `agent_id`, `started` or `ended` that can tell "the
  // immediately preceding stop" apart from "an older stop, with one or more
  // real stops silently missing in between" — the very evidence of a
  // missing stop is exactly the journal line that never got written). What
  // IS available, and independent of the local journal entirely, is the
  // report's own `dispatches[]`: every real round of a role — measured or
  // not — corresponds to exactly one entry, written durably to GitLab by
  // `report_append_dispatch` at DISPATCH time, never lost the way a local
  // file append can be. Before trusting ANY journal-derived number for a
  // role, this step requires the number of local journal entries
  // attributed to (this Task, that role) to equal the TOTAL number of that
  // role's own `dispatches[]` entries (measured and unmeasured together) —
  // a mismatch, in EITHER direction, is the detectable signature of at
  // least one lost or extra journal line, and means this call can no
  // longer trust WHICH journal entry corresponds to WHICH round. A
  // mismatched role's still-unmeasured entries are deliberately left for
  // step 2/3 below rather than resolved from the journal at all — an
  // honest "could not measure with confidence" beats a silently-folded,
  // plausible-looking wrong number (the exact defect class Task #548 exists
  // to remove, reproduced by its own first fix — see Task #548's own rework
  // r1 comment).
  //
  // KNOWN RESIDUAL — THIS EQUALITY CHECK IS NECESSARY, NOT SUFFICIENT (Task
  // #548 rework r2, stated here rather than left for a reader to assume
  // completeness). A count MATCH is not proof the role is healthy: a
  // coincidental LOSS-PLUS-DUPLICATE for the SAME role — one round's
  // journal append silently lost at the same time a different round's
  // append for that role fires twice — leaves `journalForRole` numerically
  // UNCHANGED (one missing, one extra, net zero), so `gapTrustedRoles`
  // would wrongly trust it and the positional match below could still
  // misattribute a round — the exact DEFECT 3 class, simply a shape this
  // specific check cannot see. This is an accepted, currently
  // undetectable-from-available-data gap, not an oversight; no further
  // guard is attempted for it here.
  // Re-checked against `list[index]`'s OWN current state, never the stale
  // `unmeasured` snapshot taken before Step 0 ran (agent-core Task #551) —
  // an entry Step 0 already resolved via its own recorded agent_id must
  // never be handed to this role-based fallback a second time, which would
  // silently double-apply a second, unrelated measurement on top of the
  // first.
  const stillUnmeasuredAfterStep0 = unmeasured.filter(({ index }) => isUnmeasured(list[index]));

  const journalMatches = journalEntriesForTask(taskIid, root);
  const rolesToCheck = new Set(
    [...journalMatches.map((j) => j.role), ...stillUnmeasuredAfterStep0.map(({ d }) => d.role)].filter((r) => r !== null),
  );
  const gapTrustedRoles = new Set();
  for (const role of rolesToCheck) {
    const dispatchesForRole = list.filter((d) => d.role === role).length;
    const journalForRole = journalMatches.filter((j) => j.role === role).length;
    if (dispatchesForRole === journalForRole) gapTrustedRoles.add(role);
  }

  const journalConsumed = new Array(journalMatches.length).fill(false);
  for (const { d, index } of stillUnmeasuredAfterStep0) {
    if (!gapTrustedRoles.has(d.role)) continue;
    const matchIndex = journalMatches.findIndex((j, i) => !journalConsumed[i] && j.role === d.role);
    if (matchIndex === -1) continue;
    journalConsumed[matchIndex] = true;
    applyUsage(list[index], journalMatches[matchIndex]);
    resolvedSeqs.push(d.seq);
  }

  // Step 2 (Task #554 — replaces this step's own former whole-transcript
  // POSITIONAL match outright): TIME-WINDOWED transcript re-mining, for
  // whatever step 1 left unmeasured — a role step 1's own GAP GUARD refused
  // to trust (its local journal-entry count did not equal its own
  // dispatches[] total), or a role with no local journal entry for it at
  // all (predates the journal, or was interrupted before `SubagentStop`
  // ever fired).
  //
  // THE DEFECT THIS REPLACES, MEASURED DIRECTLY (Task #554, on Task #551's
  // own report). The former version of this step attributed one agent's
  // ENTIRE cumulative transcript total (`mineUsage()`'s own whole-file sum)
  // to whichever of that role's dispatches[] entries a role-only POSITIONAL
  // walk reached first. A sub-session stops more often than it has rounds —
  // an ordinary pipeline-wait pause, or a stale background-wait task of its
  // own finishing, each fires its own `SubagentStop` and writes its own
  // local journal line — so step 1's own GAP GUARD (necessarily) refuses a
  // role whose journal-entry count no longer matches its dispatches[] count,
  // and used to defer to exactly this step. Measured directly: 5 local
  // journal lines for 3 real dispatch rounds landed the whole-transcript
  // total (106,796,031) on round 1 alone, leaving rounds 2 and 3 null — the
  // guard that refused to trust a positional match on the CHEAP path handed
  // off to a second positional match on the EXPENSIVE path, which answered
  // no better. A refusal must never defer to a fallback whose own answer it
  // would itself have rejected (this file's own "NEVER REFUSES" contract
  // stays intact — the caller always gets something to persist — but
  // "something" must never be a number nobody can stand behind).
  //
  // THE FIX: WINDOWED, NOT POSITIONAL, AND STILL NO SECOND IMPLEMENTATION.
  // `mine-dispatch-tokens.cjs`'s own `bucketAgentMessages()` — the IDENTICAL
  // primitive its `--all --windows-file` CLI mode already uses to split ONE
  // agent's transcript across several of a Task's own dispatches[] windows —
  // is reused here verbatim (widened into that file's exports by this Task,
  // the same "reuse, never a second implementation" discipline Task
  // #539/#540 already established for this module's other three exports).
  // It dedupes every message by its own `message.id` first (never a
  // running-total subtraction the way a local journal line's own delta is
  // derived) and attributes each surviving message to the LAST dispatches[]
  // window whose own server-stamped `started` is at or before that
  // message's own timestamp — real per-message time, never journal-line
  // count or position. Verified byte-for-byte against Task #551's own real
  // local transcripts before this comment was written: the coder's three
  // real rounds resolve to exactly 54,148,594 / 25,965,052 / 26,682,385 (the
  // values this Task's own hand repair already established as correct, and
  // which conserve exactly against the superseded whole-transcript total),
  // and the Reviewer's already-healthy two rounds still resolve to exactly
  // 6,938,274 / 5,250,332 — unchanged from today.
  //
  // WHICH TRANSCRIPT: the role's own local journal entries already carry
  // `agent_transcript_path` (used here only for DISCOVERY, never for its
  // numbers — the journal's own per-line deltas are not trusted by this
  // step at all); union that with `transcriptMatchesForTask()`'s own
  // notification-derived path, the other route this module has always used
  // to discover a transcript. MORE THAN ONE DISTINCT, still-existing
  // transcript surviving for the same role is the genuinely ambiguous shape
  // this file's own header already refuses to guess through ("MATCHING,
  // WHEN MORE THAN ONE CANDIDATE EXISTS") — deliberately left unresolved
  // for step 3's honest reason below, never resolved by picking one. A
  // round whose own window catches no message at all (the bucket is simply
  // absent from `byWindow`) is left exactly as honestly unmeasured, for the
  // identical reason — this step never writes a zero it cannot stand behind
  // either.
  //
  // ENTRIES STEP 0 ALREADY RESOLVED VIA THEIR OWN RECORDED agent_id (Task
  // #551) ARE NEVER REACHED HERE — this step (like step 1 above) re-checks
  // `list[index]`'s OWN current state, never a stale pre-step-0 snapshot.
  const stillUnmeasured = unmeasured.filter(({ index }) => isUnmeasured(list[index]));
  let transcriptMatches = [];
  if (stillUnmeasured.length > 0) {
    transcriptMatches = transcriptMatchesForTask(taskIid, root);
    const rolesStillUnmeasured = new Set(stillUnmeasured.map(({ d }) => d.role).filter((r) => r !== null));
    for (const role of rolesStillUnmeasured) {
      // Every distinct, still-existing local transcript this role can be
      // traced to — deduped by transcript PATH so the same sub-agent found
      // by both discovery routes counts once.
      const candidates = new Map(); // transcriptPath -> {transcriptPath, transcriptExists}
      for (const j of journalMatches) {
        if (j.role !== role || typeof j.agent_transcript_path !== 'string') continue;
        if (!candidates.has(j.agent_transcript_path)) {
          candidates.set(j.agent_transcript_path, {
            transcriptPath: j.agent_transcript_path,
            transcriptExists: fs.existsSync(j.agent_transcript_path),
          });
        }
      }
      for (const t of transcriptMatches) {
        if (t.role !== role) continue;
        if (!candidates.has(t.transcriptPath)) {
          candidates.set(t.transcriptPath, { transcriptPath: t.transcriptPath, transcriptExists: t.transcriptExists });
        }
      }
      const existing = [...candidates.values()].filter((c) => c.transcriptExists);
      if (existing.length !== 1) continue; // none, or genuinely ambiguous — step 3's honest reason, never a guess

      const windows = list
        .filter((d) => d.role === role)
        .map((d) => ({ seq: d.seq, role: d.role, kind: d.kind, started: d.started, ended: d.ended }));
      const { byWindow } = bucketAgentMessages(existing[0].transcriptPath, windows);
      for (const { d, index } of stillUnmeasured) {
        if (d.role !== role || !isUnmeasured(list[index])) continue;
        const bucket = byWindow.get(d.seq);
        if (!bucket) continue; // this round's own window caught no message — stays unmeasured, step 3
        applyUsage(list[index], bucket);
        resolvedSeqs.push(d.seq);
      }
    }
  }

  // Step 3: whatever remains unmeasured after both steps gets a
  // machine-readable reason, never a refusal (this file's own header).
  // Deliberately never ATTRIBUTION_UNRESOLVABLE here — see this file's own
  // header ("WHY THIS MODULE NEVER CHOOSES ATTRIBUTION_UNRESOLVABLE").
  const finalUnmeasured = unmeasured.filter(({ index }) => isUnmeasured(list[index]));
  let reason = null;
  if (finalUnmeasured.length > 0) {
    // ROLE ONLY, matching steps 1/2 above (Task #548) — same rationale.
    const anyTranscriptFoundButGone = finalUnmeasured.some(({ d }) =>
      transcriptMatches.some((t) => t.role === d.role && !t.transcriptExists),
    );
    reason = anyTranscriptFoundButGone
      ? TOKEN_SPLIT_UNMEASURABLE_REASON.TRANSCRIPT_GONE
      : TOKEN_SPLIT_UNMEASURABLE_REASON.DISPATCH_INTERRUPTED_UNREADABLE;
  }

  return { dispatches: list, reason, resolvedSeqs };
}

module.exports = {
  resolveProjectsRoot,
  journalEntriesForTask,
  journalEntriesForAgent,
  transcriptMatchesForTask,
  isUnmeasured,
  resolveTokenSplit,
};
