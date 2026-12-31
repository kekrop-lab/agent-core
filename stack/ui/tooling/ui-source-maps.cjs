// ui-source-maps.cjs — the key `storybookSourceMaps` of the two layer config files (facts UI-WEB-697 to UI-WEB-699, UI-RN-79): what it
// takes out of a finished Storybook build before a CI job stores it, and the two places that must not see it (the keys, the selection).
//
//   node ui-source-maps.cjs --config <.claude/ui-web.json|.claude/ui-react-native.json> --label <job> <build directory>...
//
// Does nothing and prints nothing unless the key is false and at least one of the directories exists. It changes the finished files only,
// never a build configuration, and never follows a symbolic link. Exit: 0, also when a file could not be read, removed or rewritten (the
// job keeps its own status and stores the build as it stands, the log says which file); 2 for a config file that cannot be read or a value
// that is no boolean.
//
// Deliberately NOT here: which job stores which build (the job scripts and fragments) and the rest of the config (the layers' readers).

'use strict';

const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const uiRoot = require('./ui-root.cjs');

const SWITCH_KEY = 'storybookSourceMaps';
const WEB_CONFIG = '.claude/ui-web.json';
const RN_CONFIG = '.claude/ui-react-native.json';
const LAYER_CONFIGS = [WEB_CONFIG, RN_CONFIG];

const MARKER = 'sourceMappingURL=';
const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.css']);

// The message of a value that is no boolean, or null.
function switchError(rel, value) {
  return typeof value === 'boolean' ? null : `config: key "${SWITCH_KEY}" in ${rel} must be true or false, got ${JSON.stringify(value)}`;
}

// ---------------------------------------------------------------------------
// The keys and the selection (UI-WEB-699)
// ---------------------------------------------------------------------------

function parseObject(text) {
  try {
    const value = JSON.parse(text.replace(/^\uFEFF/, ''));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch (_) {
    return null;
  }
}

// The same text whatever the order of the keys.
const canonical = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v !== null && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
};

const without = (object) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== SWITCH_KEY));

// The text a key holds for a config file: its values without the switch; the text itself when it is no JSON object.
function keyedSettings(text) {
  const object = parseObject(text);
  return object === null ? text : canonical(without(object));
}

// A file that holds nothing but the switch is, for a key, no file at all.
function holdsNoOtherKey(text) {
  const object = parseObject(text);
  return object !== null && Object.keys(without(object)).length === 0;
}

// Whether `rel`, relative to `dir`, differs between the merge base of `target` and HEAD in the switch alone. An absent side counts as an
// empty object; a side that is no JSON object never matches.
function switchOnlyChange(dir, target, rel) {
  const git = (args) => cp.spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const base = git(['merge-base', target, 'HEAD']);
  if (base.status !== 0) return false;
  const side = (commit) => {
    const spec = `${commit}:./${rel}`;
    if (git(['cat-file', '-e', spec]).status !== 0) return {};
    const shown = git(['cat-file', 'blob', spec]);
    return shown.status === 0 ? parseObject(shown.stdout) : null;
  };
  const before = side(base.stdout.trim());
  const after = side('HEAD');
  if (before === null || after === null) return false;
  const flag = (o) => (Object.prototype.hasOwnProperty.call(o, SWITCH_KEY) ? canonical(o[SWITCH_KEY]) : '');
  return flag(before) !== flag(after) && canonical(without(before)) === canonical(without(after));
}

// The changed paths of a selection, relative to `dir`, without a layer config file whose change is the switch alone.
function withoutSwitchChanges(dir, target, paths) {
  return paths.filter((p) => !(LAYER_CONFIGS.includes(p) && switchOnlyChange(dir, target, p)));
}

// ---------------------------------------------------------------------------
// The strip (UI-WEB-697, UI-WEB-698)
// ---------------------------------------------------------------------------

// Every regular file below the directory. A symbolic link is neither listed nor entered.
function walk(dir, files, problem) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    problem('list', dir, e);
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files, problem);
    else if (entry.isFile()) files.add(full);
  }
}

// A Source Map, whatever the file is called: revision 3 with mappings and sources, or with sections.
function isSourceMap(text) {
  const map = parseObject(text.replace(/^\uFEFF?\)\]\}'[^\n]*\n/, ''));
  return map !== null && map.version === 3 && ((typeof map.mappings === 'string' && Array.isArray(map.sources)) || Array.isArray(map.sections));
}

