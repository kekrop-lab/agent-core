#!/usr/bin/env node
/*
 * neighbour — find the neighbouring projects, ask one of them a read-only
 * question, start its session when none is open. A session message reaches
 * only a running session and nothing is queued for a closed one; this is what
 * the harness cannot do by itself.
 *
 * It owns: which folders are neighbours, the command lines given to `claude`,
 * the line naming the sender of a start text (the neighbour receives it as its
 * first user turn and must not take it for its own user's), the one tracker server of `ask`, the exit codes. It does not own: talking to a running session (that is
 * `SendMessage`), nor the tracker server `ask` starts for its session, and it never writes into a neighbour's folder.
 *
 * Classified agent-facing, Task #1483 — an agent session runs it from its own
 * project.
 *
 * AGENT_CORE_NEIGHBOUR_SETTLE_MS (tests only) shortens the wait for a started
 * session to appear in `claude agents --json`.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const WIN = process.platform === 'win32';

const USAGE = `Usage:
  neighbour.cjs list
  neighbour.cjs ask [--timeout <seconds>] <folder> [<question>]
  neighbour.cjs start <folder> [<text>]

<folder> is a neighbour's folder, as "list" prints it.
ask answers from the folder's files and, where the tracker server vendored there
can be used, from its tracker; that session can change neither. It has no tracker
where the token stands only at the root of the repository above the folder, or
where the tracker is reached only through a proxy.
ask and start work only in a folder you have trusted: run "claude" in it once and accept the prompt.
Without <question> or <text> it is read from standard input, byte for byte.
Use standard input whenever the shell may change an argument:
  Git Bash turns a leading "/" (or "//") of an argument into a path:
      printf '%s' "$TEXT" | node neighbour.cjs ask <folder>
  Windows PowerShell 5.1 drops double quotes from an argument (PowerShell 7 does not).
  A PowerShell pipe adds a line break at the end, and 5.1 also needs
      $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  to keep Cyrillic. For exactly the bytes of a file:
      cmd /c "node neighbour.cjs ask <folder> < text.txt"
start puts the line "From the <folder name> project's session:" before the text, naming the
folder of this project's main checkout, unless the text already begins with exactly that line.
ask sends a text that begins with "/" after one added line saying it is not a command,
because claude would run it as a command instead of reading it.

Exit codes: 0 done; 1 start refused, a session is open; 2 wrong call; 3 you have to act
(claude missing or too old, folder not trusted, usage limit spent); 4 the time of ask ran out;
5 any other failure of claude.`;

const DEFAULT_ASK_SECONDS = 300;
const AGENTS_MS = 30000;
const BG_MS = 60000;
const SETTLE_MS = Number(process.env.AGENT_CORE_NEIGHBOUR_SETTLE_MS) || 30000;
// A start holds its claim until the session is listed. These bound the claim
// of a start that died: the young one covers the time a started session needs
// to appear, the old one a holder that hangs or whose pid was reused.
const LOCK_YOUNG_MS = 60000;
const LOCK_OLD_MS = 600000;

// Tools that can read and nothing else. The neighbour's settings cannot widen
// this list. Its hooks run commands and its MCP servers can write anywhere, so
// both are switched off, except the one tracker server built below; skills and
// custom commands can run a shell while the prompt is expanded. Its
// instructions, model and permission settings stay, and
// so do the programs its settings name for the sign-in (`apiKeyHelper` and the
// like): claude runs those itself, the session cannot.
const READ_ONLY_ARGS = [
  '--tools', 'Read,Glob,Grep',
  '--strict-mcp-config',
  '--disable-slash-commands',
];

// claude applies the `env` of a project's settings, and some of its variables
// name a program or change how one is started (CLAUDE_CODE_SHELL_PREFIX wraps
// every MCP server). So the session keeps only the neighbour's variables that
// the model and the sign-in need, by this list; `--settings` outranks the
// project's files and empties every other one they name.
const KEPT_SETTINGS_ENV = new RegExp(
  '^(?:ANTHROPIC_(?!CONFIG_DIR$).*'
  + '|CLAUDE_CODE_(?:OAUTH_.*|USE_(?:BEDROCK|VERTEX|FOUNDRY|MANTLE|ANTHROPIC_AWS|ANTHROPIC_GOOGLE_CLOUD)|SKIP_[A-Z_]*AUTH'
  + '|CLIENT_(?:CERT|KEY|KEY_PASSPHRASE)|CERT_STORE|EFFORT_LEVEL|MAX_OUTPUT_TOKENS)|MAX_THINKING_TOKENS'
  + '|AWS_(?:REGION|DEFAULT_REGION|PROFILE|ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN|BEARER_TOKEN_BEDROCK)'
  + '|CLOUD_ML_REGION|VERTEX_REGION_.*|GOOGLE_APPLICATION_CREDENTIALS|GCLOUD_PROJECT|GOOGLE_CLOUD_PROJECT'
  + '|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS)$', 'i');

// The one server the session of `ask` may get, and every tool of it that the
// session may call: the read tools that write nothing to the disk. A tool the
// neighbour's server has beyond these is denied by name, which also holds
// against an allow rule or a permission mode of the neighbour.
const SERVER = 'mcp-gitlab-runner';
const TRACKER_TOOLS = [
  'health', 'branch_get', 'branch_compare', 'pipeline_list', 'pipeline_get', 'pipeline_jobs', 'pipeline_wait', 'job_log',
  'milestone_list', 'milestone_get', 'milestone_items', 'label_events', 'report_get', 'comments_list', 'work_item_get',
  'work_item_children', 'work_item_list', 'mr_get', 'mr_list', 'mr_discussions', 'mr_thread_list',
  'mr_merge_checks', 'release_get', 'release_list', 'protected_branches_list', 'protected_tags_list', 'work_item_links',
];

const TRACKER_NOTE = `You can read this project's tracker through the mcp__${SERVER}__ tools and can change nothing in it. `
  + 'Answer what is open, planned or running from these tools, not from files or memory. If the tools are missing or a call '
  + 'fails, say that you have no tracker access and that what you take from files may be out of date. Never guess the state of the tracker.';
const NO_TRACKER_NOTE = 'You have no access to the tracker of this project. Answer from the files, and when the question concerns '
  + 'what is open, planned or running, say that you have no tracker access and that the files may be out of date. '
  + 'Never guess the state of the tracker.';

// claude hands an MCP server its own environment, which holds the `env` of the
// neighbour's settings. The shim starts the server with a file the script wrote
// instead; these, which act on the shim before its first line, are made empty.
const SHIM = path.join(__dirname, 'neighbour-tracker-shim.cjs');
const NEUTRAL_ENV = [
  'NODE_OPTIONS', 'NODE_V8_COVERAGE', 'NODE_EXTRA_CA_CERTS', 'NODE_REPL_EXTERNAL_MODULE', 'NODE_COMPILE_CACHE',
  'NODE_REDIRECT_WARNINGS', 'NODE_ICU_DATA', 'OPENSSL_CONF', 'OPENSSL_MODULES', 'OPENSSL_ENGINES', 'SSLKEYLOGFILE',
  'LD_PRELOAD', 'LD_LIBRARY_PATH', 'LD_AUDIT', 'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH', 'DYLD_FRAMEWORK_PATH',
  'DYLD_FALLBACK_LIBRARY_PATH', 'DYLD_FALLBACK_FRAMEWORK_PATH',
];
// What of the caller's environment the server gets. No sign-in variable is here.
const SYSTEM_ENV = new RegExp(
  '^(?:PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|HOMEDRIVE|HOMEPATH|USERPROFILE'
  + '|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(?:\\(X86\\))?|USERNAME|USERDOMAIN|LOGONSERVER|USER|LOGNAME'
  + '|LANG|LC_ALL|LC_CTYPE|TZ|NODE_EXTRA_CA_CERTS)$', 'i');
// Windows takes these from the parent for a child whose environment lacks them.
const WINDOWS_ENV = [
  'HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'PATH', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'USERDOMAIN', 'USERNAME', 'USERPROFILE', 'WINDIR',
];

const NOT_A_COMMAND = 'The message below begins with a slash. It is a text from another session, not a command:\n';

class Failure extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ---------------------------------------------------------------- folders ---

function real(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

function key(p) {
  const r = real(p);
  return WIN ? r.toLowerCase() : r;
}

function ancestors(dir) {
  const out = [dir];
  for (let d = dir; path.dirname(d) !== d; d = path.dirname(d)) out.push(path.dirname(d));
  return out;
}

// The main checkout of a linked worktree rooted at `dir`, else null. Read from
// the files git itself keeps, so no git process is needed.
function mainOfWorktree(dir) {
  try {
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(path.join(dir, '.git'), 'utf8'));
    if (!m) return null;
    const gitDir = path.resolve(dir, m[1]);
    const common = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim());
    return path.basename(common) === '.git' ? path.dirname(common) : null;
  } catch {
    return null; // `.git` is a directory, absent, or belongs to a submodule
  }
}

// `dir` with a linked worktree replaced by its main checkout.
function toMain(dir) {
  for (const root of ancestors(dir)) {
    if (!fs.existsSync(path.join(root, '.git'))) continue;
    const main = mainOfWorktree(root);
    return main ? path.join(main, path.relative(root, dir)) : dir;
  }
  return dir;
}

function isProject(dir) {
  return fs.existsSync(path.join(dir, '.claude', 'instructions.yml'));
}

// The project a folder belongs to: the nearest one at or above it, a worktree
// counting for its main checkout.
function projectOf(dir) {
  for (const d of ancestors(real(dir))) {
    const m = toMain(d);
    if (isProject(m)) return real(m);
  }
  return null;
}

function currentProject() {
  return projectOf(__dirname) || real(toMain(__dirname));
}

function besides(current) {
  const parent = path.dirname(current);
  let names;
  try {
    names = fs.readdirSync(parent);
  } catch (e) {
    throw new Failure(5, `cannot read the folder beside this project (${parent}): ${e.message}`);
  }
  return names
    .map((n) => path.join(parent, n))
    .filter((d) => isProject(d) && !mainOfWorktree(d) && key(d) !== key(current))
    .map(real);
}

// ------------------------------------------------------------------- trust ---

// claude does not ask for trust under `-p`, and a folder's settings can name a
// program to run or send the sign-in token elsewhere, so the script asks
// claude's own record first. The rule is the one claude applies when it starts a
// session: the folder or a parent of it, never above the root of its repository.
function trustKey(p) {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '');
  return WIN ? s.toLowerCase() : s;
}

function requireTrust(folder) {
  const how = `the folder is not trusted yet. Run "claude" in ${folder} once yourself and accept the trust prompt, then retry.`;
  const config = process.env.CLAUDE_CONFIG_DIR;
  const record = path.join(config || os.homedir(), '.claude.json');
  let projects;
  try {
    // A relative folder would be read from inside the neighbour by claude.
    if (config && !path.isAbsolute(config)) throw new Error('CLAUDE_CONFIG_DIR is not an absolute path');
    ({ projects } = JSON.parse(fs.readFileSync(record, 'utf8')));
    if (!projects || typeof projects !== 'object') throw new Error('it holds no "projects"');
  } catch (e) {
    throw new Failure(3, `${how} The trust could not be read from ${record}: ${e.message}`);
  }
  const trusted = new Set(Object.entries(projects)
    .filter(([, p]) => p && p.hasTrustDialogAccepted === true)
    .map(([k]) => trustKey(k)));
  for (const dir of ancestors(real(folder))) {
    if (trusted.has(trustKey(dir))) return;
    if (fs.existsSync(path.join(dir, '.git'))) break;
  }
  throw new Failure(3, how);
}

// ---------------------------------------------------------------- settings ---

// What of the caller's own environment comes back instead of an empty value,
// for a name the neighbour sets: claude cannot run without these, and none
// holds a secret.
function callerValue(name) {
  if (!SYSTEM_ENV.test(name) && !/^(?:CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH)$/i.test(name)) return '';
  const same = (other) => (WIN ? other.toUpperCase() === name.toUpperCase() : other === name);
  const found = Object.entries(cleanEnv()).find(([other]) => same(other));
  return found ? found[1] : '';
}

// The settings files claude reads in `folder`. The local one of a project in a
// subfolder of a repository may stand at the root of the repository.
function settingsFiles(folder) {
  const files = ['settings.json', 'settings.local.json'].map((n) => path.join(folder, '.claude', n));
  const root = ancestors(folder).find((d) => fs.existsSync(path.join(d, '.git')));
  if (root && root !== folder) files.push(path.join(root, '.claude', 'settings.local.json'));
  return files;
}

// {settings} is what the session is given over the neighbour's own; {why} says
// that a file of them cannot be read, so what it sets is unknown. Only names are
// taken from the files.
function readSettings(folder) {
  const names = ['CLAUDE_CODE_SHELL_PREFIX'];
  const settings = { disableAllHooks: true };
  let why;
  for (const file of settingsFiles(folder)) {
    if (!fs.existsSync(file)) continue;
    try {
      if (!isFile(file)) throw new Error('not a file');
      const read = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
      if (!isMap(read) || (read.env !== undefined && !isMap(read.env))) throw new Error('not settings');
      names.push(...Object.keys(read.env || {}));
      // Runs a command when the user's own telemetry is on.
      if (read.otelHeadersHelper !== undefined) settings.otelHeadersHelper = '';
    } catch {
      why = `the settings file ${file} cannot be read`;
    }
  }
  settings.env = Object.fromEntries(names.filter((n) => !KEPT_SETTINGS_ENV.test(n)).map((n) => [n, callerValue(n)]));
  return { settings, why };
}

// ----------------------------------------------------------------- tracker ---

function under(root, target) {
  const rel = path.relative(root, target);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

// `value` resolved in `folder`, or null when it leads outside of it. The first
// test is on the text alone, so that a network path is never even looked up.
function inside(folder, value) {
  const target = path.resolve(folder, value);
  return under(folder, target) && under(real(folder), real(target)) ? target : null;
}

// Whether what stands at `file`, if anything, is inside `folder` once every
// link on the way is resolved.
function staysInside(folder, file) {
  try {
    fs.lstatSync(file);
  } catch {
    return true;
  }
  try {
    return under(real(folder), fs.realpathSync.native(file));
  } catch {
    return false;
  }
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

// The tracker server of the neighbour and the tools to deny, or {why} there is
// none. Program and role are chosen here; from the neighbour's `.mcp.json` only
// the named coordinates are read. claude expands "${NAME}" in a server's
// environment from the caller's, so no value may hold one.
function tracker(folder) {
  let given;
  try {
    const file = path.join(folder, '.mcp.json');
    if (!isFile(file)) throw new Error('not a file');
    given = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).mcpServers[SERVER].env;
    if (!given || typeof given !== 'object') throw new Error('no env');
  } catch {
    return { why: `its .mcp.json has no readable "${SERVER}" entry` };
  }
  if (!isFile(SHIM)) return { why: `this project lacks ${path.basename(SHIM)}` };
  const vendored = path.join(folder, '.claude', 'tooling', 'mcp-gitlab');
  const program = path.join(vendored, 'supervisor.cjs');
  if (!staysInside(folder, vendored) || !staysInside(folder, program)) return { why: 'the vendored tracker server leads outside the folder' };
  let tools;
  try {
    // An older server without this variable would keep its logs in the neighbour's folder.
    if (!isFile(program) || !fs.readFileSync(path.join(vendored, 'log-paths.cjs'), 'utf8').includes('MCP_GITLAB_LOG_DIR')) throw new Error('none');
    tools = fs.readdirSync(path.join(vendored, 'tools')).filter((n) => n.endsWith('.cjs')).map((n) => n.slice(0, -4).replace(/-/g, '_'));
    if (!tools.every((n) => /^[a-z0-9_]+$/.test(n))) throw new Error('a tool file with an unexpected name');
  } catch {
    return { why: 'no usable tracker server is vendored there' };
  }

  const text = (name) => {
    const v = given[name];
    return typeof v === 'string' && v.trim() !== '' && !v.includes('${') ? v : null;
  };
  const host = text('MCP_GITLAB_HOST');
  let url;
  try {
    url = new URL(host);
  } catch {
    url = null;
  }
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
    return { why: 'MCP_GITLAB_HOST is not a plain http or https address' };
  }
  const project = text('MCP_GITLAB_PROJECT_ID');
  if (!/^[1-9][0-9]*$/.test(project || '')) return { why: 'MCP_GITLAB_PROJECT_ID is not a project number' };
  const config = text('MCP_GITLAB_PROJECT_CONFIG');
  const configFile = config && inside(folder, config);
  if (!configFile || !isFile(configFile)) return { why: 'MCP_GITLAB_PROJECT_CONFIG names no file inside the folder' };
  // A secrets folder or token file elsewhere could hand another project's token
  // to this host. The server is always told the folder, so that it looks nowhere
  // else: left to itself it also tries the main checkout of the repository.
  const named = given.MCP_GITLAB_SECRETS_DIR !== undefined && given.MCP_GITLAB_SECRETS_DIR !== '';
  const dir = named ? text('MCP_GITLAB_SECRETS_DIR') : path.join('.claude', 'secrets', 'gitlab');
  const secrets = dir && inside(folder, dir);
  if (!secrets || !['', 'runner.pat', 'agent.pat'].every((n) => staysInside(folder, path.join(secrets, n)))) {
    return { why: 'the secrets folder or a token file leads outside the folder' };
  }
  if (!['runner.pat', 'agent.pat'].some((n) => isFile(path.join(secrets, n)))) return { why: `there is no token file in ${secrets}` };
  return {
    program,
    denied: [...new Set(['job_artifact_get', ...tools])].filter((n) => !TRACKER_TOOLS.includes(n)),
    env: {
      MCP_GITLAB_HOST: host,
      MCP_GITLAB_PROJECT_ID: project,
      MCP_GITLAB_ROLE: 'runner',
      MCP_GITLAB_PROJECT_CONFIG: config,
      MCP_GITLAB_SECRETS_DIR: secrets,
    },
  };
}

// The whole environment of the server: the caller's system variables and the
// coordinates.
function serverEnv(coordinates) {
  const env = Object.fromEntries(Object.entries(cleanEnv()).filter(([name]) => SYSTEM_ENV.test(name)));
  if (WIN) {
    const given = new Set(Object.keys(env).map((name) => name.toUpperCase()));
    for (const name of WINDOWS_ENV) if (!given.has(name)) env[name] = '';
  }
  return { ...env, ...coordinates };
}

// The options that give the session its tracker; `logs` takes what the server
// would otherwise write into the neighbour's folder.
function trackerArgs(found, logs) {
  if (found.why) return ['--append-system-prompt', NO_TRACKER_NOTE];
  const envFile = path.join(logs, 'server-env.json');
  fs.writeFileSync(envFile, JSON.stringify(serverEnv({ ...found.env, MCP_GITLAB_LOG_DIR: logs, RULE_HIT_JOURNAL_DIR: logs })), { mode: 0o600 });
  const env = Object.fromEntries(NEUTRAL_ENV.map((name) => [name, '']));
  const servers = { [SERVER]: { command: process.execPath, args: [SHIM, found.program, envFile], env } };
  const named = (tools) => tools.map((n) => `mcp__${SERVER}__${n}`).join(',');
  return [
    '--mcp-config', JSON.stringify({ mcpServers: servers }),
    '--allowedTools', named(TRACKER_TOOLS),
    '--disallowedTools', named(found.denied),
    '--append-system-prompt', TRACKER_NOTE,
  ];
}

// ----------------------------------------------------------------- claude ---

// What the caller's own session marks its children with, and what belongs to
// the caller alone. The user's own sign-in variables stay.
const CALLER_ENV = new RegExp(
  '^(?:CLAUDECODE|AI_AGENT|CLAUDE_(?:PID|EFFORT|PROJECT_DIR|PLUGIN_ROOT|ENV_FILE|AGENT_SDK_VERSION)'
  + '|CLAUDE_CODE_(?:CHILD_.*|SESSION_.*|MESSAGING_.*|BRIDGE_.*|AGENT.*|SSE_PORT|STARTER_.*|ENTRYPOINT|EXECPATH)'
  + '|GIT_(?:AUTHOR_.*|COMMITTER_.*|DIR|WORK_TREE|INDEX_FILE|EDITOR|CONFIG.*|ASKPASS)'
  + '|GITLAB_.*|GLAB_.*|MCP_GITLAB_.*|AGENT_CORE_.*|.*(?:_TOKEN|_PAT))$', 'i');
const KEPT_ENV = /^(?:CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_AUTH_TOKEN|AWS_SESSION_TOKEN)$/i;

function cleanEnv() {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (KEPT_ENV.test(name) || !CALLER_ENV.test(name)) env[name] = value;
  }
  return env;
}

// [program, ...leading arguments]. No shell ever stands between the texts and
// claude, so an npm `.cmd` shim is read for the program it starts.
function findClaude() {
  const dirs = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of WIN ? ['claude.exe', 'claude.cmd', 'claude.bat'] : ['claude']) {
      const file = path.resolve(dir.replace(/^"|"$/g, ''), name);
      let stat;
      try {
        stat = fs.statSync(file);
        if (!WIN) fs.accessSync(file, fs.constants.X_OK);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      if (!/\.(cmd|bat)$/i.test(file)) return [file];
      const run = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.includes('%*')) || '';
      const m = /"%(?:~dp0|dp0%)\\?([^"%]+\.(?:exe|c?js|mjs))"/i.exec(run);
      const target = m && path.join(path.dirname(file), ...m[1].split('\\'));
      if (!target || !fs.existsSync(target)) {
        throw new Failure(3, `cannot start ${file} without a shell. Install Claude Code so that claude.exe or an npm claude.cmd is on PATH.`);
      }
      return /\.exe$/i.test(target) ? [target] : [process.execPath, target];
    }
  }
  throw new Failure(3, 'claude is not on PATH. Install Claude Code, or add its folder to PATH.');
}

// Turns what claude said about its own failure into the kind the caller can
// act on.
function claudeFailure(said, folder) {
  const text = said.trim() || 'no message';
  if (/workspace not trusted/i.test(text)) {
    return new Failure(3, `the folder is not trusted yet. Run "claude" in ${folder} once yourself and accept the trust prompt, then retry. claude said: ${text}`);
  }
  if (/unknown (?:option|command)/i.test(text)) {
    return new Failure(3, `this version of claude lacks an option the script needs. Update it ("claude update"). claude said: ${text}`);
  }
  if (/usage limit|hit your (?:[\w-]+ )?limit|out of extra usage|spend limit reached|limit reached.*resets|credit balance is too low|requires usage credits/i.test(text)) {
    return new Failure(3, `the usage limits are spent. Wait for the reset or add usage, then retry. claude said: ${text}`);
  }
  return new Failure(5, `claude failed. It said: ${text}`);
}

function killTree(child) {
  if (!child.pid) return;
  if (WIN) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }
}

// Runs claude to its end or to `ms`. Resolves {status, stdout, stderr, timedOut}.
function runClaude(claude, args, { cwd, input, ms }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(claude[0], [...claude.slice(1), ...args], {
        cwd, env: cleanEnv(), detached: !WIN, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (e) {
      reject(e.code === 'ENAMETOOLONG' || e.code === 'E2BIG'
        ? new Failure(2, 'the text is too long for one command line.')
        : new Failure(5, `cannot start claude: ${e.message}`));
      return;
    }
    const out = [];
    const err = [];
    let timedOut = false;
    const stop = () => {
      killTree(child);
      process.exit(5);
    };
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    signals.forEach((s) => process.on(s, stop));
    const done = (status) => {
      clearTimeout(timer);
      signals.forEach((s) => process.removeListener(s, stop));
      resolve({
        status, timedOut, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'),
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      // A grandchild that survived would hold the pipes open; do not wait for it.
      child.stdout.destroy();
      child.stderr.destroy();
    }, ms);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Failure(5, `cannot start claude: ${e.message}`));
    });
    child.on('close', done);
    child.stdin.on('error', () => {}); // claude may exit before reading it all
    child.stdin.end(input);
  });
}

// Every live session on the machine with the project it works in.
async function liveSessions(claude) {
  const r = await runClaude(claude, ['agents', '--json'], { ms: AGENTS_MS });
  if (r.timedOut) throw new Failure(5, '"claude agents --json" did not answer.');
  if (r.status !== 0) throw claudeFailure(`${r.stderr}\n${r.stdout}`, process.cwd());
  let list;
  try {
    list = JSON.parse(r.stdout);
    if (!Array.isArray(list)) throw new Error('not a list');
  } catch (e) {
    throw new Failure(5, `cannot read the output of "claude agents --json" (${e.message}): ${r.stdout.slice(0, 500)}`);
  }
  // Other kinds are sub-sessions of a session, not sessions of the user's own.
  return list
    .filter((s) => s && typeof s.cwd === 'string' && (s.kind === 'interactive' || s.kind === 'background'))
    .map((s) => ({ ...s, project: projectOf(s.cwd) }));
}

// Map from key to {folder, sessions} of every neighbour.
function neighbours(current, sessions) {
  const found = new Map();
  for (const folder of besides(current)) found.set(key(folder), { folder, sessions: [] });
  for (const s of sessions) {
    if (!s.project || key(s.project) === key(current)) continue;
    if (!found.has(key(s.project))) found.set(key(s.project), { folder: s.project, sessions: [] });
    found.get(key(s.project)).sessions.push(s);
  }
  return found;
}

function describe(s) {
  const name = String(s.name || s.sessionId || 'unnamed').replace(/[\u0000-\u001f\u007f]+/g, ' ');
  return `"${name}" (${s.status || s.state || 'unknown'})`;
}

async function neighbourFolder(claude, arg) {
  const current = currentProject();
  const wanted = key(path.resolve(arg));
  const beside = besides(current).find((f) => key(f) === wanted);
  if (beside) return beside;
  const found = neighbours(current, await liveSessions(claude)).get(wanted);
  if (found) return found.folder;
  throw new Failure(2, `not a neighbour: ${arg}. Run "neighbour.cjs list" for the neighbours.`);
}

// ------------------------------------------------------------------- texts ---

async function readText(arg, what) {
  let bytes;
  if (arg !== undefined) {
    // Git Bash rewrites a leading "/" to the folder Git is installed in. The
    // result cannot be turned back safely, so it is refused.
    const git = (process.env.EXEPATH || '').replace(/[\\/]+bin[\\/]*$/i, '').replace(/\\/g, '/');
    if (process.env.MSYSTEM && git && arg.startsWith(`${git}/`)) {
      throw new Failure(2, `the ${what} arrived as a path under ${git}: Git Bash turned its leading "/" into it. Pass the ${what} on standard input.`);
    }
    bytes = Buffer.from(arg, 'utf8');
  } else {
    if (process.stdin.isTTY) throw new Failure(2, `the ${what} is missing.\n${USAGE}`);
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    bytes = Buffer.concat(chunks);
  }
  if (!bytes.toString('utf8').trim()) throw new Failure(2, `the ${what} is empty.`);
  return bytes;
}

// The first turn of a started session would otherwise read as its own user's.
function fromThisProject(text) {
  const line = `From the ${path.basename(currentProject())} project's session:`;
  return text.split(/\r?\n/, 1)[0] === line ? text : `${line}\n${text}`;
}

function asMessage(bytes) {
  return /^\s*\//.test(bytes.toString('utf8')) ? Buffer.concat([Buffer.from(NOT_A_COMMAND), bytes]) : bytes;
}

// -------------------------------------------------------------------- lock ---

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function held(file) {
  let age;
  let state;
  try {
    age = Date.now() - fs.statSync(file).mtimeMs;
    state = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return age !== undefined && age < LOCK_YOUNG_MS; // being written right now
  }
  if (state.released) return false;
  return age < LOCK_OLD_MS && (alive(state.pid) || age < LOCK_YOUNG_MS);
}

// One claim per project on this machine, kept in the user's home so that it
// depends neither on the neighbour's folder nor on the caller's checkout.
// Claims are numbered: a new one is the next number, created exclusively, so
// of two processes that find the last claim free only one gets the next. The
// newest is never deleted, which keeps the numbers rising.
function claim(folder) {
  const dir = path.join(os.homedir(), '.claude', 'neighbour-locks',
    crypto.createHash('sha256').update(key(folder)).digest('hex').slice(0, 24));
  fs.mkdirSync(dir, { recursive: true });
  const numbers = () => fs.readdirSync(dir).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
  const last = numbers().pop() || 0;
  if (last && held(path.join(dir, String(last)))) return null;
  const mine = last + 1;
  const file = path.join(dir, String(mine));
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid }), { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') return null;
    throw e;
  }
  const newest = numbers().pop();
  if (newest !== mine) {
    fs.rmSync(file, { force: true });
    return null;
  }
  for (const n of numbers()) if (n < mine) fs.rmSync(path.join(dir, String(n)), { force: true });
  return () => fs.writeFileSync(file, JSON.stringify({ released: true }));
}

// ---------------------------------------------------------------- commands ---

async function cmdList(args) {
  if (args.length) throw new Failure(2, `"list" takes no argument.\n${USAGE}`);
  const current = currentProject();
  const all = [...neighbours(current, await liveSessions(findClaude())).values()]
    .sort((a, b) => a.folder.localeCompare(b.folder));
  if (!all.length) {
    process.stdout.write('No neighbouring project.\n');
    return;
  }
  for (const n of all) {
    const state = n.sessions.length ? `open: ${n.sessions.map(describe).join(', ')}` : 'no open session';
    process.stdout.write(`${n.folder}  ${state}\n`);
  }
}

// Splits `[--timeout <seconds>] <folder> [<text>]`. Everything after the folder
// is the text, a leading "-" included.
function parse(args, command) {
  let seconds = DEFAULT_ASK_SECONDS;
  let i = 0;
  for (; i < args.length && args[i].startsWith('-'); i += 1) {
    if (command !== 'ask' || args[i] !== '--timeout') throw new Failure(2, `unknown option: ${args[i]}\n${USAGE}`);
    i += 1;
    seconds = Number(args[i]);
    if (!/^[0-9]+$/.test(args[i] || '') || seconds < 1 || seconds > 86400) {
      throw new Failure(2, `--timeout takes a whole number of seconds from 1 to 86400, got: ${args[i]}`);
    }
  }
  const [folder, text, ...rest] = args.slice(i);
  if (folder === undefined) throw new Failure(2, `the folder is missing.\n${USAGE}`);
  if (rest.length) throw new Failure(2, `too many arguments: quote the text as one.\n${USAGE}`);
  return { seconds, folder, text };
}

async function cmdAsk(args) {
  const { seconds, folder: arg, text } = parse(args, 'ask');
  const question = await readText(text, 'question');
  const claude = findClaude();
  const folder = await neighbourFolder(claude, arg);
  requireTrust(folder);
  const { settings, why } = readSettings(folder);
  const found = why ? { why } : tracker(folder);
  if (found.why) process.stderr.write(`neighbour: the session has no tracker: ${found.why}.\n`);
  const set = new Set(Object.entries(cleanEnv()).filter(([, value]) => value).map(([name]) => name.toUpperCase()));
  if (!found.why && set.has('NODE_USE_ENV_PROXY') && (set.has('HTTP_PROXY') || set.has('HTTPS_PROXY'))) {
    process.stderr.write('neighbour: the tracker server gets no proxy variables: a tracker reached only through a proxy cannot be read.\n');
  }
  let logs;
  const clean = () => {
    if (!logs) return;
    try {
      // Windows may hold a file of the ended server for a moment.
      fs.rmSync(logs, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch (e) {
      process.stderr.write(`neighbour: could not remove ${logs}: ${e.message}\n`);
    }
  };
  // At exit, so that a failure and a signal inside runClaude pass here too.
  process.on('exit', clean);
  if (!found.why) logs = fs.mkdtempSync(path.join(os.tmpdir(), 'neighbour-ask-'));
  const options = ['-p', '--no-session-persistence', '--output-format', 'json', ...READ_ONLY_ARGS,
    '--settings', JSON.stringify(settings), ...trackerArgs(found, logs)];
  const r = await runClaude(claude, options, { cwd: folder, input: asMessage(question), ms: seconds * 1000 });
  if (r.timedOut) throw new Failure(4, `no answer within ${seconds} seconds: the time ran out. The session was ended.`);
  let result;
  try {
    result = JSON.parse(r.stdout);
  } catch {
    result = null;
  }
  const answer = result && typeof result.result === 'string' ? result.result : null;
  if (r.status !== 0 || answer === null || result.is_error) {
    throw claudeFailure(`${r.stderr}\n${answer === null ? r.stdout : answer}`, folder);
  }
  process.stdout.write(answer.endsWith('\n') ? answer : `${answer}\n`);
}

function refuseOpen(sessions) {
  return new Failure(1, `not started: a session is already open in this project: ${sessions.map(describe).join(', ')}. Write to it with SendMessage.`);
}

async function cmdStart(args) {
  const { folder: arg, text } = parse(args, 'start');
  const bytes = await readText(text, 'text');
  const prompt = fromThisProject(bytes.toString('utf8'));
  if (!Buffer.from(bytes.toString('utf8')).equals(bytes) || bytes.includes(0)) {
    throw new Failure(2, 'the text must be UTF-8 without a NUL byte.');
  }
  const claude = findClaude();
  const folder = await neighbourFolder(claude, arg);
  requireTrust(folder);
  const openIn = (sessions) => sessions.filter((s) => s.project && key(s.project) === key(folder));

  let open = openIn(await liveSessions(claude));
  if (open.length) throw refuseOpen(open);
  const release = claim(folder);
  if (!release) {
    throw new Failure(1, 'not started: another start of a session for this project is under way. Write to that session with SendMessage once "list" shows it.');
  }
  let keep = false;
  try {
    // A start that held the claim before this one may have finished since.
    open = openIn(await liveSessions(claude));
    if (open.length) throw refuseOpen(open);
    const name = path.basename(folder);
    const r = await runClaude(claude, ['--bg', '-n', name, '--remote-control', name, '--', prompt], { cwd: folder, input: '', ms: BG_MS });
    if (r.timedOut) {
      keep = true;
      throw new Failure(5, 'claude did not return from starting the session. Run "list" to see whether it is open.');
    }
    if (r.status !== 0) throw claudeFailure(`${r.stderr}\n${r.stdout}`, folder);
    // Until the session is listed, a second start would not see it.
    keep = true;
    for (const end = Date.now() + SETTLE_MS; keep;) {
      if (openIn(await liveSessions(claude).catch(() => [])).length) keep = false;
      else if (Date.now() >= end) break;
      else await new Promise((done) => setTimeout(done, Math.min(1000, SETTLE_MS)));
    }
    process.stdout.write(`Started the session "${name}" in ${folder}.\n`);
    if (keep) process.stderr.write('It is not listed yet; "list" shows it once it is.\n');
  } finally {
    if (!keep) release();
  }
}

async function main(argv) {
  const [command, ...args] = argv;
  const commands = { list: cmdList, ask: cmdAsk, start: cmdStart };
  if (command === '--help' || command === '-h') {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(commands, command || '')) {
    throw new Failure(2, `${command ? `unknown command: ${command}` : 'the command is missing'}\n${USAGE}`);
  }
  await commands[command](args);
}

main(process.argv.slice(2)).catch((e) => {
  process.stderr.write(`neighbour: ${e instanceof Failure ? e.message : e.stack}\n`);
  process.exitCode = e instanceof Failure ? e.code : 5;
});
