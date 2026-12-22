# Requirements Layer

Rules for a project whose requirements come from a product owner. The layer sits on top of `stack/docs`: requirements are facts in the docs tree and follow its format.

<!-- id: applicability -->
## 1. Applicability

* The criterion is the origin of the requirements: they are stated by a product owner, not by the code.
* A project whose facts are its own contract, where what the system does and how it does it coincide, uses plain `stack/docs` and does not select this layer.

<!-- id: definitions -->
## 2. Definitions

* **FR (functional requirement):** what the system does, as a behaviour a user of the product can observe. It does not describe how the behaviour is built.
* **NFR (non-functional requirement):** how well the system does it and under which constraints, such as security, speed, availability or accessibility. An NFR names a concrete standard or a measurable target, for example a named standard at a named level, and never a general wish.

<!-- id: owner-only -->
## 3. A requirement states the owner's requirement only

* A value chosen while implementing, such as a timeout or a limit the owner did not ask for, is written in the implementation fact and not in the requirement.

<!-- id: halves -->
## 4. The two halves

The layer has two halves. One repository can be both and then follows both sections.

<!-- id: writing -->
### 4.1 Writing requirements

For the repository that keeps the requirements package, the place where the owner's FRs and NFRs are written down. This section covers how a requirement is written: its wording against the definitions above and its place in the package.

* **Author:** only the Analyst writes the package (`requirements.md#who-edits`).
* **Place:** the package is one directory, named by the key `requirements.path` in `.claude/docs-facts.json` (a `docsPaths` directory or inside one). Every fact under it is a requirement, whatever its `kind`; every other fact is an implementation fact. The check is active exactly when the key is set; without it `docs-facts.cjs` behaves as without this layer. A repo-file asset of a requirement lies inside the package: the package is written by the Analyst alone and a file outside it only by the Tech-Writer, so an asset outside could not be changed without both roles; `check` reports one outside the package.
* **Status:** every requirement carries `- **status:** draft` or `- **status:** approved`, after its other metadata items. The status is outside the fingerprint, so changing it makes nothing stale.
* **Draft and approved:** a draft needs no implementation. `approved` records only the owner's decision; "implemented" is never a status, it is derived from the `implements:` lines. An approved requirement has to be named by the `implements:` line of at least one implementation fact file, but `check` does not fail for one that is not yet: it prints the debt line `approved, not implemented: N`, with `N` the count (also at zero). The obligation is enforced when the feature Issue closes (`requirements.md#lifecycle`).
* **Tests:** a test never references a requirement; a test file that contains a requirement ID fails `check`. Requirements are not counted by the `req` test coverage.
* **Implementing repositories:** when other repositories implement the package, list them in `requirements.implementers`: one entry each with a `name` (`[a-z0-9]+(-[a-z0-9]+)*`) and either `project`, a linked repository (`linkedRepositories`), or `self: true` for the package repository itself. These names are the only names `implemented-by` may use. The package holds a lock copy of every linked implementer and sees it as of that committed copy; refresh the copy with the artifact of the fetch job, committed unchanged. The list is not allowed together with `requirements.linked`.
* **implemented-by:** with `requirements.implementers` set, an approved requirement names at least one implementing repository in `- **implemented-by:** <names>`, a comma-separated list placed after the `status` item; a draft may name none. Like the status it is outside the fingerprint, the stamp and the lock, so changing it makes nothing stale. Without `requirements.implementers` the item is a structure error and the approved-requirement rule above applies as written.
* **Coverage across repositories:** an approved requirement has to be named by the `implements` lines of every repository in its `implemented-by`; until it is, it counts once in the debt line `approved, not implemented: N` and `check` does not fail for it. `check` fails when a repository not in its `implemented-by` names it, and the message names the requirement and the repository. A draft is never red. What a repository names comes from the `requirementPins` of its committed lock copy, and for `self` from the own `implements` lines. The lock records the IDs of the requirements in the key `requirementIds`, written by `init` and every `accept`, so a repository that reads the copy knows which facts are requirements.
* **Change notification gate:** a merge request that edits or removes an approved requirement has to reference an Issue (`<project path>#<iid>`) in the merge request description for every affected implementing repository, meaning every `project` entry whose lock copy names the changed requirement, or the CI job `requirements-change-gate` fails. A status change, an `implemented-by` change, a new requirement and a draft are no change. The job is created only in a merge-request pipeline when the CI/CD variable `REQUIREMENTS_CHANGE_GATE` is `"true"`; `check` fails in a CI job when that variable and `requirements.implementers` disagree. The job reads the description from the predefined variable `CI_MERGE_REQUEST_DESCRIPTION` (GitLab cuts it at 2700 characters, so put the references early) and checks the reference text only, not that the Issue exists. The gate reads the package path, `implementers` and the lock copies at the merge request's base commit as well as at its head and takes the union, so a merge request cannot hide an affected repository by editing them; without a readable base commit (`CI_MERGE_REQUEST_DIFF_BASE_SHA`, full history) it fails.

