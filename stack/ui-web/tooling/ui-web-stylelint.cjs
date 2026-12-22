#!/usr/bin/env node
// ui-web-stylelint.cjs — runs stylelint over the CSS the Designer's rules apply to (facts UI-WEB-13):
// every `*.css` under the `style` directory of `.claude/ui-web.json` and under every `components`
// directory and in the `design/` subfolder of every entity (ui-entities.cjs; a directory of the old layout is exit 2, UI-WEB-119). It picks the files and starts stylelint, whose rules are all in
// the shipped config, stylelint.config.cjs; then it runs the class-ownership check of
// ui-web-class-ownership.cjs (facts UI-WEB-74..82 and the tag rules UI-WEB-552..556), which stylelint's built-in rules cannot express.
//
//   node ui-web-stylelint.cjs [--root <dir>] [run | globs]
//   run    (default) stylelint over those files, with the project's own stylelint config when the root has
//          one (it should extend the shipped config) and the shipped config otherwise, then the
//          class-ownership check (both always run, so one run reports both kinds of finding)
//   globs  print the file globs, one per line
// Exit: 0 clean; 1 findings (stylelint's own report and the ownership lines on stdout) or stylelint could not run; 2 usage error
// or bad config. Stylelint is not a dependency of the script: the job installs the version of the table
// in the layer's README.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { loadConfig: loadLinkageConfig, UsageError } = require('../../ui/tooling/ui-linkage.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { discover } = require('../../ui/tooling/ui-entities.cjs');
const { ConfigError, loadConfig } = require('./ui-web-config.cjs');
const ownership = require('./ui-web-class-ownership.cjs');

const PROJECT_CONFIGS = [
  'stylelint.config.js', 'stylelint.config.cjs', 'stylelint.config.mjs',
  '.stylelintrc', '.stylelintrc.json', '.stylelintrc.yaml', '.stylelintrc.yml',
  '.stylelintrc.js', '.stylelintrc.cjs', '.stylelintrc.mjs',
];

function globs(root) {
  // The stylesheets of every entity are linted (UI-WEB-13), those of blocks, screens and layouts for layout properties only
  // (the shipped config, UI-WEB-117); they lie outside the style layer.
  const entityDirs = discover(root).entries.map((e) => `${e.path}/design`);
  const dirs = [loadConfig(root).style, ...loadLinkageConfig(root).components, ...entityDirs];
  return [...new Set(dirs)].map((d) => (d === '.' ? '**/*.css' : `${d}/**/*.css`));
}

function hasProjectConfig(root) {
  if (PROJECT_CONFIGS.some((n) => fs.existsSync(path.join(root, n)))) return true;
  try {
    return 'stylelint' in JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch (_) {
    return false;
  }
}

// The stylelint command line: Node runs the package's own bin file, so no shell is involved and a path with a
// space (a Windows user directory) stays one argument. The package is looked up from the project root first.
function stylelintBin(root) {
  let pkgFile;
  try {
    pkgFile = require.resolve('stylelint/package.json', { paths: [root, __dirname] });
  } catch (_) {
    return null;
  }
  const bin = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).bin;
  return path.join(path.dirname(pkgFile), typeof bin === 'string' ? bin : bin.stylelint);
}

function runStylelint(root) {
  const bin = stylelintBin(root);
  if (bin === null) {
    process.stderr.write('ui-web-stylelint: stylelint is not installed; install the version of the table in .claude/stack/ui-web/README.md\n');
    return 1;
  }
  const args = [bin];
  if (!hasProjectConfig(root)) args.push('--config', path.join(__dirname, 'stylelint.config.cjs'));
  // A style layer or component directory that does not exist yet is not an error.
  args.push('--allow-empty-input', ...globs(root));
  const r = cp.spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (r.error) {
    process.stderr.write(`ui-web-stylelint: stylelint could not run: ${r.error.message}\n`);
    return 1;
  }
  // Stylelint exits 2 when it found problems and other codes (64, 78) for a bad invocation or config.
  if (r.status === 0) return 0;
  if (r.status !== 2) process.stderr.write(`ui-web-stylelint: stylelint could not run (exit ${r.status}); install the version of the table in .claude/stack/ui-web/README.md\n`);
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
      process.stdout.write(globs(root).join('\n') + '\n');
      process.exitCode = 0;
    } else {
      // Both checks always run; a config error of either throws and exits 2 below.
      const lint = runStylelint(root);
      const owned = ownership.run(root);
      process.exitCode = lint === 0 && owned === 0 ? 0 : 1;
    }
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`ui-web-stylelint: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { globs, hasProjectConfig };
