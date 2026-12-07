<!-- VENDORED from agent-core@v2.50.0 — do not edit here; open a task in agent-core -->
# Reviewer: guard boundaries and detectors

Read when the diff touches `tooling/hooks`, `tooling/mcp-gitlab` or a drift guard. The scoring rule (a gap in a boundary is the defect, a documented gap in a detector is Minor at most) is in `SKILL.md#what-to-check`.

Boundaries: `gitlab-fence.cjs`, `gitlab-secrets-file-fence.cjs`, `bash-host-guard.cjs`, `push-credential-guard.cjs`, `mr_merge`'s own check (for closing keywords), the CI drift guard (for hand edits to vendored files). Detectors: `vendored-file-write-fence.cjs`, the commit-time closing-keyword guard, the checks inside `mr_create`/`mr_update`. For a dispatched sub-session the guard against role mixing is the manifesto's single-role-per-session rule (loaded through CLAUDE.md), with nothing mechanical behind it, because the session-hygiene hook gates only the `Skill` tool and a dispatched sub-session never calls it; in a main session the hook backs the rule.
