# UI React Native Layer — Style Layer, Stories, Screenshots and Platform Rules

The contract of the `stack/ui-react-native` layer for the roles that touch code: what the style layer is, what a style file may import and hold, how a component's stories and samples are written, what the screenshot findings mean, and the platform rules the Designer follows. It sits on top of `stack/ui` (palette format, linkage, affected selection, locale check); read `.claude/stack/ui/palette.md` for the element spec.

<!-- id: ownership -->
## 1. Who owns what

* The Designer owns the style layer (default directory `design/style`): `*.styles.ts` files of plain style objects, with `*.styles.ios.ts` / `*.styles.android.ts` variants (the default file must exist whenever a variant does), the design tokens (`design/tokens`, JSON in the W3C design token format) and the `*.sample.tsx` samples. The Coder writes components and stories.
* A component imports the Designer's style objects and passes them as `style`; it carries no style value of its own. The lint covers the style files only, so an inline `style` object or a `StyleSheet.create` in a component is a review judgement, not a check. The root element of a component and of a sample carries `testID="<ID>"` (the element ID).
* `design/style/tokens.ts` is generated (`node .claude/stack/ui-react-native/tooling/ui-rn-tokens.cjs build`) and committed; nobody edits it by hand. Config: `.claude/ui-react-native.json` with the optional keys `style`, `tokens`, `baselines`, `viewport` (`<width>x<height>` in points, default `390x844`), `e2e` (default `e2e`), `tolerance` (0 to 1, default `0.02`, the emulator leg only), `channelTolerance` (integer 0 to 255, default `8`) and `pixelTolerance` (0 to 1, default `0.001`), the bounds of the react-native-web screenshot comparison.

<!-- id: rules -->
## 2. What a style file may import and hold

The shipped ESLint config (`tooling/eslint.config.cjs`) is applied to every `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` under the style directory and under each `components` directory of the linkage config (`node .claude/stack/ui-react-native/tooling/ui-rn-lint.cjs`). It rejects:

* any `import`, `import type`, `export ... from`, `import()` or `require()` of anything but `<style>/tokens.ts` (relative specifier, with or without extension): a style file reaches no library, component or other style file;
* in a style object, at any depth: a number other than 0 (except in `flex`, `flexGrow`, `flexShrink`, `aspectRatio`); a hexadecimal colour, a colour function (`rgb`, `rgba`, `hsl`, `hsla`, `hwb`, `lab`, `lch`, `oklab`, `oklch`, `color`) or a colour keyword other than `transparent`; any string in `fontFamily`; a numeric string in `fontWeight`;
* what it cannot judge: a call, a spread of a non-token value, a computed key, a name not imported from the token file, a method; and a file the parser rejects.

A token constant, a keyword (`row`, `center`, `bold`), `0`, a percentage string, a proportion and arithmetic over tokens pass: `space2 * 2` passes, `space2 + 4` does not (a number literal is an operand of `*` or `/` only).

<!-- id: stories -->
## 3. Stories and samples

Stories are required for a palette element only; a feature component has none. The stories of a palette element sit in `<stem>.stories.tsx` beside the component file, in the component story format; a state story names the element and the state in its parameters, `parameters: { ds: 'DS-FIELD-TEXT', state: 'disabled' }`, and a component implementing an element needs one per state of the element's current spec. The main configuration is `.claude/stack/ui-react-native/templates/storybook-main.ts` (`react-native` resolves to `react-native-web`) and the preview is `templates/storybook-preview.ts`: copy both to `.storybook/`. A sample is a `*.sample.tsx` whose default export is a component without props that renders one element in one state.

<!-- id: screenshots -->
## 4. Screenshots and findings

