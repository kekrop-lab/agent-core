### MCP-SAFE-1 — The client normalizes every outgoing string to LF once and uses the same bytes for the wire and for the comparison baseline
- **kind:** req

`gitlab.cjs` normalizes every string value reachable in a request body (`normalizeDeepCR`) before sending, and the same normalized value backs both the payload and the verification baseline, never two independently normalized copies.

### MCP-SAFE-2 — A write that passes a `verify` block is re-fetched and compared, and a mismatch is an error, never a success
- **kind:** req

After the write, `gitlab.cjs` re-fetches the object and compares each declared field with the text that was sent; a mismatch throws `GitlabVerificationError`. Verification is skipped only when `verify` is not given at all, never silently for a request that carries a text body. A call changing several fields uses one re-fetch with several checks.

### MCP-SAFE-3 — The default verification predicts GitLab's two known body transformations, and a field that differs names its own transform
- **kind:** info

For a note-body-shaped field the stored value is predicted as: every CR byte stripped and ALL trailing newlines stripped. Not every field follows it: an Issue or Task description does; a Milestone title strips only trailing newlines; a Release description and a Milestone description are stored byte for byte. A check whose field differs supplies its own `transform` function.

### MCP-SAFE-4 — Writes by the project settings and time-tracking tools are verified by reading state before and after
- **kind:** req

`project_settings_set` and `time_tracking_correct` read the state once before the write and once after, and report success from the read-back, never from the write request's status code alone.

### MCP-SAFE-5 — The client retries only idempotent requests on a transport failure
- **kind:** info

Only `GET` and `HEAD` retry on a transport-level failure such as a connection reset; a write is never retried automatically.

### MCP-SAFE-6 — The client scrubs the PAT from every result and error before either leaves `gitlab.cjs`
- **kind:** req

`scrubDeep` and `scrubError` redact every literal occurrence of the token from a successful result and from a thrown error alike, including one embedded in a URL or in a reflected error body. The PAT itself lives only in a closure and is never in `process.env`.
