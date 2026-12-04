### UI-WEB-192 — `ui-web-embed.cjs convert [--dry-run]` turns the copies without instance marks in the samples into instances, from the samples and the palette only
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-STP-9, UI-WEB-150, UI-WEB-154, UI-WEB-173, UI-WEB-184

`node .claude/stack/ui-web/tooling/ui-web-embed.cjs convert [--dry-run]` reads the sample files that the `sample` pointers of the resolved states of every element, screen and layout name (UI-PAL-6, UI-PAL-9, UI-STP-9), as `refresh` does (UI-WEB-150), and turns each copy in them that carries no instance mark into an instance (UI-WEB-173) of the element and the state it is a copy of.
It reads the samples and the palette and nothing else: no Storybook, no browser, no module of a framework layer (UI-WEB-184). An unknown option, an unreadable `.claude/ui-web.json` and a sample pointer inside a `design/baselines` folder are exit 2, decided before any file is written, as UI-WEB-154 decides them for `refresh`. The command has no `--only`: it takes every copy in every sample.

### UI-WEB-193 — A copy is an element tagged with `data-ds` that is no instance and no extension and carries no instance mark, and every other `data-ds` element is left as it is
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-159, UI-WEB-176, UI-WEB-192, UI-WEB-205, UI-WEB-212

The elements `convert` judges are those that UI-WEB-152 takes for an instance by position (an element tagged with `data-ds` that is not the own element of the sample, a second element tagged with the ID of the entity the sample shows included) and that have none of `data-ds-state`, `data-ds-text`, `data-ds-slot` and `data-ds-class` (UI-WEB-176) and no non-empty `data-ds-change`. A copy may stand inside another copy, at any depth.
An element with `data-ds-state` is an instance already: `convert` skips the instance itself with no line, and judges the unmarked copies in its filled slots (UI-WEB-212). An element with a non-empty `data-ds-change` is an extension (UI-WEB-159), left as it is with everything inside it, with no line. An element with `data-ds-text`, `data-ds-slot` or `data-ds-class` and no `data-ds-state` is left as it is and reported as `CONVERT-UNMATCHED` with the reason `marks without a state` (UI-WEB-205).

### UI-WEB-194 — A copy matches a state of its element when it is byte-equal to the expansion of an instance of that state, whatever the overrides, fills and parent classes at the marks of the sample
- **kind:** req
- **depends:** UI-WEB-173, UI-WEB-174, UI-WEB-175, UI-WEB-177, UI-WEB-193, UI-WEB-195, UI-WEB-197, UI-WEB-199, UI-WEB-200, UI-WEB-210

A copy of element X matches the state S of X when some choice of overrides, fills and parent classes makes the expansion of an instance of X for S (UI-WEB-177) equal to the copy byte for byte, attribute order and letter case included, except for the insignificant whitespace of UI-WEB-210, which is not compared. The marks of the sample of X are the places that may differ, the marks inferred by UI-WEB-199 and UI-WEB-200 among them (UI-WEB-174, UI-WEB-175).
The copy may differ from the sample of X in exactly four kinds of place: the text of an element with a text mark; the value of the text-valued attribute of an `<name>@<attr>` entry; the content of an element with a slot mark, instances included; and the classes after the root class value (UI-WEB-195). Any other difference, in any attribute, element, tag, text or significant whitespace, keeps the copy from matching S.

### UI-WEB-195 — The classes a copy carries after the class value of the sample's root are its parent classes, and each has to pass the parent-class rule or the copy does not match
- **kind:** req
- **depends:** UI-WEB-178, UI-WEB-179, UI-WEB-186, UI-WEB-194, UI-WEB-205, UI-WEB-212

The `class` value of the root of the copy has to start with the `class` value of the root of the sample, as UI-WEB-178 writes the root, and the classes that follow it, separated by one space each, are the parent classes of the copy. Each of them has to be owned by the parent and not by the element, as UI-WEB-179 and UI-WEB-186 define it, and the parent is the nearest `data-ds` ancestor as written, a copy nested in another copy having that copy's element as its parent, and a copy inside a filled slot of an instance having the element of that instance as its parent (UI-WEB-212).
A root `class` that does not start with the value of the sample, or has an extra class that the parent does not own or the element owns, does not match (UI-WEB-194), the place being `root class` in the finding (UI-WEB-205). The classes that pass are written to `data-ds-class` and not changed in `class`.

