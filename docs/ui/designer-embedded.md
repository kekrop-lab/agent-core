### UI-DSG-60 — The Designer's instructions of the web layer name `ui-web-embed.cjs refresh` as the way to bring the instances of other elements up to date after the sample of an element changes
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-152, UI-WEB-184, UI-DSG-39

The text the web layer gives the Designer (`stack/ui-web`, the file its index routes to the designer) names `ui-web-embed.cjs refresh` (UI-WEB-150) as the way to bring the instances of other elements in samples up to date after the sample of an element changes, instead of editing each by hand, and to commit the rewritten samples. It tells the Designer to write `data-ds-state` on every instance it authors (UI-WEB-152). It says that the command needs no Storybook build and no browser (UI-WEB-184), and that an instance is built from the sample of its element, never from the code or a story.

### UI-DSG-61 — The Designer's instructions of the web layer name `ui-web-embed.cjs check` and the screenshot job's use of it, and say that `refresh` clears each drift
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-162, UI-WEB-164, UI-WEB-165, UI-WEB-580, UI-DSG-60

The text the web layer gives the Designer (the file its index routes to the designer) names `ui-web-embed.cjs check` (UI-WEB-161) as the command that reports, without writing, the instances that `refresh` would rewrite, to be run before a sample is committed. It says that the screenshot job runs it (UI-WEB-165), that an `EMBED-DRIFT` fails the job and a `DEBT-EMBED-DRIFT` fails it only in the release run (UI-WEB-164), and that running `refresh` (UI-DSG-60) and committing the result clears them. It also says that an element with no `data-ds-state` is not judged by `check` (UI-WEB-162), so the check protects only the instances the Designer marked. It says that the part `of them <N> in <M> samples that hold no mark` of the OK line (UI-WEB-580) means that N of the unmarked copies stand in M sample files with no `data-ds-state` at all.

### UI-DSG-62 — The Designer's instructions of the web layer say how to author an instance: the state, then text overrides and slot fills at the places the sample of the element marks
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-173, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-DSG-60, UI-DSG-77, UI-DSG-111

The text the web layer gives the Designer tells how to author an instance (UI-WEB-173): write the element tagged with `data-ds` and `data-ds-state` (UI-WEB-152) and run `refresh` to expand it. To override a text, write the new text, or the new attribute value, at the place the sample of the element marks with that entry, and name the entry in `data-ds-text` on that element (UI-WEB-174, UI-WEB-176). To fill a slot, write `data-ds-slot` with its name on the element the sample marks with it and put the content inside, instances included (UI-WEB-175). To give an attribute that the sample declares as owned its own value or no value, write it on the element and list it in `data-ds-attr` (UI-DSG-77). A node slot is filled as UI-DSG-111 says. A second `refresh` then changes nothing.

### UI-DSG-63 — The Designer's instructions of the web layer say to mark texts and slots in the own sample, to give parent classes only through `data-ds-class`, and how each finding is cleared
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-179, UI-WEB-181, UI-WEB-182, UI-WEB-186, UI-WEB-187, UI-DSG-62

The text the web layer gives the Designer tells to mark, in the samples of an element, the texts an instance may override and the slots it may fill (UI-WEB-174, UI-WEB-175), a container element marking its slots before its instances carry content. It tells to put a layout class on an instance only in `data-ds-class`, and only a class the parent owns and the element does not (UI-WEB-179); the parent of an instance in a screen or a layout is that screen or layout, which owns the classes on its own nodes outside every instance (UI-WEB-186). A class on an instance root that the element's sample lacks and `data-ds-class` omits is a finding, never dropped.
It says that each finding of UI-WEB-181, UI-WEB-182 and UI-WEB-187 leaves the instance untouched and is cleared by editing the instance or the sample of its element, since the tool never guesses.

### UI-DSG-104 — The Designer's instructions of the web layer say how to let an instance carry a text-valued attribute that the sample does not hold, in any state, with a `<name>@<attr>` entry
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-248, UI-WEB-464, UI-WEB-465, UI-WEB-466, UI-WEB-467, UI-WEB-468, UI-DSG-63, UI-DSG-77

