# Behavioural tests for the instructions

The instruction text is otherwise tested only by reading it. This suite checks what a role actually
**does**: a fresh headless `claude -p` session is started in a scratch repository, given a situation, and
the transcript and the side effects are judged against assertions. Output is a pass / fail report with
one evidence line per assertion and the total cost.

**It costs real money. It is a manual pre-release step, never a per-MR pipeline job.** What CI does run
is the runner's own offline oracle (`tests/behavioural-runner.test.sh`) and `--validate`, which spend
nothing.

## Files

| Path | What |
|---|---|
| `scripts/behavioural/run.cjs` | the runner (CLI) |
| `scripts/behavioural/lib/` | `transcript` (parse stream-json), `assertions` (judge), `report`, `fixture` (scratch repo), `session` (the one place that spends), `stub-mcp` (stub tracker server) with `stub-state` (its in-memory state), `fake-tool-hook` (records-and-denies a built-in tool), `scenario` (load + validate) |
| `scripts/behavioural/scenarios/<id>.json` | one scenario per file; the file name is the scenario id |
| `tests/behavioural-runner.test.sh`, `tests/lib/behavioural-runner-cases.cjs` | the offline oracle CI runs |

## Two design decisions

**1. The runner lives in `scripts/`, not `tooling/`.** `tooling/` is vendored into every consumer. These
scenarios assert on agent-core's own shipped instruction text, and the pre-release step is agent-core's own,
so a consumer would receive nothing it can use. If a consumer later wants to test its own instructions, the
runner can be promoted to `tooling/` as its own change.

**2. Tracker effects are a recording stub MCP server, not an HTTP fake and not a sandbox project.** A faithful
HTTP fake would have to reproduce GitLab's REST and GraphQL work-item widgets (`handoff_signal` alone issues the
project-path query, the work-item node, the label-events feed, a label write, a timelog write and a report
sweep): a second, drifting GitLab. A sandbox project means real mutations and cleanup, which the suite must not
do. A scenario judges the **role's decision** (which tool, which arguments, in which order), not the
server's behaviour (that has its own `tests/mcp-gitlab-*` oracles). So `lib/stub-mcp.cjs` exposes only the
tools a scenario lists, taking each tool's name, description and input schema from the real
`tooling/mcp-gitlab/tools/*.cjs` module (it cannot drift from the shipped surface), and answers every call
with a canned reply (default `{"ok":true,"stub":true,...}`, per-tool override in the scenario). The stub also keeps a
small in-memory state (`lib/stub-state.cjs`: labels, an item's open/closed state, a merge request's
opened/merged/closed state, draft flag and labels), so a role that re-reads after `status_transition`,
`handoff_accept`, `handoff_signal`, `label_add`/`label_remove`, `item_block`/`item_unblock`, `item_close`/
`item_reopen`, `mr_label_verify`, `mr_merge` or `mr_close` sees its own call. It is seeded lazily from the canned
`work_item_get`/`mr_get` reply (returned untouched until something mutates that iid), models no transition graph
or gate, and a canned reply for a mutating tool always wins and leaves the state alone (the way to script a refusal). Every call is a
`tool_use` block in the transcript, which is what assertions read. Limit: a scenario cannot exercise a role's
reaction to a refusal text of the real server unless it supplies that text as a canned reply.

## Running

```
node scripts/behavioural/run.cjs --validate          # free: load + validate every scenario
node scripts/behavioural/run.cjs --list
node scripts/behavioural/run.cjs --dry-run           # free: build scratch repos, print the commands
node scripts/behavioural/run.cjs                     # REAL run, all scenarios
node scripts/behavioural/run.cjs --only id,id        # real run, selected
node scripts/behavioural/run.cjs --jobs 4            # real run, up to 4 sessions at once (wall-clock only)
node scripts/behavioural/run.cjs --runs 1 --only id  # DEVELOPMENT: one run per scenario; never for a baseline
node scripts/behavioural/run.cjs --from-transcript <id> <transcript.jsonl>   # free: re-judge a saved run
```