### UI-WEB-196 — The state of a copy is the one state that it matches: none is no match and several are ambiguous
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-205, UI-WEB-206

`convert` compares the copy with every state of its element that has a usable sample (UI-WEB-194). With exactly one state matching, the copy becomes an instance of that state; with none matching, the copy is left as it is and is `CONVERT-UNMATCHED` (UI-WEB-205); with two or more matching, it is left as it is and is `CONVERT-AMBIGUOUS` naming the states (UI-WEB-206). The command never picks a state by order, name or the first match.
For the finding of no match, the nearest state is the one whose first difference from the copy comes last in the copy, ties going to the state that comes first by byte order of the state names; the place named is that first difference.

### UI-WEB-197 — A copy is judged after the copies nested in it, and the result does not depend on the order of the files or of the copies
- **kind:** req
- **depends:** UI-WEB-180, UI-WEB-190, UI-WEB-193, UI-WEB-194, UI-WEB-198, UI-WEB-209, UI-WEB-210

A copy nested in another copy is judged and converted first, so the outer copy is compared with the nested ones as the instances they became, as UI-WEB-194 compares (UI-WEB-210); a nested instance that differs from the one the sample of the outer element holds at that place differs the child list there, and a nested instance inside a slot fill is opaque (UI-WEB-190). The marks of the sample of an element are inferred before any copy of that element is converted (UI-WEB-198).
The outcome is a function of the sample files and the palette: reading the files or the copies in another order gives the same marks, the same instances and the same findings. A cycle (UI-WEB-180) has no order and is reported as UI-WEB-209 says.

### UI-WEB-198 — The marks missing in the sample of X for a state are inferred from the copies of X in all samples that differ from it only at places that can be marked
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-183, UI-WEB-194, UI-WEB-195, UI-WEB-196, UI-WEB-197, UI-WEB-199, UI-WEB-200, UI-WEB-201, UI-WEB-202

For every element X and state S whose sample is usable, `convert` takes the copies of X in every sample of every entity, each read after the copies nested in it (UI-WEB-197), and keeps those aligned with S: a copy is aligned when it differs from the sample of S, if at all, only at a place that carries a mark already, in the parent classes (UI-WEB-195), or at a place that UI-WEB-199 or UI-WEB-200 marks. A copy aligned with two states or more feeds neither (UI-WEB-196).
Inference marks only a place where an aligned copy differs, and no more: a place where every copy equals the sample stays unmarked, and a mark of the sample is never removed or changed. The marks are the text and slot marks of UI-WEB-174 and UI-WEB-175, written as UI-WEB-202 says, and inert (UI-WEB-183).

### UI-WEB-199 — A text node or a text-valued attribute that differs between the copies and the sample becomes a text mark
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-176, UI-WEB-198, UI-WEB-200, UI-WEB-210, UI-WEB-213

Where the sample of S has an element whose content is text only and not empty, and some aligned copy holds a different text there while every aligned copy holds text only, the element gets a `<name>` text entry (UI-WEB-174). Where an aligned copy has another value than the sample for a `value`, `placeholder`, `aria-label`, `title` or `alt` attribute that both hold, the element gets a `<name>@<attr>` entry for that attribute.
Texts and values are compared as written, never decoded (UI-WEB-176), a text after the insignificant whitespace of UI-WEB-210 is set aside and an attribute value whole. An attribute that only one of the two holds, or any other attribute that differs, is no mark: the copy is not aligned (UI-WEB-198). A place where a copy holds an element is a slot place (UI-WEB-200), not a text place, and so is a place where a text, in the sample or in a copy, contains `<` (UI-WEB-213).

### UI-WEB-200 — An element whose children differ between the copies and the sample becomes a slot mark, the whole child list being the slot
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-190, UI-WEB-198, UI-WEB-199, UI-WEB-201, UI-WEB-210, UI-WEB-213

