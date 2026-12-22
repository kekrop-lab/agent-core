// ui-root.cjs — the one module of the UI layers that turns a starting directory into the application root and the
// repository root (the UI-ROOT facts). Not a command: it is required, never run, like ui-files.cjs. Node core only.
//
// Owns: asking the shared reader of `.claude/project-layout.json` (tooling/project-layout.cjs) for the two directories,
// turning its LayoutError into the UsageError every script already maps to exit 2 (UI-ROOT-13), the path of a
// `.claude/` configuration file (always below the repository root, UI-ROOT-1), the usage error for a configured path
// that repeats the application root (UI-ROOT-6), and the rule for a path argument of a command (UI-ROOT-5).
//
// Deliberately NOT here: parsing the layout file (project-layout.cjs is the one parser) and any script's own
// configuration keys. Every script resolves its `root` once at its command line entry and keeps the meaning it always
// had ("the directory the sources lie in"): that directory is now the application root, and only the lookups of a
// `.claude/` file, of git and of the layout file itself use the repository root.
//
// A project without the layout file (or with `.`) gets the starting directory for both roots, unchanged, so nothing
// below changes a byte of its output (UI-ROOT-2). The shared reader is loaded only when a layout file exists, so such a project
// does not even need it installed.
//
// API
//   resolveRoots(startDir)               -> {repoRoot, appRoot, value}; throws UsageError for a layout file the reader refuses
//   appRootOf(startDir)                  -> the application root of a starting directory
//   repoRootOf(root)                     -> the repository root of an application root (or of any directory of the work tree)
//   configFile(root, rel)                -> absolute path of the `.claude/` file `rel`, below the repository root
//   checkConfiguredPath(root, file, key, rel)
//                                        throws UsageError when `rel` repeats the application root (UI-ROOT-6)
//   argPath(root, p, plainBase)          -> absolute path of a path argument (UI-ROOT-5)
//   packageLookupDir()                   -> where the node_modules of the project are looked up from
//   projectPackage(name, from, how)      -> the module of a package, found from the file `from` or else from there (UI-ROOT-8)
//   dirPath(root, p, plainBase)          -> absolute path of a directory a command writes or of the Storybook build it reads (UI-ROOT-5)
//   argRef(root, p)                      -> the same path as typed, or absolute when it is read from the application root
//   LAYOUT_FILE                          the layout file below the repository root

'use strict';

const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const { UsageError } = require('./ui-entities.cjs');

// The path of the file below the repository root; the shared reader exports the same text, and a test holds the two equal.
const LAYOUT_FILE = '.claude/project-layout.json';

// Whether a layout file exists in the directory or in any of its ancestors. The reader searches only up to the first directory
// that holds `.git`, so this is a superset of what it would find: a stray file above the work tree only makes the reader load,
// and the reader then ignores it.
function layoutFileNear(dir) {
  for (let d = dir; ; ) {
    if (fs.existsSync(path.join(d, ...LAYOUT_FILE.split('/')))) return true;
    const up = path.dirname(d);
    if (up === d) return false;
    d = up;
  }
}

// A layout file the shared reader refuses, or an `appRoot` directory that does not exist, ends the run with the
// message of the reader (it names the file, the key and the fix); the script never continues with the repository root.
function resolveRoots(startDir) {
  const start = path.resolve(startDir);
  // No layout file: both roots are the starting directory, as the reader returns them, and nothing is loaded (UI-ROOT-2).
  if (!layoutFileNear(start)) return { repoRoot: start, appRoot: start, value: '.' };
  const layout = require('../../../tooling/project-layout.cjs');
  try {
    return layout.resolve(start);
  } catch (e) {
    if (e instanceof layout.LayoutError) throw new UsageError(e.message);
    throw e;
  }
}

// A starting directory that is no directory is returned as it is, so the caller's own "--root is not a directory"
// usage error stays what it was.
function appRootOf(startDir) {
  let isDir = false;
  try { isDir = fs.statSync(startDir).isDirectory(); } catch (_) { isDir = false; }
  return isDir ? resolveRoots(startDir).appRoot : startDir;
}

function repoRootOf(root) {
  return resolveRoots(root).repoRoot;
}

function configFile(root, rel) {
  return path.join(repoRootOf(root), ...rel.split('/'));
}

function exists(p) {
  try { fs.statSync(p); return true; } catch (_) { return false; }
}

