#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-ci-params-drift.cjs — see #340 and
# its origin #331. The checker reads the CI job registry
# (scripts/registry/ci-job-facts.json, a JSON array) and nothing else: it has
# no prose-reading path, so there is no window to size, no parenthesis to
# balance and no trigger phrase to negate (CI-REG-9; the decision behind it
# is CI-REG-11). The registry rules this file checks are the facts CI-REG-1
# through CI-REG-10 in docs/ci/registry.md; each case below names the ID it
# checks.
#
# Every case drives the REAL script end-to-end via
# --gitlab-ci/--registry/--repo-root, against synthetic fixtures built
# fresh per case under a scratch WORK_DIR — never this repository's own real
# .gitlab-ci.yml/registry (the check-ci-params-drift CI job runs the real
# script against the real tree).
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
# <case-dir>/ci-job-facts.json, with --repo-root <case-dir>. Sets
# RUN_RC and RUN_OUT (combined stdout+stderr).
run_checker() {
  RC_DIR="$1"
  RUN_RC=0
  RUN_OUT="$(node "$SCRIPT" \
    --gitlab-ci "$RC_DIR/.gitlab-ci.yml" \
    --registry "$RC_DIR/ci-job-facts.json" \
    --repo-root "$RC_DIR" 2>&1)" || RUN_RC=$?
}

# ---------------------------------------------------------------------------
# Case 1: clean_pass — one "mr" job whose declared entry matches exactly
# (CI-REG-10: exit 0 and a single OK line).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "clean_pass: exit code" "0" "$RUN_RC"
assert_contains "clean_pass: OK line" "$RUN_OUT" "OK: 1 ci-job-facts entries match"

# ---------------------------------------------------------------------------
# Case 2: job_no_entry — a real job with no registry entry at all (CI-REG-1).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "job_no_entry: exit code" "1" "$RUN_RC"
assert_contains "job_no_entry: finding" "$RUN_OUT" "job_no_entry	orphan-job"

# ---------------------------------------------------------------------------
# Case 3: entry_no_job — a registry entry naming a job that does not exist
# (CI-REG-1).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "entry_no_job: exit code" "1" "$RUN_RC"
assert_contains "entry_no_job: finding" "$RUN_OUT" "entry_no_job	ghost-job"

# ---------------------------------------------------------------------------
# Case 4: stage_mismatch and image_mismatch together (CI-REG-2).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "stage_image_mismatch: exit code" "1" "$RUN_RC"
assert_contains "stage_image_mismatch: stage finding" "$RUN_OUT" "stage_mismatch	sample-job"
assert_contains "stage_image_mismatch: image finding" "$RUN_OUT" "image_mismatch	sample-job"

# ---------------------------------------------------------------------------
# Case 5: installs_mismatch — both directions (false claim, missing claim)
# (CI-REG-3).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "installs_missing_claim: exit code" "1" "$RUN_RC"
assert_contains "installs_missing_claim: finding" "$RUN_OUT" "installs_mismatch	sample-job"

# ---------------------------------------------------------------------------
# Case 6 (CI-REG-4): rules_mismatch, and rules canonical variety (tag,
# tag-or-release-branch, tag-or-release-mr, mr-tag-or-release-branch, manual, default) each correctly
# classified; the variable-gated classes are Cases 13 and 14 (CI-REG-14).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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

tag-or-release-mr-job:
  stage: .pre
  image: alpine:3.20
  rules:
    - if: '$CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/ && $CI_PROJECT_ID == "3"'
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_SOURCE_BRANCH_NAME =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/ && $CI_PROJECT_ID == "3"'
  script:
    - echo tag-or-release-mr