<!-- id: using -->
### 4.2 Using requirements

For a repository that implements requirements from such a package. This section covers how an implementation is tied to the requirement it meets, and where a value chosen during implementation is recorded.

* **Package in another repository:** name it with `requirements.linked`, the `project` of a linked repository (`linkedRepositories`), instead of `requirements.path`; the repository then holds implementation facts only. The `implements` names are looked up among the requirements of that repository's lock copy (the IDs in its `requirementIds`) and pinned from it. The copy is updated only by committing the unchanged artifact of the fetch job, with the job-artifact tool, and never by hand. When a pin differs after an update, review the file against the requirement, then `accept` a fact of the file. A requirement that is gone from the copy, or a name that is no requirement of it, fails `check`. `check` here neither fails nor prints the debt line for a requirement that no file names, since the copy carries no status; the package repository counts it in its debt line, and this repository checks its own share when its Issue closes (below). The package repository keeps a lock copy of this repository too, refreshed the same way there, and each of the two repositories names the other in its job token allowlist.
* **Naming:** an implementation fact file that holds a `req` fact carries one `implements: <ID>, <ID>` line as its first non-blank line, before the first fact heading. A file whose facts are all `info` needs none. A name must be an existing requirement; an implementation fact, an unknown ID or a removed requirement fails `check`.
* **Pins:** the lock pins, per file, the stamp (body fingerprint plus asset hashes) of each requirement the file names (the key `requirementPins`), written by `init` and `accept`. When a requirement changes and the package is in another repository (`requirements.linked`), `check` fails naming the file and the requirement. When the package is in this repository (`requirements.path` with `implementers` absent or holding a `self: true` entry), the pin is a debt instead: `check` prints `stale pins, debt: N`, also when `N` is zero, followed by one line `  <file> -> <ID>` per pair, and does not fail for it. Either way, review the file against the requirement, then run `accept` on a fact of the file to re-record the pins. Accepting a requirement writes no pin. A changed implementation fact, a name that is no requirement or a removed one, and an absent or orphaned pin stay failures.
* **Tests:** the tests reference the implementation facts and never a requirement.
* **Closing the Issue:** the Issue that delivers a requirement lists it in its requirement field, and `item_close` on that Issue refuses until an `implements` line merged to the default branch names the requirement and, when the package is in this repository, no `implements` pin of it is stale there. Set the field with `work_item_update`; `[]` means the Issue delivers none.
* **The Tech-Writer's duties here:** write an `implements:` line in every new fact file that holds a `req` fact; when a Task touches a file listed in the baseline, link the file and remove its entry; never edit a file of the package. A requirement that needs a change is a request to the Architect (`requirements.md#lifecycle`).
* **Adopting in an existing project:** set `requirements.baseline` in `.claude/docs-facts.json` to a file path, then record the baseline once with `docs-facts.cjs baseline`. It lists the implementation fact files that already hold a `req` fact and have no `implements:` line. A listed file is not red, and `check` prints how many files the baseline still holds: that number is a debt. The command refuses when the file exists, and the file is never written by hand.
* **The baseline only shrinks:** requirements are written for new features, and nothing requires requirements for the whole existing corpus. When a Task touches a listed file, the file gets an `implements:` line and its entry is removed by editing the baseline; a Task may also link old areas on purpose. An entry for a file that left the corpus or is linked now fails `check`, an entry the base baseline lacks fails `check` against the base of the comparison, and a new file without `implements` is never added to the list.
* **The vendored job resolves the base of the comparison itself:** with a baseline set, `check` compares it with the baseline at the base commit. In a merge-request pipeline that commit is the one in `CI_MERGE_REQUEST_DIFF_BASE_SHA`, and the `baseRef` setting is not used there, so a merge request cannot move its own base. The vendored `docs-facts-check` job, in a merge-request pipeline and only when `requirements.baseline` is set, makes the history deep enough for that commit, so the repository configures nothing for CI: it fetches no branch and sets no `baseRef` for the job. Without the key, and in any other pipeline, the job fetches nothing. In any other pipeline the comparison does not run and `check` prints one line saying so; that line is not a failure. Outside a CI job the base is the merge base of `baseRef` and `HEAD`, and when it cannot be resolved the comparison is skipped with one printed line.

