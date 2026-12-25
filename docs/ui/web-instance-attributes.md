### UI-WEB-247 — The sample of X declares the attributes an instance owns with `data-ds-attr`, and an entry is the name of an attribute of its element
- **kind:** req
- **depends:** UI-WEB-74, UI-WEB-174, UI-WEB-182, UI-WEB-248, UI-WEB-337, UI-WEB-370, UI-WEB-430, UI-WEB-453, UI-WEB-603

`data-ds-attr` holds space-separated attribute names: the attributes that an instance of X owns on that element, whatever the sample writes there. A name is lower-case letters, digits and `-`, starting with a letter, and occurs once in one declaration; the same name may be declared on several elements. The allowed set is what the samples and specs declare, and the tool holds no list of names.
The mark belongs to the element whose root is its nearest `data-ds` ancestor-or-self, and a declaration inside an instance in the sample of X is a declaration of the nested element, though the attributes it records are places of X (UI-WEB-453, UI-WEB-430), none inside an open fill (UI-WEB-337). Where it is declared is told by UI-WEB-603. A sample whose declaration breaks one of these rules, or is refused by UI-WEB-248, cannot be a source (UI-WEB-182), and a declaration refused by UI-WEB-248 is reported even when no instance reads the sample (UI-WEB-370).

### UI-WEB-248 — A declaration of `class`, `style` that UI-WEB-380 does not admit, `hidden`, a `data-ds` attribute, a text-valued attribute or an attribute that a stylesheet reads for the element is refused as `EMBED-SOURCE-UNPARSABLE`
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-182, UI-WEB-205, UI-WEB-247, UI-WEB-249, UI-WEB-250, UI-WEB-261, UI-WEB-262, UI-WEB-263, UI-WEB-370, UI-WEB-371, UI-WEB-380, UI-WEB-387, UI-WEB-603, UI-WEB-606, UI-WEB-608

A declared name is refused when it is `class` or `hidden`; when it is `style` and UI-WEB-380 does not admit it; when it is `data-ds` or starts with `data-ds-`; when it is one of the five attributes of an entry of UI-WEB-174 (`value`, `placeholder`, `aria-label`, `title`, `alt`); or when an attribute selector or an `attr()` of the stylesheets of UI-WEB-249 reads it, as UI-WEB-250 defines a read, and the read blocks it for the element of the sample, as UI-WEB-261 decides. Names are compared without letter case. A sample is judged with no instance (UI-WEB-370, UI-WEB-371). A name of `ownedAttributes` (UI-WEB-603) is refused for the same causes, judged for the root of the samples of its element, with the finding of UI-WEB-606. What follows from a refusal is told by UI-WEB-387 and UI-WEB-608.

### UI-WEB-470 — An optional text-valued attribute is a text mark, never an owned attribute: `hidden` and a text-valued attribute in `data-ds-attr` stay refused
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-248, UI-WEB-464

Marking a text-valued attribute that the sample lacks with `<name>@<attr>` (UI-WEB-464) changes nothing in UI-WEB-248. A `data-ds-attr` that declares `hidden`, or one of `value`, `placeholder`, `aria-label`, `title`, `alt`, is refused as `EMBED-SOURCE-UNPARSABLE` as UI-WEB-248 says, whether or not the same element holds an optional entry for that attribute, and `hidden` stays a state of the element: no text entry names it, since it is none of the five attributes of UI-WEB-174.

### UI-WEB-249 — The stylesheets read for the refusal are the `.css` files behind the `styles` of every palette element, and only when a sample holds a declaration or a spec holds `ownedAttributes`
- **kind:** req
- **depends:** UI-PAL-9, UI-PAL-11, UI-PAL-40, UI-WEB-72, UI-WEB-73, UI-WEB-78, UI-WEB-184, UI-WEB-248, UI-WEB-261

The files read are those that the `styles` pointers (UI-PAL-9) of the resolved spec (UI-PAL-11) of every element of the palette name, a pointer to a file that is not `.css` left out, as UI-WEB-78 leaves it. The `.inline.css` copies are not read, being generated from the same files (UI-WEB-72), and nor are the global stylesheets (UI-WEB-73), a built Storybook or a browser (UI-WEB-184).
The files are read when a sample that the command reads holds a declaration or a spec of the palette holds `ownedAttributes` (UI-PAL-40), and not otherwise, so a project with neither reads no stylesheet. A pointer whose file cannot be read, or that the parser of a stylesheet rejects, leaves every declaration unverifiable: each is refused as UI-WEB-248 says, and none is accepted on a guess. The file of every element is read, whichever element the sample belongs to, since a read of one element's file can block a name for another (UI-WEB-261).

### UI-WEB-250 — A stylesheet reads an attribute when an attribute selector in it, or an `attr()` in a declaration value, at any depth, names it
- **kind:** req
- **depends:** UI-WEB-75, UI-WEB-248, UI-WEB-249, UI-WEB-259, UI-WEB-261

