### TOOL-SAPI-1 — Every script under tooling or scripts that reaches the GitLab API directly has exactly one declaration, and the checker fails on any mismatch
- **kind:** req

`scripts/check-script-api-facts-drift.cjs` compares a sweep of the tree with the declarations in the script-api registry (`scripts/registry/script-api-facts.json`, a JSON array, one object per script).
Findings (one `FOUND:` line each, exit 1): `undeclared_candidate`, `stale_entry` (declared but the file no longer trips the signal), `missing_file`, `duplicate_entry`, `malformed_entry`, `context_marker_missing`, `context_mismatch`, `endpoint_not_found`, `unresolvable_require_target`.
A missing registry file, invalid JSON or a top-level value that is not an array is a fatal refusal with exit 2 (`duplicate_entry` is an entry-level finding, exit 1); the file defaults to `scripts/registry/script-api-facts.json` and `--registry <path>` overrides it. A clean run prints one OK line plus a NOTE per `no-tool-yet` row, so that debt is countable from the output.
Scripts that reach GitLab through the MCP server need no declaration.

### TOOL-SAPI-2 — A declaration has declared fields only, with no prose fallback
- **kind:** info

Keys: `script` (repo-relative path), `executionContext`, `endpoints`, `credential`, `reasonKind`, `reason`, `trackedBy`.
`credential` is free text naming the credential and how it resolves; it is not re-derived from the file. `reason` is a required non-empty explanation of `reasonKind` for that script.
The shape follows `scripts/check-ci-params-drift.cjs` (declared fields only) and `scripts/check-tests-wired.cjs` (a set comparison of what the tree contains against what is declared).
The point of the last field is that an undeclared direct API call is an invisible bypass of the MCP channel every role is fenced into; a declaration turns it into a reviewable row.

### TOOL-SAPI-3 — executionContext is checked against the script's own Classified marker, and scripts-directory entries carry a fixed sentinel
- **kind:** req
- **depends:** TOOL-CTX-2

For a `tooling/*.sh` or `tooling/*.cjs` entry the checker re-greps the file's `Classified <bucket>` marker (TOOL-CTX-2) on every run and fails when it is absent or differs from the declared value; the header is authoritative and the declaration derives from it.
A `scripts/*` entry carries `"ci-only-by-directory"`, because `scripts/` was never marked: it is this repository's own never-vendored release and CI-publish tier and the path itself declares who runs it. Nothing is cross-checked there.

### TOOL-SAPI-4 — Each declared endpoint must still appear literally in the script, or name a marker text that does
- **kind:** req

An endpoint is `METHOD /path/:with/:params`; a trailing parenthetical is free text for a human reader and is ignored by the checker.
An element may instead read `SEE_OWN_HEADER: <marker text>` for a script whose own header already lists a large endpoint surface (`scripts/contract-check.cjs`), to avoid a second copy that drifts; the checker then requires that marker text to still appear literally in the file.
The check proves each declared endpoint is still present, not that the list is complete.

### TOOL-SAPI-5 — reasonKind is no-tool-possible or no-tool-yet, and trackedBy is a Task number only for the second
- **kind:** req

`no-tool-possible` means no MCP tool can exist here: CI with no MCP server reachable, a different GitLab project than the server is pinned to, a standalone CLI script run outside any agent session, or a script whose point is to verify independently what an MCP tool's transport returns. `trackedBy` is then `null`.
`no-tool-yet` is debt: a plain, coverable operation with no tool for it. `trackedBy` is then a positive integer Task number tracking the gap.
Whether a script truly has no tool-backed alternative, or whether a `trackedBy` Task is still open, are point-in-time human judgements the checker records and does not re-litigate.

### TOOL-SAPI-6 — A script counts as reaching the API when its text carries an authenticated-API signal, not when it mentions curl
- **kind:** req

The sweep covers every root-level `.sh`/`.cjs` file directly under `tooling/` and `scripts/` (never recursively, so `tooling/hooks`, `tooling/mcp-gitlab` and `tooling/commands` are out by construction) and matches `api/v4`, `PRIVATE-TOKEN`, `https.request(`/`http.request(` or a bare `fetch(`.
A naive `curl` grep would false-positive `scripts/install.sh.in` and `tooling/git-credential-agent.sh`, which mention it without authenticating against this project's GitLab.
The checker's own file is excluded from its sweep, since quoting the signals to document them would trip them; a live call added to it would still need a declaration.

### TOOL-SAPI-7 — A script that reaches the API only through a required helper is caught by walking its require graph
- **kind:** req

For a root-level `.cjs` candidate without a literal signal of its own, the checker follows `require()` breadth-first and transitively over two static shapes: a literal relative `require('./x')`/`require('../x')` and `require(path.join(__dirname, 'seg', ...))` with literal segments. Node builtins (from `module.builtinModules`) are skipped, comments are stripped first, and targets resolve as exact path, `.cjs`, `.js` or an `index` file.
Any other argument (bare specifier, template literal, concatenation, variable, an unresolvable path) makes the whole candidate undecided and raises `unresolvable_require_target` rather than reading as "not reaching".
The measured case was a script that required `mcp-gitlab/gitlab.cjs` and held none of the four signals itself; the pre-walk checker reported it clean.

### TOOL-SAPI-8 — The sweep is positive evidence, with stated blind spots
- **kind:** info

A hit means the text looks like an authenticated GitLab call, not that the path is live. A match only inside a comment or string literal is indistinguishable from a call site, and the tree accepts a declaration for such a false positive instead of guessing by tense or context.
A URL assembled from variables with no literal `api/v4` or `PRIVATE-TOKEN` is invisible. A `.sh` script that `source`s another script is not walked, and the walk trusts the working tree, not version control.
A script that reaches the API only through such a gap needs a declaration written by hand.

### TOOL-SAPI-9 — The checker does not verify credentials, endpoint completeness or anything under hooks, the MCP server or commands
- **kind:** info
- **depends:** TOOL-CTX-17

Not verified: that `endpoints` is the complete list a script calls; that `credential` is true of the running code (the credential-boundary audit owns that, TOOL-CTX-17); that a `no-tool-possible` script has no legitimate tool alternative today.
Out of scope by directory: `tooling/hooks/**`, `tooling/mcp-gitlab/**`, `tooling/commands/**`, and any `tooling` or `scripts` file that never trips the signal (a pure local-logic tool needs no row).
