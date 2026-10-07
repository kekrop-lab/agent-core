### TOOL-IGN-1 — The repository's own root `.gitignore` ignores a Node.js diagnostic report at any depth, and only that default name shape
- **kind:** req

A report written by Node's `process.report` under its default name `report.<yyyymmdd>.<hhmmss>.<pid>.<tid>.<seq>.json` is ignored in the repository root and in nested directories (`sub/dir/`, `a/b/c/`), so a routine `git add -A` cannot sweep its plaintext environment-variables block into a commit.
Near-miss names stay visible to git: `results.json`, `report-gap-inventory.json`, `report.json`. A report written under a custom `--report-filename` such as `custom-diagnostic.txt` is NOT ignored; that gap is known, since the pattern cannot anticipate an arbitrary name, and `git add -f` or an already staged file is never stopped by an ignore entry.
Verified with `git check-ignore` against a copy of the real `.gitignore` in a scratch repository, never by parsing the glob.
