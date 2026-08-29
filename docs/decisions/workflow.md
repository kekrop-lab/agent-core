# Decisions & History — `core/workflow.md`

Companion to `core/workflow.md`, mirroring its structure (`core/workflow.md` §8's rule: an instruction
states rules, not rationale — the decisions, alternatives weighed, and history behind those values live
here instead, per its own "task-number references" prohibition: this file is where such a number is
appropriate and allowed). Kept apart from this directory's other, topical documents. Nothing here is
read by any checker; a stale note here blocks no pipeline.

---

## §6 — Draft MR at dispatch (decision record)

**Why the branch and its Draft MR are opened together, at dispatch time, rather than the MR being
opened later at handoff.** Measured on a real external project —
`kekrop-lab/kekrop-framework/back/core` Task #144, itself measuring its own Task #141 — over a sample of
five pushes: 3 of the 5 pipelines that ran were redundant. The mechanism: a push landing before GitLab
has observed an MR for that branch spawns a plain BRANCH pipeline (`$CI_PIPELINE_SOURCE == "push"`) in
addition to the MR pipeline the same push triggers once the MR exists — two pipelines for one push. With
the MR open from the very first push (dispatch time, not handoff time), every subsequent push on that
branch produces exactly one pipeline instead of two, for the entire life of the Task. This saving
materializes only where the project's own CI rules do not themselves spawn a duplicate branch
pipeline regardless of MR state — a consumer's own `rules:` obligation, not something this methodology
enforces.
