### VEN-LREQ-1 — A layer declares the layers it requires in the `requires` key of its manifest
- **kind:** req
- **depends:** VEN-ROLE-1, VEN-ROLE-4

The key is `requires` at the top level of the layer manifest `stack/<name>/layer.json` (VEN-ROLE-1); it is read from the same file as `roles`, and no second manifest file exists.
`requires` is an array of strings; an absent key or an empty array means the layer requires nothing. A manifest with `requires` and no `roles` is valid and ships no roles.
The role mechanism ignores and keeps the key (VEN-ROLE-4), and the requirement mechanism ignores `roles`.

### VEN-LREQ-2 — A required layer is named exactly as `--layers` names a stack layer
- **kind:** req
- **depends:** VEN-LREQ-1, VEN-LREQ-7, VEN-BOOT-4

Each string is a stack layer in the spelling of `--layers` and of the manifest `# layers:` line: `stack/<name>`, one nested directory of the source repository.
`core` and `tooling` are never required, since they are vendored on every run (VEN-BOOT-4); naming one there is an unknown required layer (VEN-LREQ-7).
A repeated name in one array is not an error and counts once.

### VEN-LREQ-3 — Selecting a layer selects the layers it requires, transitively
- **kind:** req
- **depends:** VEN-LREQ-2, VEN-BOOT-4, VEN-BOOT-7

Every layer of the requested set, together with every layer reachable through `requires` from it, is in the effective set of the run. Requirements are read from the manifests at the pinned tag (VEN-BOOT-7), including the manifest of a layer that is itself only being auto-included.
A required layer without a manifest requires nothing. A layer required by several layers, or reached by several paths, is selected once.

### VEN-LREQ-4 — Each auto-included layer is announced on one line naming the layer that required it
- **kind:** req
- **depends:** VEN-LREQ-3, VEN-BOOT-5

For every layer that is in the effective set only because of `requires` (not named in the requested set), `bootstrap.sh` prints one line that contains the auto-included layer and the layer that directly required it. A layer required by several is named once, with the first requirer in processing order.
A layer named in the requested set, or already in the set read from the manifest (VEN-BOOT-5), is not announced.

### VEN-LREQ-5 — The effective set is the implicit pair, the requested layers in order, then the auto-included layers in order of discovery
- **kind:** req
- **depends:** VEN-LREQ-3, VEN-BOOT-6

The order is deterministic: the same request and the same tag always yield the same `# layers:` line, so a requested set listing a dependent before or after its requirement yields one result.
An auto-included layer is an ordinary member of the set: whatever the run does per selected layer, it does for an auto-included layer exactly as for a requested one.

### VEN-LREQ-6 — A selection that drops a required layer while a dependent stays is refused before anything is written
- **kind:** req
- **depends:** VEN-LREQ-3, VEN-BOOT-6, VEN-BOOT-5

An explicit `--layers` is the full wanted set (VEN-BOOT-6). When a layer vendored by the target's current `# layers:` line is absent from that value while a layer that is present in it requires that layer, directly or transitively, the run is refused.
The message names the dependent and the required layer and states that both must stay or both must go; the target is left untouched.
A required layer that is not currently vendored is auto-included instead (VEN-LREQ-3); so is one the target's current `# layers:` line lacks because a newer tag made a dependent require it.

### VEN-LREQ-7 — A required layer that does not exist at the tag is refused before anything is written
- **kind:** req
- **depends:** VEN-LREQ-2, VEN-BOOT-7

A string in `requires` naming a layer that is empty or absent at the pinned tag, or not of the `stack/<name>` form, stops the run. The message names the layer that declares it and the unknown name; the target is left untouched.
A malformed `requires` (not an array, or an element that is not a string) is refused the same way, naming the layer and the key.

### VEN-LREQ-8 — A cycle among layer requirements is refused before anything is written
- **kind:** req
- **depends:** VEN-LREQ-3

A layer that requires itself, or a chain of `requires` that returns to a layer on it, stops the run. The message names the layers of the cycle in order; the target is left untouched.

### VEN-LREQ-9 — The effective set is resolved and the requirement refusals happen before anything is written
- **kind:** req
- **depends:** VEN-LREQ-3, VEN-LREQ-6, VEN-LREQ-7, VEN-LREQ-8, VEN-ROLE-5, VEN-ROLE-6, VEN-BOOT-7, VEN-BOOT-12

The effective set is resolved, and the refusals of VEN-LREQ-6 to VEN-LREQ-8 are made, before the first byte is written to the target. Every check and every vendoring effect that depends on the layer set, the existence check (VEN-BOOT-7) and the role checks (VEN-ROLE-5, VEN-ROLE-6) included, uses the effective set, never the requested one.
An invalid manifest (VEN-ROLE-5) of a layer being resolved is refused in the same way.

### VEN-LREQ-10 — The manifest `# layers:` line records the effective set, so a re-run and the sync entry points reproduce it
- **kind:** req
- **depends:** VEN-LREQ-5, VEN-BOOT-2, VEN-BOOT-5, VEN-SYNC-7, VEN-SYNC-8

`.claude/instructions.yml` records the full effective set, auto-included layers included, in the existing `# layers:` line; no new header line or format change is introduced, so an older consumer's manifest keeps working (VEN-BOOT-2).
A re-run at the same or a new tag without `--layers`, `sync-instructions` and `apply.sh` read that set back (VEN-BOOT-5) and vendor the same layers, announcing nothing for the recorded ones. They carry no requirement logic of their own and pass the set to `bootstrap.sh` (VEN-SYNC-7).

### VEN-LREQ-11 — A layer that declares no requirement adds nothing to the selection
- **kind:** req
- **depends:** VEN-LREQ-1, VEN-BOOT-17

When no selected layer declares `requires`, the effective set is the implicit pair followed by the requested layers, the `# layers:` line records exactly that, and the run prints no auto-include line.
The vendored files and their hashes are those the requested layers alone determine.