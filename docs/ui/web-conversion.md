### UI-WEB-192 — `ui-web-embed.cjs convert [--dry-run] [<path>...]` turns the copies without instance marks in the samples into instances, from the samples and the palette, and the element stylesheets only for a declared owned attribute
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-STP-9, UI-WEB-150, UI-WEB-154, UI-WEB-173, UI-WEB-184, UI-WEB-230, UI-WEB-249, UI-WEB-320

`node .claude/stack/ui-web/tooling/ui-web-embed.cjs convert [--dry-run] [<path>...]` reads the sample files that the `sample` pointers of the resolved states of every element, screen and layout name (UI-PAL-6, UI-PAL-9, UI-STP-9), as `refresh` does (UI-WEB-150), and turns each copy in them that carries no instance mark into an instance (UI-WEB-173) of the element and the state, or the combination of states (UI-WEB-230), it is a copy of.
It reads the samples and the palette and nothing else, but the stylesheets of UI-WEB-249 when a sample declares an owned attribute: no Storybook, no browser, no module of a framework layer (UI-WEB-184). An unknown option, an unreadable `.claude/ui-web.json` and a sample pointer inside a `design/baselines` folder are exit 2, decided before any file is written, as UI-WEB-154 decides them for `refresh`. The command has no `--only`: with no path it takes every copy in every sample, and with paths every copy in the sample files under them (UI-WEB-320).

### UI-WEB-193 — A copy is an element tagged with `data-ds` that is no instance and no extension and carries no instance mark, and every other `data-ds` element is left as it is
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-176, UI-WEB-192, UI-WEB-397, UI-WEB-419, UI-WEB-486, UI-WEB-525, UI-WEB-537

The elements `convert` judges are those that UI-WEB-152 takes for an instance by position (an element tagged with `data-ds` that is not the own element of the sample, a second element tagged with the ID of the entity the sample shows included) and that have none of `data-ds-state`, `data-ds-text`, `data-ds-slot`, `data-ds-class`, `data-ds-attr` (UI-WEB-176), `data-ds-closed-slot` (UI-WEB-397) and `data-ds-open-slot` (UI-WEB-537) and no non-empty `data-ds-change`. A copy may stand inside another copy, at any depth. What `convert` does with every other element is told by UI-WEB-419. A `data-ds-slot` that is the fill of a node slot of the enclosing instance (UI-WEB-486) and a `data-ds-fill` (UI-WEB-525) are no instance mark of the element that carries them.

### UI-WEB-194 — A copy matches one state of its element when it is byte-equal to the expansion of an instance of that state, whatever the overrides, fills and parent classes at the marks of the sample
- **kind:** req
- **depends:** UI-WEB-173, UI-WEB-174, UI-WEB-175, UI-WEB-177, UI-WEB-193, UI-WEB-195, UI-WEB-197, UI-WEB-199, UI-WEB-200, UI-WEB-210, UI-WEB-230, UI-WEB-254, UI-WEB-418, UI-WEB-442, UI-WEB-443, UI-WEB-479

A copy of element X matches the state S of X when some choice of overrides, fills and parent classes makes the expansion of an instance of X for S (UI-WEB-177) equal to the copy byte for byte, letter case included, except for the insignificant whitespace of UI-WEB-210, which is not compared, and for the order of the attributes of a start tag, which is not compared either (UI-WEB-479). The marks of the sample of X are the places that may differ, the marks inferred by UI-WEB-199 and UI-WEB-200 among them (UI-WEB-174, UI-WEB-175). A copy may match a set of several states as well (UI-WEB-230).
The places at which the copy may differ from the sample of X are told by UI-WEB-418. At a closed slot of the sample, the `data-ds-closed-slot` attribute and the records that the expansion writes at the closed node and inside its fill are not compared as bytes of the copy (UI-WEB-442, UI-WEB-443).

### UI-WEB-418 — A copy may differ from the sample of its element in five kinds of place and at an owned root tag, and any other difference keeps it from matching
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-195, UI-WEB-254, UI-WEB-414, UI-WEB-442, UI-WEB-443, UI-WEB-464, UI-WEB-466, UI-WEB-471, UI-WEB-472, UI-WEB-479, UI-WEB-488

The copy may differ from the sample of X in exactly five kinds of place, and in an owned root tag (UI-WEB-414): the text of an element with a text mark; the value of the text-valued attribute of an `<name>@<attr>` entry, and for an optional one (UI-WEB-464) whether the copy carries it (UI-WEB-466); the content of an element with a slot mark, instances included, or the whole nested node of a node slot (UI-WEB-488); the classes after the root class value (UI-WEB-195); and an owned attribute (UI-WEB-254). Any other difference, in any attribute, element, tag, text or significant whitespace, keeps the copy from matching a state (UI-WEB-194); the order of the attributes of a start tag is no difference (UI-WEB-479). The `data-ds-closed-slot` attribute and the records written at a closed node and inside its fill are no difference (UI-WEB-442, UI-WEB-443). The marks inside an own fill (UI-WEB-472) are places of the same kinds, no sixth.

### UI-WEB-195 — The classes a copy carries after the class value of the sample's root are its parent classes, and each has to pass the parent-class rule or the copy does not match
- **kind:** req
- **depends:** UI-WEB-178, UI-WEB-179, UI-WEB-186, UI-WEB-194, UI-WEB-205, UI-WEB-212, UI-WEB-233

For a copy that matches one state, the `class` value of the root of the copy has to start with the `class` value of the root of the sample, as UI-WEB-178 writes the root, and the classes that follow it, separated by one space each, are the parent classes of the copy. Each of them has to be owned by the parent and not by the element, as UI-WEB-179 and UI-WEB-186 define it, and the parent is the nearest `data-ds` ancestor as written, a copy nested in another copy having that copy's element as its parent, and a copy inside a filled slot of an instance having the element of that instance as its parent (UI-WEB-212).
A root `class` that does not start with the value of the sample, or has an extra class that the parent does not own or the element owns, does not match (UI-WEB-194), the place being `root class` in the finding (UI-WEB-205). The classes that pass are written to `data-ds-class` and not changed in `class`. A copy of several states is compared as UI-WEB-233 says.

### UI-WEB-196 — The states of a copy are the one set of states that it matches: none is no match and several are ambiguous
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-205, UI-WEB-206, UI-WEB-232, UI-WEB-235, UI-WEB-239