<!-- id: who-edits -->
## 5. Who edits what

* **The Analyst is the only author of the requirements package.** Only the Analyst edits a file under `requirements.path`; the merge gate refuses a commit touching the package that another identity authored, and a commit mixing a package file with another fact file.
* **The Tech-Writer writes the implementation facts and never a file of the package.** The Architect writes no fact.
* **The lock** is written by `docs-facts.cjs accept` only, by whichever role changed the facts it covers.

<!-- id: routing -->
## 6. Routing a `kind::requirements` Task

For the Architect. A request that adds, reworks or removes requirements of the package is a `kind::requirements` Task. It follows `chore` for the doc-first legs of the merge gate, without the `review::no-behaviour-change` verdict, and its route is Analyst, then Reviewer: there is no Tech-Writer stage and no Coder stage, because the Analyst writes the facts of the package itself and an implementation fact never changes in this Task.

* File the Task under the Issue that holds the owner's request. The owner's approval is read on that parent Issue (`requirements.md#approval-record`); a Task with no parent Issue can approve nothing.
* Relay the Analyst's questions to the owner and put the owner's answers into the Task before the next round. The Analyst writes a requirement only after the owner has answered.
* The merge gate refuses an approved requirement that an MR edits and leaves `approved`; the edit returns it to `draft` and the owner approves the new wording again.

<!-- id: approval-record -->
## 7. The owner's approval record

For the Architect and the Analyst. A requirement becomes `approved` only on the owner's recorded word.

* **Form:** a comment on the parent Issue of the Task that names each approved requirement by its ID and quotes the owner's approving words. Only the owner's own word counts: a statement by an agent that the owner approved is not a record.
* **Reach:** the record covers the IDs it names and the wording they have when the owner approves. A later edit of a requirement needs a new record.
* **What `approved` means:** only the owner's decision, set right after the record. It does not say the requirement is implemented; implementation is derived from the `implements` lines and never set.
* **No record, no approval:** without a record naming the requirement, the Analyst leaves it `draft` and asks the owner through its Task.

<!-- id: review-requirements -->
## 8. Reviewing a `kind::requirements` merge request

For the Reviewer. Read the diff against these checks; each failed one is an ordinary inline finding.

