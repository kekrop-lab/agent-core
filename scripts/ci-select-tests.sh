#!/bin/sh
# ---------------------------------------------------------------------------
# ci-select-tests.sh - Task #945: decides which CI test groups a change can affect, from the ONE
# mapping in scripts/ci-test-groups/selection.map (read its header for the model, the line
# format and the fail-safe). Lives in scripts/ (this repository's own CI tier, never vendored).
# Reads no token and touches no network.
#
# Usage:
#   sh scripts/ci-select-tests.sh --ci                    [--map <file>]
#       The CI entry point (job test-selection). Full set when: FORCE_FULL_TESTS is set and not
#       "0"; the pipeline is not a merge-request pipeline (vX.Y.Z tag, chore/release-v* branch);
#       the MR source branch is chore/release-v*; the target branch is unknown; the diff
#       `origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME...HEAD` (--no-renames: a rename counts as a delete of the
#       old path plus an add of the new one) cannot be computed. Otherwise the
#       selection of that diff. The job fetches the target branch first (full history).
#   sh scripts/ci-select-tests.sh --changed <file|->      [--map <file>]
#       The selection of the changed paths listed one per line in <file> (or stdin with `-`).
#   sh scripts/ci-select-tests.sh --force-full            [--map <file>]
#       Every group runs.
# Output (stdout): a `# ...` reason line, then one line per group in map order: `run <group>` or
#   `skip <group>`. scripts/ci-run-test-group.sh skips its group only on an explicit `skip` line.
# Exit : 0 on success, 2 on a usage error or a broken map (a watch for an undeclared group, a
#   missing list file): a broken map is never read as "skip".
# Fail-safe: a path matching no `all`/`watch`/list pattern, or an empty change list, runs every group.
# ---------------------------------------------------------------------------
set -eu
set -f

MODE=""
SRC=""
MAP=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ci) MODE=ci ;;
    --force-full) MODE=full ;;
    --changed) MODE=changed; [ $# -ge 2 ] || { echo "ERROR: --changed needs a file or -" >&2; exit 2; }; SRC="$2"; shift ;;
    --map) [ $# -ge 2 ] || { echo "ERROR: --map needs a file" >&2; exit 2; }; MAP="$2"; shift ;;
    *) echo "ERROR: unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done
[ -n "$MODE" ] || { echo "usage: sh scripts/ci-select-tests.sh --ci | --changed <file|-> | --force-full [--map <file>]" >&2; exit 2; }

HERE="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
[ -n "$MAP" ] || MAP="$HERE/ci-test-groups/selection.map"
[ -f "$MAP" ] || { echo "ERROR: selection map not found: $MAP" >&2; exit 2; }
# The map's list files are written repo-root-relative: resolve them from the repository root.
ROOT="$(CDPATH= cd -- "$HERE/.." && pwd)"
CR="$(printf '\r')"

W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
: > "$W/groups"; : > "$W/all"; : > "$W/watch"; : > "$W/exempt"; : > "$W/always"

