#!/bin/sh
# VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# post-mr-note — sh + curl poster for a GitLab merge-request discussion note
# (plain, or inline/anchored as a real DiffNote), with a MANDATORY
# byte-for-byte post-verify. Exists because a note body can be silently
# corrupted on the way in (an implicit-encoding boundary the caller never
# sees) while the API still answers 201 Created — a "successful" post is not
# evidence the reviewer's/QA's words actually reached the human they were
# written for. See docs/gitlab-field-lessons.md for the recipe this
# implements and the encoding traps it exists to route around.
#
# Five invariants, implemented as follows:
#   1. The body is read from a FILE (--body-file, UTF-8, no BOM) — never
#      built inline in a shell argument or a string literal passed through a
#      shell. It must not contain a NUL byte (0x00): split_trailing_newlines
#      below reads the whole file into a shell variable via command
#      substitution, and a POSIX shell cannot carry a NUL byte through that
#      unchanged — it is silently dropped, splicing what follows it onto what
#      precedes it with no trace. A note body containing NUL is not a use
#      case this script tries to support; it is detected up front, before the
#      file's content is used for anything, and rejected with ERROR + exit 1.
#   2. The body is normalized to LF before it is used to build EITHER the
#      request payload or the post-verify comparison baseline: every CR byte
#      is stripped — the CR half of a CRLF line ending, and any bare CR
#      elsewhere alike — using a byte-oriented tool (`tr`), never awk's own
#      line-splitting. Awk is not a safe way to do this on every platform: on
#      Windows (Git for Windows / MSYS2 GNU Awk), awk reads a file in text
#      mode and silently drops the CR half of a CRLF pair before the script
#      body below ever runs — confirmed live — which would make a CRLF
#      --body-file compare "equal" to a version of itself awk had already
#      mangled, a vacuous pass rather than a real one. Normalizing up front,
#      the same way on every platform, means the bytes actually sent and the
#      bytes compared against are always the same ones.
#   3. The (now CR-free) body's bytes reach the API without crossing an
#      implicit-encoding boundary: the whole JSON request body (including the
#      body field and the position object) is written to a scratch file and
#      sent with `curl --data-binary @path`, never interpolated into a curl
#      argument. Escaping is done byte-wise (LC_ALL=C awk operating on file
#      content via stdin/stdout, never via argv) so a multi-byte UTF-8
#      sequence's continuation bytes — none of which can collide with the
#      ASCII bytes being escaped — pass through unchanged. EVERY C0 control
#      byte (0x00-0x1F) the body can still contain at this point (NUL is
#      already rejected by invariant 1, CR by invariant 2's normalization) is
#      escaped: backslash/quote/tab/backspace/form-feed/CR use their short
#      JSON form, every other C0 byte uses \u00XX — a hand-built JSON string
#      left with a raw, unescaped control byte is invalid per RFC 8259, and
#      one such byte (a form feed) was confirmed live during this script's
#      development to earn a real HTTP 400 before this fix.
#   4. MANDATORY post-verify: the created (or, with --verify-existing, an
#      already-created) note is re-fetched by id and its stored body is
#      compared to the normalized (invariant 2) source, byte-for-byte, after
#      accounting for EXACTLY the two server-side transformations GitLab is
#      confirmed — live, independently of each other and of the
#      fixes above — to apply to a stored note body, and nothing else: it
#      strips ALL of the body's trailing newlines (not only one), and it
#      strips every CR byte anywhere in the body (not only ones adjacent to a
#      trailing newline). Because invariant 2 already normalizes the body to
#      LF before anything is sent, the second transformation never actually
#      has anything to remove in THIS script's own traffic — but it is still
#      what GitLab does, so the comparison is described that way rather than
#      the narrower "exactly one trailing newline, nothing else" claim an
#      earlier version of this comment made — that narrower claim was
#      disproved (live) during this script's development. A 201/200 is never
#      treated as evidence of a correct body on its own. On a mismatch the
#      script reports what differed and exits non-zero — it never passes
#      silently by loosening the comparison into a substring/"close enough"
#      match.
#      Before that comparison runs, the fetched body is fully JSON-decoded
#      (json_unescape_file below): GitLab's OWN JSON encoder escapes a small
#      set of characters as \uXXXX beyond what RFC 8259 requires — confirmed
#      live, not assumed, the exact set is documented at json_unescape_file's
#      own definition — and that encoder's escaping choice is not itself
#      allowed to register as a stored-body difference; decoding, never
#      loosening the byte-for-byte comparison itself, is how it is excluded.
#   5. When an inline anchor was requested (--new-path/--new-line), the
#      created note's own "type" is asserted to be "DiffNote" — a plain
#      unpositioned note ("type": null) would mean the anchor was silently
#      dropped.
#
# --verify-existing <note-id> is a second, narrower mode: skip creating a
# note and instead re-run exactly the same post-verify comparison (invariant
# 4) against an already-existing note id. Its purpose is to let a caller
# demonstrate, on demand, that the assertion above is not vacuous — handed a
# --body-file that does NOT match what is actually stored, it fails loudly
# and exits non-zero, the same way it would if a real corruption had slipped
# through invariant 3. It never posts anything.
#
# --discussion-id <id> is a third mode: reply into an EXISTING discussion
# (POST projects/:id/merge_requests/:iid/discussions/<id>/notes) instead of
# creating a new top-level one. Mutually exclusive with --new-path/--new-line
# (a reply carries no "position" object — only a brand-new top-level
# discussion can be anchored) and with --verify-existing (that mode only
# re-checks an already-created note, it does not post). Invariants 1-4 apply
# unchanged; invariant 5 (the DiffNote type assertion) never fires for a
# reply — the mutual exclusivity above keeps ANCHOR structurally 0 whenever
# --discussion-id is given.
#
# Why sh + curl, not a language with a real JSON parser: this script is part
# of the vendorable `tooling/` layer, which keeps an explicit
# "sh + coreutils, no jq/python/yq" dependency stance (see
# instructions-drift.sh, milestone-reconcile.sh, provision-tracker.sh) so
# vendoring it does not add a new runtime dependency to every consumer. The
# sh + curl shape is also plausibly *safer* for exactly the defect class this
# script guards against: the body's bytes never pass through an interpreter's
# own text layer at all — a UTF-8 file goes straight to
# `curl --data-binary @file` and out.
#
# What it is NOT: a general JSON client. The extraction below (grep -oE on a
# fixed key shape) is correct for the flat GitLab response shapes this script
# actually reads (a discussion object's "notes" array, a single note object)
# — not a substitute for a real parser on arbitrary JSON.
#
# Re-confirmed capability-by-capability, Task #435 (not by name, by what each
# side can actually express): `mr_thread_create` covers plain and
# inline-anchored (DiffNote) creation, sourcing `position` from the MR's own
# `diff_refs` exactly as this script's --new-path/--new-line mode does, and
# asserts the same `type: "DiffNote"` invariant 5 checks; `mr_thread_reply`
# covers this script's --discussion-id reply mode; both run gitlab.cjs's own
# mandatory post-write `verify` on every call, so invariants 1-4 apply
# unconditionally rather than only when a caller remembers to ask. The only
# mode with no MCP counterpart is --verify-existing, which is not itself an
# operation a role ever needs — it exists to demonstrate that the mandatory
# verify above is not vacuous, and the MCP tools do not need a demonstration
# mode for a check they already always run. Outcome: keep, unchanged from the
# human-only classification below.
#
# Dependencies: sh, curl, coreutils (mktemp, dd, od, cmp, tr), grep -E, sed,
# awk. No jq/python/yq.
#
# Usage:
#   GITLAB_TOKEN=<pat> post-mr-note.sh --host <base-url> --project <full-path> \
#       --mr-iid <iid> --body-file <path> \
#       [--new-path <path> --new-line <n>] [--verify-existing <note-id>] \
#       [--discussion-id <id>]
#
#   --host              GitLab base URL, e.g. https://gitlab.example.com (no
#                        trailing /api).
#   --project            The project's full path, e.g. my-group/my-project
#                        (NOT url-encoded, NOT the numeric id). Percent-
#                        encoded internally for the REST `projects/:id` path
#                        segment.
#   --mr-iid              The merge request iid to post/verify against.
#   --body-file           Path to the note body: a UTF-8, no-BOM file.
#                        Required, and must be non-empty. Must not contain a
#                        NUL byte (0x00) — rejected up front with ERROR +
#                        exit 1; not a use case this script supports. The
#                        body is normalized to LF before it is sent or
#                        compared: every CR byte is stripped (the CR half of
#                        a CRLF line ending, and any bare CR elsewhere alike)
#                        the same way on every platform, before either the
#                        request payload or the post-verify comparison
#                        baseline is built.
#   --new-path            Optional. The diff's new-side file path to anchor
#                        the note to. Must be given together with
#                        --new-line, or not at all — with neither given, the
#                        script posts a plain, unpositioned discussion (a
#                        legitimate mode for a file-level finding, not a
#                        degraded one).
#   --new-line            Optional. The diff's new-side line number to anchor
#                        the note to (a positive integer). Must be given
#                        together with --new-path, or not at all.
#   --verify-existing     Optional. A note id: skip creating a note and
#                        instead re-run the post-verify comparison
#                        (invariant 4 above) against this already-existing
#                        one. Cannot be combined with --new-path/--new-line
#                        (the anchor, if any, was fixed at creation time).
#   --discussion-id       Optional. An existing discussion id: instead of
#                        creating a new top-level discussion, POST a reply
#                        into it (.../discussions/<id>/notes). The reply
#                        carries no "position" object — only a brand-new
#                        top-level discussion can be anchored. Cannot be
#                        combined with --new-path/--new-line, or with
#                        --verify-existing (that mode only re-checks an
#                        already-created note's body, it never posts).
#
#   GITLAB_TOKEN — required (a PAT with the `api` scope on the target
#   project). Never pass it on the command line; export it, or inline it in
#   front of the call as shown above. Sent as an HTTP header via a curl -K
#   config read from stdin, never as a curl argument — argv is world-readable
#   on the host.
#
#   Classified human-only, Task #318 — no self-resolving PAT-file fallback
#   here on purpose, unlike tooling/sync-instructions.sh /
#   tooling/milestone-reconcile.sh / tooling/merge-gate-legs.sh /
#   tooling/closing-keyword-guard.sh. This script's five invariants (the
#   byte-safe MR-note recipe) are fully covered, for every AGENT role, by the
#   `mr_thread_create` / `mr_thread_reply` MCP tools (see
#   `docs/mcp-coverage-matrix.md` §4 / §8 — "the human escape hatch only").
#   No role's SKILL.md or agent-def instructs it to run this script; it
#   remains only as the documented recipe for a human operating at a
#   terminal without the MCP server (`docs/gitlab-field-lessons.md`). If a
#   future change makes an agent run this script directly, give it the same
#   PAT-file fallback then — not preemptively, on a script no agent runs.
#
# Prints, in order: which mode ran and against which MR; on creation, the new
# note's id, type and the HTTP status; the post-verify result. Exits non-zero
# on any request failure, on a body/type mismatch, or on a usage error.
# ---------------------------------------------------------------------------
set -eu

