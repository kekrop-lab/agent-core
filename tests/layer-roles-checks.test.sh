#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for the places that enumerate roles for a CHECK (not for installation): each must
# read the core roles plus the roles of the selected layers, never a list of its own. Runs the real
# scripts against synthetic trees built from tests/lib/layer-role-fixture.sh; no bootstrap run.
#
# Facts covered:
#   VEN-ROLE-13  the size-budget check, the reference check and the core assembly pick up a layer role
#                and a core role added without editing them
#   VEN-ROLE-14  which layers count as selected: the `# layers:` line in a project, every layer with a
#                manifest in this repository's source tree; a layer that is not selected is never read
#   VEN-ROLE-15  check-hooks-wired expects the hook of every selected layer role in that role's agent frontmatter
#                (missing there or on disk is a finding) and reports a settings.json command naming it
#   VEN-ROLE-8   the hook is wired only in the frontmatter: a stale settings.json entry of an earlier version is
#                removed by the settings merge, which never adds one
#   VEN-ROLE-5   every refusal cause of a manifest, entry or declared file (here: inline manifests, no bootstrap run)
#   VEN-ROLE-21  the frontmatter is read in block style only: a flow-style hooks/PreToolUse value (or a list not
#                written as "- " items) is refused with its real cause; a comment after a block key is not flow
#   VEN-ROLE-20  the frontmatter hook entry check: exactly one PreToolUse entry with the VEN-ROLE-19 command;
#                missing, extra or different is refused, with the shapes of YAML it reads
#   VEN-ROLE-18  a path leaving the layer, absolute, not normalized or with a backslash, and a file named twice, are refused
#   VEN-ROLE-19  a hook extension other than .cjs/.js/.mjs/.sh is refused; the wired command is node or bash plus the quoted path
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core CI job
# (POSIX tools only). Needs bash, git, node on PATH; no network.
#
# Usage: bash tests/layer-roles-checks.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOKS_WIRED="$REPO_ROOT/tooling/check-hooks-wired.cjs"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-roles-checks-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }

# ---- the fixture project for check-hooks-wired ------------------------------------------------------
# A consumer-shaped tree: one core hook (a.cjs) wired, a stack layer fixrole whose role hook is wired.
# new_consumer <name> <layers-line>: sets P; the layer files are copied from the fixture layer.
FIXSRC="$WORK_DIR/fixsrc"
mkdir -p "$FIXSRC/stack"
mk_role_files "$FIXSRC" fixrole fixer
mk_role_manifest "$FIXSRC" fixrole fixer

new_consumer() {
  P="$WORK_DIR/$1"
  mkdir -p "$P/.claude/tooling/hooks" "$P/.claude/stack"
  printf '// hook\n' > "$P/.claude/tooling/hooks/a.cjs"
  cp -R "$FIXSRC/stack/fixrole" "$P/.claude/stack/fixrole"
  mkdir -p "$P/.claude/agents"
  cp "$FIXSRC/stack/fixrole/roles/fixer/agent.md" "$P/.claude/agents/fixer.md"
  printf '# instructions\n# layers: %s\n' "$2" > "$P/.claude/instructions.yml"
  printf '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"node \\"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/a.cjs\\""}]}]}}\n' > "$P/.claude/settings.json"
}
wire_role_hook() {
  node -e '
    const fs = require("fs");
    const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    s.hooks.PreToolUse.push({ matcher: "Write", hooks: [{ type: "command", command: process.argv[2] }] });
    fs.writeFileSync(process.argv[1], JSON.stringify(s));
  ' "$P/.claude/settings.json" 'node "$CLAUDE_PROJECT_DIR/'"$1"'"'
}
# check <project> [extra flags]: sets OUT, RC.
check() {
  RC=0
  OUT="$(node "$HOOKS_WIRED" --settings "$1/.claude/settings.json" --hooks-dir "$1/.claude/tooling/hooks" \
    --stack-dir "$1/.claude/stack" --project-dir "$1" "${@:2}" 2>&1)" || RC=$?
}

# A: a selected layer's role hook wired in its agent's frontmatter and on disk is green, with no settings.json entry
new_consumer a "core,tooling,stack/fixrole"
check "$P"
assert_eq "A1 wired in the frontmatter + on disk is green" "0" "$RC"
assert_has "A1 the role hook is counted" "$OUT" "1 layer role hook(s)"

