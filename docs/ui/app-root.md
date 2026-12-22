### UI-ROOT-1 — In the facts of the UI layers, "the root" of a source path is the application root of `.claude/project-layout.json`, and the configuration files stay in the repository root
- **kind:** req
- **depends:** TOOL-ROOT-7, UI-DSG-35, UI-TRN-25, TOOL-ROOT-1, TOOL-ROOT-8, TOOL-ROOT-9, TOOL-ROOT-10

The application root is the directory that the shared reader (TOOL-ROOT-7) returns: the `appRoot` directory of the layout file, or the repository root when the file is absent, has no key or names `.`.
Wherever a fact of the UI layers speaks of the root, the repository root or a repo-relative path in connection with sources (`src/`, `design/`, locale files, glossary files, `tsconfig`, `.storybook`, `node_modules`) or with a path written in a `.claude/ui-*.json` file, it means the application root. The `.claude/ui-*.json` files, `.claude/project-layout.json` and `.claude/docs-facts.json` are read from the repository root. The write-boundary project root of UI-DSG-35 and UI-TRN-25 stays the top of the git working tree.
With `appRoot` set to `app`, `src/ui/base/<group>/<name>` names `app/src/ui/base/<group>/<name>`.

### UI-ROOT-2 — Without a layout file that names an `appRoot`, every script, hook and guard of the UI layers gives the same output, exit code and verdict as before
- **kind:** req
- **depends:** UI-ROOT-1, TOOL-ROOT-2, TOOL-ROOT-10

An absent layout file, a file without the key and the value `.` are one case: each script, hook and tracker guard of the UI layers prints the same bytes, exits with the same code and gives the same verdict as it did before the setting existed, whatever the working directory or an explicit `--root`.

### UI-ROOT-3 — A path in `.claude/ui-*.json` is relative to the application root, and the file itself is read from the repository root
- **kind:** req
- **depends:** UI-ROOT-1, UI-LNK-1, UI-AFF-8, UI-LOC-2, UI-DSG-5

With `appRoot` set to `app`, `"components": ["src"]` in `.claude/ui-linkage.json` names `app/src`, and `"localeDir": "locales"` in `.claude/ui-locale.json` names `app/locales`; the files are read from `.claude/` of the repository root, not of `app/`.
The rules of those facts that refuse a path that is absolute, holds a `..` segment that leaves the root, or equals the root after normalization apply to the application root: a path that resolves outside it is refused as it was refused outside the repository.

### UI-ROOT-4 — Printed paths and the paths of JSON output are relative to the application root, so the two layouts give equal findings
- **kind:** req
- **depends:** UI-ROOT-1, UI-ROOT-2

A file below the application root is printed with a `/`-separated path relative to it, exactly as it reads for the same project laid out in the repository root: a finding for `app/src/ui/base/a/b/b.ts` is printed as `src/ui/base/a/b/b.ts`. This holds for text lines, `--json` output, a reason and a message.
The findings of a project and of the same project laid out with `appRoot` set are therefore equal, line by line. The one exception is a file outside the application root, the layout file or a `.claude/` configuration file: it is printed relative to the repository root (`.claude/project-layout.json`).

### UI-ROOT-5 — A command gives the same findings started in the repository root or in the application root; a path to read is taken as written when it exists from the working directory, and a directory to write and the Storybook build come from the working directory
- **kind:** req
- **depends:** UI-ROOT-1, TOOL-ROOT-9

Started in the repository root or in the application root, the same command with the same arguments reads the same sources, prints the same lines and exits with the same code. The default of `--root` and the default of every source directory is the application root, whichever the starting directory.
A path to read (a mockup, an element list, a source directory), given as an argument, is taken as written when it exists from the working directory, otherwise from the application root; a path that exists from neither is the usage error that the command already gives.
A directory that a command writes (the board, the reports, the shots) and the Storybook build that it reads, given as an option or by default, is taken from the working directory whatever exists elsewhere: a job started in the repository root finds and leaves `storybook-static` and `ui-board` there, a command started in the application root uses the build that lies there. Without a layout file they are resolved as before.

### UI-ROOT-6 — A configured path that repeats the application root, is absent below it and present below the repository root, is a usage error that says to drop the prefix
- **kind:** req
- **depends:** UI-ROOT-3, UI-ROOT-4

With `appRoot` `app`, a path `app/src` in a `.claude/ui-*.json` file that does not exist as `app/app/src` and does exist as `app/src` from the repository root makes the script exit 2 with one message that names the file, the key, the path and the fix: write `src`, without the `app/` prefix.
A path that exists below the application root is never judged by this rule, and a path absent in both places is judged as before. The error stops a project that had worked around the missing setting from getting an empty, green result.

