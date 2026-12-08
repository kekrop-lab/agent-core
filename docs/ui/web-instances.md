### UI-WEB-173 — An embedded copy of element X in the state S, or in a combination of states, is an instance of the sample of X for S, recorded by attributes in plain HTML
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-WEB-27, UI-WEB-152, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-177, UI-WEB-179, UI-WEB-221, UI-WEB-247, UI-WEB-251

A copy of element X in the sample of another entity is an instance of X for the state S that its `data-ds-state` names (UI-WEB-152): the sample of X for S (UI-PAL-6, UI-PAL-9), from its first element tagged with X on (UI-WEB-27), with what the instance says applied. When `data-ds-state` names several states, the sample is their composition (UI-WEB-221). The sample file holds the expanded markup as plain static HTML, so it opens from `file://` and is rendered as every sample is.
An instance says five things and nothing more: the element and the state; text overrides (UI-WEB-174); the content of named slots (UI-WEB-175); extra classes on its root from the parent (UI-WEB-179); the attributes that the sample declares as its own (UI-WEB-247, UI-WEB-251). The attributes that record them are those of UI-WEB-176.

### UI-WEB-174 — The sample of X marks the texts an instance may override with `data-ds-text`, and an entry names a text content or one text-valued attribute
- **kind:** req
- **depends:** UI-WEB-74, UI-WEB-175, UI-WEB-182

`data-ds-text` holds space-separated entries: `<name>` is the text content of its element, `<name>@<attr>` the value of its attribute `<attr>`, `<attr>` being one of `value`, `placeholder`, `aria-label`, `title`, `alt`. A name is lower-case letters, digits and `-`, starting with a letter, and an entry occurs once among the marks of X. An attribute is the place of one entry only: two entries naming the same `<attr>` (`a@title b@title`) break the rule, while a `<name>` entry and a `<name>@<attr>` entry never clash.
A mark belongs to the element whose root is its nearest `data-ds` ancestor-or-self, as UI-WEB-74 reads a class, so a mark inside an instance in the sample of X belongs to that instance and not to X. An element with a `<name>` entry holds text only, with no child element and no slot mark; an element with `<name>@<attr>` already has that attribute. A sample that breaks one of these rules cannot be a source (UI-WEB-182).
### UI-WEB-175 — The sample of X marks the slots an instance may fill with `data-ds-slot="<name>"`, and the markup inside the marked element is the default content
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-182

`data-ds-slot` holds one name, written as the names of UI-WEB-174, on an element that has an end tag; the markup between its start and end tags in the sample of X is the default content of the slot and may be empty. The element may be the root of the sample. A slot name occurs once among the marks that belong to X (UI-WEB-174).
An element is no slot until the sample of its element marks it: a container element has to mark its slots before an instance of it can carry content, and an instance fills only a slot that the sample marks (UI-WEB-182).

### UI-WEB-176 — An instance records its overrides, fills, parent classes and owned attributes with `data-ds-text`, `data-ds-slot`, `data-ds-class` and `data-ds-attr`, and nothing else
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-179, UI-WEB-251

On an element of the instance whose nearest `data-ds` ancestor-or-self is the instance root, `data-ds-text` lists exactly the entries overridden there (UI-WEB-174), and the text or the attribute value stands where the sample of X holds the default one, as written, never decoded. `data-ds-slot="<name>"` marks a filled slot, and the markup inside the element is the fill: possibly empty, possibly holding instances.
`data-ds-class` on the root of the instance lists the parent's classes (UI-WEB-179). `data-ds-attr` on an element lists the owned attributes that it carries (UI-WEB-251). An entry or a slot that is not named here is not overridden or filled, so it takes the default of the sample of X at every rewrite.

### UI-WEB-177 — The expansion of an instance is the markup of the root element of the sample of X, resolved, with the overrides, fills and parent classes applied
- **kind:** req
- **depends:** UI-WEB-27, UI-WEB-176, UI-WEB-178, UI-WEB-179, UI-WEB-180, UI-WEB-221, UI-WEB-252

