### UI-DSG-64 — The Designer's instructions of the web layer say that `ui-web-embed.cjs convert` is run once per project, on samples that hold copies authored without instance marks
- **kind:** req
- **depends:** UI-WEB-192, UI-WEB-193, UI-WEB-212, UI-DSG-62, UI-DSG-73

The text the web layer gives the Designer (the file its index routes to the designer) says when to run `ui-web-embed.cjs convert` (UI-WEB-192): once, when the samples already hold embedded copies written without instance marks, so that the tool turns them into instances, of one state or of a combination of states (UI-DSG-62, UI-DSG-73), and no copy is converted by hand. It says that a copy that already has `data-ds-state`, and an extension with a non-empty `data-ds-change`, is left as it is (UI-WEB-193), and that a sample authored with instances from the start needs no run, except for an unmarked copy in a filled slot of an instance, which `convert` takes too (UI-WEB-212).

### UI-DSG-65 — The Designer's instructions of the web layer give the order: dry run, run, handle the findings, `refresh`, and no screenshot to retake
- **kind:** req
- **depends:** UI-WEB-207, UI-WEB-208, UI-WEB-203, UI-WEB-204, UI-WEB-211, UI-WEB-589, UI-DSG-60, UI-DSG-64, UI-DSG-67

The text the web layer gives the Designer names the order of a conversion: run `convert --dry-run` and read what it would mark and convert (UI-WEB-207); run `convert` and read its summary line (UI-WEB-208); handle by hand each finding that is left, clearing it as UI-DSG-67 says; run `refresh` (UI-DSG-60); commit the samples.
It says that the first `refresh` may rewrite a converted copy in insignificant whitespace only, to the layout of the sample of its element, and writes the content of a converted sample into the instances that held the earlier one (UI-WEB-589), and that `refresh` writes nothing after that (UI-WEB-211). It says that no screenshot baseline is retaken, because `convert` writes only marks, which no stylesheet and no screenshot reads, and, for a copy of several states, the root `class` with the same classes (UI-WEB-203).

### UI-DSG-66 — The Designer's instructions of the web layer say that the tool marks the texts and slots in the samples of the elements itself and that the Designer does not write them
- **kind:** req
- **depends:** UI-WEB-198, UI-WEB-199, UI-WEB-200, UI-WEB-202, UI-WEB-207, UI-WEB-468, UI-DSG-63, UI-DSG-65

The text the web layer gives the Designer says that where the sample of an element lacks the text marks and slot marks that its instances need (UI-DSG-63), `convert` infers them from how the copies of the element differ from its sample (UI-WEB-198): a text or a text-valued attribute that differs, or one that a copy holds and the sample lacks (UI-WEB-468), becomes a text mark (UI-WEB-199), and an element whose children differ becomes a slot (UI-WEB-200). It writes them into the sample of the element with the names of UI-WEB-202, and the Designer does not write them for the conversion.
It says that the `CONVERT-MARK` lines of the dry run (UI-WEB-207) list the marks it would write, and that a mark is inert, so the Designer does not retake a screenshot for it.

### UI-DSG-67 — The Designer's instructions of the web layer say how each `convert` finding is cleared by hand, the tool never guessing
- **kind:** req
- **depends:** UI-WEB-205, UI-WEB-206, UI-WEB-195, UI-WEB-201, UI-DSG-65, UI-DSG-74, UI-DSG-75, UI-DSG-142

The text the web layer gives the Designer tells how a `CONVERT-UNMATCHED` (UI-WEB-205) is cleared, a conflict of states and an ambiguity of combinations being cleared as UI-DSG-74 and UI-DSG-75 say: the line names the first place where the copy differs from the nearest state, and the Designer either brings the copy to that state, adds the state or the mark to the sample of the element, or marks the copy as an instance or an extension by hand. The `unusable:` list names the states left out of that comparison, cleared by making the named samples usable. A `root class` and a difference at an attribute no stylesheet reads are cleared as UI-DSG-142 says.
It tells how a `CONVERT-AMBIGUOUS` (UI-WEB-206) is cleared: a copy that matches several states by writing `data-ds-state` on it; an inference that is ambiguous by writing the text mark or the slot mark in the sample of the element by hand (UI-WEB-201), and running `convert` again.