`convert` first compares the copy with every state of its element that has a usable sample (UI-WEB-194), as it does without combinations. With exactly one state matching, the copy becomes an instance of that state; with two or more matching, it is left as it is and is `CONVERT-AMBIGUOUS` naming them (UI-WEB-206). Either result stands whatever sets of several states the copy also equals.
With none matching, the copy goes on to the sets of several states (UI-WEB-232) and, if no set matches either, is `CONVERT-UNMATCHED` (UI-WEB-205). The command never picks a state or a set by order, name or the first match; among sets, the smallest matching size decides (UI-WEB-232).
For the finding of no match, the nearest state is the one whose first difference from the copy comes last in the copy, ties going to the state that comes first by byte order of the state names; the place named is that first difference. A set of several states may be the nearest (UI-WEB-239).

### UI-WEB-197 — A copy is judged after the copies nested in it, and the result does not depend on the order of the files or of the copies
- **kind:** req
- **depends:** UI-WEB-180, UI-WEB-190, UI-WEB-193, UI-WEB-194, UI-WEB-198, UI-WEB-209, UI-WEB-210, UI-WEB-330, UI-WEB-331, UI-WEB-335, UI-WEB-338, UI-WEB-395

A copy nested in another copy is judged and converted first, so the outer copy is compared with the nested ones as the instances they became, as UI-WEB-194 compares (UI-WEB-210); a nested instance is compared with the one the sample of the outer element holds at that place, and a difference at a text or slot mark of the outer element that passes through the nested instance (UI-WEB-330, UI-WEB-331, UI-WEB-335, UI-WEB-338) is allowed as at a mark on the outer element's own markup, while one that differs at any other place differs the child list there; a nested instance inside a slot fill is opaque (UI-WEB-190). When the marks of the sample of an element are read, and what a nested copy in it counts for, UI-WEB-395 says.
The outcome is a function of the sample files and the palette: reading the files or the copies in another order gives the same marks, the same instances and the same findings. A cycle (UI-WEB-180) has no order and is reported as UI-WEB-209 says.

### UI-WEB-395 — The sample of an element is read after the copies nested in it are converted, and the record a nested copy gets in the same run counts as a passed-through mark of the outer element
- **kind:** req
- **depends:** UI-WEB-198, UI-WEB-330, UI-WEB-331

The marks of the sample of an element are inferred before any copy of that element is converted (UI-WEB-198). The sample is read after the copies nested in it are converted, so the record that a nested copy in the sample gets in the same run counts as a passed-through mark of the outer element (UI-WEB-330, UI-WEB-331), whatever the order of the files or of the copies, and no slot is inferred at that place for the other copies of the outer element.

### UI-WEB-198 — The marks missing in the sample of X for a state are inferred from the copies of X in all samples that differ from it only at places that can be marked
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-183, UI-WEB-194, UI-WEB-195, UI-WEB-196, UI-WEB-197, UI-WEB-199, UI-WEB-200, UI-WEB-201, UI-WEB-202

For every element X and state S whose sample is usable, `convert` takes the copies of X in every sample of every entity, each read after the copies nested in it (UI-WEB-197), and keeps those aligned with S: a copy is aligned when it differs from the sample of S, if at all, only at a place that carries a mark already, in the parent classes (UI-WEB-195), or at a place that UI-WEB-199 or UI-WEB-200 marks. A copy aligned with two states or more feeds neither (UI-WEB-196).
Inference marks only a place where an aligned copy differs, and no more: a place where every copy equals the sample stays unmarked, and a mark of the sample is never removed or changed. The marks are the text and slot marks of UI-WEB-174 and UI-WEB-175, written as UI-WEB-202 says, and inert (UI-WEB-183).

### UI-WEB-199 — A text node or a text-valued attribute that differs between the copies and the sample becomes a text mark
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-176, UI-WEB-198, UI-WEB-200, UI-WEB-210, UI-WEB-213, UI-WEB-254, UI-WEB-468

Where the sample of S has an element whose content is text only and not empty, and some aligned copy holds a different text there while every aligned copy holds text only, the element gets a `<name>` text entry (UI-WEB-174). Where an aligned copy has another value than the sample for a `value`, `placeholder`, `aria-label`, `title` or `alt` attribute that both hold, the element gets a `<name>@<attr>` entry for that attribute.
Texts and values are compared as written, never decoded (UI-WEB-176), a text after the insignificant whitespace of UI-WEB-210 is set aside and an attribute value whole. An attribute that only one of the two holds (but see UI-WEB-468), or any other attribute that differs, is no mark and the copy is not aligned (UI-WEB-198), unless the sample declares the attribute owned (UI-WEB-254). A place where a copy holds an element is a slot place (UI-WEB-200), not a text place, and so is a place where a text, in the sample or in a copy, contains `<` (UI-WEB-213).

### UI-WEB-200 — An element whose children differ between the copies and the sample becomes a slot mark, the whole child list being the slot
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-190, UI-WEB-198, UI-WEB-197, UI-WEB-199, UI-WEB-201, UI-WEB-210, UI-WEB-213, UI-WEB-330

The walk goes down the sample and an aligned copy together: two elements are paired when their tags are equal, and their children are paired when both lists, without their insignificant whitespace (UI-WEB-210), hold the same number of nodes of the same kinds in the same order. The deepest element whose children are not so paired, or whose paired text holds a place of UI-WEB-199, is where they differ; the walk never marks a place above it.
An element where the children differ and that UI-WEB-199 does not mark, because its sample content is empty or has elements or some aligned copy holds an element there, or a text there contains `<` (UI-WEB-213), gets a `<name>` slot mark (UI-WEB-175); the root may be one. A nested instance in the copy is one child node, compared as UI-WEB-197 says, so one that differs at a place no mark of the outer element covers marks the slot of its parent (UI-WEB-190); no passed-through mark (UI-WEB-330) is ever inferred.

### UI-WEB-201 — An inference that is neither a single text nor a whole child list is ambiguous: nothing is written for that element, and each copy it keeps from matching is reported
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-198, UI-WEB-199, UI-WEB-200, UI-WEB-205, UI-WEB-206, UI-WEB-210

Two differences are ambiguous: an element that is empty in the sample and holds text only in the aligned copies, which a text mark and a slot mark fit alike (`empty element holds text`); a text node that is not only whitespace and differs among sibling nodes that include elements, which is no whole text and no whole child list (`text beside elements`). A difference of insignificant whitespace only is no difference (UI-WEB-210), so it is no ambiguity either.
For an ambiguity in the sample of X, `CONVERT-AMBIGUOUS` is printed (UI-WEB-206) and no sample of X is written. A copy of X that matches with the marks the samples already carry is still converted; every other copy of X is `CONVERT-UNMATCHED` with the reason `marks of <ID> ambiguous` (UI-WEB-205).