Baselines are `<baselines>/<ID>/<state>.png`, the react-native-web rendering of the Designer's sample of that state, produced only in the CI image and committed by the Designer from the job artifact. The captured region is the first element whose `data-testid` (a `testID` in react-native-web) is `<ID>`, rendered at the viewport size with the pseudo-locale off; two images are equal when they have the same size, no channel of any pixel differs by more than `channelTolerance` levels (default 8) and no more than the share `pixelTolerance` of the pixels differs at all (default 0.001, 0.1%); both keys 0 compares pixel for pixel. A difference of size is always a difference. These keys bound the react-native-web leg only; the emulator leg has its own `tolerance`. `ui-react-native-screenshots` covers the elements of the affected components and of the changed element files on a merge request (skipped when none); `ui-react-native-screenshots-release` covers every element on the release checkpoint. Findings, one per line:

| line | meaning, and who clears it |
|---|---|
| `MISSING-BASELINE <ID> <state>` / `STALE-BASELINE <ID> <state>` | no baseline, or the sample differs from it beyond the tolerance (for images of the same size the `STALE-BASELINE` line ends with ` max-delta=<D> pixels=<K>`, the largest channel difference and the number of differing pixels): the Designer commits the proposed baselines of the artifact |
| `MISMATCH <component> <ID> <state>` | the component's story differs from the baseline: change the component, never the baseline |
| `DEBT-MISMATCH <component> <ID>@<declared> <state>, current version is <current>` | not a failure, printed only without `--release` (the merge request run): the component declares an older version of the element (the `DEBT` of `ui-linkage`) and its story differs from the new baseline; the catch-up work of a later Task. The release run prints it as a failing `MISMATCH` |
| `DEBT-MISSING-STORY <component> <ID>@<declared> <state>, current version is <current>` | not a failure, printed only without `--release` (the merge request run): the component declares an older version of the element (the `DEBT` of `ui-linkage`) and has no story for the state; the catch-up work of a later Task. The release run prints it as a failing `MISSING-STORY` |
| `MISSING-STORY <component> <ID> <state>` | the component declares the element and has no story for the state: add it |
| `NO-ROOT <file> <ID> <state>` | the sample or story page has no element tagged with the ID |

The emulator leg (`ui-react-native-emulator-release`, release checkpoint only, and only on a runner that exposes `/dev/kvm`; otherwise it ends green with one `skipped` line) compares captures of the emulator with the emulator's own baselines in `<baselines>/emulator/<ID>/<state>.png`, within `tolerance`, and never with a react-native-web baseline. It runs the Maestro flows of the `e2e` directory too. Its findings are those above with `FLOW-FAILED <flow>` added, and `MISSING-BASELINE` for a state with no emulator baseline yet; a finding there is a defect of the release run. The app opens the deep link of `UI_RN_CAPTURE_URL` and shows only that sample or story, root `testID` = element ID (UI-RN-44); the wait is `UI_RN_CAPTURE_TIMEOUT_MS`, a root not found in time is `NO-ROOT` (UI-RN-45); the display is the `viewport` at 160 dpi, so a capture is measured in points (UI-RN-46). On this leg a state story is recognised only as `ds: '<ID>'` and `state: '<state>'` string literals in one parameters object with no brace between (UI-RN-43); write stories that way so both legs agree (UI-RN-15).

<!-- id: platform -->
## 5. Platform rules (review judgements, not checks)

* iOS follows Apple's Human Interface Guidelines and Android follows Material Design; a difference is stated in the element's spec and kept in the platform variants of the style file.
* An interactive element has a touch target of at least 44 points on iOS and 48 dp on Android; one value of 48 serves both and is a token.
* A screen respects the safe areas: the spec names the edges, the style files hold no inset (it exists only at run time), and the component applies the insets as padding.
* An element is designed for the largest font scale of the operating system (Dynamic Type, Android font size), the native counterpart of the pseudo-locale; a component never switches font scaling off.

<!-- id: locale -->
## 6. Locale files

The i18n checks are those of `stack/ui` (`.claude/stack/ui/locale.md`), run on i18next JSON files: set `layout` to `namespaced`, write the namespace in the key (`t('common:save')`), use the `_one` and `_other` plural suffixes. This layer adds no locale check, format or job.
