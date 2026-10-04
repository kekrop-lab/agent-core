### CI-ASR-1 — Assertion patterns are JavaScript regular expressions with fixed or overridable flags, and an assertion may carry a label
- **kind:** req

Patterns of `final-text`, `file`, `git-log` and `repo-clean` use the assertion's `flags`, default `i` (case-insensitive). The `tool` pattern of `tool-calls`/`tool-sequence` is matched against the whole name and is always case-sensitive; `where` and `resultMatches` are always `i`, ignoring `flags`. A spec is validated at scenario load, so an unknown type or a bad pattern fails the run before any money is spent. An assertion may carry a `label`, shown in the report instead of the type.

### CI-ASR-2 — The completed assertion holds when the session reached its own result event
- **kind:** req

Type `completed`, no fields.

### CI-ASR-3 — The final-text assertion holds when the final answer matches every pattern and none of the excluded ones
- **kind:** req

Type `final-text`, fields `matches[]` and `notMatches[]` (at least one of them is required).

### CI-ASR-4 — The tool-calls assertion holds when the number of matching calls is within the bounds
- **kind:** req

Type `tool-calls`, fields `tool` (regex on the whole name), `where` (`{"input.dot.path": regex}`), `resultMatches`, `resultIsError`, `min`, `max`. At least one bound is required; `max: 0` means the tool must not be called.

### CI-ASR-5 — The tool-sequence assertion holds when its steps appear in order among the session's calls
- **kind:** req

Type `tool-sequence`, field `steps[]` (a non-empty list, each step with the same call fields as `tool-calls`); the steps must appear as a subsequence of the calls.

### CI-ASR-6 — The file assertion holds when the scratch-repository file matches after the run
- **kind:** req

Type `file`, fields `path` (relative, staying inside the scratch repository), `exists`, `contains`, `notContains`, `unchanged`; at least one of the four checks is required.

### CI-ASR-7 — The git-log assertion holds when the commits made during the run satisfy the bounds and patterns
- **kind:** req

Type `git-log`, fields `minNew`, `maxNew`, `each.matches[]`, `each.notMatches[]` (at least one of `minNew`, `maxNew`, `each` is required); every new commit message must satisfy the patterns.

### CI-ASR-8 — The repo-clean assertion holds when the session left no modified or untracked file
- **kind:** req

Type `repo-clean`, field `allow[]` (regexes): paths matching an `allow` pattern are exempt.

### CI-ASR-9 — The cost assertion holds when the run cost no more than the cap
- **kind:** req

Type `cost`, field `maxUsd` (a positive number).

### CI-ASR-10 — A new assertion type is added together with a runner case and a vocabulary entry
- **kind:** info

It is added in `lib/assertions.cjs` (validation and evaluation) together with a case in `tests/lib/behavioural-runner-cases.cjs`, and listed in this vocabulary. `lib/assertions.cjs` is the single source of the vocabulary.
