### UI-WEB-173 — An embedded copy of element X in the state S, or in a combination of states, is an instance of the sample of X for S, recorded by attributes in plain HTML
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-WEB-27, UI-WEB-152, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-177, UI-WEB-179, UI-WEB-221, UI-WEB-247, UI-WEB-251

A copy of element X in the sample of another entity is an instance of X for the state S that its `data-ds-state` names (UI-WEB-152): the sample of X for S (UI-PAL-6, UI-PAL-9), from its first element tagged with X on (UI-WEB-27), with what the instance says applied. When `data-ds-state` names several states, the sample is their composition (UI-WEB-221). The sample file holds the expanded markup as plain static HTML, so it opens from `file://` and is rendered as every sample is.
An instance says five things and nothing more: the element and the state; text overrides (UI-WEB-174); the content of named slots (UI-WEB-175); extra classes on its root from the parent (UI-WEB-179); the attributes that the sample declares as its own (UI-WEB-247, UI-WEB-251). The attributes that record them are those of UI-WEB-176.

### UI-WEB-174 — The sample of X marks the texts an instance may override with `data-ds-text`, and an entry names a text content or one text-valued attribute
- **kind:** req
- **depends:** UI-WEB-74, UI-WEB-175, UI-WEB-182, UI-WEB-190, UI-WEB-330, UI-WEB-464, UI-WEB-656

`data-ds-text` holds space-separated entries: `<name>` is the text content of its element, `<name>@<attr>` the value of its attribute `<attr>`, `<attr>` being one of `value`, `placeholder`, `aria-label`, `title`, `alt`. A name is lower-case letters, digits and `-`, starting with a letter, and an entry occurs once among the marks of X. An attribute is the place of one entry only: two entries naming the same `<attr>` (`a@title b@title`) break the rule, while a `<name>` entry and a `<name>@<attr>` entry never clash.
A mark belongs to X when its nearest `data-ds` ancestor-or-self is the root of X; a mark below the root of a nested element belongs to X only where UI-WEB-330 says so, and to that nested element otherwise (UI-WEB-190). An element with a `<name>` entry holds text only, with no child element and no slot mark (but see UI-WEB-656); an element with `<name>@<attr>` has that attribute or lacks it (UI-WEB-464). A sample that breaks one of these rules cannot be a source (UI-WEB-182).
### UI-WEB-464 — A `<name>@<attr>` entry may stand on an element whose sample lacks `<attr>`: the attribute is optional, and an instance carries it or leaves it out
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-176, UI-WEB-181, UI-WEB-182, UI-WEB-465, UI-WEB-467

The sample of X may mark with `<name>@<attr>` (UI-WEB-174) an element that has no attribute `<attr>`, one of `value`, `placeholder`, `aria-label`, `title`, `alt`. The sample is not unparsable on that account (UI-WEB-182), and the rules of UI-WEB-174 on the entry apply unchanged. An entry on an element that has the attribute behaves as before: the sample's value is the default, and an instance that does not list the entry has it.
The attribute of an entry on an element that lacks it is optional, and the entry is element-wide in the states (UI-WEB-467). An instance carries it when the element of the instance lists the entry in `data-ds-text` and has the attribute, with any value, empty included, and leaves it out when it does not list the entry; there is no default, so a rewrite writes none for an unlisted entry. Where the expansion puts the attribute is told by UI-WEB-465. A listed entry whose element has no such attribute is `EMBED-NO-TARGET` as before (UI-WEB-181).

### UI-WEB-465 — An optional attribute is written at the end of the start tag of its element, after the last attribute of the expansion and before `>`, in the order of the entries
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-176, UI-WEB-177, UI-WEB-252, UI-WEB-257, UI-WEB-464

