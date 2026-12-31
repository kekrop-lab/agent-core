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

### UI-WEB-697 — With `storybookSourceMaps` false in `.claude/ui-web.json` no Storybook build a web CI job stores holds source maps
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-50, UI-BRD-72, UI-BRD-98, UI-WEB-3, UI-WEB-128, UI-WEB-681, UI-WEB-698, UI-WEB-699

`storybookSourceMaps` is a boolean key of `.claude/ui-web.json`. Its default is `true`: the maps stay, as without the key.
With `false` the maps of UI-WEB-698 are left out of `storybook-static` that `ui-web-screenshots` stores on a default-branch push (UI-WEB-128), green or red, a failed build's leftover included, and of `storybook/` and `storybook-before/` in the `ui-board/` of `ui-web-board` and `ui-web-board-release`, a before build stored with maps included. No other web job stores a build.
The finished build is changed, never a build configuration, and UI-WEB-681 counts it without the maps. The default-branch board (UI-BRD-50) and the before side (UI-BRD-98) work from such a build as from any other.
A job that stores a build prints one line, also for none found: `<job>: source maps left out of the Storybook build: <N> files, <M> MB`, M what the stored builds lost, in MB of 1048576 bytes with one decimal.

### UI-WEB-698 — A source map left out is a Source Map file of a script or stylesheet of the build, and its reference comment goes with it
- **kind:** req
- **depends:** UI-WEB-697

A map is a file of the build that holds a Source Map (a JSON object, after an optional `)]}'` line, with `version` 3 and either `mappings` and `sources`, or `sections`) and that a `.js`, `.mjs`, `.cjs` or `.css` file of the build names in its reference comment, or that lies beside such a file under its name plus `.map`. Every other file stays, a project's file that only ends in `.map` included.
A reference comment is a `sourceMappingURL` comment that ends its file. It is removed when it names a removed map or is itself an inline `data:` map; any other stays.
Given up: a script error or a style rule in the published Storybook or on a board shows the built code, not the source. A map that a script carries inside one of its own strings stays.
