### REQ-XR-1 — The package location may name a linked repository through `requirements.linked`
- **kind:** req
- **depends:** REQ-CHK-1, REQ-XR-3, DFL-1

The object `requirements` may carry the key `linked` in place of `path`: a string equal to the `project` of one entry of `linkedRepositories`. Exactly one of `path` and `linked` is allowed.
Both keys, a `linked` that is not a string, and a `linked` that names no configured entry are config errors naming the key.
With `linked` the requirements are the facts of that entry's lock copy (REQ-XR-3), and the repository itself holds implementation facts only.

### REQ-XR-2 — A lock with `requirements.path` lists its requirement IDs in the key `requirementIds`
- **kind:** req
- **depends:** REQ-CHK-9, REQ-CHK-2, REQ-CHK-1

The lock has the optional top-level key `requirementIds`, the sorted array of the IDs of the facts under the package path. A repository that reads this repository's lock copy learns from it which facts are requirements, because a lock records no file paths.
`init` and every `accept` rewrite it, and `check` fails naming the key when it differs from the IDs under the package path; `accept` or `init` clears the failure.
The key is written only where `requirements.path` is set, and a lock with the key where it is not set is malformed.

### REQ-XR-3 — With `requirements.linked`, a requirement is a fact of the copy whose ID is in the copy's `requirementIds`
- **kind:** req
- **depends:** REQ-XR-1, REQ-XR-2, REQ-CHK-3, REQ-CHK-5, DFL-11

A copy without `requirementIds`, and a copy whose `requirementIds` names an ID its facts do not hold, are structure errors naming the copy's file.
A fact of the copy that is not listed there is an implementation fact of the other repository and is no requirement.
The copy carries no `status` (REQ-CHK-5), so the draft or approved state of a requirement plays no part in the implementing repository.

### REQ-XR-4 — An `implements` name is resolved in the requirements of the copy and pinned with the copy's stamp
- **kind:** req
- **depends:** REQ-XR-3, REQ-CHK-6, REQ-CHK-7, REQ-CHK-8, REQ-CHK-9, REQ-CHK-10

With `requirements.linked`, the name in an `implements` line is looked up among the requirements of the copy by its plain ID. A name that is an own fact, a fact of the copy that is no requirement, or no fact of the copy fails `check` naming the file, the name and the linked repository's project path.
The lock pins the stamp the copy gives, under `requirementPins`, and `accept` of a fact of the file re-records it from the copy.
The rules of the line itself and the rule that a file with a `req` fact needs the line apply as without `linked`.

### REQ-XR-5 — A pinned requirement stamp that differs from the copy's is red
- **kind:** req
- **depends:** REQ-XR-4, REQ-CHK-12

With `requirements.linked`, `check` fails when the stamp the copy gives for a requirement named by a file differs from the one pinned for that file. The message names the file, the requirement and the linked repository's project path.
Accepting a fact of the file after review re-records the pin.

### REQ-XR-6 — A pinned requirement that is absent from the copy is red
- **kind:** req
- **depends:** REQ-XR-4, REQ-CHK-7

With `requirements.linked`, `check` fails when a file names or pins a requirement that the copy does not list in `requirementIds`. The message names the file, the requirement and the linked repository's project path, and says the requirement is gone when the lock still pins it.

### REQ-XR-7 — A test file that references a requirement of the copy is red
- **kind:** req
- **depends:** REQ-XR-3, REQ-CHK-13, DFL-11

With `requirements.linked`, a test file that contains the ID of a requirement of the copy as a whole token fails `check`, naming the test file and the requirement. This differs from a fact of a copy that is no requirement, whose mention in a test is not checked.

### REQ-XR-8 — `check` of the implementing repository raises no debt line and no failure for a requirement that no file names; its share is checked when its Issue closes
- **kind:** req
- **depends:** REQ-XR-3, REQ-XR-15, REQ-CHK-14, REQ-CHK-20, MCP-WI-26

With `requirements.linked`, `check` neither fails nor prints the debt line of REQ-CHK-20 for an approved requirement that no file names (REQ-CHK-14), since the copy carries no status. The package repository counts that requirement in its own debt line (REQ-XR-15).
The implementing repository does check its own share, but not in `check`: its `item_close` on an Issue that lists the requirement refuses while no `implements` line of the repository names it (MCP-WI-26).

### REQ-XR-27 — The using section states how a package in another repository is named, pinned and updated
- **kind:** req
- **depends:** REQ-LAY-8, REQ-XR-1, REQ-XR-4, REQ-XR-5, REQ-XR-7, DFL-1, DFL-5, DFL-7

The section for a repository that implements requirements states: a package in another repository is named by `requirements.linked`, a linked repository (DFL-1); the `implements` names are looked up in that repository's lock copy and pinned from it; the copy is updated only by committing the unchanged artifact of the fetch job with the job-artifact tool and never by hand; when a pin differs after an update, the file is reviewed against the requirement and then accepted; a test never references a requirement.
It also states that the package repository keeps a lock copy of this repository too, refreshed the same way there, and that each of the two repositories names the other in its job token allowlist.

### REQ-XR-28 — The adoption baseline works with `requirements.linked` as with a local package
- **kind:** req
- **depends:** REQ-XR-1, REQ-XR-4, REQ-BASE-1, REQ-BASE-4, REQ-BASE-6, REQ-CHK-8

`requirements.baseline` may be set together with `requirements.linked`. The baseline, the command that records it, the exemption of a listed file from the missing-`implements:` failure of REQ-CHK-8 and REQ-XR-4, the count line, the stale-entry failure and the shrink-only comparison against the base apply as for a repository with `requirements.path`. No rule of the baseline reads the package path, since a repository with `linked` holds implementation facts only.
