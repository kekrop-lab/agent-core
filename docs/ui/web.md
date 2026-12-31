### UI-WEB-1 — The `stack/ui-web` layer holds the web specifics of the UI design process
- **kind:** info
- **depends:** UI-LAY-1

It sits on top of `stack/ui` and adds only what depends on the web: CSS as the style layer, design tokens, a lint that bans raw values, Storybook for the coder palette, pixel screenshot checks, and the headless browser the Designer renders with.
Everything stack-neutral (the palette format, the linkage, the affected-component selection, the mockup tools, the locale check) stays in `stack/ui` and is used as it is.

### UI-WEB-2 — The layer requires `stack/ui` through its manifest
- **kind:** req
- **depends:** UI-WEB-1, VEN-LREQ-1, VEN-LREQ-3, VEN-LREQ-4, VEN-LREQ-6

`stack/ui-web/layer.json` has the top-level key `requires` with the single entry `stack/ui`. Selecting `stack/ui-web` therefore selects `stack/ui`, announced on one line, and a selection that keeps `stack/ui-web` and drops `stack/ui` is refused.
The layer ships no role, so its manifest has no `roles` key.

### UI-WEB-3 — The config is `.claude/ui-web.json` with nine optional keys
- **kind:** req
- **depends:** UI-WEB-1, UI-WEB-217, UI-WEB-281, UI-WEB-291, UI-WEB-697

`style` is the directory of the style layer (default `design/style`); `tokens` is the directory of the design token sources (default `design/tokens`); `viewport` is `<width>x<height>` in whole pixels, the size of the browser window every screenshot is taken in (default `1280x800`); `screens` is the list of application screens the accessibility gate checks besides the element states (default: empty), described with that gate; `channelTolerance` is an integer from 0 to 255, the most a channel may differ in a screenshot comparison (default `8`); `pixelTolerance` is a number from 0 to 1, the largest share of pixels that may differ (default `0.001`); `boardWidths` (UI-WEB-217), `screenWidths` (UI-WEB-281) and `storybookSourceMaps` (UI-WEB-697) are the seventh to the ninth.
Paths are repo-root-relative with `/` separators. An absent file means all defaults. The validation of the file is UI-WEB-291.

### UI-WEB-4 — The style layer is CSS that the Designer owns, and a component renders its markup and classes
- **kind:** info
- **depends:** UI-LAY-2, UI-PAL-9, UI-WEB-3, UI-WEB-13, UI-MCK-8, UI-WEB-69, UI-WEB-71, UI-WEB-73, UI-STL-5

The `styles` pointers of an element spec (UI-PAL-9) name the `.css` file of the element in the `design/` subfolder of its folder (UI-STL-5), and a sample is an HTML file in the same subfolder that uses it; the sample links the generated copy of each (UI-MCK-8), while the pointer keeps naming the original.
The Designer writes the CSS; the Coder writes the component, which renders the markup and the class names the Designer's samples use and carries no CSS of its own. The lint of UI-WEB-13 applies to both, so a component can reach a colour or a size only through a token.
The style layer is split per palette element (UI-WEB-69) and the component links its element's stylesheets (UI-WEB-71); the global stylesheets are named in UI-WEB-73.

### UI-WEB-69 — Each palette element has its own stylesheet, written only by the Designer, and a stylesheet belongs to exactly one element
- **kind:** req
- **depends:** UI-WEB-4, UI-PAL-9, UI-STL-5

The styles of a palette element live in a stylesheet of its own in the `design/` subfolder of its folder (UI-STL-5), and the `styles` pointer of the element spec (UI-PAL-9) names it. Only the Designer writes it. A stylesheet belongs to exactly one element.

### UI-WEB-70 — An element stylesheet styles only the markup under its own root
- **kind:** req
- **depends:** UI-WEB-69

An element stylesheet styles only the markup under the root of its own element: the `data-ds` root, what the template of that element renders, and content projected into it (for example `.panel-body p`), all of it being under its root. The root (its `data-ds` and root classes) may sit on the host element of the component (`host: { 'data-ds': '<ID>', class }`). It never reaches into the markup of another element. The boundary is the `@scope` block of the element stylesheet (stack/ui-web/style.md).

### UI-WEB-71 — The implementing component links exactly its element's stylesheets with the style scoping the platform layer prescribes and writes no CSS of its own
- **kind:** req
- **depends:** UI-WEB-69, UI-WEB-4

