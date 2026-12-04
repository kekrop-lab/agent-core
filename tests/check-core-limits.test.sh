#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-core-budget.cjs and scripts/check-core-reads.cjs — see #714; the
# tool-text half of the budget check (tools/list payloads, one tool description, one hook text) — see #723.
#
# Drives the REAL scripts end-to-end against scratch copies of the cores' sources (via --repo-root),
# mutating the scratch copy only: an over-budget core, a planted "read X.md" instruction, an allowlisted
# one, a stale or reason-less allowlist entry. The first cases run both checks over the real tree, which
# is exactly what the check-core-budget / check-core-reads CI jobs run.
#
# Lives at the repo root, outside every vendored layer; picked up by the tests-core CI job.
# Needs: sh, node.
#
# Usage: sh tests/check-core-limits.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise every failed case is listed, exit non-zero.
#
# Docs facts (docs/tooling) checked here:
#   SCR-2 - check-core-budget.cjs fails when a core or a tool text outgrows its budget
#   SCR-3 - core-texts.cjs counts only the seeded part of the AGENTS.md template in the universal core
#   SCR-5 - check-core-reads.cjs fails when a core tells the role to go and read a file
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BUDGET="$REPO_ROOT/scripts/check-core-budget.cjs"
READS="$REPO_ROOT/scripts/check-core-reads.cjs"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-core-limits-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
  - $1"; }

# new_fixture <name>: scratch tree with the real sources of every core, both config files and the tooling the
# tool-text measures read.
new_fixture() {
  FX="$WORK_DIR/$1"
  mkdir -p "$FX/scripts" "$FX/core/templates"
  cp -R "$REPO_ROOT/scripts/agent-heads" "$FX/scripts/agent-heads"
  cp "$REPO_ROOT/scripts/core-budgets.json" "$REPO_ROOT/scripts/core-read-allowlist.json" "$FX/scripts/"
  cp -R "$REPO_ROOT/core/skills" "$FX/core/skills"
  cp "$REPO_ROOT/core/manifesto.md" "$FX/core/manifesto.md"
  cp "$REPO_ROOT/core/templates/AGENTS.md" "$FX/core/templates/"
  # The tool-text measures (#723) read the tool modules, policy.cjs and the hooks.
  cp -R "$REPO_ROOT/tooling" "$FX/tooling"
  # The roles a stack layer ships are cores with budgets of their own, so the fixture carries every layer.
  mkdir -p "$FX/stack"
  cp -R "$REPO_ROOT/stack/." "$FX/stack/"
}

# run <script> <root>: sets RC and OUT (stdout+stderr).
run() {
  set +e
  OUT="$(node "$1" --repo-root "$2" 2>&1)"
  RC=$?
  set -e
}

# jedit <file> <js-expression-on-j>: rewrites a JSON file in place.
jedit() {
  node -e 'const fs=require("fs");const f=process.argv[1];const j=JSON.parse(fs.readFileSync(f,"utf8"));'"$2"';fs.writeFileSync(f,JSON.stringify(j,null,2));' "$1"
}

# at_size <fixture-dir> <core>: sets that core's budget in the scratch copy to its CURRENT measured size,
# so a "grows" / "one over" case does not depend on how much headroom the real tree happens to have.
at_size() {
  SZ="$(node "$BUDGET" --repo-root "$1" 2>&1 | awk -v n="$2" '$2==n && $3 ~ /^[0-9]+$/ {print $3}')"
  [ -n "$SZ" ] || { fail "at_size: could not measure core $2"; return 0; }
  jedit "$1/scripts/core-budgets.json" "j.budgets[\"$2\"] = $SZ"
}

expect() { # <label> <want-rc> [substring-of-output]
  [ "$RC" -eq "$2" ] || fail "$1: expected exit $2, got $RC: $OUT"
  if [ "$#" -ge 3 ]; then
    case "$OUT" in *"$3"*) ;; *) fail "$1: output lacks '$3': $OUT" ;; esac
  fi
}

