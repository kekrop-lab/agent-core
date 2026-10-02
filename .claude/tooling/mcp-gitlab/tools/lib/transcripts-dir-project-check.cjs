// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/transcripts-dir-project-check.cjs — verifies that an operator-
 * named local Claude Code project-transcript directory (--transcripts-dir)
 * actually belongs to the GitLab project a dispatch-token tool was told to
 * touch (--project), instead of trusting a directory purely because it is
 * the only one named.
 *
 * THE GAP THIS CLOSES (agent-core Task #605, Issue #595). Task #600 fixed a
 * bare-Task-iid cross-project join in tools/lib/token-split-resolve.cjs;
 * Task #601 added a PROJECT-DIRECTORY SPAN guard to
 * apply-measured-token-splits.cjs/restore-missing-dispatches.cjs that
 * refuses to pool candidates whose own contributions trace back to MORE
 * THAN ONE distinct --transcripts-dir for the SAME (task, seq)/iid. Neither
 * guard ever fires when an operator names a SINGLE --transcripts-dir that
 * belongs, in its entirety, to a DIFFERENT GitLab project: the span set has
 * size one, nothing is ever compared against anything else, and a bare
 * Task-iid(+seq) match found inside it is silently trusted.
 *
 * WHAT ACTUALLY TIES A LOCAL DIRECTORY TO A GITLAB PROJECT (the substance of
 * this Task, not a detail). A local project-transcript directory's own NAME
 * is derived from the local checkout path Claude Code happened to run in —
 * backfill-dispatch-tokens.cjs's own "REPEATABLE --transcripts-dir" header
 * section measures directly that the SAME GitLab project legitimately
 * produces two differently-named local directories after a checkout-path
 * change — so the name is never evidence of GitLab project identity, only
 * of local filesystem history. A bare textual mention of the project's own
 * path inside a transcript is not evidence either: this very repository's
 * own AGENTS.md names its own clone URL in prose, and a session that merely
 * READ that file (no GitLab call at all) would echo it back verbatim in a
 * tool_result with zero genuine API interaction behind it — a check built
 * on that substring would look authoritative while proving nothing (the
 * risk this Task's own brief names explicitly).
 *
 * What a session transcript's own content CAN carry that a directory name
 * cannot: a genuine `tool_result` for an `mcp__mcp-gitlab-<role>__*` call,
 * echoed verbatim from a real GitLab API response. Every server in this
 * family is pinned to exactly ONE GitLab project for its whole process
 * lifetime (each one's own MCP instructions state this) — so a `web_url`
 * field inside such a tool_result (returned by mr_get/mr_create/mr_list,
 * pipeline_get/-list/-jobs/-cancel/-retry, job_cancel/-play/-retry,
 * milestone_get/-list/-items, sibling_issue_create — every project-scoped
 * GitLab REST object this family's own tools echo back) cannot be produced
 * by a session that never actually talked to that project's own live API.
 * A project-scoped resource's `web_url` always has the shape
 * `<host>/<full-path>/-/<type>/<id-or-iid>` — GitLab's own URL convention,
 * never this project's invention — so the substring BEFORE the first `/-/`
 * is that resource's own owning project's canonical web_url, byte-for-byte
 * identical to what `GET /projects/:id` itself returns as that project's
 * OWN `web_url` field. Matching on that substring is genuine evidence,
 * never a path heuristic.
 *
 * THIS BAR IS ENFORCED, NOT MERELY CLAIMED (reviewer round 1, MR !647): a
 * `tool_result` content block on its own carries no record of WHICH tool
 * produced it — only its own `tool_use_id`, joining it back to the
 * ORIGINATING `tool_use` block's own `name`. A `Read`/`Grep`/`Bash` result
 * that happens to quote a `"web_url":"..."` JSON-shaped substring (a doc, a
 * fixture, a cached payload) is otherwise indistinguishable from a genuine
 * live MCP call result — exactly the class of false evidence this header
 * already rejects for a bare textual path mention, just not yet closed for
 * this specific JSON key. `collectResourceWebUrlsFromFile()` below
 * therefore builds a `tool_use_id -> name` index first (mirroring
 * `mine-dispatch-tokens.cjs`'s own `buildToolUseIndex()` — the identical
 * two-pass shape, reused for the identical reason: WHICH tool produced a
 * result is only ever recorded on the ORIGINATING `tool_use` block) and
 * scans a `tool_result` block for `web_url` evidence ONLY when its own
 * `tool_use_id` resolves to a name matching `MCP_GITLAB_TOOL_NAME_RE`
 * (`^mcp__mcp-gitlab-`) — verified directly against real local session AND
 * sub-agent transcripts that this correlation is reliably present (every
 * `tool_use`/`tool_result` pair carries `id`/`tool_use_id`).
 *
 * WHAT THIS DOES NOT ESTABLISH — read before treating a clean pass as
 * proof, and say so in any report built on this module. This module can
 * only PROVE a mismatch: a directory whose own transcripts carry genuine
 * API evidence of a project OTHER than the one `--project` names. It
 * cannot prove a positive — a directory whose sessions never happened to
 * call an MCP tool that returns a project-scoped `web_url` (a short
 * session, a session that made no GitLab call at all, or one that predates
 * this project's own MCP adoption) yields ZERO evidence either way, and
 * this module treats that silence as PASS, never as proof of membership,
 * since none exists to check. This check rejects a directory it catches
 * red-handed; it cannot warrant one it never heard from.
 *
 * THAT ASYMMETRY IS MADE VISIBLE, NOT ONLY DOCUMENTED (reviewer round 1, MR
 * !647, Blocker 1). `verifyTranscriptsDirsBelongToProject()`'s own success
 * shape names every directory's own `evidenceCount` (0 included) so a
 * caller can print it — `describeTranscriptsDirEvidence()` below turns that
 * into one line per directory (`VERIFIED: ...` vs `NOTE: ... UNVERIFIED,
 * not confirmed`), and every one of the three CLI tools this module is
 * wired into writes those lines to its own stderr before any `--write`.
 * Without this, a zero-evidence directory printed byte-identical to a
 * genuinely verified one — the original defect this Task exists to close
 * ("a foreign directory is silently trusted") survived verbatim for exactly
 * the class of directory this module cannot mechanically refuse.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const WEB_URL_FIELD_RE = /"web_url"\s*:\s*"([^"]*)"/g;
// A tool_result is only ever treated as evidence when its own tool_use_id
// resolves (via buildToolUseIndex() below) to an originating tool_use whose
// name matches this — a genuine mcp-gitlab-<role> MCP call, never a
// Read/Grep/Bash result that merely quotes a "web_url"-shaped substring.
const MCP_GITLAB_TOOL_NAME_RE = /^mcp__mcp-gitlab-/;

/**
 * Extracts the resource's own owning project's canonical web_url prefix
 * from a GitLab-shaped resource `web_url` (`<host>/<full-path>/-/<type>/
 * <id>`) — the substring before the first `/-/`. Returns null for a
 * `web_url` that carries no `/-/` at all: a PROJECT's own `web_url` (what
 * `GET /projects/:id` itself returns) has no `/-/` suffix, and neither does
 * a non-project-scoped GitLab object (e.g. a user profile's own `web_url`,
 * `<host>/<username>`, seen routinely inside an `author`/`assignee` field)
 * — this module never treats either shape as project evidence one way or
 * the other.
 */
function projectPrefixFromResourceWebUrl(webUrl) {
  if (typeof webUrl !== 'string' || webUrl.length === 0) return null;
  const idx = webUrl.indexOf('/-/');
  return idx === -1 ? null : webUrl.slice(0, idx);
}

/**
 * Joins a `tool_result` content item's own `.content` into one plain-text
 * string to scan. The standard MCP shape (every genuine
 * `mcp__mcp-gitlab-<role>__*` result, verified directly against real local
 * session AND sub-agent transcripts) is an ARRAY of `{type:"text",
 * text:"<json>"}` blocks, where `text` already carries real, unescaped
 * quote characters (the outer transcript line's own JSON.parse already
 * resolved that escaping) — joining each block's own `.text` scans that
 * real text directly. A bare STRING `.content` (seen for a non-MCP tool
 * result, e.g. Read/Skill) is returned as-is. Anything else (a malformed or
 * future shape this module does not recognize) contributes nothing rather
 * than risk a false match against a re-serialized, mis-escaped stand-in.
 */
function toolResultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c) => (c && typeof c.text === 'string' ? c.text : '')).join('\n');
  }
  return '';
}

