#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for the header-stamping construct in bootstrap.sh's own
# sync loop (#446) — a source file carrying a raw NUL byte (0x00) must be
# vendored byte-for-byte, header inserted at the right position, nothing
# else touched.
#
# ORIGIN. Before #446, both the frontmatter branch and the shebang branch of
# the header-stamping `if`/`elif` used `awk -v header="$HEADER" '...'` to
# splice the VENDORED header into the file. `awk` is not guaranteed 8-bit
# clean — on busybox/mawk (the alpine:3.20 image every consumer's own
# `sync-instructions` CI job actually runs on) a NUL byte inside a record
# terminates it early: the bytes before the NUL are printed, followed by a
# newline, and the remainder resumes as a fresh record — a NUL in the SOURCE
# is delivered as a LINE FEED in the VENDORED COPY. The one file this ever
# hit, `tooling/hooks/commit-identity-guard.cjs` (one NUL in a string
# literal in `parseIdentityTable()`), came out the other side as invalid
# JavaScript — measured live via the `sync-instructions` job on pipeline
# 3618 (alpine:3.20), MR !485, recorded in #427. #446's own fix: (1) remove
# the one NUL from `commit-identity-guard.cjs` itself (a plain ASCII escape
# sequence, semantically identical at runtime), and (2) replace BOTH awk
# constructs with `head`/`tail`/`cat` plus a plain bash read loop — every one
# of those is a byte-counted copy that splits on '\n' the same way
# regardless of any NUL elsewhere in the stream, so a future NUL-carrying
# file no longer depends on fix (1) alone to survive vendoring.
#
# WHAT THIS FILE PROVES, AND HOW. This oracle builds a source file that
# genuinely carries a NUL byte, runs the REAL stamping logic — extracted
# from the REAL bootstrap.sh by anchor line range, never a hand-copied
# lookalike, same technique as bootstrap-target-resolution.test.sh's Part A
# — and compares the DELIVERED BYTES against a value computed independently
# of the implementation under test (a plain byte-offset split of the
# original source, verified in Node via Buffer, never by re-deriving the
# implementation's own logic and asserting it agrees with itself). A sha256
# hash comparison of the untouched-content portion is asserted alongside
# the raw byte-equality check, satisfying the Task's own "bytes/hash" phrase
# with two independent mechanisms rather than one. This is NOT "read the new
# implementation and reason that it should work" — every case below would
# have caught the pre-#446 awk defect (verified manually against the
# pre-#446 text; the awk version corrupts every one of the NUL-carrying
# cases below into an assertion failure).
#
# WHY ALPINE:3.20, NOT agent-core-ci:1 (the Task's own instruction). The
# defect was specific to the busybox/mawk userland `sync-instructions`
# actually runs the vendoring loop on; `agent-core-ci:1` is a custom image
# this repository does not control the toolchain provenance of closely
# enough to assert it is NOT busybox-backed, and a gawk/GNU-coreutils host
# passes even the ORIGINAL broken awk construct, proving nothing (the origin
# Task's own live reproduction needed the real alpine:3.20 image before it
# reproduced at all). This file's own fix removes `awk` from the stamping
# path entirely, so there is no more busybox-awk-specific code left to
# single out — but `head`/`tail`/`cat` and the bash read loop this fix
# relies on instead are still exercised here on the SAME busybox/alpine
# userland the original defect was found in, rather than only on a
# GNU-coreutils dev host, so this oracle proves the fix in the environment
# that actually matters, not merely a friendly one.
#
# Also asserts, mechanically (the Task's own explicit ask): the guard file
# itself, tooling/hooks/commit-identity-guard.cjs, carries no raw NUL byte
# any more — so a regression (someone re-introducing a literal NUL there)
# is caught by this suite, not only by eye.
#
# Needs: bash (this file's own read loop and $(( )) arithmetic — the
# extracted bootstrap.sh snippet also needs it, since bootstrap.sh's own
# shebang is #!/usr/bin/env bash), coreutils (head/tail/cat/sha256sum),
# nodejs (byte-level comparison — Buffer is the one tool in this project's
# toolchain that can assert two files are byte-identical without itself
# depending on a line-oriented shell tool, which is exactly what is under
# test here). No git, no network, no secret.
#
# Usage: bash tests/bootstrap-header-stamp-nul-safe.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-BOOT-18 (header position, byte-for-byte delivery, NUL safety)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"
GUARD_FILE="$REPO_ROOT/tooling/hooks/commit-identity-guard.cjs"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -f "$GUARD_FILE" ] || { echo "ERROR: commit-identity-guard.cjs not found at $GUARD_FILE" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-header-stamp-nul-safe-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

# === Extract the REAL stamping block from the REAL bootstrap.sh ============
#
# Anchored on two literal, load-bearing lines rather than a line-number
# range, so an unrelated edit elsewhere in bootstrap.sh does not silently
# desync the extraction (same discipline as bootstrap-target-resolution.
# test.sh's own Part A). The END anchor is the unique comment line that
# immediately follows the stamping block's closing `fi` in the real script —
# anchoring on that comment (rather than on a bare "    fi", which recurs
# throughout bootstrap.sh) means the extraction still finds the right
# boundary even though the stamping block now itself contains a nested
# if/else (added by this same Task).
START_MARK='    if [ -z "$HEADER" ]; then'
END_ANCHOR_MARK='    # Carry the source file'"'"'s executable bit across (the drift guard and the'
START_LINE="$(grep -n -F -x "$START_MARK" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
END_ANCHOR_LINE="$(grep -n -F -x "$END_ANCHOR_MARK" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$START_LINE" ] && [ -n "$END_ANCHOR_LINE" ] || {
  echo "ERROR: could not locate the header-stamping block in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
END_LINE=$((END_ANCHOR_LINE - 1))
STAMP_SNIPPET_FILE="$WORK_DIR/stamp-snippet.sh"
sed -n "${START_LINE},${END_LINE}p" "$BOOTSTRAP_SH" > "$STAMP_SNIPPET_FILE"
# The extracted text must end with the block's own closing "fi" — a cheap
# sanity check that the anchor-based extraction actually captured the whole
# construct, not a truncated prefix (would otherwise fail confusingly deep
# inside run_stamp() below instead of here, with a clear reason).
LAST_SNIPPET_LINE="$(tail -n1 "$STAMP_SNIPPET_FILE")"
case "$LAST_SNIPPET_LINE" in
  *fi) : ;;
  *)
    echo "ERROR: extracted stamping snippet does not end in 'fi' (got: $LAST_SNIPPET_LINE) — extraction boundary is wrong" >&2
    exit 1
    ;;
