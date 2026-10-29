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
  { "job": "mr-tag-or-branch-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "mr-tag-or-release-branch", "command": ["echo mr-tag-or-branch"], "successSignature": null },
  { "job": "manual-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "manual", "command": ["echo manual"], "successSignature": null },
  { "job": "default-job", "stage": "verify", "image": "alpine:3.20", "installs": [], "rules": "default", "command": ["echo default"], "successSignature": null }
]
EOF
run_checker "$CASE_DIR"
assert_eq "rules_variety: exit code" "0" "$RUN_RC"
assert_contains "rules_variety: OK line" "$RUN_OUT" "OK: 5 ci-job-facts entries match"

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
if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAILURES:$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all check-ci-params-drift.cjs table-driven cases passed (clean-pass + job_no_entry + entry_no_job + stage/image mismatch + installs mismatch both directions + rules mismatch + rules canonical variety + command mismatch + literal-block script + successSignature pass/missing/unsupported-command + duplicate/malformed entry + rules_unrecognized + fatal registry-missing/invalid-json/non-array/prose-as-registry)"