/**
 * Builds a Map `tool_use_id -> tool name`, scanning every assistant
 * message's own `tool_use` content blocks in one session-transcript JSONL
 * file. Mirrors `mine-dispatch-tokens.cjs`'s own `buildToolUseIndex()` — the
 * identical two-pass shape (build the tool_use index once, then join
 * `tool_result` blocks against it in a second pass) — reused here for the
 * same reason: WHICH tool produced a result is only ever recorded on the
 * ORIGINATING `tool_use` block, never repeated on the `tool_result` itself.
 * A malformed/unreadable line is skipped, never fatal — the identical
 * tolerance every sibling miner in this family already applies to a
 * transcript file that is not strict JSONL throughout.
 */
function buildToolUseIndex(filePath) {
  const map = new Map();
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return map;
  }
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const content = obj && obj.message && obj.message.content;
    if (!Array.isArray(content)) continue;
    for (const item of content) {
      if (item && item.type === 'tool_use' && typeof item.id === 'string' && typeof item.name === 'string') {
        map.set(item.id, item.name);
      }
    }
  }
  return map;
}

/**
 * Every distinct `web_url` value found inside a `tool_result` content block
 * anywhere in one session-transcript JSONL file, RESTRICTED to a block whose
 * own `tool_use_id` resolves (via `buildToolUseIndex()` above) to an
 * originating `mcp__mcp-gitlab-<role>__*` call — never a bare textual scan
 * of the whole line (which would also match prose merely quoting a
 * "web_url" key), and never an UNCORRELATED `tool_result` (a `Read`/`Grep`/
 * `Bash` result that happens to quote a `web_url`-shaped substring is not
 * genuine API evidence — see this module's own header, "THIS BAR IS
 * ENFORCED, NOT MERELY CLAIMED"). A `tool_result` whose `tool_use_id` does
 * not resolve at all (the originating `tool_use` line was truncated, or sits
 * outside this same file) is likewise skipped — silence, never a guess.
 */