# B: expected but not in the agent frontmatter -> the orphan finding a core hook gets
new_consumer b "core,tooling,stack/fixrole"
printf -- '---\nname: fixer\n---\nAgent body.\n' > "$P/.claude/agents/fixer.md"
check "$P"
assert_eq "B1 a role hook missing from the agent frontmatter fails" "1" "$RC"
assert_has "B1 same finding kind as a core hook" "$OUT" "orphan_on_disk	hooks/fixer-guard.cjs"
assert_has "B1 the finding names the agent definition" "$OUT" "fixer.md"
# ... a frontmatter entry with another command does not count either
sed 's/fixer-guard.cjs/other-guard.cjs/' "$FIXSRC/stack/fixrole/roles/fixer/agent.md" > "$P/.claude/agents/fixer.md"
check "$P"
assert_eq "B2 a frontmatter entry naming another hook fails" "1" "$RC"
assert_has "B2 orphan finding" "$OUT" "orphan_on_disk	hooks/fixer-guard.cjs"
# ... and so does a missing agent definition
rm -f "$P/.claude/agents/fixer.md"
check "$P"
assert_eq "B3 an absent agent definition fails" "1" "$RC"
assert_has "B3 orphan finding" "$OUT" "orphan_on_disk	hooks/fixer-guard.cjs"

# C: wired in the frontmatter but absent from disk -> the missing finding
new_consumer c "core,tooling,stack/fixrole"
rm -f "$P/.claude/stack/fixrole/hooks/fixer-guard.cjs"
check "$P"
assert_eq "C1 a role hook missing on disk fails" "1" "$RC"
assert_has "C1 same finding kind as a core hook" "$OUT" "missing_on_disk	hooks/fixer-guard.cjs"

# C2: a settings.json command naming the hook is a finding even when the frontmatter is right (it binds every session)
new_consumer c2 "core,tooling,stack/fixrole"
wire_role_hook ".claude/stack/fixrole/hooks/fixer-guard.cjs"
check "$P"
assert_eq "C2 a settings.json entry for a layer role's hook fails" "1" "$RC"
assert_has "C2 the finding kind" "$OUT" "layer_role_hook_in_settings	hooks/fixer-guard.cjs"
assert_lacks "C2 the frontmatter wiring itself is not reported" "$OUT" "orphan_on_disk"
# ... and both findings at once when it is missing from the frontmatter too
printf -- '---\nname: fixer\n---\n' > "$P/.claude/agents/fixer.md"
check "$P"
assert_has "C3 missing from the frontmatter" "$OUT" "orphan_on_disk	hooks/fixer-guard.cjs"
assert_has "C3 and named in settings.json" "$OUT" "layer_role_hook_in_settings	hooks/fixer-guard.cjs"

# C4: an agent frontmatter this check cannot read is a finding, never a silent pass
new_consumer c4 "core,tooling,stack/fixrole"
printf -- '---\nname: fixer\nhooks:\n  PreToolUse: []\n---\n' > "$P/.claude/agents/fixer.md"
check "$P"
assert_eq "C4 a flow-style PreToolUse fails" "1" "$RC"
assert_has "C4 the finding names the file and the cause" "$OUT" "invalid_agent_frontmatter	"
assert_has "C4 cause" "$OUT" "must be a block-style list"

# C5: a role hook standing in the layer's tooling/hooks/ is wired in the frontmatter, so the stack-layer check does not call it an orphan
new_consumer c5 "core,tooling,stack/fixhooks"
mkdir -p "$P/.claude/stack/fixhooks/tooling/hooks" "$P/.claude/stack/fixhooks/roles/g"
printf '// guard\n' > "$P/.claude/stack/fixhooks/tooling/hooks/g-guard.cjs"
printf '{"roles":[{"name":"g","skill":"roles/g/SKILL.md","agent":"roles/g/agent.md","patterns":"roles/g/patterns.md","hook":"tooling/hooks/g-guard.cjs"}]}\n' > "$P/.claude/stack/fixhooks/layer.json"
for n in SKILL patterns; do printf 'x\n' > "$P/.claude/stack/fixhooks/roles/g/$n.md"; done
printf 'x\n' > "$P/.claude/stack/fixhooks/roles/g/agent.md"
printf -- '---\nname: g\nhooks:\n  PreToolUse:\n    - matcher: Write|Edit|MultiEdit|NotebookEdit\n      hooks:\n        - type: command\n          command: node "$CLAUDE_PROJECT_DIR/.claude/stack/fixhooks/tooling/hooks/g-guard.cjs"\n---\n' > "$P/.claude/agents/g.md"
rm -rf "$P/.claude/stack/fixrole"
printf '# instructions\n# layers: core,tooling,stack/fixhooks\n' > "$P/.claude/instructions.yml"
check "$P"
assert_eq "C5 a role hook under tooling/hooks/ wired in the frontmatter is green" "0" "$RC"
assert_has "C5 it is counted" "$OUT" "1 layer role hook(s)"
printf -- '---\nname: g\n---\n' > "$P/.claude/agents/g.md"
check "$P"
assert_eq "C6 the same hook missing from the frontmatter fails" "1" "$RC"
assert_eq "C6 with exactly one finding (the stack-layer check does not repeat it)" "1" "$(printf '%s\n' "$OUT" | grep -c '^FOUND:')"

