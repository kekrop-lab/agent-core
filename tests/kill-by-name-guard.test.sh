#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/hooks-inventory.md):
#   TOOL-HOOKS-29  a command that terminates processes by name or image is denied in a Bash and a PowerShell call
#   TOOL-HOOKS-30  termination by an explicit PID and every unrelated command stay allowed
#   TOOL-HOOKS-31  the denial names the matched form, the right way and the reason, and never echoes the name
#   TOOL-HOOKS-32  an unreadable command: Bash allows, PowerShell denies
#   TOOL-HOOKS-35  tskill <name>, a non-PID taskkill /FI filter and Stop-Process -ProcessName are denied
#   TOOL-HOOKS-36  the rule sees through ionice, stdbuf, pkexec, busybox and su -c
#   TOOL-HOOKS-37  pkill/pgrep by parent, group, session or pidfile, and command -v / which / type, stay allowed
#   TOOL-HOOKS-38  the resolver skips shell reserved words (the git legs' cases are in tests/git-bans-guard.test.sh)
#   TOOL-HOOKS-39  a variable assigned from @(Get-Process <name> | % Id) or $(Get-Process <name>).Id is a looked-up PID
#   TOOL-HOOKS-33  the rule is the fifth leg of git-bans-guard (no extra hook process) and a kill fed by a pgrep/pidof lookup is denied
#   TOOL-PSG-1     git-bans-guard's rules, the kill leg included, apply to a PowerShell call
#   TOOL-HOOKS-7   (Bash fail-open direction, shared with the sibling guards)
#   TOOL-PS-6      (PowerShell deny of a command that cannot be analysed)
# ---------------------------------------------------------------------------
# Oracle for the kill-by-name leg of tooling/hooks/git-bans-guard.cjs (Task #1232) and its rules
# library tooling/hooks/kill-by-name-rules.cjs. Every case runs the REAL hook as a subprocess, the
# way Claude Code does, against the WORKING TREE copy: allow = empty stdout, deny = a JSON body with
# "permissionDecision":"deny". The image and process names in the cases are made-up (`zzimg.exe`,
# `zzproc`) so the message check can prove the hook never echoes a name from the command.
#
# Mutation proof, in this file: for each matcher the rule is broken in a COPY of the hooks
# directory (one targeted text replacement, asserted to have changed the file) and the cases of
# that form must turn red; one over-eager mutation (every `kill` denied) must turn the PID cases
# red. A mutation that changes nothing, or leaves its cases green, fails the file.
#
# No scratch repository or network is needed; the rule-hit journal is pointed at a scratch
# directory. It lives at the repository root outside every vendored layer and is picked up by the
# core CI test group. Needs node.
#
# Usage: sh tests/kill-by-name-guard.test.sh
# Exit: 0 and one OK line on a clean run; every failed case listed, non-zero exit otherwise.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

