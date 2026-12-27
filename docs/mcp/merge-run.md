### MCP-MR-56 — The merge tools and `pipeline_wait` report where they are while they work
- **kind:** req
- **depends:** MCP-MR-8, MCP-MR-12, MCP-VAL-10

With a progress token (MCP-VAL-10), `mr_merge` and `mr_merge_checks` report at every leg and, during per-commit reads, which commit of how many. `mr_merge` while it waits for a pipeline or a barrier job, and `pipeline_wait` while it waits, report at least every 15 s.

### MCP-MR-57 — After its call is aborted, `mr_merge` changes nothing in GitLab
- **kind:** req
- **depends:** MCP-MR-11, MCP-MR-12, MCP-VAL-11

Once a `mr_merge` call is aborted (MCP-VAL-11), no request that changes anything is sent: no un-draft, no merge, no barrier job played, no thread posted. The check stands directly before every such request, so an abort that arrives while the last leg is judged still counts.
An aborted `mr_merge`, `mr_merge_checks` or `pipeline_wait` call starts no further request.

### MCP-MR-58 — `mr_merge` changes nothing once its call is 900 s old
- **kind:** req
- **depends:** MCP-MR-8, MCP-MR-57

A client can end a call without telling, so the call has a total time budget of 900 s from its start, checked directly before every request that changes anything. Beyond it the call refuses under the rule `call-budget`, says that nothing was merged and to call again.
900 s is half the 1800 s after which a client was seen to abort a silent call, and leaves a normal call, its pipeline wait included, far inside it. The wait budget of MCP-MR-8 runs within it and is unchanged.

### MCP-MR-59 — `mr_merge` on an already merged MR reports that it is merged, not an error
- **kind:** req
- **depends:** MCP-MR-57

A merge request sent before an abort cannot be taken back, so the next call must report the true state: `mr_merge` on a merged MR returns a successful result saying so, with the merge commit sha, and sends no request that changes anything.

### MCP-MR-60 — One `mr_merge` runs per merge request at a time in a server
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-57

While a `mr_merge` runs for an MR, a second one for it in the same server is refused under the rule `already-running`, naming the first one's start time and current step. A `mr_merge_checks` beside it is allowed. The mark is removed in every ending, an exception and an abort included.
The description of `mr_merge` tells a caller to call again only after a call has returned.

### MCP-MR-61 — Concurrent readers of one directory listing or one commit's paths share one read
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-53, MCP-VAL-11

Calls that need the same directory listing or the same commit's paths at once, such as a `mr_merge_checks` beside a `mr_merge`, make one read. A failed shared read is not kept and each caller words its own error for it, never another call's, and aborting one caller's call does not fail the read for the others.

### MCP-MR-62 — The protection against a merge after the caller gave up has limits
- **kind:** info
- **depends:** MCP-MR-6, MCP-MR-57, MCP-MR-58, MCP-MR-59, MCP-MR-60, MCP-VAL-11

A request already sent cannot be taken back: after an abort the MR may be left un-drafted, or merged (MCP-MR-59 then reports it). The no-change guarantee covers `mr_merge` only; another tool's cancelled call may still complete its writes.
A client that ends a call without telling, or only stops reading, is invisible to the server: until the budget of MCP-MR-58 runs out the merge can still happen.
Two servers (two sessions) do not see each other's running calls. `mr_merge` sends the head sha, so the same head is never merged twice.