# C7: a layer-roles.cjs that cannot be loaded is a finding, not a crash (the later use of the module is outside the load guard)
NOLR="$WORK_DIR/nolr"
mkdir -p "$NOLR"
cp "$HOOKS_WIRED" "$NOLR/check-hooks-wired.cjs"
new_consumer c7 "core,tooling,stack/fixrole"
RC=0
OUT="$(node "$NOLR/check-hooks-wired.cjs" --settings "$P/.claude/settings.json" --hooks-dir "$P/.claude/tooling/hooks" \
  --stack-dir "$P/.claude/stack" --project-dir "$P" 2>&1)" || RC=$?
assert_eq "C7 a missing layer-roles.cjs fails the check cleanly" "1" "$RC"
assert_has "C7 the load failure is a finding" "$OUT" "FOUND: invalid_layer_manifest"
assert_lacks "C7 no uncaught exception" "$OUT" "node:internal"

# D: the layer is not in the `# layers:` line -> its manifest is never read, even though it sits on disk
new_consumer d "core,tooling"
check "$P"
assert_eq "D1 a layer that is not selected is never read" "0" "$RC"
assert_lacks "D1 no role hook is expected" "$OUT" "layer role hook"
# ... and an unreadable manifest of such a layer is not even looked at
printf '{ broken' > "$P/.claude/stack/fixrole/layer.json"
check "$P"
assert_eq "D2 a broken manifest of an unselected layer is ignored" "0" "$RC"
# ... while the same broken manifest of a selected layer is a finding
new_consumer d2 "core,tooling,stack/fixrole"
printf '{ broken' > "$P/.claude/stack/fixrole/layer.json"
check "$P"
assert_eq "D3 a broken manifest of a selected layer fails" "1" "$RC"
assert_has "D3 the finding names the manifest" "$OUT" "stack/fixrole/layer.json: not valid JSON"

# E: source-execution mode (hooks run from the source tree): every layer directory with a manifest counts
S="$WORK_DIR/srcproj"
mkdir -p "$S/.claude" "$S/tooling/hooks"
printf '// hook\n' > "$S/tooling/hooks/a.cjs"
cp -R "$FIXSRC/stack" "$S/stack"
printf '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"node \\"$CLAUDE_PROJECT_DIR/tooling/hooks/a.cjs\\""}]}]}}\n' > "$S/.claude/settings.json"
check_src() {
  RC=0
  OUT="$(node "$HOOKS_WIRED" --settings "$S/.claude/settings.json" --hooks-dir "$S/.claude/tooling/hooks" \
    --source-hooks-dir "$S/tooling/hooks" --project-dir "$S" 2>&1)" || RC=$?
}
check_src
assert_eq "E1 source mode: the layer's own agent file carries the hook entry, so it is green" "0" "$RC"
cp "$S/stack/fixrole/roles/fixer/agent.md" "$WORK_DIR/fixer-agent.saved"
printf -- '---\nname: fixer\n---\nAgent body.\n' > "$S/stack/fixrole/roles/fixer/agent.md"
check_src
assert_eq "E2 source mode: an agent file without the hook entry fails" "1" "$RC"
assert_has "E2 orphan finding" "$OUT" "orphan_on_disk	hooks/fixer-guard.cjs"
cp "$WORK_DIR/fixer-agent.saved" "$S/stack/fixrole/roles/fixer/agent.md"
node -e '
  const fs = require("fs");
  const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  s.hooks.PreToolUse.push({ matcher: "Write", hooks: [{ type: "command", command: "node \"$CLAUDE_PROJECT_DIR/stack/fixrole/hooks/fixer-guard.cjs\"" }] });
  fs.writeFileSync(process.argv[1], JSON.stringify(s));
' "$S/.claude/settings.json"
check_src
assert_eq "E3 source mode: a settings.json entry for the hook fails" "1" "$RC"
assert_has "E3 the finding kind" "$OUT" "layer_role_hook_in_settings	hooks/fixer-guard.cjs"

# ---- the size-budget check reads core roles + layer roles (VEN-ROLE-13) -------------------------------
BR="$WORK_DIR/budgetroot"
mkdir -p "$BR/scripts"
cp -R "$REPO_ROOT/core" "$BR/core"
cp -R "$REPO_ROOT/tooling" "$BR/tooling"
cp -R "$REPO_ROOT/scripts/agent-heads" "$BR/scripts/agent-heads"
cp "$REPO_ROOT/scripts/core-budgets.json" "$BR/scripts/core-budgets.json"
# This root carries no stack/ layer yet, so the budget entries of the roles the real layers ship are stale here.
node -e '
  const fs = require("fs");
  const { coreTexts } = require(process.argv[1] + "/scripts/core-texts.cjs");
  const f = process.argv[3] + "/scripts/core-budgets.json";
  const labels = coreTexts(process.argv[3]).map((c) => c.label);
  const c = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const k of Object.keys(c.budgets)) if (!labels.includes(k)) delete c.budgets[k];
  for (const k of Object.keys(c.toolPayloads)) if (k !== "served" && !labels.includes(k)) delete c.toolPayloads[k];
  fs.writeFileSync(f, JSON.stringify(c, null, 2));
