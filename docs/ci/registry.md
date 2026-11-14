### CI-REG-1 — Every project-owned CI job has exactly one registry entry and every entry names such a job
- **kind:** req

`scripts/check-ci-params-drift.cjs` compares the CI job registry (a JSON array, one object per job) with the jobs `.gitlab-ci.yml` defines outside bootstrap's managed block, in both directions. The managed block is the lines between the begin and end marker lines `bootstrap.sh` writes (each matched as a whole line); a job inside it needs no entry and is never reported as `job_no_entry`. A file without a managed block keeps every job in scope. A job outside the block without an entry is `job_no_entry`, an entry naming no real job is `entry_no_job`, an entry naming a managed-block job is `entry_managed_job` (the entry must go), a job named twice is `duplicate_entry`.

### CI-REG-2 — Each registry entry declares the job's real stage and image
- **kind:** req

The declared `stage` and `image` must equal the job's real `stage:` and `image:` value exactly (`stage_mismatch`, `image_mismatch`).

### CI-REG-3 — Each registry entry declares the packages its job installs
- **kind:** req

The declared `installs` list must equal, as a set (order is irrelevant), the packages found after any `apk add` or `apk add --no-cache` in the job's real `script:` (`installs_mismatch`). Both a false claim and a missing package are reported by name; `[]` means the job runs no `apk add`.

### CI-REG-4 — Each registry entry declares the job's trigger as one canonical class
- **kind:** req
- **depends:** CI-REG-14

The declared `rules` must equal the class the checker derives from the job's own `rules:`/`when:` block (`rules_mismatch`). Classes: `mr` (every merge-request pipeline), `mr-always` (same, plus `when: always`), `manual` (`when: manual`, no `rules:`), `tag` (the vX.Y.Z tag rule), `tag-or-release-branch` (that tag rule or the chore/release-vX.Y.Z branch rule), `tag-or-release-mr` (that tag rule or a merge-request pipeline whose source branch is `chore/release-vX.Y.Z`), `mr-tag-or-release-branch` (the merge-request rule plus both of those two rules, as the test jobs and `test-selection` declare), `default` (no job-level `rules:`/`when:`), and the three variable-gated classes of CI-REG-14. `default` is claimed only by a job with no `rules:` at all; a job whose rules are gated on a CI/CD variable is never `default`.

### CI-REG-14 — A job whose every rule is gated on the linked-repositories variable has one of three variable-gated classes
- **kind:** req

Every `rules:` entry of such a job starts with the condition `$DOCS_LINKED_REPOSITORIES == "true"` and carries no `when:`, so the job runs only where that variable equals `true`. One class per shape says which pipelines:
- `linked-mr-or-default-branch`: two entries, a merge-request pipeline and a default-branch pipeline (`$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH`).
- `linked-mr-not-release-branch`: one entry, a merge-request pipeline whose source branch does not match `chore/release-vX.Y.Z`.
- `linked-release-checkpoint`: three entries, a push pipeline on a `chore/release-vX.Y.Z` branch, a merge-request pipeline from such a branch, and a `vX.Y.Z` tag pipeline.

Any other entry set, or one with an entry lacking the variable gate, is unrecognized, never one of these classes.

### CI-REG-5 — A job whose trigger shape has no class is reported, never guessed
- **kind:** req
- **depends:** CI-REG-4

A real `rules:` block the checker has no class for is reported by name (`rules_unrecognized`). A new rule shape needs the checker's own vocabulary extended deliberately, not a heuristic stretched to cover it.

### CI-REG-6 — Each registry entry declares the job's script exactly
- **kind:** req

The declared `command` must equal the job's real `script:` list element for element, in order (`command_mismatch`, naming the first differing index and both values). YAML comments are excluded on the real side because they have no effect on what runs; a `- |` literal block scalar is one element holding its dedented text.

### CI-REG-7 — A declared success signature must appear verbatim in the job's script file
- **kind:** req
- **depends:** CI-REG-6

A non-null `successSignature` is the job's clean-run `echo` text. Its exact text must appear byte for byte somewhere in the one script file that `command` names, a script of the shell test suite or a vendored script under `.claude/tooling/` (`signature_missing` otherwise).

### CI-REG-8 — A success signature is declared only for a job that ends in one sh or bash script
- **kind:** req
- **depends:** CI-REG-7

`successSignature` may be non-null only when the last `command` element invokes exactly one `sh`/`bash <script>` (earlier `export`, `apk add`, `git fetch` elements are ignored). A non-null value for any other command shape is refused as a malformed entry (`signature_unsupported_command`); such jobs (loops, multi-line `node scripts/*.cjs`, multi-step publish jobs) declare `null`.

### CI-REG-9 — The drift check reads the declared registry fields and never any prose
- **kind:** req

The registry is the whole of one JSON file; any other text can never move the verdict, and there is no fallback reader. A missing registry file, invalid JSON, or JSON that is not an array is a fatal refusal (exit 2), never a silent "nothing to check". So are malformed managed-block markers in `.gitlab-ci.yml`: a begin line without a following end line, an end line without a preceding begin line, or more than one begin line. The refusal names the problem and never falls back to "every job in scope" or "nothing in scope".

### CI-REG-10 — The drift check reports one line per finding and signals by exit code
- **kind:** req
- **depends:** CI-REG-9

Exit 0 with a single OK line (plus NOTE lines naming what stays trusted) when every job and entry agree; one `FOUND:` line per finding and exit 1 otherwise. A malformed entry is a `malformed_entry` finding (exit 1), not a fatal refusal. Exit 2 only on the fatal problems of CI-REG-9.

### CI-REG-11 — Documentation checked mechanically is declared fields, not prose
- **kind:** info
- **depends:** CI-REG-9

The registry does not classify `apk add` or image mentions in free prose: a classifier over prose is always bypassable (unclosed parenthesis, negated trigger phrase, a live claim hidden in a disclaimer). A document checked by a script is made of checkable facts. Pointers to why a job exists live outside the registry because nothing checks them.

### CI-REG-12 — The drift check leaves some job properties trusted and unverified
- **kind:** info

Not verified: the jobs inside bootstrap's managed block (the byte-for-byte `instructions-drift` job guards that vendored content, so the registry holds project-owned jobs only); any clean-success text of a job declaring `successSignature: null`; every `.gitlab-ci.yml` key outside the registry schema (`variables:`, `artifacts:`, `interruptible:`, `needs:`/`dependencies:`, job order, stage order); whether a declared `command` is itself correct, since registry and pipeline are only shown to agree; and where in the signature's source file the text sits (not whether it is in an `echo` or on the clean-run path).

### CI-REG-13 — The registry is project-owned and read by no role or consumer
- **kind:** info

It is not vendored and not drift-guarded by the instructions-drift job. Only the drift checker parses it; no role reads it as prose and no vendored tool in a consumer reads it.
