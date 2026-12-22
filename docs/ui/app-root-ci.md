### UI-ROOT-20 — A path of a UI fragment that names a file or folder of the application from the repository root carries the token `@app-root/`
- **kind:** req
- **depends:** TOOL-ROOT-17, TOOL-ROOT-18

The fragments of `stack/ui/ci`, `stack/ui-web/ci`, `stack/ui-react-native/ci`, `stack/angular/ci` and `stack/react/ci` write the token in front of each such path in three places: the default of every `*_INPUT` variable (`@app-root/src/**/*`), each literal entry of `rules:changes:paths` (`'@app-root/package-lock.json'`, `'@app-root/.prettierignore'`, `'@app-root/.nvmrc'`, `'@app-root/package.json'`, `'@app-root/stylelint.config.*'`) and each file of `cache:key:files`.
The token is replaced in the text when `bootstrap.sh` splices the fragment (TOOL-ROOT-17), so no path holds a variable for the application root, and no variable value holds another variable.

### UI-ROOT-21 — Four kinds of path never carry the token
- **kind:** req
- **depends:** UI-ROOT-20

1. A pattern that starts with `**/` (`**/package.json`, `**/.storybook/**/*`) already matches at any depth, below the application root too.
2. A path of `.claude/` (`.claude/stack/ui-web/**/*`, `.claude/ui-web.json`): the instruction layers stay in the repository root.
3. `.gitlab-ci.yml`.
4. A reference to a variable (`'$UI_WEB_SOURCE_INPUT'`): it takes the value of the variable, which UI-ROOT-20 already marks.
The default of `UI_WEB_SOURCE_INPUT` and `UI_RN_SOURCE_INPUT` starts with `**/` and so stays as it is.

### UI-ROOT-22 — Rendered for the repository root, the block of every set of UI layers has no trace of the application root
- **kind:** req
- **depends:** UI-ROOT-20, TOOL-ROOT-19, TOOL-ROOT-23, TOOL-ROOT-2

With no layout file, no `appRoot` key or `"appRoot": "."`, the managed block written for each set of the layers `ui`, `ui-web`, `ui-react-native`, `angular` and `react` equals the block spliced from the same fragments with every token deleted and every line marked `# @app-root-only` left out (TOOL-ROOT-19).
It holds no comment and no command that exists only for an application root other than the repository root. The comment lines of the fragments are part of the block, so a fragment adds none for the application root without the marker.

### UI-ROOT-23 — Rendered for `app`, no path of the application is left anchored at the repository root
- **kind:** req
- **depends:** UI-ROOT-20, UI-ROOT-21, TOOL-ROOT-18

In the block rendered for `{ "appRoot": "app" }`, each literal entry of `rules:changes:paths`, each file of `cache:key:files` and the default of each `*_INPUT` variable is below `app/`, or starts with `**/`, or is one of the paths of UI-ROOT-21 (`.gitlab-ci.yml`, a path of `.claude/`, a reference to a variable). The block holds no `@app-root/`.
This holds for every fragment of the layers `ui`, `ui-web`, `ui-react-native`, `angular` and `react`, including one added later.

### UI-ROOT-25 — `rules:changes:paths` takes the path literally, so a literal entry holds the application root and an entry that is a variable reference holds the variable's value
- **kind:** req
- **depends:** UI-ROOT-20, UI-ROOT-27, CI-FP-4

GitLab expands `$VAR` and `${VAR}` in `rules:changes:paths` from the variables of the job (the defaults job, then the hook), and an undefined variable matches nothing (as the comments of the fragments record, measured on GitLab CE). A path is matched from the repository root.
So a literal entry carries the token and is `app/package-lock.json` for `app`, and an entry `'$UI_WEB_STYLE_INPUT'` is left as it is: it matches `app/design/style/**/*` because the default of the variable carries the token (UI-ROOT-27).

### UI-ROOT-26 — `cache:key:files` holds the lockfile with the token and no variable, and the cache entry for a lockfile keeps its prefix and paths
- **kind:** req
- **depends:** UI-ROOT-20, UI-WEB-93

`cache:key:files` is a list of literal paths of the checkout, at most two files per key. Each of the three entries per job holds exactly one lockfile: `@app-root/package-lock.json`, `@app-root/pnpm-lock.yaml`, `@app-root/yarn.lock`. For `app` the key is therefore derived from `app/package-lock.json` and the like, and for the repository root from the file of the root as before.
The `prefix:` (`ui-deps-npm`, `ui-deps-pnpm`, `ui-deps-yarn`), the `paths:` and the `policy:` of each entry are not changed by the application root.

