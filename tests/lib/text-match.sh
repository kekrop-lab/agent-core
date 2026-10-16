# tests/lib/text-match.sh -- pipe-free matchers for "does this captured text contain X".
# Sourced (no shebang on purpose) by the tests/*.test.sh files that run under
# `set -o pipefail`, after tests/lib/mark-ran.sh.
#
# WHY: `printf '%s' "$text" | grep -q ...` fails under pipefail although the
# text IS present: `grep -q` exits at its first match, the writer then dies of
# SIGPIPE (141) while it still has output left (anything above a pipe buffer),
# and pipefail turns that into a failed assertion -- a load-dependent flake
# (#872, #873). None of the matchers below has a pipe, so none has the race.
#
# Each helper returns 0 (match) or 1 (no match) and prints nothing.

# text_has <text> <needle> -- <text> contains <needle> as a FIXED string
# (shell `case`, the needle is quoted so it is never read as a glob). Same
# strictness as `grep -qF`.
text_has() {
  case "$1" in
    *"$2"*) return 0 ;;
    *) return 1 ;;
  esac
}

# text_has_line <text> <line> -- some whole line of <text> equals <line>
# exactly, fixed string. Same strictness as `grep -qFx` for a one-line needle.
text_has_line() {
  case "
$1
" in
    *"
$2
"*) return 0 ;;
    *) return 1 ;;
  esac
}

# text_grep_q <text> <grep-args...> -- `grep -q <grep-args>` over <text>, for
# the matchers that need regex semantics or grep flags (-E, -i, -x, anchors).
# The text goes to a scratch FILE (a builtin printf redirect, no pipe), so the
# regex dialect and every flag behave exactly as in the old pipeline.
text_grep_q() {
  _tg_text="$1"
  shift
  _tg_file="$(mktemp)"
  printf '%s\n' "$_tg_text" > "$_tg_file"
  _tg_rc=0
  grep -q "$@" "$_tg_file" || _tg_rc=$?
  rm -f "$_tg_file"
  return "$_tg_rc"
}
