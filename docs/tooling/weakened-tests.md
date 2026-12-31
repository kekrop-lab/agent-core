### TOOL-TEST-1 — The weakened-tests check runs only in a project that has `.claude/weakened-tests.json`
- **kind:** req
- **depends:** UI-WEB-142, TOOL-TEST-16

The CI job `tooling-weakened-tests` that the tooling layer ships is created only in a merge request pipeline and only when `.claude/weakened-tests.json` exists in the repository. Its `rules:` are the exclusion rule of UI-WEB-142 first and then that one entry. The sync writes it into the CI file of every project, where it needs no change of that file (TOOL-TEST-16). Without the file a project gets no such job and nothing else changes for it, and a run by hand says that the check is off and exits 0.
The file is a JSON object. `testFiles` is required: a non-empty list of path patterns relative to the repository root, where `*` stands for any part of one name and `**` for any number of directories.
The optional lists `testCalls`, `suiteCalls`, `testAnnotations`, `assertions` and `marks` each replace their default when set. A file that is no such object, an unknown key or a value of another type ends the check with exit status 2.

### TOOL-TEST-2 — A test case is a test call with a name, or an annotated method
- **kind:** req

A matching file ending in `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.mts` or `.cts` is read in the call form. A case is a call of a test function, by default `it`, `test`, `fit`, `xit` or `xtest`, plain or through modifiers such as `.each`, `.skip`, `.only`, `.fixme`, `.parallel`, `.serial`; a suite is such a call of a suite function, by default `describe`, `fdescribe`, `xdescribe`, `test.describe`. Another member call, such as a hook or a step, is neither.
A `.java` file is read in the annotation form: a case is a method with a test annotation, by default `Test`, `ParameterizedTest`, `RepeatedTest`, `TestFactory` or `TestTemplate`, and its classes are its suites.
The full name of a case is the names of its suites, outermost first, and its own, joined by ` > `. A name is the text of the first argument as written, without its quotes, so a template literal keeps its `${...}`; an argument that is no literal is named by its source text. Each run of white space in a name is one space.

### TOOL-TEST-3 — An assertion is a call in the body of a case whose name is in the assertion list
- **kind:** req

The assertions of a case are the calls inside its own body whose called name, or a part of its dotted name, matches the list `assertions`. An entry ending in `*` matches every name with that beginning. The default is `expect`, `assert*`, `verify` and `fail`. A chain of calls on one matching call counts once. A test or suite function called with a mark, as in `test.fail()`, is never an assertion; a bare `fail()` is one. Text in comments and string literals is never a call.
Only the body of the case is counted: an assertion in a helper, a hook or another case is not one of its assertions. Moving assertions into a helper therefore reads as fewer assertions.

### TOOL-TEST-4 — A case that moved or was renamed is matched to itself and is no finding
- **kind:** req
- **depends:** TOOL-TEST-2

The cases of the merge base are matched one to one with the cases of the head, over all test files that differ between the two. A body is compared without comments and with white space collapsed. Two bodies are nearly the same when both have at least 20 tokens and at least 90 percent of the tokens of the longer one stand in the other in the same order.
The steps run in this order, each over the cases still unmatched: same file and same full name, whatever the body; another file, same full name, body the same or nearly the same (moved); another full name, body the same and not empty (renamed, or renamed and moved); another full name, body nearly the same.
Where a step has several candidates, the more similar body wins, then the same file, then the order of path and line. A case of the base that stays unmatched is gone. So of two cases of one name of which one is deleted, one is gone.

### TOOL-TEST-5 — The findings are a gone case, fewer assertions, a new mark and a removed file
- **kind:** req
- **depends:** TOOL-TEST-3, TOOL-TEST-4

`gone`: a case of the base with no match (TOOL-TEST-4). A renamed or moved case that changed so much that no step matches it is reported as gone.
`assertions`: a matched case that holds fewer assertions at the head (TOOL-TEST-3), also when it moved or was renamed. An added case is never compared.
`file`: a test file of the base that is absent at the head, holds at least one case and has none of them matched. It is one finding with the count of its cases, in place of one `gone` each. When any case of an absent file is matched, each unmatched one is its own `gone`.
A file that loses one case while it moves gives one `gone` for that case only.

### TOOL-TEST-6 — The skip, only, todo and expected-failure marks stand on a case, a suite or a file
- **kind:** req
- **depends:** TOOL-TEST-4

