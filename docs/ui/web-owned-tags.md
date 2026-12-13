### UI-WEB-407 — An element that lists `ownedTags` lets each instance choose its root tag from that list, and the expansion writes the tag of the instance
- **kind:** req
- **depends:** UI-PAL-19, UI-PAL-20, UI-WEB-177, UI-WEB-178, UI-WEB-413, UI-WEB-417

When the own spec of X lists `ownedTags` (UI-PAL-19, UI-PAL-20), the root tag of an instance of X belongs to the instance entirely: the expansion takes the tag name of the start tag of the root and of its matching end tag from the instance as written, and never from the sample of X, whose own root tag is no default (UI-WEB-177). Every other byte of the start tag is placed as UI-WEB-178 says.
A tag is compared as written, letter case included, so `H2` is outside a list that holds `h2`. An instance whose tag is in the list is accepted at that place and carries no record of it (UI-WEB-413). An element whose own spec lists no `ownedTags` is expanded as before (UI-WEB-417).

### UI-WEB-408 — An instance with a root tag outside the list is `EMBED-TAG-REFUSED`, naming the tag and the list, and is left untouched
- **kind:** req
- **depends:** UI-PAL-19, UI-WEB-153, UI-WEB-162, UI-WEB-226, UI-WEB-253, UI-WEB-407, UI-WEB-412, UI-WEB-417, UI-WEB-421, UI-WEB-420, UI-WEB-448

The line is `EMBED-TAG-REFUSED <file>:<line> <ID> <state> <tag> <set>`: `<line>` is the line of the start tag that carries the refused tag, `<ID>` and `<state>` are the element and the states that the `data-ds` and `data-ds-state` of that node name (`<state>` as UI-WEB-226 writes it), `<tag>` is the tag as written and `<set>` is the list of the own spec of that element, comma-joined with no space, in the declared order. It is found by `check` and by `refresh` alike, sorts and fails the run as the other findings do (UI-WEB-153, UI-WEB-162), and the instance is left untouched with everything inside it, as for UI-WEB-253.
The node is the root of the instance or a nested root (UI-WEB-412, UI-WEB-448); for a nested root `<ID>` is the nested element, whose own list judges the tag. A tag differing from the sample's at an element that lists none is no such finding but a drift (UI-WEB-417). A listed tag can be refused too (UI-WEB-421); a node with no state is told by UI-WEB-420.

### UI-WEB-409 — `refresh` keeps an owned root tag as written, a second `refresh` changes nothing, and `check` finds no drift at it
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-162, UI-WEB-407, UI-WEB-408, UI-WEB-412, UI-WEB-448, UI-WEB-450

An instance that differs from the expansion of the sample of its element only at a root tag that the own list holds (UI-WEB-407), or at the tag of a passed-through nested root that the list of the nested element holds (UI-WEB-412, UI-WEB-448, UI-WEB-450), is rewritten in no byte by `refresh` (UI-WEB-155) and is no `EMBED-DRIFT` of `check` (UI-WEB-162).
When the rest of the instance is stale, `refresh` rewrites it and keeps those tags, the end tag included, and the second `refresh` of that file changes nothing. A tag outside the list is not drift but the finding of UI-WEB-408, and `check` reports drift exactly when `refresh` would rewrite (UI-WEB-161).

### UI-WEB-410 — A state sample of an element that lists `ownedTags` has a root tag from the list, and a sample with another root tag is `EMBED-SOURCE-UNPARSABLE`
- **kind:** req
- **depends:** UI-PAL-19, UI-PAL-20, UI-WEB-177, UI-WEB-182, UI-WEB-263, UI-WEB-407

The root of a state sample of X is the first element tagged with X (UI-WEB-177). When the own spec of X lists `ownedTags` and the tag of that root is not in the list, compared as written (UI-WEB-407), the sample cannot be a source: it is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182) for every instance that reads it, and for every instance whose expansion reaches it.
The `<reason>` (UI-WEB-263) names `root tag`, the tag as written, the element and the list, comma-joined in the declared order. A sample of an element whose own spec lists none is not judged for its root tag. The tag that a sample holds in the list is a source of nothing: it is no default of an instance (UI-WEB-407).

