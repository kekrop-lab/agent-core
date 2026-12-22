// VENDORED from agent-core@v2.66.1 — do not edit here; open a task in agent-core
// The row logic of agent-row: plain functions of their arguments (the time is one), no engine access, so
// `node` can import this file. A row is a list of cells, a cell a list of [style, text] segments; colour
// is added last, so every width is measured on the text alone.

const BAR_CELLS = 10
const SHORT_BAR_CELLS = 4
const YELLOW_FROM = 0.5
const RED_FROM = 0.8
const ROLE_MAX = 16
const TASK_WANTED = 24
const TASK_LEAST = 6
const GRAPH_MAX = 12
const QUIET_FROM = 30
// 16 readings five seconds apart: no longer quiet time can be known.
const QUIET_KNOWN = 75
const READING_SECONDS = 5
const GAP = '  '
// The engine draws the connector of a nested row in front of the body, two columns of the width a level.
const CONNECTOR = 2
const SPARK = '▁▂▃▄▅▆▇█'
const ENDED = ['completed', 'failed', 'killed']
const COLUMNS = ['role', 'task', 'context', 'activity', 'elapsed', 'model', 'cost']
const LEAST_WIDTH = { activity: GRAPH_MAX, elapsed: 6, cost: 6 }
const RIGHT = ['elapsed', 'cost']
const DROP_ORDER = ['activity', 'cost', 'elapsed']
const SGR = { dim: '2', bold: '1', red: '31', green: '32', yellow: '33', cyan: '36' }
const MARKS = {
  pending: ['dim', '○'],
  running: ['green', '●'],
  waiting: ['yellow', '◐'],
  idle: ['dim', '○'],
  completed: ['green', '✓'],
  failed: ['red', '✗'],
  killed: ['red', '■'],
}

// Terminal columns of one code point: none for marks that combine with the one before, two for East Asian
// wide and fullwidth characters and for emoji.
const COMBINING = /[\p{Mn}\p{Me}\p{Cf}]/u
const EMOJI = /\p{Emoji_Presentation}/u
const WIDE = [
  [0x1100, 0x115f], [0x2329, 0x232a], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf],
  [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xa960, 0xa97f], [0xac00, 0xd7a3], [0xf900, 0xfaff],
  [0xfe10, 0xfe19], [0xfe30, 0xfe6f], [0xff00, 0xff60], [0xffe0, 0xffe6], [0x16fe0, 0x18cff],
  [0x1aff0, 0x1b2ff], [0x1f200, 0x1f2ff], [0x1f300, 0x1f64f], [0x1f900, 0x1f9ff], [0x20000, 0x3fffd],
]

function charWidth(ch) {
  if (COMBINING.test(ch)) return 0
  const code = ch.codePointAt(0)
  return EMOJI.test(ch) || WIDE.some(([from, to]) => code >= from && code <= to) ? 2 : 1
}

// Every code point of a text with the columns it takes. The emoji presentation selector widens a narrow
// character before it and adds nothing to a wide one.
function measured(text) {
  let before = 0
  return [...text].map(ch => {
    const columns = ch === '\ufe0f' ? (before === 1 ? 1 : 0) : charWidth(ch)
    before = columns
    return [ch, columns]
  })
}

export const width = text => measured(text).reduce((sum, [, columns]) => sum + columns, 0)

export function cut(text, room) {
  if (width(text) <= room) return text
  if (room < 1) return ''
  let kept = ''
  let used = 0
  for (const [ch, columns] of measured(text)) {
    used += columns
    if (used > room - 1) break
    kept += ch
  }
  return `${kept}…`
}