The default `marks` are `skip`, `only`, `todo`, `fail`, `fails`, `failing`, `fixme`, `xfail`, `skipIf`, `runIf`, `xit`, `xtest`, `fit`, `xdescribe`, `fdescribe`, `Disabled` and `Ignore`, each as a modifier, a function name or an annotation, and an annotation also counts with a suffix, as in `DisabledOnOs`. A marking statement in a case body, or one whose first argument is a callback or a condition, or that has none, declares no case: it marks the case, suite or, at top level, whole file it stands in, then named by its path, never by a callback's text. A literal name with a function declares a marked case.
### TOOL-TEST-14 — A new mark is a finding, a conditional one only over a case that existed
- **kind:** req
- **depends:** TOOL-TEST-4, TOOL-TEST-6

A `mark` finding names, once, the case, suite or file on which a mark (TOOL-TEST-6) is written, when a case under it did not carry that mark at the merge base, directly or from above. A case added under a suite or file that carried it there is no finding.
A mark is conditional when its argument is a condition or a callback, as in `test.skip(condition, 'why')`, `skipIf` or `DisabledOnOs`; the literal `true` is no condition. `skipIf(true)` and `runIf(false)` are marks without a condition, `skipIf(false)` and `runIf(true)` no marks. A conditional mark is a finding only when a case that existed at the merge base comes under it, so one over new cases alone is none. A mark without a condition is a finding on an added case or suite too.
A matched case that moved or was renamed keeps what it carried. A suite with no case is compared by its full name.

### TOOL-TEST-15 — A mark in the options object of a case or suite counts
- **kind:** req
- **depends:** TOOL-TEST-6, TOOL-TEST-14

In the call form, a key named in `marks` in an options object among the arguments of a case or suite, as in `{ skip: true }`, `{ todo: 'why' }` or `{ only: true }`, gives that mark (TOOL-TEST-6). The literal `false` is no mark, any other literal a mark without a condition, and anything else a conditional one (TOOL-TEST-14).

### TOOL-TEST-7 — A test file the check cannot read is named and is a finding
- **kind:** req
- **depends:** TOOL-TEST-2, TOOL-TEST-5

A test file that differs between the merge base and the head cannot be read when its extension is of neither form (TOOL-TEST-2), when it is not UTF-8 text, or when the bounds of its cases cannot be told, for example through an unclosed bracket, string or comment. It gives one finding `unreadable` that names the path, and on neither side are its cases compared or counted as findings of TOOL-TEST-5.
A test file with the same content on both sides is not reported.

### TOOL-TEST-8 — One line in the merge request description settles one finding
- **kind:** req
- **depends:** TOOL-TEST-5, TOOL-TEST-6, TOOL-TEST-7

The line is `test-reason: <kind> <name> -- <reason>`, where the kind is `gone`, `assertions`, `mark`, `file` or `unreadable` and the name is the full name of the case or suite, or for `file`, `unreadable` and a whole-file `mark` the path. The words `test-reason` and the kind are read in any case, white space around the parts is free, a list marker may precede, and an en or em dash stands for `--`.
The name is exactly as the report prints it, case included, apart from the amount of white space. It takes no added quotes or escaping, whatever quotes, backticks or `--` it holds, and it is written whole on one line however long it is.
One line settles one finding, so two findings with one kind and name need two lines. An empty reason, or the unfilled `<reason>`, settles nothing.

### TOOL-TEST-9 — The reasons come from the description variable, and a line that settles nothing is reported
- **kind:** req
- **depends:** TOOL-TEST-8

In a pipeline the description is read from `CI_MERGE_REQUEST_DESCRIPTION`; the check makes no API request and uses no token. A `test-reason:` line that has no reason, or names no finding, or repeats a settled one is printed with what is wrong with it. Such a line alone does not fail the check.
When `CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED` is `"true"`, a failing run says that the description was cut and that the reason lines have to stand early in it. A failing run also says to start a new pipeline after editing the description.

### TOOL-TEST-10 — The report names each finding with file and line and ends with the lines to paste
- **kind:** req
- **depends:** TOOL-TEST-5, TOOL-TEST-8