function collectResourceWebUrlsFromFile(filePath) {
  const found = new Set();
  const toolUseIndex = buildToolUseIndex(filePath);
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return found;
  }
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const content = obj && obj.message && obj.message.content;
    if (!Array.isArray(content)) continue;
    for (const item of content) {
      if (!item || item.type !== 'tool_result') continue;
      const toolName = typeof item.tool_use_id === 'string' ? toolUseIndex.get(item.tool_use_id) : undefined;
      if (!toolName || !MCP_GITLAB_TOOL_NAME_RE.test(toolName)) continue;
      const text = toolResultText(item.content);
      if (!text) continue;
      WEB_URL_FIELD_RE.lastIndex = 0;
      let m;
      while ((m = WEB_URL_FIELD_RE.exec(text))) {
        found.add(m[1]);
      }
    }
  }
  return found;
}

/**
 * Every distinct `web_url` found across ONE `--transcripts-dir`: every
 * top-level `<session-id>.jsonl` file directly under it, PLUS every sibling
 * `<session-id>/subagents/*.jsonl` sub-agent transcript — the exact path
 * convention `backfill-dispatch-tokens.cjs`'s own `mineSession()` and
 * `restore-missing-dispatches.cjs`'s own `scanForMissingDispatches()`
 * already use for the SAME directory. Both locations matter: the
 * orchestrating (Architect) session's own top-level transcript makes
 * direct `mcp-gitlab-architect` calls; a dispatched role's own MCP calls
 * (`mcp-gitlab-coder`, `-reviewer`, ...) live only in its own sub-agent
 * transcript, verified directly against real local transcripts of both
 * shapes.
 */
function collectResourceWebUrlsFromDir(transcriptsDir) {
  const found = new Set();
  const entries = fs.readdirSync(transcriptsDir, { withFileTypes: true });
  const sessionFiles = entries.filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => e.name);
  for (const name of sessionFiles) {
    const sessionPath = path.join(transcriptsDir, name);
    for (const u of collectResourceWebUrlsFromFile(sessionPath)) found.add(u);
    const sessionId = name.slice(0, -'.jsonl'.length);
    const subagentsDir = path.join(transcriptsDir, sessionId, 'subagents');
    if (!fs.existsSync(subagentsDir)) continue;
    for (const sub of fs.readdirSync(subagentsDir).filter((f) => f.endsWith('.jsonl'))) {
      for (const u of collectResourceWebUrlsFromFile(path.join(subagentsDir, sub))) found.add(u);
    }
  }
  return found;
}

