### REQ-LIFE-1 — The layer document has a feature-lifecycle section that names six steps in order
- **kind:** req
- **depends:** REQ-LAY-8, REQ-ANL-14, REQ-ANL-22, REQ-XR-11, REQ-LIFE-10, REQ-LIFE-17

The layer document has a third named section, for the Architect, besides the writing and the using sections (REQ-LAY-8). It names the six steps of a feature in this order:
1. Idea: an Issue.
2. Draft requirements: a `requirements` Task.
3. Design, for a feature visible on screen.
4. Approval: the owner's word, recorded on the Issue.
5. Implementation: Tasks in the repositories that `implemented-by` names.
6. Done: the feature Issue closes under the `item_close` check of its listed requirements (REQ-LIFE-10), with `check` green apart from the debt line.

The Task of step 2 closes only into its successor, and the Task of step 4 is created already parked for the owner's answer (REQ-LIFE-17).

### REQ-LIFE-2 — The layer's index routes the Architect to the lifecycle section
- **kind:** req
- **depends:** VEN-ROLE-17, REQ-ANL-21, REQ-LIFE-1

`stack/requirements/index.md` carries an on-demand row for the role `architect`, triggered by taking up a feature or a requirement Issue, that names the lifecycle section of REQ-LIFE-1.
No core file is edited for the row, so a project without the layer reads none of it.

### REQ-LIFE-3 — The idea is an Issue with the owner's wording and the clarified answers, and a `requirements` Task writes the drafts
- **kind:** req
- **depends:** REQ-LIFE-1, REQ-ANL-14, REQ-ANL-8, REQ-ANL-22, REQ-LIFE-17

The Issue holds the owner's own wording and the answers the Architect clarified with the owner. The `requirements` Task is a child of that Issue, so that the approval record of REQ-ANL-22 can be read on its parent.
The Analyst writes the requirements of the feature as `draft`.
The drafting Task closes only into its successor Task under the same Issue, filed before the close (REQ-LIFE-17).

### REQ-LIFE-4 — The design step applies only where the feature is visible on screen and ends in accept, rework or reject
- **kind:** req
- **depends:** REQ-LIFE-1, REQ-LIFE-5, REQ-LIFE-6, UI-DSG-10, UI-DSG-13

The step exists only for a feature visible on screen, in a project that selects `stack/ui`; any other feature goes from the drafts to approval. A design Task draws against the draft requirements (REQ-LIFE-6).
The outcome of the design Task is one of: accept, which goes on to approval; rework, which returns to the drafts; reject (REQ-LIFE-5).

### REQ-LIFE-5 — A rejected feature has its drafts removed by a `requirements` Task and its Issue closed
- **kind:** req
- **depends:** REQ-LIFE-4, REQ-ANL-14, REQ-ANL-16, MCP-WI-38, MCP-WI-39

Reject removes the draft requirements the feature added, in a `requirements` Task, because only the Analyst edits the package (REQ-ANL-16); then the Issue is closed.
The Issue closes only with the owner's rejection recorded on it, a comment that quotes the owner's words, and the close names that comment (MCP-WI-38, MCP-WI-39).
Rework changes the drafts in a `requirements` Task and the design is drawn again; the drafts stay `draft` until approval.

### REQ-LIFE-6 — Where the layer is selected, a design Task draws against the draft requirements
- **kind:** req
- **depends:** REQ-LIFE-3, REQ-LIFE-4, UI-DSG-11, UI-DSG-13, UI-DSG-34

In a project that selects `stack/requirements`, the facts a design Task draws against are the draft requirements the Task names, written by the earlier `requirements` Task (REQ-LIFE-3). The text of `stack/ui` states this as a condition on the selection of `stack/requirements`.
In a project that does not select it, the rule of UI-DSG-13 stands unchanged: a design Task draws against facts written before it.

### REQ-LIFE-7 — Approval is the owner's recorded word, and a `requirements` Task sets `approved`
- **kind:** req
- **depends:** REQ-LIFE-1, REQ-ANL-8, REQ-ANL-9, REQ-ANL-22, REQ-LIFE-17

The Architect records the owner's approving words on the Issue in the form of REQ-ANL-9, and the `requirements` Task under that Issue that sets `approved` is the parked approval Task of REQ-LIFE-17, which the Architect resumes after the record. No agent decides approval, and no requirement is `approved` without the record (REQ-ANL-22).

### REQ-LIFE-17 — The drafting Task closes only into its successor, and the approval Task is created parked with the owner's question
- **kind:** req
- **depends:** REQ-LIFE-1, REQ-LIFE-3, REQ-LIFE-4, REQ-LIFE-7, REQ-ANL-9, REP-CLOSE-12, MCP-WI-37

The `requirements` Task that drafts (step 2 of REQ-LIFE-1) closes only into its successor, filed before the close as a child of the same Issue. Where the design step applies (REQ-LIFE-4) the successor is the design Task; otherwise it is the approval Task of step 4. The close passes the successor as `next` (REP-CLOSE-12).
The approval Task is a `requirements` Task created already parked at `status::awaiting-answer` with `park` (MCP-WI-37). Its question asks the owner to approve and names the draft requirement IDs. The Task that closes the design step closes with `next` set to that approval Task.
On the owner's answer the Architect records the approval on the Issue in the form of REQ-ANL-9, quoting the owner's words, and then resumes the approval Task. The record rules do not change.

### REQ-LIFE-8 — Implementation Tasks are cut in every repository that `implemented-by` names, in another repository as a sibling Issue
- **kind:** req
- **depends:** REQ-LIFE-1, REQ-XR-9, REQ-XR-11, MCP-STAT-7, MCP-STAT-18, MCP-WI-20

