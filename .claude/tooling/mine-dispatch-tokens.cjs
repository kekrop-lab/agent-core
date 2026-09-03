#!/usr/bin/env node
// VENDORED from agent-core@v2.0.12 — do not edit here; open a task in agent-core
/*
 * mine-dispatch-tokens — measures the per-dispatch token split (input,
 * output, cache_read, cache_write, cache_write_1h) from LOCAL Claude Code
 * session transcripts, behind core/task-close.md's `dispatches[]` token
 * fields (Task #245). Attribution is EXACT, never time-window based: the
 * PARENT session transcript ties an `agentId` to the dispatch label the
 * orchestrating Architect actually used ("<role> · #<iid> · <subject>",
 * including "rework r<N>"); the token usage itself lives in that agent's
 * own sub-agent transcript, keyed by the SAME agentId. Window-based
 * attribution is deliberately never used: a parallel round can land several
 * different dispatches inside the same wall-clock window, which a
 * time-window match cannot tell apart. #246.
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
 *   node tooling/mine-dispatch-tokens.cjs --session <path/to/session-id.jsonl> --all
 *     Mine every sub-agent transcript found under this session's own
 *     `subagents/` directory. Prints
 *     `{"dispatches": [...], "unattributed": N, "unattributed_agent_ids": [...]}`.
 *     `dispatches` holds only the ATTRIBUTED ones (role/task/kind/subject
 *     all known), ordered by the notification's position in the parent
 *     transcript. An unattributed agent is never silently dropped — it is
 *     always counted, and its agentId always listed, even though its usage
 *     cannot be merged into any Task's report without a role/task label.
 *     There is no time-window fallback and no remainder spread across
 *     other dispatches: an unattributable agent's usage is simply not
 *     folded into anything.
 *
 * Output fields, every mode (raw counts only — no rates, no currency, no
 * cost, per core/task-close.md's Data Principles): `agentId`, `role`,
 * `task` (Task iid, a number, or null), `kind` ("initial"|"rework"|null),
 * `subject`, `input`, `output`, `cache_read`, `cache_write`,
 * `cache_write_1h`, `tokens` (= input+output+cache_read+cache_write —
 * `cache_write` already includes `cache_write_1h`, core/task-close.md's own
 * `tokens` redefinition), `started`, `ended` (the agent's own first/last
 * transcript-line timestamp, ISO 8601, so a caller can order entries and
 * match them onto an existing `dispatches[]` list).
 *
 * Classified agent-facing, Task #445 — the Architect's own per-Task
 * token-measuring tool (task-close.md); pure local JSON processor, no
 * GitLab call and no token at all; not wired into any CI job. See
 * docs/decisions/tooling-execution-contexts.md.
 */

'use strict';

const fs = require('fs');
const path = require('path');

// Matches a whole <task-notification>...</task-notification> block,
// non-greedy so two blocks in the same content string are not merged.
const NOTIFICATION_RE = /<task-notification>[\s\S]*?<\/task-notification>/g;
const TASK_ID_RE = /<task-id>([^<]+)<\/task-id>/;
const SUMMARY_RE = /<summary>Agent "([^"]*)" finished<\/summary>/;
// "<role> · #<iid> · <subject>" — U+00B7 MIDDLE DOT either side, role is a
// bare lowercase-with-hyphens word (matches the "role" this project's
// dispatches actually use, e.g. "coder", "tech-writer").
const LABEL_RE = /^([a-z][a-z-]*)\s*·\s*#(\d+)\s*·\s*(.+)$/i;
const REWORK_RE = /^rework\s+r\d+/i;

function readLines(filePath) {
  return fs
    .readFileSync(filePath, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Parses the parent session transcript. Returns a Map agentId ->
 * {role, task, kind, subject, order, notifiedAt}. An agentId whose
 * notification summary does not match the "<role> · #<iid> · <subject>"
 * shape is DELIBERATELY not added here — it stays unattributed, exactly
 * like an agentId with no notification at all.
 */
function parseNotifications(sessionPath) {
  const map = new Map();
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
      if (!labelMatch) continue; // not one of our tracked-role dispatches
      const [, role, iid, subject] = labelMatch;
      map.set(agentId, {
        role: role.toLowerCase(),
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

  const modeCount = [agentId !== undefined, taskArg !== undefined, allMode].filter(Boolean).length;
  if (modeCount !== 1) {
    process.stderr.write('ERROR: pass exactly one of --agent-id, --task, or --all\n');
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

  const dispatches = [];
  const unattributedAgentIds = [];

  for (const fileName of agentFiles) {
    const match = /^agent-(.+)\.jsonl$/.exec(fileName);
    const foundAgentId = match[1];
    const notif = notifications.get(foundAgentId);
    if (!notif) {
      unattributedAgentIds.push(foundAgentId);
      continue;
    }
    const usage = mineUsage(path.join(subagentsDir, fileName));
    dispatches.push({
      agentId: foundAgentId,
      role: notif.role,
      task: notif.task,
      kind: notif.kind,
      subject: notif.subject,
      ...usage,
      _order: notif.order,
    });
  }

  dispatches.sort((a, b) => a._order - b._order);
  for (const d of dispatches) delete d._order;

  process.stdout.write(
    JSON.stringify({
      dispatches,
      unattributed: unattributedAgentIds.length,
      unattributed_agent_ids: unattributedAgentIds,
    }) + '\n',
  );
}

main();