The walk goes down the sample and an aligned copy together: two elements are paired when their tags are equal, and their children are paired when both lists, without their insignificant whitespace (UI-WEB-210), hold the same number of nodes of the same kinds in the same order. The deepest element whose children are not so paired, or whose paired text holds a place of UI-WEB-199, is where they differ; the walk never marks a place above it.
An element where the children differ and that UI-WEB-199 does not mark, because its sample content is empty or has elements or some aligned copy holds an element there, or a text there contains `<` (UI-WEB-213), gets a `<name>` slot mark (UI-WEB-175); the root may be one. A nested instance in the copy is one child node, compared byte for byte, so one that differs from the sample's marks the slot of its parent (UI-WEB-190).

### UI-WEB-201 — An inference that is neither a single text nor a whole child list is ambiguous: nothing is written for that element, and each copy it keeps from matching is reported
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-198, UI-WEB-199, UI-WEB-200, UI-WEB-205, UI-WEB-206, UI-WEB-210

Two differences are ambiguous: an element that is empty in the sample and holds text only in the aligned copies, which a text mark and a slot mark fit alike (`empty element holds text`); a text node that is not only whitespace and differs among sibling nodes that include elements, which is no whole text and no whole child list (`text beside elements`). A difference of insignificant whitespace only is no difference (UI-WEB-210), so it is no ambiguity either.
For an ambiguity in the sample of X, `CONVERT-AMBIGUOUS` is printed (UI-WEB-206) and no sample of X is written. A copy of X that matches with the marks the samples already carry is still converted; every other copy of X is `CONVERT-UNMATCHED` with the reason `marks of <ID> ambiguous` (UI-WEB-205).

### UI-WEB-202 — Inferred marks are named `text-<n>`, `<attr>-<n>@<attr>` and `slot-<n>` and are written as the last attribute of the start tag
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-177, UI-WEB-198, UI-WEB-199, UI-WEB-200

The name of an inferred mark is `text-<n>` for a text content, `<attr>-<n>@<attr>` for an attribute (`placeholder-1@placeholder`) and `slot-<n>` for a slot, `<n>` being the least number from 1 that no entry or slot of that kind among the marks of the sample holds, taken in document order of the places. A name follows the grammar of UI-WEB-174.
A mark is written as ` data-ds-text="<entry>"` or ` data-ds-slot="<name>"` after the last attribute of the start tag, before `>`; an element that has `data-ds-text` already gets the entry added to its value after one space. An expansion removes a mark that an instance neither overrides nor fills together with the whitespace before it (UI-WEB-177), so this position leaves no trace of the mark in the expansion.

### UI-WEB-203 — `convert` writes only marks: it inserts attributes and changes no other byte, and the shot of an element does not change
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-183, UI-WEB-202, UI-WEB-204

The bytes `convert` adds are the mark attributes of UI-WEB-202 in the sample of the element and the instance marks of UI-WEB-204 on a copy, with the whitespace that separates them. Every other byte of every file, the copy's own text, classes and layout included, stays as it was, and a file with nothing to mark is not written.
A file is written whole or not at all, as UI-WEB-155 says for `refresh`. The marks are attributes that no stylesheet and no screenshot reads (UI-WEB-183), so the shot of the element, and of every sample that holds a copy, is the same before and after, and no baseline is retaken.

### UI-WEB-204 — A converted copy is the expansion of its instance up to insignificant whitespace, and a second `convert` changes nothing
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-177, UI-WEB-178, UI-WEB-194, UI-WEB-203, UI-WEB-210, UI-WEB-211

A copy that matches one state (UI-WEB-194) gets `data-ds-state` with the state, `data-ds-class` with its parent classes, `data-ds-text` on each element that holds an overridden text or value, and `data-ds-slot` on each filled slot, in the form and the order of UI-WEB-176 and UI-WEB-178. A text, a value or a slot content equal to the default of the sample is recorded as nothing, an entry or a slot that is not named being the default (UI-WEB-176).
The result is the expansion of UI-WEB-177 except for the insignificant whitespace of UI-WEB-210, which the copy keeps as written; what `refresh` does with it is UI-WEB-211. A second `convert` finds the converted copies as instances and the inferred marks in the samples, so it marks and converts nothing; the findings of the first run are printed again.

