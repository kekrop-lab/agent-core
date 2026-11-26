#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the Translator role and `kind::translation` shipped by `stack/ui` (agent-core Task #930, Issue #920):
# the source tree, plus REAL `bootstrap.sh --tag HEAD --source <repo>` runs against scratch consumer repositories.
#
#   A  the source tree: the manifest entry and its files, the tool declaration, the banner, the index rows, the
#      frontmatter hook entry, the skill text of the role's rules, the kind entry
#   B  selecting the layer installs the role (skill, agent, patterns template, hook, seeded project_patterns.md,
#      the MCP server entry), wires the hook only in the agent frontmatter, and accepts `kind::translation`
#   C  a project without the layer has none of it; deselecting removes the vendored files and the kind, keeps the
#      seeded project_patterns.md
#   D  the installed hook binds the Translator alone: no settings.json entry, no other agent mentions it, and the
#      installed copy decides like the source copy
#
# `--tag HEAD` reads the COMMITTED tree, so uncommitted edits are not seen by sections B to D. Lives at the
# repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/coreutils.list (the drift guard
# needs GNU sha256sum). Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/ui-translator-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/ui/translator.md; mechanism facts in docs/vendoring, docs/mcp):
#   UI-TRN-1   the role is declared in stack/ui/layer.json; installed with the layer, absent without it, seeded once
#   UI-TRN-3   tools {like: tech-writer}; the agent grants its own server only
#   UI-TRN-4   the banner [Claude Log | Translator] is stamped through the manifesto's Silent Mode rule; the skill carries no banner line of its own
#   UI-TRN-5   index rows with the role name translator
#   UI-TRN-21  the role text: the hook does not see a shell write, the role never makes one
#   UI-TRN-22  the one reviewer row (merge request of a kind::translation Task) and the locale.md review section
#   UI-TRN-24  the agent's tools line
#   UI-TRN-7   the hook is wired in the agent frontmatter only; settings.json carries none; check-hooks-wired is green
#   UI-TRN-13  kind::translation follows chore
#   UI-TRN-14  its route is translator, then reviewer; the kind exists only while stack/ui is selected
#   UI-TRN-15..19  the skill states the role's rules (catalogue and naming, duplicates, glossary, plurals, locales)
#   UI-TRN-20  mechanical checks stay with the locale check
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
LAYER="$REPO_ROOT/stack/ui"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -d "$LAYER" ] || { echo "ERROR: stack/ui not found" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-translator-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "lacks [$3]" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "has [$3]" ;; *) ;; esac; }
exists() { [ -e "$1" ] && echo yes || echo no; }

SKILL="$LAYER/roles/translator/SKILL.md"
AGENT="$LAYER/roles/translator/agent.md"
PATTERNS="$LAYER/roles/translator/patterns.md"
HOOK_CMD='node "$CLAUDE_PROJECT_DIR/.claude/stack/ui/tooling/ui-translator-guard.cjs"'

# ---- A: the source tree --------------------------------------------------------------------------------
for f in "$SKILL" "$AGENT" "$PATTERNS" "$LAYER/tooling/ui-translator-guard.cjs" "$LAYER/layer.json"; do
  assert_eq "UI-TRN-1 shipped file ${f#"$REPO_ROOT"/}" "yes" "$(exists "$f")"
done
MANIFEST="$(node -e '
  const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  // The layer ships other roles and kinds too (the Designer); this file judges the Translator only.
  const r = m.roles.filter((e) => e.name === "translator").map((e) => JSON.stringify([e.name, e.skill, e.agent, e.patterns, e.hook, e.tools]));
  const k = m.kinds.filter((e) => e.name === "translation").map((e) => JSON.stringify([e.name, e.follows, e.route]));
  process.stdout.write(r.join("|") + "#" + k.join("|"));
' "$LAYER/layer.json")"
assert_eq "UI-TRN-1/3/13/14 the manifest declares exactly the translator role and the translation kind" \
  '["translator","roles/translator/SKILL.md","roles/translator/agent.md","roles/translator/patterns.md","tooling/ui-translator-guard.cjs",{"like":"tech-writer"}]#["translation","chore",["translator","reviewer"]]' \
  "$MANIFEST"
