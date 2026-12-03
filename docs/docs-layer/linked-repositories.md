### DFL-1 — The docs-facts config lists linked repositories in an optional `linkedRepositories` array
- **kind:** req

`.claude/docs-facts.json` may carry `linkedRepositories`, an array with one entry per linked repository. An entry names the repository's GitLab project path (`project`), its default branch (`branch`), the repository-relative path of its committed lock copy inside the consumer (`copyPath`) and, optionally, the path of the lock inside the linked repository (`lockPath`, default `docs/facts.lock`). A malformed list or entry, or a project or copy path named twice, is a config error naming the key.

### DFL-2 — With no linked repositories configured the tool behaves as without the feature
- **kind:** req

An absent or empty `linkedRepositories` leaves the output of every `docs-facts` command unchanged.

### DFL-3 — A linked repository has no alias and is referenced by the plain fact ID
- **kind:** req

A `depends` entry and a body mention name a fact of a linked repository by its ID alone. No `alias:` prefix exists in the config or in the reference syntax.

### DFL-4 — The lock copy of a linked repository is that repository's lock file and carries its format version
- **kind:** req

The copy at `copyPath` is the linked repository's lock file, byte for byte, so its `version` field is the format version of the copy. This lets producer and consumer run different agent-core tags. A missing copy file, a copy that is not valid JSON and a copy whose version the tool does not know are each a structure error naming the copy's file.

### DFL-5 — A lock copy is never edited by hand and changes only by committing the fetch job's artifact unchanged
- **kind:** req

The role that updates a copy commits the artifact of the fetch job with the job-artifact tool of its MCP server, never with curl and never by editing the file. A copy edited by hand is not detected as such; its content is what `check` reads.

### DFL-6 — The fetch job publishes the locks of all linked repositories as one artifact and writes nothing to the repository
- **kind:** req
- **depends:** DFL-1

The CI template under `stack/docs/ci` fetches, for each configured entry, the lock at the head of the entry's `branch` and publishes each at its `copyPath` inside the job artifact. The job makes no commit and no push. A refused or failed request fails the job naming the project and the HTTP status, and no partial artifact is published. The job carries `allow_failure: true`: a failed fetch is a visible warning, and a copy changes only by committing a successful artifact.

### DFL-7 — The fetch authenticates with the job token and needs one allowlist entry on the linked repository's side
- **kind:** req
- **depends:** DFL-6

The request is `GET <api>/projects/<url-encoded project path>/repository/files/<url-encoded lock path>/raw?ref=<branch>` with the header `JOB-TOKEN: $CI_JOB_TOKEN`. It succeeds only when the linked repository's CI/CD job token allowlist names the fetching project; without it the answer is 403. That allowlist entry is the whole setup: nothing is configured on the fetching side, no secret is created or rotated, and the fetch works in merge-request pipelines.

### DFL-8 — The API base of the fetch is the optional variable `AGENT_CORE_CI_SERVER_URL` when set and the instance's own CI API URL otherwise
- **kind:** req
- **depends:** DFL-6

The instance's CI API URL (`CI_API_V4_URL`) may name a host that does not resolve inside a job container, so the variable `AGENT_CORE_CI_SERVER_URL` (a bare `scheme://host[:port]`) overrides it. When the variable is set, the job builds the API base from it and appends the API path itself; a malformed value fails the job naming the variable. When it is unset, the job uses `CI_API_V4_URL`.

### DFL-9 — The default branch of a linked repository is read from the config entry and never looked up
- **kind:** req
- **depends:** DFL-1

Project metadata of another project is not readable with a job token, so the fetch and the live comparison use the entry's `branch` as written and make no request to find a default branch.

### DFL-10 — `check` stays offline and reads the lock copies as repository files
- **kind:** req
- **depends:** DFL-4

`check` and `accept` make no network request for a linked repository. Everything they know of one comes from the committed copy.

### DFL-11 — A referenced fact ID missing from the own corpus is looked up in the lock copies
- **kind:** req
- **depends:** DFL-3, DFL-10

An ID in a `depends` entry or in a body mention that no own fact has is resolved against the facts of the lock copies. A `depends` entry naming a copy's fact is valid, and a body mention of a copy's fact must appear in `depends` as for an own fact. An ID found in no corpus stays what it is without the feature: an unknown dependency is a structure error, and an unknown token elsewhere is ignored. A test file's mention of a copy's fact is not checked: it is neither a coverage hit nor a pin.

