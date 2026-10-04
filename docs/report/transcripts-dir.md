### REP-TRDIR-1 — A token-split pool that spans more than one project directory is never trusted
- **kind:** req

`token-split-resolve.cjs` auto-discovers every local project directory and refuses a pool spanning more than one directory outright.
`apply-measured-token-splits.cjs` and `restore-missing-dispatches.cjs` apply the same project-directory span guard: a `(task, seq)` or iid match whose candidates trace to more than one distinct `--transcripts-dir` is never trusted.
A bare Task iid is not an identity across projects.

### REP-TRDIR-2 — An operator-named transcripts directory is verified to belong to the named project before any scan
- **kind:** req

The span guard has nothing to compare when one named `--transcripts-dir` belongs entirely to another project, so `tools/lib/transcripts-dir-project-check.cjs` checks it.
`backfill-dispatch-tokens.cjs` runs it in LIVE mode only (`--host` and `--project`); `apply-measured-token-splits.cjs` always; `restore-missing-dispatches.cjs` only when `--transcripts-dir` is given.
It refuses on the first mismatch, naming the offending directory and the foreign project found.
Each directory is verified independently against `--project`, never against each other, so a multi-directory merge whose members all agree still passes.

### REP-TRDIR-3 — Project membership is proved only by web_url in the result of a GitLab MCP tool call
- **kind:** req

Each MCP server is pinned to one project for its lifetime, so a `tool_result` of an `mcp__mcp-gitlab-*` call cannot describe another project.
The check scans top-level `<session>.jsonl` files and `<session>/subagents/*.jsonl`, matches each `tool_result` to its originating `tool_use.name` by `tool_use_id`, and reads `web_url` only from `mcp__mcp-gitlab-*` results.
The substring before the first `/-/` is compared with the project's canonical `web_url` from one live `GET /projects/:id`.
A `web_url` with no `/-/` (a user profile, the project's own URL) is evidence neither way.

### REP-TRDIR-4 — The check can prove a mismatch and never a match, and says so for every directory
- **kind:** req

A directory with no project-scoped `web_url` evidence passes as unverified, never as verified by silence.
Each of the three tools writes one stderr line per directory before any `--write`, `VERIFIED: ...` or `NOTE: ... UNVERIFIED, not confirmed`, from `describeTranscriptsDirEvidence()`.
A report built on the check must not read a clean pass as "verified safe".

### REP-TRDIR-5 — Path, name and text heuristics were rejected as proof of project membership
- **kind:** info

A transcript directory's name comes from local path history, and one project legitimately has two differently named directories after a checkout moved.
A scan for the project's path or clone URL matches any session that merely read `AGENTS.md`, which names its own clone URL.
A `Read`, `Grep` or `Bash` result that quotes a `"web_url"` string is not live API evidence, so only MCP tool results count.
Each would pass a directory whose sessions never talked to GitLab.

### REP-TRDIR-6 — The directory check is not the span guard and runs only in live mode
- **kind:** info

The span guard suits a module that auto-discovers directories with no human review, where more than one contributing directory is itself suspicious.
Merging several operator-named directories is the backfill's documented purpose, and OFFLINE mode (`--reports-file`) names no project to verify against, so the check never runs there.