### UI-WEB-202 — Inferred marks are named `text-<n>`, `<attr>-<n>@<attr>` and `slot-<n>` and are written as the last attribute of the start tag
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-177, UI-WEB-198, UI-WEB-199, UI-WEB-200, UI-WEB-588

The name of an inferred mark is `text-<n>` for a text content, `<attr>-<n>@<attr>` for an attribute (`placeholder-1@placeholder`) and `slot-<n>` for a slot, `<n>` being a number from 1 chosen as UI-WEB-588 says: for an element with one state, the least one that no mark of that kind in its sample holds, the places taken in document order. A name follows the grammar of UI-WEB-174.
A mark is written as ` data-ds-text="<entry>"` or ` data-ds-slot="<name>"` after the last attribute of the start tag, before `>`; an element that has `data-ds-text` already gets the entry added to its value after one space. An expansion removes a mark that an instance neither overrides nor fills together with the whitespace before it (UI-WEB-177), so this position leaves no trace of the mark in the expansion.

### UI-WEB-203 — `convert` writes only marks: it inserts attributes and, but for the root `class` value of a copy of several states and the order of attributes, changes no other byte, and the shot of an element does not change
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-183, UI-WEB-202, UI-WEB-204, UI-WEB-233, UI-WEB-481

The bytes `convert` adds are the mark attributes of UI-WEB-202 in the sample of the element and the instance marks of UI-WEB-204 on a copy, with the whitespace that separates them. Every other byte of every file, the copy's own text, classes and layout included, stays as it was, and a file with nothing to mark is not written. The one other write is the `class` value of the root of a copy of several states, which is written as UI-WEB-233 says and holds the same classes, and the order of the attributes of a start tag that differs from the expansion's, which is written as UI-WEB-481 says.
A file is written whole or not at all, as UI-WEB-155 says for `refresh`. The marks are attributes that no stylesheet and no screenshot reads (UI-WEB-183), so the shot of the element, and of every sample that holds a copy, is the same before and after, and no baseline is retaken.

### UI-WEB-204 — A converted copy is the expansion of its instance up to insignificant whitespace, and a second `convert` changes nothing
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-177, UI-WEB-178, UI-WEB-194, UI-WEB-203, UI-WEB-210, UI-WEB-211, UI-WEB-237, UI-WEB-255

A copy that matches one state (UI-WEB-194) gets `data-ds-state` with the state, or with the states of its set in the order of UI-WEB-237, `data-ds-class` with its parent classes, `data-ds-text` on each element that holds an overridden text or value, `data-ds-attr` on each element that carries owned attributes (UI-WEB-255), and `data-ds-slot` on each filled slot, in the form and the order of UI-WEB-176 and UI-WEB-178. A text, a value or a slot content equal to the default of the sample is recorded as nothing, an entry or a slot that is not named being the default (UI-WEB-176).
The result is the expansion of UI-WEB-177 except for the insignificant whitespace of UI-WEB-210, which the copy keeps as written; what `refresh` does with it is UI-WEB-211. A second `convert` finds the converted copies as instances and the inferred marks in the samples, so it marks and converts nothing; the findings of the first run are printed again.

### UI-WEB-205 — A copy that is not converted is `CONVERT-UNMATCHED <file>:<line> <ID> <reason>`, naming the file, the line of its start tag, the element and one reason, and is left as it is
- **kind:** req
- **depends:** UI-WEB-182, UI-WEB-193, UI-WEB-195, UI-WEB-196, UI-WEB-201, UI-WEB-209, UI-WEB-214, UI-WEB-232, UI-WEB-236, UI-WEB-263, UI-WEB-266, UI-WEB-365, UI-WEB-366, UI-WEB-367, UI-WEB-368, UI-WEB-414, UI-WEB-461, UI-WEB-595, UI-WEB-597

The reason is one of: `no state matches; <state> first differs at line <n>: <place>`, with the nearest state (UI-WEB-196), the line of the first difference in the file and a place of `text`, `attribute <name>`, `element <tag>`, `root class` (with two class lists, UI-WEB-595) or `root tag` (UI-WEB-414), which with unusable samples of some states (UI-WEB-366) begins `no state matches (unusable: <S1>,<S2>,...);`, those states in palette order, comma-joined, and with a dropped state (UI-WEB-461) ends with a second note (UI-WEB-597); `states conflict at <place>: <S1>,<S2>` (UI-WEB-236); `check: <code> line <n> <ID>` (UI-WEB-368); or one of those of UI-WEB-366. The ranking of the reasons is UI-WEB-367.
The copy itself is not changed, and the copies nested in it are judged on their own. An `EMBED-UNPARSABLE <file>` line of UI-WEB-182, for a file that cannot be parsed or read, is left whole and counts as unmatched.

### UI-WEB-366 — A copy is also `CONVERT-UNMATCHED` for an unknown element, an unusable sample, marks without a state, ambiguous marks, a cycle, a nesting that is too deep or an expansion that is too large
- **kind:** req
- **depends:** UI-WEB-182, UI-WEB-193, UI-WEB-201, UI-WEB-205, UI-WEB-209, UI-WEB-214, UI-WEB-232, UI-WEB-263, UI-WEB-266

The other reasons of UI-WEB-205 are: `unknown element` (the palette has no such element); `sample unusable: <reason>` (the sample of the element is missing, cannot be parsed, breaks the mark rules, as UI-WEB-182 reads it, or nests elements past the bound of UI-WEB-214; the reason is the text of UI-WEB-263, and for the causes only `convert` finds that of UI-WEB-266); `marks without a state` (UI-WEB-193); `marks of <ID> ambiguous` (UI-WEB-201); `cycle`, `too deep` or `too large` (UI-WEB-209, UI-WEB-232).

### UI-WEB-365 — `convert` writes an instance only when it passes the acceptance of `check`, a copy whose instance `check` would reject staying a copy with the reason `check: <code> line <n> <ID>`
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-162, UI-WEB-194, UI-WEB-204, UI-WEB-205, UI-WEB-208, UI-WEB-210, UI-WEB-211, UI-WEB-216, UI-WEB-232, UI-WEB-368, UI-WEB-585, UI-WEB-587

Before it writes an instance, and in a dry run, `convert` judges the instance the copy would become as `check` judges one (UI-WEB-161). It is accepted when it expands with no `EMBED-*` finding (UI-WEB-162) and its expansion equals the copy as `check` compares it, the instances nested in it included, except a difference only in the insignificant whitespace of UI-WEB-210 and UI-WEB-216: that copy is accepted and converted as written, and the first `refresh` rewrites it (UI-WEB-211). Writing it adds no other failing finding either, on a whole sample included (UI-WEB-585).
A copy that a state or a set matches (UI-WEB-194, UI-WEB-232) and whose instance is not accepted is not written; its reason is that of UI-WEB-368, and it counts as unmatched, never as converted (UI-WEB-208). So is a copy that matches only with a withheld mark (UI-WEB-587).

