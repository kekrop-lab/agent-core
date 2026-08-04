# Module Lifecycle Overrides — agent-core / instructions

**Project-owned. Not vendored, not drift-guarded.** The project-side half of the module-lifecycle seam,
written from the shipped template (`core/templates/module-lifecycle_overrides.md`, vendored to a
consumer as `.claude/templates/module-lifecycle_overrides.md` and seeded by `bootstrap.sh` to
`.claude/module-lifecycle_overrides.md`). This repository being its own first consumer, this file is
simultaneously the live Part 3 every agent here obeys **and** a filled-in worked example of that
template — the "no modules at all" one.

Its vendored companion is `.claude/module-lifecycle.md` (§0-§5: Active/Frozen, Bucket A / Bucket B).

> **Vendored-copy lag (read once).** `.claude/module-lifecycle.md` lands here only with the next
> re-vendor of this repository's own `.claude/` (`.claude/workflow_overrides.md` §12 — the step this
> project adds after the tag is published; the same one-tag lag every consumer has, and the same one
> `.claude/workflow.md` is under). Until then the authoritative model is the **source** copy,
> `core/module-lifecycle.md`; the section numbers are identical.

**Precedence is absolute: this file wins, section by section, wholesale. Sections are numbered by the
vendored section they replace, never by their own sequence** — hence a file with nothing but a §0.

---

## 0. Applicability — override

**Not applicable — this repository has no modules** (its artifacts are markdown under `core/` and
`stack/<name>/` plus one bash script, vendored verbatim into consumers): §1-§5 are inert here.

Consequences, all of them already recorded elsewhere and repeated here only because they are what this
override *means*: there is no module map and nothing is ever frozen, no reviewer mandate is ever
narrowed to Bucket A, and no `module::*` label exists or may be invented
(`.claude/workflow_overrides.md` §2). If this repository ever grows genuine build/test artifacts with
an internal contract between them, delete this section — the vendored model then applies as written.
