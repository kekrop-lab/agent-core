### SCR-1 — `scripts/cheap-gate.sh` runs ten light checks in one command and prints one verdict line
- **kind:** req

Agent-facing, run by an implementer before every commit; it writes nothing and needs no token or network. It runs, in order, `instructions-drift` (source copy), `check-task-numbers`, `check-ci-params-drift`, `check-script-api-facts-drift`, `check-mcp-coverage-matrix-drift`, `check-core-budget`, `check-references`, `check-contract-coverage`, `check-ci-proven-tests` and `node .claude/stack/docs/tooling/docs-facts.cjs check` (fact size limits, staleness and `req` coverage; it fails the gate when it fails), each printing `PASS <name>` or `FAIL <name>` followed by the indented output of the failure. A failing check never stops the sweep.
Exit 0 and the last line `cheap-gate: OK (10/10 checks passed)`, or exit 1 and `cheap-gate: FAILED (<n> of 10 checks failed: <names>)`. No test suite runs here, and `check-core-reads`, `check-default-output-paths` and `check-tests-wired` are not part of it (they run only in their own CI jobs).

### SCR-2 — `scripts/check-core-budget.cjs` fails when a core or a tool text outgrows its character budget
- **kind:** req

CI job `check-core-budget` and a cheap-gate step. Reads `scripts/core-budgets.json` (`tokenRatio`, `budgets` per core, `toolPayloads` per role, `maxToolDescription`, `maxHookText`, `namedHookTexts`) and measures the texts that `scripts/core-texts.cjs` defines plus the tool and hook texts that `scripts/tool-text-measure.cjs` measures.
Exit 1 on a core over its budget, a core with no budget entry, a budget entry naming no core, a tool description above the fixed 2048-character cap (any `namedToolDescriptions` key is itself a finding), or a hook text above its ceiling; a stale named entry is a finding too. Exit 2 on unusable input. A raise is an edit of the budget file in the same merge request. Option `--repo-root <dir>`.

### SCR-3 — `scripts/core-texts.cjs` is the one definition of which texts count as a core
- **kind:** info