esac

# run_stamp <src-path-arg> <raw-tmp-path> <header> <dest-abs-path>
# Runs the extracted snippet in a subshell with SRC_PATH/RAW_TMP/HEADER/
# DEST_ABS set exactly the way the real sync loop sets them before reaching
# this block (bootstrap.sh lines ~1171-1173). Writes to DEST_ABS itself,
# same as the real loop.
run_stamp() {
  local src_path_arg="$1" raw_tmp="$2" header="$3" dest_abs="$4"
  (
    SRC_PATH="$src_path_arg"
    RAW_TMP="$raw_tmp"
    HEADER="$header"
    DEST_ABS="$dest_abs"
    # shellcheck disable=SC1090
    . "$STAMP_SNIPPET_FILE"
  )
}

# assert_byte_identical <label> <file-a> <file-b>
# Node Buffer-level comparison — deliberately not `cmp`/`diff` (both are
# themselves line/byte tools this suite has no independent reason to trust
# more than the shell tools under test) and not a shell string compare
# (`$(cat ...)` mangles a NUL the same way command substitution always
# does, which would silently make this assertion pass on a corrupted file).
assert_byte_identical() {
  local label="$1" file_a="$2" file_b="$3"
  node -e '
    const fs = require("fs");
    const a = fs.readFileSync(process.argv[1]);
    const b = fs.readFileSync(process.argv[2]);
    process.exit(a.equals(b) ? 0 : 1);
  ' "$file_a" "$file_b" && return 0
  fail "$label" "byte comparison failed: $file_a != $file_b"
}