The text the web layer gives the Designer tells that an attribute `value`, `placeholder`, `aria-label`, `title` or `alt` that only some callers pass is marked in the sample with a `<name>@<attr>` entry on an element that lacks the attribute (UI-WEB-464): an instance lists the entry and carries the attribute with its own value, or does not list it and has no attribute. The entry applies in every state, a state sample without the mark not removing it, and a state holding the attribute there makes it an ordinary text mark (UI-WEB-467), and `convert` infers an optional entry only where no state holds it and writes it into every state sample that holds the node (UI-WEB-468). It tells that the expansion writes it at the end of the start tag (UI-WEB-465), and that it is no state, so a copy or an instance carrying it combines with any state (UI-WEB-466).

### UI-DSG-105 — The Designer's instructions of the web layer say what is refused or flagged around an optional `<name>@<attr>` entry: two names, indistinct states, `hidden` and an owned text attribute
- **kind:** req
- **depends:** UI-WEB-396, UI-WEB-467, UI-WEB-470, UI-DSG-77, UI-DSG-104

The text the web layer gives the Designer tells that two names for one attribute at one node in different state samples make the sample unparsable (UI-WEB-467), and that two states differing only by the mark of an optional entry or by its attribute's value are indistinct (UI-WEB-396). It tells that `hidden` stays a state, and that neither it nor a text-valued attribute is declared in `data-ds-attr` (UI-WEB-470, UI-DSG-77).

### UI-DSG-70 — The Designer's instructions of the web layer say how to author an instance of several states: the names of declared states in `data-ds-state`, and `refresh` writes the palette order
- **kind:** req
- **depends:** UI-WEB-218, UI-WEB-219, UI-WEB-221, UI-WEB-225, UI-DSG-62

The text the web layer gives the Designer tells that an instance may name several declared states of its element in `data-ds-state`, separated by spaces, each once (UI-WEB-218), for example `compact ghost`, and that any set of declared states may be combined. It says that the names may be written in any order and that `refresh` composes the instance and writes them in the order of the palette (UI-WEB-219, UI-WEB-221), `check` reporting another order as drift.
It says that text overrides, slot fills and parent classes are written as for an instance of one state (UI-DSG-62, UI-WEB-225).

### UI-DSG-71 — The Designer's instructions of the web layer say what the `base` key is and that a state meant for combinations holds only its own difference from the base state
- **kind:** req
- **depends:** UI-PAL-13, UI-PAL-14, UI-PAL-15, UI-WEB-220, UI-WEB-224, UI-WEB-392, UI-DSG-80

The text the web layer gives the Designer tells that an instance of several states is composed against the base state of its element: the state named by `base` in the passport (UI-PAL-13), else `default`, and that an element with neither cannot be combined (UI-WEB-224). It says that `base` resolves under `extends` (UI-PAL-14) and that naming a state the element does not declare makes the passport malformed (UI-PAL-15).
It tells that a state meant for combinations is a sample of the base state that differs from it only by the change of that state: the tool takes the difference from the base sample (UI-WEB-220), so a sample that changes more makes every combination carry that change. That change is at a place no instance owns (UI-DSG-80), or the state is an `EMBED-STATE-INDISTINCT` with the base state (UI-WEB-392).

### UI-DSG-72 — The Designer's instructions of the web layer say how each finding of a combination is cleared and that nonsense combinations are caught on review, not by the tool
- **kind:** req
- **depends:** UI-WEB-218, UI-WEB-222, UI-WEB-223, UI-WEB-224, UI-DSG-63

