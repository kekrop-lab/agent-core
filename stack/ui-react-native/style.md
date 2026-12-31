# UI React Native Layer — Style Layer, Stories, Screenshots and Platform Rules

The contract of the `stack/ui-react-native` layer for the roles that touch code: what the style layer is, what a style file may import and hold, how a component's stories and samples are written, what the screenshot findings mean, and the platform rules the Designer follows. It sits on top of `stack/ui` (palette format, linkage, affected selection, locale check); read `.claude/stack/ui/palette.md` for the element spec.

`src/` and `design/` paths are read from the application root (`appRoot`).

<!-- id: ownership -->
## 1. Who owns what

* The Designer owns the `design/` subfolder of every entity folder: the passport, the stylesheet `<name>.styles.ts` of plain style objects, with `<name>.styles.ios.ts` / `<name>.styles.android.ts` variants (the default file must exist whenever a variant does), the `samples/<state>.sample.tsx` samples and the baselines (UI-STL-6, UI-STP-10, UI-STP-11). It owns the global design files too: the design tokens (`design/tokens`, JSON in the W3C design token format) and the global style files of the style layer (default directory `design/style`, UI-STR-9). The Coder writes components and stories, and nothing inside a `design/` subfolder.
* The entity folders lie at the paths of UI-STL-4: `src/ui/base/<group>/<name>/`, `src/ui/blocks/<domain>/<name>/`, `src/features/<feature>/blocks/<name>/`, `src/features/<feature>/screens/<screen>/` and `src/app/layouts/<name>/`, and `src/ui` imports nothing from `src/features`. A base element paints and a block lays out: the style file of a base element carries the paint, and that of a block, a screen or a layout has layout properties and token values only (UI-DSG-40, enforced by `ui-rn/screen-style-props`, UI-RN-59).
* A component imports the Designer's style objects and passes them as `style`; it carries no style value of its own. The lint covers the style files only, so an inline `style` object or a `StyleSheet.create` in a component is a review judgement, not a check. The root element of a component and of a sample carries `testID="<ID>"` (the element ID).
* `design/style/tokens.ts` is generated (`node .claude/stack/ui-react-native/tooling/ui-rn-tokens.cjs build`) and committed; nobody edits it by hand. Config: `.claude/ui-react-native.json` with the optional keys `style`, `tokens`, `viewport` (`<width>x<height>` in points, default `390x844`), `channelTolerance` (integer 0 to 255, default `8`) and `pixelTolerance` (0 to 1, default `0.001`), the bounds of the react-native-web screenshot comparison. No key says where the entities, their style files, samples, baselines or screen components lie: they are found through the entities, and the keys `baselines` and `screenDirs` of the old layout are refused (section 8).

<!-- id: rules -->
## 2. What a style file may import and hold

The shipped ESLint config (`tooling/eslint.config.cjs`) is applied to every `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` under the style directory and under each `components` directory of the linkage config (`node .claude/stack/ui-react-native/tooling/ui-rn-lint.cjs`). It rejects:

* any `import`, `import type`, `export ... from`, `import()` or `require()` of anything but `<style>/tokens.ts` (relative specifier, with or without extension): a style file reaches no library, component or other style file;
* in a style object, at any depth: a number other than 0 (except in `flex`, `flexGrow`, `flexShrink`, `aspectRatio`); a hexadecimal colour, a colour function (`rgb`, `rgba`, `hsl`, `hsla`, `hwb`, `lab`, `lch`, `oklab`, `oklch`, `color`) or a colour keyword other than `transparent`; any string in `fontFamily`; a numeric string in `fontWeight`;
* what it cannot judge: a call, a spread of a non-token value, a computed key, a name not imported from the token file, a method; and a file the parser rejects.

A token constant, a keyword (`row`, `center`, `bold`), `0`, a percentage string, a proportion and arithmetic over tokens pass: `space2 * 2` passes, `space2 + 4` does not (a number literal is an operand of `*` or `/` only).

<!-- id: stories -->
## 3. Stories and samples