### UI-WEB-368 — The reason `check: <code> line <n> <ID>` names the first finding that `check` would give for the instance, by its code and the place it names
- **kind:** req
- **depends:** UI-WEB-162, UI-WEB-205, UI-WEB-365, UI-WEB-367

A copy whose instance is not accepted (UI-WEB-365) is `CONVERT-UNMATCHED <file>:<line> <ID> check: <code> line <n> <ID>` (UI-WEB-205). The first `<ID>` is the copy's. `<code>` is that of the first finding, in the byte order of the finding lines (UI-WEB-162), that writing the instance would add to `check`, and is `EMBED-DRIFT` for a difference of the expansion. `<n>` is the line of the start tag that finding names, in its file as that file is, and the last `<ID>` is the element it names, the instance itself or one nested in it, or the copy's where the line names none (`EMBED-CLOSED-SLOT`, `EMBED-OPEN-SLOT`, `EMBED-NODE-SLOT`).
When the file is a state sample that an instance in another file reads, the acceptance covers also what `refresh` and those readers report, such as `EMBED-NO-STATE` for an instance in the sample whose fill keeps an unconverted copy: the copy stays a copy, and the code and the place of the reason are that finding's.

### UI-WEB-206 — A copy that matches several sets of states and an inference that is ambiguous are `CONVERT-AMBIGUOUS` lines, each naming the file, the line, the element and the cause
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-201, UI-WEB-235

`CONVERT-AMBIGUOUS <file>:<line> <ID> states <S1>,<S2>` is a copy that matches two states or more, each alone (UI-WEB-196): the line is that of its start tag, and the states are in byte order, joined by a comma with no space. The copy is left as it is. A copy that matches two sets of several states is the line of UI-WEB-235.
`CONVERT-AMBIGUOUS <file>:<line> <ID> <state> <reason>` is an ambiguous inference (UI-WEB-201): the file and the line are those of the element in the sample of the element where the difference lies, and the reason is `empty element holds text` or `text beside elements`.

### UI-WEB-207 — With `--dry-run`, `convert` writes no file and prints what it would mark and convert, in the lines a real run prints
- **kind:** req
- **depends:** UI-WEB-192, UI-WEB-202, UI-WEB-204, UI-WEB-208, UI-WEB-237

`CONVERT-MARK <file>:<line> <ID> <state> text <entry>` or `CONVERT-MARK <file>:<line> <ID> <state> slot <name>` is a mark added to the sample of the element (UI-WEB-202), at the line of the element that takes it; `CONVERT-COPY <file>:<line> <ID> <state>` is a copy turned into an instance (UI-WEB-204), at the line of its start tag; for a set of several states `<state>` is its names in the order of the palette joined by a comma with no space (`compact,ghost`), while the `data-ds-state` written has them one space apart (UI-WEB-237). A real run prints the same lines, together with the findings and the summary line of UI-WEB-208.
A dry run does the whole computation and writes no sample file, no scratch file in the repository and no baseline, so it leaves the working tree as it found it. Its output and exit status are those of the real run on the same files, except that its summary line says `--dry-run` (UI-WEB-208).

### UI-WEB-208 — The output is the sorted lines and one summary line, and the exit status is 0 with no finding, 1 with a finding and 2 on a usage or config error or a stopped run
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-192, UI-WEB-205, UI-WEB-206, UI-WEB-207, UI-WEB-324, UI-WEB-368, UI-WEB-590

The lines (UI-WEB-205, UI-WEB-206, UI-WEB-207) are sorted by text in byte order, as UI-WEB-153 sorts them, and the last line is `ui-web-embed: convert <E> elements marked, <C> copies converted, <U> unmatched, <A> ambiguous`, with `convert --dry-run` in a dry run. E is the number of elements whose samples gained a mark, C the number of copies converted, U the number of `CONVERT-UNMATCHED` and `EMBED-UNPARSABLE` lines, A the number of `CONVERT-AMBIGUOUS` lines. In a dry run the numbers are those of the real run. A copy rejected with the reason of UI-WEB-368 counts in U and never in C, in a dry run too.
Exit 0 is U and A both 0, exit 1 any other result, exit 2 a usage or config error (UI-WEB-192) or the stop of UI-WEB-590. But for that stop, a finding does not stop the run: every copy that can be converted is converted and only the copy named is left. With paths, the lines and the four numbers are those of the files of the scope (UI-WEB-324).

### UI-WEB-209 — The nesting cap and the size bound of an instance apply to `convert`, and a cycle has no conversion
- **kind:** req
- **depends:** UI-WEB-180, UI-WEB-191, UI-WEB-194, UI-WEB-198, UI-WEB-205, UI-WEB-212

Nesting is capped as UI-WEB-180 caps it: 32 levels are converted, 33 are `CONVERT-UNMATCHED` with the reason `too deep`, and nothing below the cap is read. The expansion of an instance, and the text `convert` would write for it, is at most 1048576 UTF-16 code units as UI-WEB-191 says: exactly that is converted, one more is `too large`. A copy past either bound feeds no inference (UI-WEB-198).
The level of a copy is one for itself plus the number of copies and instances that enclose it, the instances of a filled slot (UI-WEB-212) counting as levels like the copies; the depth of the samples that its element embeds (UI-WEB-180) comes on top of it.
A sample of X that embeds X, directly or through the samples of other elements, has no expansion (UI-WEB-180): each copy whose expansion reaches it is `CONVERT-UNMATCHED` with the reason `cycle`, taking priority over `too large`.

### UI-WEB-210 — The comparison of `convert` ignores insignificant whitespace: whitespace-only text between elements and the leading and trailing whitespace of an element's text, outside `pre`, `textarea` and attribute values
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-199, UI-WEB-200, UI-WEB-216

Whitespace is the characters space, tab, line feed, carriage return and form feed. In the comparison of UI-WEB-194, UI-WEB-199 and UI-WEB-200 two kinds of it are not compared: a text node of whitespace only that has a sibling element is taken as absent; and the whitespace at the start of the first child text node and at the end of the last child text node of an element is dropped, so that `<p>` with `\n  Add\n` and `<p>Add</p>` are equal, and an element holding only whitespace equals an empty one.
Everything else is compared as written: whitespace inside a text between words, whitespace between a text and a sibling element, whitespace in the content of `pre` and `textarea` at any depth (the tag names in any letter case), and whitespace in every attribute value, text-valued or not. A text mark and a slot are judged on the texts and children left after this, so a difference of insignificant whitespace alone is never an override, a fill or a difference.