### UI-WEB-411 — `check` and `refresh` judge the root tag of every state sample of every element that lists `ownedTags`, whether or not an instance uses it, and never rewrite a sample for it
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-PAL-11, UI-WEB-153, UI-WEB-162, UI-WEB-370, UI-WEB-371, UI-WEB-372, UI-WEB-373, UI-WEB-393, UI-WEB-410

The samples judged are those that the `sample` pointers (UI-PAL-9) of the resolved states (UI-PAL-11) of every element of the palette name, as UI-WEB-370 reads them, so an element that no sample embeds and a state that no instance names are judged as any other. The line for a sample is `EMBED-SOURCE-UNPARSABLE <file>:<line> <ID> <state> <sample> <reason>` of UI-WEB-371, with `<line>` the line of the start tag of the root, and one line is printed for each state whose sample has a root tag outside the list (UI-WEB-410), so two states that name one file print two.
The line sorts with the other findings, fails the run and counts nothing in the OK line (UI-WEB-162, UI-WEB-371). `--elements`, `--only` and `--release` narrow nothing here (UI-WEB-372, UI-WEB-393), and `refresh` prints the same line and leaves the sample byte for byte as it is (UI-WEB-373).

### UI-WEB-412 — The owned root tag of a nested instance passes through to the composites built on it: an instance of X chooses the tag of a nested root within the list of the nested element
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-190, UI-WEB-330, UI-WEB-337, UI-WEB-407, UI-WEB-408, UI-WEB-448, UI-WEB-453

When a state sample of X holds a nested root (an instance of another element Y, or an unmarked copy of one, UI-WEB-330) outside every slot fill, and the own spec of Y lists `ownedTags`, the root tag of that nested root is an owned place of every instance of X, as the root tag of an instance is for an element that lists the tags (UI-WEB-407). The instance of X writes its own tag at that node, from the list of Y, and the tag that the sample of X writes there is no default. A nested root of a nested root is such a node too, as the sample of X writes it.
Each nested root is a place of its own, so two nested roots of one element are chosen independently. A node inside an open slot fill belongs to the nearest instance of the fill (UI-WEB-190), so a root tag there is no place of X; a closed fill is told by UI-WEB-448. An owned attribute passes through likewise (UI-WEB-453, UI-WEB-337). Whether X lists `ownedTags` itself does not matter: its list judges the root of X only.

### UI-WEB-413 — An owned root tag has no record: the tag written at the node is the whole of the choice
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-251, UI-WEB-407, UI-WEB-412, UI-WEB-414

No `data-ds-text`, `data-ds-slot`, `data-ds-class` or `data-ds-attr` entry stands for an owned root tag, in an instance, in a sample or in a copy, and `convert` writes none (UI-WEB-414); an instance lists nothing for the tag it chose, and a tag in the list needs nothing else to be accepted.
A tag needs no record because a root has exactly one tag, so nothing is absent by default, which is what makes an owned attribute need one (UI-WEB-251). The node that carries the tag is the root that the `data-ds` of the instance marks, or a nested root that the sample of the composite marks with its own `data-ds` and that stands at its own place in the expansion, so several nested roots of one element are told apart by place, not by a name.

### UI-WEB-414 — `convert` matches a copy that differs from a state sample only at an owned root tag, writes no record for it, and never infers an `ownedTags` declaration
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-204, UI-WEB-205, UI-WEB-207, UI-WEB-230, UI-WEB-254, UI-WEB-407, UI-WEB-412, UI-WEB-413, UI-WEB-421, UI-WEB-451

A copy of X may differ from the sample of a state at one more kind of place besides those of UI-WEB-194: the root tag, when the own spec of X lists `ownedTags` and the tag of the copy is in the list, and the tag of a nested root of the sample, when the element of that root lists `ownedTags` and the tag of the copy is in its list (UI-WEB-412, UI-WEB-451). It then matches a state, or a set of states (UI-WEB-230), as it does with a difference at an owned attribute (UI-WEB-254). The converted instance keeps the tag as the copy has it and carries no record (UI-WEB-413), and a second `convert` changes nothing (UI-WEB-204).
A copy whose root tag, or whose nested root tag, is outside the list, or is refused as UI-WEB-421 says, is not matched: `CONVERT-UNMATCHED` with the place `root tag` (UI-WEB-205). Declaring `ownedTags` is the Designer's decision, made by hand in the spec, so `convert` never infers it from the copies and prints no `CONVERT-MARK` line for it (UI-WEB-207).

