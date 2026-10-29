# tests/lib/ui-fixture.sh — sourced (no shebang on purpose) by the tests of stack/ui/tooling/ui-linkage.cjs.
# Builds fixture projects in a scratch directory: a palette of element specs with the style and sample
# files they point at, and component sources with declarations. POSIX sh only (BusyBox-safe).
#
# new_root <name>                      -> prints the new empty fixture root
# put <root> <rel> <text>              -> writes <text> (printf %s) to <root>/<rel>, creating directories
# spec <root> <ID> <version>           -> writes a valid element spec design/palette/<ID>.json with its files
#                                         and echoes nothing
# Needs WORK_DIR set by the caller.

new_root() {
  _r="$WORK_DIR/$1"
  rm -rf "$_r"
  mkdir -p "$_r"
  printf '%s' "$_r"
}

put() {
  mkdir -p "$(dirname "$1/$2")"
  printf '%s\n' "$3" > "$1/$2"
}

spec() {
  _lower="$(printf '%s' "$2" | tr 'A-Z' 'a-z')"
  put "$1" "design/styles/$_lower.css" "/* styles */"
  put "$1" "design/samples/$_lower-default.html" "<!-- sample -->"
  put "$1" "design/palette/$2.json" "{
  \"id\": \"$2\",
  \"version\": $3,
  \"sizes\": [\"compact\", \"regular\"],
  \"variants\": [],
  \"states\": [{ \"name\": \"default\", \"sample\": \"design/samples/$_lower-default.html\" }],
  \"events\": [{ \"name\": \"change\", \"meaning\": \"the user changed the text\", \"payload\": \"value\" }],
  \"textSlots\": [{ \"name\": \"label\", \"purpose\": \"the caption\" }],
  \"styles\": [\"design/styles/$_lower.css\"]
}"
}
