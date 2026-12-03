### UI-LNK-1 — The linkage check reads three optional keys from `.claude/ui-linkage.json`
- **kind:** req
- **depends:** UI-LNK-7, UI-ENT-1, UI-STR-17

`components` is an array of directories scanned for component sources (default `["src"]`); `requireAllImplemented` is a boolean (default `false`) that turns on the unimplemented-element verdict (UI-LNK-7); `tsconfig` is the path of the TypeScript config read for import aliases (default `tsconfig.json`). No key says where the palette or the screen stylesheets lie: the entities are found by their `design/` subfolders (UI-ENT-1).
An absent file means all defaults. An unreadable file, an unknown key or a value of the wrong type is a usage error: exit 2 with one message naming the key. The keys `palette` and `screenStyles` of the former layout are unknown keys, and their message also names the section "Migrating from the old layout" of `stack/ui/README.md` (UI-STR-17).

### UI-LNK-2 — `ui-linkage.cjs` has two commands and one exit-code contract
- **kind:** req
- **depends:** UI-LAY-3, UI-LNK-1, UI-LNK-8, UI-LNK-10, UI-LNK-27, UI-ENT-6

`check` judges the linkage and `map` emits the linkage map (UI-LNK-10); both accept `--root <dir>` (default: the current directory) and read the project's own config (UI-LNK-1).
Exit 0 success; 1 the command found failures, each printed as one line (UI-LNK-8); 2 usage error (an unknown command or option, a bad config, or a directory of the old layout under `--root`, UI-ENT-6, which stops both commands with one message on standard error and nothing on standard output).
A debt line (UI-LNK-27) is not a failure: it never changes the exit status, on any branch.

### UI-LNK-3 — A component declares an element version with the text `implements DS-<NAME>@<version>` in a comment
- **kind:** req
- **depends:** UI-PAL-2, UI-PAL-3, UI-LNK-16

A declaration is the text `implements DS-<NAME>@<version>` (an ID per UI-PAL-2, then `@`, then the version token of UI-LNK-16) on a line whose first non-blank characters are `//`, `/*` or `*`. So `// implements DS-FIELD-TEXT@3`, a `/* ... */` block and a JSDoc line all declare, in a TypeScript/Angular file and in a React Native file alike.
The class keyword `implements` in code never matches, because a line outside a comment is not read. One file may carry several declarations, one per line; each is judged on its own.

### UI-LNK-4 — A component is a source file with at least one declaration, identified by its repo-relative path
- **kind:** req
- **depends:** UI-LNK-1, UI-LNK-3

The check scans every `.ts`, `.tsx`, `.js` and `.jsx` file under the `components` directories, skipping `node_modules` and files named `*.spec.*`, `*.test.*` or `*.stories.*`. A scanned file with a declaration is a component; one without is not.
A component is identified by its repo-root-relative path with `/` separators. A `components` directory that does not exist is an empty scan, not an error.

### UI-LNK-5 — A declaration whose version is not an integer is reported as STALE; an integer version is judged older or newer by UI-LNK-27 and UI-LNK-28
- **kind:** req
- **depends:** UI-PAL-3, UI-LNK-3, UI-LNK-4, UI-LNK-16, UI-LNK-27, UI-LNK-28

For a declared element that exists, a declared version equal to the element's `version` prints nothing. A declared token that is not a canonical integer (digits, no leading zero; UI-LNK-16) cannot be ordered against the element's version, so it prints `STALE <component>: <ID>@<declared> declared, current version is <current>` and fails the check.
A declared canonical integer below the element's `version` is a debt line (UI-LNK-27); one above it is the failure of UI-LNK-28. Every such declaration is reported, none is skipped after the first.

### UI-LNK-6 — A declaration naming an element absent from the palette is reported as UNKNOWN
- **kind:** req
- **depends:** UI-LNK-3, UI-LNK-4

A declaration whose ID has no element in the palette prints `UNKNOWN <component>: <ID>@<declared> names no palette element` and fails the check. This is how a component outlives a removed or misspelled element visibly.

