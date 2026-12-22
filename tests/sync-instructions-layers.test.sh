#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for discover_layers() in tooling/sync-instructions.sh
# (the new-layer surfacing feature, Task #139) — see #213 (the defect: a new
# top-level directory landing in this repository without being added to
# discover_layers()'s exclusion `case` gets offered to every consumer as an
# adoptable "New layer", and the printed bootstrap.sh command would actually
# vendor it) and #214 (the fix and this oracle).
#
# Same shape and spirit as the sibling files in this directory: deliberately
# at the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — consumers vendor discover_layers() itself (as part of
# tooling/sync-instructions.sh), never this repository's test of it; nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow.
#
# Also covers extract_adoption_versions()/build_adoption_section() in the
# same script (Task #641, parent #639) — the bump-MR description composition
# that stopped splicing an adoption note's own TEXT into the description
# (where a closing-keyword phrase like "closes #615" would target the
# CONSUMER's own tracker) in favor of one link per in-range version, at that
# version's own tag, in the agent-core source repository. Extracted by the
# same sed-range technique as discover_layers() above, for the same reason:
# a change to the real functions is picked up here automatically, never a
# hand-copied second implementation that could silently drift from the real
# one. This is now the ONE case in this file that needs `node` (to run the
# SAME closing-keyword check `mr_create`/`mr_update` use,
# tooling/mcp-gitlab/tools/lib/closing-keywords.cjs — see the CI-wiring
# comment in .gitlab-ci.yml for the "No Node" claim this adds an exception
# to, updated in the same commit) — the discover_layers() cases above still
# need none of it.
#
# Unlike the sibling files, this one is bash, not POSIX sh: the function
# under test lives inside tooling/sync-instructions.sh, whose own shebang is
# `#!/usr/bin/env bash` and whose body uses `local` — sourcing its extracted
# text (see below) under a stricter /bin/sh could silently misbehave on a
# shell where `local` is not supported, so this file matches the shell its
# subject actually runs under instead.
#
# What "exercise the REAL case" means here: this file never pastes a copy of
# discover_layers()'s exclusion blacklist. It extracts the ACTUAL function
# body out of tooling/sync-instructions.sh by text range (from the
# `discover_layers() {` line to the matching top-level `}`) and sources that
# extracted text, so a change to the real function's blacklist — an added
# entry, a removed one, reshaped logic — is picked up here automatically on
# the next run. A hand-copied blacklist would drift the moment someone fixed
# one without the other, and would pass while the real thing stayed wrong;
# that is exactly the failure mode this file exists to close.
#
# Two kinds of case, both against the same extracted discover_layers():
#   1. Synthetic fixture trees (built fresh under a scratch directory, never
#      touching this repository's own working tree) prove BOTH directions:
#      a fully classified fixture reports no unclassified directory, and a
#      fixture with a deliberately unclassified top-level directory does.
#      A self-check with only one direction proves nothing — either
#      direction alone could pass by accident (an oracle that always says
#      "clean", or one that always says "dirty").
#   2. The real repository's TRACKED tree, at HEAD, via `git ls-tree -d
#      --name-only -r HEAD` (directories only, recursive) materialized as an
#      empty directory skeleton in a scratch root — never the raw working
#      directory, which would false-fail on a git-ignored directory such as
#      temp_md/ or an untracked scratch file sitting at the repository root.
#      This also mirrors what the real script actually sees when it runs: a
#      fresh shallow clone of a tag, not a local working copy with untracked
#      cruft in it.
#
# The expected set of genuine, deliberately-adopted layers (today:
# `stack/angular`, `stack/container`, `stack/docs`, `stack/java`, `stack/modules`, `stack/react`, `stack/requirements`, `stack/ui`, `stack/ui-react-native` and `stack/ui-web`, no standalone top-level layer) is a LITERAL in this file,
# by design — see EXPECTED_GENUINE_LAYERS below. It is never derived from
# discover_layers()'s own output or from the live repository: a new
# top-level directory must fail this oracle the moment it lands, until a
# human either excludes it in the `case` (not a layer) or adds it here
# (a deliberately adopted new layer). Making this set self-updating would
# defeat the whole point of the check.
#
# Usage: bash tests/sync-instructions-layers.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, what was fed, and what the oracle actually found) and exits
# non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   TLS-15 (new layers are discovered and reported)
#   VEN-SYNC-10 (adoption links, never the note text)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SYNC_SCRIPT="$REPO_ROOT/tooling/sync-instructions.sh"

