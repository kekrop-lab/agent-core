// VENDORED from agent-core@v2.45.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/token-split-resolve.cjs — `report_finalize`'s own token-split
 * resolution (Task #540, the consuming half of Issue #537's SETTLED
 * design; extended by Task #551's own "Step 0", Task #554's own
 * time-windowed step 2, and Task #600's own "Step 0.5" plus the
 * project-directory-span guard on steps 1/2, all below). Read Issue #537's
 * "SETTLED 2026-09-06" section first.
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
 *   0.5. (Task #600) an entry Step 0 could not trust — its OWN `agent_id`
 *      names a resumed sub-session that stopped more often than it has
 *      real rounds, so the per-agent journal-line count no longer equals
 *      the report's own count for that agent — is NOT thereby dropped into
 *      the cross-project role/iid join below. When that SAME `agent_id`
 *      names exactly one still-existing local transcript (discovered
 *      safely, by `agent_id` alone, never by Task iid+role — see
 *      `transcriptPathsForAgent()`), it is time-windowed directly against
 *      every `dispatches[]` round sharing that `agent_id`, reusing step 2's
 *      own `bucketAgentMessages()` primitive. This is the step that
 *      actually resolves the real case Task #600 was filed over: Step 0
 *      correctly refuses a 5-journal-lines/2-rounds mismatch, and the OLD
 *      design then fell through to a role+iid search that could not tell
 *      two GitLab projects' own Task #320 apart;
 *   1. the local dispatch-token-journal (Task #539) — entries matching this
 *      Task, by role (Task #548 dropped `kind` from this match — see
 *      "MATCHING, WHEN MORE THAN ONE CANDIDATE EXISTS FOR THE SAME ROLE"
 *      below for why), and ONLY for a role whose local journal-entry count
 *      exactly equals its own `dispatches[]` count (Task #548 rework r1's
 *      "GAP GUARD", inline above `resolveTokenSplit`'s own step 1 — a lost
 *      journal line is otherwise silently folded into the NEXT stop's own
 *      delta, undetectable from the journal's own local history alone) AND
 *      whose candidate journal lines all come from a SINGLE local project
 *      directory (Task #600's own "PROJECT-DIRECTORY SPAN" guard — a count
 *      match pooled across two projects is exactly as untrustworthy as a
 *      mismatched count, see this file's own "THE TASK IID IS NOT A GLOBAL,
 *      UNAMBIGUOUS KEY" below). This step, along with step 2, is reached by
 *      an entry Step 0/0.5 could not resolve by its own recorded key — most
 *      often an entry with no `agent_id` at all (every report finalized
 *      before Task #551), but also an `agent_id`-carrying entry whose own
 *      transcript Step 0.5 could not uniquely locate by that id alone.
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
 *      reused verbatim from `mine-dispatch-tokens.cjs`) — and, as of Task
 *      #600, ONLY when this role's own candidate pool (journal-derived and
 *      notification-derived transcript paths together) traces back to a
 *      SINGLE local project directory; a pool spanning more than one is
 *      refused outright, the identical "PROJECT-DIRECTORY SPAN" guard step
 *      1 applies, never merely the narrower "more than one still-existing
 *      transcript" check this step already had;
 *   3. neither, or more than one distinct transcript survives for the same
 *      role (step 2's own genuinely ambiguous shape, never guessed through)
 *      → this module NEVER refuses; it reports back that the dispatch
 *      stayed unmeasured, and `report-finalize.cjs` writes the
 *      machine-readable reason itself (`tools/lib/token-split-reason.cjs`).
 *
 * THE INVARIANT EVERY STEP ABOVE MUST HOLD (Task #612, stated once here so
 * it binds the whole module, not merely whichever step's own comment a
 * reader happens to be in): an entry this module cannot measure FROM ITS
 * OWN DATA stays `null` and takes the ordinary `tokensUnavailable` route at
 * `report_finalize` time — it is NEVER given another entry's numbers, not
 * even as a plausible-looking placeholder. Step 1's own former violation of
 * this (see "STEP 1 REUSED AN ALREADY-SPENT JOURNAL LINE ACROSS SEPARATE
 * SWEEPS" below) is the defect Task #612 closes.
 *
 * A SESSION_ID THIS SERVER COULD NOT DERIVE MUST NEVER WIDEN STEP 0/0.5's
 * OWN SEARCH (agent-core Task #613, corrected across two rework rounds —
 * this paragraph states the FINAL, narrower shape, not the
 * rework round 1 attempt that shipped first and was itself found too broad).
 * Before Task #613, `session_id` was REQUIRED, non-empty, caller input at
 * append time — so a `dispatches[]` entry with a recorded `agent_id` NEVER
 * carried a `null` `session_id` in practice; the "null scans every session
 * file" branch in `transcriptPathsForAgent()` below existed only for the
 * THEORETICAL pre-#551 "this pair of fields never existed at all" shape,
 * which in practice never reaches it anyway (an entry with no `agent_id`
 * never enters `agentGroups`/`remainingAgentGroups` below to begin with —
 * see each map's own construction). Task #613 made that theoretical
 * combination real: the MCP server now derives `session_id` itself and
 * persists an honest `null` (`report-schema.cjs`'s `buildDispatchEntry`)
 * whenever its own `CLAUDE_CODE_SESSION_ID` is genuinely unavailable — and
 * an `agent_id`-carrying entry with a genuinely unavailable `session_id` is
 * exactly the shape that DID start reaching `transcriptPathsForAgent()`'s
 * own permissive "scan everything" branch, which is MORE permissive than
 * the real-but-mismatched string this repository's own
 * `tests/mcp-gitlab-report-token-split-cross-entry-copy.test.sh` already
 * proves Step 0/0.5 must safely MISS on (a harness-shaped session_id naming
 * no local session at all, #612's own finding) — the regression rework
 * round 1 fixed: a two-round agent's own seq 1 silently absorbed seq 2's
 * tokens too, because the broad scan found ONE local transcript file (this
 * machine's own, real session) and happily time-windowed every round of
 * that agent against it.
 *
 * REWORK ROUND 1's OWN FIX WAS ITSELF TOO BROAD (Reviewer-caught, Case 11
 * of `tests/mcp-gitlab-report-token-split-refusal.test.sh`, a PRE-EXISTING,
 * unmodified test that predates Task #613 entirely). That round's answer —
 * skip Step 0/0.5's agent-scoped grouping ENTIRELY for any marked entry —
 * threw away a real, precise, SAFE match: `journalEntriesForAgent()` below
 * carries none of `transcriptPathsForAgent()`'s own risk, because a
 * `null`/absent `sessionId` there only ever matches a JOURNAL LINE whose
 * own recorded `session_id` field is ALSO `null`/absent — a per-line fact
 * read directly off already-parsed JSON, never a directory/filesystem scan
 * — so it stays exactly as precise for a marked entry as for any other.
 * Skipping Step 0 outright for a marked entry fell through to Step 1's
 * role/task join instead, which is capable of landing on the WRONG
 * dispatch entirely when a same-role decoy exists for the same Task — Case
 * 11's own fixture — reproducing the identical "a silently wrong answer,
 * not a safe defer" failure shape rework round 1 was filed to close, just
 * reached by the OTHER road. THE INVARIANT, STATED PRECISELY: an
 * unavailable identifier may only ever make resolution DEFER, never make
 * it WRONG, and never make it LESS PRECISE than it would have been with
 * the identifier present — "safe" alone is not sufficient, since the
 * weaker role/task fallback this module already has is itself capable of
 * producing a wrong answer.
 *
 * THE CORRECTED FIX, NARROWER THAN ROUND 1's: `report-schema.cjs`'s
 * `buildDispatchEntry` still marks such an entry `session_id_unavailable:
 * true` (additive, present ONLY when true — the identical "never false,
 * either present-and-true or absent" shape `autoClosed` already uses) —
 * DISTINCT from a pre-#551 entry that never carried `session_id`/`agent_id`
 * at all, which still has no such key either and is untouched by this
 * change. But `resolveTokenSplit`'s own Step 0 (`agentGroups` below) no
 * longer excludes a marked entry at all — see that loop's own comment for
 * why it never needed to. Step 0.5 (`remainingAgentGroups` below)
 * continues to build its journal-derived candidate set unconditionally
 * (safe, per the same reasoning) but skips ONLY the
 * `transcriptPathsForAgent()` filesystem-scan call when this group's own
 * identifier is unavailable because the server could not derive one (the
 * marker) — never for the unrelated, unreachable-in-practice case of a
 * falsy `sessionId` that carries no such marker, which stays exactly as
 * permissive as it always was. A marked entry Step 0/0.5 still cannot
 * resolve this way defers to Step 1/2 below exactly the same way a
 * `null`-vs-real-string MISS already would — those two steps are role/task-
 * scoped via `<task-notification>` attribution and never read `session_id`
 * at all, so a marked entry that genuinely has no precise agent-scoped
 * candidate is resolved (or honestly left unmeasured) by the SAME safe,
 * gap/project-span-guarded mechanism this file already trusts for every
 * pre-#551 entry — it is simply no longer the FIRST resort reached for
 * every marked entry regardless of whether a precise match existed.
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
 * own investigation did by hand) — the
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
 * to be running against right now — so it searches every directory this
 * machine holds under the projects root.
 *
 * THE TASK IID IS **NOT** "A GLOBAL, UNAMBIGUOUS KEY" — CORRECTED, Task
 * #600 (Issue #595). This paragraph used to claim exactly that, and it was
 * false, measured directly: an iid is unique only WITHIN one GitLab
 * project, and this machine routinely holds transcripts for SEVERAL
 * projects whose numbering overlaps (agent-core Task #320 and
 * kekrop-framework-back Task #320 both exist here, at once). Matching
 * purely by (Task iid, role) across every local project directory — this
 * module's own original design — can therefore either (benign) strand a
 * readable, present transcript as `DISPATCH_INTERRUPTED_UNREADABLE` when
 * TWO different projects' candidates both survive (step 2's own
 * "genuinely ambiguous, never a guess" refusal — measured live: both
 * agent-core's and kekrop-framework-back's own coder transcript for their
 * respective Task #320 existed and were readable, and step 2 still refused
 * to pick either), or (dangerous — the defect this Task actually exists to
 * close) silently fold a FOREIGN project's journal lines into THIS
 * project's report when a coincidental per-role line-count match fools
 * step 1's own GAP GUARD, which has no notion of "project" at all.
 *
 * THE ACTUAL GLOBAL KEY IS `agent_id` (Task #600, superseding the above
 * paragraph's premise). A dispatched sub-agent's own id, recorded on the
 * report entry itself by `report_append_dispatch` (mandatory since
 * agent-core Task #551), is unique across this whole machine — never
 * scoped to a project or a local directory — so discovery now prefers it
 * everywhere it can: Step 0 (already `agent_id`-keyed, unchanged by this
 * Task) and the new Step 0.5 below both locate a specific dispatch's own
 * journal lines/transcript by that id alone, with NO Task-iid/role join
 * and therefore nothing for a second project to collide on. Steps 1 and 2
 * keep their Task-iid+role join ONLY as the fallback for an entry that
 * genuinely carries no `agent_id` at all (every report finalized before
 * Task #551) — and even there, a candidate pool spanning more than one
 * local project directory is now refused outright rather than trusted or
 * silently pooled (see Step 1/2's own "PROJECT-DIRECTORY SPAN" comments
 * below).
 *
 * This mirrors `backfill-dispatch-tokens.cjs`'s own `mineAllSessions()`
 * merge-first-then-attribute shape (its own header: "one shared
 * attribution set, never NULL what the other run just filled") — the
 * difference is that tool takes its directory list as an explicit CLI
 * argument, while this module, running inside a long-lived MCP server
 * process with no CLI argument to receive, discovers the root itself
 * (default `~/.claude/projects`, overridable via
 * `MCP_GITLAB_CLAUDE_PROJECTS_DIR` for a test fixture — the identical
 * "explicit override wins outright" idiom `tooling/mcp-gitlab/log-paths.cjs`
 * already uses for its own directory).
 *
 * CORRECTION 1 — THE JOURNAL IS A DISCOVERY HINT, NEVER A SOURCE OF
 * NUMBERS (Task #600, measured 2026-09-11). Five real local journal lines
 * for the SAME resumed `agent_id` (`afb6d5d2493223c95`,
 * kekrop-framework-back Task #320's coder) sum to 349,667,875 `cache_read`.
 * The SAME transcript file, summed by `mineUsage()`/`bucketAgentMessages()`
 * (which dedupe by the message's own `message.id` — the way every number
 * this module actually writes already is), gives 134,815,363 for the same
 * field — a factor of 2.6 apart. Whatever `deriveRoundUsage()`
 * (`dispatch-token-journal.cjs`) currently derives per `SubagentStop`, its
 * per-line deltas do not conserve against the file they were derived from.
 * This module already only ever trusted the journal's own numbers when
 * step 1's GAP GUARD judged them safe (and, as of this Task, additionally
 * confined to one project directory — see below); Step 0.5 goes one step
 * further for the shape that motivated it: it uses the journal ONLY to
 * help LOCATE the transcript file (`agent_transcript_path`), and always
 * measures the actual per-round split from the transcript itself via
 * `bucketAgentMessages()`, never from a journal line's own number. Whether
 * `deriveRoundUsage()`'s own per-stop arithmetic is itself defective is
 * NOT this Task's own scope — recorded here so the next reader does not
 * have to re-derive it, not chased any further.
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
 * POSITIONALLY within each ROLE group — the Nth dispatches[] entry of a
 * given role (its position within EVERY entry of that role this report has
 * EVER carried, already-measured ones included — never only the
 * still-unmeasured subset, see "STEP 1 REUSED AN ALREADY-SPENT JOURNAL LINE
 * ACROSS SEPARATE SWEEPS" below for why that distinction is the whole fix)
 * is matched against the Nth candidate for that same role, `kind` carried
 * along on the matched entry purely as data, never as a filter. This is the
 * SAME role-only filter `tooling/mine-dispatch-tokens.cjs`'s own `--all
 * --windows-file` mode already uses (`roleWindows = taskWindows.filter((w)
 * => w.role === notif.role)`, no `kind` anywhere in that filter either) —
 * this module's own matching rule now converges with that already-shipped
 * reference design instead of diverging from it.
 *
 * STEP 1 REUSED AN ALREADY-SPENT JOURNAL LINE ACROSS SEPARATE SWEEPS —
 * CORRECTED, Task #612 (Issue #611, measured on kekrop-framework-back Task
 * #351: seq 2 and seq 3 both received seq 1's own six-field split verbatim,
 * seq 3 belonging to an entirely different `agent_id`). The paragraph above
 * used to describe the "Nth still-unmeasured entry vs Nth not-yet-consumed
 * candidate" contract this step has always been INTENDED to honour, but the
 * code implementing it tracked "not-yet-consumed" with an array scoped to
 * ONE call of this function (`journalConsumed`, reset to all-`false` on
 * every fresh `resolveTokenSplit` invocation) — never persisted anywhere.
 * `report-patch-dispatch.cjs` calls this function fresh on EVERY close, not
 * once at the end, so an entry Step 0 (or an earlier sweep's own Step 1
 * pass) already resolved is correctly excluded from THIS call's
 * `stillUnmeasuredAfterStep0`, but the underlying journal LINE that
 * produced its measurement is NOT excluded from `journalMatches` — nothing
 * records "this line already became seq 1's own number". The very next
 * sweep, for a sibling round of the same role that is still genuinely
 * `null`, greedily grabs "the first journal line not yet consumed IN THIS
 * CALL" — which is always the role's OWN earliest line once every earlier
 * position is already measured and therefore invisible to this call's own
 * bookkeeping — handing that already-spent line's numbers to a round that
 * never produced them. THE FIX: position is now computed against the
 * role's FULL ordered dispatch list (every entry of that role ever
 * recorded, measured or not — `roleEntriesInOrder` in the code below), so
 * an already-measured entry's own position stays reserved for it exactly
 * as long as it is measured, and only a genuinely-still-`null` entry at its
 * own true ordinal position ever receives that position's journal line —
 * true across any number of separate sweeps, never merely within one.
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
const { parseNotifications, subagentsDirFor, subagentFilePath } = require('../../../mine-dispatch-tokens.cjs');
// agent-core Task #602: Step 2's own transcript mining goes through the
// INCREMENTAL, cached reader instead of `mine-dispatch-tokens.cjs`'s own
// `bucketAgentMessages()` directly — the sweep this Task adds calls this
// same function repeatedly, once per report-touching MCP call, so a full
// re-parse of a 3-5 MB transcript on every one of them is no longer
// affordable. See `tooling/transcript-message-cache.cjs`'s own header for
// the full design record (why per-message, never per-window, caching; the
// atomicity/offset invariants; why deleting the cache changes only cost).
const { bucketAgentMessagesCached } = require('../../../transcript-message-cache.cjs');
const { TOKEN_SPLIT_UNMEASURABLE_REASON } = require('./token-split-reason.cjs');
// agent-core Task #602 rework round 1 (Reviewer-caught, MR !645): a window
// whose own `ended` is still `null` — a genuinely still-open, in-progress
// dispatch — is never a usable bucketing TARGET, even though `mine-
// dispatch-tokens.cjs`'s own partition rule keys purely on `started` and
// would otherwise silently absorb every later message into it. Reused from
// its ONE shared home (`backfill-dispatch-tokens.cjs`/`apply-measured-
// token-splits.cjs` already require it) rather than a third local
// `ended !== null` copy — see Step 0.5/Step 2 below for where it is applied
// and `window-usability.cjs`'s own header for why "has an ended" and "is
// genuinely measurable" are deliberately not the same predicate.
const { isUsableWindow } = require('./window-usability.cjs');
// agent-core Task #602: `sweepAndPersistTokenSplit()` below is the ONE new
// sweep call site with no report already in hand (`handoff-signal.cjs`) —
// the other four report-touching call sites already fetch/persist a report
// as their own primary job and call `resolveTokenSplit` directly.
const { listNotes } = require('./notes.cjs');
const { findReportNote, applyDispatchEntryCorrection } = require('./report-schema.cjs');
const { familyOfModelString } = require('./model-pin.cjs');
const { persistReport } = require('./report-persist.cjs');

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
 *
 * Each returned entry also carries its own `projectDir` (Task #600) — the
 * local project directory the line was actually read from — so a caller can
 * detect a candidate pool pooled across more than one such directory (this
 * file's own "PROJECT-DIRECTORY SPAN" guard) instead of trusting a count
 * that merely happens to add up across two unrelated GitLab projects.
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
      entries.push(Object.assign({}, entry, { task, role, kind, projectDir }));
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
 * Every LOCAL sub-agent transcript file that could belong to `agentId`,
 * discovered directly by FILENAME (`agent-<agentId>.jsonl` under a
 * session's own `subagents/` directory) across every project directory
 * under `root` — Task #600's own "Step 0.5" primitive, and the direct
 * counterpart to `journalEntriesForAgent()` above for the transcript side.
 * Deliberately NO `<task-notification>`/Task-iid join at all: `agentId`
 * (`report_append_dispatch`'s own required field) is already the globally
 * unique key (this file's own header, "THE ACTUAL GLOBAL KEY IS agent_id"),
 * so there is nothing left to attribute — a match here is either the right
 * transcript or, in the never-observed case of a genuine `agent_id`
 * collision, an honest ambiguity the caller must still refuse rather than
 * guess through (mirrors `buildAgentAttributionMap()`'s own "never silently
 * resolve a collision" stance).
 *
 * When `sessionId` is a non-empty string (the report entry's own recorded
 * `session_id`), only that EXACT session file is even considered per
 * project directory — a cheap, exact narrowing. A `null`/absent `sessionId`
 * scans every session file this machine holds under `root` instead, no
 * less permissive than `journalEntriesForAgent()`'s own "no session check
 * at all" fallback for an older/lost `session_id`.
 */
function transcriptPathsForAgent(sessionId, agentId, root) {
  const matches = [];
  for (const projectDir of listProjectDirs(root)) {
    const sessionPaths =
      typeof sessionId === 'string' && sessionId !== ''
        ? [path.join(projectDir, sessionId + '.jsonl')]
        : listSessionFiles(projectDir);
    for (const sessionPath of sessionPaths) {
      const subagentsDir = subagentsDirFor(sessionPath);
      const transcriptPath = subagentFilePath(subagentsDir, agentId);
      if (fs.existsSync(transcriptPath)) {
        matches.push({ projectDir, sessionPath, transcriptPath, transcriptExists: true });
      }
    }
  }
  return matches;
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
 *
 * Each returned match also carries its own `projectDir` (Task #600) — see
 * `journalEntriesForTask()`'s own identical addition for why.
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
          projectDir,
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

/**
 * True iff `entry.session_id` is `null` BECAUSE THIS SERVER'S OWN
 * `report-schema.cjs`'s `buildDispatchEntry` could not derive one at append
 * time (agent-core Task #613 rework round 1 — see this file's own header,
 * "A SESSION_ID THIS SERVER COULD NOT DERIVE MUST NEVER WIDEN STEP 0/0.5's
 * OWN SEARCH") — DISTINCT from a pre-#551 entry that never carried
 * `session_id` (or `agent_id`) at all, which carries no such marker and is
 * unaffected. `false` for every entry finalized before this Task existed,
 * by construction: the marker itself is new.
 */
function isSessionIdUnavailableMarked(entry) {
  return Boolean(entry && entry.session_id_unavailable === true);
}

/** Writes a measured five-field split (plus the derived `tokens` sum, the identical formula `report-schema.cjs`'s own `validateTokenSplit` checks on write) onto `entry`, in place. */
function applyUsage(entry, usage) {
  for (const f of RAW_TOKEN_FIELDS) entry[f] = typeof usage[f] === 'number' ? usage[f] : 0;
  entry.tokens = entry.input + entry.output + entry.cache_read + entry.cache_write;
}

/**
 * agent-core Task #811 (facts REP-DISP-20 / REP-DISP-21): the model a sub-agent transcript actually records,
 * compared with the model stored on the entry at the moment the entry's token split is resolved.
 *
 * The transcript is located by the entry's OWN recorded `agent_id` (journal `agent_transcript_path` for that exact
 * agent, or the exact `agent-<id>.jsonl` file of the entry's own session) — never by role or Task iid. Exactly one
 * still-existing candidate is required; none or several is "cannot verify", never a guess.
 */
const TRANSCRIPT_MODEL_CORRECTION_REASON = 'measured from the sub-agent transcript';

/** The most frequent `"model":"claude-..."` value in a transcript file, or null (no model field, unreadable). Escaped JSON inside tool inputs never matches: its quotes carry a backslash. */
function readTranscriptModel(transcriptPath) {
  let text;
  try {
    text = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return null;
  }
  const counts = new Map();
  for (const m of text.matchAll(/"model":"(claude-[A-Za-z0-9._-]+)"/g)) counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  let best = null;
  for (const [id, n] of counts) if (best === null || n >= counts.get(best)) best = id;
  return best;
}

function transcriptPathForEntry(d, root) {
  const found = new Set();
  for (const j of journalEntriesForAgent(d.session_id, d.agent_id, root)) {
    if (typeof j.agent_transcript_path === 'string' && fs.existsSync(j.agent_transcript_path)) found.add(j.agent_transcript_path);
  }
  if (typeof d.session_id === 'string' && d.session_id !== '' && !isSessionIdUnavailableMarked(d)) {
    for (const t of transcriptPathsForAgent(d.session_id, d.agent_id, root)) found.add(t.transcriptPath);
  }
  return found.size === 1 ? [...found][0] : null;
}

/**
 * For every seq in `resolvedSeqs` whose entry carries an `agent_id`: reads the transcript's model id; a difference
 * from the stored `model.id` is written through `applyDispatchEntryCorrection` (the REP-CORR-6 mechanism, one
 * `corrections` entry per corrected seq, `from` kept) — never a silent overwrite. Nothing to compare (no
 * transcript, no model field, an id naming no known family) leaves the entry untouched and lists the seq as
 * unverified. Returns `{dispatches, corrections, correctedSeqs, unverifiedSeqs}`.
 */
function verifyModelsFromTranscripts(list, resolvedSeqs, root) {
  let pseudo = { dispatches: list, corrections: [] };
  const correctedSeqs = [];
  const unverifiedSeqs = [];
  for (const seq of resolvedSeqs) {
    const index = pseudo.dispatches.findIndex((d) => d.seq === seq);
    if (index === -1) continue;
    const d = pseudo.dispatches[index];
    // Role-keyed resolution has no exact transcript key: the model cannot be compared, and REP-DISP-21 requires that
    // to be visible (listed as unverified), never silent.
    if (typeof d.agent_id !== 'string' || d.agent_id === '') {
      unverifiedSeqs.push(seq);
      continue;
    }
    const transcriptPath = transcriptPathForEntry(d, root);
    const measuredId = transcriptPath ? readTranscriptModel(transcriptPath) : null;
    const measuredFamily = measuredId ? familyOfModelString(measuredId) : null;
    if (measuredId === null || measuredFamily === null) {
      unverifiedSeqs.push(seq);
      continue;
    }
    const stored = d.model && typeof d.model === 'object' ? d.model : {};
    if (stored.id === measuredId && stored.family === measuredFamily) continue;
    pseudo = applyDispatchEntryCorrection(
      pseudo,
      seq,
      index,
      { model: { family: measuredFamily, id: measuredId } },
      TRANSCRIPT_MODEL_CORRECTION_REASON,
    ).report;
    correctedSeqs.push(seq);
  }
  return { dispatches: pseudo.dispatches, corrections: pseudo.corrections, correctedSeqs, unverifiedSeqs };
}

/**
 * Folds one `resolveTokenSplit` result into `report`, in place: the swept `dispatches[]` plus any transcript-model
 * corrections appended to the report's own `corrections[]`. The one place a caller does this, so a correction can
 * never be computed and then dropped by a caller that only copies `dispatches`.
 */
function applySweepToReport(report, sweep) {
  report.dispatches = sweep.dispatches;
  if (Array.isArray(sweep.corrections) && sweep.corrections.length > 0) {
    report.corrections = (Array.isArray(report.corrections) ? report.corrections : []).concat(sweep.corrections);
  }
  return report;
}

const NO_MODEL_RESULT = { corrections: [], modelCorrectedSeqs: [], modelUnverifiedSeqs: [] };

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
    return Object.assign({ dispatches: list, reason: null, resolvedSeqs: [] }, NO_MODEL_RESULT);
  }

  const unmeasured = list.map((d, index) => ({ d, index })).filter(({ d }) => isUnmeasured(d));
  if (unmeasured.length === 0) {
    return Object.assign({ dispatches: list, reason: null, resolvedSeqs: [] }, NO_MODEL_RESULT);
  }

  const root = resolveProjectsRoot();
  const resolvedSeqs = [];
  // agent-core Task #602 ("Residual nulls" — see this file's own header for
  // the full record): every seq (Step 0.5, agent-scoped) or role (Step 2,
  // role-scoped) whose OWN candidate discovery found at least one transcript
  // path that used to be reachable but no longer exists on disk — as
  // opposed to a role/agent for which NO candidate was ever found at all.
  // Step 3 below uses these, instead of the narrower notification-only check
  // the original design used, to choose TRANSCRIPT_GONE correctly even when
  // the only evidence a transcript once existed came from the JOURNAL side
  // (`agent_transcript_path`) rather than a still-readable parent-session
  // notification.
  const missingTranscriptSeqs = new Set();
  const missingTranscriptRoles = new Set();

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
  // agent-core Task #613 rework round 2 (Reviewer-caught, Case 11 of
  // tests/mcp-gitlab-report-token-split-refusal.test.sh): NO marker-based
  // exclusion here, deliberately. `journalEntriesForAgent()` below is
  // ALREADY precise for a null/absent sessionId — it matches a JOURNAL
  // LINE's own recorded `session_id` field (null-vs-null, or an exact
  // string match), never a filesystem/directory scan — so a
  // `session_id_unavailable`-marked entry reaches EXACTLY the same
  // single-candidate-or-defer outcome an unmarked entry with a genuinely
  // unrecorded field always did. Excluding it here (rework round 1's own
  // now-corrected blanket skip) threw away a real, safe, precise match and
  // fell through to Step 1's role/task join instead — which can itself
  // land on the WRONG dispatch when a same-role decoy exists, exactly the
  // regression Case 11 measured. See this file's own header, "A SESSION_ID
  // THIS SERVER COULD NOT DERIVE MUST NEVER WIDEN STEP 0/0.5's OWN
  // SEARCH", for the corrected, narrower account of where the real risk
  // sits (Step 0.5's `transcriptPathsForAgent()` call below, not here).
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

  // Step 0.5 (Task #600): an entry Step 0 just deferred (its own agent_id's
  // raw journal-line count does not equal its own dispatches[] count for
  // that agent — the "stops more often than it has rounds" shape, e.g. an
  // ordinary pipeline-wait pause firing its own SubagentStop) is NOT
  // thereby dropped straight into the cross-project role+iid join below.
  // When that SAME agent_id names EXACTLY ONE still-existing local
  // transcript — discovered by transcriptPathsForAgent()/
  // journalEntriesForAgent() below, by agent_id ALONE, never by Task
  // iid+role — it is time-windowed directly against every dispatches[]
  // round sharing that agent_id, reusing Step 2's own bucketAgentMessages()
  // primitive (this file's own header, "0.5"). This is the step that
  // actually resolves the real case Task #600 was filed over.
  const stillUnmeasuredForStep0Point5 = unmeasured.filter(({ index }) => isUnmeasured(list[index]));
  const remainingAgentGroups = new Map(); // agentId -> [{d, index}], report append order
  for (const item of stillUnmeasuredForStep0Point5) {
    const agentId = item.d.agent_id;
    if (typeof agentId !== 'string' || agentId === '') continue;
    if (!remainingAgentGroups.has(agentId)) remainingAgentGroups.set(agentId, []);
    remainingAgentGroups.get(agentId).push(item);
  }
  for (const [agentId, items] of remainingAgentGroups) {
    const sessionId = items[0].d.session_id;
    // agent-core Task #613 rework round 2 (Reviewer-caught, narrowing rework
    // round 1's own over-broad fix): the risk this whole step exists to
    // guard against lives ONLY in `transcriptPathsForAgent()`'s own
    // filesystem-scan branch — a falsy `sessionId` makes it list EVERY
    // session file this machine holds under `root`, discovering a
    // transcript regardless of which round it actually belongs to (the
    // rework round 1 regression: a two-round agent's real transcript,
    // found this way, got bucketed as ONE window covering both rounds).
    // `journalEntriesForAgent()` just below carries no such risk — a
    // `null`/absent `sessionId` there only ever matches a JOURNAL LINE
    // whose own recorded `session_id` is ALSO `null`/absent, a precise
    // per-line fact, never a directory scan — so it stays unconditional.
    // Skip ONLY the filesystem-scan half, and ONLY when this group's own
    // identifier is unavailable BECAUSE THIS SERVER could not derive one
    // (the marker) — never for the (unreachable in practice, since
    // `agent_id` never existed before `session_id` was mandatory) case of
    // a falsy `sessionId` that is not so marked, which stays exactly as
    // permissive as it always was.
    const sessionIdGenuinelyUnavailable = items.some((item) => isSessionIdUnavailableMarked(item.d));
    // Union of both discovery routes: the journal's own agent_transcript_path
    // for this exact agent_id (always safe), and a direct filesystem scan by
    // that same id (safe only when a real sessionId narrows it to one exact
    // file — see above) — deduped by transcript PATH, exactly like Step 2's
    // own candidate union below, just scoped to one agent_id instead of a
    // whole role.
    const candidates = new Map(); // transcriptPath -> {transcriptPath, transcriptExists}
    for (const j of journalEntriesForAgent(sessionId, agentId, root)) {
      if (typeof j.agent_transcript_path !== 'string') continue;
      if (!candidates.has(j.agent_transcript_path)) {
        candidates.set(j.agent_transcript_path, {
          transcriptPath: j.agent_transcript_path,
          transcriptExists: fs.existsSync(j.agent_transcript_path),
        });
      }
    }
    if (!sessionIdGenuinelyUnavailable) {
      for (const t of transcriptPathsForAgent(sessionId, agentId, root)) {
        if (!candidates.has(t.transcriptPath)) {
          candidates.set(t.transcriptPath, { transcriptPath: t.transcriptPath, transcriptExists: t.transcriptExists });
        }
      }
    }
    const existing = [...candidates.values()].filter((c) => c.transcriptExists);
    // agent-core Task #602: at least one candidate was discovered for this
    // agent_id, but none of them survive on disk — a positive fact ("this
    // machine once knew about a transcript here"), distinct from finding no
    // candidate at all. Every still-unmeasured entry sharing this agent_id
    // is marked, regardless of whether resolution below ever runs (it does
    // not, `existing.length !== 1` also fires the `continue` two lines down)
    // — see this file's own header, "Residual nulls".
    if (candidates.size > 0 && existing.length === 0) {
      for (const item of items) missingTranscriptSeqs.add(item.d.seq);
    }
    if (existing.length !== 1) continue; // none, or a genuine agent_id collision — never a guess

    // Window against EVERY dispatches[] entry sharing this agent_id (every
    // round of that resumed sub-session, not only the still-unmeasured
    // ones) — bucketAgentMessagesCached() needs the full window set to
    // attribute each message correctly, exactly like Step 2 below.
    //
    // agent-core Task #602 rework round 1 (Reviewer-caught): `excluded:
    // !isUsableWindow(d)` marks a window that is NOT a legitimate bucketing
    // target — most directly, a window still open (`ended: null`, a
    // genuinely in-progress dispatch: report_append_dispatch itself appends
    // such a window and sweeps the SAME report in the SAME call, so this is
    // not a hypothetical). `bucketMessages()`'s own EXCLUDED WINDOWS rule
    // (`mine-dispatch-tokens.cjs`) keeps an excluded window fully
    // participating in the partition walk as a BOUNDARY — a still-running
    // round's own real-time messages can never bleed backward into an
    // earlier, already-closed round either — while never letting it become
    // a bucketing target itself, so its own entry can never be measured
    // from data nobody has confirmed belongs to a finished round. This is
    // what makes the claim below ("never guesses at a round that has not
    // happened yet") true BY CONSTRUCTION rather than by an assumption that
    // a still-open round always happens to sit last, unbucketed, on its own.
    const windows = list
      .filter((d) => d.agent_id === agentId)
      .map((d) => ({ seq: d.seq, role: d.role, kind: d.kind, started: d.started, ended: d.ended, excluded: !isUsableWindow(d) }));
    const { byWindow } = bucketAgentMessagesCached(existing[0].transcriptPath, windows);
    for (const item of items) {
      if (!isUnmeasured(list[item.index])) continue;
      const bucket = byWindow.get(item.d.seq);
      if (!bucket) continue; // this round's own window caught no message — stays unmeasured
      applyUsage(list[item.index], bucket);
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
  // PROJECT-DIRECTORY SPAN (Task #600): a count match is NECESSARY but no
  // longer SUFFICIENT either — `journalEntriesForTask()` pools candidate
  // lines across EVERY local project directory, and a Task iid is unique
  // only WITHIN one GitLab project (this file's own header, "THE TASK IID
  // IS NOT A GLOBAL, UNAMBIGUOUS KEY"). A role whose own trusted-looking
  // count is the coincidental SUM of two different projects' own lines is
  // exactly the "dangerous half" this Task was filed to close — silently
  // folding a foreign project's numbers onto this one. Refuse the gap-trust
  // outright when this role's own candidate lines trace back to more than
  // one distinct `projectDir`, regardless of whether the count happens to
  // line up.
  const gapTrustedRoles = new Set();
  for (const role of rolesToCheck) {
    const dispatchesForRole = list.filter((d) => d.role === role).length;
    const journalForRoleEntries = journalMatches.filter((j) => j.role === role);
    const journalForRole = journalForRoleEntries.length;
    const distinctProjectDirs = new Set(journalForRoleEntries.map((j) => j.projectDir));
    if (dispatchesForRole === journalForRole && distinctProjectDirs.size <= 1) gapTrustedRoles.add(role);
  }

  // agent-core Task #612 (Issue #611): matched by TRUE ORDINAL POSITION
  // within the role's own FULL dispatch list — every entry of this role
  // ever appended, already-measured ones included — never by "the first
  // journal line this call has not yet consumed" (the defect this replaces;
  // see this file's own header, "STEP 1 REUSED AN ALREADY-SPENT JOURNAL
  // LINE ACROSS SEPARATE SWEEPS"). `roleEntriesInOrder` is `list`'s own
  // append order (== seq order == chronological); `journalForRoleEntries`
  // is already sorted chronologically (`journalMatches` is sorted by `ts`
  // above) — position i on one side is genuinely the SAME round as
  // position i on the other, regardless of which positions an EARLIER,
  // separate `resolveTokenSplit` call (this Task's own report-patch-
  // dispatch.cjs sweeps on every close, never once at the end) already
  // resolved, whether by Step 0 or by this very step on a prior sweep. An
  // already-measured entry's own position therefore stays PERMANENTLY
  // reserved for it — its journal line is never handed to a later entry
  // just because this call's own local bookkeeping has no memory of an
  // earlier call ever having run.
  for (const role of rolesToCheck) {
    if (!gapTrustedRoles.has(role)) continue;
    const roleEntriesInOrder = list.filter((d) => d.role === role);
    const journalForRoleEntries = journalMatches.filter((j) => j.role === role);
    roleEntriesInOrder.forEach((d, position) => {
      // Already measured (by Step 0, or by this step on an earlier sweep) —
      // this position's own journal line stays spent on it, never
      // reassigned to a sibling round that merely happens to still be null.
      if (!isUnmeasured(d)) return;
      const journalLine = journalForRoleEntries[position];
      if (!journalLine) return;
      applyUsage(d, journalLine);
      resolvedSeqs.push(d.seq);
    });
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
      const candidates = new Map(); // transcriptPath -> {transcriptPath, transcriptExists, projectDir}
      for (const j of journalMatches) {
        if (j.role !== role || typeof j.agent_transcript_path !== 'string') continue;
        if (!candidates.has(j.agent_transcript_path)) {
          candidates.set(j.agent_transcript_path, {
            transcriptPath: j.agent_transcript_path,
            transcriptExists: fs.existsSync(j.agent_transcript_path),
            projectDir: j.projectDir,
          });
        }
      }
      for (const t of transcriptMatches) {
        if (t.role !== role) continue;
        if (!candidates.has(t.transcriptPath)) {
          candidates.set(t.transcriptPath, {
            transcriptPath: t.transcriptPath,
            transcriptExists: t.transcriptExists,
            projectDir: t.projectDir,
          });
        }
      }
      // PROJECT-DIRECTORY SPAN (Task #600): the identical guard Step 1's own
      // gap-trust above applies, extended to this step's OWN candidate pool
      // — computed over EVERY candidate this role traces to, not merely the
      // still-existing ones, since a single SURVIVING candidate that
      // happens to belong to a FOREIGN project (the matching project's own
      // transcript already pruned) would otherwise pass the plain
      // `existing.length !== 1` check below and silently bucket this
      // Task's windows against another project's transcript. Refuse the
      // whole role outright when its candidate pool spans more than one
      // local project directory.
      const candidateProjectDirs = new Set([...candidates.values()].map((c) => c.projectDir));
      if (candidateProjectDirs.size > 1) continue; // spans more than one project — never a guess

      const existing = [...candidates.values()].filter((c) => c.transcriptExists);
      // agent-core Task #602: this role had at least one candidate (journal-
      // or notification-derived) but none survive — see Step 0.5's own
      // identical comment above, and this file's own header, "Residual
      // nulls" — recorded regardless of whether `existing.length !== 1`
      // below also skips resolution for this role.
      if (candidates.size > 0 && existing.length === 0) {
        missingTranscriptRoles.add(role);
      }
      if (existing.length !== 1) continue; // none, or genuinely ambiguous — step 3's honest reason, never a guess

      // agent-core Task #602 rework round 1 (Reviewer-caught): the SAME
      // `excluded: !isUsableWindow(d)` marking as Step 0.5 above — a role's
      // still-open (`ended: null`) window is never a bucketing target, only
      // a partition boundary. See Step 0.5's own comment for the full
      // reasoning; not repeated here.
      const windows = list
        .filter((d) => d.role === role)
        .map((d) => ({ seq: d.seq, role: d.role, kind: d.kind, started: d.started, ended: d.ended, excluded: !isUsableWindow(d) }));
      const { byWindow } = bucketAgentMessagesCached(existing[0].transcriptPath, windows);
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
    // agent-core Task #602 ("Residual nulls"): widened from the original
    // notification-only check (`transcriptMatches`, Step 2's own discovery
    // route) to ALSO recognize a transcript this call knows about ONLY
    // through the journal's own `agent_transcript_path` (Step 0.5's
    // `missingTranscriptSeqs`) or through Step 2's own journal-derived
    // candidates (`missingTranscriptRoles`) — a genuinely distinct, honest
    // fact ("no transcript for this dispatch exists on this machine any
    // more") from `DISPATCH_INTERRUPTED_UNREADABLE`'s own "nothing was ever
    // found here at all". Before this widening, a journal-only-discovered,
    // since-deleted transcript was misclassified as the latter — the exact
    // ambiguity this Task's own "Residual nulls" section names, distinct
    // from #600's own already-fixed cross-project defect.
    const anyTranscriptFoundButGone = finalUnmeasured.some(
      ({ d }) =>
        missingTranscriptSeqs.has(d.seq) ||
        missingTranscriptRoles.has(d.role) ||
        transcriptMatches.some((t) => t.role === d.role && !t.transcriptExists),
    );
    reason = anyTranscriptFoundButGone
      ? TOKEN_SPLIT_UNMEASURABLE_REASON.TRANSCRIPT_GONE
      : TOKEN_SPLIT_UNMEASURABLE_REASON.DISPATCH_INTERRUPTED_UNREADABLE;
  }

  // #811: compare the transcript's recorded model with each newly resolved entry's stored one.
  const modelStep = verifyModelsFromTranscripts(list, resolvedSeqs, root);
  return {
    dispatches: modelStep.dispatches,
    reason,
    resolvedSeqs,
    corrections: modelStep.corrections,
    modelCorrectedSeqs: modelStep.correctedSeqs,
    modelUnverifiedSeqs: modelStep.unverifiedSeqs,
  };
}

/**
 * `handoff_signal`'s own sweep-and-persist step (agent-core Task #602) — the
 * ONE new call site among the sweep's five that has no report object already
 * in hand (`report_append_dispatch`/`report_patch_dispatch`/`status_
 * transition`'s round-open all already fetch and persist a report as their
 * own primary job; `handoff_signal` does neither). Reads the Task's own
 * report itself, runs `resolveTokenSplit`, and persists ONLY when it
 * actually resolved something — never an empty-diff write.
 *
 * Returns `{attempted, resolvedSeqs, persistFailed, reason}`:
 *   - `attempted: false` — no report to sweep at all (none exists yet, or it
 *     is already finalized — a finalized report is never touched by this
 *     sweep, exactly like `report_append_dispatch`/`report_patch_dispatch`
 *     already refuse to touch one); `reason` names which.
 *   - `attempted: true, resolvedSeqs: []` — a report was read and swept, but
 *     nothing was resolvable this call (the ordinary case for most calls);
 *     nothing was written.
 *   - `attempted: true, resolvedSeqs: [...]` — at least one entry was
 *     resolved and the report was persisted with the new numbers.
 *   - `persistFailed: true` (alongside `attempted: true` and a non-empty
 *     `resolvedSeqs`) — resolution succeeded in memory but the persist call
 *     itself failed; `reason` carries the persist failure's own rule/reason.
 *     NEVER THROWN — the caller's own handoff must still succeed even when
 *     this accelerator step could not write its result (the identical
 *     "never let a metric this role could not measure turn an otherwise-
 *     successful call into a refused one" doctrine `handoff-signal.cjs`'s
 *     own `recordSpentTime()` already applies to the timelog write).
 */
async function sweepAndPersistTokenSplit(client, projectId, taskIid) {
  let notes;
  try {
    notes = await listNotes(client, projectId, taskIid);
  } catch (e) {
    return { attempted: false, resolvedSeqs: [], reason: `could not read Task #${taskIid}'s own notes: ${e.message}` };
  }
  let found;
  try {
    found = findReportNote(notes);
  } catch (e) {
    return { attempted: false, resolvedSeqs: [], reason: `could not locate a report on Task #${taskIid}: ${e.message}` };
  }
  if (!found) {
    return { attempted: false, resolvedSeqs: [], reason: `Task #${taskIid} carries no kekrop-task-report/1 report — nothing to sweep` };
  }
  if (found.report.draft !== true) {
    return { attempted: false, resolvedSeqs: [], reason: `Task #${taskIid}'s report is already finalized — a finalized report is never swept here` };
  }

  const dispatches = Array.isArray(found.report.dispatches) ? found.report.dispatches : [];
  let sweep;
  let resolvedSeqs;
  try {
    sweep = resolveTokenSplit({ dispatches, taskIid });
    resolvedSeqs = sweep.resolvedSeqs;
  } catch (e) {
    // Genuinely never observed (resolveTokenSplit's own "NEVER REFUSES"
    // contract has no error return of its own), but this function's own
    // "NEVER THROWN" promise above is worth keeping even against a local
    // filesystem surprise this deep (e.g. a transcript deleted in the
    // single-synchronous-tick gap between an existsSync check and the
    // incremental cache's own fs.statSync) — never let an accelerator this
    // role could not run turn an otherwise-successful handoff into a
    // refused one.
    return { attempted: true, resolvedSeqs: [], reason: `token-split sweep itself failed: ${e.message}` };
  }
  if (resolvedSeqs.length === 0) {
    return { attempted: true, resolvedSeqs: [] };
  }

  const updatedReport = Object.assign({}, found.report);
  applySweepToReport(updatedReport, sweep);
  const persisted = await persistReport(client, projectId, taskIid, found.note.id, updatedReport);
  if (!persisted.ok) {
    return { attempted: true, resolvedSeqs, persistFailed: true, reason: `${persisted.rule}: ${persisted.reason}` };
  }
  return { attempted: true, resolvedSeqs };
}

module.exports = {
  resolveProjectsRoot,
  journalEntriesForTask,
  journalEntriesForAgent,
  transcriptMatchesForTask,
  transcriptPathsForAgent,
  isUnmeasured,
  resolveTokenSplit,
  applySweepToReport,
  sweepAndPersistTokenSplit,
};