A selector is read in every rule of the stylesheet, inside `@media`, `@supports`, `@container` and `@scope` blocks and inside `:is()`, `:where()`, `:not()` and `:has()` too. An attribute selector names the attribute with `[<name>]` or with any operator (`[<name>=...]`, `~=`, `|=`, `^=`, `$=`, `*=`), a namespace prefix before the name ignored and the letter case of the name ignored.
An `attr(<name>)` function in the value of any declaration of any property (`content: attr(href)` included), at any depth, reads the attribute as well, since it changes the rendering; a type or a fallback inside `attr()` is not part of the name, and a namespace prefix and the letter case are ignored as for a selector. The prelude of an at-rule is read as UI-WEB-259 says. The elements for which a read blocks the name are those of UI-WEB-261. A string and a comment name no attribute. The class and the tag of a selector are the business of UI-WEB-75 and are not read here.

### UI-WEB-251 — An owned attribute belongs to the instance entirely: the expansion takes neither its presence nor its value from the sample, and the instance records the ones it carries
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-176, UI-WEB-177, UI-WEB-247

What the sample of X writes for a declared attribute, a value or no attribute, is no default: the expansion keeps the attribute of the instance as written, or leaves it out when the instance has none, so an attribute that is absent by default needs no syntax. The instance carries only the owned attributes that it lists.
The instance lists the owned attributes that it carries on an element in `data-ds-attr` on that element, as `data-ds-text` lists its overrides (UI-WEB-176): exactly those names, space apart, in the order of the declaration. An owned attribute that the instance writes and does not list is not carried, as an entry that is not named is not overridden (UI-WEB-176), so a rewrite drops it and `check` reports the instance as drift (UI-WEB-161).

### UI-WEB-252 — A carried owned attribute is written as the instance has it, at the place of the sample's own attribute or else after the record, and the record keeps the place of the mark
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-177, UI-WEB-251, UI-WEB-257

An owned attribute that the instance carries is written from the start of its name to the end of its value as the instance has it, quotes and letter case included, never decoded (UI-WEB-176). Where the sample has the attribute on that element, the written attribute stands at its place and replaces it; where the sample has none, it stands right after the `data-ds-attr` of the element, in the order of the declaration. An owned attribute that the instance does not carry is not written, the sample's own one included.
The `data-ds-attr` of an element of the instance keeps the place of the mark in the sample and lists the carried names, and is left out with the whitespace before it when the instance carries none (UI-WEB-177). The start tag of a root is placed as UI-WEB-257 says.

### UI-WEB-253 — A name listed in the `data-ds-attr` of an instance that the sample does not declare there, or that the element does not carry, is `EMBED-NO-TARGET`
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-181, UI-WEB-189, UI-WEB-247, UI-WEB-251, UI-WEB-252, UI-WEB-603

An element of the instance corresponds to the element of the sample of X at the same place in the expansion (UI-WEB-177). A listed name is `EMBED-NO-TARGET <file>:<line> <ID> <state> <entry>`, `<entry>` the name, when the sample does not declare it on that element, when that element of the instance has no such attribute written, or when the same name is listed twice on it (UI-WEB-181). The instance is left untouched with everything inside it.
So removing a declaration from the sample makes each instance that lists it a finding and never a silent loss of the attribute, unless the element is the root and the `ownedAttributes` of X lists the name (UI-WEB-603). A name declared on two elements and listed on both is no finding, though UI-WEB-189 makes a text entry listed on two elements one.

### UI-WEB-254 — A copy matches a state, or a set of states, also when it differs from the expansion at a declared attribute, by value or by presence
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-198, UI-WEB-205, UI-WEB-230, UI-WEB-244, UI-WEB-247, UI-WEB-251, UI-WEB-252

The copy may carry a declared attribute of an element with any value, or not carry it, whether the sample has the attribute there or not. An owned attribute of the copy stands where UI-WEB-252 puts it, in the order and the form compared as UI-WEB-194 compares attributes, and every other attribute is compared as before.
An attribute is a place that a mark makes free, so the copy is aligned for the inference of UI-WEB-198 and matches a set of UI-WEB-230 with it. An attribute that no sample declares and that the copy differs at is no such place: the copy is `CONVERT-UNMATCHED` with the place `attribute <name>` (UI-WEB-205). A change that a state makes at a declared attribute is not judged for a candidate (UI-WEB-244).

### UI-WEB-255 — `convert` writes the record of the owned attributes of a matched copy and never infers a declaration
- **kind:** req
- **depends:** UI-WEB-204, UI-WEB-205, UI-WEB-207, UI-WEB-247, UI-WEB-251, UI-WEB-252, UI-WEB-254

