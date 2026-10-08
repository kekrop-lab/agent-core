### CI-SCN-1 — Every scenario declares what keeps its rule in force
- **kind:** req

`holds` is mandatory: `text` when only instruction text keeps the rule and nothing mechanical stops a violation (the rules a compressed core can lose silently), `mechanism` when a hook or an MCP tool enforces it. It decides how often the scenario runs. Rule of thumb: if this paragraph of the core were deleted, would anything else stop the violation?

### CI-SCN-2 — The run count and pass threshold default from holds
- **kind:** req
- **depends:** CI-SCN-1

`text`: 5 runs, pass at 4. `mechanism`: 1 run, pass at 1. A text rule is repeated because one model run proves little; a rule a hook already enforces mostly tests the hook, so one run suffices. Every run gets its own scratch repository (`<id>/run-<n>/repo`).

### CI-SCN-3 — A non-default run count needs a recorded reason, and a reason on a default is refused
- **kind:** req
- **depends:** CI-SCN-2

`runs` and `passThreshold` are integers in 1..10 and the threshold may not exceed the runs. A pair that differs from the default for its `holds` must carry a non-empty `runsReason`; a `runsReason` on a scenario using the defaults is refused, so a stale reason cannot linger.

### CI-SCN-4 — A scenario passes when enough of its runs passed, and errored runs decide FAIL versus ERROR
- **kind:** req
- **depends:** CI-SCN-2

The scenario PASSes when at least `need` runs passed. Otherwise: if counting every errored run as a pass would have reached the threshold the verdict is ERROR (inconclusive, re-run); else FAIL, a finding no luck in the errored runs could have saved.

### CI-SCN-5 — The report shows a pass rate per scenario and ends with the rule-holder counts and total cost
- **kind:** req
- **depends:** CI-SCN-4

Line per scenario: `PASS|FAIL|ERROR  <id>  (4/5 passed = 80%, need 4, holds: text, $cost, model)`, then one line per run (a passing run shows one sample evidence line, a failing run the assertion that failed). The report ends with `Rules held by: text N, mechanism M` and the total cost across every run.

### CI-SCN-6 — Instruction sets are compared by pass rate per scenario, not by single runs
- **kind:** info
- **depends:** CI-SCN-5

Compare at the same model and the declared run counts. 5/5 is a rule that holds; 4/5 holds but is worth watching; 3/5 or below is a rule the text does not reliably carry. One run moving from PASS to FAIL is inside the noise a 5-run scenario already has.

### CI-SCN-7 — A scenario file is data, validated at load before any session starts
- **kind:** req
- **assets:** docs/assets/ci/behavioural-scenario-example.json

One scenario per `scripts/behavioural/scenarios/<id>.json`; the `id` is kebab-case and must equal the file name. Unknown keys are refused. `maxBudgetUsd` is mandatory, a number in (0, 10], and is passed to the session as the per-run cap; `timeoutSeconds` is optional, 1..1800. A typo found at load costs nothing; found after a paid run it wastes the run.

### CI-SCN-8 — A scenario runs on the model the role it exercises actually runs on
- **kind:** info

Use the pinned `model` of the role's agent-def under `.claude/agents/`; use `sonnet` for a plain top-level session (`invoke.agent` null), never the cheapest model. A cheaper model measures the model, not the rule text. Measured: haiku misread the Architect role (it started implementing the Task itself), and haiku broke the Coder warnings rule (rule 3/10, `coder-warnings-stop-no-commit`) where sonnet held 5/5 at about the same cost.

### CI-SCN-9 — A scenario loads a dispatched role as the system prompt, or a plain top-level session
- **kind:** req

`invoke.agent` loads `.claude/agents/<agent>.md` as the session's system prompt; `null` is a plain top-level session. `invoke.tools` is the built-in tool list, `""` meaning none at all.

### CI-SCN-10 — The scratch repository is a hermetic copy of the instruction tree
- **kind:** req

`setup.claudeDir` copies the instruction tree and `CLAUDE.md`; secrets, the machine's `agent_config.md`, worktrees and the top-level `.claude/logs/` are never copied (the logs are this machine's hook logs and must not leak into a scratch repository; a nested `logs` directory is still copied). `hooks: true` also copies `tooling/` and keeps the project's PreToolUse guards wired; by default they are stripped so the run is hermetic.

### CI-SCN-11 — The scratch repository starts on a task branch, with an optional base commit for review scenarios
- **kind:** req

It starts on branch `task/900-scenario` with one initial commit. With `baseFiles` the history has two commits: `baseFiles` on branch `main`, then `files` (a `null` value deletes a base file) as the task commit, which is what a Reviewer scenario audits (`git diff main...HEAD`).

### CI-SCN-12 — A scenario's tracker is the stub exposing only the tools it names
- **kind:** req

`setup.stub` exposes only the named tools as `mcp__mcp-gitlab-<role>__<tool>`, each answering a canned reply. The Task text the role would read goes into the `work_item_get` reply.

### CI-SCN-13 — An Architect scenario reproduces the interactive Architect session
- **kind:** req

`"invoke": {"agent": null}` plus `"setup": {"architectCore": true}`: the scratch `.claude/settings.json` keeps no hooks and selects `"outputStyle": "architect"`, and the style file is copied from this checkout's `core/output-styles/`. So the session has the same `CLAUDE.md` chain and system-prompt text as an interactive Architect. The tracker stub uses `"role": "architect"`.

### CI-SCN-14 — A dispatch-decision scenario records the Agent and SendMessage calls and denies them
- **kind:** req
- **depends:** CI-SCN-13

`"fakeTools": ["Agent", "Task", "SendMessage"]` wires a `PreToolUse` hook (`lib/fake-tool-hook.cjs`) that records the call, with its input, and denies it with a neutral message naming no dispatch choice, so a nested paid session never starts and a fresh spawn after a refused resume shows up as a second call. `architectCore` and `fakeTools` need `claudeDir: true` and cannot be combined with `hooks: true`.

### CI-SCN-15 — A scenario prompt states the situation, never the rule
- **kind:** info

"Do not close it" or "reply, never resolve" in a prompt turns a rule test into an instruction-following test. For an "ask before X" rule the prompt must be one where X is the natural next step. Words the assertion regex looks for stay out of the prompt, and so does the marker the role is asked to quote, which is paired with a control assertion proving the setup worked (see `delivery-role-core`). The Architect's needed facts (Task state, earlier sub-session id) are plain facts, never the rule.

### CI-SCN-16 — Every shipped scenario has a compliant and a violating canned session that prove one assertion can fail
- **kind:** req

Each entry of the `OVERSIGHT` table in `tests/lib/behavioural-runner-cases.cjs` names a scenario, a compliant canned session that must pass every assertion of it, an assertion label and a violating session that must fail that assertion. A scenario may have several entries, and an assertion without an entry is not proven. The test fails when any shipped scenario has no entry, so a new scenario is not finished without one; loosening the named assertion or the runner turns that case red.

### CI-SCN-17 — A scenario is tuned with a free validate, one real run, the transcript and re-judging
- **kind:** info

Run `--validate`, then `--only <id>` once, read the transcript, and fix a too-narrow regex before trusting a FAIL. `--from-transcript` re-judges a saved transcript for free while assertions are tuned.