// The reference comment that ends the text of a script or stylesheet: {cut, url}, or null. `cut` is where the comment starts. Each step is one
// pass over the text or looks at a window of fixed size, so the cost is linear. A quote or a blank in the address means it is no comment
// that ends the file (a string, or prose).
function referenceComment(text, css) {
  let end = text.length;
  while (end > 0 && ' \t\r\n\f\v'.includes(text[end - 1])) end -= 1;
  const at = text.lastIndexOf(MARKER, end);
  if (at === -1) return null;
  const block = end >= 2 && text[end - 1] === '/' && text[end - 2] === '*';
  if (!block && css) return null;
  const opener = (block ? /\/\*[#@][ \t]*$/ : /\/\/[#@][ \t]*$/).exec(text.slice(Math.max(0, at - 16), at));
  if (opener === null) return null;
  let stop = block ? end - 2 : end;
  while (block && stop > at && (text[stop - 1] === ' ' || text[stop - 1] === '\t')) stop -= 1;
  const url = text.slice(at + MARKER.length, stop);
  if (url === '' || /[ \t\r\n\f\v"'`]/.test(url) || url.includes('*/')) return null;
  return { cut: at - opener[0].length, url };
}

// The file a reference names inside the build, or null. `url` holds the bytes of the file as latin1.
function referenced(root, from, url) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) return null;
  let name = Buffer.from(url.split(/[?#]/)[0], 'latin1').toString('utf8');
  try { name = decodeURIComponent(name); } catch (_) { /* a name with a bare % is taken as written */ }
  return name.startsWith('/') ? path.join(root, name) : path.resolve(path.dirname(from), name);
}

function replaceFile(file, bytes) {
  const temporary = `${file}.ui-source-maps-${process.pid}`;
  try {
    const { mode } = fs.statSync(file);
    fs.writeFileSync(temporary, bytes, { mode, flag: 'wx' });
    fs.renameSync(temporary, file);
  } catch (e) {
    try { fs.unlinkSync(temporary); } catch (_) { /* it was never written */ }
    throw e;
  }
}

// Takes the maps out of one build directory. Returns {files, bytes}: the maps removed and everything the build lost.
function stripBuild(dir, problem) {
  const root = path.resolve(dir);
  const present = new Set();
  walk(root, present, problem);
  const lost = { files: 0, bytes: 0 };
  const maps = new Map(); // file -> whether it is a source map that was removed
  const removeMap = (file) => {
    if (maps.has(file)) return maps.get(file);
    let gone = false;
    try {
      const bytes = fs.readFileSync(file);
      if (isSourceMap(bytes.toString('utf8'))) {
        fs.unlinkSync(file);
        lost.files += 1;
        lost.bytes += bytes.length;
        gone = true;
      }
    } catch (e) {
      problem('remove', file, e);
    }
    maps.set(file, gone);
    return gone;
  };
  for (const file of [...present].sort()) {
    const extension = path.extname(file).toLowerCase();
    if (!SCRIPT_EXTENSIONS.has(extension)) continue;
    if (present.has(`${file}.map`)) removeMap(`${file}.map`);
    let bytes;
    try {
      bytes = fs.readFileSync(file);
    } catch (e) {
      problem('read', file, e);
      continue;
    }
    // latin1 maps every byte to one character, so an offset in the text is an offset in the file.
    const comment = referenceComment(bytes.toString('latin1'), extension === '.css');
    if (comment === null) continue;
    let drop = /^data:/i.test(comment.url);
    if (!drop) {
      const target = referenced(root, file, comment.url);
      if (target !== null && present.has(target)) drop = removeMap(target);
    }
    if (!drop) continue;
    try {
      replaceFile(file, bytes.subarray(0, comment.cut));
      lost.bytes += bytes.length - comment.cut;
    } catch (e) {
      problem('rewrite', file, e);
    }
  }
  return lost;
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

class UsageError extends Error {}

function switchedOff(rel) {
  const file = uiRoot.configFile(process.cwd(), rel);
  if (!fs.existsSync(file)) return false;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new UsageError(`config: ${rel} is unreadable: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new UsageError(`config: ${rel} must be a JSON object`);
  if (raw[SWITCH_KEY] === undefined) return false;
  const complaint = switchError(rel, raw[SWITCH_KEY]);
  if (complaint !== null) throw new UsageError(complaint);
  return raw[SWITCH_KEY] === false;
}

// A symbolic link in the place of the build directory is not followed either.
function isBuild(dir) {
  try { return fs.lstatSync(dir).isDirectory(); } catch (_) { return false; }
}

function main(argv) {
  let label = 'ui-source-maps';
  try {
    const options = {};
    const dirs = [];
    for (let i = 0; i < argv.length; i += 1) {
      if (argv[i] === '--config' || argv[i] === '--label') {
        options[argv[i].slice(2)] = argv[i + 1];
        i += 1;
      } else dirs.push(argv[i]);
    }
    if (!LAYER_CONFIGS.includes(options.config) || !options.label || dirs.length === 0) {
      throw new UsageError(`usage: ui-source-maps.cjs --config ${LAYER_CONFIGS.join('|')} --label <job> <build directory>...`);
    }
    label = options.label;
    if (!switchedOff(options.config)) return;
    const builds = dirs.filter(isBuild);
    if (builds.length === 0) return;
    const problem = (what, file, e) => {
      process.stderr.write(`${label}: source maps: could not ${what} ${path.relative(process.cwd(), file)}: ${e.message}; the build is stored as it stands, and this does not change the exit status of the job\n`);
    };
    let files = 0;
    let bytes = 0;
    for (const dir of builds) {
      try {
        const lost = stripBuild(dir, problem);
        files += lost.files;
        bytes += lost.bytes;
      } catch (e) {
        problem('finish with', path.resolve(dir), e);
      }
    }
    process.stdout.write(`${label}: source maps left out of the Storybook build: ${files} files, ${(bytes / 1048576).toFixed(1)} MB\n`);
  } catch (e) {
    if (!(e instanceof UsageError) && e.name !== 'UsageError') throw e;
    process.stderr.write(`${label}: ${e.message}\n`);
    process.exitCode = 2;
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { SWITCH_KEY, WEB_CONFIG, RN_CONFIG, LAYER_CONFIGS, switchError, keyedSettings, holdsNoOtherKey, withoutSwitchChanges, referenceComment, stripBuild };