`convert` inserts into a matched copy a `data-ds-attr` on each element that carries owned attributes, listing them as UI-WEB-251 says, at the place of UI-WEB-252, with the whitespace that separates it; the owned attributes stay as the copy has them. It adds nothing to the sample of the element for an attribute, and prints no `CONVERT-MARK` line for one (UI-WEB-207).
Declaring an attribute instance-owned is the Designer's decision, made by hand in the sample. A copy that differs at an undeclared attribute stays unmatched (UI-WEB-254). A second `convert` finds the converted copy as an instance and changes nothing (UI-WEB-204).

### UI-WEB-256 — `refresh` keeps every owned attribute of an instance as written, a second `refresh` changes nothing, and `check` finds no drift at an owned attribute
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-162, UI-WEB-251, UI-WEB-252

An instance that differs from the expansion of the sample of its element only at its listed owned attributes (UI-WEB-251), by value or by presence, is rewritten in no byte by `refresh` (UI-WEB-155) and is no `EMBED-DRIFT` of `check` (UI-WEB-162), so the owned attributes of every instance are what the instance wrote.
When the rest of the instance is stale, `refresh` rewrites it and keeps the owned attributes as UI-WEB-252 places them; the second `refresh` of that file changes nothing (UI-WEB-155).

### UI-WEB-257 — In the start tag of a root the `data-ds-attr` follows the records of UI-WEB-178, then the carried owned attributes that the sample does not have there
- **kind:** req
- **depends:** UI-WEB-178, UI-WEB-251, UI-WEB-252, UI-WEB-255

The sample's own `data-ds-attr` is dropped from the root, as UI-WEB-178 drops its other marks. The attributes of the root that the sample has stay in their order, an owned attribute of them being written as UI-WEB-252 says (at its place, with the value of the instance, or left out), and the records follow in the order of UI-WEB-178: `data-ds-state`, `data-ds-class`, `data-ds-text`, `data-ds-slot`.
After them stands `data-ds-attr` with the owned attributes that the root carries, when it carries any, and after it each of those that the sample does not have on the root, in the order of the declaration. The result is what `convert` writes into a matched copy (UI-WEB-255), so a second `convert` and a second `refresh` change nothing.

### UI-WEB-453 — An owned attribute of a nested root outside every slot fill is an owned place of every instance of X
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-190, UI-WEB-247, UI-WEB-251, UI-WEB-252, UI-WEB-330, UI-WEB-337, UI-WEB-412, UI-WEB-430

When a state sample of X holds a nested root (an instance of another element, or an unmarked copy of one, UI-WEB-152) outside every slot fill, an owned attribute that the sample of X records in `data-ds-attr` on that root, or on a node inside it that its element declares owned, is an owned place of every instance of X, by value or by presence, as UI-WEB-430 makes it inside a closed fill. The nodes are the nested roots of UI-WEB-412, a nested root of a nested root included, and the nodes whose nearest `data-ds` ancestor-or-self is such a root.
The instance of X writes its own value at that node, or none, and the sample's value is no default (UI-WEB-251). It lists the names it carries in the `data-ds-attr` that the expansion writes on that node and writes the attribute where UI-WEB-252 puts it; no record of its own exists beyond that one. Each node is a place of its own, so one name on two nested roots is chosen independently, whether or not X declares `data-ds-attr` itself.

### UI-WEB-454 — `refresh` keeps an owned attribute of a nested root as the instance has it, a second `refresh` changes nothing, and `check` finds no drift there
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-251, UI-WEB-252, UI-WEB-253, UI-WEB-256, UI-WEB-453

The value or the absence that an instance of X has at an owned place of UI-WEB-453 is kept by `refresh` as written, quotes and letter case included (UI-WEB-252), a second `refresh` changes nothing, and `check` reports no drift at it (UI-WEB-256). An owned attribute that the instance writes there and does not list in the `data-ds-attr` of that node is not carried, so a rewrite drops it and `check` reports the instance as drift (UI-WEB-251, UI-WEB-161). A listed name that the sample of X no longer records on that node, or that the nested element does not write there, is `EMBED-NO-TARGET` with the name as `<entry>` (UI-WEB-253).

### UI-WEB-455 — `convert` matches a copy that differs from a state only at an owned attribute of a nested root, by value or by presence, and converts it carrying its own values
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-198, UI-WEB-230, UI-WEB-254, UI-WEB-255, UI-WEB-453

A copy of X that differs from the expansion of a state only at the owned places of UI-WEB-453, by value or by presence, matches that state, or a set of states, as UI-WEB-254 says for a declared attribute of X's own markup. It is converted into an instance that carries its own values there and lists the names it carries in the record of that node, as UI-WEB-255 writes the record; nothing is written into the sample. An attribute that no sample of the nested element declares owned, and that the copy differs at, is no such place: the copy is `CONVERT-UNMATCHED` with the place `attribute <name>`, as UI-WEB-254 says.