// UI-ROOT-6: with `appRoot` `app`, the path `app/src` of a `.claude/ui-*.json` file that is absent as `app/app/src` and
// present as `app/src` was written by a project that worked around the missing setting; read below the application
// root it would be an empty and green result, so it is a usage error. A path that exists below the application root is
// never judged by this rule, and a path absent in both places is judged as before. `rel` is a normalized
// relative path with `/`; `file` is the configuration file as written in messages.
function checkConfiguredPath(root, file, key, rel) {
  const r = resolveRoots(root);
  if (r.value === '.') return;
  if (rel !== r.value && !rel.startsWith(`${r.value}/`)) return;
  const parts = rel.split('/');
  if (exists(path.join(r.appRoot, ...parts))) return;
  if (!exists(path.join(r.repoRoot, ...parts))) return;
  const fixed = rel === r.value ? '.' : rel.slice(r.value.length + 1);
  throw new UsageError(`config: key "${key}" in ${file} has the path ${JSON.stringify(rel)}, which starts with the application root ${JSON.stringify(r.value)} ("appRoot" of ${LAYOUT_FILE}); paths of the .claude/ui-*.json files are relative to the application root, so write ${JSON.stringify(fixed)}, without the "${r.value}/" prefix`);
}

// UI-ROOT-5: a path argument that exists when resolved from the working directory is taken as written; otherwise it
// is resolved from the application root, which is also where one that exists from neither is taken (a missing input then
// gives the command's usual error naming the same path from either directory, an output is created in one place). Only a project with a layout file takes the second step, so a
// project without one resolves every argument exactly as before (UI-ROOT-2).
// `plainBase` is the directory a project without a layout file resolves a relative path from (the working directory
// unless a command always resolved it from its --root).
function argPath(root, p, plainBase = process.cwd()) {
  const plain = path.resolve(plainBase, p);
  if (path.isAbsolute(p)) return plain;
  let r;
  try { r = resolveRoots(root); } catch (_) { return plain; }
  if (r.value === '.') return plain;
  const asWritten = path.resolve(p);
  if (exists(asWritten)) return asWritten;
  // Neither exists: the application root decides, so a missing input names the same path and an output that is to be
  // created lands in the same place, whichever directory the command was started in.
  return path.resolve(r.appRoot, p);
}

// UI-ROOT-5: a directory that a command writes and the Storybook build it reads, given or by default, come from the working directory
// whatever exists elsewhere, so a job started in the repository root finds and leaves its `storybook-static` and `ui-board` there. Only a
// project with a layout file takes this step; without one the directory is resolved from `plainBase`, as it always was.
function dirPath(root, p, plainBase = process.cwd()) {
  const plain = path.resolve(plainBase, p);
  if (path.isAbsolute(p)) return plain;
  let r;
  try { r = resolveRoots(root); } catch (_) { return plain; }
  return r.value === '.' ? plain : path.resolve(p);
}

// The same decision, for a command that prints and opens the path exactly as it was typed: the text is returned unchanged
// unless it has to be read from the application root, so the messages of a project without a layout file keep their bytes.
function argRef(root, p) {
  const abs = argPath(root, p);
  return abs === path.resolve(p) ? p : abs;
}

// The directory a package of the project (playwright, axe) is looked up from: the application root of the working directory,
// which holds its node_modules. A layout file that cannot be used is reported by the command's own entry, not here.
function packageLookupDir() {
  try { return appRootOf(process.cwd()); } catch (_) { return process.cwd(); }
}

// A package that a shared configuration names (UI-ROOT-8): looked up the ordinary way, from the file `from`, and then from the application root,
// which alone holds the node_modules of a project whose package lies below the repository root. It is loaded through the CommonJS loader, whose
// cache an `import` of a CommonJS package shares, so the object is the one the project gets by its own import and ESLint accepts a plugin that
// both register. A package that is in neither place is an error that names it and says how to install it (`how`); any other failure is its own.
function projectPackage(name, from, how) {
  const places = [from, path.join(packageLookupDir(), 'package.json')];
  for (const place of places) {
    const load = createRequire(place);
    let file;
    try { file = load.resolve(name); } catch (e) {
      if (e.code === 'MODULE_NOT_FOUND') continue;
      throw e;
    }
    return load(file);
  }
  throw new Error(`the package "${name}" is not installed (looked from ${path.dirname(places[0])} and from ${path.dirname(places[1])}); ${how}`);
}

module.exports = { projectPackage, packageLookupDir, LAYOUT_FILE, resolveRoots, appRootOf, repoRootOf, configFile, checkConfiguredPath, argPath, dirPath, argRef };
