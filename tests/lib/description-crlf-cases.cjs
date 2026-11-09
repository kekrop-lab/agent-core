'use strict';
// Cases for tests/mcp-gitlab-description-crlf.test.sh (Task #871): a CRLF Task description reads like its LF twin
// and the Facts swap keeps every other line byte-identical. Argument: the repository root. Exit 1 lists failures.
// Facts: MCP-POL-8, MCP-POL-10 (named in the .sh wrapper, which is the file the docs layer scans).
const assert = require('assert');
const { reached } = require('./case-guard.cjs');

const root = process.argv[2];
const policy = require(root + '/tooling/mcp-gitlab/policy.cjs');
const ff = require(root + '/tooling/mcp-gitlab/tools/lib/facts-field.cjs');

const fails = [];
function check(label, fn) {
  try {
    fn();
  } catch (e) {
    fails.push('FAIL [' + label + ']: ' + String(e.message).split('\n').slice(0, 6).join(' | '));
  }
}

const lf = [
  '**RU:** Kratko',
  '',
  '---',
  '',
  'Line one',
  'Line two',
  '',
  '```kekrop-depends-on/1',
  '[{"link":5,"kind":"issue"}]',
  '```',
  '',
  '```kekrop-facts/1',
  '["MCP-POL-8","MCP-POL-10"]',
  '```',
].join('\n');
const crlf = lf.replace(/\n/g, '\r\n');

check('MCP-POL-8: parseDescription of CRLF equals LF', () => {
  const a = policy.parseDescription(lf);
  assert.strictEqual(a.ok, true, 'LF parse must be ok');
  const b = policy.parseDescription(crlf);
  assert.strictEqual(b.ok, true, 'CRLF parse must be ok: ' + JSON.stringify(b).slice(0, 200));
  assert.deepStrictEqual(b, a);
});
check('MCP-POL-8: tolerant parse of CRLF equals LF', () => {
  const a = policy.parseDescriptionLegacyTolerant(lf);
  const b = policy.parseDescriptionLegacyTolerant(crlf);
  assert.strictEqual(a.dependsOn.format, 'new');
  assert.deepStrictEqual(b, a);
});
check('MCP-POL-8: parseDependsOn reads a CRLF block', () => {
  const a = policy.parseDependsOn(lf);
  const b = policy.parseDependsOn(crlf);
  assert.strictEqual(b.ok, true);
  assert.deepStrictEqual(b.value, a.value);
});
check('MCP-POL-10: parseFacts reads a CRLF block like LF', () => {
  const b = ff.parseFacts(crlf);
  assert.strictEqual(b.ok, true);
  assert.deepStrictEqual(b.value, ['MCP-POL-8', 'MCP-POL-10']);
});
check('MCP-POL-10: a CRLF Facts block with no depends-on block is the terminal fence', () => {
  const t = 'Body\r\n\r\n```kekrop-facts/1\r\n["A-1"]\r\n```\r\n';
  assert.deepStrictEqual(ff.parseFacts(t).value, ['A-1']);
});
check('MCP-POL-10: a CRLF Facts block not directly after the depends-on block is not the field', () => {
  const t = lf.replace('```\n\n```kekrop-facts/1', '```\n\nstray paragraph\n\n```kekrop-facts/1');
  assert.notStrictEqual(t, lf, 'fixture must differ');
  assert.strictEqual(ff.parseFacts(t).value, null, 'LF twin');
  assert.strictEqual(ff.parseFacts(t.replace(/\n/g, '\r\n')).value, null);
});
check('MCP-POL-10: a quoted CRLF example mid-body is not the field', () => {
  const t = 'Body\r\n```kekrop-facts/1\r\n["A-1"]\r\n```\r\nmore text\r\n';
  assert.strictEqual(ff.parseFacts(t).value, null);
  assert.strictEqual(ff.stripFacts(t), t);
});
check('MCP-POL-10: stripFacts of CRLF keeps every other line byte-identical', () => {
  const stripped = ff.stripFacts(crlf);
  const expected = crlf.slice(0, crlf.indexOf('```kekrop-facts/1')).replace(/(\r?\n)+$/, '');
  assert.strictEqual(stripped, expected);
  assert.ok(stripped.endsWith('```'), 'ends at the depends-on fence');
});
check('MCP-POL-10: withFacts on CRLF swaps the block, other lines byte-identical, endings stay CRLF', () => {
  const r = ff.withFacts(crlf, ['MCP-POL-8']);
  assert.strictEqual(r.ok, true);
  const head = crlf.slice(0, crlf.indexOf('```kekrop-facts/1'));
  assert.strictEqual(r.text, head.replace(/(\r?\n)+$/, '') + '\r\n\r\n```kekrop-facts/1\r\n["MCP-POL-8"]\r\n```');
  assert.ok(!/(^|[^\r])\n/.test(r.text), 'no bare LF introduced');
  assert.deepStrictEqual(ff.parseFacts(r.text).value, ['MCP-POL-8']);
});
check('MCP-POL-10: withFacts on LF text keeps LF', () => {
  const r = ff.withFacts(lf, []);
  assert.ok(r.text.endsWith('\n\n```kekrop-facts/1\n[]\n```'));
  assert.ok(!r.text.includes('\r'));
});

if (fails.length > 0) {
  console.log(fails.join('\n'));
  process.exit(1);
}
reached();