The text the web layer gives the Designer tells that `EMBED-DUPLICATE-STATE`, `EMBED-NO-BASE` and `EMBED-STATE-CONFLICT` (UI-WEB-218, UI-WEB-224, UI-WEB-222) leave the instance untouched and are cleared by editing it or the palette: drop the repeated name, declare a base state, or change the sample of one of the two states, since the tool never picks a side (UI-DSG-63).
It says that a conflict at a place that the instance overrides with a `data-ds-text` entry, at an attribute that the sample declares owned or at a filled slot is no finding and gets no warning (UI-WEB-223), and that the tool judges no combination for sense: whether the combination is right is the Designer's review.

### UI-DSG-77 — The Designer's instructions of the web layer say how to declare an attribute that an instance owns, what is refused and why, and that the tool never infers a declaration
- **kind:** req
- **depends:** UI-WEB-247, UI-WEB-248, UI-WEB-250, UI-WEB-251, UI-WEB-255, UI-WEB-261, UI-DSG-63, UI-DSG-78, UI-DSG-79, UI-DSG-144

The text the web layer gives the Designer tells to declare, in a sample or the spec (UI-DSG-144), the attributes that an instance owns on an element: write `data-ds-attr` with their names on that element (UI-WEB-247). The instance carries each one with its own value or without it, lists the ones it carries in its own `data-ds-attr` on that element, and the sample's value is no default (UI-WEB-251). It says that the declaration is the Designer's decision, made by hand, and that `convert` never infers it (UI-WEB-255).
It tells what is refused, as a sample that breaks the rules of the marks: `class`, `style` except as UI-DSG-78 tells, `hidden`, any `data-ds` attribute, the five text-valued attributes and any attribute that a stylesheet reads for the element with an attribute selector or an `attr()` (UI-WEB-248, UI-WEB-250, UI-WEB-261), since what a stylesheet reads is a visual state of the palette and is declared as a state, never owned by an instance. UI-DSG-79 tells how it is cleared.

### UI-DSG-78 — The Designer's instructions of the web layer say how to let an instance own custom properties in `style`, and what is refused
- **kind:** req
- **depends:** UI-PAL-17, UI-PAL-18, UI-WEB-380, UI-WEB-381, UI-WEB-382, UI-WEB-383, UI-WEB-385, UI-WEB-389, UI-DSG-77

The text the web layer gives the Designer tells that an element lets its instances own CSS custom properties through `style` in two steps: list their names in `customProperties` of the element's own passport (UI-PAL-17), and write `data-ds-attr="style"` on the root of the sample of each state that needs it (UI-WEB-380). It says that the list is not inherited, so an element that extends another lists its own names (UI-PAL-18).
It tells what is refused: a `style` entry without the list or off the root (UI-WEB-380), and a `style` value of a sample or an instance that holds a real CSS property, a custom property outside the list, a `{`, a `}`, a `&` (a character reference is never decoded) or a declaration of the wrong shape, a name with whitespace inside it included (UI-WEB-381, UI-WEB-382, UI-WEB-383, UI-WEB-389). It says that `convert` leaves a copy with such a value unmatched (UI-WEB-385), and that the values themselves are not judged beyond that.

### UI-DSG-79 — The Designer's instructions of the web layer say that a refused declaration of an owned attribute is cleared by removing the name or by making the attribute a state
- **kind:** req
- **depends:** UI-WEB-248, UI-DSG-77

The text the web layer gives the Designer tells that a declaration refused by UI-WEB-248 is cleared by removing the name from `data-ds-attr` or by making the attribute a state of the element.

### UI-DSG-100 — The Designer's instructions of the web layer say that a composite owns the attributes that a nested instance outside every fill declares owned, and that nothing passes through an open fill
- **kind:** req
- **depends:** UI-WEB-337, UI-WEB-453, UI-WEB-454, UI-WEB-455, UI-WEB-456, UI-DSG-77, UI-DSG-91