### UI-WEB-415 — The composition of several states is unaffected by an owned root tag, and the tag of the instance stands in the composed result
- **kind:** req
- **depends:** UI-WEB-221, UI-WEB-241, UI-WEB-407, UI-WEB-412, UI-WEB-448

The composed result of several states (UI-WEB-221) is built from the samples of the states as before: the root of each named state has the tag of the root of the base state, or the instance is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-241), and the tag that the instance carries is not read for it. The root tag of the instance then replaces the tag of the composed root (UI-WEB-407) and the tags of the nested roots that the instance carries replace those of the composed result (UI-WEB-412, UI-WEB-448), so the instance's tag wins in the expansion whatever the states are.

### UI-WEB-416 — An owned root tag is an owned place of the neutral form, so two states that differ only in it are `EMBED-STATE-INDISTINCT`
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-392, UI-WEB-396, UI-WEB-407, UI-WEB-412, UI-WEB-452

The neutral form of a state sample of X (UI-WEB-391) replaces the tag name of the start tag and of the end tag of its root by a placeholder when the own spec of X lists `ownedTags`, and does the same for the tag of each nested root outside every fill whose element lists them (UI-WEB-412), but not inside a closed fill (UI-WEB-452), as it empties every other place that an instance owns. The rest of the start tag is compared as UI-WEB-396 says.
Two states of X whose samples differ only in these tags have equal neutral forms: the pair is reported as UI-WEB-392 says, since an instance cannot tell the states apart (UI-WEB-390). Where the element lists no `ownedTags` its root tag stays part of the neutral form.

### UI-WEB-417 — Where an element lists no `ownedTags` nothing changes: no spec or sample valid without the key changes its verdict or is rewritten
- **kind:** req
- **depends:** UI-PAL-19, UI-WEB-155, UI-WEB-161, UI-WEB-177, UI-WEB-407, UI-WEB-412

The key takes effect only where an element's own spec lists it (UI-PAL-19, UI-WEB-407, UI-WEB-412). Where no element of the palette lists it, every spec, sample, instance and copy has the verdict that it has without the key, and `refresh` rewrites no byte that it would not rewrite without it (UI-WEB-155).
An instance of an element that lists none is expanded with the tag of the sample's root, so an instance written with another root tag is drift, as any other byte that the expansion does not keep (UI-WEB-161, UI-WEB-177).

### UI-WEB-421 — A tag of the list whose element is void where the sample's root is not, or the reverse, is refused like a tag outside the list
- **kind:** req
- **depends:** UI-WEB-407, UI-WEB-408, UI-WEB-412, UI-WEB-414

A tag that the list holds is accepted only where it is void exactly as the root of the sample at that place is: a void tag (`hr`, `br`, `img` and the other void elements of HTML) has no end tag, so a void tag for a root that the sample closes, or a closing tag for a root that the sample writes void, would give markup that no end tag closes. The tool never guesses which is meant: the list is the Designer's.
Such an instance is `EMBED-TAG-REFUSED` with the fields of UI-WEB-408, naming the tag and the whole list, though the tag is in it, and is left untouched. Such a copy is not matched by `convert`: `CONVERT-UNMATCHED` with the place `root tag` (UI-WEB-414). The same holds at a passed-through nested root (UI-WEB-412).

### UI-WEB-420 — In `EMBED-TAG-REFUSED` the `<state>` of a node that carries no `data-ds-state` is `-`
- **kind:** req
- **depends:** UI-WEB-226, UI-WEB-330, UI-WEB-408

A passed-through nested root can be an unmarked copy that the sample of the composite holds (UI-WEB-330), which has no `data-ds-state` and so no state to join as UI-WEB-226 does. For such a node `<state>` of the line of UI-WEB-408 is `-`, and `<ID>` is the element of its `data-ds`, the other fields being as UI-WEB-408 says.

### UI-WEB-448 — A nested root inside a closed fill whose element lists `ownedTags` is an owned root-tag place of every instance of X, as a nested root outside every fill is
- **kind:** req
- **depends:** UI-WEB-330, UI-WEB-397, UI-WEB-399, UI-WEB-407, UI-WEB-412, UI-WEB-430, UI-WEB-431, UI-WEB-435, UI-WEB-437