usage() {
  sed -n '/^# Usage:/,/^# Prints, in order:/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
}

HOST=""
PROJECT=""
MR_IID=""
BODY_FILE=""
NEW_PATH=""
NEW_LINE=""
VERIFY_EXISTING=""
DISCUSSION_ID=""

while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --mr-iid) MR_IID="$2"; shift 2 ;;
    --body-file) BODY_FILE="$2"; shift 2 ;;
    --new-path) NEW_PATH="$2"; shift 2 ;;
    --new-line) NEW_LINE="$2"; shift 2 ;;
    --verify-existing) VERIFY_EXISTING="$2"; shift 2 ;;
    --discussion-id) DISCUSSION_ID="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

[ -n "$HOST" ]      || { echo "ERROR: --host is required" >&2; exit 1; }
[ -n "$PROJECT" ]   || { echo "ERROR: --project is required (full path, not url-encoded)" >&2; exit 1; }
[ -n "$MR_IID" ]    || { echo "ERROR: --mr-iid is required" >&2; exit 1; }
[ -n "$BODY_FILE" ] || { echo "ERROR: --body-file is required" >&2; exit 1; }
[ -f "$BODY_FILE" ] || { echo "ERROR: --body-file '$BODY_FILE' is not a file" >&2; exit 1; }
[ -s "$BODY_FILE" ] || { echo "ERROR: --body-file '$BODY_FILE' is empty" >&2; exit 1; }

