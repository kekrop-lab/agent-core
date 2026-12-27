// ui-screens.cjs — the reader of the `screens` config key of the accessibility gate, shared by the config readers of
// stack/ui-web (UI-WA-17) and stack/ui-react-native (UI-RNA-15), which pass their own ConfigError class so that a bad
// value is the usage error (exit 2) of the script that read it. Not a command: it is required.
//
// `screens` is an array of {id, path, steps?, setup?, states?}: id is a lower-case slug, unique; path starts with "/";
// a step is {click: "<CSS selector>"}, {press: "<key>"} or {fill: "<CSS selector>", value: "<text>"}; setup is the
// path, relative to the application root, of a script of the consumer (UI-WA-28, UI-WA-29); states is a non-empty array of
// {name, steps?, path?, dialog?, allowEmpty?} (UI-WA-27), and an entry has `steps` or `states`, never both. `dialog` (a
// non-empty CSS selector, UI-WA-33) and `allowEmpty` (a boolean, UI-WA-38) belong to a state, or to an entry without
// `states`, where they mean its one unnamed state; on an entry with `states` they are a usage error. The web reader alone
// also knows `entities` (UI-WA-92), the screen entities an entry shows.
//
//
// It also holds the route coverage of the gate (UI-WA-39..41, UI-RNA-44..46): `parseRoutes` reads the output of the
// consumer's routes command, `routeFindings` matches the routes against the paths of the screens and their states.

'use strict';

const fs = require('fs');
const path = require('path');
const uiRoot = require('./ui-root.cjs');

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// The keys of a state that only add a check; an entry without `states` takes them as its one state's.
const STATE_ONLY_KEYS = ['dialog', 'allowEmpty'];
const SCREEN_KEYS = ['id', 'path', 'steps', 'setup', 'states', ...STATE_ONLY_KEYS];
// The one place that lists the keys of a state; the next keys of a state are added here.
const STATE_KEYS = ['name', 'steps', 'path', ...STATE_ONLY_KEYS];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function parsePath(value, at, ConfigError) {
  if (typeof value !== 'string' || !value.startsWith('/')) throw new ConfigError(`${at}: key "path" must be a string starting with "/", got ${JSON.stringify(value)}`);
  return value;
}

function parseSteps(value, at, ConfigError) {
  if (!Array.isArray(value)) throw new ConfigError(`${at}: key "steps" must be an array`);
  return value.map((step, i) => {
    const bad = () => new ConfigError(`${at}: key "steps" item ${i + 1} must be {"click": "<CSS selector>"}, {"press": "<key>"} or {"fill": "<CSS selector>", "value": "<text>"}, got ${JSON.stringify(step)}`);
    const keys = isObject(step) ? Object.keys(step) : [];
    if (keys.length === 2 && keys.includes('fill') && keys.includes('value')) {
      // `value` may be empty: clearing a field is a legitimate way to reach a state.
      if (typeof step.fill !== 'string' || step.fill === '' || typeof step.value !== 'string') throw bad();
      return { fill: step.fill, value: step.value };
    }
    const kind = keys.length === 1 ? keys[0] : null;
    if ((kind !== 'click' && kind !== 'press') || typeof step[kind] !== 'string' || step[kind] === '') throw bad();
    return { [kind]: step[kind] };
  });
}

// UI-WA-33, UI-WA-38: reads the keys of a state that only add a check, from a state or from an entry without `states`,
// and writes them to `out` only when present, so a state without them is exactly what it was before they existed.
function parseStateChecks(obj, out, at, ConfigError) {
  if ('dialog' in obj) {
    if (typeof obj.dialog !== 'string' || obj.dialog === '') throw new ConfigError(`${at}: key "dialog" must be a non-empty string, a CSS selector, got ${JSON.stringify(obj.dialog)}`);
    out.dialog = obj.dialog;
  }
  if ('allowEmpty' in obj) {
    if (typeof obj.allowEmpty !== 'boolean') throw new ConfigError(`${at}: key "allowEmpty" must be true or false, got ${JSON.stringify(obj.allowEmpty)}`);
    out.allowEmpty = obj.allowEmpty;
  }
}

