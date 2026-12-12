### UI-DSG-60 — The Designer's instructions of the web layer name `ui-web-embed.cjs refresh` as the way to bring the instances of other elements up to date after the sample of an element changes
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-152, UI-WEB-184, UI-DSG-39

The text the web layer gives the Designer (`stack/ui-web`, the file its index routes to the designer) names `ui-web-embed.cjs refresh` (UI-WEB-150) as the way to bring the instances of other elements in samples up to date after the sample of an element changes, instead of editing each by hand, and to commit the rewritten samples. It tells the Designer to write `data-ds-state` on every instance it authors (UI-WEB-152). It says that the command needs no Storybook build and no browser (UI-WEB-184), and that an instance is built from the sample of its element, never from the code or a story.

### UI-DSG-61 — The Designer's instructions of the web layer name `ui-web-embed.cjs check` and the screenshot job's use of it, and say that `refresh` clears each drift
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-162, UI-WEB-164, UI-WEB-165, UI-DSG-60

The text the web layer gives the Designer (the file its index routes to the designer) names `ui-web-embed.cjs check` (UI-WEB-161) as the command that reports, without writing, the instances that `refresh` would rewrite, to be run before a sample is committed. It says that the screenshot job runs it (UI-WEB-165), that an `EMBED-DRIFT` fails the job and a `DEBT-EMBED-DRIFT` fails it only in the release run (UI-WEB-164), and that running `refresh` (UI-DSG-60) and committing the result clears them. It also says that an element with no `data-ds-state` is not judged by `check` (UI-WEB-162), so the check protects only the instances the Designer marked.

### UI-DSG-62 — The Designer's instructions of the web layer say how to author an instance: the state, then text overrides and slot fills at the places the sample of the element marks
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-173, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-DSG-60, UI-DSG-77

The text the web layer gives the Designer tells how to author an instance (UI-WEB-173): write the element tagged with `data-ds` and `data-ds-state` (UI-WEB-152) and run `refresh` to expand it. To override a text, write the new text, or the new attribute value, at the place the sample of the element marks with that entry, and name the entry in `data-ds-text` on that element (UI-WEB-174, UI-WEB-176). To fill a slot, write `data-ds-slot` with its name on the element the sample marks with it and put the content inside, instances included (UI-WEB-175). To give an attribute that the sample declares as owned its own value or no value, write it on the element and list it in `data-ds-attr` (UI-DSG-77). A second `refresh` then changes nothing.

### UI-DSG-63 — The Designer's instructions of the web layer say to mark texts and slots in the own sample, to give parent classes only through `data-ds-class`, and how each finding is cleared
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-179, UI-WEB-181, UI-WEB-182, UI-WEB-186, UI-WEB-187, UI-DSG-62

The text the web layer gives the Designer tells to mark, in the samples of an element, the texts an instance may override and the slots it may fill (UI-WEB-174, UI-WEB-175), a container element marking its slots before its instances carry content. It tells to put a layout class on an instance only in `data-ds-class`, and only a class the parent owns and the element does not (UI-WEB-179); the parent of an instance in a screen or a layout is that screen or layout, which owns the classes on its own nodes outside every instance (UI-WEB-186). A class on an instance root that the element's sample lacks and `data-ds-class` omits is a finding, never dropped.
It says that each finding of UI-WEB-181, UI-WEB-182 and UI-WEB-187 leaves the instance untouched and is cleared by editing the instance or the sample of its element, since the tool never guesses.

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
- **depends:** UI-WEB-247, UI-WEB-248, UI-WEB-250, UI-WEB-251, UI-WEB-255, UI-WEB-261, UI-DSG-63, UI-DSG-78, UI-DSG-79

The text the web layer gives the Designer tells to declare, in the sample of a state, the attributes that an instance owns on an element: write `data-ds-attr` with their names on that element (UI-WEB-247). The instance carries each one with its own value or without it, lists the ones it carries in its own `data-ds-attr` on that element, and the sample's value is no default (UI-WEB-251). It says that the declaration is the Designer's decision, made by hand, and that `convert` never infers it (UI-WEB-255).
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

### UI-DSG-80 — The Designer's instructions of the web layer say to give every state of an element an own change at a place no instance owns, and what `EMBED-STATE-INDISTINCT` means
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-392, UI-DSG-61, UI-DSG-77

The text the web layer gives the Designer tells to give every state of an element, the base state included, a change of its own at a place that no instance owns: a class of the root, a text that no entry marks, the structure, or an attribute that no `data-ds-attr` declares (UI-WEB-391). A text, a slot content or an owned attribute that differs between two states is no such change, since an instance writes its own there whatever state it names; the place of an owned attribute in the start tag is one.
It says that `EMBED-STATE-INDISTINCT <file>:<line> <ID> <S1> <S2>` (UI-WEB-392) means that the two named states differ only at places an instance owns, so an instance cannot be told to be in one of them rather than the other and `check` can never catch a state named wrongly (UI-WEB-390). It tells that the line is printed for the samples whether or not an instance names either state, that it fails `check` (UI-DSG-61) and `refresh`, and that only a change of a sample clears it.

### UI-DSG-81 — The Designer's instructions of the web layer say how `EMBED-STATE-INDISTINCT` is cleared, and that the tool never invents the difference
- **kind:** req
- **depends:** UI-WEB-393, UI-WEB-394, UI-DSG-63, UI-DSG-80

The text the web layer gives the Designer tells to clear the finding by editing the sample of the state named second so that it differs from the sample of the state named first at a place no instance owns (UI-DSG-80), or by removing a state that stands for no visible difference. It says that changing the default text, the default slot content or the value of an owned attribute clears nothing, and that `refresh` never writes a sample for the finding (UI-WEB-394), since the tool never guesses (UI-DSG-63).
It tells that the finding is judged for every state sample of every element on every run, whatever `--elements`, `--only` and `--release` select (UI-WEB-393), so a sample that no Task changed is reported too, and that two states of one element that name one sample file are always a pair.

### UI-DSG-82 — The Designer's instructions of the web layer say that an owned `style` is no change between two states and a `style` the sample does not declare owned is
- **kind:** req
- **depends:** UI-WEB-384, UI-DSG-78, UI-DSG-80

The text the web layer gives the Designer tells that an owned `style` (UI-DSG-78) is an owned attribute like any other (UI-WEB-384): a difference in its value or presence between two states is no change of their own (UI-DSG-80), since an instance writes its own `style` whatever state it names. It says that a `style` that the sample does not declare owned stays part of the sample, so a difference there is such a change.
