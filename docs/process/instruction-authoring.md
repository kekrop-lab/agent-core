### PROC-AUTH-1 — An instruction file states rules and keeps rationale, decisions and history in docs
- **kind:** info

An instruction (a file under `core/`, `stack/` or `tooling/*.md`) says what to do, what not to do and how. A "why" belongs in it only as a last resort, where the rule cannot be applied correctly without it.
Decisions taken, alternatives weighed, history and rationale go into `docs/` as `info` facts, where a tracker number is allowed.

### PROC-AUTH-2 — A vendored instruction file contains no tracker number
- **kind:** req

`scripts/check-task-numbers.sh` (CI job `check-task-numbers`) scans every `*.md` under `core/`, `stack/` and `tooling/` and fails on a bare `#<digits>` token naming a tracker item, this project's or any other's.
A vendored file ships into a consumer with its own tracker and numbering, where such a reference resolves to nothing.
A URL or path fragment (`workflow.md#8`) is not a hit; a line carrying `<!-- task-number-guard: allow -->` is skipped.

### PROC-AUTH-3 — A tracker number in a comment inside a vendored script is allowed
- **kind:** info

The task-number rule is about instruction prose, not code: a comment in a shipped `*.sh` or `*.cjs` is not an instruction file.
Nobody reads a shipped script as a contract, the consumer only runs it, so the number costs the consumer nothing and gives the maintainer defect provenance.
The `*.md` filter of `check-task-numbers` is what keeps scripts out of its reach.

### PROC-AUTH-4 — Mechanics belong to what implements them and instructions own intent
- **kind:** info

An MCP tool, a `PreToolUse` hook, a CI job or a script is the source of truth for how a rule is enforced. The instruction says why a step exists, when it applies and who performs it, and points at the implementation instead of restating it.
A rule that a tool or hook enforces and explains on refusal is not restated in the instruction.
The scope is every implementation kind: a false claim about what a hook covers is as much a violation as one about a tool.

### PROC-AUTH-5 — A reference to a section goes through a stable anchor, never a section number
- **kind:** info

A section number changes whenever text is moved or inserted, and every reference to it then points at a different rule silently.
An anchor is an HTML comment `<!-- id: merge-gate -->` on its own line directly above the heading (in `stack/modules`, above the first bullet of a `§N` rule tag). The slug is readable lowercase kebab-case, unique within its file; add the anchor when a heading is first referenced.
A reference is `<file>#<slug>`, or `#<slug>` inside the same file.

### PROC-AUTH-6 — The reference check fails on a broken anchor or a section-number reference
- **kind:** req

`scripts/check-references.cjs` (CI job `check-references`, also a step of `scripts/cheap-gate.sh`) reports `FOUND: <file>:<line>` and exits 1 on: a `<file>#<slug>` whose file or anchor does not exist; a `#<slug>` with no anchor in the same file; a duplicate anchor in a file; a malformed slug; an anchor comment not directly above a heading; a `§N` used as a reference.
A clean scan prints one OK line and exits 0.

### PROC-AUTH-7 — Section numbers stay in headings and overrides stay numbered by the vendored section
- **kind:** info
- **depends:** VEN-SEAM-20, VEN-SEAM-21

`§N` remains in headings for reading, and a project's `workflow_overrides.md` stays numbered by the vendored section it replaces or amends, in either override form (VEN-SEAM-20, VEN-SEAM-21): that is a contract with consumers.
A line that must name a number (text describing the numbering contract itself) carries the literal marker `<!-- check-references: allow -->`. Every such marker needs a reason in the merge request that adds it; there is no central allowlist.

### PROC-AUTH-8 — The reference check reads only paths that a reader of that text can resolve
- **kind:** info

In shipped text (`core/`, `stack/`, `tooling/`) only paths into the shipped instruction trees are checked, and a path to a file that exists in this repository's `docs/` is a finding; any other path there names a consumer-side file.
In this repository's own files (`README.md`, project-owned `.claude/`) every repository path is checked, and `[text](relative)` links are checked everywhere.
A vendored `.claude/...` spelling resolves to its source as `.claude/instructions.yml` maps it; a bare file name resolves against every file of that name. The files under `docs/` are not scanned.

### PROC-AUTH-9 — Text that ships into a size-budgeted core pays for its anchors in characters
- **kind:** info

The per-core character budgets live in `scripts/core-budgets.json`, and `check-core-budget` is the arbiter: an anchor comment in budgeted text counts against the budget.

### PROC-AUTH-10 — No role trims instruction text or raises a size limit on its own; it asks
- **kind:** info

When a change hits a size limit (a core budget, a tool-description or hook-text ceiling in `scripts/core-budgets.json`, or any other size ceiling), no role removes or shortens existing instruction text to fit, and none raises the limit. The role stops and asks: an execution role through a handoff question, the Architect by asking the user. The question states which limit, the measured size against it, what is being added and why it needs the room, and what could be cut instead, quoted, if anything. The user decides.

### PROC-AUTH-11 — Splitting an oversized fact without losing content is not trimming
- **kind:** info

Splitting a fact that exceeds the fact body limit into several facts, with every sentence kept, is the fix the docs layer prescribes and needs no question. Dropping or shortening a fact's content to fit that limit is trimming and needs the user.
