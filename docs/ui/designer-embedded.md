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
- **depends:** UI-WEB-152, UI-WEB-173, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-DSG-60

The text the web layer gives the Designer tells how to author an instance (UI-WEB-173): write the element tagged with `data-ds` and `data-ds-state` (UI-WEB-152) and run `refresh` to expand it. To override a text, write the new text, or the new attribute value, at the place the sample of the element marks with that entry, and name the entry in `data-ds-text` on that element (UI-WEB-174, UI-WEB-176). To fill a slot, write `data-ds-slot` with its name on the element the sample marks with it and put the content inside, instances included (UI-WEB-175). A second `refresh` then changes nothing.

### UI-DSG-63 — The Designer's instructions of the web layer say to mark texts and slots in the own sample, to give parent classes only through `data-ds-class`, and how each finding is cleared
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-179, UI-WEB-181, UI-WEB-182, UI-WEB-186, UI-WEB-187, UI-DSG-62

The text the web layer gives the Designer tells to mark, in the samples of an element, the texts an instance may override and the slots it may fill (UI-WEB-174, UI-WEB-175), a container element marking its slots before its instances carry content. It tells to put a layout class on an instance only in `data-ds-class`, and only a class the parent owns and the element does not (UI-WEB-179); the parent of an instance in a screen or a layout is that screen or layout, which owns the classes on its own nodes outside every instance (UI-WEB-186). A class on an instance root that the element's sample lacks and `data-ds-class` omits is a finding, never dropped.
It says that each finding of UI-WEB-181, UI-WEB-182 and UI-WEB-187 leaves the instance untouched and is cleared by editing the instance or the sample of its element, since the tool never guesses.