assert_eq "UI-TRN-3 the layer's own preflight accepts the whole manifest" "0" \
  "$(node "$REPO_ROOT/tooling/layer-roles.cjs" preflight --source "$REPO_ROOT" --tag HEAD --layers core,tooling,stack/ui >/dev/null 2>&1 && echo 0 || echo 1)"

# UI-TRN-3: the declared set is the tech-writer's, by reference, as the policy computes it.
SAME_TOOLS="$(cd "$REPO_ROOT" && node -e '
  const p = require("./tooling/mcp-gitlab/policy.cjs");
  const a = p.permittedToolsFor("translator").slice().sort().join();
  const b = p.permittedToolsFor("tech-writer").slice().sort().join();
  process.stdout.write(a !== "" && a === b ? "same" : "differ: " + a + " / " + b);
')"
assert_eq "UI-TRN-3 the policy grants the translator exactly the tech-writer's tools" "same" "$SAME_TOOLS"
AGENT_TEXT="$(cat "$AGENT")"
assert_eq "UI-TRN-3 the agent definition names the translator's own server" "1" \
  "$(printf '%s\n' "$AGENT_TEXT" | grep -c '^tools: .*mcp__mcp-gitlab-translator\(,\|$\)' || true)"
assert_eq "UI-TRN-3 and no other role's server" "0" \
  "$(printf '%s\n' "$AGENT_TEXT" | grep '^tools:' | grep -o 'mcp__mcp-gitlab-[a-z-]*' | grep -vc '^mcp__mcp-gitlab-translator$' || true)"

# UI-TRN-4: the banner is stamped through the manifesto's Silent Mode rule; neither the skill nor the agent's copy of it carries a banner line of its own.
assert_lacks "UI-TRN-4 the skill carries no banner line of its own" "$(cat "$SKILL")" '[Claude Log | Translator]'
assert_lacks "UI-TRN-4 the agent's contract carries no banner line of its own" "$AGENT_TEXT" '[Claude Log | Translator]'

# UI-TRN-5: routing rows are ordinary rows of the layer's index whose role column is translator.
INDEX_ROWS="$(grep -c '^| translator | locale.md | ' "$LAYER/index.md" || true)"
assert_eq "UI-TRN-5 the index routes locale.md to the translator" "1" "$INDEX_ROWS"
assert_eq "UI-TRN-5 the routed file exists" "yes" "$(exists "$LAYER/locale.md")"
# UI-TRN-22: the one reviewer row of the layer for the locale text is the translation backstop.
REVIEWER_ROWS="$(grep '^| reviewer | locale.md | ' "$LAYER/index.md" || true)"
assert_eq "UI-TRN-22 exactly one reviewer row routes locale.md" "1" "$(printf '%s\n' "$REVIEWER_ROWS" | grep -c . || true)"
assert_has "UI-TRN-22 its trigger is the merge request of a kind::translation Task" "$REVIEWER_ROWS" 'merge request of a `kind::translation` Task'
assert_has "UI-TRN-22 and it points at the review section" "$REVIEWER_ROWS" 'locale.md#review-translation'
LOCALE_MD="$(cat "$LAYER/locale.md")"
assert_eq "UI-TRN-22 the anchor is on its own line above the section heading" "1" \
  "$(printf '%s\n' "$LOCALE_MD" | grep -A1 '^<!-- id: review-translation -->$' | grep -c '^## ' || true)"
REVIEW_SECTION="$(printf '%s\n' "$LOCALE_MD" | sed -n '/^<!-- id: review-translation -->$/,$p')"
assert_eq "UI-TRN-22 the first check is the allowed write set (first bullet of the section)" "1" \
  "$(printf '%s\n' "$REVIEW_SECTION" | grep '^\* ' | head -n 1 | grep -c 'every path the merge request touches lies inside' || true)"
assert_has "UI-TRN-22 the set is the locale directory and the glossary paths" "$REVIEW_SECTION" 'one of the glossary paths in `.claude/ui-translator.json`'
assert_has "UI-TRN-22 a path outside it is a finding" "$REVIEW_SECTION" 'A path outside that set is a finding'

# UI-TRN-21: the role text says the hook does not see a shell write and the role never makes one.
for t in "$SKILL" "$AGENT"; do
  assert_has "UI-TRN-21 ${t##*/}: the hook does not see a shell write" "$(cat "$t")" 'does not see a write made by a shell command'
  assert_has "UI-TRN-21 ${t##*/}: the role never makes one" "$(cat "$t")" 'never make a shell write'