The expansion writes an optional attribute (UI-WEB-464) that the instance carries as ` <attr>="<value>"`: one space, then the attribute from the start of its name to the end of its value as the instance has it, quotes and letter case included, never decoded (UI-WEB-176). It stands in the start tag of the element after the last attribute that the start tag has in the expansion, so after the records of the instance and after the owned attributes (UI-WEB-252, UI-WEB-257), and before the `>` that ends the tag. Where the instance carries several optional attributes of one element, they follow one another in the order of the entries in the sample's `data-ds-text`.
An optional attribute that the instance does not carry is not written, and no space or other byte stands for it. The position is the same on the root and on any other element, so the instance, the sample of X and the result of `convert` agree on it, and a second `refresh` and a second `convert` change nothing (UI-WEB-155).

### UI-WEB-469 — Every reader of a `data-ds-text` entry accepts an entry whose attribute the sample lacks
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-182, UI-WEB-330, UI-WEB-336, UI-WEB-464

The embed, the conversion and the composition of states, and every other tool or check of the layers that reads the entries of `data-ds-text`, take a `<name>@<attr>` entry on an element that lacks `<attr>` (UI-WEB-464) as a mark: none of them refuses the sample, the instance or the copy for the missing attribute, and none treats the entry as one whose place is missing. At a passed-through node (UI-WEB-336) the node may lack the attribute too.

### UI-WEB-175 — The sample of X marks the slots an instance may fill with `data-ds-slot="<name>"`, and the markup inside the marked element is the default content
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-182, UI-WEB-485, UI-WEB-511

`data-ds-slot` holds one name, written as the names of UI-WEB-174, on an element that has an end tag; the markup between its start and end tags in the sample of X is the default content of the slot and may be empty. The element may be the root of the sample. A slot name occurs once among the marks that belong to X (UI-WEB-174).
The root of an instance nested in the sample of X may carry the name too, as a node slot whose default content is the nested node (UI-WEB-485), and an empty `template` may carry it as a template slot whose default content is nothing (UI-WEB-511); a `template` is no slot of this kind.
An element is no slot until the sample of its element marks it: a container element has to mark its slots before an instance of it can carry content, and an instance fills only a slot that the sample marks (UI-WEB-182).

### UI-WEB-176 — An instance records its overrides, fills, parent classes and owned attributes with `data-ds-text`, `data-ds-slot`, `data-ds-class` and `data-ds-attr`, and nothing else but the fill record `data-ds-fill` of UI-WEB-525
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-179, UI-WEB-251, UI-WEB-330, UI-WEB-397, UI-WEB-464, UI-WEB-465, UI-WEB-525

On an element of the instance whose nearest `data-ds` ancestor-or-self is the instance root, or a nested root that UI-WEB-330 lets a mark pass through, `data-ds-text` lists exactly the entries overridden there (UI-WEB-174), and the text or the attribute value stands where the sample of X holds the default one, as written, never decoded; an optional attribute (UI-WEB-464) stands where UI-WEB-465 puts it. `data-ds-slot="<name>"` marks a filled slot, and the markup inside the element is the fill: possibly empty, possibly holding instances.
`data-ds-class` on the root of the instance lists the parent's classes (UI-WEB-179). `data-ds-attr` on an element lists the owned attributes that it carries (UI-WEB-251). An entry or a slot that is not named here is not overridden or filled, so it takes the default of the sample of X at every rewrite. These four record the instance; `data-ds-closed-slot` is no record of it but a statement of the sample of X at a nested instance's slot (UI-WEB-397).

### UI-WEB-177 — The expansion of an instance is the markup of the root element of the sample of X, resolved, with the overrides, fills and parent classes applied
- **kind:** req
- **depends:** UI-WEB-27, UI-WEB-176, UI-WEB-178, UI-WEB-179, UI-WEB-180, UI-WEB-221, UI-WEB-252, UI-WEB-407, UI-WEB-465, UI-WEB-658

