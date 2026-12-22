#!/usr/bin/env node
// ui-rn-lint.cjs — runs ESLint over the files the rules of the layer apply to (facts UI-RN-10, UI-RN-28, UI-RN-56):
// every `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` under the `style` directory of
// `.claude/ui-react-native.json`, under every `components` directory of `.claude/ui-linkage.json` and in the
// `design/` subfolder of every entity, and every `.tsx`/`.jsx` file in the folder of a screen or layout entity.
// It only picks the files and starts ESLint; every rule is in the shipped config, eslint.config.cjs.
//
//   node ui-rn-lint.cjs [--root <dir>] [run | globs]
//   run    (default) ESLint over those files, with the project's own ESLint config when the root has one (it
//          should include the shipped config) and the shipped config otherwise
//   globs  print the file globs, one per line
// Exit: 0 clean; 1 findings (ESLint's own report on stdout) or ESLint could not run; 2 usage error or bad config.
// ESLint is not a dependency of the script: the job installs the versions of the table in the layer's README.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { UsageError } = require('../../ui/tooling/ui-linkage.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { ConfigError, styleGlobs, screenGlobs } = require('./ui-rn-config.cjs');

// Every file the rules apply to: the style files, which include the stylesheets that hold layout only (UI-RN-10,
// UI-RN-59), and the screen components (UI-RN-56), once each.
function lintGlobs(root) {
  return [...new Set([...styleGlobs(root), ...screenGlobs(root).files])];
}

const PROJECT_CONFIGS = ['eslint.config.js', 'eslint.config.cjs', 'eslint.config.mjs', 'eslint.config.ts', 'eslint.config.mts', 'eslint.config.cts'];

function hasProjectConfig(root) {
  return PROJECT_CONFIGS.some((n) => fs.existsSync(path.join(root, n)));
}

// Node runs the package's own bin file, so no shell is involved and a path with a space (a Windows user
// directory) stays one argument. The package is looked up from the project root first.
function eslintBin(root) {
  let pkgFile;
  try {
    pkgFile = require.resolve('eslint/package.json', { paths: [root, __dirname] });
  } catch (_) {
    return null;
  }
  const bin = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).bin;
  return path.join(path.dirname(pkgFile), typeof bin === 'string' ? bin : bin.eslint);
}

function run(root) {
  const bin = eslintBin(root);
  if (bin === null) {
    process.stderr.write('ui-rn-lint: ESLint is not installed; install the versions of the table in .claude/stack/ui-react-native/README.md\n');
    return 1;
  }
  const args = [bin];
  if (!hasProjectConfig(root)) args.push('--config', path.join(__dirname, 'eslint.config.cjs'));
  // A style or component directory that does not exist yet is not an error.
  args.push('--no-error-on-unmatched-pattern', ...lintGlobs(root));
  const r = cp.spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (r.error) {
    process.stderr.write(`ui-rn-lint: ESLint could not run: ${r.error.message}\n`);
    return 1;
  }
  // ESLint exits 1 when it found problems (a parse error included) and 2 for a bad invocation or config.
  if (r.status === 0) return 0;
  if (r.status !== 1) process.stderr.write(`ui-rn-lint: ESLint could not run (exit ${r.status}); install the versions of the table in .claude/stack/ui-react-native/README.md\n`);
  return 1;
}

function main() {
  try {
    let root = process.cwd();
    const positional = [];
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--root') {
        if (i + 1 >= argv.length) throw new UsageError('option --root needs a directory');
        root = path.resolve(argv[++i]);
      } else if (argv[i].startsWith('-')) {
        throw new UsageError(`unknown option ${argv[i]}`);
      } else {
        positional.push(argv[i]);
      }
    }
    const command = positional.length === 0 ? 'run' : positional[0];
    if (positional.length > 1 || (command !== 'run' && command !== 'globs')) {
      throw new UsageError(`expected one command (run or globs), got ${JSON.stringify(positional.join(' '))}`);
    }
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(root)} is not a directory`);
    // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
    root = uiRoot.appRootOf(root);
    if (command === 'globs') {
      process.stdout.write(lintGlobs(root).join('\n') + '\n');
      process.exitCode = 0;
    } else {
      process.exitCode = run(root);
    }
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`ui-rn-lint: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { hasProjectConfig };