// UI-WA-29: the path comes from a file the gate does not control, so it is checked when the config is read.
function checkSetup(value, root, at, ConfigError, configRel) {
  const bad = (why) => new ConfigError(`${at}: key "setup" ${why}, got ${JSON.stringify(value)}`);
  if (typeof value !== 'string' || value === '') throw bad('must be a non-empty string, the path of a script');
  if (value.includes('\\') || value.startsWith('/') || /^[A-Za-z]:/.test(value)) throw bad('must be a relative path with "/" separators');
  if (value.split('/').includes('..')) throw bad('must not contain a ".." segment');
  if (path.posix.normalize(value) !== value) throw bad('must be in its normalised form');
  // UI-ROOT-6: a path that starts with the application root, is absent below it and present below the repository root names the fix.
  if (configRel !== undefined) uiRoot.checkConfiguredPath(root, configRel, 'screens', value);
  const abs = path.join(root, ...value.split('/'));
  let real;
  try {
    if (!fs.statSync(abs).isFile()) throw bad('must name a file');
    fs.accessSync(abs, fs.constants.R_OK);
    real = fs.realpathSync(abs);
  } catch (e) {
    if (e instanceof ConfigError) throw e;
    throw bad('must name an existing readable file');
  }
  // A link inside the repository may still point out of it.
  const rel = path.relative(fs.realpathSync(root), real);
  if (rel === '' || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw bad('must stay inside the repository');
  return value;
}

function parseStates(value, at, ConfigError) {
  if (!Array.isArray(value) || value.length === 0) throw new ConfigError(`${at}: key "states" must be a non-empty array`);
  const seen = new Set();
  return value.map((state, i) => {
    const sat = `${at}: key "states" item ${i + 1}`;
    if (!isObject(state)) throw new ConfigError(`${sat} must be an object`);
    for (const key of Object.keys(state)) {
      if (!STATE_KEYS.includes(key)) throw new ConfigError(`${sat}: unknown key "${key}" (known: ${STATE_KEYS.join(', ')})`);
    }
    if (typeof state.name !== 'string' || !SLUG_RE.test(state.name)) throw new ConfigError(`${sat}: key "name" must match ${SLUG_RE}, got ${JSON.stringify(state.name)}`);
    if (seen.has(state.name)) throw new ConfigError(`${sat}: key "name" ${JSON.stringify(state.name)} is a duplicate`);
    seen.add(state.name);
    const out = { name: state.name };
    if ('path' in state) out.path = parsePath(state.path, sat, ConfigError);
    out.steps = 'steps' in state ? parseSteps(state.steps, sat, ConfigError) : [];
    parseStateChecks(state, out, sat, ConfigError);
    return out;
  });
}

// Validates the `screens` value and returns it as {id, path, steps, setup?} entries, or {id, path, setup?, states:
// [{name, path?, steps}]} for an entry with states. An entry with none of the newer keys is exactly what it was before
// they existed. `root` is the application root, for the `setup` path, and `configRel` the configuration file that holds the value, named
// by the usage error of a `setup` path that repeats the application root (UI-ROOT-6). `options.entities`: the caller knows the key
// `entities` (UI-WA-92, the web layer only); for every other caller it stays an unknown key.
function parseScreens(value, ConfigError, root, configRel, options = {}) {
  const known = options.entities ? [...SCREEN_KEYS, 'entities'] : SCREEN_KEYS;
  const what = 'config: key "screens"';
  if (!Array.isArray(value)) throw new ConfigError(`${what} must be an array, got ${JSON.stringify(value)}`);
  const seen = new Set();
  return value.map((entry, n) => {
    const at = `${what} entry ${n + 1}`;
    if (!isObject(entry)) throw new ConfigError(`${at} must be an object`);
    for (const key of Object.keys(entry)) {
      if (!known.includes(key)) throw new ConfigError(`${at}: unknown key "${key}" (known: ${known.join(', ')})`);
    }
    if (typeof entry.id !== 'string' || !SLUG_RE.test(entry.id)) throw new ConfigError(`${at}: key "id" must match ${SLUG_RE}, got ${JSON.stringify(entry.id)}`);
    if (seen.has(entry.id)) throw new ConfigError(`${at}: key "id" ${JSON.stringify(entry.id)} is a duplicate`);
    seen.add(entry.id);
    const out = { id: entry.id, path: parsePath(entry.path, at, ConfigError) };
    if ('steps' in entry && 'states' in entry) throw new ConfigError(`${at}: keys "steps" and "states" are both set; put the steps inside the states`);
    if ('states' in entry) {
      for (const key of STATE_ONLY_KEYS) {
        if (key in entry) throw new ConfigError(`${at}: key "${key}" is set together with "states"; put it inside the states`);
      }
      out.states = parseStates(entry.states, at, ConfigError);
    } else {
      out.steps = 'steps' in entry ? parseSteps(entry.steps, at, ConfigError) : [];
      parseStateChecks(entry, out, at, ConfigError);
    }
    if ('setup' in entry) out.setup = checkSetup(entry.setup, root, at, ConfigError, configRel);
    if ('entities' in entry) {
      const list = entry.entities;
      if (!Array.isArray(list) || list.length === 0 || list.some((e) => typeof e !== 'string' || e === '') || new Set(list).size !== list.length) {
        throw new ConfigError(`${at}: key "entities" must be a non-empty array of distinct non-empty strings, got ${JSON.stringify(list)}`);
      }
      out.entities = [...list];
    }
    return out;
  });
}

// The states of a parsed entry, in order: [{name, path, steps, dialog?, allowEmpty?}], `name` null for the unnamed state of an entry
// without `states` (UI-WA-27).
function statesOf(screen) {
  const withChecks = (from, to) => {
    for (const key of STATE_ONLY_KEYS) if (from[key] !== undefined) to[key] = from[key];
    return to;
  };
  if (screen.states === undefined) return [withChecks(screen, { name: null, path: screen.path, steps: screen.steps })];
  return screen.states.map((s) => withChecks(s, { name: s.name, path: s.path === undefined ? screen.path : s.path, steps: s.steps }));
}

// ---------------------------------------------------------------------------
// Route coverage (UI-WA-39..41, UI-RNA-44..46)
// ---------------------------------------------------------------------------

class RoutesError extends Error {}

// UI-WA-39: one route per line, each starting with "/"; a blank line is ignored, any other line is malformed. No route at
// all is an error too: a command that printed nothing must never read as "every route is covered".
function parseRoutes(text) {
  const routes = [];
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (line.trim() === '') continue;
    if (!line.startsWith('/')) throw new RoutesError(`the routes command printed a line that is not a route: ${line}`);
    routes.push(line);
  }
  if (routes.length === 0) throw new RoutesError('the routes command printed no route');
  return routes;
}