[ -f "$SYNC_SCRIPT" ] || { echo "ERROR: sync script not found at $SYNC_SCRIPT" >&2; exit 1; }

# --- extract the REAL discover_layers() out of the real script -------------
FUNC_SRC="$(sed -n '/^discover_layers() {$/,/^}$/p' "$SYNC_SCRIPT")"
[ -n "$FUNC_SRC" ] || {
  echo "ERROR: could not extract discover_layers() from $SYNC_SCRIPT — has it" >&2
  echo "       been renamed or reshaped in a way this extraction no longer matches?" >&2
  exit 1
}

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/sync-instructions-layers-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FUNC_FILE="$WORK_DIR/discover_layers.extracted.sh"
printf '%s\n' "$FUNC_SRC" > "$FUNC_FILE"
# shellcheck disable=SC1090
. "$FUNC_FILE"
command -v discover_layers >/dev/null 2>&1 || {
  echo "ERROR: sourcing the extracted discover_layers() did not define it" >&2
  exit 1
}

# --- extract the REAL extract_adoption_versions()/build_adoption_section() -
# out of the real script (Task #641) — same sed-range technique as
# discover_layers() above. build_adoption_section() calls
# extract_adoption_versions() internally, so both are extracted and sourced
# together; sourcing build_adoption_section() alone would leave it calling an
# undefined function the moment it is invoked below.
ADOPTION_FUNC_SRC="$(sed -n '/^extract_adoption_versions() {$/,/^}$/p; /^build_adoption_section() {$/,/^}$/p' "$SYNC_SCRIPT")"
[ -n "$ADOPTION_FUNC_SRC" ] || {
  echo "ERROR: could not extract extract_adoption_versions()/build_adoption_section() from $SYNC_SCRIPT —" >&2
  echo "       have they been renamed or reshaped in a way this extraction no longer matches?" >&2
  exit 1
}
ADOPTION_FUNC_FILE="$WORK_DIR/adoption-section.extracted.sh"
printf '%s\n' "$ADOPTION_FUNC_SRC" > "$ADOPTION_FUNC_FILE"
# shellcheck disable=SC1090
. "$ADOPTION_FUNC_FILE"
command -v extract_adoption_versions >/dev/null 2>&1 || {
  echo "ERROR: sourcing the extracted text did not define extract_adoption_versions()" >&2
  exit 1
}
command -v build_adoption_section >/dev/null 2>&1 || {
  echo "ERROR: sourcing the extracted text did not define build_adoption_section()" >&2
  exit 1
}

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH (needed for the closing-keyword check below)" >&2; exit 1; }
CLOSING_KEYWORDS_LIB="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/closing-keywords.cjs"
[ -f "$CLOSING_KEYWORDS_LIB" ] || { echo "ERROR: shared lib not found at $CLOSING_KEYWORDS_LIB" >&2; exit 1; }

# The literal, human-maintained answer to "what is a genuine layer today" —
# deliberately NOT derived from discover_layers()'s own output. Space
# separated for cheap membership tests below.
EXPECTED_GENUINE_LAYERS="stack/angular stack/container stack/docs stack/java stack/modules stack/react stack/requirements stack/ui stack/ui-react-native stack/ui-web"

FAIL_COUNT=0
FAILURES=""

# make_fixture <name> <top-level dirs, space separated> <stack/<name> subdirs, space separated or empty>
# Builds a scratch directory tree under $WORK_DIR and prints its path. Never
# touches this repository's own working tree.
make_fixture() {
  local fix_name="$1" fix_top="$2" fix_stack="$3" fix_dir d s
  fix_dir="$WORK_DIR/fixture-$fix_name"
  rm -rf "$fix_dir"
  mkdir -p "$fix_dir"
  for d in $fix_top; do
    mkdir -p "$fix_dir/$d"
  done
  if [ -n "$fix_stack" ]; then
    for s in $fix_stack; do
      mkdir -p "$fix_dir/stack/$s"
    done
  fi
  printf '%s' "$fix_dir"
}