Stories are required for a palette element only, a base element or a block wherever its folder lies; a screen and a layout have none. The stories of a palette element sit in `<stem>.stories.tsx` beside the component file, in the component story format; a state story names the element and the state in its parameters, `parameters: { ds: 'DS-FIELD-TEXT', state: 'disabled' }`, and a component implementing an element needs one per state of the element's current spec, and none for a state with `noVisual` (`palette.md#element-spec`). The main configuration is `.claude/stack/ui-react-native/templates/storybook-main.ts` (`react-native` resolves to `react-native-web`) and the preview is `templates/storybook-preview.ts`: copy both to `.storybook/`. A sample is a `*.sample.tsx` whose default export is a component without props that renders one element in one state.

<!-- id: screenshots -->
## 4. Screenshots and findings

The baseline of a state is `design/baselines/<state>.png` in the folder of the element's entity (UI-STP-11), the react-native-web rendering of the Designer's sample of that state, produced only in the CI image and committed by the Designer from the job artifact. The captured region is the first element whose `data-testid` (a `testID` in react-native-web) is `<ID>`, rendered at the viewport size with the pseudo-locale off; two images are equal when they have the same size, no channel of any pixel differs by more than `channelTolerance` levels (default 8) and no more than the share `pixelTolerance` of the pixels differs at all (default 0.001, 0.1%); both keys 0 compares pixel for pixel. A difference of size is always a difference. `ui-react-native-screenshots` covers the elements of the affected components and of the changed element files on a merge request (skipped when none); `ui-react-native-screenshots-release` covers every element on the release checkpoint. Findings, one per line:

| line | meaning, and who clears it |
|---|---|
| `MISSING-BASELINE <ID> <state>` / `STALE-BASELINE <ID> <state>` | no baseline, or the sample differs from it beyond the tolerance (for images of the same size the `STALE-BASELINE` line ends with ` max-delta=<D> pixels=<K>`, the largest channel difference and the number of differing pixels): the Designer commits the proposed baselines of the artifact |
| `MISMATCH <component> <ID> <state>` | the component's story differs from the baseline: change the component, never the baseline |
| `DEBT-MISMATCH <component> <ID>@<declared> <state>, current version is <current>` | not a failure, printed only without `--release` (the merge request run): the component declares an older version of the element (the `DEBT` of `ui-linkage`) and its story differs from the new baseline; the catch-up work of a later Task. The release run prints it as a failing `MISMATCH` |
| `DEBT-MISSING-STORY <component> <ID>@<declared> <state>, current version is <current>` | not a failure, printed only without `--release` (the merge request run): the component declares an older version of the element (the `DEBT` of `ui-linkage`) and has no story for the state; the catch-up work of a later Task. The release run prints it as a failing `MISSING-STORY` |
| `MISSING-STORY <component> <ID> <state>` | the component declares the element and has no story for the state: add it |
| `NO-ROOT <file> <ID> <state>` | the sample or story page has no element tagged with the ID |
| `STORY-FAILED <component> <story-id> open` or `frozen` | the story, or a sample (then `<component>` is the sample file), failed at two attempts, each in a new browser context. `open`: it did not open in time (30 s for the navigation, the story timeout for Storybook to mark it as shown or failed). `frozen`: it opened and then stopped answering (a call got no answer within 30 s; a call that waits for something on the page asks once more, up to 5 s). Nothing of it is compared, the component of such a story gets no `MISSING-STORY` line, the rest is compared and the run exits 1. A different one each time points to a slow runner: run the job again. The same one points to the story: for `open` fix it or what it loads, for `frozen` look for an endless loop or a very long calculation. On standard error: `opened at the second attempt` (`answered ...` when the first froze) for a story that succeeds then, and after 5 failed states `stopped after 5 states that did not open: ...; <N> not checked` (`did not open or froze` when at least one froze) |
| `ZERO-SIZE-ROOT <file> <ID> <state>` | the tagged element has width or height 0 and there is nothing to capture: give it a box, or, for a state that shows nothing, write `noVisual: true` (`palette.md#element-spec`) |
| `NO-VISUAL-STORY <file> <ID> <state>` | a story names a state with `noVisual`, which needs no story: remove it, or give the state a visual |

