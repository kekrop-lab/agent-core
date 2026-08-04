<!-- VENDORED from agent-core@v1.6.0 — do not edit here; open a task in agent-core -->
# Reviewer — Project Patterns (TEMPLATE)

**Fill-in template.** Copy to `.claude/skills/reviewer/project_patterns.md` and replace every `<...>`
placeholder. Do not edit this vendored copy in place — it is under the drift guard.

`reviewer/SKILL.md` HALTs if its `project_patterns.md` is absent or empty. If your project genuinely
does not use this role, the file still has to exist: replace the whole content with one line —
`Role not used in this project.` — plus a sentence saying why.

## Defect vocabulary (SKILL §3 — what to hunt for on THIS stack)

The concrete failure classes a review here must look for. Be specific; a generic list produces
generic reviews.

* `<e.g. unclosed resources / missing try-with-resources>`
* `<e.g. mutable state leaked through a getter — this project's collections are returned immutable>`
* `<e.g. swallowed exceptions, catch-and-log without rethrow>`
* `<...>`

## Performance-critical paths (SKILL §3)

* `<path / class / call site>` — `<the constraint that must hold, e.g. no allocation in this loop>`

## Canonical GOOD vs BAD feedback (SKILL §4)

* **BAD:** `<a vague finding phrased on this stack — "improve naming here">`
* **GOOD:** `<the same finding done right: names the exact symbol, the exact violated rule with its
  section reference, and a step-by-step fix>`

## Review mechanics

* Findings are **inline threads** on the Task's MR. Post a positioned DiffNote with a real nested
  `position` object (`position_type`, `base_sha`/`head_sha`/`start_sha` from the MR's `diff_refs`,
  `new_path`, `new_line`) — `glab api -f "position[...]=..."` silently posts an unpositioned note
  instead (`field-notes.md` §4). Verify the created note's type is `DiffNote`.
* **Severity thread-tags** (mined at Task close, `.claude/task-close.md`): `<[Blocker]>` /
  `<[Major]>` / `<[Minor]>`. Keep these exact — the report tooling matches on them.
* Non-blocking observation: open the thread AND immediately self-resolve it, marked non-blocking.
* Sign-off: `review::approved` on the **MR** (`docs/repo_rules.md` §6).
* Module lifecycle: `<how AGENTS.md Part 3 narrows the mandate on a Frozen module in this project>`.
