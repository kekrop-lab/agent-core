# ui-app-root.sh — the application root for the UI job scripts of stack/ui-web and stack/ui-react-native. It is SOURCED
# (`. "$(dirname "$0")/../../ui/tooling/ui-app-root.sh"`) by a script that already ran `set -eu`; it is not run on its own.
# The facts are UI-ROOT-30 to UI-ROOT-37.
#
# The value comes from the command line of tooling/project-layout.cjs, the one reader of .claude/project-layout.json
# (TOOL-ROOT-7): `value` prints `.` for the repository root, else the directory relative to the repository root. The
# module sits at the same relative path from a layer's tooling folder in this repository and in a consumer
# (`../../../tooling/project-layout.cjs`), and is looked for from the path of the running script, so a project that
# vendored an older tag without the module, or that has no layout file, takes the branch below that changes nothing.
#
# The names of this file all start with `ui_app_root_`: a consumer's whole-command override is evaluated in the same shell, so a generic name
# (an `APP_ROOT` of the project's own CI variables) must never be read or written here. Every function returns the status of its own
# command: a caller may run it through `||`, `&&` or `if`, where `set -e` is off inside the body.
#
# After sourcing:
#   ui_app_root_dir        `.` for the repository root, else the application root relative to the repository root (`app`)
#   ui_app_root_prefix     empty for the repository root, else `app/`; put it in front of a file looked for from the repository root
#   ui_app_root_where       `the repository root`, or `the application root (app)`, for the refusals of a missing or doubled lockfile
#   ui_app_root_repo       the absolute repository root (the current directory of the script, which has moved there)
#   ui_app_root_in CMD...   runs the command with the application root as the working directory
#   ui_app_root_in_eval STR evals the string with the application root as the working directory
#   ui_app_root_publish    once a build ended: moves the storybook-static of the application root to the one of the
#                          repository root, where the artifacts, the reuse and the board look for it; nothing for the root
#
# For the repository root nothing is changed: the working directory stays what the caller started in, no command is
# wrapped and no line is printed. For another value the script moves to the repository root first, so every path the
# scripts write (reports, artifacts, the cache folders) is the one of the repository root whichever folder the job started
# in (TOOL-ROOT-9).

ui_app_root_dir=.
ui_app_root_prefix=""
ui_app_root_where="the repository root"
ui_app_root_repo=""

ui_app_root_cli="$(dirname "$0")/../../../tooling/project-layout.cjs"
if [ -f "$ui_app_root_cli" ] && command -v node >/dev/null 2>&1; then
  # A bad layout file is the reader's own error (it names the file, the key and the fix) and never falls back to the root.
  ui_app_root_dir="$(node "$ui_app_root_cli" value)" || exit 2
  if [ "$ui_app_root_dir" != . ]; then
    # `app-root` also refuses a directory that does not exist, naming it.
    node "$ui_app_root_cli" app-root >/dev/null || exit 2
    ui_app_root_repo_tmp="$(node "$ui_app_root_cli" repo-root)" || exit 2
    cd "$ui_app_root_repo_tmp"
    ui_app_root_prefix="$ui_app_root_dir/"
    ui_app_root_where="the application root ($ui_app_root_dir)"
    ui_app_root_repo="$(pwd)"
  fi
fi
unset ui_app_root_cli ui_app_root_repo_tmp

ui_app_root_in() {
  if [ "$ui_app_root_dir" = . ]; then
    "$@"
  else
    ( cd "$ui_app_root_dir" && "$@" )
  fi
}

ui_app_root_in_eval() {
  if [ "$ui_app_root_dir" = . ]; then
    eval "$1"
  else
    ( cd "$ui_app_root_dir" && eval "$1" )
  fi
}

ui_app_root_publish() {
  if [ "$ui_app_root_dir" != . ] && [ -d "$ui_app_root_dir/storybook-static" ]; then
    # A directory an earlier run left in the repository root is replaced, never merged with the new build.
    rm -rf storybook-static || return $?
    mv "$ui_app_root_dir/storybook-static" storybook-static || return $?
  fi
}