# ---- budget ---------------------------------------------------------------
run "$BUDGET" "$REPO_ROOT"; expect "real tree budget" 0 "OK: every core is within its size budget"

new_fixture b1
run "$BUDGET" "$FX"; expect "fixture under budget (equal)" 0

# Over budget: the coder core budget is one char below its size.
at_size "$FX" coder
jedit "$FX/scripts/core-budgets.json" 'j.budgets.coder -= 1'
run "$BUDGET" "$FX"; expect "coder one char over" 1 "coder:"
case "$OUT" in *"OVER coder"*) ;; *) fail "over: table row not marked OVER: $OUT" ;; esac
case "$OUT" in *"qa:"*) fail "over: unrelated core qa wrongly named: $OUT" ;; esac

# Raising the budget in the same change is the one way back to green.
jedit "$FX/scripts/core-budgets.json" 'j.budgets.coder += 1'
run "$BUDGET" "$FX"; expect "budget raised" 0

# Growth of the universal core (manifesto) trips the universal budget.
new_fixture b1a
at_size "$FX" universal
printf '\nA freshly added paragraph of rules.\n' >> "$FX/core/manifesto.md"
run "$BUDGET" "$FX"; expect "universal grows" 1 "universal:"

# Growth of the AGENTS.md template (always loaded) trips universal too.
new_fixture b1b
at_size "$FX" universal
printf '
A freshly added template paragraph.
' >> "$FX/core/templates/AGENTS.md"
run "$BUDGET" "$FX"; expect "AGENTS.md template grows" 1 "universal:"

# Growth of a role text trips that role, via the fresh assembly (no reassembly of outputs needed).
new_fixture b2
at_size "$FX" devops
printf '\nA freshly added rule.\n' >> "$FX/core/skills/devops/SKILL.md"
run "$BUDGET" "$FX"; expect "role text grows" 1 "devops:"

# A core with no budget entry, and a budget entry with no core, both fail.
new_fixture b3
jedit "$FX/scripts/core-budgets.json" 'delete j.budgets.runner'
run "$BUDGET" "$FX"; expect "missing budget entry" 1 "runner: no valid budget"
new_fixture b4
jedit "$FX/scripts/core-budgets.json" 'j.budgets.ghost = 100'
run "$BUDGET" "$FX"; expect "stale budget entry" 1 'budget entry "ghost"'

# ---- tool texts (#723) --------------------------------------------------
new_tool_fixture() { new_fixture "$1"; }

new_tool_fixture t1
run "$BUDGET" "$FX"; expect "tool fixture at initial budgets" 0 "OK: every core is within its size budget"

# A role's tools/list payload one char over its budget fails, naming only that role.
jedit "$FX/scripts/core-budgets.json" 'j.toolPayloads.reviewer -= 1'
run "$BUDGET" "$FX"; expect "role payload over budget" 1 "tools:reviewer:"
case "$OUT" in *"tools:coder:"*) fail "payload over: unrelated role coder named: $OUT" ;; esac
jedit "$FX/scripts/core-budgets.json" 'j.toolPayloads.reviewer += 1'
run "$BUDGET" "$FX"; expect "payload budget raised" 0