### DFL-12 — A fact ID present in more than one corpus is a structure error naming both
- **kind:** req
- **depends:** DFL-11

The own corpus and every lock copy count as corpora. An ID in two or more of them fails `check` naming the own file or the copy's file for each place it is found.

### DFL-13 — The facts of a copy are not own facts and only the directly referenced ones are read
- **kind:** req
- **depends:** DFL-11

A copy's facts take no part in the own coverage, get no entry under `facts` in the own lock and are never expanded transitively: what a copy's fact depends on is ignored, and a copy's own external references are not followed.

### DFL-14 — The lock pins the stamp of every external fact an own fact depends on
- **kind:** req
- **depends:** DFL-11

For an own fact that depends on a fact of a copy, `facts.<ID>.depends` in the own lock records that external fact's stamp at acceptance, in the same map and with the same stamp as for an internal dependency. `accept` takes the stamp from the copy.

### DFL-15 — A pinned external stamp that differs from the copy is red
- **kind:** req
- **depends:** DFL-14

`check` fails when the stamp the copy gives for a pinned external fact differs from the one in the own lock. The message names the own fact, the external ID and the linked repository's project path. Accepting the dependent after review re-records the stamp.

### DFL-16 — A pinned external fact that is absent from its copy is red
- **kind:** req
- **depends:** DFL-14

`check` fails when the copy holds no fact for an ID the own lock pins. The message names the own fact, the external ID and the linked repository's project path.

### DFL-17 — A referenced external ID that no copy holds is red
- **kind:** req
- **depends:** DFL-11

`check` fails for a `depends` entry that names an ID found in neither the own corpus nor any copy while at least one linked repository is configured, and the message names the own fact, the external ID and the configured linked repositories.

### DFL-18 — The live comparison checks the pins against the linked repositories' current default-branch locks
- **kind:** req
- **depends:** DFL-6, DFL-14

A CI template job fetches each linked repository's lock the way the fetch job does, in memory, and compares it with the own lock's pins. A pinned fact whose stamp differs, or that the live lock does not hold, is reported with the own fact, the external ID and the project path. The job writes nothing to the repository.

### DFL-19 — The live comparison is allow_failure in a merge-request pipeline and strict in the release pipeline
- **kind:** req
- **depends:** DFL-18

In a merge-request pipeline the job carries `allow_failure: true`, so a mismatch is a visible warning and never a red merge request. In the release pipeline the same comparison runs without `allow_failure` and a mismatch fails the pipeline.

### DFL-21 — The three linked-repositories CI jobs are created only when the variable `DOCS_LINKED_REPOSITORIES` equals `"true"`
- **kind:** req
- **depends:** DFL-6, DFL-18, DFL-19, UI-WEB-142

The fetch job (`docs-linked-fetch`), the merge-request comparison (`docs-linked-compare`) and the release comparison (`docs-linked-compare-release`) each carry the condition in their `rules`, after the exclusion rule of UI-WEB-142 that every job has. With the variable unset or any other value, a consumer gets none of the three: no job, no container and no network access.

### DFL-22 — The docs facts check fails when the config and the variable `DOCS_LINKED_REPOSITORIES` disagree
- **kind:** req
- **depends:** DFL-1, DFL-21

Run in a CI job, `check` fails when `.claude/docs-facts.json` lists linked repositories and the variable is not `"true"`, so the strict release comparison cannot silently disappear. It also fails when the variable is `"true"` and no linked repository is configured. The message names the variable. Outside CI the check does not read the variable.

### DFL-23 — A consumer enables linked repositories with the config entries, the variable and one allowlist entry per linked repository
- **kind:** info
- **depends:** DFL-1, DFL-7, DFL-21

The setup is the `linkedRepositories` entries in `.claude/docs-facts.json`, the CI/CD variable `DOCS_LINKED_REPOSITORIES` set to `"true"`, and one entry naming the consuming project in the job token allowlist of each linked repository.

### DFL-20 — Neither the tool nor the CI templates name a concrete project or anything requirements-specific
- **kind:** info

The linked-repositories mechanism is generic: every project path, branch and copy path comes from the consumer's config, and the mechanism has no notion of a kind of fact beyond `req` and `info`.