' "$REPO_ROOT" x "$BR"
mkdir -p "$BR/stack"
cp -R "$FIXSRC/stack/fixrole" "$BR/stack/fixrole"
LABELS="$(node -e '
  const { coreTexts } = require(process.argv[1] + "/scripts/core-texts.cjs");
  process.stdout.write(coreTexts(process.argv[2]).map((c) => c.label).join(","));
' "$REPO_ROOT" "$BR")"
assert_has "F1 the layer role is one of the cores" "$LABELS" ",fixer"
assert_has "F1 the core roles are still there" "$LABELS" "coder"
AGENT_TEXT="$(node -e '
  const { coreTexts } = require(process.argv[1] + "/scripts/core-texts.cjs");
  const c = coreTexts(process.argv[2]).find((x) => x.label === "fixer");
  process.stdout.write(c.files.join(",") + "|" + c.text.length);
' "$REPO_ROOT" "$BR")"
assert_eq "F2 the core of a layer role is the layer's agent file" \
  "stack/fixrole/roles/fixer/agent.md|$(node -e 'process.stdout.write(String(require("fs").readFileSync(process.argv[1], "utf8").replace(/\r\n/g, "\n").length))' "$BR/stack/fixrole/roles/fixer/agent.md")" "$AGENT_TEXT"
BUDGET_RC=0
BUDGET_OUT="$(node "$REPO_ROOT/scripts/check-core-budget.cjs" --repo-root "$BR" 2>&1)" || BUDGET_RC=$?
assert_eq "F3 a layer role with no budget fails the size check" "1" "$BUDGET_RC"
assert_has "F3 the finding names the role" "$BUDGET_OUT" "fixer: no valid budget in scripts/core-budgets.json"
node -e '
  const fs = require("fs");
  const f = process.argv[1];
  const c = JSON.parse(fs.readFileSync(f, "utf8"));
  c.budgets.fixer = 1000;
  c.toolPayloads.fixer = 30000; // the layer role also has a tools/list payload ceiling (its declared tool set)
  fs.writeFileSync(f, JSON.stringify(c, null, 2));
' "$BR/scripts/core-budgets.json"
BUDGET_RC=0
BUDGET_OUT="$(node "$REPO_ROOT/scripts/check-core-budget.cjs" --repo-root "$BR" 2>&1)" || BUDGET_RC=$?
assert_eq "F4 with a budget the size check is green" "0" "$BUDGET_RC"
assert_has "F4 the layer role is listed within its budget" "$BUDGET_OUT" "fixer"
rm -rf "$BR/stack/fixrole"
BUDGET_RC=0
BUDGET_OUT="$(node "$REPO_ROOT/scripts/check-core-budget.cjs" --repo-root "$BR" 2>&1)" || BUDGET_RC=$?
assert_eq "F5 without the layer its budget entry is stale" "1" "$BUDGET_RC"
assert_has "F5 the stale entry is named" "$BUDGET_OUT" 'budget entry "fixer" names no core'

# ---- a role name colliding with a core role is refused by the same enumeration ------------------------
COLLIDE="$(node -e '
  const { coreTexts } = require(process.argv[1] + "/scripts/core-texts.cjs");
  try { coreTexts(process.argv[2]); process.stdout.write("no error"); } catch (e) { process.stdout.write(e.message); }
' "$REPO_ROOT" "$BR" 2>&1)"
assert_eq "F6 no layer, no error" "no error" "$COLLIDE"
cp -R "$FIXSRC/stack" "$BR/stack"
mk_role_files "$BR" fixclash coder
mk_role_manifest "$BR" fixclash coder
COLLIDE="$(node -e '
  const { coreTexts } = require(process.argv[1] + "/scripts/core-texts.cjs");
  try { coreTexts(process.argv[2]); process.stdout.write("no error"); } catch (e) { process.stdout.write(e.message); }
' "$REPO_ROOT" "$BR" 2>&1)"
assert_has "F7 a layer role named like a core role is refused" "$COLLIDE" 'role name "coder" declared by stack/fixclash/layer.json'