The expansion is the markup of the first element tagged with X in the sample of X for S (the composition of UI-WEB-221 for several states), from its start tag to its end tag, byte for byte, with these changes: each instance inside it replaced by its own expansion (UI-WEB-180); each overridden value written at the place its entry marks, an optional attribute as UI-WEB-465 says; each filled slot's content replaced by the fill, whose instances are expanded in turn; the owned attributes written as UI-WEB-252 says, the sample's own value of an owned attribute never; the tag name of an owned root tag written as UI-WEB-407 says; every mark of X that is neither overridden nor filled removed with the whitespace before it, and every `data-ds-text-inline` of X removed (UI-WEB-658); the start tag of the root as UI-WEB-178 says.
Indentation and line breaks stay as the sample of X has them. A value is written verbatim, so the expansion is a pure function of the samples and the instance.

### UI-WEB-178 — The start tag of an expansion keeps the attributes of the sample's root in order, and its class list, state and records are written in a fixed order
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-177, UI-WEB-179, UI-WEB-219, UI-WEB-221, UI-WEB-252, UI-WEB-397, UI-WEB-525

The start tag keeps the attributes of the root of the sample of X, in order and as written (those of the composition for several states, UI-WEB-221), with `data-ds-state`, `data-ds-class`, `data-ds-text`, `data-ds-attr`, `data-ds-slot` and `data-ds-text-inline` of the sample dropped. The `class` value is the one written there, then a space and each parent class, separated by one space; with parent classes and no `class`, the attribute is added after the last one.
Then, each only when it has a value and written as ` <name>="<value>"` with double quotes, in this order: `data-ds-state` with the state, or the names of the states in the order of UI-WEB-219, `data-ds-class` with the parent classes, `data-ds-text` with the overridden entries of the root itself, `data-ds-slot` with the name when the root is a filled slot, `data-ds-fill` with the name when the root is the fill of a node slot or a template slot (UI-WEB-525), and `data-ds-closed-slot` when the root is a listed slot (UI-WEB-397).

### UI-WEB-179 — A parent class on the instance root is allowed only when the parent owns it and X does not, and a class on the root that nothing accounts for is a finding
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-186, UI-WEB-187, UI-WEB-225

The parent of an instance is the entity of its nearest `data-ds` ancestor in the sample as written: for an instance outside any fill, the entity whose state the sample shows, be it an element, a screen or a layout; for one inside a slot fill, the element of the enclosing instance. Each class in `data-ds-class` has to be owned by the parent and not by X, as UI-WEB-186 defines ownership; a class owned by X, by a third element or by nobody is a finding (UI-WEB-187).
The classes on the other nodes of the parent are the evidence of ownership, never the entry of `data-ds-class` itself. A class on the root of an instance that the sample of X lacks and the list does not hold is a finding too (UI-WEB-187) and is never dropped by the rewrite. For an instance of several states UI-WEB-225 says what X owns and which root the rule reads.

### UI-WEB-180 — Instances nest through slot fills and through the samples of other elements, and are resolved recursively; a cycle has no expansion
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-177, UI-WEB-182

A slot fill may hold instances, and the sample of X may hold instances of other elements; each is expanded by its own element, state, overrides, fills and parent classes, to the depth cap below. A second element tagged with the ID of the entity a sample shows, and carrying `data-ds-state`, is an instance of that entity.
When the sample of X holds an instance of X, directly or through the samples of other elements, whatever the states, there is a cycle: it has no expansion and is reported at every instance whose expansion reaches it (UI-WEB-182).
A cycle is found by element ID along the chain of samples being expanded: an element met again on that chain closes it, and its state takes no part.
Nesting is capped at 32, counted separately for instances inside slot fills of one file and for samples that embed samples: 32 levels are legal, 33 are not. Past the cap the instance is `EMBED-TOO-DEEP` (UI-WEB-182) and nothing below it is read.

### UI-WEB-181 — The findings of resolving an instance name the file, the line of its start tag, the element and the reason, and the first four are the unknown element or state, the missing target and the missing slot
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-182, UI-WEB-253

`EMBED-UNKNOWN-ELEMENT <file>:<line> <ID> <state>` (the palette has no such element), `EMBED-UNKNOWN-STATE <file>:<line> <ID> <state>` (the element declares no such state), `EMBED-NO-TARGET <file>:<line> <ID> <state> <entry>` (an overridden entry that the sample of X does not mark, or whose place in the instance holds no text or no such attribute, or a listed owned attribute as UI-WEB-253 says) and `EMBED-NO-SLOT <file>:<line> <ID> <state> <slot>` (a filled slot that the sample of X does not mark).
The instance is left untouched with everything inside it, as UI-WEB-153 says; the output and the exit status are those of UI-WEB-153.

