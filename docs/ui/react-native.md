### UI-RN-1 — The `stack/ui-react-native` layer holds the React Native specifics of the UI design process
- **kind:** info
- **depends:** UI-LAY-1, UI-RNA-1

It sits on top of `stack/ui` and adds only what depends on React Native: `*.styles.ts` objects as the style layer, design tokens as TypeScript constants, a lint that limits what a style file imports and holds, Storybook through react-native-web for the coder palette, pixel screenshot checks, a blocking accessibility gate over the react-native-web rendering (UI-RNA-1), and the platform rules the Designer follows.
Everything stack-neutral (the palette format, the linkage, the affected-component selection, the mockup tools, the locale check) stays in `stack/ui` and is used as it is.

### UI-RN-2 — The layer requires `stack/ui` through its manifest
- **kind:** req
- **depends:** UI-RN-1, VEN-LREQ-1, VEN-LREQ-3, VEN-LREQ-4, VEN-LREQ-6

`stack/ui-react-native/layer.json` has the top-level key `requires` with the single entry `stack/ui`. Selecting `stack/ui-react-native` therefore selects `stack/ui`, announced on one line, and a selection that keeps `stack/ui-react-native` and drops `stack/ui` is refused.
The layer ships no role, so its manifest has no `roles` key.

### UI-RN-3 — The config is `.claude/ui-react-native.json` with eight optional keys
- **kind:** req
- **depends:** UI-RN-1, UI-RNA-15, UI-WEB-3, UI-STR-9, UI-RN-73, UI-RN-79

`style` is the directory of the global style files (default `design/style`): the generated `tokens.ts` lies there, and so does any style file common to the whole application (UI-STR-9); `tokens` is the directory of the design token sources (default `design/tokens`); `viewport` is `<width>x<height>` in whole points, the size every screenshot is taken at (default `390x844`); `screens` is the list of application screens the accessibility gate checks besides the element states (default: empty), described with that gate; `channelTolerance` and `pixelTolerance` are as in UI-WEB-3; `boardWidths` is the seventh, for the board only (UI-RN-73); `storybookSourceMaps` is the eighth (UI-RN-79).
Paths are repo-root-relative with `/` separators. An absent file means all defaults. An unreadable file, a key other than these eight or a value of the wrong type, shape or range is a usage error: exit 2 with one message naming the key.

### UI-RN-73 — The key `boardWidths` of `.claude/ui-react-native.json` is read and validated by the board only, and the loader of every other job accepts it and ignores it
- **kind:** info
- **depends:** UI-RN-3, UI-WEB-217, UI-BRD-77, UI-BRD-36

`boardWidths` is the list of widths, in points, of the board's width switch of the React Native pages. Only `ui-board.cjs build` reads it and checks its shape, as UI-BRD-77 says and with the exit 2 of UI-BRD-36; it has no default.
The screenshot, accessibility and embed jobs load the same file and take no meaning from the key: a file with `boardWidths` does not make them fail, whatever its value. Every other key that is not one of the eight of UI-RN-3 stays an unknown key.

### UI-RN-66 — No key of the config says where the entities, the style files of an entity, the baselines or the screen components lie, and the keys that did are refused
- **kind:** req
- **depends:** UI-RN-3, UI-ENT-1, UI-STR-17

The style files, the samples and the baselines of an entity lie in its `design/` subfolder and the screen components in the folder of its screen or layout entity, all found through the entities (UI-ENT-1), so `.claude/ui-react-native.json` has no key for them.
The keys `baselines` and `screenDirs` of the old layout are unknown keys (UI-RN-3), and their message also names the section "Migrating from the old layout" of `stack/ui/README.md` (UI-STR-17).

### UI-RN-4 — The style layer is `*.styles.ts` files of plain style objects that the Designer owns
- **kind:** info
- **depends:** UI-LAY-2, UI-PAL-9, UI-RN-3, UI-RN-10, UI-RN-14, UI-STL-6