### UI-WEB-205 — A copy that is not converted is `CONVERT-UNMATCHED <file>:<line> <ID> <reason>`, naming the file, the line of its start tag, the element and one reason, and is left as it is
- **kind:** req
- **depends:** UI-WEB-182, UI-WEB-193, UI-WEB-195, UI-WEB-196, UI-WEB-201, UI-WEB-209, UI-WEB-214

The reason is one of: `no state matches; <state> first differs at line <n>: <place>`, with the nearest state (UI-WEB-196), the line of the first difference in the file and a place of `text`, `attribute <name>`, `element <tag>`, or `root class`; `unknown element` (the palette has no such element); `sample unusable` (the sample of the element is missing, cannot be parsed, breaks the mark rules, as UI-WEB-182 reads it, or nests elements past the bound of UI-WEB-214); `marks without a state` (UI-WEB-193); `marks of <ID> ambiguous` (UI-WEB-201); `cycle`, `too deep` or `too large` (UI-WEB-209).
The copy itself is not changed, and the copies nested in it are judged on their own. An `EMBED-UNPARSABLE <file>` line of UI-WEB-182, for a file that cannot be parsed or read, is left whole and counts as unmatched.

### UI-WEB-206 — A copy that matches several states and an inference that is ambiguous are `CONVERT-AMBIGUOUS` lines, each naming the file, the line, the element and the cause
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-201

`CONVERT-AMBIGUOUS <file>:<line> <ID> states <S1>,<S2>` is a copy that matches two states or more (UI-WEB-196): the line is that of its start tag, and the states are in byte order, joined by a comma with no space. The copy is left as it is.
`CONVERT-AMBIGUOUS <file>:<line> <ID> <state> <reason>` is an ambiguous inference (UI-WEB-201): the file and the line are those of the element in the sample of the element where the difference lies, and the reason is `empty element holds text` or `text beside elements`.

### UI-WEB-207 — With `--dry-run`, `convert` writes no file and prints what it would mark and convert, in the lines a real run prints
- **kind:** req
- **depends:** UI-WEB-192, UI-WEB-202, UI-WEB-204, UI-WEB-208

`CONVERT-MARK <file>:<line> <ID> <state> text <entry>` or `CONVERT-MARK <file>:<line> <ID> <state> slot <name>` is a mark added to the sample of the element (UI-WEB-202), at the line of the element that takes it; `CONVERT-COPY <file>:<line> <ID> <state>` is a copy turned into an instance (UI-WEB-204), at the line of its start tag. A real run prints the same lines, together with the findings and the summary line of UI-WEB-208.
A dry run does the whole computation and writes no sample file, no scratch file in the repository and no baseline, so it leaves the working tree as it found it. Its output and exit status are those of the real run on the same files, except that its summary line says `--dry-run` (UI-WEB-208).

### UI-WEB-208 — The output is the sorted lines and one summary line, and the exit status is 0 with no finding, 1 with a finding and 2 on a usage or config error
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-192, UI-WEB-205, UI-WEB-206, UI-WEB-207

The lines (UI-WEB-205, UI-WEB-206, UI-WEB-207) are sorted by text in byte order, as UI-WEB-153 sorts them, and the last line is `ui-web-embed: convert <E> elements marked, <C> copies converted, <U> unmatched, <A> ambiguous`, with `convert --dry-run` in a dry run. E is the number of elements whose samples gained a mark, C the number of copies converted, U the number of `CONVERT-UNMATCHED` and `EMBED-UNPARSABLE` lines, A the number of `CONVERT-AMBIGUOUS` lines. In a dry run the numbers are those of the real run.
Exit 0 is U and A both 0, exit 1 any other result, exit 2 a usage or config error (UI-WEB-192). A finding does not stop the run: every copy that can be converted is converted and only the copy named is left.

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

### UI-WEB-212 — `convert` judges the unmarked copies inside the filled slots of an instance, on every run, though `refresh` and `check` read a fill as opaque
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-171, UI-WEB-190, UI-WEB-193, UI-WEB-195, UI-WEB-205, UI-WEB-206