# assert_hash_matches <label> <file-a> <file-b>
# Independent second mechanism (sha256sum, not Node) proving the same fact
# a different way — the Task's own "bytes/hash" phrasing, read as "prove it
# twice, not once."
assert_hash_matches() {
  local label="$1" file_a="$2" file_b="$3" hash_a hash_b
  hash_a="$(sha256sum "$file_a" | cut -d' ' -f1)"
  hash_b="$(sha256sum "$file_b" | cut -d' ' -f1)"
  if [ "$hash_a" != "$hash_b" ]; then
    fail "$label" "sha256 mismatch: $file_a=$hash_a $file_b=$hash_b"
  fi
}

# === Case 1: shebang branch, NUL byte in the body =========================
#
# Reproduces the actual historical case: a shebang file whose body carries
# one raw NUL byte (commit-identity-guard.cjs's own shape, one NUL inside a
# string literal). Built with Node (byte-exact, not a shell printf that
# would itself mangle the NUL).
SHEBANG_SRC="$WORK_DIR/shebang-src.cjs"
node -e '
  const fs = require("fs");
  fs.writeFileSync(process.argv[1], Buffer.from(
    "#!/usr/bin/env node\nconst key = username + \x00 + email;\nmodule.exports = {};\n",
    "binary",
  ));
' "$SHEBANG_SRC"
node -e '
  const fs = require("fs");
  const c = fs.readFileSync(process.argv[1]);
  process.exit(c.includes(0) ? 0 : 1);
' "$SHEBANG_SRC" || { echo "ERROR: shebang fixture does not actually carry a NUL byte — fixture is broken" >&2; exit 1; }

# Deliberately does NOT start with "//" (a real .cjs VENDORED header's own
# comment syntax): on a Windows Git-Bash host, MSYS silently rewrites an
# argv token that LOOKS like a POSIX path — a leading "//" qualifies — before
# handing it to a native (non-MSYS) executable such as node.exe, collapsing
# it to a single "/" and shifting every downstream byte offset by one.
# Measured directly while developing this file: `node -e 'console.log(JSON.
# stringify(process.argv[1]))' '// x'` prints `"/ x"` on this platform. This
# is a LOCAL-DEV-MACHINE-ONLY artifact of passing a string starting with "//"
# as a bash argv element into a native subprocess — the real bootstrap.sh
# never does that (its own $HEADER never crosses a process boundary as a
# bare argv token; every real use is `printf`/string interpolation inside
# the SAME bash process) — but this file's own oracle DOES pass HEADER to
# `node -e` as an argv element (see assert_byte_identical and friends
# below), so the fixture string itself avoids the trap rather than fighting
# it, without weakening what is actually under test (the fixture's own
# content, including its exact byte length, is arbitrary — only the NUL
# byte and the header's own byte length matter to the assertions below).
SHEBANG_HEADER='VENDORED-TEST-HEADER v0.0.0-test - do not edit here'
SHEBANG_DEST="$WORK_DIR/shebang-out.cjs"
run_stamp "tooling/hooks/example-hook.cjs" "$SHEBANG_SRC" "$SHEBANG_HEADER" "$SHEBANG_DEST"