[ -f "$REPO_ROOT/tooling/hooks/kill-by-name-rules.cjs" ] || { echo "ERROR: kill-by-name-rules.cjs not found under $REPO_ROOT/tooling/hooks" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/kill-by-name-guard-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

KBN_TEST_REPO_ROOT="$REPO_ROOT" \
KBN_TEST_WORK_DIR="$WORK_DIR" \
node - <<'NODE'
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const repo = process.env.KBN_TEST_REPO_ROOT;
const { readText } = require(path.join(repo, 'tests', 'lib', 'read-text.cjs'));
const work = process.env.KBN_TEST_WORK_DIR;
const failures = [];
let checks = 0;

// A copy of tooling/ (hooks + the journal the hook requires), so a mutation never touches the tree.
function copyHooks(name) {
  const dest = path.join(work, name);
  fs.mkdirSync(path.join(dest, 'hooks'), { recursive: true });
  for (const f of fs.readdirSync(path.join(repo, 'tooling', 'hooks'))) {
    fs.copyFileSync(path.join(repo, 'tooling', 'hooks', f), path.join(dest, 'hooks', f));
  }
  fs.copyFileSync(path.join(repo, 'tooling', 'rule-hit-journal.cjs'), path.join(dest, 'rule-hit-journal.cjs'));
  fs.mkdirSync(path.join(dest, 'mcp-gitlab'), { recursive: true });
  fs.copyFileSync(path.join(repo, 'tooling', 'mcp-gitlab', 'bounded-log.cjs'), path.join(dest, 'mcp-gitlab', 'bounded-log.cjs'));
  return dest;
}

function runHook(hookDir, payloadText) {
  const r = spawnSync(process.execPath, [path.join(hookDir, 'hooks', 'git-bans-guard.cjs')], {
    input: payloadText,
    encoding: 'utf8',
    env: { ...process.env, RULE_HIT_JOURNAL_DIR: path.join(work, 'journal') },
    timeout: 20000,
  });
  return { stdout: r.stdout || '', stderr: r.stderr || '', status: r.status };
}

function runCase(hookDir, tool, command) {
  return runHook(hookDir, JSON.stringify({ tool_name: tool, tool_input: { command } }));
}

const isDeny = (out) => out.includes('"permissionDecision":"deny"');
function reasonOf(out) {
  try {
    return JSON.parse(out).hookSpecificOutput.permissionDecisionReason;
  } catch {
    return '';
  }
}

function check(fact, label, ok, detail) {
  checks++;
  if (!ok) failures.push(fact + ' ' + label + (detail ? ': ' + detail : ''));
}

// --- the case tables ---------------------------------------------------------------------------
const IM = 'taskkill /IM';
const FI = 'taskkill /FI IMAGENAME';
const PK = 'pkill';
const KA = 'killall';
const SPN = 'Stop-Process -Name';
const GPP = 'Get-Process | Stop-Process (no PID)';
const WM = 'wmic process where name=';
const KL = 'kill with PIDs from pgrep/pidof';

const denied = []; // { tool, cmd, form }
const D = (tool, form, cmds, group) => cmds.forEach((cmd) => denied.push({ tool, cmd, form, group }));
const allowed = []; // { tool, cmd, fact, mutate? }
const A = (tool, cmds, fact, group) => cmds.forEach((cmd) => allowed.push({ tool, cmd, fact: fact || 'TOOL-HOOKS-30', group }));
// The fact each rework case group belongs to.
const GROUP_FACT = {
  tskill: 'TOOL-HOOKS-35',
  filter: 'TOOL-HOOKS-35',
  processname: 'TOOL-HOOKS-35',
  launcher: 'TOOL-HOOKS-36',
  su: 'TOOL-HOOKS-36',
  'pid-scoped': 'TOOL-HOOKS-37',
  'command-v': 'TOOL-HOOKS-37',
  'command-v-tail': 'TOOL-HOOKS-37',
  reserved: 'TOOL-HOOKS-38',
  'ps-lookup-var': 'TOOL-HOOKS-33',
  'ps-id-list': 'TOOL-HOOKS-39',
  'ps-var': 'TOOL-HOOKS-33',
};
const TF = 'taskkill /FI without /PID';
const TS = 'tskill <name>';

// TOOL-HOOKS-29, Bash: taskkill /IM in every spelling, quoting and chaining.
D('Bash', IM, [
  'taskkill /IM zzimg.exe',
  'taskkill /F /IM zzimg.exe',
  'taskkill /F /T /IM zzimg.exe',
  'taskkill //F //IM zzimg.exe',
  'taskkill -IM zzimg.exe',
  'TASKKILL /f /im zzimg.exe',
  'taskkill.exe /F /IM zzimg.exe',
  '"taskkill" /F /IM "zzimg.exe"',
  "taskkill /F /IM 'zzimg.exe'",
  'echo start && taskkill /F /IM zzimg.exe',
  'taskkill /F /IM zzimg.exe || true',
  'sleep 1; taskkill /F /IM zzimg.exe',
  'echo x | taskkill /F /IM zzimg.exe',
  'sh -c "taskkill /F /IM zzimg.exe"',
  "bash -c 'taskkill //F //IM zzimg.exe'",
  'env FOO=1 taskkill /F /IM zzimg.exe',
  'timeout 5 taskkill /F /IM zzimg.exe',
  'eval "taskkill /F /IM zzimg.exe"',
  'echo $(taskkill /F /IM zzimg.exe)',
  'sh <<EOF\ntaskkill /F /IM zzimg.exe\nEOF',
  'cmd /c "taskkill /F /IM zzimg.exe"',
  'cmd //c taskkill //F //IM zzimg.exe',
  'powershell -Command "taskkill /F /IM zzimg.exe"',
]);
D('Bash', FI, [
  'taskkill /F /FI "IMAGENAME eq zzimg.exe"',
  'taskkill //FI "imagename eq zzimg.exe"',
  'taskkill /FI "IMAGENAME ne zzimg.exe" /F',
]);
D('Bash', PK, [
  'pkill zzproc',
  'pkill -9 -f zzproc',
  '/usr/bin/pkill zzproc',
  'sleep 1 && pkill zzproc',
  "sh -c 'pkill zzproc'",
  'sudo pkill zzproc',
  'echo "x" | pkill -f zzproc',
]);
D('Bash', KA, ['killall zzproc', 'killall -9 zzproc', 'echo a; killall zzproc', 'timeout 5 killall zzproc']);
D('Bash', WM, [
  "wmic process where name='zzimg.exe' delete",
  'wmic process where "name=\'zzimg.exe\'" call terminate',
  'wmic process where name="zzimg.exe" call terminate',
  'wmic process where "name like \'%zz%\'" delete',
]);
D('Bash', SPN, ['powershell -Command "Stop-Process -Name zzproc -Force"', 'pwsh -c "spps -Name zzproc"']);
D('Bash', GPP, ['pwsh -c "gps zzproc | spps"']);
// The Architect's addition: a kill whose PIDs come from a by-name lookup is a kill by name.
D('Bash', KL, [
  'kill $(pgrep zzproc)',
  'kill -9 $(pgrep -f zzproc)',
  'kill -9 "$(pgrep zzproc)"',
  'kill `pidof zzproc`',
  'echo ok && kill $(pgrep zzproc)',
  'pgrep zzproc | xargs kill',
  'pgrep -f zzproc | xargs -r kill -9',
  'pidof zzproc | xargs kill -TERM',
  'P=$(pgrep zzproc); kill $P',
  'P=$(pgrep zzproc) && kill -9 ${P}',
  'export P=$(pidof zzproc); kill $P',
  'sh -c "kill \\$(pgrep zzproc)"',
]);

// TOOL-HOOKS-29, PowerShell.
D('PowerShell', IM, [
  'taskkill /F /IM zzimg.exe',
  '& taskkill /F /IM zzimg.exe',
  "taskkill /F /IM 'zzimg.exe'",
  'taskkill /F /IM "zzimg.exe"',
  'TASKKILL /F /IM zzimg.exe',
  'taskkill.exe /f /im zzimg.exe',
  'taskkill /IM zzimg.exe',
  'Write-Output hi; taskkill /F /IM zzimg.exe',
  'Write-Output hi && taskkill /F /IM zzimg.exe',
  "Start-Process taskkill -ArgumentList '/F','/IM','zzimg.exe'",
  'cmd /c "taskkill /F /IM zzimg.exe"',
  'pwsh -c "taskkill /F /IM zzimg.exe"',
]);
D('PowerShell', FI, ['taskkill /FI "IMAGENAME eq zzimg.exe"', 'taskkill /F /FI "IMAGENAME eq zzimg.exe"']);
D('PowerShell', SPN, [
  'Stop-Process -Name zzproc',
  'Stop-Process -Name zzproc -Force',
  'Stop-Process -Force -Name zzproc',
  'Stop-Process -Name:zzproc',
  'stop-process -name zzproc',
  'spps -Name zzproc',
  'spps -n zzproc',
  "Stop-Process -Name 'zzproc'",
  'Stop-Process -Name zzproc,zzother',
  '$null = 1; Stop-Process -Name zzproc',
  'kill -Name zzproc',
  'Microsoft.PowerShell.Management\\Stop-Process -Name zzproc',
  'pwsh -c "spps -Name zzproc"',
]);
D('PowerShell', GPP, [
  'Get-Process zzproc | Stop-Process',
  'Get-Process zzproc | Stop-Process -Force',
  'gps zzproc | spps',
  'Get-Process -Name zzproc | Stop-Process',
  'ps zzproc | kill',
  'Get-Process zzproc | Where-Object { $_.Id -ne $PID } | Stop-Process',
  'Get-Process zzproc | ForEach-Object { Stop-Process -Id $_.Id }',
  'Stop-Process -Id (Get-Process zzproc).Id',
  'Get-Process zzproc | Stop-Process -ErrorAction SilentlyContinue',
]);
D('PowerShell', WM, [
  "wmic process where name='zzimg.exe' delete",
  'wmic process where "name=\'zzimg.exe\'" call terminate',
]);
D('PowerShell', PK, ["bash -c 'pkill zzproc'", 'pkill zzproc']);
D('PowerShell', KA, ["bash -c 'killall zzproc'", 'killall zzproc']);
D('PowerShell', KL, ["bash -c 'kill $(pgrep zzproc)'"]);

// Rework round 1. A kill after a shell reserved word (the resolver skips them).
D('Bash', PK, [
  'while true; do pkill zzproc; done',
  'if pgrep -x zzproc; then pkill zzproc; fi',
  '{ pkill zzproc; }',
  'test -f x && { pkill zzproc; }',
  'time pkill zzproc',
  'time -p pkill zzproc',
  '! pkill zzproc',
  'if true; then echo a; else pkill zzproc; fi',
], 'reserved');
D('Bash', KA, ['for i in 1 2; do killall zzproc; done'], 'reserved');
D('Bash', IM, ['if true; then taskkill /F /IM zzimg.exe; fi'], 'reserved');
D('Bash', KL, ['until false; do kill $(pgrep zzproc); done'], 'reserved');
// A pattern next to a parent/group/session/pidfile option still selects by name.
D('Bash', PK, ['pkill -P 123 zzproc', 'pkill -u me', 'pkill -9 -g 5 zzproc'], 'pid-scoped');
D('Bash', KL, ['pgrep -P 123 zzproc | xargs kill', 'kill $(pgrep -P 123 zzproc)'], 'pid-scoped');
// by-name forms: tskill, filter-only taskkill, launchers the resolver does not unwrap.
D('Bash', TS, ['tskill zzproc', 'tskill /A zzproc'], 'tskill');
D('Bash', TF, ['taskkill /FI "USERNAME eq me" /F', 'taskkill //FI "STATUS eq NOT RESPONDING"', 'taskkill /F /FI "WINDOWTITLE eq zz*"'], 'filter');
D('Bash', PK, ['ionice -c3 pkill zzproc', 'ionice -c 3 pkill zzproc', 'stdbuf -oL pkill zzproc', 'pkexec pkill zzproc', 'busybox pkill zzproc'], 'launcher');
D('Bash', KA, ['busybox killall zzproc'], 'launcher');
D('Bash', PK, ['su -c "pkill zzproc"'], 'su');
D('Bash', KA, ['su root -c "killall zzproc"'], 'su');
D('Bash', PK, ['flock /tmp/x pkill zzproc', 'flock -w 5 /tmp/x pkill zzproc', 'flock /tmp/x -c "pkill zzproc"', 'runuser -u me -- pkill zzproc', 'runuser me -c "pkill zzproc"'], 'launcher');
// `command -v` appended to a kill is two arguments, not a lookup.
D('Bash', PK, ['pkill zzproc command -v', 'echo x && pkill zzproc command -V', 'pkill command -v'], 'command-v-tail');
D('Bash', IM, ['taskkill /F /IM zzimg.exe command -v'], 'command-v-tail');
D('Bash', KA, ['killall zzproc command -V'], 'command-v-tail');
D('Bash', KL, ['kill $(pgrep zzproc) command -v'], 'command-v-tail');
// Clustered short options: the scope letter need not come first; a pattern still selects by name.
D('Bash', PK, ['pkill -fP 123 zzproc', 'pkill -f -P 123 zzproc'], 'pid-scoped');
D('Bash', KL, ['pgrep -lP 5 zzproc | xargs kill'], 'pid-scoped');
D('PowerShell', TS, ['tskill zzproc']);
D('PowerShell', TF, ['taskkill /FI "USERNAME eq me"']);
// -ProcessName is the alias of -Name.
D('PowerShell', SPN, ['Stop-Process -ProcessName zzproc', 'spps -ProcessName zzproc', 'Stop-Process -Pr zzproc', 'Stop-Process -ProcessName:zzproc', 'Stop-Process -Force -ProcessName zzproc'], 'processname');
// A looked-up PID reaches Stop-Process through the pipeline variable or a variable assigned from the lookup.
D('PowerShell', GPP, [
  'Get-Process -Name zzproc | % { Stop-Process -Id $_.Id }',
  'Get-Process zzproc | ForEach-Object { Stop-Process -Id $PSItem.Id }',
  '$p = Get-Process zzproc; Stop-Process -Id $p.Id',
  '$p = (Get-Process zzproc); Stop-Process -Id $p.Id',
  '$ids = Get-Process zzproc | Select-Object -ExpandProperty Id; Stop-Process -Id $ids',
], 'ps-lookup-var');
// A variable assigned from a by-name list of ids (TOOL-HOOKS-39).
D('PowerShell', GPP, [
  '$ids = @(Get-Process zzproc | % Id); Stop-Process -Id $ids',
  '$ids = $(Get-Process zzproc).Id; Stop-Process -Id $ids',
], 'ps-id-list');

// TOOL-HOOKS-30: every allowed form.
A('Bash', [
  'kill 1234',
  'kill -9 1234',
  'kill -TERM 1234 5678',
  'kill -s KILL 1234',
  '/bin/kill 1234',
  'taskkill /PID 1234',
  'taskkill /F /PID 1234 /T',
  'taskkill //F //PID 1234',
  'wmic process where processid=1234 delete',
  'wmic process where "processid=1234" call terminate',
  'wmic process list brief',
  'pgrep zzproc',
  'pgrep -fl zzproc',
  'pidof zzproc',
  'tasklist',
  'tasklist /FI "IMAGENAME eq zzimg.exe"',
  'tasklist | grep zzimg',
  'ps aux | grep zzproc',
  'kill $(cat pidfile)',
  'echo $(pgrep zzproc)',
  'pgrep zzproc | head -1; kill 1234',
  'pgrep zzproc && kill 1234',
  'P=$(cat pidfile); kill $P',
  'P=$(pgrep zzproc); P=1234; kill $P',
  'cmd /c "taskkill /PID 1234 /F"',
  'pwsh -c "Stop-Process -Id 1234"',
  'sleep 1',
  'ls -la',
  'git status && git log --oneline -3',
]);
// A denied word as an argument or in text is not a termination command.
A('Bash', [
  'echo pkill',
  'echo "taskkill /F /IM zzimg.exe"',
  "echo 'killall zzproc'",
  'grep killall file',
  'grep -r pkill .',
  'git commit -m "never run taskkill /IM zzimg.exe"',
  'git commit -m "$(cat <<\'EOF\'\nDocument pkill and taskkill /IM\ntaskkill /F /IM zzimg.exe\nEOF\n)"',
  'cat <<EOF\ntaskkill /F /IM zzimg.exe\nEOF',
  'man pkill',
  'which killall',
]);
A('PowerShell', [
  'Stop-Process -Id 1234',
  'Stop-Process -Id 1234 -Force',
  'Stop-Process 1234',
  'spps -Id 1234',
  'kill 1234',
  'Stop-Process -Id $pid',
  'Get-Process -Id 1234 | Stop-Process',
  'Get-Process -Id 1234 | Stop-Process -Force',
  'Get-Process zzproc',
  'Get-Process zzproc | Select-Object Id, CPU',
  'gps zzproc',
  'Get-Process zzproc; Stop-Process -Id 1234',
  'tasklist',
  'tasklist /FI "IMAGENAME eq zzimg.exe"',
  'taskkill /PID 1234',
  'taskkill /PID 1234 /F /T',
  'wmic process where processid=1234 delete',
  'pgrep zzproc',
  "bash -c 'kill 1234'",
  'Write-Output "taskkill /IM zzimg.exe"',
  "Write-Output 'pkill zzproc'",
  'Write-Output hi',
  'Get-ChildItem | Sort-Object Name',
]);

// Rework round 1: allowed forms.
A('Bash', [
  'pkill -P 123',
  'pkill -P123',
  'pkill --parent 123',
  'pkill -g 55',
  'pkill -s 7',
  'pkill -9 -P 123',
  'pkill -TERM -P 123',
  'pkill --pidfile app.pid',
  'pgrep -P 123 | xargs kill',
  'kill $(pgrep -P 123)',
  'kill $(pgrep -F pid.txt)',
  'pgrep --parent 123',
  'P=$(pgrep -P 123); kill $P',
], 'TOOL-HOOKS-30', 'pid-scoped');
A('Bash', ['pkill -fP 123', 'pkill -lP 123', 'pkill -fP123', 'pgrep -lP 5 | xargs kill', 'pgrep -O 5 -P 1', 'pkill -fs 7'], 'TOOL-HOOKS-30', 'pid-scoped');
A('Bash', ['flock /tmp/x echo hi', 'runuser -u me -- ls', 'flock /tmp/x -c "kill 1234"', 'flock -w 5 /tmp/x kill 1234'], 'TOOL-HOOKS-30', 'launcher');
A('Bash', ['command -v pkill', 'command -v killall', 'command -V pkill', 'command -v pkill >/dev/null', 'which pkill', 'type killall'], 'TOOL-HOOKS-30', 'command-v');
A('Bash', ['tskill 1234', 'taskkill /FI "PID eq 1234" /F', 'taskkill /PID 1234 /FI "STATUS eq RUNNING"', 'while true; do kill 1234; done', 'if true; then git status; fi', 'for i in 1 2; do echo $i; done'], 'TOOL-HOOKS-30', 'rework');
A('PowerShell', [
  'Get-Process | Format-Table; Stop-Process -Id $pidA',
  'Get-Process | Sort CPU | Select -First 3; Stop-Process -Id $p.Id',
  'Get-Process zzproc | ForEach-Object { Write-Host $_.Id }; Stop-Process -Id $mypid',
  'gps zzproc | Wait-Process -Timeout 5; if ($?) { Stop-Process -Id $x }',
  '$p = Get-Process -Id 1234; Stop-Process -Id $p.Id',
  'Get-Command pkill',
  'Get-Command Stop-Process',
  'pkill -P 123',
  'tskill 1234',
], 'TOOL-HOOKS-30', 'ps-var');

// --- run against the working tree ----------------------------------------------------------------
const live = copyHooks('live');

for (const c of denied) {
  const r = runCase(live, c.tool, c.cmd);
  check('TOOL-HOOKS-29', 'denies [' + c.tool + '] ' + JSON.stringify(c.cmd), isDeny(r.stdout), 'got [' + r.stdout.slice(0, 120) + '] ' + r.stderr.slice(0, 120));
  if (GROUP_FACT[c.group]) check(GROUP_FACT[c.group], 'denies the ' + c.group + ' form [' + c.tool + '] ' + JSON.stringify(c.cmd), isDeny(r.stdout), 'got [' + r.stdout.slice(0, 120) + ']');
  if (c.form === KL) check('TOOL-HOOKS-33', 'denies the name-fed kill [' + c.tool + '] ' + JSON.stringify(c.cmd), isDeny(r.stdout), 'got [' + r.stdout.slice(0, 120) + ']');
  if (c.tool === 'PowerShell') check('TOOL-PSG-1', 'the kill leg applies to the PowerShell call ' + JSON.stringify(c.cmd), isDeny(r.stdout), 'got [' + r.stdout.slice(0, 120) + ']');
  const msg = reasonOf(r.stdout);
  // TOOL-HOOKS-31: the matched form is named, the right way and the reason are stated, no name is echoed.
  check('TOOL-HOOKS-31', 'names the matched form [' + c.form + '] for ' + JSON.stringify(c.cmd), msg.includes('`' + c.form + '`'), 'message: ' + msg.slice(0, 160));
  check('TOOL-HOOKS-31', 'never echoes the image or process name for ' + JSON.stringify(c.cmd), !/zzimg|zzproc|zzother/.test(msg), msg.slice(0, 160));
}
for (const c of allowed) {
  const r = runCase(live, c.tool, c.cmd);
  check(GROUP_FACT[c.group] || c.fact, 'allows [' + c.tool + '] ' + JSON.stringify(c.cmd), r.stdout === '' && r.status === 0,'got [' + r.stdout.slice(0, 160) + '] ' + r.stderr.slice(0, 120));
}

// TOOL-HOOKS-33: five legs in one guard, no extra hook process, the kill leg after the git legs.
{
  const settings = fs.readFileSync(path.join(repo, '.claude', 'settings.json'), 'utf8');
  check('TOOL-HOOKS-33', 'settings.json wires no hook of its own for the kill rule', !/kill-by-name/.test(settings));
  const rules = fs.readFileSync(path.join(repo, 'tooling', 'hooks', 'kill-by-name-rules.cjs'), 'utf8');
  check('TOOL-HOOKS-33', 'the rules module is a library: it reads no stdin', !/readFileSync\(0|process\.stdin/.test(rules));
  const guard = fs.readFileSync(path.join(repo, 'tooling', 'hooks', 'git-bans-guard.cjs'), 'utf8');
  check('TOOL-HOOKS-33', 'git-bans-guard requires the rules module', /require\('\.\/kill-by-name-rules\.cjs'\)/.test(guard));
  const both = reasonOf(runCase(live, 'Bash', 'git push --force origin x && taskkill /F /IM zzimg.exe').stdout);
  check('TOOL-HOOKS-33', 'the git legs run before the kill leg', both.length > 0 && !both.includes('taskkill /IM'), both.slice(0, 160));
}

// TOOL-HOOKS-31: the full text of one denial, Bash and PowerShell.
for (const [tool, cmd] of [['Bash', 'taskkill /F /IM zzimg.exe'], ['PowerShell', 'Stop-Process -Name zzproc']]) {
  const msg = reasonOf(runCase(live, tool, cmd).stdout);
  for (const needle of ['timeout', 'PID of the process you started', '`kill <pid>`', '`taskkill /PID <pid>`', '`Stop-Process -Id <pid>`', 'MCP servers', 'other sessions', 'by name']) {
    check('TOOL-HOOKS-31', tool + ' message contains ' + JSON.stringify(needle), msg.includes(needle), msg.slice(0, 300));
  }
  check('TOOL-HOOKS-31', tool + ' message names no project or user', !/agent-core|kekrop|gitlab/i.test(msg), msg.slice(0, 300));
}

// --- TOOL-HOOKS-32: the fail modes ---------------------------------------------------------------
const bashKill = 'taskkill /F /IM zzimg.exe';
const psKill = 'Stop-Process -Name zzproc';
// Payload shapes that are not a command: Bash allows (TOOL-HOOKS-7).
check('TOOL-HOOKS-32', 'bash: invalid JSON allows', runHook(live, '{not json').stdout === '');
check('TOOL-HOOKS-32', 'bash: empty stdin allows', runHook(live, '').stdout === '');
check('TOOL-HOOKS-32', 'bash: payload without a command allows', runHook(live, JSON.stringify({ tool_name: 'Bash', tool_input: {} })).stdout === '');
check('TOOL-HOOKS-32', 'bash: non-string command allows', runHook(live, JSON.stringify({ tool_name: 'Bash', tool_input: { command: 7 } })).stdout === '');
check('TOOL-HOOKS-32', 'another tool is untouched', runHook(live, JSON.stringify({ tool_name: 'Read', tool_input: { command: bashKill } })).stdout === '');

// Rules module missing: Bash allows, PowerShell denies (a missing shared module).
const noRules = copyHooks('no-rules');
fs.unlinkSync(path.join(noRules, 'hooks', 'kill-by-name-rules.cjs'));
check('TOOL-HOOKS-32', 'bash: missing rules module allows', runCase(noRules, 'Bash', bashKill).stdout === '');
{
  const r = runCase(noRules, 'PowerShell', 'Write-Output hi');
  check('TOOL-HOOKS-32', 'powershell: missing rules module denies', isDeny(r.stdout), r.stdout.slice(0, 120));
}
// Rules module that throws at load.
const throwsAtLoad = copyHooks('throws-at-load');
fs.writeFileSync(path.join(throwsAtLoad, 'hooks', 'kill-by-name-rules.cjs'), "throw new Error('load failure');\n");
check('TOOL-HOOKS-32', 'bash: rules module that throws at load allows', runCase(throwsAtLoad, 'Bash', bashKill).stdout === '');
check('TOOL-HOOKS-32', 'powershell: rules module that throws at load denies', isDeny(runCase(throwsAtLoad, 'PowerShell', 'Write-Output hi').stdout));
// Shell tokenizer missing: the Bash path allows, even for a kill by name.
const noShellTok = copyHooks('no-shell-tokenizer');
fs.unlinkSync(path.join(noShellTok, 'hooks', 'shell-tokenize.cjs'));
check('TOOL-HOOKS-32', 'bash: missing shell tokenizer allows', runCase(noShellTok, 'Bash', bashKill).stdout === '');
// A failure inside the rule: never a deny on Bash, never an allow on PowerShell.
const throwsInRule = copyHooks('throws-in-rule');
fs.appendFileSync(
  path.join(throwsInRule, 'hooks', 'kill-by-name-rules.cjs'),
  "\nmodule.exports.evaluateBash = () => { throw new Error('boom'); };\nmodule.exports.evaluatePowerShell = () => { throw new Error('boom'); };\n",
);
check('TOOL-HOOKS-32', 'bash: a rule that throws allows', runCase(throwsInRule, 'Bash', bashKill).stdout === '');
check('TOOL-HOOKS-32', 'powershell: a rule that throws denies', isDeny(runCase(throwsInRule, 'PowerShell', 'Write-Output hi').stdout));
// PowerShell: a command the tokenizer cannot analyse is denied with the rephrase advice.
for (const cmd of ['& $cmd /F /IM zzimg.exe', 'Stop-Process -Name "zzproc', 'Invoke-Expression $x', '$x = ; (']) {
  const r = runCase(live, 'PowerShell', cmd);
  const msg = reasonOf(r.stdout);
  check('TOOL-HOOKS-32', 'powershell: unanalysable ' + JSON.stringify(cmd) + ' is denied with the rephrase advice', isDeny(r.stdout) && /Rephrase/.test(msg) && /could not be analysed/.test(msg), msg.slice(0, 200));
}
// PowerShell tokenizer missing: every PowerShell call is denied.
const noPsTok = copyHooks('no-ps-tokenizer');
fs.unlinkSync(path.join(noPsTok, 'hooks', 'powershell-tokenize.cjs'));
check('TOOL-PS-6', 'powershell: missing PowerShell tokenizer denies', isDeny(runCase(noPsTok, 'PowerShell', 'Write-Output hi').stdout));

// --- mutation proof ----------------------------------------------------------------------------------
// Each mutation is one text replacement in a COPY of the rules module. The cases it must turn red
// are those of the named form (denied) or the named allowed list.
const rulesSrc = readText(path.join(repo, 'tooling', 'hooks', 'kill-by-name-rules.cjs'));
const mutations = [
  { name: 'IM flag matcher never matches', form: IM, from: 'const IM_FLAG_RE = /^(?:\\/\\/?|-)im$/i;', to: 'const IM_FLAG_RE = /^$never$/;' },
  { name: 'IMAGENAME filter never matches', form: FI, from: 'const IMAGENAME_FILTER_RE = /^\\s*imagename\\s+\\S+/i;', to: 'const IMAGENAME_FILTER_RE = /^$never$/;' },
  { name: 'pkill not recognised', form: PK, from: "if (base === 'pkill') return isPidScoped(args) ? null : FORMS.PKILL;", to: '' },
  { name: 'killall not recognised', form: KA, from: "if (base === 'killall') return FORMS.KILLALL;", to: '' },
  { name: 'wmic name clause never matches', form: WM, from: 'const WMIC_NAME_CLAUSE_RE = /(?:^|[\\s(])name\\s*(?:=|!=|<>|like\\b)/i;', to: 'const WMIC_NAME_CLAUSE_RE = /^$never$/;' },
  { name: 'Stop-Process -Name not recognised', form: SPN, from: 'const PS_NAME_PARAM_RE = ', to: 'const PS_NAME_PARAM_RE = /^$never$/;\nconst UNUSED_RE = ' },
  { name: '-ProcessName alias not recognised', group: 'processname', from: '|pr(?:o(?:c(', to: '|zz(?:o(?:c(' },
  { name: 'reserved words not skipped by the resolver', group: 'reserved', file: 'command-resolve.cjs', from: "const LEADING_RESERVED_WORDS = new Set(['then',", to: "const LEADING_RESERVED_WORDS = new Set(['zzthen'," },
  { name: 'tskill not recognised', group: 'tskill', from: "if (base === 'tskill') return checkTskill(args);", to: '' },
  { name: 'taskkill filter-only kill not recognised', group: 'filter', from: 'return otherFilter && !hasPid ? FORMS.TASKKILL_FILTER : null;', to: 'return null;' },
  { name: 'launchers not unwrapped', group: 'launcher', from: 'if (!Object.prototype.hasOwnProperty.call(EXTRA_WRAPPERS, base)) break;', to: 'break;' },
  { name: 'su -c not followed', group: 'su', from: "if (base === 'su' || base === 'runuser' || base === 'flock') {", to: "if (base === 'suzz') {" },
  { name: 'flock and runuser not followed', group: 'launcher', from: "if (base === 'su' || base === 'runuser' || base === 'flock') {", to: "if (base === 'su') {" },
  { name: 'clustered options read by the first letter only', group: 'pid-scoped', side: 'allowed', from: 'for (let j = 1; j < a.length; j++) {', to: 'for (let j = 1; j < 2; j++) {' },
  { name: '@( and $( prefix of a lookup value not accepted', group: 'ps-id-list', from: 'const PS_LOOKUP_VALUE_RE = /^[@$]?', to: 'const PS_LOOKUP_VALUE_RE = /^' },
  { name: 'command -v matched anywhere in the segment', group: 'command-v-tail', from: 'const head = commandResolve.commandAndArgs(words);', to: "const head = { command: words.includes('command') ? 'command' : null, args: words.includes('-v') || words.includes('-V') ? ['-v'] : [] };" },
  { name: 'a pattern next to -P is ignored', group: 'pid-scoped', side: 'denied', from: 'return scoped && !pattern;', to: 'return scoped;' },
  { name: 'PID-scoped pkill/pgrep denied as by name', group: 'pid-scoped', side: 'allowed', from: 'return scoped && !pattern;', to: 'return false;' },
  { name: 'command -v treated as a kill', group: 'command-v', side: 'allowed', from: "shellTokenize.commandBasename(head.command) === 'command' &&", to: "shellTokenize.commandBasename(head.command) === 'commandzz' &&" },
  { name: 'any variable target denied after a Get-Process', group: 'ps-var', side: 'allowed', from: 'PS_PIPELINE_VARIABLE_RE.test(a) || referencesLookupVar(a)', to: '/\\$/.test(a)' },
  { name: 'pipeline variable and lookup variable not recognised', group: 'ps-lookup-var', from: 'PS_PIPELINE_VARIABLE_RE.test(a) || referencesLookupVar(a)', to: 'false' },
  { name: 'Get-Process pipeline not recognised', form: GPP, from: 'if (!explicitTarget && lookupWithoutId) return FORMS.GET_PROCESS_PIPE;', to: '' },
  { name: 'kill fed by a substitution not recognised', form: KL, from: 'if (wordHasLookupSubstitution(a)) return FORMS.KILL_LOOKUP;', to: '' },
  { name: 'kill fed by a pipeline not recognised', form: KL, from: 'if (state.pipelineHasLookup) return FORMS.KILL_LOOKUP;', to: '' },
  { name: 'kill fed by a variable not recognised', form: KL, from: 'if (referencedVars(a).some((n) => state.lookupVars.has(n))) return FORMS.KILL_LOOKUP;', to: '' },
];
for (const m of mutations) {
  const file = m.file || 'kill-by-name-rules.cjs';
  const src = file === 'kill-by-name-rules.cjs' ? rulesSrc : readText(path.join(repo, 'tooling', 'hooks', file));
  check('MUTATION', m.name + ': the replaced text exists in ' + file, src.includes(m.from), 'text not found: ' + m.from);
  if (!src.includes(m.from)) continue;
  const dir = copyHooks('mut-' + mutations.indexOf(m));
  fs.writeFileSync(path.join(dir, 'hooks', file), src.split(m.from).join(m.to));
  if (m.side === 'allowed') {
    // The mutation over-denies: some allowed case of the group must turn red.
    const red = allowed.filter((c) => c.group === m.group).filter((c) => isDeny(runCase(dir, c.tool, c.cmd).stdout));
    check('MUTATION', m.name + ': at least one allowed case of the group turns red', red.length > 0, 'no allowed case of "' + m.group + '" noticed the mutation');
    continue;
  }
  const subset = denied.filter((c) => (m.group ? c.group === m.group : c.form === m.form));
  // Red: no longer denied, or denied as another form (the message names the form).
  const red = subset.filter((c) => {
    const out = runCase(dir, c.tool, c.cmd).stdout;
    return !isDeny(out) || !reasonOf(out).includes('`' + c.form + '`');
  });
  check('MUTATION', m.name + ': at least one denied case turns red', red.length > 0, 'no denied case of "' + (m.group || m.form) + '" noticed the mutation');
}
{
  // Over-eager matcher: every `kill` is a kill by lookup. The PID cases must turn red.
  const from = "if (base === 'kill') {\n    if (state.pipelineHasLookup)";
  check('MUTATION', 'over-eager kill: the replaced text exists in the rules module', rulesSrc.includes(from), 'text not found');
  if (rulesSrc.includes(from)) {
    const dir = copyHooks('mut-over-kill');
    fs.writeFileSync(path.join(dir, 'hooks', 'kill-by-name-rules.cjs'), rulesSrc.replace(from, "if (base === 'kill') {\n    return FORMS.KILL_LOOKUP;\n    if (state.pipelineHasLookup)"));
    const red = allowed.filter((c) => c.tool === 'Bash' && /^(?:\/bin\/)?kill /.test(c.cmd)).filter((c) => isDeny(runCase(dir, c.tool, c.cmd).stdout));
    check('MUTATION', 'over-eager kill: the PID kill cases turn red', red.length >= 3, 'only ' + red.length + ' turned red');
  }
  const fromTk = 'function checkTaskkill(args) {\n';
  check('MUTATION', 'over-eager taskkill: the replaced text exists in the rules module', rulesSrc.includes(fromTk), 'text not found');
  if (rulesSrc.includes(fromTk)) {
    const dir = copyHooks('mut-over-taskkill');
    fs.writeFileSync(path.join(dir, 'hooks', 'kill-by-name-rules.cjs'), rulesSrc.replace(fromTk, fromTk + '  if (args.length) return FORMS.TASKKILL_IM;\n'));
    const red = allowed.filter((c) => /taskkill \/\/?(?:PID|F \/\/?PID)|taskkill \/PID|taskkill \/F \/PID/.test(c.cmd)).filter((c) => isDeny(runCase(dir, c.tool, c.cmd).stdout));
    check('MUTATION', 'over-eager taskkill: the taskkill /PID cases turn red', red.length >= 3, 'only ' + red.length + ' turned red');
  }
  const fromHd = "if (command === null || !commandResolve.SHELL_WRAPPERS.has(shellTokenize.commandBasename(command))) continue;";
  check('MUTATION', 'here-doc to any command: the replaced text exists in the rules module', rulesSrc.includes(fromHd), 'text not found');
  if (rulesSrc.includes(fromHd)) {
    const dir = copyHooks('mut-heredoc');
    fs.writeFileSync(path.join(dir, 'hooks', 'kill-by-name-rules.cjs'), rulesSrc.replace(fromHd, ''));
    const red = allowed.filter((c) => c.cmd.includes('<<')).filter((c) => isDeny(runCase(dir, c.tool, c.cmd).stdout));
    check('MUTATION', 'here-doc to any command: the quoting cases turn red', red.length >= 1, 'no case turned red');
  }
}

if (failures.length) {
  console.error('FAIL: ' + failures.length + ' of ' + checks + ' checks failed');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('OK: kill-by-name-guard.test.sh - ' + denied.length + ' denied forms (Bash and PowerShell), ' + allowed.length + ' allowed forms, message and fail modes (TOOL-HOOKS-29..32), ' + (mutations.length + 3) + ' mutations red, ' + checks + ' checks');
NODE