# ---- the core assembly derives core roles from the heads (VEN-ROLE-13) ---------------------------------
AR="$WORK_DIR/assemblyroot"
mkdir -p "$AR/scripts" "$AR/core/skills/newrole"
cp -R "$REPO_ROOT/core/skills" "$AR/core/"
cp -R "$REPO_ROOT/scripts/agent-heads" "$AR/scripts/agent-heads"
cp "$AR/scripts/agent-heads/coder.md" "$AR/scripts/agent-heads/newrole.md"
cp "$REPO_ROOT/core/skills/coder/SKILL.md" "$AR/core/skills/newrole/SKILL.md"
OUTPUTS="$(node -e '
  const { outputs } = require(process.argv[1] + "/scripts/assemble-cores.cjs");
  process.stdout.write(outputs(process.argv[2]).map((o) => o.out).join(","));
' "$REPO_ROOT" "$AR")"
assert_has "G1 a core role added with its head is assembled with no edit" "$OUTPUTS" "core/agents/newrole.md"
assert_has "G1 the existing roles are still assembled" "$OUTPUTS" "core/agents/tech-writer.md"

# ---- the reference check resolves a path a layer role is installed at (VEN-ROLE-13) --------------------
RR="$WORK_DIR/refroot"
mkdir -p "$RR/stack"
cp -R "$FIXSRC/stack/fixrole" "$RR/stack/fixrole"
printf '# Layer note\n\nRead `.claude/skills/fixer/SKILL.md` and `.claude/agents/fixer.md`.\n' > "$RR/stack/fixrole/note.md"
REF_RC=0
REF_OUT="$(node "$REPO_ROOT/scripts/check-references.cjs" --repo "$RR" 2>&1)" || REF_RC=$?
assert_eq "H1 an installed layer-role path resolves" "0" "$REF_RC"
printf '# Layer note\n\nRead `.claude/skills/ghost/SKILL.md`.\n' > "$RR/stack/fixrole/note.md"
REF_RC=0
REF_OUT="$(node "$REPO_ROOT/scripts/check-references.cjs" --repo "$RR" 2>&1)" || REF_RC=$?
assert_eq "H2 a path no role installs still fails" "1" "$REF_RC"
assert_has "H2 the finding names the path" "$REF_OUT" ".claude/skills/ghost/SKILL.md"

# ---- check-core-reads covers a layer role without an edit of its allowlist (VEN-ROLE-13) ---------------
# A layer role's agent file carries the two permanent pointer lines every core role's does.
CR="$WORK_DIR/readsroot"
mkdir -p "$CR/scripts" "$CR/stack"
cp -R "$REPO_ROOT/core" "$CR/core"
cp -R "$REPO_ROOT/tooling" "$CR/tooling"
cp -R "$REPO_ROOT/scripts/agent-heads" "$CR/scripts/agent-heads"
cp "$REPO_ROOT/scripts/core-read-allowlist.json" "$CR/scripts/core-read-allowlist.json"
cp -R "$FIXSRC/stack/fixrole" "$CR/stack/fixrole"
cp -R "$REPO_ROOT/stack/ui" "$CR/stack/ui" # the allowlist entry of the Translator matches its line
printf -- '---\nname: fixer\n---\n* Read the `project_patterns.md` in this role'"'"'s skill directory\n* Check every `.claude/stack/*/index.md` for a row naming your role\n' > "$CR/stack/fixrole/roles/fixer/agent.md"
READS_RC=0
READS_OUT="$(node "$REPO_ROOT/scripts/check-core-reads.cjs" --repo-root "$CR" 2>&1)" || READS_RC=$?
assert_eq "I1 a layer role carrying the two permanent pointer lines passes check-core-reads" "0" "$READS_RC"
assert_has "I1 the check ran" "$READS_OUT" "OK: no unallowlisted read instruction"
# With the allowlist naming the seven core roles (the shape before it covered every core) the same tree is red.
node -e '
  const fs = require("fs");
  const f = process.argv[1];
  const list = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const e of list) if (e.cores.includes("*")) e.cores = ["architect", "coder", "devops", "qa", "reviewer", "runner", "tech-writer"];
  fs.writeFileSync(f, JSON.stringify(list, null, 2));
' "$CR/scripts/core-read-allowlist.json"
READS_RC=0
READS_OUT="$(node "$REPO_ROOT/scripts/check-core-reads.cjs" --repo-root "$CR" 2>&1)" || READS_RC=$?
assert_eq "I2 with a hardcoded role list the layer role fails check-core-reads" "1" "$READS_RC"
assert_has "I2 the violation names the layer role" "$READS_OUT" "fixer ("