### UI-LNK-7 — An element with no implementing component is reported as UNIMPLEMENTED only when the config asks
- **kind:** req
- **depends:** UI-LNK-1, UI-LNK-3, UI-LNK-4

With `requireAllImplemented` true, each element that no component declares, at any version, prints `UNIMPLEMENTED <ID>: no component declares it` and fails the check. With it false (the default) an unimplemented element is never reported.

### UI-LNK-8 — Findings are printed one per line in a fixed order, and a clean tree prints one OK line
- **kind:** req
- **depends:** UI-LNK-2, UI-LNK-5, UI-LNK-6, UI-LNK-7, UI-LNK-27, UI-ENT-6

`check` prints every finding of every kind, never stopping at the first, sorted by line text in byte order, and exits 1. A debt line (UI-LNK-27) is printed in the same sorted list with the failures, but it is not a finding for the exit status. With no finding it prints exactly `ui-linkage: OK (<E> elements, <C> components)` and exits 0, where E is the number of palette elements and C the number of components.
With debt lines and no finding, `check` prints the debt lines sorted as above and then the same OK line as its last line, and exits 0. With a finding, no OK line is printed.
A tree with no base element and no block is an empty palette: with no declarations either, the output is `ui-linkage: OK (0 elements, 0 components)`. A tree that holds a directory of the old layout is never this case: it is the error of UI-ENT-6.

### UI-LNK-9 — A malformed passport is reported as MALFORMED and the passport is not used for any other verdict
- **kind:** req
- **depends:** UI-PAL-1, UI-PAL-9, UI-PAL-10, UI-LNK-8, UI-ENT-4, UI-ENT-5, UI-STP-2, UI-STP-8, UI-STP-9, UI-STR-16, UI-STP-1, UI-PAL-2

Each problem of the code `malformed` or `level-mismatch` that the entity discovery returns (UI-ENT-4, UI-ENT-5) prints `MALFORMED <path>: <reason>` (the reason wording is free), with `<path>` the passport path, and fails the check. These are a passport that is not valid JSON, that breaks the rules of its level (UI-STP-2, UI-STP-8; for a base element or a block also UI-PAL-1 to UI-PAL-9), has an `extends` whose spelling is not that of UI-STP-9 or UI-PAL-10, or has a pointer naming a missing file, and a passport whose `level` differs from the level of its path (UI-STR-16).
A declaration naming a malformed element whose `id` is intact is judged against nothing and reported only through that MALFORMED line, never also as UNKNOWN or STALE. A passport whose `id` is unreadable (not valid JSON, missing or not of the form of UI-PAL-2) names no element, because the file name does not carry the ID (UI-STP-1): a declaration of that ID is also reported UNKNOWN.

### UI-LNK-23 — A near-miss declaration is a comment line with `implements` and a DS-like operand that is not a valid declaration
- **kind:** req
- **depends:** UI-PAL-2, UI-LNK-3, UI-LNK-4, UI-LNK-16

In a scanned file (UI-LNK-4), a line is a comment line by the rule of UI-LNK-3 (first non-blank characters `//`, `/*` or `*`). It is a near-miss when all three hold: it contains the word `implements` in any letter case, as a whole word (so `Implements` and `IMPLEMENTS` count, `reimplements` does not; a valid declaration still needs the lowercase keyword, UI-LNK-3); the first whitespace-delimited token after that word begins with `ds-` in any letter case (the DS-like operand); and the line carries no valid declaration (UI-LNK-3, UI-LNK-16).

### UI-LNK-25 — The shapes that are near-misses
- **kind:** req
- **depends:** UI-PAL-2, UI-LNK-16, UI-LNK-23