The text the web layer gives the Designer tells that an attribute that the sample of a composite records in `data-ds-attr` on a nested instance outside every slot fill, or on a node inside it that its element declares owned, is an owned attribute of every instance of the composite (UI-WEB-453), as inside the fill of a closed slot (UI-DSG-91): each instance carries its own value or none, lists the names it carries in the `data-ds-attr` of that node, and the value in the sample is no default. It says that `refresh` keeps it, that `check` finds no drift there (UI-WEB-454) and that `convert` matches a copy that differs only there, by value or by presence, and converts it with its own values (UI-WEB-455).
It tells that a node inside the fill of an open slot stays the nearest instance's and that what the nested element may not own, as UI-DSG-77 tells, is no place of the composite (UI-WEB-456, UI-WEB-337).

### UI-DSG-101 — The Designer's instructions of the web layer say that an owned attribute of a nested instance is no change between two states of the composite
- **kind:** req
- **depends:** UI-WEB-457, UI-WEB-611, UI-DSG-80, UI-DSG-88, UI-DSG-100

The text the web layer gives the Designer tells that an owned attribute of a nested instance outside every fill is an owned place like any other (UI-WEB-457): two states of the composite whose samples differ only in its value or presence, a link target of a nested link for example, are `EMBED-STATE-INDISTINCT`, since an instance writes its own value whatever state it names, so every state needs a change of its own elsewhere (UI-DSG-80), as for an owned root tag (UI-DSG-88). It says that the place of the attribute in the start tag counts as a change only where both samples write it (UI-WEB-611).

### UI-DSG-80 — The Designer's instructions of the web layer say to give every state of an element an own change at a place no instance owns
- **kind:** req
- **depends:** UI-WEB-391, UI-WEB-433, UI-WEB-609, UI-WEB-611, UI-DSG-77, UI-DSG-85, UI-DSG-89

The text the web layer gives the Designer tells to give every state of an element, the base state included, a change of its own at a place that no instance owns: a class of the root, a text that no entry marks, the structure, or an attribute that neither `data-ds-attr` nor, on the root, `ownedAttributes` declares (UI-WEB-391, UI-WEB-609). A text, the content of a slot that an instance can fill or an owned attribute that differs between two states is no such change, since an instance writes its own there whatever state it names; the place of an owned attribute in the start tag is one only where both samples write it (UI-WEB-611), and so is the fill of a closed slot outside the marks inside it (UI-DSG-85, UI-WEB-433). What `EMBED-STATE-INDISTINCT` means is told by UI-DSG-89.

### UI-DSG-89 — The Designer's instructions of the web layer say what `EMBED-STATE-INDISTINCT` means
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-392, UI-DSG-61, UI-DSG-80, UI-DSG-81

The text the web layer gives the Designer says that `EMBED-STATE-INDISTINCT <file>:<line> <ID> <S1> <S2>` (UI-WEB-392) means that the two named states differ only at places an instance owns, so an instance cannot be told to be in one of them rather than the other and `check` can never catch a state named wrongly (UI-WEB-390). It tells that the line is printed for the samples whether or not an instance names either state, that it fails `check` (UI-DSG-61) and `refresh`, and that only a change of a sample or of the passport clears it (UI-DSG-81).

### UI-DSG-81 — The Designer's instructions of the web layer say how `EMBED-STATE-INDISTINCT` is cleared, and that the tool never invents the difference
- **kind:** req
- **depends:** UI-WEB-393, UI-WEB-394, UI-DSG-63, UI-DSG-80

The text the web layer gives the Designer tells to clear the finding by editing the sample of the state named second so that it differs from the sample of the state named first at a place no instance owns (UI-DSG-80), or by removing a state that stands for no visible difference, or, where the attribute is a real look of the state, by no longer declaring it owned. It says that changing the default text, the default content of a slot that an instance can fill or the value of an owned attribute clears nothing, and that `refresh` never writes a sample for the finding (UI-WEB-394), since the tool never guesses (UI-DSG-63).
It tells that the finding is judged for every state sample of every element on every run, whatever `--elements`, `--only` and `--release` select (UI-WEB-393), so a sample that no Task changed is reported too, and that two states of one element that name one sample file are always a pair.

### UI-DSG-82 — The Designer's instructions of the web layer say that an owned `style` is no change between two states and a `style` the sample does not declare owned is
- **kind:** req
- **depends:** UI-WEB-384, UI-DSG-78, UI-DSG-80

