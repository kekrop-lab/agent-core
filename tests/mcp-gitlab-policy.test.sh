#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/mcp-gitlab/policy.cjs — see #249 (every
# methodology rule the future MCP-gitlab server refuses on, expressed as
# validated data rather than compiled into a request handler). Same shape
# and spirit as tests/mine-severity.test.sh and
# tests/check-status-transitions.test.sh: deliberately at the repository
# ROOT, outside every vendored layer (core/, tooling/, stack/*) — consumers
# vendor the policy module, never this repository's test of it; nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Runs against the WORKING TREE copy of tooling/mcp-gitlab/policy.cjs,
# not a vendored one. Self-contained: no token, no network, no GitLab API
# call — every case below is a literal argument or a small hand-built JSON
# fixture, never a live fetch.
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#249's own
# Task text; that wiring is #250's).
#
# Usage: sh tests/mcp-gitlab-policy.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-POL-1 (verdicts name the rule; closed enums)
#   MCP-POL-9 (kind change is portable)
#   MCP-POL-2 (the Task status graph)
#   MCP-POL-3 (the Issue status graph)
#   MCP-POL-4 (the label-set rules)
#   MCP-POL-5 (tag and branch name patterns)
#   MCP-POL-6 (the shared branch-name validator)
#   MCP-POL-7 (the depends-on block)
#   MCP-POL-8 (description render and parse)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/mcp-gitlab/policy.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: policy script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-policy-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_contains <label> <needle> <haystack>
assert_contains() {
  A_LABEL="$1"
  A_NEEDLE="$2"
  A_HAYSTACK="$3"

  if printf '%s\n' "$A_HAYSTACK" | grep -qF "$A_NEEDLE"; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected output to contain [$A_NEEDLE], got:
$(printf '%s\n' "$A_HAYSTACK" | sed 's/^/    | /')"
}

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# run_cli <args...> -- runs the CLI, captures stdout into CLI_OUT.
run_cli() {
  CLI_OUT="$(node "$SCRIPT" "$@")"
}

# =====================================================================
# work-item type enum — one accepted, one refused
# =====================================================================
run_cli work-item-type Task
assert_contains "work-item-type: accepted Task" '"ok":true' "$CLI_OUT"
run_cli work-item-type Epic
assert_contains "work-item-type: refused Epic" '"ok":false' "$CLI_OUT"
assert_contains "work-item-type: refused Epic names allowed" '"allowed":["Issue","Task"]' "$CLI_OUT"

# =====================================================================
# kind:: enum — one accepted, one refused
# =====================================================================
run_cli kind bug
assert_contains "kind: accepted bug" '"ok":true' "$CLI_OUT"
run_cli kind constraint
assert_contains "kind: refused constraint" '"ok":false' "$CLI_OUT"

# =====================================================================
# model family enum — accepted, refused, and a NEW exact id under a KNOWN
# family (the enum must not need to change for a new model release).
# =====================================================================
run_cli model sonnet sonnet-5-20260101
assert_contains "model: accepted known family+id" '"ok":true' "$CLI_OUT"
run_cli model nova some-id
assert_contains "model: refused unknown family" '"ok":false' "$CLI_OUT"
run_cli model sonnet sonnet-6-hypothetical-future-id
assert_contains "model: new exact id under known family accepted" '"ok":true' "$CLI_OUT"

# =====================================================================
# Task status graph — entry state (accepted + refused) and one illegal
# transition, plus the park/resume special-casing and the removal-based
# close.
# =====================================================================
run_cli status-transition task none status::backlog
assert_contains "task graph: entry state accepted (backlog)" '"ok":true' "$CLI_OUT"
run_cli status-transition task none status::impl
assert_contains "task graph: entry state refused (impl is not an entry state)" '"ok":false' "$CLI_OUT"

run_cli status-transition task status::backlog status::planning
assert_contains "task graph: legal edge backlog->planning" '"ok":true' "$CLI_OUT"
run_cli status-transition task status::backlog status::review
assert_contains "task graph: illegal edge backlog->review refused" '"ok":false' "$CLI_OUT"
assert_contains "task graph: illegal edge names allowed" '"allowed":["status::planning","status::ready"]' "$CLI_OUT"

