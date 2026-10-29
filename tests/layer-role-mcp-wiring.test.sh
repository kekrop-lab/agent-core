#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for what bootstrap.sh writes for the roles of the selected layers: the `mcp-gitlab-<role>`
# server entries of `.mcp.json`, and the same names in the `enabledMcpjsonServers` pre-approval list of
# `.claude/settings.json`; also their removal when a layer is deselected. The two embedded merge scripts are
# extracted from bootstrap.sh (the same method as tests/bootstrap-mcp-json.test.sh) and run against scratch
# targets that carry the real vendored layout; no bootstrap run.
#
# Facts covered:
#   MCP-LROLE-8   one entry per role of the set in `.mcp.json`, and its name in the pre-approval list, for a layer
#                 role as for a core role (launch command, environment, merge discipline); a layer that is not
#                 selected adds none
#   MCP-LROLE-9   deselecting a layer on a re-vendor removes the entries of its roles from both files, and only
#                 the entries a previous layer role owned; a re-run with the same layers changes neither file
#   MCP-LROLE-15  with no layer that ships roles, both files hold the seven core roles in the core order
#   MCP-REG-4     an entry is written for every role of the set whether or not the project dispatches it
#   MCP-LROLE-4   the `roles` and `installed-roles` commands of layer-roles.cjs read the same set the policy does
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core CI job (POSIX tools
# only). Needs bash, git, node on PATH; no network.
#
# Usage: bash tests/layer-role-mcp-wiring.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
LAYER_ROLES="$REPO_ROOT/tooling/layer-roles.cjs"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"
. "$SCRIPT_DIR/lib/layer-role-runtime-fixture.sh"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-role-mcp-wiring-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }

CORE_NAMES="architect,coder,devops,tech-writer,reviewer,qa,runner"

# Extract the two embedded node scripts by their heredoc boundaries.
extract_heredoc() { # <start-marker> <end-marker> <out>
  _s="$(grep -n -F "$1" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
  _e="$(grep -n -x "$2" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
  [ -n "$_s" ] && [ -n "$_e" ] || { echo "ERROR: could not locate the $2 heredoc in bootstrap.sh" >&2; exit 1; }
  sed -n "$((_s + 1)),$((_e - 1))p" "$BOOTSTRAP_SH" > "$3"
  node --check "$3" || { echo "ERROR: the extracted $2 script is not valid JavaScript" >&2; exit 1; }
}
extract_heredoc "cat > \"\$mcp_merge_js\" <<'MCP_NODE_EOF'" MCP_NODE_EOF "$WORK_DIR/mcp-merge.cjs"
extract_heredoc "cat > \"\$merge_js\" <<'NODE_EOF'" NODE_EOF "$WORK_DIR/settings-merge.cjs"

# A scratch consumer target: the real tooling vendored at .claude/tooling, the fixture layers vendored at
# .claude/stack, a git repository with a committed .mcp.json that names a host (arms the pre-approval list).
T="$WORK_DIR/target"
mkdir -p "$T/.claude"
cp -R "$REPO_ROOT/tooling" "$T/.claude/tooling"
rt_layers "$T/.claude"
git -C "$T" init -q
set_layers() { printf '# instructions\n# layers: %s\n' "$1" > "$T/.claude/instructions.yml"; }