// UI-WA-40: the query (from the first "?") and one trailing "/" are dropped, then the rest is split at "/".
function segmentsOf(value) {
  const q = value.indexOf('?');
  let p = q < 0 ? value : value.slice(0, q);
  if (p.endsWith('/')) p = p.slice(0, -1);
  p = p.slice(1);
  return p === '' ? [] : p.split('/');
}

// A route matches a path when the segment counts are equal and each pair is equal; `:name` in the route matches any
// one non-empty segment of the path. Case-sensitive, no other wildcard.
function routeMatches(route, pathValue) {
  const r = segmentsOf(route);
  const s = segmentsOf(pathValue);
  if (r.length !== s.length) return false;
  return r.every((seg, i) => (seg.length > 1 && seg.startsWith(':') ? s[i] !== '' : seg === s[i]));
}

// UI-WA-41: the findings of route coverage, unsorted. `screens` are parsed entries; the paths matched are those of
// `statesOf` (a state's own path or the screen's). Each distinct route is judged once, as printed.
function routeFindings(routes, screens) {
  const states = [];
  for (const screen of screens) {
    for (const state of statesOf(screen)) states.push({ id: state.name === null ? screen.id : `${screen.id}/${state.name}`, path: state.path });
  }
  const lines = [];
  for (const route of new Set(routes)) {
    if (!states.some((s) => routeMatches(route, s.path))) lines.push(`ROUTE-NOT-COVERED ${route}`);
  }
  for (const s of states) {
    if (!routes.some((route) => routeMatches(route, s.path))) lines.push(`SCREEN-NO-ROUTE - screen ${s.id} ${s.path}`);
  }
  return lines;
}

module.exports = { parseScreens, statesOf, parseRoutes, routeMatches, routeFindings, RoutesError };
