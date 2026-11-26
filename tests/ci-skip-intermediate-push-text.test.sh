#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here: docs/process/workflow-decisions.md: PROC-WF-27 (the Architect's dispatch prompt carries the line
# "intermediate push: push with ci.skip" when another round on the same branch follows; the last push of a chain and a
# prompt without the line run CI) and PROC-WF-28 (a chain broken after a skipped push leaves a head without a pipeline,
# and the Architect starts one with mr_pipeline_create); docs/tooling/credentials.md: TOOL-CRED-20 (an execution role
# pushes with `-o ci.skip` only when its prompt says "intermediate push", stated in the push reminder after a commit; the
# role texts carry no push recipe of their own, so the reminder is the one place the option is named).
# ---------------------------------------------------------------------------
# Text-contract oracle of Task #1082. The rule lives in prose and one hook string, so the check is a presence check on the
# SOURCE files that carry it: scripts/agent-heads/<role>.md for coder, devops, qa and tech-writer (core/agents/<role>.md is
# GENERATED from them), core/skills/architect/SKILL.md for the Architect, the stack role files and the hook. The generated
# core/agents/*.md and core/output-styles/architect.md are asserted too, so a missed regeneration is red here as well.
# Never the vendored .claude/ copies (those update only by re-vendor). Shown red by removing the sentence from any one of them. The guard side of the rule (the option the push
# guard lets through) has its own oracle: tests/push-credential-guard.test.sh.
#
# Usage: sh tests/ci-skip-intermediate-push-text.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

FAILURES=""
fail() { FAILURES="$FAILURES
FAIL: $1"; }

# has <file> <fixed string> <case name>
has() {
  [ -f "$REPO_ROOT/$1" ] || { fail "$3: $1 is missing"; return; }
  grep -F -- "$2" "$REPO_ROOT/$1" >/dev/null 2>&1 || fail "$3: $1 does not contain: $2"
}

# PROC-WF-27 / PROC-WF-28: the Architect side, in the Architect role text and in the workflow dispatch section.
for f in core/skills/architect/SKILL.md core/output-styles/architect.md core/workflow.md; do
  has "$f" 'intermediate push: push with ci.skip' "PROC-WF-27/prompt-line"
  has "$f" 'mr_pipeline_create' "PROC-WF-28/start-a-pipeline"
done
for f in core/skills/architect/SKILL.md core/output-styles/architect.md; do
  has "$f" 'without it a push runs CI' "PROC-WF-27/default-runs-ci"
done
has core/workflow.md 'runs CI, as does any push without it' "PROC-WF-27/default-runs-ci"

# TOOL-CRED-20: the push reminder names the rule; no role text states a push option of its own, and each keeps the
# placeholder-branch line, the one push instruction nothing else tells before the first commit.
lacks() {
  [ -f "$REPO_ROOT/$1" ] || { fail "$3: $1 is missing"; return; }
  if grep -F -- "$2" "$REPO_ROOT/$1" >/dev/null 2>&1; then fail "$3: $1 contains: $2"; fi
}
for f in scripts/agent-heads/coder.md scripts/agent-heads/devops.md scripts/agent-heads/qa.md scripts/agent-heads/tech-writer.md \
  core/agents/coder.md core/agents/devops.md core/agents/qa.md core/agents/tech-writer.md \
  stack/requirements/roles/analyst/agent.md stack/ui/roles/translator/agent.md stack/ui/roles/designer/agent.md; do
  lacks "$f" '-o ci.skip' "TOOL-CRED-20/role-text-no-option"
  has "$f" 'On a placeholder branch (`worktree-agent-*`), branch from `origin/<task-branch>` and push `HEAD:<task-branch>`.' "TOOL-CRED-20/placeholder-branch-line"
done
has tooling/hooks/after-command-hints.cjs '`-o ci.skip` only when your prompt says "intermediate push"' "TOOL-CRED-20/push-reminder"

if [ -n "$FAILURES" ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: the intermediate-push rule is stated in the Architect role text and the workflow dispatch section (the prompt line, the default of a CI run, mr_pipeline_create for a broken chain), in the after-commit push reminder, with no push option in any role text"