# ---- every refusal of validateManifest (VEN-ROLE-5, VEN-ROLE-18, VEN-ROLE-19) --------------------------
# refuse <label> <manifest-json> <expected message fragment>: validateManifest on inline JSON, every file "existing".
refuse() {
  REFUSAL="$(node -e '
    const { validateManifest } = require(process.argv[1] + "/tooling/layer-roles.cjs");
    try { validateManifest("stack/x", process.argv[2], () => true); process.stdout.write("ACCEPTED"); }
    catch (e) { process.stdout.write(e.message); }
  ' "$REPO_ROOT" "$2" 2>&1)"
  assert_has "$1" "$REFUSAL" "$3"
}
ENTRY() { # ENTRY <skill> <agent> <patterns> [hook]  (name fixed)
  printf '{"roles":[{"name":"r","skill":"%s","agent":"%s","patterns":"%s"%s}]}' "$1" "$2" "$3" "${4:+,\"hook\":\"$4\"}"
}
refuse "J1 a path leaving the layer" "$(ENTRY ../s.md a.md p.md)" 'stack/x/layer.json: role entry "r" field "skill"'
refuse "J1b an absolute path" "$(ENTRY /s.md a.md p.md)" 'field "skill" ("/s.md")'
refuse "J2 a non-normalized path" "$(ENTRY s.md ./a.md p.md)" 'field "agent" ("./a.md")'
refuse "J2b an empty segment" "$(ENTRY s.md a.md d//p.md)" 'field "patterns" ("d//p.md")'
refuse "J2c a trailing slash" "$(ENTRY s.md a.md d/)" 'field "patterns" ("d/")'
refuse "J3 a backslash path" "$(ENTRY 'd\\s.md' a.md p.md)" 'field "skill"'
refuse "J4 the same file under two fields" "$(ENTRY s.md s.md p.md)" 'field "agent" names s.md, which is already named by role entry "r" field "skill"'
refuse "J5 the same file under two entries" \
  '{"roles":[{"name":"r","skill":"s.md","agent":"a.md","patterns":"p.md"},{"name":"q","skill":"s.md","agent":"b.md","patterns":"q.md"}]}' \
  'role entry "q" field "skill" names s.md, which is already named by role entry "r"'
refuse "J6 an unsupported hook extension" "$(ENTRY s.md a.md p.md h.py)" 'field "hook" ("h.py")'
refuse "J7 an invalid role name" '{"roles":[{"name":"Bad_Name","skill":"s.md","agent":"a.md","patterns":"p.md"}]}' 'field "name"'
refuse "J8 roles that is not an array" '{"roles":{}}' '"roles" must be an array'
refuse "J9 a top level that is not an object" '[]' 'the top level must be a JSON object'
HOOK_KINDS="$(node -e '
  const { validateManifest } = require(process.argv[1] + "/tooling/layer-roles.cjs");
  const kinds = ["h.cjs", "h.js", "h.mjs", "h.sh"].map((h) => {
    const e = validateManifest("stack/x", JSON.stringify({ roles: [{ name: "r", skill: "s.md", agent: "a.md", patterns: "p.md", hook: h }] }), () => true)[0];
    return h + "=" + e.hookInterpreter;
  });
  process.stdout.write(kinds.join(","));
' "$REPO_ROOT")"
assert_eq "J11 the interpreter is chosen by the hook extension" "h.cjs=node,h.js=node,h.mjs=node,h.sh=bash" "$HOOK_KINDS"

# ---- the frontmatter hook entry check (VEN-ROLE-5, VEN-ROLE-19, VEN-ROLE-20) -----------------------------
# wiring <label> <agent text> <hook> <expected>: checkHookWiring on a validated entry (layer stack/x, role r,
# agent a.md); <expected> is OK or a fragment of the refusal.
wiring() {
  REFUSAL="$(node -e '
    const { validateManifest, checkHookWiring } = require(process.argv[1] + "/tooling/layer-roles.cjs");
    const m = JSON.stringify({ roles: [{ name: "r", skill: "s.md", agent: "a.md", patterns: "p.md", hook: process.argv[3] }] });
    const e = validateManifest("stack/x", m, () => true)[0];
    try { checkHookWiring("stack/x", e, process.argv[2]); process.stdout.write("OK"); }
    catch (err) { process.stdout.write(err.message); }
  ' "$REPO_ROOT" "$2" "$3" 2>&1)"
  if [ "$4" = OK ]; then assert_eq "$1" "OK" "$REFUSAL"; else assert_has "$1" "$REFUSAL" "$4"; fi
}
CMD_C='node "$CLAUDE_PROJECT_DIR/.claude/stack/x/h.cjs"'
M='Write|Edit|MultiEdit|NotebookEdit'
fm() { printf -- '---\nname: r\nhooks:\n%s\n---\nBody.\n' "$1"; }
ONE="  PreToolUse:
    - matcher: \"$M\"
      hooks:
        - type: command
          command: '$CMD_C'"
wiring "L1 single-quoted command in a block-style entry" "$(fm "$ONE")" h.cjs OK
wiring "L1b plain scalar command" "$(fm "  PreToolUse:
    - matcher: $M
      hooks:
        - type: command
          command: $CMD_C")" h.cjs OK