run_cli status-transition task status::impl status::awaiting-answer
assert_contains "task graph: park from any in-flight stage accepted" '"ok":true' "$CLI_OUT"
run_cli status-transition task status::awaiting-answer status::impl status::impl
assert_contains "task graph: resume to the correct parked-from stage accepted" '"ok":true' "$CLI_OUT"
run_cli status-transition task status::awaiting-answer status::review status::impl
assert_contains "task graph: resume to the WRONG stage refused" '"ok":false' "$CLI_OUT"
run_cli status-transition task status::awaiting-answer status::impl
assert_contains "task graph: resume with no parkedFrom supplied refused" '"ok":false' "$CLI_OUT"

run_cli status-transition task status::review none
assert_contains "task graph: removal-based close accepted from any stage" '"ok":true' "$CLI_OUT"

# A bogus/typo'd `from` must be refused, not silently accepted, EVEN ON the
# Close and Park special-case branches — neither of those branches keys off
# `from` at all, so a naive implementation lets an unrecognized `from` fall
# straight through them as "ok" (mcp-gitlab review, MR !273, Major finding:
# reproduced via bogus `from` on Close and on Park; "check it holds
# everywhere, not just in the sampled paths").
run_cli status-transition task status::bogus-typo none
assert_contains "task graph: bogus from refused on Close (to=null)" '"ok":false' "$CLI_OUT"
assert_contains "task graph: bogus from on Close names the rule" '"rule":"status-transition"' "$CLI_OUT"
run_cli status-transition task status::bogus-typo status::awaiting-answer
assert_contains "task graph: bogus from refused on Park (to=parkLabel)" '"ok":false' "$CLI_OUT"
assert_contains "task graph: bogus from on Park names the rule" '"rule":"status-transition"' "$CLI_OUT"

# =====================================================================
# Issue status graph — entry state (accepted + refused) and one illegal
# transition; no park state, no removal-based close.
# =====================================================================
run_cli status-transition issue none issue::backlog
assert_contains "issue graph: entry state accepted (backlog)" '"ok":true' "$CLI_OUT"
run_cli status-transition issue none issue::planned
assert_contains "issue graph: entry state refused (planned is not an entry state)" '"ok":false' "$CLI_OUT"

run_cli status-transition issue issue::backlog issue::planned
assert_contains "issue graph: legal edge backlog->planned" '"ok":true' "$CLI_OUT"
run_cli status-transition issue issue::planned issue::backlog
assert_contains "issue graph: illegal edge planned->backlog refused" '"ok":false' "$CLI_OUT"

run_cli status-transition issue issue::resolved none
assert_contains "issue graph: removal-based close refused (no such terminal step)" '"ok":false' "$CLI_OUT"

# =====================================================================
# Label rules — exactly one status/repo/kind (accepted + refused)
# =====================================================================
run_cli labels task 'status::impl,repo::agent-core,kind::chore'
assert_contains "labels: accepted well-formed set" '"ok":true' "$CLI_OUT"
run_cli labels task 'status::impl,status::review,repo::agent-core,kind::chore'
assert_contains "labels: refused two status labels at once" '"ok":false' "$CLI_OUT"
assert_contains "labels: refused set names the violated rule" 'exactly-one-status' "$CLI_OUT"

# =====================================================================
# Naming rules — tag, task branch, release branch (accepted + refused)
# =====================================================================
run_cli tag-name v1.2.3
assert_contains "naming: accepted tag" '"ok":true' "$CLI_OUT"
run_cli tag-name 1.2.3
assert_contains "naming: refused tag (missing v prefix)" '"ok":false' "$CLI_OUT"

run_cli task-branch task/249-mcp-policy-module
assert_contains "naming: accepted task branch" '"ok":true' "$CLI_OUT"
run_cli task-branch feature/249-mcp-policy-module
assert_contains "naming: refused task branch (wrong prefix)" '"ok":false' "$CLI_OUT"

