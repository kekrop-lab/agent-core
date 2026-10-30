# Requirements Layer — README (human-facing)

**Not auto-read.** This file is for the person deciding whether to vendor `stack/requirements` into a consumer. A role reads `index.md` (the machine-facing routing table) and the file it points at.

## Who needs this layer

A project whose requirements come from a product owner: the owner states what the product must do and how well, and the code is built to meet it. A project whose facts are its own contract, where what the system does and how it does it coincide, needs only `stack/docs`.

* **Selecting it:** `--layers core,tooling,stack/requirements`. It requires `stack/docs`, which bootstrap adds on its own and announces on one line; a selection that keeps `stack/requirements` and drops `stack/docs` is refused.
* **What it holds:** the definitions of a functional requirement (FR) and a non-functional requirement (NFR), the rule that a requirement states the owner's requirement only, and two halves: the rules for the repository that writes the requirements package and the rules for a repository that implements them. One repository can be both.
* **Across repositories:** the package may live in another repository (`requirements.linked`) and name the repositories that implement it (`requirements.implementers`, `implemented-by`); a CI job `requirements-change-gate` (ci/requirements-change-gate.yml, created when the CI/CD variable `REQUIREMENTS_CHANGE_GATE` is `"true"`) requires a merge request that changes an approved requirement to reference an Issue in each affected implementing repository. It builds on the linked-repositories mechanism of `stack/docs`.
* **The Analyst:** the layer ships the role `analyst`, the only author of the requirements package. It elicits the owner's requirements, challenges the owner, keeps the statuses and writes only the package; a hook in its agent definition fences its writes. The kind `requirements` (follows `chore`, route Analyst then Reviewer) carries its work. The project fills the Analyst's identity row in `project_params.md` and the `analyst` key of the project config; the merge gate refuses a package commit by any other identity and an edited approved requirement left `approved`.
* **What it does not hold yet:** a process for the feature lifecycle of the two halves comes with later additions to the layer.

The layer document is `requirements.md`.