The text the web layer gives the Designer tells that an owned `style` (UI-DSG-78) is an owned attribute like any other (UI-WEB-384): a difference in its value or presence between two states is no change of their own (UI-DSG-80), since an instance writes its own `style` whatever state it names. It says that a `style` that the sample does not declare owned stays part of the sample, so a difference there is such a change.

### UI-DSG-83 — The Designer's instructions of the web layer say when to write `data-ds-closed-slot` and what it does
- **kind:** req
- **depends:** UI-WEB-397, UI-WEB-398, UI-WEB-399, UI-WEB-330, UI-WEB-430, UI-DSG-62, UI-DSG-91

The text the web layer gives the Designer tells to write `data-ds-closed-slot="<name>"`, with one slot name equal to the `data-ds-slot` name of the same element, on the slot element of a nested instance in the sample of an element X when X renders that slot itself, in every instance, instead of letting its instances fill it: the content differs between the states of X, or no instance of X is meant to change it (UI-WEB-397). It says that the fill is then X's own markup: the expansion writes it as the sample holds it, `refresh` keeps it, `check` compares it, and an instance of X lists no fill for the name (UI-WEB-398, UI-WEB-399), while the marks of the nested instances inside the fill stay marks of X (UI-WEB-430, UI-DSG-91).
It tells that without the attribute the slot passes through (UI-WEB-330), and that no command writes the attribute for the Designer.

### UI-DSG-84 — The Designer's instructions of the web layer say what is refused for `data-ds-closed-slot` and how each refusal is cleared
- **kind:** req
- **depends:** UI-WEB-401, UI-WEB-402, UI-WEB-404, UI-WEB-427, UI-WEB-442, UI-DSG-63, UI-DSG-83

The text the web layer gives the Designer tells that `EMBED-CLOSED-SLOT <file>:<line> <name> <reason>` (UI-WEB-401) is printed for a value that is not equal to the `data-ds-slot` name of its own element (another name, several names, an empty value), and for an attribute at a place that UI-WEB-427 does not allow: it belongs on the slot element of a nested instance in the sample of the element that fills the slot itself, and elsewhere (a screen, a layout, a fill) it stands only where the expansion of an instance writes it. It tells that each is cleared by correcting the name or by removing the attribute, that the line fails `check` and `refresh` and that `refresh` never edits the sample for it (UI-WEB-402), since the tool never guesses (UI-DSG-63).
It says that `convert` leaves an existing attribute as written and writes none into a sample or a copy; an instance it writes carries the attribute only where the expansion of its sample writes it (UI-WEB-404, UI-WEB-442).

### UI-DSG-85 — The Designer's instructions of the web layer say that the fill of a closed slot is a change of the state that no instance owns
- **kind:** req
- **depends:** UI-WEB-400, UI-WEB-433, UI-DSG-80, UI-DSG-81, UI-DSG-83

The text the web layer gives the Designer tells that two states of an element that differ only inside the fill of a closed slot, at a place that is no mark of a nested instance, are distinct (UI-WEB-400, UI-WEB-433): the fill is X's own markup, so it is a change at a place no instance owns (UI-DSG-80), the one slot content that is, and writing `data-ds-closed-slot` on that slot clears `EMBED-STATE-INDISTINCT` for such a pair (UI-DSG-81). It says that this applies only when the element means to render the slot itself, and that the attribute is no way to silence the finding for a slot that instances are meant to fill (UI-DSG-83).

### UI-DSG-90 — The Designer's instructions of the web layer say how a closed slot behaves in an instance of several states and how its conflicts are cleared
- **kind:** req
- **depends:** UI-WEB-426, UI-WEB-428, UI-WEB-429, UI-DSG-72, UI-DSG-83

