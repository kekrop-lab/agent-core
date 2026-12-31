#!/usr/bin/env node
/*
 * session-name — a UserPromptSubmit hook that names a session
 * `<project> · <topic>`: the folder name of the repository's main checkout,
 * then the title the harness made for the session.
 *
 * What the harness does (measured on 2.1.358), and what follows from it:
 *   - its own title is an `ai-title` record of the transcript and never shows
 *     up as `session_title` in the hook input;
 *   - `session_title` holds a name that was SET: by this hook, by `--name` or
 *     by `/rename` (each leaves a `custom-title` record, all alike);
 *   - once a name is set the harness makes no further title. So nothing is set
 *     before a topic exists: the project alone would stop one from appearing.
 *
 * WHOSE NAME IT IS. The records cannot tell a name of this hook from a name of
 * the user, so the hook keeps a mark: the name it last gave this session, in
 * `<session id>.session-name` beside the transcript (the harness's own data,
 * never the project's tree). A set name that is not the mark is the user's and
 * is left alone. A lost mark therefore only stops the name from following a
 * later topic; it never changes a user's name or doubles the prefix.
 *
 * It runs at every prompt, so it reads at most CHUNK_BYTES from each end of
 * the transcript, starts no child process and reaches no network. Any failure
 * ends silently: exit 0, no output, nothing of the transcript logged.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const SEPARATOR = ' · ';
const CHUNK_BYTES = 512 * 1024;
const MARK_SUFFIX = '.session-name';
const TOPIC_CODE_POINTS = 80;

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (_ignored) {
    return null;
  }
}

/** `core.worktree` of the git dir's config (a submodule has it), or null. */
function coreWorktree(gitDir) {
  let section = '';
  for (const line of (readText(path.join(gitDir, 'config')) || '').split('\n')) {
    const header = /^\s*\[(.*)\]/.exec(line);
    if (header) section = header[1].trim().toLowerCase();
    const entry = section === 'core' && /^\s*worktree\s*=\s*"?(.*?)"?\s*$/i.exec(line);
    if (entry && entry[1]) return path.resolve(gitDir, entry[1]);
  }
  return null;
}

/**
 * The folder name of the main checkout holding `start`, worked out from the
 * `.git` entries and the git config alone; null outside a repository, and for a
 * linked worktree whose main checkout these files do not name: that of a bare
 * repository, or of a `--separate-git-dir` one without `core.worktree`.
 */
function projectName(start) {
  let dir = path.resolve(start);
  for (;;) {
    const dotGit = path.join(dir, '.git');
    let stat = null;
    try {
      stat = fs.statSync(dotGit);
    } catch (_ignored) {
      // no .git here: look one level up
    }
    if (stat && stat.isDirectory() && fs.existsSync(path.join(dotGit, 'HEAD'))) {
      return path.basename(dir) || null;
    }
    if (stat && stat.isFile()) {
      const pointer = /^gitdir: (.+?)\s*$/m.exec(readText(dotGit) || '');
      if (!pointer) return null;
      const gitDir = path.resolve(dir, pointer[1]);
      const common = readText(path.join(gitDir, 'commondir'));
      // No commondir: the checkout of a submodule or of a separate git dir,
      // which is its repository's main checkout itself.
      if (common === null) return fs.existsSync(path.join(gitDir, 'HEAD')) ? path.basename(dir) || null : null;
      const commonDir = path.resolve(gitDir, common.trim());
      const checkout = path.basename(commonDir) === '.git' ? path.dirname(commonDir) : coreWorktree(commonDir);
      return checkout ? path.basename(checkout) || null : null;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** The last `ai-title` and `custom-title` of one slice of the transcript. */
function titlesIn(fd, position, length) {
  const buffer = Buffer.alloc(length);
  const read = fs.readSync(fd, buffer, 0, length, position);
  const found = { ai: null, custom: null };
  // A line cut by the slice boundary fails to parse and is skipped.
  for (const line of buffer.toString('utf8', 0, read).split('\n')) {
    if (!line.includes('-title"')) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch (_ignored) {
      continue;
    }
    if (!record) continue;
    if (record.type === 'ai-title' && typeof record.aiTitle === 'string') found.ai = record.aiTitle;
    if (record.type === 'custom-title' && typeof record.customTitle === 'string') found.custom = record.customTitle;
  }
  return found;
}

/**
 * The titles near the end of the transcript (the harness appends them again
 * turn after turn) and, when `withHead`, near its start for what the end lacks.
 */
function readTitles(file, withHead) {
  const stat = fs.statSync(file);
  if (!stat.isFile()) return { ai: null, custom: null };
  const fd = fs.openSync(file, 'r');
  try {
    const length = Math.min(stat.size, CHUNK_BYTES);
    const tail = titlesIn(fd, stat.size - length, length);
    if (!withHead || stat.size <= CHUNK_BYTES) return tail;
    const head = titlesIn(fd, 0, length);
    return { ai: tail.ai === null ? head.ai : tail.ai, custom: tail.custom === null ? head.custom : tail.custom };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * The title as one short printable line: it is made from conversation content
 * and reaches the terminal title and other sessions.
 */
function cleanTopic(title, prefix) {
  let topic = title.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  while (topic.startsWith(prefix)) topic = topic.slice(prefix.length);
  // By code points, so that a surrogate pair is never cut in two.
  return Array.from(topic).slice(0, TOPIC_CODE_POINTS).join('').trim();
}

/** The name to give this session now, or null to leave it as it is. */
function nameFor(input, projectDir) {
  const { session_id: sessionId, transcript_path: transcript } = input;
  if (typeof sessionId !== 'string' || !/^[\w-]+$/.test(sessionId) || typeof transcript !== 'string') return null;

  const markFile = path.join(path.dirname(transcript), sessionId + MARK_SUFFIX);
  const mark = readText(markFile);
  let current = typeof input.session_title === 'string' && input.session_title ? input.session_title : null;
  // The user's name: decided without touching the transcript.
  if (current !== null && current !== mark) return null;

  const project = projectName(projectDir || input.cwd);
  if (!project) return null;

  // A name of the hook's own follows only a title at the end: an older one
  // near the start must not take the name back to an earlier topic.
  const titles = readTitles(transcript, current === null);
  if (current === null) current = titles.custom;
  if (current !== null && current !== mark) return null;
  if (titles.ai === null) return null;

  const prefix = project + SEPARATOR;
  const topic = cleanTopic(titles.ai, prefix);
  if (!topic) return null;
  const name = prefix + topic;
  if (name === current) return null;

  // Marked before it is given: an unmarked name would be taken for the user's.
  fs.writeFileSync(markFile, name);
  return name;
}

function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('error', () => {});
  process.stdin.on('data', (chunk) => {
    raw += chunk;
  });
  process.stdin.on('end', () => {
    try {
      const name = nameFor(JSON.parse(raw), process.env.CLAUDE_PROJECT_DIR);
      if (name === null) return;
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: name } }) + '\n',
      );
    } catch (_ignored) {
      // a prompt is never held up or refused over its session's name
    }
  });
}

if (require.main === module) main();

module.exports = { nameFor, projectName, CHUNK_BYTES };
