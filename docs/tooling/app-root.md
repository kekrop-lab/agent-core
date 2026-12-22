### TOOL-ROOT-1 — `.claude/project-layout.json` holds one key, `appRoot`, and an absent file, an absent key or the value `.` all mean the repository root
- **kind:** req

The file is a JSON object whose only accepted key is `appRoot`, a string naming the directory, relative to the repository root, that holds the application sources (`src/`, `package.json`, `pom.xml` and the like). `.claude/`, `docs/` and `.gitlab-ci.yml` stay in the repository root.
A missing file, a file without the key and `"appRoot": "."` are the same thing: the application root is the repository root. One repository has one application root; the file has no list form.

### TOOL-ROOT-2 — A project without the file, or one that names `.`, sees no change in any output of any script
- **kind:** req
- **depends:** TOOL-ROOT-1, TOOL-ROOT-10, TOOL-ROOT-42

For such a project the `.gitlab-ci.yml` managed block and the `.claude/instructions.yml` that `bootstrap.sh` writes are byte-identical to what it wrote without the setting, the drift guard prints the same report and exits with the same code, and no script reads from or writes to a directory other than the one it used before.
No script creates `.claude/project-layout.json`; only `/onboard` does, after an answer (TOOL-ROOT-42). The shared reader returns the starting directory as it was given (TOOL-ROOT-10).

### TOOL-ROOT-3 — A bad layout file is an error that names the file, the key and the fix, and never falls back to the repository root
- **kind:** req
- **depends:** TOOL-ROOT-1, TOOL-ROOT-12, TOOL-ROOT-16

An unknown key, content that is not parseable JSON (an empty file included), a top-level value that is not an object, and an `appRoot` that is not a string are each refused. The message names `.claude/project-layout.json`, the offending key (or the file as a whole) and what to change.
The shared reader raises the error to its caller, and `bootstrap.sh` stops with exit code 1 (TOOL-ROOT-12). No script continues as if the file were absent.
The file is also refused when its text holds a backslash anywhere or the key `appRoot` more than once, so that every accepted file has one literal value that `sh` and a JSON parser read identically (TOOL-ROOT-16).

### TOOL-ROOT-4 — An `appRoot` value is a normalized relative path of `/`-separated segments from `[A-Za-z0-9._-]`, or the single value `.`
- **kind:** req
- **depends:** TOOL-ROOT-3

Accepted: `app`, `apps/web`, `my-app_2`, `.`, `a.b`. Each segment is non-empty, is neither `.` nor `..` and does not end with a dot; the value has no leading or trailing `/` and no backslash. The charset is that narrow because the value is written into YAML and shell.
Refused, each with the error of TOOL-ROOT-3 naming the value: the empty string, `/app`, `app/`, `./app`, `a//b`, `a/../b`, `..`, `app\web`, `my app`, `a$b`, `a'b`, `docs.`, `app.`. Only the whole value `.` may contain a `.` segment.

### TOOL-ROOT-5 — `.claude`, `docs` and `.git`, and any path below them, are refused as an application root
- **kind:** req
- **depends:** TOOL-ROOT-3, TOOL-ROOT-4

`.claude`, `.claude/x`, `docs`, `docs/app`, `.git` and `.git/x` are refused with the error of TOOL-ROOT-3; `docsx`, `.github` and `app/docs` are accepted. The first segment is compared without regard to letter case, so `Docs` is refused too.
The reason is that these folders belong to the instruction layers, the fact corpus and the git metadata and stay in the repository root.

### TOOL-ROOT-6 — The shared reader refuses an application root whose directory does not exist, and `bootstrap.sh` checks only the form of the value
- **kind:** req
- **depends:** TOOL-ROOT-4, TOOL-ROOT-12

When a script asks the reader for the application root and the configured directory is missing or is a file, the reader raises an error that names the directory, the layout file and the fix (create the directory or correct the value).
`bootstrap.sh` does not test that the directory exists: a project may add the layout file in the same change that moves its sources.

### TOOL-ROOT-7 — Every node script reads the layout file through one module under `tooling/`, required by the same relative path in this repository and in a consumer
- **kind:** req
- **depends:** TOOL-ROOT-1

The module `tooling/project-layout.cjs` is vendored to `.claude/tooling/project-layout.cjs`. A script under `stack/<layer>/tooling/` requires it as `../../../tooling/project-layout.cjs`, which resolves in the source tree and in a consumer's `.claude/` alike.
From a starting directory the module gives two directories: the repository root, where `.claude/` lies, and the application root. No other node script parses the layout file.

### TOOL-ROOT-8 — Started in the repository root, the reader returns that directory and its `appRoot` subdirectory
- **kind:** req
- **depends:** TOOL-ROOT-6, TOOL-ROOT-7

With `.claude/project-layout.json` holding `{ "appRoot": "app" }` in the starting directory, the repository root is the starting directory and the application root is its `app` subdirectory.
A command run by an agent or in CI starts here.

### TOOL-ROOT-9 — Started in the application root or anywhere else inside the work tree, the reader finds the same two directories
- **kind:** req
- **depends:** TOOL-ROOT-6, TOOL-ROOT-7, TOOL-ROOT-10

When the layout file names `app` and the starting directory is `app`, a folder below it, or any other folder of the repository (`docs`, an infrastructure folder), the reader finds the file in the nearest ancestor and returns that ancestor as the repository root and its `app` subdirectory as the application root.
A package script run in the application root gets the same pair as a command run in the repository root.

### TOOL-ROOT-10 — Without a layout file that names a non-root `appRoot`, the reader returns the starting directory unchanged for both roots, and the search never leaves the git work tree
- **kind:** req
- **depends:** TOOL-ROOT-1, TOOL-ROOT-7