The expansion is the markup of the first element tagged with X in the sample of X for S (the composition of UI-WEB-221 for several states), from its start tag to its end tag, byte for byte, with these changes: each instance inside it replaced by its own expansion (UI-WEB-180); each overridden value written at the place its entry marks; each filled slot's content replaced by the fill, whose instances are expanded in turn; the owned attributes written as UI-WEB-252 says, the sample's own value of an owned attribute never; every mark of X that is neither overridden nor filled removed with the whitespace before it; the start tag of the root as UI-WEB-178 says.
Indentation and line breaks stay as the sample of X has them. A value is written verbatim, so the expansion is a pure function of the samples and the instance.

### UI-WEB-178 — The start tag of an expansion keeps the attributes of the sample's root in order, and its class list, state and records are written in a fixed order
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-177, UI-WEB-179, UI-WEB-219, UI-WEB-221, UI-WEB-252

The start tag keeps the attributes of the root of the sample of X, in order and as written (those of the composition for several states, UI-WEB-221), with `data-ds-state`, `data-ds-class`, `data-ds-text`, `data-ds-attr` and `data-ds-slot` of the sample dropped. The `class` value is the one written there, then a space and each parent class, separated by one space; with parent classes and no `class`, the attribute is added after the last one.
Then, each only when it has a value and written as ` <name>="<value>"` with double quotes, in this order: `data-ds-state` with the state, or the names of the states in the order of UI-WEB-219, `data-ds-class` with the parent classes, `data-ds-text` with the overridden entries of the root itself, `data-ds-slot` with the name when the root is a filled slot.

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
- **depends:** UI-WEB-153, UI-WEB-174, UI-WEB-175, UI-WEB-180, UI-WEB-181, UI-WEB-191, UI-WEB-240, UI-WEB-247, UI-WEB-248, UI-WEB-263

`EMBED-CYCLE <file>:<line> <ID> <state>` (UI-WEB-180), `EMBED-TOO-DEEP <file>:<line> <ID> <state>` (the nesting cap of UI-WEB-180 is passed), `EMBED-TOO-LARGE <file>:<line> <ID> <state>` (the size bound of UI-WEB-191 or the pairing bound of UI-WEB-240 is passed), `EMBED-SOURCE-UNPARSABLE <file>:<line> <ID> <state> <sample> <reason>` (the sample that the state of X points to is missing, cannot be parsed or breaks the mark rules of UI-WEB-174, UI-WEB-175 and UI-WEB-247, two entries on one attribute and a declaration refused by UI-WEB-248 included; the `<reason>` of every cause is that of UI-WEB-263) and `EMBED-UNPARSABLE <file>` (the file being rewritten cannot be parsed, or the build of its output fails with an unexpected error).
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

### UI-WEB-190 — A slot fill is opaque: a mark inside it belongs to the instances nested in it and never to the instance that is filled
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-180, UI-WEB-247

A `data-ds-text`, `data-ds-slot` or `data-ds-attr` inside the fill of a slot belongs to the nearest `data-ds` ancestor-or-self, which is an instance nested in the fill (UI-WEB-174), so the instance holding the fill neither reads it as an override or a fill of its own nor reports it.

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
- **depends:** UI-PAL-6, UI-PAL-9, UI-WEB-3, UI-WEB-150, UI-WEB-154, UI-WEB-161, UI-WEB-162, UI-WEB-249

The two commands read the sample files and the palette specs (UI-PAL-6, UI-PAL-9) and nothing else, but the element stylesheets that UI-WEB-249 names, read only when a sample declares an owned attribute: no built Storybook, no headless browser, no story, no module of a framework layer. The sample of an element is the only source of its instances, so the code and the stories take no part in what a sample embeds.
`--storybook` and `--adopt-state` are no options of either command (UI-WEB-154, UI-WEB-162), and `embedCleanup` is no key of the config: a leftover `embedCleanup` in `.claude/ui-web.json` is an unknown key, a usage error that exits 2 naming the key (UI-WEB-3).

### UI-WEB-185 — An instance holds no condition, loop, expression or inclusion
- **kind:** req
- **depends:** UI-WEB-173, UI-WEB-176, UI-WEB-251

The marks and the values of an instance (UI-WEB-176) name places and give texts, classes and content; no attribute or text means a condition, a loop, a computed value or the inclusion of another file, and the commands evaluate none. An attribute outside those of UI-WEB-176 and not owned by the instance (UI-WEB-251) is plain markup, copied as written and read by nothing.
