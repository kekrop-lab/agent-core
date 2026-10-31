### REQ-XR-9 — The package lists its implementing repositories in `requirements.implementers`
- **kind:** req
- **depends:** REQ-CHK-1, REQ-XR-1, DFL-1

The object `requirements` may carry `implementers`, an array with one entry per implementing repository. An entry has a `name` and exactly one of `project` (equal to the `project` of an entry of `linkedRepositories`) and `self` set to `true` (this repository itself).
A name matches `[a-z0-9]+(-[a-z0-9]+)*`. These names are the only names `implemented-by` may use; no other alias exists.
A malformed list or entry, a name, a project or `self` used twice, and `implementers` together with `linked` are config errors naming the key.
The cross-repository checks of the facts below are active exactly when the key is set.

### REQ-XR-10 — Without `implementers` the package behaves as a local package
- **kind:** req
- **depends:** REQ-XR-9, REQ-CHK-14

With the key absent, an `implemented-by` item is a structure error naming the file and the fact, the rule of REQ-CHK-14 applies as written, and the output of every command is the one of a package that has no implementing repositories.

### REQ-XR-11 — A requirement names its implementing repositories in the item `implemented-by`
- **kind:** req
- **depends:** REQ-XR-9, REQ-CHK-4

With `implementers` set, a requirement may have the metadata item `- **implemented-by:** <names>`, a comma-separated list of names from `implementers`, placed after the `status` item with the same one-blank-line rule before the body.
A second item, an item out of position, an empty or duplicated name and a name that `implementers` does not list are structure errors naming the file, the fact and the item. A fact that is not a requirement and carries the item is a structure error as well.

### REQ-XR-12 — An approved requirement names at least one implementing repository, a draft may name none
- **kind:** req
- **depends:** REQ-XR-11

With `implementers` set, an approved requirement without the item `implemented-by` is a structure error naming the file and the fact. A draft requirement may omit the item or carry it.
The package may name itself with the entry that has `self`, and the requirement is then implemented there through the `implements` lines of the package repository's own implementation fact files.

### REQ-XR-13 — The item `implemented-by` is outside the fingerprint, the stamp and the lock
- **kind:** req
- **depends:** REQ-XR-11, REQ-CHK-5

Changing the list neither makes the requirement stale nor changes the pins of the facts that implement it, like the `status` item. The list is not recorded in the lock.

### REQ-XR-14 — The requirements an implementing repository names are read from the `requirementPins` of its lock copy
- **kind:** req
- **depends:** REQ-XR-9, REQ-CHK-9, DFL-4, DFL-10

For an entry with `project`, the requirements it names are the IDs under any file in `requirementPins` of its committed lock copy; no new key is needed, because the implementing repository's own `check` keeps each pin in step with its `implements` lines.
For the entry with `self`, they are the IDs on the `implements` lines of the package repository's own implementation fact files.
A copy without `requirementPins` names nothing. Only the copies of `implementers` entries have their `requirementPins` read; for every other lock copy the key is tolerated and ignored.

### REQ-XR-15 — An approved requirement that an implementing repository named in `implemented-by` does not name is a debt of `check`, not a failure
- **kind:** req
- **depends:** REQ-XR-14, REQ-XR-12, REQ-CHK-14, REQ-CHK-20

`check` of the package does not fail for an approved requirement with a name in its `implemented-by` whose repository does not name the requirement (REQ-XR-14); the requirement counts in the debt line of REQ-CHK-20 until every repository of its `implemented-by` names it.
This replaces the rule of REQ-CHK-14 when `implementers` is set.

### REQ-XR-16 — An approved requirement that a repository not named in `implemented-by` names is red
- **kind:** req
- **depends:** REQ-XR-14, REQ-XR-12

`check` of the package fails for each pair of an approved requirement and an `implementers` entry that names it (REQ-XR-14) while the requirement's `implemented-by` omits the entry's name. The message names the requirement and the implementing repository's name and project path.

### REQ-XR-17 — A draft requirement is never red in the cross-repository coverage
- **kind:** req
- **depends:** REQ-XR-15, REQ-XR-16, REQ-CHK-15

A repository that names a draft requirement, and a draft requirement that a repository named in its `implemented-by` does not name, give no failure.

### REQ-XR-18 — The package sees an implementing repository as of its committed lock copy
- **kind:** info
- **depends:** REQ-XR-14, DFL-5

A change that an implementing repository has merged is invisible to the package until the package repository commits a newer copy of that repository's lock, the unchanged artifact of the fetch job.

### REQ-XR-26 — The writing section states the cross-repository rules of the package
- **kind:** req
- **depends:** REQ-LAY-8, REQ-XR-9, REQ-XR-12, REQ-XR-15, REQ-XR-16, REQ-XR-19, REQ-XR-24, REQ-CHK-20, MCP-WI-22

The section for the repository that keeps the requirements package states: the implementing repositories are listed in `requirements.implementers`, each a linked repository or the package itself, and their names are the only names of `implemented-by`; an approved requirement names at least one and a draft may name none; an approved requirement has to be named by every repository in its `implemented-by` and by no other, a missing name being only a debt line of `check` (REQ-CHK-20) and the obligation being enforced when each repository closes its feature Issue (MCP-WI-22); a merge request that changes an approved requirement has to reference an Issue (`<project path>#<iid>`) in each affected implementing repository, or the job `requirements-change-gate` fails.
