// tests/lib/readings-property.cjs — the property behind the two tokenizer readings (TOOL-HOOKS-7, MCP-FENCE-33):
// for every command of a bounded corpus, a Bash guard's verdict under both readings (the default) is at least as strict
// as its verdict under the master reading alone (SHELL_TOKENIZE_READINGS=master): no command the master reading denies is
// allowed. Runs the REAL hook as a subprocess, once per reading mode and command.
//
// Usage: node tests/lib/readings-property.cjs <hook.cjs> <cwd> [<mode: push|fence>]
// Output: one line `property: <n> commands, <d> denied by master, <v> violations` and one `VIOLATION: <json>` line each.
// Exit: 0 when there is no violation, 1 otherwise.
'use strict';

const { spawnSync } = require('child_process');

const hook = process.argv[2];
const cwd = process.argv[3];
const mode = process.argv[4] || 'push';
if (!hook || !cwd) { console.error('usage: readings-property.cjs <hook.cjs> <cwd> [push|fence]'); process.exit(2); }

const B = '\\';
const AP = "'";
// The action the shapes try to hide: a push to origin for the push guard, a glob command word for the fence.
const ACTION = mode === 'fence' ? '/usr/bin/gl* mr list' : 'git push origin master';
const SHAPES = [
  // the Task's own reproductions
  'echo x # <<EOF\ngit commit -m "$(cat <<' + AP + 'EOF' + AP + '\nbody\nEOF\n)"\nACTION',
  'cat $' + AP + B + AP + AP + '\nACTION',
  'cat $' + AP + B + AP + AP + ' <<EOF\nx\nEOF\nACTION',
  // round 1: a paren before #, arithmetic, NUL in ANSI-C, here-doc delimiters
  'echo ")"#x; ACTION', "echo '('#x; ACTION", 'echo ' + B + '(#x; ACTION', 'echo $' + AP + '(' + AP + '#x; ACTION',
  '(( # )); ACTION', '(( 1 # 2 )); ACTION',
  '$' + AP + 'git' + B + 'x00' + AP + ' push origin master', '$' + AP + 'git' + B + '0junk' + AP + ' push origin master',
  'cat <<"E' + B + 'F"\nx\nE' + B + 'F\nACTION', 'cat <<E$(x)\ny\nE$(x)\nACTION', 'cat <<' + B + 'EOF\nx\nEOF\nACTION',
  // round 2: arithmetic after a reserved word or a group opener, a balanced inner pair, extglob groups
  'for ((;;#)); do ACTION; break; done', '{ (( # )); ACTION; }', 'if ((1 # 2)); then :; else ACTION; fi',
  'x=1; ! (( # )); ACTION', 'time (( # )); ACTION', '(( ((1)) # 2 )); ACTION', 'for ((i=0;#;i++)); do :; done; ACTION',
  '[[ a == @(a|#b) ]] && ACTION', '[[ a == +(a|#) ]] && ACTION', 'shopt -s extglob\necho @(a|#b); ACTION',
  // comments and ANSI-C the new reading reads as a shell does
  'echo x # it' + AP + 's\nACTION', 'echo x;# it' + AP + 's\nACTION', '(# it' + AP + 's\nACTION)',
  'cat <<$' + AP + 'EOF' + AP + '\nx\nEOF\nACTION', 'cat <<E"O"F\nx\nEOF\nACTION',
  // ordinary commands, so a strictness gap on plain input shows too
  'ACTION', 'echo ok; ACTION', 'echo "$(ACTION)"', 'echo `ACTION`', 'sh -c "ACTION"', 'cat <<EOF\nACTION\nEOF', 'echo ok', 'ls -la',
  'echo x # note', '[[ a == @(a|b) ]] # c', 'for ((i=0;i<3;i++)); do echo $i; done', 'echo $' + AP + 'a' + B + 'nb' + AP,
];
const corpus = SHAPES.map((c) => c.replace(/ACTION/g, ACTION));

function verdict(command, env) {
  const payload = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd, transcript_path: '' });
  const r = spawnSync('node', [hook], { input: payload, env, encoding: 'utf8' });
  if (r.error) throw r.error;
  return /"permissionDecision":"deny"/.test(r.stdout) ? 'deny' : 'allow';
}

const masterEnv = Object.assign({}, process.env, { SHELL_TOKENIZE_READINGS: 'master' });
const bothEnv = Object.assign({}, process.env);
delete bothEnv.SHELL_TOKENIZE_READINGS;

let masterDenied = 0;
const violations = [];
for (const command of corpus) {
  const m = verdict(command, masterEnv);
  const b = verdict(command, bothEnv);
  if (m === 'deny') masterDenied++;
  if (m === 'deny' && b !== 'deny') violations.push({ command, master: m, both: b });
}
console.log('property: ' + corpus.length + ' commands, ' + masterDenied + ' denied by master, ' + violations.length + ' violations');
for (const v of violations) console.log('VIOLATION: ' + JSON.stringify(v));
process.exit(violations.length ? 1 : 0);
