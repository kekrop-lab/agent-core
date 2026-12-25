### UI-WEB-218 — The `data-ds-state` of an instance lists one or more declared states of its element, each at most once, and any set of declared states may be combined
- **kind:** req
- **depends:** UI-PAL-6, UI-WEB-152, UI-WEB-153, UI-WEB-181, UI-WEB-221, UI-WEB-224

`data-ds-state` holds one name or several, separated by whitespace, with the whitespace around the value ignored (UI-WEB-152). Each name is a state that the element declares (UI-PAL-6) and occurs once; the instance is of the combination of those states, as UI-WEB-221 composes it.
Any set of declared states may be named, in any number: there is no list of allowed combinations, and the base state may be one of them (UI-WEB-224). A name that is not declared is `EMBED-UNKNOWN-STATE` (UI-WEB-181); a repeated name is `EMBED-DUPLICATE-STATE <file>:<line> <ID> <state>`, `<state>` being the first repeated name. The instance is left untouched (UI-WEB-153).

### UI-WEB-219 — The names are written in the order in which the palette declares the states: `refresh` writes them so and `check` reports any other order as drift
- **kind:** req
- **depends:** UI-PAL-11, UI-WEB-155, UI-WEB-161, UI-WEB-178, UI-WEB-218, UI-WEB-221

The order of the names is the order of the resolved states of the element (UI-PAL-11). `refresh` writes `data-ds-state` with the names in that order, one space between two names (UI-WEB-178), so an instance written in another order is rewritten, and `check` reports it as drift before the rewrite (UI-WEB-161), as it does for any other byte of an instance that `refresh` would change.
The expansion does not depend on the order written (UI-WEB-221), and a second `refresh` changes nothing (UI-WEB-155).

### UI-WEB-220 — The own changes of a named state are those of its sample against the sample of the base state: root classes added and removed, attributes, text and nodes
- **kind:** req
- **depends:** UI-PAL-14, UI-WEB-177, UI-WEB-221, UI-WEB-228

The base state of the element is the one of UI-PAL-14. The own changes of a named state are the differences between the first element tagged with the element ID in its sample (UI-WEB-177) and the same element of the sample of the base state: each class of the root that the state adds and each that it removes, every class being a change by itself; each attribute value that it sets, adds or removes on any node; each text that it changes; each node that it adds or removes (UI-WEB-228).
The base state, if named, has no changes and contributes nothing to the composition (UI-WEB-221).

### UI-WEB-221 — The expansion of an instance of several states is the sample of the base state with the own changes of every named state applied together
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-178, UI-WEB-219, UI-WEB-220, UI-WEB-222, UI-WEB-228

The expansion (UI-WEB-177) of an instance of several states is built from the sample of the base state with the own changes (UI-WEB-220) of every named state applied together, like a merge of several branches from one common ancestor: changes of different places all stand, and a change that two states make alike is made once. The states are taken in the order of UI-WEB-219, whatever the written order.
In the class list of the root the classes of the base sample that no state removes keep their order, and the added classes follow, state by state, each state's in the order of its own sample. A new attribute is written after the attributes of the base sample, in the same order of states. Example: base `btn btn-primary`, `ghost` removes `btn-primary` and adds `btn-ghost`, `compact` adds `btn-compact`: `compact ghost` is `btn btn-compact btn-ghost`. A change at one place that two states make differently is a conflict (UI-WEB-222).

### UI-WEB-222 — Two named states that change one place differently are a conflict: `EMBED-STATE-CONFLICT` names the place and both states, and the instance is left untouched
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-220, UI-WEB-221, UI-WEB-223, UI-WEB-228, UI-WEB-243

There is a conflict when two states set different values of one attribute, or one sets it and the other removes it; when two states set different texts of one text run; and when two states make changes to one node that cannot both stand: one removes a node that the other changes, or they add different nodes at one position. The same change made by two states is no conflict.
`EMBED-STATE-CONFLICT <file>:<line> <ID> <state> <place> <S1> <S2>` names the place (UI-WEB-243) and the two states, in the order of the palette. The instance stays byte for byte as written with everything inside it, as UI-WEB-153 says: the tool never picks a side. A conflict at a place that the instance overrides is cleared (UI-WEB-223).

