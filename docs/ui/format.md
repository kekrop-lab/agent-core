### UI-FMT-1 — The two TypeScript UI layers ship one Prettier config, with a print width of 120, single quotes and the overrides the platform layers supply
- **kind:** req
- **depends:** UI-WEB-1, UI-RN-1, UI-LAY-13, UI-ANG-80

`stack/ui-web` and `stack/ui-react-native` ship one shared Prettier config, one source that both layers vendor with no copy of it in either layer.
It sets `printWidth` to 120 and `singleQuote` to true, and leaves every other option at the Prettier default.
It holds no override of its own and names no framework: its overrides are those the vendored layers supply (UI-LAY-13). A project without `stack/angular` (UI-ANG-80) therefore gets no `angular` parser, and Prettier reads its `*.html` files as plain HTML.

### UI-FMT-2 — A `.prettierignore` template lists what Prettier never formats, and the consumer's root config is one line that re-exports the shared config
- **kind:** req
- **depends:** UI-FMT-1, UI-FMT-4, UI-FMT-5, UI-FMT-10, UI-WEB-55, UI-RN-7, UI-ROOT-1

The layers ship a `.prettierignore` template that excludes the generated `*.inline.css` copies (UI-WEB-55), the generated `tokens.ts` (UI-RN-7), the screenshot baselines, the lockfiles, `.claude/` and the directory of the design mockups.
The design directory at the application root (UI-ROOT-1) is excluded as a whole except its style layer `design/style/`, which stays formatted because the format jobs check it (UI-FMT-4, UI-FMT-5). The `design/` subfolder of an entity is treated as UI-FMT-10 says. The template also excludes `node_modules/`, `dist/` and `coverage/`.
The design directory is named `design` in the template; a consumer whose design directory has another name edits the lines that name it in its copy.
The consumer's Prettier config in its application root is one line that re-exports the shared config of UI-FMT-1, and the README of each layer shows that line.

### UI-FMT-10 — In the `design/` subfolder of an entity only the stylesheets are formatted, and the passport, the samples and the baselines are not
- **kind:** req
- **depends:** UI-FMT-4, UI-FMT-5, UI-STP-10, UI-STL-5, UI-STL-6, UI-WEB-55, UI-WEB-620

The `.prettierignore` template excludes the content of every `design/` subfolder (UI-STP-10) of the source tree except the stylesheets of the entity: `<name>.css` and the frame stylesheet (UI-WEB-620) in a web project, and `<name>.styles.ts`, `<name>.styles.ios.ts` and `<name>.styles.android.ts` in a React Native project (UI-STL-5, UI-STL-6). The format jobs check those stylesheets with the rest of the source (UI-FMT-4, UI-FMT-5).
The passport, the `samples/` folder and the `baselines/` folder stay excluded: data, drawings and images, not source. A generated `*.inline.css` copy (UI-WEB-55) stays excluded wherever it lies, also beside a stylesheet of a `design/` subfolder.

### UI-FMT-3 — Prettier is recorded in the version table of each layer's README and installed in the layer image, and a consumer lists the same version in its `package.json`
- **kind:** req
- **depends:** UI-WEB-22, UI-RN-35, TOOL-IMG-3, TOOL-IMG-4, TOOL-IMG-6

The README of `stack/ui-web` and the README of `stack/ui-react-native` each list Prettier in their tool-version table at one exact, current stable version (UI-WEB-22, UI-RN-35).
Both layer images carry that version, and a change of the image content carries a new image tag, so the default image tag of the CI fragments (TOOL-IMG-6) is the new one and equals the tag of the table.
A consumer lists Prettier in its `package.json` at the same version, so a local run formats as the CI job does; both READMEs say so.

### UI-FMT-4 — The job `ui-web-format` runs `prettier --check` on the layer image, installs nothing and is blocking
- **kind:** req
- **depends:** UI-FMT-1, UI-FMT-2, UI-FMT-3, UI-WEB-23, TOOL-IMG-3

The fragment of the job `ui-web-format` lies under `.claude/stack/ui-web/ci/`, and the job extends the hook `.ui-web-format-project`.
It runs `prettier --check --ignore-unknown --no-error-on-unmatched-pattern` over the source tree and the style layer of the consumer, with the exclusions of the consumer's ignore file (UI-FMT-2): a file of a type Prettier does not know is skipped, and an input glob that matches nothing is not an error. It runs on the image of `UI_WEB_IMAGE` (TOOL-IMG-3), which already carries Prettier (UI-FMT-3), so it installs nothing and the consumer's `package.json` need not list Prettier for CI.
It is blocking.

### UI-FMT-5 — The job `ui-react-native-format` runs `prettier --check` on the layer image, installs nothing and is blocking
- **kind:** req
- **depends:** UI-FMT-1, UI-FMT-2, UI-FMT-3, UI-RN-28, TOOL-IMG-4