# Tool descriptions have a HARD cap of 2048 (Claude Code's truncation point) and no exception mechanism (#754).
# set_desc <fixture> <n>: branch_get's description becomes exactly n chars; payload budgets are raised so only the
# description cap is under test.
set_desc() {
  printf '\nmodule.exports.description = "x".repeat(%s);\n' "$2" >> "$1/tooling/mcp-gitlab/tools/branch-get.cjs"
  jedit "$1/scripts/core-budgets.json" 'for (const k of Object.keys(j.toolPayloads)) j.toolPayloads[k] += 5000'
}
new_tool_fixture t2
set_desc "$FX" 2048
run "$BUDGET" "$FX"; expect "description of exactly 2048 passes" 0 "OK: every core is within its size budget"
new_tool_fixture t2b
set_desc "$FX" 2049
run "$BUDGET" "$FX"; expect "description of 2049 fails" 1 'tool description "branch_get": 2049 chars exceeds the hard limit of 2048'
# Raising the number in the budgets file is no way out: the limit is not ours.
jedit "$FX/scripts/core-budgets.json" 'j.maxToolDescription = 3000'
run "$BUDGET" "$FX"; expect "raised maxToolDescription fails" 1 '"maxToolDescription" must be exactly 2048'
case "$OUT" in *'tool description "branch_get"'*) ;; *) fail "raised maxToolDescription: 2049 description no longer named: $OUT" ;; esac
new_tool_fixture t2c
jedit "$FX/scripts/core-budgets.json" 'j.maxToolDescription = 2000'
run "$BUDGET" "$FX"; expect "lowered maxToolDescription fails" 1 '"maxToolDescription" must be exactly 2048'

# A namedToolDescriptions entry (even an empty map, and even one naming a real tool) fails.
new_tool_fixture t3
jedit "$FX/scripts/core-budgets.json" 'j.namedToolDescriptions = {}'
run "$BUDGET" "$FX"; expect "empty namedToolDescriptions fails" 1 '"namedToolDescriptions" is not allowed'
new_tool_fixture t4
set_desc "$FX" 2500
jedit "$FX/scripts/core-budgets.json" 'j.namedToolDescriptions = { branch_get: 2500 }'
run "$BUDGET" "$FX"; expect "named exception does not excuse an over-cap description" 1 '"namedToolDescriptions" is not allowed'
case "$OUT" in *'tool description "branch_get": 2500 chars exceeds the hard limit of 2048'*) ;; *) fail "named exception excused the description: $OUT" ;; esac

# The payload budget is a separate leg: a grown description still trips the served payload.
new_tool_fixture t5
printf '\nmodule.exports.description = module.exports.description + "x".repeat(2100);\n' >> "$FX/tooling/mcp-gitlab/tools/branch-get.cjs"
run "$BUDGET" "$FX"; expect "grown description trips payload" 1 "tools:served:"

# A hook text above the ceiling fails; naming it at its size passes; one char less fails.
new_tool_fixture h1
printf '
const PLANTED = "%s";
' "$(node -e 'process.stdout.write("w".repeat(1200))')" >> "$FX/tooling/hooks/session-hygiene.cjs"
run "$BUDGET" "$FX"; expect "hook text over the ceiling" 1 'hook text "session-hygiene.cjs: wwww'
jedit "$FX/scripts/core-budgets.json" 'const k = Object.keys(j.namedHookTexts); j.namedHookTexts["session-hygiene.cjs: " + "w".repeat(60)] = 1200'
run "$BUDGET" "$FX"; expect "named hook text at its recorded size" 0
jedit "$FX/scripts/core-budgets.json" 'j.namedHookTexts["session-hygiene.cjs: " + "w".repeat(60)] = 1199'
run "$BUDGET" "$FX"; expect "named hook text one over" 1 "its named entry"

# A planted over-ceiling text joined with + across lines is measured as ONE text (the sum of its pieces).
new_tool_fixture h2
printf '
const CHAINED = "%s" +
  dynamicValue +
  "%s";
' "$(node -e 'process.stdout.write("a".repeat(600))')" "$(node -e 'process.stdout.write("b".repeat(600))')" >> "$FX/tooling/hooks/session-hygiene.cjs"
run "$BUDGET" "$FX"; expect "plus-chained hook text measured as a sum" 1 "1200 chars exceeds the ceiling"