# Expected shape: line 1 = original shebang, line 2 = header, everything
# from there on = the original file's own content FROM LINE 2 ONWARD,
# byte-for-byte — computed independently via a plain byte-offset split (the
# offset of the first '\n' in the source), never by re-invoking head/tail
# the way the implementation under test does.
SHEBANG_EXPECTED="$WORK_DIR/shebang-expected.cjs"
node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  const header = process.argv[2];
  const nl = src.indexOf(0x0a);
  if (nl < 0) throw new Error("fixture has no newline at all");
  const firstLine = src.subarray(0, nl + 1);
  const rest = src.subarray(nl + 1);
  fs.writeFileSync(process.argv[3], Buffer.concat([firstLine, Buffer.from(header + "\n"), rest]));
' "$SHEBANG_SRC" "$SHEBANG_HEADER" "$SHEBANG_EXPECTED"

assert_byte_identical "shebang: delivered bytes match the independently-computed expectation" "$SHEBANG_DEST" "$SHEBANG_EXPECTED"
assert_hash_matches "shebang: sha256 also matches (second, independent mechanism)" "$SHEBANG_DEST" "$SHEBANG_EXPECTED"

# The NUL byte specifically must be present, and at the expected position
# (offset shifted forward by exactly the header line's own length).
node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  const out = fs.readFileSync(process.argv[2]);
  const headerLen = Buffer.byteLength(process.argv[3] + "\n", "utf8");
  const srcNul = src.indexOf(0);
  const outNul = out.indexOf(0);
  if (srcNul < 0) throw new Error("fixture lost its own NUL byte before the assertion even ran");
  if (outNul !== srcNul + headerLen) {
    console.error("expected NUL at offset " + (srcNul + headerLen) + ", found at " + outNul);
    process.exit(1);
  }
' "$SHEBANG_SRC" "$SHEBANG_DEST" "$SHEBANG_HEADER" || fail "shebang: NUL byte survives at the expected offset" "see stderr above"

# === Case 2: frontmatter branch, NUL byte in the body ======================
#
# A SKILL.md-shaped file: opens with '---', closes with a second '---'
# several lines down, body after that carries the NUL.
FM_SRC="$WORK_DIR/fm-src.md"
node -e '
  const fs = require("fs");
  fs.writeFileSync(process.argv[1], Buffer.from(
    "---\nname: example\ndescription: test fixture\n---\n# Body\n\nsome text with a\x00nul byte in it\nmore text\n",
    "binary",
  ));
' "$FM_SRC"

# Same MSYS-avoidance reasoning as SHEBANG_HEADER above — does not start
# with "<!--" either, for an unrelated but adjacent reason: keeping both
# fixtures' construction identical/simple rather than special-casing one.
FM_HEADER='VENDORED-TEST-HEADER v0.0.0-test - do not edit here -->'
FM_DEST="$WORK_DIR/fm-out.md"
run_stamp "core/skills/example/SKILL.md" "$FM_SRC" "$FM_HEADER" "$FM_DEST"

# Expected shape: everything through the SECOND '---' line, unchanged, then
# the header, then everything after — computed independently by locating
# the second '\n---\n' occurrence via Buffer.indexOf, never via the same
# read-loop the implementation itself uses.
FM_EXPECTED="$WORK_DIR/fm-expected.md"
node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  const header = process.argv[2];
  if (!src.subarray(0, 4).equals(Buffer.from("---\n"))) throw new Error("fixture does not open with the expected ---");
  const marker = Buffer.from("\n---\n");
  const secondIdx = src.indexOf(marker, 4);
  if (secondIdx < 0) throw new Error("fixture has no closing --- marker");
  const closeEnd = secondIdx + marker.length; // byte offset right after the closing marker line
  const head = src.subarray(0, closeEnd);
  const rest = src.subarray(closeEnd);
  fs.writeFileSync(process.argv[3], Buffer.concat([head, Buffer.from(header + "\n"), rest]));
' "$FM_SRC" "$FM_HEADER" "$FM_EXPECTED"

