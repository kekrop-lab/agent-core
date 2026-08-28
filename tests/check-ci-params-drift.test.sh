#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-ci-params-drift.cjs — see #340 and
# its own origin, #331. #331 shipped a same-named predecessor that read
# .claude/project_params.md §4's own PROSE and classified every `apk add`/
# `alpine:3.20` mention in it as a "live claim" or a "corrective disclaimer"
# by syntactic heuristics (balanced parens, a negation phrase, a fixed
# lookback window in its first version). Two rework rounds on MR !372 each
# closed one real bypass in that classifier and produced a new one — see
# that script's own former header (still readable via
# `git show 6c0f744^:scripts/check-ci-params-drift.cjs`, and narrated in
# #331's own `kekrop-task-park/1` question/answer comments) for the four
# classes: (1) a fixed-length lookback window with no relation to what it
# was near, (2) an unclosed parenthesis that swallowed the rest of an
# entry, (3) a negated trigger phrase that still satisfied the trigger, and
# (4) a second live claim smuggled inside an otherwise-legitimate
# disclaimer's own parenthetical. The user's ruling on #331: a document
# checked mechanically must not be prose in an arbitrary style — it must be
# checkable facts. #340 rewrote the checker from scratch against a declared
# JSON manifest instead; this file is its oracle.
#
# WHAT "STRUCTURALLY IMPOSSIBLE" MEANS HERE, AND HOW THIS FILE PROVES IT.
# The new checker (scripts/check-ci-params-drift.cjs) has NO prose-reading
# path at all — it parses exactly one fenced ```ci-job-facts block and
# nothing else in project_params.md, ever. There is therefore no window to
# size, no parenthesis to balance, no trigger phrase to negate, and no
# disclaimer construct to smuggle a second claim inside — none of those
# concepts exist anywhere in the new model, not "a version that handles
# them", so there is nothing left to bypass. The four
# bypass_class_*_immunity cases below do not re-run the deleted classifier
# (keeping a second copy of it, even for testing, would contradict #340's
# own scope item 3 — "deleting the prose-scanning path rather than keeping
# both"). Instead they show the stronger, actually-relevant fact directly:
# planting each of the four historical phrasings as prose OUTSIDE the
# fenced block — beside a field that is actually WRONG, and separately
# beside a field that is actually RIGHT — changes the verdict NOT AT ALL
# either way. A checker that never reads that text cannot be steered by it,
# in either direction; that is what "structurally impossible" means as
# opposed to "not currently unhandled".
#
# Every case below drives the REAL script end-to-end via
# --gitlab-ci/--project-params/--repo-root, against synthetic fixtures
# built fresh per case under a scratch WORK_DIR — never this repository's
# own real .gitlab-ci.yml/.claude/project_params.md (the check-ci-params-
# drift CI job is the one that runs the real script against the real
# tree).
#
# Usage: sh tests/check-ci-params-drift.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/check-ci-params-drift.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: guard script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-ci-params-drift-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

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

# assert_contains <label> <haystack> <needle-grep-pattern (plain -F match)>
assert_contains() {
  AC_LABEL="$1"
  AC_HAYSTACK="$2"
  AC_NEEDLE="$3"
  if printf '%s\n' "$AC_HAYSTACK" | grep -qF "$AC_NEEDLE"; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$AC_LABEL]: expected output to contain [$AC_NEEDLE]
  got: [$AC_HAYSTACK]"
}

# assert_not_contains <label> <haystack> <needle-grep-pattern (plain -F match)>
assert_not_contains() {
  ANC_LABEL="$1"
  ANC_HAYSTACK="$2"
  ANC_NEEDLE="$3"
  if printf '%s\n' "$ANC_HAYSTACK" | grep -qF "$ANC_NEEDLE"; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$ANC_LABEL]: expected output to NOT contain [$ANC_NEEDLE]
  got: [$ANC_HAYSTACK]"
    return 0
  fi
  return 0
}

# run_checker <case-dir>
# Runs the real script against <case-dir>/.gitlab-ci.yml and
# <case-dir>/project_params.md, with --repo-root <case-dir>. Sets
# RUN_RC and RUN_OUT (combined stdout+stderr).
run_checker() {
  RC_DIR="$1"
  RUN_RC=0
  RUN_OUT="$(node "$SCRIPT" \
    --gitlab-ci "$RC_DIR/.gitlab-ci.yml" \
    --project-params "$RC_DIR/project_params.md" \
    --repo-root "$RC_DIR" 2>&1)" || RUN_RC=$?
}

