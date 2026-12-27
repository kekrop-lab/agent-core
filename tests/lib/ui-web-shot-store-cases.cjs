// The cases of tests/ui-web-shot-store.test.sh: the store of the screenshot job (stack/ui-web/tooling/ui-web-shot-store.cjs). The
// archives are written by the zip writer below, as GitLab writes an artifact archive, and the API is a local server that plays the
// pipeline, job and artifact calls.

'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { reached } = require('./case-guard.cjs');

const store = require('../../stack/ui-web/tooling/ui-web-shot-store.cjs');
const { encodeRgba } = require('../../stack/ui/tooling/ui-png.cjs');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-shot-store-'));
process.on('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));

const failures = [];
let count = 0;
async function check(name, fn) {
  count++;
  try { await fn(); } catch (e) { failures.push(`FAIL [${name}] ${e.stack.split('\n').slice(0, 6).join('\n')}`); }
}

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const KEY = 'a'.repeat(64);
const PICTURE = encodeRgba(2, 2, Buffer.alloc(16, 7));
const OTHER = encodeRgba(2, 2, Buffer.alloc(16, 9));

function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) {
    let c = (crc ^ byte) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
// `entries`: name -> Buffer, or {data, mode, size} to lie about the size or to mark a symbolic link.
function zip(entries, method = 8) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const o = Buffer.isBuffer(value) || typeof value === 'string' ? { data: value } : value;
    const data = Buffer.from(o.data);
    const packed = method === 0 ? data : zlib.deflateRawSync(data);
    const size = o.size === undefined ? data.length : o.size;
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(method, 8); local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(size, 22); local.writeUInt16LE(nameBuf.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(method, 10); head.writeUInt32LE(crc32(data), 16);
    head.writeUInt32LE(packed.length, 20); head.writeUInt32LE(size, 24); head.writeUInt16LE(nameBuf.length, 28);
    head.writeUInt32LE(((o.mode || 0o100644) << 16) >>> 0, 38); head.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    central.push(head, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

let archives = 0;
const save = (bytes) => { const f = path.join(scratch, `a${++archives}.zip`); fs.writeFileSync(f, bytes); return f; };
const manifest = (entries, extra = {}) => JSON.stringify({ format: store.FORMAT, stories: null, entries, ...extra });
const picture = (p, bytes = PICTURE) => ({ path: p, sha256: sha(bytes), bytes: bytes.length });
const sample = (id, p) => ({ id, key: KEY, kind: 'sample', data: null, picture: p });
const archive = (entries, files = {}, extra = {}) => save(zip({ 'ui-web-screenshots/store/store.json': manifest(entries, extra), ...Object.fromEntries(Object.entries(files).map(([k, v]) => [`ui-web-screenshots/${k}`, v])) }));

// The files of an output directory as the artifact of the job holds them.
function artifactOf(out) {
  const files = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(out, dir), { withFileTypes: true })) {
      const rel = dir === '' ? e.name : `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel); else files[`ui-web-screenshots/${rel}`] = fs.readFileSync(path.join(out, rel));
    }
  };
  walk('');
  return zip(files);
}

const PARAMS = { ds: 'DS-A', screen: null, state: 'default', geometry: { boxes: [1] } };

async function format() {
  await check('UI-WEB-651 the variable: unset or empty reads, off does not, anything else is a usage error', async () => {
    assert.strictEqual(store.modeOf({}), 'read');
    assert.strictEqual(store.modeOf({ UI_WEB_SCREENSHOTS_STORE: '' }), 'read');
    assert.strictEqual(store.modeOf({ UI_WEB_SCREENSHOTS_STORE: 'off' }), 'off');
    for (const value of ['on', 'OFF', '0']) assert.throws(() => store.modeOf({ UI_WEB_SCREENSHOTS_STORE: value }), (e) => e instanceof store.StoreUsageError && e.message.includes('UI_WEB_SCREENSHOTS_STORE'));
  });

  await check('UI-WEB-642 UI-WEB-647 UI-WEB-648 what is written is what is read, and a picture of the artifact is not stored twice', async () => {
    const out = path.join(scratch, 'out');
    fs.mkdirSync(path.join(out, 'DS-A'), { recursive: true });
    fs.writeFileSync(path.join(out, 'DS-A', 'default.png'), PICTURE);
    const writer = store.createWriter(out);
    assert.ok(writer.add({ id: 'sample:1', key: KEY, kind: 'sample', png: PICTURE }));
    assert.ok(writer.add({ id: 'story:1', key: KEY, kind: 'story', data: PARAMS, png: OTHER }));
    assert.ok(writer.add({ id: 'story:2', key: KEY, kind: 'story', data: { ds: null, screen: null, state: null, geometry: null } }));
    assert.ok(writer.add({ id: 'snapshot:1', key: KEY, kind: 'snapshot', data: { drift: { a: 1 } } }));
    writer.setStories({ files: [['src/a.stories.ts', KEY]], list: [{ id: 's', importPath: 'src/a.stories.ts', params: null }] });
    assert.ok(writer.add({ id: 'params:1', key: KEY, kind: 'params', data: { ds: 'DS-A', screen: null, state: 'default', geometry: null } }));
    const done = writer.finish();
    assert.strictEqual(done.entries, 5);
    assert.strictEqual(writer.finish().entries, 5, 'a second finish writes the same store');
    assert.deepStrictEqual(fs.readdirSync(path.join(out, 'store')).sort(), [`${sha(OTHER)}.png`, 'store.json'].sort());
    assert.strictEqual(done.bytes, PICTURE.length + OTHER.length + fs.statSync(path.join(out, 'store', 'store.json')).size);
    const open = store.openStore(save(artifactOf(out)));
    assert.strictEqual(open.reason, undefined);
    assert.strictEqual(open.size, done.bytes);
    assert.deepStrictEqual(open.get('sample:1', KEY), { data: null, png: PICTURE });
    assert.deepStrictEqual(open.get('story:1', KEY), { data: PARAMS, png: OTHER });
    assert.deepStrictEqual(open.get('story:2', KEY).png, null);
    assert.deepStrictEqual(open.get('snapshot:1', KEY).data, { drift: { a: 1 } });
    assert.strictEqual(open.stories.list[0].id, 's');
    assert.strictEqual(open.get('sample:1', 'b'.repeat(64)), null, 'another key');
    assert.strictEqual(open.get('sample:2', KEY), null, 'no entry');
    assert.deepStrictEqual(open.data('story:1'), PARAMS);
    assert.strictEqual(open.data('sample:2'), undefined);
  });

  await check('UI-WEB-648 an entry the run did not add is gone, and a second store starts empty', async () => {
    const out = path.join(scratch, 'out');
    const writer = store.createWriter(out);
    writer.add({ id: 'sample:9', key: KEY, kind: 'sample', png: OTHER });
    assert.strictEqual(writer.finish().entries, 1);
    const open = store.openStore(save(artifactOf(out)));
    assert.strictEqual(open.get('sample:1', KEY), null);
    assert.ok(open.get('sample:9', KEY));
  });

  await check('UI-WEB-644 UI-WEB-648 what is over a bound or has no root is not written', async () => {
    const out = path.join(scratch, 'bounds');
    const writer = store.createWriter(out, { maxPicture: PICTURE.length, maxStore: PICTURE.length });
    assert.strictEqual(writer.add({ id: 'a', key: KEY, kind: 'sample', png: Buffer.concat([PICTURE, Buffer.alloc(1)]) }), false);
    assert.strictEqual(writer.add({ id: 'b', key: KEY, kind: 'sample', png: null }), false);
    assert.strictEqual(writer.add({ id: 'c', key: KEY, kind: 'story', data: PARAMS, png: null }), false);
    assert.strictEqual(writer.add({ id: 'd', key: KEY, kind: 'sample', png: PICTURE }), true);
    assert.strictEqual(writer.add({ id: 'e', key: KEY, kind: 'sample', png: OTHER }), false, 'over the store bound');
    assert.strictEqual(writer.add({ id: 'f', key: KEY, kind: 'sample', png: PICTURE }), true, 'the same picture costs no bytes');
    assert.strictEqual(writer.finish().entries, 0, 'a bound of one picture leaves no room for the list');
  });

  await check('UI-WEB-648 the bound counts the list of the store, so what is published is read', async () => {
    const out = path.join(scratch, 'listed');
    const bound = PICTURE.length + OTHER.length + 600;
    const writer = store.createWriter(out, { maxStore: bound });
    for (const [id, picture] of [['a', PICTURE], ['b', OTHER], ['c', PICTURE]]) assert.ok(writer.add({ id, key: KEY, kind: 'sample', png: picture }), id);
    const done = writer.finish();
    const listed = fs.statSync(path.join(out, 'store', 'store.json')).size;
    const pictures = fs.readdirSync(path.join(out, 'store')).filter((f) => f.endsWith('.png')).reduce((n, f) => n + fs.statSync(path.join(out, 'store', f)).size, 0);
    assert.strictEqual(done.entries, 2, 'the two entries of one picture stay, the one of the other goes');
    assert.ok(listed + pictures <= bound, `${listed} + ${pictures} > ${bound}`);
    assert.strictEqual(done.bytes, listed + pictures);
  });

  await check('UI-WEB-682 the limit: unset or empty is 90 MB, a whole number from 1 to 1024 names another, anything else is a usage error', async () => {
    const MB = 1048576;
    assert.strictEqual(store.limitOf({}), 90 * MB);
    assert.strictEqual(store.limitOf({ UI_WEB_ARTIFACT_LIMIT_MB: '' }), 90 * MB);
    assert.strictEqual(store.limitOf({ UI_WEB_ARTIFACT_LIMIT_MB: '1' }), MB);
    assert.strictEqual(store.limitOf({ UI_WEB_ARTIFACT_LIMIT_MB: '1024' }), 1024 * MB);
    for (const value of ['0', '1025', '-1', '1.5', '1e2', '0x10', ' 5', '90MB', 'none']) {
      assert.throws(() => store.limitOf({ UI_WEB_ARTIFACT_LIMIT_MB: value }), (e) => e instanceof store.StoreUsageError && e.message.includes('UI_WEB_ARTIFACT_LIMIT_MB'), value);
    }
  });

  // An output directory of `beside` bytes of other files, and a writer with `limit`; `add` is [id, picture bytes | null].
  let limited = 0;
  const noise = (n, fill) => Buffer.alloc(n, fill);
  const run = (limit, entries, { beside = 0, outside = {}, also = [], stories = null } = {}) => {
    const out = path.join(scratch, `limit${++limited}`);
    fs.mkdirSync(out, { recursive: true });
    if (beside > 0) fs.writeFileSync(path.join(out, 'other.bin'), noise(beside, 0));
    for (const [name, bytes] of Object.entries(outside)) fs.writeFileSync(path.join(out, name), bytes);
    const writer = store.createWriter(out, { limit, also });
    for (const [id, bytes] of entries) assert.ok(writer.add({ id, key: KEY, kind: bytes === null ? 'params' : 'sample', data: bytes === null ? PARAMS : null, png: bytes }), id);
    writer.setStories(stories);
    const done = writer.finish();
    const manifestFile = path.join(out, 'store', 'store.json');
    const list = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : null;
    const inStore = list === null ? [] : fs.readdirSync(path.join(out, 'store'));
    const total = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? total(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
    return { done, out, list, inStore, ids: list === null ? [] : list.entries.map((e) => e.id), total: total(out) + also.filter((d) => fs.existsSync(d)).reduce((n, d) => n + total(d), 0) };
  };
  const three = () => [['a', noise(1000, 1)], ['b', noise(3000, 2)], ['c', noise(2000, 3)]];

  await check('UI-WEB-681 a whole of exactly the limit is kept, one byte more leaves an entry out, and nothing else is touched', async () => {
    const full = run(undefined, three(), { beside: 500 }).total;
    const exact = run(full, three(), { beside: 500 });
    assert.deepStrictEqual([exact.ids, exact.done.leftOut, exact.total], [['a', 'b', 'c'], 0, full]);
    const over = run(full - 1, three(), { beside: 500 });
    assert.deepStrictEqual([over.ids, over.done.leftOut, over.done.over], [['a', 'c'], 1, false]);
    assert.ok(over.total <= full - 1, String(over.total));
    assert.strictEqual(fs.statSync(path.join(over.out, 'other.bin')).size, 500);
    assert.strictEqual(over.inStore.length, 3, 'the two pictures that stay and the list');
    assert.strictEqual(over.done.entries, 2);
    assert.strictEqual(over.done.bytes, 3000 + fs.statSync(path.join(over.out, 'store', 'store.json')).size);
  });

  await check('UI-WEB-681 the directories beside the output directory count too', async () => {
    const also = path.join(scratch, 'build-beside');
    fs.mkdirSync(path.join(also, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(also, 'assets', 'a.js'), noise(2000, 0));
    const full = run(undefined, three()).total;
    assert.deepStrictEqual(run(full + 2000, three(), { also: [also] }).ids, ['a', 'b', 'c']);
    assert.deepStrictEqual(run(full + 1999, three(), { also: [also] }).ids, ['a', 'c']);
    assert.deepStrictEqual(run(full, three(), { also: [path.join(scratch, 'not-there')] }).ids, ['a', 'b', 'c']);
  });

  await check('UI-WEB-683 the group that frees the most bytes per entry goes first, and a file goes with every entry that names it', async () => {
    const shared = noise(4000, 4);
    // x and y share 4000 bytes: 2000 and a line each, less than z alone.
    const entries = () => [['x', shared], ['y', shared], ['z', noise(2600, 5)], ['w', noise(100, 6)]];
    const full = run(undefined, entries()).total;
    assert.deepStrictEqual(run(full - 1, entries()).ids, ['w', 'x', 'y']);
    const two = run(full - 3500, entries());
    assert.deepStrictEqual([two.ids, two.done.leftOut], [['w'], 3]);
    assert.strictEqual(two.inStore.length, 2);
  });

  await check('UI-WEB-683 of two equal groups the one with the lowest id goes, compared byte by byte, in any order of adding', async () => {
    // U+FFFF sorts after U+10000 by UTF-16 units and before it by bytes.
    const low = 'sample:\uffff';
    const high = 'sample:\u{10000}';
    for (const order of [[low, high], [high, low]]) {
      const entries = () => order.map((id) => [id, noise(1000 - Buffer.byteLength(id), id === low ? 7 : 8)]);
      const lines = () => run(undefined, entries()).total;
      const kept = run(lines() - 1, entries());
      assert.deepStrictEqual(kept.ids, [high]);
    }
  });

  await check('UI-WEB-683 an entry whose picture the artifact holds anyway, or that has none, frees only its line', async () => {
    const big = noise(5000, 9);
    const entries = () => [['held', big], ['own', noise(900, 1)], ['bare', null]];
    const outside = { 'held.png': big };
    const full = run(undefined, entries(), { outside }).total;
    const one = run(full - 1, entries(), { outside });
    assert.deepStrictEqual(one.ids, ['bare', 'held'], 'the stored picture frees most');
    assert.ok(fs.existsSync(path.join(one.out, 'held.png')));
  });

  await check('UI-WEB-681 UI-WEB-684 other files over the limit: the store is published with no entry and no list of stories, and nothing else changes', async () => {
    const stories = { files: [['src/a.stories.ts', KEY]], list: [{ id: 's', importPath: 'src/a.stories.ts', params: null }] };
    const over = run(1000, three(), { beside: 1001, stories });
    assert.deepStrictEqual([over.ids, over.list.stories, over.done.over, over.done.leftOut, over.done.entries], [[], null, true, 3, 0]);
    assert.deepStrictEqual(over.inStore, ['store.json']);
    assert.strictEqual(fs.statSync(path.join(over.out, 'other.bin')).size, 1001);
    const none = run(1000, [], { beside: 1001 });
    assert.deepStrictEqual([none.done.over, none.done.leftOut], [true, 0]);
  });

  await check('UI-WEB-681 where not even an empty list fits beside the other files, nothing of the store is published', async () => {
    const tight = run(1000, three(), { beside: 990 });
    assert.deepStrictEqual([tight.list, tight.done.over, tight.done.leftOut, tight.total], [null, false, 3, 990]);
  });

  await check('UI-WEB-681 the picture of a refused entry is no part of the store', async () => {
    const out = path.join(scratch, 'orphan');
    const writer = store.createWriter(out, { limit: 100000 });
    assert.strictEqual(writer.add({ id: 'a', key: 'no key', kind: 'sample', png: PICTURE }), false);
    writer.finish();
    assert.deepStrictEqual(fs.readdirSync(path.join(out, 'store')), ['store.json']);
  });

  await check('UI-WEB-684 the line names the number, the limit and the variable, and says when the other files alone are over', async () => {
    const limit = 90 * 1048576;
    assert.strictEqual(store.limitLine({ leftOut: 0, over: false, limit }), null);
    assert.strictEqual(store.limitLine({ leftOut: 3, over: false, limit }), '3 entries left out to keep the artifact within the limit of 90 MB (UI_WEB_ARTIFACT_LIMIT_MB)');
    assert.strictEqual(store.limitLine({ leftOut: 0, over: true, limit }), 'the files besides the store alone exceed the limit of 90 MB (UI_WEB_ARTIFACT_LIMIT_MB): 0 entries left out');
  });

  // UI-WEB-649: a hand-made, damaged or foreign store.
  const refused = [
    ['not an archive', () => save(Buffer.from('this is no archive, long enough to be looked at')), 'no end record'],
    ['a cut archive', () => save(zip({ 'ui-web-screenshots/store/store.json': manifest([]) }).subarray(30)), ''],
    ['no store', () => save(zip({ 'ui-web-screenshots/select.txt': 'x' })), 'no store'],
    ['no JSON', () => save(zip({ 'ui-web-screenshots/store/store.json': '{' })), 'no JSON'],
    ['another format', () => save(zip({ 'ui-web-screenshots/store/store.json': manifest([], { format: 'ui-web-shot-store/0' }) })), 'another format'],
    ['no entries', () => save(zip({ 'ui-web-screenshots/store/store.json': JSON.stringify({ format: store.FORMAT }) })), 'no list'],
    ['one render twice', () => archive([sample('a', picture('a.png')), sample('a', picture('a.png'))], { 'a.png': PICTURE }), 'twice'],
    ['one name twice', () => { const one = zip({ 'ui-web-screenshots/x': 'a', 'ui-web-screenshots/y': 'b' }, 0); return save(Buffer.from(one.toString('latin1').split('screenshots/y').join('screenshots/x'), 'latin1')); }, 'twice'],
    ['more than a store may hold', () => archive([sample('a', picture('a.png'))], { 'a.png': { data: PICTURE, size: 0xfffffff0 } }), 'larger than'],
    ['a list that unpacks past what it says', () => save(zip({ 'ui-web-screenshots/store/store.json': { data: manifest([]), size: 3 } })), 'damaged'],
  ];
  for (const [name, make, reason] of refused) {
    await check(`UI-WEB-649 ${name}: none of the store is used`, async () => {
      const open = store.openStore(make());
      assert.ok(typeof open.reason === 'string' && open.reason.includes(reason), JSON.stringify(open.reason));
      assert.strictEqual(open.get, undefined);
    });
  }

  const bomb = () => { const b = Buffer.from(PICTURE); b.writeUInt32BE(100000, 16); b.writeUInt32BE(100000, 20); return b; };
  const rejected = [
    ['a path that leaves the folder', sample('a', picture('../a.png')), { '../a.png': PICTURE }],
    ['an absolute path', sample('a', picture('/a.png')), { '/a.png': PICTURE }],
    ['a drive', sample('a', picture('C:/a.png')), { 'C:/a.png': PICTURE }],
    ['a backslash', sample('a', picture('x\\..\\a.png')), { 'x\\..\\a.png': PICTURE }],
    ['a symbolic link', sample('a', picture('a.png')), { 'a.png': { data: PICTURE, mode: 0o120777 } }],
    ['a picture that is not there', sample('a', picture('a.png')), {}],
    ['another picture than the recorded one', sample('a', picture('a.png')), { 'a.png': OTHER }],
    ['a wrong length', sample('a', { ...picture('a.png'), bytes: 1 }), { 'a.png': PICTURE }],
    ['no PNG', sample('a', picture('a.png', Buffer.from('text, not a picture at all'))), { 'a.png': Buffer.from('text, not a picture at all') }],
    ['a PNG that announces more pixels than the bound', sample('a', picture('a.png', bomb())), { 'a.png': bomb() }],
    ['a picture over the bound', sample('a', { ...picture('a.png'), bytes: 33 * 1024 * 1024 }), { 'a.png': PICTURE }],
    ['a picture that unpacks past what it says', sample('a', picture('a.png')), { 'a.png': { data: PICTURE, size: 10 } }],
    ['a sample with no picture', sample('a', null), {}],
    ['a kind that is not known', { ...sample('a', picture('a.png')), kind: 'thing' }, { 'a.png': PICTURE }],
    ['a story of a state with no picture', { id: 'a', key: KEY, kind: 'story', data: PARAMS, picture: null }, {}],
    ['parameters of another shape', { id: 'a', key: KEY, kind: 'story', data: { ds: 1, screen: null, state: null, geometry: null }, picture: null }, {}],
    ['a snapshot with no reading', { id: 'a', key: KEY, kind: 'snapshot', data: {}, picture: null }, {}],
  ];
  for (const [name, entry, files] of rejected) {
    await check(`UI-WEB-649 ${name}: the entry is rendered`, async () => {
      const good = sample('good', picture('good.png'));
      const open = store.openStore(archive([entry, good], { ...files, 'good.png': PICTURE }));
      assert.strictEqual(open.reason, undefined);
      assert.strictEqual(open.get('a', KEY), null);
      assert.ok(open.get('good', KEY), 'the other entry is still used');
    });
  }
  // A second header, or one that is not first: the size that would be checked is not the size the decoder unpacks.
  const header = (width, height) => {
    const chunk = Buffer.alloc(25);
    chunk.writeUInt32BE(13, 0); chunk.write('IHDR', 4, 'latin1'); chunk.writeUInt32BE(width, 8); chunk.writeUInt32BE(height, 12); chunk[16] = 8; chunk[17] = 6;
    chunk.writeUInt32BE(crc32(chunk.subarray(4, 21)), 21);
    return chunk;
  };
  const twice = Buffer.concat([PICTURE.subarray(0, 33), header(11000, 11000), PICTURE.subarray(33)]);
  const later = Buffer.concat([PICTURE.subarray(0, 8), Buffer.from([0, 0, 0, 0, 116, 69, 88, 116]), Buffer.alloc(4), PICTURE.subarray(8)]);
  for (const [name, bytes] of [['two headers', twice], ['a header that is not first', later]]) {
    await check(`UI-WEB-649 a PNG with ${name} is not unpacked`, async () => {
      const open = store.openStore(archive([sample('a', picture('a.png', bytes))], { 'a.png': bytes }));
      const before = process.memoryUsage().rss;
      assert.strictEqual(open.get('a', KEY), null);
      assert.ok(process.memoryUsage().rss - before < 100 * 1024 * 1024);
    });
  }

  await check('UI-WEB-649 a story list of another shape is not used', async () => {
    assert.strictEqual(store.openStore(archive([], {}, { stories: { files: [['a', 'not a key']], list: [] } })).stories, null);
  });
}

// ---- the API: `pipelines` is [{id, ref, source, jobs: [{id, status, name, archive, store, expires}]}], newest first.
async function api(pipelines, options = {}) {
  const log = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    log.push({ path: url.pathname.replace('/api/v4/projects/7', ''), query: url.search, token: req.headers['job-token'] });
    const send = (status, body) => { res.writeHead(status); res.end(body); };
    const jobs = pipelines.flatMap((p) => p.jobs);
    let m;
    if (url.pathname === '/elsewhere') return send(200, jobs.find((j) => String(j.id) === url.searchParams.get('job')).store);
    if (options.status && url.pathname.endsWith(options.on)) return send(options.status, '{}');
    if (url.pathname.endsWith('/pipelines')) {
      const list = pipelines.filter((p) => p.ref === url.searchParams.get('ref') && (!url.searchParams.get('source') || p.source === url.searchParams.get('source')));
      return send(200, JSON.stringify(list.slice(0, Number(url.searchParams.get('per_page'))).map((p) => ({ id: p.id }))));
    }
    if ((m = /\/pipelines\/(\d+)\/jobs$/.exec(url.pathname))) {
      const all = pipelines.find((p) => p.id === Number(m[1])).jobs.filter((j) => url.searchParams.get('include_retried') === 'true' || !j.retried);
      return send(200, JSON.stringify(all.map((j) => ({ id: j.id, name: j.name || 'ui-web-screenshots', status: j.status || 'success', artifacts: j.archive === false ? [] : [{ file_type: 'archive' }], artifacts_expire_at: j.expires || null }))));
    }
    if ((m = /\/jobs\/(\d+)\/artifacts\/ui-web-screenshots\/store\/store\.json$/.exec(url.pathname))) {
      return jobs.find((j) => j.id === Number(m[1])).store ? send(200, '{}') : send(404, '{}');
    }
    if ((m = /\/jobs\/(\d+)\/artifacts$/.exec(url.pathname))) {
      if (options.redirect) { res.writeHead(302, { Location: `/elsewhere?job=${m[1]}` }); return res.end(); }
      return send(200, jobs.find((j) => j.id === Number(m[1])).store);
    }
    return send(404, '{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, log, close: () => new Promise((resolve) => server.close(resolve)) };
}

const MR = 'refs/merge-requests/3/head';
const storeOf = (name) => zip({ 'ui-web-screenshots/store/store.json': manifest([sample(name, picture('a.png'))]), 'ui-web-screenshots/a.png': PICTURE });
const run = (id, jobs, ref = MR, source = 'merge_request_event') => ({ id, ref, source, jobs });
const main = (id, jobs) => run(id, jobs, 'main', 'push');

async function find(pipelines, options = {}, env = {}) {
  const server = await api(pipelines, options);
  const dir = fs.mkdtempSync(path.join(scratch, 'dl-'));
  try {
    const found = await store.findStore({ scratch: dir, env: { CI_JOB_TOKEN: 'secret', CI_PROJECT_ID: '7', CI_JOB_ID: '999', AGENT_CORE_CI_SERVER_URL: server.url, CI_MERGE_REQUEST_REF_PATH: MR, CI_DEFAULT_BRANCH: 'main', ...env } });
    let held = null;
    if (found.archive) {
      const open = store.openStore(found.archive);
      held = ['mine', 'main', 'old', 'retried', 'red'].filter((n) => open.get(n, KEY) !== null);
    }
    return { ...found, held, log: server.log };
  } finally {
    await server.close();
  }
}

async function searching() {
  await check('UI-WEB-645 the newest earlier run of the merge request, a red one and a retried one included', async () => {
    const r = await find([
      run(9, [{ id: 999, status: 'running', store: storeOf('old') }, { id: 98, status: 'failed', retried: true, store: storeOf('retried') }]),
      run(8, [{ id: 80, store: storeOf('old') }]),
      main(7, [{ id: 70, store: storeOf('main') }]),
    ]);
    assert.deepStrictEqual(r.from, { pipeline: 9, where: 'the merge request' });
    assert.deepStrictEqual(r.held, ['retried']);
    assert.ok(r.log.some((l) => l.query.includes(`ref=${encodeURIComponent(MR)}`)));
    assert.ok(r.log.every((l) => l.token === 'secret'));
    assert.ok(!r.log.some((l) => l.path.startsWith('/jobs/999/')), 'the own job is not asked');
  });
  await check('UI-WEB-645 a run that published none, one with no archive and an expired one are passed over', async () => {
    const r = await find([run(5, [{ id: 50 }]), run(4, [{ id: 40, archive: false }]), run(3, [{ id: 30, expires: '2020-01-01T00:00:00Z', store: storeOf('old') }]), run(2, [{ id: 20, status: 'failed', store: storeOf('red') }])]);
    assert.deepStrictEqual([r.from.pipeline, r.held], [2, ['red']]);
  });
  await check('UI-WEB-645 with none of the merge request, the newest push pipeline of the default branch', async () => {
    const r = await find([run(5, [{ id: 50, status: 'running', store: storeOf('old') }]), run(6, [{ id: 60, store: storeOf('old') }], 'main', 'schedule'), main(4, [{ id: 40, store: storeOf('main') }])]);
    assert.deepStrictEqual([r.from, r.held], [{ pipeline: 4, where: 'the default branch' }, ['main']]);
    assert.ok(r.log.some((l) => l.query.includes('ref=main&source=push')));
  });
  await check('UI-WEB-646 only pipelines in which the job ran count, up to 20', async () => {
    const skipped = Array.from({ length: 30 }, (_, i) => run(200 - i, [{ id: 2000 - i, status: 'skipped' }, { id: 3000 - i, name: 'other' }]));
    const without = (n) => Array.from({ length: n }, (_, i) => run(100 - i, [{ id: 1500 - i }]));
    const found = await find([...skipped, ...without(19), run(10, [{ id: 10, store: storeOf('old') }])]);
    assert.deepStrictEqual(found.held, ['old']);
    const beyond = await find([...without(20), run(10, [{ id: 10, store: storeOf('old') }]), main(4, [{ id: 40, store: storeOf('main') }])]);
    assert.deepStrictEqual(beyond.held, ['main']);
  });
  await check('UI-WEB-646 at most 100 pipelines are listed', async () => {
    const skipped = Array.from({ length: 100 }, (_, i) => run(500 - i, [{ id: 5000 - i, status: 'skipped' }]));
    const r = await find([...skipped, run(10, [{ id: 10, store: storeOf('old') }])]);
    assert.ok(r.reason, JSON.stringify(r));
  });
  await check('UI-WEB-649 an artifact served from a redirect is read, and the token is not sent along', async () => {
    const r = await find([run(5, [{ id: 50, store: storeOf('old') }])], { redirect: true });
    assert.deepStrictEqual(r.held, ['old']);
    assert.strictEqual(r.log.find((l) => l.path === '/elsewhere').token, undefined);
  });
  for (const [name, options, part] of [['a refused listing', { status: 403, on: '/pipelines' }, 'HTTP 403'], ['refused jobs', { status: 404, on: '/jobs' }, 'HTTP 404'], ['a refused download', { status: 500, on: '/artifacts' }, 'HTTP 500'], ['a refused look into an artifact', { status: 401, on: '/store.json' }, 'HTTP 401']]) {
    await check(`UI-WEB-650 ${name} is a reason, never a failure`, async () => {
      const r = await find([run(5, [{ id: 50, store: storeOf('old') }])], options);
      assert.ok(r.reason.includes(part), r.reason);
      assert.strictEqual(r.archive, undefined);
    });
  }
  await check('UI-WEB-646 UI-WEB-650 one deadline of ten minutes, and a server that goes on sending without end is a reason once it is over', async () => {
    assert.strictEqual(store.DEADLINE_MS, 10 * 60 * 1000);
    for (const drip of [true, false]) {
      const open = new Set();
      const slow = http.createServer((req, res) => {
        open.add(res);
        if (!drip) return;
        res.writeHead(200);
        const timer = setInterval(() => res.write(' '), 50);
        res.on('close', () => clearInterval(timer));
      });
      await new Promise((resolve) => slow.listen(0, '127.0.0.1', resolve));
      const started = Date.now();
      const found = await store.findStore({ scratch, deadlineMs: 700, env: { CI_JOB_TOKEN: 't', CI_PROJECT_ID: '7', AGENT_CORE_CI_SERVER_URL: `http://127.0.0.1:${slow.address().port}`, CI_DEFAULT_BRANCH: 'main' } });
      for (const res of open) res.destroy();
      slow.closeAllConnections();
      await new Promise((resolve) => slow.close(resolve));
      assert.ok(found.reason.includes('took too long'), found.reason);
      assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
    }
  });

  await check('UI-WEB-650 nothing anywhere, no token and no server are reasons', async () => {
    assert.ok((await find([])).reason.includes('no earlier run'));
    assert.ok((await find([], {}, { CI_JOB_TOKEN: '' })).reason.includes('CI_JOB_TOKEN'));
    const dead = await store.findStore({ scratch, env: { CI_JOB_TOKEN: 't', CI_PROJECT_ID: '7', AGENT_CORE_CI_SERVER_URL: 'http://127.0.0.1:1', CI_DEFAULT_BRANCH: 'main' } });
    assert.ok(dead.reason.includes('could not be read'), dead.reason);
  });
}

(async () => {
  await format();
  await searching();
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    console.error(`ui-web-shot-store: ${failures.length} of ${count} cases failed`);
    process.exit(1);
  }
  reached();
  console.log(`OK: ui-web-shot-store — ${count} cases: the variable, what a store holds, damaged and hand-made stores, the bounds, the search`);
})();