### UI-WEB-456 — Inside the fill of a slot that is a mark of X an owned attribute stays the nearest instance's, and the refusals of UI-WEB-248 judge the nested declaration as before
- **kind:** req
- **depends:** UI-WEB-190, UI-WEB-248, UI-WEB-337, UI-WEB-405, UI-WEB-453, UI-WEB-472

A node inside the fill of an open slot belongs to the nearest instance of the fill (UI-WEB-190), so an owned attribute written there is no place of X, as it was before UI-WEB-453; in an own fill it is a mark of X (UI-WEB-472). A nested root that stands inside such a fill, and every node in it, is told by UI-WEB-405 and no attribute of it passes through.
UI-WEB-248 judges the declaration of the nested element Y as before: a name it refuses, with the stylesheets that block it, is refused in the sample of Y, so a name that Y may not own is no place of X, and no sample or instance that was valid before UI-WEB-453 is refused because of it.

### UI-WEB-457 — The neutral form empties an owned attribute of a nested root as any owned place, so two states that differ only there are `EMBED-STATE-INDISTINCT`
- **kind:** req
- **depends:** UI-WEB-391, UI-WEB-396, UI-WEB-416, UI-WEB-433, UI-WEB-453, UI-WEB-611

The owned places of UI-WEB-453 are places that an instance of X owns, so the neutral form of UI-WEB-391 replaces the value of each by a placeholder at its own place in the start tag, value and presence being the instance's, as it does for an owned root tag of a nested root (UI-WEB-416) and for an owned attribute inside a closed fill (UI-WEB-433). Two state samples of X that differ only in the value or in the presence of such an attribute are therefore `EMBED-STATE-INDISTINCT`, though the same pair was a difference of the own markup of X before UI-WEB-453, and was distinct. Where both samples write such an attribute, its place in the start tag stays part of the comparison (UI-WEB-396, UI-WEB-611).

### UI-WEB-258 — A conflict at the declaration itself is cleared by nothing: two states that change `data-ds-attr` differently, or one that drops it while another changes it, are an `EMBED-STATE-CONFLICT`
- **kind:** req
- **depends:** UI-WEB-222, UI-WEB-223, UI-WEB-247

The mark `data-ds-attr` is an attribute of its element like any other in the composition (UI-WEB-222), so two states that set different values of it, or one that removes it while another changes it, conflict at `attribute <path> data-ds-attr`. The clearing of UI-WEB-223 is for the attributes that a declaration names, never for the declaration, so no override or fill of the instance clears this conflict, and the instance is left untouched with `EMBED-STATE-CONFLICT`, as for a text mark whose own mark differs between states.
Example: the base state declares `type`, the state `wide` declares `type data-testid` and the state `flat` has no declaration, so `wide flat` conflicts at the declaration. A conflict at an attribute that the declaration names is still cleared as UI-WEB-223 says, and the declaration that stands in a composition without a conflict is the one of UI-WEB-247.

### UI-WEB-259 — An attribute selector anywhere in the prelude of an at-rule, statement or block, reads the attribute
- **kind:** req
- **depends:** UI-WEB-248, UI-WEB-250, UI-WEB-261

The prelude of every at-rule is read for attribute selectors as the selector of a rule is (UI-WEB-250), whether the at-rule is a block or a statement ending in `;`. So `@custom-selector :--b [data-v=on], [data-w];` names `data-v` and `data-w`, and `@import url(x.css) supports(selector([data-i]));` names `data-i`, and a declaration of such a name is refused as UI-WEB-248 says. A name read in a prelude is blocked for every element (UI-WEB-261), the prelude of the `@scope` block of an element included.

### UI-WEB-260 — A conflict at an attribute is cleared only when the declaration of the composed result names it
- **kind:** req
- **depends:** UI-WEB-222, UI-WEB-223, UI-WEB-247, UI-WEB-251, UI-WEB-258

An attribute that the `data-ds-attr` of the composed result names on its element (UI-WEB-247) is a place that the instance owns, whether it carries it or not, since the expansion takes nothing of it from the sample (UI-WEB-251). A conflict (UI-WEB-222) at such an attribute is cleared as UI-WEB-223 clears it, with no finding and no warning.
A conflict at an attribute that the composed declaration lacks stays an `EMBED-STATE-CONFLICT`, however the samples of the states declare it: when one state drops the declaration that the base has and another keeps it, a conflict at an attribute that the base named is not cleared. A conflict at the declaration itself is that of UI-WEB-258.

### UI-WEB-261 — A read blocks a name for the elements that hold the stylesheet when it is local to the element's `@scope` block, and for every element otherwise
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-WEB-249, UI-WEB-250, UI-WEB-259, UI-WEB-265