### UI-WEB-182 — The findings for a cycle, a nesting that is too deep, an expansion that is too large, and a source or a file that cannot be used are `EMBED-CYCLE`, `EMBED-TOO-DEEP`, `EMBED-TOO-LARGE`, `EMBED-SOURCE-UNPARSABLE` and `EMBED-UNPARSABLE`
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-174, UI-WEB-175, UI-WEB-180, UI-WEB-181, UI-WEB-191, UI-WEB-240, UI-WEB-247, UI-WEB-248, UI-WEB-263, UI-WEB-410

`EMBED-CYCLE <file>:<line> <ID> <state>` (UI-WEB-180), `EMBED-TOO-DEEP <file>:<line> <ID> <state>` (the nesting cap of UI-WEB-180 is passed), `EMBED-TOO-LARGE <file>:<line> <ID> <state>` (the size bound of UI-WEB-191 or the pairing bound of UI-WEB-240 is passed), `EMBED-SOURCE-UNPARSABLE <file>:<line> <ID> <state> <sample> <reason>` (the sample that the state of X points to is missing, cannot be parsed or breaks the mark rules of UI-WEB-174, UI-WEB-175 and UI-WEB-247, two entries on one attribute and a declaration refused by UI-WEB-248 and a root tag outside `ownedTags` of UI-WEB-410 included; the `<reason>` of every cause is that of UI-WEB-263) and `EMBED-UNPARSABLE <file>` (the file being rewritten cannot be parsed, or the build of its output fails with an unexpected error).
The instance named is left untouched with everything inside it; an `EMBED-UNPARSABLE` file is left whole. The output and the exit status are those of UI-WEB-153.

### UI-WEB-186 — For the parent-class rule an element owns the classes of UI-WEB-74 and UI-WEB-101, and a screen or a layout owns the classes on the nodes of its own samples outside every instance
- **kind:** req
- **depends:** UI-STR-1, UI-WEB-74, UI-WEB-101, UI-WEB-121, UI-WEB-179

A screen and a layout are not elements (UI-STR-1), so UI-WEB-74 gives them no classes; for the parent-class rule of UI-WEB-179 each owns the class names on the nodes of its own state samples that have no instance as ancestor-or-self. For an element the owned classes are those of UI-WEB-74 and UI-WEB-101, so the two rules give the same answer for an element.
This ownership is read only by the instance check. It adds no finding to the class-ownership check and leaves UI-WEB-121 as it is: the stylesheet of a screen or a layout still has no owner. A class owned by the parent and by X is owned by X, so a parent class never names a class that X owns.

### UI-WEB-187 — A parent class that the parent does not own or X owns is `EMBED-FOREIGN-CLASS`, and a class on the root that X's sample lacks and `data-ds-class` omits is `EMBED-STRAY-CLASS`
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-176, UI-WEB-178, UI-WEB-179, UI-WEB-186

`EMBED-FOREIGN-CLASS <file>:<line> <ID> <state> <class>` is a class of `data-ds-class` owned by X, by a third element or by nobody (UI-WEB-186). `EMBED-STRAY-CLASS <file>:<line> <ID> <state> <class>` is a class in the `class` of the instance root that the root of the sample of X (UI-WEB-178) does not carry and `data-ds-class` does not list.
The instance named is left untouched with everything inside it, so a class is never dropped by a rewrite; the output and the exit status are those of UI-WEB-153.

### UI-WEB-188 — A failure inside the sample of a nested element is reported at the instance being judged, as `EMBED-SOURCE-UNPARSABLE` naming the sample of its own element, or as `EMBED-CYCLE`
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-180, UI-WEB-182, UI-WEB-263

