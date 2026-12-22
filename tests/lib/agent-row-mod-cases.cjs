// tests/lib/agent-row-mod-cases.cjs — the cases of tests/agent-row-mod.test.sh (facts TOOL-ROW-1..30): the row
// logic of tooling/mods/agent-row/ imported as it is, and its hooks module driven with a fake `$`, `e` and `next`.
// Usage: node tests/lib/agent-row-mod-cases.cjs <repo-root>

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { check, eq, finish } = require('./ui-assert.cjs');

const repo = process.argv[2];
const mod = path.join(repo, 'tooling', 'mods', 'agent-row');
const load = (name) => import(pathToFileURL(path.join(mod, 'hooks', name)).href);

const NOW = 1_800_000_000_000;
const TASK = 'Task row mod of the panel';
const plain = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
const readings = (...deltas) => deltas.reduce((all, d) => [...all, all[all.length - 1] + d], [1000]);

function agent(id, over = {}) {
  return {
    id,
    type: 'coder',
    description: TASK,
    status: 'running',
    taskStatus: 'running',
    startTime: NOW - 252_000,
    model: 'claude-opus-5-6',
    contextWindowSize: 200_000,
    tokenCount: 88_000,
    tokenSamples: readings(10, 20, 40),
    cost: { usd: 1.24 },
    hasRow: true,
    ...over,
  };
}

