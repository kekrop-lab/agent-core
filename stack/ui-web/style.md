# UI Web Layer — Style Layer, Stories and Screenshot Findings

The contract of the `stack/ui-web` layer for the roles that touch code: what the style layer is, what a CSS value may be, how a component's stories are written and what the screenshot findings mean. It sits on top of `stack/ui` (palette format, linkage, affected selection, locale check); read `.claude/stack/ui/palette.md` for the element spec.

<!-- id: ownership -->
## 1. Who owns what

* The Designer owns the CSS of the style layer (default directory `design/style`), the design tokens (`design/tokens`, JSON in the W3C design token format) and the HTML samples. The Coder writes components and stories.
* A component renders the markup and the class names of the Designer's samples, including the `data-ds="<ID>"` tag of its root, and carries no CSS of its own. A colour or a size reaches a component only through a token.
* `design/style/tokens.css` is generated (`node .claude/stack/ui-web/tooling/ui-web-tokens.cjs build`) and committed; nobody edits it by hand. Config: `.claude/ui-web.json` with the optional keys `style`, `tokens`, `baselines`, `viewport` (`<width>x<height>`, default `1280x800`), `screens` (the application screens of the accessibility gate, `a11y.md#findings`), `channelTolerance` (integer 0 to 255, default `8`) and `pixelTolerance` (0 to 1, default `0.001`), the bounds of the screenshot comparison.
* A style icon is a `url()` in a style-layer stylesheet that points by a relative path to a local `.svg` file inside the style directory, for example `mask-image: url("icons/<name>.svg")`. Chromium does not load it from `file://`, so `node .claude/stack/ui-web/tooling/ui-web-icons.cjs build` writes beside every stylesheet a committed copy `<name>.inline.css` in which each such `url()` is a `data:` URL of the file, every other byte unchanged; `check` (the `ui-web-icons` job) fails when a copy differs from a fresh build or is absent. Nobody edits a copy by hand.
* A mockup and a sample link the `.inline.css` copies of the style layer, so they open from `file://` with their icons; the `styles` pointer of an element spec keeps naming the original `.css`. The application, its components and the Storybook preview link the originals with their icon files, never a copy: a copy holds `data:` images that a production policy such as `img-src 'self'` blocks. The Reviewer judges this.
* An icon `url()` to a missing file, to a file outside the style directory or with a `?` or `#` is an error of `build` and `check` (one line naming the stylesheet and the URL, exit 1, nothing written). The stylelint skips the copies.

<!-- id: rules -->
## 2. What a CSS value may be

The shipped stylelint config (`tooling/stylelint.config.cjs`, built-in rules only) is applied to every `*.css` under the style directory and under each `components` directory of the linkage config, except the generated `*.inline.css` copies (`node .claude/stack/ui-web/tooling/ui-web-stylelint.cjs`). It rejects:

* a colour literal: hex, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color()`, `color-mix()`, `light-dark()`, a named colour (`transparent` and `currentColor` pass);
* a number with a length, time or angle unit unless it is zero (`4px`, `0.2s`, `45deg`), and a bare nonzero number in `font-weight`, `line-height`, `z-index` and `opacity`;
* a `var(--name)` that neither `tokens.css` nor a style layer file defines, and a `var()` fallback that is not itself a `var()`;
* a `font-family` that is not `var(--token)` or a keyword.

A token reference, a keyword, `0`, a percentage, a `fr` track, a string, `url()` and `calc()`, `min()`, `max()`, `clamp()` over tokens and unitless numbers pass: `calc(var(--space-2) * 2)` passes, `calc(var(--space-2) + 4px)` does not. A custom property in a file other than `tokens.css` is judged like any property. Not judged: `tokens.css`, the conditions of `@media`, `@container` and `@supports`, and a file named `*.fonts.css`, where the `font-family` token-or-keyword requirement and the bare-number rule are off for every declaration (colours, sized units, undefined `var()` and raw fallbacks stay checked); the Designer keeps `@font-face` blocks, and only those, in such files, which is a review judgement. Styles written outside CSS (an inline style binding, CSS-in-JS) are not linted, so that a component carries none is a review judgement.

<!-- id: stories -->
## 3. Stories

Stories are required for a palette element only; a feature component has none. The stories of a palette element sit in `<stem>.stories.<ext>` beside the component file `<stem>.<ext>`, in the component story format. A story that stands for one state of an element names both in its parameters, `parameters: { ds: 'DS-FIELD-TEXT', state: 'disabled' }`; a component implementing an element needs one such story per state of the element's current spec. The preview configuration is `.claude/stack/ui-web/templates/storybook-preview.ts`: copy it to `.storybook/preview.ts` (token CSS first, then the style layer files, the pseudo-locale toggle, and the decorator that exposes `ds` and `state`). No preview of a merge request is hosted.

<!-- id: screenshots -->
## 4. Screenshots and findings

Baselines are `<baselines>/<ID>/<state>.png`, the rendering of the Designer's sample of that state, produced only in the CI image and committed by the Designer from the job artifact. The captured region is the first element tagged `data-ds="<ID>"`, rendered at the viewport size with animations off and the pseudo-locale off; two images are equal when they have the same size, no channel of any pixel differs by more than `channelTolerance` levels (default 8) and no more than the share `pixelTolerance` of the pixels differs at all (default 0.001, 0.1%); both keys 0 compares pixel for pixel. A difference of size is always a difference. The job `ui-web-screenshots` covers the elements of the affected components and of the changed element files (skipped when none); `ui-web-screenshots-release` covers every element on the release checkpoint. Findings, one per line:

| line | meaning, and who clears it |
|---|---|
| `MISSING-BASELINE <ID> <state>` / `STALE-BASELINE <ID> <state>` | no baseline, or the sample differs from it beyond the tolerance (for images of the same size the line ends with ` max-delta=<D> pixels=<K>`, the largest channel difference and the number of differing pixels): the Designer commits the proposed baselines of the artifact |
| `MISMATCH <component> <ID> <state>` | the component's story differs from the baseline: change the component, never the baseline |
| `DEBT-MISMATCH <component> <ID>@<declared> <state>, current version is <current>` | not a failure, printed only without `--release` (the merge request run): the component declares an older version of the element (the `DEBT` of `ui-linkage`) and its story differs from the new baseline; the catch-up work of a later Task. The release run prints it as a failing `MISMATCH` |
| `DEBT-MISSING-STORY <component> <ID>@<declared> <state>, current version is <current>` | not a failure, printed only without `--release` (the merge request run): the component declares an older version of the element (the `DEBT` of `ui-linkage`) and has no story for the state; the catch-up work of a later Task. The release run prints it as a failing `MISSING-STORY` |
| `MISSING-STORY <component> <ID> <state>` | the component declares the element and has no story for the state: add it |
| `NO-ROOT <file> <ID> <state>` | the sample or story page has no element tagged with the ID |

The i18n checks (missing and unused keys, locale parity, `ui-locale-check`) are those of `stack/ui`; see `.claude/stack/ui/locale.md`.