### UI-ROOT-7 — Every script of the layers `ui`, `ui-web`, `ui-react-native`, `angular` and `react` reads sources and configuration lookups below the application root
- **kind:** req
- **depends:** UI-ROOT-1, UI-ROOT-4, UI-ROOT-5, UI-ENT-1, TOOL-ROOT-7

The scripts that discover entities, check linkage, locale and structure, work out the affected set, build the board, estimate, take screenshots, check accessibility and embedded samples, check icons, tokens, stylelint rules and class ownership, check the Angular and the React structure and lint React Native sources read `src/`, `design/`, locale files, `.storybook`, `tsconfig`, the glossary and the `node_modules` lookups below the application root, and the `.claude/ui-*.json` files from the repository root. The directories that a command writes and the Storybook build that it reads are the exception of UI-ROOT-5.
Run on a fixture whose application lies in `app/`, each gives the findings of UI-ROOT-4 that it gives on the same fixture laid out in the repository root.

### UI-ROOT-8 — A shared tool configuration extended through `../.claude/...` works from a package in the application root, started in either directory
- **kind:** req
- **depends:** UI-ROOT-1, UI-ROOT-5

`stylelint.config.cjs`, `prettier.config.cjs`, `eslint.config.cjs` and `eslint.boundaries.mjs` of the layers, and the packages, plugins and parsers they name, load and apply when the package of the project lies in the application root, its packages are installed there only, and it extends the configurations by a path through `../.claude/...`. A plugin that the project registers itself as well is the same object as the one of the configuration, so ESLint accepts both.
The tool gives the same result when it is started in the repository root and when it is started in the application root.

### UI-ROOT-9 — Each command of a layer's `localChecks` and of its README works unchanged from the repository root and from the application root
- **kind:** req
- **depends:** UI-ROOT-2, UI-ROOT-5, UI-ROOT-7

The commands named in the `localChecks` of each `layer.json` of the layers of UI-ROOT-7 and the commands that their READMEs show give the same result started in either directory, the path of the script written as it is reached from there (`.claude/...` or `../.claude/...`) and the arguments the same text. This includes `angular-structure.mjs src` and `react-structure.mjs src`, whose argument `src` names the source directory below the application root when it does not exist from the working directory.
A project without the layout file runs them from the repository root as before (UI-ROOT-2).

### UI-ROOT-10 — A changed layout file or `.claude/` configuration file is a configuration change for the affected lookup: a full lookup
- **kind:** req
- **depends:** UI-AFF-19, UI-AFF-20, UI-ROOT-4

When the changed paths include `.claude/project-layout.json`, `.claude/ui-linkage.json` or `.claude/ui-affected.json`, the affected lookup returns `full run` with the reason of UI-AFF-19, the path in the reason relative to the repository root, and no `ignore` entry can hide it, although the file lies outside the application root.
Other changes outside the application root are dropped as UI-AFF-20 drops them. The changed paths listed are relative to the application root.

### UI-ROOT-11 — The Designer write boundary judges a path by its place below the application root, and the right shape outside it is refused
- **kind:** req
- **depends:** UI-DSG-5, UI-DSG-6, UI-DSG-35, UI-DSG-132, UI-ENT-2, UI-ROOT-1

With `appRoot` `app`, `app/src/ui/base/a/b/design/b.css` is allowed and `src/ui/base/a/b/design/b.css` in the repository root is refused, since a path is matched against the shapes of UI-ENT-2 after the application root is removed from its front. A target outside the application root is allowed only where UI-DSG-6 allows it by a configured path, or as UI-DSG-132 allows a temporary file; `.claude/` and the layout file are never allowed.
The design directory of UI-DSG-5 and the entries of `styleLayer` name paths below the application root. Without the layout file the verdicts are those of UI-DSG-6.

### UI-ROOT-12 — The Translator guard judges a path by its place below the application root, and the right shape outside it is refused
- **kind:** req
- **depends:** UI-TRN-23, UI-TRN-6, UI-TRN-25, UI-ROOT-3

With `appRoot` `app` and `localeDir` `locales`, a write to `app/locales/en.json` is allowed and a write to `locales/en.json` in the repository root is refused. A `glossary` entry of `.claude/ui-translator.json` names a file below the application root.
A `localeDir` that resolves to the application root or outside it is refused as UI-TRN-23 refuses the repository root. Without the layout file the verdicts are those of UI-TRN-6.

