### UI-WEB-573 — A platform layer supplies its Storybook build script under the key `storybookBuild` of its `layer.json`
- **kind:** req
- **depends:** UI-WEB-577, VEN-ROLE-1, VEN-ROLE-4

`storybookBuild` is an optional top-level key of `layer.json` (VEN-ROLE-1): a non-empty string, the path of a POSIX `sh` script relative to the layer directory and inside it, with `/` separators. A layer without the key supplies no script; the role mechanism ignores the key (VEN-ROLE-4). How the job reads it: UI-WEB-577.

### UI-WEB-577 — The job script finds the key in the manifests of the vendored layers and runs the script it names
- **kind:** req
- **depends:** UI-WEB-33, UI-WEB-573, UI-WEB-574, UI-WEB-575

When the consumer's `UI_WEB_STORYBOOK_BUILD` is empty or unset (UI-WEB-33), the job script reads with Node the `layer.json` of every directory under `.claude/stack/` of the repository root; a directory without one is skipped. It names no layer, so a new platform layer needs no edit in `stack/ui-web`. The command is `sh .claude/stack/<layer>/<path>`, with the path as one argument whatever characters it holds. With an application root the build runs in that folder and the script is still run by its path from the repository root. When no layer declares the key, the command is the bare one of UI-WEB-33, whatever layer directories exist.
A non-empty consumer value is used with no manifest read, so no broken or doubled entry (UI-WEB-574, UI-WEB-575) is refused then.

### UI-WEB-574 — A broken `storybookBuild` entry is a usage error naming the layer, never a fall back to the bare command
- **kind:** req
- **depends:** UI-WEB-573, UI-WEB-577

When the manifests are read (UI-WEB-577), each of these is an error: a `layer.json` under `.claude/stack/` that is not a JSON object, a `storybookBuild` that is not a non-empty relative path inside the layer with `/` separators, and a path that names no file. The job exits 2 with one message on standard error that carries the job label, the layer (`stack/<name>`) and the cause, and builds no Storybook.
Only a run that is going to build Storybook reads the manifests: a run that ends before the build, or that reuses a build, does not refuse.

### UI-WEB-575 — Two layers that declare `storybookBuild` are a usage error naming both
- **kind:** req
- **depends:** UI-WEB-573, UI-WEB-574, UI-WEB-577

When the manifests are read (UI-WEB-577) and two layers under `.claude/stack/` declare the key, the job exits 2 with one message on standard error that names both layers, and builds no Storybook; neither script is chosen. As with UI-WEB-574, only a run that is going to build refuses. A consumer that needs both layers sets `UI_WEB_STORYBOOK_BUILD`.

### UI-WEB-576 — The input lists of the jobs that build Storybook cover every vendored layer and name no framework layer
- **kind:** req
- **depends:** UI-WEB-33, UI-WEB-67, UI-WEB-120, UI-WEB-573, CI-FP-2

In `ui-web-screenshots.yml`, `ui-web-a11y.yml` and `ui-web-board.yml` of `.claude/stack/ui-web/ci/`, every `rules:` entry that has an input list names `.claude/stack/**/*` in its machinery part, not overridable. A change of a file of any vendored layer therefore starts the job, the build script and every other file of a platform layer included, and no fragment names a framework layer.
The cost: these jobs also start for a change in a layer they do not read, such as `stack/docs` or `stack/java`. Vendored files change only by a sync, so those extra starts come only with one.