A declaration whose version token is empty is never valid, whatever follows the `@`: nothing, whitespace, `*/` or only trailing punctuation (the stripping of UI-LNK-16 leaves an empty token). Each of `// implements DS-A@`, `/* implements DS-A@ */`, `/* implements DS-A@*/` and `// implements DS-A@.` is a near-miss, never a STALE or UNKNOWN finding and never a component.
So these are near-misses: `// implements DS-A @3` (a space before `@`), `// implements ds-a@3` and `// implements DS-a@3` (an ID that does not match UI-PAL-2), `// implements DS-A` and `// implements DS-A@` (no version token), `// implements DS-A-@3` (a trailing hyphen breaks the ID), `// Implements DS-A@3` and `// IMPLEMENTS ds-a@3` (a keyword not in lowercase).

### UI-LNK-26 — The shapes that are never near-misses, and a line is judged once
- **kind:** req
- **depends:** UI-LNK-3, UI-LNK-5, UI-LNK-16, UI-LNK-23

These are never near-misses: `// implements DS-A@3` and `// implements DS-A@3x` (valid declarations; the version is judged by UI-LNK-5 and UI-LNK-16), `// this implements the design`, `// implements the DS-A contract` (the operand `the` is not DS-like), `// implements DS` (no hyphen), `// uses DS-A@3` and `// see ds-a` (no `implements`), and the class keyword in code (a line outside a comment is not read).
A line is judged once: it yields at most one near-miss, and a line with a valid declaration yields none.

### UI-LNK-24 — A near-miss is reported as NEAR-MISS, fails the check, and is ignored by `map`
- **kind:** req
- **depends:** UI-LNK-2, UI-LNK-4, UI-LNK-8, UI-LNK-10, UI-LNK-12, UI-LNK-23

Each near-miss (UI-LNK-23) prints `NEAR-MISS <path>:<line>: <text>` and fails the check (exit 1), like STALE, NEWER and UNKNOWN (and unlike a DEBT line). `<path>` is the repo-root-relative path with `/` separators, `<line>` the 1-based line number, and `<text>` the line as written with leading and trailing whitespace removed. Every near-miss is reported, none is skipped after the first, and the lines are ordered with all other findings by UI-LNK-8.
A near-miss never makes a file a component (UI-LNK-4) and adds nothing to `implements` (UI-LNK-12): a file whose only declaration-like text is a near-miss is reported by `check` and has no entry in `map`, and a file with a valid declaration elsewhere stays a component.
`map` judges nothing (UI-LNK-10): it prints no NEAR-MISS line, and a near-miss does not change its exit code or its bytes.

### UI-LNK-10 — `map` prints the linkage map as one JSON document with fixed top-level keys
- **kind:** req
- **depends:** UI-LNK-2, UI-LNK-4, UI-LNK-9, UI-LNK-32

`map` prints to standard output an object with `version` (the integer 1), `elements` and `components`, in 2-space indent, with object keys and every array sorted in byte order, except the resolved `states`, `events`, `textSlots` and `styles` of an element (UI-LNK-32), which keep the order of resolution; it ends with a single trailing newline, so equal trees give identical bytes.
`map` judges nothing: stale, older, newer and unknown declarations do not change its exit code. Only a malformed spec makes it fail, with the MALFORMED lines of UI-LNK-9 and no JSON.

### UI-LNK-11 — Every palette element is an entry of the map's `elements` object, keyed by its ID
- **kind:** req
- **depends:** UI-LNK-10, UI-PAL-9, UI-PAL-11, UI-LNK-32

Each entry is `{"version": <current version>, "styles": [<the element's resolved styles pointers, UI-PAL-11>], "components": [<paths of every component declaring the element at any version>]}`, with the further keys of UI-LNK-32. An element no component declares has an empty `components` array.
This is the element-to-components direction, and `styles` is what links a changed style file to the elements it belongs to.

### UI-LNK-12 — Every component is an entry of the map's `components` object, keyed by its path
- **kind:** req
- **depends:** UI-LNK-10, UI-LNK-4, UI-LNK-16

