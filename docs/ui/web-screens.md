### UI-WEB-106 — In a screen stylesheet the lint allows only layout properties, with token values
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-9, UI-WEB-10, UI-WEB-11, UI-WEB-13, UI-WEB-108, UI-DSG-40

For a stylesheet under the `screenStyles` directory of `.claude/ui-linkage.json` (UI-DSG-40), `ui-web-stylelint` allows only the properties below, through `declaration-property-allowed-list` or the custom-rule mechanism the config already uses. Any other property is a finding naming the file, the line and the property.
* `display`; `grid*`; `flex*`; `gap`, `row-gap` and `column-gap`; `order`; `align-*`, `justify-*` and `place-*`;
* `padding*` and `margin*`;
* `width`, `max-width`, `min-width`, `height`, `max-height`, `min-height`, `inline-size` and `block-size` with their min and max forms;
* `overflow*`;
* `position`, with the value `sticky` or `static` only, and `inset*`, `top`, `bottom`, `left` and `right` (used with `sticky`);
* `box-sizing`, `container-type` and `container-name`.
At-rules and values are stated in UI-WEB-108.

### UI-WEB-108 — In a screen stylesheet the at-rules `@media`, `@container` and `@supports` are allowed and the values stay token-only
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-13, UI-WEB-106

The at-rules `@media`, `@container` and `@supports` are allowed. The values stay token-only by the rules of UI-WEB-8 to UI-WEB-13, so `gap: var(--space-2)` is clean and `gap: 8px` is the raw-value finding of those rules.

### UI-WEB-107 — The input list of `ui-web-stylelint` includes the `screenStyles` directory
- **kind:** req
- **depends:** UI-WEB-67, UI-WEB-106, CI-FP-1

The `rules:changes` input list of the job `ui-web-stylelint` in its fragment (UI-WEB-67) includes the `screenStyles` directory, so a merge request that changes only a screen stylesheet gets the job.

### UI-WEB-109 — In a screen stylesheet an at-rule outside the allowed three, a custom property and a `position` value other than `sticky` or `static` are findings
- **kind:** req
- **depends:** UI-WEB-106, UI-WEB-107, UI-WEB-108

In a stylesheet under `screenStyles` (UI-WEB-106):
* an at-rule other than `@media`, `@container` and `@supports` is a finding with the message `Disallowed at-rule "@<name>" (at-rule-allowed-list)`;
* a custom property is a finding, since it is not a layout property of UI-WEB-106;
* `position` accepts only the value `sticky` or `static`.
Each finding names the file and the line.
The job input of UI-WEB-107 is the variable `UI_WEB_SCREENS_INPUT`, default `design/style/screens/**/*`, which is in `rules:changes`; the runner lints the `screenStyles` directory.