When a state sample of X holds a nested root (UI-WEB-330) inside the fill of a closed slot, written or implicit (UI-WEB-397, UI-WEB-437), at any depth that UI-WEB-430 and UI-WEB-435 reach, and the own spec of that nested element lists `ownedTags`, the root tag of that nested root is an owned place of every instance of X, exactly as UI-WEB-412 says for a nested root outside every fill. The instance of X writes its own tag there, from the list of the nested element, and the tag that the sample of X writes there is no default.
The markup of the fill around the node stays X's own (UI-WEB-399). Each such root is a place of its own, told by its node in the fill, whose step is the ID of its element and not its tag, so that another listed tag is the same node (UI-WEB-431), so two nested roots of one element in a closed fill are chosen independently.

### UI-WEB-449 — A tag at such a node that is outside the list of the nested element is `EMBED-TAG-REFUSED`, and the instance is left untouched
- **kind:** req
- **depends:** UI-WEB-408, UI-WEB-417, UI-WEB-420, UI-WEB-421, UI-WEB-448

The line is that of UI-WEB-408 with `<ID>` the nested element whose own list judges the tag and `<set>` that list, and `<state>` as UI-WEB-420 says where the node carries no `data-ds-state`. `check` and `refresh` both find it, and the instance is left untouched with everything inside it.
A listed tag is refused too where it is void and the root of the sample is not, or the reverse (UI-WEB-421). A tag that differs from the sample's at a nested root whose element lists no `ownedTags` is no such finding but drift (UI-WEB-417).

### UI-WEB-450 — `refresh` keeps an owned root tag inside a closed fill as written, `check` finds no drift at it, and the instance carries no record for it
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-409, UI-WEB-413, UI-WEB-431, UI-WEB-432, UI-WEB-436, UI-WEB-448

An instance whose tag at such a node (UI-WEB-448) is in the list of the nested element is rewritten in no byte by `refresh` at that tag, the end tag included, a second `refresh` changes nothing (UI-WEB-155), and `check` reports no `EMBED-DRIFT` at it (UI-WEB-161, UI-WEB-409). The tag at the node is the whole choice and has no record (UI-WEB-413).
The tag is paired with the node by its place in the fill, as a value is paired with a mark (UI-WEB-431, UI-WEB-432). At a place where the sample of X holds no such nested root the tag is no choice: the expansion writes the sample there and the instance is drift, as UI-WEB-436 says of an unpaired value.

### UI-WEB-451 — `convert` matches a copy that differs from a state sample only at an owned root tag inside a closed fill, and writes no record for it
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-205, UI-WEB-413, UI-WEB-414, UI-WEB-421, UI-WEB-434, UI-WEB-448

A copy of X may differ from the sample of a state at the tag of a nested root inside a closed fill whose element lists `ownedTags`, when the tag of the copy is in that list (UI-WEB-448), as UI-WEB-414 says for a nested root outside every fill. It then matches a state as there, the converted instance keeps the tag as the copy has it, and no record is written for it (UI-WEB-413).
A copy whose tag at such a node is outside the list, or refused as UI-WEB-421 says, is not matched: `CONVERT-UNMATCHED` with the place `root tag` (UI-WEB-205). Any other difference inside the closed fill is told by UI-WEB-434, and `convert` never infers `ownedTags` (UI-WEB-414).

### UI-WEB-452 — A nested root inside an open fill stays no place of X, the neutral form does not change, and what was valid stays valid
- **kind:** req
- **depends:** UI-WEB-190, UI-WEB-412, UI-WEB-416, UI-WEB-417, UI-WEB-433, UI-WEB-448

A nested root inside the fill of an open slot belongs to the nearest instance of the fill (UI-WEB-190) and its root tag is no place of X, whatever its element lists; only a nested root inside a closed fill is the case of UI-WEB-448. The neutral form replaces no tag inside a closed fill by a placeholder, which UI-WEB-416 does for a nested root outside every fill, so the fill is compared as written (UI-WEB-433) and two states that differ there only in a tag stay distinct.
A sample, an instance or a copy that is valid without the choice at such a node keeps its verdict and is rewritten in no byte, as an instance that writes the tag of the sample there is expanded as before (UI-WEB-417).