### UI-ROOT-27 — The defaults of the input variables carry the token, so the variable that a `rules:changes` entry names matches below the application root
- **kind:** req
- **depends:** UI-ROOT-20, UI-ROOT-25

Every default of `UI_WEB_STYLE_INPUT`, `UI_WEB_TOKENS_INPUT`, `UI_WEB_ENTITIES_INPUT`, `UI_WEB_COMPONENTS_INPUT`, `UI_WEB_FORMAT_INPUT`, `UI_WEB_BOARD_DESIGN_INPUT`, `UI_WEB_BOARD_GLOBAL_INPUT`, `UI_WEB_BOARD_SOURCE_INPUT` and of the `UI_RN_*_INPUT` variables that start with a folder of the application (`design/...`, `src/...`) is written with the token.
Rendered for `app`, `UI_WEB_FORMAT_INPUT` is `app/src/**/*` and `UI_WEB_STYLE_INPUT` is `app/design/style/**/*`; for the repository root they are `src/**/*` and `design/style/**/*`.

### UI-ROOT-28 — A value that a project hook sets for an input variable is used as written, relative to the repository root
- **kind:** req
- **depends:** UI-ROOT-27, CI-FP-4

No job and no script adds the application root to the value a hook sets, and the token is not replaced in a hook, because a hook is the project's own file and not a fragment. A project that keeps its application in `app` and overrides `UI_WEB_FORMAT_INPUT` writes `app/packages/**/*` itself.
The value reaches the job and the `rules:changes` entry that names the variable unchanged.

### UI-ROOT-29 — The README of each UI layer says that a hook value of an input variable is relative to the repository root and that each whole-command variable runs in the application root
- **kind:** req
- **depends:** UI-ROOT-28, UI-ROOT-32, UI-ROOT-22, TOOL-ROOT-23

`stack/ui-web/README.md` and `stack/ui-react-native/README.md` each state, next to the input variables, that a value set in the project hook is used as written, relative to the repository root. They state, next to the whole-command variables of their layer, that each runs in the application root, and that the lockfile of the install is looked for there.
The statement is in the README and not in a fragment comment, because a fragment comment without the marker of TOOL-ROOT-23 would be part of the block for the repository root (UI-ROOT-22). Each README names the variables of its layer next to the phrases `relative to the repository root` and `application root`.

### UI-ROOT-30 — The lockfile lookup and the dependency install of the screenshot, accessibility and board jobs run in the application root
- **kind:** req
- **depends:** UI-WEB-42, UI-RN-48, TOOL-ROOT-9

With an application root `app`, the job looks for `package-lock.json`, `pnpm-lock.yaml` and `yarn.lock` in `app/` and runs the install command of the one it finds with `app/` as its working directory (`npm ci --no-audit --no-fund`, `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`). A lockfile in the repository root is not looked for and does not count.
Two lockfiles in `app/`, or none, is exit 2, as UI-WEB-42 says. Without the layout file the lookup and the install run in the repository root.
The job finds the root from its own working directory by the reader of TOOL-ROOT-9, whether it starts in the repository root or in the application root.

### UI-ROOT-31 — A refusal for a missing or doubled lockfile names the application root when one is set, and the repository root when none is
- **kind:** req
- **depends:** UI-ROOT-30

With the application root `app`, the message "more than one lockfile" and the message "no lockfile" say `in the application root (app)` in place of `in the repository root`, and keep the rest: the lockfiles found or the three looked for, and the hint to set `UI_WEB_INSTALL` or `UI_RN_INSTALL`. Exit code 2.
Without the layout file, or with `.`, both messages say `in the repository root`.
Applies to the web and the React Native job scripts alike, and to each of their jobs that installs.

### UI-ROOT-32 — The whole-command overrides run in the application root
- **kind:** req
- **depends:** UI-WEB-43, UI-RN-49, UI-ROOT-30, UI-ROOT-28