A library required by `check-core-budget.cjs` and `check-core-reads.cjs`, never run on its own. `coreTexts(root)` returns `{label, files, text}` for `universal` (`core/manifesto.md` plus only the part of `core/templates/AGENTS.md` below the template's `---` boundary, the part `bootstrap.sh` seeds into a consumer, never the preamble above it; LF-normalised; the boundary is defined once and shared with `bootstrap.sh`), one entry per execution role and `architect`, the last two taken from a fresh in-memory assembly by `assemble-cores.cjs`, never from the committed file. `repoRootFromArgv` reads `--repo-root`.
Reference documents (workflow, field notes, project patterns, skills read on demand) are deliberately not cores.

### SCR-4 — `scripts/tool-text-measure.cjs` measures the tool payloads, tool descriptions and hook texts that the budget check limits
- **kind:** info

A library of `check-core-budget.cjs`, never run on its own. It loads the tool modules and `policy.cjs` from the measured root without calling any handler, and returns the `tools/list` payload size per role (`served` for the whole registry, one number per role through `permittedToolsFor`), each tool description's length, and the static length of every hook text of at least 100 characters (chains of literals joined with `+` or `.concat`, joined arrays, `+=` accumulations; run-time operands count 0).
It over-includes any long string in a hook and under-includes text assembled by other means (pushed lines, `String.raw`, formatting helpers).

### SCR-5 — `scripts/check-core-reads.cjs` fails when a core tells the role to go and read a file
- **kind:** req

CI job `check-core-reads`; not a cheap-gate step. Scans the texts of `scripts/core-texts.cjs` for five shapes: R1 a read verb followed by a backticked file name, R2 the phrase "Read tool", R3 "before" and a read verb in one sentence, R4 a capitalised imperative "Read it/them/the...", R5 "Check every `...md`".
Every allowed hit is an entry in `scripts/core-read-allowlist.json` with a non-empty reason. Exit 1 on a violation (one `FOUND` per line, naming the rule) or on an allowlist entry that matches nothing; exit 2 on unusable input. Option `--repo-root <dir>`.

### SCR-6 — `scripts/check-contract-coverage.cjs` fails when a REST-reading path of the MCP server has no entry in the contract check
- **kind:** req

CI job `check-contract-coverage` and a cheap-gate step; needs no token or network. It scans every `.cjs` under `tooling/mcp-gitlab/` for a REST GET call site (a `.rest(` call with `method: 'GET'`, `restPaginated(` or `fetchAllPages(`) and requires the reading file's basename to be named in a structural zone of `scripts/contract-check.cjs` (a `violationsFor*` function, a `CONTRACT_POINTS` entry, or the `NOT_COVERED` / `NO_GITLAB_FAKE_TO_COMPARE` lists).
Exit 0 and one `OK` line, or one `FOUND:` line per unaccounted file and exit 1. Options `--scan-dir`, `--contract-check-file`, `--exclusions-file` redirect the inputs.

### SCR-7 — `scripts/check-default-output-paths.cjs` fails when a script defaults its write target into the working tree
- **kind:** req

CI job `check-default-output-paths`; not a cheap-gate step. It scans `tooling/**/*.cjs` and `scripts/**/*.cjs` for an `--out` or `--log` style flag default, or a module-level log directory, that resolves to a relative in-tree path. A usage is safe only when the `DEFAULT_*` identifier is an argument of `path.join`/`path.resolve` whose other argument traces, along every assignment and return edge, to `os.tmpdir()`.
Exit 0 and one `OK` line (plus `NOTE` lines for declared exemptions), or one `FOUND:` line per unsafe default and exit 1. Option `--repo-root <path>`, default the current directory. It does not see shell defaults or a default declared over several lines.

### SCR-8 — `scripts/check-tests-wired.cjs` proves every test file of the shell suite ran in CI by comparing execution markers with the test files
- **kind:** req

CI job `check-tests-wired`, run after the test jobs. Each test file sources the suite's shared helper, which writes an empty marker into `tests/.markers/` when the file starts, and every test job publishes that directory as an artifact. The script compares the two sets and reads no YAML or shell.
A merge-request pipeline runs only the test groups its change can affect; a skipped group publishes an empty `<test>.test.sh.skipped` marker for each test of its list instead, and such a test counts as accounted for (the `OK` line then ends with the skipped count). `FOUND: unwired` names a test file with neither marker (it did not run and its group did not skip it, or its job lacks the artifact declaration); `FOUND: stale_marker` names a marker, run or skipped, without a test file. Exit 0 and one `OK` line when every test file has a marker and none is stale, exit 1 otherwise. Options `--tests-dir`, `--markers-dir`. A wiring mistake gives a false `unwired`, never a false pass.

### SCR-9 — `scripts/check-merge-gate-legs.cjs` compares the merge-gate record in `project_params.md` with the live project settings
- **kind:** req

CI job `check-merge-gate-legs` on the token `CONTRACT_CHECK_TOKEN`; read-only. It parses only the fenced `merge-gate-legs` JSON block of `project_params.md` and compares it with `GET /projects/:id` (merge method, squash option, remove-source-branch, pipeline and discussion gates, default branch) and `GET /projects/:id/protected_tags`. A leg the credential cannot read is printed as `NOT_COVERED` and never fails the run. It runs its offline self-test first and halts if the predicate fails a seeded divergence.
Exit 0 when all readable legs match; 1 on self-test failure, a missing `GITLAB_TOKEN` or a real divergence; 2 on a usage, parse or unrecognised transport error. `--self-test-only` makes no network call. Options `--host`, `--project`, `--project-params`.

### SCR-10 — `scripts/contract-check.cjs` compares the MCP server's response-shape assumptions with the live GitLab instance
- **kind:** req

CI job `contract-check` on the token `CONTRACT_CHECK_TOKEN` (`GITLAB_TOKEN`, `read_api`, never on the command line). Offline self-test first: each assertion function must flag a seeded copy of the REST-word state defect (`state: 'opened'` in a GraphQL-shaped node) and accept a good fixture, else it halts before any network call. Live mode then issues GET or read-only GraphQL calls against items the tracker already holds and checks response shape and value vocabulary, never behaviour. It prints every uncovered stub endpoint (`NOT_COVERED`).
Exit 0 when the self-test passes and every contract point is clean; non-zero on a broken self-test, a shape or vocabulary mismatch, or a failed live call. Options `--self-test-only`, `--host`, `--project`.

### SCR-11 — `scripts/publish-release.sh` publishes a release tag as one snapshot commit to the public mirror
- **kind:** req

Runs only in CI job `publish-release` on a `vX.Y.Z` tag pipeline of project 3 (also by hand against a published tag with `TAG`, `COMMIT_SHA`, `PRIVATE_PROJECT_ID`, `PRIVATE_API_TOKEN`). Builds one synthetic commit with the tag's full tree, tags it, pushes commit and tag to the public `master` with `PUBLIC_PUBLISH_TOKEN`, sets the default branch, creates or reuses the public Release (description from this project's own Release for the tag, else the tag message) and attaches the rendered `install.sh`.
Idempotent: an existing public tag makes the publish a no-op and an attached asset is not uploaded twice. A missing required variable (`PUBLIC_PUBLISH_TOKEN`, the tag, the commit sha, the API base) exits 1 with bash's own `:?` message; a missing private credential, an unreachable private API or an unexpected HTTP status exits 1 with a `publish-release: FAILED` line. It never prints a token.

### SCR-12 — `scripts/install.sh.in` is a template that refuses to run unrendered and reports every missing prerequisite at once
- **kind:** req
- **depends:** VEN-SYNC-16