// Agent text is a model's: a control character in it could restyle, break or reorder the row.
const clean = value =>
  String(value ?? '')
    .replace(/\p{Bidi_Control}/gu, '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

// Only a whole word is a repetition: "coders guide" and "coder-side notes" keep their first word.
const AFTER_ROLE = /^(?:$|(?:\s|[:·|—–]|-(?![\p{L}\p{N}]))[\s:·|—–-]*)/u

export function taskText(description, type) {
  const task = clean(description)
  const role = clean(type)
  if (!role || task.slice(0, role.length).toLowerCase() !== role.toLowerCase()) return task
  const rest = task.slice(role.length)
  const separators = AFTER_ROLE.exec(rest)
  return separators ? rest.slice(separators[0].length) : task
}

const pad2 = n => String(n).padStart(2, '0')

export function elapsed(startTime, now) {
  if (!Number.isFinite(startTime) || startTime <= 0) return ''
  const s = Math.max(0, Math.floor((now - startTime) / 1000))
  if (!Number.isFinite(s)) return ''
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m${pad2(s % 60)}s`
  return `${Math.floor(s / 3600)}h${pad2(Math.floor(s / 60) % 60)}m`
}

export function tokens(count) {
  if (count < 1000) return `${count}`
  const [value, unit] = count < 1e6 ? [count / 1e3, 'k'] : [count / 1e6, 'M']
  // 9.96 would print as "10.0": one decimal only while the printed value is below ten.
  return `${Number(value.toFixed(1)) < 10 ? value.toFixed(1) : Math.round(value)}${unit}`
}

export const shortModel = id =>
  clean(id)
    .replace(/^claude-/, '')
    .replace(/\[.*\]$/, '')
    .replace(/-\d{8}$/, '')
    .replace(/(^|-)(\d+)-(\d+)(?=-|$)/, '$1$2.$3')

export const fillColor = share => (share >= RED_FROM ? 'red' : share >= YELLOW_FROM ? 'yellow' : 'green')

// Without these a row would show guesses, so it stays the engine's.
const known = agent =>
  typeof agent.model === 'string' &&
  agent.model !== '' &&
  Number.isFinite(agent.contextWindowSize) &&
  agent.contextWindowSize > 0 &&
  Number.isFinite(agent.tokenCount) &&
  agent.tokenCount >= 0

// `status` is the state, save that an agent just ended still reads `running` there while `taskStatus` names the
// end. A `waiting` one with a completed task is not finished: it may still own background work.
export const state = agent =>
  agent.status === 'running' && ENDED.includes(agent.taskStatus) ? agent.taskStatus : agent.status

const growths = samples =>
  Array.isArray(samples) ? samples.slice(1).map((v, i) => Math.max(0, v - samples[i]) || 0) : []

function quietSeconds(deltas) {
  let still = 0
  while (still < deltas.length && deltas[deltas.length - 1 - still] === 0) still++
  return still * READING_SECONDS
}

function graph(deltas) {
  const last = deltas.slice(-GRAPH_MAX)
  const max = Math.max(1, ...last)
  return last.map(v =>
    v === 0 ? ['dim', SPARK[0]] : ['cyan', SPARK[Math.max(1, Math.round((v / max) * (SPARK.length - 1)))]],
  )
}

function cellsOf(agent, now) {
  const phase = state(agent)
  const deltas = growths(agent.tokenSamples)
  const quiet = phase === 'running' ? quietSeconds(deltas) : 0
  const isQuiet = quiet >= QUIET_FROM
  const [color, mark] = isQuiet ? ['yellow', '◌'] : (MARKS[phase] ?? MARKS.running)
  const effort = clean(agent.effort)
  const model = shortModel(agent.model)
  const usd = agent.cost?.usd
  const quietText = quiet >= QUIET_KNOWN ? `quiet ${QUIET_KNOWN}s+` : `quiet ${quiet}s`

  return {
    role: [[color, mark], ['', ' '], ['bold', cut(clean(agent.type) || 'agent', ROLE_MAX)]],
    task: taskText(agent.description, agent.type),
    share: Math.min(1, agent.tokenCount / agent.contextWindowSize),
    used: tokens(agent.tokenCount),
    activity: isQuiet ? [['yellow', quietText]] : graph(deltas),
    elapsed: [['dim', elapsed(agent.startTime, now)]],
    model: [['dim', effort ? `${model} ${effort}` : model]],
    cost: [['dim', Number.isFinite(usd) ? `$${usd.toFixed(2)}` : '']],
  }
}

const widthOfCell = segments => segments.reduce((sum, [, text]) => sum + width(text), 0)

function contextCell(cells, barCells, usedWidth) {
  const filled = Math.min(barCells, Math.round(cells.share * barCells))
  const color = fillColor(cells.share)
  const bar = barCells ? [[color, '█'.repeat(filled)], ['dim', '░'.repeat(barCells - filled)], ['', ' ']] : []
  const percent = `${Math.round(cells.share * 100)}%`
  return [...bar, ['', cells.used.padStart(usedWidth)], ['', ' '], [color, percent.padStart(4)]]
}

// The nesting level of an agent: how many parents its chain names.
function depth(agent, byId) {
  const seen = new Set([agent.id])
  let level = 0
  for (let parent = agent.parentId; parent !== undefined && !seen.has(parent); parent = byId.get(parent)?.parentId) {
    seen.add(parent)
    level++
  }
  return level
}

// Cuts the finished line at the edge: the last resort of a very narrow terminal.
function clip(segments, room) {
  if (widthOfCell(segments) <= room) return segments
  const kept = []
  let left = room - 1
  for (const [style, text] of segments) {
    let part = ''
    for (const [ch, columns] of measured(text)) {
      if (columns > left) return [...kept, [style, part], ['', '…']]
      left -= columns
      part += ch
    }
    kept.push([style, part])
  }
  return [...kept, ['', '…']]
}

const paint = ([style, text]) => (style && text ? `\x1b[${SGR[style]}m${text}\x1b[0m` : text)

// The body of the row of `agent` (the event's props), or undefined where the engine's own row stands.
export function row(surface, agent, agents, now) {
  // A body that is already there is the person's own choice, "" (hidden) included.
  if (surface !== 'terminal' || agent.body !== undefined || !known(agent)) return undefined
  if (!Number.isFinite(agent.columns) || agent.columns <= 0) return undefined

  const others = agents.filter(other => other.id !== agent.id)
  const byId = new Map([agent, ...others].map(one => [one.id, one]))
  const room = agent.columns
  // What the row's own connector leaves for its body.
  const edge = room - CONNECTOR * depth(agent, byId)
  if (edge < 1) return undefined

  // Every row takes its widths from the same agents. A failed or stopped one stays on screen for a while, so it
  // counts; a completed one is still listed but its row is gone at once, so it counts for its own row only.
  const peers = others.filter(other => other.hasRow && known(other) && state(other) !== 'completed')
  const all = [agent, ...peers].map(one => ({ ...cellsOf(one, now), indent: CONNECTOR * depth(one, byId) }))
  const [own] = all
  const widest = measure => Math.max(...all.map(measure))
  const usedWidth = Math.max(5, widest(cells => cells.used.length))
  const longestTask = widest(cells => width(cells.task))

  let columns = COLUMNS
  let barCells = BAR_CELLS
  let taskWidth = 0
  const widthOf = key => {
    if (key === 'task') return taskWidth
    // The connector is part of the first column, so what follows starts at one screen position in every row.
    if (key === 'role') return widest(cells => cells.indent + widthOfCell(cells.role))
    if (key === 'context') return widest(cells => widthOfCell(contextCell(cells, barCells, usedWidth)))
    return Math.max(LEAST_WIDTH[key] ?? 0, widest(cells => widthOfCell(cells[key])))
  }
  const total = () => columns.reduce((sum, key) => sum + widthOf(key), 0) + GAP.length * (columns.length - 1)
  // What the other columns leave for the task while its column is there.
  const taskRoom = () => room - (total() - taskWidth)
  const isShort = () => taskRoom() < Math.min(TASK_WANTED, longestTask)

  for (const key of DROP_ORDER) if (isShort()) columns = columns.filter(column => column !== key)
  if (isShort()) barCells = SHORT_BAR_CELLS
  if (taskRoom() < TASK_LEAST) columns = columns.filter(column => column !== 'task')
  else taskWidth = Math.min(longestTask, taskRoom())
  if (total() > room) barCells = 0

  const line = columns.flatMap((key, index) => {
    const cell =
      key === 'task' ? [['', cut(own.task, taskWidth)]]
      : key === 'context' ? contextCell(own, barCells, usedWidth)
      : own[key]
    const indent = key === 'role' ? own.indent : 0
    const fill = ['', ' '.repeat(Math.max(0, widthOf(key) - indent - widthOfCell(cell)))]
    const padded = RIGHT.includes(key) ? [fill, ...cell] : [...cell, fill]
    return index ? [['', GAP], ...padded] : padded
  })

  return clip(line, edge).map(paint).join('')
}