mr-tag-or-branch-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/ && $CI_PROJECT_ID == "3"'
    - if: '$CI_COMMIT_BRANCH =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/ && $CI_PROJECT_ID == "3"'
  script:
    - echo mr-tag-or-branch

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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
[
  { "job": "tag-job", "stage": "publish", "image": "alpine:3.20", "installs": [], "rules": "tag", "command": ["echo tag"], "successSignature": null },
  { "job": "tag-or-branch-job", "stage": "publish", "image": "alpine:3.20", "installs": [], "rules": "tag-or-release-branch", "command": ["echo tag-or-branch"], "successSignature": null },
  { "job": "tag-or-release-mr-job", "stage": ".pre", "image": "alpine:3.20", "installs": [], "rules": "tag-or-release-mr", "command": ["echo tag-or-release-mr"], "successSignature": null },
  { "job": "mr-tag-or-branch-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "mr-tag-or-release-branch", "command": ["echo mr-tag-or-branch"], "successSignature": null },
  { "job": "manual-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "manual", "command": ["echo manual"], "successSignature": null },
  { "job": "default-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "default", "command": ["echo default"], "successSignature": null }
]
EOF
run_checker "$CASE_DIR"
assert_eq "rules_variety: exit code" "0" "$RUN_RC"
assert_contains "rules_variety: OK line" "$RUN_OUT" "OK: 6 ci-job-facts entries match"

# ---------------------------------------------------------------------------
# Case 7: command_mismatch (CI-REG-6).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "command_mismatch: exit code" "1" "$RUN_RC"
assert_contains "command_mismatch: finding" "$RUN_OUT" "command_mismatch	sample-job"

# ---------------------------------------------------------------------------
# Case 8 (CI-REG-6): literal block scalar ("- |") script — exact match passes, a
# changed literal body is reported (the shape of the former loop-bodied mcp-gitlab-test job).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "literal_block_mismatch: exit code" "1" "$RUN_RC"
assert_contains "literal_block_mismatch: finding" "$RUN_OUT" "command_mismatch	loop-job"

# ---------------------------------------------------------------------------
# Case 9 (CI-REG-7, CI-REG-8): successSignature — matches passes; missing/wrong is reported; an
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "signature_unsupported_command: exit code" "1" "$RUN_RC"
assert_contains "signature_unsupported_command: finding" "$RUN_OUT" "signature_unsupported_command	node-job"

# ---------------------------------------------------------------------------
# Case 10: duplicate_entry (CI-REG-1) and malformed_entry (CI-REG-10).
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
[
  { "job": "sample-job", "stage": "verify", "image": "agent-core-ci:1", "installs": [], "rules": "mr", "command": ["sh tests/sample.test.sh"], "successSignature": null },
  { "job": "sample-job", "stage": "verify", "image": "agent-core-ci:1", "installs": [], "rules": "mr", "command": ["sh tests/sample.test.sh"], "successSignature": null }
]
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
[
  { "job": "sample-job", "stage": "verify", "image": "agent-core-ci:1", "rules": "mr", "command": ["sh tests/sample.test.sh"], "successSignature": null }
]
EOF
run_checker "$CASE_DIR"
assert_eq "malformed_entry: exit code (CI-REG-10: a finding, exit 1, never the exit-2 refusal)" "1" "$RUN_RC"
assert_contains "malformed_entry: finding" "$RUN_OUT" "malformed_entry	sample-job"

# ---------------------------------------------------------------------------
# Case 11: fatal registry problems — file missing, invalid JSON, JSON that
# is not an array, and a markdown document carrying the old fenced block
# (no fallback reader exists, so prose can never be a registry). Each exits
# 2, never 0 or 1 (comparison is impossible, not merely "no findings").
# CI-REG-9, CI-REG-10.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/registry_missing"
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
# Deliberately no ci-job-facts.json in this case directory.
run_checker "$CASE_DIR"
assert_eq "registry_missing: exit code (CI-REG-9)" "2" "$RUN_RC"
assert_contains "registry_missing: message" "$RUN_OUT" "ci-job-facts registry not found"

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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
{ this is not valid JSON
EOF
run_checker "$CASE_DIR"
assert_eq "invalid_json: exit code (CI-REG-9)" "2" "$RUN_RC"
assert_contains "invalid_json: message" "$RUN_OUT" "not valid JSON"

CASE_DIR="$WORK_DIR/not_an_array"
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
{ "job": "sample-job" }
EOF
run_checker "$CASE_DIR"
assert_eq "not_an_array: exit code (CI-REG-9)" "2" "$RUN_RC"
assert_contains "not_an_array: message" "$RUN_OUT" "must be a JSON array"

# The old registry host was a markdown file with a fenced block and prose.
# Passed as the registry it must be refused, never mined for the block: the
# checker reads declared registry fields only, never prose (CI-REG-9).
CASE_DIR="$WORK_DIR/prose_is_not_a_registry"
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
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
Some prose that claims `apk add --no-cache curl` on a bare alpine:3.20 base.

```ci-job-facts
[]
```
EOF
run_checker "$CASE_DIR"
assert_eq "prose_is_not_a_registry: exit code (CI-REG-9)" "2" "$RUN_RC"
assert_contains "prose_is_not_a_registry: message" "$RUN_OUT" "not valid JSON"

# ---------------------------------------------------------------------------
# Case 12: rules_unrecognized — a real rules: block with no canonical class
# is reported by name, never guessed (CI-REG-5).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/rules_unrecognized"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

sample-job:
  stage: verify
  image: agent-core-ci:1
  rules:
    - if: '$CI_COMMIT_BRANCH == "somewhere-else"'
  script:
    - sh tests/sample.test.sh
EOF
cat > "$CASE_DIR/tests/sample.test.sh" <<'EOF'
#!/bin/sh
echo "OK: sample.test.sh cases passed"
EOF
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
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
EOF
run_checker "$CASE_DIR"
assert_eq "rules_unrecognized: exit code (CI-REG-5)" "1" "$RUN_RC"
assert_contains "rules_unrecognized: finding" "$RUN_OUT" "rules_unrecognized	sample-job"

# ---------------------------------------------------------------------------
# Case 13 (CI-REG-14, CI-REG-4): the three variable-gated classes are each
# recognised from the exact shapes of stack/docs/ci/docs-linked.yml.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/rules_linked"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

linked-fetch-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_COMMIT_BRANCH && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'
  script:
    - echo fetch

linked-compare-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_SOURCE_BRANCH_NAME !~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
  script:
    - echo compare

linked-release-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_SOURCE_BRANCH_NAME =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/'
  script:
    - echo release

linked-double-quoted-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: "$DOCS_LINKED_REPOSITORIES == \"true\" && $CI_PIPELINE_SOURCE == \"merge_request_event\""
    - if: "$DOCS_LINKED_REPOSITORIES == \"true\" && $CI_COMMIT_BRANCH && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH"
  script:
    - echo dq

linked-release-reversed-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/'
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_SOURCE_BRANCH_NAME =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
  script:
    - echo reversed
EOF
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
[
  { "job": "linked-fetch-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-mr-or-default-branch", "command": ["echo fetch"], "successSignature": null },
  { "job": "linked-compare-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-mr-not-release-branch", "command": ["echo compare"], "successSignature": null },
  { "job": "linked-release-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-release-checkpoint", "command": ["echo release"], "successSignature": null },
  { "job": "linked-double-quoted-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-mr-or-default-branch", "command": ["echo dq"], "successSignature": null },
  { "job": "linked-release-reversed-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-release-checkpoint", "command": ["echo reversed"], "successSignature": null }
]
EOF
run_checker "$CASE_DIR"
assert_eq "rules_linked: exit code (CI-REG-14)" "0" "$RUN_RC"
assert_contains "rules_linked: OK line, entry order does not matter (CI-REG-14)" "$RUN_OUT" "OK: 5 ci-job-facts entries match"

# A variable-gated job is never "default" (CI-REG-4): declaring it so is a mismatch.
sed 's/"linked-mr-or-default-branch"/"default"/' "$CASE_DIR/ci-job-facts.json" > "$CASE_DIR/ci-job-facts.default.json"
RUN_RC=0
RUN_OUT="$(node "$SCRIPT" \
  --gitlab-ci "$CASE_DIR/.gitlab-ci.yml" \
  --registry "$CASE_DIR/ci-job-facts.default.json" \
  --repo-root "$CASE_DIR" 2>&1)" || RUN_RC=$?
assert_eq "linked_not_default: exit code (CI-REG-4)" "1" "$RUN_RC"
assert_contains "linked_not_default: finding (CI-REG-4)" "$RUN_OUT" "rules_mismatch	linked-fetch-job"
assert_contains "linked_not_default: derived class (CI-REG-4)" "$RUN_OUT" "linked-mr-or-default-branch"

# ---------------------------------------------------------------------------
# Case 14 (CI-REG-14): near-miss shapes stay unrecognized, never a linked class:
# an entry without the variable gate, a `when:` on a gated entry, a gated set
# that is not one of the three shapes, and the gate alone.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/rules_linked_near_miss"
mkdir -p "$CASE_DIR/tests"
cat > "$CASE_DIR/.gitlab-ci.yml" <<'EOF'
stages:
  - verify

ungated-entry-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$CI_COMMIT_BRANCH && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'
  script:
    - echo a

when-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_SOURCE_BRANCH_NAME !~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
      when: always
  script:
    - echo b

partial-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/'
  script:
    - echo c

gate-only-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true"'
  script:
    - echo d

extra-clause-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_SOURCE_BRANCH_NAME !~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/ && $CI_COMMIT_REF_PROTECTED == "true"'
  script:
    - echo e

subset-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_COMMIT_BRANCH && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'
  script:
    - echo f

trailing-never-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$DOCS_LINKED_REPOSITORIES == "true" && $CI_COMMIT_BRANCH && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'
    - when: never
  script:
    - echo j

empty-rules-job:
  stage: verify
  image: alpine:3.20
  rules:
  script:
    - echo k

double-quoted-job:
  stage: verify
  image: alpine:3.20
  rules:
    - if: "$DOCS_LINKED_REPOSITORIES == \"true\" && $CI_PIPELINE_SOURCE == \"merge_request_event\""
  script:
    - echo g

flow-rules-job:
  stage: verify
  image: alpine:3.20
  rules: [{ if: '$DOCS_LINKED_REPOSITORIES == "true"' }]
  script:
    - echo h

other-entry-job:
  stage: verify
  image: alpine:3.20
  rules:
    - changes:
        - docs/**
  script:
    - echo i
EOF
cat > "$CASE_DIR/ci-job-facts.json" <<'EOF'
[
  { "job": "extra-clause-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-mr-not-release-branch", "command": ["echo e"], "successSignature": null },
  { "job": "subset-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-mr-or-default-branch", "command": ["echo f"], "successSignature": null },
  { "job": "trailing-never-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-mr-or-default-branch", "command": ["echo j"], "successSignature": null },
  { "job": "empty-rules-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "default", "command": ["echo k"], "successSignature": null },
  { "job": "double-quoted-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "default", "command": ["echo g"], "successSignature": null },
  { "job": "flow-rules-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "default", "command": ["echo h"], "successSignature": null },
  { "job": "other-entry-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "default", "command": ["echo i"], "successSignature": null },
  { "job": "ungated-entry-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-mr-or-default-branch", "command": ["echo a"], "successSignature": null },
  { "job": "when-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-mr-not-release-branch", "command": ["echo b"], "successSignature": null },
  { "job": "partial-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "linked-release-checkpoint", "command": ["echo c"], "successSignature": null },
  { "job": "gate-only-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "default", "command": ["echo d"], "successSignature": null }
]
EOF
run_checker "$CASE_DIR"
assert_eq "rules_linked_near_miss: exit code (CI-REG-14)" "1" "$RUN_RC"
assert_contains "near miss without gate on one entry (CI-REG-14)" "$RUN_OUT" "rules_unrecognized	ungated-entry-job"
assert_contains "near miss with when: (CI-REG-14)" "$RUN_OUT" "rules_unrecognized	when-job"
assert_contains "near miss with two of three entries (CI-REG-14)" "$RUN_OUT" "rules_unrecognized	partial-job"
assert_contains "near miss gate alone (CI-REG-14)" "$RUN_OUT" "rules_unrecognized	gate-only-job"
assert_contains "near miss extra trailing clause (CI-REG-14)" "$RUN_OUT" "rules_unrecognized	extra-clause-job"
assert_contains "near miss strict subset of a class (CI-REG-14)" "$RUN_OUT" "rules_unrecognized	subset-job"
# A job that has a rules: key is never "default", whatever it is spelled like (CI-REG-4).
assert_contains "double-quoted gated if is read, not default (CI-REG-4)" "$RUN_OUT" "rules_unrecognized	double-quoted-job"
assert_contains "unparsed trailing entry after a full class (CI-REG-4)" "$RUN_OUT" "rules_unrecognized	trailing-never-job"
assert_contains "empty rules: key is not default (CI-REG-4)" "$RUN_OUT" "rules_unrecognized	empty-rules-job"
assert_contains "flow-style rules: is not default (CI-REG-4)" "$RUN_OUT" "rules_unrecognized	flow-rules-job"
assert_contains "unparsed rules entry is not default (CI-REG-4)" "$RUN_OUT" "rules_unrecognized	other-entry-job"

# ---------------------------------------------------------------------------

# Managed block (Task #969; CI-REG-1, CI-REG-9, CI-REG-12): the jobs between
# bootstrap's begin/end marker lines are out of scope.
BEGIN_LINE="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"
END_LINE="# <<< agent-core managed block (bootstrap.sh) <<<"

# The checker's hardcoded markers must stay byte for byte bootstrap.sh's own.
assert_contains "checker begin marker equals bootstrap.sh CI_BEGIN (CI-REG-1)" \
  "$(grep '^CI_BEGIN=' "$REPO_ROOT/bootstrap.sh")" "CI_BEGIN=\"$BEGIN_LINE\""
assert_contains "checker end marker equals bootstrap.sh CI_END (CI-REG-1)" \
  "$(grep '^CI_END=' "$REPO_ROOT/bootstrap.sh")" "CI_END=\"$END_LINE\""

# write_managed_case <dir> <managed-script-line>: an own job plus a managed job
write_managed_case() {
  WM_DIR="$1"
  mkdir -p "$WM_DIR"
  {
    printf 'stages:\n  - verify\n\nown-job:\n  stage: verify\n  image: agent-core-ci:1\n  script:\n    - echo own\n\n'
    printf '%s\n' "$BEGIN_LINE"
    printf 'vendored-job:\n  stage: verify\n  image: agent-core-ci:1\n  script:\n    - %s\n' "$2"
    printf '%s\n' "$END_LINE"
  } > "$WM_DIR/.gitlab-ci.yml"
  cat > "$WM_DIR/ci-job-facts.json" <<'JSON'
[
  { "job": "own-job", "stage": "verify", "image": "agent-core-ci:1", "installs": [], "rules": "default", "command": ["echo own"], "successSignature": null }
]
JSON
}

# (a) a managed job without an entry is clean
write_managed_case "$WORK_DIR/managed_no_entry" "echo one"
run_checker "$WORK_DIR/managed_no_entry"
assert_eq "managed_no_entry: exit code (CI-REG-1)" "0" "$RUN_RC"
assert_not_contains "managed_no_entry: no job_no_entry (CI-REG-1)" "$RUN_OUT" "job_no_entry"

# (b) a changed script line of a managed job, registry untouched, is clean
write_managed_case "$WORK_DIR/managed_changed" "echo two"
run_checker "$WORK_DIR/managed_changed"
assert_eq "managed_changed: exit code (CI-REG-12)" "0" "$RUN_RC"

# (c) an entry naming a managed job is entry_managed_job, not entry_no_job
write_managed_case "$WORK_DIR/managed_entry" "echo one"
cat > "$WORK_DIR/managed_entry/ci-job-facts.json" <<'JSON'
[
  { "job": "own-job", "stage": "verify", "image": "agent-core-ci:1", "installs": [], "rules": "default", "command": ["echo own"], "successSignature": null },
  { "job": "vendored-job", "stage": "verify", "image": "agent-core-ci:1", "installs": [], "rules": "default", "command": ["echo one"], "successSignature": null }
]
JSON
run_checker "$WORK_DIR/managed_entry"
assert_eq "managed_entry: exit code (CI-REG-1)" "1" "$RUN_RC"
assert_contains "managed_entry: entry_managed_job names the job (CI-REG-1)" "$RUN_OUT" "FOUND: entry_managed_job	vendored-job"
assert_not_contains "managed_entry: not entry_no_job (CI-REG-1)" "$RUN_OUT" "entry_no_job"

# (d) a job outside the block without an entry is still job_no_entry
write_managed_case "$WORK_DIR/outside_no_entry" "echo one"
printf 'extra-job:\n  stage: verify\n  image: agent-core-ci:1\n  script:\n    - echo x\n' >> "$WORK_DIR/outside_no_entry/.gitlab-ci.yml"
run_checker "$WORK_DIR/outside_no_entry"
assert_eq "outside_no_entry: exit code (CI-REG-1)" "1" "$RUN_RC"
assert_contains "outside_no_entry: job_no_entry (CI-REG-1)" "$RUN_OUT" "FOUND: job_no_entry	extra-job"
assert_not_contains "outside_no_entry: managed job not reported (CI-REG-1)" "$RUN_OUT" "vendored-job"

# (e) malformed markers are a fatal refusal
# write_malformed <case-name> <marker-lines>: own job followed by the given lines
write_malformed() {
  WF_DIR="$WORK_DIR/$1"
  write_managed_case "$WF_DIR" "echo one"
  {
    printf 'stages:\n  - verify\n\nown-job:\n  stage: verify\n  image: agent-core-ci:1\n  script:\n    - echo own\n\n'
    printf '%s\n' "$2"
  } > "$WF_DIR/.gitlab-ci.yml"
  run_checker "$WF_DIR"
}
write_malformed begin_no_end "$BEGIN_LINE"
assert_eq "begin_no_end: exit code (CI-REG-9)" "2" "$RUN_RC"
assert_contains "begin_no_end: names the problem (CI-REG-9)" "$RUN_OUT" "begin marker line without a following end"
write_malformed end_no_begin "$END_LINE"
assert_eq "end_no_begin: exit code (CI-REG-9)" "2" "$RUN_RC"
assert_contains "end_no_begin: names the problem (CI-REG-9)" "$RUN_OUT" "end marker line without a preceding begin"
write_malformed two_begins "$BEGIN_LINE
$BEGIN_LINE
$END_LINE"
assert_eq "two_begins: exit code (CI-REG-9)" "2" "$RUN_RC"
assert_contains "two_begins: names the problem (CI-REG-9)" "$RUN_OUT" "2 begin marker lines"
write_malformed end_before_begin "$END_LINE
$BEGIN_LINE"
assert_eq "end_before_begin: exit code (CI-REG-9)" "2" "$RUN_RC"

# A marker text that is only part of a line is not a marker (whole-line match).
CASE_DIR="$WORK_DIR/substring_marker"
mkdir -p "$CASE_DIR"
cat > "$CASE_DIR/.gitlab-ci.yml" <<EOF2
stages:
  - verify

own-job:
  stage: verify
  image: agent-core-ci:1
  script:
    - echo "$BEGIN_LINE"
EOF2
cat > "$CASE_DIR/ci-job-facts.json" <<'JSON'
[
  { "job": "own-job", "stage": "verify", "image": "agent-core-ci:1", "installs": [], "rules": "default", "command": ["echo \"# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>\""], "successSignature": null }
]
JSON
run_checker "$CASE_DIR"
assert_eq "substring_marker: no fatal for a non-line marker (CI-REG-1)" "0" "$RUN_RC"

# (f) no managed block at all: every job in scope, as before
CASE_DIR="$WORK_DIR/no_block"
mkdir -p "$CASE_DIR"
printf 'stages:\n  - verify\n\nown-job:\n  stage: verify\n  image: agent-core-ci:1\n  script:\n    - echo own\n' > "$CASE_DIR/.gitlab-ci.yml"
echo '[]' > "$CASE_DIR/ci-job-facts.json"
run_checker "$CASE_DIR"
assert_eq "no_block: exit code (CI-REG-1)" "1" "$RUN_RC"
assert_contains "no_block: job_no_entry (CI-REG-1)" "$RUN_OUT" "FOUND: job_no_entry	own-job"

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAILURES:$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all check-ci-params-drift.cjs table-driven cases passed (clean-pass + job_no_entry + entry_no_job + stage/image mismatch + installs mismatch both directions + rules mismatch + rules canonical variety + command mismatch + literal-block script + successSignature pass/missing/unsupported-command + duplicate/malformed entry + rules_unrecognized + variable-gated rules classes + fatal registry-missing/invalid-json/non-array/prose-as-registry + managed-block scope/entry_managed_job/malformed markers)"