done

# UI-TRN-24: the tools line of the agent definition is exactly the stated list.
assert_eq "UI-TRN-24 the agent's tools line" "tools: Read, Write, Edit, Bash, Grep, Glob, mcp__mcp-gitlab-translator" \
  "$(grep '^tools:' "$AGENT" | tr -d '\r')"
assert_eq "UI-TRN-5 the manifest repeats no routing row" "0" "$(grep -c 'locale.md' "$LAYER/layer.json" || true)"

# UI-TRN-7: the one PreToolUse entry in block style, the matcher, the command; none in settings.json.
HOOK_ENTRIES="$(node -e '
  const { frontmatterPreToolUse } = require(process.argv[1] + "/tooling/layer-roles.cjs");
  const items = frontmatterPreToolUse(require("fs").readFileSync(process.argv[2], "utf8"));
  process.stdout.write(items.map((i) => i.matcher + " => " + i.commands.join("|")).join("\n"));
' "$REPO_ROOT" "$AGENT")"
assert_eq "UI-TRN-7 the agent carries exactly one PreToolUse entry on the file-writing tools" \
  "Write|Edit|MultiEdit|NotebookEdit => $HOOK_CMD" "$HOOK_ENTRIES"
assert_eq "UI-TRN-7 this repository's settings.json names no translator hook" "0" \
  "$(grep -c 'ui-translator-guard' "$REPO_ROOT/.claude/settings.json" || true)"
HW_RC=0
HW_OUT="$(cd "$REPO_ROOT" && node tooling/check-hooks-wired.cjs --settings .claude/settings.json --hooks-dir .claude/tooling/hooks \
  --source-hooks-dir tooling/hooks --project-dir "$REPO_ROOT" 2>&1)" || HW_RC=$?
assert_eq "UI-TRN-7 check-hooks-wired passes with the translator hook in the source tree" "0" "$HW_RC"
assert_has "UI-TRN-7 and counts it" "$HW_OUT" "layer role hook"

# UI-TRN-15..20: the skill states the rules (a change that drops one fails here).
SKILL_TEXT="$(cat "$SKILL")"
assert_has "UI-TRN-6 the skill names the boundary: locale directory and glossary" "$SKILL_TEXT" 'under the `localeDir` of `.claude/ui-locale.json`'
assert_has "UI-TRN-6 and the glossary key" "$SKILL_TEXT" '`glossary` array of `.claude/ui-translator.json`'
assert_has "UI-TRN-11 a config refusal stops the role and reports it" "$SKILL_TEXT" 'STOP and report the missing configuration'
assert_has "UI-TRN-15 the key catalogue is the role's, in every locale at once" "$SKILL_TEXT" 'Adding, renaming and removing a key is your work, in every locale at once'
assert_has "UI-TRN-15 the naming convention comes from project_patterns.md; none declared means ask" "$SKILL_TEXT" 'where none is declared, ask instead of inventing one'
assert_has "UI-TRN-15 code that uses a key is not the role's" "$SKILL_TEXT" 'Never change the code that uses a key'
assert_has "UI-TRN-16 duplicates in meaning are compared against the source locale" "$SKILL_TEXT" 'compare the new text with the catalogue of the source locale'
assert_has "UI-TRN-16 a key of the same meaning is reused or a separate one is justified" "$SKILL_TEXT" 'Reuse a key whose meaning is the same'
assert_has "UI-TRN-17 every glossary file is read before translating" "$SKILL_TEXT" 'Read every file named in `glossary` before translating'
assert_has "UI-TRN-17 an official translation wins over a free one" "$SKILL_TEXT" 'use that translation over a free one'
assert_has "UI-TRN-17 a term with neither goes into the glossary" "$SKILL_TEXT" 'goes into the glossary with its proposed rendering'
assert_has "UI-TRN-18 the plural group has an _other form and the forms the language needs" "$SKILL_TEXT" '`_other` form and every other form the language of that locale needs'
assert_has "UI-TRN-18 a locale complete for its own language is right" "$SKILL_TEXT" 'complete for its own language'
assert_has "UI-TRN-18 placeholders are kept in every form and locale" "$SKILL_TEXT" 'Keep every placeholder of the source text in every form and every locale'
assert_has "UI-TRN-19 every locale in the locale directory, in the same Task" "$SKILL_TEXT" 'gets its translation into each of them in the same Task'
assert_has "UI-TRN-19 an untranslatable locale is reported, never filled with the source" "$SKILL_TEXT" 'never filled with the source text unannounced'
assert_has "UI-TRN-20 mechanical checks are the CI job's" "$SKILL_TEXT" 'decided by the `ui-locale-check` job'
assert_has "UI-TRN-20 the role runs the check and does not re-implement it" "$SKILL_TEXT" 'never re-implement them by hand'
assert_eq "UI-TRN-1 the agent's contract is the skill's body" "$(awk 'c>=2{print} /^---$/{c++}' "$SKILL" | sed '1{/^$/d}')" \
  "$(awk '/^## Role contract$/{f=1; next} f' "$AGENT" | sed '1{/^$/d}')"