### UI-DSG-68 — The Designer's instructions of the web layer say that a second run of `convert` changes nothing and prints the same findings
- **kind:** req
- **depends:** UI-WEB-204, UI-WEB-208, UI-WEB-211, UI-DSG-65

The text the web layer gives the Designer says that `convert` can be run again after the findings are handled: it marks and converts only what is not yet marked or converted, prints the findings that remain, and with no finding exits 0 (UI-WEB-208). It says that a run with no copy left to convert changes no file (UI-WEB-204), and that it is `refresh`, not `convert`, that brings the whitespace of a converted copy to the layout of the sample (UI-WEB-211).

### UI-DSG-69 — The Designer's instructions of the web layer say that the nesting cap and the size bound apply to a conversion
- **kind:** req
- **depends:** UI-WEB-180, UI-WEB-191, UI-WEB-209, UI-DSG-67

The text the web layer gives the Designer says that a copy nested deeper than 32 levels or larger than 1048576 characters once expanded is not converted and is reported as `too deep` or `too large` (UI-WEB-209), and that a sample that embeds its own element, directly or through others, is reported as `cycle`. It tells that these are cleared as UI-DSG-67 says, by changing the sample, since the bounds of UI-WEB-180 and UI-WEB-191 are those of every instance.

### UI-DSG-73 — The Designer's instructions of the web layer say that `convert` recognises a copy of a combination of states, writes it with the states in palette order and its root classes in composition order, and that no screenshot changes
- **kind:** req
- **depends:** UI-WEB-230, UI-WEB-233, UI-WEB-234, UI-WEB-237, UI-DSG-65, UI-DSG-70

The text the web layer gives the Designer says that an unmarked copy that equals the composed result of several states of its element (UI-WEB-230, UI-DSG-70) becomes an instance that names them, for example `compact ghost`, and that the base state is never named in it (UI-WEB-234). It says that the classes of the copy are compared as a set whatever their order, and that `convert` writes the names in the order of the palette and the root `class` as the composed result has it, the parent classes after it (UI-WEB-233, UI-WEB-237).
It says that this rewrites the `class` value to the same classes, in the order and the spacing of the composition, and no stylesheet and no screenshot changes (UI-DSG-65), that a copy of one state is converted as before, and that a second run changes nothing.

### UI-DSG-74 — The Designer's instructions of the web layer say that a copy fitting states that conflict is `CONVERT-UNMATCHED` with the conflict named, and how it is cleared
- **kind:** req
- **depends:** UI-WEB-236, UI-WEB-232, UI-WEB-222, UI-WEB-223, UI-DSG-67, UI-DSG-72, UI-DSG-102

The text the web layer gives the Designer says that a copy whose classes fit a combination of states that conflict is `CONVERT-UNMATCHED` with the reason `states conflict at <place>: <S1>,<S2>` (UI-WEB-236), when no state is dropped, that is, shown in part only (UI-DSG-102), and stays as it is. It says that the place and the two states are those that `EMBED-STATE-CONFLICT` names (UI-WEB-222).
It tells that the Designer clears it as UI-DSG-67 says: by changing the sample of one of the two states so that they no longer change one place differently (UI-DSG-72), by marking the place as a text or a slot in a sample so that the copy overrides it (UI-WEB-223), or by marking the copy as an instance by hand. A copy with more than 12 candidate states is `too large` before any conflict is judged (UI-WEB-232) and is converted by hand, the Designer writing the instance marks.

### UI-DSG-102 — The Designer's instructions of the web layer say that a copy that no set of states matches names the nearest difference first and then the first state dropped as a candidate and the place
- **kind:** req
- **depends:** UI-WEB-458, UI-WEB-459, UI-WEB-461, UI-WEB-462, UI-WEB-597, UI-DSG-67, UI-DSG-143

