// tests/lib/ui-web-board-before-cases.cjs — the cases of tests/ui-web-board-before.test.sh (facts UI-BRD-93, UI-BRD-95, UI-BRD-98, UI-WEB-128, UI-WEB-129): the search of the
// before Storybook of the changes page, stack/ui-web/tooling/ui-web-board-before.cjs, RUN against a local http server that plays the GitLab API
// (the pipeline list, the job list of a pipeline, the one-file read and the archive of a job), and the mode `board-changes` of the job script
// stack/ui-web/tooling/ui-web-screenshots-job.sh, RUN in a clone of a local repository with stand-ins for the finder and for the board. Node core only,
// plus `git` and `sh` on PATH; no network but the loopback.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const w = require('./ui-board-changes-world.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const FINDER = path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-board-before.cjs');
const JOB_SCRIPT = path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh');

// ---- a zip writer for the fixtures: stored (method 0) or deflated (method 8) entries, as GitLab writes an artifact archive
function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(entries, method) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const data = Buffer.from(content);
    const stored = method === 0 ? data : zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(stored.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(20, 6); head.writeUInt16LE(method, 10);
    head.writeUInt32LE(crc32(data), 16); head.writeUInt32LE(stored.length, 20); head.writeUInt32LE(data.length, 24); head.writeUInt16LE(nameBuf.length, 28); head.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, stored);
    central.push(head, nameBuf);
    offset += 30 + nameBuf.length + stored.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