Each entry is `{"implements": {<ID>: <declared version>, ...}, "composes": [<paths>]}`. `implements` lists every declared element, an unknown one included, so a declaration naming no palette element is visible only here.
A file without a declaration is not a component and has no entry. A declared version is a JSON number when its token is a canonical integer (digits, no leading zero; UI-LNK-16) and the token's text, as written, otherwise (`"3.1"`, `"03"`). When one file declares the same element more than once, `implements` keeps the first declaration in file order; the element's `components` list is unaffected.

### UI-LNK-13 — A component composes another when its source imports it
- **kind:** req
- **depends:** UI-LNK-12, UI-LNK-17, UI-LNK-22

`composes` lists the components that the declaring file reaches by imports in `import ... from`, `export ... from`, `import "<specifier>"` (a side-effect import), `require()` or a dynamic `import()`, whether or not the import is type-only. A relative specifier (`./` or `../`) is resolved by UI-LNK-17; any other specifier is resolved through the tsconfig mapping of UI-LNK-22, and a specifier that mapping resolves to a file is followed exactly like a relative one.
A resolved file that declares an element is listed and the walk stops there: its own `composes` continues the chain. A resolved file without a declaration is followed through its own relative imports in the same way. A file reaching itself is ignored.
Text that looks like an import inside a comment counts too, so an extra edge only widens the set of affected components, it never loses one.

### UI-LNK-14 — A relative-import chain through a file with no declaration is followed
- **kind:** req
- **depends:** UI-LNK-4, UI-LNK-13

If component A imports a file with no declaration (a barrel `index.ts` re-exporting B, a wrapper, a helper) and that file imports component B, `composes` of A lists B. The walk follows any resolved file with a scanned extension (`.ts`, `.tsx`, `.js`, `.jsx`), also one the scan skips (`*.spec.*`, `*.test.*`, `*.stories.*`) or one outside the `components` directories, and it terminates on a cycle.
So `composes` of a component is the set of declaring files first reached from it; the consumer of the map computes the transitive closure over these edges.

### UI-LNK-15 — The shipped CI job `ui-linkage-check` runs `check` on every pipeline but the on-demand one
- **kind:** req
- **depends:** UI-LAY-3, UI-LNK-8, UI-LNK-27, UI-WEB-142

`.claude/stack/ui/ci/ui-linkage.yml` defines the job `ui-linkage-check` in the `verify` stage, running `node .claude/stack/ui/tooling/ui-linkage.cjs check`. It is blocking and its `rules:` are the exclusion rule of UI-WEB-142 first and then `- when: on_success`, so a failure of `check` turns every merge request and default-branch pipeline red; the on-demand pipeline of UI-WEB-142 holds no such job. A declaration of an older version is only a debt line (UI-LNK-27), so it leaves the job green on every branch; a non-integer (STALE), newer (NEWER) or unknown declaration, a near-miss and a malformed spec still turn it red.
The job name carries the layer's `ui-` prefix required of a fragment job.

### UI-LNK-16 — A declared version is the whole token after `@`, compared as written, and any spelling but the canonical integer is not equal to it
- **kind:** req
- **depends:** UI-PAL-2, UI-PAL-3, UI-LNK-3, UI-LNK-5, UI-LNK-6

The version token is everything after `@` up to the next whitespace, without trailing sentence or comment punctuation (`.` `,` `;` `:` `)` `]` `}` `>`, quotes and `*/`), and it is compared as text with the element's version written as a canonical integer (digits, no leading zero).
A token is never shortened to a numeric prefix: `3.1`, `03`, `3.1x`, `3.x`, `3_` and `3-1` are not the version 3. Against a known element each is a STALE finding (UI-LNK-5), never a debt line and never a NEWER one, against an unknown element an UNKNOWN finding (UI-LNK-6), and the finding line shows the token as written.

### UI-LNK-29 — A trailing sentence period is not part of the token, and text that is no declaration is never a finding
- **kind:** req
- **depends:** UI-PAL-2, UI-LNK-16

