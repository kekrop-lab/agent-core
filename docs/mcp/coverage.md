### MCP-COV-1 — Every GitLab operation an agent performs has an MCP tool that applies its rule, or a named decision
- **kind:** info

The coverage inventory exists because a gap closed in prose and open in code is how an earlier release shipped broken once. An operation counts as covered only when a tool performs it and applies the rule, and a test names that rule; text describing an operation is removed only where its row is closed.

### MCP-COV-2 — A coverage verdict is one of five values
- **kind:** info

`closed` (a tool performs the operation and applies the rule, and a test names the rule); `closed-untested` (a tool applies it, no test binds it); `not-closed` (no tool performs it, or a tool performs it without the rule); `dissolved` (the "operation" was a `glab` or shell artifact that does not exist under MCP); `out-of-scope` (deliberately not handled, with the decision named, never a synonym for `not-closed`). `closed` names the binding test and does not certify that the test was mutated.

### MCP-COV-3 — Coverage is audited in both directions, because a rule documented in prose can go unapplied by the tool that owns the operation
- **kind:** info
- **depends:** MCP-ID-11

The forward pass enumerates operations and finds their tools; the reverse pass walks every tool asking whether a documented rule goes unapplied. A green structural sweep is not coverage evidence (MCP-ID-11), since it inspects no handler. A fixture that contradicts the real API makes a suite a second source of false confidence.

### MCP-COV-4 — The MCP client dissolves the `glab` shell and argument artifacts
- **kind:** info

Under MCP these no longer exist: `glab api graphql --input` sending an empty query, GraphQL `-f` variables needing scalars, REST `PUT --input` silently no-op'ing, non-ASCII double-encoding through `-f field=$VAR`, UTF-8 no-BOM file recipes, and display artifacts of CLI output. The client builds JSON bodies in-process; it takes host and project from its own registration, never from the cwd or a call argument; it holds its credential for the process lifetime; and no shared mutable `glab` config exists in the MCP path.

### MCP-COV-5 — General shell and encoding lore that no tool can apply lives in command hints
- **kind:** info

Partially mojibake bodies, the PowerShell `Out-File -Encoding utf8` BOM, `curl | python -c` decoding through the locale codepage, and a `python -c "..."` losing backticks inside double quotes are not GitLab operations. They are delivered as the `mojibake-roundtrip`, `ps-out-file-utf8-bom`, `curl-pipe-python-stdin` and `python-c-backtick` hint rows of `tooling/hooks/after-command-hints.cjs`.

### MCP-COV-6 — Git, tests and GitLab-free tooling legitimately stay with the shell
- **kind:** info

Commit, push through `tooling/git-credential-agent.sh`, merging the default branch into a task branch, worktree add and remove, local branch cleanup, `log`, `diff` and `status`; plus running tests, the drift guards and `node` tooling scripts that do not touch GitLab. `gitlab-fence.cjs` carves out `git` and only `git`.

### MCP-COV-7 — What no MCP tool covers is declared in the script-api registry and checked by a drift script
- **kind:** info
- **depends:** TOOL-SAPI-1

The script-api registry `scripts/registry/script-api-facts.json` (TOOL-SAPI-1) carries one row per script under `tooling/` or `scripts/` that reaches this project's GitLab API directly: the endpoints, the credential, and why no tool covers it (a structural reason that will not change, or a genuine gap another Task tracks). `scripts/check-script-api-facts-drift.cjs` fails the pipeline when a script reaches the API without an entry, or an entry's declared execution context drifts from the script's own `Classified` header marker.

### MCP-COV-8 — The pipeline fails when a registered tool or a GitLab-reaching script has no row in the coverage registry, or a row names nothing real
- **kind:** req

`scripts/check-mcp-coverage-matrix-drift.cjs` runs on every merge-request pipeline and compares a machine-readable registry with the tree in both directions, per kind: `tool_no_entry` / `entry_no_tool` for tools and `script_no_entry` / `entry_no_script` for scripts. Adding a tool or a GitLab-reaching script without a row is the intended failure, which replaces hand-counted totals that go stale.

### MCP-COV-9 — Registry entries have a fixed shape, are unique, and an absent or unparsable registry is a fatal refusal
- **kind:** req

Each entry has a recognized `kind` (`tool` or `script`) and exactly its identifier field: `name` for a tool (its `module.exports.name`), `path` for a script (its repo-relative path); anything else is `malformed_entry`, and a name or path declared twice is `duplicate_entry`. A missing registry file, invalid JSON, a top-level value that is not an array, or a missing tools directory exits 2 and is never read as "nothing to check". No prose is read as a fallback.

### MCP-COV-10 — The registry's tool set is every `.cjs` directly under the tools directory, and its script set is the one the script-api drift check computes
- **kind:** req

Tools are read from each `.cjs` module directly under `tooling/mcp-gitlab/tools/` (no recursion into `lib/`) by its `module.exports.name`, the discovery shape `loadTools()` uses; the checker does not require `server.cjs`, which would start the real stdio server. Scripts come from `listCandidateFiles()` and `detectApiReaching()` of `scripts/check-script-api-facts-drift.cjs`, never a second heuristic. A script whose require-graph reach is ambiguous is excluded here, since that sibling checker already fails on it.

### MCP-COV-11 — The coverage registry proves that names agree with the tree, not that a tool applies its rule
- **kind:** info
- **depends:** MCP-COV-3

It does not verify that a listed script genuinely reaches GitLab, that a listed tool applies a rule documented elsewhere, or who may call a tool (`READ_TOOLS`, `ARCHITECT_ONLY_TOOLS` and `ROLE_TOOL_MATRIX` are outside its opinion). The reverse-pass audit of MCP-COV-3 stays a human, judgement-driven check.
