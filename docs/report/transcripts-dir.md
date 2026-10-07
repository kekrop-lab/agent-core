### REP-TRDIR-1 — A token-split pool that spans more than one project directory is never trusted
- **kind:** req

`token-split-resolve.cjs` auto-discovers every local project directory and refuses a pool spanning more than one directory outright.
A bare Task iid is not an identity across projects.