wiring "L1c double-quoted command with escaped quotes" "$(fm "  PreToolUse:
    - matcher: '$M'
      hooks:
        - type: command
          command: \"node \\\"\$CLAUDE_PROJECT_DIR/.claude/stack/x/h.cjs\\\"\"")" h.cjs OK
wiring "L1d a command key leading its list item" "$(fm "  PreToolUse:
    - matcher: $M
      hooks:
        - command: 'node \"\$CLAUDE_PROJECT_DIR/.claude/stack/x/h.cjs\"'
          type: command")" h.cjs OK
wiring "L1e CRLF line ends, comments and blank lines" "$(fm "# a comment

$ONE" | sed 's/$/\r/')" h.cjs OK
wiring "L1f a .sh hook runs with bash" "$(fm "  PreToolUse:
    - matcher: $M
      hooks:
        - type: command
          command: 'bash \"\$CLAUDE_PROJECT_DIR/.claude/stack/x/h.sh\"'")" h.sh OK
wiring "L1g other events beside the PreToolUse entry are not counted" "$(fm "  PostToolUse:
    - matcher: Bash
      hooks:
        - type: command
          command: echo after
$ONE
  Stop:
    - hooks:
        - type: command
          command: echo stop")" h.cjs OK
wiring "L1h extra keys of the entry are ignored" "$(fm "  PreToolUse:
    - matcher: $M
      hooks:
        - type: command
          command: '$CMD_C'
          timeout: 5")" h.cjs OK

wiring "L2 no frontmatter at all" "No frontmatter here." h.cjs 'has no hooks.PreToolUse entry'
wiring "L2b a frontmatter that never closes" "$(printf -- '---\nname: r\nhooks:\n  PreToolUse:\n')" h.cjs 'has no hooks.PreToolUse entry'
wiring "L2c no hooks key" "$(printf -- '---\nname: r\n---\n')" h.cjs 'has no hooks.PreToolUse entry'
wiring "L2d hooks without PreToolUse" "$(fm "  PostToolUse:
    - hooks:
        - type: command
          command: echo x")" h.cjs 'has no hooks.PreToolUse entry'
wiring "L2e the refusal names the layer, the entry, the field and the path" "$(fm '  PostToolUse: []')" h.cjs 'stack/x/layer.json: role entry "r" field "agent" (a.md)'
wiring "L2f the refusal gives the required command" "No frontmatter." h.cjs "$CMD_C"
wiring "L2g an empty PreToolUse list" "$(fm "  PreToolUse:")" h.cjs 'has no hooks.PreToolUse entry'

wiring "L3 a second PreToolUse entry" "$(fm "$ONE
    - matcher: Bash
      hooks:
        - type: command
          command: echo second")" h.cjs 'has 2 hooks.PreToolUse entries with 2 command(s)'
wiring "L3b a second command in the one entry" "$(fm "$ONE
        - type: command
          command: echo second")" h.cjs 'has 1 hooks.PreToolUse entries with 2 command(s)'
wiring "L3c an entry without any command" "$(fm "  PreToolUse:
    - matcher: $M")" h.cjs 'which is not what its "hook" requires'

wiring "L4 another command" "$(fm "$(printf '%s' "$ONE" | sed 's/h.cjs/other.cjs/')")" h.cjs 'other.cjs'
wiring "L4b another matcher" "$(fm "$(printf '%s' "$ONE" | sed 's/Write|Edit|MultiEdit|NotebookEdit/Bash/')")" h.cjs 'wires matcher "Bash"'
wiring "L4c no matcher" "$(fm "$(printf '%s' "$ONE" | grep -v matcher | sed 's/^      hooks:/    - hooks:/')")" h.cjs 'wires matcher null'
wiring "L4d the interpreter must be the one the extension selects" "$(fm "$(printf '%s' "$ONE" | sed 's/node /bash /')")" h.cjs 'which is not what its "hook" requires'

wiring "L5 a flow-style PreToolUse is refused, not read as absent" "$(fm "  PreToolUse: [{matcher: Bash}]")" h.cjs 'must be a block-style list'
wiring "L5b a PreToolUse that is not a dash list" "$(fm "  PreToolUse:
    matcher: $M")" h.cjs 'must be written as "- " items'
wiring "L5c a flow-style hooks value is refused, naming the key (VEN-ROLE-21)" "$(printf -- '---\nname: r\nhooks: {}\n---\n')" h.cjs 'hooks" value must be a block-style mapping'
wiring "L5d a flow mapping carrying the entry is refused too" "$(printf -- '---\nname: r\nhooks: {PreToolUse: []}\n---\n')" h.cjs 'hooks" value must be a block-style mapping'
wiring "L5e a trailing comment after the hooks key is still a block (VEN-ROLE-21)" "$(printf -- '---\nname: r\nhooks: # why\n%s\n---\n' "$ONE")" h.cjs OK
wiring "L5f a trailing comment after the PreToolUse key is still a block" "$(fm "$(printf '%s' "$ONE" | sed 's/^  PreToolUse:$/  PreToolUse: # why/')")" h.cjs OK
wiring "L5g a flow value with a comment after it is still flow" "$(fm "  PreToolUse: [] # none")" h.cjs 'must be a block-style list'

