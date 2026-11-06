### REQ-CHK-1 — The package location is the config key `requirements.path` or `requirements.linked`
- **kind:** req
- **depends:** REQ-LAY-1, REQ-XR-1, REQ-XR-3, REQ-XR-8, REQ-XR-9

`.claude/docs-facts.json` may carry the object `requirements` with the key `path`, a repo-root-relative directory that is a `docsPaths` directory or lies inside one.
A `path` that is not a string, names no existing directory or lies outside every `docsPaths` directory is a config error naming the key.
An object `requirements` with neither `path` nor `linked` and an unknown key inside it are config errors too; the keys `linked` and `implementers` are those of REQ-XR-1 and REQ-XR-9.
The requirements check of the facts below is active exactly when `path` or `linked` is set; with `linked` only the facts on the implementing side apply, as REQ-XR-3 to REQ-XR-8 state.

### REQ-CHK-2 — Without `requirements.path` and `requirements.linked` the tool behaves as without the layer
- **kind:** req
- **depends:** REQ-CHK-1

With both keys absent, every `docs-facts` command gives the output and the exit status it gives for a corpus that has no requirements package. A file-level `implements:` line is then ordinary text before the first fact heading, a parser violation as for any other text there, and a lock with the key `requirementPins` is malformed.

### REQ-CHK-3 — A fact under the package path is a requirement and every other fact is an implementation fact
- **kind:** req
- **depends:** REQ-CHK-1

The kind of a fact follows from the file that holds it: a file under the package path, recursively, holds requirements, and any other governed file holds implementation facts.
No field of a fact decides it.
The `kind` of a requirement is still `req` or `info` as in every fact, and says nothing about whether it is a requirement.

### REQ-CHK-4 — Every requirement carries a status, `draft` or `approved`
- **kind:** req
- **depends:** REQ-CHK-3

A requirement has the metadata item `- **status:** <draft|approved>`, placed after the `kind`, `depends` and `assets` items of the fact, with the same one-blank-line rule before the body.
A requirement without the item, a second item, an item out of position and a value other than the two words are structure errors naming the file, the fact and the item.
A fact that is not a requirement and carries the item is a structure error as well.

### REQ-CHK-5 — The status is not part of the fingerprint and of the stamp
- **kind:** req
- **depends:** REQ-CHK-4

The `status` item is outside the fingerprint and the stamp of a requirement, like the title: changing it from one word to the other neither makes the requirement stale nor changes the pins of the facts that implement it.
The status is not recorded in the lock.

### REQ-CHK-6 — An implementation fact file states the requirements it implements in one `implements:` line
- **kind:** req
- **depends:** REQ-CHK-3

The line is `implements: <IDs>`, a comma-separated list of one or more IDs with whitespace around commas ignored, and it is the first non-blank line of the file, before the first fact heading.
An empty list, a malformed or duplicate ID, a second line and a line elsewhere in the file are structure errors naming the file.
A file under the package path that carries the line is a structure error.

### REQ-CHK-7 — A name in `implements` has to be an existing requirement
- **kind:** req
- **depends:** REQ-CHK-6

A name that is an implementation fact, or that is no fact at all, fails `check` naming the file and the name.
The name of a requirement that has been removed fails the same way, and the message says that the requirement is gone when the lock still holds a pin for it.

### REQ-CHK-8 — An implementation fact file with a `req` fact must carry `implements`
- **kind:** req
- **depends:** REQ-CHK-6, REQ-BASE-4

An implementation fact file that holds at least one fact of kind `req` and has no `implements:` line fails `check`, unless the baseline lists it (REQ-BASE-4); the message names the file and one of its `req` facts.
A file whose facts are all `info` needs no line; when it carries one, the rules of the line, the name check and the pins apply to it as to any other file.

### REQ-CHK-9 — The lock pins, per implementation fact file, the stamp of each requirement the file implements
- **kind:** req
- **depends:** REQ-CHK-6

The lock has the optional top-level key `requirementPins`, an object from repo-root-relative file path to an object from requirement ID to the requirement's stamp (its fingerprint and the hashes of its repo-file assets) at the last acceptance of that file. It is written only where `requirements.path` or `requirements.linked` is set, and a file without `implements` has no entry.
The pins are kept apart from `facts.<ID>.depends`, which holds the stamps of facts a fact depends on.

### REQ-CHK-10 — `accept` and `init` write the pins
- **kind:** req
- **depends:** REQ-CHK-9

`init` records the pins of every file that carries `implements`. `accept <ID>` for a fact of such a file re-records that file's pins with the current stamps of the requirements the file names, so a pin is re-recorded after the implementation has been reviewed against the changed requirement.
An `accept` of a requirement writes no pin.

### REQ-CHK-11 — A pin that is absent, not current or orphaned is reported
- **kind:** req
- **depends:** REQ-CHK-9

A file whose `implements` names a requirement the lock does not pin is stale until accepted. A pin of a name that the file does not list, and a pin of a file without an `implements` line, is an orphan cleared by `accept` of a fact of the file or by `init`.
`impact` lists the files whose pins are stale or orphaned, like any stale item.

### REQ-CHK-12 — A pinned stamp that differs from the requirement's current one fails `check`, except in a same-repository package
- **kind:** req
- **depends:** REQ-CHK-9, REQ-CHK-7, REQ-CHK-21

When a requirement named by a file has a current stamp that differs from the one pinned for that file, `check` fails and the message names the file and the requirement; where the package and the implementation are in the same repository the pin is a debt line instead and `check` does not fail for it (REQ-CHK-21). A changed body and a changed repo-file asset of the requirement both differ the stamp.
The failure is cleared by `accept` of a fact of the file after review, not by editing the lock.