The component that implements a palette element links exactly the stylesheet or stylesheets its element spec names, in the way and with the style scoping its platform layer prescribes. It writes no CSS of its own, so the Designer remains the only author of CSS. The styles of the element travel with the component.

### UI-WEB-72 — A mockup and a sample link the `.inline.css` copies of the element stylesheets, generated from the files the components link
- **kind:** req
- **depends:** UI-WEB-69, UI-WEB-71, UI-WEB-55, UI-MCK-8, UI-WEB-60

A mockup and a sample link the `.inline.css` copies (UI-WEB-55, UI-MCK-8) of the element stylesheets (UI-WEB-69). The copies are generated from the same files the components link (UI-WEB-71), so the CSS stays the same as in the application. Only the production application links the originals (UI-WEB-60).

### UI-WEB-73 — The global stylesheets are only the tokens, the self-hosted fonts and a small base: the tokens stay under `tokens`, the fonts and the base under `globalBase`, and there is no second list
- **kind:** req
- **depends:** UI-WEB-69, UI-WEB-71, UI-WEB-37, UI-WEB-215

A global stylesheet is only the tokens, the self-hosted fonts or a small base (a reset, the page frame). The tokens stay under the existing `tokens` key (`tokens.css`); the self-hosted fonts and the small base are named under `globalBase` of `.claude/ui-affected.json` (UI-WEB-37, no new key). No second list of global stylesheets is introduced. The stylesheets of palette elements are not global: the components link them (UI-WEB-71).
The one rule on a palette element that the small base may hold is the host-box rule of UI-WEB-215.

### UI-WEB-5 — Design tokens are JSON files in the W3C design token format under the `tokens` directory
- **kind:** req
- **depends:** UI-WEB-3

Every `*.json` file under `tokens` (nested directories included) is a token source in the design token format (`$value`, `$type`, groups by nesting); together they are one token set. The tokens are the only place a colour, size, duration or font of the design is written down as a value.
A token's name is the names along its path in the groups, lowercase `[a-z0-9]` segments joined with `-`; two tokens with one name are an error of the build.

### UI-WEB-6 — Style Dictionary builds the token set into one CSS file of custom properties
- **kind:** req
- **depends:** UI-WEB-5

The build writes `<style>/tokens.css`: one rule on `:root` holding one custom property `--<token name>` per token, in token-name order, so the same sources give the same bytes. A token that refers to another keeps the reference as `var(--<other name>)`.
The build needs no network and is run by `node .claude/stack/ui-web/tooling/ui-web-tokens.cjs build`, which exits 1 when a source is invalid and 2 on a usage error.

### UI-WEB-7 — `tokens.css` is committed, and CI fails when it differs from a fresh build
- **kind:** req
- **depends:** UI-WEB-6, UI-MCK-2

The generated file stays in the repository, because a mockup opens from `file://` with no build step. `ui-web-tokens.cjs check` builds the set again and fails with exit 1 and one line naming the file when the committed bytes differ or the file is absent, and prints `ui-web-tokens: OK (<N> tokens)` otherwise.
Nobody edits `tokens.css` by hand: a change is made in the sources and rebuilt.

### UI-WEB-8 — A token is used in CSS as `var(--<token name>)`, and a name no stylesheet of the design defines is rejected
- **kind:** req
- **depends:** UI-WEB-6, UI-WEB-620

The reference form is `var(--color-brand-primary)` for the token `color.brand.primary`. A `var()` naming a custom property that none of `tokens.css`, the style layer files and the `design/*.css` stylesheets of the entities (the input `UI_WEB_ENTITIES_INPUT`) defines is a lint failure, so a mistyped token name cannot pass as a fallback to the browser's initial value.
A custom property declared in the `design/` stylesheet of any entity is defined for every stylesheet of the project, as one in the style layer is; no registry file is kept, because a block sets the hook of a base element nested in it.
A frame stylesheet (UI-WEB-620) is the exception: a name that only frame stylesheets declare is defined for frame stylesheets and for no other.
A fallback in `var(--name, ...)` is allowed only when it is itself a token reference.

### UI-WEB-9 — A colour literal is a raw value
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-5

A hexadecimal colour, a colour function (`rgb`, `rgba`, `hsl`, `hsla`, `hwb`, `lab`, `lch`, `oklab`, `oklch`, `color`, `color-mix`, `light-dark`) and a colour keyword other than `transparent` and `currentColor` are raw values in a declaration; the lint rejects each.
A colour that the design needs is a token (UI-WEB-5), and the declaration refers to it.

### UI-WEB-10 — A length, time or angle with a unit, and a bare number in four properties, is a raw value
- **kind:** req
- **depends:** UI-WEB-8

