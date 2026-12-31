### UI-BRD-50 — On a default-branch pipeline `ui-web-board` takes the Storybook build of `ui-web-screenshots` and neither installs nor builds
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-30, UI-BRD-51, UI-BRD-52, UI-BRD-57, UI-BRD-72, UI-WEB-124, UI-WEB-128

On a push to the default branch the job has a `needs` on `ui-web-screenshots` with its artifacts and runs `ui-board.cjs build --storybook storybook-static` on the build that artifact carries (UI-WEB-128), so it runs no dependency install and no Storybook build of its own; it still begins with the version preflight (UI-WEB-124). The build is the one of the pipeline's own commit.
On a merge request pipeline the job is unchanged, and the release job `ui-web-board-release` (UI-BRD-72) is like it: neither has a `needs` on the screenshot job, and each builds its own Storybook (UI-BRD-30).
On the default branch the job also takes the story-map cache of UI-BRD-51 and builds incrementally (UI-BRD-52). The case with no build to take is UI-BRD-57.

### UI-BRD-51 — A default-branch board build keeps the story map of its lookup, with the commit it was built at, in the job's CI cache, and no other pipeline writes it
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-47, UI-BRD-50, UI-BRD-52, UI-BRD-53, UI-BRD-58

`ui-board.cjs build` takes the option `--story-cache <file>`. Without it the build neither reads nor writes a cache and looks up every story (UI-BRD-24). With it the build writes the file after a lookup, for each story id of the build, the entity state the story names (the `ds` or `screen` and the `state` of UI-BRD-24, or none), together with the commit hash `git rev-parse HEAD` printed when the build started, a marker of the format and the fingerprint of UI-BRD-58.
The file holds no pixel, no time, no path of the host and nothing else, and its bytes depend only on the stories, that commit and that fingerprint. `ui-web-board` passes a file in the job's CI cache (the job's `cache:` entry, `pull-push` on a push to the default branch); on a merge request or release pipeline it passes none, so no such pipeline reads or writes the cache.

### UI-BRD-52 — An incremental fallback lookup looks up again the stories whose own import closure holds a changed file, the stories whose own file changed and the stories the cache lacks, and reuses the cached entity state of every other story
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-53, UI-BRD-59, UI-BRD-63, UI-BRD-64, UI-BRD-69, UI-WEB-297

Given a usable cache (UI-BRD-53), a build where no story needs a lookup starts no browser and makes no call. When at least one story needs it, the board makes the one call of UI-BRD-24 for all stories and uses no cache for it; only if that call is unavailable or fails does the cached fallback of UI-BRD-24 apply: a story entry of the build's `index.json` is opened in the browser by that fallback when a file of its import closure (UI-BRD-64) differs between the cached commit and the working tree or is untracked (UI-BRD-63), when its own story file is such a file, or when the cache does not hold its story id. Every other entry takes the cached entity state, with no browser use for it.
A story is judged by its own closure alone, so a changed module that a component imports and the story does not reach re-looks up no story of it. A closure that holds a git-ignored file: UI-BRD-69. Absent preview object: UI-WEB-297.

### UI-BRD-65 — A full lookup writes the cache afresh, and a cache that fell back is never partly kept
- **kind:** req
- **depends:** UI-BRD-51, UI-BRD-53

A full lookup of UI-BRD-53 writes the cache afresh (UI-BRD-51); a cache that fell back is never partly kept.

### UI-BRD-66 — A build given `--story-cache` that does not use the cache prints one line on standard error naming the reason, and an incremental build prints none
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-51, UI-BRD-53

When `ui-board.cjs build` is given `--story-cache` and looks up every story for a cause of UI-BRD-53, it writes one line `ui-board: story cache not used, every story is looked up: <reason>` to standard error, with the cause as `<reason>`, and nothing else about it. A build that uses the cache writes no such line, and a build with no `--story-cache` writes none. Standard output still ends with the line of UI-BRD-3.

### UI-BRD-67 — The files whose change gives a full lookup are the Storybook and bundler configuration, the templates, the lock files, the package manifests and the TypeScript and JavaScript project configuration
- **kind:** req
- **depends:** UI-BRD-53, UI-BRD-63

