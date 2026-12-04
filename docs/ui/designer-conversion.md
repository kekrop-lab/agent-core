### UI-DSG-64 — The Designer's instructions of the web layer say that `ui-web-embed.cjs convert` is run once per project, on samples that hold copies authored without instance marks
- **kind:** req
- **depends:** UI-WEB-192, UI-WEB-193, UI-WEB-212, UI-DSG-62

The text the web layer gives the Designer (the file its index routes to the designer) says when to run `ui-web-embed.cjs convert` (UI-WEB-192): once, when the samples already hold embedded copies written without instance marks, so that the tool turns them into instances (UI-DSG-62) and no copy is converted by hand. It says that a copy that already has `data-ds-state`, and an extension with a non-empty `data-ds-change`, is left as it is (UI-WEB-193), and that a sample authored with instances from the start needs no run, except for an unmarked copy in a filled slot of an instance, which `convert` takes too (UI-WEB-212).

### UI-DSG-65 — The Designer's instructions of the web layer give the order: dry run, run, handle the findings, `refresh`, and no screenshot to retake
- **kind:** req
- **depends:** UI-WEB-207, UI-WEB-208, UI-WEB-203, UI-WEB-204, UI-WEB-211, UI-DSG-60, UI-DSG-64, UI-DSG-67

The text the web layer gives the Designer names the order of a conversion: run `convert --dry-run` and read what it would mark and convert (UI-WEB-207); run `convert` and read its summary line (UI-WEB-208); handle by hand each finding that is left, clearing it as UI-DSG-67 says; run `refresh` (UI-DSG-60); commit the samples.
It says that the first `refresh` may rewrite a converted copy in insignificant whitespace only, to the layout of the sample of its element, and changes nothing else, and that `refresh` writes nothing after that (UI-WEB-211). It says that no screenshot baseline is retaken, because `convert` writes only marks, which no stylesheet and no screenshot reads (UI-WEB-203).

### UI-DSG-66 — The Designer's instructions of the web layer say that the tool marks the texts and slots in the samples of the elements itself and that the Designer does not write them
- **kind:** req
- **depends:** UI-WEB-198, UI-WEB-199, UI-WEB-200, UI-WEB-202, UI-WEB-207, UI-DSG-63, UI-DSG-65

The text the web layer gives the Designer says that where the sample of an element lacks the text marks and slot marks that its instances need (UI-DSG-63), `convert` infers them from how the copies of the element differ from its sample (UI-WEB-198): a text or a text-valued attribute that differs becomes a text mark (UI-WEB-199), and an element whose children differ becomes a slot (UI-WEB-200). It writes them into the sample of the element with the names of UI-WEB-202, and the Designer does not write them for the conversion.
It says that the `CONVERT-MARK` lines of the dry run (UI-WEB-207) list the marks it would write, and that a mark is inert, so the Designer does not retake a screenshot for it.

### UI-DSG-67 — The Designer's instructions of the web layer say how each `convert` finding is cleared by hand, the tool never guessing
- **kind:** req
- **depends:** UI-WEB-205, UI-WEB-206, UI-WEB-195, UI-WEB-201, UI-DSG-65

The text the web layer gives the Designer tells how a `CONVERT-UNMATCHED` (UI-WEB-205) is cleared: the line names the first place where the copy differs from the nearest state, and the Designer either brings the copy to that state, adds the state or the mark to the sample of the element, or marks the copy as an instance or an extension by hand. A `root class` is cleared by moving a layout class to `data-ds-class`, if the parent owns it and the element does not (UI-WEB-195).
It tells how a `CONVERT-AMBIGUOUS` (UI-WEB-206) is cleared: a copy that matches several states by writing `data-ds-state` on it; an inference that is ambiguous by writing the text mark or the slot mark in the sample of the element by hand (UI-WEB-201), and running `convert` again.

### UI-DSG-68 — The Designer's instructions of the web layer say that a second run of `convert` changes nothing and prints the same findings
- **kind:** req
- **depends:** UI-WEB-204, UI-WEB-208, UI-WEB-211, UI-DSG-65

The text the web layer gives the Designer says that `convert` can be run again after the findings are handled: it marks and converts only what is not yet marked or converted, prints the findings that remain, and with no finding exits 0 (UI-WEB-208). It says that a run with no copy left to convert changes no file (UI-WEB-204), and that it is `refresh`, not `convert`, that brings the whitespace of a converted copy to the layout of the sample (UI-WEB-211).

### UI-DSG-69 — The Designer's instructions of the web layer say that the nesting cap and the size bound apply to a conversion
- **kind:** req
- **depends:** UI-WEB-180, UI-WEB-191, UI-WEB-209, UI-DSG-67

The text the web layer gives the Designer says that a copy nested deeper than 32 levels or larger than 1048576 characters once expanded is not converted and is reported as `too deep` or `too large` (UI-WEB-209), and that a sample that embeds its own element, directly or through others, is reported as `cycle`. It tells that these are cleared as UI-DSG-67 says, by changing the sample, since the bounds of UI-WEB-180 and UI-WEB-191 are those of every instance.