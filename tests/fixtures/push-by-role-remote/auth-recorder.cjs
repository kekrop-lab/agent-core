#!/usr/bin/env node
'use strict';
/*
 * auth-recorder.cjs — test-only infrastructure for tests/push-by-role-remote.test.sh, NOT a tool this
 * repository ships. A fake HTTP git server that answers 401 Basic to everything and appends one line
 * `user=<user> pass=<password>` to its log file for every request that carries an Authorization header.
 * It never grants access: the test only needs to know WHICH credential git put on the wire.
 *
 * Usage: node auth-recorder.cjs <log-file>
 * Prints one line, "LISTENING <port>", once bound (127.0.0.1 only), then serves until killed.
 */

const http = require('http');
const fs = require('fs');

const logFile = process.argv[2];
if (!logFile) {
  console.error('usage: auth-recorder.cjs <log-file>');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const auth = req.headers['authorization'];
  if (typeof auth === 'string' && auth.startsWith('Basic ')) {
    const decoded = Buffer.from(auth.slice(6), 'base64').toString('utf8');
    const colon = decoded.indexOf(':');
    const user = colon === -1 ? decoded : decoded.slice(0, colon);
    const pass = colon === -1 ? '' : decoded.slice(colon + 1);
    fs.appendFileSync(logFile, 'user=' + user + ' pass=' + pass + '\n');
  }
  res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' });
  res.end('unauthorized');
});

server.listen(0, '127.0.0.1', () => {
  process.stdout.write('LISTENING ' + server.address().port + '\n');
});
