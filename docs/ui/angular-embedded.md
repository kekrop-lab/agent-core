### UI-ANG-77 — `angular-embed-cleanup.cjs` removes what Angular rendering leaves in the markup of a story, and nothing else
- **kind:** req
- **depends:** UI-WEB-156, UI-WEB-158

`stack/angular/tooling/angular-embed-cleanup.cjs` exports the function `cleanEmbeddedMarkup` that the generic refresh applies to each copy (UI-WEB-156). It removes every comment node, every attribute named `ng-reflect-*`, `_ngcontent-*` or `_nghost-*`, and the attribute `ng-version`.
Every other byte of the markup stays as it was, so a copy keeps the classes, the `data-ds` tag, the static attributes the component renders and the form-control attributes that the generic serialization wrote (UI-WEB-158).

### UI-ANG-78 — A Storybook-only helper marks what it adds with `data-story-`, and the cleanup removes the marked attributes and unwraps the marked wrappers
- **kind:** req
- **depends:** UI-ANG-77

An attribute that a story helper adds to render a story (a Storybook-only state directive, for example) has a name that starts with `data-story-`, and an element that a helper adds around the content of a story carries the attribute `data-story-wrapper`. `cleanEmbeddedMarkup` (UI-ANG-77) removes every attribute whose name starts with `data-story-` and replaces every element carrying `data-story-wrapper` by its content.
A helper that adds something to the rendered markup and does not mark it that way leaves it in the copy, where the next review of the sample shows it.

### UI-ANG-79 — A consumer of `stack/angular` sets `embedCleanup` to the module of the layer, and no CI job runs the refresh
- **kind:** req
- **depends:** UI-WEB-3, UI-WEB-156, UI-ANG-77

The README of the layer tells the consumer to set `embedCleanup` in `.claude/ui-web.json` (UI-WEB-3) to `.claude/stack/angular/tooling/angular-embed-cleanup.cjs`. Without the key the refresh serializes the story markup as it is (UI-WEB-156) and the Angular leftovers of UI-ANG-77 land in the samples.
The refresh is a command of the Designer: the layer ships no job for it, and the job `angular-structure` does not check the key.