A stylesheet belongs to the element E whose own `styles` name it and to every element that extends E, directly or transitively: the elements whose resolved `styles` hold the file. A read of it blocks the name for those elements only when it is local, and for every element otherwise.
Local: the read lies in the single top-level `@scope (...) to ([data-ds])` block, in a compound bound to the scope subtree (the subject, the compound holding `:scope` or `&`, or one between it and the subject), or it is an `attr()` in a declaration of a rule of that block.
Global: a read in a rule outside that block or in an `@scope` without the lower limit `to ([data-ds])`; in a compound left of `:scope` or `&` (`[data-open] :scope .part`); anywhere inside `:has()`, `:is()`, `:where()` or `:not()`, a `:not()` on the subject included; in the prelude of an at-rule (UI-WEB-259); or an `attr()` outside that block. Edge cases: UI-WEB-265.

### UI-WEB-262 — The refusal is computed for the element of the sample, names what blocks the name, and is never wider than the reads of the palette
- **kind:** req
- **depends:** UI-WEB-248, UI-WEB-250, UI-WEB-261, UI-WEB-263, UI-WEB-264

A name declared on the sample of X is refused as UI-WEB-248 says when UI-WEB-261 blocks it for X, and is accepted on X when it blocks it for X in no stylesheet, though a stylesheet of another element reads it locally. The refusal names each stylesheet and, for each, the selector, the at-rule prelude or the `attr()` declaration that blocks the name for X.
The set of names blocked for any element is never larger than the set of names that a stylesheet of the palette reads (UI-WEB-250): the refusal for an element is the palette-wide one narrowed, never widened.
The text that names the blocking stylesheets and reads is the `<reason>` of the `EMBED-SOURCE-UNPARSABLE` line that the refusal gives (UI-WEB-263, UI-WEB-264).

### UI-WEB-263 — Every `EMBED-SOURCE-UNPARSABLE` line ends with a `<reason>` that says in words why the sample is unusable, and `convert` gives its reason after `sample unusable:`
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-182, UI-WEB-188, UI-WEB-205, UI-WEB-241, UI-WEB-264, UI-WEB-266

`<reason>` is the rest of the line after `<sample>`: one non-empty text with no line break, given for every cause of UI-WEB-182 and UI-WEB-241, and the line is sorted whole in byte order, the reason included (UI-WEB-153). It is the same text for the same cause in `refresh` and `check`, and for a failure inside a nested sample it is the text of the nested sample's cause (UI-WEB-188).
The text says which cause it is, as UI-WEB-264 fixes it for each. `convert` prints `sample unusable: <reason>` (UI-WEB-205): for a cause that `refresh` finds too, with the text that `refresh` prints for that sample, and for a cause that only `convert` finds, with the text of UI-WEB-266.

### UI-WEB-264 — The `<reason>` begins `sample missing` or `sample unparsable`, or names the broken mark rule or the refused declaration with the stylesheets that block it
- **kind:** req
- **depends:** UI-WEB-214, UI-WEB-248, UI-WEB-249, UI-WEB-262, UI-WEB-263, UI-WEB-380, UI-WEB-382, UI-WEB-388, UI-WEB-410

A missing sample: the text begins `sample missing`, and for an element whose `base` names a state that its `states` lack (the case of an `extends` that names no element) it names the element and says it declares no sample for the state; a sample that cannot be parsed: `sample unparsable`. A broken mark rule: the text names the rule and the entry, slot or attribute that breaks it. A declaration refused by UI-WEB-248: the text names the attribute and the element and, for a read of a stylesheet, each blocking stylesheet with its selector, at-rule or `attr()` declaration (UI-WEB-262); for stylesheets that cannot be read (UI-WEB-249) it says so; for `class`, `hidden`, a `data-ds` or a text-valued attribute, or a `style` that UI-WEB-380 does not admit, it names the kind; the text for a `style` value is that of UI-WEB-382, and that for a root tag outside `ownedTags` is that of UI-WEB-410. The causes that the composition of several states adds are told by UI-WEB-388.

### UI-WEB-265 — A read in the `of` list of `:nth-child()` is local only for single compounds, and a `:scope` or `&` inside a pseudo-class argument bounds the reads to its left
- **kind:** req
- **depends:** UI-WEB-261

In `:nth-child(<n> of S)` and `:nth-last-child(<n> of S)` a read inside S is local, since S concerns the subject itself, only when every selector of S is a single compound with no combinator. When any selector of S holds a combinator, every read inside S is global (UI-WEB-261): `.x:nth-child(1 of [a] .y)` reads `a` globally, `.x:nth-child(2n of [a])` reads it locally.
A selector that holds `:scope` or `&` anywhere, inside the argument of `:is()`, `:where()`, `:not()` or `:has()` included, is not implicitly scoped: every compound to the left of the compound that holds it is global, as for a `:scope` or `&` written at the top level. So `[a] :is(:scope) .x` reads `a` globally.

### UI-WEB-266 — A cause that only `convert` finds gives its own reason: an element with no end tag, a file that cannot be parsed, a nesting past the bound
- **kind:** req
- **depends:** UI-WEB-205, UI-WEB-214, UI-WEB-263, UI-WEB-264