The text the web layer gives the Designer tells that `data-ds-closed-slot` is an attribute of a state sample like any other in a combination of states (UI-WEB-426): it is kept when the base state and the named states agree on it, and a combination never closes or reopens a slot while another of its states changes what that slot holds (UI-WEB-428). It says that such a pair, and two states that write the attribute differently, give `EMBED-STATE-CONFLICT`, which an instance can never clear because it cannot fill a closed slot (UI-WEB-429), and that `convert` reports a set of such states as `CONVERT-UNMATCHED` with `states conflict at <place>`.
It tells that the conflict is cleared as every other one is (UI-DSG-72): by making the states agree on the attribute, or by moving the change of the fill into the state that also closes or reopens the slot.

### UI-DSG-91 — The Designer's instructions of the web layer say that a closed slot removes only the slot from the places of the element, and that the marks inside its fill are told apart by their nodes
- **kind:** req
- **depends:** UI-WEB-430, UI-WEB-431, UI-WEB-435, UI-DSG-83, UI-DSG-92

The text the web layer gives the Designer tells that `data-ds-closed-slot` takes only the slot as a whole out of the places of the element X: the nested instances inside the fill keep their `data-ds-text`, `data-ds-slot` and `data-ds-attr` marks as marks of X, at any depth and inside a closed slot nested in the fill (UI-WEB-430, UI-WEB-435). The slots inside it are told by UI-DSG-92. It says that such a mark is told by its node in the fill and not by its name, so a heading and a text that both record `text-1` in a closed fill are two marks that collide with nothing (UI-WEB-431).
It tells that the fill is therefore not the place to rely on a name being unique, and that a mark of that name elsewhere in X stays a separate mark (UI-DSG-83).

### UI-DSG-92 — The Designer's instructions of the web layer say that `refresh` keeps an instance's values at the marks inside a closed fill and falls back to the sample's default for a value it cannot pair
- **kind:** req
- **depends:** UI-WEB-432, UI-WEB-436, UI-DSG-60, UI-DSG-61, UI-DSG-91

The text the web layer gives the Designer tells that `refresh` writes the closed fill of an instance from the sample of the element and puts the instance's own texts, slot contents and owned attributes back at the marks inside it, paired by node (UI-WEB-432), and that `check` reports drift only outside those marks (UI-DSG-61). It says that a value whose node, tag or name matches no mark of the sample, for instance after the structure of the closed fill was changed, is not moved to another mark: the sample's default is written there and the value is dropped (UI-WEB-436), so the Designer rereads the instances after changing the structure of a closed fill and runs `refresh` (UI-DSG-60).

### UI-DSG-93 — The Designer's instructions of the web layer say how the states and `convert` treat the marks inside a closed fill
- **kind:** req
- **depends:** UI-WEB-433, UI-WEB-434, UI-WEB-437, UI-WEB-439, UI-DSG-81, UI-DSG-85, UI-DSG-91, UI-DSG-131

The text the web layer gives the Designer tells that two states whose closed fills differ by an extra nested instance, a node or a text outside the marks are distinct, and that two states that differ only by the text, slot content or owned attribute value at a mark inside the fill are `EMBED-STATE-INDISTINCT`, cleared as UI-DSG-81 says by a change at a place no instance owns (UI-WEB-433, UI-DSG-85).
The slot rule inside a closed fill is told by UI-DSG-131.
It says that `convert` treats those marks as places of the element; any other difference inside a closed fill leaves the copy unmatched as it stands, and an inferred slot mark at the root of the element then converts it, `CONVERT-UNMATCHED` only where none can be inferred (UI-WEB-434, UI-WEB-439).
### UI-DSG-106 — The Designer's instructions of the web layer say that a text entry or an owned attribute inside an own fill of a nested instance is a mark of the element
- **kind:** req
- **depends:** UI-WEB-471, UI-WEB-472, UI-WEB-473, UI-WEB-474, UI-WEB-475, UI-WEB-476, UI-DSG-91