A trailing sentence period is not part of the token: `@3.` declares 3, while `@3.1.` declares 3.1. Text with a space between the ID and `@`, or with an ID that does not match UI-PAL-2, is not a declaration. Neither is an empty token, after the stripping of UI-LNK-16 (`@` followed by nothing, whitespace, `*/` or only trailing punctuation, as in `DS-A@`, `DS-A@*/` and `DS-A@.`): it is no version, so it is never a STALE or UNKNOWN finding.

### UI-LNK-17 — A relative specifier is resolved as written, then by extension, then as a directory, and a `.js` spelling reaches the `.ts` source
- **kind:** req
- **depends:** UI-LNK-4

A relative specifier is resolved, relative to the importing file, to the first existing file in this order: the path as written; the path with each of `.ts`, `.tsx`, `.js`, `.jsx` appended; the path as a directory with `index` plus each of the four extensions.
When the specifier ends in `.js`, `.jsx`, `.mjs` or `.cjs` and the path as written is not a file, the same stem with `.ts` and then `.tsx` is also tried, before the appended extensions (TypeScript NodeNext style: `./B.js` reaches `B.ts`). This holds for an import in a component and in a file without a declaration alike, so it also holds through a barrel.
A path that resolves to nothing, or to a directory without an `index`, is no edge.

### UI-LNK-27 — A declaration of an older version than the element's current one is a debt line of `check` and never changes the exit status
- **kind:** req
- **depends:** UI-PAL-3, UI-LNK-3, UI-LNK-4, UI-LNK-5, UI-LNK-16, REQ-CHK-21

For a declared element that exists, a declared token that is a canonical integer (UI-LNK-16) below the element's `version` prints `DEBT <component>: <ID>@<declared> declared, current version is <current>`. The line names the component, the element ID, the declared and the current version.
It applies on every branch, the default branch included: a design merge request that raises the version of an implemented element merges green, and the component catches up in a later Task. The precedent is REQ-CHK-21. Every such declaration is reported, none is skipped after the first.

### UI-LNK-28 — A declaration of a newer version than the element's current one stays a failure with its own NEWER line
- **kind:** req
- **depends:** UI-PAL-3, UI-LNK-5, UI-LNK-8, UI-LNK-16, UI-LNK-27

A declared canonical integer above the element's `version` prints `NEWER <component>: <ID>@<declared> declared, current version is <current>` and fails the check (exit 1). It is a typo or a declaration ahead of the palette, not a debt, so it is never softened to a debt line, on any branch.
Every such declaration is reported, none is skipped after the first, and the line is ordered with the others by UI-LNK-8.

### UI-LNK-30 — An `extends` naming a missing or malformed entity, an entity of another level, or forming a cycle, is a failing finding
- **kind:** req
- **depends:** UI-PAL-10, UI-LNK-2, UI-LNK-8, UI-LNK-9, UI-ENT-4, UI-ENT-5, UI-STR-15

An entity whose `extends` names an entity that does not exist (an ID with no element, a folder name with no screen), or whose base passport is itself malformed (UI-LNK-9) so that its contract cannot be resolved, or whose base is of another level (UI-STR-15), fails the check with one finding line that names both: the extending entity and the base, by ID for a base element and a block and by folder name for a screen. The malformed base reports its own MALFORMED line as before.
A cycle of `extends` (an entity reaching itself through its bases) fails the check with one finding line that names the chain. Both lines are printed with the other findings, sorted as UI-LNK-8 says.

### UI-LNK-31 — A base pinned at another version than the base's current one is a debt, a failure, or malformed
- **kind:** req
- **depends:** UI-PAL-10, UI-LNK-16, UI-LNK-27, UI-LNK-28, UI-LNK-9

