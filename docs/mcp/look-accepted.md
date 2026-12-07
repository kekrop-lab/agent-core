### MCP-LOOK-1 — `mr_look_accept`, Architect-only, records "look accepted" for the head of an open MR as one structured MR note
- **kind:** req
- **depends:** MCP-PIPE-10, MCP-MR-20, MCP-LOOK-8

Only the Architect's server exposes the tool; no other role holds it, and it is no mode of another tool. It takes the MR iid and reads the MR first, refusing a merged or closed MR, naming its state, before any write. The accepted sha is the head sha the tool read, never a caller-given value. It posts one note on the MR and returns the note id and that sha. One MR per call. It checks nothing about the content of the MR: whether the owner looked is the Architect's act (MCP-LOOK-8).

### MCP-LOOK-2 — A "look accepted" record is a note with a fenced `kekrop-look-accepted/1` block of compact JSON that names the accepted head sha
- **kind:** req
- **depends:** MCP-LOOK-1

The block holds the full 40-character sha of the MR head that was accepted. The gate reads the notes of the MR for blocks of this kind. A note whose block is malformed, whose sha is not a full sha, or whose author is not the Architect identity (the username declared in `roles.architect.username` of the project config, the account `mr_look_accept` posts under) is ignored, as if absent. A record by any other identity never satisfies the gate.

### MCP-LOOK-3 — A baseline change is an added, modified, deleted or renamed baseline file in the MR's diff against its target
- **kind:** req
- **depends:** UI-SCB-1, UI-STR-8, MCP-WI-31

A baseline file is any file under a `design/baselines/` folder of an entity folder, whatever its name, recognised by its path alone (UI-SCB-1, UI-STR-8). A path the layer defines as a baseline anywhere else counts the same way. A rename counts through both its old and its new path. A change to any other file in `design/`, or outside it, is not a baseline change.

### MCP-LOOK-4 — With `stack/ui` selected, an MR with a baseline change merges only with a valid "look accepted" record whose accepted sha is still current
- **kind:** req
- **depends:** MCP-LOOK-2, MCP-LOOK-3, MCP-LOOK-5, MCP-MR-12, MCP-WI-31

The leg is a leg of `mr_merge` and of `mr_merge_checks` (MCP-MR-12). It passes only when the MR has a baseline change (MCP-LOOK-3) and at least one valid record (MCP-LOOK-2) exists whose sha is not stale (MCP-LOOK-5). An MR with no baseline change is not subject to the leg, which reports not-applicable and refuses nothing. The leg does not wait on anything and is evaluated with the other legs, before any un-drafting or merge call.

### MCP-LOOK-5 — A record is stale when a commit of the MR after its sha adds, modifies, deletes or renames a baseline file
- **kind:** req
- **depends:** MCP-LOOK-2, MCP-LOOK-3

The commits counted are those of the MR after the named sha, up to the head; a commit that the target branch already holds is not counted. A merge of the target into the source branch brings in no MR change and is not counted, except for a baseline path whose merge result differs from both parents (a conflict resolution); such a path counts like a change by an ordinary commit. A record whose sha is no commit of the MR is stale. A commit after the named sha that touches no baseline file leaves the record valid. A record is never edited or moved to a new sha: the Architect records again for the new head.

### MCP-LOOK-6 — The leg's refusal names the rule `baseline-look-accepted`, the baseline paths and what to do, identically in both merge tools
- **kind:** req
- **depends:** MCP-LOOK-2, MCP-LOOK-4, MCP-LOOK-5, MCP-MR-36

`mr_merge` refuses and `mr_merge_checks` reports the leg failed, both naming the rule `baseline-look-accepted`. The text lists every changed baseline path, says which case holds (no record, only records by another identity or malformed ones, or every valid record being stale because of a named commit), and says what to do: show the owner the board of the MR, and after the owner agrees record the acceptance with `mr_look_accept`, then repeat the merge. It names no consumer or element.

### MCP-LOOK-7 — A project that does not select `stack/ui` sees no change in either merge tool, and no extra read is made for it
- **kind:** req
- **depends:** MCP-LOOK-4, MCP-LOOK-9, MCP-WI-31, MCP-WI-34

The layer is detected as MCP-WI-31 states. When the read of the layer line itself fails other than with a 404, the leg cannot know whether the layer is selected and fails closed, naming that input (MCP-LOOK-9), in any project. Where the layer is not selected, the leg is not-applicable in `mr_merge_checks`, `mr_merge` neither reads the notes nor the diff for it, and every other leg behaves as without it. `mr_look_accept` stays callable in such a project and is simply read by no gate.

### MCP-LOOK-8 — The gate proves that a record exists, is by the Architect identity and is current; it does not prove that the owner looked
- **kind:** info
- **depends:** MCP-LOOK-2, MCP-LOOK-4

Whether the owner really looked at the board rests on the Architect's discipline. There is no owner approval action in GitLab and no check of an owner's identity.

### MCP-LOOK-9 — A read of the MR diff, commits or notes that fails other than with a 404 refuses the merge and fails the check
- **kind:** req
- **depends:** MCP-LOOK-4

The leg reads: the layer line of the default branch, the MR's changed files, its notes and commits, the diff of each commit after the accepted sha, the comparison of each merge commit with its parents, and the Architect's username from `roles.architect.username` of the project config. When any of them cannot be read (a failure other than 404, or a missing username), `mr_merge` refuses and `mr_merge_checks` reports the leg failed, under the rule `baseline-look-accepted`, naming the input. The leg never passes on an unread input.
