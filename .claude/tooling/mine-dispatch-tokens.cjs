#!/usr/bin/env node
// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * mine-dispatch-tokens — measures the per-dispatch token split (input,
 * output, cache_read, cache_write, cache_write_1h) from LOCAL Claude Code
 * session transcripts, behind core/task-close.md's `dispatches[]` token
 * fields (Task #245). The `--agent-id`/`--task`/`--all` modes below are
 * EXACT, never time-window based: the PARENT session transcript ties an
 * `agentId` to the dispatch label the orchestrating Architect actually used
 * ("<role> · #<iid> · <subject>", including "rework r<N>"); the token usage
 * itself lives in that agent's own sub-agent transcript, keyed by the SAME
 * agentId. #246.
 *
 * TIME-WINDOW ATTRIBUTION (`--all --windows-file`, #469) — implemented, not
 * deferred. Resuming a role's own already-dispatched sub-session across a
 * Task's later rounds (core/workflow.md §11's Mechanic, point 2 — the norm,
 * not a deviation) means the SAME agentId can cover every round it was
 * resumed for, inside ONE continuous sub-agent transcript, with no
 * round-boundary marker in the file at all (#467's KNOWN LIMITATION, as it
 * stood before this mode existed). `--windows-file <path>` gives this tool
 * the boundary it cannot otherwise see: a JSON object keyed by Task iid
 * (string), each value an array of window objects, at minimum `{"seq":
 * <int>, "role": <string>, "kind": <string>, "started": <ISO8601>, "ended":
 * <ISO8601>}` — the same shape a Task's own report `dispatches[]` entries
 * already carry (`core/task-close.md`). For every attributed agentId whose
 * Task appears in the windows-file, this tool filters that Task's windows
 * to the ones whose `role` matches the agentId's OWN attributed role (from
 * its parent-transcript notification — never the window's `role`, which is
 * only a filter key), then buckets that agentId's own per-message usage
 * into them.
 *
 * BOUNDARY RULE — PARTITION, not a strict interval (#469 round 2, replacing
 * round 1's `[started, ended]` inclusive-both-edges rule). Round 1 measured
 * clean against Task #468 (see below) precisely because that Task's own
 * inter-round gaps happened to be empty — on real, full-history data they
 * are not: a sub-session keeps writing between the moment the ARCHITECT
 * recorded one round's `ended` (its own return) and the moment the NEXT
 * round's `started` was recorded (its own re-dispatch), and round 1's
 * strict interval dropped every message produced in that gap outright —
 * "skip, never spread" turned a real measurement into a systematic
 * UNDER-count (3436 unbucketed messages on this project's own history
 * alone, up to 61% of a Task's mined total lost on a neighbouring project —
 * see #469's own Task comments for the full measurement). An agentId is
 * attributed to exactly ONE Task (its parent-transcript notification is the
 * join key), so every message in its sub-agent transcript genuinely
 * belongs to SOME round of that Task — there is no such thing as a message
 * that belongs to none of them. The fix is therefore to PARTITION the
 * agent's whole timeline across its own windows, ordered by `started`,
 * rather than to sample it with each window's own `[started, ended]`:
 *   - sort the agent's applicable windows (already filtered to its own
 *     attributed role) ascending by `started`;
 *   - a message belongs to the LAST window whose `started` is
 *     `<= message.timestamp` — i.e. the round that was actually the live
 *     one at that instant, since a later round's own `started` had not yet
 *     happened;
 *   - a message earlier than the FIRST window's own `started` (should not
 *     occur for a genuinely live agent, but never assumed) falls back to
 *     that first window, so nothing before the timeline ever escapes it
 *     either;
 *   - the effective intervals this produces are therefore CONTIGUOUS and
 *     HALF-OPEN — `[started_N, started_{N+1})` — with the FINAL window's own
 *     interval running to the end of the transcript, unbounded on the right.
 * `ended` is UNCHANGED as a recorded, reported fact (still what the header
 * and the `windowed` output call the measured close of that round's
 * sub-session) — it simply STOPS being the upper cut for attribution. Do
 * not "restore" it as one: that is exactly the rule this section replaces,
 * and exactly the rule that silently underweighted a majority of this
 * project's own comparable Tasks.
 *
 * Consequence for the LITERAL-adjacency case (`windowA.ended ===
 * windowB.started`, round 1's own blocking review finding on !508): a
 * message sitting EXACTLY at the shared instant now belongs to windowB
 * (the LATER window, since its own `started` is `<= ts` and it is the LAST
 * one satisfying that), never windowA — round 1's tie-break picked the
 * EARLIER window instead, because a strict interval genuinely could not
 * tell "the round that just started" from "the round that just ended" at
 * that one instant. Under the half-open partition this is not a tie at
 * all: windowA's own effective interval excludes its own right edge by
 * construction, so there is exactly one window whose interval contains
 * that instant.
 *
 * OVERLAP is narrower now than round 1's own definition, precisely because
 * the rule above is no longer interval-based: it can only ever arise from a
 * MALFORMED windows-file where two windows of the SAME role carry the
 * IDENTICAL `started` timestamp (there is no other way for "the last window
 * whose `started` is `<= ts`" to be ambiguous). When that happens, the
 * message is assigned to the LOWEST `seq` among the tied windows, and the
 * collision is still surfaced in this tool's own output (`overlaps`) as a
 * warning — never silently resolved, same discipline as round 1, narrowed
 * to the one case that can still occur.
 *
 * EXCLUDED WINDOWS (#469 round 3, replacing round 2's own SILENT-ABSORPTION
 * defect — reviewer-reproduced on !510, task#900's own fixture; widened by
 * #473 to a second caller-side source of the same marker — see below). A
 * window whose windows-file entry carries `excluded: true` — backfill-
 * dispatch-tokens.cjs's own UNUSABLE `dispatches[]` entries (see its "Usable
 * window" section) AND, since #473, its own PROTECTED `dispatches[]`
 * entries too (a complete six-field split, #466 — see its "A COMPLETE
 * six-field split is PROTECTED" section) THAT ALSO CARRY A `started` — a
 * legacy, pre-#349 protected entry with none is never sent here at all
 * (backfill-dispatch-tokens.cjs's own "PROTECTED BUT NO BOUNDARY", #475 —
 * this tool's own loadWindows() below refuses a window whose `started` is
 * not a string outright, so the caller omits that shape rather than send
 * it) — both are handed to THIS identical mechanism rather than two
 * separate ones — still PARTICIPATES in the partition walk above as a
 * genuine boundary: it needs `started`, it sorts by it, it can be the
 * chosen candidate for a message, it can still trigger an `overlaps`
 * collision — it is never invisible to this tool the way an omitted window
 * used to be. What changes is the DESTINATION once such a window is chosen:
 * an excluded window is never a bucketing target. A message whose own
 * applicable window (per the BOUNDARY RULE) resolves to an excluded one
 * lands in `unbucketed` instead (case 3 below) — exactly as if no window
 * existed for that stretch of the timeline, except that a NEIGHBOUR window
 * is still cut at the excluded window's own edge, so its excluded timeframe
 * can never bleed into a surviving window's own count. Round 2's own defect
 * was precisely that bleed: a message genuinely produced during an excluded
 * round got silently swept into the nearest earlier USABLE window,
 * inflating that window's own number with another round's work while the
 * excluded entry itself stayed an honest `null` — the exact plausible-but-
 * wrong-number defect #469 was opened to remove in the first place,
 * reproduced in miniature by round 2's own change. Do not "simplify" this
 * back to omitting excluded windows from the file — that is the very rule
 * this section replaces.
 *
 * CONSERVATION INVARIANT (round 2, asserted mechanically, not merely
 * hoped): for every agentId processed under `--windows-file`, the sum of
 * its own windowed slices PLUS its own unbucketed messages' tokens MUST
 * equal that same agentId's own whole-transcript mined total, EXACTLY —
 * partitioning can move a message between buckets but can never lose or
 * invent one. This tool computes that residual per agent and REFUSES
 * (non-zero exit, naming the agentId and the residual) if it is ever
 * non-zero — a silent drift back toward round 1's own failure mode is
 * exactly what this check exists to catch before it ships. See
 * `tests/mine-dispatch-tokens.test.sh` for the table-driven proof.
 *
 * Measured empirically against this project's own Task #468 (coder agentId
 * `aa101c8f44a7dfa67`, resumed across two rounds — `seq1` `initial` and
 * `seq3` `rework`): 178 unique (post-dedup) messages, 86 landed in `seq1`'s
 * window, 92 in `seq3`'s under round 1's strict rule, **0 outside either and
 * none straddling** — #468's own inter-round gap happened to be genuinely
 * empty, which is exactly why round 1 looked complete on this one Task and
 * was not: re-run under the round-2 partition rule the split is unchanged
 * (same 86/92 split, `unbucketed: 0`) BECAUSE the gap was empty, not because
 * the two rules are equivalent — see #469's own Task comments for the full
 * account of where they diverge.
 *
 * Bucketing uses the timestamp of the record ACTUALLY KEPT by the
 * message.id dedup step below (last record seen wins, file order is
 * chronological) — never the first-seen timestamp for a given message.id.
 * A message.id whose two transcript lines (a partial/streaming checkpoint,
 * then the completed one) straddle a window boundary is exactly the
 * off-by-one case the deferral feared; using the KEPT record's own
 * timestamp, consistently, is what keeps the usage total and the
 * timestamp used to place it in agreement.
 *
 * `unbucketed` (round 2 narrowed its meaning; round 3 adds a third case, see
 * EXCLUDED WINDOWS above) now counts exactly three things, never a fourth:
 * (1) a message with no timestamp at all on its own transcript line (should
 * not occur in a real transcript, but never assumed — see BOUNDARY RULE
 * above); (2) EVERY message of an agentId whose Task carries NO usable
 * window at all for its own attributed role (the windows-file has no entry
 * for that Task, or none of that Task's windows match this agent's own
 * role) — under round 1 this case was silently skipped, contributing
 * nothing to `windowed` OR `unbucketed`; round 2 counts it explicitly
 * instead, so `unbucketed` is a COMPLETE account of every message this tool
 * could not place, never a partial one; and (3) a message whose own
 * applicable window (per the BOUNDARY RULE) resolves to one marked
 * `excluded: true` — round 3's own case, see EXCLUDED WINDOWS above. Once
 * at least one window (usable OR excluded) exists for an agent's own (Task,
 * role), the partition rule above guarantees every timestamped message
 * lands in exactly one bucket — a USABLE window's own accumulator, or
 * `unbucketed` via case (3) — so case (1) is the only way `unbucketed` can
 * still be non-zero for such an agent from a genuinely unplaceable message,
 * and it should not occur on a real transcript. A window that received no
 * message at all simply never appears in this tool's `windowed` output —
 * the caller (this project's own backfill-dispatch-tokens.cjs) treats an
 * absent window the same as one whose own report entry must stay null:
 * never guessed, never borrowed from a neighbouring window.
 *
 * Deciding whether a window is USABLE at all (both `started`/`ended`
 * present, and not a zero-length `autoClosed` window) is deliberately NOT
 * this tool's job — the windows-file is expected to already contain both
 * usable AND excluded windows, the latter marked `excluded: true` (see
 * EXCLUDED WINDOWS above); an entry violating the minimum shape (missing
 * `seq`/`role`/`kind`/`started`, a non-string `started`, or `ended` that is
 * present but neither a string nor `null`) is refused outright as a
 * malformed windows-file rather than silently skipped, so a caller bug is
 * never mistaken for "nothing to bucket". `tooling/backfill-dispatch-
 * tokens.cjs` is the caller that decides USABLE vs. EXCLUDED (its own
 * header states that rule) and reports its own count of report entries it
 * left null for that reason.
 *
 * Node, `.cjs`, following the precedent of tooling/mine-severity.cjs: the
 * input is JSON Lines transcripts, and parsing them in POSIX `sh` without
 * jq (absent from the `alpine:3.20` CI base) would be the wrong tool. This
 * tool is READ-ONLY and MACHINE-LOCAL — see core/task-close.md's "Recorded
 * live" section: the transcripts it reads exist only on the machine that
 * ran the dispatch and are never available in CI, so this never runs as a
 * pipeline step.
 *
 * Data facts this tool encodes (measured empirically against
 * kekrop-lab/agent-core/instructions's own local transcripts, 2026-08-22 —
 * see #246):
 *   - Sub-agent transcript path:
 *     <project-dir>/<session-id>/subagents/agent-<agentId>.jsonl
 *   - Each assistant line's `message.usage` carries `input_tokens`,
 *     `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`,
 *     and a `cache_creation` object with `ephemeral_5m_input_tokens` /
 *     `ephemeral_1h_input_tokens`.
 *   - The PARENT session transcript (<project-dir>/<session-id>.jsonl)
 *     carries, per finished dispatch, a `<task-notification>` block (either
 *     inside a "queue-operation" line's own `content`, or inside a "user"
 *     line's `message.content` — both shapes are accepted, the block is the
 *     same either way) whose `<task-id>` IS the agentId, and whose
 *     `<summary>` reads `Agent "<role> · #<iid> · <subject>" finished` — the
 *     join key from agentId to role / Task iid / initial-vs-rework (a
 *     subject beginning "rework r<N>", case-insensitive). A task-notification
 *     can fire more than once for the same agentId (the agent resumed); the
 *     LAST one seen in file order wins.
 *   - OLD FORMAT (#492): an early dispatch's `<summary>` instead reads
 *     `Agent "<verb> #<iid> <subject>" finished` (e.g. "Implement #315 fence
 *     oracle"), with no role of its own. Role is recovered from the SAME
 *     transcript's own `"type":"tool_use","name":"Agent"` block (matched by
 *     `<tool-use-id>`), whose `input.subagent_type` is the original
 *     dispatch's real role — never guessed from the verb, which this
 *     project's own history uses across several different roles
 *     interchangeably. See parseNotifications()'s own OLD_LABEL_RE/
 *     buildToolUseIndex() for the exact rule and its OLD_FORMAT_ROLES guard.
 *   - The SAME `message.id` can appear on several lines of a sub-agent
 *     transcript (a partial/streaming checkpoint, then the final one with
 *     the completed usage) — dedup by `message.id` or totals inflate. This
 *     tool keeps the LAST usage record seen for a given `message.id` (file
 *     order is chronological in a transcript), never sums duplicates.
 *
 * Usage:
 *   node tooling/mine-dispatch-tokens.cjs --session <path/to/session-id.jsonl> --agent-id <agentId>
 *     Mine exactly one dispatch, by its agentId. Prints one JSON object. If
 *     the parent transcript carries no matching notification for this
 *     agentId, `role`/`task`/`kind`/`subject` are null in the output — the
 *     usage totals are still mined; an unattributed agent is never dropped.
 *
 *   node tooling/mine-dispatch-tokens.cjs --session <path/to/session-id.jsonl> --task <iid> [--seq N]
 *     Mine one dispatch attributed to Task <iid>. With no --seq, requires
 *     there to be EXACTLY one attributed dispatch for that Task in this
 *     session (otherwise it is an error naming how many were found —
 *     ambiguous, never guessed). --seq N (1-based) selects the Nth dispatch
 *     for that Task, ordered by the notification's own position in the
 *     parent transcript (chronological) — this is the "(role, kind, order)
 *     within the Task" ordering rule core/task-close.md's Ordering-rule
 *     section names.
 *
 *   node tooling/mine-dispatch-tokens.cjs --session <path/to/session-id.jsonl> --all [--windows-file <path>]
 *     Mine every sub-agent transcript found under this session's own
 *     `subagents/` directory. Prints
 *     `{"dispatches": [...], "unattributed": N, "unattributed_agent_ids": [...],
 *     "windowed": [...], "unbucketed": N, "unbucketed_messages": [...],
 *     "overlaps": [...], "conservation": [...]}`.
 *     `dispatches` holds only the ATTRIBUTED ones (role/task/kind/subject
 *     all known), ordered by the notification's position in the parent
 *     transcript — computed exactly as before, UNCONDITIONALLY, regardless
 *     of whether `--windows-file` is given (a protected/complete report
 *     entry's own disagreement-surfacing check, #466, still needs this
 *     whole-agentId aggregate; see backfill-dispatch-tokens.cjs). An
 *     unattributed agent is never silently dropped — it is always counted,
 *     and its agentId always listed, even though its usage cannot be merged
 *     into any Task's report without a role/task label.
 *
 *     `--windows-file <path>` (#469, see this file's own "TIME-WINDOW
 *     ATTRIBUTION" section above) additionally populates `windowed`: one
 *     entry per (Task, window `seq`) that received at least one message,
 *     `{"task", "seq", "role", "kind", "agentId", "matched": true, "input",
 *     "output", "cache_read", "cache_write", "cache_write_1h", "tokens",
 *     "started", "ended"}`. `unbucketed` counts every message this tool
 *     could not place at all — see the `unbucketed` paragraph above for its
 *     round-2, narrowed meaning — `unbucketed_messages` lists each one's
 *     `agentId`, `task`, `role`, `timestamp`. `overlaps` lists every message
 *     whose two-or-more candidate windows shared the identical `started`
 *     (a malformed windows-file only, round 2 — see BOUNDARY RULE above) —
 *     `agentId`, `task`, `timestamp`, `chosenSeq`, `conflictSeqs`. Without
 *     `--windows-file`, `windowed` is `[]` and the window-diagnostic fields
 *     are all empty/zero. `conservation` (round 2) carries one entry per
 *     attributed agentId actually processed under `--windows-file` —
 *     `{"agentId", "task", "role", "mined", "windowed", "unbucketed",
 *     "residual"}` — `mined` is that agentId's own whole-transcript token
 *     total, `windowed`/`unbucketed` are the same total split across the two
 *     buckets above, and `residual` is `mined - windowed - unbucketed`,
 *     asserted to be exactly `0` for every entry (a non-zero residual makes
 *     this tool exit non-zero — see the CONSERVATION INVARIANT paragraph
 *     above).
 *
 * Output fields, `--agent-id`/`--task` modes and `--all`'s own `dispatches`
 * array (raw counts only — no rates, no currency, no cost, per
 * core/task-close.md's Data Principles): `agentId`, `role`, `task` (Task
 * iid, a number, or null), `kind` ("initial"|"rework"|null), `subject`,
 * `input`, `output`, `cache_read`, `cache_write`, `cache_write_1h`,
 * `tokens` (= input+output+cache_read+cache_write — `cache_write` already
 * includes `cache_write_1h`, core/task-close.md's own `tokens`
 * redefinition), `started`, `ended` (the agent's own first/last
 * transcript-line timestamp, ISO 8601, so a caller can order entries and
 * match them onto an existing `dispatches[]` list). `--all`'s own
 * `windowed` array carries the same six token fields plus `tokens`, keyed
 * by `task`+`seq` instead of ordered by notification position — see above.
 *
 * Classified agent-facing, Task #445 — the Architect's own per-Task
 * token-measuring tool (task-close.md); pure local JSON processor, no
 * GitLab call and no token at all; not wired into any CI job. See
 * docs/decisions/tooling-execution-contexts.md.
 *
 * EXPORTS (Task #539, widened by Task #540): `mineUsage`, `LABEL_RE` and
 * `REWORK_RE` are exported below, behind a `require.main === module` guard
 * around the CLI's own `main()` call, so `tooling/dispatch-token-journal.cjs`
 * (the SubagentStop journal hook's own shared format module) can reuse the
 * IDENTICAL per-transcript mining and label-parsing logic this file already
 * uses, rather than a second hand-rolled copy of either. This is purely
 * additive — every existing CLI invocation (`node tooling/mine-dispatch-
 * tokens.cjs ...`) still runs `main()` exactly as before, since
 * `require.main === module` is true for a direct invocation and false only
 * when this file is `require()`d as a library.
 *
 * Task #540 widens the export list with THREE more already-existing
 * internal functions — `parseNotifications`, `subagentsDirFor`,
 * `subagentFilePath` — for the identical reuse reason: `report_finalize`'s
 * own transcript fallback (`tools/lib/token-split-resolve.cjs`) needs to
 * find, for a given Task iid, which local session transcript(s) attribute a
 * dispatch to it and where that dispatch's own sub-agent transcript file
 * lives, and this file already computes exactly that for its own `--task`
 * CLI mode. Exporting them is the same "reuse, never a second
 * implementation" discipline as the original three — no new parsing logic,
 * no second regex, no second directory-derivation rule.
 *
 * Task #554 widens the export list a fourth time, with `bucketAgentMessages`
 * — the SAME per-message, per-window bucketing primitive `--all
 * --windows-file` already uses above, now reused by `token-split-
 * resolve.cjs`'s own transcript-fallback step to split ONE agent's
 * transcript across several of a Task's own `dispatches[]` windows by real
 * per-message TIMESTAMP, replacing that step's former whole-transcript
 * positional match (which attributed one agent's entire cumulative total to
 * whichever dispatches[] entry a role-only walk reached first — measured
 * wrong directly on Task #551's own report, where a sub-session that
 * stopped more often than it had rounds left that whole-transcript total
 * sitting on round 1 alone). Same discipline as the three widenings above:
 * no second bucketing implementation grown inside the resolver.
 *
 * CROSS-PROJECT SAFETY — RECORDED SAFE (agent-core Task #601, Issue #595,
 * auditing the SAME bare-Task-iid cross-project join agent-core Task #600
 * measured and fixed in `tools/lib/token-split-resolve.cjs`: a Task iid is
 * unique only WITHIN one GitLab project, and `~/.claude/projects` routinely
 * holds transcripts for several projects whose numbering overlaps — Task
 * #600 measured agent-core Task #320 and kekrop-framework-back Task #320
 * both existing on the same machine, at once). This file is structurally
 * immune to that defect class: every mode (`--agent-id`, `--task`,
 * `--all`[`--windows-file`]) operates on exactly ONE explicit `--session
 * <path>` per invocation, and this file never enumerates `~/.claude/projects`
 * or any other directory root on its own (no `os.homedir()` call exists
 * anywhere here). A `--task <iid>` match, or a `--windows-file` entry keyed
 * by iid, is matched only WITHIN that single caller-named session — one
 * transcript belongs to exactly one local Claude Code project directory by
 * construction, so there is nothing here for a second project's own
 * numbering to collide with. The caller (`dispatch-token-journal.cjs`'s own
 * hook, `token-split-resolve.cjs`, and every batch script in this family)
 * decides which session(s) to mine; this file never discovers one for
 * itself.
 */

'use strict';

const fs = require('fs');
const path = require('path');

// Matches a whole <task-notification>...</task-notification> block,
// non-greedy so two blocks in the same content string are not merged.
const NOTIFICATION_RE = /<task-notification>[\s\S]*?<\/task-notification>/g;
const TASK_ID_RE = /<task-id>([^<]+)<\/task-id>/;
const TOOL_USE_ID_RE = /<tool-use-id>([^<]+)<\/tool-use-id>/;
const SUMMARY_RE = /<summary>Agent "([^"]*)" finished<\/summary>/;
// "<role> · #<iid> · <subject>" — U+00B7 MIDDLE DOT either side, role is a
// bare lowercase-with-hyphens word (matches the "role" this project's
// dispatches actually use, e.g. "coder", "tech-writer").
const LABEL_RE = /^([a-z][a-z-]*)\s*·\s*#(\d+)\s*·\s*(.+)$/i;
// OLD FORMAT (#492 — predates the "<role> · #<iid> · <subject>" label,
// still on disk for early dispatches, e.g. "Implement #315 fence oracle",
// "Review #313 MR !347"): an arbitrary leading verb word, then "#<iid>",
// then the rest of the text as subject. This shape carries no role of its
// own — role is recovered separately, from the ORIGINAL dispatch's own
// `subagent_type`, via TOOL_USE_ID_RE/buildToolUseIndex() below — never
// guessed from the verb (measured directly against this project's own
// local transcripts: "Implement" alone is used for coder, devops AND
// tech-writer dispatches, so the verb cannot stand in for the role).
const OLD_LABEL_RE = /^\S+\s+#(\d+)\b\s*(.*)$/;
// The known dispatched-execution-role set this project's own `subagent_type`
// actually uses (verified empirically against every OLD_LABEL_RE-shaped
// dispatch on disk, #492) — narrower than "any string", on purpose: an
// Architect's own internal housekeeping sub-agent call (not a real Task
// dispatch) can coincidentally match OLD_LABEL_RE's own text shape too
// (e.g. "Move #163 back to impl for rework r1"), but never carries one of
// these `subagent_type` values, so it stays correctly unattributed rather
// than polluting a Task's dispatch history with a fabricated role.
const OLD_FORMAT_ROLES = ['coder', 'devops', 'reviewer', 'qa', 'tech-writer', 'runner'];
const REWORK_RE = /^rework\s+r\d+/i;

function readLines(filePath) {
  return fs
    .readFileSync(filePath, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Scans the WHOLE parent session transcript for every `"type":"tool_use"`
 * block naming `"name":"Agent"` (the dispatch call itself) and returns a
 * Map `toolUseId -> subagent_type` — the join key OLD_LABEL_RE-shaped
 * notifications need to recover a role, since the old summary text never
 * carried one (see OLD_LABEL_RE's own header). Read once per session,
 * independently of parseNotifications()'s own pass — a second full read of
 * the same file, not folded into that function's own loop, since the two
 * ideas (which notification belongs to which agentId; which tool-use-id
 * dispatched which role) are genuinely separate lookups over the same data.
 */
function buildToolUseIndex(sessionPath) {
  const map = new Map();
  for (const raw of readLines(sessionPath)) {
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      continue;
    }
    const content = obj.message && obj.message.content;
    if (!Array.isArray(content)) continue;
    for (const item of content) {
      if (
        item &&
        item.type === 'tool_use' &&
        item.name === 'Agent' &&
        typeof item.id === 'string' &&
        item.input &&
        typeof item.input.subagent_type === 'string'
      ) {
        map.set(item.id, item.input.subagent_type);
      }
    }
  }
  return map;
}

/**
 * Parses the parent session transcript. Returns a Map agentId ->
 * {role, task, kind, subject, order, notifiedAt}. An agentId whose
 * notification summary matches NEITHER the current "<role> · #<iid> ·
 * <subject>" label NOR the OLD_LABEL_RE fallback (with a role recoverable
 * via its own tool-use-id, restricted to OLD_FORMAT_ROLES) is DELIBERATELY
 * not added here — it stays unattributed, exactly like an agentId with no
 * notification at all.
 */
function parseNotifications(sessionPath) {
  const map = new Map();
  const toolUseIndex = buildToolUseIndex(sessionPath);
  let order = 0;
  for (const raw of readLines(sessionPath)) {
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      continue; // a non-JSON line is not this tool's concern
    }
    let content = null;
    if (obj.type === 'queue-operation' && typeof obj.content === 'string') {
      content = obj.content;
    } else if (obj.message && typeof obj.message.content === 'string') {
      content = obj.message.content;
    }
    if (!content || !content.includes('<task-notification>')) continue;

    const blocks = content.match(NOTIFICATION_RE) || [];
    for (const block of blocks) {
      const idMatch = TASK_ID_RE.exec(block);
      if (!idMatch) continue;
      const agentId = idMatch[1];
      const summaryMatch = SUMMARY_RE.exec(block);
      if (!summaryMatch) continue;
      const labelMatch = LABEL_RE.exec(summaryMatch[1]);
      if (labelMatch) {
        const [, role, iid, subject] = labelMatch;
        map.set(agentId, {
          role: role.toLowerCase(),
          task: Number(iid),
          kind: REWORK_RE.test(subject) ? 'rework' : 'initial',
          subject,
          order: order++,
          notifiedAt: obj.timestamp || null,
        });
        continue;
      }
      // OLD FORMAT fallback (#492) — see OLD_LABEL_RE's own header.
      const oldMatch = OLD_LABEL_RE.exec(summaryMatch[1]);
      if (!oldMatch) continue; // not one of our tracked-role dispatches
      const toolUseIdMatch = TOOL_USE_ID_RE.exec(block);
      const role = toolUseIdMatch ? toolUseIndex.get(toolUseIdMatch[1]) : undefined;
      if (!role || !OLD_FORMAT_ROLES.includes(role)) continue; // no recoverable, trusted role
      const [, iid, subject] = oldMatch;
      map.set(agentId, {
        role,
        task: Number(iid),
        kind: REWORK_RE.test(subject) ? 'rework' : 'initial',
        subject,
        order: order++,
        notifiedAt: obj.timestamp || null,
      });
    }
  }
  return map;
}

/**
 * Aggregates one sub-agent transcript's usage, deduplicated by
 * `message.id` (keeping the LAST record seen for a given id). Returns
 * {input, output, cache_read, cache_write, cache_write_1h, tokens,
 * started, ended} — every count 0 and started/ended null if the
 * transcript carries no usage-bearing line at all.
 */
function mineUsage(subagentPath) {
  const lastByMsgId = new Map();
  let started = null;
  let ended = null;

  for (const raw of readLines(subagentPath)) {
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      continue;
    }
    const usage = obj.message && obj.message.usage;
    if (!usage) continue;
    const msgId = obj.message.id;
    if (msgId) lastByMsgId.set(msgId, usage);
    const ts = obj.timestamp;
    if (ts) {
      if (started === null || ts < started) started = ts;
      if (ended === null || ts > ended) ended = ts;
    }
  }

  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cacheWrite1h = 0;
  for (const usage of lastByMsgId.values()) {
    input += usage.input_tokens || 0;
    output += usage.output_tokens || 0;
    cacheRead += usage.cache_read_input_tokens || 0;
    cacheWrite += usage.cache_creation_input_tokens || 0;
    cacheWrite1h += (usage.cache_creation && usage.cache_creation.ephemeral_1h_input_tokens) || 0;
  }

  return {
    input,
    output,
    cache_read: cacheRead,
    cache_write: cacheWrite,
    cache_write_1h: cacheWrite1h,
    tokens: input + output + cacheRead + cacheWrite,
    started,
    ended,
  };
}

/**
 * Same last-record-wins-by-`message.id` dedup as mineUsage() above, but
 * returns the per-message records themselves — each carrying the record's
 * own `usage` AND the timestamp of the transcript line that record was
 * actually read from — instead of one whole-transcript aggregate. Windowed
 * bucketing needs the timestamp of the record ACTUALLY KEPT by this dedup
 * step, not the first-seen timestamp for that message.id, exactly per this
 * file's own header ("Bucketing uses the timestamp of the record actually
 * kept..."): both `usage` and `ts` are overwritten together every time the
 * same message.id reappears, so the final value is always the LAST
 * occurrence's own pair, never a mix of an earlier ts with a later usage
 * or vice versa. A usage-bearing line with no `message.id` at all is
 * skipped here exactly as it already is in mineUsage() (dedup has no key
 * to dedup it against) — not a behaviour change, the same existing rule
 * restated for this second reader of the same transcripts.
 */
/**
 * Parses ONE raw transcript line into `{msgId, usage, ts}`, or `null` when
 * the line is not valid JSON, carries no `message.usage` at all, or carries
 * no `message.id` (dedup has no key to dedup it against) — the single
 * per-line extraction `dedupMessages()` below already applied inline;
 * pulled out (agent-core Task #602) so `tooling/transcript-message-cache.cjs`'s
 * own INCREMENTAL reader can parse a freshly-appended tail line with the
 * identical rule, never a second hand-rolled copy of it.
 */
function parseUsageLine(rawLine) {
  let obj;
  try {
    obj = JSON.parse(rawLine);
  } catch {
    return null;
  }
  const usage = obj.message && obj.message.usage;
  if (!usage) return null;
  const msgId = obj.message.id;
  if (!msgId) return null;
  return { msgId, usage, ts: obj.timestamp || null };
}

function dedupMessages(subagentPath) {
  const lastByMsgId = new Map(); // msgId -> {usage, ts}
  for (const raw of readLines(subagentPath)) {
    const parsed = parseUsageLine(raw);
    if (!parsed) continue;
    lastByMsgId.set(parsed.msgId, { usage: parsed.usage, ts: parsed.ts });
  }
  return lastByMsgId;
}

/**
 * `input + output + cache_read + cache_write` for one raw `message.usage`
 * object — the same `tokens` formula mineUsage()/bucketAgentMessages() each
 * already compute inline for their own accumulators, pulled out once so the
 * conservation-invariant accounting in the `--all --windows-file` path (see
 * this file's own header, "CONSERVATION INVARIANT") can total an
 * UNBUCKETED message's own tokens too, not just a bucketed one's.
 */
function usageTokens(usage) {
  return (usage.input_tokens || 0) + (usage.output_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
}

/**
 * Buckets one agentId's own per-message usage (via dedupMessages() above)
 * into `windows` — the caller-supplied list of `{seq, role, kind, started,
 * ended, excluded}` objects for ONE (Task, role) pair, already filtered by
 * the caller to windows whose `role` matches this agentId's own attributed
 * role. Applies the PARTITION boundary rule this file's own header states
 * (round 2, #469): a message belongs to the LAST window whose own `started`
 * is `<= message.timestamp`, never to an interval bounded above by `ended`;
 * a message earlier than every window's own `started` falls back to the
 * FIRST window (sorted ascending). A genuine OVERLAP — two-or-more windows
 * sharing the IDENTICAL `started` — is resolved to the LOWEST `seq` among
 * them and always surfaced, never silently resolved. A message with no
 * timestamp at all (should not occur in a real transcript, but never
 * assumed) is treated as unbucketable, the one case this partition rule
 * cannot place by construction. Once the boundary rule chooses a window
 * marked `excluded: true`, the message is ALSO unbucketable — see EXCLUDED
 * WINDOWS in this file's own header (round 3, #469) — even though an
 * excluded window still fully participates in the walk above as a boundary.
 *
 * Returns {byWindow: Map(seq -> {seq, role, kind, started, ended, input,
 * output, cache_read, cache_write, cache_write_1h, tokens}), unbucketed:
 * [{msgId, ts, tokens}], overlaps: [{msgId, ts, chosenSeq, conflictSeqs}]}.
 * `unbucketed` entries now carry their own `tokens` too (round 2) so the
 * CONSERVATION INVARIANT check in the `--all` loop below can total them
 * alongside `byWindow`'s own totals. A window that never receives a single
 * message simply never appears in `byWindow` — never a zero-valued entry,
 * so the caller can tell "no data" from "measured zero" (there is no such
 * thing as a genuinely zero-token assistant turn in these transcripts, but
 * the distinction is kept principled rather than assumed away).
 *
 * SPLIT INTO `bucketMessages(messages, windows)` (the pure bucketing walk,
 * below) PLUS this thin `dedupMessages()`-calling wrapper (agent-core Task
 * #602) — so `tooling/transcript-message-cache.cjs`'s own INCREMENTAL reader
 * can hand this function an already-deduped messages Map it built itself
 * (stat-first, tail-only) instead of forcing a full re-read of the whole
 * transcript on every call, without a second bucketing implementation.
 */
function bucketAgentMessages(subagentPath, windows) {
  return bucketMessages(dedupMessages(subagentPath), windows);
}

/**
 * The pure bucketing walk `bucketAgentMessages()` used to perform inline
 * against its own freshly-`dedupMessages()`-produced Map — extracted
 * verbatim (agent-core Task #602) so a caller already holding a messages Map
 * (e.g. one assembled incrementally, never re-reading the whole transcript
 * file) can bucket it directly. `messages` is the SAME shape
 * `dedupMessages()` returns: `Map(msgId -> {usage, ts})`. See
 * `bucketAgentMessages()`'s own doc comment above for the full bucketing
 * contract (BOUNDARY RULE, EXCLUDED WINDOWS, overlaps, return shape) — none
 * of it changed by this extraction.
 */
function bucketMessages(messages, windows) {
  const byWindow = new Map();
  const unbucketed = [];
  const overlaps = [];

  // Ascending by `started` — the partition walk needs this order to find
  // each message's own effective half-open slot
  // [started_N, started_{N+1}), the last one running to the end of the
  // transcript.
  const sorted = [...windows].sort((a, b) => (a.started < b.started ? -1 : a.started > b.started ? 1 : 0));

  for (const [msgId, { usage, ts }] of messages) {
    if (!ts) {
      unbucketed.push({ msgId, ts: null, tokens: usageTokens(usage) });
      continue;
    }

    // Every window whose own `started` is at or before this message's
    // timestamp is a candidate; the chosen one is the LAST of those
    // (greatest `started`) — never `ended`, per the BOUNDARY RULE. A
    // message earlier than every window's own `started` falls back to the
    // very first window (sorted ascending already guarantees index 0 holds
    // the minimum).
    const applicable = sorted.filter((w) => w.started <= ts);
    const poolStarted = applicable.length > 0 ? applicable[applicable.length - 1].started : sorted[0].started;
    const pool = sorted.filter((w) => w.started === poolStarted);
    pool.sort((a, b) => a.seq - b.seq); // deterministic tie-break on a genuine overlap
    const chosen = pool[0];
    if (pool.length > 1) {
      overlaps.push({
        msgId,
        ts,
        chosenSeq: chosen.seq,
        conflictSeqs: pool.slice(1).map((w) => w.seq),
      });
    }

    // EXCLUDED WINDOWS (round 3, #469, see this file's own header): the
    // chosen window still cut its neighbours at its own `started` above —
    // that is the whole point of keeping it in the partition walk — but it
    // is never itself a bucketing target. Route to `unbucketed` instead of
    // silently letting this message inflate whichever window happened to
    // survive nearby.
    if (chosen.excluded) {
      unbucketed.push({ msgId, ts, tokens: usageTokens(usage) });
      continue;
    }

    if (!byWindow.has(chosen.seq)) {
      byWindow.set(chosen.seq, {
        seq: chosen.seq,
        role: chosen.role,
        kind: chosen.kind,
        started: chosen.started,
        ended: chosen.ended,
        input: 0,
        output: 0,
        cache_read: 0,
        cache_write: 0,
        cache_write_1h: 0,
      });
    }
    const acc = byWindow.get(chosen.seq);
    acc.input += usage.input_tokens || 0;
    acc.output += usage.output_tokens || 0;
    acc.cache_read += usage.cache_read_input_tokens || 0;
    acc.cache_write += usage.cache_creation_input_tokens || 0;
    acc.cache_write_1h += (usage.cache_creation && usage.cache_creation.ephemeral_1h_input_tokens) || 0;
  }

  for (const acc of byWindow.values()) {
    acc.tokens = acc.input + acc.output + acc.cache_read + acc.cache_write;
  }

  return { byWindow, unbucketed, overlaps };
}

/**
 * Loads and validates `--windows-file <path>` — a JSON object keyed by
 * Task iid (a string key, JSON has no other kind), each value an array of
 * window objects. Every window MUST carry at minimum a numeric `seq`, a
 * string `role`/`kind`/`started`, and an `ended` that is either a string or
 * `null` — `ended` can genuinely be `null` for an UNUSABLE window kept in
 * the file as an EXCLUDED boundary marker (round 3, #469, see this file's
 * own header "EXCLUDED WINDOWS"); `started` itself is never optional, since
 * a window with no timestamp at all cannot act as a boundary and the caller
 * must omit it entirely rather than send one. An optional boolean
 * `excluded` marks such a window (round 3); its absence means `false`
 * (usable). A caller decides usable vs. excluded itself, per this file's own
 * header; a window violating even this minimum shape is refused outright as
 * a malformed windows-file, never silently skipped, so a caller-side bug is
 * never mistaken for "nothing to bucket here".
 */
function loadWindows(windowsFilePath) {
  let raw;
  try {
    raw = fs.readFileSync(windowsFilePath, 'utf8');
  } catch (e) {
    process.stderr.write(`ERROR: --windows-file not found or unreadable: ${windowsFilePath}: ${e.message}\n`);
    process.exit(1);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`ERROR: --windows-file is not valid JSON: ${e.message}\n`);
    process.exit(1);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    process.stderr.write('ERROR: --windows-file must be a JSON object keyed by Task iid\n');
    process.exit(1);
  }
  const map = new Map();
  for (const [taskKey, windows] of Object.entries(parsed)) {
    const taskIid = Number(taskKey);
    if (!Number.isInteger(taskIid) || !Array.isArray(windows)) {
      process.stderr.write(`ERROR: --windows-file entry "${taskKey}" must be a Task iid key with an array value\n`);
      process.exit(1);
    }
    for (const w of windows) {
      const shapeOk =
        w &&
        typeof w === 'object' &&
        typeof w.seq === 'number' &&
        typeof w.role === 'string' &&
        typeof w.kind === 'string' &&
        typeof w.started === 'string' &&
        (typeof w.ended === 'string' || w.ended === null) &&
        (w.excluded === undefined || typeof w.excluded === 'boolean');
      if (!shapeOk) {
        process.stderr.write(
          `ERROR: --windows-file task ${taskIid}: every window needs numeric seq, string role/kind/started, ended as a string or null, and an optional boolean excluded, got ${JSON.stringify(w)}\n`,
        );
        process.exit(1);
      }
    }
    map.set(
      taskIid,
      windows.map((w) => ({
        seq: w.seq,
        role: String(w.role).toLowerCase(),
        kind: w.kind,
        started: w.started,
        ended: w.ended,
        excluded: w.excluded === true,
      })),
    );
  }
  return map;
}

function subagentsDirFor(sessionPath) {
  const dir = path.dirname(sessionPath);
  const sessionId = path.basename(sessionPath, '.jsonl');
  return path.join(dir, sessionId, 'subagents');
}

function subagentFilePath(subagentsDir, agentId) {
  return path.join(subagentsDir, `agent-${agentId}.jsonl`);
}

function buildRecord(agentId, notif, subagentsDir) {
  const filePath = subagentFilePath(subagentsDir, agentId);
  if (!fs.existsSync(filePath)) {
    process.stderr.write(`ERROR: no sub-agent transcript found at ${filePath}\n`);
    process.exit(1);
  }
  const usage = mineUsage(filePath);
  return {
    agentId,
    role: notif ? notif.role : null,
    task: notif ? notif.task : null,
    kind: notif ? notif.kind : null,
    subject: notif ? notif.subject : null,
    ...usage,
  };
}

/**
 * Prints this file's own header "Usage:"..."Output fields" block to
 * stderr, stripping the leading " * " comment prefix off each line — same
 * extraction idiom as tooling/mine-severity.cjs's own usage().
 */
function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * Output fields', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  const flag = (name) => {
    const i = argv.indexOf(name);
    return i === -1 ? undefined : argv[i + 1];
  };

  const sessionPath = flag('--session');
  if (!sessionPath) {
    process.stderr.write('ERROR: --session <path/to/session-id.jsonl> is required\n');
    usage();
  }
  if (!fs.existsSync(sessionPath)) {
    process.stderr.write(`ERROR: session transcript not found: ${sessionPath}\n`);
    process.exit(1);
  }

  const agentId = flag('--agent-id');
  const taskArg = flag('--task');
  const seqArg = flag('--seq');
  const allMode = argv.includes('--all');
  const windowsFileArg = flag('--windows-file');

  const modeCount = [agentId !== undefined, taskArg !== undefined, allMode].filter(Boolean).length;
  if (modeCount !== 1) {
    process.stderr.write('ERROR: pass exactly one of --agent-id, --task, or --all\n');
    usage();
  }
  if (windowsFileArg !== undefined && !allMode) {
    process.stderr.write('ERROR: --windows-file is only valid together with --all\n');
    usage();
  }

  const notifications = parseNotifications(sessionPath);
  const subagentsDir = subagentsDirFor(sessionPath);

  if (agentId !== undefined) {
    const record = buildRecord(agentId, notifications.get(agentId) || null, subagentsDir);
    process.stdout.write(JSON.stringify(record) + '\n');
    return;
  }

  if (taskArg !== undefined) {
    const iid = Number(taskArg);
    const matches = [...notifications.entries()]
      .filter(([, n]) => n.task === iid)
      .sort((a, b) => a[1].order - b[1].order);

    if (matches.length === 0) {
      process.stderr.write(`ERROR: no dispatch attributed to task #${iid} found in ${sessionPath}\n`);
      process.exit(1);
    }

    let chosen;
    if (seqArg === undefined) {
      if (matches.length > 1) {
        const listing = matches.map(([id, n], i) => `  ${i + 1}: ${id} (${n.role}, ${n.kind}, "${n.subject}")`).join('\n');
        process.stderr.write(
          `ERROR: ${matches.length} dispatches attributed to task #${iid} found in ${sessionPath}; pass --seq to select one:\n${listing}\n`,
        );
        process.exit(1);
      }
      chosen = matches[0];
    } else {
      const seq = Number(seqArg);
      if (!Number.isInteger(seq) || seq < 1 || seq > matches.length) {
        process.stderr.write(
          `ERROR: --seq ${seqArg} out of range: task #${iid} has ${matches.length} attributed dispatch(es) in this session\n`,
        );
        process.exit(1);
      }
      chosen = matches[seq - 1];
    }

    const [chosenAgentId, chosenNotif] = chosen;
    const record = buildRecord(chosenAgentId, chosenNotif, subagentsDir);
    process.stdout.write(JSON.stringify(record) + '\n');
    return;
  }

  // --all
  if (!fs.existsSync(subagentsDir)) {
    process.stderr.write(`ERROR: no subagents directory found at ${subagentsDir}\n`);
    process.exit(1);
  }
  const agentFiles = fs
    .readdirSync(subagentsDir)
    .filter((f) => /^agent-.+\.jsonl$/.test(f));

  const windowsMap = windowsFileArg !== undefined ? loadWindows(windowsFileArg) : null;

  const dispatches = [];
  const unattributedAgentIds = [];
  const windowed = [];
  const unbucketedMessages = [];
  const overlaps = [];
  const conservation = [];
  const conservationFailures = [];

  for (const fileName of agentFiles) {
    const match = /^agent-(.+)\.jsonl$/.exec(fileName);
    const foundAgentId = match[1];
    const notif = notifications.get(foundAgentId);
    if (!notif) {
      unattributedAgentIds.push(foundAgentId);
      continue;
    }
    const subagentPath = path.join(subagentsDir, fileName);
    const usage = mineUsage(subagentPath);
    dispatches.push({
      agentId: foundAgentId,
      role: notif.role,
      task: notif.task,
      kind: notif.kind,
      subject: notif.subject,
      ...usage,
      _order: notif.order,
    });

    // Windowed bucketing (#469) — computed ADDITIONALLY, never instead of
    // the whole-agentId aggregate above: a protected/complete report entry
    // does get a window since #473, PROVIDED it carries a `started` at all
    // (marked `excluded: true`, so it still never becomes a bucketing
    // target — see EXCLUDED WINDOWS above; a legacy pre-#349 protected
    // entry with no `started` gets no window at all, #475), but the
    // aggregate above is still what a caller like
    // backfill-dispatch-tokens.cjs needs to surface a disagreement against
    // it (#466) — that diagnostic reads the whole-agentId total, not
    // anything windowed bucketing produces.
    if (windowsMap) {
      const taskWindows = windowsMap.get(notif.task) || [];
      const roleWindows = taskWindows.filter((w) => w.role === notif.role);
      let windowedAgentTotal = 0;
      let unbucketedAgentTotal = 0;

      if (roleWindows.length > 0) {
        const bucketed = bucketAgentMessages(subagentPath, roleWindows);
        for (const w of bucketed.byWindow.values()) {
          windowed.push({ task: notif.task, agentId: foundAgentId, matched: true, ...w });
          windowedAgentTotal += w.tokens;
        }
        for (const u of bucketed.unbucketed) {
          unbucketedMessages.push({ agentId: foundAgentId, task: notif.task, role: notif.role, timestamp: u.ts });
          unbucketedAgentTotal += u.tokens;
        }
        for (const o of bucketed.overlaps) {
          overlaps.push({ agentId: foundAgentId, task: notif.task, timestamp: o.ts, chosenSeq: o.chosenSeq, conflictSeqs: o.conflictSeqs });
        }
      } else {
        // This agent's Task carries NO usable window at all for its own
        // attributed role (round 2, #469) — round 1 silently skipped this
        // case, contributing to neither `windowed` nor `unbucketed`. Every
        // one of this agent's own messages is now explicitly unbucketed
        // instead, so `unbucketed` is a complete account, never a partial
        // one — see this file's own header, the `unbucketed` paragraph.
        for (const [msgId, { usage: msgUsage, ts }] of dedupMessages(subagentPath)) {
          const tokens = usageTokens(msgUsage);
          unbucketedMessages.push({ agentId: foundAgentId, task: notif.task, role: notif.role, timestamp: ts });
          unbucketedAgentTotal += tokens;
        }
      }

      // CONSERVATION INVARIANT (#469 round 2, see this file's own header):
      // this agent's own windowed + unbucketed totals must equal its own
      // whole-transcript mined total exactly. A non-zero residual is a bug
      // in the bucketing above, not a fact about the data — refuse loudly
      // rather than ship a plausible-looking but silently wrong number.
      const residual = usage.tokens - windowedAgentTotal - unbucketedAgentTotal;
      conservation.push({
        agentId: foundAgentId,
        task: notif.task,
        role: notif.role,
        mined: usage.tokens,
        windowed: windowedAgentTotal,
        unbucketed: unbucketedAgentTotal,
        residual,
      });
      if (residual !== 0) conservationFailures.push(foundAgentId);
    }
  }

  dispatches.sort((a, b) => a._order - b._order);
  for (const d of dispatches) delete d._order;

  if (conservationFailures.length > 0) {
    process.stderr.write(
      `ERROR: conservation invariant violated for agentId(s) ${conservationFailures.join(', ')} — ` +
        `windowed + unbucketed tokens do not equal the agent's own mined total; see the "conservation" field for the residual(s)\n`,
    );
    process.stderr.write(JSON.stringify(conservation.filter((c) => c.residual !== 0)) + '\n');
    process.exit(1);
  }

  process.stdout.write(
    JSON.stringify({
      dispatches,
      unattributed: unattributedAgentIds.length,
      unattributed_agent_ids: unattributedAgentIds,
      windowed,
      unbucketed: unbucketedMessages.length,
      unbucketed_messages: unbucketedMessages,
      overlaps,
      conservation,
    }) + '\n',
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  mineUsage,
  LABEL_RE,
  REWORK_RE,
  parseNotifications,
  subagentsDirFor,
  subagentFilePath,
  bucketAgentMessages,
  // agent-core Task #602: widened for tooling/transcript-message-cache.cjs's
  // own incremental reader — see each export's own doc comment for why it
  // is reused rather than re-implemented.
  parseUsageLine,
  dedupMessages,
  bucketMessages,
  usageTokens,
};
