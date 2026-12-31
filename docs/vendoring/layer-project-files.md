### VEN-PFILE-1 — A layer declares the project-owned files it asks the consumer to create in the `projectFiles` key of its manifest
- **kind:** req
- **depends:** VEN-ROLE-1, VEN-ROLE-4

The key is `projectFiles` at the top level of the layer manifest `stack/<name>/layer.json`, read from the same file as `roles`, `kinds` and `requires`; no second manifest file exists.
It is an array of strings; an absent key or an empty array means the layer declares no such file. A manifest with `projectFiles` and no `roles` is valid and ships no roles. The role mechanism ignores and keeps the key.

### VEN-PFILE-2 — A declared file is created, edited and kept by the consumer alone and is never written, seeded or listed by bootstrap
- **kind:** req
- **depends:** VEN-PFILE-1, VEN-SEED-6

A declared path is a file the layer's documentation tells the consumer to create under `.claude/`, usually an optional per-project configuration. The layer does not ship a file at that path, `bootstrap.sh` never creates, rewrites or removes it, and `.claude/instructions.yml` never lists it.
A seeded file (VEN-SEED-6) is not declared: the layer that seeds it has its own classification, and `projectFiles` is for files `bootstrap.sh` does not write.

### VEN-PFILE-3 — A declared path is a normalized forward-slash file path under `.claude/`
- **kind:** req
- **depends:** VEN-PFILE-1, VEN-ROLE-18

Each entry is a non-empty string, relative to the consumer's repository root, that starts with `.claude/` and has at least one segment after it. It uses `/` as the only separator (no backslash) and is already normalized: no `.` or `..` segment, no empty segment, no trailing `/`.
An absolute path, a path that leaves `.claude/` (including one that reaches outside it through `..`) and a path of another top-level directory are refused.

### VEN-PFILE-4 — A declared path never equals a vendored destination, and no path is declared twice
- **kind:** req
- **depends:** VEN-PFILE-3, VEN-LREQ-3

A declared path that is the destination of a file vendored by the run (a file of `core/`, `tooling/` or of any layer of the effective set, installed role files included) is refused, because the same path cannot be both a hash-guarded vendored file and a project-owned one.
The same path under two entries of one manifest, or declared by two layers of the effective set, is refused.

### VEN-PFILE-5 — A malformed `projectFiles` is refused in the preflight, before anything is written
- **kind:** req
- **depends:** VEN-PFILE-1, VEN-PFILE-3, VEN-PFILE-4, VEN-ROLE-5, VEN-BOOT-12

For every selected layer, `bootstrap.sh` checks in the same preflight as the manifest checks that `projectFiles` is an array of strings and that each entry obeys VEN-PFILE-3 and VEN-PFILE-4.
A violation stops the run with a message that names the layer, the key and the offending entry, and leaves the target untouched.

### VEN-PFILE-6 — The drift guard treats a declared file of a selected layer as project-owned
- **kind:** req
- **depends:** VEN-PFILE-2, VEN-PFILE-3, VEN-SYNC-4, VEN-ROLE-14

A committed (or untracked) file at a path declared by a layer that counts as selected (VEN-ROLE-14) is never reported as file-list drift. An absent declared file is not an error either: creating it is the consumer's choice.
The declarations are read from the manifests of the selected layers, vendored at `.claude/stack/<layer>/layer.json`, and the guard carries no list of such file names of its own. An entry of a manifest that does not obey VEN-PFILE-3 exempts nothing.

### VEN-PFILE-7 — A file declared only by a layer that is not selected, and any undeclared extra file, is still reported as drift
- **kind:** req
- **depends:** VEN-PFILE-6

The exemption of VEN-PFILE-6 is per selected layer: a file at a path declared by a layer absent from the `# layers:` line of `.claude/instructions.yml` is an extra file like any other and fails the guard. So does every other file under `.claude/` that is neither listed in the manifest nor project-owned by another rule.
Deselecting a layer on a re-vendor does not remove the files it declared, so the consumer deletes them.

### VEN-PFILE-8 — Every check that tells vendored from project-owned `.claude/` paths reads the declarations and keeps no layer-specific list
- **kind:** req
- **depends:** VEN-PFILE-1, VEN-PFILE-6, VEN-ROLE-13

The drift guard, the self-checks of `apply.sh` and `sync-instructions.sh`, the preflight and any other check that classifies a path under `.claude/` take the project-owned files a layer declares from the manifests of the selected layers (VEN-PFILE-1) and name none of those in code.
A layer that declares a new file in its manifest is covered by all of them without editing any of them.
A test of agent-core derives the `.claude/*.json` files that the vendored scripts read as configuration and fails on one that is neither project-owned for the drift guard, nor vendored, nor declared by a layer. A git-ignored runtime or cache file may stand on a short list of exceptions, each with its reason.
