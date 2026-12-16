### UI-WEB-106 — In the stylesheet of a block, a screen or a layout the lint allows only layout properties, with token values
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-9, UI-WEB-10, UI-WEB-11, UI-WEB-13, UI-WEB-108, UI-DSG-40, UI-STL-5

For the stylesheet `design/<name>.css` of a block, a screen or a layout (UI-DSG-40, UI-STL-5), `ui-web-stylelint` allows only the properties below, through `declaration-property-allowed-list` or the custom-rule mechanism the config already uses. Any other property is a finding naming the file, the line and the property.
* `display`; `grid*`; `flex*`; `gap`, `row-gap` and `column-gap`; `order`; `align-*`, `justify-*` and `place-*`;
* `padding*` and `margin*`;
* `width`, `max-width`, `min-width`, `height`, `max-height`, `min-height`, `inline-size` and `block-size` with their min and max forms;
* `overflow*`;
* `position`, with the value `sticky` or `static` only, and `inset*`, `top`, `bottom`, `left` and `right` (used with `sticky`);
* `box-sizing`, `container-type` and `container-name`.
At-rules and values are stated in UI-WEB-108.

### UI-WEB-108 — In a layout-only stylesheet the at-rules `@media`, `@container` and `@supports` are allowed and the values stay token-only
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-13, UI-WEB-106, UI-WEB-549

The at-rules `@media`, `@container` and `@supports` are allowed. The values stay token-only by the rules of UI-WEB-8 to UI-WEB-13 and UI-WEB-549, so `gap: var(--space-2)` is clean and `gap: 8px` is the raw-value finding of those rules.

### UI-WEB-109 — In a layout-only stylesheet an at-rule outside the allowed three, a custom property and a `position` value other than `sticky` or `static` are findings
- **kind:** req
- **depends:** UI-WEB-83, UI-WEB-106, UI-WEB-108

In the stylesheet of a block, a screen or a layout (UI-WEB-106):
* an at-rule other than `@media`, `@container` and `@supports` is a finding with the message `Disallowed at-rule "@<name>" (at-rule-allowed-list)`; the one exception is the single top-level `@scope` block that a block stylesheet must hold (UI-WEB-83), so `@scope` in a screen or a layout stylesheet is this finding;
* a custom property is a finding, since it is not a layout property of UI-WEB-106;
* `position` accepts only the value `sticky` or `static`.
Each finding names the file and the line.

### UI-WEB-117 — The layout-only rules apply to every stylesheet in the `design/` subfolder of a block, a screen and a layout, and not to a base element
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-13, UI-WEB-73, UI-WEB-83, UI-WEB-106, UI-WEB-108, UI-WEB-109, UI-ENT-1, UI-ENT-3, UI-STP-10, UI-DSG-40

The rules of UI-WEB-106, UI-WEB-108 and UI-WEB-109 apply to every `.css` file in the `design/` subfolder (UI-STP-10), nested folders included, of an entity whose `level` is `block`, `screen` or `layout` (UI-ENT-3). The entities and their levels are found by `ui-entities.cjs` (UI-ENT-1) and no config key lists them.
A `.css` file in the `design/` subfolder of a base element is not limited this way: a base stylesheet paints (UI-DSG-40), and only the value rules of UI-WEB-8 to UI-WEB-13 apply to it. A global stylesheet (UI-WEB-73) is limited by neither.
A paint property in a block stylesheet, for example `color`, `background` or `border`, is a finding naming the file, the line and the property (UI-WEB-106).
A block stylesheet keeps its required top-level `@scope` block (UI-WEB-83) and inside it holds layout properties and token values only; a screen or a layout stylesheet has no `@scope` block and is limited to the at-rules `@media`, `@container` and `@supports` (UI-WEB-109).

### UI-WEB-107 — The job `ui-web-stylelint` lists the style, component and entity paths and the config files as its inputs on a merge request pipeline
- **kind:** req
- **depends:** UI-WEB-67, UI-WEB-79, UI-WEB-117, UI-WEB-118, UI-WEB-553

The input list of the fragment `.claude/stack/ui-web/ci/ui-web-stylelint.yml` (UI-WEB-67) holds the machinery that decides the verdict (the fragment, the layer under `.claude/stack/ui-web/` and `.claude/stack/ui/`, `.gitlab-ci.yml`, `.claude/ui-web.json`, `.claude/ui-affected.json`, `.claude/ui-linkage.json`, the stylelint config files of the project, `.stylelintignore`, `.npmrc` and `package.json`) and the three path inputs `UI_WEB_STYLE_INPUT`, `UI_WEB_COMPONENTS_INPUT` and `UI_WEB_ENTITIES_INPUT` (UI-WEB-118).
A merge request that changes only the `design/` subfolder of one entity, a passport, a sample or a stylesheet, therefore starts the job: the class-ownership check reads the passports, the samples and the stylesheets (UI-WEB-79), the tag rule of that check reads the stylesheets of screens and layouts (UI-WEB-553), and the layout-only rule reads the stylesheets of blocks, screens and layouts (UI-WEB-117).
