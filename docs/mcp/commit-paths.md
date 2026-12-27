### MCP-MR-50 — The doc-first gate takes a commit's changed paths from the local repository when it holds the commit and its first parent
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-15

When the repository the server runs in holds both the commit and its first parent, the gate takes the commit's changed paths from local git, with no API read of that commit's diff or trees. This holds for merge commits too.
The paths are the difference between the two commits named by the full shas the API returned, so grafts, a shallow boundary or `git replace` cannot change the answer.
A rename is a deleted old path and an added new path. Paths are read byte-exact, and no user git config or external diff program takes part.
The gate never fetches and never writes in the local repository.
A list read this way is complete, so a large commit cannot hide a path behind another commit that touches it too.

### MCP-MR-51 — A commit whose local read is in any doubt is read from the API alone, never taken as a partial list
- **kind:** req
- **depends:** MCP-MR-15, MCP-MR-36, MCP-MR-50

No git, a missing object, a non-zero exit or unexpected output makes the local repository untrusted for that commit: the gate reads that one commit from the API and keeps the local result for the others (MCP-MR-50). A partial local list is never used.
The source of the paths never changes the verdict: the legs, rule names and refusals are the same, and a tree that cannot be read still refuses (MCP-MR-36).
The gate does not take commit paths from the repository compare endpoint, which cuts its list without saying so.

### MCP-MR-52 — A commit's diff read from the API can be truncated without the gate seeing it in a merge request that did not overflow
- **kind:** info
- **depends:** MCP-MR-50, MCP-MR-51

The commit diff endpoint gives no completeness signal. For a commit read from the API (MCP-MR-51) in a merge request whose own diff did not overflow, hidden paths that all appear in another commit are not detected. A commit read from the local repository (MCP-MR-50) has no such gap.

### MCP-MR-53 — The server keeps commit paths and directory listings by sha or tree id, and reads everything else of the gate fresh on every call
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-50, MCP-MR-51, MCP-MR-54

The paths of a commit never change, so the server process keeps them in memory by project and full sha, within a bounded size. `mr_merge_checks` and `mr_merge` share them: a second call for the same merge request makes no per-commit read again.
Only a list the gate accepted as complete is kept. A kept API commit diff never stands in where the gate would not trust that endpoint.
A directory listing is a function of its tree id, so a complete listing is kept the same way, by project and tree id, within a bounded size: a second call for the same head reads no kept listing again. An incomplete or failed listing is never kept.
Nothing else read from GitLab is kept between calls: labels, notes, locks, the head and the target are read on every call.

### MCP-MR-54 — The API reads for commit paths are bounded by the changed directories, not by commits times repository size
- **kind:** req
- **depends:** MCP-MR-50, MCP-MR-51

Where the gate derives changed paths from trees through the API, it compares the two trees level by level and lists a directory only where the entry ids of the two sides differ. A listing is kept by its tree id for the whole call, so the same tree is not listed twice. The paths found are those a full comparison of both trees would give.
The per-commit API reads run at most a small fixed number of requests at a time, and their results stay in commit order.
