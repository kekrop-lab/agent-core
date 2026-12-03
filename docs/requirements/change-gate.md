### REQ-XR-19 — A CI job of the layer gates merge requests that change an approved requirement
- **kind:** req
- **depends:** REQ-XR-9, VEN-SEAM-9, UI-WEB-142

The CI template of the layer has the job `requirements-change-gate`. Its `rules:` are the exclusion rule of UI-WEB-142 first and then one entry: it is created only in a merge-request pipeline and only when the variable `REQUIREMENTS_CHANGE_GATE` equals `"true"`; with the variable unset or any other value a consumer gets no such job.

### REQ-XR-20 — The docs facts check fails when `implementers` and the variable `REQUIREMENTS_CHANGE_GATE` disagree
- **kind:** req
- **depends:** REQ-XR-9, REQ-XR-19, DFL-22

Run in a CI job, `check` fails when `implementers` is set and the variable is not `"true"`, so the gate cannot silently disappear. It also fails when the variable is `"true"` and `implementers` is not set. The message names the variable. Outside CI the variable is not read.

### REQ-XR-21 — A merge request changes an approved requirement when its stamp differs at the head or it is gone
- **kind:** req
- **depends:** REQ-XR-19, REQ-CHK-5

The gate compares the requirements under the package path of the base commit's configuration, read at the merge request's base commit, with those under the package path of the head's configuration, read at its head. A moved package is therefore compared by ID. A requirement with status `approved` at the base is changed when its stamp (body fingerprint and asset hashes) differs at the head or when it is absent there.
A change of the `status` or of the `implemented-by` item alone, a new requirement and a requirement that was a draft at the base are no change.

### REQ-XR-22 — The affected repositories are the implementing repositories whose lock copy names a changed requirement
- **kind:** req
- **depends:** REQ-XR-21, REQ-XR-14, REQ-XR-29

For each changed requirement the gate lists every `implementers` entry with `project` whose committed lock copy names it, whether or not `implemented-by` lists that entry. The entry with `self` is never listed. The gate makes no network request for this.
The entries and the copies are taken at the base commit and at the head, each from its own configuration (`implementers`, `copyPath`), and an affected repository is one named by either: the union. A merge request cannot hide a repository by removing its entry, its copy or its pins.

### REQ-XR-23 — The gate reads the merge request description from a predefined CI variable and calls no API
- **kind:** req
- **depends:** REQ-XR-19

The description comes from `CI_MERGE_REQUEST_DESCRIPTION` of the merge-request pipeline. The gate makes no API request and uses no token.
When `CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED` is `"true"`, a failure message of the gate says that the description was cut and that the references have to stand early in it.

### REQ-XR-24 — The gate fails unless the description references an Issue in each affected project
- **kind:** req
- **depends:** REQ-XR-22, REQ-XR-23

A reference is the project path of an affected repository, then `#`, then one or more digits, as a whole token. For every affected project without such a reference the gate fails, and the message names the project and the changed requirements that make it affected.
When no requirement is changed, or each affected project has a reference, the gate passes.

### REQ-XR-25 — The gate does not check that the referenced Issue exists
- **kind:** info
- **depends:** REQ-XR-24, REQ-XR-23

Without an API request the gate sees the reference text only; whether the Issue exists, is open or concerns the change is left to the Reviewer.

### REQ-XR-29 — A base commit that cannot be read fails the gate closed
- **kind:** req
- **depends:** REQ-XR-21, REQ-XR-22

The base commit is the one named by the predefined variable `CI_MERGE_REQUEST_DIFF_BASE_SHA`. When the variable is unset or empty, or the commit is not present in the job's clone, the gate fails and the message names the variable and says that enough history has to be fetched.
A base that is readable but holds no `requirements` configuration has no approved requirements, so the gate has nothing to compare and passes.