### UI-ROOT-13 — A layout file that cannot be used makes the scripts exit 2 and the hooks refuse every write, with a message that names the file
- **kind:** req
- **depends:** TOOL-ROOT-4, TOOL-ROOT-3, TOOL-ROOT-6, UI-ROOT-11, UI-ROOT-12

A script that finds a layout file refused by TOOL-ROOT-3 or TOOL-ROOT-4, or an `appRoot` directory that does not exist (TOOL-ROOT-6), exits 2 with one message naming `.claude/project-layout.json` and the fix. It never continues with the repository root.
The Designer boundary and the Translator guard refuse every write with the same message: a boundary that opens on a configuration error is no boundary.

### UI-ROOT-14 — The tracker guards read the layout file at the same ref as the other files they read
- **kind:** req
- **depends:** MCP-WI-30, MCP-WI-31, UI-ROOT-1

The guard that validates the palette element IDs of a Task (MCP-WI-30) and the guard that derives the debt lines (MCP-WI-31) read `.claude/project-layout.json` at the ref at which they read `.claude/ui-linkage.json` and the palette: the default branch for those guards. They read the layout file once per run and use its `appRoot` for every path of that run.
A 404 for the file means the repository root.

### UI-ROOT-15 — A layout file that cannot be read or validated at the ref fails the tracker guards closed, like their other configuration
- **kind:** req
- **depends:** TOOL-ROOT-3, TOOL-ROOT-4, UI-ROOT-14, MCP-WI-30

A read of the layout file that fails other than with a 404, content that TOOL-ROOT-3 or TOOL-ROOT-4 refuses, or an `appRoot` that names a tree with no such directory, makes the guard refuse the write or the close with a message that names the file and the failed read.
The guard never falls back to the repository root, and a write that leaves the UI-elements field untouched is not validated, as before.

### UI-ROOT-16 — The tracker guards apply the entity path shapes below the application root
- **kind:** req
- **depends:** UI-ENT-1, UI-ROOT-4, UI-ROOT-14, UI-ENT-2, UI-ENT-3, MCP-WI-30, MCP-WI-31

With `appRoot` `app`, the guards find the passports of the palette in the tree below `app/` as the entity discovery finds them (UI-ENT-1, UI-ENT-3) and judge each path by the shapes of UI-ENT-2 after `app/` is removed. A passport in the repository root with the right shape, `src/ui/base/<group>/<name>/design/<name>.json`, is no entity.
The component paths of the debt lines are taken relative to the application root, as UI-ROOT-4 prints them.

### UI-ROOT-17 — The fact-content check of `docs-facts.cjs` recognises the entity path shapes below the application root
- **kind:** req
- **depends:** UI-DSG-36, UI-ENT-2, UI-ROOT-1, UI-ROOT-13

With `stack/ui` selected, the off-limits places of UI-DSG-36 are the `design/` subfolders of the entity folders below the application root and the design directory of `.claude/ui-design.json` below it; a repo-file asset of a fact with the path `app/src/ui/base/a/b/design/b.css` is an error where the application root is `app`, and `src/ui/base/a/b/design/b.css` is not.
The check reads the layout file from the working tree, and a file refused by UI-ROOT-13 makes `check` fail with a message naming the file. With `stack/ui` not selected the check behaves as before.

### UI-ROOT-18 — Entity discovery takes the application root as its root, and the entity paths it returns are relative to it
- **kind:** req
- **depends:** UI-ENT-4, UI-ENT-6, UI-ENT-1, UI-ENT-3, UI-ROOT-4

The module of UI-ENT-1 walks the application root, skipping `node_modules`, and the `design` folder directly under the application root is the global design directory. The `path`, `passport` and every other path of an entry (UI-ENT-3) and of a problem (UI-ENT-4) are relative to the application root.
Directories of the old layout (UI-ENT-6) are looked for below the application root.

### UI-ROOT-19 — A project laid out with `appRoot` and the same project laid out in the repository root give equal findings from every starting directory
- **kind:** req
- **depends:** UI-ROOT-4, UI-ROOT-5, UI-ROOT-7

For a fixture whose application lies in `app/` and the same fixture with the application in the repository root, every script of UI-ROOT-7 prints equal lines and exits with equal codes, started in the repository root and in `app/`; a file that a command writes has equal content and lies in the directory of UI-ROOT-5.
A difference that remains is a file outside the application root, printed relative to the repository root (UI-ROOT-4).