* Every path the diff touches lies in the requirements package or is the lock.
* For every requirement whose status is `approved` at the head and was not `approved` at the base, the parent Issue of the Task carries a comment that names its ID and quotes the owner. A record that cannot be found counts as absent; a requirement approved without one is a failed item.
* The wording passes the four challenges of the Analyst: no contradiction between requirements, no gap (an error state, an empty state, a permission or a limit left open), no wording that no test could decide, and every non-functional requirement names a concrete standard or a measurable target.
* A requirement states the owner's requirement only: no implementation value, no code, no test.

<!-- id: lifecycle -->
## 9. Feature lifecycle

For the Architect. A feature goes through six steps, in this order.

1. **Idea:** an Issue that holds the owner's own wording and the answers the Architect clarified with the owner.
2. **Draft requirements:** a `kind::requirements` Task, a child of the Issue (`requirements.md#routing`), in which the Analyst writes the requirements of the feature as `draft`. This Task closes only into its successor, a Task filed before the close as a child of the same Issue: the design Task where step 3 applies, otherwise the approval Task of step 4. The close passes the successor as `next`.
3. **Design:** only for a feature visible on screen, in a project that selects `stack/ui`; any other feature goes from the drafts to approval. A design Task draws against the draft requirements it names (`stack/ui/design.md#routing`). Its outcome is one of: **accept**, which goes on to approval (the Task that closes the design step closes with `next` set to the approval Task of step 4); **rework**, which returns to step 2 (the drafts change in a `kind::requirements` Task, stay `draft`, and the design is drawn again); **reject**, where a `kind::requirements` Task removes the drafts the feature added, because only the Analyst edits the package, and then the Issue is closed. The Issue closes only with the owner's rejection recorded on it, a comment quoting the owner's words, and the close names that comment (`requirementsRejectedNoteId`); `item_close` refuses an Issue with a `kind::requirements` child and an empty requirement field otherwise.
4. **Approval:** a `kind::requirements` Task under the Issue that sets `approved`, created already parked at `status::awaiting-answer` (`park`) before the Task of the previous step closes. Its question asks the owner to approve and names the draft requirement IDs. On the owner's answer, record the owner's approving words on the Issue (`requirements.md#approval-record`), then resume the Task. No agent decides approval.
5. **Implementation:** Tasks in every repository that `implemented-by` names. In this repository cut them as usual. List the requirement IDs the feature delivers in the Issue requirement field (`work_item_update`, `requirements`). For another repository file a sibling Issue in its tracker with `sibling_issue_create`, passing the same `requirements` list; that repository cuts its own Tasks from it. When the change gate asks for a reference, name the Issue as `<project path>#<iid>` in the package merge request description; the gate checks the text only, so file the Issue before the merge request is merged.
6. **Done:** the feature Issue of each repository closes under the `item_close` check, which refuses while a requirement the Issue lists is not named by an `implements` line on the default branch and, in a package kept in the same repository, while such a requirement has a stale pin there, and the package's `check` is green apart from the debt lines: the count of approved requirements not implemented and, in a package kept in the same repository, the stale pins not yet reviewed and accepted by the implementation Task. A draft needs no implementation and does not hold the feature open.

**Corrections during implementation:**

* A value nobody asked the owner for goes into the implementation fact, written by the Tech-Writer. File no `kind::requirements` Task for it and do not edit the requirement.
* A change of the owner's requirement is a `kind::requirements` Task in the package. The edit returns the requirement to `draft`, the new text needs a new approval record, and the lifecycle goes on from step 4.
* A pin that went stale in an implementing repository is a Task in that repository: it reviews the implementation fact file against the changed requirement (changing the fact first if they no longer match) and then runs `accept`. In a repository that keeps the package itself, the stale pin is a debt line of `check` until the implementation Task of the feature does this review and the `accept`.
* In a package kept in the same repository, the Issue that holds the owner's change of a requirement lists the changed requirement IDs in its requirement field, so that its `item_close` refuses while a pin the change made stale remains, even when the feature Issue that first delivered the requirement is already closed. An implementation Task under that Issue reviews each implementation fact file with a stale pin and runs `accept` of a fact of it.