### UI-WEB-223 — A conflict at a place that the instance itself overrides or fills is no conflict: the override stands, with no finding and no warning
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-177, UI-WEB-222, UI-WEB-228, UI-WEB-242, UI-WEB-260, UI-DSG-72

The places that an instance overrides are the text or the attribute value that an entry of its `data-ds-text` names (UI-WEB-174), and the content of a slot that it fills (UI-WEB-175), the whole content inside the slot. An attribute that the declaration of the composed result names is such a place too, as UI-WEB-260 says. A conflict (UI-WEB-222) whose place is one of them, or lies inside a filled slot, is cleared: the override or the fill is written as UI-WEB-177 says, and the tool prints no finding and no warning for the cleared conflict.
The mark that an entry or a slot names is the one that the composed result carries on that element; a mark that only the base state or one named state carries, and the composed result does not, clears nothing, so a conflict at its place stays a finding (UI-WEB-242 for a node that a state adds). Every other conflict stays a finding. The tool never judges whether a combination makes sense: that is the Designer's review (UI-DSG-72).

### UI-WEB-467 — An optional `<name>@<attr>` entry is element-wide, and its attribute is no place of a state's change, so the composition sees no conflict at it
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-220, UI-WEB-221, UI-WEB-222, UI-WEB-241, UI-WEB-464, UI-WEB-465, UI-WEB-466

An optional entry (UI-WEB-464) is element-wide: once any state sample of the element marks it at a node, it applies at that node, found by path, in every state and every composition whose sample holds the node and does not hold `<attr>`, and a state sample that lacks the mark does not remove it, as UI-WEB-221 does an ordinary entry. A name occurs once (UI-WEB-174); two names for one `<attr>` at one node are `EMBED-SOURCE-UNPARSABLE` (UI-WEB-241).
The attribute is carried by an instance and by a copy, never by a state: it is no own change of a state (UI-WEB-220), and no conflict is found at it (UI-WEB-222), whatever the combination, so `EMBED-STATE-CONFLICT` is never printed for its place or for a root's `data-ds-text`.
Where a state's own sample holds `<attr>` at that node, the entry, even marked by the base alone, is in that state, and in every composition including it, an ordinary text mark: the state's value is the default that an instance may override, and no drift arises.

### UI-WEB-468 — A text-valued attribute that an aligned copy holds and the sample lacks on that element becomes an optional `<name>@<attr>` entry
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-198, UI-WEB-199, UI-WEB-202, UI-WEB-464, UI-WEB-465, UI-WEB-467, UI-WEB-483

Where the sample of S has an element that lacks `value`, `placeholder`, `aria-label`, `title` or `alt`, and some aligned copy holds that attribute on the element at the place of UI-WEB-465 and otherwise equals the sample there, the element gets a `<name>@<attr>` entry for it (UI-WEB-464), whatever the value, but only when no state sample of the element holds `<attr>` at that node: where one does, the attribute is that state's change or an ordinary text mark (UI-WEB-467). The entry is named and written as UI-WEB-202 says; an element that already has an entry for that attribute is not marked again.
The entry is written into the sample of every state of the element that holds that node, found by path, and lacks the attribute, not only into that of S, so a copy matching only a combination of states can carry it. A copy that holds the attribute elsewhere in the start tag than UI-WEB-465 puts it is aligned in any order (UI-WEB-483). Where no copy gives the attribute, nothing is marked.

### UI-WEB-466 — An optional attribute is no change of any state: a copy that carries it, with any value, matches the states and the combinations it matches without it
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-194, UI-WEB-244, UI-WEB-464, UI-WEB-465, UI-WEB-479, UI-WEB-481

A place that holds an optional attribute (UI-WEB-464), present or absent, is a place of a mark (UI-WEB-174) in the comparison of UI-WEB-194 and in the judgement of UI-WEB-244: the copy may carry the attribute with any value, at the place of UI-WEB-465, or not carry it, and the match of the copy to a state or to a combination of states is the one it has with the attribute removed. A state whose sample lacks the attribute is never required to carry it, and a copy carrying it together with any other state still matches that state. The attribute is no new difference of UI-WEB-194, and a copy that differs from the expansion only by it, in its value or in its absence, is no mismatch.
A copy whose attribute stands elsewhere in the start tag than UI-WEB-465 puts it is no difference, since the order of attributes is not compared (UI-WEB-479); `convert` writes the attribute where UI-WEB-465 puts it (UI-WEB-481).

