// tests/lib/ui-install-cases.cjs — the install-step cases shared by tests/ui-web-ci.test.sh and tests/ui-rn-ci.test.sh
// (facts UI-WEB-42..44, UI-RN-48..50). The screenshot job body has an `install` mode that runs only the dependency
// install in the current directory; here it runs in a scratch directory with stand-ins for npm, pnpm and yarn that
// record their argv, so the case is fast and needs no network. The only install the job runs is the consumer's lockfile
// install: no package manager is installed, nothing is added on top of the tree. Node core only; the shell is sh, as
// in the job.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

// cfg: { check, eq, tmp, put, script, label ('ui-web-screenshots'), envVar ('UI_WEB_INSTALL'), facts: {lock, override,
//        pinned}, table (the README table), body }
function installCases(cfg) {
  const { check, eq, tmp, put } = cfg;
  const { lock, override, pinned } = cfg.facts;

  // The stand-ins live outside the scratch project so they are never seen as project files.
  const bin = tmp('ui-install-bin');
  for (const name of ['npm', 'pnpm', 'yarn']) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\n`, { mode: 0o755 });
  }

  function install(files, env) {
    const dir = tmp('ui-install-project');
    for (const f of files) put(dir, f, f === 'package.json' ? '{}' : '');
    const log = path.join(dir, '..', `${path.basename(dir)}.log`);
    const r = cp.spawnSync('sh', [cfg.script, 'install'], {
      cwd: dir, encoding: 'utf8',
      env: Object.assign({}, process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log }, env || {}),
    });
    const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '';
    fs.rmSync(log, { force: true });
    return { status: r.status, stderr: r.stderr, calls };
  }

  const v = (name) => cfg.table[name];
  const LOCKS = 'package-lock.json pnpm-lock.yaml yarn.lock';
  // Nothing but the lockfile install may ever run: no tool, no package manager, nothing added on top of the tree.
  const NO_TOOL_INSTALL = /\bnpm install|--global|--no-save|(?:pnpm|yarn) add/;

  // each lockfile picks its tool with the frozen flag (the lockfile is never rewritten), and nothing else runs
  let r = install(['package.json', 'package-lock.json']);
  eq(`${lock} package-lock.json runs npm ci and nothing else`, 'npm ci --no-audit --no-fund', r.calls);
  eq(`${lock} package-lock.json (exit)`, 0, r.status);
  r = install(['package.json', 'pnpm-lock.yaml']);
  eq(`${lock} ${pinned} pnpm-lock.yaml runs the frozen pnpm install and nothing else: pnpm is in the image`, 'pnpm install --frozen-lockfile', r.calls);
  r = install(['package.json', 'yarn.lock']);
  eq(`${lock} ${pinned} yarn.lock runs the frozen Yarn install and nothing else: Yarn is in the image`, 'yarn install --frozen-lockfile', r.calls);
  r = install(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);
  eq(`${pinned} a pnpm workspace changes nothing: no pnpm add -w`, 'pnpm install --frozen-lockfile', r.calls);
  r = install(['pnpm-lock.yaml']);
  eq(`${lock} a lockfile alone, without package.json, is enough to choose the tool`, 'pnpm install --frozen-lockfile', r.calls);
  for (const files of [['package.json', 'package-lock.json'], ['package.json', 'pnpm-lock.yaml'], ['package.json', 'yarn.lock'], ['package.json', 'yarn.lock', 'pnpm-workspace.yaml']]) {
    check(`${pinned} ${files.slice(1).join(' ')}: no tool, package manager or Storybook is installed or added`, !NO_TOOL_INSTALL.test(install(files).calls));
  }

  // refusals: exit 2, nothing installed, the message names the files
  r = install(['package.json', 'package-lock.json', 'pnpm-lock.yaml']);
  eq(`${lock} two lockfiles are a refusal (exit)`, 2, r.status);
  check(`${lock} two lockfiles: the message names both files`, r.stderr.includes('package-lock.json pnpm-lock.yaml') && r.stderr.includes(cfg.label), r.stderr);
  eq(`${lock} two lockfiles run nothing`, '', r.calls);
  r = install(['pnpm-lock.yaml', 'yarn.lock']);
  check(`${lock} pnpm and yarn lockfiles together are a refusal naming both`, r.status === 2 && r.stderr.includes('pnpm-lock.yaml yarn.lock') && r.calls === '', r.stderr);
  r = install(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']);
  check(`${lock} three lockfiles are a refusal naming all three`, r.status === 2 && r.stderr.includes(LOCKS) && r.calls === '', r.stderr);
  r = install(['package.json']);
  eq(`${lock} a package.json without a lockfile is the none case (exit)`, 2, r.status);
  check(`${lock} none: the message names the three lockfiles looked for`, LOCKS.split(' ').every((f) => r.stderr.includes(f)), r.stderr);
  eq(`${lock} none: no unlocked install runs`, '', r.calls);
  r = install([]);
  eq(`${lock} an empty directory is the none case (exit)`, 2, r.status);
  check(`${lock} the refusal names the override variable`, r.stderr.includes(cfg.envVar), r.stderr);

  // the override replaces the whole install and wins over every lockfile state; nothing runs after it
  const OVERRIDE = 'echo custom-install >> "$STUB_LOG"';
  for (const [what, files] of [
    ['a pnpm lockfile', ['package.json', 'pnpm-lock.yaml']],
    ['a pnpm lockfile and a workspace file', ['pnpm-lock.yaml', 'pnpm-workspace.yaml']],
    ['a yarn lockfile', ['package.json', 'yarn.lock']],
    ['an npm lockfile', ['package.json', 'package-lock.json']],
    ['two lockfiles', ['package-lock.json', 'yarn.lock']],
    ['no lockfile', ['package.json']],
    ['an empty directory', []],
  ]) {
    r = install(files, { [cfg.envVar]: OVERRIDE });
    eq(`${override} ${cfg.envVar} wins with ${what}: its command and nothing else, no package manager and no tool installed`, 'custom-install', r.calls);
    eq(`${override} ${cfg.envVar} wins with ${what} (exit)`, 0, r.status);
  }
  r = install(['package.json', 'package-lock.json', 'pnpm-lock.yaml'], { [cfg.envVar]: '' });
  eq(`${override} an empty ${cfg.envVar} is not set: the two-lockfile refusal applies`, 2, r.status);

  // the recorded package-manager versions are the image's (Dockerfile test); the job body holds none and installs no tool
  for (const tool of ['pnpm', 'Yarn']) {
    check(`${cfg.facts.table} ${tool} has one exact version in the table, never a range or latest`, /^[0-9]+\.[0-9]+\.[0-9]+$/.test(v(tool)), v(tool));
  }
  check(`${cfg.facts.table} the recorded Yarn is a 1.x release (the one whose flag is --frozen-lockfile)`, /^1\./.test(v('Yarn')), v('Yarn'));
  const code = cfg.body.replace(/^\s*#.*$/gm, '');
  check(`${pinned} the job body holds no npm install, pnpm add, yarn add, --global or --no-save`, !/\bnpm install|pnpm add|yarn add|--global|--no-save/.test(code), code);
  check(`${pinned} the job body holds no version of Storybook, pnpm or Yarn`, !/(?:STORYBOOK|PNPM|YARN|REACT_NATIVE_WEB)_VERSION/.test(code));
}

module.exports = { installCases };
