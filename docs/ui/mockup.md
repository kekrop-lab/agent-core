### UI-MCK-1 — A mockup is one self-contained folder of static files
- **kind:** info
- **depends:** UI-LAY-1

A mockup is a folder of static files: HTML screens (an `index.html` entry plus any further `*.html`), and the stylesheets, scripts, images and fonts they use, each referenced by a relative path that stays inside the folder.
It is throwaway and fast: plain HTML using the palette's styles, any quick script, fake data computed in the page, no backend. The folder is kept in the repository as documentation.

### UI-MCK-2 — A mockup opens from `file://` with no server and loads nothing over the network
- **kind:** info
- **depends:** UI-MCK-1

Opening `index.html` straight from the file system shows the whole mockup. So it references no `http://`, `https://` or protocol-relative resource (script, stylesheet, image, font, `url()`, `@import`), makes no `fetch` or `XMLHttpRequest` call, uses no ES module import, and holds its data inline instead of loading it from a file at run time.
No script checks this fact; the Reviewer judges it.

### UI-MCK-3 — A mockup also runs inside a Claude artifact, which is only a viewer
- **kind:** info
- **depends:** UI-MCK-2, UI-DSG-31

The approval view of a mockup is a Claude artifact the Designer publishes from the folder: the entry HTML is the artifact page, and every file the published pages reference (scripts, `ui-pseudo-locale.js` included, stylesheets, fonts, images and the mockup's further pages) is published through the `files` of the `Artifact` tool at the same relative path, so the folder runs unchanged. Nothing is pasted inline into the page. The design Task keeps one artifact for all its rounds (UI-DSG-31). The artifact loads no resource outside the content-delivery networks that the artifact host allows.
The repository folder is the record; the artifact is only a viewer. Because of UI-MCK-2 a mockup needs no change to run in either place.

### UI-MCK-4 — Mockup text is written in the project's language and carries no translation key
- **kind:** info
- **depends:** UI-MCK-1, UI-PSL-1

Visible text in a mockup is literal text in the project's `communication_language`; there is no key catalogue and no lookup. How the layout holds in other languages is shown by the pseudo-locale toggle (UI-PSL-1), not by translated copies.

### UI-MCK-5 — An element that is an instance of a palette element carries `data-ds` with its ID
- **kind:** req
- **depends:** UI-PAL-2, UI-MCK-1, UI-EST-8

The attribute value is `<ID>` or `<ID>@<version>`: an ID per UI-PAL-2, optionally followed by `@` and a version. Leading and trailing whitespace of the whole value is ignored. An absent version means the element's current version.
The version is everything after the first `@`, taken as written and never shortened or stripped of punctuation: `DS-X@3.` carries the version `3.`, which is not the version 3, and neither are `3.1` or `03`. An empty version, or one containing whitespace, is not valid.
Each tagged element counts on its own, including one nested inside another tagged element. A mockup may tag an ID that the palette does not have yet; that ID is a new or draft element (UI-EST-8).

### UI-MCK-6 — A tagged element declares what it changes of the palette element with `data-ds-change`
- **kind:** req
- **depends:** UI-MCK-5

`data-ds-change` sits on the same element as `data-ds` and holds one or more sentences saying what the mockup changes of that existing element (a size, variant, state, event or text slot added, removed or changed). Several changes in one value are separated by `|`; each is trimmed and an empty one is dropped.
An element with a `data-ds-change` that has at least one change is an extension of its palette element. A `data-ds-change` on an element with no `data-ds` is ignored, and so is one on a tag whose ID is not in the palette.

### UI-MCK-7 — The mockup states an intent and never edits the palette
- **kind:** info
- **depends:** UI-MCK-6, UI-PAL-3, UI-EST-1

A `data-ds-change` records what the Designer intends; the palette specs and their versions change only when the Designer edits the palette (UI-PAL-3). The estimate (UI-EST-1) is the reading of that intent, not a check that the palette was updated.

### UI-MCK-8 — A mockup and a sample link the generated copies of the style layer, never the originals
- **kind:** info
- **depends:** UI-MCK-2, UI-MCK-3, UI-WEB-4, UI-WEB-21, UI-WEB-29, UI-WEB-55, UI-WEB-60

Each stylesheet of the style layer or of an entity a mockup or a sample uses is linked as its copy `<name>.inline.css` (UI-WEB-55), so the icons show when the page opens from `file://` with no server, and UI-MCK-2 holds. The copies are files the published pages reference, so the artifact publishes them with the rest (UI-MCK-3).
The `styles` pointer of an element spec keeps naming the original stylesheet (UI-WEB-4), and the screenshot run (UI-WEB-21, UI-WEB-29) renders the samples as they link, icons included. Only the production application links the originals (UI-WEB-60).
No script checks this fact; the Reviewer judges it.