Every finding is printed with its file, line, kind and full name: the line in the merge base for `gone`, `assertions` and `file`, the line at the head for `mark` and `unreadable`. `assertions` also gives the two counts and `file` the number of cases. A settled finding is printed with its reason.
The report ends with the exact line of TOOL-TEST-8 for every unsettled finding, with `<reason>` to be filled in, and one verdict line that starts with `weakened-tests: OK` or `weakened-tests: FAILED`.
The exit status is 0 when no finding is unsettled, also when there is none at all, 1 when one is, and 2 when the check could not be made. A merge request that only adds unmarked tests passes.

### TOOL-TEST-11 — The job compares the merge base with the source branch and installs nothing
- **kind:** req
- **depends:** TOOL-TEST-1, TOOL-IMG-6, TOOL-IMG-14

`tooling-weakened-tests` blocks the pipeline on a failure, is interruptible, runs on `AGENT_CORE_BASE_IMAGE` (TOOL-IMG-6), waits for that image's build job (TOOL-IMG-14) and installs nothing. It takes seconds, apart from fetching the repository.
The base is the commit of `CI_MERGE_REQUEST_DIFF_BASE_SHA` and the head is the tip of the source branch, so changes that only the target branch holds are never findings. The job clones the full history.
When the variable is unset or empty, or its commit is not in the clone, the check ends with exit status 2, names the variable and says that enough history has to be fetched.

### TOOL-TEST-12 — The check runs by hand before a push, with the description as a file
- **kind:** req
- **depends:** TOOL-TEST-1, TOOL-TEST-9, TOOL-TEST-10

`node .claude/tooling/weakened-tests.cjs --base <ref> [--description <file>]`, run in the repository, compares the merge base of `<ref>` and `HEAD` with `HEAD`; uncommitted changes are not part of it. The reasons are read from the given file as from a merge request description, and without it every finding is unsettled.
Output and exit status are those of the job (TOOL-TEST-10). Outside a merge request pipeline a run without `--base` ends with exit status 2.

### TOOL-TEST-13 — The check reads text and does not see every way a test gets weaker
- **kind:** info
- **depends:** TOOL-TEST-3, TOOL-TEST-4, TOOL-TEST-6

The check parses no language fully and runs no test. A parametrized case is one case: a removed row of its table is not a finding, since a table may be built where the text does not show it. It does not compare the strength of assertions, so an exact comparison replaced by a truthy one passes. A skip decided at run time by a call that is no mark passes, such as `this.skip()` or one on the context parameter of a case (`ctx.skip()`, `t.skip()`). Where the unmatched cases are too many to compare them all, those beyond the bound stay `gone`: a finding, never a hang. A chain of calls on one request is one assertion, so an `.expect()` removed from it is not seen. A new test skipped by a condition that always holds passes.
The config of the head is the one applied, so a merge request that narrows or removes `.claude/weakened-tests.json` narrows or ends the check; that change is in its diff for the Reviewer.

### TOOL-TEST-16 — The job runs in the stage of the drift job and asks the project for no stage and no job
- **kind:** req
- **depends:** TOOL-TEST-1, TOOL-IMG-14, VEN-WIRE-2, VEN-WIRE-4, VEN-WIRE-14

`tooling-weakened-tests` runs in the stage the sync gives `instructions-drift` in the same file (VEN-WIRE-4, VEN-WIRE-14), whatever the project calls its stages: the managed block defines a hidden job with that stage, and the fragment of the job extends it and names no stage, so its text is copied unchanged. So a project whose own `stages:` has no `verify` syncs the layers `core,tooling` and gets a valid CI file without a change of its own.
Its `needs` names only the job that builds the base image (TOOL-IMG-14), which the managed block defines in every project (VEN-WIRE-2).
The CI fragments of the other layers keep their own stage, and the sync refuses one that the project's `stages:` lacks as before.

### TOOL-TEST-17 — `.claude/weakened-tests.json` is project-owned: `bootstrap.sh` never writes, seeds or lists it, and the drift guard does not report it as an extra file
- **kind:** req
- **depends:** TOOL-TEST-1, VEN-PFILE-6, VEN-PFILE-7, VEN-SEED-6

The project writes the file, by hand or with the editing tools of a session. No layer declares it and no template exists for it. `bootstrap.sh` neither creates, rewrites nor removes it and `.claude/instructions.yml` does not list it.
Committed or untracked, with any layer selection (`core` and `tooling` alone included), the file at exactly this path is not file-list drift. A file of the same name deeper under `.claude/` gets no exemption from its name.