# unclassified_in <dir> — prints, one per line, whatever discover_layers()
# reports for <dir> that is NOT in EXPECTED_GENUINE_LAYERS. Empty output
# means "fully classified" per this file's literal expectation.
unclassified_in() {
  local dir="$1" layer discovered
  discovered="$(discover_layers "$dir" | LC_ALL=C sort -u)"
  while IFS= read -r layer; do
    [ -n "$layer" ] || continue
    case " $EXPECTED_GENUINE_LAYERS " in
      *" $layer "*) continue ;;
    esac
    printf '%s\n' "$layer"
  done <<< "$discovered"
}

# assert_clean <label> <dir>
# Asserts discover_layers(<dir>) reports nothing outside EXPECTED_GENUINE_LAYERS.
assert_clean() {
  local label="$1" dir="$2" unclassified
  unclassified="$(unclassified_in "$dir")"
  if [ -z "$unclassified" ]; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$label]: expected no unclassified top-level directory, discover_layers() reported:
$(printf '%s\n' "$unclassified" | sed 's/^/    /')"
}

# assert_flags_unclassified <label> <dir> <expected-unclassified-name>
# Asserts discover_layers(<dir>) DOES report <expected-unclassified-name> as
# outside EXPECTED_GENUINE_LAYERS — the negative-direction proof: an oracle
# that never flags anything would otherwise pass assert_clean vacuously on
# every fixture.
assert_flags_unclassified() {
  local label="$1" dir="$2" expect="$3" unclassified hit
  unclassified="$(unclassified_in "$dir")"
  hit=0
  while IFS= read -r u; do
    [ "$u" = "$expect" ] && hit=1
  done <<< "$unclassified"
  if [ "$hit" -eq 1 ]; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$label]: expected '$expect' to be reported as unclassified, oracle found: [$unclassified]"
}

# assert_contains/assert_not_contains <label> <needle> <haystack> — plain
# substring checks, same FAIL_COUNT/FAILURES accumulator as the assert_*
# helpers above. Added for the adoption-notes composition cases below.
assert_contains() {
  local label="$1" needle="$2" haystack="$3"
  case "$haystack" in
    *"$needle"*) return 0 ;;
  esac
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$label]: expected output to contain \"$needle\" — got:
$haystack"
}

assert_not_contains() {
  local label="$1" needle="$2" haystack="$3"
  case "$haystack" in
    *"$needle"*)
      FAIL_COUNT=$((FAIL_COUNT + 1))
      FAILURES="$FAILURES
FAIL [$label]: expected output NOT to contain \"$needle\" — got:
$haystack"
      ;;
  esac
}

# closing_keyword_hit <description> — prints "ok" when $description passes
# the SAME closing-keyword check mr_create/mr_update use
# (tools/lib/closing-keywords.cjs's checkClosingKeywords()), or "hit: <line>"
# naming the offending line otherwise — never a second, hand-rolled regex
# here that could silently drift from the real gate. $description is written
# to a scratch file rather than passed on argv/env: it is multi-line, and a
# file sidesteps that class of shell-quoting trap outright rather than
# relying on this call never needing it on this particular runner.
closing_keyword_hit() {
  local description="$1" desc_file
  desc_file="$WORK_DIR/description-check.txt"
  printf '%s' "$description" > "$desc_file"
  DESC_FILE="$desc_file" CK_LIB="$CLOSING_KEYWORDS_LIB" node -e '
    const fs = require("fs");
    const ck = require(process.env.CK_LIB);
    const description = fs.readFileSync(process.env.DESC_FILE, "utf8");
    const result = ck.checkClosingKeywords({
      title: "chore: sync agent-core instructions to v2.7.0",
      description,
    });
    process.stdout.write(result.ok ? "ok" : "hit: " + result.line);
  '
}