### UI-WEB-224 — An instance of several states is composed against the base state of its element, and an element with no base state has no composition: `EMBED-NO-BASE`
- **kind:** req
- **depends:** UI-PAL-14, UI-WEB-153, UI-WEB-173, UI-WEB-219, UI-WEB-220, UI-WEB-221

The base state is the one of UI-PAL-14. An instance of an element with no base state that names two states or more is `EMBED-NO-BASE <file>:<line> <ID> <state>`, whatever the states, and is left untouched (UI-WEB-153); an instance that names one state is not affected and is expanded as UI-WEB-173 says.
The base state may be named in a combination: it contributes no change (UI-WEB-220), so the expansion of `default compact`, `default` being the base state, is that of `compact`, and the name keeps its place in the order of UI-WEB-219. An instance that names only the base state is the sample of the base state.

### UI-WEB-225 — Text overrides, slot fills and parent classes apply to the composed result as to the sample of one state, and every class of every state of X is X's own
- **kind:** req
- **depends:** UI-WEB-74, UI-WEB-174, UI-WEB-175, UI-WEB-179, UI-WEB-186, UI-WEB-187, UI-WEB-221

The marks of an instance (UI-WEB-174, UI-WEB-175) name places in the composed result, and the entries, the fills and the parent classes (UI-WEB-179) apply to it exactly as to the sample of a single state. The class list of the root that `EMBED-STRAY-CLASS` compares with the instance (UI-WEB-187) is the composed one.
For the parent-class rule a class that the sample of any state of X carries, named in the instance or not, is X's own (UI-WEB-74, UI-WEB-186), so a class that a named state adds to the root is no parent class: listed in `data-ds-class` it is `EMBED-FOREIGN-CLASS` (UI-WEB-187).

### UI-WEB-226 — A finding of an instance of several states names its states as one comma-joined token
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-162, UI-WEB-164, UI-WEB-181, UI-WEB-182, UI-WEB-187, UI-WEB-206, UI-WEB-218, UI-WEB-241, UI-WEB-263

In every finding of UI-WEB-153, UI-WEB-162, UI-WEB-181, UI-WEB-182 and UI-WEB-187 and in the line of UI-WEB-164, `<state>` is the names of the instance in the order written, joined by a comma with no space, the join of UI-WEB-206; for one name it is that name, so a line of a one-state instance is as before. In `EMBED-UNKNOWN-STATE` it is the first undeclared name, and in `EMBED-DUPLICATE-STATE` (UI-WEB-218) the first repeated one.
In `EMBED-SOURCE-UNPARSABLE`, `<sample>` is the first unusable one of the samples that the instance reads: the sample of the base state, then those of the named states in the order of the palette, and `<reason>` (UI-WEB-263) is the cause in that sample; UI-WEB-241 adds the causes that name a sample of a combination.

### UI-WEB-227 — An instance of one state is expanded exactly as before, and `--only <ID>:<state>` selects an instance that names the state, alone or in a combination
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-154, UI-WEB-173, UI-WEB-177, UI-WEB-218

An instance that names one state is expanded from the sample of that state alone, the base state or not (UI-WEB-173, UI-WEB-177): every instance of one state gives the same bytes, the same findings and the same exit status as without combinations, and a sample file that holds only such instances is rewritten in no byte.
`--only <ID>:<state>` (UI-WEB-150) selects an instance of the element that names the state among its names, and an instance that names a state the element declares is selected whatever else it names. A `--only` that names a state the element does not declare is exit 2 as before (UI-WEB-154).

### UI-WEB-228 — The nodes of two samples are matched from the root down, and the children of two matched nodes that no class set pairs are paired by a longest common subsequence of their tags
- **kind:** req
- **depends:** UI-WEB-220, UI-WEB-222

The root of the sample of a state is matched with the root of the sample of the base state, and the children of two matched nodes are paired in two steps, the children that the first step (tag and class set) leaves unpaired by a longest common subsequence of their tag names, a run of text pairing with a run of text, the earliest pairing winning a tie: when the children from the front of the two lists agree and lie on a longest subsequence they are paired, and otherwise, where skipping a child of the base is not strictly better, the child of the state is the one left unpaired, so an earlier child of the base keeps its partner (a state that adds a first child of another tag adds a node and removes none). Whitespace at the ends of a text run is ignored, and a run of whitespace only is no node. A child of the base without a partner is removed by the state, a child of the state without a partner is added by it, at its position among the siblings.