An element with `data-ds-state` is an instance whose filled slots, the elements with `data-ds-slot` that belong to it (UI-WEB-190), may hold unmarked copies, whether authored so or left there by an earlier run. `convert` takes each of them as a copy of UI-WEB-193, at any depth, and judges it as any copy: the instance itself is not changed, and the part of the instance outside its fills is its expansion and is not read.
A copy in a fill that stays unconverted is reported on every run as the findings of UI-WEB-205 and UI-WEB-206 say, for its parent is the element of the enclosing instance (UI-WEB-195). `refresh` reports the same copy as `EMBED-NO-STATE` (UI-WEB-153), because a fill is opaque, and `check` skips it with no line (UI-WEB-171).

### UI-WEB-211 — After `convert` the first `refresh` may rewrite a converted copy in insignificant whitespace only, and the runs after it write nothing
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-162, UI-WEB-177, UI-WEB-203, UI-WEB-204, UI-WEB-210, UI-WEB-216

`convert` writes only marks (UI-WEB-203), so a converted copy keeps its own whitespace where it differs from the sample of its element in the ways of UI-WEB-210 and UI-WEB-216. The first `refresh` on the file then replaces that copy with its expansion (UI-WEB-155, UI-WEB-177), which has the layout of the sample, and so changes the whitespace of UI-WEB-210 and nothing else: the texts and values of the overrides and the fills are written as the copy has them. A copy whose whitespace is already that of the expansion is not rewritten.
Until that `refresh`, `check` reports such a copy as drift (UI-WEB-161, UI-WEB-162), because it compares bytes. After it, `refresh` rewrites no instance (`<R>` is 0) and `check` finds no drift, as UI-WEB-155 says.

### UI-WEB-213 — A text that contains `<` is never a text mark: inference makes a slot of it, and against an existing text mark such a copy does not match
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-176, UI-WEB-196, UI-WEB-199, UI-WEB-200, UI-WEB-205

A text that contains `<`, in the sample or in an aligned copy, is no text for a text mark, since a text mark's value is written as it stands (UI-WEB-176). Where such a text differs, inference treats the place as a difference of the child list and marks a slot (UI-WEB-200), not a text (UI-WEB-199).
Against a text mark that the sample already carries (UI-WEB-174), a copy whose text there contains `<` does not match the state: it is `CONVERT-UNMATCHED <file>:<line> <ID> no state matches; <state> first differs at line <n>: text` (UI-WEB-205, UI-WEB-196), and it is not converted.

### UI-WEB-214 — A sample whose elements nest more than 500 levels is unusable for `convert`: exactly 500 levels are read, 501 are `sample unusable`, and the run does not fail
- **kind:** req
- **depends:** UI-WEB-180, UI-WEB-205, UI-WEB-208

The nesting of the elements of a sample that `convert` reads as the source of a state is counted from its outermost element as level 1. Exactly 500 levels are read; with 501 or more the sample is unusable, and each copy of its element is `CONVERT-UNMATCHED` with the reason `sample unusable` (UI-WEB-205), the copy left as it is and nothing inferred from or written to that sample.
The bound is one of the tool, which keeps its own recursion bounded, and is apart from the nesting cap of instances (UI-WEB-180). Reaching it is a finding, never a crash and never a changed exit status other than the exit 1 of any finding (UI-WEB-208).

### UI-WEB-216 — Whitespace inside a start tag is not compared by `convert`: after the tag name, between attributes and before `>` or `/>`; values, order and the whitespace around `=` are
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-203, UI-WEB-204, UI-WEB-208, UI-WEB-210, UI-WEB-211

In the comparison of UI-WEB-194 two start tags are equal when they have the same tag name, the same attributes in the same order with the same names and values, and the same closing `>` or `/>`, whatever whitespace follows the tag name, separates the attributes or precedes the closing. Attribute values, their order, the letter case of names and the whitespace on either side of an `=` are compared as written: `a = "b"` differs from `a="b"`.
The whitespace of a start tag is a third kind beside the two of UI-WEB-210. `convert` keeps the layout of the start tag of the copy and writes only marks (UI-WEB-203); the first `refresh` writes the layout of the sample of the element, whitespace only (UI-WEB-211), and the exit status of UI-WEB-208 is not changed by it.