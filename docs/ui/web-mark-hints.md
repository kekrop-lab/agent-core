### UI-WEB-665 — An `EMBED-STATE-INDISTINCT` line gets a tail only when the tool has tried a closed slot and it clears the pair
- **kind:** req
- **depends:** UI-WEB-330, UI-WEB-390, UI-WEB-391, UI-WEB-392, UI-WEB-397, UI-WEB-430, UI-WEB-666, UI-WEB-670

The line of UI-WEB-392 ends with the tail of UI-WEB-666 only as follows. For each slot of a nested instance that passes through as a mark (UI-WEB-330, UI-WEB-430), the tool writes `data-ds-closed-slot` with the slot name (UI-WEB-397) on that slot element in every state sample that has it, in memory, one slot at a time (UI-WEB-670). The slot clears the pair when the neutral forms (UI-WEB-391) of its two samples then differ and UI-WEB-670 allows a tail.
The tail is printed when at least one slot clears the pair and the two samples differ nowhere else: the markups that the neutral forms are made from, before anything is emptied, are byte-equal once the content of every clearing slot is left out.
So a pair that differs also at an owned place outside those contents, a pair of equal samples and a pair that only two such attributes together would separate get no tail (UI-WEB-390).

### UI-WEB-666 — The tail of an `EMBED-STATE-INDISTINCT` line names the slot, the nested element and `data-ds-closed-slot`
- **kind:** req
- **depends:** UI-WEB-162, UI-WEB-392, UI-WEB-394, UI-WEB-665

With one clearing slot (UI-WEB-665) the line continues after `<S2>` with `; the samples differ only inside slot "<slot>" of <NID>: data-ds-closed-slot="<slot>" on it, directly behind data-ds-slot, in every state sample makes that content part of the state`. `<slot>` is the slot name and `<NID>` the element of the nested instance whose slot it is.
With several, `inside <N> slots, the first "<slot>" of <NID>` stands in place of `inside slot "<slot>" of <NID>`, `<N>` counting the clearing slots and the first being the first in document order in the sample of `<S2>`. The attribute on that one slot element, in every state sample that has it, clears the finding for the pair.
The line sorts whole, the tail included, by byte order with the other lines (UI-WEB-162). The tail changes no finding and no exit status, and `refresh` prints the same line (UI-WEB-394).

### UI-WEB-667 — An `EMBED-DRIFT` line gets a tail only when the tool has tried a node slot on each nested instance of another state and the drift goes
- **kind:** req
- **depends:** UI-WEB-162, UI-WEB-164, UI-WEB-485, UI-WEB-490, UI-WEB-493, UI-WEB-668, UI-WEB-670

A failing `EMBED-DRIFT` line (UI-WEB-162), never the debt line of UI-WEB-164, ends with a tail of UI-WEB-668 only when the instance would be clean but for nested instances that name other states than its element's sample writes there, each a state the nested element declares. The tool tries the mark in memory (UI-WEB-670), in one of two forms.
New slot: `data-ds-slot` with a free name goes on the root of each, in the instance and in every state sample of the element that has the node, and each is then a node slot (UI-WEB-485, UI-WEB-493) with no refusal (UI-WEB-490).
Existing slot: the sample already records a node slot on each of these roots and the instance nothing, so that name goes on the instance alone.
Either way `check` then reports no drift for the instance. So there is no tail where a slot is not possible, a root records something else or carries `data-ds-closed-slot`, only some of these roots have a slot in the sample, or another difference remains (an old tag, say).

### UI-WEB-668 — The tail of an `EMBED-DRIFT` line names the nested element, both states, the node slot and where to write it
- **kind:** req
- **depends:** UI-WEB-162, UI-WEB-178, UI-WEB-667

After `<state>` comes `; nested <NID> holds the state "<held>", the sample "<sampled>": <mark> lets a copy choose`. `<NID>` is the nested element, `<held>` and `<sampled>` its root's `data-ds-state` in the instance and in the sample, as written.
`<mark>` for a new slot (UI-WEB-667) is `data-ds-slot="<name>" on its root, <where>, in every state sample of <ID> and in this copy`, `<name>` printed literally; for an existing one `data-ds-slot="<slot>" on its root, <where>, in this copy`, `<slot>` the name in the sample. `<ID>` is the drifted element, `<where>` is `behind data-ds-state at the end of the start tag`.
With several it begins `; <N> nested instances hold another state than the sample, the first <NID> holds`, and `on its root` becomes `on the root of each, one name each` (new) or `on the root of the first and the name of its sample on each other` (existing). The first is in document order in the instance.
The line sorts whole; the tail changes no finding or exit status.

### UI-WEB-669 — `refresh` prints an `EMBED-NESTED-STATE` line for each instance in which it gives a nested instance another state
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-153, UI-WEB-162

`refresh` prints `EMBED-NESTED-STATE <file>:<line> <ID> <NID> "<old>" "<new>"` for each instance it writes in which it replaces the state of a nested instance: the same element at the same place, outside the fills it keeps, whose `data-ds-state` names other states after than before. A change in the order of the names alone is none. `<file>:<line>` and `<ID>` are those of the instance, as in UI-WEB-162, `<NID>` the nested element, `<old>` and `<new>` the values before and after. There is one line per instance: with several such nested instances it names the first in document order and ends with ` (first of <N>)`.
The line is no finding: it changes no exit status, no count and no byte that `refresh` writes (UI-WEB-150). It sorts with the other lines by byte order, before the `OK` line (UI-WEB-153). An instance that `refresh` leaves untouched prints none, and `check` and `convert` never print it.

### UI-WEB-670 — A tail is printed only when the trial of its mark leaves no failing finding that was not there before
- **kind:** req
- **depends:** UI-WEB-182, UI-WEB-390, UI-WEB-401, UI-WEB-490, UI-WEB-665, UI-WEB-667

The mark tried for a tail of UI-WEB-665 or UI-WEB-667 stands at the same place in every state sample of the element that has that place, not only in the samples of the pair or those the instance reads; a mark for the instance alone changes no sample. There is no tail when the attribute cannot stand in one of them, or when the trial gives a failing finding that was not there before, for the element's own state samples or, for a drift, for the instance: a pair of states that was distinct is indistinct then (UI-WEB-390), a mark is refused (UI-WEB-401, UI-WEB-490), a sample is no source (UI-WEB-182) or an instance in those samples drifts. Instances in other samples are not tried.