### UI-WEB-355 — The children of two matched nodes are paired in two steps: first those whose tag and class set both match, then the rest by tag alone
- **kind:** req
- **depends:** UI-WEB-228

Step 1 aligns the children of the two nodes whose tag name and class set both match, by a longest common subsequence; the class set of an element is its full set of classes, compared as a set, so the order of the classes and a class written twice do not matter. Step 2 pairs the children that step 1 left unpaired by the rule of UI-WEB-228 (a longest common subsequence of tag names, the earliest pairing winning a tie), only within the gaps between the pairs of step 1, so that no two pairs cross. A run of text has no classes and is paired in step 2 only.
When the table of step 1 for two matched nodes would exceed 4000000 cells, step 1 is skipped for that pair of nodes and all their children are paired by the rule of UI-WEB-228 as one gap, so step 1 never refuses where the rule of UI-WEB-228 alone paired.

### UI-WEB-243 — A place of a change is named by a class, an attribute, a text run or a node path
- **kind:** req
- **depends:** UI-WEB-222, UI-WEB-228

A node path is `root`, then `.<i>` for each level, `<i>` the zero-based index of the child among the children of its parent in the sample of the base state (UI-WEB-228). A place is `class <name>` (never the place of a conflict, since every state is compared with one base), `attribute <path> <name>`, `text <path>` or `node <path>`; for an added node `node <path>+<i>`, `<path>` the parent and `<i>` the position among its base children.
The place is the one that `EMBED-STATE-CONFLICT` names (UI-WEB-222).

### UI-WEB-458 — A node that a state inserts or changes is compared with the copy as the expansion of an instance writes it for that copy, and the places of its marks are the copy's own
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-177, UI-WEB-231, UI-WEB-244, UI-WEB-254

When a copy is judged for the inserted and the changed nodes of a state without a class change (UI-WEB-244), the node of the state is compared with the node of the copy as the expansion of an instance of that state (UI-WEB-177) writes it for that copy. The text of an element with a text mark, the value of a text-valued attribute at a `<name>@<attr>` entry and an owned attribute, by value or by presence (UI-WEB-254), are the copy's own there: any text, value or presence in the copy agrees with the state, and the state is not dropped from the candidates (UI-WEB-231) for it.
So a state that inserts an error message whose text is marked and whose `id` is owned is a candidate for a copy that holds the same message with another text and another `id`.

### UI-WEB-459 — The records `data-ds-text`, `data-ds-attr` and `data-ds-slot` that the expansion writes are not required of the copy, and a copy may hold them or not
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-177, UI-WEB-254, UI-WEB-458

In the comparison of UI-WEB-458 the records of marks that the sample of the state holds on an inserted or a changed node are not required of the copy: a copy that has no `data-ds-text`, `data-ds-attr` or `data-ds-slot` there, or has a list of them that is another than the one in the sample, shows the changes of the state as well as a copy that holds them alike.
A `data-ds-attr` list on any other node of the copy is read in the same way: an owned attribute is the copy's own, so the list of the sample at that node is no ground to drop the state.

### UI-WEB-460 — Any other difference in a node that a state inserts or changes still disqualifies the state
- **kind:** req
- **depends:** UI-WEB-244, UI-WEB-458, UI-WEB-459

Outside the places of UI-WEB-458 and the records of UI-WEB-459 a node of the state has to be equal to that of the copy as UI-WEB-244 says: a tag, the name or the value of an attribute that no mark and no declaration makes free, a text at no text mark, the order or the number of the child nodes, and the position of the insert. A copy that differs there does not show the changes of the state, which is then no candidate, exactly as a copy with no mark does not.

### UI-WEB-461 — When no set matches a copy that shows some but not all of the changes of a state, the reason names that state and the first change of it that does not hold
- **kind:** req
- **depends:** UI-WEB-205, UI-WEB-208, UI-WEB-220, UI-WEB-231, UI-WEB-232, UI-WEB-243, UI-WEB-244, UI-WEB-367, UI-WEB-458, UI-WEB-460, UI-WEB-597