# --body-file must not carry a UTF-8 BOM (EF BB BF): a BOM is itself three
# extra bytes that would land inside the posted body, silently changing what
# is actually stored versus what the caller thinks they wrote.
BOM_HEX="$(LC_ALL=C dd if="$BODY_FILE" bs=1 count=3 2>/dev/null | LC_ALL=C od -An -tx1 | tr -d ' \n')"
if [ "$BOM_HEX" = "efbbbf" ]; then
  echo "ERROR: --body-file '$BODY_FILE' starts with a UTF-8 BOM (EF BB BF) — write it as UTF-8, no BOM" >&2
  exit 1
fi

# --body-file must not contain a NUL byte (0x00): split_trailing_newlines
# below reads the whole file into a shell variable through command
# substitution, and a POSIX shell — this one included — cannot carry a NUL
# byte through that unchanged; it is silently dropped, splicing what follows
# it onto what precedes it with no trace left to detect afterwards. A note
# body containing NUL is not a use case worth making command substitution
# NUL-safe for; it is rejected here instead, using byte-safe tools (`tr`,
# `wc`) that never themselves pass the NUL byte through a shell variable, and
# before the file's content is used to build anything.
BODY_BYTE_COUNT="$(wc -c < "$BODY_FILE" | tr -d '[:space:]')"
NO_NUL_BYTE_COUNT="$(LC_ALL=C tr -d '\000' < "$BODY_FILE" | wc -c | tr -d '[:space:]')"
if [ "$BODY_BYTE_COUNT" != "$NO_NUL_BYTE_COUNT" ]; then
  echo "ERROR: --body-file '$BODY_FILE' contains a NUL byte (0x00) — a POSIX shell command substitution cannot carry a NUL byte through unchanged, so a note body containing one is not supported by this script" >&2
  exit 1
fi

# --new-path/--new-line: both or neither.
ANCHOR=0
if [ -n "$NEW_PATH" ] || [ -n "$NEW_LINE" ]; then
  if [ -z "$NEW_PATH" ] || [ -z "$NEW_LINE" ]; then
    echo "ERROR: --new-path and --new-line must be given together (or neither, for a plain unpositioned note)" >&2
    exit 1
  fi
  case "$NEW_LINE" in
    ''|*[!0-9]*) echo "ERROR: --new-line must be a positive integer, got '$NEW_LINE'" >&2; exit 1 ;;
  esac
  ANCHOR=1
fi

if [ -n "$VERIFY_EXISTING" ]; then
  case "$VERIFY_EXISTING" in
    ''|*[!0-9]*) echo "ERROR: --verify-existing must be a positive integer note id, got '$VERIFY_EXISTING'" >&2; exit 1 ;;
  esac
  if [ "$ANCHOR" -eq 1 ]; then
    echo "ERROR: --verify-existing cannot be combined with --new-path/--new-line — it only re-verifies an already-created note's body; any anchor was fixed at creation time" >&2
    exit 1
  fi
fi