The pinned version in `extends` is judged against the current `version` of the base as a component declaration is (UI-LNK-16): a canonical integer below it prints `DEBT <spec path>: <ID> extends <BASE>@<pin>, current version is <current>` for the extending element (the spec path is that of the extending element's file, repo-root-relative with `/` separators), which is not a failure and never changes the exit status (UI-LNK-27); one above it prints a `NEWER` line and fails the check (UI-LNK-28); a spelling that is not a canonical integer is a `MALFORMED` line (UI-LNK-9).
A pin equal to the base's version prints nothing.

### UI-LNK-32 — The map entry of an element carries its base, its direct extensions and its resolved contract
- **kind:** req
- **depends:** UI-LNK-10, UI-LNK-11, UI-PAL-10, UI-PAL-11

Besides the keys of UI-LNK-11, each entry of `elements` carries `extends` (the ID of the base, or `null`), `derived` (the IDs of the elements extending it directly, sorted in byte order) and the resolved `states`, `events`, `textSlots` and `styles` of UI-PAL-11, in the order of resolution. The first three are arrays of entries in the form of the spec.
The keys are an addition: an element that extends nothing and is extended by nothing has `extends` `null`, an empty `derived` and its own entries as the resolved ones.

### UI-LNK-18 — The TypeScript config read is the `tsconfig` key of `.claude/ui-linkage.json`, default `tsconfig.json`, relative to `--root`
- **kind:** req
- **depends:** UI-LNK-1

The key `tsconfig` of UI-LNK-1 is a path relative to `--root`. When it is absent the file `tsconfig.json` at `--root` is read if it exists; a missing default file means the project has no import aliases and is no error.
When the key is set and its file does not exist, or a file that is read cannot be parsed, the command exits 2 with one message naming the file: aliases are never silently dropped. The parser accepts the comments and trailing commas that a tsconfig allows.

### UI-LNK-19 — `baseUrl` and `paths` are read from the tsconfig and its relative `extends` chain, with `\` taken as `/`
- **kind:** req
- **depends:** UI-LNK-17, UI-LNK-18

`compilerOptions.baseUrl` and `compilerOptions.paths` are taken from the tsconfig and from the files it reaches through `extends` with a relative path (`./` or `../`, `.json` added when missing). The nearest file in the chain that sets a key wins, and `paths` is replaced as a whole, never merged; each value is resolved relative to the file that sets it. A cycle in the chain ends the chain.
A backslash in a `baseUrl`, in a `paths` target or in an `extends` value is read as `/`, as TypeScript does. The keys of `paths` are specifiers and stay as written.

### UI-LNK-22 — A non-relative specifier is resolved by the `paths` entry that matches it, then by `baseUrl`
- **kind:** req
- **depends:** UI-LNK-17, UI-LNK-19

A `paths` key without `*` that equals the specifier is used before any pattern. Otherwise, among the keys with one `*` that match the specifier, the one with the longest text before the `*` is used. Its targets are tried in the order written, `*` replaced by the matched text; a target is relative to `baseUrl`, or to the tsconfig that sets `paths` when no `baseUrl` is set. The first target that resolves to a file by UI-LNK-17 is the result.
When no key matches, or the targets of the matching key all fail to resolve, the specifier is tried relative to `baseUrl` when one is set. A specifier that matches a pattern is therefore never lost to the pattern alone: trying both can only add an edge, never remove one.

### UI-LNK-20 — A package specifier that no tsconfig mapping resolves is never followed
- **kind:** req
- **depends:** UI-LNK-13, UI-LNK-19

A non-relative specifier that no `paths` pattern and no `baseUrl` resolves to a file (a package name, a workspace package, an alias the tsconfig does not declare) is not an edge, and neither is an `extends` that is not a relative path.
So a component reached only through such a specifier is not found by `composes`; a project that composes components that way must run a full check (`--full`) or cover the area with `globalBase`.

### UI-LNK-21 — The import walk is linear in the import graph
- **kind:** req
- **depends:** UI-LNK-13, UI-LNK-14

Within one run of `check` or `map`, the specifiers of each file are extracted once and each specifier is resolved once, however many components reach that file. The work of the walk is therefore proportional to the number of files and import edges, also for a barrel imported by every component of a large tree.
The output of `check` and `map` does not depend on how the walk is organised.