run_cli release-branch chore/release-v2.0.0
assert_contains "naming: accepted release branch" '"ok":true' "$CLI_OUT"
run_cli release-branch chore/release-2.0.0
assert_contains "naming: refused release branch (missing v)" '"ok":false' "$CLI_OUT"

run_cli revendor-branch chore/agent-core-v2.0.0
assert_contains "naming: accepted re-vendor branch" '"ok":true' "$CLI_OUT"
run_cli revendor-branch chore/agent-core-2.0.0
assert_contains "naming: refused re-vendor branch (missing v)" '"ok":false' "$CLI_OUT"

# =====================================================================
# validateBranchName (#312) — the ONE shared validator branch_create/
# mr_create both call: task-branch/release-branch behave unchanged with no
# naming declared, the shipped re-vendor default (tooling/apply.sh's own
# branch name) is accepted, a project-declared naming["extra-branches"]
# pattern is accepted, and a genuinely malformed name is still refused with
# every tried pattern enumerated.
# =====================================================================
run_cli branch-name task/312-open-branch-naming
assert_contains "branch-name: task branch accepted, nothing declared" '"ok":true' "$CLI_OUT"
assert_contains "branch-name: task branch matched task-branch" '"matched":"task-branch"' "$CLI_OUT"

run_cli branch-name chore/release-v2.0.0
assert_contains "branch-name: release branch accepted, nothing declared" '"ok":true' "$CLI_OUT"
assert_contains "branch-name: release branch matched release-branch" '"matched":"release-branch"' "$CLI_OUT"

run_cli branch-name chore/agent-core-v2.0.0
assert_contains "branch-name: shipped re-vendor default accepted" '"ok":true' "$CLI_OUT"
assert_contains "branch-name: re-vendor branch matched re-vendor-branch" '"matched":"re-vendor-branch"' "$CLI_OUT"

run_cli branch-name totally-not-a-conventional-branch
assert_contains "branch-name: malformed name refused" '"ok":false' "$CLI_OUT"
assert_contains "branch-name: refusal enumerates task-branch tried" 'task-branch (' "$CLI_OUT"
assert_contains "branch-name: refusal enumerates release-branch tried" 'release-branch (' "$CLI_OUT"
assert_contains "branch-name: refusal enumerates re-vendor-branch tried" 're-vendor-branch (' "$CLI_OUT"

run_cli branch-name feature/custom-thing '{"extra-branches":["^feature\/[a-z-]+$"]}'
assert_contains "branch-name: declared extra pattern accepted" '"ok":true' "$CLI_OUT"
assert_contains "branch-name: declared extra matched extra-branch[0]" '"matched":"extra-branch[0]"' "$CLI_OUT"

run_cli branch-name feature/custom-thing
assert_contains "branch-name: same name refused when nothing declared" '"ok":false' "$CLI_OUT"

# =====================================================================
# depends-on — serializer and parser round-tripping, plus one accepted and
# one refused entry.
# =====================================================================
DEPENDS_ON_FILE="$WORK_DIR/depends-on.json"
printf '%s' '[{"link":248,"kind":"issue"},{"link":"kekrop-lab/kekrop-framework/back/core#282","kind":"external"}]' > "$DEPENDS_ON_FILE"

SERIALIZED="$(node "$SCRIPT" depends-on-serialize "$DEPENDS_ON_FILE")"
assert_contains "depends-on: serialized carries the schema tag" '```kekrop-depends-on/1' "$SERIALIZED"

SERIALIZED_FILE="$WORK_DIR/depends-on-serialized.txt"
printf '%s' "$SERIALIZED" > "$SERIALIZED_FILE"
PARSED="$(node "$SCRIPT" depends-on-parse "$SERIALIZED_FILE")"
assert_contains "depends-on: round trip ok" '"ok":true' "$PARSED"
assert_contains "depends-on: round trip preserves internal entry" '"link":248,"kind":"issue"' "$PARSED"
assert_contains "depends-on: round trip preserves external entry" '"link":"kekrop-lab/kekrop-framework/back/core#282","kind":"external"' "$PARSED"

