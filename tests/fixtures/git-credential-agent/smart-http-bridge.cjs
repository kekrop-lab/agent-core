#!/usr/bin/env node
'use strict';
/*
 * smart-http-bridge.cjs — test-only infrastructure for
 * tests/git-credential-agent.test.sh, NOT a tool this repository ships to a
 * consumer. It is a minimal Basic-Auth-gated implementation of git's smart
 * HTTP protocol for `receive-pack` (the `git push` side only — this test
 * never clones or fetches), so the test can drive a genuine `git push` over
 * HTTP — the transport git actually asks a credential helper for — without
 * any real network call or GitLab instance: this server binds to
 * 127.0.0.1 only, and every request it ever handles originates from the
 * same test run, on the same host.
 *
 * DELIBERATELY NOT a CGI bridge in front of the real `git http-backend`
 * binary (an earlier version of this fixture was): that binary ships in a
 * separate package on some distributions and is simply ABSENT from the
 * `alpine:3.20` image every CI verify job in this repository already uses
 * (confirmed empirically — the `git` apk package on that image does not
 * provide it). `git receive-pack --stateless-rpc`, by contrast, is the core
 * plumbing command every git install ships (it is how the SSH transport
 * itself pushes), so this fixture speaks the smart-HTTP wire format
 * directly against that command instead of shelling out to a CGI wrapper
 * that may not exist:
 *
 *   - GET  <path>/info/refs?service=git-receive-pack
 *       -> pkt-line("# service=git-receive-pack\n") + flush-pkt + the raw
 *          output of `git receive-pack --stateless-rpc --advertise-refs
 *          <repo>`, Content-Type: application/x-git-receive-pack-advertisement
 *          (git's own client falls back to the unimplemented "dumb" HTTP
 *          protocol unless this Content-Type matches exactly).
 *   - POST <path>/git-receive-pack
 *       -> the request body piped verbatim into `git receive-pack
 *          --stateless-rpc <repo>`'s stdin; that command's raw stdout
 *          becomes the response body verbatim, Content-Type:
 *          application/x-git-receive-pack-result. No extra framing on
 *          this leg — unlike info/refs, the result endpoint's body IS the
 *          command's output.
 *
 * The path prefix in the URL is not parsed or validated — this fixture
 * serves exactly one fixed repository (given as argv[1]) regardless of
 * what path a request names, which is all a single-repo throwaway test
 * needs.
 *
 * Usage: node smart-http-bridge.cjs <bare-repo-dir> <expected-token>
 * Prints exactly one line, "LISTENING <port>", to its own stdout once
 * bound (the test script polls for that line to learn the OS-assigned
 * port), then serves until killed. The expected credential is Basic auth
 * with username "token" (the fixed placeholder tooling/git-credential-agent.sh
 * answers with — see that script's own header) and the given token as the
 * password; anything else gets 401.
 */

const http = require('http');
const { spawn } = require('child_process');

const repoDir = process.argv[2];
const expectedToken = process.argv[3];
if (!repoDir || !expectedToken) {
  console.error('usage: smart-http-bridge.cjs <bare-repo-dir> <expected-token>');
  process.exit(1);
}

function expectedAuthHeader() {
  return 'Basic ' + Buffer.from('token:' + expectedToken, 'utf8').toString('base64');
}

function pktLine(str) {
  const body = Buffer.from(str, 'utf8');
  const len = (body.length + 4).toString(16).padStart(4, '0');
  return Buffer.concat([Buffer.from(len, 'ascii'), body]);
}

const FLUSH_PKT = Buffer.from('0000', 'ascii');

const server = http.createServer((req, res) => {
  if (req.headers['authorization'] !== expectedAuthHeader()) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' });
    res.end('unauthorized');
    return;
  }

  const url = new URL(req.url, 'http://127.0.0.1');

  if (req.method === 'GET' && url.pathname.endsWith('/info/refs') && url.searchParams.get('service') === 'git-receive-pack') {
    const child = spawn('git', ['receive-pack', '--stateless-rpc', '--advertise-refs', repoDir], { stdio: ['ignore', 'pipe', 'inherit'] });
    const chunks = [pktLine('# service=git-receive-pack\n'), FLUSH_PKT];
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', (err) => {
      console.error('git receive-pack (advertise-refs) spawn error: ' + err.message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    child.on('close', (code) => {
      if (res.headersSent) return;
      if (code !== 0) {
        res.writeHead(500);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/x-git-receive-pack-advertisement' });
      res.end(Buffer.concat(chunks));
    });
    return;
  }

  if (req.method === 'POST' && url.pathname.endsWith('/git-receive-pack')) {
    const child = spawn('git', ['receive-pack', '--stateless-rpc', repoDir], { stdio: ['pipe', 'pipe', 'inherit'] });
    req.pipe(child.stdin);
    res.writeHead(200, { 'Content-Type': 'application/x-git-receive-pack-result' });
    child.stdout.pipe(res);
    child.on('error', (err) => {
      console.error('git receive-pack (stateless-rpc) spawn error: ' + err.message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    return;
  }

  res.writeHead(404);
  res.end();
});

server.listen(0, '127.0.0.1', () => {
  console.log('LISTENING ' + server.address().port);
});