The fragment of the job `ui-react-native-format` lies under `.claude/stack/ui-react-native/ci/`, and the job extends the hook `.ui-react-native-format-project`.
It runs `prettier --check --ignore-unknown --no-error-on-unmatched-pattern` over the source tree and the style layer of the consumer, with the exclusions of the consumer's ignore file (UI-FMT-2): a file of a type Prettier does not know is skipped, and an input glob that matches nothing is not an error. It runs on the image of `UI_RN_IMAGE` (TOOL-IMG-4), which already carries Prettier (UI-FMT-3), so it installs nothing and the consumer's `package.json` need not list Prettier for CI.
It is blocking.

### UI-FMT-6 — A format job has an input list like its sibling jobs, and a merge request pipeline holds the job only when an input changed
- **kind:** req
- **depends:** UI-FMT-4, UI-FMT-5, CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4, UI-LAY-13

The input list of `ui-web-format` and of `ui-react-native-format` follows CI-FP-2: the job's fragment, every vendored layer (`.claude/stack/**/*`, since the Prettier config reads them, UI-LAY-13), `.gitlab-ci.yml`, the Prettier config file and the ignore file of the consumer, `package.json`, and the source and style globs.
The source and style globs are variables with documented defaults, which the consumer overrides as CI-FP-4 says; the other paths of the list are not overridable.
On a merge request pipeline the job is present only when the merge request changes a path of its list (CI-FP-1); on every other pipeline it runs unfiltered (CI-FP-3).

### UI-FMT-7 — A failed format job names each unformatted file, and the fix is the formatter, never hand-edited whitespace
- **kind:** req
- **depends:** UI-FMT-4, UI-FMT-5

On a failure the output of a format job lists each unformatted file, which is the list `prettier --check` prints itself.
A red format job is fixed by running `prettier --write` on the listed files, never by editing whitespace by hand.

### UI-FMT-8 — The Coder and the Designer run `prettier --write` on the files they changed before every commit
- **kind:** req
- **depends:** UI-FMT-7, UI-WEB-4, UI-WEB-46, UI-RN-4

The `style.md` of `stack/ui-web` and the `style.md` of `stack/ui-react-native` each tell the Coder and the Designer to run `prettier --write` on the files they changed before every commit.
The Designer writes the style layer (CSS in a web project, `*.styles.ts` in a React Native project), so that rule covers those files too.
The Designer row of the `index.md` of `stack/ui-react-native` routes the Designer to `style.md` when writing a style file or the design tokens and names `style.md#rules` and `style.md#format`, so the rule reaches the Designer; the web index does the same (UI-WEB-46).
The role text sits in these on-demand layer files only and adds nothing to a role's core text.

### UI-FMT-9 — Where the format job is part of the consumer's pipeline, formatting is not a finding of the Reviewer
- **kind:** info
- **depends:** UI-FMT-4, UI-FMT-5, UI-FMT-8

Both `style.md` files, which the Reviewer rows of the two layer indexes already load, say that formatting is not a review finding where the format job of UI-FMT-4 or UI-FMT-5 runs in the consumer's pipeline: the job is the oracle.
No script checks this fact; the Reviewer applies it.

### UI-LAY-12 — A platform layer supplies Prettier overrides under the key `prettierOverrides` of its `layer.json`
- **kind:** req
- **depends:** VEN-ROLE-1, VEN-ROLE-4

`prettierOverrides` is an optional top-level key of `layer.json` (VEN-ROLE-1): a non-empty string, the path of a CommonJS module relative to the layer directory and inside it, with `/` separators.
The module exports an array of Prettier override entries, each an object with `files` (a non-empty string or a non-empty array of them) and `options` (an object). A layer without the key supplies none; the role mechanism ignores the key (VEN-ROLE-4).

### UI-LAY-13 — The shared Prettier config collects the overrides of the vendored layers itself, found from its own location
- **kind:** req
- **depends:** UI-LAY-12

The shared config reads the `layer.json` of every directory lying beside `stack/ui`, its own layer included (in a project `.claude/stack/*/layer.json`); a directory without one is skipped. It names no layer.
It finds them from its own location, never from the current directory, so the result is the same for Prettier started at the repository root, in an application root or in another directory by an editor plugin. A project config that only re-exports the shared config needs no edit.
Its `overrides` are the arrays of all declaring layers (UI-LAY-12) joined in byte order of the layer name, each in its own order. All of them apply; where two entries match one file and set the same option, the later one wins.

### UI-LAY-14 — A broken `prettierOverrides` entry stops the Prettier run with an error naming the layer, never a run without the override
- **kind:** req
- **depends:** UI-LAY-12, UI-LAY-13

Each of these is an error: a `layer.json` beside `stack/ui` that is not a JSON object, a `prettierOverrides` that is not a non-empty relative path inside the layer with `/` separators, a path that names no file, a module that throws while loading and an export that is not what UI-LAY-12 describes.
Loading the shared config then throws one message that names the layer (`stack/<name>`) and the cause. Prettier cannot load its config, so it formats and checks no file and exits non-zero. No layer is skipped, and no file is formatted with a default parser in place of the missing one.
