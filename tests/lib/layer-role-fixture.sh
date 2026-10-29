#!/bin/sh
# tests/lib/layer-role-fixture.sh -- the synthetic --source repository shared by the layer-role tests
# (tests/layer-roles-bootstrap.test.sh, tests/layer-roles-checks.test.sh). Sourced, never executed.
#
# The source is a git repository holding the WORKING-TREE copy of core/ and tooling/ (so a change not yet
# committed is exercised) plus a handful of fixture stack layers under stack/, each with a layer.json:
#   fixrole     one valid role "fixer" (skill, agent with its frontmatter hook entry, patterns template, hook) and two manifest keys the
#               role mechanism does not own ("requires" at the top level, empty, "mcpTools" on the entry)
#   fixplain    a manifest with an empty roles array and a foreign key, plus one ordinary file
#   fixclash    a role named like a core role (coder)
#   fixother    a role named like fixrole's (fixer)
#   fixbad      a layer.json that is not valid JSON
#   fixmissing  an entry whose skill file is absent from the layer
#   fixfield    an entry without the required "agent" field
#   fixnohook   a role with a hook whose agent file has no frontmatter hook entry
#   fixextra    ... whose agent file has a second PreToolUse entry
#   fixdiff     ... whose agent file wires another command
# Needs git and cp -R; POSIX sh only (also run under BusyBox).

# mk_role_files <src> <layer-dir-name> <role>: the four files an entry points at.
mk_role_files() {
  _d="$1/stack/$2/roles/$3"
  mkdir -p "$_d" "$1/stack/$2/hooks"
  printf -- '---\nname: %s\ndescription: fixture role %s\n---\n# Role %s\nBody of the fixture skill.\n' "$3" "$3" "$3" > "$_d/SKILL.md"
  # The layer author writes the frontmatter hook entry (VEN-ROLE-20): one PreToolUse entry on the file-writing
  # tools, with the command of VEN-ROLE-19 for the hook written below.
  _cmd="node \"\$CLAUDE_PROJECT_DIR/.claude/stack/$2/hooks/$3-guard.cjs\""
  printf -- '---\nname: %s\ndescription: fixture agent %s\nhooks:\n  PreToolUse:\n    - matcher: "Write|Edit|MultiEdit|NotebookEdit"\n      hooks:\n        - type: command\n          command: '"'"'%s'"'"'\n---\nAgent body of %s.\n' \
    "$3" "$3" "$_cmd" "$3" > "$_d/agent.md"
  printf -- '# %s -- Project Patterns (TEMPLATE)\n\nHow to use this template: delete this preamble.\n\n## Target language\n\n* <fill in>\n' "$3" > "$_d/patterns.md"
  printf -- '#!/usr/bin/env node\n// write-boundary hook of the fixture role %s\nprocess.exit(0);\n' "$3" > "$1/stack/$2/hooks/$3-guard.cjs"
}

# mk_role_manifest <src> <layer-dir-name> <role>: a valid manifest naming that role's four files.
mk_role_manifest() {
  printf '{\n  "requires": [],\n  "roles": [\n    {\n      "name": "%s",\n      "skill": "roles/%s/SKILL.md",\n      "agent": "roles/%s/agent.md",\n      "patterns": "roles/%s/patterns.md",\n      "hook": "hooks/%s-guard.cjs",\n      "mcpTools": ["x"]\n    }\n  ]\n}\n' \
    "$3" "$3" "$3" "$3" "$3" > "$1/stack/$2/layer.json"
}

# make_role_source <dir>: builds and commits the fixture source repository at <dir>.
make_role_source() {
  _src="$1"
  mkdir -p "$_src/stack"
  cp -R "$REPO_ROOT/core" "$_src/core"
  cp -R "$REPO_ROOT/tooling" "$_src/tooling"

  mk_role_files "$_src" fixrole fixer
  mk_role_manifest "$_src" fixrole fixer

  mkdir -p "$_src/stack/fixplain"
  printf '{"roles": [], "futureKey": {"a": 1}}\n' > "$_src/stack/fixplain/layer.json"
  printf '# Plain layer note\n' > "$_src/stack/fixplain/note.md"

  mk_role_files "$_src" fixclash coder
  mk_role_manifest "$_src" fixclash coder

  mk_role_files "$_src" fixother fixer
  mk_role_manifest "$_src" fixother fixer

  mkdir -p "$_src/stack/fixbad"
  printf '{ "roles": [ \n' > "$_src/stack/fixbad/layer.json"

  mk_role_files "$_src" fixmissing ghost
  mk_role_manifest "$_src" fixmissing ghost
  rm -f "$_src/stack/fixmissing/roles/ghost/SKILL.md"

  mk_role_files "$_src" fixfield nofield
  printf '{"roles": [{"name": "nofield", "skill": "roles/nofield/SKILL.md", "patterns": "roles/nofield/patterns.md"}]}\n' > "$_src/stack/fixfield/layer.json"

  # The three ways a layer's agent file can fail to carry its hook entry (VEN-ROLE-20): none, a second one, another command.
  mk_role_files "$_src" fixnohook nohook
  mk_role_manifest "$_src" fixnohook nohook
  printf -- '---\nname: nohook\ndescription: fixture agent without the hook entry\n---\nAgent body.\n' > "$_src/stack/fixnohook/roles/nohook/agent.md"

  mk_role_files "$_src" fixextra extrahook
  mk_role_manifest "$_src" fixextra extrahook
  printf -- '---\nname: extrahook\nhooks:\n  PreToolUse:\n    - matcher: "Write|Edit|MultiEdit|NotebookEdit"\n      hooks:\n        - type: command\n          command: '"'"'node "$CLAUDE_PROJECT_DIR/.claude/stack/fixextra/hooks/extrahook-guard.cjs"'"'"'\n    - matcher: "Bash"\n      hooks:\n        - type: command\n          command: '"'"'echo second'"'"'\n---\nAgent body.\n' > "$_src/stack/fixextra/roles/extrahook/agent.md"

  mk_role_files "$_src" fixdiff diffhook
  mk_role_manifest "$_src" fixdiff diffhook
  printf -- '---\nname: diffhook\nhooks:\n  PreToolUse:\n    - matcher: "Write|Edit|MultiEdit|NotebookEdit"\n      hooks:\n        - type: command\n          command: '"'"'node "$CLAUDE_PROJECT_DIR/.claude/stack/fixdiff/hooks/another-guard.cjs"'"'"'\n---\nAgent body.\n' > "$_src/stack/fixdiff/roles/diffhook/agent.md"

  git -C "$_src" init -q
  git -C "$_src" config core.autocrlf false
  git -C "$_src" add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid \
    GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
    git -C "$_src" -c commit.gpgsign=false commit -q -m "fixture source"
}
