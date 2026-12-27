### UI-WEB-390 — `check` reports two states of one element whose samples differ only at places an instance owns, since no instance can tell them apart
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-PAL-11, UI-PAL-14, UI-WEB-177, UI-WEB-182, UI-WEB-221, UI-WEB-333, UI-WEB-391, UI-PAL-34, UI-WEB-611

`check` judges every pair of states of one element, the base state (UI-PAL-14) included, in the samples that the `sample` pointers (UI-PAL-9) of the resolved states (UI-PAL-11) name (none for `noVisual`, UI-PAL-34), whether or not an instance uses the element or the states. A pair is indistinct when the neutral forms of its two samples (UI-WEB-391), made for the pair (UI-WEB-611), are equal byte for byte.
Only single states are paired, never a combination of states (UI-WEB-221). A pair that differs anywhere else is never reported: in a class, a text that no entry marks, the structure, an attribute that no declaration owns, or a mark itself. A pair with a sample that cannot be used as a source (UI-WEB-182), directly or through an element it embeds, is not judged, and two states that name one sample file are a pair of equal samples.

### UI-WEB-391 — The neutral form of a state sample empties every place an instance of the element owns
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-177, UI-WEB-180, UI-WEB-247, UI-WEB-251, UI-WEB-252, UI-WEB-330, UI-WEB-332, UI-WEB-390, UI-WEB-433, UI-WEB-476, UI-WEB-611

The neutral form of the sample of a state of X is the markup of UI-WEB-177 from the first element tagged with X in that sample, each instance inside it replaced by its own expansion (UI-WEB-180), with each place that an instance of X owns emptied: the text content, or the value of the attribute, of every entry that belongs to X, on the markup of X or passed through a nested instance (UI-WEB-174, UI-WEB-330); the content of every slot that belongs to X, own or passed through (UI-WEB-175, UI-WEB-332); and the value of every attribute that an instance of X owns, one declared by `data-ds-attr` (UI-WEB-247) or owned in any other way the layer defines, where it takes part in the pair (UI-WEB-611): a placeholder replaces it at its own place, value and presence being the instance's (UI-WEB-251, UI-WEB-252). A mark inside the fill of a closed slot is emptied too, and the rest of that fill is kept as written (UI-WEB-433); not one of UI-WEB-476.

### UI-WEB-396 — The neutral form keeps every mark and everything outside the owned places as the sample writes it
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-252, UI-WEB-257, UI-WEB-390, UI-WEB-391, UI-WEB-416, UI-WEB-464, UI-WEB-467

Every mark stays as written, so two samples that mark different places, or name a place differently, are not equal, but for an optional entry (UI-WEB-464), which is read as UI-WEB-467 applies it, so a sample lacking its mark is not different for it. The attribute of that entry is an owned place: its value takes no part, so two states that differ only by the mark or by that value are `EMBED-STATE-INDISTINCT`. The text, attributes and structure outside the owned places, and the start tag of the root as the sample writes it, but for an owned root tag (UI-WEB-416), are compared as they are; what the sample holds at an owned place takes no part, because the text, fill or attribute of the instance stands there. Where an owned attribute stands in the start tag is part of the form, so two states that put it at different places differ; an owned attribute that a sample lacks is no difference, since its place on an instance follows the record (UI-WEB-252, UI-WEB-257).

### UI-WEB-611 — The attributes that an instance owns are compared for a pair of state samples, not by one form of each sample
- **kind:** req
- **depends:** UI-WEB-251, UI-WEB-333, UI-WEB-390, UI-WEB-391, UI-WEB-396

For a pair of UI-WEB-390, an attribute that an instance owns and both samples write on one element is emptied in each where it stands, and one that only one of them writes is removed from that one. So an attribute that a sample lacks makes no difference by presence, value or place, while one that both write at different places does (UI-WEB-396).
A sample has no one form: the relation is not transitive. A sample with no owned attribute is indistinct both from one that writes `a b` and from one that writes `b a`, and those two are distinct.
For an indistinct pair, an instance that carries no attribute that only one of the two samples writes expands to the same bytes for either state once every place it owns is its own, so a state named wrongly is caught neither by `check` nor by `refresh` (UI-WEB-333).

### UI-WEB-612 — A place inside a content or a node that the neutral form empties is no place of its own
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-396, UI-WEB-416, UI-WEB-433, UI-WEB-492, UI-WEB-497, UI-WEB-541, UI-WEB-611

Where the neutral form (UI-WEB-391) empties a content or removes a node, a mark, an owned attribute (UI-WEB-611) or an owned root tag (UI-WEB-416) inside it takes no part, whatever kinds of mark the outer and the inner place are and however deep they nest. So `check` judges such a pair like any other: two states that differ only inside the emptied place are indistinct (UI-WEB-390), and a difference outside it keeps them distinct. The start tag of an element whose content alone is emptied lies outside that place, so its own places are emptied as ever.

### UI-WEB-392 — The finding is `EMBED-STATE-INDISTINCT <file>:<line> <ID> <S1> <S2>`, one per pair, at the sample of the state that comes second, and it fails the run
- **kind:** req
- **depends:** UI-PAL-11, UI-WEB-153, UI-WEB-162, UI-WEB-164, UI-WEB-177, UI-WEB-390, UI-WEB-666

`<ID>` is the element, `<S1>` and `<S2>` the two states in the order of the resolved states (UI-PAL-11), `<file>` the sample file of `<S2>` and `<line>` the line of the start tag of the first element tagged with the element in that sample (UI-WEB-177). One line is printed for each indistinct pair, so three states that are pairwise indistinct print three lines.
The line sorts with the other findings (UI-WEB-162) and is a finding like them: exit status 1, and no `ui-web-embed: OK` line. The counts of the OK line are instances, so a pair is in neither (UI-WEB-162), and the finding has no debt form: `DEBT-EMBED-DRIFT` of UI-WEB-164 never applies, since no instance is drifted and nothing is tolerated for an older version. The finding is the same whether or not an instance names either state.
The line may end with the tail of UI-WEB-666, which follows `<S2>` and leaves what stands before it unchanged.

### UI-WEB-393 — `--elements`, `--only` and `--release` narrow the instances `check` judges and never the pairs of states of the samples
- **kind:** req
- **depends:** UI-WEB-154, UI-WEB-163, UI-WEB-164, UI-WEB-372, UI-WEB-390, UI-WEB-392

A run with `--elements <file>` or `--only <ID>[:<state>]` still judges every pair of states of every palette element (UI-WEB-390), because a change to one state of an element decides whether that element's states stay distinct whatever is embedded or listed. An element or state named by either option that the palette lacks is exit 2 as before (UI-WEB-154).
`--release` changes nothing here: the finding of UI-WEB-392 is the same with and without it (UI-WEB-164), as the findings at the declarations of the samples are (UI-WEB-372).

### UI-WEB-394 — `refresh` reports the same finding for a pair of indistinct states and never rewrites a sample for it
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-154, UI-WEB-373, UI-WEB-390, UI-WEB-392, UI-WEB-393

`refresh` judges every pair of states of every palette element as UI-WEB-390 says and prints the line of UI-WEB-392 for an indistinct one, sorted with its other findings (UI-WEB-153), whatever its `--only` (UI-WEB-393). The line is a finding, so the exit status is 1 (UI-WEB-154). The sample is left byte for byte as it is, as for a refused declaration (UI-WEB-373): the tool never invents a difference between two states, and the instances of the samples are still rewritten.