What the rendered `install.sh` does is VEN-SYNC-16. The template itself is never run: `publish-release.sh` substitutes `@AGENT_CORE_TAG@`, `@AGENT_CORE_CLONE_URL@` and `@AGENT_CORE_WEB_URL@`. Run unrendered it exits 1 with `ERROR: this is the install.sh TEMPLATE`.
The rendered script lists all missing prerequisites in one pass (git, bash, sha256sum, node stop it; a missing curl only warns). `-h` prints the usage and exits 0; an unknown argument prints the usage and exits 1. Options `--target`, `--layers`, `--source-url`.

### SCR-13 — `scripts/check-ci-proven-tests.sh` keeps the header marker `# ci-proven: real-bootstrap` of a shell test truthful both ways
- **kind:** req
- **depends:** SCR-1, SCR-14

CI job `check-ci-proven-tests` on merge-request pipelines, and the ninth step of `scripts/cheap-gate.sh` (SCR-1); pure POSIX sh and awk, no token and no network. The marker counts only inside the leading comment block of a `tests/*.test.sh` file.
What counts as a real install is SCR-14. Roles do not run a marked test locally: the merge-request pipeline proves it.
`FOUND:` names a file with a real install and no marker (`unmarked real install`) or with the marker and no real install (`marker without a real install`). Exit 0 and a last line `check-ci-proven-tests: OK (<n> marked, <m> files)`, exit 1 on any `FOUND:`, exit 2 on a bad option or a missing directory. Option `--tests-dir`, default `tests`.

### SCR-14 — `scripts/check-ci-proven-tests.sh` detects a real install by one command line that runs `bootstrap.sh` with `--target` and `--tag`
- **kind:** req

A real install is one command line, outside a trailing comment, that runs a `bootstrap.sh` of any path (`$BOOTSTRAP_SH`, `$BOOTSTRAP`, `$REPO_ROOT/bootstrap.sh`, `$ROOT/bootstrap.sh`, `./bootstrap.sh`, a bare `bootstrap.sh`) with `sh` or `bash` (by name or by absolute path such as `/bin/bash`, with or without options) and carries both `--target` and `--tag` and no `--dry-run`.
A refusal or usage probe, a `--dry-run`, reading text out of `bootstrap.sh` and a stub `bootstrap.sh` in a fixture are not installs.
It does NOT detect an install made through a shell function or wrapper defined elsewhere; such a test carries the marker by hand.

### SCR-15 — A Node harness that a `tests/*.test.sh` runs and that stops before its own summary makes that test exit non-zero
- **kind:** req

Applies to every Node harness a `tests/*.test.sh` runs: a standalone `tests/lib/*-cases.cjs` file, a heredoc, a `node -e` string or a generated module. A module that only another file loads has no summary of its own and is covered by the file that loads it. The harness counts as failed from its start and counts as passed only once it has reached its own summary, and a deliberate skip line (a prerequisite such as Playwright or eslint is absent) counts as that summary. Stopping before the summary covers two cases: an await on a promise that never settles while nothing else holds the event loop, and an early natural exit with the remaining checks never run. In both the `.test.sh` ends non-zero, never 0.

### SCR-16 — A CI test group whose `tests/*.test.sh` is red because its Node harness stopped before its summary is red too
- **kind:** req
- **depends:** SCR-15

Consequently, when a `tests/*.test.sh` ends non-zero because its Node harness stopped before its own summary (SCR-15), the CI group that runs that test through `scripts/ci-run-test-group.sh` is red too and does not print its `OK: test group` line. The requirement holds for the whole class of harnesses and every shape, not for one file, and does not depend on the group runner reading anything but the exit status.

### SCR-17 — `scripts/measure-dispatch-cost.cjs` prints the cost of first and later rounds from local transcripts
- **kind:** req

`node scripts/measure-dispatch-cost.cjs <project-dir>...` reads every `agent-<id>.jsonl` at any depth under each named local Claude Code project directory and prints one Markdown table with a column per argument, headed `project 1`, `project 2` and so on in argument order. Project-owned, never vendored; it writes nothing and uses no network.
The table carries no text of a transcript and no path or project name. With no argument, or an argument that is not a directory, the script prints its usage and exits 2; otherwise it exits 0.

### SCR-18 — The rows of the cost table and how each is computed
- **kind:** req
- **depends:** REP-TOKEN-23, SCR-17

Rounds are those of REP-TOKEN-23. A request (one message id, its largest output) costs input + 0.1 × cache read + 2 × cache write + 5 × output; a round's history is input + cache read + cache write of its first request. Rows: all rounds (count; cost); later rounds' share of that cost; the share of later rounds starting above 400k; Coder median cost of a first round; of a later round done fresh, merge-only ones left out; of a resumed round starting at 100k to 200k, 200k to 400k, above 400k; Coder median cost of one call (round cost ÷ requests), resumed rounds below 100k and above 400k; merge-only median cost and count over all four roles, fresh, then resumed.
A band includes its lower bound; an even median takes the upper value. Costs print in thousands as `k`, shares in whole percent, a cell with no rounds as `-`.