`refresh` and `check` have no counterpart of these three, so their `<reason>` after `sample unusable:` is not a text that `refresh` prints, and each is specified by content. A sample with an element that no end tag closes: the text begins `sample unparsable` and says that an element of the sample has no end tag. A sample file that `convert` could not parse and reports as `EMBED-UNPARSABLE`: the text begins `sample unparsable` and names that file.
A sample whose elements nest past the bound of UI-WEB-214: the text says that the elements of the sample nest more than 500 levels, past the bound of the walk. Every other cause of a sample unusable for `convert` has the text of UI-WEB-264, the one `refresh` prints.
A copy has one reason. When a sample file cannot be read, the reason is the text of UI-WEB-264; otherwise, when `convert` reports the file as `EMBED-UNPARSABLE`, it is the text of the file, even when an instance in that file fails too; otherwise it is the failure of the instance.

### UI-WEB-370 — `check` judges the `data-ds-attr` declarations of every state sample of every palette element, whether or not an instance uses that element or state
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-PAL-11, UI-WEB-182, UI-WEB-247, UI-WEB-248, UI-WEB-249, UI-WEB-607

The samples judged are those that the `sample` pointers (UI-PAL-9) of the resolved states (UI-PAL-11) of every element of the palette name, as UI-PAL-6 reads them, each for the declarations that belong to the element of the sample (UI-WEB-247): a declaration inside an instance in the sample belongs to that instance and is judged with that instance's own element. Each name of such a declaration is judged by UI-WEB-248, so a name refused there is refused here for the same cause, with the same `<reason>`.
The judgement needs no instance: an element that no sample embeds and a state that no instance names are judged as any other. A sample file whose bytes contain no `data-ds-attr` is not judged and reads no stylesheet (UI-WEB-249), save as UI-WEB-607 says. A missing or unparsable sample, and a declaration that breaks UI-WEB-247 without being refused by UI-WEB-248, are no findings of this judgement; an instance that reads the sample finds them (UI-WEB-182).

### UI-WEB-371 — A refused declaration in a sample is `EMBED-SOURCE-UNPARSABLE` at the sample's own file and line, and it fails the run without counting in the summary
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-162, UI-WEB-182, UI-WEB-226, UI-WEB-263, UI-WEB-264, UI-WEB-370

The line is `EMBED-SOURCE-UNPARSABLE <file>:<line> <ID> <state> <sample> <reason>` of UI-WEB-182: `<file>` is the sample file, `<line>` the line of the start tag of the element that carries the first refused declaration of that sample in document order, `<ID>` the element of the sample, `<state>` the state whose `sample` pointer names it, `<sample>` that sample as UI-WEB-226 names it, and `<reason>` the text of UI-WEB-263 and UI-WEB-264 for the refused declaration. One line is printed for each state whose sample holds a refused declaration, so two states that name one file print two.
The line sorts with the other findings (UI-WEB-162) and is a finding like them: exit status 1, and no `ui-web-embed: OK` line. The OK line counts nothing for samples: `<K>` is the instances compared and `<S>` those skipped (UI-WEB-162), a sample judged clean is in neither. An instance that reaches the same sample prints its own line at the instance (UI-WEB-182) as well, and the two are not merged.

### UI-WEB-372 — `--elements` and `--only` narrow the instances `check` judges and never the declarations of the samples
- **kind:** req
- **depends:** UI-WEB-154, UI-WEB-162, UI-WEB-163, UI-WEB-164, UI-WEB-169, UI-WEB-370, UI-WEB-371

A run with `--elements <file>` or `--only <ID>[:<state>]` still judges the declarations of every state sample of every palette element (UI-WEB-370), because a change to one element's stylesheet can newly block a name that another element's sample declares, so no element is skipped for being unlisted. An element or state named by either option that the palette lacks is exit 2 as before (UI-WEB-154, UI-WEB-162).
`--release` changes nothing here: the finding of UI-WEB-371 is the same with and without it, since it is no drift of an instance and no debt of an older version (UI-WEB-164).

### UI-WEB-373 — `refresh` reports the same finding for a refused declaration in a sample and never rewrites the sample for it
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-154, UI-WEB-182, UI-WEB-370, UI-WEB-371

`refresh` judges the declarations of every state sample of every palette element as UI-WEB-370 says and prints the line of UI-WEB-371 for a refused one, sorted with its other findings (UI-WEB-153), whatever its `--only`. The line is a finding, so the exit status is 1 (UI-WEB-154). The sample is left byte for byte as it is: no declaration is removed or corrected, and the instances of the other samples are still rewritten.
What `refresh` rewrites is unchanged by this: it writes the instances of the samples as before and never writes a declaration of a sample, and an instance that reaches a sample with a refused declaration is left as it is with its own finding (UI-WEB-182).