EMPTY_FILE="$WORK_DIR/depends-on-empty.json"
printf '%s' '[]' > "$EMPTY_FILE"
SERIALIZED_EMPTY="$(node "$SCRIPT" depends-on-serialize "$EMPTY_FILE")"
assert_eq "depends-on: [] serializes explicitly, not omitted" '```kekrop-depends-on/1
[]
```' "$SERIALIZED_EMPTY"

NO_BLOCK_FILE="$WORK_DIR/no-depends-on-block.txt"
printf '%s' 'just some prose, no fenced block at all' > "$NO_BLOCK_FILE"
PARSED_MISSING="$(node "$SCRIPT" depends-on-parse "$NO_BLOCK_FILE")"
assert_contains "depends-on: missing block is refused, never assumed none" '"ok":false' "$PARSED_MISSING"

BAD_ENTRY_FILE="$WORK_DIR/depends-on-bad.json"
printf '%s' '[{"link":-1,"kind":"task"}]' > "$BAD_ENTRY_FILE"
BAD_ENTRY_RESULT="$(node "$SCRIPT" depends-on-serialize "$BAD_ENTRY_FILE")"
assert_contains "depends-on: negative internal link refused" '"ok":false' "$BAD_ENTRY_RESULT"

# =====================================================================
# Description schema — renderer/parser round-tripping, non-ASCII summary
# in a non-English project language, plus the English-mode collapse rule.
# =====================================================================
DESC_INPUT_FILE="$WORK_DIR/description-input.json"
cat > "$DESC_INPUT_FILE" <<'JSON'
{
  "summary": "Фундамент: все правила методологии как данные, а не текст.",
  "summaryLanguage": "ru",
  "english": "Foundation: every methodology rule as data, not prose.",
  "dependsOn": [{"link": 248, "kind": "issue"}]
}
JSON

RENDERED="$(node "$SCRIPT" render-description "$DESC_INPUT_FILE")"
assert_contains "description: rendered carries the RU header" '**RU:** Фундамент' "$RENDERED"
assert_contains "description: rendered carries the separator" $'\n\n---\n\n' "$RENDERED"
assert_contains "description: rendered carries the English body" 'Foundation: every methodology rule as data, not prose.' "$RENDERED"
assert_contains "description: rendered carries the depends-on block" '```kekrop-depends-on/1' "$RENDERED"

RENDERED_FILE="$WORK_DIR/description-rendered.txt"
printf '%s' "$RENDERED" > "$RENDERED_FILE"
PARSED_DESC="$(node "$SCRIPT" parse-description "$RENDERED_FILE")"
assert_contains "description: round trip ok" '"ok":true' "$PARSED_DESC"
assert_contains "description: round trip preserves non-ASCII summary" 'Фундамент: все правила методологии как данные, а не текст.' "$PARSED_DESC"
assert_contains "description: round trip preserves summaryLanguage" '"summaryLanguage":"ru"' "$PARSED_DESC"
assert_contains "description: round trip preserves English body" 'Foundation: every methodology rule as data, not prose.' "$PARSED_DESC"
assert_contains "description: round trip preserves dependsOn" '"dependsOn":[{"link":248,"kind":"issue"}]' "$PARSED_DESC"

# English-mode collapse: summary must equal english, or render refuses.
DESC_EN_OK_FILE="$WORK_DIR/description-en-ok.json"
cat > "$DESC_EN_OK_FILE" <<'JSON'
{"summary": "Same text.", "summaryLanguage": "en", "english": "Same text.", "dependsOn": []}
JSON
RENDERED_EN="$(node "$SCRIPT" render-description "$DESC_EN_OK_FILE")"
assert_eq "description: English mode renders no header block" 'Same text.

```kekrop-depends-on/1
[]
```' "$RENDERED_EN"

DESC_EN_BAD_FILE="$WORK_DIR/description-en-bad.json"
cat > "$DESC_EN_BAD_FILE" <<'JSON'
{"summary": "One text.", "summaryLanguage": "en", "english": "A different text.", "dependsOn": []}
JSON
RENDERED_EN_BAD="$(node "$SCRIPT" render-description "$DESC_EN_BAD_FILE")"
assert_contains "description: English mode with diverging summary/english refused" '"ok":false' "$RENDERED_EN_BAD"