The text the web layer gives the Designer says that a copy of an element with sets of states that no set matches, and that shows some but not all of the changes of a state, is `CONVERT-UNMATCHED` with the difference to the nearest state first and the second note `state <S> dropped at <place>` (UI-WEB-461, UI-WEB-597), ranking before `states conflict` (UI-WEB-462), and stays as it is. It says that a state none of whose changes holds is not such a state, and that `<S>` is the first such state in palette order and `<place>` its first change, in byte order, that does not hold.
It tells that a node the state inserts is compared as the expansion of an instance writes it, so the marked text, the marked attribute values and the owned attributes of the copy never count against the state, and the records `data-ds-text`, `data-ds-attr` and `data-ds-slot` are not required of the copy (UI-WEB-458, UI-WEB-459). It tells that the finding is cleared as UI-DSG-143 says.

### UI-DSG-142 — The Designer's instructions of the web layer say how a copy is cleared that differs at `root class`, or at an attribute no stylesheet reads
- **kind:** req
- **depends:** UI-WEB-195, UI-WEB-255, UI-WEB-595, UI-WEB-596, UI-DSG-67, UI-DSG-77

The text the web layer gives the Designer says that the place `root class` prints the classes expected and the classes found (UI-WEB-595), `none` for no `class` and `""` for an empty one (UI-WEB-596). The Designer brings the copy's `class` to the expected classes, in their order, the parent's classes after them, each owned by the parent and not by the element (UI-WEB-195), or marks the copy as an instance by hand, listing the parent's classes in `data-ds-class`. Where the two lists read the same, the difference is in how the attribute is written, for example its quotes or the spacing around `=`.
A difference at an attribute that no stylesheet reads for the element, and that UI-DSG-77 lets an instance own, is cleared by declaring it in the sample of the element with `data-ds-attr` as UI-DSG-77 tells, and running `convert` again; `convert` never makes that declaration (UI-WEB-255).

### UI-DSG-143 — The Designer's instructions of the web layer say that a copy with a dropped state is read by its nearest difference first, and how it is cleared
- **kind:** req
- **depends:** UI-WEB-597, UI-DSG-67, UI-DSG-102

The text the web layer gives the Designer says that the Designer reads the difference to the nearest state first, the note `state <S> dropped at <place>` naming only a candidate (UI-WEB-597, UI-DSG-102), and clears the finding as UI-DSG-67 says: by bringing the copy to that nearest state or, if the dropped state is the one meant, to the place the note names, or by marking the copy as an instance by hand.

### UI-DSG-75 — The Designer's instructions of the web layer say that a copy matching several combinations of states is `CONVERT-AMBIGUOUS` with the sets named, and how it is cleared
- **kind:** req
- **depends:** UI-WEB-232, UI-WEB-235, UI-DSG-67

The text the web layer gives the Designer says that a copy that no single state matches and that matches two or more combinations of states of the same smallest size is `CONVERT-AMBIGUOUS` with the line `combinations <set> <set>` (UI-WEB-235), each set being names in the order of the palette joined by a comma, and that the copy stays as it is. It says that a combination that matches the copy with fewer states is converted in preference to a larger one (UI-WEB-232), and that a copy that one state matches alone is converted to that state, whatever combination it also equals.
It tells that the Designer clears it as UI-DSG-67 says: by writing `data-ds-state` on the copy with the set that is meant, or by changing the samples so that only one set gives the copy, and running `convert` again.

### UI-DSG-76 — The Designer's instructions of the web layer say that a copy of a combination feeds no mark and that a text or a slot that differs there is marked in a sample by hand
- **kind:** req
- **depends:** UI-WEB-198, UI-WEB-239, UI-DSG-66, UI-DSG-67

The text the web layer gives the Designer says that `convert` infers text marks and slot marks only from copies that are aligned with one state (UI-WEB-198, UI-DSG-66), as without combinations, before any copy is compared with a combination (UI-WEB-239); a copy of a combination feeds the marks of the single state it is aligned with, or none. A copy of a combination whose text or content differs at a place that no sample marks is `CONVERT-UNMATCHED` (UI-DSG-67).
It tells that the Designer clears it by writing the text mark or the slot mark in the sample of the base state or of one of the states by hand, and running `convert` again.

