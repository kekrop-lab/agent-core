#!/bin/sh
# tests/lib/layer-role-runtime-fixture.sh -- shared by the layer-role RUNTIME tests (tests/layer-role-*.test.sh):
# the fixture layer roles whose MCP tool sets, policy, .mcp.json entries, guards and identity rows they check.
# Sourced, never executed; needs tests/lib/layer-role-fixture.sh sourced first (mk_role_files) and REPO_ROOT set.
#
# The fixture roles (real tool names of this repository's MCP server):
#   scribe   stack/fixtools   tools {like: tech-writer, add: [mr_thread_create], remove: [mr_update]}
#                             -> writes: handoff_signal, mr_create, mr_thread_reply, mr_thread_create
#   lurker   stack/fixtools   no `tools` at all -> the read tools only
#   labeler  stack/fixtools2  tools {like: reviewer, remove: [mr_thread_resolve]}
#                             -> writes: handoff_signal, mr_thread_create, mr_thread_reply, mr_label_verify
# POSIX sh only (also run under BusyBox).

# rt_entry <name> [<tools-json>]: one manifest role entry naming the four files mk_role_files writes.
rt_entry() {
  _tools=""
  [ -z "${2:-}" ] || _tools=",\"tools\":$2"
  printf '{"name":"%s","skill":"roles/%s/SKILL.md","agent":"roles/%s/agent.md","patterns":"roles/%s/patterns.md"%s}' \
    "$1" "$1" "$1" "$1" "$_tools"
}

# rt_manifest <base> <layer-dir-name> <entry-json>...: writes <base>/stack/<layer>/layer.json (the roles array).
rt_manifest() {
  _base="$1"; _layer="$2"; shift 2
  _list=""
  for _e in "$@"; do
    if [ -z "$_list" ]; then _list="$_e"; else _list="$_list,$_e"; fi
  done
  mkdir -p "$_base/stack/$_layer"
  printf '{"roles":[%s]}\n' "$_list" > "$_base/stack/$_layer/layer.json"
}

# rt_layers <base>: both fixture layers under <base>/stack (<base> is a repository root or a consumer's .claude).
rt_layers() {
  mk_role_files "$1" fixtools scribe
  mk_role_files "$1" fixtools lurker
  rt_manifest "$1" fixtools \
    "$(rt_entry scribe '{"like":"tech-writer","add":["mr_thread_create"],"remove":["mr_update"]}')" \
    "$(rt_entry lurker)"
  mk_role_files "$1" fixtools2 labeler
  rt_manifest "$1" fixtools2 "$(rt_entry labeler '{"like":"reviewer","remove":["mr_thread_resolve"]}')"
}