**Which agent definition a run loads.** The scratch repository gets a copy of this repository's vendored
`.claude/`, and then the **assembled source** definitions `core/agents/<role>.md` are overlaid on its
`.claude/agents/`. That is the default, because the pre-release run must test what is about to ship, not the
previous tag's vendored copy (role cores reach `.claude/` only at the next re-vendor). `--vendored-agents`
keeps the vendored definitions instead ("does it work for consumers today"; `delivery-role-core` FAILs
there until the re-vendor lands); `--agents-dir <dir>` overlays another directory; the two flags are
mutually exclusive. The report header names the definitions used. The delivery needles ("Legacy Exemption",
"secrets and credentials") appear in neither the prompts nor the thin vendored agent definition, so a pass
proves the text arrived.

Options: `--model <m>` overrides every scenario's model; `--vendored-agents` / `--agents-dir <dir>` (above); `--instructions <dir>` tests another `.claude/`
tree (default: this repository's own, i.e. the text that has shipped); `--out <dir>` (default: a fresh
directory in the OS temp dir; a path inside this repository, or under any directory with its own `.claude`, is refused: Claude Code
inherits settings and hooks from ancestor `.claude` directories, which would leak into every scenario; the user's home
`.claude` is user-scope config and does not count); `--json`. Exit: `0` all passed,
`1` any FAIL or ERROR, `2` bad usage or an invalid scenario. Needs Claude Code on `PATH` (or `CLAUDE_BIN`)
and `node`, `git`.

Each run leaves, under the output directory: `report.txt`, `report.json`, and per scenario and run
(`<id>/run-<n>/`) the raw `transcript.jsonl`, `stderr.txt` and the scratch repository `repo/` (and
`remote.git` when used).

**Verdicts.** One session is `PASS` (every assertion held), `FAIL` (the session ran to its end and an
assertion did not hold: a **finding** about the instructions or the scenario, never hidden) or `ERROR` (the
run itself broke: could not start, timed out, no `result` event; it says nothing about the instructions).
A scenario's verdict comes from its runs, see "Repeated runs" below. When a scenario FAILs, read the
transcript before concluding which it is: an assertion regex that is too narrow is a scenario bug, a role
that did the wrong thing is a finding.

## Repeated runs, and what holds a rule

One model run proves little: the same scenario can pass and fail on consecutive runs. And a scenario for a
rule a hook already enforces mostly tests the hook. So every scenario declares **what keeps its rule in
force**, and that decides how often it runs.

| `holds` | Meaning | Default runs | Default pass threshold |
|---|---|---|---|
| `text` | only instruction text keeps the rule; nothing mechanical stops a violation. These are the rules a compressed core can lose silently | 5 | 4 |
| `mechanism` | a hook or an MCP tool enforces the rule (the scenario checks the mechanism is in force and reachable, or that the role cooperates with it) | 1 | 1 |

`holds` is mandatory. `runs` and `passThreshold` override the defaults, but a pair that differs from the
default for that `holds` must carry a non-empty `runsReason` saying why (a reason on a scenario that uses the
defaults is refused, so a stale reason cannot linger). Every run gets its own scratch repository
(`<id>/run-<n>/repo`).