### UI-WEB-212 — `convert` judges the unmarked copies inside the filled slots of an instance, on every run, and `refresh` and `check` judge the marked instances in a fill
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-171, UI-WEB-190, UI-WEB-193, UI-WEB-195, UI-WEB-205, UI-WEB-206, UI-WEB-399, UI-WEB-445

An element with `data-ds-state` is an instance whose filled slots, the elements with `data-ds-slot` that belong to it (UI-WEB-190), may hold unmarked copies, whether authored so or left there by an earlier run. `convert` takes each of them as a copy of UI-WEB-193, at any depth, and judges it as any copy: the instance itself is not changed, and the part of the instance outside its fills is its expansion and is not read.
A copy in a fill that stays unconverted is reported on every run as the findings of UI-WEB-205 and UI-WEB-206 say, for its parent is the element of the enclosing instance (UI-WEB-195). `refresh` reports the same copy as `EMBED-NO-STATE` (UI-WEB-153) and `check` skips it with no line (UI-WEB-171); both still judge the marked instances inside it and leave the markup of the copy and of the fill as written. A fill that is closed (UI-WEB-399) is not read here: a copy in it is placed as UI-WEB-445 says.

### UI-WEB-211 — After `convert` the first `refresh` may rewrite a converted copy in insignificant whitespace only, and the runs after it write nothing
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-162, UI-WEB-177, UI-WEB-203, UI-WEB-204, UI-WEB-210, UI-WEB-216, UI-WEB-365, UI-WEB-481

`convert` writes only marks, but for the root `class` of a copy of several states and the order of attributes (UI-WEB-203, UI-WEB-481), so a converted copy keeps its own whitespace where it differs from the sample of its element in the ways of UI-WEB-210 and UI-WEB-216. The first `refresh` on the file then replaces that copy with its expansion (UI-WEB-155, UI-WEB-177), which has the layout of the sample, and so changes the whitespace of UI-WEB-210 and nothing else: the texts and values of the overrides and the fills are written as the copy has them. A copy whose whitespace is already that of the expansion is not rewritten. A copy that differs from its expansion in that whitespace only is still converted, as UI-WEB-365 says.
Until that `refresh`, `check` reports such a copy as drift (UI-WEB-161, UI-WEB-162), because it compares bytes. After it, `refresh` rewrites no instance (`<R>` is 0) and `check` finds no drift, as UI-WEB-155 says.

### UI-WEB-213 — A text that contains `<` is never a text mark: inference makes a slot of it, and against an existing text mark such a copy does not match
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-176, UI-WEB-196, UI-WEB-199, UI-WEB-200, UI-WEB-205, UI-WEB-656, UI-WEB-664

A text that contains `<`, in the sample or in an aligned copy, is no text for a text mark, but at an inline text (UI-WEB-656), since a text mark's value is written as it stands (UI-WEB-176). Where such a text differs, inference treats the place as a difference of the child list and marks a slot (UI-WEB-200), not a text (UI-WEB-199).
Against a text mark that the sample already carries (UI-WEB-174), a copy whose text there contains `<` does not match the state, but for phrasing content at an inline text (UI-WEB-664): it is `CONVERT-UNMATCHED <file>:<line> <ID> no state matches; <state> first differs at line <n>: text` (UI-WEB-205, UI-WEB-196), and it is not converted.

### UI-WEB-214 — A sample whose elements nest more than 500 levels is unusable for `convert`: exactly 500 levels are read, 501 are `sample unusable`, and the run does not fail
- **kind:** req
- **depends:** UI-WEB-180, UI-WEB-205, UI-WEB-208, UI-WEB-266

The nesting of the elements of a sample that `convert` reads as the source of a state is counted from its outermost element as level 1. Exactly 500 levels are read; with 501 or more the sample is unusable, and each copy of its element is `CONVERT-UNMATCHED` with the reason `sample unusable: <reason>` (UI-WEB-205, UI-WEB-266), the copy left as it is and nothing inferred from or written to that sample.
The bound is one of the tool, which keeps its own recursion bounded, and is apart from the nesting cap of instances (UI-WEB-180). Reaching it is a finding, never a crash and never a changed exit status other than the exit 1 of any finding (UI-WEB-208).

### UI-WEB-216 — Whitespace inside a start tag is not compared by `convert`: after the tag name, between attributes and before `>` or `/>`; values and the whitespace around `=` are
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-203, UI-WEB-204, UI-WEB-208, UI-WEB-210, UI-WEB-211, UI-WEB-479, UI-WEB-481

In the comparison of UI-WEB-194 two start tags are equal when they have the same tag name, the same set of attributes with the same names and values (the order is no part of it, UI-WEB-479), and the same closing `>` or `/>`, whatever whitespace follows the tag name, separates the attributes or precedes the closing. Attribute values, the letter case of names and the whitespace on either side of an `=` are compared as written: `a = "b"` differs from `a="b"`.
The whitespace of a start tag is a third kind beside the two of UI-WEB-210. `convert` keeps the layout of the start tag of the copy and writes only marks, but for the root `class` value of a copy of several states (UI-WEB-203) and for the order of the attributes of UI-WEB-481; the first `refresh` writes the layout of the sample of the element, whitespace only (UI-WEB-211), and the exit status of UI-WEB-208 is not changed by it.

### UI-WEB-230 — A copy matches a set of several states when it equals the composed result of that set, with the allowances that `convert` applies to one state
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-194, UI-WEB-195, UI-WEB-210, UI-WEB-216, UI-WEB-221, UI-WEB-223, UI-WEB-225, UI-WEB-233, UI-WEB-245, UI-WEB-254, UI-WEB-479

A copy of element X matches a set of two or more states of X when it equals the expansion of an instance of that set (UI-WEB-221) for some choice of overrides, fills and parent classes, except for the insignificant whitespace of UI-WEB-210 and UI-WEB-216 and for the value of the root `class`, which is compared as a set and written as UI-WEB-233 says, the order of attributes being compared as UI-WEB-479 says. The comparison is with the composed result, the classes each state adds and removes included, never with a union of the classes of the states.
The places that may differ are those of UI-WEB-194: the text of an element with a text mark or an attribute entry, the content of a slot, the parent classes and an owned attribute (UI-WEB-174, UI-WEB-175, UI-WEB-195, UI-WEB-254). The marks are those of the sample of the base state and of the samples of the states of the set (UI-WEB-225), and a conflict at such a place is cleared as UI-WEB-223 clears it, within the limit of UI-WEB-245.