A state of X with an own change (UI-WEB-220) is dropped for a copy when at least one of its changes holds in the copy and at least one does not, judged as UI-WEB-244 and UI-WEB-458 to UI-WEB-460 say (a place that a mark frees is not judged). A state none of whose changes holds, an unrelated state, is not dropped. When no set matches (UI-WEB-232) and at least one state is dropped, its reason (UI-WEB-205) ends with the note `state <S> dropped at <place>` (UI-WEB-597).
`<S>` is the first dropped state in the order of the palette, and `<place>` the first in byte order of the places of its changes that do not hold, named as UI-WEB-243 names it; for a class change it is `class <name>`. The copy is left as it is and counts in the unmatched number (UI-WEB-208). It is given only for an element with sets (UI-WEB-232), at least two non-base states with an own change; for an element with fewer, or with no state dropped, no reason carries the note.

### UI-WEB-462 — The reasons of `CONVERT-UNMATCHED` rank a `no state matches` that notes a dropped state where they ranked the conflict of UI-WEB-236, and the conflict is named when no state is dropped
- **kind:** req
- **depends:** UI-WEB-236, UI-WEB-367, UI-WEB-461, UI-WEB-597

The ranking of UI-WEB-367 is: the ambiguity of marks, `too large`, `no state matches` noting `state <S> dropped at <place>` (UI-WEB-461, UI-WEB-597), `states conflict at <place>: <S1>,<S2>` (UI-WEB-236), `no state matches` with no note, `check`. The reason `states conflict` is given to a copy for which no state is dropped, that is, none of whose states is shown in part only; otherwise the reason notes the dropped state. A state none of whose changes holds in the copy never hides a conflict.

### UI-WEB-463 — A copy that converts without UI-WEB-458 converts with the same bytes, and the instance of a copy that it admits carries the copy's own text and attributes and passes `check --release`
- **kind:** req
- **depends:** UI-WEB-204, UI-WEB-229, UI-WEB-234, UI-WEB-254, UI-WEB-458, UI-WEB-459, UI-WEB-460, UI-WEB-462

A copy that a single state or a set matches without the rule of UI-WEB-458 is converted to the same instance as before: the candidates it had are still candidates, and a state it was not a candidate of is one only for a copy that now shows its changes. A copy unmatched before keeps its result unless the reason changes as UI-WEB-462 says.
The instance that `convert` writes for a copy that the rule admits has the text, the values and the owned attributes of the copy in its `data-ds-text` and `data-ds-attr` records (UI-WEB-204), is the expansion of its composition (UI-WEB-229) and passes `check --release`.

### UI-WEB-229 — `check` judges an instance of several states by the expansion that `refresh` writes, and prints a finding, never a drift, for an instance that `refresh` leaves untouched
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-162, UI-WEB-170, UI-WEB-218, UI-WEB-219, UI-WEB-221, UI-WEB-222, UI-WEB-224

For an instance of several states `check` builds the composition of UI-WEB-221 and compares it with the bytes of the instance: it is `EMBED-DRIFT` (UI-WEB-162) when they differ in any byte, the order of the names (UI-WEB-219) and the `data-ds` tag included, and clean when they are equal, so `check` reports drift exactly where `refresh` rewrites (UI-WEB-161, UI-WEB-155).
An instance that `refresh` leaves untouched with a finding, an undeclared or repeated name (UI-WEB-218), no base state (UI-WEB-224) or a conflict (UI-WEB-222), is that finding in `check`, never `EMBED-DRIFT`. The samples that `check` reads for it are those of UI-WEB-170: the sample of the base state and those of the named states.

### UI-WEB-240 — A pairing of the children of two matched nodes that needs a table of more than 4000000 cells is `EMBED-TOO-LARGE`, and the instance is left untouched
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-182, UI-WEB-191, UI-WEB-228, UI-WEB-355

Each step of the pairing of UI-WEB-355 has its own table, and each skips the children at the start of the two lists that agree (by tag and class set in the first step, by tag name in the second); the table of the rest has as many cells as the number of remaining children of one node times that of the other, the second step counting only the children that the first left unpaired. The bound applies to each table, but a table of the first step over the bound only skips that step for the pair of nodes (UI-WEB-355), so more than 4000000 cells in a table of the second step is `EMBED-TOO-LARGE <file>:<line> <ID> <state>` (UI-WEB-182), as the size bound of UI-WEB-191 is, so a composition never runs for a time that follows the product of two long lists of siblings.
The instance is left untouched (UI-WEB-153); exactly 4000000 cells is allowed.

