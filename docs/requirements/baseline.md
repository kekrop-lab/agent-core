### REQ-BASE-1 — The baseline location is the config key `requirements.baseline`
- **kind:** req
- **depends:** REQ-CHK-1

The object `requirements` of `.claude/docs-facts.json` may carry the key `baseline`, the repo-root-relative path of the baseline file.
A `baseline` that is not a non-empty string, names an existing directory, lies under the package path (only where the package is local, `requirements.path`) or names a governed file is a config error naming the key.
The key may be set while the file does not exist: a missing file is an empty baseline.
Without the key there is no baseline: nothing is exempt, no count is reported and the command of the next fact refuses, naming the key.

### REQ-BASE-2 — The command `baseline` records the baseline once
- **kind:** req
- **depends:** REQ-BASE-1, REQ-CHK-8

`docs-facts.cjs baseline` writes the baseline file with exactly the implementation fact files that hold at least one `req` fact and no `implements:` line.
It refuses, changing nothing, when the file already exists, so a baseline is recorded once at adoption and an entry is never added afterwards by the tool.
The file is never written by hand.

### REQ-BASE-3 — The baseline file is a sorted list of file paths and is not in the lock
- **kind:** req
- **depends:** REQ-BASE-1

The file is one JSON object with the single key `files`, an array of repo-root-relative paths without duplicates in byte order, written with 2-space indent and one trailing line break.
A file that is not JSON of this shape, has another key or holds a duplicate entry fails `check` naming the key `requirements.baseline`.
The baseline is not recorded in the lock, and `accept` and `init` neither read nor write it.

### REQ-BASE-4 — A file in the baseline is exempt and the number of entries is reported
- **kind:** req
- **depends:** REQ-BASE-3

An implementation fact file listed in the baseline does not fail `check` for holding a `req` fact without an `implements:` line.
With `requirements.baseline` set, `check` prints one line with the number of entries the baseline holds, also when it is zero.
The rules of the `implements:` line, the name check and the pins apply to a listed file that carries a line.

### REQ-BASE-5 — A stale baseline entry fails `check`
- **kind:** req
- **depends:** REQ-BASE-3

An entry that names no implementation fact file of the corpus, or a file that now carries an `implements:` line, fails `check`, and the message names the entry and says it is to be removed from the baseline.
The entry is removed by editing the file; removing an entry is the only change of the file after it is recorded.

### REQ-BASE-6 — A baseline entry that the base baseline lacks fails `check`
- **kind:** req
- **depends:** REQ-BASE-3, REQ-BASE-11

`check` reads `.claude/docs-facts.json` at the base commit of the comparison (REQ-BASE-11).
When that config names `requirements.baseline`, the head baseline is compared with the file at the path the base config names, not the head path; a missing file there is an empty baseline, so every head entry is growth. `check` fails naming each entry that the base lacks.
Changing the configured path therefore never resets the baseline.
Nothing is compared only when the base config has no `requirements.baseline` key, or no config file: that is the commit that records the baseline.
The comparison reads git only and calls no tracker.

### REQ-BASE-9 — A base that cannot be read fails the comparison closed in a merge-request pipeline
- **kind:** req
- **depends:** REQ-BASE-6, REQ-BASE-11

In a CI job of a merge-request pipeline (REQ-BASE-11), a base commit that is not in the clone, a config at the base that cannot be read or parsed, or a baseline file at the base path that cannot be read fails `check`; when the commit is not in the clone, the message names the variable `CI_MERGE_REQUEST_DIFF_BASE_SHA` and says that enough history has to be fetched.
Outside a merge-request pipeline the comparison is skipped in those cases and `check` prints one line saying it did not run; that line is not a failure.
A base that is resolved and has no config file, or a config without the key, is not a read failure (REQ-BASE-6).

### REQ-BASE-7 — A file outside the baseline is never exempt
- **kind:** req
- **depends:** REQ-BASE-4, REQ-BASE-6

An implementation fact file with a `req` fact and no `implements:` line that the baseline does not list fails `check`, whenever the file was created and whether or not a baseline exists.
An entry added for such a file after the recording fails by the base comparison.

### REQ-BASE-8 — The using section states the adoption flow
- **kind:** req
- **depends:** REQ-LAY-8, REQ-BASE-2, REQ-BASE-4, REQ-BASE-5, REQ-BASE-6, REQ-BASE-7

The section for a repository that implements requirements states: an existing project records its baseline once with the command `baseline` after setting `requirements.baseline`; the listed files are not red and their number is a debt shown by `check`; the list only shrinks.
Requirements are written for new features. When a Task touches a listed file, the file gets an `implements:` line and its entry is removed; a Task may also link old areas on purpose.
Nothing requires requirements for the whole existing corpus, and a new file without `implements` is never added to the list.

### REQ-BASE-10 — The using section states the CI setup of the base comparison
- **kind:** req
- **depends:** REQ-LAY-8, REQ-BASE-9, REQ-BASE-11

The section for a repository that implements requirements states that the vendored `docs-facts-check` job resolves the base of the comparison itself when `requirements.baseline` is set (REQ-BASE-11): only then it installs git and makes the history deep enough for the base commit.
The consumer configures nothing for CI: it fetches no branch and sets no `baseRef` for the job.
Without the key the job installs no git and fetches nothing.

### REQ-BASE-11 — The base commit of the comparison in a merge-request pipeline is the diff base of the merge request
- **kind:** req
- **depends:** REQ-BASE-3

In a CI job (the environment variable `CI` is set and not empty) where `CI_MERGE_REQUEST_DIFF_BASE_SHA` is set and not empty (a merge-request pipeline), the base commit of the comparison is that commit itself: no merge base with a target-branch ref is computed, and the `baseRef` key of the config is not read for the comparison, so a merge request cannot move its own base.
When that commit is not in the clone, `check` fails naming the variable and saying that enough history has to be fetched.
In any other CI job (no such variable) the comparison does not run: `check` prints one line saying it did not run and does not fail.
Outside a CI job the base commit is the merge base of `baseRef` and `HEAD`, the version `impact` uses; when it cannot be resolved the comparison is skipped with one printed line.