# Missing sections / non-positive ceilings are refused.
new_tool_fixture m1
jedit "$FX/scripts/core-budgets.json" 'delete j.toolPayloads'
run "$BUDGET" "$FX"; expect "no toolPayloads" 1 '"toolPayloads"'
new_tool_fixture m2
jedit "$FX/scripts/core-budgets.json" 'delete j.maxHookText'
run "$BUDGET" "$FX"; expect "no maxHookText" 1 '"maxHookText"'

# Stale and invalid toolPayloads entries: a role no payload exists for, a role without a budget.
new_tool_fixture m3
jedit "$FX/scripts/core-budgets.json" 'j.toolPayloads.ghost = 100'
run "$BUDGET" "$FX"; expect "stale toolPayloads entry" 1 'names no role payload'
new_tool_fixture m4
jedit "$FX/scripts/core-budgets.json" 'delete j.toolPayloads.reviewer'
run "$BUDGET" "$FX"; expect "role without a toolPayloads budget" 1 'tools:reviewer: no valid "toolPayloads" budget'

# rep <char> <n>: n copies of a character, for planting texts of an exact size in a scratch hook.
rep() { node -e 'process.stdout.write(process.argv[1].repeat(Number(process.argv[2])))' "$1" "$2"; }
HOOK_REL="tooling/hooks/session-hygiene.cjs"

# A literal inside a ${...} placeholder of a template is a text of its own, not skipped with the placeholder.
new_tool_fixture p1
printf '\nconst P = `a${ "%s" }`;\n' "$(rep w 1200)" >> "$FX/$HOOK_REL"
run "$BUDGET" "$FX"; expect "text inside a template placeholder" 1 'hook text "session-hygiene.cjs: wwww'

# .concat(...) extends the chain: two 600-char halves are one 1200-char text, not two under the ceiling.
new_tool_fixture p2
printf '\nconst C = "%s".concat("%s");\n' "$(rep a 600)" "$(rep b 600)" >> "$FX/$HOOK_REL"
run "$BUDGET" "$FX"; expect ".concat joins into one text" 1 "1200 chars exceeds the ceiling"

# x += ... pieces of one variable are one text, each far below the reporting threshold on its own.
new_tool_fixture p3
printf '\nlet r = "";\n' >> "$FX/$HOOK_REL"
for c in a b c d e f g h i j k l m n; do printf 'if (x) { r += "%s"; }\n' "$(rep $c 90)" >> "$FX/$HOOK_REL"; done
run "$BUDGET" "$FX"; expect "+= accumulation is one text" 1 "1260 chars exceeds the ceiling"

# The literals of one array that is joined are one text.
new_tool_fixture p4
printf '\nconst J = [' >> "$FX/$HOOK_REL"
for c in a b c d e f g h i j k l m; do printf '"%s", ' "$(rep $c 95)" >> "$FX/$HOOK_REL"; done
printf '].join("\\n");\n' >> "$FX/$HOOK_REL"
run "$BUDGET" "$FX"; expect "array join is one text" 1 "1235 chars exceeds the ceiling"

# A restarted variable (a new x = ...) does not carry the old pieces over: two 600-char texts stay under it.
new_tool_fixture p5
printf '\nlet q = "%s";\nq = "%s";\n' "$(rep a 600)" "$(rep b 600)" >> "$FX/$HOOK_REL"
run "$BUDGET" "$FX"; expect "restarted variable not summed" 0

# A declaration (let / var) with an initial literal, then += pieces, is one text — the keyword does not hide the opener.
new_tool_fixture d1
printf '\nlet r = "%s";\nr += "%s";\nr += "%s";\n' "$(rep a 400)" "$(rep b 400)" "$(rep c 400)" >> "$FX/$HOOK_REL"
run "$BUDGET" "$FX"; expect "let declaration + += is one text" 1 "1200 chars exceeds the ceiling"
new_tool_fixture d2
printf '\nvar r = "%s";\nr += "%s";\nr += "%s";\n' "$(rep a 400)" "$(rep b 400)" "$(rep c 400)" >> "$FX/$HOOK_REL"
run "$BUDGET" "$FX"; expect "var declaration + += is one text" 1 "1200 chars exceeds the ceiling"
# const cannot be appended to, but a const text must still be measured once, at its own size.
new_tool_fixture d3
printf '\nconst K = "%s";\n' "$(rep a 1200)" >> "$FX/$HOOK_REL"
run "$BUDGET" "$FX"; expect "const declaration measured" 1 "1200 chars exceeds the ceiling"

