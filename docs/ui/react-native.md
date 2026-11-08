### UI-RN-1 — The `stack/ui-react-native` layer holds the React Native specifics of the UI design process
- **kind:** info
- **depends:** UI-LAY-1, UI-RNA-1

It sits on top of `stack/ui` and adds only what depends on React Native: `*.styles.ts` objects as the style layer, design tokens as TypeScript constants, a lint that limits what a style file imports and holds, Storybook through react-native-web for the coder palette, pixel screenshot checks, a blocking accessibility gate over the react-native-web rendering (UI-RNA-1), an Android emulator leg on the release checkpoint, and the platform rules the Designer follows.
Everything stack-neutral (the palette format, the linkage, the affected-component selection, the mockup tools, the locale check) stays in `stack/ui` and is used as it is.

### UI-RN-2 — The layer requires `stack/ui` through its manifest
- **kind:** req
- **depends:** UI-RN-1, VEN-LREQ-1, VEN-LREQ-3, VEN-LREQ-4, VEN-LREQ-6

`stack/ui-react-native/layer.json` has the top-level key `requires` with the single entry `stack/ui`. Selecting `stack/ui-react-native` therefore selects `stack/ui`, announced on one line, and a selection that keeps `stack/ui-react-native` and drops `stack/ui` is refused.
The layer ships no role, so its manifest has no `roles` key.

### UI-RN-3 — The config is `.claude/ui-react-native.json` with nine optional keys
- **kind:** req
- **depends:** UI-RN-1, UI-RNA-15, UI-WEB-3

`style` is the directory of the style layer (default `design/style`); `tokens` is the directory of the design token sources (default `design/tokens`); `baselines` is the directory of the screenshot baselines (default `design/screenshots`); `viewport` is `<width>x<height>` in whole points, the size every screenshot is taken at (default `390x844`); `e2e` is the directory of the end-to-end flows (default `e2e`); `tolerance` is a number from 0 to 1, the share of pixels of an emulator capture that may differ from its emulator baseline (default `0.02`); `screens` is the list of application screens the accessibility gate checks besides the element states (default: empty), described with that gate; `channelTolerance` and `pixelTolerance` are as in UI-WEB-3.
Paths are repo-root-relative with `/` separators. An absent file means all defaults. An unreadable file, an unknown key or a value of the wrong type, shape or range is a usage error: exit 2 with one message naming the key.

### UI-RN-4 — The style layer is `*.styles.ts` files of plain style objects that the Designer owns
- **kind:** info
- **depends:** UI-LAY-2, UI-PAL-9, UI-RN-3, UI-RN-10, UI-RN-14

The `styles` pointers of an element spec (UI-PAL-9) name `*.styles.ts` files inside the `style` directory. Each file exports style objects as plain object literals: it imports tokens only and holds no logic.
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
- **depends:** UI-RN-3, UI-RN-5, UI-RN-7, UI-LNK-1

The layer ships `.claude/stack/ui-react-native/tooling/eslint.config.cjs`; a consumer includes it from its own ESLint config and sets no rule of this layer to off. The check covers every `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` under `style` and under every `components` directory of the linkage config.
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
