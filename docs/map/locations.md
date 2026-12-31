### MAP-LOC-1 — Each execution role has an agent definition and a loader head named after it, and the architect has neither
- **kind:** req
- **depends:** VEN-CORE-5, VEN-SEAM-1

For each execution role (coder, devops, qa, reviewer, runner, tech-writer) both `core/agents/<role>.md` and `scripts/agent-heads/<role>.md` exist. `core/agents/architect.md` and `scripts/agent-heads/architect.md` do not exist, because the Architect ships as an output style (VEN-SEAM-1, VEN-CORE-5).

### MAP-LOC-9 — A role's contract, agent definition and project patterns are found by role name in fixed places
- **kind:** info
- **depends:** MAP-LOC-1, VEN-CORE-1, VEN-CORE-2, VEN-CORE-5, VEN-SEED-2

For a role `<role>` among architect, coder, devops, qa, reviewer, runner and tech-writer: contract `core/skills/<role>/SKILL.md`; agent definition `core/agents/<role>.md` (MAP-LOC-1); loader head `scripts/agent-heads/<role>.md`; project patterns skeleton `core/templates/project_patterns/<role>.md`. The Architect's output style is `core/output-styles/architect.md` with head `scripts/agent-heads/architect-output-style.md`.
What the files are and how they are produced and seeded: VEN-CORE-1, VEN-CORE-2, VEN-CORE-5, VEN-SEED-2.

### MAP-LOC-2 — The portable reference documents and seeded templates of core/ are single files named by what they are
- **kind:** info
- **depends:** VEN-SEAM-1, VEN-SEAM-2, VEN-SEED-2, PROC-READS-3, PROC-NOTES-1, REP-HOST-1

`core/manifesto.md` is the behavioural contract every role shares (PROC-READS-3, VEN-SEAM-1). `core/workflow.md` is the portable workflow methodology. `core/field-notes.md` is the portable GitLab, git and Claude Code mechanics reference (PROC-NOTES-1). `core/publish-layout.md` is the directory-layout contract for published reports (REP-HOST-1).
`core/templates/<name>` is the skeleton of the project-owned file `<name>`, and `core/templates/project_patterns/<role>.md` the one of each role's patterns file; which are seeded and which copied by hand: VEN-SEAM-2, VEN-SEED-2.

### MAP-LOC-3 — A slash command is one markdown file named after the command, in core/commands/ or tooling/commands/
- **kind:** info
- **depends:** VEN-SEAM-3, VEN-SYNC-14, VEN-SYNC-15, VEN-BOOT-15, VEN-SEAM-15, VEN-SEAM-16

`core/commands/<name>.md` holds `/dispatch`, `/close`, `/turnkey`, `/release-turnkey`, `/onboard` and `/neighbour`; `tooling/commands/<name>.md` holds `/sync-instructions` and `/sync-instructions-turnkey`. What they are: VEN-SEAM-3, VEN-SYNC-14, VEN-SYNC-15; where they land in a consumer: VEN-BOOT-15; constraints on a command body: VEN-SEAM-15, VEN-SEAM-16.

### MAP-LOC-4 — An MCP tool named x_y is the file tooling/mcp-gitlab/tools/x-y.cjs
- **kind:** req
- **depends:** MCP-COV-10

For every tool the registered name, with each underscore written as a hyphen, plus `.cjs`, is the name of a file directly under `tooling/mcp-gitlab/tools/`, and every `.cjs` file directly under that directory registers a tool whose name maps back to the file name this way (MCP-COV-10).
This is what lets the docs locate a tool by name alone; a tool renamed without its file, or a file renamed without its tool, breaks the map.

### MAP-LOC-8 — A tool's contract, the shared tool modules, the server modules and the report schemas are found by name under tooling/mcp-gitlab/
- **kind:** info
- **depends:** MCP-REG-2, MCPC-1, MCPC-2, MCPC-3, MCPC-9, REP-SCHEMA-2, REP-SCHEMA-5