An absent file, an absent key or the value `.` makes both the repository root and the application root equal to the starting directory, whatever that directory is, so an explicit `--root`, a fixture or a working directory behaves as it does without the setting.
The search for the file climbs from the starting directory to the first directory that holds `.git`, inclusive, and never above it; with no such ancestor only the starting directory is examined.

### TOOL-ROOT-11 — The layout file is project-owned: `bootstrap.sh` never writes, seeds or lists it, and the drift guard does not report it as an extra file
- **kind:** req
- **depends:** VEN-PFILE-6, VEN-PFILE-7, VEN-SEED-6, TOOL-ROOT-1

No layer declares the file and no template exists for it. `bootstrap.sh` neither creates, rewrites nor removes it and `.claude/instructions.yml` does not list it.
Committed or untracked, with any layer selection (`core` and `tooling` alone included), it is not file-list drift, unlike an undeclared file under `.claude/` (VEN-PFILE-7).

### TOOL-ROOT-12 — `bootstrap.sh` reads and validates the layout file in its preflight and a refusal leaves the target untouched
- **kind:** req
- **depends:** TOOL-ROOT-3, TOOL-ROOT-4, TOOL-ROOT-5, VEN-BOOT-12

Before the first write, in the same pass as the toolchain check (VEN-BOOT-12), `bootstrap.sh` reads the target's `.claude/project-layout.json` and applies the rules of TOOL-ROOT-3, TOOL-ROOT-4 and TOOL-ROOT-5. A refusal exits with code 1 and an `ERROR` that names the file, the key and the fix, and writes nothing.
The sync entry points take no new flag: they run `bootstrap.sh`, which reads the target's own file.

### TOOL-ROOT-13 — A non-root `appRoot` is recorded as one `# app-root: <value>` line of `.claude/instructions.yml`; for the repository root no line is written
- **kind:** req
- **depends:** TOOL-ROOT-12, VEN-BOOT-16

With `{ "appRoot": "app" }` the manifest holds exactly one line `# app-root: app` among its `#` header lines, after `# layers:`; `sha256sum -c --strict` still verifies the manifest (VEN-BOOT-16).
With an absent file, an absent key or `.` the manifest has no such line and is byte-identical to the manifest written without the setting.

### TOOL-ROOT-14 — The recorded line is regenerated from the layout file on every run and never carried forward
- **kind:** req
- **depends:** TOOL-ROOT-13, VEN-BOOT-17

A re-run at the same tag with an unchanged file leaves the manifest byte-identical (VEN-BOOT-17). A changed value rewrites the line; a removed file, a removed key or `.` removes it.
The line is a record of the file at the last sync and is the one thing the drift check compares against.

### TOOL-ROOT-15 — The drift guard fails when the layout file and the recorded line disagree, and says to run the sync again at the same tag
- **kind:** req
- **depends:** TOOL-ROOT-13, TOOL-ROOT-14

The guard exits 1 when the file names a non-root value and the manifest has no line, when the manifest has a line and the file is absent, has no `appRoot` or names `.`, and when the two values differ (added, removed, changed).
The message names `.claude/project-layout.json` and the `# app-root:` line of `.claude/instructions.yml`, prints both values (`none` for an absent one) and says to run the sync again at the same tag. Agreement adds no output line and no failure.

### TOOL-ROOT-16 — The drift guard reads the layout file with `sh`, `awk` and coreutils only and checks the value's agreement, not its form
- **kind:** req
- **depends:** TOOL-ROOT-15, TOOL-ROOT-3, TOOL-ROOT-4, VEN-SYNC-4

The guard keeps the tool requirements of VEN-SYNC-4: no node is needed. It extracts the string value of `appRoot` from the file, tolerating CRLF and any spacing of the JSON; a file from which it extracts no value counts as having none.
For every file `bootstrap.sh` accepts (TOOL-ROOT-3) the value the guard extracts equals the value `bootstrap.sh` records, so a sync never leaves the guard red. Whether the value is well-formed (TOOL-ROOT-4) is judged by `bootstrap.sh` and the shared reader; the guard only compares.

### TOOL-ROOT-17 — A CI fragment marks a root-anchored path with the explicit token `@app-root/`, which `bootstrap.sh` replaces with the application root when it splices the fragment
- **kind:** req
- **depends:** TOOL-ROOT-13, VEN-WIRE-3

With `appRoot` set to `app`, the fragment text `cd @app-root/src` becomes `cd app/src` in the managed block of `.gitlab-ci.yml`, in every fragment of every selected layer. A path without the token is never changed; nothing is guessed from the text of a path.
The vendored copy of the fragment under `.claude/` keeps the token, so its manifest hash is the hash of the tag's file.

### TOOL-ROOT-18 — The token never reaches the consumer's `.gitlab-ci.yml`
- **kind:** req
- **depends:** TOOL-ROOT-17

After any `bootstrap.sh` run, whatever the value of `appRoot`, the `.gitlab-ci.yml` of the target contains no `@app-root/` from a fragment: the token is replaced with `<value>/` for a non-root value and deleted for the repository root.
A fragment's top-level keys are read from the fragment as shipped, token included, so the token never changes which keys are checked.

### TOOL-ROOT-19 — For the repository root the spliced block is byte-identical to the block spliced without the token
- **kind:** req
- **depends:** TOOL-ROOT-2, TOOL-ROOT-17, TOOL-ROOT-18, TOOL-ROOT-23, TOOL-CIFRAG-5

With an absent file, an absent key or `.`, the block equals the one spliced from the same fragments with every `@app-root/` deleted, comment lines included, and every app-root-only line removed (TOOL-ROOT-23): a fragment without a token yields the same bytes under every value (TOOL-CIFRAG-5).
