<!-- VENDORED from agent-core@v2.11.3 — do not edit here; open a task in agent-core -->
<!-- machine-facing: auto-read by every role's SKILL.md#start rule. No prose here — see README.md for that. -->
# Docs Layer — Role Index

| role | file | when |
|---|---|---|
| tech-writer | docs-facts.md | on-demand: when editing any file under the docs tree the project config names, or when asked to translate the docs (docs-facts.md#translation) or the project release plan lists that step |
| reviewer | docs-facts.md | on-demand: when given a consistency pack from `docs-facts.cjs pack` (section 13) |
| architect | docs-facts.md | on-demand: sections 15-17 when filing or classifying a Task or a reported defect (route by kind, bug vs requirement change, section 15.2), when routing review findings (15.3), or when answering a question about system behaviour (17) |
| tech-writer | docs-facts.md | on-demand: sections 15-17 when dispatched on a Task as the first (doc) stage or a fact-defect rework round, or when placing a fact (structure, 16) |
| coder | docs-facts.md | on-demand: sections 15.4 and 17 before implementing a Task: never edit a fact file (a needed fact change is handed back), and answer behaviour questions through the search commands |
| reviewer | docs-facts.md | on-demand: sections 15.3 and 17 when reviewing an MR: verify the code against the Task's facts and end each finding's thread body with the fixed English line `Owner: fact` or `Owner: code` (15.3); on every MR of a `kind::chore` Task answer the chore verdict (15.3, docs-facts.md#chore-verdict): no behaviour change and no contradicted fact means add `review::no-behaviour-change` with `mr_label_verify` |