### UI-DSG-140 — The Designer's instructions of the web layer say that `convert` adds no failing finding to `check`, and what a withheld mark means
- **kind:** req
- **depends:** UI-WEB-585, UI-WEB-586, UI-WEB-587, UI-WEB-588, UI-WEB-590, UI-DSG-65, UI-DSG-66

The text the web layer gives the Designer says that after `convert`, `check --release` reports no failing finding it did not report before, drift aside, which the first `refresh` clears (UI-WEB-585), and that a place takes one mark name across the state samples of its element (UI-WEB-588). It says that a mark `check` would refuse is not written while the rest is (UI-WEB-586), that the notice `CONVERT-MARK-WITHHELD` names it with the finding, and that a copy needing it is `CONVERT-UNMATCHED` with that `check:` reason (UI-WEB-587), cleared by removing the cause of the finding in the samples and running `convert` again. It says that the message `convert: nothing is written` with exit status 2 is a defect of the tool and that no file was written (UI-WEB-590).

### UI-WEB-327 — The Designer's instructions of the web layer say that a run of `convert` can be limited to paths, and that the trees left out stay untouched
- **kind:** req
- **depends:** UI-WEB-320, UI-WEB-321, UI-WEB-322, UI-WEB-323, UI-DSG-64

The text the web layer gives the Designer says that `convert` and `convert --dry-run` take one or more paths, files or directories (UI-WEB-320, UI-WEB-321), and then convert, mark and report only the sample files under them, so that "run once per project" (UI-DSG-64) may be one run per tree. It says that the palette and every sample are still read in full (UI-WEB-322), that the trees left out are never written, and that a path that does not exist or lies outside the project root is a usage error that writes nothing (UI-WEB-323).

### UI-WEB-328 — The Designer's instructions of the web layer say how the notice `CONVERT-MARKS-OUT-OF-SCOPE` is cleared, and that a second run holds per scope
- **kind:** req
- **depends:** UI-WEB-324, UI-WEB-325, UI-WEB-326, UI-DSG-68

The text the web layer gives the Designer says that `CONVERT-MARKS-OUT-OF-SCOPE <file> <ID> <state>` (UI-WEB-326) is a notice and no finding: a copy in the scope was left unconverted because the marks `convert` would infer into the sample in `<file>`, outside the scope, were withheld (UI-WEB-325). The Designer clears it by running `convert` again with the path of that sample file added to the paths.
It says that "a second run changes nothing" (UI-DSG-68) holds per scope: a second run with the same paths changes no file and prints the same lines, and the numbers of its summary line count only the files of the scope (UI-WEB-324); the trees outside the scope are converted only by a run that includes them.

### UI-DSG-108 — The Designer's instructions of the web layer say that the order of attributes does not matter to `convert`, and that it writes the order of the expansion
- **kind:** req
- **depends:** UI-WEB-479, UI-WEB-481, UI-WEB-482, UI-DSG-65

The text the web layer gives the Designer says that `convert` compares the attributes of a start tag as a set, so a copy whose attributes stand in another order than the sample writes them is converted all the same (UI-WEB-479), and that the order is never the reason of a finding. It says that `convert` writes each such start tag with its attributes in the order of the expansion, every value byte for byte, and keeps the whitespace of the tag where the copy has it (UI-WEB-481).
It says that the converted copy is then the expansion up to insignificant whitespace, that a second run changes nothing, that the first `refresh` writes whitespace only (UI-WEB-482), and that no screenshot baseline is retaken (UI-DSG-65).

### UI-DSG-109 — The Designer's instructions of the web layer say that a start tag that repeats an attribute name is compared as written, and how that is cleared
- **kind:** req
- **depends:** UI-WEB-480, UI-DSG-67, UI-DSG-108

The text the web layer gives the Designer says that the rule of UI-DSG-108 does not cover a start tag that holds one attribute name twice: it is compared as written, order included, so such a copy is converted only when its attributes stand in the order of the sample (UI-WEB-480). It tells that the Designer clears a copy left unconverted for that reason as UI-DSG-67 says, by removing the repeated attribute, or by marking the copy as an instance by hand.