<!-- VENDORED from agent-core@v2.65.0 — do not edit here; open a task in agent-core -->
# Docs Facts — Contract for Fact-Based Project Documentation

Opt-in layer `stack/docs`. A project that selects it keeps its docs as a graph of small, checkable **facts**. A script checks the corpus mechanically; this file is the contract that script and every author follow. The checker, the hook and the CI wiring are separate pieces — this file states what they must enforce, precisely enough that none of them has to guess.

<!-- id: fact-shape -->
## 1. Fact shape

```markdown
### R-INIT-3 — Initiative tie
- **kind:** req
- **depends:** R-INIT-1, R-CHAR-2
- **assets:** docs/assets/initiative.png, https://www.figma.com/file/abc/initiative

Higher Dexterity acts first; on a tie the GM decides.
```

* **Heading:** `### <ID> — <title>`: three `#`, a space, the ID, a space, an em dash (U+2014), a space, a non-empty title.
* **Metadata:** a bold-key list directly under the heading, so a rendered view shows it as its own list and not run into the body: the line directly after the heading is `- **kind:** <req|info>` (mandatory); the next line, if it is `- **depends:** <IDs>`, is the dependency list; the line after those, if it is `- **assets:** <entries>`, is the asset list (#assets). Nothing else is metadata. The old bare `kind:` / `depends:` / `assets:` lines are not accepted and are an error that names this shape.
* **Separator:** exactly one blank line between the last metadata item and the body.
* **Body:** everything after that blank line up to the next fact heading or the end of the file. Text after a fact's metadata always belongs to that fact's body; the real bound on it is the per-fact limit (#limits) together with the heading rule (#parser-rules rule 1).
* **Kind `req`** — a behavioural requirement, counted by coverage (#test-coverage). **Kind `info`** — a descriptive or architectural fact, never counted.

<!-- id: assets -->
### 1.1 Assets (design mockups)

For a frontend, interfaces and their design are part of the requirements. A fact may list the mockups it is based on in an optional `- **assets:**` item: a comma-separated list where each entry is either a **repo-root-relative file path** (an image or any other file, binary included) or an **external link** starting with `http://` or `https://`.

* **A repo file is checked.** The entry must name an existing file, and the lock records its content hash (#lock-file). Changing the file, or adding, removing or replacing an entry, makes the fact stale like a changed dependency (#staleness), and its dependents and referencing tests follow the same table. `accept` re-records the hashes.
* **An external link is only recorded.** It is kept in the fact and printed by `show`; it is never fetched, hashed or a source of staleness. **Honest limit:** a change made in an external tool (for example Figma) is not detected. A mockup whose changes must be caught belongs in the repository.
* **Assets are not governed docs.** An asset file is never parsed as a fact file and never searched for test references, wherever it lies, and a path entry naming a governed docs file (#project-config) or the lock is an error. A conventional place such as `docs/assets/` is recommended, not required.
* **With `stack/ui` selected, the design directory and the `design/` subfolders of the entities are off limits.** `check` fails a repo-file asset that lies in the design directory (`designDir` of `.claude/ui-design.json`, default `design`) or in the `design/` subfolder of an entity folder, recognised by its path alone (`stack/ui/README.md`), because the files of a design Task are never fact assets (`stack/ui/design.md#routing`). The finding names the fact, the asset path and the fix: remove that asset from the fact. A link is not judged, and a project without `stack/ui` is not affected.
* A link must not contain whitespace or a comma (percent-encode it); a path entry must use `/` separators and stay inside the repository, and is used as written after normalisation.

<!-- id: fact-content -->
### 1.2 What a fact may contain (normative)

1. **Chain.** Requirement (fact) -> contract (in-code documentation) -> tests -> implementation. A Task and a test reference facts; a fact references no Task, Issue or merge request and no test. A testing fact states only general policy (which framework, how an area is covered), never a test file or test name.
2. **What a fact is.** A functional requirement of the system as it is when the change carrying the fact merges: what a component or module does, what for, what the user gets, and nothing beyond that change's scope (the fact is written before the code; it is not a roadmap). A fact may name the public surface it is about: a public API element, a CLI command or flag, a config key, a file format, a published path. It never describes parameters, nullability, return values or exceptions, and never internal classes, private methods, internal file paths or line numbers. Asset paths in the metadata are not body text (#assets).
3. **In-code documentation** (doc comments, comments) holds the interface: parameters, return, exceptions, nullability, the call-site contract, the reason for a local design choice and, inline, the reason for a suppression. The same statement is never in both places. Boundary test: if this type were deleted or renamed, would the statement still be true? Yes: a fact. No: in-code documentation. A project with no in-code documentation format keeps the boundary: interface detail stays out of facts.
4. **No history.** No decision ledger, date, approver, or wording such as "earlier", "later", "v1", "no longer". A rejected alternative survives only as a short prohibition ("the system does not do X") when it constrains the system as it is. An accepted limitation is an `info` fact, without a date.
5. **Short why.** At most one sentence, only where the requirement would otherwise look like a mistake.
6. **Duplication.** One implementation is one fact, in the area that owns it; others link to it with `depends`. An analogous requirement with no shared implementation (full-name rules on a user card and on a client card) is its own fact: it names its own scope and may defer its rule text with "by the same rules as <ID>", a mention and hence a `depends` (#ids-and-links). A change of the referenced fact makes it stale (#staleness); the Tech-Writer then edits it too, or writes its rule text out in full and drops the link when the implementations diverge. Each such fact keeps its own test reference. A cross-area folder keeps only constraints with no single owner.
7. **Module state** (active or frozen) is not a fact; where the `stack/modules` layer is selected it lives on the module map.
8. **No derived inventories:** no list of classes, packages, files or suppression sites that can be derived from the code. A closed enumeration that is itself the requirement ("a branch is one of three kinds") is a fact.
9. **Enforcement.** `check` enforces only the mechanical part of these rules: a Task, Issue or merge-request reference and a date outside a code span (rules 1 and 4), and a test-file name anywhere (rule 1), as the three failures of #what-check-enforces; the rest is the Tech-Writer's duty and the Reviewer's judgement (#honest-limits lists it).

<!-- id: ids-and-links -->
## 2. IDs and links

* **Grammar:** `[A-Z][A-Z0-9]*(-[A-Z0-9]+)*-[0-9]+`. Examples: `R-INIT-3`, `ARCH-DB-12`.
* **Unique across all governed files** (#project-config), not per file.
* **Links are by ID only, never by file path**, so a fact can move to another file without anything else changing.
* A `depends` entry names an existing fact. A fact never depends on itself; cycles through other facts are allowed (two facts may depend on each other, or a ring of any length).
* **Mention implies depends.** A token is a maximal run of `[A-Za-z0-9-]`, the whole-token rule of #test-coverage: `I-M-1.` and `(I-M-1)` contain the token `I-M-1`, while `I-M-1-based`, `XI-M-1` and `I-M-1-` are single other tokens that name no fact. Every token in a fact's body that matches the ID grammar and names an existing fact other than the fact itself must appear in that fact's `depends`; mentions count wherever they stand in the body, code spans included, and a missing entry fails `check` (#what-check-enforces). A token that matches the grammar but names no fact (`SHA-256`, `UTF-8`, the ID of a removed fact) and a fact's mention of itself are ignored. The title and the metadata items are not the body.
* **Semantic links.** The Tech-Writer also adds a `depends` entry when a change of the other fact could make this one wrong, even where the body does not name it, and also where it names the other fact only with a neighbour glued to the ID (`I-M-1-based`), which the mention rule does not see; `check` cannot see either case and does not enforce them.

<!-- id: parser-rules -->
## 3. Parser rules (normative)

The script reads each governed file line by line; line endings `\r\n` and `\n` are both accepted and treated as `\n`. Any violation below is a `check` failure naming file and line.

1. **Facts-only:** before the first fact heading only blank lines are allowed; any text there is an error. After it, everything up to the next fact heading belongs to the fact above (#fact-shape), so the file's content is bounded by the per-fact limit. **Any markdown ATX heading line (`#` to `######` followed by a space) that is not a valid fact heading is an error, anywhere in a docs file**, before or after the first fact; there is no fenced-code awareness, so a fact body must not contain a line starting with `#` and a space. A file starting with a byte-order mark is an error.
2. **Heading lines:** every line that starts with `### ` is a fact heading and must match the #fact-shape grammar and the #ids-and-links ID grammar; a `### ` line that does not is an error. There is no fenced-code awareness: a `### ` line inside a code fence in a body is still a heading, so a body cannot contain one. The same holds for every other heading level (rule 1).
3. **Metadata position:** the line directly after the heading must be the item `- **kind:** <value>`; a blank line or any other text there is an error. If the next line is the item `- **depends:** <IDs>`, it is the dependency item; the line after that (or directly after the kind item when there is no depends item) may be the item `- **assets:** <entries>`. A metadata item out of that position (a repeat, depends before kind, assets before depends) is an error. Exactly one blank line must follow the last item: no blank line, or more than one, is an error. The old bare `kind:` / `depends:` / `assets:` lines (no `- **` list marker) are an error whose message names the new shape. A line that looks like a metadata item once the body has started is ordinary body text.
4. **Values:** `kind` must be exactly `req` or `info`. `depends` is a comma-separated list of IDs, whitespace around commas ignored; an empty value, an empty entry, a malformed ID or a duplicate ID is an error. An absent depends item and no dependencies are the same thing. `assets` is a comma-separated list of entries (#assets): an empty value, an empty entry, a duplicate entry, an entry that is neither an `http://`/`https://` link nor a repo-root-relative file path (a backslash, an absolute or escaping path, a directory, another URL scheme), or a link containing whitespace is an error. An absent assets item and no assets are the same thing.
5. **Blank lines:** blank lines between facts are allowed; between the metadata list and the body exactly one is required (rule 3). The body is trimmed of trailing blank lines; blank lines inside it are kept.
6. **Empty body** (nothing after trimming) is an error.
7. **Counting:** the limits of #limits are measured on the trimmed body. *Lines* = its number of lines, blank interior lines included. *Characters* = its Unicode code points, with every line break counted as one character, regardless of CRLF or LF.

## 4. Fingerprints, the lock file, staleness

<!-- id: fingerprint -->
### 4.1 Fingerprint

A fact's **fingerprint** is the first 16 lowercase hex digits of the SHA-256 of the UTF-8 bytes of its *normalized body*: the trimmed body with every run of whitespace (spaces, tabs, line breaks) collapsed to one space, then stripped of leading and trailing whitespace, so an editor removing trailing spaces does not make a fact stale.

Three things are deliberately outside it. The **title** is outside because a rename does not change what the fact says. The **assets item** is outside because it is not the fact's text; the asset files' content hashes and the set of repo-file assets are compared to the lock directly (#staleness). The **depends item** and the **kind item** are outside because they are not the fact's content; the dependency set and the kind are instead compared to the lock directly (#staleness), so a changed dependency list or a changed kind cannot slip through unreviewed. A fact's **stamp** is what a dependent and a test reference record for it (#lock-file): its fingerprint when it has no repo-file asset, otherwise the first 16 hex digits of the SHA-256 of the UTF-8 text made of the fingerprint, then, for each repo-file asset in byte order of path, an LF (U+000A) followed by `<path> <hash>`, with no trailing line break. So a changed asset reaches dependents and test references like a changed body does, and a fact without assets has a stamp equal to its fingerprint. A kind change makes the fact stale until accepted: it changes what coverage counts and what a merge-time check treats as a requirement, so it is reviewed like a body change, and the lock's kind is always current when `check` is green.

<!-- id: lock-file -->
### 4.2 Lock file

`<lockPath>` (config #project-config, default `docs/facts.lock`) is **script-owned**: written only by `accept` and `init`, never by hand. Format: one JSON object, UTF-8, 2-space indent, object keys sorted ascending (byte order), a single trailing `\n`, so the lock diff in the MR is stable and minimal. All paths in it are repo-root-relative with `/` separators.

```json
{
  "version": 1,
  "facts": {
    "R-INIT-3": {
      "fingerprint": "9f2c1e7ab04d5c38",
      "depends": {
        "R-CHAR-2": "1b7a90d2c4e65f01",
        "R-INIT-1": "c03e8a5b7d1f2294"
      },
      "kind": "req",
      "assets": {
        "docs/assets/initiative.png": "5d0c7e91a2b34f68"
      }
    }
  },
  "tests": {
    "tests/initiative.test.js": {
      "R-INIT-3": "9f2c1e7ab04d5c38"
    }
  }
}
```

* `facts.<ID>.fingerprint` — the fact's own fingerprint at its last acceptance.
* `facts.<ID>.kind` — the fact's `kind` (`"req"` or `"info"`) at its last acceptance, written by `init` and `accept`.
* `facts.<ID>.depends` — each dependency of the fact at that moment, with the dependency's stamp (#fingerprint) then. Every fact has an entry, with `"depends": {}` when it has none.
* `facts.<ID>.assets` — each repo-file asset of the fact at that moment (#assets): repo-root-relative path to the first 16 lowercase hex digits of the SHA-256 of the file's raw bytes. Written only for a fact that has repo-file assets; absent means none. External links are never recorded here. **Line endings:** the hash is over the file's bytes as checked out, so a text asset (an SVG, say) must be committed without line-ending conversion, for example marked `-text` or `binary` in `.gitattributes`; otherwise the hash differs between checkouts (a Windows `autocrlf` checkout and a Linux CI runner) and `check` fails for a file nobody changed. Binary images are unaffected.
* `tests.<file>.<ID>` — for each test file and each fact ID it references (#test-coverage), the fact's stamp (#fingerprint) at the last acceptance of that reference.
* `version` is the integer `1`. A lock that is not valid JSON, has another `version`, an unknown key, a value that is not a 16-hex fingerprint or hash, an `assets` that is not an object of path to hash, or a fact entry whose `kind` is not `"req"`/`"info"` (a lock written before `kind` was recorded) is **malformed**: `check` fails and names the problem, and `init` is the way to start over.

<!-- id: staleness -->
### 4.3 Staleness — one rule per case

`check`, `impact` and `accept` all use this table; "current" is read from the docs and tests now, "locked" from the lock.

| case | result |
|---|---|
| fact has no lock entry (new fact) | stale until accepted |
| fact's current fingerprint differs from its locked `fingerprint` (changed fact) | stale until accepted |
| the fact's current `kind` differs from its locked `kind` (the fingerprint is unchanged) | stale until accepted |
| a dependency's current stamp differs from the one locked under `depends` (its body changed, or one of its repo-file assets did) | the dependent is stale |
| a repo-file asset of the fact has a current hash that differs from the one locked under `assets` (changed asset file) | stale until accepted |
| the fact's current repo-file asset set differs from the locked `assets` key set (an asset added, removed or replaced) | stale until accepted |
| the fact's current `depends` set differs from the locked `depends` key set (a dependency added or removed) | stale until accepted |
| a (test file, fact ID) reference has no lock entry (new reference) | stale until accepted |
| a test reference's locked stamp differs from the fact's current stamp | stale |
| a lock entry whose fact no longer exists, or whose test reference no longer exists | **orphan**: a `check` failure, cleared by `accept` of the named ID or by `init` |

* **Propagation follows meaning.** Changing a fact's body or one of its repo-file assets makes that fact stale and, through the dependency and test-reference rows, its direct dependents and its referencing tests; it is one hop, so in a dependency cycle only the changed fact and the facts that directly list it become stale, never the whole ring. Accepting a dependent *without changing its body* keeps its fingerprint, so the chain stops there; changing it makes its own dependents stale in turn.
* **`accept <ID...>`** re-records, for each named fact, its `fingerprint`, its `kind`, its `assets` hashes and its `depends` map with current stamps; for each named fact it also re-records every test reference to it; and it drops orphan entries that name it. `accept` of a fact that is not stale is a no-op, not an error. `accept` of an unknown ID that exists only as an orphan removes the orphan. `init` rewrites the whole lock from the current state.

<!-- id: test-coverage -->
## 5. Test coverage

* A test file **covers** a fact when it contains the fact's ID as a **whole token**: the match is not preceded or followed by a character in `[A-Za-z0-9-]` (so `R-INIT-3` is not found in `R-INIT-30`, `XR-INIT-3` or `R-INIT-3-b`; punctuation, spaces and brackets around it are fine). Matching is case-sensitive.
* Every (test file, ID) pair found this way for an ID that names an existing fact is a *test reference* (#lock-file). A token that names no fact is ignored.
* **Coverage = covered `req` facts / all `req` facts.** `info` facts are in neither count. **With zero `req` facts, coverage passes** (read as 100 %).
* Only reference presence is checked; how deeply a test exercises a fact is a separate request to a test role.
* **Threshold:** default 100 (percent of `req` facts); the project may override it (#project-config).
* **Marker rules.** Put an `implements:` line or a test reference to a fact ID only where the code or the test really realises that fact. Put no fact ID in a prose comment. A doc comment never contradicts its fact.

<!-- id: limits -->
## 6. Limits

Defaults; the project may override each (#project-config).

| limit | default | why |
|---|---|---|
| facts per file | **50** | An agent reads a whole file before editing it, so file size is token cost on every write. It is the only file limit: a file holds nothing but facts, so its size is bounded through the per-fact limit. |
| fact body | **10 lines and 1 000 characters** | A fact that bundles several rules makes every edit invalidate all its dependents and bloats the impact parcel. An oversized fact is a signal to split it. |

Measured as in #parser-rules rule 7. Exceeding a limit is a `check` failure; the fix is to split the fact or file, not to raise the limit to fit.

<!-- id: what-check-enforces -->
## 7. What `check` enforces

`check` fails on any of: a parser violation (#parser-rules); a duplicate ID; a depends entry naming no fact; a fact listing itself in `depends`; a body mention of another existing fact that `depends` omits, reported with file, line, the mentioning fact and the missing ID (#ids-and-links); a limit exceeded (#limits); a tracker reference, a date or a test-file name in a fact's title or body, as `fact-content-tracker-ref`, `fact-content-date` and `fact-content-test-name`, each reported with file, line, fact and the matched token (#fact-content); anything stale or orphaned (#staleness); a repo-file asset that does not exist as a file (#assets); a malformed or missing lock (#lock-file); `req` coverage below the threshold (#test-coverage); an invalid or contradictory config (#project-config); with linked repositories configured (#linked-repositories), also an unusable lock copy, a fact ID held by more than one corpus, an external dependency that no corpus holds, and a pinned external fact whose stamp in the copy differs or which the copy no longer holds.

The three fact-content failures scan a fact's title and body, never its metadata items. The first two skip inline and fenced code spans (a fact may quote the system's own input); the third has no exemption and matches, as whole tokens over `[A-Za-z0-9_.-]` with trailing dots removed (so a name ending a sentence is a hit), the full basename and the stem (the basename without its last extension) of every file under `testPaths` that the coverage scan reads, but only when the stem is test-shaped: it contains `Test`, or `test`/`TEST` at a word edge (not preceded by a letter, not followed by a lowercase letter), or ends in `IT` after a lowercase letter or digit, or ends in `Spec`, `.spec`, `_spec` or `-spec`; a file whose stem is none of these contributes nothing, so fixtures such as `pom.xml` or `latest.yaml` never make a public name a hit; with no `testPaths` it checks nothing. None of them can be configured, ignored or softened: the fix is editing the fact.

<!-- id: project-config -->
## 8. Project config: `.claude/docs-facts.json`

Project-owned, seeded once by bootstrap, never overwritten after. One JSON object; an absent key takes its default; an unknown key, a wrong type or an out-of-range value is a config error that fails every command.

| key | type / range | meaning | default |
|---|---|---|---|
| `docsPaths` | non-empty array of directory paths | directories holding governed docs | `["docs"]` |
| `testPaths` | array of directory paths | directories searched for fact ID references | `[]` |
| `lockPath` | file path | where the lock lives | `"docs/facts.lock"` |
| `baseRef` | git ref | baseline for `impact`'s before text (#the-script) | `"origin/HEAD"` |
| `limits.factsPerFile` | integer ≥ 1 | maximum facts per file | `50` |
| `limits.bodyLines` | integer ≥ 1 | maximum body lines per fact | `10` |
| `limits.bodyChars` | integer ≥ 1 | maximum body characters per fact | `1000` |
| `coverageThreshold` | number 0–100 | required percent of covered `req` facts | `100` |
| `search.maxTocLines` | integer ≥ 1 | maximum lines of contents `toc` prints before its truncation line (#the-script) | `500` |
| `search.maxResults` | integer ≥ 1 | maximum facts `find` lists, and maximum dependencies / dependents `show` lists (#the-script) | `20` |
| `search.maxDepth` | integer ≥ 1 | maximum `--deps` of `show` (#the-script) | `3` |
| `translationPath` | directory path (not the repository root) | root of the generated translation tree (#translation); need not exist | `"docs-translated"` |
| `translationChunk` | integer ≥ 1 | maximum facts `translate-plan` lists per run (#translation) | `40` |
| `consistency.maxFactsPerPack` | integer ≥ 1 | maximum facts in one consistency pack (#consistency-check) | `200` |
| `consistency.maxContextFacts` | integer ≥ 1 | maximum context facts in one pack (#consistency-check) | `50` |
| `linkedRepositories` | array of entries | other repositories whose facts this one may depend on, each entry `project`, `branch`, `copyPath` and optionally `lockPath` (#linked-repositories) | `[]` |
| `requirements.path` | directory path inside a `docsPaths` directory | the requirements package of the opt-in requirements check; every fact under it is a requirement (the rules: `stack/requirements/requirements.md`); the check is active exactly when `path` or `linked` is set | unset |
| `requirements.linked` | the `project` of a `linkedRepositories` entry | the package lives in that repository: the requirements are the facts its lock copy lists in `requirementIds`; exclusive with `path` and `implementers` | unset |
| `requirements.implementers` | array of entries `name` + (`project` or `self: true`) | the repositories that implement the package (with `path` only); enables `implemented-by`, the cross-repository coverage and the gate | unset |
| `requirements.baseline` | file path (not a directory, not under a local `requirements.path`, not a Markdown file under a docs path); allowed with `requirements.path` and with `requirements.linked` | the adoption baseline of the requirements check: a JSON object `{"files": [...]}` listing the implementation fact files that held a `req` fact and no `implements:` line at adoption; a listed file is exempt from that red case and `check` prints how many remain; a missing file is an empty baseline; never in the lock (the rules: `stack/requirements/requirements.md`) | unset |

* **Paths** are repo-root-relative. A configured `docsPaths` or `testPaths` directory that does not exist is a config error (a stale path must not silently cover nothing).
* **`testPaths` default is empty on purpose:** test layout is stack-specific and the layer guesses none. With at least one `req` fact, an empty `testPaths` and a `coverageThreshold` above 0, `check` fails naming the `testPaths` key, so the first red pipeline says what to set.
* **Governed docs:** every `*.md` file, recursive, under any `docsPaths` directory; an asset file (#assets) is never one, and a path entry naming a governed file is an error. IDs are unique across all of them together. The lock file is not a governed file, and neither is anything under `translationPath` (#translation), even when it lies under a docs path; a `docsPaths` entry inside `translationPath` is a config error.
* **Searched tests:** every text file, recursive, under any `testPaths` directory; a file is binary (skipped) when its first 8 000 bytes contain a NUL byte. Governed docs files, asset files (#assets), the lock file, `.git/` and `.claude/` are never searched, even when a test path contains or overlaps them; the same holds for the translation tree (#translation).

<!-- id: the-script -->
## 9. The script: three commands plus `init` (and the translation pair, #translation)

| command | who runs it | what it does |
|---|---|---|
| `check` | CI, every pipeline | Whole corpus, blocking; enforces #what-check-enforces. Changes nothing. |
| `impact` | the agent, via the hook | Prints the **parcel**: (1) every *changed or new fact* (#staleness rows 1–3, a kind change included, shown as `kind: <locked> -> <current>`) with its **before** text and its **after** text, and, where its assets also differ from the lock, one `asset <path> ...` line each; (2) every other stale item (#staleness) with `file:line` and text — dependents with a changed dependency or dependency set, facts stale through an asset (each reason names the asset path and the old and new hash: `asset <path> changed (<old> -> <new>)`, `was added` or `was removed`), stale test references; (3) orphans. Empty when `check` would find nothing stale or orphaned. Changes nothing. |
| `accept <ID...>` | the agent, after review | Re-records the lock as in #staleness. |
| `init` | once, at first adoption | Writes the first lock from the current corpus, accepting everything as it stands. |
| `baseline` | once, at adoption of the requirements check | Writes the file named by `requirements.baseline` with the implementation fact files that hold a `req` fact and no `implements:` line, sorted, 2-space indent. Refuses, changing nothing, when the key is unset, the file exists or the corpus cannot be read reliably. Entries are only removed afterwards, by editing the file: `check` fails an entry whose file left the corpus or now has `implements:`, and an entry the baseline lacks at the base commit (in a merge-request pipeline, `CI` set and `CI_MERGE_REQUEST_DIFF_BASE_SHA` set, both not empty, that commit itself, so a merge request cannot move it with its own `baseRef`; outside a CI job the merge base of `baseRef` and `HEAD`; read from git only: the baseline path is the one the config at the base commit names, so moving the configured path resets nothing; nothing is compared when that config has no `requirements.baseline`). In a merge-request pipeline a base commit that is not in the clone, or an unreadable base config or base baseline, fails naming the variable, so enough history has to be fetched (the vendored job does that itself when `requirements.baseline` is set); in any other CI job the comparison does not run, and outside a CI job an unresolvable base skips it, each with one printed line. |
| `toc [<area>]` | the agent, to look up | Contents by heading: areas -> files -> fact IDs and titles, no bodies (#the-script, Search). Changes nothing. |
| `find <words...>` | the agent, to look up | Facts whose title or body contains all the words: ID, title, `file:line` (#the-script, Search). Changes nothing. |
| `show <ID> [--deps N]` | the agent, to look up | One fact in full, its dependencies to depth N, its direct dependents by ID (#the-script, Search). Changes nothing. |
| `linked-fetch [--out <dir>]` | the CI job `docs-linked-fetch` | Fetches the lock of every linked repository and writes each under `<dir>` (default `linked-locks`) at its `copyPath`; changes nothing else (#linked-repositories). |
| `linked-compare` | the CI jobs `docs-linked-compare` and `docs-linked-compare-release` | Compares the pins of the lock with the live locks of the linked repositories; changes nothing (#linked-repositories). |
| `requirements-gate` | the CI job `requirements-change-gate` (`stack/requirements/ci/`) | Merge-request pipeline only: lists the approved requirements the merge request edits or removes (base commit `CI_MERGE_REQUEST_DIFF_BASE_SHA` against the head), the implementing repositories whose lock copy names them, with the package path, `implementers` and lock copies taken at the base and the head (the union), and fails closed without a readable base; fails unless `CI_MERGE_REQUEST_DESCRIPTION` references `<project path>#<iid>` for each; no network, no token. |
| `translate-plan <lang>` | the Tech-Writer, on demand | Lists the facts to translate, and the translated facts to drop or move (#translation). Changes nothing. |
| `translate-apply <lang> <file>` | the Tech-Writer, after translating | Records the translations in the generated translation tree (#translation). Never touches the lock. |

**What stops the lock commands.** `impact`, `accept` and `init` refuse to run on a corpus they cannot read reliably: a parser violation, a `depends` entry naming no fact, a duplicate ID, or an asset that cannot be hashed. A body mention missing from `depends` (#ids-and-links), a fact listing itself, a limit error and a coverage shortfall do not stop them; only `check` reports those. So the missing entries can be added and accepted one fact at a time.

**Before text.** The lock holds only fingerprints, so before text comes from git: the file content at the *merge base* of `baseRef` and `HEAD`, searched for the fact by ID (so a fact that moved files is still found). If that ref cannot be resolved, `HEAD` is used; if there is no git history, or the fact does not exist at that version (a new fact), the parcel prints `(no before text)`. The *definition* of "changed" never depends on git — it is the lock comparison of #staleness — so `impact` and `check` always agree; git only supplies the text shown beside it.

**Search.** `toc`, `find` and `show` let an agent look facts up without reading a file or the whole corpus. They need a corpus without structure errors (#parser-rules; a limit error does not stop them), read no lock, change nothing, and print deterministic plain text, always bounded by the `search.*` caps (#project-config). An unknown ID or area, or a `--deps` above `search.maxDepth`, is refused naming it.

* `toc [<area>]` — an *area* is the first-level folder under a `docsPaths` root, as a scope in #consistency-check (files directly in a root form an area named after the root). Output: `AREA <name> (<files> file(s), <facts> fact(s))`, then per file `  FILE <path>`, then per fact `    <ID> — <title>`. Past `search.maxTocLines` lines it stops and the last line reads `TOC truncated: <shown> of <total> lines shown; narrow with "toc <area>"; areas cut: <names>`.
* `find <words...>` — an empty or whitespace-only word is a usage error (exit 2); a fact matches when every word occurs, case-insensitively, in its title or its body. Facts with at least one word in the title come first, then the rest, each group in ID order. Output: a header `FIND "<words>": <n> match(es), <k> shown`, then `<ID> — <title> (<file>:<line>)` per fact, at most `search.maxResults`, then `... <m> more result(s); add words to narrow` when cut.
* `show <ID> [--deps N]` — prints `FACT <ID> — <title> (<file>:<line>)`, the metadata items `- **kind:**`, `- **depends:**`, `- **assets:**` (the entries as recorded, links included; depends and assets only when the fact has any), a blank line and the body. With `--deps N` (default 0, at most `search.maxDepth`) it then prints each dependency to depth N once, breadth first, in ID order within a level, in the same shape headed `DEPENDENCY (depth <d>)`, at most `search.maxResults` of them (then a `more dependenc(ies) not shown` line). It ends with `DEPENDENTS (direct): <IDs>` (IDs only, at most `search.maxResults`, then `... (<m> more)`), or `none`.

<!-- id: working-loop -->
## 10. Working loop

1. Edit the docs.
2. The hook delivers `impact` after the edit (or run it by hand).
3. Review and fix each listed item: for a stale fact, decide whether its meaning really changed; for a stale test reference, decide whether the test still matches the fact, and fix the test if not.
4. `accept <ID...>` the items reviewed.
5. Repeat from 2 until `impact` is empty.

The agent never walks `docs/` hierarchically by hand to find what a change affects: the parcel is the list.

## 11. The honest limit

The check guarantees that **no dependent is skipped**. It cannot guarantee that an `accept` was a genuine review. Every accept is visible as a lock-file diff and is reviewed in the merge request like any other change.

<!-- id: opt-in-semantics -->
## 12. Opt-in semantics

* Selecting the layer makes the CI check **blocking from the first pipeline**. There is no report-only mode.
* The migration of existing docs into the fact format, the first `init`, and the project's `testPaths` all land in the **same merge request** that selects the layer, so the first pipeline is green.
* A project that does not select the layer is unchanged: no text from this layer reaches its sessions.

<!-- id: consistency-check -->
## 13. Consistency check (on demand, advisory)

Whether two facts contradict each other is a judgement, so an agent makes it, never the script. Reading the whole corpus at once does not scale to thousands of facts, so the script cuts it into packs and the agent reads one pack at a time.

**Commands.**

| command | what it does |
|---|---|
| `scopes` | Lists the scopes, one per line: scope, file count, fact count, pack count. A scope is one first-level folder under a `docsPaths` root; files directly in a root form one scope named after the root. Refuses, naming the offending file, a corpus with structure errors **or limit errors** (#limits), like `init` plus the limits: the per-file fact limit is then the bound of any pack. |
| `pack <scope> [--part N]` | Prints one pack as plain text: the facts of the scope (ID, title, kind, depends, body, grouped by file), then the **context** section: facts outside the pack that a pack fact depends on, or that depend on a pack fact. A scope over `consistency.maxFactsPerPack` is split by file, in path order, never splitting a file (a single file over the cap is a pack of its own, at most `limits.factsPerFile` facts since the same refusal as `scopes` applies); such a scope needs `--part N` (1-based), and `scopes` shows how many packs it has. The context holds at most `consistency.maxContextFacts` facts, chosen in ID order; when facts are cut, the last line is `CONTEXT truncated: K of N shown; omitted: <IDs>` (IDs only, no bodies). Output is deterministic. |

**Reviewer rule.** Given a scope and part, the Reviewer reports every pair or set of facts that contradict each other, as the IDs plus a one-line reason, and nothing else. A contradiction involves at least one fact of the pack; context facts are there to be compared against, never to be reviewed alone. The Reviewer never edits docs.

**Run procedure.**

1. **Carrier Task.** A consistency run hangs on one ordinary Task the Architect files for it: `kind::chore`, no branch, no MR (`report_open` with branch `null`).
2. **Enumeration.** The Architect runs `scopes` and lists every scope × every part (`--part 1..N` from the pack count). On demand, any subset; before a release, all of them. Each pair is one Reviewer dispatch, within the parallelism cap.
3. **Dispatch.** Dispatch label `reviewer · #<task> · consistency <scope> p<N>`. The prompt carries only the scope and the part, never the pack text: the Reviewer runs `pack <scope> --part N` itself (omitting `--part` for a single-pack scope).
4. **Findings.** The Reviewer posts each contradiction as one comment on the carrier Task (the IDs plus a one-line reason), or one comment `no contradictions in <scope> p<N>` when there are none, then hands off normally with `handoff_signal`. For this dispatch the findings comments are the output shape; there is no MR and no review thread.
5. **After the run.** The Architect files each confirmed contradiction as a `kind::change` Task (it adds no fact and edits or removes at least one existing fact; route Tech-Writer -> Coder -> Reviewer, the Facts field listing those facts) and closes the carrier Task.

Before a release, running all scopes is a step a consumer adds to its own release plan (an adoption note), never one the layer forces.

**The honest limit.** Two facts in different scopes with no `depends` path between them are never compared, so a contradiction across unrelated scopes is not found; a contradiction between two facts in different parts of one split scope is found only when a `depends` edge links them. The context is capped at `consistency.maxContextFacts`, so a contradiction against an omitted context fact (listed by ID in the truncation line) is not found either. The check is advisory: it never gates a pipeline and `check` does not run it.
<!-- id: translation -->
## 14. Translation: a generated, human-only copy

The facts are English (the project language contract). A project whose people read documentation in another language may keep a **translation tree**: a generated copy for humans, refreshed on demand, incrementally. It is optional; nothing in the sections above depends on it.

**Boundaries (normative).**

* **Agents never read the translation tree as a source** of facts, requirements or context; the English facts are the only source.
* **`check`, `impact`, `accept` and `init` ignore it entirely**, even when it lies under a `docsPaths` or `testPaths` directory: its files are never parsed as governed docs (so the facts-only and heading rules of #parser-rules never apply to them), never searched for test references, and never a before-text source. A stale or missing translation never fails a pipeline.
* **It never touches the lock** (#lock-file): `translate-apply` writes only inside the translation tree.
* A `docsPaths` entry inside `translationPath` is a config error (#project-config), since governance would silently ignore it.

**Tree format.** One translated file per source file, at `<translationPath>/<lang>/<source path>` (the source path is the repo-root-relative path of the governed file, `docs/a.md` giving `docs-translated/ru/docs/a.md`), so a file of any `docsPaths` directory has its own non-colliding place. `<lang>` is a code matching `[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*` (`ru`, `pt-BR`). Each file is:

```markdown
<!-- GENERATED by docs-facts.cjs translate-apply; language: ru; source: docs/a.md. Human-only copy: never edit by hand. To correct anything, fix the English fact, then run translate-plan and translate-apply. -->

### R-INIT-3 — Ничья по инициативе
source: 9f2c1e7ab04d5c38 4be0a6d1c93f7a25
Первым ходит персонаж с большей Ловкостью; при равенстве решает ведущий.
```

* The first line is the generated-file header above; it is mandatory.
* Per translated fact: the heading `### <ID> — <translated title>`, then **the line directly after it is `source: <fingerprint> <title token>`**: the fingerprint (#fingerprint) of the English body the translation was made from, and the **title token**, the same function (#fingerprint) applied to the English title (16 lowercase hex digits). The title token exists only in the translation tree; the lock and the fingerprint of #fingerprint are unchanged. Then the translated body up to the next `### ` line. `kind:` and `depends:` are not carried over.
* Entries follow the source file's fact order. The file content is a pure function of the entries, so rerunning with nothing new changes no byte.
* A translation file that is not in this shape (a hand edit) is refused by both commands, naming file and line; the fix is to delete that file and plan again, never to repair it by hand.

**Commands** (config keys in #project-config):

| command | what it does |
|---|---|
| `translate-plan <lang>` | Prints the work, deterministically: a header line with the counts; for each *new* fact (no translated entry), *changed* fact (its recorded body fingerprint differs from the current one) or *title changed* fact (only its recorded title token differs) its ID, source file, title and English body, at most `translationChunk` facts per run, with a `REMAINING: <n>` line when more wait; `DROP <ID>` for translated facts whose source no longer exists and `MOVE <ID>: <from> -> <to>` for translated facts whose source moved to another file, each kind capped at `translationChunk` lines with a `... and <n> more DROP` / `... and <n> more MOVE` line after the cap (the header counts are always complete). Changes nothing. |
| `translate-apply <lang> <file>` | Takes a JSON object from `<file>`: fact ID to the translated body (a string), or to `{"title": ..., "body": ...}` (a string alone keeps the English title). The whole batch is validated first (every ID names a fact, non-empty text, a single-line title, no body line starting with `### `); a bad batch writes nothing. It records each translated fact with its **current** fingerprint, drops entries whose fact is gone, re-files every entry under its fact's current source file (a moved fact moves in the translation) and removes translation files left without entries. It processes **every** drop and move at once, whatever the plan listed, and deletes or overwrites only generated `.md` files of the translation tree, never any other file under it. Validation of the batch is all-or-nothing; the write is per file (temp file, then rename), so an interrupted run leaves whole files and is repaired by planning and applying again. Facts still waiting keep their old text and old fingerprint, so they stay in the plan. Idempotent: an empty object `{}` just drops and re-files. |

**Tech-Writer rule (on demand, and a release-plan step).** When the user asks for the translation, or when the project's own release plan lists the step: (1) run `translate-plan <lang>`; (2) translate only the listed facts, keeping the IDs, code, identifiers and links as they are, into the file `translate-apply` takes; (3) run `translate-apply <lang> <file>`; (4) repeat from (1) until the plan lists nothing to translate, drop or move. A large plan is worked **in chunks**: the plan lists at most `translationChunk` facts, so a single session never reads the whole corpus. Run `translate-apply` also when the plan lists only `DROP`/`MOVE` lines. The layer never forces the step: a consumer that wants a fresh translation at each release adds it to its own release plan (an adoption note), never to the CI check.

**Fix the English, never the translation.** An error found in the translation, a translated title included, is fixed in the English fact (and its meaning reviewed through the #working-loop loop); a title fix may be a re-wording that keeps the meaning. `translate-plan` then lists the fact as changed or title changed and the next `translate-apply` replaces the translated entry. Hand edits to the translation tree are overwritten and not reviewed.

<!-- id: doc-first-workflow -->
## 15. Doc-first workflow (normative)

Applies only to a project that selected the layer. The documentation is the system's specification: it is written before the code, by the Tech-Writer alone, and the merge gate (`mr_merge` / `mr_merge_checks`) checks the rules of #merge-gate-checks mechanically, never by agent judgement. The gate is active only when `.claude/docs-facts.json` exists at the MR base or the MR head.

<!-- id: rules-by-task-kind -->
### 15.1 Rules by Task kind

* **`kind::feature`**: doc-first in the SAME Task and branch; the MR adds at least one new fact (either kind) and may also edit or remove existing facts, each listed in the Task's Facts field (#requirement-change; an MR that adds no fact is refused under the rule `doc-first-feature-adds-fact`, check 12). Route: Tech-Writer (adds the facts) -> Coder (implements) -> Reviewer. The Architect records the requirement, clarified answers included, in the Task description (never as a fact); the Tech-Writer turns it into `req` facts in the Task's first stage. No human approves the facts inside the run: a wrong fact is found by the user in use and returns as a requirement change (#requirement-change).
* **`kind::change`**: the MR adds no fact and edits or removes at least one existing fact (either kind; an MR that also adds a fact is a feature and is refused under `doc-first-change-facts`). Route: Tech-Writer (edits or removes the facts) -> Coder (implements, rewrites the tests the change invalidates) -> Reviewer, in the same Task and branch. The Task's Facts field lists the facts edited or removed (#requirement-change). The Architect records a compatibility decision in the Task description (breaking or not, any deprecation) as prose; it is not checked mechanically.
* **`kind::bug`**: no Tech-Writer stage, unless the fix needs a metadata change of an existing fact (below); then the Tech-Writer makes that change first, in its own commit before any code commit (#merge-gate-checks checks 2 and 3), and the route is Tech-Writer -> (tests, where the project routes bugs that way) -> Coder -> Reviewer. The MR adds no fact, removes none, edits none (a changed body) and demotes none (`req` to `info`); the metadata of existing facts (`info` to `req`, `depends` entries, `assets`) may change. A bug is an existing fact the code violates, or an in-code contract (documented parameters, return, exceptions, nullability) that the code violates and that serves an existing fact; the Task's Facts field names that fact, the Task description also names the violated contract by file and symbol, and at least one new test references one of the named facts. A contract that serves no fact is a missing requirement (#requirement-change), not a bug. If neither an existing fact nor a contract serving one is violated, the item is not a bug but a missing or changed requirement (#requirement-change). The Reviewer confirms every bug MR (#bug-verdict).
* **`kind::chore`**: no doc requirement (no behaviour change, by definition). A chore may add a fact, but only in a commit the Tech-Writer authored (#who-edits-what, #merge-gate-checks check 3); it never edits or removes an existing fact (that is a change). The kind is only the Architect's claim, so the Reviewer verifies it on every chore MR (#chore-verdict).

<!-- id: requirement-change -->
### 15.2 Bug or requirement change

Before filing a reported defect or a request, the Architect checks it against the facts (`find`, `show`, #searching-the-docs):

1. The code contradicts an existing fact, or violates an in-code contract that serves an existing fact: `kind::bug`, and the Facts field names the violated fact (for a contract, the fact it serves).
2. Otherwise (no fact is contradicted and no contract serving one is violated) the behaviour is a missing or changed requirement. It adds at least one fact: `kind::feature` (it may also edit or remove existing facts). It adds no fact and edits or removes at least one existing fact (the code matches the fact but the user wants different behaviour): `kind::change`. Never a bug. A mixed item is not split for this reason alone: one new fact among five edited is a feature.

**The Facts field.** A Task (not an Issue: an Issue is split and each Task carries its own field) carries a "Facts" field of fact IDs. For a bug: the violated facts, or the facts a violated in-code contract serves, `req` or `info`, at least one existing ID. For a change: the facts edited or removed, at least one existing ID. For a feature: the existing facts it edits or removes (none when it only adds facts; the transition into `status::ready` does not require the field). `kind::chore` carries none. An item arriving from a sibling or external tracker gets the field filled when it is taken into work. The field may be edited after `status::ready` (a further fact found during the work, or a fact added meanwhile by another branch); every write validates the IDs against the fact corpus, and the merge gate reads the field as it is at merge time.

**Admission.** The transition into `status::ready` refuses a `kind::bug` or `kind::change` Task whose Facts field is absent or empty or names an ID that does not exist in the fact corpus at the default branch. The refusal names the rule.

**Honest limit.** Whether the named fact is really violated (or really served by the violated contract), and whether a defect is a bug at all, is the Architect's judgement and the Reviewer's verdict (#bug-verdict); the field only forces the Architect to name a fact.

### 15.3 Review findings go to their owner

The Reviewer verifies the code against the facts of the Task (the facts the MR added or changed, and the facts they depend on) and marks each finding with a final line of its thread body, after the Solution and leaving the template's leading `**[Severity: ...]**` line first: exactly `Owner: fact` (the fact is wrong, missing, ambiguous or contradicts the Task) or `Owner: code` (the code deviates from the facts). The two words are fixed English tokens, kept verbatim whatever `communication_language` is; a finding without the line is routed to the Coder. The Architect sends fact defects to the Tech-Writer and code defects to the Coder; when both kinds are open, the Tech-Writer round comes first. Each implementer role has its own rework counter, with the same cap value (implemented by the per-role rework cap): a Tech-Writer round never spends the Coder's rounds, and the reverse. On any new dependency cycle visible in the MR's lock diff, the Reviewer checks that it is a genuine cross-reference and not a circular definition, each fact still being understandable on its own.

<!-- id: bug-verdict -->
**Bug verdict (Reviewer duty).** On every MR of a `kind::bug` Task the Reviewer reads the facts named in the Task's Facts field (from the facts, not from the Task text) and answers: does the new test assert what they say, and does the code now match them. Where the Task also names a violated in-code contract (file and symbol), the same two questions are put against that contract.

1. Yes: the Reviewer adds the label `review::bug-confirmed` to the MR with `mr_label_verify`, beside `review::approved`. It has the same lifetime and the same exemptions as `review::no-behaviour-change`, and check 8 refuses a bug MR without it.
2. No: an MR thread "not a bug", no approval and no label. The Architect relabels the Task (#relabel-procedure).

<!-- id: chore-verdict -->
**Chore verdict (Reviewer duty).** On every MR of a `kind::chore` Task the Reviewer looks up the facts related to the changed code (`find`, `show`, #searching-the-docs) and answers two questions: does the diff change behaviour, and does it contradict any fact.

1. Behaviour changes: an MR thread "not a chore", no approval and no label. The Architect relabels the Task `kind::feature`, `kind::bug` or `kind::change` (#relabel-procedure).
2. A fact is contradicted: an ordinary blocking thread (`Owner: fact` or `Owner: code`, as above).
3. Neither: the Reviewer adds the label `review::no-behaviour-change` to the MR with `mr_label_verify`, beside `review::approved`. It lives on the MR with the same lifetime as `review::approved`, and check 7 refuses a chore MR without it.

The verdict is asked of `kind::chore` only: a layer kind that follows `chore` gets no verdict and no label.

<!-- id: relabel-procedure -->
**Relabel procedure (after "not a bug" or "not a chore").** The Architect closes the MR, deletes the branch, recreates the same-named branch from the default branch, and relabels the Task; the Task then takes the new kind's route from its start. The discarded commits are not reused by the gate; a test may be carried over by hand.

<!-- id: who-edits-what -->
### 15.4 Who edits what

* **Only the Tech-Writer edits fact files** (#merge-gate-checks defines the term), except the files of a selected requirements package, which only the Analyst edits. Any other role that needs a fact changed hands back: a parked question, or a Tech-Writer round via the Architect. It never edits the fact itself, not even to fix a typo.
* **The lock is the exception:** any role may update it with `accept` (test-reference acceptance, #working-loop).
* **The Architect writes no facts**, only requirements in the Task description.

<!-- id: merge-gate-checks -->
### 15.5 The merge-gate checks (the contract the merge gate implements)

**Definitions.**

* **Fact file:** a governed file (#project-config): any `*.md` under a `docsPaths` directory, excluding anything under `translationPath`, **plus any asset file**: a path that is a repo-file asset (#assets) of some fact in the base or the head lock. For checks 1-3 an asset file is handled exactly like a fact file (a commit changing a mockup must be the Tech-Writer's, and comes before the code); it is never a code change. The lock file and the translation tree are not fact files.
* **Code change:** a changed path that is neither a fact file, nor the lock file, nor under `translationPath`, nor the `copyPath` of a `linkedRepositories` entry (a linked repository's lock copy), nor a non-Markdown file inside a `docsPaths` directory (a `.gitkeep`, for example). A `docsPaths` entry that is `.` (the repository root) is left out of the last item, since every file would then be non-code; only the explicit items apply there. A non-Markdown file outside every docs path is code. Tests count as code.
* **MR commits:** the non-merge commits reachable from the MR head and not from the target branch's current tip, oldest first. A commit "touches" a path when it differs from its first parent there.
* **Inputs:** the MR diff (base..head), the MR commits, `.claude/docs-facts.json` at the MR base and at head, and the lock file at the MR's base and at head (each read at the `lockPath` of the config of its own side). An absent lock at base is an empty lock. **Two configs:** an MR cannot reclassify its own paths by editing the config, so the classifying definitions above are read under the base config and the head config together, always the reading that keeps a check applying: a changed path is exempt from the code count (a fact file, the lock, a translation path, a linked lock copy, a non-Markdown file in a docs path, an asset) only when it is exempt under both configs; the lock is a path only both configs name; check 1 takes a path as a fact file only when both configs say so (fewer fact files make it bite harder); check 2 is not monotone in the fact-file set (a smaller set makes it not apply and pass), so it is evaluated once under each present config with that config's own fact-file and code predicates and refuses if any evaluation refuses; check 3 and the package-author check 13 take a path as a fact file when either config says so; the asset paths are those of both locks. A side whose config is absent uses the other side's: an MR that adopts the layer is judged by its head config, an MR that removes the config by the base config; the gate is not applicable only when the config exists at neither side. A config that cannot be read or parsed on either side refuses the MR as an inputs failure. The lock records each fact's `kind` (#lock-file), its fingerprint, its repo-file asset hashes and the test references. **The lock at base and at head is read for every MR, whatever its branch kind**, because it names the asset files, which decide what is a fact file (checks 1-3). An absent head lock is an empty lock and is an error only for a check that needs it (4 and 5); a malformed lock at either end refuses the MR as an inputs failure, declared non-task branches included.
* **Edited fact:** an ID present in both the base lock and the head lock with a different body fingerprint, or with `kind` `req` in the base lock and `info` in the head lock (a demotion drops the coverage obligation, so it must be a visible decision); whatever its kind. **Removed fact:** an ID present in the base lock and absent from the head lock. **Added fact:** an ID present in the head lock and absent from the base lock. A change of `kind` from `info` to `req`, an added or removed `depends` entry and a changed `assets` entry (an entry added, removed or replaced, or a repo-file asset's content hash) are metadata: never an edit (a stale fact still needs `accept`, #staleness). The sets are measured over the two locks, never over the diff text.
* **Added or changed `req` fact:** an ID that is kind `req` in the head lock and either absent from the base lock, or present there with a different fingerprint, another `kind`, or different `assets` (an asset hash changed, or an asset added, removed or replaced). External links are not recorded in the lock, so changing one is not a change.

**Checks.** Each refusal names its rule and the offending commit, file or fact ID.

1. **Code needs docs (feature and change).** A feature or change MR with a code change must change at least one fact file in the MR diff, or it is refused ("code changed without docs").
2. **Facts first.** If the MR touches both a fact file and a code change, the first commit touching a fact file must precede every commit touching a code change; a single commit touching both does not satisfy it. Commits touching only the lock, the translation tree, a linked lock copy or a non-Markdown file inside a docs path are ignored by this rule.
3. **Author (every MR).** Every MR commit that touches a fact file must be authored with the Tech-Writer's commit identity, as the project declares it (the email its `project_params.md` records for the role; the config key the gate reads is the merge gate's to name). The comparison is the commit's author email against that email, exact match after lower-casing both; the author name and the committer are not checked. **With the requirements layer** (the config key `requirements.path` set at the target tip), the files under the package path are left out: a commit that touches only the package is judged by check 13 instead, and a commit's other fact files are judged here as before.
4. **Requirements are covered.** Every added or changed `req` fact has at least one test reference at head: its ID appears under some test file in the head lock's `tests`. **With the requirements layer**, a Task whose kind is the layer kind `requirements` leaves the facts of the package out of this check, whatever their `kind`; every other fact is judged as before. **With the requirements layer**, an added or changed `req` fact under the package path is covered when at least one fact outside the package that names it in `depends` has a test reference at head, the coverage `docs-facts check` states; the test may predate the MR, and a requirement of the package that no such tested fact names is refused with the way to cover it (name it in the `depends` of an implementation fact and reference that fact from a test). A `req` fact outside the package keeps the direct rule.
5. **Bug evidence (bug only).** A bug MR must add at least one test reference, a (test file, fact ID) pair present in the head lock and absent from the base lock, whose ID names a fact existing at base and at head. Every such new test reference must also name a fact listed in the Task's Facts field; otherwise it is refused under the rule `doc-first-bug-evidence`, naming the test file and the fact ID.
6. **Branch rule.** A task branch (`task/<iid>-<slug>`) takes its kind from the Task's `kind::` label, read at merge time: feature gets checks 1-4, 10 and 12, change gets 1-4 and 10, bug gets 2-5, 8 and 11, chore gets 3, 4, 7 and 9; a task branch whose Task carries no `kind::` label is refused. A branch of the project's declared branch set that is not a task branch (release, re-vendor/sync, `naming["extra-branches"]`) gets check 3 only (no coverage, no kind-based check); "only" names which checks apply, not which inputs are read: the lock is still read and a malformed one still refuses (Inputs). A branch outside the declared set is refused. A layer kind takes the checks of the core kind it follows, except check 7; checks 13 and 14 apply to every MR whatever its kind or branch.
7. **Chore verdict (chore only).** The MR of a `kind::chore` task branch must carry the label `review::no-behaviour-change` (#chore-verdict); without it the MR is refused under the rule `chore-no-behaviour-change`. The check is not applicable to feature, bug and change Tasks, to a layer kind (one that follows `chore` included), to declared non-task branches, to a project without `.claude/docs-facts.json` at the MR base or the MR head, and to an MR whose review is waived by `review::not-applicable` (the `not-applicable-diff` leg already proves the diff changes no executable logic; no one sets the verdict label for it). It is independent of `review::approved`: neither label satisfies the other.
8. **Bug verdict (bug only).** The MR of a `kind::bug` task branch must carry the label `review::bug-confirmed` (#bug-verdict); without it the MR is refused under the rule `bug-confirmed`. It is not applicable to feature, chore and change Tasks, to declared non-task branches, to a project without `.claude/docs-facts.json` at the MR base or the MR head, and to an MR whose review is waived by `review::not-applicable`; like check 7 it is independent of `review::approved`.
9. **Existing facts kept (chore only).** The MR must edit or remove no existing fact; otherwise it is refused under the rule `doc-first-existing-facts-kept`, naming the fact ID. A needed edit makes the item a `kind::change`, or a `kind::feature` when the MR also adds a fact. **With the requirements layer**, a Task whose kind is `requirements` leaves the facts of the package out of this check; an implementation fact edited in the same MR is still named.
10. **Change facts (change and feature).** Every edited or removed fact must be listed in the Task's Facts field; otherwise the MR is refused under the rule `doc-first-change-facts`, naming the unlisted ID. A feature that only adds facts needs no listing. For a change the MR must also edit or remove at least one existing fact and add none: an MR with no edited or removed fact is refused, and an MR that adds a fact is refused (it is a feature), both under `doc-first-change-facts`.
11. **Bug keeps the facts (bug only).** The MR must add no fact, remove none, edit none and demote none (the definitions above, measured over the two locks, not the diff); otherwise it is refused under the rule `doc-first-bug-facts-kept`, naming each fact ID. `info` to `req`, `depends` and `assets` changes on existing facts are not refused.
12. **Feature adds a fact (feature only).** The MR must add at least one fact; otherwise it is refused under the rule `doc-first-feature-adds-fact` (an MR that only edits or removes facts is a `kind::change`).
13. **Package author (requirements layer, every MR).** Every MR commit that touches a file under the package path must be authored with the Analyst's commit email (`roles.analyst.email` of the project config at the target tip), compared as in check 3, and must touch no other fact file; otherwise the MR is refused under the rule `requirements-package-author`, naming the commit and the file. The package path (`requirements.path`) is read from `.claude/docs-facts.json` at the target tip, from the MR head only when the tip has no such file; without the key, checks 13 and 14 are not applicable.
14. **Edit returns to draft (requirements layer, every MR).** A requirement that is `approved` in its fact file at the MR base, whose stamp in the head lock differs from its stamp in the base lock and that is `approved` in its fact file at head, refuses the MR under the rule `requirements-edit-returns-draft`, naming the ID. The status is read from the fact files at both refs, never from the lock; a requirement set back to `draft`, removed or new at head is not refused.

`docs-facts.cjs check` (CI) separately guarantees the lock is current, so the lock read at head is trustworthy.

<!-- id: honest-limits -->
### 15.6 The honest limits

* The Task kind and the Facts field are the Architect's input: the gate checks that a bug names a fact and adds, removes, edits or demotes none, that a chore edits no existing fact, that a feature adds a fact, and that a change or feature lists what it edits, but not that the named fact is really the one violated. A behaviour change mislabelled as a chore passes unless the Reviewer's verdict (#chore-verdict) catches it, and a bug naming a fact it neither violates nor serves through a violated contract passes unless the bug verdict (#bug-verdict) does; both verdicts are enforced as labels but remain the Reviewer's judgement, not a check of the diff.
* The rules of what a fact may contain (#fact-content) are enforced by `check` only in their mechanical part; whether a fact states a requirement and not interface detail, history or an inventory is the Tech-Writer's duty and the Reviewer's judgement, not a check.
* A merge done by hand in the GitLab UI bypasses `mr_merge`; only GitLab's own merge permissions close that.
* Test coverage checks that a test file names the fact ID, never what the test asserts. "Changed" is a file-diff or lock fact, so a whitespace-only edit of a fact file satisfies check 1.
* An MR that deletes `.claude/docs-facts.json` does not switch the gate off: the checks still apply under the base config. The gate is off only for a project whose config exists at neither the MR base nor the MR head.
* Merge commits are outside the "MR commits" set, so a fact-file change made inside a merge commit's conflict resolution is not seen by check 3 (nor by check 2); it is visible only in the MR diff and in review.
* An external mockup link (e.g. Figma) is recorded, never checked: a change made in the external tool is invisible to the gate and to `check`, and a changed link text is not a changed fact.

These are accepted as the user's responsibility.

### 15.7 Migrating an existing project

Selecting the layer turns the pipeline red until the docs are migrated (#opt-in-semantics); there is no soft-start mode and no ignore list. The project may clear or move its existing `docs/` content and keep only the per-module structure (#docs-structure). Migrate area by area: the Tech-Writer writes the facts of one area from the current code and docs, the project sets `testPaths`, the tests reference the `req` facts, then `init`. A lowered `coverageThreshold` during migration is the user's explicit, recorded downgrade (manifesto #working-loop), never a default; restoring it is part of closing the migration.

<!-- id: docs-structure -->
## 16. Docs structure

* The first-level folder under a docs root is an **area or module**; a file in it is one **topic**. This is also the scope of #consistency-check.
* A fact's title states the behaviour as one sentence ("A user signs in with email and password"), never a bare label ("Login"), so `toc` and `find` output reads without opening the body.
* One topic per file, within the limits of #limits; split a file or a fact rather than raise a limit.
* A `depends` entry is added for every mention and also for a semantic link (#ids-and-links); when an edit creates a new dependency cycle, check that it is a genuine cross-reference and not a circular definition, each fact still being understandable on its own.

<!-- id: searching-the-docs -->
## 17. Searching the docs (every role)

A question about system behaviour is answered through the search commands, citing the fact IDs: `toc` (the outline: areas, files, fact IDs and titles), `find <words>` (matching facts) and `show <ID> [--deps N]` (one fact, with its dependencies). The commands are specified in #the-script. A role never reads the docs tree wholesale to answer such a question.

<!-- id: linked-repositories -->
## 18. Linked repositories (optional)

A project may depend on facts of another repository without reading it at check time. Absent or empty `linkedRepositories` leaves every command unchanged, and without the variable `DOCS_LINKED_REPOSITORIES` set to `"true"` the CI jobs below are not created at all.

* **Config.** Each entry of `linkedRepositories` has `project` (the GitLab project path, such as `group/project`), `branch` (the branch whose head holds the lock; it is used as written, never looked up), `copyPath` (where the committed lock copy lives in this repository) and optionally `lockPath` (the lock inside the linked repository, default `docs/facts.lock`). A project or a copy path named twice, or a malformed entry, is a config error. A fact of a linked repository is referenced by its plain ID, in `depends`, in a body mention and in a test file; there is no alias.
* **The copy** is the linked repository's lock file, byte for byte, so its `version` is the format version of the copy and producer and consumer may run different tags of this layer. A missing copy, one that is not valid JSON and one with an unknown version are each a structure error naming the copy's file. A copy is never edited by hand: it changes only by committing the artifact of the fetch job unchanged, through the job-artifact tool of the role's MCP server.
* **`check` stays offline.** It reads the copies as repository files. An ID that a `depends` entry, a body mention or a test file names and the own docs lack is looked up in the copies; an ID found in more than one corpus (the own docs and every copy) is a structure error naming each place; an ID found nowhere keeps today's meaning, except that a `depends` entry then fails naming the own fact, the ID and the configured linked repositories. Only direct references are read: a copy's facts take no part in coverage, get no entry under `facts` in the own lock, and what they depend on is ignored.
* **Pins.** For an own fact that depends on an external fact, `facts.<ID>.depends` of the own lock records that fact's stamp (#fingerprint) taken from the copy, and `accept` takes it from the copy. A test reference to an external ID records no pin. A pin that differs from the copy, and a pinned fact the copy no longer holds, are stale and fail `check` naming the own fact, the external ID and the linked repository.
* **Access setup.** The fetch authenticates with `CI_JOB_TOKEN` (`GET <api>/projects/<url-encoded project>/repository/files/<url-encoded lockPath>/raw?ref=<branch>`, header `JOB-TOKEN`). It succeeds only when the CI/CD job token allowlist of the linked repository (Settings, CI/CD, Job token permissions) names the fetching project; without that entry the answer is 403 and the job fails naming the project and the status. That one entry per linked repository is the whole setup: no secret is created or rotated, and the fetch works in merge-request pipelines. The API base is `${AGENT_CORE_CI_SERVER_URL}/api/v4` when the optional variable `AGENT_CORE_CI_SERVER_URL` (a bare `scheme://host[:port]`) is set, otherwise `CI_API_V4_URL`; set the variable when a job container cannot resolve the host `CI_API_V4_URL` names.
* **Enabling.** A consumer enables the feature with three things: the `linkedRepositories` entries in `.claude/docs-facts.json`, the CI/CD variable `DOCS_LINKED_REPOSITORIES` set to `"true"`, and one entry naming the consuming project in the job token allowlist of each linked repository. Every `rules` entry of the three jobs below requires the variable, so with it unset or any other value no job, container or network access exists. In a CI job (the `CI` variable equals `"true"`) `check` fails when linked repositories are configured and the variable is not `"true"`, and when the variable is `"true"` with none configured, naming the variable; outside CI `check` does not read it. A test file's mention of a copy's fact is not checked: it is neither a coverage hit nor a pin.
* **CI jobs** (`ci/docs-linked.yml`). `docs-linked-fetch` runs in merge-request pipelines and on the default branch with `allow_failure: true`, fetches every lock first and writes the artifact `linked-locks/` (each lock at its `copyPath`) only when all requests succeeded, and commits nothing. `docs-linked-compare` compares the pins of the lock with the live locks in a merge-request pipeline with `allow_failure: true`, so a mismatch is a visible warning and never a red merge request; `docs-linked-compare-release` runs the same comparison without `allow_failure` on the release branch, its merge request and the release tag (`chore/release-vX.Y.Z`, `vX.Y.Z`), where a mismatch fails the pipeline.
* **Updating a copy.** When a job warns or `check` is red because a linked fact changed, the Tech-Writer commits the artifact of the latest `docs-linked-fetch` job over the copy, reviews the facts that depend on the changed external fact, and runs `accept` for each.