assert_has "UI-TRN-1 the patterns template asks for the project specifics: glossary sources and official translations" "$(cat "$PATTERNS")" '## Official translations of the subject area'
assert_has "UI-TRN-15 and the key naming convention" "$(cat "$PATTERNS")" '## Key naming convention'

# ---- B/C/D: bootstrap runs against the committed tree --------------------------------------------------------
new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
run() { # <target> <layers>
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$2" --tag HEAD --source "$REPO_ROOT" 2>&1)" || RC=$?
}
ok_run() { run "$1" "$2"; [ "$RC" -eq 0 ] || fail "bootstrap exit ($1 / $2)" "rc=$RC: $(printf '%s' "$OUT" | tail -n 15)"; }
# kinds <target>: the accepted kinds of the project, from the one reader the MCP policy uses.
kinds() {
  ( cd "$REPO_ROOT" && node -e 'process.stdout.write(require("./tooling/mcp-gitlab/policy.cjs").acceptedKinds(process.argv[1]).join(","))' "$1" )
}
CORE_KINDS="$(kinds "$WORK_DIR/nonexistent")" # no .claude at all: exactly the core kinds
kind_entry() { # <target>: the translation entry as follows|route
  ( cd "$REPO_ROOT" && node -e '
    const { kindsOfConsumer, parseCoreKinds } = require("./tooling/layer-roles.cjs");
    const core = parseCoreKinds(require("fs").readFileSync("tooling/mcp-gitlab/policy.cjs", "utf8"));
    const k = kindsOfConsumer(process.argv[1], core).find((e) => e.name === "translation");
    process.stdout.write(k ? k.follows + "|" + k.route.join(",") : "none");
  ' "$1" )
}
manifest_count() { grep -c "  $2\$" "$1/.claude/instructions.yml" || true; }

new_target with
ok_run "$T" "core,tooling,stack/ui"
W="$T"
for f in .claude/skills/translator/SKILL.md .claude/agents/translator.md .claude/templates/project_patterns/translator.md \
         .claude/stack/ui/tooling/ui-translator-guard.cjs .claude/stack/ui/layer.json; do
  assert_eq "UI-TRN-1 installed: $f" "yes" "$(exists "$W/$f")"
  assert_eq "UI-TRN-1 listed once in the drift manifest: $f" "1" "$(manifest_count "$W" "$f")"
done
assert_eq "UI-TRN-1 the role files are installed at their destinations only" "no" "$(exists "$W/.claude/stack/ui/roles")"
assert_eq "UI-TRN-1 project_patterns.md is seeded" "yes" "$(exists "$W/.claude/skills/translator/project_patterns.md")"
SEEDED="$(cat "$W/.claude/skills/translator/project_patterns.md")"
assert_has "UI-TRN-1 the seeded file carries the sections" "$SEEDED" '## Key naming convention'
assert_lacks "UI-TRN-1 the seeded file lost the TEMPLATE title suffix" "$SEEDED" '(TEMPLATE)'
assert_eq "UI-TRN-1 the seeded file is outside the drift manifest" "0" "$(manifest_count "$W" ".claude/skills/translator/project_patterns.md")"
assert_lacks "UI-TRN-4 the installed skill carries no banner line of its own" "$(cat "$W/.claude/skills/translator/SKILL.md")" '[Claude Log | Translator]'
assert_eq "UI-TRN-7 the installed agent carries the hook entry in its frontmatter" "Write|Edit|MultiEdit|NotebookEdit => $HOOK_CMD" \
  "$(node -e '
    const { frontmatterPreToolUse } = require(process.argv[1] + "/tooling/layer-roles.cjs");
    const items = frontmatterPreToolUse(require("fs").readFileSync(process.argv[2], "utf8"));
    process.stdout.write(items.map((i) => i.matcher + " => " + i.commands.join("|")).join("\n"));
  ' "$REPO_ROOT" "$W/.claude/agents/translator.md")"
assert_eq "UI-TRN-7 settings.json carries no entry for the hook" "0" "$(grep -c 'ui-translator-guard' "$W/.claude/settings.json" || true)"
OTHERS="$(cd "$W/.claude/agents" && grep -l 'ui-translator-guard' ./*.md | tr '\n' ' ')"
assert_eq "UI-TRN-7 no other agent definition names the hook" "./translator.md " "$OTHERS"
assert_eq "UI-TRN-13 the kind is accepted while the layer is selected" "yes" "$(case ",$(kinds "$W")," in *,translation,*) echo yes ;; *) echo no ;; esac)"
assert_eq "UI-TRN-13/14 it follows chore, route translator then reviewer" "chore|translator,reviewer" "$(kind_entry "$W")"
assert_eq "UI-TRN-13 the core kinds are unchanged" "$CORE_KINDS" "$(kinds "$W" | sed 's/,translation//; s/,design//')"

# D: the installed hook is the one that runs, and it decides like the source copy.
mkdir -p "$W/locales" "$W/src"
printf '{"glossary": ["docs/glossary.csv"]}\n' > "$W/.claude/ui-translator.json"
installed_verdict() { # <path>
  printf '{"tool_name":"Write","tool_input":{"file_path":"%s"}}' "$1" \
    | CLAUDE_PROJECT_DIR="$W" node "$W/.claude/stack/ui/tooling/ui-translator-guard.cjs" >/dev/null 2>&1 && echo allow || echo refuse
}
assert_eq "UI-TRN-6 the installed hook allows a locale file" "allow" "$(installed_verdict locales/en.json)"
assert_eq "UI-TRN-6 the installed hook allows the glossary" "allow" "$(installed_verdict docs/glossary.csv)"
assert_eq "UI-TRN-6 the installed hook refuses code" "refuse" "$(installed_verdict src/app.ts)"
assert_eq "UI-TRN-7 the installed copy is the source copy" "$(grep -v 'VENDORED from agent-core' "$LAYER/tooling/ui-translator-guard.cjs")" \
  "$(grep -v 'VENDORED from agent-core' "$W/.claude/stack/ui/tooling/ui-translator-guard.cjs")"

# C: without the layer none of it exists
new_target without
ok_run "$T" "core,tooling"
WO="$T"
for f in .claude/skills/translator .claude/agents/translator.md .claude/templates/project_patterns/translator.md .claude/stack/ui; do
  assert_eq "UI-TRN-1 absent without the layer: $f" "no" "$(exists "$WO/$f")"
done
assert_eq "UI-TRN-14 the kind is not accepted without the layer" "$CORE_KINDS" "$(kinds "$WO")"
assert_eq "UI-TRN-14 and has no entry" "none" "$(kind_entry "$WO")"

# C: deselecting on a re-vendor removes the vendored files and the kind, keeps the seeded patterns file
printf 'my answers\n' >> "$W/.claude/skills/translator/project_patterns.md"
ok_run "$W" "core,tooling"
for f in .claude/skills/translator/SKILL.md .claude/agents/translator.md .claude/templates/project_patterns/translator.md .claude/stack/ui; do
  assert_eq "UI-TRN-1 deselecting removes: $f" "no" "$(exists "$W/$f")"
done
assert_eq "UI-TRN-1 deselecting keeps the seeded project_patterns.md" "yes" "$(exists "$W/.claude/skills/translator/project_patterns.md")"
assert_has "UI-TRN-1 with the project's edit" "$(cat "$W/.claude/skills/translator/project_patterns.md")" 'my answers'
assert_eq "UI-TRN-14 the kind is gone after deselecting" "$CORE_KINDS" "$(kinds "$W")"
assert_eq "UI-TRN-1 the run reports that the seeded file remains" "1" "$(printf '%s\n' "$OUT" | grep -c 'Kept project-owned .claude/skills/translator/project_patterns.md' || true)"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi
echo "OK: ui-translator-layer (manifest, tools, banner, index rows, hook wiring, skill rules, install / absent / deselect, kind routing) all as the facts state"