A tool's contract is the fact titled with its name (`docs-facts.cjs find <tool_name>`); modules shared by tools are `tooling/mcp-gitlab/tools/lib/<name>.cjs` (MCPC-3 to MCPC-9).
The server's own modules sit directly in `tooling/mcp-gitlab/` (`server.cjs`, `supervisor.cjs`, `gitlab.cjs`, `policy.cjs` and the rest, one fact each: MCPC-1, MCPC-2). The report shape is `tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json` with the stricter finalized profile `kekrop-task-report-1-finalized.schema.json` beside it (REP-SCHEMA-2, REP-SCHEMA-5). Servers are declared per role in `.mcp.json` (MCP-REG-2).

### MAP-LOC-5 — A hook is a file in tooling/hooks/ wired by name, and a tooling script is a file at the top of tooling/ with a declared audience
- **kind:** info
- **depends:** TOOL-CTX-1, TOOL-CTX-4, TOOL-HOOKS-17, VEN-WIRE-9, VEN-WIRE-10

`tooling/hooks/<name>.cjs` is one hook or one shared hook library; hooks are wired by name into `.claude/settings.json` (VEN-WIRE-9, VEN-WIRE-10), the behaviour of each is a `TOOL-HOOKS-*` fact, and the libraries that have no registration of their own are listed in TOOL-HOOKS-17. The runtime contract common to all hooks is `TOOL-HOOKRT-*`.
`tooling/<name>.sh` and `tooling/<name>.cjs` are the scripts a session, CI or the vendoring machinery runs; each states who may run it in a `Classified` header marker (TOOL-CTX-1, TOOL-CTX-4). Most have a `TLS-*` fact titled with the file name; provisioning scripts are `VEN-PROV-*`, the miners and journals `REP-TOKEN-*`.

### MAP-LOC-6 — This repository's own CI checks, registries and budgets are found by name under scripts/
- **kind:** info
- **depends:** CI-REG-1, MCP-COV-8, PROC-AUTH-2, PROC-AUTH-6, PROC-PARAMS-2, SCR-1, SCR-2, SCR-5, SCR-11, SCR-12, TOOL-SAPI-1

`scripts/check-<what>.cjs` or `.sh` is one CI check (`SCR-*`, with `PROC-AUTH-2`, `PROC-AUTH-6`, `PROC-PARAMS-2`, `MCP-COV-8` and `TOOL-SAPI-1` for the ones whose rule is a process or coverage rule); `scripts/cheap-gate.sh` runs a subset of the checks, and SCR-1 owns the list.
`scripts/registry/<name>.json` is a declared-fact registry compared with the tree by one checker: `ci-job-facts.json` by `check-ci-params-drift.cjs` (CI-REG-1), `mcp-coverage-facts.json` by `check-mcp-coverage-matrix-drift.cjs` (MCP-COV-8), `script-api-facts.json` by `check-script-api-facts-drift.cjs` (TOOL-SAPI-1). `core-budgets.json` is SCR-2's data and `core-read-allowlist.json` SCR-5's.
The release scripts are `publish-release.sh` and `install.sh.in` (SCR-11, SCR-12).

### MAP-LOC-7 — Every file in adoption/ except README.md is named vX.Y.Z.md after a release tag
- **kind:** req

The adoption note of a release is `adoption/v<X.Y.Z>.md`, three numeric parts and the leading `v`, matching the tag. `adoption/README.md` is the one other file allowed there.

### MAP-LOC-10 — The adoption notes are the per-release files of adoption/ and adoption/README.md is their format specification
- **kind:** info
- **depends:** MAP-LOC-7, VEN-SEAM-12, VEN-SEAM-13, TLS-9

The file naming is MAP-LOC-7; `adoption/README.md` is the format specification of an entry. What the directory is and what a missing file means: VEN-SEAM-12; who prints the notes: VEN-SEAM-13; who reconciles them: TLS-9.
