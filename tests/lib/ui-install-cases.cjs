// tests/lib/ui-install-cases.cjs — the install-step cases shared by tests/ui-web-ci.test.sh and tests/ui-rn-ci.test.sh
// (facts UI-WEB-42..44, UI-RN-48..50). The screenshot job body has an `install` mode that runs only the dependency
// install and the pinned-tool install in the current directory; here it runs in a scratch directory with stand-ins for
// npm, pnpm and yarn that record their argv, so the case is fast and needs no network. Node core only; the shell is
// sh, as in the job.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

// cfg: { check, eq, tmp, put, script, label ('ui-web-screenshots'), envVar ('UI_WEB_INSTALL'), facts: {lock, override,
//        pinned}, packages (the pinned package list, in order, as `name@version`), table (the README table), body }
function installCases(cfg) {
  const { check, eq, tmp, put } = cfg;
  const { lock, override, pinned, overrideTools } = cfg.facts;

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
  const npmTools = `npm install --no-save --no-audit --no-fund ${cfg.packages.join(' ')}`;
  const addTools = (pm, flag) => `${pm} add -D ${flag ? `${flag} ` : ''}${cfg.packages.join(' ')}`;
  const LOCKS = 'package-lock.json pnpm-lock.yaml yarn.lock';

  // each lockfile picks its tool with the frozen flag (the lockfile is never rewritten)
  let r = install(['package.json', 'package-lock.json']);
  eq(`${lock} package-lock.json runs npm ci, then the pinned tools with npm`, `npm ci --no-audit --no-fund\n${npmTools}`, r.calls);
  eq(`${lock} package-lock.json installs no package manager (exit)`, 0, r.status);
  r = install(['package.json', 'pnpm-lock.yaml']);
  eq(`${lock} ${pinned} pnpm-lock.yaml installs pnpm at the table version, runs the frozen install, then pnpm add -D`,
    `npm install --global --no-audit --no-fund pnpm@${v('pnpm')}\npnpm install --frozen-lockfile\n${addTools('pnpm')}`, r.calls);
  r = install(['package.json', 'yarn.lock']);
  eq(`${lock} ${pinned} yarn.lock installs Yarn at the table version, runs the frozen install, then yarn add -D`,
    `npm install --global --no-audit --no-fund yarn@${v('Yarn')}\nyarn install --frozen-lockfile\n${addTools('yarn', '-W')}`, r.calls);
  // pnpm refuses -w outside a workspace and a plain add inside some workspace roots, so the flag follows pnpm-workspace.yaml
  r = install(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);
  eq(`${pinned} pnpm with a pnpm-workspace.yaml adds with -w`, `npm install --global --no-audit --no-fund pnpm@${v('pnpm')}\npnpm install --frozen-lockfile\n${addTools('pnpm', '-w')}`, r.calls);
  r = install(['package.json', 'pnpm-lock.yaml']);
  check(`${pinned} pnpm without a pnpm-workspace.yaml never passes -w`, !/ -w /.test(r.calls), r.calls);
  r = install(['package.json', 'yarn.lock', 'pnpm-workspace.yaml']);
  check(`${pinned} yarn always passes -W, whatever else is in the directory`, r.calls.endsWith(addTools('yarn', '-W')), r.calls);
  r = install(['pnpm-lock.yaml']);
  eq(`${lock} a lockfile alone, without package.json, is enough to choose the tool`, true, r.calls.startsWith('npm install --global'));

  // the unfixed behaviour must not come back: a pnpm project never gets a bare npm install
  r = install(['package.json', 'pnpm-lock.yaml']);
  check(`${lock} a pnpm-lock.yaml project never runs npm install without --global or npm ci`, !/^npm install --no-audit --no-fund$/m.test(r.calls) && !/^npm ci/m.test(r.calls), r.calls);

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

  // the override replaces the whole install and wins over every lockfile state; the pinned tools go on with the manager of the
  // ONE lockfile present (quiet lookup, no package manager installed), npm only for none or several
  const OVERRIDE = 'echo custom-install >> "$STUB_LOG"';
  for (const [what, files, tools] of [
    ['a pnpm lockfile', ['package.json', 'pnpm-lock.yaml'], addTools('pnpm')],
    ['a pnpm lockfile and a workspace file', ['pnpm-lock.yaml', 'pnpm-workspace.yaml'], addTools('pnpm', '-w')],
    ['a yarn lockfile', ['package.json', 'yarn.lock'], addTools('yarn', '-W')],
    ['an npm lockfile', ['package.json', 'package-lock.json'], npmTools],
    ['two lockfiles', ['package-lock.json', 'yarn.lock'], npmTools],
    ['no lockfile', ['package.json'], npmTools],
    ['an empty directory', [], npmTools],
  ]) {
    r = install(files, { [cfg.envVar]: OVERRIDE });
    eq(`${override} ${overrideTools} ${cfg.envVar} wins with ${what}: its command, then the pinned tools with the manager of the one lockfile, no package manager installed`, `custom-install\n${tools}`, r.calls);
    eq(`${override} ${overrideTools} ${cfg.envVar} wins with ${what} (exit)`, 0, r.status);
  }
  r = install(['package.json', 'package-lock.json', 'pnpm-lock.yaml'], { [cfg.envVar]: '' });
  eq(`${override} an empty ${cfg.envVar} is not set: the two-lockfile refusal applies`, 2, r.status);

  // the pinned list and the recorded package-manager versions
  check(`${pinned} the pinned packages are the recorded versions`, cfg.packages.every((p) => /^[a-z-]+@[0-9]+\.[0-9]+\.[0-9]+$/.test(p)), cfg.packages.join(' '));
  for (const [tool, constant] of [['pnpm', 'PNPM_VERSION'], ['Yarn', 'YARN_VERSION']]) {
    check(`${cfg.facts.table} ${tool} has one exact version in the table, never a range or latest`, /^[0-9]+\.[0-9]+\.[0-9]+$/.test(v(tool)), v(tool));
    check(`${cfg.facts.table} the job body holds the table's ${tool} version`, cfg.body.includes(`${constant}=${v(tool)}\n`));
  }
  check(`${cfg.facts.table} the recorded Yarn is a 1.x release (the one whose flag is --frozen-lockfile)`, /^1\./.test(v('Yarn')), v('Yarn'));
  check(`${cfg.facts.table} the job body never installs a package manager at latest`, !/@latest|@\*/.test(cfg.body.replace(/^\s*#.*$/gm, '')));
}

module.exports = { installCases };
