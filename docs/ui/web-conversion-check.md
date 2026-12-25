### UI-WEB-585 — After `convert`, `check --release` reports no failing finding that it did not report before the run
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-162, UI-WEB-192, UI-WEB-320, UI-WEB-589

Take `check --release` (UI-WEB-162) before `convert` and after it on the same tree: every failing line of the second run is one of the first, compared without its line number and as many times as it occurs, drift aside. An `EMBED-DRIFT` or `DEBT-EMBED-DRIFT` line, whatever instance it names, is what the first `refresh` clears (UI-WEB-161), so drift stops no mark and no copy. Every other judgement `check` makes is held to, of an instance or of a whole sample, for a run with paths (UI-WEB-320) as without. A finding that was there before the run stops no mark and no copy that adds none. What an instance that `convert` writes must satisfy is not eased by this (UI-WEB-589).

### UI-WEB-586 — A mark that `check` would refuse is not written, and every other mark and copy is
- **kind:** req
- **depends:** UI-WEB-204, UI-WEB-468, UI-WEB-585, UI-WEB-588

`convert` withholds an inferred mark whose writing would add a failing finding (UI-WEB-585), such as `EMBED-SOURCE-UNPARSABLE` or `EMBED-STATE-INDISTINCT`. It withholds that mark alone and writes every other mark and copy, those of the same file included. Of marks refused only together, the later one is withheld, elements taken by ID, states in palette order and places in document order. The optional entry that UI-WEB-468 writes into several samples is one mark. No later write of the same run makes a withheld mark acceptable, so a second `convert` changes nothing (UI-WEB-204). A withheld mark has no `CONVERT-MARK` line, makes no element count as marked and holds no name (UI-WEB-588).

### UI-WEB-587 — A withheld mark prints `CONVERT-MARK-WITHHELD`, and a copy that needed it stays a copy with the reason `check:`
- **kind:** req
- **depends:** UI-WEB-207, UI-WEB-208, UI-WEB-325, UI-WEB-368, UI-WEB-586

The line is `CONVERT-MARK-WITHHELD <file>:<line> <ID> <state> text <entry> check: <code> line <n> <ID>`, with `slot <name>` in place of `text <entry>` for a slot: the mark as its `CONVERT-MARK` line would name it (UI-WEB-207), then the first finding it would add, read as UI-WEB-368 reads one, `<ID>` being the element of the mark where the finding names none. It is sorted with the other lines, a dry run prints it too, and it is a notice: counted in none of E, C, U and A, with no effect on the exit status (UI-WEB-208). A copy that a state or a set would have converted with the mark is `CONVERT-UNMATCHED` with the same `check:` reason, the first in byte order of several, and counts in U. A copy that converts without the mark is converted. A sample outside the scope of the paths gets no such line (UI-WEB-325).

### UI-WEB-588 — An inferred mark takes the name its place has in another state sample of the element, and else a name that none of them holds
- **kind:** req
- **depends:** UI-WEB-202, UI-WEB-221, UI-WEB-325, UI-WEB-468

A place is the text of a node, one attribute of it or its slot, and nodes of two state samples are one node when paired by path (UI-WEB-468). A place that another state sample of the element marks already, before the run or earlier in it, takes that name, that of the state first in the palette where they differ. Any other place takes the least `<n>` whose name no mark of its kind holds in any state sample of the element, so no composition (UI-WEB-221) has a name on two nodes. States are taken in palette order and places in document order. A mark already written is never renamed, and a mark not written for a sample outside the scope (UI-WEB-325) holds no name. States that hold no mark and infer the same places are thus named as each sample alone would be.

### UI-WEB-589 — An instance `convert` writes is accepted on its own, and one that holds the earlier content of a sample `convert` wrote is drift until `refresh`
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-210, UI-WEB-216, UI-WEB-365, UI-WEB-445, UI-WEB-585

The drift that UI-WEB-585 leaves aside is no licence for what `convert` writes: an instance is written only when, against the samples it is judged with, it differs from its expansion at most in insignificant whitespace (UI-WEB-365, UI-WEB-210, UI-WEB-216). An instance that was there before the run can hold the earlier content of a sample in which `convert` converts a copy, a copy inside a closed fill included (UI-WEB-445). It is drift from then on and stops no conversion; the first `refresh` writes the content of the sample into it (UI-WEB-161).

### UI-WEB-590 — A new finding that no mark and no copy explains stops `convert`: nothing is written and the exit status is 2
- **kind:** req
- **depends:** UI-WEB-208, UI-WEB-585, UI-WEB-586

When the judged result of a run holds a new failing finding (UI-WEB-585) that withholding no mark and no copy of the run removes, `convert` stops, in a dry run too. It writes no file, prints none of its lines and no summary line, and exits 2 with one message on standard error that says that nothing is written and names the finding. It marks a defect of the tool, and such a run is never written in part.
