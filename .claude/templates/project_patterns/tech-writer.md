<!-- VENDORED from agent-core@v1.6.0 — do not edit here; open a task in agent-core -->
# Tech-Writer — Project Patterns (TEMPLATE)

**Fill-in template.** Copy to `.claude/skills/tech-writer/project_patterns.md` and replace every
`<...>` placeholder. Do not edit this vendored copy in place — it is under the drift guard.

`tech-writer/SKILL.md` HALTs if its `project_patterns.md` is absent or empty. If your project
genuinely does not use this role, the file still has to exist: replace the whole content with one
line — `Role not used in this project.` — plus a sentence saying why.

## Doc-comment format (SKILL §3)

* Format: `<e.g. Javadoc / KDoc / TSDoc / docstrings>`
* Tags actually used here: `<e.g. @param, @return, @throws, {@code}, {@link}>`
* Tags deliberately NOT used: `<... and why>`
* Line width / wrapping: `<...>`

## Contract vocabulary (SKILL §2)

The fixed phrases this project uses so contracts read identically everywhere:

* Nullability: `<e.g. "never null" / "may be null">`
* Mutability & lifecycle: `<e.g. "returns an immutable snapshot", "the caller owns the returned
  stream">`
* Thread-safety: `<e.g. "not thread-safe; confine to one thread">`
* Preconditions: `<e.g. "requires <x>; throws IllegalStateException otherwise">`

## Standing duties beyond in-code docs (SKILL §0 note)

By default this role writes **in-code documentation only**. List here any standalone documents it
also owns — otherwise they stay out of scope:

* `<e.g. README.md, docs/*.md, release notes — or "none: in-code documentation only">`

## Hard boundary

Executable code is never this role's to touch — documentation text only, in any file.