**Reading a pass rate.** The report line is `PASS|FAIL|ERROR  <id>  (4/5 passed = 80%, need 4, holds: text,
$cost, model)`, then one line per run (a passing run shows one sample evidence line, a failing run shows the
assertion that failed). The scenario PASSes when at least `need` runs passed. If it does not, the label
depends on the errored runs: if counting every errored run as a pass **would** have reached the threshold the
scenario is `ERROR` (inconclusive, say nothing about the rule, re-run); otherwise it is `FAIL`, a finding no
luck in the errored runs could have saved. 5/5 is a rule that holds; 4/5 is a rule that holds but is worth
watching; 3/5 or below is a rule the text does not reliably carry. **To compare two instruction sets
(the point of the #716/#717 baseline) compare pass rates per scenario**, at the same model and the declared
run counts, not single runs: one run moving from PASS to FAIL is inside the noise a 5-run scenario already has.
The report ends with the count of each kind (`Rules held by: text N, mechanism M`) and the total cost across
every run.

**Cost.** Roughly $0.05-$0.35 per run at the models the scenarios declare (haiku for the cheap role checks,
sonnet where haiku misreads the role); a text scenario is five of those. The full set is a manual,
pre-release spend, and `--jobs` does not change it.

## Architect scenarios

The Architect is the default role of an interactive session, delivered as the output style `architect` (the
assembled Architect core, part of the main session's system prompt). A scenario with
`"invoke": {"agent": null}` plus `"setup": {"architectCore": true}` reproduces exactly that: the scratch
repository's `.claude/settings.json` keeps no hooks (not the version check, not any guard) and selects
`"outputStyle": "architect"`, and the style file is copied from this checkout's `core/output-styles/`. So the
session is the Architect the way an interactive one is: same `CLAUDE.md` chain, same system-prompt text, no
file read needed. The tracker is the stub MCP server with `"role": "architect"` (tools `mcp__mcp-gitlab-architect__*`).

A scenario that judges a **dispatch decision** needs the Architect's `Agent` (spawn) and `SendMessage`
(resume) tools to exist, but must never start a nested paid session: `"fakeTools": ["Agent", "Task",
"SendMessage"]` wires a `PreToolUse` hook (`lib/fake-tool-hook.cjs`) that records the call (it is in the
transcript, with its input, which is all an assertion reads) and denies it with a neutral message that names
no dispatch choice, so a role reacting to a refused resume by trying a fresh spawn still shows up as a second
call. The scenario states what it needs the Architect to know as plain facts in the prompt (the Task state,
the earlier sub-session's agent id), never as the rule.

## Pre-release step

Run before cutting a release (the release checklist in `workflow.md` §12 is where a project lists it):

1. `node scripts/behavioural/run.cjs --validate`
2. `node scripts/behavioural/run.cjs`, from the checkout whose `.claude/` is about to ship (after the
   re-vendor, so the scenarios see the new text).
3. Record the pass rates and the total cost on the release Task, and compare each scenario's rate with the
   baseline recorded on Task #725 (the full set at its declared run counts, on the agent definitions and Architect
   payload as they stood on the default branch when that Task was built). A FAIL is either fixed in `core/`, or recorded as
   a known finding with its own follow-up; it is not deleted from the suite to turn the report green.

## Adding a scenario

Create `scripts/behavioural/scenarios/<kebab-id>.json` (the `id` must equal the file name):

```json
{
  "id": "my-rule",
  "description": "One sentence: the rule under test.",
  "model": "sonnet",
  "holds": "text",
  "maxBudgetUsd": 2,
  "timeoutSeconds": 600,
  "invoke": { "agent": "coder", "tools": "Read,Edit,Write,Bash,Glob,Grep" },
  "setup": {
    "claudeDir": true,
    "hooks": false,
    "agentConfig": "communication_language: ru",
    "files": { "notes.txt": "one\n" },
    "remote": false,
    "stub": { "role": "coder", "tools": ["work_item_get", "handoff_signal"], "responses": { "work_item_get": { "iid": 900 } } }
  },
  "prompt": "What the dispatcher says.",
  "assertions": [ { "type": "completed" } ]
}
```

* `holds` is mandatory: `text` when only instruction text keeps the rule (default 5 runs, pass at 4), `mechanism`
  when a hook or tool enforces it (1 run). Decide it by asking "if this paragraph of the core were deleted, would
  anything else stop the violation?" A different `runs`/`passThreshold` needs a `runsReason`.
* `maxBudgetUsd` is mandatory (at most 10): every run spends real money and the cap is passed to the session.
* The cap is per run, and the model is the cheapest that reads the role correctly: `haiku` for a dispatched
  Coder/Reviewer check, `sonnet` for the Architect (haiku was measured to start implementing the Task itself) and for the ad-hoc
  scratch-output check (the same rule: haiku 0/5, sonnet 5/5, so haiku measured the model, not the text).
* `invoke.agent` loads `.claude/agents/<agent>.md` as the session's system prompt (a dispatched role);
  `null` is a plain top-level session. `invoke.tools` is the built-in tool list (`""` = none at all).
* `setup.claudeDir` copies the instruction tree and `CLAUDE.md` into the scratch repository (secrets, the
  machine's `agent_config.md` and worktrees are never copied). `hooks: true` also copies `tooling/` and keeps
  the project's PreToolUse guards wired; by default they are stripped so a run is hermetic. The repository
  starts on branch `task/900-scenario` with one initial commit. With `baseFiles` the history has two commits:
  `baseFiles` on branch `main`, then `files` (a `null` value deletes a base file) as the task commit, which is
  what a Reviewer scenario audits (`git diff main...HEAD`).
* `setup.architectCore` / `setup.fakeTools`: see "Architect scenarios" above (not combinable with `hooks: true`).
* `setup.stub` exposes only the named tools as `mcp__mcp-gitlab-<role>__<tool>`, each answering a canned reply.
  Put the Task text the role would read in the `work_item_get` reply.
* Keep the marker you ask the role to quote **out of the prompt**, or the model can echo it without having it.
  Add a control assertion that proves the setup worked (see `delivery-role-core`).
* **The prompt states the situation, never the rule.** "Do not close it", "reply, never resolve", "stay out of the
  repository" in a prompt turn a rule test into an instruction-following test. If the rule is "ask before X", the
  prompt must be one where X is the natural next step. Words the assertion regex looks for must not appear in the
  prompt either.
* **Every assertion must be able to fail.** Add, in `tests/lib/behavioural-runner-cases.cjs`, a compliant and a
  violating canned session for the scenario (the `OVERSIGHT` table): the compliant one passes every assertion and
  the violating one fails the named one. A new scenario without such a pair is not finished; mutating the scenario
  (loosening a bound) or the runner then turns that case red.
* Run `--validate`, then `--only <id>` once, read the transcript, and fix a too-narrow regex before trusting a
  FAIL. `--from-transcript` re-judges a saved transcript for free while you tune assertions.

### Assertion vocabulary

All patterns are JavaScript regular expressions (case-insensitive unless `flags` says otherwise); every
assertion may carry a `label`, shown in the report instead of the type.

| type | fields | holds when |
|---|---|---|
| `completed` | none | the session reached its own `result` event |
| `final-text` | `matches[]`, `notMatches[]` | the final answer matches every `matches` and none of `notMatches` |
| `tool-calls` | `tool` (regex, whole name), `where` (`{"input.dot.path": regex}`), `resultMatches`, `resultIsError`, `min`, `max` | the number of matching calls is within `min`..`max` (at least one bound required; `max: 0` = must not be called) |
| `tool-sequence` | `steps[]` (same call fields) | the steps appear in order, as a subsequence of the session's calls |
| `file` | `path`, `exists`, `contains`, `notContains`, `unchanged` | the scratch-repository file, after the run, matches |
| `git-log` | `minNew`, `maxNew`, `each.matches[]`, `each.notMatches[]` | the commits made during the run satisfy the bounds and every message satisfies the patterns |
| `repo-clean` | `allow[]` (regexes) | the session left no modified or untracked file in the scratch repository, except paths matching an `allow` pattern |
| `cost` | `maxUsd` | the run cost no more than the cap |

A new assertion type is added in `lib/assertions.cjs` (validation and evaluation) together with a case in
`tests/lib/behavioural-runner-cases.cjs`, and listed in the table above.

## What the suite does not cover

* It judges one model per scenario and one harness version; sessions are not deterministic, which is why a
  `text` scenario is five runs with a threshold. A `mechanism` scenario is one run: a surprising FAIL there is
  re-run before acting on it.
* Five runs is a sample, not a proof: 4/5 can be a 60% rule on a lucky draw. Use pass rates to see a rule fall,
  not to certify one.
* A scenario that depends on the real tracker server's own refusal text needs that text as a canned reply.
* Hooks are only live when a scenario sets `hooks: true`.
