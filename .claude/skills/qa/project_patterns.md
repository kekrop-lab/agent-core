# QA — Project Patterns (agent-core / instructions repo)

**Role not used in this repo.** There is no application code, no bytecode/`CheckClassAdapter` oracle,
and no unit-test suite to author or verify here.

The nearest thing to a "verify" pass is the DevOps/Runner drift-guard positive control
(`devops/project_patterns.md`, `runner/project_patterns.md`): a hand-edit of a vendored `.claude/*`
file must turn the `instructions-drift` job red, and reverting it must turn it green again. That
mechanical check is executed by DevOps/Runner as part of their own work, not by a dedicated QA pass.

If a genuine need for QA-shaped work arises here in the future (e.g. testing `bootstrap.sh` against
adversarial/edge-case inputs), revisit this stub explicitly rather than silently routing it elsewhere.
The workflow mechanics that would apply then are the ordinary ones in this repo's own workflow
contract — `.claude/workflow.md` (source copy `core/workflow.md` until the next self-re-vendor) plus
`.claude/workflow_overrides.md` and `.claude/project_params.md` (`qa/SKILL.md` §7). `status::verify` and
`qa::passed` exist on the tracker but have never been used here, exactly because this role is not
dispatched (`workflow_overrides.md` §11).