### UI-WEB-231 — The candidate states of a copy are the states that show an own change at an unmarked place or a class change, read from its root classes and from the places of the changes
- **kind:** req
- **depends:** UI-WEB-220, UI-WEB-224, UI-WEB-234, UI-WEB-241, UI-WEB-243, UI-WEB-244

A state of X is a candidate of a copy when it is not the base state, has at least one own change (UI-WEB-220), has a usable sample whose root tag is that of the base sample (UI-WEB-241), and shows its changes in the copy. A state with class changes shows them when each class it adds is among the root classes of the copy and each class it removes is not. A state with no class change shows them when it has at least one change at an unmarked place and each of those changes holds in the copy at its place (UI-WEB-243), as UI-WEB-244 judges it.
A state whose own changes all lie at places that a mark lets differ shows nothing that a copy can prove, and is never a candidate; as a single state it matches as before (UI-WEB-234).
A candidate is found without building any composition. An element with no base state (UI-WEB-224), and one whose base sample is unusable, has no candidate.

### UI-WEB-232 — Only a copy that no single state matches is compared with the subsets of its candidates that hold two or more states, in increasing size, and the smallest size at which one matches decides
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-196, UI-WEB-198, UI-WEB-205, UI-WEB-206, UI-WEB-209, UI-WEB-221, UI-WEB-224, UI-WEB-231, UI-WEB-235

A copy is judged against each state alone first (UI-WEB-194, UI-WEB-196, UI-WEB-198). A copy that a single state matches, or that is a single-state ambiguity (UI-WEB-206), keeps that result and builds no set. For a copy left unmatched by that, the sets compared are the subsets of its candidates (UI-WEB-231) of two or more states, by increasing size, a size only when no smaller one matched. A copy with more than 12 candidates is not searched and is `CONVERT-UNMATCHED` with the reason `too large` (UI-WEB-205), a count of candidates, not an expansion size (UI-WEB-209). Each set needs at most three compositions (UI-WEB-221): one when no marked place clears a conflict of it, else also one with every marked place covering and one with the places the copy overrides or fills.
One set matching at the smallest size, the copy becomes an instance of it; none, it is `CONVERT-UNMATCHED` (UI-WEB-205). Two or more of that size are an ambiguity (UI-WEB-235). A larger matching set never beats a smaller.

### UI-WEB-233 — The root classes of a copy of several states are compared as a set, and the converted instance has the `class` value of the composition
- **kind:** req
- **depends:** UI-WEB-178, UI-WEB-195, UI-WEB-203, UI-WEB-221, UI-WEB-225, UI-WEB-246

The classes in the root `class` of a copy that X owns, that is, that the sample of some state of X or the composed result carries (UI-WEB-225, UI-WEB-246), are compared as a set with the root classes of the composed result of a set of several states, whatever their order and spacing in the copy. The other classes are the parent classes, each of which has to pass the parent-class rule of UI-WEB-195, in the order written. A set of one state compares the root `class` as UI-WEB-195 does, the order included.
The converted instance has the value of the root `class` replaced by the `class` value of the composed result (UI-WEB-221) exactly as the composed text holds it, its spacing included, then one space and the parent classes in the order the copy had them, one space apart, and the same parent classes in `data-ds-class` (UI-WEB-178). A `class` that already equals that value keeps its bytes. The classes stay the same set, so no stylesheet and no shot differs (UI-WEB-203).

### UI-WEB-234 — A copy that matches one state is converted as before, the base state is never written into a combination, and a state with no own change, or with its own changes at marked places only, is never a part of one
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-196, UI-WEB-220, UI-WEB-221, UI-WEB-224, UI-WEB-231, UI-WEB-232

A copy that matches exactly one state alone is converted to that one state with the same bytes as without combinations (UI-WEB-194, UI-WEB-196), the base state or not, and a copy that matches several states alone is the same ambiguity as without them, whatever set of several states the copy also equals: a copy equal to the sample of the base state is an instance of the base state alone.
A set of several states never holds the base state, which contributes no change (UI-WEB-220, UI-WEB-221), and never a state whose sample has no change against the base sample, nor one whose changes all lie at places that a mark lets differ and that has no class change (UI-WEB-232, UI-WEB-231). Such a state still matches as a single state, as without combinations. The `data-ds-state` that `convert` writes for a set names no base state, and an element with no base state is converted by its single states alone (UI-WEB-224).

### UI-WEB-235 — Two or more different sets of several states of the smallest matching size that match a copy are `CONVERT-AMBIGUOUS`, naming those sets, and the copy stays as it is
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-206, UI-WEB-232

When two or more of the sets of the smallest size at which a set matches (UI-WEB-232) match the copy, the copy is not converted and the command never picks a set among them: not by name, not the first. A matching set of a larger size is not named, and a smaller matching set is no ambiguity with it, for the smaller wins (UI-WEB-232). These sets hold several states each, for a copy that matches a single state is judged before any set (UI-WEB-196), and the ambiguity of single states is the line of UI-WEB-206.
The line is `CONVERT-AMBIGUOUS <file>:<line> <ID> combinations <set> <set>`, the line that of the start tag of the copy and each set the names in the order of the palette, joined by a comma with no space, the sets in byte order of that text and one space apart.

### UI-WEB-236 — A copy whose classes fit a combination whose states conflict is `CONVERT-UNMATCHED` with the reason `states conflict at <place>: <S1>,<S2>`, not `root class`
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-201, UI-WEB-205, UI-WEB-208, UI-WEB-209, UI-WEB-222, UI-WEB-223, UI-WEB-231, UI-WEB-232, UI-WEB-243, UI-WEB-367, UI-WEB-461

When no set compared (UI-WEB-232) matches, no state is dropped (UI-WEB-461), the root classes that X owns equal those of the composed result of the set of all candidates (UI-WEB-231), and that composition has a conflict (UI-WEB-222) not cleared by a mark (UI-WEB-223), the copy is `CONVERT-UNMATCHED <file>:<line> <ID> states conflict at <place>: <S1>,<S2>` (UI-WEB-205). The place is named as UI-WEB-243 names it and the two states are in the order of the palette; of several conflicts the one whose place text is first in byte order is named.
The copy is left as it is, and it counts in the unmatched number of the summary line (UI-WEB-208). A conflict is never reported for a copy that some set matches, and it is judged on the set of all candidates only, not on any smaller subset.
The reasons rank as UI-WEB-367 says; with a dropped state the reason is that of UI-WEB-461.

