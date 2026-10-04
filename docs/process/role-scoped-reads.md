### PROC-READS-1 — Role tags per section of workflow.md and field-notes.md were not built
- **kind:** info

The proposal tagged each `##` section with the roles that need it so that a role reads only its own. At that granularity the saving was a few percent of a compliant dispatch's cost, because the orchestrated-dispatch section and the work-item creation section each hold blocks addressed to execution roles and so had to stay whole.
Tagging that also split four oversized sections into role-tagged blocks was borderline against the stated 10 percent threshold and cost more than the actual practice of the time.

### PROC-READS-2 — Dispatches mostly skipped workflow.md, so non-compliance and not volume was the dominant defect
- **kind:** info

Few dispatches read the large `workflow.md` at all, and the one rule found only there that is addressed to every execution role (never end a turn with a background process still running) was therefore skipped by construction.
That finding, and not the token saving, was the case for delivering the text instead of asking roles to read it.

### PROC-READS-3 — Each role starts from a core that the harness delivers, not from a list of files to read
- **kind:** info

The universal core arrives through `CLAUDE.md`, each execution role has one assembled core `core/agents/<role>.md`, and the Architect's core is the output style `architect`.
The only read the cores still name is the project's own `project_patterns.md` of the role. The cores do not tell a role to read the project overrides file or `project_params.md` at start.

### PROC-READS-4 — Replacing the loaders did not grow any role's start context
- **kind:** info

Measured on fresh headless sessions of the same launcher, the first-call context of every role was smaller with the assembled cores than with the vendored loaders, and the reads smaller than a compliant start's.
Against what real dispatches read before, the Coder and Reviewer start moderately lighter; the large saving against a compliant start describes a read that real dispatches mostly skipped. The Tech-Writer, DevOps and Runner samples were single digits and are examples, not medians.

### PROC-READS-5 — The start-context measurement is reproducible with scripts/measure-start-context.cjs
- **kind:** info

Mode `before` reads the sub-session transcripts under the Claude projects directory read-only, and prints aggregates only: no transcript text is copied into the repository. Mode `run` starts fresh headless sessions per role and tree against a stub tracker server and costs real money; `report` rebuilds the tables.
An instruction read costs the growth of the context across the call that receives it. Cost weights are assumed relative prices, not measured on the host.

### PROC-READS-6 — A whole-file Read is silently truncated by the harness, so ranged reads are sized by lines
- **kind:** info

One `Read` of a large instruction file returns only the lines under the harness's own token cap and ends with a truncation footer; a role that stops after the first call has read part of the file with no error.
Ranged `Read` calls with `offset` and `limit` return exactly the requested lines, so ranges are sized by line count (about 600 at most), never by estimated tokens, and a loader must not carry line numbers because they shift with every edit.

### PROC-READS-7 — The start-context measurement covers start-up reads only and has stated limits
- **kind:** info

A headless session has no project hooks and no user auto-memory, so its first call is not byte-comparable with a real dispatch's; a compliant-start control cancels that offset.
Reads that happen later during the work are not measured. No compaction inside a dispatch is assumed, and a tool result carrying hook-injected text is over-attributed by that text. Tool-text size is budgeted separately in `scripts/core-budgets.json`.