/**
 * Verifies ONE `--transcripts-dir` against `expectedProjectWebUrl` (the
 * project's OWN canonical `web_url`, read live from `GET /projects/:id` —
 * never guessed or built from `--project`'s own string, which may be a
 * bare numeric id rather than a path). Returns `{ok:true, evidenceCount}`
 * when either (a) every project-scoped `web_url` found shares
 * `expectedProjectWebUrl` exactly, or (b) none was found at all (see this
 * module's own header, "WHAT THIS DOES NOT ESTABLISH" — silence is PASS,
 * never proof). Returns `{ok:false, foreignUrl, foreignPrefix,
 * expectedPrefix}` on the FIRST mismatching resource found — never a full
 * enumeration of every mismatch; one is already refusal enough.
 */
function verifyTranscriptsDirBelongsToProject(transcriptsDir, expectedProjectWebUrl) {
  const urls = collectResourceWebUrlsFromDir(transcriptsDir);
  let evidenceCount = 0;
  for (const url of urls) {
    const prefix = projectPrefixFromResourceWebUrl(url);
    if (prefix === null) continue; // not a project-scoped resource URL — no evidence either way
    if (prefix === expectedProjectWebUrl) {
      evidenceCount += 1;
      continue;
    }
    return { ok: false, foreignUrl: url, foreignPrefix: prefix, expectedPrefix: expectedProjectWebUrl };
  }
  return { ok: true, evidenceCount };
}

/**
 * Verifies EVERY `--transcripts-dir` in `transcriptsDirs`, in order.
 * Returns the FIRST failing directory's own result (with `dir` added), or
 * `{ok:true, evidenceByDir}` — a map of directory -> evidence count (0 for
 * a directory that yielded no project-scoped `web_url` at all) — once every
 * directory has passed. Never refuses a run for a legitimate multi-
 * directory merge (backfill-dispatch-tokens.cjs's own documented,
 * section-11-tested purpose): each directory is checked independently
 * against the SAME `expectedProjectWebUrl`, never against each other.
 */
function verifyTranscriptsDirsBelongToProject(transcriptsDirs, expectedProjectWebUrl) {
  const evidenceByDir = {};
  for (const dir of transcriptsDirs) {
    const result = verifyTranscriptsDirBelongsToProject(dir, expectedProjectWebUrl);
    if (!result.ok) return Object.assign({ dir }, result);
    evidenceByDir[dir] = result.evidenceCount;
  }
  return { ok: true, evidenceByDir };
}

/**
 * Formats one human-readable line per directory in `evidenceByDir` (the
 * `verifyTranscriptsDirsBelongToProject()` success shape) — so a
 * zero-evidence directory is never left indistinguishable, in a tool's own
 * printed output, from one genuinely cross-checked against live GitLab
 * evidence (reviewer round 1, MR !647, Blocker 1: without this, the
 * original defect this Task exists to close — "a foreign directory is
 * silently trusted" — survived verbatim for the zero-evidence class, since
 * nothing in the output ever said so). Never a refusal — see this module's
 * own header, "WHAT THIS DOES NOT ESTABLISH" — purely descriptive text a
 * caller writes to its own stdout/stderr before any `--write`, so a human
 * reading it can see which directories were checked red-handed versus which
 * were never checked against anything at all.
 */
function describeTranscriptsDirEvidence(evidenceByDir) {
  return Object.keys(evidenceByDir).map((dir) => {
    const count = evidenceByDir[dir];
    if (count > 0) {
      return `VERIFIED: --transcripts-dir ${dir} matches --project's own live GitLab evidence (${count} confirming resource${count === 1 ? '' : 's'})`;
    }
    return `NOTE: --transcripts-dir ${dir} carries no GitLab MCP tool-result evidence one way or the other -- membership in --project is UNVERIFIED, not confirmed`;
  });
}

module.exports = {
  projectPrefixFromResourceWebUrl,
  toolResultText,
  buildToolUseIndex,
  collectResourceWebUrlsFromFile,
  collectResourceWebUrlsFromDir,
  verifyTranscriptsDirBelongsToProject,
  verifyTranscriptsDirsBelongToProject,
  describeTranscriptsDirEvidence,
};