The `styles` pointers of an element spec (UI-PAL-9) name the `<name>.styles.ts` file of the element in the `design/` subfolder of its folder (UI-STL-6). Each file exports style objects as plain object literals: it imports tokens only and holds no logic.
The Designer writes these files; the Coder writes the component, which imports the objects and passes them as `style` and carries no style values of its own. The lint of UI-RN-10 applies to the style files; that a component keeps to this is a review judgement (UI-RN-14).

### UI-RN-5 — A style file may have a platform variant, and the default file always exists
- **kind:** req
- **depends:** UI-RN-4, UI-RN-10

For `<name>.styles.ts` the Designer may add `<name>.styles.ios.ts` and `<name>.styles.android.ts`, which the bundler picks in place of the default on that platform. The default file must exist whenever a variant does, because the web rendering and the other platform use it.
The lint of UI-RN-10 covers the variants exactly as the default file, and a spec's `styles` pointer names the default file.

### UI-RN-6 — Design tokens are the JSON files of the design token format under the `tokens` directory
- **kind:** req
- **depends:** UI-RN-3, UI-WEB-5

The token sources are those of UI-WEB-5, read from the `tokens` directory of this layer's config: every `*.json` file under it, nested directories included, is one source of one token set, and a token's name is built as UI-WEB-5 says, a duplicate name being an error of the build.
The tokens are the only place a colour, size, duration, font or weight of the design is written down as a value.

### UI-RN-7 — The build writes the token set as TypeScript constants into `<style>/tokens.ts`
- **kind:** req
- **depends:** UI-RN-6

The build writes one `export const <identifier> = <value> as const;` per token, in token-name order, so the same sources give the same bytes. The identifier is the token name in camel case (`color-brand-primary` gives `colorBrandPrimary`); a token that refers to another is written with the resolved value, so the file has no cross-reference.
It needs no network and runs as `node .claude/stack/ui-react-native/tooling/ui-rn-tokens.cjs build`, exit 1 when a source is invalid and 2 on a usage error.

### UI-RN-8 — A token type is mapped to a React Native value, and one that has no mapping fails the build
- **kind:** req
- **depends:** UI-RN-7

`color` stays a string; `dimension` in `px` becomes a number of points; `duration` in `ms` becomes a number of milliseconds; `number` stays a number; `fontFamily` stays a string; `fontWeight` becomes a string (`"600"`, `"bold"`), as React Native requires.
Any other type, a dimension or duration in another unit, and two tokens whose names give one identifier are an error of the build, exit 1, the message naming the token.

### UI-RN-9 — `tokens.ts` is committed, and CI fails when it differs from a fresh build
- **kind:** req
- **depends:** UI-RN-7

`ui-rn-tokens.cjs check` builds the set again and fails with exit 1 and one line naming the file when the committed bytes differ or the file is absent, and prints `ui-rn-tokens: OK (<N> tokens)` otherwise.
Nobody edits `tokens.ts` by hand: a change is made in the sources and rebuilt.

### UI-RN-10 — A shipped ESLint config limits the imports of every style file to the token file
- **kind:** req
- **depends:** UI-RN-3, UI-RN-5, UI-RN-7, UI-LNK-1, UI-ENT-1

The layer ships `.claude/stack/ui-react-native/tooling/eslint.config.cjs`; a consumer includes it from its own ESLint config and sets no rule of this layer to off. The check covers every `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` under `style`, under every `components` directory of the linkage config and in the `design/` subfolder of every entity (UI-ENT-1), whichever directories `components` lists.
A file of that set may import only `<style>/tokens.ts`, by a relative specifier with or without extension. Every other `import`, `import type`, `export ... from`, dynamic `import()` and `require()` is a lint failure naming file and line, so a style file reaches no library, no component and no other style file.

### UI-RN-11 — A raw value in a style object is a nonzero number literal or a colour, font-family or font-weight literal
- **kind:** req
- **depends:** UI-RN-10, UI-RN-7