# A ${...} placeholder inside an argument of .concat(...) holds a text of its own.
new_tool_fixture d4
printf '\nconst Q = "x".concat(`k${ "%s" }`);\n' "$(rep w 1200)" >> "$FX/$HOOK_REL"
run "$BUDGET" "$FX"; expect "placeholder inside .concat argument" 1 'hook text "session-hygiene.cjs: wwww'

# ---- read instructions ----------------------------------------------------
run "$READS" "$REPO_ROOT"; expect "real tree reads" 0 "OK: no unallowlisted read instruction"

# Plant a read instruction in a role text: caught, names the core and the rule.
new_fixture r1
printf '\nBefore you start, read `docs/extra-guide.md` in full.\n' >> "$FX/core/skills/qa/SKILL.md"
run "$READS" "$FX"; expect "planted read X.md" 1 "qa (core/agents/qa.md)"
case "$OUT" in *"R1"*) ;; *) fail "planted read X.md: rule R1 not named: $OUT" ;; esac

# The same plant, allowlisted WITH a reason, passes.
jedit "$FX/scripts/core-read-allowlist.json" 'j.push({cores:["qa"],line:"read `docs/extra-guide.md` in full",reason:"test: a legitimate read"})'
run "$READS" "$FX"; expect "allowlisted read" 0

# An allowlist entry scoped to another core does not cover it.
jedit "$FX/scripts/core-read-allowlist.json" 'j[j.length-1].cores=["coder"]'
run "$READS" "$FX"; expect "allowlist scoped to another core" 1
# ... and then is also stale-free only if it matched something: here it matches nothing for coder.
case "$OUT" in *"matches nothing"*) ;; *) fail "wrong-core entry not reported as stale: $OUT" ;; esac

# An entry without a reason is refused outright (exit 2).
new_fixture r2
jedit "$FX/scripts/core-read-allowlist.json" 'j.push({cores:["*"],line:"x",reason:" "})'
run "$READS" "$FX"; expect "empty reason" 2 '"reason"'

# A stale entry (matches nothing) fails.
new_fixture r3
jedit "$FX/scripts/core-read-allowlist.json" 'j.push({cores:["*"],line:"no such line anywhere",reason:"test"})'
run "$READS" "$FX"; expect "stale allowlist entry" 1 "matches nothing"

# Each phrase shape from the spec is caught on its own.
new_fixture r4
printf '\nRead the workflow with the Read tool first.\n' >> "$FX/core/skills/runner/SKILL.md"
run "$READS" "$FX"; expect "Read tool phrase" 1 "R2"
new_fixture r5
printf '\nBefore anything else, carefully read the whole contract.\n' >> "$FX/core/skills/reviewer/SKILL.md"
run "$READS" "$FX"; expect "before ... read" 1 "[R3]"

# Negations and read-only are not read instructions.
new_fixture r6
printf '\nDo not read `docs/secret.md`; use the read-only helper `git-credential.sh`.\n' >> "$FX/core/skills/coder/SKILL.md"
run "$READS" "$FX"; expect "negation / read-only pass" 0

# A read instruction in the universal core is caught too.
new_fixture r7
printf '\nAlways read `docs/more.md` first.\n' >> "$FX/core/manifesto.md"
run "$READS" "$FX"; expect "universal core read" 1 "universal ("

