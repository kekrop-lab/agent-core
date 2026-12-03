// tests/lib/mcp-ui-screenshots-run-cases.cjs — the cases of tests/mcp-gitlab-ui-screenshots-run.test.sh (facts MCP-PIPE-11..15): the tool
// `ui_screenshots_run` (tooling/mcp-gitlab/tools/ui-screenshots-run.cjs) is require()d and its handler called against a stub GitLab on
// loopback that answers in GitLab's shapes: the branch, the project, the pipeline creation, the pipeline and its jobs. The repository
// archive endpoint is stubbed too, only to prove that it is never requested. The palette is read from a REAL git repository built here from
// the fixture palette of tests/lib/ui-web-fixture.cjs (plus large binaries and many non-palette files), by the sha the stub names as the
// branch head, and the check is the real `check-elements` of the layer's own script run on the extracted palette. Node core only.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const { check, eq, tmp, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const START_CWD = process.cwd();
const REPO = fx.repo;
const TOOLS = path.join(REPO, 'tooling', 'mcp-gitlab', 'tools');
const tool = require(path.join(TOOLS, 'ui-screenshots-run.cjs'));
const policy = require(path.join(REPO, 'tooling', 'mcp-gitlab', 'policy.cjs'));
const FRAGMENT = '.claude/stack/ui-web/ci/ui-web-screenshots-ondemand.yml';

// ---- a real git repository holding the palette, large binaries and many non-palette files -----------------------------------------------
const BIG = Buffer.alloc(2 * 1024 * 1024, 7);
function buildRepo(withFragment) {
  const root = fx.project({ layer: false });
  if (withFragment) fs.mkdirSync(path.join(root, '.claude', 'stack', 'ui-web', 'ci'), { recursive: true });
  if (withFragment) fs.writeFileSync(path.join(root, ...FRAGMENT.split('/')), 'ui-web-screenshots-ondemand:\n  script: []\n');
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  for (let i = 0; i < 3; i++) fs.writeFileSync(path.join(root, 'assets', `big-${i}.bin`), BIG);
  const baselines = path.join(root, ...fx.entityDir('btn').split('/'), 'design', 'baselines');
  fs.mkdirSync(baselines, { recursive: true });
  fs.writeFileSync(path.join(baselines, 'default.png'), BIG);
  fs.mkdirSync(path.join(root, 'src', 'gen'), { recursive: true });
  for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(root, 'src', 'gen', `f${i}.ts`), `export const f${i} = ${i};
`);
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'fixture');
  return { root, sha: fx.git(root, 'rev-parse', 'HEAD').trim() };
}

// ---- the stub GitLab ---------------------------------------------------------------------------------------------------------------
const PROJECT_ID = 1;
const state = {
  branches: { 'task/1-x': '0000000', main: 'fff000' },
  defaultBranch: 'main',
  pipelineStatuses: ['success'], // answered in turn; the last repeats
  jobs: [],
  postMode: 'ok', // ok | workflow | forbidden
  postSha: null, // the sha the created pipeline reports: the head the branch has now (null: the answer carries none)
  posts: [],
  archiveRequests: [],
  pipelineGets: 0,
};
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    const base = `/api/v4/projects/${PROJECT_ID}`;
    const json = (status, obj, headers) => { res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {})); res.end(JSON.stringify(obj)); };
    if (req.method === 'GET' && p === base) return json(200, { id: PROJECT_ID, default_branch: state.defaultBranch });
    const br = p.match(new RegExp(`^${base}/repository/branches/(.+)$`));
    if (req.method === 'GET' && br) {
      const name = decodeURIComponent(br[1]);
      return name in state.branches ? json(200, { name, commit: { id: state.branches[name] } }) : json(404, { message: '404 Branch Not Found' });
    }
    if (req.method === 'GET' && p === `${base}/repository/archive.zip`) {
      state.archiveRequests.push(req.url);
      return json(500, { message: 'stub: the archive endpoint must never be requested' });
    }
    if (req.method === 'POST' && p === `${base}/pipeline`) {
      state.posts.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      if (state.postMode === 'workflow') return json(400, { message: { base: ['Pipeline filtered out by workflow rules.'] } });
      if (state.postMode === 'forbidden') return json(403, { message: 'stub: you may not create a pipeline here' });
      return json(201, Object.assign({ id: 77, status: 'created', web_url: 'http://127.0.0.1/pipelines/77' }, state.postSha === null ? {} : { sha: state.postSha }));
    }
    if (req.method === 'GET' && p === `${base}/pipelines/77`) {
      const status = state.pipelineStatuses[Math.min(state.pipelineGets++, state.pipelineStatuses.length - 1)];
      return json(200, { id: 77, status, web_url: 'http://127.0.0.1/pipelines/77' });
    }
    if (req.method === 'GET' && p === `${base}/pipelines/77/jobs`) return json(200, state.jobs, { 'x-next-page': '' });
    json(404, { message: `not in stub: ${req.method} ${p}` });
  });
});