// ---- the API: `pipelines` is an array of {id, sha, jobs: [{id, name, artifacts, expires}], build: {zip}|null, status: {archive: 500}}; the server answers from it
async function api(pipelines, options) {
  const o = options || {};
  const log = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    log.push({ path: url.pathname.replace('/api/v4/projects/7', ''), query: url.search, token: req.headers['job-token'] });
    const send = (status, body, type) => { res.writeHead(status, { 'Content-Type': type || 'application/json' }); res.end(body); };
    const jobsOf = (id) => (pipelines.find((p) => p.id === id) || { jobs: [] }).jobs;
    const allJobs = pipelines.flatMap((p) => p.jobs.map((j) => Object.assign({ pipeline: p }, j)));
    let m;
    if (url.pathname === '/files/redirected.zip') {
      const j = allJobs.find((x) => x.build);
      send(200, j.build.zip, 'application/zip');
    } else if (o.listStatus && url.pathname.endsWith('/pipelines')) {
      send(o.listStatus, '{}');
    } else if (url.pathname === '/api/v4/projects/7/pipelines') {
      const per = Number(url.searchParams.get('per_page'));
      send(200, JSON.stringify(pipelines.slice(0, per).map((p) => ({ id: p.id, sha: p.sha, ref: 'main' }))));
    } else if ((m = /\/pipelines\/(\d+)\/jobs$/.exec(url.pathname))) {
      const per = Number(url.searchParams.get('per_page') || 20);
      const page = Number(url.searchParams.get('page') || 1);
      const all = jobsOf(Number(m[1])).map((j) => ({ id: j.id, name: j.name, artifacts: j.artifacts || [], artifacts_expire_at: j.expires || null }));
      // `filler` jobs (named other-N) come first, so the job of the screenshot comes late in the list and may fall on a later page.
      const filler = Array.from({ length: (pipelines.find((p) => p.id === Number(m[1])) || {}).filler || 0 }, (_, i) => ({ id: 9000000 + i, name: `other-${i}`, artifacts: [], artifacts_expire_at: null }));
      send(200, JSON.stringify([...filler, ...all].slice((page - 1) * per, page * per)));
    } else if ((m = /\/jobs\/(\d+)\/artifacts\/storybook-static\/index\.json$/.exec(url.pathname))) {
      const j = allJobs.find((x) => x.id === Number(m[1]));
      if (j && j.build) send(200, '{"v":5,"entries":{}}'); else send(404, '{"message":"404 Not Found"}');
    } else if ((m = /\/jobs\/(\d+)\/artifacts$/.exec(url.pathname))) {
      const j = allJobs.find((x) => x.id === Number(m[1]));
      if (j && j.build && j.build.status) send(j.build.status, 'no');
      else if (o.redirect) { res.writeHead(302, { Location: `http://127.0.0.1:${server.address().port}/files/redirected.zip` }); res.end(); } else send(200, j.build.zip, 'application/zip');
    } else {
      send(404, '{}');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/api/v4`, log, close: () => new Promise((resolve) => server.close(resolve)) };
}
const ARCHIVE = { 'storybook-static/index.json': '{"v":5,"entries":{}}', 'storybook-static/assets/app.js': 'console.log(1);\n', 'ui-web-screenshots/elements.txt': 'x\n' };
const withBuild = (id, sha, method) => ({ id, sha, jobs: [{ id: id * 10, name: 'ui-web-screenshots', artifacts: [{ file_type: 'archive' }], build: { zip: zip(ARCHIVE, method === undefined ? 8 : method) } }] });
const withoutBuild = (id, sha) => ({ id, sha, jobs: [{ id: id * 10, name: 'ui-web-screenshots', artifacts: [{ file_type: 'archive' }], build: null }] });

function find(server, out, env) {
  return new Promise((resolve) => {
    // Hermetic against the CI environment: the finder prefers AGENT_CORE_CI_SERVER_URL to CI_API_V4_URL and a runner exports it, so it is cleared here
    // unless a case passes it on purpose.
    const e = Object.assign({}, process.env, { AGENT_CORE_CI_SERVER_URL: undefined, CI_API_V4_URL: server.url, CI_JOB_TOKEN: 'tok', CI_PROJECT_ID: '7', CI_DEFAULT_BRANCH: 'main' }, env || {});
    for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    cp.execFile(process.execPath, [FINDER, ...(out === null ? [] : ['--out', out])], { env: e, encoding: 'utf8' }, (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr }));
  });
}
const treeOf = (dir) => JSON.stringify(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => path.relative(dir, path.join(d.parentPath || d.path, d.name)).split(path.sep).join('/')).sort());

async function main() {
  // ---- UI-BRD-98: the newest default-branch pipeline whose job holds a Storybook build
  {
    const out = path.join(tmp('before-found'), 'before');
    const server = await api([withBuild(40, 'a'.repeat(40)), withBuild(30, 'b'.repeat(40))]);
    const r = await find(server, out);
    eq('UI-BRD-98 the newest default-branch pipeline that holds a Storybook build gives the line `commit <its sha>`, exit 0', JSON.stringify([0, `commit ${'a'.repeat(40)}\n`]), JSON.stringify([r.status, r.stdout]));
    eq('UI-BRD-98 the storybook-static of the archive is written to the directory, and nothing else of the archive', JSON.stringify(['assets/app.js', 'index.json']), treeOf(out));
    eq('UI-BRD-98 the bytes of the files are those of the archive', JSON.stringify(['{"v":5,"entries":{}}', 'console.log(1);\n']), JSON.stringify([fs.readFileSync(path.join(out, 'index.json'), 'utf8'), fs.readFileSync(path.join(out, 'assets', 'app.js'), 'utf8')]));
    eq('UI-BRD-98 the search reads the default branch, newest first, 20 at most, and goes no further than the first build it finds', JSON.stringify(['/pipelines', '/pipelines/40/jobs', '/jobs/400/artifacts/storybook-static/index.json', '/jobs/400/artifacts']), JSON.stringify(server.log.map((l) => l.path)));
    check('UI-BRD-98 the list is asked for the ref of the default branch with the newest first and 20 rows', /ref=main/.test(server.log[0].query) && /order_by=id/.test(server.log[0].query) && /sort=desc/.test(server.log[0].query) && /per_page=20/.test(server.log[0].query), server.log[0].query);
    check('UI-BRD-98 every request carries the job token', server.log.every((l) => l.token === 'tok'));
    await server.close();
  }
  {
    const out = path.join(tmp('before-stored'), 'before');
    const server = await api([withBuild(40, 'c'.repeat(40), 0)]);
    const r = await find(server, out);
    eq('UI-BRD-98 an archive with stored (not deflated) entries is unpacked as well', JSON.stringify([`commit ${'c'.repeat(40)}\n`, ['assets/app.js', 'index.json']]), JSON.stringify([r.stdout, JSON.parse(treeOf(out))]));
    await server.close();
  }
  // ---- UI-BRD-98: pipelines that hold none are skipped: no such job, an expired artifact, the marker (no build), no archive
  {
    const out = path.join(tmp('before-skip'), 'before');
    const expired = { id: 33, sha: '3'.repeat(40), jobs: [{ id: 330, name: 'ui-web-screenshots', artifacts: [{ file_type: 'archive' }], expires: '2020-01-01T00:00:00.000Z', build: { zip: zip(ARCHIVE, 8) } }] };
    const noArchive = { id: 32, sha: '2'.repeat(40), jobs: [{ id: 320, name: 'ui-web-screenshots', artifacts: [], build: { zip: zip(ARCHIVE, 8) } }] };
    const otherJob = { id: 31, sha: '1'.repeat(40), jobs: [{ id: 310, name: 'something-else', artifacts: [{ file_type: 'archive' }], build: { zip: zip(ARCHIVE, 8) } }] };
    const server = await api([withoutBuild(36, '6'.repeat(40)), expired, noArchive, otherJob, withBuild(20, 'd'.repeat(40))]);
    const r = await find(server, out);
    eq('UI-BRD-98 a pipeline with the marker or no build, an expired artifact, no archive or no such job is skipped, and the walk goes on to the next', `commit ${'d'.repeat(40)}\n`, r.stdout);
    eq('UI-BRD-98 the archive is downloaded only of the pipeline that is used: the others are told apart by the one file or by their job list', JSON.stringify(['/jobs/200/artifacts']), JSON.stringify(server.log.map((l) => l.path).filter((p) => /\/artifacts$/.test(p))));
    await server.close();
  }
  // ---- UI-BRD-98: a pipeline with more jobs than one page: the job on the second page is found, and an older build is not taken in its place
  {
    const out = path.join(tmp('before-page2'), 'before');
    const big = withBuild(40, 'a'.repeat(40));
    big.filler = 130;
    const server = await api([big, withBuild(30, 'b'.repeat(40))]);
    const r = await find(server, out);
    eq('UI-BRD-98 the job of the screenshot on the second page of the jobs of a pipeline is found: its build is taken, not an older one', `commit ${'a'.repeat(40)}\n`, r.stdout);
    eq('UI-BRD-98 the pages of the jobs are read one after the other until the job is found', JSON.stringify(['page=1', 'page=2']), JSON.stringify(server.log.filter((l) => /\/pipelines\/40\/jobs$/.test(l.path)).map((l) => /[?&](page=\d+)/.exec(l.query)[1])));
    await server.close();
  }
  // ---- UI-BRD-98: AGENT_CORE_CI_SERVER_URL, a bare origin, wins over CI_API_V4_URL as for the other scripts of the layer that read the API
  {
    const out = path.join(tmp('before-origin'), 'before');
    const server = await api([withBuild(40, 'a'.repeat(40))]);
    const r = await find(server, out, { AGENT_CORE_CI_SERVER_URL: server.url.replace(/\/api\/v4$/, ''), CI_API_V4_URL: 'http://127.0.0.1:9/api/v4' });
    eq('UI-BRD-98 AGENT_CORE_CI_SERVER_URL is preferred to CI_API_V4_URL: the search reads the server it names', `commit ${'a'.repeat(40)}\n`, r.stdout);
    await server.close();
  }
  // ---- UI-BRD-98: no build in the 20, with the reason
  {
    const many = [];
    for (let i = 0; i < 25; i++) many.push(withoutBuild(100 - i, String(i).repeat(40).slice(0, 40)));
    many.push(withBuild(1, 'e'.repeat(40)));
    const server = await api(many);
    const r = await find(server, path.join(tmp('before-none'), 'before'));
    eq('UI-BRD-98 UI-BRD-93 with no build among the pipelines it reads, the answer is the line `missing <reason>` and exit 0', 0, r.status);
    check('UI-BRD-98 and the reason names the 20 pipelines', /^missing none of the newest 20 default-branch pipelines holds a Storybook build of ui-web-screenshots/.test(r.stdout) && r.stdout.trim().split('\n').length === 1, r.stdout);
    eq('UI-BRD-98 the search stops after 20 pipelines: the job list of the 21st is never asked for', 20, server.log.filter((l) => /\/pipelines\/\d+\/jobs$/.test(l.path)).length);
    await server.close();
  }
  // ---- UI-BRD-93, UI-BRD-98: nothing the search meets fails the job
  {
    const server = await api([withBuild(40, 'a'.repeat(40))], { listStatus: 403 });
    const r = await find(server, path.join(tmp('before-403'), 'before'));
    eq('UI-BRD-98 a refused read of the pipeline list is the line `missing` with the HTTP status, exit 0', JSON.stringify([0, 'missing the default-branch pipelines could not be read (HTTP 403)\n']), JSON.stringify([r.status, r.stdout]));
    await server.close();
  }
  {
    const server = await api([]);
    const r = await find(server, path.join(tmp('before-empty'), 'before'));
    eq('UI-BRD-98 a default branch with no pipeline is the line `missing the default branch has no pipeline`', JSON.stringify([0, 'missing the default branch has no pipeline\n']), JSON.stringify([r.status, r.stdout]));
    await server.close();
  }
  {
    const out = path.join(tmp('before-dl'), 'before');
    const bad = withBuild(40, 'a'.repeat(40));
    bad.jobs[0].build.status = 500;
    const server = await api([bad, withBuild(30, 'b'.repeat(40))]);
    const r = await find(server, out);
    eq('UI-BRD-98 a failed download is the line `missing` with its reason and exit 0, and the walk does not go on to an older build', JSON.stringify([0, 'missing the Storybook of pipeline 40 could not be downloaded (HTTP 500)\n', false]), JSON.stringify([r.status, r.stdout, fs.existsSync(out)]));
    await server.close();
  }
  {
    const out = path.join(tmp('before-corrupt'), 'before');
    const bad = withBuild(40, 'a'.repeat(40));
    bad.jobs[0].build.zip = Buffer.from('this is no archive');
    const server = await api([bad]);
    const r = await find(server, out);
    check('UI-BRD-98 an archive that cannot be unpacked is the line `missing` with its reason, exit 0, and no directory is left', r.status === 0 && /^missing the Storybook of pipeline 40 could not be unpacked \(/.test(r.stdout) && !fs.existsSync(out), r.stdout);
    await server.close();
  }
  {
    const scratch = tmp('before-escape');
    const out = path.join(scratch, 'before');
    const evil = withBuild(40, 'a'.repeat(40));
    evil.jobs[0].build.zip = zip({ 'storybook-static/index.json': '{}', 'storybook-static/../../evil.txt': 'x' }, 8);
    const server = await api([evil]);
    const r = await find(server, out);
    check('UI-BRD-98 an archive entry that would leave the directory is refused, and nothing is written outside it', r.status === 0 && /^missing .*lies outside the directory/.test(r.stdout) && !fs.existsSync(path.join(scratch, 'evil.txt')) && !fs.existsSync(path.join(path.dirname(scratch), 'evil.txt')), r.stdout);
    await server.close();
  }
  {
    const out = path.join(tmp('before-redirect'), 'before');
    const server = await api([withBuild(40, 'a'.repeat(40))], { redirect: true });
    const r = await find(server, out);
    eq('UI-BRD-98 an archive served from a redirect is downloaded, and the token is not sent along it', JSON.stringify([`commit ${'a'.repeat(40)}\n`, [undefined]]), JSON.stringify([r.stdout, server.log.filter((l) => l.path === '/files/redirected.zip').map((l) => l.token)]));
    await server.close();
  }
  {
    const server = await api([withBuild(40, 'a'.repeat(40))]);
    const r = await find(server, path.join(tmp('before-notoken'), 'before'), { CI_JOB_TOKEN: undefined });
    eq('UI-BRD-98 with no job token the answer is the line `missing` naming it, and no request is made', JSON.stringify([0, 'missing CI_JOB_TOKEN is not set, so the default-branch pipelines cannot be read\n', 0]), JSON.stringify([r.status, r.stdout, server.log.length]));
    const r2 = await find(server, path.join(tmp('before-noapi'), 'before'), { CI_API_V4_URL: undefined });
    eq('UI-BRD-98 with no API base the answer is the line `missing` naming it', JSON.stringify([0, 'missing neither AGENT_CORE_CI_SERVER_URL nor CI_API_V4_URL is set, so there is no API to ask\n']), JSON.stringify([r2.status, r2.stdout]));
    await server.close();
  }
  {
    const down = await api([]);
    await down.close();
    const r = await find(down, path.join(tmp('before-down'), 'before'));
    check('UI-BRD-98 a server that does not answer is the line `missing`, exit 0', r.status === 0 && /^missing the default-branch pipelines could not be read \(/.test(r.stdout), r.stdout);
  }
  {
    const r = await find({ url: 'http://127.0.0.1:1/api/v4' }, null);
    check('UI-BRD-98 a call with no --out is a usage error: exit 2, one message on standard error, nothing on standard output', r.status === 2 && r.stdout === '' && /^ui-web-board-before: option --out <dir> is required\n$/.test(r.stderr), r.stderr);
  }

  // ---- the mode board-changes of the job script, run in a clone of a local repository with stand-ins for the finder and for the board
  const upstream = tmp('board-changes-upstream');
  w.gitIn(upstream, 'init', '-q', '-b', 'main');
  put(upstream, 'a.txt', 'a\n');
  w.commit(upstream, 'one');
  put(upstream, 'a.txt', 'b\n');
  w.commit(upstream, 'two');
  const parent = tmp('board-changes-clone');
  const clone = path.join(parent, 'work');
  w.gitIn(parent, 'clone', '-q', '--depth', '1', pathToFileURL(upstream).href, 'work');
  w.gitIn(clone, 'checkout', '-q', '-b', 'topic');
  check('the clone of the job-script cases is shallow, as the clone of a pipeline is', fs.existsSync(path.join(clone, '.git', 'shallow')));
  fs.mkdirSync(path.join(clone, '.claude', 'stack', 'ui-web', 'tooling'), { recursive: true });
  fs.copyFileSync(JOB_SCRIPT, path.join(clone, '.claude', 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh'));
  // The job body sources the application-root helper of stack/ui (UI-ROOT-30).
  fs.mkdirSync(path.join(clone, '.claude', 'stack', 'ui', 'tooling'), { recursive: true });
  fs.copyFileSync(path.join(path.dirname(JOB_SCRIPT), '..', '..', 'ui', 'tooling', 'ui-app-root.sh'), path.join(clone, '.claude', 'stack', 'ui', 'tooling', 'ui-app-root.sh'));
  fs.copyFileSync(path.join(path.dirname(JOB_SCRIPT), '..', '..', 'ui', 'tooling', 'ui-run-ended.sh'), path.join(clone, '.claude', 'stack', 'ui', 'tooling', 'ui-run-ended.sh'));
  put(clone, '.claude/stack/ui-web/tooling/ui-web-board-before.cjs', "process.stdout.write(process.env.FIND_ANSWER + '\\n'); require('fs').writeFileSync(process.env.FINDER_LOG, JSON.stringify(process.argv.slice(2)));\n");
  put(clone, '.claude/stack/ui/tooling/ui-board.cjs', "require('fs').writeFileSync(process.env.BOARD_LOG, JSON.stringify(process.argv.slice(2)));\n");
  const logs = path.join(parent, 'logs');
  fs.mkdirSync(logs);
  const play = (answer, env) => {
    const e = Object.assign({}, process.env, { UI_WEB_JOB_LABEL: 'ui-web-board', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main', CI_PIPELINE_CREATED_AT: '2026-12-02T09:30:00Z', FIND_ANSWER: answer, FINDER_LOG: path.join(logs, 'finder.json'), BOARD_LOG: path.join(logs, 'board.json') }, env || {});
    for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    fs.rmSync(path.join(logs, 'board.json'), { force: true });
    const r = cp.spawnSync('sh', ['.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh', 'board-changes'], { cwd: clone, env: e, encoding: 'utf8' });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, args: fs.existsSync(path.join(logs, 'board.json')) ? JSON.parse(fs.readFileSync(path.join(logs, 'board.json'), 'utf8')) : null };
  };
  const found = play(`commit ${'f'.repeat(40)}`);
  eq('UI-BRD-95 the mode board-changes deepens the shallow clone, fetches the target branch and runs the board build from the Storybook of the job with --changes on origin/<target>', 0, found.status);
  const at = found.args.indexOf('--before-storybook');
  eq('UI-BRD-95 UI-BRD-98 it passes the before Storybook the search wrote and the commit of its pipeline', JSON.stringify(['build', '--storybook', 'storybook-static', '--build-time', '2026-12-02T09:30:00Z', '--changes', 'origin/main', '--before-storybook', found.args[at + 1], '--before-commit', 'f'.repeat(40)]), JSON.stringify(found.args));
  check('UI-BRD-98 the before directory is the one the search was told to write, a directory of its own', /storybook-before$/.test(found.args[at + 1]) && JSON.parse(fs.readFileSync(path.join(logs, 'finder.json'), 'utf8')).join(' ') === `--out ${found.args[at + 1]}`);
  check('UI-BRD-95 the target branch is fetched as a ref the build can diff against, after the shallow clone is completed', w.gitIn(clone, 'rev-parse', 'origin/main') === w.gitIn(upstream, 'rev-parse', 'main') && !fs.existsSync(path.join(clone, '.git', 'shallow')));
  const missing = play('missing the artifact has expired (x y)');
  eq('UI-BRD-93 UI-BRD-98 a before that is missing is passed as --before-missing with the reason as one argument, and no before directory', JSON.stringify(['build', '--storybook', 'storybook-static', '--build-time', '2026-12-02T09:30:00Z', '--changes', 'origin/main', '--before-missing', 'the artifact has expired (x y)']), JSON.stringify(missing.args));
  const silent = play('');
  eq('UI-BRD-93 a search that gave no answer still gives the page a reason, and the job does not fail', JSON.stringify([0, ['--before-missing', 'the search for the default-branch Storybook gave no answer']]), JSON.stringify([silent.status, silent.args.slice(-2)]));
  const odd = play('something else');
  eq('UI-BRD-93 an answer in no known form is a missing before as well', JSON.stringify([0, ['--before-missing', 'the search for the default-branch Storybook gave no answer']]), JSON.stringify([odd.status, odd.args.slice(-2)]));
  const noTarget = play('commit x', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  check('UI-BRD-95 without a target branch the mode is exit 2 naming it, and builds nothing', noTarget.status === 2 && /CI_MERGE_REQUEST_TARGET_BRANCH_NAME is not set/.test(noTarget.stderr) && noTarget.args === null, noTarget.stderr);
  const noBranch = play('commit x', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'no-such-branch' });
  check('UI-BRD-95 a target branch that cannot be fetched fails the job, as in the screenshot job: the selection would otherwise run on too little', noBranch.status !== 0 && noBranch.args === null);

  finish('the search for the before Storybook takes the newest default-branch screenshot build within 20 pipelines, skips pipelines with the marker or an expired artifact, answers a missing before as one line for every failure it can meet, and the mode board-changes of the job script passes the board its target ref and its before side');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