# ---------------------------------------------------------------------------
# Case 1: clean_pass — one "mr" job whose declared entry matches exactly.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/clean_pass"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
## 4. Quality gate commands

Some ordinary prose that is never read by the checker.

```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": "OK: sample.test.sh cases passed"
  }
]
```

More prose after the block, also never read.
EOF
run_checker "$CASE_DIR"
assert_eq "clean_pass: exit code" "0" "$RUN_RC"
assert_contains "clean_pass: OK line" "$RUN_OUT" "OK: 1 ci-job-facts entries match"

# ---------------------------------------------------------------------------
# Case 2: job_no_entry — a real job with no manifest entry at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/job_no_entry"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh

orphan-job:
  stage: verify
  image: agent-core-ci:1
  script:
    - echo hi
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": "OK: sample.test.sh cases passed"
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "job_no_entry: exit code" "1" "$RUN_RC"
assert_contains "job_no_entry: finding" "$RUN_OUT" "job_no_entry	orphan-job"

# ---------------------------------------------------------------------------
# Case 3: entry_no_job — a manifest entry naming a job that does not exist.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/entry_no_job"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": "OK: sample.test.sh cases passed"
  },
  {
    "job": "ghost-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/ghost.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "entry_no_job: exit code" "1" "$RUN_RC"
assert_contains "entry_no_job: finding" "$RUN_OUT" "entry_no_job	ghost-job"

# ---------------------------------------------------------------------------
# Case 4: stage_mismatch and image_mismatch together.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/stage_image_mismatch"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify
  - publish

sample-job:
  stage: publish
  image: alpine:3.20
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "stage_image_mismatch: exit code" "1" "$RUN_RC"
assert_contains "stage_image_mismatch: stage finding" "$RUN_OUT" "stage_mismatch	sample-job"
assert_contains "stage_image_mismatch: image finding" "$RUN_OUT" "image_mismatch	sample-job"

# ---------------------------------------------------------------------------
# Case 5: installs_mismatch — both directions (false claim, missing claim).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/installs_false_claim"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": ["nodejs"],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "installs_false_claim: exit code" "1" "$RUN_RC"
assert_contains "installs_false_claim: finding" "$RUN_OUT" "installs_mismatch	sample-job"

CASE_DIR="$WORK_DIR/installs_missing_claim"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - apk add --no-cache nodejs >/dev/null
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [],
    "rules": "mr",
    "command": ["apk add --no-cache nodejs >/dev/null", "sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "installs_missing_claim: exit code" "1" "$RUN_RC"
assert_contains "installs_missing_claim: finding" "$RUN_OUT" "installs_mismatch	sample-job"

# ---------------------------------------------------------------------------
# Case 6: rules_mismatch, and rules canonical variety (tag,
# tag-or-release-branch, manual, default) each correctly classified.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/rules_mismatch"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
      when: always
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "rules_mismatch: exit code" "1" "$RUN_RC"
assert_contains "rules_mismatch: finding" "$RUN_OUT" "rules_mismatch	sample-job"

CASE_DIR="$WORK_DIR/rules_variety"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify
  - publish

tag-job:
  stage: publish
  image: alpine:3.20
  rules:
    - if: '$CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/ && $CI_PROJECT_ID == "3"'
  script:
    - echo tag

tag-or-branch-job:
  stage: publish
  image: alpine:3.20
  rules:
    - if: '$CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/ && $CI_PROJECT_ID == "3"'
    - if: '$CI_COMMIT_BRANCH =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/ && $CI_PROJECT_ID == "3"'
  script:
    - echo tag-or-branch

manual-job:
  stage: verify
  image: alpine:3.20
  when: manual
  script:
    - echo manual

default-job:
  stage: verify
  image: alpine:3.20
  script:
    - echo default
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  { "job": "tag-job", "stage": "publish", "image": "alpine:3.20", "installs": [], "rules": "tag", "command": ["echo tag"], "successSignature": null },
  { "job": "tag-or-branch-job", "stage": "publish", "image": "alpine:3.20", "installs": [], "rules": "tag-or-release-branch", "command": ["echo tag-or-branch"], "successSignature": null },
  { "job": "manual-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "manual", "command": ["echo manual"], "successSignature": null },
  { "job": "default-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "default", "command": ["echo default"], "successSignature": null }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "rules_variety: exit code" "0" "$RUN_RC"
assert_contains "rules_variety: OK line" "$RUN_OUT" "OK: 4 ci-job-facts entries match"

# ---------------------------------------------------------------------------
# Case 7: command_mismatch.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/command_mismatch"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh --flag-a
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh --flag-b"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "command_mismatch: exit code" "1" "$RUN_RC"
assert_contains "command_mismatch: finding" "$RUN_OUT" "command_mismatch	sample-job"

# ---------------------------------------------------------------------------
# Case 8: literal block scalar ("- |") script — exact match passes, a
# changed literal body is reported (the mcp-gitlab-test loop-body shape).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/literal_block_pass"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

loop-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - |
      set -eu
      for t in tests/x-*.test.sh; do
        sh "$t"
      done
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "loop-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["set -eu\nfor t in tests/x-*.test.sh; do\n  sh \"$t\"\ndone"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "literal_block_pass: exit code" "0" "$RUN_RC"

CASE_DIR="$WORK_DIR/literal_block_mismatch"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

loop-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - |
      set -eu
      for t in tests/x-*.test.sh; do
        sh "$t"
      done
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "loop-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["set -eu\nfor t in tests/y-*.test.sh; do\n  sh \"$t\"\ndone"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "literal_block_mismatch: exit code" "1" "$RUN_RC"
assert_contains "literal_block_mismatch: finding" "$RUN_OUT" "command_mismatch	loop-job"

# ---------------------------------------------------------------------------
# Case 9: successSignature — matches passes; missing/wrong is reported; an
# unsupported command shape (a node script, not sh/bash <path>) is refused
# as malformed rather than silently skipped.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/signature_pass"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": "OK: sample.test.sh cases passed"
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "signature_pass: exit code" "0" "$RUN_RC"

CASE_DIR="$WORK_DIR/signature_missing"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": "OK: this text is not in the file"
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "signature_missing: exit code" "1" "$RUN_RC"
assert_contains "signature_missing: finding" "$RUN_OUT" "signature_missing	sample-job"

CASE_DIR="$WORK_DIR/signature_unsupported_command"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

node-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - node scripts/foo.cjs
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  {
    "job": "node-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["node scripts/foo.cjs"],
    "successSignature": "OK: whatever"
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "signature_unsupported_command: exit code" "1" "$RUN_RC"
assert_contains "signature_unsupported_command: finding" "$RUN_OUT" "signature_unsupported_command	node-job"

# ---------------------------------------------------------------------------
# Case 10: duplicate_entry and malformed_entry.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/duplicate_entry"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  { "job": "sample-job", "stage": "verify", "image": "agent-core-ci:1", "installs": [], "rules": "mr", "command": ["sh tests/sample.test.sh"], "successSignature": null },
  { "job": "sample-job", "stage": "verify", "image": "agent-core-ci:1", "installs": [], "rules": "mr", "command": ["sh tests/sample.test.sh"], "successSignature": null }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "duplicate_entry: exit code" "1" "$RUN_RC"
assert_contains "duplicate_entry: finding" "$RUN_OUT" "duplicate_entry	sample-job"

CASE_DIR="$WORK_DIR/malformed_entry"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[
  { "job": "sample-job", "stage": "verify", "image": "agent-core-ci:1", "rules": "mr", "command": ["sh tests/sample.test.sh"], "successSignature": null }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "malformed_entry: exit code" "1" "$RUN_RC"
assert_contains "malformed_entry: finding" "$RUN_OUT" "malformed_entry	sample-job"

# ---------------------------------------------------------------------------
# Case 11: fatal parse problems — block missing, block duplicated, invalid
# JSON. Each exits 2, never 0 or 1 (comparison is impossible, not merely
# "no findings").
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/block_missing"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  script:
    - echo hi
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
Just prose. No fenced block of any kind here.
EOF
run_checker "$CASE_DIR"
assert_eq "block_missing: exit code" "2" "$RUN_RC"
assert_contains "block_missing: message" "$RUN_OUT" "no \`\`\`ci-job-facts block found"

CASE_DIR="$WORK_DIR/block_duplicated"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  script:
    - echo hi
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
[]
```

```ci-job-facts
[]
```
EOF
run_checker "$CASE_DIR"
assert_eq "block_duplicated: exit code" "2" "$RUN_RC"
assert_contains "block_duplicated: message" "$RUN_OUT" "blocks found"

CASE_DIR="$WORK_DIR/invalid_json"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  script:
    - echo hi
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
```ci-job-facts
{ this is not valid JSON
```
EOF
run_checker "$CASE_DIR"
assert_eq "invalid_json: exit code" "2" "$RUN_RC"
assert_contains "invalid_json: message" "$RUN_OUT" "not valid JSON"

# ---------------------------------------------------------------------------
# Cases 12-15: the four historical bypass classes, reproduced as prose
# OUTSIDE the fenced block, beside both a WRONG field (must still be
# reported) and a RIGHT field (must still pass clean) — see this file's own
# header for why this is the correct proof of "structurally impossible".
# ---------------------------------------------------------------------------

# Class 1: a fixed-length lookback window — reproduced by simply putting a
# lot of unrelated filler text between a "corrective"-sounding phrase and
# the actual field. Proximity has no meaning in the new model at all.
CASE_DIR="$WORK_DIR/bypass_class1_hides_nothing"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - apk add --no-cache nodejs >/dev/null
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
(corrected per #328 rework round 1: this bullet previously and incorrectly claimed `apk add --no-cache nodejs` on a bare `alpine:3.20` base — the job's own body never ran that, and every sibling bullet/comment that cites "the same way `mine-severity-test` already does" was quoting this same wrong claim, needed since a prior rework round, filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler filler)

```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [],
    "rules": "mr",
    "command": ["apk add --no-cache nodejs >/dev/null", "sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "bypass_class1_hides_nothing: exit code" "1" "$RUN_RC"
assert_contains "bypass_class1_hides_nothing: finding" "$RUN_OUT" "installs_mismatch	sample-job"

# Class 2: an unclosed parenthesis meant to swallow the rest of an entry.
CASE_DIR="$WORK_DIR/bypass_class2_hides_nothing"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - apk add --no-cache curl >/dev/null
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
(corrected per #328 rework round 1: this bullet previously and incorrectly claimed apk add --no-cache curl on a bare alpine:3.20 base — the job's own body never ran that, and this job ALSO genuinely runs apk add --no-cache curl right now, unclosed paren never lets this sentence end

```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [],
    "rules": "mr",
    "command": ["apk add --no-cache curl >/dev/null", "sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "bypass_class2_hides_nothing: exit code" "1" "$RUN_RC"
assert_contains "bypass_class2_hides_nothing: finding" "$RUN_OUT" "installs_mismatch	sample-job"

# Class 3: a negated trigger phrase ("it is not accurate to claim there is
# no per-job apk add") that would have satisfied a naive "no per-job apk
# add" trigger check.
CASE_DIR="$WORK_DIR/bypass_class3_no_false_finding"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
It is not accurate to claim there is no per-job apk add anywhere in this
document's own history — several jobs used to run one before being fixed.

```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "bypass_class3_no_false_finding: exit code" "0" "$RUN_RC"

# Class 4: a second live claim smuggled inside an otherwise-legitimate
# disclaimer's own parenthetical.
CASE_DIR="$WORK_DIR/bypass_class4_hides_nothing"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - apk add --no-cache wget >/dev/null
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
(corrected per #328: this bullet previously claimed `apk add --no-cache curl` on a bare alpine:3.20 base — the job's own body never ran that; also note `apk add --no-cache wget` is used instead now, a genuinely live fact hiding in this same parenthetical)

```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [],
    "rules": "mr",
    "command": ["apk add --no-cache wget >/dev/null", "sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "bypass_class4_hides_nothing: exit code" "1" "$RUN_RC"
assert_contains "bypass_class4_hides_nothing: finding" "$RUN_OUT" "installs_mismatch	sample-job"

# Symmetric check for classes 1/2/4's own CORRECT-field counterpart: the
# exact same prose, beside a field that is actually right, must pass clean
# — proving the prose neither hides a real problem (above) nor manufactures
# a fake one (here).
CASE_DIR="$WORK_DIR/bypass_prose_beside_correct_field"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/project_params.md" <<'EOF'
(corrected per #328 rework round 1: this bullet previously and incorrectly claimed apk add --no-cache nodejs on a bare alpine:3.20 base — the job's own body never ran that (unclosed paren on purpose, also apk add --no-cache wget is not real either

It is not accurate to claim there is no per-job apk add in this project's own history.

```ci-job-facts
[
  {
    "job": "sample-job",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": ["sh tests/sample.test.sh"],
    "successSignature": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "bypass_prose_beside_correct_field: exit code" "0" "$RUN_RC"

# ---------------------------------------------------------------------------
if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAILURES:$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all check-ci-params-drift.cjs table-driven cases passed (clean-pass + job_no_entry + entry_no_job + stage/image mismatch + installs mismatch both directions + rules mismatch + rules canonical variety + command mismatch + literal-block script + successSignature pass/missing/unsupported-command + duplicate/malformed entry + fatal block-missing/block-duplicated/invalid-json + four historical bypass classes structurally immune both directions)"