const text = (r) => r.content[0].text;
const scratchDirs = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ui-screenshots-run-')).sort();
const IMAGE_BUILD = { name: 'ui-web-image-build', id: 800, status: 'success' };
const ONDEMAND = { name: 'ui-web-screenshots-ondemand', id: 900, status: 'success', queued_duration: 3.5, duration: 61.2 };

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  const secrets = tmp('uisr-secrets');
  fs.writeFileSync(path.join(secrets, 'architect.pat'), 'test-stub-token-do-not-use-1234567890\n');
  process.env.MCP_GITLAB_HOST = `http://127.0.0.1:${port}`;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_SECRETS_DIR = secrets;

  // The clone the tool runs in: its working directory is the repository the branch was pushed from (the tool reads its object store).
  const repo = buildRepo(true);
  const SHA = repo.sha;
  state.branches['task/1-x'] = SHA;
  state.postSha = SHA;
  process.chdir(repo.root);
  state.jobs = [IMAGE_BUILD, ONDEMAND];
  const before = scratchDirs().join();

  // ---- MCP-PIPE-11: it is a tool of its own; who holds it ---------------------------------------------------------------------------
  eq('MCP-PIPE-11 the tool is named ui_screenshots_run', 'ui_screenshots_run', tool.name);
  for (const role of ['designer', 'architect']) eq(`MCP-PIPE-11 ${role} may call it`, true, policy.checkToolPermission(role, 'ui_screenshots_run', {}, {}).ok);
  for (const role of ['coder', 'devops', 'tech-writer', 'reviewer', 'qa', 'runner']) eq(`MCP-PIPE-11 ${role} may not call it`, false, policy.checkToolPermission(role, 'ui_screenshots_run', {}, {}).ok);
  check('MCP-PIPE-11 it is no read tool of every role and no Architect-only tool: it is the one tool a layer adds', !policy.READ_TOOLS.includes('ui_screenshots_run') && !policy.ARCHITECT_ONLY_TOOLS.includes('ui_screenshots_run') && policy.LAYER_ADDABLE_TOOLS.includes('ui_screenshots_run'));
  check('MCP-PIPE-11 the policy consistency checks accept it', policy.checkArchitectOnlyToolsConsistency({ toolNames: ['ui_screenshots_run'] }).ok === true && policy.checkToolModulesRegistered({ toolNames: ['ui_screenshots_run'].concat(policy.READ_TOOLS, policy.ARCHITECT_ONLY_TOOLS, Object.keys(policy.ROLE_TOOL_MATRIX).flatMap((r) => Object.keys(policy.ROLE_TOOL_MATRIX[r].tools))) }).ok === true);
  check('MCP-PIPE-11 it is no mode of mr_pipeline_create, which stays Architect-only', policy.ARCHITECT_ONLY_TOOLS.includes('mr_pipeline_create') && !policy.checkToolPermission('designer', 'mr_pipeline_create', { mrIid: 1 }, {}).ok);

  // ---- MCP-PIPE-12: refusals before any POST ----------------------------------------------------------------------------------------
  // `posted` is how many POSTs the call may attempt: none for a refusal before the creation, the one GitLab itself refused otherwise.
  const refused = async (label, args, rule, needle, posted = 0) => {
    const posts = state.posts.length;
    const r = await tool.handler(args);
    check(`MCP-PIPE-12 ${label}: refused`, r.isError === true && text(r).includes(`(${rule})`), text(r));
    if (needle) check(`MCP-PIPE-12 ${label}: the refusal names the cause`, text(r).includes(needle), text(r));
    eq(`MCP-PIPE-12 ${label}: ${posted === 0 ? 'no POST reaches GitLab, so no pipeline is created' : 'only the POST that GitLab refused'}`, posts + posted, state.posts.length);
    return r;
  };
  await refused('neither ref nor pipelineId', {}, 'args');
  await refused('both ref with elements and pipelineId', { ref: 'task/1-x', elements: ['DS-BTN'], pipelineId: 77 }, 'args');
  await refused('a ref with no elements', { ref: 'task/1-x' }, 'elements');
  await refused('an empty elements list', { ref: 'task/1-x', elements: [] }, 'elements');
  await refused('an entry that is no element ID', { ref: 'task/1-x', elements: ['DS-BTN', 'button'] }, 'elements', '"button"');
  await refused('a ref that is no branch of the project', { ref: 'task/9-none', elements: ['DS-BTN'] }, 'ref', 'task/9-none');
  await refused('the default branch', { ref: 'main', elements: ['DS-BTN'] }, 'ref', 'default branch');
  await refused('a timeoutSeconds above 55', { ref: 'task/1-x', elements: ['DS-BTN'], timeoutSeconds: 56 }, 'args', '55');
  await refused('a non-integer pipelineId', { pipelineId: 'x' }, 'args');
  eq('MCP-PIPE-12 a refusal before the palette read has read nothing and left no scratch directory', before, scratchDirs().join());

  // The palette of the pushed head: an unknown ID is refused naming every such ID, and the refusal says to push first (MCP-PIPE-13).
  const unknown = await refused('an ID the palette of the branch head does not contain', { ref: 'task/1-x', elements: ['DS-NOPE', 'DS-BTN', 'DS-ALSO'] }, 'palette', 'DS-ALSO, DS-NOPE');
  check('MCP-PIPE-13 the refusal tells the caller to push first', /push first/.test(text(unknown)), text(unknown));
  check('MCP-PIPE-13 the refusal names the sha of the head the palette was read at', text(unknown).includes(SHA), text(unknown));
  eq('MCP-PIPE-13 the scratch directory is removed when the call ends, after a refusal', before, scratchDirs().join());

  // A head without the job fragment: a side commit of the same repository that drops it, the working tree left on main.
  fx.git(repo.root, 'checkout', '-q', '-b', 'nofrag');
  fx.git(repo.root, 'rm', '-q', FRAGMENT);
  fx.git(repo.root, 'commit', '-q', '-m', 'drop the fragment');
  state.branches['task/3-nofrag'] = fx.git(repo.root, 'rev-parse', 'HEAD').trim();
  fx.git(repo.root, 'checkout', '-q', 'main');
  await refused('a branch head that holds no ui-web-screenshots-ondemand.yml', { ref: 'task/3-nofrag', elements: ['DS-BTN'] }, 'layer-missing', FRAGMENT);
  eq('MCP-PIPE-13 the scratch directory is removed when the call ends, after that refusal too', before, scratchDirs().join());

  // ---- MCP-PIPE-11, MCP-PIPE-13, MCP-PIPE-14: a run that ends within the wait -----------------------------------------------------
  state.posts.length = 0;
  const done = await tool.handler({ ref: 'task/1-x', elements: ['DS-CARD', 'DS-BTN', 'DS-CARD'] });
  eq('MCP-PIPE-11 a run is not refused', false, done.isError);
  if (done.isError) process.stderr.write(`${text(done)}\n`);
  const d = JSON.parse(text(done));
  eq('MCP-PIPE-11 exactly one POST creates the pipeline', 1, state.posts.length);
  eq('MCP-PIPE-11 the POST names the branch and the two variables, the IDs sorted, deduplicated and joined with commas', JSON.stringify({ ref: 'task/1-x', variables: [{ key: 'ONDEMAND_JOB', variable_type: 'env_var', value: 'ui-web-screenshots-ondemand' }, { key: 'UI_WEB_ONDEMAND_ELEMENTS', variable_type: 'env_var', value: 'DS-BTN,DS-CARD' }] }), JSON.stringify(state.posts[0]));
  eq('MCP-PIPE-11 the result carries the pipeline id and its web URL', '77 http://127.0.0.1/pipelines/77', `${d.pipelineId} ${d.webUrl}`);
  eq('MCP-PIPE-14 the pipeline ended: outcome done with its status', 'done success', `${d.outcome} ${d.status}`);
  eq('MCP-PIPE-14 done carries the id, status, queuedSeconds and durationSeconds of the job ui-web-screenshots-ondemand', '900 success 3.5 61.2', `${d.job.id} ${d.job.status} ${d.job.queuedSeconds} ${d.job.durationSeconds}`);
  check('MCP-PIPE-14 done names the next step: job_artifact_get with that job id and the proposed baselines', /job_artifact_get with jobId 900/.test(d.nextStep) && d.nextStep.includes('ui-web-screenshots/<ID>/<state>.png'), d.nextStep);
  check('MCP-PIPE-14 a red job has the baselines as well, and the next step says so', /red job has them as well/.test(d.nextStep), d.nextStep);
  eq('MCP-PIPE-15 a pipeline of the layer image build and the on-demand job lists no unexpected job', '[]', JSON.stringify(d.unexpectedJobs));
  eq('MCP-PIPE-13 the scratch directory is removed when the call ends, after a run', before, scratchDirs().join());

  // ---- MCP-PIPE-13: the palette sha against the sha of the pipeline -------------------------------------------------------------------
  eq('MCP-PIPE-13 the result carries the sha of the palette read and the sha the pipeline runs, equal when the branch did not move', `${SHA} ${SHA}`, `${d.sha} ${d.pipelineSha}`);
  eq('MCP-PIPE-13 no sha warning when they are equal', undefined, d.shaWarning);
  state.postSha = 'moved999';
  const moved = await tool.handler({ ref: 'task/1-x', elements: ['DS-BTN'] });
  const m = JSON.parse(text(moved));
  eq('MCP-PIPE-13 a branch that moved between the palette read and the creation is no failure', false, moved.isError);
  eq('MCP-PIPE-13 the pipeline sha is returned as the pipeline reports it, beside the checked sha', `${SHA} moved999`, `${m.sha} ${m.pipelineSha}`);
  check('MCP-PIPE-13 a warning names both shas and says to run the tool again', /moved999/.test(m.shaWarning) && m.shaWarning.includes(SHA) && /run the tool again/.test(m.shaWarning), JSON.stringify(m));
  state.postSha = null;
  const noSha = JSON.parse(text(await tool.handler({ ref: 'task/1-x', elements: ['DS-BTN'] })));
  eq('MCP-PIPE-13 an answer with no sha gives pipelineSha null and no warning', 'null undefined', `${noSha.pipelineSha} ${noSha.shaWarning}`);
  state.postSha = SHA;
  state.posts.length = 0;

  // ---- MCP-PIPE-13: the content is the pushed sha, whatever the working tree holds; no archive is ever requested ------------------------
  const palettePath = (lower) => path.join(repo.root, ...fx.entityDir(lower).split('/'), 'design', `${lower}.json`);
  const setId = (lower, id) => { const f = palettePath(lower); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/"id":\s*"DS-[A-Z]+"/, `"id": "${id}"`)); };
  fx.git(repo.root, 'checkout', '-q', '-b', 'other');
  setId('btn', 'DS-OTHER');
  fx.commitAll(repo.root, 'another branch renames DS-BTN');
  setId('card', 'DS-DIRTY'); // an uncommitted edit on top of the checked-out other branch
  // an untracked, unpushed element: the folder of DS-LONE copied under another name
  const localDir = path.join(repo.root, 'src', 'ui', 'base', 'controls', 'local');
  fs.cpSync(path.join(repo.root, ...fx.entityDir('lone').split('/')), localDir, { recursive: true });
  fs.renameSync(path.join(localDir, 'design', 'lone.json'), path.join(localDir, 'design', 'local.json'));
  fs.writeFileSync(path.join(localDir, 'design', 'local.json'), fs.readFileSync(path.join(localDir, 'design', 'local.json'), 'utf8').replace('DS-LONE', 'DS-LOCAL'));
  state.posts.length = 0;
  const pushedOnly = await tool.handler({ ref: 'task/1-x', elements: ['DS-BTN', 'DS-CARD'] });
  eq('MCP-PIPE-13 with another branch checked out and an edit uncommitted, the elements of the pushed sha are still known', false, pushedOnly.isError);
  eq('MCP-PIPE-13 ... and the run creates its one pipeline', 1, state.posts.length);
  await refused('an element that exists only on the checked-out other branch', { ref: 'task/1-x', elements: ['DS-OTHER'] }, 'palette', 'DS-OTHER');
  await refused('an element that exists only as an uncommitted edit', { ref: 'task/1-x', elements: ['DS-DIRTY'] }, 'palette', 'DS-DIRTY');
  await refused('an element that exists only in an untracked file of the working tree', { ref: 'task/1-x', elements: ['DS-LOCAL'] }, 'palette', 'DS-LOCAL');
  fx.git(repo.root, 'reset', '-q', '--hard');
  fx.git(repo.root, 'clean', '-q', '-fd');
  fx.git(repo.root, 'checkout', '-q', 'main');
  eq('MCP-PIPE-13 no repository archive was requested by any call so far', 0, state.archiveRequests.length);

  // The config is read from the sha too: a head whose .claude/ui-linkage.json is invalid is refused naming the key.
  fx.git(repo.root, 'checkout', '-q', '-b', 'badcfg');
  fs.writeFileSync(path.join(repo.root, '.claude', 'ui-linkage.json'), '{"bogus": 1}\n');
  fx.commitAll(repo.root, 'invalid linkage config');
  state.branches['task/6-badcfg'] = fx.git(repo.root, 'rev-parse', 'HEAD').trim();
  fx.git(repo.root, 'checkout', '-q', 'main');
  await refused('a head whose linkage config is invalid', { ref: 'task/6-badcfg', elements: ['DS-BTN'] }, 'palette', 'unknown key "bogus"');

  // The old layout of the palette reader is refused here as there (UI-ENT-6): the sparse tree keeps one path of such a directory.
  fx.git(repo.root, 'checkout', '-q', '-b', 'oldlayout');
  fs.mkdirSync(path.join(repo.root, 'design', 'palette'), { recursive: true });
  fs.writeFileSync(path.join(repo.root, 'design', 'palette', 'x.json'), '{}\n');
  fx.commitAll(repo.root, 'old layout');
  state.branches['task/7-old'] = fx.git(repo.root, 'rev-parse', 'HEAD').trim();
  fx.git(repo.root, 'checkout', '-q', 'main');
  await refused('a head with a directory of the old layout', { ref: 'task/7-old', elements: ['DS-BTN'] }, 'palette', 'design/palette');

  // A pointer to a file the commit does not hold: no placeholder is made for it, so the passport is malformed exactly as in a full checkout.
  fx.git(repo.root, 'checkout', '-q', '-b', 'nopointer');
  fs.writeFileSync(palettePath('btn'), fs.readFileSync(palettePath('btn'), 'utf8').replace('btn.css', 'gone.css'));
  fx.commitAll(repo.root, 'a passport that points at a missing file');
  state.branches['task/8-nopointer'] = fx.git(repo.root, 'rev-parse', 'HEAD').trim();
  fx.git(repo.root, 'checkout', '-q', 'main');
  await refused('a passport whose pointer names a file the commit lacks', { ref: 'task/8-nopointer', elements: ['DS-CARD'] }, 'palette', 'names no existing file');

  // One source of truth: the list forms the tool uses are the reader's own rules, and agree with its walk of a real tree.
  const ents = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-entities.cjs'));
  const lay = (files) => { const d = tmp('uisr-rules'); for (const f of files) { fs.mkdirSync(path.join(d, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(d, f), '{}\n'); } return d; };
  const discoverFiles = [
    'a/design/a.json', 'a/design/b/design/b.json', 'a/design/b/design/x/design/x.json', 'node_modules/n/design/n.json', 'c/design/other.json', 'design/design.json',
    'src/ui/base/g/e/design/e.json', 'src/ui/base/g/e/design/baselines/e.json', 'd/e/design/e.json', 'src/ui/base/g/e/e.tsx',
  ];
  eq('MCP-PIPE-13 the list form of the discovery rule finds the passports the reader finds in a tree', JSON.stringify(ents.discover(lay(discoverFiles)).entries.map((e) => e.passport).sort()), JSON.stringify(ents.passportPathsOf(discoverFiles, () => true).sort()));
  eq('MCP-PIPE-13 ... and those are the expected three', 'a/design/a.json d/e/design/e.json src/ui/base/g/e/design/e.json', ents.passportPathsOf(discoverFiles, () => true).sort().join(' '));
  const oldFiles = [
    'design/palette/p.json', 'design/samples/s.html', 'design/style/screens/x.css', 'src/features/f/pages/p.tsx', 'src/features/f/components/c/c.tsx',
    'src/features/f/screens/s.tsx', 'src/ui/legacy/l.tsx', 'src/ui/base/g/e/e.tsx', 'src/ui/blocks/b/b.tsx', 'src/ui/top.tsx',
  ];
  const walked = new Set(ents.findOldLayout(lay(oldFiles)));
  const listed = new Set(oldFiles.map((f) => ents.oldLayoutDirOfPath(f)).filter((d) => d !== null));
  eq('MCP-PIPE-13 the old-layout rule names the three kinds of directory', 'design/palette design/samples design/style/screens src/features/f/components src/features/f/pages src/ui/legacy', [...listed].sort().join(' '));

  // ---- MCP-PIPE-13: the trust boundary. The content of the branch is untrusted: no path of it, symlink or odd name, may make the tool write or ----
  // ---- create anything outside its scratch directory, and a symlink pointer gets the verdict the palette reader gives it in a checkout --------
  const palHeadLib = require(path.join(TOOLS, 'lib', 'palette-head.cjs'));
  const sentinel = tmp('uisr-sentinel'); // stands for "anywhere outside": every symlink below aims into it, and it must stay empty
  const ESC = path.join(sentinel, 'ESCAPED.txt');
  const entDir = `${fx.entityDir('btn')}/design`;
  const btnJson = `${entDir}/btn.json`;
  const btnText = fs.readFileSync(palettePath('btn'), 'utf8');
  const gitPlumb = (args, opt) => {
    const r = cp.spawnSync('git', ['-C', repo.root, ...args], { encoding: 'utf8', input: opt && opt.input, env: Object.assign({}, process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' }, opt && opt.env) });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  // A commit on top of main made from the object store alone: the entries [mode, text, path] go through a throwaway index, so no symlink
  // and no odd file name is ever made on the disk of this host (the tests run on Windows too).
  const commitWith = (entries, label) => {
    const env = { GIT_INDEX_FILE: path.join(tmp('uisr-idx'), 'index') };
    gitPlumb(['read-tree', 'main'], { env });
    for (const [mode, text, p] of entries) {
      const oid = gitPlumb(['hash-object', '-w', '--stdin'], { input: text });
      gitPlumb(['update-index', '--add', '--cacheinfo', `${mode},${oid},${p}`], { env });
    }
    return gitPlumb(['commit-tree', gitPlumb(['write-tree'], { env }), '-p', 'main', '-m', label]);
  };
  // The passport of DS-BTN with its stylesheet pointer (or, with `sample`, its first sample pointer) replaced.
  const btnWith = (pointer, sample) => ['100644', sample ? btnText.replace(`${entDir}/samples/default.html`, pointer) : btnText.replace(`${entDir}/btn.css`, pointer), btnJson];
  const boundary = async (label, entries, expectOk, needle) => {
    state.branches['task/9-trust'] = commitWith(entries, label);
    const posts = state.posts.length;
    const r = await tool.handler({ ref: 'task/9-trust', elements: ['DS-BTN'] });
    if (expectOk) {
      eq(`MCP-PIPE-13 trust boundary, ${label}: the reader accepts it, as in a checkout`, false, r.isError);
      eq(`MCP-PIPE-13 trust boundary, ${label}: one pipeline`, posts + 1, state.posts.length);
    } else {
      check(`MCP-PIPE-13 trust boundary, ${label}: refused as a malformed palette`, r.isError === true && text(r).includes('(palette)') && text(r).includes(needle), text(r));
      eq(`MCP-PIPE-13 trust boundary, ${label}: no pipeline`, posts, state.posts.length);
    }
    eq(`MCP-PIPE-13 trust boundary, ${label}: nothing was created outside the scratch directory`, '', fs.readdirSync(sentinel).join());
    eq(`MCP-PIPE-13 trust boundary, ${label}: the scratch directory is removed`, before, scratchDirs().join());
  };
  const NONE = 'names no existing file';
  await boundary('a symlink pointer whose target is missing', [['120000', 'no-such-target.css', `${entDir}/dangling.css`], btnWith(`${entDir}/dangling.css`)], false, NONE);
  await boundary('a symlink pointer that leaves the repository by .. segments', [['120000', `${'../'.repeat(30)}ESCAPED.txt`, `${entDir}/out.css`], btnWith(`${entDir}/out.css`)], false, NONE);
  await boundary('a symlink pointer to an absolute path outside', [['120000', ESC, `${entDir}/abs.css`], btnWith(`${entDir}/abs.css`)], false, NONE);
  await boundary('a cycle of symlink pointers', [['120000', 'b.css', `${entDir}/a.css`], ['120000', 'a.css', `${entDir}/b.css`], btnWith(`${entDir}/a.css`)], false, NONE);
  await boundary('a symlink pointer to a file of the repository', [['120000', 'btn.css', `${entDir}/alias.css`], btnWith(`${entDir}/alias.css`)], true);
  await boundary('a chain of symlink pointers ending in a file of the repository', [['120000', 'b.css', `${entDir}/a.css`], ['120000', 'btn.css', `${entDir}/b.css`], btnWith(`${entDir}/a.css`)], true);
  await boundary('a sample reached through a symlinked directory of the entity path', [['120000', 'samples', `${entDir}/linkdir`], btnWith(`${entDir}/linkdir/default.html`, true)], true);
  await boundary('a pointer at a symlink to a directory', [['120000', 'samples', `${entDir}/linkdir`], btnWith(`${entDir}/linkdir`)], false, NONE);
  // The scenario of a symlink in an old-layout directory pointing out, with a passport that points at it: the old layout placeholder must
  // not be written through it.
  await boundary('a symlink inside an old-layout directory aimed outside, pointed at by a passport', [['120000', ESC, 'design/palette/link'], ['100644', 'x', 'design/palette/other.css'], btnWith('design/palette/link')], false, 'palette');
  await boundary('a pointer with a backslash in its name', [btnWith(`${entDir}/we\\\\ird.css`)], false, 'separators');
  await boundary('a pointer spelled with a .. segment, which the reader normalizes', [btnWith(`${entDir}/../design/btn.css`)], true);

  const unsafe = ['', '/abs', '../x', 'a/../b', 'a//b', './a', 'a/./b', 'C:/x', 'a:b', 'a\\b', 'a/.git/b', '.GIT/x', 'a/GIT~1/x', 'a\0b', 'a/'];
  eq('MCP-PIPE-13 isSafeRel refuses empty, absolute, dot and dot-dot, drive, colon, backslash, .git, short-name and NUL paths', JSON.stringify(unsafe.map(() => false)), JSON.stringify(unsafe.map((u) => palHeadLib.isSafeRel(u))));
  eq('MCP-PIPE-13 isSafeRel accepts an ordinary path and a dotfile that is no .git', 'true true', `${palHeadLib.isSafeRel('src/ui/base/a.json')} ${palHeadLib.isSafeRel('a/.gitignore')}`);
  const loops = new Map([['a', 'b'], ['b', 'a']]);
  eq('MCP-PIPE-13 a symlink cycle ends at no file, and ends', JSON.stringify({ none: true }), JSON.stringify(palHeadLib.resolveInTree(new Map(), loops, 'a')));
  eq('MCP-PIPE-13 a link that climbs above the root ends at no file', JSON.stringify({ none: true }), JSON.stringify(palHeadLib.resolveInTree(new Map(), new Map([['d/l', '../../x']]), 'd/l')));
  eq('MCP-PIPE-13 a link through a directory link ends at the file', JSON.stringify({ file: 'real/dir/f.css' }), JSON.stringify(palHeadLib.resolveInTree(new Map([['real/dir/f.css', { type: 'blob', mode: '100644' }]]), new Map([['x/lnk', '../real/dir']]), 'x/lnk/f.css')));
  // A git call that outlives the time budget is stopped and is a named refusal, with nothing left behind.
  let late = null;
  try { await palHeadLib.materialize(repo.root, SHA, 'task/1-x', FRAGMENT, { deadlineMs: Date.now() - 1 }); } catch (e) { late = e; }
  check('MCP-PIPE-12 an expired time budget is a named refusal of the read, not a hang', late instanceof palHeadLib.HeadError && /did not finish within the time budget/.test(late.message), String(late && late.message));
  eq('MCP-PIPE-13 ... and leaves no scratch directory', before, scratchDirs().join());

  // ---- MCP-PIPE-13: only the palette paths are extracted from a repository with large binaries and many other files ----------------------
  const palHead = require(path.join(TOOLS, 'lib', 'palette-head.cjs'));
  const head = await palHead.materialize(repo.root, SHA, 'task/1-x', FRAGMENT);
  const sizeOf = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? sizeOf(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
  const expected = [];
  for (const [, lower, states] of fx.ELEMENTS) {
    expected.push(`${fx.entityDir(lower)}/design/${lower}.json`, `${fx.entityDir(lower)}/design/${lower}.css`);
    for (const [name] of states) expected.push(`${fx.entityDir(lower)}/design/samples/${name}.html`);
  }
  eq('MCP-PIPE-13 exactly the passports and the files they point at are extracted, nothing of the 300 sources, the 6 MiB of binaries or the baseline', JSON.stringify(expected.slice().sort()), JSON.stringify(head.paths.slice().sort()));
  check('MCP-PIPE-13 the extracted tree is a few kilobytes while the repository holds more than 8 MiB', sizeOf(head.tree) < 8192, String(sizeOf(head.tree)));
  const treeFile = (suffix) => path.join(head.tree, ...expected.find((p) => p.endsWith(suffix)).split('/'));
  eq('MCP-PIPE-13 a passport has its committed content', fs.readFileSync(palettePath('btn'), 'utf8'), fs.readFileSync(treeFile('btn.json'), 'utf8'));
  eq('MCP-PIPE-13 a pointed-at file is an empty placeholder: only its existence is asked', 0, fs.statSync(treeFile('btn.css')).size);
  eq('MCP-PIPE-13 while the scratch directory of the call is alive it is the one new directory', 1, scratchDirs().length - before.split(',').filter(Boolean).length);
  fs.rmSync(head.scratch, { recursive: true, force: true });
  eq('MCP-PIPE-13 once removed no scratch directory is left', before, scratchDirs().join());

  // ---- MCP-PIPE-13, MCP-PIPE-12: a sha missing from the local clone is fetched; one that cannot be had is refused naming the cause -------
  fx.git(repo.root, 'checkout', '-q', '-b', 'task/4-fresh');
  const fresh = path.join(repo.root, ...fx.entityDir('fresh').split('/'));
  fs.cpSync(path.join(repo.root, ...fx.entityDir('lone').split('/')), fresh, { recursive: true });
  fs.renameSync(path.join(fresh, 'design', 'lone.json'), path.join(fresh, 'design', 'fresh.json'));
  fs.renameSync(path.join(fresh, 'design', 'lone.css'), path.join(fresh, 'design', 'fresh.css'));
  fs.writeFileSync(path.join(fresh, 'design', 'fresh.json'), fs.readFileSync(path.join(fresh, 'design', 'fresh.json'), 'utf8').replace(/DS-LONE/g, 'DS-FRESH').replace(/\/lone\//g, '/fresh/').replace(/lone\.css/g, 'fresh.css'));
  fx.commitAll(repo.root, 'a freshly pushed element');
  const freshSha = fx.git(repo.root, 'rev-parse', 'HEAD').trim();
  fx.git(repo.root, 'checkout', '-q', 'main');
  state.branches['task/4-fresh'] = freshSha;
  // a clone of main made after the fresh commit exists but without its branch: it has the object store of main only
  const clone = path.join(tmp('uisr-clone'), 'c');
  cp.spawnSync('git', ['clone', '-q', '--no-local', '--branch', 'main', '--single-branch', repo.root, clone], { encoding: 'utf8' });
  const hasIn = (dir, sha) => cp.spawnSync('git', ['-C', dir, 'cat-file', '-e', `${sha}^{commit}`]).status === 0;
  eq('MCP-PIPE-13 setup: the clone does not hold the new commit', false, hasIn(clone, freshSha));
  process.chdir(clone);
  state.posts.length = 0;
  const fetched = await tool.handler({ ref: 'task/4-fresh', elements: ['DS-FRESH'] });
  eq('MCP-PIPE-13 a head sha that the clone lacks is fetched and its palette checked', false, fetched.isError);
  eq('MCP-PIPE-13 ... the run creates its one pipeline', 1, state.posts.length);
  eq('MCP-PIPE-13 ... and the commit is now in the local object store', true, hasIn(clone, freshSha));
  state.branches['task/5-gone'] = 'deadbeef1234';
  const gone = await refused('a head sha that is in no remote of the clone', { ref: 'task/5-gone', elements: ['DS-BTN'] }, 'local-head', 'could not be fetched');
  check('MCP-PIPE-12 the refusal names the sha and the remote that was asked', text(gone).includes('deadbeef1234') && text(gone).includes('origin'), text(gone));
  process.chdir(repo.root);
  await refused('a head sha missing from a clone that has no remote', { ref: 'task/5-gone', elements: ['DS-BTN'] }, 'local-head', 'no remote');
  const nogit = tmp('uisr-nogit');
  process.chdir(nogit);
  await refused('a working directory that is no git clone', { ref: 'task/1-x', elements: ['DS-BTN'] }, 'local-head', 'no git clone');
  process.chdir(repo.root);
  eq('MCP-PIPE-13 no scratch directory is left after any of those refusals', before, scratchDirs().join());
  eq('MCP-PIPE-13 no repository archive was requested by any call of this file', 0, state.archiveRequests.length);

  // ---- MCP-PIPE-15: unexpected jobs are a warning; GitLab's refusal is returned verbatim ------------------------------------------
  state.jobs = [IMAGE_BUILD, ONDEMAND, { name: 'my-own-lint', id: 901, status: 'pending' }, { name: 'a-deploy', id: 902, status: 'pending' }];
  const warned = await tool.handler({ ref: 'task/1-x', elements: ['DS-BTN'] });
  eq('MCP-PIPE-15 a job of the project\'s own does not fail the call', false, warned.isError);
  const w = JSON.parse(text(warned));
  eq('MCP-PIPE-15 every job other than the image build and the on-demand job is listed as unexpectedJobs', '["a-deploy","my-own-lint"]', JSON.stringify(w.unexpectedJobs));
  check('MCP-PIPE-15 the list is a warning on the result, with the job still returned', /a-deploy, my-own-lint/.test(w.warning) && w.job.id === 900, JSON.stringify(w));
  state.jobs = [IMAGE_BUILD, ONDEMAND];

  state.postMode = 'workflow';
  const filtered = await refused('GitLab filtering the pipeline out by workflow:rules', { ref: 'task/1-x', elements: ['DS-BTN'] }, 'pipeline-create', 'Pipeline filtered out by workflow rules', 1);
  check('MCP-PIPE-15 the refusal is returned verbatim and carries the hint of the first workflow rule', text(filtered).includes('$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB') && text(filtered).includes('ci-workflow-rules.md'), text(filtered));
  state.posts.length = 0;
  state.postMode = 'forbidden';
  const forbidden = await tool.handler({ ref: 'task/1-x', elements: ['DS-BTN'] });
  check('MCP-PIPE-15 any other refusal of GitLab is returned verbatim under the rule pipeline-create, with no workflow hint', forbidden.isError === true && text(forbidden).includes('(pipeline-create)') && text(forbidden).includes('stub: you may not create a pipeline here') && !text(forbidden).includes('workflow:rules'), text(forbidden));
  state.postMode = 'ok';
  state.posts.length = 0;

  // ---- MCP-PIPE-14: running, and waiting again with the pipeline id alone -------------------------------------------------------------
  state.pipelineStatuses = ['running'];
  state.pipelineGets = 0;
  const started = Date.now();
  const running = await tool.handler({ ref: 'task/1-x', elements: ['DS-BTN'], timeoutSeconds: 1 });
  const r = JSON.parse(text(running));
  eq('MCP-PIPE-14 a pipeline still running at the end of the wait is outcome running with its id and web URL', 'running 77 http://127.0.0.1/pipelines/77', `${r.outcome} ${r.pipelineId} ${r.webUrl}`);
  check('MCP-PIPE-14 the wait is bounded by timeoutSeconds', Date.now() - started < 15000, String(Date.now() - started));
  check('MCP-PIPE-14 running says to call again with the pipeline id alone, and carries no job', /pipelineId 77 alone/.test(r.nextStep) && r.job === undefined, text(running));
  eq('MCP-PIPE-14 the run created one pipeline', 1, state.posts.length);

  state.posts.length = 0;
  state.pipelineStatuses = ['failed'];
  state.pipelineGets = 0;
  state.jobs = [IMAGE_BUILD, Object.assign({}, ONDEMAND, { status: 'failed' })];
  const again = await tool.handler({ pipelineId: 77 });
  const a = JSON.parse(text(again));
  eq('MCP-PIPE-14 given pipelineId alone the tool starts nothing', 0, state.posts.length);
  eq('MCP-PIPE-14 an ended pipeline is done with its status, a failed job included, and the job to fetch from', 'done failed 900 failed', `${a.outcome} ${a.status} ${a.job.id} ${a.job.status}`);
  eq('MCP-PIPE-15 a wait with the pipeline id alone reports no unexpectedJobs (it created nothing)', undefined, a.unexpectedJobs);

  state.jobs = [IMAGE_BUILD];
  state.pipelineGets = 0;
  const noJob = JSON.parse(text(await tool.handler({ pipelineId: 77 })));
  check('MCP-PIPE-14 an ended pipeline with no job ui-web-screenshots-ondemand says so and names no job id', noJob.outcome === 'done' && noJob.job === undefined && /no job named ui-web-screenshots-ondemand/.test(noJob.nextStep) && !/jobId/.test(noJob.nextStep), JSON.stringify(noJob));
  state.pipelineStatuses = ['success'];

  process.chdir(START_CWD); // Windows cannot remove a directory that is the working directory
  eq('MCP-PIPE-13 no scratch directory is left behind by any case', before, scratchDirs().join());
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(path.dirname(path.join(secrets, 'x')), { recursive: true, force: true });
  finish('ui_screenshots_run: held by the Designer and the Architect only, refuses a bad ref, list, unknown ID or head without the job before any POST, reads the palette of the pushed sha from the local git object store (never the working tree, never an archive), creates one pipeline with the two variables, waits and returns the job to fetch with its queue and run time, lists unexpected jobs, returns GitLab\'s refusal verbatim and waits again on a pipeline id alone');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