async function main() {
  const logic = await load('row.mjs');
  const { register } = await load('register.mjs');
  const { row, width, taskText, tokens, elapsed, shortModel } = logic;

  const draw = (own, peers = [], columns = 120, surface = 'terminal') =>
    row(surface, { ...own, columns }, [own, ...peers], NOW);
  const seen = (...args) => {
    const body = draw(...args);
    return body === undefined ? undefined : plain(body);
  };

  // TOOL-ROW-3, TOOL-ROW-11, TOOL-ROW-12, TOOL-ROW-13, TOOL-ROW-14: one line, seven columns in order.
  const one = agent('a');
  eq('TOOL-ROW-3 exact row', '● coder  Task row mod of the panel  ████░░░░░░   88k  44%  ▃▅█            4m12s  opus-5.6   $1.24', seen(one));
  check('TOOL-ROW-3 one line', !draw(one).includes('\n'));

  // TOOL-ROW-3, TOOL-ROW-15: columns start at the same place in rows of different roles.
  const crew = [
    agent('a', { description: 'Short one' }),
    agent('b', { type: 'tech-writer', description: 'Write the facts of the row', tokenCount: 168_000, model: 'claude-haiku-5-5-20251001', effort: 'high', cost: { usd: 12.05 }, startTime: NOW - 3_900_000, tokenSamples: readings(5, 5) }),
    agent('c', { type: 'reviewer', description: 'Round two', tokenCount: 1_400, cost: undefined, startTime: NOW - 45_000 }),
  ];
  const lines = crew.map((own) => seen(own, crew.filter((o) => o !== own)));
  for (const [name, at] of [
    ['task', (l, i) => l.indexOf(['Short', 'Write', 'Round'][i])],
    ['bar', (l) => l.search(/[█░]/)],
    ['percent', (l) => l.indexOf('%')],
    ['activity', (l) => l.indexOf('%') + 1 + l.slice(l.indexOf('%') + 1).search(/[▁▂▃▄▅▆▇█]/)],
    ['model', (l) => l.search(/opus-|haiku-/)],
  ]) {
    eq(`TOOL-ROW-3 same ${name} position`, 1, new Set(lines.map(at)).size);
  }
  eq('TOOL-ROW-3 numbers right-aligned', 1, new Set([lines[0], lines[1]].map((l) => l.search(/\$[\d.]+/) + l.match(/\$[\d.]+/)[0].length)).size);
  eq('TOOL-ROW-3 equal widths', 1, new Set(lines.map(width)).size);
  check('TOOL-ROW-14 two decimals', lines[0].endsWith('$1.24') && lines[1].endsWith('$12.05'), lines.join('|'));
  check('TOOL-ROW-14 no cost, empty cell', !lines[2].includes('$'), lines[2]);
  check('TOOL-ROW-13 effort after the model', lines[1].includes('haiku-5.5 high'), lines[1]);
  check('TOOL-ROW-9 percent right-aligned', lines.map((l) => l.indexOf('%')).every((p) => p > 0));

  // TOOL-ROW-4: every shipped role name is shown whole; names are read from the repository.
  const roles = fs.readdirSync(path.join(repo, 'core', 'skills'));
  const layers = fs.readdirSync(path.join(repo, 'stack'));
  for (const layer of layers) {
    const manifest = path.join(repo, 'stack', layer, 'layer.json');
    if (fs.existsSync(manifest)) roles.push(...(JSON.parse(fs.readFileSync(manifest, 'utf8')).roles || []).map((r) => r.name));
  }
  check('TOOL-ROW-4 roles found', roles.includes('tech-writer') && roles.includes('designer') && roles.length >= 10, roles.join(','));
  for (const role of roles) {
    const line = seen(agent('a', { type: role }));
    check(`TOOL-ROW-4 ${role} uncut`, line.startsWith(`● ${role}  `), line);
  }
  check('TOOL-ROW-4 16 whole', seen(agent('a', { type: 'abcdefghijklmnop' })).startsWith('● abcdefghijklmnop  '));
  check('TOOL-ROW-4 17 cut', seen(agent('a', { type: 'abcdefghijklmnopq' })).startsWith('● abcdefghijklmno…  '));

  // TOOL-ROW-5: description, never label, without the repeated role.
  for (const [description, expected] of [
    ['coder · #12 · x', '#12 · x'],
    ['Coder: fix it', 'fix it'],
    ['CODER - fix it', 'fix it'],
    ['coder — fix', 'fix'],
    ['coder', ''],
    ['coders guide', 'coders guide'],
    ['coder-side notes', 'coder-side notes'],
    ['fix the coder', 'fix the coder'],
  ]) {
    eq(`TOOL-ROW-5 ${description}`, expected, taskText(description, 'coder'));
  }
  check('TOOL-ROW-5 label ignored', !seen(agent('a', { description: undefined, label: 'Reading files' })).includes('Reading'));
  check('TOOL-ROW-5 no description', seen(agent('a', { description: undefined })).startsWith('● coder    ████'));

  // TOOL-ROW-6: free width, ellipsis, control characters, wide characters.
  const long = 'x'.repeat(200);
  const full = seen(agent('a', { description: long }));
  eq('TOOL-ROW-6 a long text takes what the other columns leave', 120, width(full));
  eq('TOOL-ROW-6 selector widens a narrow character', 2, width('\u2764\ufe0f'));
  for (const emoji of ['\u26a1\ufe0f', '\u2705\ufe0f', '\u6f22\ufe0f']) eq(`TOOL-ROW-6 selector adds nothing to wide ${emoji}`, 2, width(emoji));
  check('TOOL-ROW-6 ellipsis', /x…  /.test(full), full);
  check('TOOL-ROW-6 control characters', seen(agent('a', { description: 'one\ntwo\tthree\x1b[31mfour\u2028five' })).includes('one two three [31mfour five'));
  eq('TOOL-ROW-6 wide counts two', 4, width('漢字'));
  eq('TOOL-ROW-6 emoji counts two', 2, width('🚀'));
  eq('TOOL-ROW-6 combining counts none', 1, width('é'));
  const wide = seen(agent('a', { description: '漢'.repeat(100) }));
  check('TOOL-ROW-6 wide text cut inside the width', width(wide) <= 120 && width(wide) >= 119 && wide.includes('漢…'), `${width(wide)}`);
  const mixed = [agent('a', { description: '漢字テスト' }), agent('b', { description: 'abcdefghijkl' })];
  eq('TOOL-ROW-6 wide peers stay aligned', width(seen(mixed[0], [mixed[1]])), width(seen(mixed[1], [mixed[0]])));

  // TOOL-ROW-7, TOOL-ROW-8: marks; the state is status, an ended taskStatus counting only while status reads running.
  const mark = (status, taskStatus, more = {}) => seen(agent('a', { status, taskStatus, ...more }))[0];
  for (const [status, taskStatus, expected] of [
    ['pending', 'pending', '○'],
    ['running', 'running', '●'],
    ['waiting', 'running', '◐'],
    ['idle', 'running', '○'],
    ['completed', 'completed', '✓'],
    ['running', 'completed', '✓'],
    ['completed', 'running', '✓'],
    ['pending', 'completed', '○'],
    ['waiting', 'completed', '◐'],
    ['idle', 'completed', '○'],
    ['failed', 'completed', '✗'],
    ['killed', 'completed', '■'],
    ['failed', 'failed', '✗'],
    ['failed', 'running', '✗'],
    ['running', 'failed', '✗'],
    ['killed', 'killed', '■'],
    ['killed', 'running', '■'],
    ['running', 'killed', '■'],
  ]) {
    eq(`TOOL-ROW-7 ${status}/${taskStatus}`, expected, mark(status, taskStatus));
  }
  const still = (n) => readings(100, ...new Array(n).fill(0));
  const done = seen(agent('a', { status: 'running', taskStatus: 'completed', tokenSamples: still(10) }));
  check('TOOL-ROW-8 a finished agent is never quiet and keeps its graph', done.startsWith('✓') && !done.includes('quiet') && done.includes('█▁▁'), done);
  for (const status of ['waiting', 'pending', 'idle', 'failed', 'killed']) {
    check(`TOOL-ROW-18 ${status} is not quiet`, !seen(agent('a', { status, taskStatus: status, tokenSamples: still(10) })).includes('quiet'));
  }

  // TOOL-ROW-9, TOOL-ROW-10: bar cells, percentage, colour thresholds at their edges.
  const bar = (tokenCount, contextWindowSize = 10_000) => draw(agent('a', { tokenCount, contextWindowSize }));
  for (const [count, code, cells, percent] of [
    [0, 32, 0, '0%'],
    [4_999, 32, 5, '50%'],
    [5_000, 33, 5, '50%'],
    [7_999, 33, 8, '80%'],
    [8_000, 31, 8, '80%'],
    [20_000, 31, 10, '100%'],
  ]) {
    const body = bar(count);
    const text = plain(body);
    eq(`TOOL-ROW-9 cells at ${count}`, `${'█'.repeat(cells)}${'░'.repeat(10 - cells)}`, text.match(/[█░]{10}/)[0]);
    check(`TOOL-ROW-9 percent at ${count}`, text.includes(` ${percent}`), text);
    check(`TOOL-ROW-10 colour at ${count}`, body.includes(`\x1b[${code}m${percent.padStart(4)}\x1b[0m`), JSON.stringify(body));
  }

  // TOOL-ROW-11: compact count directly before the percentage.
  for (const [count, expected] of [
    [0, '0'], [420, '420'], [999, '999'], [1_000, '1.0k'], [1_400, '1.4k'], [9_940, '9.9k'], [9_960, '10k'],
    [88_000, '88k'], [1_000_000, '1.0M'], [1_400_000, '1.4M'], [12_000_000, '12M'],
  ]) {
    eq(`TOOL-ROW-11 ${count}`, expected, tokens(count));
  }
  check('TOOL-ROW-11 before the percentage', / 88k {2}44%/.test(seen(one)));

  // TOOL-ROW-12: elapsed formats and the underivable start.
  for (const [ms, expected] of [[0, '0s'], [45_000, '45s'], [59_999, '59s'], [60_000, '1m00s'], [192_000, '3m12s'], [3_599_000, '59m59s'], [3_600_000, '1h00m'], [3_840_000, '1h04m']]) {
    eq(`TOOL-ROW-12 ${ms}`, expected, elapsed(NOW - ms, NOW));
  }
  for (const start of [undefined, 'soon', NaN, 0]) eq(`TOOL-ROW-12 start ${start}`, '', elapsed(start, NOW));

  // TOOL-ROW-13: short model names; effort only when set.
  for (const [id, expected] of [
    ['claude-opus-5-6', 'opus-5.6'],
    ['claude-opus-5-6[1m]', 'opus-5.6'],
    ['claude-haiku-5-5-20251001', 'haiku-5.5'],
    ['claude-3-5-sonnet-20241022', '3.5-sonnet'],
  ]) {
    eq(`TOOL-ROW-13 ${id}`, expected, shortModel(id));
  }
  check('TOOL-ROW-13 no effort', seen(one).includes('opus-5.6   $'), seen(one));
  check('TOOL-ROW-13 numeric effort', seen(agent('a', { effort: 7 })).includes('opus-5.6 7'));

  // TOOL-ROW-17: the graph shows the last 12 growths, a zero as the lowest block.
  const grown = seen(agent('a', { tokenSamples: readings(700, 700, 700, 0, 100, 200, 300, 400, 500, 600, 700, 0, 700, 100, 700) }));
  eq('TOOL-ROW-17 last twelve growths', '▁▂▃▄▅▆▇█▁█▂█', grown.match(/[▁▂▃▄▅▆▇█]{12}/)[0]);
  check('TOOL-ROW-17 no samples', seen(agent('a', { tokenSamples: undefined })).includes('44%'));

  // TOOL-ROW-18, TOOL-ROW-19: quiet at 25, 30, 70 and 75 seconds.
  for (const [zeros, expected] of [[5, undefined], [6, 'quiet 30s '], [14, 'quiet 70s '], [15, 'quiet 75s+']]) {
    const body = seen(agent('a', { tokenSamples: still(zeros).slice(-16) }));
    if (expected === undefined) check('TOOL-ROW-18 25 seconds draws the graph', body.startsWith('●') && !body.includes('quiet'), body);
    else check(`TOOL-ROW-19 ${expected}`, body.startsWith('◌') && body.includes(expected), body);
  }

  // TOOL-ROW-20, TOOL-ROW-21: the drop order, with the exact width at which each step happens. The widths of
  // this row: role 7, task 30, context 21 (10 cells) or 15 (4) or 10 (none), activity 12, elapsed 6, model 8, cost 6.
  const narrow = agent('a', { description: 'abcdefghijklmnopqrstuvwxyz1234' });
  const at = (columns) => seen(narrow, [], columns);
  const has = (line) => ({
    activity: /[▁▂▃▄▅▆▇]/.test(line),
    cost: line.includes('$1.24'),
    elapsed: line.includes('4m12s'),
    cells: (line.match(/[█░]+/) || [''])[0].length,
    task: line.includes('abc'),
  });
  const state = (columns) => JSON.stringify(has(at(columns)));
  const steps = (activity, cost, time, cells, task) => JSON.stringify({ activity, cost, elapsed: time, cells, task });
  for (const [columns, expected] of [
    [96, steps(true, true, true, 10, true)], [95, steps(false, true, true, 10, true)],
    [82, steps(false, true, true, 10, true)], [81, steps(false, false, true, 10, true)],
    [74, steps(false, false, true, 10, true)], [73, steps(false, false, false, 10, true)],
    [66, steps(false, false, false, 10, true)], [65, steps(false, false, false, 4, true)],
    [42, steps(false, false, false, 4, true)], [41, steps(false, false, false, 4, false)],
    [34, steps(false, false, false, 4, false)], [33, steps(false, false, false, 0, false)],
  ]) {
    eq(`TOOL-ROW-20 at ${columns}`, expected, state(columns));
  }
  check('TOOL-ROW-20 task narrowed below 24, six kept', at(42).includes('abcde…  '), at(42));
  check('TOOL-ROW-20 role, tokens, percentage, model stay', /● coder {2}.*88k {2}44%.*opus-5\.6/.test(at(42)), at(42));
  check('TOOL-ROW-21 whole without the bar', at(29).trimEnd().endsWith('opus-5.6') && !at(29).includes('…'), at(29));
  check('TOOL-ROW-21 cut at the edge', width(at(28)) === 28 && at(28).endsWith('…'), at(28));
  eq('TOOL-ROW-21 one column', '…', at(1));
  const short = seen(agent('a', { description: 'tiny' }), [], 80);
  check('TOOL-ROW-20 a short longest text is enough room', short.includes('tiny') && /[▁▂▃▄▅▆▇]/.test(short), short);
  // A column goes from every row at once, the longest text of the peers deciding.
  const pair = [agent('a', { description: 'tiny' }), narrow];
  pair[1] = { ...narrow, id: 'b' };
  check('TOOL-ROW-20 every row at once', !/[▁▂▃▄▅▆▇]/.test(seen(pair[0], [pair[1]], 90)) && !/[▁▂▃▄▅▆▇]/.test(seen(pair[1], [pair[0]], 90)));

  // TOOL-ROW-16, TOOL-ROW-22: as the screen shows it, `2 * level` columns of connector before each body, every
  // column starts at one place in every row and no row is wider than the width, the clipped one included.
  const nested = [
    agent('root', { type: 'tech-writer', description: 'short' }),
    agent('kid', { parentId: 'root', description: '漢'.repeat(8) }),
    agent('grandkid', { parentId: 'kid', type: 'qa', description: long }),
  ];
  const onScreen = (agents, columns) =>
    agents.map((own, level) => {
      const body = seen(own, agents.filter((o) => o !== own), columns);
      return body === undefined ? undefined : '  '.repeat(level) + body;
    });
  const column = (line, pattern) => {
    const found = line.match(pattern);
    return found ? width(line.slice(0, found.index)) : -1;
  };
  for (const columns of [200, 120, 96, 80, 60, 45, 40, 30, 20, 10]) {
    const lines = onScreen(nested, columns);
    for (const [name, pattern] of [['bar', /[█░]/], ['percent', /%/], ['time', /4m12s/], ['model', /opus/], ['cost', /\$/]]) {
      const positions = lines.map((l) => column(l, pattern));
      eq(`TOOL-ROW-16 same ${name} position on screen at ${columns}`, 1, new Set(positions).size);
    }
    check(`TOOL-ROW-22 fits with its connector at ${columns}`, lines.every((l) => width(l) <= columns), lines.map(width).join(','));
  }
  eq('TOOL-ROW-16 the rows end together', '120,120,120', onScreen([agent('root', { description: long }), ...nested.slice(1)], 120).map(width).join(','));
  eq('TOOL-ROW-21 the clipped rows end together', '20,20,20', onScreen(nested, 20).map(width).join(','));
  // The first column is the widest connector, mark and role: here the grandchild's 4 + 2 + 2, under 'tech-writer'.
  eq('TOOL-ROW-16 the connector is part of the first column', '● tech-writer  short', onScreen(nested, 200)[0].slice(0, 20));
  const deeper = [agent('a'), agent('b', { parentId: 'a' }), agent('c', { parentId: 'b' })];
  eq('TOOL-ROW-16 a nested row pads by its own connector less', '● coder      Task,● coder    Task,● coder  Task', deeper.map((own) => seen(own, deeper.filter((o) => o !== own)).match(/^. coder +Task/)[0]).join(','));
  const deep = [
    agent('root', { description: long }),
    agent('kid', { parentId: 'root', description: '漢'.repeat(40), type: 'abcdefghijklmnopqrst', effort: 'xhigh' }),
    agent('grandkid', { parentId: 'kid', tokenSamples: still(15).slice(-16) }),
  ];
  const over = [];
  for (let columns = 1; columns <= 200; columns++) {
    onScreen(deep, columns).forEach((line, level) => {
      if ((line === undefined) !== columns <= 2 * level) over.push(`${columns}: level ${level} drawn or not wrongly`);
      else if (line !== undefined && width(line) > columns) over.push(`${columns}: level ${level} is ${width(line)}`);
    });
  }
  eq('TOOL-ROW-22 never wider with its connector', '', over.join('; '));
  eq('TOOL-ROW-16 a parent that is not listed still counts', 118, width(seen(agent('x', { parentId: 'gone', description: long }))));
  const loop = agent('l', { parentId: 'l', description: long });
  eq('TOOL-ROW-16 a cycle ends', 120, width(seen(loop)));

  // TOOL-ROW-6: the task column is the longest task text shown, not the free width.
  const brief = [agent('a', { description: 'fix' }), agent('b', { description: 'review' })];
  for (const own of brief) {
    const line = seen(own, brief.filter((o) => o !== own), 200);
    eq(`TOOL-ROW-6 ${own.description} column as long as the longest text`, '● coder  '.length + 'review'.length + 2, line.indexOf('████'));
    check(`TOOL-ROW-6 ${own.description} stays compact`, width(line) < 100, `${width(line)}`);
  }

  // TOOL-ROW-30: direction-changing controls, and every other control, are gone from every text of an agent.
  const hostile = (name) => `${name}\u202e\u2066\u200f\u061c\x1b[35m\n\u009b`;
  const body = draw(agent('a', { type: hostile('coder'), description: hostile('task'), model: hostile('claude-opus-5-6'), effort: hostile('high') }));
  check('TOOL-ROW-30 no direction control', !/\p{Bidi_Control}/u.test(body), JSON.stringify(body));
  check('TOOL-ROW-6 no injected escape, newline or C1 byte', !body.includes('\x1b[35m') && !/[\u0000-\u001f\u007f-\u009f]/.test(plain(body)), JSON.stringify(body));
  for (const [field, text] of [['role', 'coder [35m'], ['task', 'task [35m'], ['model', 'opus-5'], ['effort', 'high [35m']]) {
    check(`TOOL-ROW-30 the ${field} is still shown`, plain(body).includes(text), plain(body));
  }

  // TOOL-ROW-15: which agents count toward the widths.
  const wider = { type: 'abcdefghijklmnop', description: 'y'.repeat(30) };
  const alone = seen(one);
  for (const [name, over15] of [
    ['finished', { status: 'completed' }],
    ['finished by taskStatus', { taskStatus: 'completed' }],
    ['without a row', { hasRow: false }],
    ['without a model', { model: undefined }],
    ['without a window', { contextWindowSize: undefined }],
  ]) {
    eq(`TOOL-ROW-15 a peer ${name} does not count`, alone, seen(one, [agent('p', { ...wider, ...over15 })]));
  }
  for (const [status, taskStatus] of [['pending', 'pending'], ['running', 'running'], ['waiting', 'running'], ['waiting', 'completed'], ['idle', 'running'], ['idle', 'completed'], ['running', 'paused'], ['failed', 'failed'], ['killed', 'killed'], ['running', 'failed'], ['running', 'killed']]) {
    const beside = seen(one, [agent('p', { ...wider, status, taskStatus })]);
    check(`TOOL-ROW-15 a ${status}/${taskStatus} peer counts`, beside.startsWith('● coder             '), beside);
  }
  const ended = agent('e', { ...wider, status: 'completed' });
  eq('TOOL-ROW-15 a completed own row joins the set', width(seen(ended, [one])), width(seen(ended, [agent('a', wider)])));
  check('TOOL-ROW-15 beside live rows', seen(ended, [one]).startsWith('✓ abcdefghijklmnop  yyy') && seen(one, [ended]) === alone);
  eq('TOOL-ROW-15 the own agent is not counted twice', alone, seen(one, [agent('a', wider)]));

  // TOOL-ROW-15, TOOL-ROW-6, TOOL-ROW-16: the rows of running, stopped, failed and idle agents from one list have
  // every column at one screen position; the stopped one holds the widest role and task, the failed one the widest
  // model. A completed agent with the widest cells of all changes none of their rows.
  const crewOf = (nest) =>
    [
      agent('run', { description: 'Task short' }),
      agent('stop', { status: 'running', taskStatus: 'killed', type: 'abcdefghijklmnop', description: `Task ${'y'.repeat(30)}` }),
      agent('fail', { status: 'failed', taskStatus: 'failed', description: 'Task failed', model: 'claude-haiku-5-5-experimental' }),
      agent('rest', { status: 'idle', description: 'Task idle' }),
    ].map((one_, level, all_) => (nest && level ? { ...one_, parentId: all_[level - 1].id } : one_));
  const huge = agent('gone', {
    status: 'completed', type: 'abcdefghijklmnop', description: 'z'.repeat(90), effort: 'e'.repeat(20),
    model: `claude-${'m'.repeat(40)}`, tokenCount: 1_000_000_000, cost: { usd: 123456.78 },
  });
  const linesOf = (crew, extra, columns, nest) =>
    crew.map((own, level) => {
      const body = seen(own, [...crew.filter((o) => o !== own), ...extra], columns);
      return (nest ? '  '.repeat(level) : '') + body;
    });
  for (const nest of [false, true]) {
    const crew = crewOf(nest);
    for (const columns of [200, 150, 120, 100, 96, 76, 60, 45, 30]) {
      const lines = linesOf(crew, [], columns, nest);
      const at_ = `${nest ? 'nested ' : ''}at ${columns}`;
      for (const [name, pattern] of [['task', /Task/], ['bar', /[█░]/], ['percent', /%/], ['time', /4m12s/], ['model', /opus|haiku/], ['cost', /\$/]]) {
        const positions = lines.map((l) => column(l, pattern));
        eq(`TOOL-ROW-15 one ${name} position ${at_}`, 1, new Set(positions).size);
        if (columns >= 150) check(`TOOL-ROW-15 ${name} is drawn ${at_}`, positions[0] >= 0, lines.join('|'));
      }
      eq(`TOOL-ROW-15 a completed peer changes nothing ${at_}`, lines.join('\n'), linesOf(crew, [huge], columns, nest).join('\n'));
    }
  }

  // TOOL-ROW-23, TOOL-ROW-24, TOOL-ROW-25, TOOL-ROW-26: where the engine's row stands.
  for (const [name, over23] of [
    ['model', { model: undefined }], ['empty model', { model: '' }], ['window', { contextWindowSize: undefined }],
    ['zero window', { contextWindowSize: 0 }], ['token count', { tokenCount: undefined }],
    ['numeric token count', { tokenCount: NaN }], ['token count below zero', { tokenCount: -1 }],
  ]) {
    eq(`TOOL-ROW-23 no ${name}`, undefined, draw(agent('a', over23)));
  }
  for (const surface of ['desktop', 'vscode', 'mobile']) eq(`TOOL-ROW-24 ${surface}`, undefined, draw(one, [], 120, surface));
  for (const columns of [undefined, 0, -3, NaN]) eq(`TOOL-ROW-24 columns ${columns}`, undefined, row('terminal', { ...one, columns }, [], NOW));
  for (const body of ['theirs', '']) eq(`TOOL-ROW-25 body ${JSON.stringify(body)}`, undefined, draw(agent('a', { body })));
  for (const missing of ['type', 'description', 'status', 'taskStatus', 'startTime', 'tokenSamples', 'cost', 'hasRow', 'id']) {
    const own = agent('a');
    delete own[missing];
    check(`TOOL-ROW-26 without ${missing} the row is drawn`, seen(own).includes('44%'));
  }

  // The hooks module, TOOL-ROW-25, TOOL-ROW-26, TOOL-ROW-28.
  const hooks = [];
  register((event, matcher, hook) => hooks.push({ event, matcher, hook }));
  eq('TOOL-ROW-28 one hook, a render', 'ui.render/{"component":"AgentRow"}', hooks.map((h) => `${h.event}/${JSON.stringify(h.matcher)}`).join(';'));
  const run = async (e, list = async () => [e.props]) => {
    const calls = [];
    const $ = { agent: { list } };
    const result = await hooks[0].hook($, e, (passed) => {
      calls.push(passed);
      return 'engine';
    });
    return { result, calls };
  };
  const event = { surface: 'terminal', component: 'AgentRow', props: { ...agent('a'), columns: 120, startTime: Date.now() } };
  const drawn = await run(event);
  eq('TOOL-ROW-1 the hook hands on the next result', 'engine', drawn.result);
  check('TOOL-ROW-1 the hook sets the body', plain(drawn.calls[0].props.body).includes('88k') && drawn.calls[0].surface === 'terminal');
  check('TOOL-ROW-28 the event is not changed in place', event.props.body === undefined);
  const theirs = { ...event, props: { ...event.props, body: 'theirs' } };
  check('TOOL-ROW-25 passed on unchanged', (await run(theirs)).calls[0] === theirs);
  const desktop = { ...event, surface: 'desktop' };
  check('TOOL-ROW-24 passed on unchanged', (await run(desktop)).calls[0] === desktop);
  // A failing list: the hook rejects without having passed anything on, so the engine skips it and draws.
  const calls = [];
  const failed = await hooks[0]
    .hook({ agent: { list: async () => { throw new Error('no list'); } } }, event, (passed) => calls.push(passed))
    .then(() => 'resolved', (error) => error.message);
  eq('TOOL-ROW-26 the failure reaches the engine', 'no list', failed);
  eq('TOOL-ROW-26 nothing drawn by the failed hook', 0, calls.length);

  // TOOL-ROW-1, TOOL-ROW-28, TOOL-ROW-29: the files, the imports, the reach and the lack of settings.
  const read = (rel) => fs.readFileSync(path.join(mod, ...rel.split('/')), 'utf8');
  const manifest = JSON.parse(read('.claude-plugin/plugin.json'));
  eq('TOOL-ROW-1 name', 'agent-row', manifest.name);
  eq('TOOL-ROW-29 manifest holds no settings', 'author,description,name,version', Object.keys(manifest).sort().join(','));
  eq('TOOL-ROW-1 one module', '{"modules":["./register.mjs"]}', JSON.stringify(JSON.parse(read('hooks/hooks.json'))));
  const code = ['hooks/register.mjs', 'hooks/row.mjs'].map((f) => read(f).replace(/^\s*\/\/.*$/gm, '')).join('\n');
  eq('TOOL-ROW-28 the only use of $', '$.agent.list', [...new Set(code.match(/\$\.[A-Za-z_.]+/g))].join(','));
  eq('TOOL-ROW-28 the only import', "'./row.mjs'", (code.match(/(?<=^import .* from )\S+/gm) || []).join(','));
  check('TOOL-ROW-28 no reach outside', !/\b(fetch|require|process|WebSocket|XMLHttpRequest)\b|\bimport\(/.test(code));

  finish('agent-row mod cases');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