# Shapes the first version missed: each must be caught on its own.
new_fixture s1
printf '
* **Stack auto-read.** Check every `.claude/stack/*/index.md` for a row
  naming your role.
' >> "$FX/core/skills/coder/SKILL.md"
run "$READS" "$FX"; expect "stack auto-read step (R5)" 1 "R"
case "$OUT" in *"R1+R5"*|*"R5"*) ;; *) fail "stack auto-read: R5 not named: $OUT" ;; esac
new_fixture s2
printf '
Every role reads its own `.claude/skills/x/project_patterns.md` first.
' >> "$FX/core/skills/qa/SKILL.md"
run "$READS" "$FX"; expect "'reads' verb form" 1 "[R1]"
new_fixture s3
printf '
For a CI job, read the shared directory-layout contract it must follow: `.claude/publish-layout.md` in a consumer.
' >> "$FX/core/skills/qa/SKILL.md"
run "$READS" "$FX"; expect "path far after the verb" 1 "[R1]"
new_fixture s4
printf '
Read both before any version bump.
' >> "$FX/core/skills/devops/SKILL.md"
run "$READS" "$FX"; expect "Read both before (imperative, read-first order)" 1 "R3+R4"
new_fixture s5
printf '
Read them in that order.
' >> "$FX/core/skills/reviewer/SKILL.md"
run "$READS" "$FX"; expect "Read them (R4)" 1 "[R4]"
new_fixture s6
printf '
Read them before writing code.
' >> "$FX/core/skills/runner/SKILL.md"
run "$READS" "$FX"; expect "Read them before (R3+R4)" 1 "R3+R4"

# False-positive guards: a sentence end between the verb and a later path, a tool list, "reading" of a stream.
new_fixture s7
printf '
We read the log. See `docs/other.md` for background.
' >> "$FX/core/skills/coder/SKILL.md"
run "$READS" "$FX"; expect "verb and path in different sentences pass" 0

# ---- universal core counts only the seeded part of the AGENTS.md template (SCR-3, #1157) ----
# measured_universal <root>: prints the universal text coreTexts() measures for that root.
measured_universal() {
  node -e 'const { coreTexts } = require(process.argv[1]); process.stdout.write(coreTexts(process.argv[2]).find((c) => c.label === "universal").text);' "$REPO_ROOT/scripts/core-texts.cjs" "$1"
}
# SCR-3: the measured text is the manifesto followed by the seeded part, which starts at the first line below the
# template's `---` boundary; none of the preamble is in it. The old measurement (the whole template) fails this.
U_REAL="$WORK_DIR/u-real.txt"
measured_universal "$REPO_ROOT" > "$U_REAL"
node -e '
const fs = require("fs");
const manifesto = fs.readFileSync(process.argv[1], "utf8").replace(/\r\n/g, "\n");
const u = fs.readFileSync(process.argv[2], "utf8");
const tpl = fs.readFileSync(process.argv[3], "utf8").replace(/\r\n/g, "\n");
const below = tpl.slice(tpl.indexOf("\n---\n") + 5).replace(/^\s+/, "");
if (u !== manifesto + "\n" + below) { console.error("universal is not manifesto + the template below its boundary"); process.exit(1); }
if (u.includes("Fill-in template.") || u.includes("Delete this preamble")) { console.error("preamble text is still measured"); process.exit(1); }
' "$REPO_ROOT/core/manifesto.md" "$U_REAL" "$REPO_ROOT/core/templates/AGENTS.md" || fail "SCR-3: universal text is not manifesto + the seeded part of the template"

