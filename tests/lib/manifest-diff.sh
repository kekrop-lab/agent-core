#!/bin/sh
# tests/lib/manifest-diff.sh -- failure evidence for a comparison of two installed instructions.yml manifests.
# Sourced, never executed. POSIX sh plus diff/cmp/sed/sort/awk/head.
#
# manifest_diff_report <label-a> <manifest-a> <label-b> <manifest-b> [sed-script [root-a root-b]]
#   Prints, for two manifests (each line "<sha256>  <path>"), the unified diff of the lines that remain after
#   the optional sed script, then one "path: hashA != hashB" line per path whose hash differs between them.
#   With root-a and root-b (the two install roots, still on disk) it also prints, for each such path, the
#   first lines of `diff` of the two installed files (or the first `cmp -l` bytes when they are binary), so a
#   failure shows WHY the bytes differ, not only which file. Used when an assertion on two scratch installs
#   fails, so a flaky run carries its own evidence (#940: the only recorded failure had none). Prints nothing
#   when the two are identical.
manifest_diff_report() {
  _la="$1"; _a="$2"; _lb="$3"; _b="$4"; _strip="${5:-}"; _ra="${6:-}"; _rb="${7:-}"
  _ta="$(mktemp)"; _tb="$(mktemp)"; _tp="$(mktemp)"
  if [ -n "$_strip" ]; then sed "$_strip" "$_a" > "$_ta"; sed "$_strip" "$_b" > "$_tb"
  else cat "$_a" > "$_ta"; cat "$_b" > "$_tb"; fi
  diff -u "$_ta" "$_tb" | sed '1,2d'
  # Per-path view: join on the path column; a path present on one side only is already visible in the diff.
  awk -v la="$_la" -v lb="$_lb" '
    NR == FNR { if (!/^#/ && NF >= 2) h[$2] = $1; next }
    !/^#/ && NF >= 2 && ($2 in h) && h[$2] != $1 { printf "%s: %s=%s %s=%s\n", $2, la, h[$2], lb, $1 }
  ' "$_ta" "$_tb" > "$_tp"
  cat "$_tp"
  if [ -n "$_ra" ] && [ -n "$_rb" ]; then
    while IFS= read -r _line; do
      _p="${_line%%: *}"
      echo "--- content of $_p ($_la vs $_lb):"
      if [ -f "$_ra/$_p" ] && [ -f "$_rb/$_p" ]; then
        # diff reports "Binary files ... differ" for non-text; fall back to the first differing bytes then.
        _out="$(diff -u "$_ra/$_p" "$_rb/$_p" 2>&1 | head -n 40)"
        case "$_out" in
          *"Binary files"*) cmp -l "$_ra/$_p" "$_rb/$_p" 2>&1 | head -n 20 ;;
          *) printf '%s\n' "$_out" ;;
        esac
      else
        echo "(file missing on one side)"
      fi
    done < "$_tp"
  fi
  rm -f "$_ta" "$_tb" "$_tp"
}
