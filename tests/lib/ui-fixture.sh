# tests/lib/ui-fixture.sh — sourced (no shebang on purpose) by the tests of stack/ui/tooling/ui-linkage.cjs.
# Builds fixture projects in a scratch directory in the per-entity layout: an entity folder per base element or
# block with its `design/` subfolder (the passport, the stylesheet, a sample), and component sources with
# declarations. POSIX sh only (BusyBox-safe).
#
# new_root <name>                      -> prints the new empty fixture root
# put <root> <rel> <text>              -> writes <text> (printf %s) to <root>/<rel>, creating directories
# lower <ID>                           -> the lower-cased ID, which is the folder name of its entity
# edir <ID>                            -> the entity folder of a base element: src/ui/base/controls/<lower ID>
# bdir <ID>                            -> the entity folder of a block: src/ui/blocks/forms/<lower ID>
# epass <ID> / bpass <ID>              -> the passport path of a base element / a block
# spec <root> <ID> <version>           -> writes a valid base element passport with its stylesheet and sample
#                                         (design/<lower>.css, design/samples/default.html) and echoes nothing
# block_spec <root> <ID> <version> <builtFrom-json>
#                                      -> the same for a block, whose passport also carries `builtFrom`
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

lower() { printf '%s' "$1" | tr 'A-Z' 'a-z'; }
edir() { printf 'src/ui/base/controls/%s' "$(lower "$1")"; }
bdir() { printf 'src/ui/blocks/forms/%s' "$(lower "$1")"; }
epass() { printf '%s/design/%s.json' "$(edir "$1")" "$(lower "$1")"; }
bpass() { printf '%s/design/%s.json' "$(bdir "$1")" "$(lower "$1")"; }

# _entity <root> <dir> <lower> <level> <ID> <version> <extra-json-keys>
_entity() {
  put "$1" "$2/design/$3.css" "/* styles */"
  put "$1" "$2/design/samples/default.html" "<!-- sample -->"
  put "$1" "$2/design/$3.json" "{
  \"level\": \"$4\",
  \"id\": \"$5\",
  \"version\": $6,$7
  \"sizes\": [\"compact\", \"regular\"],
  \"variants\": [],
  \"states\": [{ \"name\": \"default\", \"sample\": \"$2/design/samples/default.html\" }],
  \"events\": [{ \"name\": \"change\", \"meaning\": \"the user changed the text\", \"payload\": \"value\" }],
  \"textSlots\": [{ \"name\": \"label\", \"purpose\": \"the caption\" }],
  \"styles\": [\"$2/design/$3.css\"]
}"
}

spec() {
  _entity "$1" "$(edir "$2")" "$(lower "$2")" base "$2" "$3" ""
}

block_spec() {
  _entity "$1" "$(bdir "$2")" "$(lower "$2")" block "$2" "$3" "
  \"builtFrom\": $4,"
}

# sdir <feature> <name>                -> the entity folder of a screen: src/features/<feature>/screens/<name>
# ldir <name>                          -> the entity folder of a layout: src/app/layouts/<name>
# screen_spec <root> <feature> <name> <layout> <builtFrom-json>
#                                      -> a valid screen passport with its stylesheet (design/<name>.css) and sample
# layout_spec <root> <name>            -> a valid layout passport (one slot, one state) with stylesheet and sample
sdir() { printf 'src/features/%s/screens/%s' "$1" "$2"; }
ldir() { printf 'src/app/layouts/%s' "$1"; }

screen_spec() {
  _d="$(sdir "$2" "$3")"
  put "$1" "$_d/design/$3.css" "/* layout */"
  put "$1" "$_d/design/samples/default.html" "<!-- sample -->"
  put "$1" "$_d/design/$3.json" "{
  \"level\": \"screen\",
  \"route\": \"/$3\",
  \"layout\": \"$4\",
  \"builtFrom\": $5,
  \"states\": [{ \"name\": \"default\", \"sample\": \"$_d/design/samples/default.html\" }]
}"
}

layout_spec() {
  _d="$(ldir "$2")"
  put "$1" "$_d/design/$2.css" "/* layout */"
  put "$1" "$_d/design/samples/default.html" "<!-- sample -->"
  put "$1" "$_d/design/$2.json" "{
  \"level\": \"layout\",
  \"slots\": [{ \"name\": \"content\", \"blocks\": [] }],
  \"states\": [{ \"name\": \"default\", \"sample\": \"$_d/design/samples/default.html\" }]
}"
}