The Architect cuts implementation Tasks in this repository when it is named, and for each other named repository files a sibling Issue in that repository's tracker with `sibling_issue_create` (MCP-STAT-7).
The feature Issue lists the requirement IDs it delivers in the Issue requirement field (MCP-WI-20), and the sibling Issue carries the same field (MCP-STAT-18), so that the implementing repository's `item_close` applies the same check to its own share.
The implementing repository cuts its own Tasks from that Issue.

### REQ-LIFE-9 — The sibling Issue is named in the package merge request when the change gate asks
- **kind:** req
- **depends:** REQ-LIFE-8, REQ-XR-24, REQ-XR-25

When the change gate asks for a reference (REQ-XR-24), the merge request description names the sibling Issue as `<project path>#<iid>`. The gate checks the text only (REQ-XR-25), so the Architect files the Issue before the merge request is merged.

### REQ-LIFE-10 — The feature is done when the feature Issue closes under the `item_close` check, with `check` green apart from the debt lines
- **kind:** req
- **depends:** REQ-LIFE-1, REQ-CHK-14, REQ-CHK-20, REQ-CHK-21, REQ-XR-15, REQ-XR-16, MCP-WI-26, MCP-WI-28

An approved requirement of the feature is implemented when it is named by every repository in its `implemented-by` and by no other (REQ-XR-15, REQ-XR-16). `check` reports an approved requirement not yet implemented only as the debt line of REQ-CHK-20 (REQ-CHK-14), so approval does not turn the pipeline red.
The obligation is enforced where the feature is delivered: each repository closes its own Issue, and `item_close` refuses while a requirement the Issue lists is not named by the repository's `implements` lines on the default branch (MCP-WI-26), and, in a same-repository package, while such a requirement has a stale pin there (MCP-WI-28). The feature is done when the Issues of all its repositories have closed and `check` of the package is green apart from the debt lines: the line of REQ-CHK-20 and, in a same-repository package, the pins listed by REQ-CHK-21, which the implementation Task has reviewed and accepted.

### REQ-LIFE-16 — A draft requirement of the feature needs no implementation and does not hold it open
- **kind:** req
- **depends:** REQ-LIFE-10

A draft requirement of the feature needs no implementation and does not hold the feature open.

### REQ-LIFE-11 — A value chosen while implementing goes into the implementation fact, never into a requirement
- **kind:** req
- **depends:** REQ-LIFE-1, REQ-LAY-7

A correction during implementation that is a value nobody asked the owner for is written in the implementation fact, by the Tech-Writer. No `requirements` Task is filed for it and the requirement is not edited.

### REQ-LIFE-12 — A change of the owner's requirement is a `requirements` Task: back to draft, then approval again
- **kind:** req
- **depends:** REQ-LIFE-1, REQ-LIFE-7, REQ-ANL-9, REQ-ANL-14, REQ-ANL-18

When the owner changes a requirement, the Architect files a `requirements` Task in the package. An edit returns an approved requirement to `draft` (REQ-ANL-18), the approval of the new text is a new record (REQ-ANL-9), and the lifecycle goes on from approval (REQ-LIFE-7).

### REQ-LIFE-13 — A stale pin in an implementing repository is a Task there that reviews and re-accepts
- **kind:** req
- **depends:** REQ-LIFE-12, REQ-CHK-12, REQ-XR-5, REQ-CHK-21

When a pinned stamp differs (REQ-CHK-12, REQ-XR-5), the implementing repository gets a Task that reviews the implementation fact file against the changed requirement and then accepts it. In a repository that holds the package itself, the differing stamp is a debt line of `check` (REQ-CHK-21) and the implementation Task under the Issue that lists the requirement does this review and the `accept`. If the implementation no longer matches the requirement, the same Task first changes the implementation fact.

### REQ-LIFE-15 — In a same-repository package, the Issue that holds a requirement change lists the changed IDs, so its close enforces the stale pins
- **kind:** req
- **depends:** REQ-LIFE-12, REQ-LIFE-13, REQ-CHK-21, MCP-WI-28

The Issue that holds the owner's change of a requirement (REQ-LIFE-12) lists the changed requirement IDs in its requirement field, so that its `item_close` refuses while a pin made stale by the change remains (MCP-WI-28). This holds even when the feature Issue that first delivered the requirement is already closed: without the listing nothing would enforce the debt line of REQ-CHK-21. An implementation Task under that Issue, in the same repository, reviews each implementation fact file with a stale pin and runs `accept` of a fact of it (REQ-LIFE-13).

### REQ-LIFE-14 — The using section states the Tech-Writer's duties in an implementing repository
- **kind:** req
- **depends:** REQ-LAY-8, REQ-CHK-8, REQ-BASE-8, REQ-ANL-16, MCP-WI-22, MCP-WI-26, MCP-WI-28

The section for a repository that implements requirements states: the Tech-Writer writes an `implements:` line in every new fact file with a `req` fact (REQ-CHK-8); when a Task touches a file listed in the baseline, it links the file and removes the entry (REQ-BASE-8); it never edits a file of the package (REQ-ANL-16), and a requirement that needs a change is a request to the Architect.
It also states that the Issue the Tasks come from lists the requirements it delivers in its requirement field, and that `item_close` on that Issue refuses until an `implements` line merged to the default branch names each of them and, when the package is in this repository, no `implements` pin of them is stale there (MCP-WI-22, MCP-WI-26, MCP-WI-28).