# --discussion-id: reply into an EXISTING discussion instead of creating a
# new one. Mutually exclusive with --new-path/--new-line (a reply carries no
# "position" object — only a brand-new top-level discussion can be anchored)
# and with --verify-existing (that mode only re-checks an already-created
# note's body, it never posts). Rejecting the anchor combination here is also
# what structurally guarantees invariant 5 (the DiffNote type assertion)
# never fires for a reply: that assertion is gated on ANCHOR -eq 1 below, and
# ANCHOR can never be 1 in the same run as --discussion-id.
if [ -n "$DISCUSSION_ID" ]; then
  case "$DISCUSSION_ID" in
    ''|*[!0-9a-fA-F]*) echo "ERROR: --discussion-id must be a hex discussion id, got '$DISCUSSION_ID'" >&2; exit 1 ;;
  esac
  if [ "$ANCHOR" -eq 1 ]; then
    echo "ERROR: --discussion-id cannot be combined with --new-path/--new-line — a reply carries no position; only a brand-new top-level discussion can be anchored" >&2
    exit 1
  fi
  if [ -n "$VERIFY_EXISTING" ]; then
    echo "ERROR: --discussion-id cannot be combined with --verify-existing — a reply creates a new note in an existing discussion, --verify-existing only re-checks an already-created note's body" >&2
    exit 1
  fi
fi

TOKEN="${GITLAB_TOKEN:-}"
[ -n "$TOKEN" ] || { echo "ERROR: GITLAB_TOKEN is not set (a PAT with the api scope on the target project)" >&2; exit 1; }

HOST="${HOST%/}"
PROJECT_ENC="$(printf '%s' "$PROJECT" | sed 's#/#%2F#g')"
BASE="$HOST/api/v4/projects/$PROJECT_ENC/merge_requests/$MR_IID"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

# Normalize --body-file to LF (invariant 2): strip every CR byte, wherever
# it occurs, using a byte-oriented tool. `tr` never applies the line-ending
# translation that makes awk unsafe for this on at least one real platform
# (see invariant 2 in the header comment) — it copies every non-CR byte
# through unchanged, one byte at a time. Everything downstream (the request
# payload AND the post-verify comparison baseline) is built from this
# normalized file, never from --body-file directly, so the two can never
# disagree about what a CRLF source actually contained.
BODY_LF_FILE="$WORK_DIR/body-lf.txt"
LC_ALL=C tr -d '\r' < "$BODY_FILE" > "$BODY_LF_FILE"

# The PAT is handed to curl through a config read from STDIN, never as an
# argument: argv is world-readable on the host (`ps -ef`,
# /proc/<pid>/cmdline). Same rule and same mechanic as
# tooling/milestone-reconcile.sh's curl_auth().
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\nheader = "Content-Type: application/json"\n' "$TOKEN" | curl -K - "$@"
}

# JSON-escapes the CONTENT of file $1 to stdout: backslash, double-quote and
# every C0 control byte (0x00-0x1F) are escaped — the five with a short JSON
# form (backslash, quote, tab, backspace, form feed, CR) use it, every other
# one uses \u00XX (RFC 8259 requires every control byte inside a JSON string
# to be escaped one way or the other; a raw one left in place is invalid
# JSON and — confirmed live during this script's development, a form feed can
# trigger a real HTTP 400). Each real newline in the source becomes a
# literal two-character \n. Byte-wise (LC_ALL=C) so multi-byte UTF-8
# sequences pass through unchanged — none of their continuation bytes
# (0x80-0xBF) can ever collide with the ASCII bytes being escaped here. $1 is
# never expected to still contain a NUL (0x00, rejected as a precondition
# before this function is ever called) or a CR (0x0D, already stripped by
# the LF normalization above) — the CR gsub below is defense in depth, not a
# byte this function is ever actually handed in practice.
#
# ASSUMES $1 has NO trailing real newline — callers always pass it the
# "core" file split_trailing_newlines produced below, never --body-file
# directly. This is deliberate, not an oversight: awk's own per-record read
# never manufactures a separate (escapable) final record for a single
# trailing newline, so feeding this function a file that still ends in one
# would silently drop it from the escaped output instead of turning it into
# a literal \n — exactly the kind of one-byte loss invariant 4 exists to
# catch, caught live against this script's own first draft.
json_escape_file() {
  LC_ALL=C awk '
    BEGIN {
      first = 1
      # Every C0 control byte (0x00-0x1F) EXCEPT NUL (0x00, see below) and
      # the five handled by name below (TAB 0x09, LF 0x0A — never appears
      # inside a single record, awk already split the input on it —
      # backspace 0x08, form feed 0x0C, CR 0x0D) needs a bare \u00XX
      # escape. Built once here with sprintf("%c", n) (POSIX-defined: a
      # numeric %c argument yields the character with that code) rather
      # than spelled out as 26 literal gsub calls.
      #
      # NUL (0x00) is deliberately left OUT of this table, not merely
      # skipped as redundant. This function is never actually handed a NUL
      # byte — --body-file is rejected up front, before any content
      # reaches here, if it contains one — but sprintf("%c", 0) itself
      # degenerates to an EMPTY string under busybox awk: it stores awk
      # strings as NUL-terminated C strings internally, so the very byte
      # meant to BE the content of the string instead terminates it before
      # the content itself even starts. Had NUL stayed in this table, the
      # per-line loop below would gsub() that empty pattern against every
      # line — an empty pattern in gsub() matches at EVERY position, so it
      # would insert a \u0000 escape before every single character of
      # the payload, corrupting the entire body regardless of its actual
      # bytes. Confirmed live, alpine:3.20 / BusyBox awk 1.36.1: this was a
      # real, 100%-reproducing corruption, not a hypothetical one — building
      # (or gsubbing) a table entry for a byte this function can
      # structurally never receive is actively dangerous here, not merely
      # wasted work.
      n = 0
      for (i = 0; i <= 31; i++) {
        if (i == 0 || i == 8 || i == 9 || i == 10 || i == 12 || i == 13) continue
        n++
        ctrlchar[n] = sprintf("%c", i)
        ctrlesc[n] = sprintf("\\u%04x", i)
      }
    }
    {
      line = $0
      gsub(/\\/, "\\\\", line)
      gsub(/"/, "\\\"", line)
      gsub(/\t/, "\\t", line)
      gsub(/\r/, "\\r", line)
      gsub("\010", "\\b", line)
      gsub("\014", "\\f", line)
      for (k = 1; k <= n; k++) gsub(ctrlchar[k], ctrlesc[k], line)
      if (!first) printf "\\n"
      printf "%s", line
      first = 0
    }
  ' "$1"
}

