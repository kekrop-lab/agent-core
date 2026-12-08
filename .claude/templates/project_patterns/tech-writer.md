<!-- VENDORED from agent-core@v2.52.0 — do not edit here; open a task in agent-core -->
# Tech-Writer — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/tech-writer/project_patterns.md` (this preamble stripped) the first time this layer is
vendored; open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored
copy in place — it is under the drift guard.

`tech-writer/SKILL.md` HALTs if its `project_patterns.md` is absent or empty, **and equally if a value
the role actually needs is still in `<...>` placeholder form** — so the seeded file always has to exist
and be genuinely answered, not merely present. When there is nothing to fill in, two one-line answers
are legitimate — and they say different things, so pick the true one, not the convenient one:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why.
* **The role is used, it just has no project-specific delta** — the generic `SKILL.md` contract
  is enough as written. Replace the whole content with `Role used as-is: no project-specific delta.`
  plus a sentence saying why. **Entirely plausible for the Tech-Writer:** a project that uses its
  language's standard doc-comment format with no house vocabulary of its own has nothing to add to the
  portable contract.

Keep both phrases verbatim, so the two situations stay distinguishable at a glance.

## Doc-comment format (tech-writer/SKILL.md#content)

* Format: `<e.g. Javadoc / KDoc / TSDoc / docstrings>`
* Tags actually used here: `<e.g. @param, @return, @throws, {@code}, {@link}>`
* Tags deliberately NOT used: `<... and why>`
* Line width / wrapping: `<...>`

## Contract vocabulary (tech-writer/SKILL.md#content)

The fixed phrases this project uses so contracts read identically everywhere:

* Nullability: `<e.g. "never null" / "may be null">`
* Mutability & lifecycle: `<e.g. "returns an immutable snapshot", "the caller owns the returned
  stream">`
* Thread-safety: `<e.g. "not thread-safe; confine to one thread">`
* Preconditions: `<e.g. "requires <x>; throws IllegalStateException otherwise">`

## Standing duties beyond in-code docs (tech-writer/SKILL.md#scope)

By default this role writes **in-code documentation only**. List here any standalone documents it
also owns — otherwise they stay out of scope. Release notes assembled at the release checklist's
release-notes step (the `release_plan` tool's `release-notes` step) are a standing duty of this kind too, where the project runs
that step at all — see the step for the source (the version milestone's closed items), format and
channel, and record this project's concrete format facts (layer/module grouping, language, iid-link
policy) below. **The same step's dispatch also assembles this release's adoption-notes file, where the
project keeps that channel** — a second, narrower artifact collected from what each closed Task already
recorded at its own close (the `adoptionEntryText` answer of `report_finalize`), never authored fresh here; keep
the two distinguishable when writing either (release notes are prose about what changed, an adoption
entry is a decision a consumer must make). A project that skips the release-notes step entirely, recorded
as such in the `releasePlan` of its MCP config, has no such duty to add here, and the plain "none: in-code
documentation only" answer below stays honest for it.

* `<e.g. README.md, docs/*.md, release notes — or "none: in-code documentation only">`

## Hard boundary

Executable code is never this role's to touch — documentation text only, in any file.