# assert_closing_keyword_clean/assert_closing_keyword_hit <label> <description>
# Thin wrappers around closing_keyword_hit() above.
assert_closing_keyword_clean() {
  local label="$1" description="$2" result
  result="$(closing_keyword_hit "$description")"
  [ "$result" = "ok" ] && return 0
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$label]: expected the description to pass the closing-keyword check, got: $result"
}

# Proves a fixture is actually dangerous under the OLD (pre-#641) composition
# — never merely assumed. See the mutation-check case below for what this is
# used against.
assert_closing_keyword_hit() {
  local label="$1" description="$2" result
  result="$(closing_keyword_hit "$description")"
  case "$result" in
    hit:*) return 0 ;;
  esac
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$label]: expected the description to trip the closing-keyword check (proving the fixture is realistic), got: $result"
}

# --- Fixture cases: prove both directions -----------------------------------

# A fully classified tree: everything either excluded by the real `case` or
# a member of EXPECTED_GENUINE_LAYERS. MUST pass clean.
FIXTURE_CLEAN="$(make_fixture "clean" "core tooling .claude adoption docs scripts tests" "java")"
assert_clean "fully-classified fixture" "$FIXTURE_CLEAN"

# A fully classified tree with no stack layer at all — the "first run,
# no --layers given" shape. MUST still pass clean (nothing to flag).
FIXTURE_MINIMAL="$(make_fixture "minimal" "core tooling .claude adoption docs scripts tests" "")"
assert_clean "minimal fixture (no stack layer)" "$FIXTURE_MINIMAL"

# The reproduction this oracle exists to catch: a brand-new top-level
# directory ("widgets") that is neither excluded nor a known genuine layer.
# MUST be flagged as unclassified.
FIXTURE_UNCLASSIFIED="$(make_fixture "unclassified" "core tooling .claude adoption docs scripts tests widgets" "java")"
assert_flags_unclassified "unclassified top-level directory" "$FIXTURE_UNCLASSIFIED" "widgets"

# Same shape as the #213 reproduction itself: everything classified except
# one directory that was added without updating the exclusion `case` (stood
# in for here by a fixture, since exercising the real regression would
# require an un-fixed copy of the script — this proves the CURRENT,
# already-fixed function still catches the same shape of miss on the next
# directory, not that yesterday's bug is still open).
FIXTURE_REGROWN="$(make_fixture "regrown" "core tooling .claude adoption docs scripts reports-host" "java")"
assert_flags_unclassified "a second forgotten top-level directory" "$FIXTURE_REGROWN" "reports-host"

# --- The real repository's TRACKED tree, at HEAD ----------------------------
# Never the raw working directory (would false-fail on temp_md/ or an
# untracked scratch file at the repository root); mirrors what the real
# script sees — a fresh shallow clone of a tag.
TRACKED_DIR="$WORK_DIR/tracked-head"
mkdir -p "$TRACKED_DIR"
while IFS= read -r d; do
  [ -n "$d" ] || continue
  mkdir -p "$TRACKED_DIR/$d"
done < <(git -C "$REPO_ROOT" ls-tree -d --name-only -r HEAD)

assert_clean "this repository's own tracked tree at HEAD" "$TRACKED_DIR"

# --- Adoption-notes composition: extract_adoption_versions()/build_adoption_section() ---
# (Task #641, parent #639) Fixture ADOPTION_BLOCK matching apply.sh's own
# collect_adoption_notes() output shape exactly (its own construction:
# `echo "**Adoption notes -- $version** (\`adoption/$version.md\`)"`) — two
# in-range versions, one of them phrased with a genuine GitLab
# closing-keyword reference ("closes Issue #615"), the live shape that
# caused this Task (v2.5.2's own adoption note, consumer bump-MR !126).
FIXTURE_SOURCE_URL="https://example.invalid/lab/agent-core-instructions.git"
FIXTURE_ADOPTION_BLOCK="
---