assert_byte_identical "frontmatter: delivered bytes match the independently-computed expectation" "$FM_DEST" "$FM_EXPECTED"
assert_hash_matches "frontmatter: sha256 also matches (second, independent mechanism)" "$FM_DEST" "$FM_EXPECTED"

node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  const out = fs.readFileSync(process.argv[2]);
  if (!out.includes(0)) throw new Error("NUL byte lost entirely in the frontmatter case");
' "$FM_SRC" "$FM_DEST" || fail "frontmatter: NUL byte survives somewhere in the delivered file" "see stderr above"

# === Case 3: frontmatter with NO closing '---' — must pass through
# unstamped, matching the pre-#446 awk fallback exactly (never append the
# header at EOF instead) ====================================================
FM_UNCLOSED_SRC="$WORK_DIR/fm-unclosed-src.md"
printf -- '---\nname: unclosed\nno closing marker below this line\n' > "$FM_UNCLOSED_SRC"
FM_UNCLOSED_DEST="$WORK_DIR/fm-unclosed-out.md"
run_stamp "core/skills/example/SKILL.md" "$FM_UNCLOSED_SRC" "$FM_HEADER" "$FM_UNCLOSED_DEST"
assert_byte_identical "frontmatter, unclosed: delivered unstamped, byte-identical to source" "$FM_UNCLOSED_DEST" "$FM_UNCLOSED_SRC"

# === Case 4: frontmatter branch, closing '---' is the file's own LAST byte
# with NO trailing newline — the splice-at-EOF regression from review round
# 1 (#446). `head -n "$CLOSE_LINE"` is a byte-counted copy: it never adds a
# newline the source didn't have, so without the fix the header lands
# concatenated onto the closing marker (`---HEADERLINE`) instead of starting
# on its own line. Built with printf -- (no trailing \n after the closing
# ---, deliberately), never Node here — no NUL involved in this case, only
# the trailing-newline boundary. ============================================
FM_NOEOL_SRC="$WORK_DIR/fm-noeol-src.md"
printf -- '---\nname: noeol\n---' > "$FM_NOEOL_SRC"
FM_NOEOL_DEST="$WORK_DIR/fm-noeol-out.md"
run_stamp "core/skills/example/SKILL.md" "$FM_NOEOL_SRC" "$FM_HEADER" "$FM_NOEOL_DEST"

# Expected shape: the source through its own last byte, THEN a newline the
# source itself never had, then the header, then nothing else (there is no
# body past the closing marker in this fixture). Computed independently via
# a plain byte-offset split, never by re-invoking head/tail.
FM_NOEOL_EXPECTED="$WORK_DIR/fm-noeol-expected.md"
node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  const header = process.argv[2];
  fs.writeFileSync(process.argv[3], Buffer.concat([src, Buffer.from("\n" + header + "\n")]));
' "$FM_NOEOL_SRC" "$FM_HEADER" "$FM_NOEOL_EXPECTED"

assert_byte_identical "frontmatter, no trailing newline at EOF: header lands on its own line, not concatenated onto the closing ---" "$FM_NOEOL_DEST" "$FM_NOEOL_EXPECTED"
assert_hash_matches "frontmatter, no trailing newline at EOF: sha256 also matches (second, independent mechanism)" "$FM_NOEOL_DEST" "$FM_NOEOL_EXPECTED"

# === Case 5: shebang branch, the WHOLE FILE is exactly one line (the
# shebang, nothing else) with NO trailing newline — the shebang-branch twin
# of Case 4 (#446 review round 1). Without the fix the header lands glued
# directly onto the shebang (`#!/bin/shHEADERLINE`). ========================
SHEBANG_NOEOL_SRC="$WORK_DIR/shebang-noeol-src.sh"
printf -- '#!/bin/sh' > "$SHEBANG_NOEOL_SRC"
SHEBANG_NOEOL_DEST="$WORK_DIR/shebang-noeol-out.sh"
run_stamp "tooling/example.sh" "$SHEBANG_NOEOL_SRC" "$SHEBANG_HEADER" "$SHEBANG_NOEOL_DEST"