### UI-WEB-241 — A named state whose root tag differs from the base root, a sample with an element that no end tag closes, and composed text that breaks the mark rules are `EMBED-SOURCE-UNPARSABLE`
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-182, UI-WEB-221, UI-WEB-226, UI-WEB-228, UI-WEB-263, UI-WEB-467

Besides the causes of UI-WEB-182, an instance of several states is `EMBED-SOURCE-UNPARSABLE` when the root of the sample of a named state has another tag name than the root of the sample of the base state (UI-WEB-228), and when a sample that the composition reads holds an element that no end tag closes. `<sample>` is the sample that has the cause, the one of the named state for a differing root (UI-WEB-226).
It is the same finding when the composed text breaks a rule of the marks (UI-WEB-174, UI-WEB-175), for example by a mark twice on the same name: no sample is left to expand, and `<sample>` is the sample of the base state. The instance is left untouched. So is two names that mark one attribute at one node in different state samples (UI-WEB-467), the `<reason>` naming the attribute, the node and both names. For each cause the `<reason>` says which it is (UI-WEB-263).

### UI-WEB-242 — A conflict inside a filled slot between a removal of a node and another state's change of it is cleared silently, and the marks on a node that only one state adds clear no insertion conflict
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-222, UI-WEB-223, UI-WEB-228

A node that one state removes and another state changes, itself or anything in it, is a conflict (UI-WEB-222); when the node lies inside the content of a slot that the instance fills, the fill stands and the conflict is cleared with no finding and no warning, as UI-WEB-223 says of any place inside a filled slot.
A node that only one state adds has no place in the sample of the base state, so a text mark or a slot mark on it names no place there and clears no conflict of the insertion that carries it: two different insertions at one position stay a conflict unless the position lies inside a filled slot or inside the content of an overridden element.

### UI-WEB-267 — A story whose `state` is an array of state names, with `ds`, is a combination story, and the array is read as a set
- **kind:** req
- **depends:** UI-WEB-18, UI-WEB-123, UI-WEB-125, UI-WEB-218, UI-WEB-268, UI-WEB-269, UI-WEB-273

A story with `ds` and a `state` that is an array of strings is a combination story of that element. The array is read as a set of state names: the order does not matter and a repeated name counts once. An array of one distinct name is the state story of that name, exactly as a string `state` is (UI-WEB-18). A `state` that is neither a string nor an array of strings stays no state, and so does an empty array; a story with `screen` and no `ds` reads no array.
The preview template copies an array `state` to `data-ui-web-state` as its names joined by `,` in the order the story wrote them (UI-WEB-123), and a reader splits and normalises it; a string `state` that holds `,` is read the same way (UI-WEB-273). A name that is not declared for the element is `UNDECLARED-STATE` (UI-WEB-125). A combination is named by its token and compared as UI-WEB-268 and UI-WEB-269 say.

### UI-WEB-273 — A string `state` that holds `,` is read as the set of its names, and a set with an empty name is `UNDECLARED-STATE` with the value as written
- **kind:** req
- **depends:** UI-WEB-123, UI-WEB-125, UI-WEB-267, UI-WEB-272

A declared state name holds no `,`, and the template sets `data-ui-web-state` from an array and from a string alike, so a string `state` holding `,` is read as the set of the names between the commas, as UI-WEB-267 reads an array: `'secondary,pressed'` is the combination of `secondary` and `pressed`.
A set with an empty name (`['secondary', '']`, `','`, `'secondary,'`) is never reduced to the names that are left: the empty name is not declared, so the story is the failing `UNDECLARED-STATE` of UI-WEB-272, with `<state>` the value as written, empty names included, and it is compared with nothing.

### UI-WEB-268 — A combination is named by one token, its distinct names in the palette order joined by `,`, and its baseline is `design/baselines/<token>.png`
- **kind:** req
- **depends:** UI-PAL-11, UI-SCB-1, UI-SCB-2, UI-WEB-25, UI-WEB-219, UI-WEB-226, UI-WEB-267, UI-WEB-269