A number with a length, time or angle unit (`px`, `rem`, `em`, `ch`, `ex`, `vw`, `vh`, `vmin`, `vmax`, `pt`, `pc`, `cm`, `mm`, `in`, `s`, `ms`, `deg`, `rad`, `turn`) is a raw value unless the number is zero. A bare number is raw in `font-weight`, `line-height`, `z-index` and `opacity`, unless it is zero.
A percentage and a `fr` track are not raw: they state a proportion of the surroundings and not a design size.

### UI-WEB-11 — Token references, keywords, zero, proportions, `url()` and `calc()` over tokens are accepted
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-9, UI-WEB-10, UI-WEB-549

A declaration value passes when every part of it is a token reference (UI-WEB-8), a CSS keyword, `0`, a percentage, a `fr` track, a string, `url()`, or a `calc()`, `min()`, `max()` or `clamp()` whose operands are token references, unitless numbers or percentages, except the lone product of a spacing token in a size property (UI-WEB-549).
`calc(var(--space-2) * 2)` passes in a property outside the size properties of UI-WEB-549, such as `padding` or `gap`, and `calc(var(--space-2) + 4px)` is rejected because of `4px`.

### UI-WEB-12 — The rules apply to every declaration, custom properties and `font-family` included
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-9, UI-WEB-10, UI-WEB-40

A custom property declared in a CSS file other than `tokens.css` is checked like any property, so a raw value cannot be hidden in `--local-gap`. `font-family` must be a token reference or a keyword such as `inherit`.
Not checked: `tokens.css` itself, the conditions of `@media`, `@container` and `@supports` (a condition cannot use `var()`), the declarations of a `*.fonts.css` file where the `@font-face` descriptors live (UI-WEB-40), and comments.

### UI-WEB-13 — A shipped stylelint config applies the rules to the style layer, to every component CSS file and to the stylesheets of every entity
- **kind:** req
- **depends:** UI-WEB-3, UI-WEB-12, UI-LNK-1, UI-WEB-55, UI-ENT-1

The layer ships `.claude/stack/ui-web/tooling/stylelint.config.cjs`; a consumer extends it from its own stylelint config and sets no rule of this layer to off. The check covers `*.css` under `style`, under every `components` directory of the linkage config and in the `design/` subfolder of every entity (UI-ENT-1), nested folders included, except the generated copies named `*.inline.css` (UI-WEB-55), which are the same stylesheets with icons inlined and are not linted.
The config uses only rules built into stylelint, so a consumer installs stylelint and nothing else. The rejected value of a failing declaration is named in stylelint's own report, with file and line.

### UI-WEB-14 — The lint bans raw values and does not prove that a component has no styles of its own
- **kind:** info
- **depends:** UI-WEB-4, UI-WEB-13, UI-WEB-12