# =====================================================================
# Remaining parts of the documented rules (MCP-POL-1, 4, 6, 7, 8): the verdict names its rule, the
# finite kind set, a non-empty model id, the repo and kind label rules, the order and the extras of
# the tried branch patterns, an empty external link, and the three required description fields.
# =====================================================================
run_cli work-item-type Epic
assert_contains "MCP-POL-1: a refusal names the rule that fired" '"rule":"work-item-type"' "$CLI_OUT"
run_cli kind feature
assert_contains "MCP-POL-1: kind feature accepted" '"ok":true' "$CLI_OUT"
run_cli kind chore
assert_contains "MCP-POL-1: kind chore accepted" '"ok":true' "$CLI_OUT"
run_cli kind change
assert_contains "MCP-POL-9: kind change accepted" '"ok":true' "$CLI_OUT"
run_cli kind constraint
assert_contains "MCP-POL-9: an unknown kind is still refused" '"ok":false' "$CLI_OUT"
assert_contains "MCP-POL-9: the refusal names all four kinds" '"allowed":["chore","feature","bug","change"]' "$CLI_OUT"
run_cli model sonnet ""
assert_contains "MCP-POL-1: an empty model id is refused" '"ok":false' "$CLI_OUT"
assert_contains "MCP-POL-1: the empty-id refusal names its rule" '"rule":"model-id"' "$CLI_OUT"

run_cli labels task 'status::impl,kind::chore'
assert_contains "MCP-POL-4: no repo label refused, rule named" 'exactly-one-repo' "$CLI_OUT"
run_cli labels task 'status::impl,repo::agent-core'
assert_contains "MCP-POL-4: no kind label refused, rule named" 'exactly-one-kind' "$CLI_OUT"

run_cli branch-name nope '{"extra-branches":["^feature\/[a-z-]+$"]}'
TRIED_ORDER="$(printf '%s' "$CLI_OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).tried.map(t=>t.label).join(",")))')"
assert_eq "MCP-POL-6: patterns are tried task, release, re-vendor, then each extra, and a refusal lists them all" \
  "task-branch,release-branch,re-vendor-branch,extra-branch[0]" "$TRIED_ORDER"

EXTERNAL_EMPTY_FILE="$WORK_DIR/depends-on-external-empty.json"
printf '%s' '[{"link":"","kind":"external"}]' > "$EXTERNAL_EMPTY_FILE"
EXTERNAL_EMPTY_RESULT="$(node "$SCRIPT" depends-on-serialize "$EXTERNAL_EMPTY_FILE")"
assert_contains "MCP-POL-7: an empty external link is refused" '"ok":false' "$EXTERNAL_EMPTY_RESULT"

NO_ENGLISH_FILE="$WORK_DIR/description-no-english.json"
printf '%s' '{"summary":"x","summaryLanguage":"en","dependsOn":[]}' > "$NO_ENGLISH_FILE"
assert_contains "MCP-POL-8: english is required" '"ok":false' "$(node "$SCRIPT" render-description "$NO_ENGLISH_FILE")"
NO_LANGUAGE_FILE="$WORK_DIR/description-no-language.json"
printf '%s' '{"summary":"x","english":"x","dependsOn":[]}' > "$NO_LANGUAGE_FILE"
assert_contains "MCP-POL-8: summaryLanguage is required" '"ok":false' "$(node "$SCRIPT" render-description "$NO_LANGUAGE_FILE")"
NO_SUMMARY_FILE="$WORK_DIR/description-no-summary.json"
printf '%s' '{"summaryLanguage":"en","english":"x","dependsOn":[]}' > "$NO_SUMMARY_FILE"
assert_contains "MCP-POL-8: summary is required" '"ok":false' "$(node "$SCRIPT" render-description "$NO_SUMMARY_FILE")"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mcp-gitlab/policy.cjs table-driven cases passed"
