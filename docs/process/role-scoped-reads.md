### PROC-READS-1 — The sections of workflow.md and field-notes.md carry no role tags
- **kind:** info

Tagging each `##` section with the roles that need it, so that a role reads only its own, saves only a few percent of a compliant dispatch's cost, because the orchestrated-dispatch section and the work-item creation section each hold blocks addressed to execution roles and so stay whole.
Splitting the oversized sections into role-tagged blocks as well costs more than the practice it would serve.

### PROC-READS-2 — Dispatches mostly skip workflow.md, so non-compliance and not volume is the dominant defect
- **kind:** info

Few dispatches read the large `workflow.md` at all, so a rule found only there that is addressed to every execution role (never end a turn with a background process still running) is skipped by construction.
That, and not the token saving, is the case for delivering the text instead of asking roles to read it.

### PROC-READS-3 — Each role starts from a core that the harness delivers, not from a list of files to read
- **kind:** info

The universal core arrives through `CLAUDE.md`, each execution role has one assembled core `core/agents/<role>.md`, and the Architect's core is the output style `architect`.
The only read the cores name is the project's own `project_patterns.md` of the role. The cores do not tell a role to read the project overrides file or `project_params.md` at start.

### PROC-READS-4 — A role's start context with the assembled cores is smaller than a compliant start that reads the files itself
- **kind:** info

Measured on fresh headless sessions of the same launcher, the first-call context of every role with the assembled cores is smaller than that of a compliant start that reads the files itself.
Against what real dispatches read, the Coder and Reviewer start moderately lighter; the large saving against a compliant start describes a read that real dispatches mostly skip. The Tech-Writer, DevOps and Runner samples were single digits and are examples, not medians.

### PROC-READS-6 — A whole-file Read is silently truncated by the harness, so ranged reads are sized by lines
- **kind:** info

One `Read` of a large instruction file returns only the lines under the harness's own token cap and ends with a truncation footer; a role that stops after the first call has read part of the file with no error.
Ranged `Read` calls with `offset` and `limit` return exactly the requested lines, so ranges are sized by line count (about 600 at most), never by estimated tokens, and a loader must not carry line numbers because they shift with every edit.

### PROC-READS-7 — The start-context measurement covers start-up reads only and has stated limits
- **kind:** info

A headless session has no project hooks and no user auto-memory, so its first call is not byte-comparable with a real dispatch's; a compliant-start control cancels that offset.
Reads that happen later during the work are not measured. No compaction inside a dispatch is assumed, and a tool result carrying hook-injected text is over-attributed by that text. Tool-text size is budgeted separately in `scripts/core-budgets.json`.