# --- parse the map: groups (name + list), `all` patterns, `watch` patterns (+ each list's own tests)
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%"$CR"}"
  case "$line" in ''|'#'*) continue ;; esac
  set -- $line
  kind="$1"; shift
  case "$kind" in
    group)
      [ $# -eq 2 ] || { echo "ERROR: bad group line in $MAP: $line" >&2; exit 2; }
      gname="$1"; list="$2"
      case "$list" in /*) ;; *) list="$ROOT/$list" ;; esac
      [ -f "$list" ] || { echo "ERROR: list file of group $gname not found: $2" >&2; exit 2; }
      echo "$gname" >> "$W/groups"
      printf '%s %s\n' "$gname" "$2" >> "$W/watch"   # the list file itself
      # a test line is "<sh|bash> <pattern>": that pattern is watched by this group (its own tests)
      while IFS= read -r tl || [ -n "$tl" ]; do
        tl="${tl%"$CR"}"
        case "$tl" in ''|'#'*) continue ;; esac
        set -- $tl
        [ $# -ge 2 ] || continue
        printf '%s %s\n' "$gname" "$2" >> "$W/watch"
      done < "$list"
      ;;
    all)
      for p in "$@"; do echo "$p" >> "$W/all"; done
      ;;
    exempt)
      for p in "$@"; do echo "$p" >> "$W/exempt"; done
      ;;
    always)
      [ $# -ge 1 ] || { echo "ERROR: bad always line in $MAP: $line" >&2; exit 2; }
      for g in "$@"; do
        grep -qx "$g" "$W/groups" || { echo "ERROR: always for undeclared group '$g' in $MAP" >&2; exit 2; }
        echo "$g" >> "$W/always"
      done
      ;;
    watch)
      [ $# -ge 2 ] || { echo "ERROR: bad watch line in $MAP: $line" >&2; exit 2; }
      g="$1"; shift
      grep -qx "$g" "$W/groups" || { echo "ERROR: watch for undeclared group '$g' in $MAP (declare it with a group line first)" >&2; exit 2; }
      for p in "$@"; do printf '%s %s\n' "$g" "$p" >> "$W/watch"; done
      ;;
    *) echo "ERROR: unknown directive '$kind' in $MAP: $line" >&2; exit 2 ;;
  esac
done < "$MAP"
[ -s "$W/groups" ] || { echo "ERROR: $MAP declares no group" >&2; exit 2; }

# emit <reason> <selected-groups-space-delimited, with surrounding spaces>
emit() {
  echo "# test-selection: $1"
  while IFS= read -r g; do
    case "$2" in *" $g "*) echo "run $g" ;; *) echo "skip $g" ;; esac
  done < "$W/groups"
}
ALL_GROUPS=" $(tr '\n' ' ' < "$W/groups")"

# select_paths <file>: the selection of the changed paths in <file>
select_paths() {
  sel=" "
  full_reason=""
  n=0
  while IFS= read -r path || [ -n "$path" ]; do
    path="${path%"$CR"}"
    [ -n "$path" ] || continue
    n=$((n + 1))
    hit=""
    exempted=0
    while IFS= read -r pat; do
      # shellcheck disable=SC2254
      case "$path" in $pat) exempted=1; break ;; esac
    done < "$W/exempt"
    if [ "$exempted" -eq 0 ]; then
      while IFS= read -r pat; do
        # shellcheck disable=SC2254
        case "$path" in $pat) hit="$pat"; break ;; esac
      done < "$W/all"
    fi
    if [ -n "$hit" ]; then
      [ -n "$full_reason" ] || full_reason="$path matches the run-everything pattern '$hit'"
      continue
    fi
    claimed=0
    while IFS=' ' read -r g pat; do
      # shellcheck disable=SC2254
      case "$path" in $pat) claimed=1; case "$sel" in *" $g "*) ;; *) sel="$sel$g " ;; esac ;; esac
    done < "$W/watch"
    if [ "$claimed" -eq 0 ]; then
      [ -n "$full_reason" ] || full_reason="$path is claimed by no group (unclaimed path runs everything)"
    fi
  done < "$1"
  if [ "$n" -eq 0 ]; then
    emit "empty change list runs everything" "$ALL_GROUPS"
  elif [ -n "$full_reason" ]; then
    emit "$full_reason" "$ALL_GROUPS"
  else
    while IFS= read -r ag; do
      case "$sel" in *" $ag "*) ;; *) sel="$sel$ag " ;; esac
    done < "$W/always"
    emit "$n changed path(s), selection by watched paths" "$sel"
  fi
}

case "$MODE" in
  full)
    emit "full set requested" "$ALL_GROUPS"
    ;;
  changed)
    if [ "$SRC" = "-" ]; then cat > "$W/changed"; else
      [ -f "$SRC" ] || { echo "ERROR: change list not found: $SRC" >&2; exit 2; }
      cp "$SRC" "$W/changed"
    fi
    select_paths "$W/changed"
    ;;
  ci)
    if [ -n "${FORCE_FULL_TESTS:-}" ] && [ "${FORCE_FULL_TESTS}" != "0" ]; then
      emit "FORCE_FULL_TESTS is set: full set" "$ALL_GROUPS"
    elif [ "${CI_PIPELINE_SOURCE:-}" != "merge_request_event" ]; then
      emit "not a merge-request pipeline (source: ${CI_PIPELINE_SOURCE:-unknown}; tag or release branch): full set" "$ALL_GROUPS"
    else
      case "${CI_MERGE_REQUEST_SOURCE_BRANCH_NAME:-}" in
        chore/release-v*) emit "merge request from release branch ${CI_MERGE_REQUEST_SOURCE_BRANCH_NAME}: full set" "$ALL_GROUPS"; exit 0 ;;
      esac
      target="${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}"
      if [ -z "$target" ]; then
        emit "merge-request target branch unknown: full set" "$ALL_GROUPS"
      elif git diff --name-only --no-renames "origin/$target...HEAD" > "$W/changed" 2> "$W/diff.err"; then
        select_paths "$W/changed"
      else
        emit "cannot compute the diff against origin/$target ($(head -n 1 "$W/diff.err")): full set" "$ALL_GROUPS"
      fi
    fi
    ;;
esac
