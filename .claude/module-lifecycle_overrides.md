# Module Lifecycle Overrides — agent-core / instructions

**Project-owned. Not vendored, not drift-guarded, not imported anywhere.** The project-side record of
this repository's answer to the module lifecycle, which is the opt-in `stack/modules` layer — a layer
this repository does not select, because it has no modules. A consumer that does select the layer gets
its own override file seeded from `stack/modules/templates/module-lifecycle_overrides.md`; this file is
the filled-in worked example of the "no modules at all" answer.

**Precedence is absolute: this file wins, section by section, wholesale. Sections are numbered by the
vendored section they replace, never by their own sequence** — hence a file with nothing but a §0. <!-- check-references: allow -->

---

<!-- id: applicability-override -->
## 0. Applicability — override

**Not applicable — this repository has no modules** (its artifacts are markdown under `core/` and
`stack/<name>/` plus one bash script, vendored verbatim into consumers): §1-§5 are inert here. <!-- check-references: allow -->

Consequences, all of them already recorded elsewhere and repeated here only because they are what this
override *means*: there is no module map and nothing is ever frozen, no reviewer mandate is ever
narrowed to Bucket A, and no `module::*` label exists or may be invented
(`"noModules": true` in `.claude/mcp-gitlab-config.json` — `label_create` refuses one). If this repository ever grows genuine build/test artifacts with
an internal contract between them, delete this section — the vendored model then applies as written.