The text the web layer gives the Designer tells that the fill of a slot of a nested instance that is no mark of the element (listed in `data-ds-closed-slot`, closed implicitly, or a name recorded on several nodes or marked on the element's own markup) is the element's own markup, built into the nested element's state sample or written in the sample (UI-WEB-471). It says that a `data-ds-text` entry or a `data-ds-attr` owned attribute written in the sample on a node inside such a fill is a mark of the element when valid and accepted by the element, told by its node and not by its name (UI-WEB-472, UI-WEB-473).
It says that an instance overrides such a mark, that `refresh` keeps the value and `check` accepts it, that `convert` lets a copy differ there, and that any other difference in the fill leaves it unmatched (UI-WEB-474, UI-WEB-475). It says that two states that differ only at such a mark stay distinct, and are `EMBED-STATE-INDISTINCT` below a listed slot (UI-WEB-476).

### UI-DSG-96 — The Designer's instructions of the web layer say that a copy at a closed slot matches with or without the attribute and the records that the expansion writes there
- **kind:** req
- **depends:** UI-WEB-442, UI-WEB-443, UI-WEB-444, UI-WEB-446, UI-DSG-93

The text the web layer gives the Designer tells that `convert` does not require of a copy the `data-ds-closed-slot` attribute or the records that the expansion writes at a closed node and inside its fill, and that a copy that already carries them as the expansion writes them matches too (UI-WEB-442, UI-WEB-443). It says that the instance `convert` writes carries them as the expansion writes them, whether the closed slot is in the sample of the element or in the sample of an element nested in it, at any depth (UI-WEB-446), and that any other difference inside a closed fill outside the marks still keeps the copy from matching (UI-WEB-444).
### UI-DSG-86 — The Designer's instructions of the web layer say how to declare the root tags that an instance owns, what is refused, and that the tool never infers a declaration
- **kind:** req
- **depends:** UI-PAL-19, UI-PAL-20, UI-WEB-407, UI-WEB-410, UI-WEB-411, UI-WEB-414, UI-DSG-77

The text the web layer gives the Designer tells that an element lets its instances choose their root tag, a heading whose level the caller picks for example, in two steps: list the tags in `ownedTags` of the element's own passport, a non-empty array of distinct lower-case tag names (UI-PAL-19), and write the root of the sample of every state with a tag from that list (UI-WEB-410). It says that the list is not inherited, so an element that extends another lists its own tags (UI-PAL-20).
It tells what is refused: an empty list, a repeated or ill-formed name, and a sample whose root tag is outside the list, which is judged for every state sample on every run (UI-WEB-411). It says that the declaration is the Designer's decision, made by hand, and that `convert` never infers it from copies (UI-WEB-414), as it never infers an owned attribute (UI-DSG-77).

### UI-DSG-87 — The Designer's instructions of the web layer say how an instance and a composite choose a root tag, that no record is written for it, and how a refused tag is cleared
- **kind:** req
- **depends:** UI-WEB-408, UI-WEB-409, UI-WEB-412, UI-WEB-413, UI-WEB-414, UI-WEB-448, UI-DSG-63, UI-DSG-86, UI-DSG-98

The text the web layer gives the Designer tells that an instance of such an element writes the tag it wants on its root, and that an instance of a composite does the same at the root of a nested instance whose element lists tags, within the list of that nested element (UI-WEB-412), a node inside an open slot fill excepted, and that it does the same at a nested root inside a closed fill (UI-WEB-448, UI-DSG-98). It says that no record is written for the tag, since the tag at the node is the whole choice (UI-WEB-413), and that `refresh` keeps it and `check` finds no drift at it (UI-WEB-409).
It tells that a tag outside the list is `EMBED-TAG-REFUSED <file>:<line> <ID> <state> <tag> <set>` (UI-WEB-408), which leaves the instance untouched and is cleared by choosing a tag from the named list or, by hand, by adding the tag to the list of the element, and that a copy with such a tag stays unmatched in `convert` with the place `root tag` (UI-WEB-414), since the tool never guesses (UI-DSG-63).

### UI-DSG-88 — The Designer's instructions of the web layer say that an owned root tag is no change between two states
- **kind:** req
- **depends:** UI-WEB-416, UI-DSG-80, UI-DSG-86, UI-DSG-99

The text the web layer gives the Designer tells that the root tag of an element that lists `ownedTags` is an owned place like any other (UI-WEB-416): two states whose samples differ only in it are `EMBED-STATE-INDISTINCT`, since an instance writes its own tag whatever state it names, so every state of such an element needs a change of its own elsewhere (UI-DSG-80). It says that the tag of a sample inside a nested instance counts the same when the nested element lists tags and the instance stands outside every fill; inside a closed fill it does not (UI-DSG-99).

### UI-DSG-98 — The Designer's instructions of the web layer say that a nested root inside a closed fill lets an instance choose its root tag too
- **kind:** req
- **depends:** UI-WEB-448, UI-WEB-449, UI-WEB-450, UI-WEB-451, UI-DSG-86, UI-DSG-87, UI-DSG-91

The text the web layer gives the Designer tells that a nested instance inside the fill of a closed slot (`data-ds-closed-slot`, written or implicit), at any depth, whose element lists `ownedTags` lets an instance of the composite choose its root tag within that list (UI-WEB-448): the instance writes the tag at that node, with no record, `refresh` keeps it and `check` finds no drift at it (UI-WEB-450). It says that a node is told by its place in the fill and not by its name (UI-DSG-91).
It tells that a tag outside the list is `EMBED-TAG-REFUSED` naming the nested element and its list (UI-WEB-449), cleared as in UI-DSG-87, and that a copy with a listed tag there is matched by `convert` with no record (UI-WEB-451). It says that a nested root inside an open fill is no such place.

### UI-DSG-99 — The Designer's instructions of the web layer say that two states that differ only in a root tag inside a closed fill stay distinct
- **kind:** req
- **depends:** UI-WEB-452, UI-DSG-88, UI-DSG-98

The text the web layer gives the Designer tells that the neutral form keeps the root tag of a nested instance inside a closed fill as written (UI-WEB-452): two states of the composite whose samples differ there only in such a tag are not `EMBED-STATE-INDISTINCT`, unlike a tag outside every fill (UI-DSG-88).
It says that this holds although an instance of the composite may then write its own tag at that node (UI-DSG-98), so a state is not to rely on that tag to be told apart from another state.

### UI-DSG-144 — The Designer's instructions of the web layer say when to declare an owned attribute in the spec, and that a listed attribute is no change between two states
- **kind:** req
- **depends:** UI-PAL-40, UI-WEB-251, UI-WEB-603, UI-WEB-604, UI-WEB-609, UI-DSG-77, UI-DSG-80

The text the web layer gives the Designer names both ways of declaring an owned attribute: `ownedAttributes` in the spec (UI-PAL-40), for an attribute of the root that every state may carry, and `data-ds-attr` in a sample, for one state or for an inner element (UI-WEB-603).
It tells that a listed attribute is owned in every state (UI-WEB-609): two states whose samples differ only in it are `EMBED-STATE-INDISTINCT`, so each state needs a change of its own elsewhere (UI-DSG-80). It says that adding a name to the list makes the value that a state sample writes there no default (UI-WEB-604).
So where a state sample writes a listed name on the root undeclared, an instance of that state that carries it has no record of it: `check` reports drift and `refresh` removes the attribute (UI-WEB-251). After adding the name and before `refresh`, the Designer writes it into the `data-ds-attr` of each instance that must keep it.

### UI-DSG-145 — The Designer's instructions of the web layer say how `EMBED-OWNED-REFUSED` is cleared
- **kind:** req
- **depends:** UI-WEB-606, UI-WEB-608, UI-DSG-77

The text the web layer gives the Designer tells that `EMBED-OWNED-REFUSED` (UI-WEB-606) names the spec and the element, that the instances and copies of that element are left as they are until it is cleared (UI-WEB-608), and that it is cleared by removing the name from `ownedAttributes` or by making the attribute a state of the element.