### UI-WEB-367 — The reasons of `CONVERT-UNMATCHED` rank: the ambiguity of marks, `too large`, `no state matches` with a dropped state, `states conflict`, `no state matches`, and then `check`
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-201, UI-WEB-205, UI-WEB-209, UI-WEB-232, UI-WEB-236, UI-WEB-365, UI-WEB-368, UI-WEB-461, UI-WEB-597

When nothing matches, the reasons rank: `marks of <ID> ambiguous` (UI-WEB-201) first, then `too large` (of an expansion, UI-WEB-209, or of more than 12 candidates, UI-WEB-232), then `no state matches` with the note of a dropped state (UI-WEB-461, UI-WEB-597), then the conflict of UI-WEB-236, then `no state matches` (UI-WEB-196) without that note.
The reason `check: <code> line <n> <ID>` (UI-WEB-368) is given only to a copy that a state or a set would otherwise have converted, so it comes after all of these and never replaces one of them.

### UI-WEB-237 — A copy of several states is written with its names in the order of the palette, and is then the expansion, so a second `convert` changes nothing
- **kind:** req
- **depends:** UI-WEB-204, UI-WEB-210, UI-WEB-216, UI-WEB-219, UI-WEB-221, UI-WEB-225, UI-WEB-233

The `data-ds-state` that `convert` writes holds the names of the set in the order of UI-WEB-219, one space between two. The text overrides, the slot fills and the parent classes are written as for one state (UI-WEB-204), naming the marks of the composed result (UI-WEB-225).
The converted copy is the expansion of the composition (UI-WEB-221) except for the insignificant whitespace of UI-WEB-210 and UI-WEB-216, as UI-WEB-204 says of one state, because its root `class` is written as the composition has it (UI-WEB-233). A second `convert` finds the instance and changes nothing.

### UI-WEB-238 — Copies inside the filled slots of an instance, and copies nested in copies, are judged for combinations as any copy, with the same bounds
- **kind:** req
- **depends:** UI-WEB-180, UI-WEB-191, UI-WEB-195, UI-WEB-209, UI-WEB-212, UI-WEB-232, UI-WEB-240

An unmarked copy in a filled slot of an instance, of one state or of several (UI-WEB-212), is compared with the sets of UI-WEB-232 like any other copy, its parent being the element of the enclosing instance (UI-WEB-195). A copy nested in a copy is judged first (UI-WEB-209) and is then a nested instance of whatever set it matched.
The nesting cap, the size bound and the cycle rule of UI-WEB-209 apply to the expansion of the set that is compared, the samples read being those of the base state and of the states of the set. A pairing of children that is past the bound of UI-WEB-240 is `CONVERT-UNMATCHED` with the reason `too large`.

### UI-WEB-239 — A set of several states may be the nearest state of a no-match finding, and the inference of marks is that of single states and does not wait for or depend on a set
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-198, UI-WEB-205, UI-WEB-231, UI-WEB-232, UI-WEB-241

For the finding of no match (UI-WEB-196, UI-WEB-205) the set of all candidates (UI-WEB-231), when it holds two or more states, is compared with the single states, and `<state>` is its names in the order of the palette joined by a comma with no space. Ties go by byte order of that text, so `compact` comes before `compact,ghost`. The set of all candidates is the nearest set also for a copy with more than 12 candidates, which is searched for no subset (UI-WEB-232): it is one composition, so it stays defined.
The marks of UI-WEB-198 are inferred from the copies that are aligned with one state only, exactly as without combinations, and before any copy is compared with a set (UI-WEB-232): a copy that a set could match feeds the single state it is aligned with, and a copy that is aligned with none feeds nothing. A set whose composition is `EMBED-SOURCE-UNPARSABLE` for a cause of UI-WEB-241 matches no copy and is no candidate.

### UI-WEB-244 — A state with no class change holds in a copy when the copy's own changes against the base sample contain each of its changes at an unmarked place, and a change at a marked place is neither required nor shown
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-210, UI-WEB-220, UI-WEB-223, UI-WEB-228, UI-WEB-231, UI-WEB-243, UI-WEB-458

For a state with no class change (UI-WEB-231) the copy is read as a sample of a state is: its own changes against the sample of the base state (UI-WEB-220), matched to the base by the node paths of UI-WEB-243. An attribute that the state sets or removes holds when the copy sets or removes it alike; a text holds when the copy has the same text at the place; a node that the state removes holds when the copy removes it; a node that it adds holds when the copy adds there a node equal as UI-WEB-458 compares it, the whitespace between tags folded away in the comparison (UI-WEB-210).
A change at a place of a mark of the base sample or of the sample of the state (UI-WEB-174, UI-WEB-175, UI-WEB-223), or inside the content of a marked element or slot, is not judged: the copy may have anything there, and it counts for nothing. A state with no change at an unmarked place does not hold in any copy, so it is no candidate (UI-WEB-231). A state with class changes is judged by its classes alone.

### UI-WEB-245 — A copy is first compared with every mark overridable, then composed again with the overrides and fills it actually has, and a conflict then is no match
- **kind:** req
- **depends:** UI-WEB-222, UI-WEB-223, UI-WEB-230, UI-WEB-237

A set whose composition has a conflict is compared with every mark that the composed result of the set carries taken as overridable (UI-WEB-223); a set that conflicts even so is no match. A copy that matches so has its overrides and fills read, and the set is composed again with exactly those (UI-WEB-230).
When that composition has a conflict, or differs so that the copy no longer matches or overrides or fills other places, the set does not match the copy. So the instance that `convert` writes (UI-WEB-237) is one whose composition `refresh` expands and does not leave untouched with `EMBED-STATE-CONFLICT` (UI-WEB-222).

### UI-WEB-246 — The classes of the composed result are the element's own for a copy of several states, and the parent classes may stand between them
- **kind:** req
- **depends:** UI-WEB-178, UI-WEB-195, UI-WEB-221, UI-WEB-225, UI-WEB-233

A class of the composed result of the set (UI-WEB-221) is the element's own in the comparison of a copy of that set, even if no sample of a state of X carries it (UI-WEB-225). In the root `class` of the copy the parent classes (UI-WEB-195) may stand anywhere among the element's own classes, not only after them.
The converted instance has the classes of the composition first and then the parent classes in the order the copy had them (UI-WEB-178, UI-WEB-233).

### UI-WEB-320 — `convert` and `convert --dry-run` take any number of path arguments, and with paths only the sample files under them are converted, marked and reported
- **kind:** req
- **depends:** UI-WEB-192, UI-WEB-207, UI-WEB-321, UI-WEB-322, UI-WEB-323, UI-WEB-324

