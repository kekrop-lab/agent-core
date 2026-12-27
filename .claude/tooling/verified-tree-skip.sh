#!/bin/sh
# VENDORED from agent-core@v2.69.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# verified-tree-skip.sh - the heavy-job side of the verified-tree probe (tooling/verified-tree-probe.sh).
#
# Decides whether the calling heavy job may skip its work on a tag pipeline or a release merge request
# pipeline because the probe proved this tree was already verified green for this job. Exit 0 means SKIP (it printed
# `tree already verified at pipeline <id> (job <name>)`); exit 1 means RUN IN FULL and is the
# normal answer, not an error. Skip needs ALL of:
#   - the verdict FILE written by this pipeline's probe job (default ./verified-tree.env, the probe's
#     artifact, delivered to later-stage jobs by GitLab's default artifact dependencies) exists and
#     says VERIFIED_TREE_VERDICT=verified;
#   - its VERIFIED_TREE_NONCE equals this job's own CI_PIPELINE_ID (the probe writes its own pipeline's
#     id, so a file left over from another pipeline never matches);
#   - its VERIFIED_TREE_EVIDENCE_PIPELINE is a numeric pipeline id;
#   - the job's name is in its VERIFIED_TREE_JOBS_VERIFIED list, the list the probe checked green;
#   - no force-full switch is set: VERIFIED_TREE_FORCE_FULL or FORCE_FULL_TESTS, non-empty and not 0.
# The file is the ONLY source of the verdict. The environment is never read for it: project and
# pipeline variables outrank values a dotenv report would hand a job, so a hand-set
# VERIFIED_TREE_VERDICT variable must have no effect, and it has none here. (The force-full switch
# is the one environment input, and it can only turn a skip OFF.)
# Anything else (no file, a not-verified file, wrong or missing nonce, unlisted job) runs the job in
# full, exactly as it would without the probe.
#
# Use as the FIRST line of a heavy job's script, as an `if` (a bare failing command would fail the
# job, and a `&&` list is easy to get wrong):
#   - if sh .claude/tooling/verified-tree-skip.sh "$CI_JOB_NAME"; then exit 0; fi
# A job that declares its own `dependencies:` or `needs:` must include the probe job, or the file
# never reaches it and it runs in full.
#
# Classified ci-only, Task #1075 - runs only as the first script line of a heavy CI job; it can say
# skip only on a tag or release merge request pipeline; it reads the probe's verdict file and prints one line, nothing a session calls.
#
# Usage: sh tooling/verified-tree-skip.sh <job-name> [<verdict-file>]
# Exit:  0 skip; 1 run in full; 2 usage error (no job name) - which also runs the job in full.
# ---------------------------------------------------------------------------
set -u

JOB="${1:-}"
FILE="${2:-verified-tree.env}"
if [ -z "$JOB" ]; then
  echo "ERROR: usage: verified-tree-skip.sh <job-name> [<verdict-file>] (the job's own CI_JOB_NAME)" >&2
  exit 2
fi

run_full() {
  echo "verified-tree: job $JOB runs in full: $1"
  exit 1
}

for sw in "${VERIFIED_TREE_FORCE_FULL:-}" "${FORCE_FULL_TESTS:-}"; do
  case "$sw" in ''|0) ;; *) run_full "a force-full switch is set" ;; esac
done

[ -f "$FILE" ] || run_full "no verdict file $FILE (the probe did not run or its file did not reach this job)"

# Parse KEY=VALUE lines without sourcing the file: it is data, never code.
V_VERDICT=""; V_NONCE=""; V_EVIDENCE=""; V_JOBS=""
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%"$(printf '\r')"}"
  case "$line" in
    VERIFIED_TREE_VERDICT=*) V_VERDICT="${line#*=}" ;;
    VERIFIED_TREE_NONCE=*) V_NONCE="${line#*=}" ;;
    VERIFIED_TREE_EVIDENCE_PIPELINE=*) V_EVIDENCE="${line#*=}" ;;
    VERIFIED_TREE_JOBS_VERIFIED=*) V_JOBS="${line#*=}" ;;
  esac
done < "$FILE"

[ "$V_VERDICT" = "verified" ] || run_full "the verdict file does not say verified"
[ -n "$V_NONCE" ] || run_full "the verdict carries no nonce"
[ "$V_NONCE" = "${CI_PIPELINE_ID:-}" ] || run_full "the verdict nonce does not match this pipeline"
case "$V_EVIDENCE" in
  ''|*[!0-9]*) run_full "the verdict names no numeric evidence pipeline" ;;
esac
case " $V_JOBS " in
  *" $JOB "*) ;;
  *) run_full "the job is not in the probe's verified list" ;;
esac

echo "tree already verified at pipeline $V_EVIDENCE (job $JOB)"
exit 0
