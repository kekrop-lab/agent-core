### MCP-POL-1 — The policy validators return a verdict object that names the rule, and the finite sets are closed enums
- **kind:** req
- **depends:** MCP-POL-9

Every validator in `policy.cjs` returns an object with `ok` and the `rule` that fired, never a bare boolean. A refusal over a finite set also names the allowed values.
The work-item type is exactly `Issue` or `Task` (a refusal for `Epic` names `["Issue","Task"]`). The `kind::` set is `chore`, `feature`, `bug`, `change` (MCP-POL-9); `constraint` is refused.
A model is a closed family plus a free, non-empty exact id: a known family with a new exact id is accepted, so a new model release never changes the enum; an unknown family is refused.

### MCP-POL-2 — The Task status graph admits one entry state, the declared edges, a park that resumes only to its origin, and a removal-based close
- **kind:** req

A Task's first status label must be `status::backlog`; a first label of `status::impl` is refused. From `status::backlog` the legal targets are `status::planning` and `status::ready`; any other target such as `status::review` is refused and the refusal's `allowed` list names those two.
Any in-flight stage may park at `status::awaiting-answer`. A resume is accepted only back to the exact `parkedFrom` stage: another target, or no `parkedFrom` supplied, is refused.
Closing removes the status label (target none) and is accepted from a real stage such as `status::review`.
A `from` that names no state of the graph (`status::bogus-typo`) is refused with rule `status-transition`, including on the close and the park branches, which do not otherwise inspect `from`.

### MCP-POL-3 — The Issue status graph is linear, enters at `issue::backlog`, and has no removal-based close
- **kind:** req
- **depends:** MCP-STAT-19

An Issue enters only at `issue::backlog`; entering at `issue::planned` is refused. `issue::backlog` to `issue::planned` is legal at the policy level and `issue::planned` back to `issue::backlog` is refused. The edge into `issue::planned` also needs an open child Task of the Issue, which `status_transition` enforces (MCP-STAT-19).
`issue::resolved` is the terminal label, reached and kept, so a close by removing the label (target none) is refused.

### MCP-POL-4 — A full label set must carry exactly one status, one repo and one kind label
- **kind:** req

For a Task the families are `status::`, `repo::` and `kind::`; an Issue uses `issue::` in place of `status::`. A well-formed set such as `status::impl`, `repo::agent-core`, `kind::chore` is accepted.
A set with two status labels is refused, and the refusal lists each violated rule by name (`exactly-one-status`; the other rules are `exactly-one-repo` and `exactly-one-kind`).

### MCP-POL-5 — Tag and branch names are checked against fixed default patterns
- **kind:** req

A final release tag is `vX.Y.Z` (`v1.2.3` accepted, `1.2.3` refused). A task branch is `task/<iid>-<slug>` with a lower-case hyphenated slug (`feature/...` refused). A release branch is `chore/release-vX.Y.Z` and a re-vendor branch is `chore/agent-core-vX.Y.Z`; each without the `v` is refused.

### MCP-POL-6 — One shared branch-name validator tries the task, release and re-vendor patterns, then the project's declared extras
- **kind:** req

`validateBranchName`, which `branch_create` and `mr_create` both call, tries in order `task-branch`, `release-branch`, `re-vendor-branch`, then each `naming["extra-branches"]` regex source. A success names the pattern that matched (`task-branch`, `release-branch`, `re-vendor-branch`, `extra-branch[0]`).
With nothing declared, the same name that an extra pattern would accept is refused. A refusal enumerates every pattern tried, label and source, so the caller sees what the project accepts. A name matching none (`totally-not-a-conventional-branch`) is refused.

### MCP-POL-7 — A depends-on list is a fenced `kekrop-depends-on/1` block of compact JSON, written explicitly even when empty
- **kind:** req

The fenced block's info string is the schema tag `kekrop-depends-on/1` and its body is one line of compact JSON array; an empty list is serialized as `[]`, never omitted. An entry is `{link, kind}` with `kind` of `task`, `issue` or `external`.
An internal `task` or `issue` link is a positive integer iid (a negative one is refused); an `external` link is a non-empty string that is only shape-checked, never resolved.
Parsing text that holds no such block is a refusal, never read as "none". Serialize then parse returns the same entries, internal and external.

### MCP-POL-8 — A description renders from a summary, its language, an English body and the depends-on block, and parses back to the same parts
- **kind:** req
- **depends:** MCP-POL-10

All of `summary`, `summaryLanguage` and `english` are required. For a non-English language the text is `**RU:** <summary>`, a blank line, `---`, a blank line, the English body, then the depends-on block; parsing returns the same parts, a non-ASCII summary and the language included.
For `summaryLanguage` `en` there is no header block, only the plain body and the depends-on block, and rendering refuses when `summary` differs from `english`, because one body cannot carry two English texts.
A Task description may carry one more block after the depends-on block, the Facts block of MCP-POL-10; rendering and parsing keep it, or its absence, unchanged.

### MCP-POL-10 — A Task's Facts field is a fenced `kekrop-facts/1` block of compact JSON, and an absent field is told apart from an explicit empty one
- **kind:** req

The fenced block's info string is the schema tag `kekrop-facts/1` and its body is one line of compact JSON array of fact IDs, each a non-empty string; it follows the depends-on block. The parsed field has three states: absent (no such block in the description; reported as `null`, never as `[]`), explicitly empty (`[]`) and a list of IDs. Parsing never fabricates a value: text without the block yields absent, not empty, and an entry that is not a non-empty string is a refusal. Unlike depends-on, an absent block is not a refusal, because no existing description carries the field. Serialize then parse returns the same list in the same order; the parser never drops or reorders an ID. The parser is an exported function of `tools/lib/`, so the merge gate reuses it rather than re-reading the text.

### MCP-POL-11 — An Issue's requirement field is a fenced `kekrop-requirements/1` block of compact JSON, and an absent field is told apart from an explicit empty one
- **kind:** req
- **depends:** MCP-POL-10

The Issue's English body may carry one fenced block whose info string is the schema tag `kekrop-requirements/1` and whose body is one line of compact JSON array of requirement IDs, each a non-empty string. The parsed field has three states, as in MCP-POL-10: absent (no such block; reported as `null`, never as `[]`), explicitly empty (`[]`, "this Issue delivers no requirement") and a list of IDs. Parsing never fabricates a value, and an entry that is not a non-empty string is a refusal. Serialize then parse returns the same list in the same order. The parser is an exported function of `tools/lib/`, so `item_close` and the Issue tools share one reading of the text.

### MCP-POL-9 — `change` is a portable kind: provisioned and accepted in every project, with or without the docs layer
- **kind:** req
- **depends:** VEN-KIND-8, VEN-KIND-9

`kind::change` joins `chore`, `feature` and `bug` as the four core kinds, which every project accepts; a selected layer may add kinds to the accepted set (VEN-KIND-8). `labels_ensure` creates `kind::change` when absent (a project that already has the other kind labels gets just this one), and `work_item_create`, `work_item_update` and `sibling_issue_create` accept `kind: "change"`; their parameter descriptions list the accepted set, the four core kinds included. None of this depends on `.claude/docs-facts.json`: the same call succeeds in a project without the docs layer. A kind outside the accepted set is refused as VEN-KIND-9 states.
The label itself carries no rule beyond the set: how a `change` Task is routed and gated under the docs layer is defined elsewhere, not by this fact.