**Adoption notes -- v2.6.0** (\`adoption/v2.6.0.md\`)

Some unrelated adoption text for v2.6.0.

---

**Adoption notes -- v2.7.0** (\`adoption/v2.7.0.md\`)

This release closes Issue #615: a fixture note phrased exactly like the live
incident this Task exists to fix.
"

# extract_adoption_versions(): both versions found, oldest first.
ADOPTION_VERSIONS="$(extract_adoption_versions "$FIXTURE_ADOPTION_BLOCK")"
EXPECTED_ADOPTION_VERSIONS="v2.6.0
v2.7.0"
if [ "$ADOPTION_VERSIONS" != "$EXPECTED_ADOPTION_VERSIONS" ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [extract_adoption_versions on fixture]: expected:
$EXPECTED_ADOPTION_VERSIONS
got:
$ADOPTION_VERSIONS"
fi

# Mutation check, inlined into the automated suite rather than only a
# by-hand step: the RAW block — the pre-#641 composition, splicing apply.sh's
# own ADOPTION_BLOCK verbatim under "## Adoption notes for this sync" — MUST
# trip the closing-keyword check. This proves the fixture is realistic (it
# would have failed under the composition this Task replaces), not merely
# that the new code path happens to look clean against a fixture that was
# never actually dangerous.
RAW_SPLICE_DESC="$(printf '%s\n\n## Adoption notes for this sync\n%s\n' \
  "Automated sync from agent-core, opened by the sync-instructions CI job." \
  "$FIXTURE_ADOPTION_BLOCK")"
assert_closing_keyword_hit "pre-#641 verbatim splice (mutation-check fixture)" "$RAW_SPLICE_DESC"

# build_adoption_section(): the actual composition — no note text, one link
# per in-range version at its own tag, and the resulting full description
# passes the same closing-keyword check the mutation-check fixture above
# just proved would otherwise fail.
ADOPTION_SECTION="$(build_adoption_section "$FIXTURE_ADOPTION_BLOCK" "$FIXTURE_SOURCE_URL")"

assert_not_contains "composed section carries no closing-keyword note text" "closes Issue #615" "$ADOPTION_SECTION"
assert_not_contains "composed section carries no unrelated note text either" "Some unrelated adoption text" "$ADOPTION_SECTION"
assert_contains "composed section links v2.6.0 at its own tag" \
  "https://example.invalid/lab/agent-core-instructions/-/blob/v2.6.0/adoption/v2.6.0.md" "$ADOPTION_SECTION"
assert_contains "composed section links v2.7.0 at its own tag" \
  "https://example.invalid/lab/agent-core-instructions/-/blob/v2.7.0/adoption/v2.7.0.md" "$ADOPTION_SECTION"

COMPOSED_DESC="$(printf '%s\n\n## Adoption notes for this sync\n%s\n' \
  "Automated sync from agent-core, opened by the sync-instructions CI job." \
  "$ADOPTION_SECTION")"
assert_closing_keyword_clean "composed description (build_adoption_section output)" "$COMPOSED_DESC"

# Degenerate cases: apply.sh's own short informational text (never a note's
# own body) is spliced through UNCHANGED — no version header, so no link
# section, just the placeholder line itself, still visible.
OMITTED_BLOCK="
Adoption notes for (v2.5.0, v2.7.0] OMITTED: adoption/v2.7.0.md contains a
line identical to the adoption-notes delimiter. The sync commit itself is
unaffected; see the sync log for detail.
"
OMITTED_SECTION="$(build_adoption_section "$OMITTED_BLOCK" "$FIXTURE_SOURCE_URL")"
assert_contains "OMITTED placeholder stays visible, unmodified" "OMITTED: adoption/v2.7.0.md" "$OMITTED_SECTION"
if [ -n "$(extract_adoption_versions "$OMITTED_BLOCK")" ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [OMITTED block has no version header]: extract_adoption_versions() found one anyway"
fi

NO_NOTES_BLOCK="
No adoption notes in (v2.5.0, v2.7.0].
"
NO_NOTES_SECTION="$(build_adoption_section "$NO_NOTES_BLOCK" "$FIXTURE_SOURCE_URL")"
assert_contains "no-notes placeholder stays visible, unmodified" "No adoption notes in (v2.5.0, v2.7.0]." "$NO_NOTES_SECTION"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all sync-instructions-layers table-driven cases passed (discover_layers() vs. exclusion case + literal genuine-layer set, extract_adoption_versions()/build_adoption_section() vs. the closing-keyword gate)"