# ---- the settings merge never wires a layer role's hook, and removes one an earlier version wrote (VEN-ROLE-8) ----
# Runs the real settings merge extracted from bootstrap.sh against a scratch target.
BS="$REPO_ROOT/bootstrap.sh"
HS="$(grep -n -F "cat > \"\$merge_js\" <<'NODE_EOF'" "$BS" | head -1 | cut -d: -f1 || true)"
HE="$(grep -n -x 'NODE_EOF' "$BS" | head -1 | cut -d: -f1 || true)"
[ -n "$HS" ] && [ -n "$HE" ] || { echo "ERROR: could not locate the merge_js heredoc in $BS" >&2; exit 1; }
MERGE_JS="$WORK_DIR/merge.cjs"
sed -n "$((HS + 1)),$((HE - 1))p" "$BS" > "$MERGE_JS"
MT="$WORK_DIR/mergetarget"
mkdir -p "$MT/.claude/tooling"
cp "$REPO_ROOT/tooling/deep-equal.cjs" "$MT/.claude/tooling/deep-equal.cjs"
printf '.claude/stack/fixrole/hooks/fixer-guard.sh\n.claude/stack/fixrole/hooks/other.cjs\n' > "$WORK_DIR/prev.tsv"
: > "$WORK_DIR/empty.tsv"
role_hook_commands() {
  node -e '
    const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const out = [];
    for (const g of s.hooks.PreToolUse || []) for (const h of g.hooks) if (h.command.includes("stack/fixrole") || h.command.includes("project-own")) out.push(h.command);
    process.stdout.write(out.join("\n"));
  ' "$MT/.claude/settings.json"
}
# K1: a settings.json that carries the two entries an earlier version wired, a project hook and a foreign key.
node -e '
  const fs = require("fs");
  const own = (c) => ({ matcher: "Write|Edit|MultiEdit|NotebookEdit", hooks: [{ type: "command", shell: "bash", command: c }] });
  const s = { customKey: { keep: true }, hooks: { PreToolUse: [
    own("bash \"$CLAUDE_PROJECT_DIR/.claude/stack/fixrole/hooks/fixer-guard.sh\""),
    own("node \"$CLAUDE_PROJECT_DIR/.claude/stack/fixrole/hooks/other.cjs\""),
    { matcher: "Bash", hooks: [{ type: "command", command: "echo project-own-hook" }] } ] } };
  fs.writeFileSync(process.argv[1], JSON.stringify(s));
' "$MT/.claude/settings.json"
K1_OUT="$(node "$MERGE_JS" "$MT/.claude/settings.json" "$MT" "$WORK_DIR/note" "$WORK_DIR/prev.tsv" "$WORK_DIR/empty.tsv" 2>&1)" || true
assert_eq "K1 the stale entries are removed by their vendored hook path, the project's own hook stays" \
  'echo project-own-hook' "$(role_hook_commands)"
assert_has "K1 each removal is reported" "$K1_OUT" "removed the settings.json PreToolUse entry of .claude/stack/fixrole/hooks/other.cjs"
assert_eq "K1 a foreign key stays" "true" "$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).customKey.keep))' "$MT/.claude/settings.json")"
# K2: with nothing recorded from an earlier version the merge wires nothing for a layer role, and a re-run is byte-identical.
cp "$MT/.claude/settings.json" "$WORK_DIR/settings.k1"
K2_OUT="$(node "$MERGE_JS" "$MT/.claude/settings.json" "$MT" "$WORK_DIR/note" "$WORK_DIR/empty.tsv" "$WORK_DIR/empty.tsv" 2>&1)" || true
assert_eq "K2 a second merge changes nothing" "$(cat "$WORK_DIR/settings.k1")" "$(cat "$MT/.claude/settings.json")"
assert_lacks "K2 no layer role hook is wired or reported" "$K2_OUT" "layer role hook"
# K3: a previous-hooks file that is absent or empty is not an error
K3_OUT="$(node "$MERGE_JS" "$MT/.claude/settings.json" "$MT" "$WORK_DIR/note" 2>&1)" || true
assert_eq "K3 no previous-hooks file: settings.json unchanged" "$(cat "$WORK_DIR/settings.k1")" "$(cat "$MT/.claude/settings.json")"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: hook, hook-entry, size-budget, assembly and reference checks enumerate core roles plus the selected layers' roles (cases A-H)"