When expanding an instance of X needs the sample of an element that X's sample embeds (UI-WEB-177) and that sample is missing, cannot be parsed or breaks the mark rules, the finding is `EMBED-SOURCE-UNPARSABLE` at the instance being judged, and its `<sample>` is the sample of X, not the nested one, while its `<reason>` is that of the nested sample (UI-WEB-263). A cycle met on the way is `EMBED-CYCLE` at that same instance (UI-WEB-180).

### UI-WEB-189 — A text entry listed on two elements of an instance is `EMBED-NO-TARGET`, and a slot filled on two elements is `EMBED-NO-SLOT`
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-181

An instance that lists the same `data-ds-text` entry on two elements has no single place for the value (UI-WEB-176), and an instance that carries `data-ds-slot` with the same name on two elements fills one slot twice. The first is `EMBED-NO-TARGET <file>:<line> <ID> <state> <entry>`, the second `EMBED-NO-SLOT <file>:<line> <ID> <state> <slot>` (UI-WEB-181), the instance left untouched.

### UI-WEB-190 — A slot fill is opaque to the instance that is filled: a mark inside it belongs to the instances nested in it, and `check` and `refresh` judge those instances
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-161, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-180, UI-WEB-247, UI-WEB-471, UI-WEB-472, UI-WEB-485, UI-WEB-486, UI-WEB-493

A `data-ds-text`, `data-ds-slot` or `data-ds-attr` inside the fill of a slot belongs to the nearest `data-ds` ancestor-or-self, which is an instance nested in the fill (UI-WEB-174), so the instance holding the fill neither reads it as an override or a fill of its own nor reports it. The fill stays the content of whoever wrote it: `check` and `refresh` descend into it and judge each marked instance in it as one outside any fill (UI-WEB-161, UI-WEB-150), and the markup of the fill around those instances is never rewritten. The fill of a node slot, and its default node, are such a fill (UI-WEB-485, UI-WEB-486). In an own fill of the sample of X a text entry and an owned attribute are marks of X as well (UI-WEB-471, UI-WEB-472), and so is a node slot on the root of a nested instance (UI-WEB-493).

### UI-WEB-191 — The expanded markup of one instance is bounded at 1048576 characters, and an instance past the bound is `EMBED-TOO-LARGE`
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-180, UI-WEB-182, UI-WEB-188

The markup of one instance, as UTF-16 code units, is at most 1048576: exactly 1048576 is allowed, 1048577 is not. The size is checked on the running size before anything is built, on the expansion as read (UI-WEB-177), and on the text that would be written after the fills are refreshed. Past it the instance is `EMBED-TOO-LARGE <file>:<line> <ID> <state>` (UI-WEB-182), left untouched, and nothing is written for it.
A nested sample that is too large makes the instance that embeds it too large, reported at the instance being judged as UI-WEB-188 reports a failed nested sample. A cycle (UI-WEB-180) takes priority over the bound.

### UI-WEB-183 — The marks of an instance are attributes that no stylesheet and no screenshot reads, so a sample is rendered and shot as it is written
- **kind:** info
- **depends:** UI-WEB-25, UI-WEB-27, UI-WEB-173, UI-WEB-248, UI-WEB-261

`data-ds-state`, `data-ds-text`, `data-ds-slot`, `data-ds-class` and `data-ds-attr` are plain attributes of the markup, and an attribute that an instance owns is one that no stylesheet reads for its element (UI-WEB-248, UI-WEB-261). The baselines come from the Designer's samples as written (UI-WEB-25) and the captured region starts from the first element tagged with the element ID (UI-WEB-27), instance marks or none, so an instance changes nothing about how a sample is taken as a baseline.

### UI-WEB-184 — `refresh` and `check` read samples and the palette, and the element stylesheets only for a declared owned attribute: no Storybook, no browser, no framework module, and no option or key for them
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-WEB-3, UI-WEB-150, UI-WEB-154, UI-WEB-161, UI-WEB-162, UI-WEB-249, UI-WEB-370

