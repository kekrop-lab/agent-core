# Decisions & History — verifying an operator-named `--transcripts-dir` actually belongs to `--project`

Companion decision record for `tooling/mcp-gitlab/tools/lib/transcripts-dir-project-check.cjs` (agent-core
Task #605, Issue #595). Measurement and analysis only — matches the standard `docs/decisions/*.md` already
sets (see `prohibition-mechanism-audit.md`'s own header).

## The gap

Task #600 fixed a bare-Task-iid cross-project join in `tools/lib/token-split-resolve.cjs`, and Task #601
swept the identical defect class through `apply-measured-token-splits.cjs` and
`restore-missing-dispatches.cjs`, adding a PROJECT-DIRECTORY SPAN GUARD: a `(task, seq)`/iid match whose
own candidates trace back to MORE THAN ONE distinct `--transcripts-dir` is never trusted. That guard has
nothing to compare when an operator names a SINGLE `--transcripts-dir` that belongs, in its entirety, to a
DIFFERENT GitLab project — the span set has size 1, so the guard never fires, and a bare Task-iid(+seq)
match found inside it was silently trusted. Both `backfill-dispatch-tokens.cjs`'s own header (the
"CROSS-PROJECT SAFETY" section, from #601's own audit of that file) and `candidateProjectDirs()`'s own
header in `restore-missing-dispatches.cjs` named this residual risk explicitly rather than claiming it
closed — this Task closes it.

## What was rejected first: a path/name heuristic

The obvious cheap answer — compare the transcripts directory's own NAME (or its parent checkout path)
against `--project`'s own name — was rejected outright. `backfill-dispatch-tokens.cjs`'s own "REPEATABLE
--transcripts-dir" header section already measures, on this project's own machine, that the SAME GitLab
project legitimately produces two DIFFERENTLY NAMED local transcript directories after a checkout-path
change (`~/.claude/projects/C--dev-Java-framework-kekrop-framework`, an old path, and
`~/.claude/projects/C--dev-kekrop-framework-back`, the current one, both for the identical project). A
directory's name is derived from a local filesystem history that has nothing to do with GitLab project
identity — treating it as evidence would produce a check that LOOKS authoritative while proving nothing,
exactly the "worse than the current honest absence" failure mode this Task's own brief warned against.

A second heuristic considered and also rejected: a bare textual scan for the project's own path/clone URL
appearing anywhere in a transcript. Measured directly against this repository's own real local session
transcripts (`~/.claude/projects/C--dev-agent-core/*.jsonl`): the literal string
`kekrop-lab/agent-core/instructions` (and the full clone URL `https://gitlab.com/kekrop-lab/agent-core/
instructions.git`) appears dozens of times per session purely because this repository's own `AGENTS.md`
names its own clone URL in prose, and any session that merely READ that file (a `Read` tool result, no
GitLab API call at all) echoes it back verbatim. A check built on that substring would pass a directory
whose sessions never talked to GitLab at all — the identical failure mode, worse for being less obvious.

## What was built instead: genuine GitLab API evidence, echoed by an MCP tool result

Every server in the `mcp-gitlab-<role>` family is pinned to exactly ONE GitLab project for its whole
process lifetime (each server's own MCP instructions state this, and `docs/mcp-gitlab.md`/
`prohibition-mechanism-audit.md` record the mechanism: `MCP_GITLAB_PROJECT_ID`, read once at process start,
never a per-call argument). A `tool_result` for an `mcp__mcp-gitlab-<role>__*` call therefore cannot
describe a different project than the one that server was actually launched against — it is a live API
response, not authored text. Measured directly against real local session AND sub-agent transcripts (both
shapes, `~/.claude/projects/<dir>/<session>.jsonl` and `~/.claude/projects/<dir>/<session>/subagents/
agent-*.jsonl`): a genuine `tool_result` for `mr_get`/`mr_create`/`mr_list`, `pipeline_get`/`-list`/`-jobs`/
`-cancel`/`-retry`, `job_cancel`/`-play`/`-retry`, `milestone_get`/`-list`/`-items`, or `sibling_issue_create`
carries a `web_url` field verbatim from GitLab's own REST response, shaped `<host>/<full-path>/-/<type>/
<id-or-iid>` — GitLab's own URL convention. The substring before the first `/-/` is that resource's own
owning project's canonical `web_url`, byte-for-byte identical to what `GET /projects/:id` itself returns
as that project's own `web_url` field.

`tools/lib/transcripts-dir-project-check.cjs` therefore: (1) resolves `--project`'s own canonical
`web_url` via one live `GET /projects/:id` call; (2) scans every top-level `<session>.jsonl` file directly
under a `--transcripts-dir`, PLUS every sibling `<session>/subagents/*.jsonl` sub-agent transcript (both
locations matter — the orchestrating session makes direct calls, a dispatched role's own calls live only
in its sub-agent transcript); (3) for every `tool_result` content block, extracts `web_url` occurrences and
compares the substring before `/-/` against the project's own `web_url`; (4) refuses, naming the offending
directory and the foreign project it found, on the FIRST mismatch.

A `web_url` with no `/-/` at all (a project's OWN `web_url`, or a non-project-scoped object like a user
profile's `<host>/<username>`, seen routinely inside an `author`/`assignee` field) is never treated as
project evidence either way — it answers neither "matches" nor "foreign".

## What this does NOT establish — read before trusting a clean pass

This check can only PROVE a mismatch: a directory whose own transcripts carry genuine API evidence of a
project OTHER than the one `--project` names. It cannot prove a positive. A directory whose sessions never
happened to call an MCP tool that returns a project-scoped `web_url` (a short session, a session that made
no GitLab call at all, or one that predates this project's own MCP adoption) yields ZERO evidence either
way, and the check treats that silence as PASS — never as proof of membership, since none exists to check.
**This check rejects a directory it catches red-handed; it cannot warrant one it never heard from.** Any
report built on this check must say so plainly rather than imply a clean pass means "verified safe."

## Why this is not the PROJECT-DIRECTORY SPAN GUARD's shape, and must not become it

Task #600's own fix to `tools/lib/token-split-resolve.cjs` refuses a pool spanning more than one local
project directory outright, unconditionally — because in that module, MORE THAN ONE directory contributing
to the SAME `(task, seq)` match is itself the suspicious shape (that module auto-discovers every directory
under `~/.claude/projects`, with no human review). `backfill-dispatch-tokens.cjs`'s own `--transcripts-dir`
is different in kind: merging several OPERATOR-NAMED directories is that tool's documented, already-tested
core purpose (`tests/backfill-dispatch-tokens.test.sh` section 11 — the checkout-path-change scenario this
same document's own "What was rejected first" section measures). This check therefore verifies EACH named
directory independently against `--project`, never against each other — a legitimate multi-directory merge,
where every directory's own evidence agrees with `--project`, still passes. Section 11's own test suite
passes completely unmodified by this Task, by construction: it never exercises LIVE mode (`--host`/
`--project`) at all, and this check only ever runs in LIVE mode, since OFFLINE mode (`--reports-file`) names
no `--project` to verify a directory against in the first place.

## Where it is wired

All three token-split tools call the SAME shared function, before any transcript scan happens:

* `backfill-dispatch-tokens.cjs` — LIVE mode only (`--host`/`--project` given); OFFLINE mode is untouched.
* `apply-measured-token-splits.cjs` — always (LIVE mode is its only mode).
* `restore-missing-dispatches.cjs` — only when `--transcripts-dir` is actually given (`--restore` mode);
  `--mark-unavailable` needs no transcripts directory and triggers no scan to gate.

## Reviewer round 1 (MR !647) — two fixes to the mechanism itself, not only the callers

**Blocker — the asymmetry was documented but not visible.** The module's own header always said silence
(zero evidence) is a PASS, never proof — but every one of the three call sites discarded
`verifyTranscriptsDirsBelongToProject()`'s own `evidenceByDir` on the `ok` branch and printed nothing. A
zero-evidence directory therefore produced output byte-identical to a genuinely verified one — for exactly
that class of directory, the original defect this Task exists to close ("a foreign directory is silently
trusted") survived the fix verbatim. `describeTranscriptsDirEvidence()` turns `evidenceByDir` into one line
per directory (`VERIFIED: ...` vs `NOTE: ... UNVERIFIED, not confirmed`), written to stderr by all three
tools before any `--write`. This does not change what the check can prove — an unverified directory still
passes, by design (see "What this does NOT establish" above) — it only makes that fact visible to the human
who has to decide whether to trust it.

**Major — the evidence rule was under-enforced.** `collectResourceWebUrlsFromFile()` originally scanned
ANY `tool_result` content block for a `web_url` substring, with no check on which TOOL produced it. A
`Read`/`Grep`/`Bash` result that happens to quote a `"web_url":"..."` JSON-shaped substring (a doc, a
fixture, a cached payload) was scanned identically to a genuine live `mr_get`/`pipeline_get`/etc. MCP call
result — the exact class of false evidence the "What was rejected first" section above already reasons
about and rejects for a bare textual path mention, just not yet closed for this specific JSON key. Fixed by
correlating each `tool_result` back to its own `tool_use_id`'s originating `tool_use.name` (a
`buildToolUseIndex()` pass, mirroring `mine-dispatch-tokens.cjs`'s own function of the same name and
purpose) and scanning only blocks whose name matches `mcp__mcp-gitlab-.*`. Verified this correlation is
reliably present in real local session AND sub-agent transcripts (every `tool_use`/`tool_result` pair
carries `id`/`tool_use_id`) before relying on it, rather than assuming the shape.