### REQ-CHK-13 — A test file that references a requirement directly fails `check`
- **kind:** req
- **depends:** REQ-CHK-3

A requirement is covered through the implementation facts that name it and never by a test. A test file that contains the ID of a requirement as a whole token fails `check`, and the message names the test file and the requirement.
Such a reference is not recorded in the lock.

### REQ-CHK-14 — An approved requirement that no implementation fact file names is a debt of `check`, not a failure
- **kind:** req
- **depends:** REQ-CHK-4, REQ-CHK-6, REQ-XR-15, REQ-CHK-20

A requirement with status `approved` counts as implemented when at least one implementation fact file of the repository lists it in `implements`. Otherwise it counts in the debt line of REQ-CHK-20 and `check` does not fail for it: `approved` records only the owner's decision, and the implementation follows it.
This rule applies without `requirements.implementers`; with it set, REQ-XR-15 takes its place.

### REQ-CHK-20 — `check` prints the number of approved requirements not implemented as the debt line `approved, not implemented: N`
- **kind:** req
- **depends:** REQ-CHK-14, REQ-XR-15, REQ-XR-16, REQ-XR-8, REQ-BASE-4, REQ-CHK-21

Where the package is local (`requirements.path`), `check` prints one line `approved, not implemented: N`, with `N` the number of approved requirements that are not implemented in the sense of REQ-CHK-14, or of REQ-XR-15 with `implementers` (a requirement unnamed by at least one repository of its `implemented-by` counts once). The line is printed also when `N` is zero, like the baseline line of REQ-BASE-4.
The line is a count and never changes the exit status. Every other coverage rule stays a failure: a repository that names a requirement it is not in `implemented-by` of (REQ-XR-16), a stale pin outside the case of REQ-CHK-21, an unknown or removed requirement, a structure error and the change gate.
With `requirements.linked` alone no line is printed, since the copy carries no status (REQ-XR-8).

### REQ-CHK-21 — In a same-repository package, a pin made stale by a requirement edit is a debt line of `check`, not a failure
- **kind:** req
- **depends:** REQ-CHK-12, REQ-CHK-11, REQ-CHK-7, REQ-CHK-10, REQ-CHK-20, REQ-XR-5, REQ-XR-9, REQ-XR-10

The case is `requirements.path` set with `requirements.implementers` either absent or holding an entry with `self: true`: the package and the implementation fact files that pin it are in the same repository. There `check` prints the line `stale pins, debt: N`, with `N` the number of pairs of an implementation fact file and a named requirement whose pinned stamp differs from the requirement's current stamp (REQ-CHK-12). The line is printed also when `N` is zero, and it is followed by one line `  <file> -> <ID>` per pair, naming the implementation fact file and the requirement ID.
The line never changes the exit status. It lists only a differing stamp: an absent or orphaned pin (REQ-CHK-11), a name that is no requirement or a removed one (REQ-CHK-7) and a changed implementation fact stay failures. `accept` of a fact of the file clears the pair (REQ-CHK-10).
With `requirements.linked` no line is printed and a differing stamp stays a failure (REQ-XR-5).

### REQ-CHK-15 — A draft requirement needs no implementation
- **kind:** req
- **depends:** REQ-CHK-4

A requirement with status `draft` is never reported as unimplemented or uncovered, whether or not a file names it. A file may name a draft requirement, and the name is checked and pinned like any other.

### REQ-CHK-16 — Requirements are not counted by the `req` test coverage
- **kind:** req
- **depends:** REQ-CHK-3

The test coverage of `stack/docs` leaves the facts under the package path out of both the covered and the total count, whatever their `kind`. A corpus whose only `req` facts are requirements has no `req` facts for coverage and passes it.

### REQ-CHK-17 — The writing section states how a requirement is placed and marked
- **kind:** req
- **depends:** REQ-LAY-8, REQ-CHK-1, REQ-CHK-4, REQ-CHK-13, REQ-CHK-15, REQ-CHK-19, REQ-CHK-20, MCP-WI-22

The section for the repository that keeps the requirements package states: the package path is the key `requirements.path`, and every fact under it is a requirement; every requirement has the status `draft` or `approved`; a draft needs no implementation and an approved requirement has to be named by an implementation, an unimplemented one being only a debt line of `check` (REQ-CHK-20) and the obligation being enforced when the feature Issue closes (MCP-WI-22); a test never references a requirement; a repo-file asset of a requirement lies inside the package.

### REQ-CHK-18 — The using section states how an implementation names and pins a requirement
- **kind:** req
- **depends:** REQ-LAY-8, REQ-CHK-6, REQ-CHK-8, REQ-CHK-10, REQ-CHK-12, MCP-WI-22, MCP-WI-26, MCP-WI-28

The section for a repository that implements requirements states: a fact file with a `req` fact carries one `implements:` line and an `info`-only file needs none; the lock pins each named requirement; when a pin differs, the file is reviewed against the requirement and then accepted with `accept`; the tests reference the implementation facts and never a requirement.
It also states that the Issue that delivers a requirement lists it in its requirement field, and that `item_close` on that Issue refuses until an `implements` line on the default branch names the requirement and, when the package is in this repository, no `implements` pin of it is stale there (MCP-WI-22, MCP-WI-26, MCP-WI-28).

### REQ-CHK-19 — A repo-file asset of a requirement has to lie inside the package
- **kind:** req
- **depends:** REQ-CHK-3, REQ-CHK-5, REQ-ANL-16, REQ-ANL-18

An entry of the `assets` item of a requirement that is a repo-root-relative file path and does not resolve to a path inside the directory named by `requirements.path` is a structure error naming the file, the fact and the entry. An entry that is a URL is not judged.
The check makes a requirement whose asset only another role could change impossible: the package is written by the Analyst alone, and the asset is part of the requirement's stamp.