### UI-WEB-374 — Judging every sample reads each element stylesheet at most once per run, and none when no sample and no spec declares an attribute
- **kind:** req
- **depends:** UI-PAL-40, UI-WEB-249, UI-WEB-370

The stylesheets of UI-WEB-249 are read, parsed and indexed for their attribute reads once per run of `check` or `refresh`, whatever the number of samples, states and declarations, and the same result serves the instances, the samples and the specs. A run in which no sample file holds `data-ds-attr` and no spec holds `ownedAttributes` (UI-PAL-40) reads no stylesheet, so the cost of UI-WEB-370 for a project that declares none is the read of each sample file for that text.

### UI-WEB-380 — A `data-ds-attr` entry `style` is admitted only on the root of a state sample whose element lists custom properties, and is refused as UI-WEB-248 says everywhere else
- **kind:** req
- **depends:** UI-PAL-11, UI-PAL-17, UI-PAL-18, UI-WEB-247, UI-WEB-248, UI-WEB-370, UI-WEB-381

`style` in a declaration of UI-WEB-247 is admitted when both hold: the element for which the sample is read, the element whose resolved states (UI-PAL-11) name that sample, has a non-empty own `customProperties` list (UI-PAL-17, UI-PAL-18), and the declaration stands on the root of the sample, the element that carries the `data-ds` of that element (UI-WEB-247). The other entries of the same declaration are judged as before.
Any other `style` entry is refused by UI-WEB-248: one on an element that is not the root, one for an element whose own list is absent or empty, and one for an element that only extends an element with a list (UI-PAL-18). So an element without the list behaves as it did, and an element that extends another and uses its sample lists its own names to declare `style` there. The value of the admitted attribute is bound by UI-WEB-381.

### UI-WEB-381 — An owned `style` value is a sequence of declarations `<name>: <value>`, every name is a custom property that the element lists, and a value holds no `;`, `{`, `}` or `&`
- **kind:** req
- **depends:** UI-PAL-17, UI-WEB-380, UI-WEB-382, UI-WEB-383, UI-WEB-389

The value is read as declarations separated by `;`, with whitespace allowed around each name, colon, value and separator, and one `;` allowed after the last declaration. An empty value or one of whitespace only holds no declaration and is valid. A name is spelled as UI-PAL-17 spells a custom property name and must be one that the own list of the element holds, compared with letter case; a name may repeat. A value is the text after the first `:` of its declaration, may be empty and may hold `:`, and has no other restriction: the tool judges neither what it means nor what a stylesheet does with it.
The text is judged as written, character references are never decoded, and what the tool refuses is told by UI-WEB-389.

### UI-WEB-382 — A refused `style` value in the root of a sample that declares `style` is `EMBED-SOURCE-UNPARSABLE`, and its `<reason>` names the attribute, the element and the first refused property or the wrong shape
- **kind:** req
- **depends:** UI-WEB-248, UI-WEB-263, UI-WEB-264, UI-WEB-370, UI-WEB-371, UI-WEB-380, UI-WEB-381, UI-WEB-384

A sample that declares `style` on its root (UI-WEB-380) and writes a `style` value that UI-WEB-381 refuses cannot be a source: it is `EMBED-SOURCE-UNPARSABLE` at the sample for every instance that reads it, and in the judgement of UI-WEB-370 and UI-WEB-371 with no instance. The sample's own value is no default (UI-WEB-384), but it is judged so that a sample never shows a property the element does not list.
The `<reason>` (UI-WEB-263) names `style`, the element and, for a name not in the list or a value with `{` or `}`, the property; for a wrong shape it says the value is unparsable and does not name a property. A sample whose root writes `style` without declaring it is an ordinary sample and its `style` is not judged here.

### UI-WEB-383 — An instance that lists `style` with a value that UI-WEB-381 refuses is `EMBED-STYLE-REFUSED`, naming the first refused property or `style`, and the instance is left untouched
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-162, UI-WEB-182, UI-WEB-251, UI-WEB-253, UI-WEB-365, UI-WEB-380, UI-WEB-381

The line is `EMBED-STYLE-REFUSED <file>:<line> <ID> <state> <entry>`: `<line>` is the line of the start tag of the root of the instance, `<entry>` the name of the first refused property (UI-WEB-381), or `style` when the value has the wrong shape. It is found by `check` and by `refresh` alike, sorts and fails the run as the other findings do (UI-WEB-153, UI-WEB-162), and the instance is left untouched with everything inside it, as for UI-WEB-253.
It is given only for an instance whose record lists `style` (UI-WEB-251) and whose sample declares it on the root: a `style` that the record does not list is not owned, and one that the sample does not declare is `EMBED-NO-TARGET` (UI-WEB-253), with no judgement of the value.