`UI_WEB_INSTALL`, `UI_RN_INSTALL`, `UI_WEB_STORYBOOK_BUILD`, `UI_RN_STORYBOOK_BUILD`, `UI_WEB_APP_START`, `UI_RN_APP_START`, `UI_WEB_ROUTES` and `UI_RN_ROUTES` run with the application root as the working directory. A value written for a repository whose application is in the root, for example `yarn install --immutable`, so works unchanged.
Their relative paths are therefore relative to the application root, unlike the input variables of UI-ROOT-28. With `UI_WEB_INSTALL` set no lockfile is looked for (UI-WEB-43), in the application root either.

### UI-ROOT-33 — The Storybook build and the application start run in the application root, and the Angular command finds `angular.json` there
- **kind:** req
- **depends:** UI-ROOT-32, UI-WEB-33, UI-ANG-37, UI-WEB-577

The resolved Storybook command (the consumer's non-empty value; else the build script of a platform layer, UI-WEB-577; else `npx storybook build -o storybook-static`) and the application start command of the accessibility job run with the application root as the working directory.
`angular-storybook-build.sh` reads `angular.json` in its working directory (UI-ANG-37), so it reads the one of the application root; the fragment passes no path to it. The script itself is still run by the path of the instruction layer, `.claude/stack/angular/tooling/`, of the repository root.

### UI-ROOT-34 — The Storybook build ends in `storybook-static/` of the repository root, where the artifacts, the reuse and the board look for it
- **kind:** req
- **depends:** UI-ROOT-33, UI-WEB-128, UI-BRD-50, UI-WEB-33

A build command that runs in the application root writes the directory `storybook-static` there (UI-WEB-33: the output directory is `storybook-static` in every case). For a non-root application the job moves it to `storybook-static` of the repository root once the build ends, so no copy stays in the application root. A `storybook-static` that an earlier run left in the repository root is replaced by the new build, never merged with it.
So the artifact path `storybook-static/`, the reuse of the build by the board job and the `--storybook storybook-static` of the board name the same place for every value of `appRoot`. With the repository root nothing moves.
If the directory is missing after the build, the job's existing missing-build message applies and is not changed.

### UI-ROOT-35 — Artifacts, the dependency cache folders and the report folders keep their place relative to the repository root
- **kind:** req
- **depends:** UI-ROOT-30, UI-WEB-93

The `artifacts:paths` of every job (`ui-web-screenshots/`, `storybook-static/` and the like) and the `cache:paths` (`.ui-deps-cache/npm/`, `.ui-deps-cache/pnpm/`, `.ui-deps-cache/yarn/`) carry no token and read the same for every value of `appRoot`. The variables `npm_config_cache`, `npm_config_store_dir` and `YARN_CACHE_FOLDER` stay absolute under `$CI_PROJECT_DIR`, so a command that runs in the application root writes the download store to the same place.
The output directory a job script writes its reports to is given to the checkers as a path of the repository root, whatever the working directory of the install and the build. No tracker tool that fetches an artifact changes.

### UI-ROOT-36 — The format jobs check the same files, with the same ignore file and configuration, as `prettier` started in the application root
- **kind:** req
- **depends:** UI-FMT-4, UI-FMT-5, UI-ROOT-27, UI-ROOT-22, TOOL-ROOT-23

For `ui-web-format` and `ui-react-native-format` with the application root `app`, the set of files checked is the set `prettier --check` started in `app/` over the source and style globs reports: the ignore files (`.prettierignore` and `.gitignore`) are those of `app/`, and the configuration of each file is the one Prettier finds from the file upward, so `app/prettier.config.cjs` applies.
A file the ignore file of `app/` lists is not checked, and an unformatted file below `app/` fails the job with its path from the repository root. For `app` the command line reaches the ignore files and the configuration of `app/` through a line marked as TOOL-ROOT-23 says; for the repository root that line is absent (UI-ROOT-22).

### UI-ROOT-37 — For the repository root a job script starts every command in the repository root and its messages name the repository root
- **kind:** req
- **depends:** UI-ROOT-22, UI-ROOT-30, UI-ROOT-31

For a project without the layout file, or with `.`, each job script of the web and React Native layers (`ui-web-screenshots-job.sh`, `ui-web-a11y-job.sh`, `ui-rn-screenshots-job.sh`, `ui-rn-a11y-job.sh`, `ui-rn-board-job.sh`) starts every command (the install, the Storybook build, the application start) with the repository root as the working directory, in every mode (`auto`, `full`, `install`, `build`, `reuse`, `preflight`, `ondemand`), and each message that names a directory names the repository root.