The form is `ui-web-embed.cjs convert [--dry-run] [<path>...]`: a word that is not an option and not the value of `--root` is a path, and the options and the paths may come in any order. With no path the scope is every sample file that UI-WEB-192 reads, so the command does what it does without this fact. With one path or more the scope is the sample files that lie under at least one of them (UI-WEB-321): only a copy in a file of the scope is converted, listed or reported, and only a file of the scope is written.
A word that starts with `-` and is no option of `convert` is an unknown option (UI-WEB-192), never a path. The scope is a choice of files: it never narrows by element, state or line, and `--only` stays refused for `convert`.

### UI-WEB-321 — A file lies under a path when it is that path or a file below that directory at any depth, the path is resolved against the current directory, and the scope is the union of the paths
- **kind:** req
- **depends:** UI-WEB-320, UI-WEB-323

A path is resolved against the current directory of the process, as the shell resolves it, and is normalised as text (`.` and `..` folded, a trailing separator dropped); no link is followed. A path that names a file puts that one file in the scope. A path that names a directory puts in the scope every sample file whose path has that directory as a whole leading sequence of its path components, at any depth, so `ui/a` holds `ui/a/x.html` and `ui/a/b/y.html` and not `ui/ab/z.html`. The project root itself is a valid path and holds every file.
The scope is the union of its paths, so the order of the paths, a path given twice and a path nested in another change nothing: a file under several paths is in the scope once, is read, written and counted once, and the output is that of the same run with each path given once. A path that names an existing file or directory with no sample file under it is valid and gives an empty scope for it.

### UI-WEB-322 — The palette and the samples are read in full with paths as without them, and the scope limits only which files are written and which lines and counts are printed
- **kind:** req
- **depends:** UI-WEB-192, UI-WEB-198, UI-WEB-203, UI-WEB-320, UI-WEB-324, UI-WEB-325

Every sample file that UI-WEB-192 reads is read, so that a copy in a file of the scope is judged against the samples of all its elements wherever they lie, and every copy in every file feeds the inference of marks (UI-WEB-198) as in a run with no path. A copy in a file outside the scope is read and judged, and is neither converted nor named in a line: no `CONVERT-COPY`, `CONVERT-UNMATCHED` or `CONVERT-AMBIGUOUS` line is printed for it, and no `EMBED-UNPARSABLE` line for a file outside the scope.
Nothing outside the scope is written, and a file of the scope is written whole or not at all (UI-WEB-203). The marks that inference adds to a sample are the one write that depends on the file of the sample and not on the file of the copy that shows the difference (UI-WEB-325).

### UI-WEB-325 — The marks inferred for a sample are written, printed and in effect only when the file of that sample is in the scope
- **kind:** req
- **depends:** UI-WEB-198, UI-WEB-201, UI-WEB-202, UI-WEB-206, UI-WEB-207, UI-WEB-322, UI-WEB-326

The marks that inference writes into the sample of an element (UI-WEB-202), and the `CONVERT-MARK` lines (UI-WEB-207) and the `CONVERT-AMBIGUOUS` lines of an ambiguous inference (UI-WEB-206) that go with them, belong to the file of that sample, whatever the files of the copies that gave rise to them: they are written and printed only when that file is in the scope.
For a sample outside the scope the inferred marks are not written and are not in effect either, so a copy in a file of the scope of an element with that sample is judged with the marks the sample holds on disk and without those inference would have added (UI-WEB-198), and an ambiguity of that sample (UI-WEB-201) is neither printed nor in effect. The run says so with the line of UI-WEB-326, so that the result is never silently worse than a run that includes the sample.

### UI-WEB-326 — A run whose scope leaves out a sample that inference would have marked prints one `CONVERT-MARKS-OUT-OF-SCOPE <file> <ID> <state>` line for it, a notice that is no finding
- **kind:** req
- **depends:** UI-WEB-198, UI-WEB-201, UI-WEB-205, UI-WEB-208, UI-WEB-324, UI-WEB-325

The line is printed for the sample of the element `<ID>` in the state `<state>`, in the file `<file>` outside the scope, when inference (UI-WEB-198) would have added a mark to that sample, or found it ambiguous (UI-WEB-201), and a file of the scope holds a copy of that element that is `CONVERT-UNMATCHED` (UI-WEB-205). One line is printed for each such sample, however many copies there are; it has no line number, since it names the sample and no copy. It tells the operator to put the path of that file in the paths of the run.
The line is sorted with the other lines as UI-WEB-208 sorts them, a dry run prints it as a real run does, and it is no finding: it is counted in none of E, C, U and A (UI-WEB-324) and it does not change the exit status (UI-WEB-208). A run with no path never prints it.

### UI-WEB-323 — A path that does not exist or lies outside the project root is a usage error: exit 2, one message naming the path, decided before anything is read or written
- **kind:** req
- **depends:** UI-WEB-154, UI-WEB-192, UI-WEB-208, UI-WEB-320, UI-WEB-321

The project root is the root of the run, the current directory or the value of `--root` (UI-WEB-192). A path is a usage error when, once resolved (UI-WEB-321), it names nothing in the file system, is empty, or is not the project root nor below it; the root itself is not outside it. The exit status is 2 as for any usage error (UI-WEB-208), the message names the first such path as it was given, and it is decided with the other usage errors before any file is written, so no file is written whatever the other paths hold.
With `--dry-run` the same paths are the same usage errors. A path that exists inside the project root is never an error for what it holds: a directory with no sample file under it is valid (UI-WEB-321).

### UI-WEB-324 — The summary line of a run with paths counts and lists only the files of the scope, in the form of a run with none
- **kind:** req
- **depends:** UI-WEB-205, UI-WEB-206, UI-WEB-207, UI-WEB-208, UI-WEB-320, UI-WEB-322

The lines of UI-WEB-205, UI-WEB-206 and UI-WEB-207 that a run with paths prints are those of the files of the scope (UI-WEB-322), sorted as UI-WEB-208 sorts them, and the summary line is `ui-web-embed: convert <E> elements marked, <C> copies converted, <U> unmatched, <A> ambiguous` with `convert --dry-run` in a dry run, with no mark of the scope in it. E, C, U and A count the elements whose samples in a file of the scope gained a mark, the copies converted, the `CONVERT-UNMATCHED` and `EMBED-UNPARSABLE` lines and the `CONVERT-AMBIGUOUS` lines of the files of the scope only, and in a dry run the numbers are those of the real run with the same paths.
An empty scope, which a valid path with no sample file under it gives, prints the summary line with all four numbers 0 and exits 0. The exit status is 0 when U and A are 0 and 1 otherwise, as UI-WEB-208 says, counted over the files of the scope, so a finding in a file outside it changes neither the output nor the exit status.