# run_mcp <prev-roles-file>: the .mcp.json merge, as wire_mcp_json() calls it.
run_mcp() {
  MCP_OUT="$(node "$WORK_DIR/mcp-merge.cjs" "$T/.mcp.json" "$T" "http://localhost:8929" "3" "" "" ".claude/mcp-gitlab-config.json" \
    ".claude/tooling/mcp-gitlab/supervisor.cjs" "test" "${1:-}" 2>&1)" || fail "mcp merge exit" "$MCP_OUT"
}
# run_settings <prev-roles-file>: the settings.json merge, as wire_settings_json() calls it.
run_settings() {
  : > "$WORK_DIR/stylenote"
  SET_OUT="$(node "$WORK_DIR/settings-merge.cjs" "$T/.claude/settings.json" "$T" "$WORK_DIR/stylenote" "" "${1:-}" 2>&1)" || fail "settings merge exit" "$SET_OUT"
}
servers() { node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(Object.keys(d.mcpServers||{}).join(","))' "$T/.mcp.json"; }
approvals() { node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write((d.enabledMcpjsonServers||[]).join(","))' "$T/.claude/settings.json"; }
entry_json() { node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(JSON.stringify(d.mcpServers[process.argv[2]]))' "$T/.mcp.json" "$1"; }
prefixed() { # <comma list> -> mcp-gitlab-<each>
  printf '%s' "$1" | sed 's/[^,][^,]*/mcp-gitlab-&/g'
}
arm() { # commits the current .mcp.json so the host-discovery check reads it from git HEAD
  git -C "$T" add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
    git -C "$T" -c commit.gpgsign=false commit -q --allow-empty -m "$1"
}

# ---- A: no layer that ships roles: the seven core entries, exactly (MCP-LROLE-15, MCP-REG-4) ----------------
set_layers "core,tooling"
run_mcp
assert_eq "A1 .mcp.json holds the core roles in the core order" "$(prefixed "$CORE_NAMES")" "$(servers)"
CORE_ENTRY_CODER="$(entry_json mcp-gitlab-coder)"
cp "$T/.mcp.json" "$WORK_DIR/mcp.core.json"
arm "core mcp"
run_settings
assert_eq "A2 the pre-approval list is the core roles in the core order" "$(prefixed "$CORE_NAMES")" "$(approvals)"
cp "$T/.claude/settings.json" "$WORK_DIR/settings.core.json"

# ---- B: a selected layer's roles get an entry and an approval, built like a core role's (MCP-LROLE-8) -------
set_layers "core,tooling,stack/fixtools"
run_mcp
assert_eq "B1 the layer roles join the entries, after the core ones" "$(prefixed "$CORE_NAMES,scribe,lurker")" "$(servers)"
assert_eq "B2 a layer role's entry has a core role's launch command" \
  "$(printf '%s' "$CORE_ENTRY_CODER" | sed 's/"MCP_GITLAB_ROLE":"coder"/"MCP_GITLAB_ROLE":"scribe"/')" "$(entry_json mcp-gitlab-scribe)"
assert_has "B2 and names its own role in MCP_GITLAB_ROLE" "$(entry_json mcp-gitlab-lurker)" '"MCP_GITLAB_ROLE":"lurker"'
assert_eq "B3 a layer that is not selected adds none (labeler is in fixtools2)" "no" "$(case "$(servers)" in *labeler*) echo yes ;; *) echo no ;; esac)"
assert_eq "B4 the core entries are untouched" "$CORE_ENTRY_CODER" "$(entry_json mcp-gitlab-coder)"
cp "$T/.mcp.json" "$WORK_DIR/mcp.layer.json"
run_settings
assert_eq "B5 the pre-approval list names the layer roles too" "$(prefixed "$CORE_NAMES,scribe,lurker")" "$(approvals)"
cp "$T/.claude/settings.json" "$WORK_DIR/settings.layer.json"
# the project's own entries of both files survive
node -e '
  const fs = require("fs");
  const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  m.mcpServers["my-own"] = { command: "node", args: ["mine.js"] };
  m.mcpServers["mcp-gitlab-ghost"] = { command: "node", args: ["old.js"], env: { MCP_GITLAB_ROLE: "ghost" } };
  fs.writeFileSync(process.argv[1], JSON.stringify(m, null, 2) + "\n");
  const s = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  s.enabledMcpjsonServers.push("my-own", "mcp-gitlab-ghost");
  fs.writeFileSync(process.argv[2], JSON.stringify(s, null, 2) + "\n");
' "$T/.mcp.json" "$T/.claude/settings.json"
# a re-run at the same layers changes neither file (MCP-LROLE-9)
printf 'scribe\nlurker\n' > "$WORK_DIR/prev-same"
BEFORE_MCP="$(cat "$T/.mcp.json")"; BEFORE_SET="$(cat "$T/.claude/settings.json")"
run_mcp "$WORK_DIR/prev-same"
run_settings "$WORK_DIR/prev-same"
assert_eq "B6 a re-run with the same layers leaves .mcp.json byte-identical" "$BEFORE_MCP" "$(cat "$T/.mcp.json")"
assert_eq "B6 and settings.json" "$BEFORE_SET" "$(cat "$T/.claude/settings.json")"
assert_has "B6 .mcp.json reports it unchanged" "$MCP_OUT" "already up to date"

# ---- C: deselecting the layer removes exactly what its roles owned (MCP-LROLE-9) ------------------------------
set_layers "core,tooling"
rm -rf "$T/.claude/stack/fixtools"   # the ordinary pruning of the layer's vendored files
run_mcp "$WORK_DIR/prev-same"
assert_eq "C1 the entries of the deselected layer's roles are gone; the rest stay" \
  "$(prefixed "$CORE_NAMES"),my-own,mcp-gitlab-ghost" "$(servers)"
assert_has "C1 the run says what it removed" "$MCP_OUT" "removed the server entry of scribe, lurker"
run_settings "$WORK_DIR/prev-same"
assert_eq "C2 the names are gone from the pre-approval list; the rest stay" \
  "$(prefixed "$CORE_NAMES"),my-own,mcp-gitlab-ghost" "$(approvals)"
assert_has "C2 the run says what it removed" "$SET_OUT" "removed mcp-gitlab-scribe, mcp-gitlab-lurker"
# an entry that no previous layer role owned is never removed, whatever its name; a second run is a no-op
run_mcp "$WORK_DIR/prev-same"
assert_has "C3 a second run changes nothing" "$MCP_OUT" "already up to date"
assert_eq "C3 the unowned entry stays" "yes" "$(case "$(servers)" in *mcp-gitlab-ghost*) echo yes ;; *) echo no ;; esac)"

# ---- D: without the previous run's role list nothing is removed (a first run, or an older module) -------------
cp "$WORK_DIR/mcp.layer.json" "$T/.mcp.json"
run_mcp
assert_eq "D1 no list: the entries stay" "$(prefixed "$CORE_NAMES,scribe,lurker")" "$(servers)"
run_mcp "$WORK_DIR/does-not-exist"
assert_eq "D2 a list that is not there: the entries stay" "$(prefixed "$CORE_NAMES,scribe,lurker")" "$(servers)"

# ---- E: the role set commands of layer-roles.cjs read the same set (MCP-LROLE-4) -----------------------------------
set_layers "core,tooling,stack/fixtools2,stack/fixtools"
rt_layers "$T/.claude"
assert_eq "E1 roles --project: core roles, then the roles of the recorded layers in line order" \
  "$CORE_NAMES,labeler,scribe,lurker" "$(node "$LAYER_ROLES" roles --project "$T" | paste -sd, -)"
assert_eq "E2 roles --only layer omits the core roles" "labeler,scribe,lurker" "$(node "$LAYER_ROLES" roles --project "$T" --only layer | paste -sd, -)"
set_layers "core,tooling"
assert_eq "E3 a layer that is not recorded is never read" "$CORE_NAMES" "$(node "$LAYER_ROLES" roles --project "$T" | paste -sd, -)"
assert_eq "E4 installed-roles reads every manifest vendored in the target (the previous run's set)" \
  "scribe,lurker,labeler" "$(node "$LAYER_ROLES" installed-roles --target "$T" | paste -sd, -)"
mkdir -p "$T/.claude/stack/fixbad"
printf '{ "roles": [ \n' > "$T/.claude/stack/fixbad/layer.json"
assert_eq "E5 installed-roles skips a manifest that cannot be read" \
  "scribe,lurker,labeler" "$(node "$LAYER_ROLES" installed-roles --target "$T" | paste -sd, -)"
set_layers "core,tooling,stack/fixbad"
BAD_RC=0
BAD_OUT="$(node "$LAYER_ROLES" roles --project "$T" 2>&1)" || BAD_RC=$?
assert_eq "E6 roles --project refuses an invalid recorded manifest" "1" "$BAD_RC"
assert_has "E6 naming the layer" "$BAD_OUT" "stack/fixbad/layer.json"

# ---- F: this repository's own core role list is the core/skills directories ---------------------------------------------
assert_eq "F1 CORE_ROLES is the set of core/skills/* directories" \
  "$(ls "$REPO_ROOT/core/skills" | sort | paste -sd, -)" \
  "$(node -e 'process.stdout.write(require(process.argv[1]).CORE_ROLES.slice().sort().join(","))' "$LAYER_ROLES")"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: .mcp.json and the pre-approval list carry a server per role of the set, layer roles included, and drop them when the layer is deselected (cases A-F)"