A file that differs between the cached commit and the working tree (UI-BRD-63) gives a full lookup (UI-BRD-53) when it is under a `.storybook/` directory, is under the `templates/` folder of a vendored layer (`.claude/stack/<layer>/templates/`, where the Storybook preview and main templates lie), whatever the layer is called, is a lock file (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), is a `package.json`, or is a `tsconfig*.json` or `jsconfig*.json` file of any directory, one that another such file extends included.
Paths, base URL and aliases of those files remap imports, so a change to one may change what any story reaches; every doubt widens.

### UI-BRD-68 — A module load the walk cannot follow, and a failure to load the import graph, give a full lookup with the line of UI-BRD-66, and never an exit 2
- **kind:** req
- **depends:** UI-BRD-44, UI-BRD-53, UI-BRD-64, UI-BRD-66

A non-literal module load in a story's closure (UI-BRD-64) counts like an unresolvable specifier: an `import()` with a non-literal argument, `import.meta.glob`, `require.context`, and a `require()` with a non-literal argument. The build looks up every story (UI-BRD-53).
A failure to load the import graph or its configuration, for example a broken linkage or TypeScript configuration, is a full lookup too, with the line of UI-BRD-66 naming it, and never an exit 2 of the cache path. A git failure stays exit 2 (UI-BRD-44).

### UI-BRD-69 — A story whose closure holds a file that git ignores is looked up again on every incremental build
- **kind:** req
- **depends:** UI-BRD-52, UI-BRD-64

A change to a file that git ignores, for example a generated module, is invisible to the comparison of UI-BRD-52. A story whose closure (UI-BRD-64) holds such a file is therefore looked up again on every build that uses the cache, whatever else changed; the stories whose closures hold none are judged as UI-BRD-52 says.

### UI-BRD-64 — The import closure of a story is walked with the import resolution of `ui-affected.cjs`, and an import that cannot be resolved gives a full lookup
- **kind:** req
- **depends:** UI-AFF-28, UI-AFF-31, UI-BRD-52, UI-BRD-53, UI-LNK-17, UI-LNK-22

The import closure of a story is its story file and every file reached from it by imports, transitively, a file that declares a component included. The walk resolves specifiers as UI-AFF-28 does, the relative ones (UI-LNK-17) and the tsconfig-mapped ones (UI-LNK-22), and reads the working tree (UI-AFF-31). A bare specifier that resolves to a package of the project itself, a path inside the repository and not under `node_modules`, is followed into that package's source like a relative import. A package of the project inside a directory whose name starts with a dot is treated as external, so it is not followed.
A specifier of the walk that cannot be resolved so gives a full lookup (UI-BRD-53), never a partly reused map. The decision of UI-BRD-52 reads this closure alone: the verdict of `ui-affected.cjs` takes no part in it, so a changed story of a component that declares no element re-looks up that story only.

### UI-BRD-59 — The entity states of the looked-up and of the cached stories make one map, and a build with no story to look up starts no browser
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-52

A story id the cache holds and the build no longer has is dropped. The map of UI-BRD-24 (the first story id in byte order wins for a state) is then made from the entity states of every story, the cached ones and the looked-up ones together, so a story that stopped naming a state, or began to name one, is judged against all the others. A build where no story needs a lookup starts no browser.

### UI-BRD-53 — A cache that cannot be trusted, or a change to what every story depends on, gives a full lookup, and the board never uses a stale map
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-44, UI-BRD-51, UI-BRD-52, UI-BRD-58, UI-BRD-63, UI-BRD-64, UI-BRD-65, UI-BRD-66, UI-BRD-67, UI-BRD-68, UI-BRD-69

The build looks up every story (UI-BRD-24) and writes the output of a build with no cache, when: the cache file is missing, cannot be read or parsed, or carries another format marker; the fingerprint of UI-BRD-58 differs; the cached commit is not in the repository or is not an ancestor of the built commit; an import of a story's closure cannot be resolved (UI-BRD-64); a module load or a load failure of UI-BRD-68 occurs; or a file of UI-BRD-67 differs between the cached commit and the working tree.
What counts as a differing file is UI-BRD-63's. A story whose closure holds a git-ignored file: UI-BRD-69. A git failure while the build reads the history is exit 2 as UI-BRD-44 says, never a silent fallback to the cache. What a full lookup writes: UI-BRD-65; what it says: UI-BRD-66.

### UI-BRD-63 — A file of the trigger list of UI-BRD-67 counts as changed when it is tracked, or untracked and outside the directories of the CI dependency cache
- **kind:** req
- **depends:** UI-BRD-53, UI-BRD-67, UI-WEB-93

