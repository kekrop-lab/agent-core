# Modules Layer — README (human-facing)

**Not auto-read.** This file is for the person deciding whether to vendor `stack/modules` into a consumer, and for whoever writes the project's override file. A role reads `index.md` (the machine-facing routing table) and the files it points at.

## Who needs this layer

A project whose source tree has **modules**: parts that are built, tested, reviewed and declared done as a whole, and that other parts consume through a stated contract. The test is the shape of the codebase, never its language — a polyglot monorepo of packages has modules, a single-module service does not.

* **A project with modules** selects the layer: `--layers core,tooling,stack/modules` (add any other stack layer to the same list, e.g. `core,tooling,stack/java,stack/modules`).
* **A project without modules** selects nothing. No module, freeze or review-closure text reaches any of its sessions. It declares `"noModules": true` in `.claude/mcp-gitlab-config.json`, so `label_create` refuses a `module::*` label.

## What the layer contains

Each role loads only the file it needs, through the generic stack auto-read of its `SKILL.md`.

| file | role | what it holds |
|---|---|---|
| `coder.md` | coder | one Task = one module; a Frozen module takes defect fixes only; a part of the tree not on the map is Active |
| `review-closure.md` | reviewer, qa | Bucket A / Bucket B review closure on Active and Frozen modules; the decision ledger check |
| `architect.md` | architect | the module map; the `module::<name>` labels; the Active/Frozen states; the ledger; re-opening a Frozen module; a freeze as a release-readiness trigger |
| `freeze.md` | architect, on demand | the freeze entry criteria and the fixed freeze order |
| `templates/module-lifecycle_overrides.md` | — | the project-owned override file, seeded once into `.claude/module-lifecycle_overrides.md` |
| `index.md` | — | the machine-facing routing table |

## The override file

`.claude/module-lifecycle_overrides.md` is the project's own deviation file. **It always wins**: a plain section `## N.` replaces every rule tagged `§N` in the role files wholesale (the default), and a section `## N. (amend)` (a title may follow the marker) changes only the points it states, each opening with `Replaces <name>:` (the rule's leading bold phrase, or its first words quoted) or `Adds:` (never naming a rule); every unstated rule stays in force verbatim, and a `Replaces` naming a rule that does not exist is a HALT, never read as an addition. Write a partial edit as an amend section. Each role file tells its role to read it first. Number a section by the rule it replaces, never by its own sequence; the rules reference their numbers.

| § | topic | role files carrying it |
|---|---|---|
| 0 | applicability | `architect.md` |
| 1 | the module map and the module labels | `coder.md`, `review-closure.md`, `architect.md` |
| 2 | Active and Frozen | `coder.md`, `review-closure.md`, `architect.md` |
| 3 | freezing a module | `freeze.md`, `architect.md` |
| 4 | review closure and the ledger | `review-closure.md`, `architect.md` |
| 5 | changing a Frozen module | `coder.md`, `review-closure.md`, `architect.md` |

### Worked shapes

Examples, not active rules: an override takes effect only once it is written into the override file as a real section.

**No modules (switches the whole layer off, in one line):**

```
## 0. Applicability — override

**Not applicable — this project has no modules** (`<reason in one clause>`): every other rule is inert here.
```

**An extra freeze criterion:**

```
## 3. (amend) Freezing a Module — override

Adds: an additional entry criterion before a module may be frozen: `<what, and why this project needs it>`.
The freeze decision is recorded in `<which document>`.
```

**A Bucket-B finding that still blocks on a Frozen module:**

```
## 4. (amend) Review Closure: Bucket A / Bucket B — override

Replaces `<leading bold phrase or first words of the vendored point>`: on a Frozen module, `<which class of Bucket-B finding>` blocks after all: `<why>`.
```

**Where the ledger lives, with its first table:**

```
## 4. (amend) Review Closure: Bucket A / Bucket B — the ledger's location

Adds: this project's Bucket-B decision ledger is kept `<where — e.g. inline in this file, right below this line>`.

### `<module::name>` ledger

| Date | Finding | Decision | Rationale | Decided by |
|---|---|---|---|---|
| `<YYYY-MM-DD>` | `<one-line finding>` | closed-by-decision / WONTFIX | `<one-line reason>` | `<who>` |
```

## Coming from the always-loaded module lifecycle

A consumer synced before this layer existed carries `.claude/module-lifecycle.md` (removed by the next sync) and imports it into `.claude/AGENTS.md`. After the first sync that no longer ships it:

1. Remove the `@module-lifecycle.md` and `@module-lifecycle_overrides.md` import lines from `.claude/AGENTS.md`, together with the Part 3 lead-in and the two module-lifecycle rows of its routing table. A dangling import silently loads nothing.
2. With modules: add `stack/modules` to `--layers` on that same sync. Your existing `.claude/module-lifecycle_overrides.md` stays as it is.
3. Check that file for rules meant for every role that only the old import delivered to every session; the layer's role files now read it only for the roles above, so such a rule belongs in `.claude/AGENTS.md` Part 2 or the role's `project_patterns.md`.
4. Without modules: record `"noModules": true` in `.claude/mcp-gitlab-config.json` and delete the now-unused override file.