A comparison that is killed, runs out of memory or loses its browser says so in one line, which is no finding: `ui-rn-screenshots: the run was ended from outside or ran out of memory (signal KILL, status 137): <done> of <total> states done; open: ...` (`the browser was lost, status 1` when the browser or a page process ended). The job stays red and keeps nothing; look at the memory of the runner and at `UI_RENDER_WORKERS` first. A job stopped by its time limit or cancelled prints no line. A browser or browser context that does not close within 15 s is given up, with a line that says so.

<!-- id: platform -->
## 5. Platform rules (review judgements, not checks)

* iOS follows Apple's Human Interface Guidelines and Android follows Material Design; a difference is stated in the element's spec and kept in the platform variants of the style file.
* An interactive element has a touch target of at least 44 points on iOS and 48 dp on Android; one value of 48 serves both and is a token.
* A screen respects the safe areas: the spec names the edges, the style files hold no inset (it exists only at run time), and the component applies the insets as padding.
* An element is designed for the largest font scale of the operating system (Dynamic Type, Android font size), the native counterpart of the pseudo-locale; a component never switches font scaling off.

<!-- id: locale -->
## 6. Locale files

The i18n checks are those of `stack/ui` (`.claude/stack/ui/locale.md`), run on i18next JSON files: set `layout` to `namespaced`, write the namespace in the key (`t('common:save')`), use the `_one` and `_other` plural suffixes. This layer adds no locale check, format or job.

<!-- id: format -->
## 7. Formatting

* Before every commit, the Coder and the Designer run `prettier --write` on the files they changed (the Designer writes the `*.styles.ts` style layer). The shared config is `.claude/stack/ui/tooling/prettier.config.cjs`, re-exported by the root `prettier.config.cjs`.
* A red `ui-react-native-format` job is fixed by `prettier --write` on the files it lists, never by editing whitespace by hand.
* Where `ui-react-native-format` runs in the project's pipeline, formatting is not a review finding: the job is the oracle.

<!-- id: screens -->
## 8. Screens

A screen component is a `.tsx` or `.jsx` file in the folder of a screen entity or a layout entity, outside its `design/` subfolder (not `*.stories.*`, `*.test.*`, `*.spec.*`); a project with no such entity has none. The stack-neutral rules are `.claude/stack/ui/screens.md`. `ui-react-native-lint` runs two more rules, on the same shipped config:

* `ui-rn/screen-markup` on every screen component. Allowed elements: the containers `View`, `ScrollView`, `SafeAreaView`, `KeyboardAvoidingView`, `FlatList` and `SectionList`, the fragment (`<>` or `React.Fragment`), a component imported from a `components` directory of `.claude/ui-linkage.json` (a palette component) and a component imported from a file in the folder of a screen or layout entity. `accessibilityRole` is allowed on a container. A finding names the element or prop and the line, for: any other element (`Text`, `TextInput`, `Pressable`, `TouchableOpacity`, `Button`, `Image`, another `react-native` primitive, a component that does not resolve to a palette component or a screen); a JSX text node that is not whitespace; a string or template literal as a JSX child; the props `accessibilityLabel`, `accessibilityHint`, `placeholder`, `title`, `label` on a container (on a palette component they are its inputs and pass). Fix: move the text, the control or the image into a palette component, pass the text through its inputs (`t('home.title')`), and keep only containers and palette components in the screen.
* `ui-rn/screen-style-props` on `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` in the `design/` subfolder of the folder of a block, a screen or a layout (UI-RN-59). Allowed keys: `display` (`flex` or `none`), `flex`, `flexBasis`, `flexDirection`, `flexGrow`, `flexShrink`, `flexWrap`, `justifyContent`, `alignItems`, `alignSelf`, `alignContent`, `gap`, `rowGap`, `columnGap`, every `padding*` and `margin*`, `width`, `height`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `aspectRatio`, `overflow`, `direction`. Any other key (colour, border, shadow, font, `opacity`, `transform`, `position`, `zIndex`) is a finding naming the key. The values stay under `ui-rn/style-values` (token constants only).

A screen is built only from blocks (UI-STR-5). The Coder fixes a `ui-rn/screen-markup` finding in the screen. The screen stylesheet is the Designer's file, in the `design/` subfolder of the screen folder (`.claude/stack/ui/design.md`, UI-STP-10), so a `ui-rn/screen-style-props` finding goes back to the Designer through the Task. The Reviewer treats a screen that renders text or a control of its own as a failed item.