A style kept elsewhere than in a CSS file (a framework's inline style binding, a style written in script, CSS-in-JS) is outside the lint. That a component carries no style of its own beyond the Designer's classes is therefore a review judgement and not a check.
A media-query width is a raw value the lint accepts (UI-WEB-12).

### UI-WEB-15 — A palette element has its stories in a file named after it, in the framework-neutral story format
- **kind:** req
- **depends:** UI-LNK-14, UI-WEB-123

The coder palette is the Storybook of the components. Stories are required for a palette element only, a base element or a block wherever its folder lies; a screen and a layout need none, and one that has a story for the UI board marks it by `screen` (UI-WEB-123). The stories of a palette element sit in `<stem>.stories.<ext>` beside the component file `<stem>.<ext>`, written in the component story format, which every Storybook framework reads.
Such a file declares no element and is no component: the scan of the linkage skips it (UI-LNK-14).

### UI-WEB-16 — The Storybook preview loads the token CSS and the global stylesheets, and nothing else styles a story but the determinism rules under automation
- **kind:** req
- **depends:** UI-WEB-4, UI-WEB-6, UI-WEB-22, UI-ANG-38, UI-ANG-39, UI-WEB-60, UI-WEB-73, UI-WEB-71, UI-WEB-89, UI-WEB-91, UI-WEB-123

The layer ships the preview configuration, `.claude/stack/ui-web/templates/storybook-preview.ts`, which a consumer's Storybook imports. It imports `<style>/tokens.css` first and then the global stylesheets (UI-WEB-73), so a story looks as the Designer's samples do; the components bring their own element stylesheets (UI-WEB-71). It imports the original files and never a generated copy (UI-WEB-60).
The framework builder (Angular, React, others) and Storybook itself are the consumer's own dependencies, at the version recorded by UI-WEB-22.
For an Angular workspace the preview file has no CSS import, because the Angular builder does not apply one: `stack/angular` ships its own preview template (UI-ANG-39) and the `styles` option that loads the token CSS and the global stylesheets (UI-ANG-38).
Only the determinism module (UI-WEB-89) styles a story besides these, and only under automation. The decorator and the height reporter import of the template are UI-WEB-123's.

### UI-WEB-17 — The pseudo-locale of the mockups is available in Storybook and in the render command
- **kind:** req
- **depends:** UI-PSL-1, UI-PSL-2, UI-WEB-16, UI-WEB-21

The preview configuration loads `.claude/stack/ui/tooling/ui-pseudo-locale.js` itself, without a copy, and a story is viewed in the pseudo-locale through the button that script adds. The render command of UI-WEB-21 enables it with `--pseudo`.
The screenshots of the CI jobs are always taken with the pseudo-locale off.

### UI-WEB-89 — The screenshot determinism rules live in one browser module of the layer, the single source that `ui-browser.cjs` also reads
- **kind:** req
- **depends:** UI-WEB-21

The layer ships one browser-side module under `stack/ui/tooling` that holds the screenshot determinism rules: no animations, no transitions, a transparent caret and an `auto` scroll behaviour. These are the rules `DETERMINISM_CSS` in `stack/ui/tooling/ui-browser.cjs` holds today.
`ui-browser.cjs` reads the rules from this module, so the rules text exists once in the repository and no second copy of the CSS string stays anywhere. A consumer keeps no hand copy of the rules.

### UI-WEB-90 — The determinism module applies its rules before the story renders
- **kind:** req
- **depends:** UI-WEB-89

The module applies the rules of UI-WEB-89 when it is imported by the preview, before the story renders, so the first paint of a story already has no animation and no transition. Applying the rules only after the page has rendered, as `settle()` of `ui-browser.cjs` does, is too late for a story that needs them before render.

### UI-WEB-91 — The determinism module applies its rules only when the page runs under browser automation
- **kind:** req
- **depends:** UI-WEB-89

The module applies the rules only when `navigator.webdriver` is `true`, that is, when the page is driven by browser automation. A person browsing Storybook in a normal browser keeps the real animations and transitions of the design.

### UI-WEB-92 — A shipped Storybook preview template whose jobs capture through `ui-browser.cjs` imports the determinism module
- **kind:** req
- **depends:** UI-WEB-16, UI-WEB-89, UI-WEB-90, UI-WEB-91

`stack/ui-web/templates/storybook-preview.ts`, `stack/angular/templates/storybook-preview.ts` and `stack/ui-react-native/templates/storybook-preview.ts` import the module of UI-WEB-89 (`stack/ui/tooling/ui-determinism.js`), so a consumer that copies the template gets the rules before render under automation without a copy of them in its own `.storybook/preview.ts`.
This module is the one exception to "nothing else styles a story" in UI-WEB-16: it applies only under browser automation (UI-WEB-91) and so styles no story a person sees.

### UI-WEB-18 — A story that stands for an element state, or for a set of its states, names the element and the state or the set in its parameters
- **kind:** req
- **depends:** UI-WEB-15, UI-PAL-6, UI-PAL-11, UI-PAL-22, UI-WEB-267, UI-WEB-273, UI-PAL-34

The story parameters `ds` (an element ID) and `state` (a state name of that element) mark a story as the component in that state. A story without both is not a state story and is never compared with a baseline. A `state` that is an array of state names, with `ds`, makes a combination story instead (UI-WEB-267); an array of one distinct name is the state story of that name, and a string `state` that holds `,` is read as such a set (UI-WEB-273).
A component implementing an element must have one such story per state of the element's current spec, resolved as UI-PAL-11 says, so with no state that the element drops (UI-PAL-22), and none for a state with `noVisual` (UI-PAL-34); a missing one is reported by the screenshot job.

### UI-WEB-19 — No preview of a merge request is hosted
- **kind:** info
- **depends:** UI-WEB-1, UI-MCK-3

The layer ships no job that publishes a mockup, a Storybook or a catalogue of a merge request, and no environment. The approval view is a viewer the Designer publishes elsewhere (UI-MCK-3); the only thing a job of this layer publishes is the artifact of the screenshot jobs.

### UI-WEB-20 — The headless browser is a documented dependency of the layer, installable on a consumer machine
- **kind:** req
- **depends:** UI-WEB-1, UI-WEB-22

The browser the Designer renders its own mockups with is a headless Chromium driven by Playwright. The layer's README gives the install command, which downloads that browser for the machine it runs on, and the same version pairing as the CI image uses (UI-WEB-22).
The documented install works on Windows, macOS and Linux and needs no administrator rights on the first two; the README lists what Linux needs beyond the command.

### UI-WEB-21 — `ui-web-shot.cjs` renders an HTML file to a PNG for the Designer's self-check
- **kind:** req
- **depends:** UI-WEB-3, UI-WEB-17, UI-WEB-20, UI-MCK-2, UI-SCB-2

`node .claude/stack/ui-web/tooling/ui-web-shot.cjs <file.html> --out <dir>` opens the file from `file://` at the `viewport` size, waits for fonts and images, and writes `<dir>/<name>.png` for the full page. Options: `--viewport <WxH>`, `--pseudo`.
It writes nothing inside the `design/baselines` folder of an entity (exit 2), as UI-SCB-2 says of the engine, because a baseline from a local machine is never valid. Exit 1 when the browser cannot start, the message naming the install command of UI-WEB-20.

### UI-WEB-22 — The tool versions are exact, current stable, and recorded in one table of the layer's README
- **kind:** req
- **depends:** UI-WEB-20, UI-ANG-40, UI-FMT-3

The README table lists Node, Style Dictionary, stylelint, Prettier (UI-FMT-3), Storybook (the version the layer's templates were tested with; no CI job installs it, because it is the consumer's dependency), Playwright, `@axe-core/playwright`, axe-core, pnpm, Yarn and the tag of the layer image, each with one exact version, never a range or `latest`. They are the current stable releases at the time the layer is written, and the table is the only place a version is stated: the CI fragments and the Dockerfile of the layer image read or repeat it from there.
Playwright and its browser build are paired: the layer image carries the browser build of the recorded Playwright version. The screenshot jobs check that pairing before any work, and the table lists the tested versions.
With `stack/angular` selected, its table lists `@storybook/angular` at the version of the Storybook row (UI-ANG-40).

### UI-WEB-23 — The CI jobs follow the fragment rules and run on the layer image that carries the recorded tool versions
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-49, VEN-SEAM-9, VEN-SEAM-10, UI-WEB-59, UI-WEB-67, TOOL-IMG-3, TOOL-IMG-6, UI-FMT-4

The fragments are `ui-web-tokens.yml` (job `ui-web-tokens`), `ui-web-stylelint.yml` (job `ui-web-stylelint`), `ui-web-icons.yml` (job `ui-web-icons`, UI-WEB-59) and `ui-web-screenshots.yml` with the per-merge-request and release screenshot jobs, and `ui-web-a11y.yml` with the jobs `ui-web-a11y` and `ui-web-a11y-release`, under `.claude/stack/ui-web/ci/`, and the fragment of the job `ui-web-format` (UI-FMT-4). Each job extends the hook `.<job>-project`.
Every job runs on the image of `UI_WEB_IMAGE` (TOOL-IMG-3, TOOL-IMG-6), which carries the tools of UI-WEB-22 other than Storybook at their exact versions, so a job installs no tool and a consumer's `package.json` need not list them for CI. `ui-web-tokens`, `ui-web-stylelint` and `ui-web-icons` are blocking and carry the input filter of UI-WEB-67.

### UI-WEB-98 — A web job that runs Playwright begins with the version preflight, and the jobs that start no browser skip it
- **kind:** req
- **depends:** UI-WEB-23, UI-WEB-49, UI-FMT-4

Each job that runs Playwright begins with the version preflight of UI-WEB-49; the three jobs that do not run it, `ui-web-tokens`, `ui-web-stylelint` and `ui-web-icons`, start no browser and need none. The job `ui-web-format` (UI-FMT-4) starts no browser either and runs no preflight.

### UI-WEB-24 — The i18n checks of a web project are those of `stack/ui`
- **kind:** info
- **depends:** UI-WEB-1, UI-LOC-1, UI-LOC-12

The layer adds no locale check, no locale file format and no CI job for locales: missing and unused keys and locale parity are checked by `ui-locale.cjs` and its job `ui-locale-check`, which `stack/ui` ships and the web layer receives with it.

### UI-WEB-40 — The `@font-face` descriptors live in files named `*.fonts.css`, where the font-family and bare-number rules are off
- **kind:** req
- **depends:** UI-WEB-10, UI-WEB-12, UI-WEB-13

A CSS file whose name ends in `.fonts.css`, in any directory the lint covers (UI-WEB-13), is the place for `@font-face` blocks; the Designer keeps nothing else there. No built-in stylelint rule can skip one at-rule, so the exemption is by file name and applies to every declaration of the file.
In such a file two rules are off: the requirement that `font-family` be a token reference or a keyword, and the bare-number rule for `font-weight`, `line-height`, `z-index` and `opacity` (UI-WEB-10). All others stay on: colour literals and functions, a length, time or angle with a unit, a `var()` naming an undefined property, and a raw fallback.
That the file holds only `@font-face` blocks is not checked; it is a review judgement.

### UI-WEB-46 — The index routes `designer` to `style.md` when writing the style layer, the tokens or a story
- **kind:** req
- **depends:** UI-WEB-3, UI-WEB-15, VEN-SEAM-5

`stack/ui-web/index.md` has a row for `designer` naming `style.md`, read when writing the style layer, the design tokens or a story. It names `style.md#ownership` for who owns what, `style.md#rules` for what a CSS value may be and `style.md#stories` for the story format. Its `when` is non-empty.
The `coder` and `reviewer` rows of that index are unchanged.

### UI-WEB-47 — The index routes `qa` to `style.md` when verifying the states of a component
- **kind:** req
- **depends:** UI-WEB-15, UI-WEB-18, UI-WEB-46

`stack/ui-web/index.md` has a row for `qa` naming `style.md`, read when verifying the states of a component. It names `style.md#stories` for the stories that stand for the states of an element and `style.md#screenshots` for the findings of the screenshot check. The row is on-demand and its `when` is non-empty.

### UI-WEB-51 — The README table lists the tested versions, a consumer's own Node and pnpm pins take precedence, and a difference is not an error
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-23, UI-WEB-50

Next to the version table (UI-WEB-22) the README states that the versions are the ones this layer was tested with, that a consumer's own Node and pnpm pins (its image tags set in the project hooks of the jobs, its `UI_WEB_INSTALL`) take precedence over the table, and that a difference between a pin and the table is not an error.
No check of the layer compares a consumer's pin with the table. The one pairing that is checked is that of Playwright with the CI image (UI-WEB-50), because that pairing decides whether the browser starts.

### UI-WEB-54 — A style icon is a `url()` in a stylesheet of the style layer or of an entity that points by a relative path to a local `.svg` file inside the icon root of that stylesheet
- **kind:** info
- **depends:** UI-WEB-3, UI-WEB-11, UI-WEB-55, UI-WEB-60, UI-ENT-1

A consumer whose production policy forbids `data:` images delivers an icon as a file, for example `mask-image: url("icons/<name>.svg")` in a stylesheet under `style` (UI-WEB-3) or in the `design/` subfolder of an entity (UI-ENT-1). The icon root of a stylesheet under `style` is the `style` directory, and that of a stylesheet of an entity is the `design/` subfolder of that entity; the file lies in the icon root or below it. The lint accepts such a `url()` (UI-WEB-11).
Chromium does not load a CSS mask image from `file://`, so a mockup or a sample opened from there loses every such icon. The layer's answer is the generated copies of UI-WEB-55; production keeps the files (UI-WEB-60).

### UI-WEB-55 — `ui-web-icons.cjs build` writes beside every stylesheet of the style layer and of an entity a copy named `<name>.inline.css`
- **kind:** req
- **depends:** UI-WEB-3, UI-WEB-54, UI-WEB-56, UI-WEB-6, UI-ENT-1

`node .claude/stack/ui-web/tooling/ui-web-icons.cjs [--root <dir>] build` takes every `.css` file under `style` and in the `design/` subfolder of every entity (UI-ENT-1), nested directories included, except a file whose name ends in `.inline.css`, and writes next to it the copy whose name is the stylesheet's name with `.css` replaced by `.inline.css`. In the same directory every relative `url()` that is not replaced still resolves to the same file.
Every stylesheet gets a copy, one without an icon too (then byte-identical), so a mockup links copies alone. The suffix `.inline.css` is reserved for generated copies. The build needs no network, prints `ui-web-icons: wrote <N> files` and exits 0.

### UI-WEB-56 — In a copy every icon `url()` becomes a `data:image/svg+xml,` URL of the file's content, and every other byte stays
- **kind:** req
- **depends:** UI-WEB-54, UI-WEB-55, UI-MCK-2, UI-WEB-57

An icon is a `url()` outside a comment whose argument, bare or quoted with `"` or `'`, is a relative path ending in `.svg` in any letter case (`.SVG`, `.Svg`), with or without a `?` query or a `#` fragment after it: no scheme, no leading `/` or `//`. The path resolves against the directory of the stylesheet. The argument of an icon without a query or a fragment (with one it is an error, UI-WEB-57) is replaced by `data:image/svg+xml,<E>`, the quotes as written, where `<E>` is the file's bytes with every byte other than `A-Za-z0-9-_.~` written as `%XX` in upper-case hexadecimal, so it holds inside any quoting.
Every other byte is copied unchanged: fonts and other image types, absolute, `http:`, `https:` and `data:` URLs, comments. The tool adds no header and no marker. The output is deterministic: the same stylesheets and files give the same bytes. A copy therefore references no network resource, as UI-MCK-2 requires.

### UI-WEB-57 — An icon `url()` to a missing file or to a file outside the icon root of its stylesheet is an error, and nothing is passed through silently
- **kind:** req
- **depends:** UI-WEB-3, UI-WEB-54, UI-WEB-55, UI-WEB-56

An icon `url()` (UI-WEB-56, `.svg` in any letter case) whose file does not exist, whose resolved path lies outside the icon root of its stylesheet (UI-WEB-54; `../outside.svg`), or which carries a `?` query or a `#` fragment (such an icon cannot be inlined and would be lost from `file://`), prints one line `ui-web-icons: <stylesheet>: <url>: <reason>` with the stylesheet repo-root-relative and the URL as written, and the run exits 1. Every such `url()` of the run gets its line, and `build` then writes and removes no file at all.
A usage error is exit 2 with one message: an unknown command or option, an unreadable or invalid `.claude/ui-web.json` (UI-WEB-3), a `style` directory that does not exist.

### UI-WEB-58 — `ui-web-icons.cjs check` fails with exit 1 when a committed copy differs from a fresh build or is absent
- **kind:** req
- **depends:** UI-WEB-7, UI-WEB-55, UI-WEB-56, UI-WEB-57, UI-WEB-64

The copies stay in the repository, because a mockup opens from `file://` with no build step (UI-WEB-7). `ui-web-icons.cjs check` builds every copy again in memory and prints one line naming each copy whose committed bytes differ or which is absent, and each orphan copy (UI-WEB-64), then exits 1; it prints `ui-web-icons: OK (<N> files)` and exits 0 otherwise. An error of UI-WEB-57 is reported by `check` in the same lines and exit code.
Nobody edits a copy by hand: a change is made in the stylesheet or the icon file and rebuilt.

### UI-WEB-59 — The job `ui-web-icons` runs `check` and is blocking, and on a merge request pipeline only when the merge request changes one of its inputs
- **kind:** req
- **depends:** UI-WEB-23, UI-WEB-58, CI-FP-1, CI-FP-2, CI-FP-3, UI-WEB-118

The fragment is `.claude/stack/ui-web/ci/ui-web-icons.yml` with the job `ui-web-icons`, which extends the hook `.ui-web-icons-project`, runs `ui-web-icons.cjs check` and is blocking.
Its `rules:` carry the input filter of CI-FP-1 on merge-request-event pipelines, with the style layer, the `design/` subfolders of the entities (UI-WEB-118) and the icon files among its inputs, and no filter on any other pipeline it runs on (CI-FP-3).
It runs on the layer image but starts no browser, so it needs no version preflight (UI-WEB-23).

### UI-WEB-67 — The five heavy jobs of the layer run on a merge request pipeline only when the merge request changes one of their inputs
- **kind:** req
- **depends:** CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4

`ui-web-a11y`, `ui-web-tokens`, `ui-web-stylelint`, `ui-web-screenshots` and `ui-web-icons` each declare an input list in their fragment under `.claude/stack/ui-web/ci/`, as CI-FP-1 and CI-FP-2 say, and a merge request that changes none of its paths gets a pipeline without the job.
The layout-dependent part of each list (style sources, token sources, stories, mockups) is set by the consumer as CI-FP-4 says. Each of the five also runs, with no filter, on a push to the default branch (CI-FP-3), `ui-web-a11y` and `ui-web-screenshots` included. On that push these two run `select --full`, the full set as the release jobs do, and never pass `--release`, so the debt lines (`DEBT-MISMATCH`, `DEBT-MISSING-STORY`, the a11y debt handling) are tolerated as on a merge request. The release jobs `ui-web-a11y-release` and `ui-web-screenshots-release` never carry a filter.

### UI-WEB-118 — The path inputs of the web jobs are six variables with fixed defaults, and the `design/` subfolders of all entities are one input
- **kind:** req
- **depends:** UI-WEB-67, UI-ENT-2, UI-STP-10, CI-FP-4

The variables and their defaults are `UI_WEB_STYLE_INPUT` (`design/style/**/*`), `UI_WEB_TOKENS_INPUT` (`design/tokens/**/*`), `UI_WEB_COMPONENTS_INPUT` (`src/**/*.css`), `UI_WEB_ENTITIES_INPUT` (`src/**/design/**/*`), `UI_WEB_SOURCE_INPUT` (the application source, the stories, the assets and the mockups by file kind, from the repository root) and `UI_WEB_FORMAT_INPUT` (`src/**/*`).
`UI_WEB_ENTITIES_INPUT` is the passports, the stylesheets, the samples and the baselines of every entity (UI-STP-10), which lie under `src/` by the shapes of UI-ENT-2. A project whose source folder is not `src` sets it in the project hook of the job, as CI-FP-4 says.
No fragment reads `UI_WEB_PALETTE_INPUT`, `UI_WEB_SAMPLES_INPUT`, `UI_WEB_SCREENS_INPUT` or `UI_WEB_BASELINES_INPUT`: a hook that sets one changes nothing.

### UI-WEB-120 — Each web job lists the machinery that decides its verdict and the path inputs it reads
- **kind:** req
- **depends:** UI-WEB-67, UI-WEB-107, UI-WEB-118

The machinery of every job (the fragment, the layer under `.claude/stack/ui-web/` and `.claude/stack/ui/`, `.gitlab-ci.yml` and the config files the job reads) is not overridable. The path inputs of a job are:
* `ui-web-tokens`: `UI_WEB_TOKENS_INPUT` and `UI_WEB_STYLE_INPUT`;
* `ui-web-icons`: `UI_WEB_STYLE_INPUT` and `UI_WEB_ENTITIES_INPUT`;
* `ui-web-stylelint`: the list of UI-WEB-107;
* `ui-web-screenshots` and `ui-web-a11y`: `UI_WEB_STYLE_INPUT`, `UI_WEB_TOKENS_INPUT`, `UI_WEB_ENTITIES_INPUT` and `UI_WEB_SOURCE_INPUT`;
* `ui-web-format`: `UI_WEB_STYLE_INPUT` and `UI_WEB_FORMAT_INPUT`.
A merge request that changes a baseline or a passport of an entity therefore starts the screenshot, the accessibility, the icons and the stylelint jobs.

### UI-WEB-119 — A web tool that reads the entities fails with exit 2 on a directory of the old layout
- **kind:** req
- **depends:** UI-ENT-1, UI-ENT-6

`ui-web-stylelint` with its class-ownership check, `ui-web-screenshots` (`select` and `compare`) and `ui-web-icons` find the entities through `ui-entities.cjs` (UI-ENT-1). When the root holds a directory of the old layout (UI-ENT-6), each ends with the message of UI-ENT-6 and exit 2, and prints no finding and no OK line.

### UI-WEB-60 — Production never links a generated copy, only the original stylesheets
- **kind:** info
- **depends:** UI-WEB-54, UI-WEB-55, UI-WEB-16, UI-MCK-8

The application, its components and the Storybook preview (UI-WEB-16) link the original stylesheets with their icon files. A copy holds the icons as `data:` images, which a production policy that forbids them (`img-src 'self'`) blocks, and the icons would vanish. Copies are for mockups and samples alone (UI-MCK-8).
No script checks this fact; the Reviewer judges it.

### UI-WEB-64 — A copy whose source stylesheet no longer exists is an orphan: `build` removes it and `check` reports it
- **kind:** req
- **depends:** UI-WEB-55, UI-WEB-57, UI-WEB-58

A file under `style` or in the `design/` subfolder of an entity (nested directories included) whose name ends in `.inline.css` and whose source `<name>.css` in the same directory no longer exists, deleted or renamed, is an orphan copy: it is stale, and a mockup that still links it would show an out-of-date style. The suffix is reserved for generated copies (UI-WEB-55), so removing it never loses a hand-written file.
`build` removes every orphan copy and prints `ui-web-icons: wrote <N> files` as UI-WEB-55 says, followed by `, removed <M> orphans` when M is above zero. A removal counts as a write: on an error of UI-WEB-57 `build` removes nothing. `check` prints one line naming each orphan copy and exits 1, as for a differing or an absent copy (UI-WEB-58).