# SCR-3: a preamble change leaves the measurement untouched; a change below the boundary moves it.
new_fixture u1
measured_universal "$FX" > "$WORK_DIR/u-before.txt"
printf '* A planted extra preamble bullet that nobody loads.\n' > "$WORK_DIR/pre.txt"
node -e '
const fs = require("fs");
const f = process.argv[1];
const t = fs.readFileSync(f, "utf8");
fs.writeFileSync(f, t.replace("\n---\n", "\n" + fs.readFileSync(process.argv[2], "utf8") + "\n---\n"));
' "$FX/core/templates/AGENTS.md" "$WORK_DIR/pre.txt"
measured_universal "$FX" > "$WORK_DIR/u-after-preamble.txt"
cmp -s "$WORK_DIR/u-before.txt" "$WORK_DIR/u-after-preamble.txt" || fail "SCR-3: a preamble change changed the measured universal text"
printf 'A planted extra line below the boundary.\n' >> "$FX/core/templates/AGENTS.md"
measured_universal "$FX" > "$WORK_DIR/u-after-body.txt"
if cmp -s "$WORK_DIR/u-before.txt" "$WORK_DIR/u-after-body.txt"; then fail "SCR-3: a change below the boundary did not change the measured universal text"; fi

# SCR-3: a template with no boundary is refused, never measured whole.
new_fixture u2
grep -v '^---$' "$REPO_ROOT/core/templates/AGENTS.md" > "$FX/core/templates/AGENTS.md"
run "$BUDGET" "$FX"; [ "$RC" -ne 0 ] || fail "SCR-3: a template without a boundary was measured: $OUT"

# SCR-3: bootstrap.sh seeds through the same function (tooling/layer-roles.cjs), and its text starts at the heading.
node "$REPO_ROOT/tooling/layer-roles.cjs" seeded-agents-md --file "$REPO_ROOT/core/templates/AGENTS.md" > "$WORK_DIR/u-seeded.txt"
head -1 "$WORK_DIR/u-seeded.txt" | grep -q '^# <project> Guidelines$' || fail "SCR-3: the seeded text does not start at '# <project> Guidelines'"
case "$(cat "$U_REAL")" in *"$(cat "$WORK_DIR/u-seeded.txt")"*) ;; *) fail "SCR-3: the measured universal text lacks the seeded text" ;; esac

# SCR-3 (#1231): a CRLF checkout of the template (autocrlf) is seeded and measured like the LF one: the boundary is found
# and the seeded text carries LF line ends, so the seed and the measurement do not depend on the checkout.
node -e 'const fs = require("fs"); fs.writeFileSync(process.argv[2], fs.readFileSync(process.argv[1], "utf8").replace(/\r?\n/g, "\r\n"));' "$REPO_ROOT/core/templates/AGENTS.md" "$WORK_DIR/AGENTS-crlf.md"
node "$REPO_ROOT/tooling/layer-roles.cjs" seeded-agents-md --file "$WORK_DIR/AGENTS-crlf.md" > "$WORK_DIR/u-seeded-crlf.txt" 2>"$WORK_DIR/u-seeded-crlf.err" \
  || fail "SCR-3: a CRLF template is refused: $(cat "$WORK_DIR/u-seeded-crlf.err")"
cmp -s "$WORK_DIR/u-seeded.txt" "$WORK_DIR/u-seeded-crlf.txt" || fail "SCR-3: the seeded text of a CRLF template differs from the LF one"
new_fixture u3
cp "$WORK_DIR/AGENTS-crlf.md" "$FX/core/templates/AGENTS.md"
measured_universal "$FX" > "$WORK_DIR/u-crlf.txt" 2>"$WORK_DIR/u-crlf.err" || fail "SCR-3: a CRLF template is not measured: $(cat "$WORK_DIR/u-crlf.err")"
cmp -s "$U_REAL" "$WORK_DIR/u-crlf.txt" || fail "SCR-3: the measured text of a CRLF template differs from the LF one"

# Unusable input (a repo root with none of the config files) is exit 2 for both scripts, never a finding.
run "$BUDGET" "$WORK_DIR/no-such-root"; expect "budget unusable input" 2
run "$READS" "$WORK_DIR/no-such-root"; expect "reads unusable input" 2

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAIL: $FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: check-core-limits oracle passed"
