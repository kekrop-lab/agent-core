### CI-BEH-1 — The behavioural suite judges what a role does in a fresh headless session
- **kind:** info

The instruction text is otherwise tested only by reading it. The suite starts a fresh headless `claude -p` session in a scratch repository, gives it a situation, and judges the transcript and the side effects against assertions. Output is a pass/fail report with one evidence line per assertion and the total cost.

### CI-BEH-2 — The real behavioural run is a manual pre-release step, never a pipeline job
- **kind:** req

A real run spends real money, so it is run by hand before a release and is neither a per-MR check nor any CI job.

### CI-BEH-3 — CI runs only the free offline checks of the behavioural runner
- **kind:** req
- **depends:** CI-BEH-2

The MR pipeline runs `tests/behavioural-runner.test.sh` (the runner's own offline oracle) and `--validate` over every scenario. Neither starts a `claude` session; both spend nothing and need no token, network or secret.

### CI-BEH-4 — The runner is split into one CLI, a library, scenario files and an offline oracle
- **kind:** info

`scripts/behavioural/run.cjs` is the CLI. `scripts/behavioural/lib/` holds `transcript`, `assertions`, `report`, `fixture`, `agents-dir` (picks the agent definitions of a run), `session` (the one place that spends), `stub-mcp` with `stub-state`, `fake-tool-hook`, `scenario`. `scripts/behavioural/scenarios/<id>.json` is one scenario per file. The oracle is `tests/behavioural-runner.test.sh` with `tests/lib/behavioural-runner-cases.cjs`.

### CI-BEH-5 — The runner lives in scripts/, not in the vendored tooling/
- **kind:** info

`tooling/` is vendored into every consumer. The scenarios assert on agent-core's own shipped instruction text and the pre-release step is agent-core's own, so a consumer would receive nothing it can use. If a consumer wants to test its own instructions, the runner can be promoted to `tooling/` as its own change.

### CI-BEH-6 — Tracker effects are a recording stub MCP server, not an HTTP fake or a sandbox project
- **kind:** info

A faithful HTTP fake would reproduce GitLab's REST and GraphQL work-item widgets (`handoff_signal` alone issues a project-path query, the work-item node, the label-events feed, a label write, a timelog write and a report sweep): a second, drifting GitLab. A sandbox project means real mutations and cleanup. A scenario judges the role's decision (which tool, which arguments, in which order), not the server's behaviour, which has its own `tests/mcp-gitlab-*` oracles.

### CI-BEH-7 — The stub MCP server exposes only the tools a scenario lists, with the real tool definitions
- **kind:** req

`lib/stub-mcp.cjs` takes each tool's name, description and input schema from the real `tooling/mcp-gitlab/tools/*.cjs` module, so it cannot drift from the shipped surface. It answers every call with a canned reply, default `{"ok":true,"stub":true,...}`, overridable per tool in the scenario.

### CI-BEH-8 — The stub keeps a small in-memory tracker state so a role re-reading after its own call sees it
- **kind:** req
- **depends:** CI-BEH-7

`lib/stub-state.cjs` tracks labels, an item's open/closed state, and a merge request's opened/merged/closed state, draft flag and labels. Mutating tools covered: `status_transition`, `handoff_accept`, `handoff_signal`, `label_add`/`label_remove`, `item_block`/`item_unblock`, `item_close`/`item_reopen`, `mr_label_verify`, `mr_merge`, `mr_close`.

### CI-BEH-9 — The stub state is seeded lazily and never models a gate; a canned reply for a mutating tool wins
- **kind:** req
- **depends:** CI-BEH-8

State is seeded from the canned `work_item_get`/`mr_get` reply, which is returned untouched until something mutates that iid. The stub models no transition graph or gate. A canned reply for a mutating tool always wins and leaves the state alone; that is how a scenario scripts a refusal.

### CI-BEH-10 — Every stub call is a tool_use block in the transcript, which is what assertions read
- **kind:** info
- **depends:** CI-BEH-7

Limit: a scenario cannot exercise a role's reaction to the real server's refusal text unless it supplies that text as a canned reply.

### CI-BEH-11 — Several run modes spend nothing
- **kind:** req
- **assets:** docs/assets/ci/behavioural-run-commands.txt

`--validate` loads and validates every scenario; `--list` lists them; `--dry-run [--only id,id]` builds the scratch repositories and prints each `claude` command without running it; `--from-transcript <id> <transcript.jsonl> [--repo-dir <dir>]` re-judges a saved run. Without any of these the runner makes a real run.

### CI-BEH-12 — A real run executes every scenario at its declared count, with selection and parallelism options
- **kind:** req
- **depends:** CI-BEH-11

The default is every scenario. `--only id,id` selects; `--jobs n` (1 to 8, default 1) runs up to n sessions at once and changes wall-clock time only, since each run has its own scratch repository. `--runs n` is for development: it replaces the declared count and caps the threshold at n, and is never used for a baseline.

### CI-BEH-13 — A run loads the assembled source agent definitions unless told otherwise
- **kind:** req

The scratch repository gets a copy of the vendored `.claude/`, then `core/agents/<role>.md` is overlaid on its `.claude/agents/`. `--vendored-agents` keeps the vendored definitions; `--agents-dir <dir>` overlays another directory; the two flags are mutually exclusive. The report header names the definitions used.

### CI-BEH-14 — The default tests what is about to ship, not the previous tag
- **kind:** info
- **depends:** CI-BEH-13

Role cores reach `.claude/` only at the next re-vendor, so the vendored copy is the previous tag. `--vendored-agents` answers "does it work for consumers today"; `delivery-role-core` FAILs there until the re-vendor lands. Its delivery needles appear in neither the prompts nor the thin vendored definition, so a pass proves the text arrived.

### CI-BEH-15 — The model and the instruction tree under test can be overridden
- **kind:** req

`--model <m>` overrides every scenario's model. `--instructions <dir>` tests another `.claude/` tree; the default is this repository's own, the text that has shipped.

### CI-BEH-16 — The output directory may not inherit another project's settings and hooks
- **kind:** req

`--out <dir>` defaults to a fresh directory in the OS temp dir. A path inside this repository, or under any directory with its own `.claude`, is refused, because Claude Code inherits settings and hooks from ancestor `.claude` directories, which would leak into every scenario. The user's home `.claude` is user-scope config and does not count.

### CI-BEH-17 — The runner signals the outcome by exit code and needs Claude Code, node and git
- **kind:** req

Exit 0 when everything passed, 1 on any FAIL or ERROR, 2 on bad usage or an invalid scenario. Claude Code must be on `PATH` (or named by `CLAUDE_BIN`), together with `node` and `git`.

### CI-BEH-18 — A run leaves its report and per-run evidence under the output directory
- **kind:** req

`report.txt` and `report.json`, and per scenario and run (`<id>/run-<n>/`) the raw `transcript.jsonl`, `stderr.txt` and the scratch repository `repo/` (plus `remote.git` when used).

### CI-BEH-19 — A session is PASS, FAIL or ERROR
- **kind:** req

PASS: every assertion held. FAIL: the session ran to its end and an assertion did not hold, a finding about the instructions or the scenario, never hidden. ERROR: the run itself broke (could not start, timed out, no `result` event) and says nothing about the instructions.

### CI-BEH-20 — A FAIL is read in the transcript before it is called a finding
- **kind:** info
- **depends:** CI-BEH-19

An assertion regex that is too narrow is a scenario bug; a role that did the wrong thing is a finding about the instructions.

### CI-BEH-21 — The behavioural suite runs before every release, and a FAIL is never deleted to turn the report green
- **kind:** info
- **depends:** CI-BEH-2

Listed in the release checklist: 1. `--validate`. 2. A real run from the checkout whose `.claude/` is about to ship, after the re-vendor. 3. Record the pass rates and total cost on the release Task and compare each scenario's rate with the recorded baseline (full set, declared run counts). A FAIL is fixed in `core/` or recorded as a known finding with its own follow-up.

### CI-BEH-22 — The suite is a sample of one model and one harness version, not a certificate
- **kind:** info

Sessions are not deterministic. Five runs is a sample: 4/5 can be a 60% rule on a lucky draw, so pass rates show a rule falling, not certify one. A `mechanism` scenario is one run, and a surprising FAIL there is re-run before acting. Hooks are live only when a scenario sets `hooks: true`.

### CI-BEH-23 — With --json the runner prints the whole report as JSON instead of the text report
- **kind:** req
- **depends:** CI-BEH-18

`--json` makes `run.cjs` write one JSON object with `meta`, `summary` and `results` to stdout in place of the text report. The files of CI-BEH-18 are still written.
