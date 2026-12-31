# shellcheck shell=sh
# ui-run-ended.sh — sourced by the job scripts of the UI layers around `scan`, `self-test` and `compare`: a command that ends with a status
# above 128 (killed, TERM, out of heap memory) gets the line that says so, then what was finished is put into the store (facts UI-WA-116,
# UI-WA-117, UI-WEB-700, UI-WEB-701). POSIX sh only; every name carries a prefix, a consumer's whole command is evaluated in the same shell.
#
#   ui_run_watch <name> <command>...   runs the command with a run record outside the artifact; the status is left in ui_run_status and
#                                      a TERM or INT that reached this shell meanwhile in ui_run_signalled. It never fails by itself.
#   ui_run_ended [<tool> <out>]        for a status above 128: the line, `node <tool> rebuild` over the record into <out>, and the exit
#                                      with that status. Else it removes the record.
#   ui_run_return                      after the two: the exit of a shell that got TERM or INT while the command ran, else the status.

# The line of a status the last watched command left, on the standard error the script had when it sourced this file: the caller may
# have redirected that of the command.
exec 3>&2

ui_run_watch() {
  ui_run_name="$1"
  shift
  ui_run_dir="$(mktemp -d)"
  ui_run_id="${ui_run_dir##*/}"
  ui_run_status=0
  ui_run_signalled=""
  # A trap that only notes: the shell waits for the command and goes on, so a TERM to the whole group still gives the line.
  trap 'ui_run_signalled=143' TERM
  trap 'ui_run_signalled=130' INT
  UI_RUN_RECORD="$ui_run_dir/record" UI_RUN_ID="$ui_run_id" "$@" || ui_run_status=$?
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

ui_run_ended() {
  if [ "$ui_run_status" -gt 128 ]; then
    node .claude/stack/ui/tooling/ui-run-record.cjs report --record "$ui_run_dir/record" --id "$ui_run_id" --name "$ui_run_name" --status "$ui_run_status" >&3 || true
    if [ -n "${1:-}" ]; then
      node "$1" rebuild --record "$ui_run_dir/record" --id "$ui_run_id" --out "$2" >&3 2>&1 || true
    fi
    rm -rf "$ui_run_dir"
    exit "$ui_run_status"
  fi
  rm -rf "$ui_run_dir"
}

ui_run_return() {
  if [ -n "$ui_run_signalled" ]; then
    exit "$ui_run_signalled"
  fi
  return "$ui_run_status"
}