The token of a combination (UI-WEB-267) is its distinct names in the order of the resolved states of the element (UI-PAL-11, the palette order of UI-WEB-219), joined by `,` with no space: the token shape of UI-WEB-226. Every finding, every `--out` file and the baseline name a combination by this token, whatever order a story wrote the names in, so two stories of one set share one token.
The baseline of a combination is `design/baselines/<token>.png` in the entity folder of the element (UI-SCB-1), the PNG rendering of its composed sample (UI-WEB-269), and `compare` writes the proposed baseline as `<ID>/<token>.png` in `--out` (UI-SCB-2). A baseline file named by a token is judged only when some story of the run names that combination; otherwise it is judged by nothing, as a file of an unknown name is.

### UI-WEB-269 — A combination that a story names is composed as an instance of several states is and compared with its baseline, and each story naming it with the same baseline
- **kind:** req
- **depends:** UI-WEB-28, UI-WEB-29, UI-WEB-30, UI-WEB-62, UI-WEB-125, UI-WEB-267, UI-WEB-268, UI-WEB-270, UI-WEB-274, UI-WEB-568

For every element of the run and every combination that at least one state story of a component declaring the element names, unless it holds a state with `noVisual` (UI-WEB-568), `compare` composes the sample of the combination as UI-WEB-274 says. It renders that sample like any sample and compares it with the baseline of UI-WEB-268: `MISSING-BASELINE` or `STALE-BASELINE` with the token in the state field. Each story naming the combination is compared with the same baseline: `MISMATCH` with the token. A combination with no baseline compares no story (UI-WEB-29), and the debt line of UI-WEB-62 applies to a `MISMATCH` of a combination as to one of a single state.
No combination is required: it exists for the job only because a story names it, so it has no `MISSING-STORY`. Single-state stories, their baselines, their findings and the clean OK line, N counting every image compared, are as before (UI-WEB-30).

### UI-WEB-274 — The sample of a combination is composed as `ui-web-embed` composes an instance of several states, from the samples as their files hold them
- **kind:** req
- **depends:** UI-WEB-221, UI-WEB-269

`compare` composes the sample of a combination as `ui-web-embed` composes an instance of several states: the sample of the base state plus the own changes of every named state (UI-WEB-221), each sample read as its file holds it: an instance nested in a sample is not expanded again, and `ui-web-embed check` keeps it current.

### UI-WEB-272 — A combination story naming a state that is not declared for its element is `UNDECLARED-STATE`, with the names as written, and is compared with nothing
- **kind:** req
- **depends:** UI-WEB-125, UI-WEB-126, UI-WEB-267, UI-WEB-268, UI-WA-2

A combination story (UI-WEB-267) is undeclared when any one name of its array is not declared for the element, and then `UNDECLARED-STATE <file> <entity> <state>` of UI-WEB-125 is printed with `<state>` the distinct names of the array joined by `,` in the order the story wrote them, not the token of UI-WEB-268. The check is made on the stories that UI-WEB-126 says a run judges.
The story is compared with nothing, its combination is not composed for it, and the accessibility gate does not check it (UI-WA-2).

### UI-WEB-270 — A combination that the composer refuses is a failing `UNCOMPOSABLE-COMBINATION` finding, one per element and combination
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-62, UI-WEB-221, UI-WEB-222, UI-WEB-224, UI-WEB-240, UI-WEB-241, UI-WEB-268, UI-WEB-269

`UNCOMPOSABLE-COMBINATION <ID> <token> <reason>` is printed once per element and combination whose sample the composer of UI-WEB-221 refuses to compose: a state conflict (UI-WEB-222), no base state (UI-WEB-224), a table that is too large (UI-WEB-240) or an unparsable source (UI-WEB-241). `<token>` is that of UI-WEB-268, and `<reason>` is the finding line of the composer for the refusal with its `<file>:<line>` position left out, so the whole is one line. When the composer reports several conflicts, `<reason>` names the one it reports first, in its own order; the others are not printed.
The line is a finding of UI-WEB-30, sorted with the others, and fails the run (exit 1) with and without `--release`; it is never a debt line (UI-WEB-62). The stories that name the combination are compared with nothing, and so is its baseline.