# JSON-escapes a short, single-line VALUE (e.g. a file path) — backslash and
# double-quote only. Not for multi-line body content; see json_escape_file.
json_escape_string() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

# Splits file $1 into $2 (its content with every trailing real newline
# removed) and prints the number removed on stdout. POSIX command
# substitution already strips every trailing newline from its output — that
# is exactly what invariant 4 needs ("ALL of the body's trailing newlines,
# and nothing else besides CR") — so the count falls straight out of the
# byte-length delta, with no per-byte scan needed. Reading the whole file
# into a shell variable this way is safe here (unlike passing it through an
# external program's argv, docs/gitlab-field-lessons.md) ONLY for the encoding reason:
# it never crosses a process boundary, and the only further use of the
# variable is `printf '%s' ... > file`, a shell builtin that writes the
# bytes back out unchanged. It is NOT safe for a NUL byte, a completely
# separate class of loss within this same process — a POSIX shell variable
# cannot hold one — which is why --body-file is rejected up front (see the
# BOM/NUL precondition checks above) before any content ever reaches here.
split_trailing_newlines() {
  SRC="$1"; CORE_OUT="$2"
  SRC_SIZE="$(wc -c < "$SRC" | tr -d '[:space:]')"
  CORE="$(cat "$SRC")"
  printf '%s' "$CORE" > "$CORE_OUT"
  CORE_SIZE="$(wc -c < "$CORE_OUT" | tr -d '[:space:]')"
  echo $((SRC_SIZE - CORE_SIZE))
}

