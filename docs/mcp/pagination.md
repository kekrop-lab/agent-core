### MCP-PAGE-1 — A list reader returns the whole collection across pages, never the first page
- **kind:** req

`milestone_list`, `milestone_items`, `pipeline_jobs`, `variable_list`, `work_item_list`, `comments_list`, `mr_list` and `release_list` walk every page of their endpoint: a fixture of 150 rows over two pages comes back as 150 rows and the second page is actually requested.
The existing-label read behind `labels_ensure` walks the same way: with 119 project labels spilling onto a second page, every mandatory label is recognized as already present and none is created again.
`mr_list` and that label read delegate to the one shared walker, `restPaginated` in `gitlab.cjs`, instead of carrying their own page loops.

### MCP-PAGE-2 — The shared walker decides the last page from the `X-Next-Page` header, never from the length of a page
- **kind:** req

`restPaginated` continues while GitLab's `X-Next-Page` response header holds a page number and stops when it is empty. A server that caps its page size below the requested `per_page` (5 rows against 10 requested, 12 rows in all) is still walked to the true end, in order, in `ceil(12/5)` requests.
The opt-in `onExhaustion: 'return'` mode ends on the same header signal: against the same capped server it also reaches all 12 rows and does not stop on the first short page.

### MCP-PAGE-3 — Exhausting the page bound is a refusal naming the bound, never a silently truncated list
- **kind:** req

The walker's default bound is 20 pages of 100 rows. When the bound runs out before the header says the list ended, it throws a `GitlabRequestError` whose message says `exhausted` and names the bound (`3-page` for `maxPages: 3`), after exactly `maxPages` requests. A tool such as `pipeline_jobs` over 2500 jobs therefore answers with an `isError` refusal naming `20-page`, not a 2000-row list.
Only a caller that sets `onExhaustion: 'return'` gets the rows gathered so far instead: after exactly `maxPages` requests it resolves with them (10 rows for `maxPages: 2` over 5-row pages) and does not throw.

### MCP-PAGE-4 — A reader whose refusal names `maxPages` exposes `maxPages` in its input schema
- **kind:** req

`milestone_list`, `milestone_items`, `pipeline_jobs`, `variable_list`, `label_events`, `comments_list`, `mr_list` and `release_list` each declare a `maxPages` property with a non-empty description, so the lever a refusal tells the caller to raise exists.
Against a 2500-row fixture the default call refuses with a message naming `maxPages` (any case); the same call with a sufficient explicit `maxPages` resolves and requests all 25 pages of 100 rows.