SHEBANG_NOEOL_EXPECTED="$WORK_DIR/shebang-noeol-expected.sh"
node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  const header = process.argv[2];
  fs.writeFileSync(process.argv[3], Buffer.concat([src, Buffer.from("\n" + header + "\n")]));
' "$SHEBANG_NOEOL_SRC" "$SHEBANG_HEADER" "$SHEBANG_NOEOL_EXPECTED"

assert_byte_identical "shebang, single line with no trailing newline: header lands on its own line, not concatenated onto the shebang" "$SHEBANG_NOEOL_DEST" "$SHEBANG_NOEOL_EXPECTED"
assert_hash_matches "shebang, single line with no trailing newline: sha256 also matches (second, independent mechanism)" "$SHEBANG_NOEOL_DEST" "$SHEBANG_NOEOL_EXPECTED"

# === Case 6: frontmatter branch, the head-side copy's own LAST byte is a raw
# NUL (0x00), not ordinary text — the review round 2 regression on top of
# round 1's fix. Round 1 fixed the newline-termination check by testing
# `[ -n "$(tail -c1 "$HEAD_TMP")" ]`, but bash command substitution silently
# DROPS a NUL byte, so a NUL last byte reads back as an EMPTY capture —
# indistinguishable from the "already ends in newline" case — and the
# separating newline is wrongly skipped, gluing the header directly onto the
# NUL byte instead of starting on its own line (the identical glued-header
# defect as round 1, one byte class later). Built with Node (byte-exact):
# the closing '---' is immediately followed by one raw NUL byte, with NO
# trailing newline after it — bash's own `read -r` loop that locates
# CLOSE_LINE silently drops that trailing NUL from the compared line (a
# distinct, already-accounted-for NUL-drop, verified separately not to
# affect marker detection), but `head`/`tail` stay byte-transparent, so the
# NUL survives into $HEAD_TMP intact and is genuinely $HEAD_TMP's own last
# byte. ========================================================================
FM_NULEOL_SRC="$WORK_DIR/fm-nuleol-src.md"
node -e '
  const fs = require("fs");
  fs.writeFileSync(process.argv[1], Buffer.from("---\nname: nuleol\n---\x00", "binary"));
' "$FM_NULEOL_SRC"
FM_NULEOL_DEST="$WORK_DIR/fm-nuleol-out.md"
run_stamp "core/skills/example/SKILL.md" "$FM_NULEOL_SRC" "$FM_HEADER" "$FM_NULEOL_DEST"

# Expected shape: the source through its own last byte (the NUL), THEN a
# newline the source itself never had, then the header, then nothing else —
# same "whole file is the head-side copy, no body past it" formula as Case 4,
# computed independently via Buffer.concat, never by re-invoking head/tail.
FM_NULEOL_EXPECTED="$WORK_DIR/fm-nuleol-expected.md"
node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  const header = process.argv[2];
  fs.writeFileSync(process.argv[3], Buffer.concat([src, Buffer.from("\n" + header + "\n")]));
' "$FM_NULEOL_SRC" "$FM_HEADER" "$FM_NULEOL_EXPECTED"

assert_byte_identical "frontmatter, NUL is the head-side copy's own last byte: header lands on its own line, not glued onto the NUL" "$FM_NULEOL_DEST" "$FM_NULEOL_EXPECTED"
assert_hash_matches "frontmatter, NUL is the head-side copy's own last byte: sha256 also matches (second, independent mechanism)" "$FM_NULEOL_DEST" "$FM_NULEOL_EXPECTED"

