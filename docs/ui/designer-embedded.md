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
- **depends:** UI-PAL-13, UI-PAL-14, UI-PAL-15, UI-WEB-220, UI-WEB-224

The text the web layer gives the Designer tells that an instance of several states is composed against the base state of its element: the state named by `base` in the passport (UI-PAL-13), else `default`, and that an element with neither cannot be combined (UI-WEB-224). It says that `base` resolves under `extends` (UI-PAL-14) and that naming a state the element does not declare makes the passport malformed (UI-PAL-15).
It tells that a state meant for combinations is a sample of the base state that differs from it only by the change of that state: the tool takes the difference from the base sample (UI-WEB-220), so a sample that changes more makes every combination carry that change.

### UI-DSG-72 — The Designer's instructions of the web layer say how each finding of a combination is cleared and that nonsense combinations are caught on review, not by the tool
- **kind:** req
- **depends:** UI-WEB-218, UI-WEB-222, UI-WEB-223, UI-WEB-224, UI-DSG-63

The text the web layer gives the Designer tells that `EMBED-DUPLICATE-STATE`, `EMBED-NO-BASE` and `EMBED-STATE-CONFLICT` (UI-WEB-218, UI-WEB-224, UI-WEB-222) leave the instance untouched and are cleared by editing it or the palette: drop the repeated name, declare a base state, or change the sample of one of the two states, since the tool never picks a side (UI-DSG-63).
It says that a conflict at a place that the instance overrides with a `data-ds-text` entry, at an attribute that the sample declares owned or at a filled slot is no finding and gets no warning (UI-WEB-223), and that the tool judges no combination for sense: whether the combination is right is the Designer's review.

### UI-DSG-77 — The Designer's instructions of the web layer say how to declare an attribute that an instance owns, what is refused and why, and that the tool never infers a declaration
- **kind:** req
- **depends:** UI-WEB-247, UI-WEB-248, UI-WEB-250, UI-WEB-251, UI-WEB-255, UI-WEB-261, UI-DSG-63

The text the web layer gives the Designer tells to declare, in the sample of a state, the attributes that an instance owns on an element: write `data-ds-attr` with their names on that element (UI-WEB-247). The instance carries each one with its own value or without it, lists the ones it carries in its own `data-ds-attr` on that element, and the sample's value is no default (UI-WEB-251). It says that the declaration is the Designer's decision, made by hand, and that `convert` never infers it (UI-WEB-255).
It tells what is refused, as a sample that breaks the rules of the marks: `class`, `style`, `hidden`, any `data-ds` attribute, the five text-valued attributes and any attribute that a stylesheet reads for the element with an attribute selector or an `attr()` (UI-WEB-248, UI-WEB-250, UI-WEB-261), since what a stylesheet reads is a visual state of the palette and is declared as a state, never owned by an instance. It is cleared by removing the name or by making the attribute a state.
