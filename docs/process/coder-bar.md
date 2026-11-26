### PROC-CODER-1 — New or changed code gets tests for the happy path, every stated error path, every fact branch and the Done-when tests
- **kind:** info
- **depends:** PROC-CODER-4

The Coder's `test-coverage-policy` requires, for new or changed code, a test for the happy path and for every refusal or error path that the Task or its facts state.
It also requires a test for every branch of each new or changed fact, and for the tests that the Task's Done-when or Oracle names.
The legacy exemption stays: adding coverage to untouched existing code is not required.
That exemption does not forbid the own-change scope of PROC-CODER-4.

### PROC-CODER-2 — A Coder test asserts exact values and does not rest on mocks alone
- **kind:** info

A test the Coder writes asserts exact values, not bounds.
No test has only assertions on mocks.

### PROC-CODER-3 — A test that references a fact ID fails on an implementation that violates that fact
- **kind:** info

A test that references a fact ID must fail on an implementation that violates that fact.

### PROC-CODER-4 — The Coder may update what its own change made false
- **kind:** info

Within the Task's own change, the Coder's `scope` allows updating what that change made false: doc comments, and boundary or architecture tests (for example ArchUnit) of the modules the change touches.
The scope still forbids unrelated refactoring and fixing a pre-existing defect elsewhere; such a defect stays a `Follow-up:` line.

### PROC-CODER-5 — Before handoff the Coder walks the Reviewer's checklist and the stack's testing rules over its own diff
- **kind:** info

Before `handoff_signal`, the Coder walks `.claude/skills/reviewer/SKILL.md#what-to-check` and the selected stack's testing rules over its own diff.
The step is in the Coder's `handoff` section or in a short section before it.

### PROC-CODER-6 — Before handoff the Coder runs the layer checks and reports their last line
- **kind:** info

Before `handoff_signal`, the Coder runs `sh .claude/tooling/layer-checks.sh` and puts its last line into the final message, next to the gate result line.
A failing check is fixed before handoff.
The exception is a `docs-facts check` stale pin or a needed fact change: it is handed back as a question (Tech-Writer work) and not left for the Reviewer.

### PROC-CODER-7 — With the docs layer, a behaviour the diff implements that no fact of the Task states is handed back
- **kind:** info

With `stack/docs`, before handoff the Coder checks that every behaviour the diff implements is stated by a fact of the Task.
A behaviour that no fact states is handed back as a question.

### PROC-CODER-8 — The Reviewer's checklist has one line: new or changed tests meet the Coder's policy
- **kind:** info
- **depends:** PROC-CODER-1

The Reviewer's `what-to-check` carries exactly one line about test coverage of the Coder's work: new or changed tests in the diff meet the Coder's `test-coverage-policy` (PROC-CODER-1), and a gap is a finding.
The bar itself is written once, in the Coder's policy, and not repeated in the Reviewer text.

### PROC-CODER-9 — With the docs layer the Coder loads the test-coverage and lock-file sections before writing a test that references a fact
- **kind:** info

With `stack/docs`, the Coder's row in the layer's `index.md` also loads `docs-facts.md#test-coverage` and `docs-facts.md#lock-file`, before the Coder writes a test that references a fact.

### PROC-CODER-10 — A fact marker is placed only where the code or test really realises the fact
- **kind:** info

The docs layer's `docs-facts.md` states the marker rules.
An `implements:` marker or a test reference to a fact ID is placed only where the code or the test really realises that fact.
No fact ID appears in a prose comment.
A doc comment never contradicts its fact.