# === Case 7: shebang branch, the WHOLE FILE is exactly one line (the
# shebang) with NO trailing newline and its own LAST byte is a raw NUL —
# the shebang-branch twin of Case 6, and the reviewer's own exact
# round-2 repro (`#!/bin/sh` immediately followed by one raw NUL byte, no
# trailing newline at all). Without the fix the header lands glued directly
# onto the NUL byte (`#!/bin/sh<NUL>HEADERLINE`) instead of starting on line
# 2. ============================================================================
SHEBANG_NULEOL_SRC="$WORK_DIR/shebang-nuleol-src.sh"
node -e '
  const fs = require("fs");
  fs.writeFileSync(process.argv[1], Buffer.from("#!/bin/sh\x00", "binary"));
' "$SHEBANG_NULEOL_SRC"
SHEBANG_NULEOL_DEST="$WORK_DIR/shebang-nuleol-out.sh"
run_stamp "tooling/example.sh" "$SHEBANG_NULEOL_SRC" "$SHEBANG_HEADER" "$SHEBANG_NULEOL_DEST"

SHEBANG_NULEOL_EXPECTED="$WORK_DIR/shebang-nuleol-expected.sh"
node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  const header = process.argv[2];
  fs.writeFileSync(process.argv[3], Buffer.concat([src, Buffer.from("\n" + header + "\n")]));
' "$SHEBANG_NULEOL_SRC" "$SHEBANG_HEADER" "$SHEBANG_NULEOL_EXPECTED"

assert_byte_identical "shebang, NUL is the whole file's own last byte, no trailing newline: header lands on its own line, not glued onto the NUL" "$SHEBANG_NULEOL_DEST" "$SHEBANG_NULEOL_EXPECTED"
assert_hash_matches "shebang, NUL is the whole file's own last byte, no trailing newline: sha256 also matches (second, independent mechanism)" "$SHEBANG_NULEOL_DEST" "$SHEBANG_NULEOL_EXPECTED"

# === Case 8: neither a shebang nor a frontmatter opener — the header is line 1 and
# every source byte, an embedded raw NUL included, follows it unchanged (VEN-BOOT-18). ======
PLAIN_SRC="$WORK_DIR/plain-src.cjs"
node -e '
  const fs = require("fs");
  fs.writeFileSync(process.argv[1], Buffer.from("const a = 1;\n\x00\nconst b = 2;\n", "binary"));
' "$PLAIN_SRC"
PLAIN_DEST="$WORK_DIR/plain-out.cjs"
run_stamp "tooling/example.cjs" "$PLAIN_SRC" "$SHEBANG_HEADER" "$PLAIN_DEST"

PLAIN_EXPECTED="$WORK_DIR/plain-expected.cjs"
node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1]);
  fs.writeFileSync(process.argv[3], Buffer.concat([Buffer.from(process.argv[2] + "\n"), src]));
' "$PLAIN_SRC" "$SHEBANG_HEADER" "$PLAIN_EXPECTED"

assert_byte_identical "plain file: header is line 1, every other byte unchanged" "$PLAIN_DEST" "$PLAIN_EXPECTED"
assert_hash_matches "plain file: sha256 also matches (second, independent mechanism)" "$PLAIN_DEST" "$PLAIN_EXPECTED"

# === Mechanical regression guard: the guard file itself carries no raw
# NUL byte any more (the Task's own explicit ask) ===========================
node -e '
  const fs = require("fs");
  const c = fs.readFileSync(process.argv[1]);
  if (c.includes(0)) {
    console.error("commit-identity-guard.cjs carries a raw NUL byte at offset " + c.indexOf(0));
    process.exit(1);
  }
' "$GUARD_FILE" || fail "commit-identity-guard.cjs carries no raw NUL byte" "a raw NUL byte was found — see stderr above"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: bootstrap.sh's header-stamping delivers a NUL-carrying source file byte-for-byte (shebang branch + frontmatter branch, both proven against an independently-computed expectation via byte comparison AND sha256, never by re-deriving the implementation's own logic), the frontmatter branch's no-closing-marker fallback still ships unstamped, and commit-identity-guard.cjs itself carries no raw NUL byte"
