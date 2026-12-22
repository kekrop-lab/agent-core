### TOOL-CIFRAG-1 — bootstrap.sh discovers the CI fragments of every selected layer as top-level yml files under that layer's ci directory
- **kind:** req

`discover_ci_fragments()` walks the effective, deduplicated layer set (`core`, `tooling` and whatever `--layers` added) and lists each layer's blobs under `<layer>/ci/` at the pinned tag with `git ls-tree -r --name-only`.
It keeps only `*.yml` files directly under `ci/`; a nested subdirectory is silently ignored, not an error, because the convention is top-level files only.
Results are in emission order: layer order, then file name. The tag's objects are immutable within one run, so the later validation and splice reads of the same fragments cannot disagree with discovery.

### TOOL-CIFRAG-2 — A runnable job in a fragment must be named with its layer's basename prefix, with hidden jobs and global keywords exempt
- **kind:** req

`validate_ci_fragment_jobs()` reads each fragment's top-level YAML keys and requires every runnable job to start with `<layer-basename>-` (`java` for `stack/java`, `tooling` for `tooling`).
A violation is a hard stop naming the file, job and expected prefix, before anything is written to the target.
Dot-prefixed hidden or template jobs (GitLab runs them only through `extends:`) and the five global keywords `variables`, `default`, `workflow`, `include`, `stages` are exempt from the namespace rule.
The idiom is flat-YAML `grep`/`sed`, with no `yq` or `python` anywhere on this path.

### TOOL-CIFRAG-3 — Every top-level key is unique across all fragments of all selected layers, including hidden jobs and global keywords
- **kind:** req

Exempt keys are not exempt from the duplicate check: the same key defined by two fragments, even of different layers, is a hard stop (`sort | uniq -d` over the collected keys).
The reason is that the splice is verbatim concatenation, never a YAML mapping merge, so a second occurrence would silently replace the first once the file is parsed.

### TOOL-CIFRAG-4 — A fragment key that the consumer already defines outside the managed block is a hard stop
- **kind:** req

`preflight_ci_fragment_collisions()` applies the check `preflight_tooling()` already makes for the two fixed jobs (`instructions-drift`, `sync-instructions`) to every fragment top-level key, comparing against the consumer's `.gitlab-ci.yml` with the managed block stripped (`grep -qE "^<key>:"`, tolerant of CRLF).
It stops with nothing written and tells the consumer to remove or rename their own key, since GitLab would silently keep only one definition.
It is a separate function because it needs the tag and layer set already resolved, while `preflight_tooling()`'s marker-consistency check does not.

### TOOL-CIFRAG-5 — wire_gitlab_ci splices the two fixed jobs first, then each fragment verbatim after a one-line identifying comment
- **kind:** req
- **depends:** TOOL-ROOT-17, TOOL-ROOT-19, TOOL-ROOT-23

For each fragment in discovery order it emits a comment line naming the fragment, then the fragment's content passed through `printf '%s\n' "$(git show ...)"`, so a fragment missing its trailing newline cannot run into the next section's separator.
That is the only normalization, apart from the replacement of the explicit token `@app-root/` and the handling of an app-root-only line (TOOL-ROOT-17, TOOL-ROOT-19, TOOL-ROOT-23): job definitions are never reformatted or re-indented.

### TOOL-CIFRAG-6 — The managed block is regenerated from scratch on every run, so a layer dropped from --layers stops contributing its jobs
- **kind:** req
- **depends:** TOOL-VEND-5

No separate removal logic exists inside `.gitlab-ci.yml`: a deselected layer simply emits no section on the next run.
Its vendored `ci/*.yml` files are removed by the ordinary stale-file pruning (TOOL-VEND-5), not by anything fragment-specific.
