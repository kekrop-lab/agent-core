### TOOL-BASE-1 — report-schema-normalize --check hides drift already accepted in the committed baseline unless --full is given
- **kind:** req

`tooling/report-schema-normalize.cjs --check` mines every finalized `kekrop-task-report/1` report for schema drift. A report whose entire current drift signature is already in the baseline file adds nothing to `reports_drifted`, `keys_found` or `anomalies_found` and prints no `TASK` line.
Only new drift is counted and printed: a new report, a new anomaly on a baselined report, or all drift when no baseline exists. `--full` ignores the baseline and gives the unfiltered picture.
A missing baseline file is an empty baseline (never fabricated or auto-created); a malformed one is a hard usage error.

### TOOL-BASE-2 — A baseline is produced only by an explicit reviewable --dump-baseline run
- **kind:** req

`--dump-baseline <path>` writes a fresh baseline from the current drift picture (the same walk as `--check --full`) and exits. It is read-only toward GitLab, and is refused in combination with `--write`, `--check` or `--audit-crlf`.
No other code path creates or grows a baseline, so "already accepted" is a durable, git-blamable fact a maintainer reviewed, not something the tool re-certifies from whatever the tree looks like that day.

### TOOL-BASE-3 — The baseline file is committed at the repository root, not beside the script, because tooling is vendored and the baseline is project data
- **kind:** info

`--baseline` defaults to `report-schema-normalize.baseline.json` relative to the current working directory (the convention `--log` uses), not to `__dirname` as the schema file is.
`tooling/` ships byte for byte into every consumer at each re-vendor, this repository's own `.claude/tooling/` included. A baseline beside the script would ship this project's accepted drift into every consumer and overwrite a consumer's own on agent-core's next self re-vendor.
The root exists in every checkout, is never vendored or pruned, and already holds project-owned data such as `Dockerfile.ci`; placing the file under `tooling/` was considered and rejected for exactly this reason.