The two commands read the sample files, every state sample of every palette element included whether or not an instance reaches it (UI-WEB-370), and the palette specs (UI-PAL-6, UI-PAL-9) and nothing else, but the element stylesheets that UI-WEB-249 names, read only when a sample declares an owned attribute: no built Storybook, no headless browser, no story, no module of a framework layer. The sample of an element is the only source of its instances, so the code and the stories take no part in what a sample embeds.
`--storybook` and `--adopt-state` are no options of either command (UI-WEB-154, UI-WEB-162), and `embedCleanup` is no key of the config: a leftover `embedCleanup` in `.claude/ui-web.json` is an unknown key, a usage error that exits 2 naming the key (UI-WEB-3).

### UI-WEB-185 — An instance holds no condition, loop, expression or inclusion
- **kind:** req
- **depends:** UI-WEB-173, UI-WEB-176, UI-WEB-251, UI-WEB-397

The marks and the values of an instance (UI-WEB-176) name places and give texts, classes and content; no attribute or text means a condition, a loop, a computed value or the inclusion of another file, and the commands evaluate none. An attribute outside those of UI-WEB-176 and UI-WEB-397 and not owned by the instance (UI-WEB-251) is plain markup, copied as written and read by nothing.

### UI-WEB-330 — A text or slot mark inside a nested instance, or inside an unmarked copy, in the sample of X is a mark of X, and a fill stays opaque
- **kind:** req
- **depends:** UI-WEB-74, UI-WEB-152, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-180, UI-WEB-190, UI-WEB-335, UI-WEB-338, UI-WEB-398, UI-WEB-405, UI-WEB-430, UI-WEB-471, UI-WEB-472, UI-WEB-485, UI-WEB-656

A `data-ds-text` entry or a `data-ds-slot` name written in the sample of X on a node whose nearest `data-ds` ancestor-or-self is a nested root (an instance of another element, or an unmarked copy of one, UI-WEB-152) is a mark of X when no slot fill and no inline text (UI-WEB-656) lies between the node and that root, the slot name is not listed in `data-ds-closed-slot` on the node (UI-WEB-398) and the name is recorded by one passed-through node only and not marked on X's own markup (UI-WEB-335, UI-WEB-338): it names that node as a place of X, exactly as UI-WEB-174 and UI-WEB-175 name a node of X's own markup, and the entry syntax, the text-only rule and the once-per-name rule are theirs. It is read in every state sample of X. A `data-ds-slot` on the root itself that the nested element does not mark is a node slot (UI-WEB-485). A node inside a fill is told by UI-WEB-405, and a node inside the fill of a closed slot by UI-WEB-430. A text entry inside an own fill is told by UI-WEB-472.

### UI-WEB-405 — A node inside a fill keeps belonging to the nearest instance of the fill, and the slot element is no part of its fill
- **kind:** req
- **depends:** UI-WEB-190, UI-WEB-330, UI-WEB-430, UI-WEB-472

A node inside a fill, whether the fill of an instance nested in X or of an instance nested in that fill, keeps belonging to the nearest instance of the fill (UI-WEB-190). The node that carries `data-ds-slot` is the slot element and is no part of the fill: its content is what the nested instance fills there. In the fill of a closed slot and in any own fill the marks of the nested instances are marks of X (UI-WEB-430, UI-WEB-472).

### UI-WEB-331 — A nested instance's own record of an entry or a fill at a node is the mark of X at that node, under the same name
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-181, UI-WEB-330, UI-WEB-398, UI-WEB-430, UI-WEB-485

On a node inside an instance of Y nested in the sample of X, `data-ds-text` and `data-ds-slot` do two jobs at once: they are the record of that instance (UI-WEB-176) and they are the marks of X at that node (UI-WEB-330). An entry is the name that Y's sample marks there and X reuses it, so X exposes the place under the name Y gave it, and the text or the content that the sample of X holds there is X's default for it.
An entry or a slot of such a node that Y's sample does not mark at that place, but for a slot name on the nested root (UI-WEB-485), is still `EMBED-NO-TARGET` or `EMBED-NO-SLOT` at the nested instance (UI-WEB-181), and no mark of X: a name cannot be exposed from a place that Y does not mark. A place that the nested instance neither overrides nor fills carries no record, so it is no mark of X. A slot that the sample of X lists in `data-ds-closed-slot` at that node is no mark of X either (UI-WEB-398), and the records inside its fill are marks of X (UI-WEB-430).