In a style file the lint rejects a number literal other than 0 as a property value, except in `flex`, `flexGrow`, `flexShrink` and `aspectRatio`; a string literal that is a hexadecimal colour, a colour function (`rgb`, `rgba`, `hsl`, `hsla`, `hwb`, `lab`, `lch`, `oklab`, `oklch`, `color`) or a colour keyword other than `transparent`; any string literal in `fontFamily`; and a numeric string in `fontWeight`.
A colour, size, font or weight that the design needs is a token, and the property refers to its constant.

### UI-RN-12 — Token constants, keywords, zero, proportions and arithmetic over tokens are accepted
- **kind:** req
- **depends:** UI-RN-11

A value passes when it is a token constant, a string keyword (`row`, `center`, `bold`), `0`, a percentage string, a value of the four proportion properties, or an arithmetic expression over token constants in which a number literal is an operand of `*` or `/` only.
`space2 * 2` passes and `space2 + 4` is rejected because of `4`. An arithmetic subtree made only of number literals is a raw value wherever it appears: `4 * 2`, `space2 + 4 * 2`, `2 * 4 + space2` and `8 / 2 + space2` are rejected, and the plain literal `0` stays accepted. The rules apply to every property of every style object, nested objects included.

### UI-RN-13 — A style file that does not parse, or holds a spread or computed key, is reported
- **kind:** req
- **depends:** UI-RN-10, UI-RN-11

A style file the TypeScript parser rejects is a lint failure, and so is a property value the rules of UI-RN-11 cannot judge because it is a call, a spread of a non-token value or a computed key: the Designer's file holds literals and token expressions only.
The failure names file and line; nothing in the file passes by being unreadable to the lint.

### UI-RN-14 — The lint limits the style files and does not prove that a component has no styles of its own
- **kind:** info
- **depends:** UI-RN-4, UI-RN-10

A style written in a component file (an inline `style` object, `StyleSheet.create`) is outside the lint. That a component carries no style value beyond the Designer's objects is therefore a review judgement and not a check.

### UI-RN-56 — A screen component is a `.tsx` or `.jsx` file in the folder of a screen entity or a layout entity, outside its `design/` subfolder
- **kind:** req
- **depends:** UI-RN-3, UI-DSG-38, UI-ENT-1, UI-ENT-6, UI-STL-4

The entities are found by `ui-entities.cjs` (UI-ENT-1), and no key of the config lists them (UI-RN-3). A screen component is a `.tsx` or `.jsx` file at any depth of the folder of an entity whose level is `screen` or `layout` (UI-STL-4), except a file in the `design/` subfolder of that entity and a file named `*.stories.*`, `*.test.*` or `*.spec.*`.
A project with no screen entity and no layout entity has no screen component and gets no screen rule: that is not an error. A root that holds a directory of the old layout fails as UI-ENT-6 says, and the lint reports no result in its place.

### UI-RN-57 — `ui-rn/screen-markup` allows in a screen component the six containers, the fragment, the palette components and other screens
- **kind:** req
- **depends:** UI-RN-10, UI-RN-56, UI-LNK-1

The shipped ESLint config (UI-RN-10) registers the rule `ui-rn/screen-markup` for every screen component (UI-RN-56). The JSX elements it allows are `View`, `ScrollView`, `SafeAreaView`, `KeyboardAvoidingView`, `FlatList` and `SectionList`, the fragment (`React.Fragment` or `<>`), a component imported from a `components` directory of `.claude/ui-linkage.json` (a palette component), and a component imported from a file in the folder of a screen entity or a layout entity (UI-RN-56). Which entity may compose which is not judged by this rule.
The prop `accessibilityRole` is allowed on a container. A text-carrying prop on a palette component is one of its inputs and is allowed there.
### UI-RN-61 — `ui-rn/screen-markup` finds a palette component or another screen by resolving the import, and accepts a container by its package
- **kind:** req
- **depends:** UI-RN-57, UI-RN-58

A palette component or another screen is found by resolving its import through the `paths` and `baseUrl` of the tsconfig, with the resolver of the linkage reader. An import that resolves to nothing, or to a file outside the `components` directories and the folders of the screen and layout entities, is a finding (UI-RN-58).
A container is accepted when it is imported from `react-native` or from `react-native-safe-area-context`, or when it is not imported and has a container name. A container name imported from any other package is a finding (UI-RN-58). The fragment is `<>`, `React.Fragment`, or `Fragment` imported from `react`.

