### UI-WEB-275 — `compare` judges the DOM of every state story it renders by the geometry rules, with no baseline
- **kind:** req
- **depends:** UI-WEB-29, UI-WEB-33, UI-WEB-34, UI-WEB-127, UI-WEB-267, UI-WEB-276, UI-BRD-29, UI-WEB-642

`compare` evaluates the geometry rules (UI-WEB-276) on the DOM of every state story page it renders, in `ui-web-screenshots` and in `ui-web-screenshots-release` alike (UI-WEB-33, UI-WEB-34): a story with `ds` and `state`, a combination story included (UI-WEB-267), and a story with `screen`, no `ds` and a string `state` (UI-BRD-29). A story that UI-WEB-127 does not judge, and a `NO-ROOT` story, is not judged.
Every story render, made or kept (UI-WEB-642), is judged, so a story rendered at several widths is judged at each. A rule reads the page of that render: it adds no render pass of its own over a story the run renders anyway, and no job.
A rule needs no baseline. A state whose baseline is absent compares no story (UI-WEB-29), but its story is rendered once so that the rules can judge it, so a state with a crooked first rendering is a finding before any baseline holds it.
The rules belong to the web layer: the react-native screenshot job does not run them.

### UI-WEB-276 — The list of geometry rules is internal to the layer: one rule module and one fact per rule, and a consumer adds none
- **kind:** req
- **depends:** UI-WEB-275, UI-WEB-277, UI-WEB-279

The geometry rules are a closed list kept by the layer. Each rule is one module and has one fact of its own that says what it judges; the first is UI-WEB-279.
Adding a rule adds that module and that fact and changes nothing else of `compare`: the evaluation of UI-WEB-275 and the finding line of UI-WEB-277 are the same for every rule. No config key, flag or variable of a consumer adds a rule or changes the list, so every run judges by the same rules.

### UI-WEB-277 — A violation of a geometry rule is the failing finding `GEOMETRY <rule> <file> <entity> <state> <detail>`
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-62, UI-WEB-125, UI-WEB-268, UI-WEB-275

A violation is one line `GEOMETRY <rule> <file> <entity> <state> <detail>`: `<rule>` is the name that the fact of the rule gives, `<file>` is the story file as in `NO-ROOT`, `<entity>` is the element ID for a story with `ds` and the entity `path` for a story with `screen` and no `ds` (UI-WEB-125), and `<state>` is the `state` of the story, or the token of a combination (UI-WEB-268). The fact of the rule gives `<detail>`, its offending positions.
The line is a finding of UI-WEB-30: it is sorted by line text with the others and fails the run (exit 1) like `MISMATCH`, with and without `--release`, and is never a debt line (UI-WEB-62). A line that would be printed twice is printed once.

### UI-WEB-278 — An element marks its end slot with the attribute `data-ds-end` on one element inside its tagged element
- **kind:** req
- **depends:** UI-MCK-5, UI-WEB-279

The end slot of an instance of a palette element is the first element, in document order, carrying the attribute `data-ds-end` inside the instance's own element tagged with `data-ds` (UI-MCK-5), not counting one inside another element tagged with `data-ds`. The value of the attribute, empty included, is ignored.
The Designer puts the attribute in the sample on the element that holds the trailing content of the row, and a component renders it from the sample. An instance with no such element marks no end slot, and neither does one whose marked element has no box on the page (`display: none`). The rule of UI-WEB-279 reads the marked element's bounding box in CSS px.

### UI-WEB-279 — Rule `row-end-slot`: the end slots of sibling instances of one palette element stand in one column
- **kind:** req
- **depends:** UI-MCK-5, UI-WEB-276, UI-WEB-278, UI-WEB-280

Siblings are the instances of one palette element, equal in the ID of `data-ds` whatever the version after `@` (UI-MCK-5), that have one parent element in the page and mark an end slot (UI-WEB-278). A group of fewer than two siblings is not judged, and an instance that marks no end slot is in no group, so an element that marks none is never judged.
A group is aligned when the left edges of all its end slots differ by at most 1 CSS px, or the right edges do. The tolerance is a constant of the layer and no config key; it absorbs sub-pixel rounding of the layout. A group aligned on neither is a violation, one per group, and an element's marked slots in several parents are judged per parent.
Positions are x coordinates in CSS px from the left edge of the page. The rule is a geometry rule of UI-WEB-276, and the line of its violation is that of UI-WEB-280.

### UI-WEB-280 — A `row-end-slot` finding names the element ID, the group number and the left and right edges of its end slots
- **kind:** req
- **depends:** UI-WEB-277, UI-WEB-279

For the rule of UI-WEB-279 `<rule>` of UI-WEB-277 is `row-end-slot` and `<detail>` is `<ID> group=<K> left=<L> right=<R>`: `<ID>` is the element ID of the group without a version, `<K>` is the number, from 1, of the group among the violating groups of that page in the document order of their first instance, and `<L>` and `<R>` are the comma-separated left and right x coordinates of the end slots of the group, one per instance in document order.
A coordinate is rounded to one decimal place and written without a trailing `.0`, so the line reads `GEOMETRY row-end-slot <file> <entity> <state> <ID> group=1 left=120,168.5,120 right=200,248.5,200`.