### UI-WEB-332 — An instance of X carries its own text or fill at a passed-through place, and it wins over the sample of X, which wins over the default of the nested element
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-180, UI-WEB-330, UI-WEB-331

The expansion of an instance of X (UI-WEB-177) writes at a passed-through place (UI-WEB-330) the text or the content that the instance gives for it; where the instance lists no such entry or slot at that node, it writes what the sample of X holds there, and that already shows over the default of Y's own sample, because the nested instance of X's sample records its override or fill (UI-WEB-331). The mark stays on the node in the expansion, never removed, because the nested instance needs it as its record.
A nested instance inside the expansion is expanded by its own element with those values as its overrides and fills, so Y's default shows at that place only when X's sample leaves it unmarked.

### UI-WEB-333 — `check` and `refresh` guard a passed-through place like any other mark: a missing record is drift, and `refresh` keeps the instance's own text and fill
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-176, UI-WEB-190, UI-WEB-332, UI-WEB-390

An instance of X that carries the entry or the slot at a passed-through node keeps its own text or fill on every `refresh`, with the record, and a second run changes nothing (UI-WEB-155). An instance that lacks the record at that node, or whose node differs from the sample of X in anything else, is drift (UI-WEB-161), and `refresh` writes the expansion of UI-WEB-332 over it.
The record makes the text or the content at that place the instance's own, so a change of the default that the sample of X holds there is no drift for an instance that carries the record. When the sample of X changes the markup around a passed-through place, or the mark itself, an instance of X whose bytes differ from the new expansion is drift; the nested instances in a fill of such an instance are judged on their own, as UI-WEB-190 says.
No instance is judged for which state it names at a passed-through place, so two states of X that differ only there are reported on their samples (UI-WEB-390).

### UI-WEB-334 — A passed-through mark in an unmarked copy is honoured, and a copy with no `data-ds-state` under it no longer makes the source `EMBED-SOURCE-UNPARSABLE`
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-177, UI-WEB-182, UI-WEB-188, UI-WEB-330

An unmarked copy in the sample of X (an element tagged with `data-ds` and no `data-ds-state`) is plain markup for the expansion of X (UI-WEB-177): no sample of its element is read for it, and the marks inside it that no fill separates from it are marks of X (UI-WEB-330), with the text or the content written there as the default. A sample whose marked place lies inside such a copy is a usable source, so an instance of X is not `EMBED-SOURCE-UNPARSABLE` for it (UI-WEB-182, UI-WEB-188).
An unmarked copy that holds no mark of X behaves as before: the marked instances inside it are judged on their own (UI-WEB-152) and the copy itself is left as it is.

### UI-WEB-335 — A name recorded by exactly one passed-through node of the sample of X is a mark of X; a name recorded by several is no mark, and those nested instances keep their own overrides
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-181, UI-WEB-189, UI-WEB-330, UI-WEB-338, UI-WEB-398, UI-WEB-406, UI-WEB-431

A text entry or a slot name that the records of nested instances and the marks inside unmarked copies in one state sample of X write on exactly one passed-through node, a slot listed in `data-ds-closed-slot` and a node inside a closed fill not counted (UI-WEB-398, UI-WEB-431), is a mark of X (UI-WEB-330), unless X marks the same name on its own markup (UI-WEB-338). When two or more passed-through nodes of that state sample write the same name, the name is no mark of X and no finding: each of those nested instances keeps its record as its own override or fill, as before UI-WEB-330, so a sample with two nested instances that override the same entry stays a usable source.
What an instance of X lists at a name that is no mark of X is told by UI-WEB-406.