### UI-RN-58 — `ui-rn/screen-markup` reports any other element, text in the markup and a text-carrying prop on a container
- **kind:** req
- **depends:** UI-RN-56, UI-RN-57

The rule reports, naming the element or prop and the line: any JSX element that is not allowed by UI-RN-57, among them `Text`, `TextInput`, `Pressable`, `TouchableOpacity`, `Button`, `Image`, any other `react-native` primitive and a local component that does not resolve to a palette component or another screen; a JSX text node that is not only whitespace; a string literal or a template literal as a JSX child; and, on an allowed container, one of the props `accessibilityLabel`, `accessibilityHint`, `placeholder`, `title` and `label`.
A file that is not a screen component (UI-RN-56) gets no `ui-rn/screen-markup` finding.
### UI-RN-62 — `ui-rn/screen-markup` reports a member element, and judges text by the element it stands in
- **kind:** req
- **depends:** UI-RN-58

A member element such as `Animated.View` or `RN.Text` is a finding.
Text inside a forbidden element belongs to that element and gives no finding of its own, so `<Text>Hi</Text>` is one finding. Every string literal child is a finding, `{' '}` included; a JSX text node of whitespace only is allowed.

### UI-RN-59 — `ui-rn/screen-style-props` limits the stylesheet of a block, a screen or a layout to layout properties and reports any other key by name
- **kind:** req
- **depends:** UI-RN-10, UI-RN-11, UI-RN-12, UI-DSG-40, UI-STL-6

The shipped ESLint config registers the rule `ui-rn/screen-style-props` for the style files (`*.styles.ts`, `*.styles.ios.ts`, `*.styles.android.ts`) in the `design/` subfolder of the folder of a block, a screen or a layout (UI-DSG-40, UI-STL-6). The allowed keys are `display` (the value `flex` or `none`), `flex`, `flexBasis`, `flexDirection`, `flexGrow`, `flexShrink`, `flexWrap`, `justifyContent`, `alignItems`, `alignSelf`, `alignContent`, `gap`, `rowGap`, `columnGap`, every `padding*` and `margin*`, `width`, `height`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `aspectRatio`, `overflow` and `direction`.
Any other key, such as a colour, border, shadow, font, `opacity`, `transform`, `position: 'absolute'` or `zIndex`, is a finding that names the key. The values stay judged by UI-RN-11 and UI-RN-12 (token-only).

### UI-RN-64 — `ui-rn/screen-style-props` judges every object literal of a screen stylesheet wherever it stands, and reports the inside of a flagged key once
- **kind:** req
- **depends:** UI-RN-59

Every object literal in the stylesheet of a block, a screen or a layout is judged for layout keys, wherever it stands: as the argument of `Object.freeze(...)`, which is transparent, or of `StyleSheet.create(...)` or any other bare call; as an element of an array; in a branch of a conditional or a logical expression; in the return of an arrow function or a function; or as a named style object that is the value of a key outside the allowed list.
A finding on a key is the only finding of that key: the inside of a flagged key, such as the object of `transform: [{ translateX }]`, is not judged again and gives no second finding.

### UI-RN-63 — `ui-rn/screen-style-props` restricts `display` and `position` and judges only the files of a block, a screen and a layout for layout
- **kind:** req
- **depends:** UI-RN-59, UI-RN-64, UI-RN-10, UI-RN-11, UI-RN-12

`shadowOffset` and `textShadowOffset` are findings despite their object value. `display` takes only `'flex'` or `'none'`, and `position: 'relative'` is a finding.
The import rule (UI-RN-10) and the value rules (UI-RN-11, UI-RN-12) also apply to the stylesheet of a block, a screen or a layout that lies outside the `style` directory. The style file of a base element, and any style file outside the `design/` subfolders of those entities, is not judged for layout.
