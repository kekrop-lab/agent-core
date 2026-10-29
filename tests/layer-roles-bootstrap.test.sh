#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Table-driven oracle for the roles a stack layer ships (stack/<name>/layer.json), as installed by
# bootstrap.sh: REAL `bootstrap.sh --tag HEAD --source <fixture repo>` runs against scratch consumer
# repositories. The fixture source (tests/lib/layer-role-fixture.sh) is the working-tree core/ and
# tooling/ plus fixture layers, so nothing here depends on a layer this repository does not ship yet.
#
# Facts covered:
#   VEN-ROLE-1   the manifest is stack/<name>/layer.json, vendored with the layer; a layer without one
#                ships no roles
#   VEN-ROLE-2   a manifest that is not valid JSON is refused; an empty roles array ships nothing
#   VEN-ROLE-3   an entry's name and files; a missing required field is refused
#   VEN-ROLE-4   keys the role mechanism does not own reach the consumer unchanged
#   VEN-ROLE-5   invalid manifest / entry / absent declared file / hook entry missing, extra or different in the
#                agent frontmatter: refused, the target untouched
#   VEN-ROLE-6   a name taken by a core role or by another selected layer: refused, the target untouched
#   VEN-ROLE-7   skill, agent and patterns template land where a core role's do, only while selected,
#                and nowhere under .claude/stack/<layer>/
#   VEN-ROLE-8   the hook is vendored with the layer and wired only in the installed agent's frontmatter, never in
#                settings.json; a stale settings.json entry of an earlier version is removed, other entries kept
#   VEN-ROLE-9   project_patterns.md is seeded once from the installed template, never over an edit
#   VEN-ROLE-10  deselecting removes the vendored role files (the agent carries the hook entry), keeps the seeded file
#   VEN-ROLE-11  the drift guard tracks every installed role file
#   VEN-ROLE-12  a re-run at the same tag changes nothing and reports no role change
#   VEN-ROLE-20  the installed agent is the layer's file plus the VENDORED header (the author's hook entry intact);
#                a missing, extra or different entry is refused before anything is written
#   VEN-ROLE-16  a layer set without roles gets exactly what it got before
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core-coreutils CI job
# (the drift guard needs GNU sha256sum). A real bootstrap run is slow, so each is made once and reused.
# Needs bash, git, node and GNU coreutils on PATH; no network.
#
# Usage: bash tests/layer-roles-bootstrap.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"
. "$SCRIPT_DIR/lib/manifest-diff.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
# The drift guard's first check is `sha256sum -c --strict`, which BusyBox lacks.
SHA_VERSION_TEXT="$(sha256sum --version 2>&1 || true)"
case "$SHA_VERSION_TEXT" in *GNU*) true ;; *) false ;; esac \
  || { echo "ERROR: GNU coreutils sha256sum required (the drift guard runs sha256sum -c --strict)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-roles-bootstrap-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }
exists() { [ -e "$1" ] && echo yes || echo no; }

SRC="$WORK_DIR/src"
make_role_source "$SRC"

new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
# run <target> <layers>: sets OUT and RC; a non-zero exit is reported by the caller's own assertions.
run() {
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$2" --tag HEAD --source "$SRC" 2>&1)" || RC=$?
}
run_ok() { run "$1" "$2"; [ "$RC" -eq 0 ] || fail "bootstrap exit ($1 / $2)" "rc=$RC: $(printf '%s' "$OUT" | tail -n 15)"; }
manifest_count() { grep -c "  $2\$" "$1/.claude/instructions.yml" || true; }
# hook_entries <target>: PreToolUse commands that mention the fixture hook, with their matchers.
hook_entries() {
  node -e '
    const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const out = [];
    for (const g of (s.hooks && s.hooks.PreToolUse) || []) {
      for (const h of g.hooks || []) {
        if (typeof h.command === "string" && h.command.includes("fixer-guard.cjs")) out.push(g.matcher + " => " + h.command);
      }
    }
    process.stdout.write(out.join("\n"));
  ' "$1/.claude/settings.json"
}
# agent_hook_entries <target>: the PreToolUse entries of the installed fixer agent's frontmatter.
agent_hook_entries() {
  node -e '
    const { frontmatterPreToolUse } = require(process.argv[1] + "/tooling/layer-roles.cjs");
    const items = frontmatterPreToolUse(require("fs").readFileSync(process.argv[2], "utf8"));
    process.stdout.write(items.map((i) => i.matcher + " => " + i.commands.join("|")).join("\n"));
  ' "$REPO_ROOT" "$1/.claude/agents/fixer.md"
}
# tree_sum <target>: a content digest of everything bootstrap writes under .claude/ plus the hook wiring.
tree_sum() { ( cd "$1" && find .claude -type f | sort | while read -r f; do sha256sum "$f"; done ); }
drift() { ( cd "$1" && sh .claude/tooling/instructions-drift.sh 2>&1 ); }
commit_all() {
  ( cd "$1" && git add -A >/dev/null 2>&1 \
    && GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
       git commit -q --allow-empty -m "$2" >/dev/null 2>&1 )
}

# ---- A: a layer set without roles is exactly what it was before (VEN-ROLE-16, VEN-ROLE-1, VEN-ROLE-2) ----
new_target base
run_ok "$T" "core,tooling"
BASE="$T"
new_target plain
run_ok "$T" "core,tooling,stack/fixplain"
PLAIN="$T"
assert_eq "A1 an empty roles array installs no role" "no" "$(exists "$PLAIN/.claude/skills/fixer")"
assert_eq "A1 the plain layer is vendored under .claude/stack" "yes" "$(exists "$PLAIN/.claude/stack/fixplain/note.md")"
assert_eq "A1 its manifest is vendored with the layer" "yes" "$(exists "$PLAIN/.claude/stack/fixplain/layer.json")"
assert_eq "A1 settings.json is identical to the one without the layer" \
  "$(cat "$BASE/.claude/settings.json")" "$(cat "$PLAIN/.claude/settings.json")"
# The manifests differ only by the layer's own lines.
STRIP='/stack\/fixplain\//d; /^# layers:/d'
assert_eq "A2 manifest hashes identical apart from the layer's own files" \
  "$(sed "$STRIP" "$BASE/.claude/instructions.yml")" "$(sed "$STRIP" "$PLAIN/.claude/instructions.yml")"
# Diagnostics only (#940): a failed A2 once left no evidence of WHICH file's hash differed between the two
# installs, so on a mismatch print both manifests' diff and the per-path hashes into the failure list.
if [ "$(sed "$STRIP" "$BASE/.claude/instructions.yml")" != "$(sed "$STRIP" "$PLAIN/.claude/instructions.yml")" ]; then
  fail "A2 evidence" "$(manifest_diff_report base "$BASE/.claude/instructions.yml" plain "$PLAIN/.claude/instructions.yml" "$STRIP" "$BASE" "$PLAIN")"
fi
assert_eq "A2 the same project-owned files are seeded" \
  "$(cd "$BASE" && find .claude -type f ! -path '.claude/stack/*' | sort)" \
  "$(cd "$PLAIN" && find .claude -type f ! -path '.claude/stack/*' | sort)"
assert_eq "A3 no layer-role hook entry without roles" "" "$(hook_entries "$PLAIN")"

# ---- B: a layer that ships a role installs it (VEN-ROLE-7, 8, 9, 4, 3) --------------------------------
new_target withrole
run_ok "$T" "core,tooling,stack/fixrole"
R="$T"
assert_eq "B1 skill lands where a core role's does" "yes" "$(exists "$R/.claude/skills/fixer/SKILL.md")"
assert_eq "B1 agent lands where a core role's does" "yes" "$(exists "$R/.claude/agents/fixer.md")"
assert_eq "B1 patterns template lands where a core role's does" "yes" "$(exists "$R/.claude/templates/project_patterns/fixer.md")"
assert_eq "B1 the skill is not also copied under the layer" "no" "$(exists "$R/.claude/stack/fixrole/roles")"
assert_eq "B1 the hook stays at its layer path" "yes" "$(exists "$R/.claude/stack/fixrole/hooks/fixer-guard.cjs")"
assert_eq "B1 the manifest is vendored with the layer" "yes" "$(exists "$R/.claude/stack/fixrole/layer.json")"
assert_eq "B2 frontmatter first, VENDORED header right after it (skill)" "---" "$(head -n1 "$R/.claude/skills/fixer/SKILL.md")"
assert_has "B2 the skill carries the VENDORED header" "$(cat "$R/.claude/skills/fixer/SKILL.md")" "VENDORED from agent-core@HEAD"
assert_has "B2 the agent carries the VENDORED header" "$(cat "$R/.claude/agents/fixer.md")" "VENDORED from agent-core@HEAD"
assert_eq "B2 the skill body is byte-for-byte the layer's" \
  "$(tail -n 2 "$SRC/stack/fixrole/roles/fixer/SKILL.md")" "$(tail -n 2 "$R/.claude/skills/fixer/SKILL.md")"
for f in .claude/skills/fixer/SKILL.md .claude/agents/fixer.md .claude/templates/project_patterns/fixer.md \
         .claude/stack/fixrole/hooks/fixer-guard.cjs .claude/stack/fixrole/layer.json; do
  assert_eq "B3 manifest lists $f once" "1" "$(manifest_count "$R" "$f")"
done
assert_eq "B3 the seeded patterns file is not in the manifest" "0" "$(manifest_count "$R" ".claude/skills/fixer/project_patterns.md")"
assert_eq "B4 the manifest reaches the consumer unchanged (foreign keys kept)" \
  "$(cat "$SRC/stack/fixrole/layer.json")" "$(cat "$R/.claude/stack/fixrole/layer.json")"
HOOK_ENTRY='Write|Edit|MultiEdit|NotebookEdit => node "$CLAUDE_PROJECT_DIR/.claude/stack/fixrole/hooks/fixer-guard.cjs"'
assert_eq "B5 the installed agent's frontmatter carries the hook as a PreToolUse entry on the file-writing tools" \
  "$HOOK_ENTRY" "$(agent_hook_entries "$R")"
assert_eq "B5 settings.json carries no entry for the layer role's hook" "" "$(hook_entries "$R")"
assert_eq "B5 the installed agent is the layer's file plus the VENDORED header only" \
  "$(cat "$SRC/stack/fixrole/roles/fixer/agent.md")" \
  "$(grep -v 'VENDORED from agent-core@HEAD' "$R/.claude/agents/fixer.md" | sed '/^$/d')"
PATTERNS="$(cat "$R/.claude/skills/fixer/project_patterns.md")"
assert_eq "B6 patterns seeded from the template" "yes" "$(exists "$R/.claude/skills/fixer/project_patterns.md")"
assert_lacks "B6 seeded file carries no VENDORED header" "$PATTERNS" "VENDORED from agent-core"
assert_lacks "B6 seeded file lost the TEMPLATE suffix" "$PATTERNS" "(TEMPLATE)"
assert_lacks "B6 seeded file lost the fill-in preamble" "$PATTERNS" "delete this preamble"
assert_has "B6 seeded file keeps the sections" "$PATTERNS" "## Target language"
assert_has "B6 the run says it seeded the file" "$OUT" "project file: .claude/skills/fixer/project_patterns.md seeded from"
assert_lacks "B7 the run reports no settings.json wiring of the hook" "$OUT" "layer role hook"

# ---- C: a re-run at the same tag changes nothing (VEN-ROLE-12) -----------------------------------------
BEFORE="$(tree_sum "$R")"
run_ok "$R" "core,tooling,stack/fixrole"
assert_eq "C1 every file under .claude/ is byte-identical after the second run" "$BEFORE" "$(tree_sum "$R")"
assert_lacks "C2 the second run reports no hook change" "$OUT" "layer role hook"
assert_lacks "C2 the second run seeds nothing" "$OUT" "seeded from"
assert_eq "C3 the frontmatter hook entry is not duplicated" "$HOOK_ENTRY" "$(agent_hook_entries "$R")"
assert_eq "C3 settings.json still carries no entry for it" "" "$(hook_entries "$R")"

# ---- D: the drift guard tracks every installed role file (VEN-ROLE-11) ---------------------------------
commit_all "$R" "vendored"
assert_eq "D1 the guard is green on a fresh install" "0" "$(cd "$R" && sh .claude/tooling/instructions-drift.sh >/dev/null 2>&1 && echo 0 || echo 1)"
for f in .claude/skills/fixer/SKILL.md .claude/agents/fixer.md .claude/templates/project_patterns/fixer.md .claude/stack/fixrole/hooks/fixer-guard.cjs .claude/stack/fixrole/layer.json; do
  cp "$R/$f" "$WORK_DIR/saved"
  printf 'hand edit\n' >> "$R/$f"
  assert_eq "D2 a hand edit of $f fails the guard" "1" "$(cd "$R" && sh .claude/tooling/instructions-drift.sh >/dev/null 2>&1 && echo 0 || echo 1)"
  cp "$WORK_DIR/saved" "$R/$f"
  rm "$R/$f"
  assert_eq "D3 deleting $f fails the guard" "1" "$(cd "$R" && sh .claude/tooling/instructions-drift.sh >/dev/null 2>&1 && echo 0 || echo 1)"
  cp "$WORK_DIR/saved" "$R/$f"
done
assert_eq "D4 the guard is green again once the files are restored" "0" "$(cd "$R" && sh .claude/tooling/instructions-drift.sh >/dev/null 2>&1 && echo 0 || echo 1)"
printf 'stray\n' > "$R/.claude/skills/fixer/extra.md"
( cd "$R" && git add -A >/dev/null 2>&1 )
assert_eq "D5 an unlisted extra file under the role's vendored paths fails the guard" "1" "$(cd "$R" && sh .claude/tooling/instructions-drift.sh >/dev/null 2>&1 && echo 0 || echo 1)"
rm -f "$R/.claude/skills/fixer/extra.md"
( cd "$R" && git add -A >/dev/null 2>&1 )
assert_eq "D6 the seeded project_patterns.md is not guarded (an edit passes)" "0" \
  "$(printf 'my answers\n' >> "$R/.claude/skills/fixer/project_patterns.md"; cd "$R" && sh .claude/tooling/instructions-drift.sh >/dev/null 2>&1 && echo 0 || echo 1)"

# ---- E: the seeded file is never overwritten; deselection (VEN-ROLE-9, VEN-ROLE-10) ---------------------
# A settings.json entry for the hook as an earlier version wired it, and a hook of the project's own in the
# same group list: the re-run removes the first (VEN-ROLE-8) and leaves the second and every other key.
node -e '
  const fs = require("fs");
  const f = process.argv[1];
  const s = JSON.parse(fs.readFileSync(f, "utf8"));
  s.hooks.PreToolUse.push({ matcher: "Write|Edit|MultiEdit|NotebookEdit", hooks: [{ type: "command", shell: "bash", command: "node \"$CLAUDE_PROJECT_DIR/.claude/stack/fixrole/hooks/fixer-guard.cjs\"", statusMessage: "fixer write-boundary guard" }] });
  s.hooks.PreToolUse.push({ matcher: "Bash", hooks: [{ type: "command", command: "echo project-own-hook" }] });
  s.customKey = { keep: true };
  fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n");
' "$R/.claude/settings.json"
assert_has "E0 the stale entry is in place" "$(hook_entries "$R")" "fixer-guard.cjs"
run_ok "$R" "core,tooling,stack/fixrole"
assert_eq "E0 the stale settings.json entry of the old wiring is removed" "" "$(hook_entries "$R")"
assert_has "E0 the run reports the removal" "$OUT" "layer role hook: removed the settings.json PreToolUse entry"
assert_eq "E0 a hook of the project's own survives" "1" \
  "$(node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(JSON.stringify(s.hooks.PreToolUse).split("project-own-hook").length-1))' "$R/.claude/settings.json")"
assert_eq "E0 the frontmatter entry is untouched by the removal" "$HOOK_ENTRY" "$(agent_hook_entries "$R")"
assert_has "E1 an existing patterns file is left untouched" "$OUT" "project file: .claude/skills/fixer/project_patterns.md already exists"
assert_has "E1 the edit survives the re-run" "$(cat "$R/.claude/skills/fixer/project_patterns.md")" "my answers"
run_ok "$R" "core,tooling"
for f in .claude/skills/fixer/SKILL.md .claude/agents/fixer.md .claude/templates/project_patterns/fixer.md .claude/stack/fixrole/hooks/fixer-guard.cjs .claude/stack/fixrole/layer.json; do
  assert_eq "E2 deselection removes $f" "no" "$(exists "$R/$f")"
done
assert_eq "E2 the layer directory is gone" "no" "$(exists "$R/.claude/stack/fixrole")"
assert_eq "E3 the hook entry went with the agent definition that carried it" "no" "$(exists "$R/.claude/agents/fixer.md")"
assert_eq "E3 settings.json holds no entry for it" "" "$(hook_entries "$R")"
assert_eq "E3 a hook of the project's own survives" "1" \
  "$(node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(JSON.stringify(s.hooks.PreToolUse).split("project-own-hook").length-1))' "$R/.claude/settings.json")"
assert_eq "E3 other keys of settings.json survive" "true" \
  "$(node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(s.customKey.keep))' "$R/.claude/settings.json")"
assert_eq "E4 the seeded patterns file stays" "yes" "$(exists "$R/.claude/skills/fixer/project_patterns.md")"
assert_has "E4 the edited content stays" "$(cat "$R/.claude/skills/fixer/project_patterns.md")" "my answers"
assert_has "E4 the run reports that it remains" "$OUT" "Kept project-owned .claude/skills/fixer/project_patterns.md"
commit_all "$R" "deselected"
assert_eq "E5 the drift guard is green after deselection" "0" "$(cd "$R" && sh .claude/tooling/instructions-drift.sh >/dev/null 2>&1 && echo 0 || echo 1)"

# ---- F: collisions are refused before anything is written (VEN-ROLE-6) -------------------------------
new_target clash_core
run "$T" "core,tooling,stack/fixclash"
assert_eq "F1 a role named like a core role is refused" "1" "$RC"
assert_has "F1 the message names the role and the layer manifest" "$OUT" 'role name "coder" declared by stack/fixclash/layer.json'
assert_has "F1 the message names the core owner" "$OUT" "core role"
assert_eq "F1 nothing was written" "no" "$(exists "$T/.claude")"

new_target clash_layer
run "$T" "core,tooling,stack/fixrole,stack/fixother"
assert_eq "F2 a role named like another selected layer's role is refused" "1" "$RC"
assert_has "F2 the message names the role and both manifests" "$OUT" 'role name "fixer" declared by stack/fixother/layer.json'
assert_has "F2 the message names the first owner" "$OUT" "stack/fixrole/layer.json"
assert_eq "F2 nothing was written" "no" "$(exists "$T/.claude")"

new_target clash_unselected
run_ok "$T" "core,tooling,stack/fixrole"
assert_eq "F3 a colliding layer that is not selected is never read" "yes" "$(exists "$T/.claude/skills/fixer/SKILL.md")"

# ---- G: an invalid manifest, entry or declared file is refused before anything is written (VEN-ROLE-5/2/3)
new_target bad_json
run "$T" "core,tooling,stack/fixbad"
assert_eq "G1 a manifest that is not valid JSON is refused" "1" "$RC"
assert_has "G1 the message names the layer manifest" "$OUT" "stack/fixbad/layer.json: not valid JSON"
assert_eq "G1 nothing was written" "no" "$(exists "$T/.claude")"

new_target bad_file
run "$T" "core,tooling,stack/fixmissing"
assert_eq "G2 a declared file absent at the tag is refused" "1" "$RC"
assert_has "G2 the message names layer, entry, field and path" "$OUT" 'stack/fixmissing/layer.json: role entry "ghost" field "skill" names stack/fixmissing/roles/ghost/SKILL.md'
assert_eq "G2 nothing was written" "no" "$(exists "$T/.claude")"

new_target bad_field
run "$T" "core,tooling,stack/fixfield"
assert_eq "G3 an entry without a required field is refused" "1" "$RC"
assert_has "G3 the message names the entry and the field" "$OUT" 'role entry #1 lacks the required field "agent"'
assert_eq "G3 nothing was written" "no" "$(exists "$T/.claude")"

# The layer author's frontmatter hook entry is verified before anything is written (VEN-ROLE-5, VEN-ROLE-20).
new_target hook_missing
run "$T" "core,tooling,stack/fixnohook"
assert_eq "G4 an agent file without the hook entry is refused" "1" "$RC"
assert_has "G4 the message names layer, entry, field and what is missing" "$OUT" 'stack/fixnohook/layer.json: role entry "nohook" field "agent" (roles/nohook/agent.md) has no hooks.PreToolUse entry'
assert_has "G4 the message gives the command that is required" "$OUT" 'node "$CLAUDE_PROJECT_DIR/.claude/stack/fixnohook/hooks/nohook-guard.cjs"'
assert_eq "G4 nothing was written" "no" "$(exists "$T/.claude")"

new_target hook_extra
run "$T" "core,tooling,stack/fixextra"
assert_eq "G5 an agent file with a second PreToolUse entry is refused" "1" "$RC"
assert_has "G5 the message counts the entries" "$OUT" 'role entry "extrahook" field "agent" (roles/extrahook/agent.md) has 2 hooks.PreToolUse entries with 2 command(s)'
assert_eq "G5 nothing was written" "no" "$(exists "$T/.claude")"

new_target hook_diff
run "$T" "core,tooling,stack/fixdiff"
assert_eq "G6 an agent file wiring another command is refused" "1" "$RC"
assert_has "G6 the message names the wired command" "$OUT" 'another-guard.cjs'
assert_eq "G6 nothing was written" "no" "$(exists "$T/.claude")"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: layer roles install only while the layer is selected, are removed on deselection, are refused on collision or an invalid manifest, are tracked by the drift guard, and a re-run changes nothing (cases A-G)"