# Extracts the raw (still JSON-escaped) string value of a top-level "body"
# key from file $1 — respecting embedded escaped quotes/backslashes, same
# technique as closing-keyword-guard.sh's extract_json_str. `grep -o`/`sed`
# always terminate their matched output with a real trailing newline of
# their OWN regardless of what follows the match in $1 — a text-line-tool
# artifact, never part of the JSON value itself (a compliant encoder always
# escapes a real newline inside a string as literal \n, confirmed during
# this script's development). The surrounding $(...)/printf '%s'
# strips exactly that artifact, the same mechanism split_trailing_newlines
# uses above, for the same reason.
extract_body_raw() {
  RAW="$(grep -oE '"body":"(\\.|[^"\\])*"' "$1" | head -1 | sed 's/^"body":"//; s/"$//')"
  printf '%s' "$RAW"
}

# JSON-unescapes the CONTENT of file $1 (a still-escaped string value, as
# produced by extract_body_raw above) to stdout, so the post-verify
# comparison operates on actual stored bytes rather than on two independently
# chosen escaped spellings of the same content. Needed because this script's
# OWN outgoing escaping (json_escape_file) and GitLab's OWN response encoding
# are not the same convention: GitLab's JSON encoder escapes a small set of
# characters as \uXXXX beyond what RFC 8259 requires of it, and this script
# never asked it to. Confirmed live during this script's development: testing
# with a body containing the ampersand, the less-than and greater-than signs,
# and the Unicode LINE SEPARATOR (U+2028) and PARAGRAPH SEPARATOR (U+2029)
# characters showed all five come back \uXXXX-escaped
# (as &, <, >, \u2028 and \u2029 respectively), while the
# apostrophe, the forward slash, an em dash, a non-breaking space, a snowman
# and an emoji outside the Basic Multilingual Plane all came back as raw,
# unescaped UTF-8 bytes — so the fix decodes every \uXXXX this function
# meets rather than special-casing only the ampersand, but does not attempt
# to pair UTF-16 surrogates (never observed emitted, per the emoji case
# above; a lone \uD8xx/\uDCxx-\uDFxx from this API would be unexpected
# input, not a supported one).
# Every standard JSON backslash escape (\", \\, \/, \b, \f, \n, \r, \t) is
# decoded too — the exact inverse of json_escape_file/split_trailing_newlines
# above, so a value this script itself posted round-trips byte-for-byte
# through post, fetch and decode.
#
# Byte-wise (LC_ALL=C) for the same reason json_escape_file is: a multi-byte
# UTF-8 sequence's continuation bytes (0x80-0xBF) can never collide with the
# ASCII bytes this function scans for, so they pass through unchanged one
# byte at a time. hexval()/utf8_of() use only arithmetic (int()/%), never a
# gawk-only bitwise or strtonum() builtin, to keep this portable to a plain
# POSIX awk — the same portability bar json_escape_file already holds itself
# to (see this file's own "no jq/python/yq" dependency stance in the header).
#
# A \u0000 escape is decoded INCORRECTLY under busybox awk specifically:
# the byte is silently DROPPED from the output instead of becoming a real
# NUL byte. utf8_of(0) is sprintf("%c", 0), and busybox awk stores awk
# strings as NUL-terminated C strings internally, so that call degenerates
# to an empty string there — the same underlying limitation
# json_escape_file's own NUL-table exclusion documents, one function over,
# on the encoding side rather than the decoding side. This is NOT worked
# around here, because it cannot be from inside this function: no sequence
# of awk string operations under busybox awk can make an embedded NUL byte
# survive a variable assignment, so there is no portable fix to apply, only
# the gap to document. It is inert in THIS script's own traffic rather than
# merely low-risk, not by luck: GitLab's own JSON encoder is confirmed (see
# the live probes documented above) never to emit \u0000, and --body-file
# is itself rejected up front if it contains a NUL byte, so this function is
# never actually asked to decode one in this script's own traffic. Were that
# ever to change, the dropped byte would make the mandatory post-verify
# comparison FAIL loudly (a length mismatch against a source that never lost
# that byte), never pass silently.
json_unescape_file() {
  LC_ALL=C awk '
    function hexval(c) {
      return index("0123456789abcdef", tolower(c)) - 1
    }
    function utf8_of(cp,    b1, b2, b3) {
      if (cp <= 127) {
        return sprintf("%c", cp)
      } else if (cp <= 2047) {
        b1 = 192 + int(cp / 64)
        b2 = 128 + (cp % 64)
        return sprintf("%c%c", b1, b2)
      } else {
        b1 = 224 + int(cp / 4096)
        b2 = 128 + (int(cp / 64) % 64)
        b3 = 128 + (cp % 64)
        return sprintf("%c%c%c", b1, b2, b3)
      }
    }
    {
      line = $0
      n = length(line)
      out = ""
      i = 1
      while (i <= n) {
        c = substr(line, i, 1)
        if (c == "\\" && i < n) {
          nc = substr(line, i + 1, 1)
          if (nc == "\"") { out = out "\""; i += 2 }
          else if (nc == "\\") { out = out "\\"; i += 2 }
          else if (nc == "/") { out = out "/"; i += 2 }
          else if (nc == "b") { out = out "\010"; i += 2 }
          else if (nc == "f") { out = out "\014"; i += 2 }
          else if (nc == "n") { out = out "\n"; i += 2 }
          else if (nc == "r") { out = out "\r"; i += 2 }
          else if (nc == "t") { out = out "\t"; i += 2 }
          else if (nc == "u" && i + 5 <= n) {
            h1 = hexval(substr(line, i+2, 1))
            h2 = hexval(substr(line, i+3, 1))
            h3 = hexval(substr(line, i+4, 1))
            h4 = hexval(substr(line, i+5, 1))
            if (h1 < 0 || h2 < 0 || h3 < 0 || h4 < 0) {
              # Not a well-formed \uXXXX escape — a compliant JSON
              # encoder (GitLab itself included, per the live probes
              # documented above) never emits one, so this path is only
              # ever exercised by malformed/adversarial input. hexval()
              # returns -1 for a non-hex digit; letting that reach
              # utf8_of()/sprintf("%c", ...) as a negative code point would
              # rely on the behavior of %c for a negative numeric argument,
              # which POSIX leaves implementation-defined — gawk and
              # busybox awk (alpine:3.20) were confirmed live to agree on
              # 0xEF for this particular input, but that is an
              # implementation coincidence, not a guarantee to build on.
              # Fall back to the same behavior already used below for any
              # other unrecognized backslash escape: leave the escaped
              # character literal, instead of decoding something that is
              # not a real code point.
              out = out nc
              i += 2
            } else {
              cp = h1 * 4096 + h2 * 256 + h3 * 16 + h4
              out = out utf8_of(cp)
              i += 6
            }
          } else {
            out = out nc
            i += 2
          }
        } else {
          out = out c
          i += 1
        }
      }
      printf "%s", out
    }
  ' "$1"
}

# Computed once, used by all three modes: the LF-normalized source
# (BODY_LF_FILE, invariant 2 — never BODY_FILE directly) split into its
# trailing real newlines (counted) and a "core" with none, then escaped —
# see split_trailing_newlines/json_escape_file above for why the split
# happens before escaping rather than after. ESCAPED_CORE_FILE IS
# invariant 4's "source's trailing newlines stripped, CR already gone via
# normalization" comparison value, with no separate stripping step needed
# for either transformation.
BODY_CORE_FILE="$WORK_DIR/body-core.txt"
TRAILING_NL_COUNT="$(split_trailing_newlines "$BODY_LF_FILE" "$BODY_CORE_FILE")"
ESCAPED_CORE_FILE="$WORK_DIR/escaped-core.txt"
json_escape_file "$BODY_CORE_FILE" > "$ESCAPED_CORE_FILE"

if [ -n "$VERIFY_EXISTING" ]; then
  NOTE_ID="$VERIFY_EXISTING"
  echo "== --verify-existing: skipping creation, re-verifying note $NOTE_ID on MR !$MR_IID against '$BODY_FILE' (normalized to LF) =="
elif [ -n "$DISCUSSION_ID" ]; then
  # Reply mode: POST straight to the existing discussion's own notes
  # endpoint. Payload is just {"body":"..."} — no "position" object, a reply
  # is never anchored on its own (it lives inside a discussion that may
  # already be anchored, but that anchor was fixed at the discussion's
  # creation, not at this note's). Invariants 1-4 (body-from-file, LF
  # normalization, byte-wise escaping via --data-binary, mandatory
  # post-verify below) are reused unchanged from the create-new-discussion
  # path; invariant 5 does not apply here (ANCHOR is structurally 0, see the
  # validation above) and is correctly skipped by the same "if [ "$ANCHOR"
  # -eq 1 ]" guard the create-new-discussion path already uses.
  echo "== posting reply to discussion $DISCUSSION_ID on MR !$MR_IID =="
  PAYLOAD_FILE="$WORK_DIR/payload.json"
  {
    printf '{"body":"'
    cat "$ESCAPED_CORE_FILE"
    # Re-append exactly as many literal \n escapes as the LF-normalized
    # source's own trailing real newlines — same rationale as the
    # create-new-discussion path below.
    N=0
    while [ "$N" -lt "$TRAILING_NL_COUNT" ]; do printf '\\n'; N=$((N + 1)); done
    printf '"}'
  } > "$PAYLOAD_FILE"

  RESPONSE_FILE="$WORK_DIR/response.json"
  HTTP_CODE="$(curl_auth -sS -o "$RESPONSE_FILE" -w '%{http_code}' -X POST --data-binary @"$PAYLOAD_FILE" "$BASE/discussions/$DISCUSSION_ID/notes")"
  if [ "$HTTP_CODE" != "201" ]; then
    echo "ERROR: POST discussions/$DISCUSSION_ID/notes on MR !$MR_IID failed with HTTP $HTTP_CODE" >&2
    cat "$RESPONSE_FILE" >&2
    exit 1
  fi

  # A reply's response is the note object itself (not wrapped in a
  # discussion object with its own hex "id"), so the same unquoted-digits
  # "id" pattern the create-new-discussion path uses below is exactly right
  # here too, with no discussion-id false match to guard against.
  NOTE_ID="$(grep -oE '"id":[0-9]+' "$RESPONSE_FILE" | head -1 | grep -oE '[0-9]+')"
  [ -n "$NOTE_ID" ] || { echo "ERROR: could not read the created reply note's id from the response" >&2; cat "$RESPONSE_FILE" >&2; exit 1; }
  NOTE_TYPE="$(grep -oE '"type":("[A-Za-z]*"|null)' "$RESPONSE_FILE" | head -1 | sed 's/^"type"://; s/^"//; s/"$//')"

  echo "-- created reply note $NOTE_ID in discussion $DISCUSSION_ID, type ${NOTE_TYPE:-<unknown>} (HTTP $HTTP_CODE)"
else
  BASE_SHA=""
  START_SHA=""
  HEAD_SHA=""
  if [ "$ANCHOR" -eq 1 ]; then
    echo "== fetching MR !$MR_IID diff_refs for the inline anchor ($NEW_PATH:$NEW_LINE) =="
    MR_FILE="$WORK_DIR/mr.json"
    HTTP_CODE="$(curl_auth -sS -o "$MR_FILE" -w '%{http_code}' "$BASE")"
    if [ "$HTTP_CODE" != "200" ]; then
      echo "ERROR: GET MR !$MR_IID failed with HTTP $HTTP_CODE" >&2
      cat "$MR_FILE" >&2
      exit 1
    fi
    BASE_SHA="$(grep -oE '"base_sha":"[0-9a-f]+"' "$MR_FILE" | head -1 | sed 's/^"base_sha":"//; s/"$//')"
    START_SHA="$(grep -oE '"start_sha":"[0-9a-f]+"' "$MR_FILE" | head -1 | sed 's/^"start_sha":"//; s/"$//')"
    HEAD_SHA="$(grep -oE '"head_sha":"[0-9a-f]+"' "$MR_FILE" | head -1 | sed 's/^"head_sha":"//; s/"$//')"
    if [ -z "$BASE_SHA" ] || [ -z "$START_SHA" ] || [ -z "$HEAD_SHA" ]; then
      echo "ERROR: could not read diff_refs (base_sha/start_sha/head_sha) from MR !$MR_IID's response" >&2
      cat "$MR_FILE" >&2
      exit 1
    fi
  fi

  PAYLOAD_FILE="$WORK_DIR/payload.json"
  {
    printf '{"body":"'
    cat "$ESCAPED_CORE_FILE"
    # Re-append exactly as many literal \n escapes as the LF-normalized
    # source's own trailing real newlines — faithfully uploading the
    # (already CR-stripped) source as-is so GitLab's own server-side strip
    # of ALL trailing newlines (invariant 4) has the same thing to strip
    # that a human reading --body-file would expect.
    N=0
    while [ "$N" -lt "$TRAILING_NL_COUNT" ]; do printf '\\n'; N=$((N + 1)); done
    printf '"'
    if [ "$ANCHOR" -eq 1 ]; then
      NEW_PATH_ESC="$(json_escape_string "$NEW_PATH")"
      printf ',"position":{"base_sha":"%s","start_sha":"%s","head_sha":"%s","position_type":"text","new_path":"%s","old_path":"%s","new_line":%s}' \
        "$BASE_SHA" "$START_SHA" "$HEAD_SHA" "$NEW_PATH_ESC" "$NEW_PATH_ESC" "$NEW_LINE"
    fi
    printf '}'
  } > "$PAYLOAD_FILE"

  if [ "$ANCHOR" -eq 1 ]; then
    echo "== posting inline note to MR !$MR_IID ($NEW_PATH:$NEW_LINE) =="
  else
    echo "== posting plain, unpositioned note to MR !$MR_IID =="
  fi
  RESPONSE_FILE="$WORK_DIR/response.json"
  HTTP_CODE="$(curl_auth -sS -o "$RESPONSE_FILE" -w '%{http_code}' -X POST --data-binary @"$PAYLOAD_FILE" "$BASE/discussions")"
  if [ "$HTTP_CODE" != "201" ]; then
    echo "ERROR: POST discussions on MR !$MR_IID failed with HTTP $HTTP_CODE" >&2
    cat "$RESPONSE_FILE" >&2
    exit 1
  fi

  # The discussion's OWN "id" is a quoted hex string (e.g. "id":"a1b2c3...")
  # and always appears before the "notes" array, so it never matches this
  # unquoted-digits pattern — the first (and, for a freshly created
  # single-note discussion, only) match is the note's own numeric id.
  NOTE_ID="$(grep -oE '"id":[0-9]+' "$RESPONSE_FILE" | head -1 | grep -oE '[0-9]+')"
  [ -n "$NOTE_ID" ] || { echo "ERROR: could not read the created note's id from the response" >&2; cat "$RESPONSE_FILE" >&2; exit 1; }
  NOTE_TYPE="$(grep -oE '"type":("[A-Za-z]*"|null)' "$RESPONSE_FILE" | head -1 | sed 's/^"type"://; s/^"//; s/"$//')"

  echo "-- created note $NOTE_ID, type ${NOTE_TYPE:-<unknown>} (HTTP $HTTP_CODE)"

  if [ "$ANCHOR" -eq 1 ] && [ "$NOTE_TYPE" != "DiffNote" ]; then
    echo "ERROR: note $NOTE_ID was created with an inline anchor (--new-path/--new-line) but its type is '$NOTE_TYPE', not DiffNote — the anchor was silently dropped" >&2
    exit 1
  fi
fi

echo "== post-verify: re-fetching note $NOTE_ID and comparing to '$BODY_FILE' byte-for-byte (after normalizing the source to LF, stripping its trailing newline(s), and fully JSON-decoding the fetched body — the only two server-side transformations GitLab is confirmed to apply, plus undoing its own response-side escaping so that escaping choice never itself counts as a difference) =="
VERIFY_FILE="$WORK_DIR/verify.json"
HTTP_CODE="$(curl_auth -sS -o "$VERIFY_FILE" -w '%{http_code}' "$BASE/notes/$NOTE_ID")"
if [ "$HTTP_CODE" != "200" ]; then
  echo "ERROR: GET notes/$NOTE_ID on MR !$MR_IID failed with HTTP $HTTP_CODE" >&2
  cat "$VERIFY_FILE" >&2
  exit 1
fi

# FETCHED_BODY_FILE is the raw, still-escaped string extracted from the API
# response — GitLab's OWN escaping choice, not this script's (see
# json_unescape_file above for why the two differ). DECODED_FETCHED_FILE is
# that value fully JSON-decoded back to actual bytes, which is what the
# comparison below actually uses — comparing it against BODY_CORE_FILE (the
# LF-normalized, trailing-newline-stripped source, i.e. actual bytes on both
# sides) rather than against this script's own ESCAPED_CORE_FILE, so the two
# encoders' independent escaping choices can never themselves register as a
# mismatch. The comparison itself stays exact (cmp -s, no loosening) — only
# what is compared changed.
FETCHED_BODY_FILE="$WORK_DIR/fetched-body.txt"
extract_body_raw "$VERIFY_FILE" > "$FETCHED_BODY_FILE"
DECODED_FETCHED_FILE="$WORK_DIR/fetched-body-decoded.txt"
json_unescape_file "$FETCHED_BODY_FILE" > "$DECODED_FETCHED_FILE"

if ! cmp -s "$BODY_CORE_FILE" "$DECODED_FETCHED_FILE"; then
  echo "ERROR: post-verify FAILED for note $NOTE_ID — the fetched body does not match the source file '$BODY_FILE' byte-for-byte (after normalizing the source to LF, stripping its trailing newline(s), and fully JSON-decoding the fetched body, and nothing else)" >&2
  echo "  expected (from --body-file):        $(cat "$BODY_CORE_FILE")" >&2
  echo "  actual   (decoded, from GitLab):    $(cat "$DECODED_FETCHED_FILE")" >&2
  echo "  expected (JSON-escaped, for reference): $(cat "$ESCAPED_CORE_FILE")" >&2
  echo "  actual   (still JSON-escaped, from GitLab, for reference): $(cat "$FETCHED_BODY_FILE")" >&2
  exit 1
fi

echo "OK: note $NOTE_ID — post-verify passed, body matches '$BODY_FILE' byte-for-byte (after normalizing the source to LF and stripping its trailing newline(s))"