### UI-WEB-406 — An instance of X that lists a duplicated name, a name on two nodes or a name the sample does not mark is `EMBED-NO-TARGET` or `EMBED-NO-SLOT`
- **kind:** req
- **depends:** UI-WEB-181, UI-WEB-189, UI-WEB-335

An instance of X that lists such a duplicated name, or one that lists a name on two nodes, has no single place for it: `EMBED-NO-TARGET` for a text entry, `EMBED-NO-SLOT` for a slot (UI-WEB-189, UI-WEB-181). An entry of an instance of X that the sample of X does not mark, on a passed-through node or on any other, is `EMBED-NO-TARGET`, and a fill of a slot it does not mark is `EMBED-NO-SLOT` (UI-WEB-181).

### UI-WEB-336 — The text-only rule and the attribute rule of a text entry hold at a passed-through place as in the markup of X
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-182, UI-WEB-330, UI-WEB-331, UI-WEB-464, UI-WEB-662

A `<name>` entry on a passed-through node needs an element that holds text only, with no child element and no slot mark, as the entry of UI-WEB-174 does in X's own markup, unless UI-WEB-662 lets it hold phrasing content, and a `<name>@<attr>` entry needs one of the five attributes of UI-WEB-174, which the node may lack (UI-WEB-464). The node is the one that the expansion of Y gave the instance, as written in the sample of X. A sample that breaks the rule is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182).

### UI-WEB-337 — An owned attribute declared with `data-ds-attr` is never passed through a nested root that lies inside the fill of a slot that is a mark of X
- **kind:** req
- **depends:** UI-WEB-190, UI-WEB-247, UI-WEB-251, UI-WEB-330, UI-WEB-412, UI-WEB-430, UI-WEB-448, UI-WEB-453, UI-WEB-456, UI-WEB-472

A `data-ds-attr` on a node inside a nested instance in the sample of X is the record of that instance and a declaration of Y alone (UI-WEB-247, UI-WEB-251), and a declaration does not pass through a node that belongs to the nearest instance of the fill of a slot that is a mark of X: an instance of X cannot carry an owned attribute of a node inside such a fill (UI-WEB-190, UI-WEB-456). Inside an own fill it is a mark of X (UI-WEB-472). Outside every fill it passes through as UI-WEB-453 says, and inside a closed fill as UI-WEB-430 says, besides the `data-ds-text` and `data-ds-slot` of UI-WEB-330 and the owned root tag of UI-WEB-412, which passes through inside a closed fill too (UI-WEB-448).

### UI-WEB-338 — A name that X marks on a node of its own markup stays X's own mark, and a nested record of the same name is no mark of X and keeps its own override
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-330, UI-WEB-335, UI-WEB-431

When a text entry or a slot name stands on a node of X's own markup in a state sample (UI-WEB-174, UI-WEB-175), a passed-through node that records the same name (UI-WEB-335), one or several, is no mark of X: the own mark wins, each such nested instance keeps its record as its own override or fill exactly as before UI-WEB-330, and there is no finding, so a sample with an own mark `label` and one nested instance that overrides `label` stays a usable source.
The marks of X in a state sample are therefore its own marks, plus the names that exactly one passed-through node records and that X's own markup does not mark. An instance of X that lists a name at a passed-through node that is no mark of X is `EMBED-NO-TARGET` or `EMBED-NO-SLOT` (UI-WEB-335). A node inside a closed fill is outside this rule (UI-WEB-431).

### UI-WEB-339 — A record lost on a passed-through slot makes the instance drift, and the nested records in the content left there are never read as overrides of X
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-176, UI-WEB-330, UI-WEB-333

When an instance of X lacks the `data-ds-slot` record at a passed-through slot node (UI-WEB-333) and the content between its tags holds nested records of its own, the instance is drift (UI-WEB-161) and `refresh` writes the expansion over it, the content of the sample of X at that place included. The records in that content are no overrides of X and give no `EMBED-NO-TARGET` or `EMBED-NO-SLOT`: the content of a place that the sample of X marks as a slot is a fill whether or not the record is there (UI-WEB-330, UI-WEB-176).
