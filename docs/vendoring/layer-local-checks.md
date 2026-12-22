### VEN-LCHK-1 — A stack layer declares its cheap local checks in the `localChecks` key of its manifest
- **kind:** req
- **depends:** VEN-ROLE-1, VEN-ROLE-4, TLS-27

The manifest `stack/<name>/layer.json` (VEN-ROLE-1) carries an optional `localChecks` key: an array of check entries. An absent `localChecks` key, or an empty array, means the layer declares no check; a layer may declare checks and ship no roles, or the reverse.
`tooling/layer-checks.sh` runs the checks of the selected layers (TLS-27). The key is read, never rewritten, so it reaches the consumer unchanged (VEN-ROLE-4).

### VEN-LCHK-2 — A local check entry names the check and the shell command that runs it from the repository root
- **kind:** req
- **depends:** VEN-LCHK-1, VEN-ROLE-5

An entry is an object with the string fields `name` and `command`, both required. `name` is the job-like name printed for the check and matches `^[a-z][a-z0-9-]*$`; `command` is a non-empty, single-line string, run as a shell command from the repository root.
A key of an entry other than `name` and `command` is ignored, not an error. A `localChecks` value that is not an array of such objects, or an entry that breaks these rules, is refused by `bootstrap.sh` in the preflight of VEN-ROLE-5, before anything is written; the message names the layer and the entry, and the target stays untouched.

### VEN-LCHK-3 — A check is admitted to `localChecks` only when it needs Node or POSIX sh alone and runs in seconds
- **kind:** req
- **depends:** VEN-LCHK-1

A check declared in `localChecks` runs with Node or POSIX sh alone, without network access and without installing a package, in seconds. Its command is the command that its CI job runs.
A check that needs an installed tool (a stylelint, an ESLint, a Playwright or a Maven run) or the network (`docs-facts linked-fetch`) is not declared.

### VEN-LCHK-4 — The `stack/docs`, `stack/ui`, `stack/angular` and `stack/react` layers declare their cheap checks
- **kind:** req
- **depends:** VEN-LCHK-2, VEN-LCHK-3, UI-RCT-53

`stack/docs` declares `docs-facts-check`, the command `node .claude/stack/docs/tooling/docs-facts.cjs check`. `stack/ui` declares `ui-linkage-check` (`node .claude/stack/ui/tooling/ui-linkage.cjs check`) and `ui-locale-check` (`node .claude/stack/ui/tooling/ui-locale.cjs check`).
`stack/angular` declares `angular-structure`, the command `node .claude/stack/angular/tooling/angular-structure.mjs src`, the command of its CI job. `stack/react` declares `react-structure` (UI-RCT-53). The README of each declaring layer names its `localChecks`.

### VEN-LCHK-5 — A check name that is already taken is refused before anything is written
- **kind:** req
- **depends:** VEN-LCHK-2, VEN-ROLE-5

The `name` of an entry must differ from the name of every other entry of the same layer and from every check name of every other selected layer. A collision stops the run in the same preflight as VEN-ROLE-5, before anything is written, and leaves the target untouched.