Such a file counts when it is tracked, or untracked and outside the directories of the CI dependency cache (UI-WEB-93, `.ui-deps-cache/`), so a restored cache is no change.

### UI-BRD-58 — The story-map cache records a fingerprint of the board tooling, and a cache written under another fingerprint is not used
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-51, UI-BRD-52, UI-BRD-53

The cache file also holds the fingerprint of the tooling that computed its states: a hash over the bytes of every vendored file that can change which stories are looked up again (UI-BRD-52) or what a story names (UI-BRD-24): each script the board script loads, directly or not, whose code takes part in either, and the preview template. A script that can change neither is not hashed.
Under `.claude/` they are `tooling/project-layout.cjs`; in `stack/ui-web/`, `tooling/ui-web-renderer.cjs` and `templates/storybook-preview.ts`; in `stack/ui/tooling/`, `ui-board.cjs`, `ui-board-story-cache.cjs`, `ui-board-delta.cjs`, `ui-linkage.cjs`, `ui-entities.cjs`, `ui-root.cjs`, `ui-browser.cjs`, `ui-workers.cjs` and `ui-screenshots-core.cjs`.
A build whose own files give another fingerprint does a full lookup (UI-BRD-53), so no re-vendor leaves a state of the old logic in the map.
The fingerprint names no host path and no time: the cache bytes stay those of UI-BRD-51.

### UI-BRD-54 — An incremental build gives the same output as a full build of the same input
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-47, UI-BRD-51, UI-BRD-52, UI-BRD-53

For the same tree, the same history, the same Storybook build and the same `--build-time`, a build that takes the cache (UI-BRD-52) and a build that looks up every story (UI-BRD-53) write byte-identical output trees (UI-BRD-16). This holds for a changed story file, a removed story, an added story and a story whose file is unchanged.
The cache is not an input of the build in the sense of UI-BRD-47: it changes the time the build takes and never what it writes. A build that cannot keep this, because the cache is not trustworthy, does a full lookup (UI-BRD-53).

### UI-BRD-55 — `ui-react-native-board` cannot take the Storybook build of a screenshot job, and a React Native state needs no browser lookup
- **kind:** info
- **depends:** UI-BRD-12, UI-BRD-15, UI-BRD-18, UI-BRD-22, UI-BRD-50, UI-BRD-51, UI-BRD-71, UI-RN-25

`ui-react-native-board` builds a Storybook that holds the stories `ui-board.cjs stories` generates (UI-BRD-15), which `ui-react-native-screenshots` does not generate before its own build and does not publish, so a board on that build would miss the composed and the sample stories and end as UI-BRD-22 says. The reuse of UI-BRD-50 is therefore a capability of the web board alone.
The story of a React Native state is read from the build's `index.json` with no browser (UI-BRD-12), so the story-map cache of UI-BRD-51 has nothing to hold for it. The React Native board on the default branch is not made incremental by these facts, and it is a manual job there (UI-BRD-71).

### UI-BRD-56 — The lookup of UI-BRD-24 takes only the three story values from the browser, and the story-map cache applies only to its fallback; its failures are those of UI-BRD-34
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-24, UI-BRD-34, UI-BRD-52

The board takes only these values from the browser, no pixel, size or time, so the same tree and Storybook give the same pages (UI-BRD-16). The one call of UI-BRD-24 reads every story and does not use the story-map cache, and is made only when a story needs a lookup (UI-BRD-52). With a story-map cache the fallback lookup opens only the stories UI-BRD-52 names; the map is the same either way. Failures: UI-BRD-34.

### UI-BRD-57 — When the screenshot job built no Storybook because there was nothing to compare, the default-branch `ui-web-board` builds nothing, prints the reason and exits 0; a build that was expected and is missing is exit 2
- **kind:** req
- **depends:** UI-BRD-3, UI-BRD-50, UI-WEB-128, UI-WEB-129

On a push to the default branch, when the `ui-web-screenshots` artifacts hold the marker of UI-WEB-129, `ui-web-board` runs no install, no Storybook build and no `ui-board.cjs build`, writes no board and no artifact, and ends with exit 0 after one line on standard output that names the reason the marker states.
When there is no marker and no `storybook-static/index.json` either, a build was expected and is missing, for instance because the Storybook build of the screenshot job failed: the job ends with exit 2 and one message naming the missing build, and never builds a Storybook of its own. The job runs also when the comparison of the screenshot job failed, since that job publishes its build either way (UI-WEB-128).