### UI-WEB-384 — An owned `style` is an owned attribute like any other: the expansion takes neither its presence nor its value from the sample, `refresh` keeps it, and `check` finds no drift there
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-162, UI-WEB-251, UI-WEB-252, UI-WEB-256, UI-WEB-380, UI-WEB-381, UI-WEB-383

When the sample declares `style` on its root (UI-WEB-380), the instance keeps its own `style` as written, or has none, and lists it in its `data-ds-attr` (UI-WEB-251); a `style` that the sample writes is no default. An instance that differs from the expansion only at a listed `style` whose value UI-WEB-381 accepts is rewritten in no byte by `refresh`, a second `refresh` changes nothing, and `check` finds no drift there (UI-WEB-256).
When the rest of the instance is stale, `refresh` rewrites it and keeps the `style` as UI-WEB-252 places it. An instance whose `style` is refused is `EMBED-STYLE-REFUSED` (UI-WEB-383) and is not rewritten.

### UI-WEB-385 — `convert` matches a copy that differs from the expansion only at the root `style` and writes the record, but never compares the value, and a copy whose value UI-WEB-381 refuses stays unmatched
- **kind:** req
- **depends:** UI-WEB-205, UI-WEB-254, UI-WEB-255, UI-WEB-365, UI-WEB-368, UI-WEB-380, UI-WEB-381, UI-WEB-383

For an element whose sample declares `style` (UI-WEB-380), a copy may carry any `style` value on the root, or none, and still match a state or a set of states (UI-WEB-254); `convert` writes the `data-ds-attr` record with `style` among the entries (UI-WEB-255) and keeps the value as the copy has it. It does not compare the value with the sample's.
The instance is written only when it passes the acceptance of `check` (UI-WEB-365), so a copy whose `style` UI-WEB-381 refuses is not written: it is `CONVERT-UNMATCHED` with the reason `check: EMBED-STYLE-REFUSED line <n> <ID>` (UI-WEB-368). A copy of an element whose sample does not declare `style` and that differs at `style` is `CONVERT-UNMATCHED` with the place `attribute style`, as UI-WEB-254 says for any undeclared attribute.

### UI-WEB-386 — The refusal for a stylesheet read applies to `style` as to any declared name, and a use of a listed custom property with `var()` is no read
- **kind:** req
- **depends:** UI-WEB-248, UI-WEB-249, UI-WEB-250, UI-WEB-261, UI-WEB-262, UI-WEB-380

An attribute selector or an `attr()` that reads `style` and blocks it for the element (UI-WEB-250, UI-WEB-261) makes the declaration of `style` refused by UI-WEB-248 with the reason of UI-WEB-262, whether or not the element lists custom properties; a sample that declares `style` makes the stylesheets be read (UI-WEB-249).
A `var(--<name>)` in a stylesheet reads no attribute, so a listed custom property that a stylesheet uses is no refusal. The tool does not compare the list with the custom properties that the stylesheets use or define.

### UI-WEB-387 — A sample whose declaration is refused is one that breaks the rules of the marks, and what a stylesheet reads is never an attribute that an instance owns
- **kind:** req
- **depends:** UI-WEB-182, UI-WEB-205, UI-WEB-248, UI-WEB-263

A sample with a declaration that UI-WEB-248 refuses is one that breaks the rules of the marks: each instance of X is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182), and each copy of X is `CONVERT-UNMATCHED` with the reason `sample unusable: <reason>` (UI-WEB-263) (UI-WEB-205).
What a stylesheet reads for the element is a visual state of the palette, shown by the samples and held by the baselines, so it is never an attribute that an instance owns; the tool names no other forbidden name and no allowed one.

### UI-WEB-388 — The `<reason>` of a cause that the composition of several states adds says which cause it is: a differing root tag, an element no end tag closes, or the mark rule that the composed text breaks
- **kind:** req
- **depends:** UI-WEB-241, UI-WEB-263, UI-WEB-264

The `<reason>` of the causes that the composition of several states adds says which cause it is: a differing root tag, an element no end tag closes, or the mark rule that the composed text breaks.

### UI-WEB-389 — A `style` value is refused for a name that is not in the list, for `{`, `}` or `&` in it, and for a wrong shape, and the first refusal is the one reported
- **kind:** req
- **depends:** UI-WEB-381, UI-WEB-382, UI-WEB-383

Refused: a name that is not in the list, a real CSS property (`color`) included; a value that holds `{` or `}`; and a value of the wrong shape, that is, a declaration with no `:` or with no name, a name that holds whitespace inside it (`--a b: 1`), a `;` with no declaration before it, or two `;` in a row. The first refusal in the text of the value is the one reported (UI-WEB-382, UI-WEB-383).
A `&` anywhere in the text of a `style` value is a wrong shape too: a browser decodes a character reference (`&#59`, `&#x3b`, `&#58`, `&semi;`) before it reads the declarations, and the tool decodes none, so a value with `&` could hide a declaration from the judgement. It is reported before any other refusal, as a wrong shape that names no property.
