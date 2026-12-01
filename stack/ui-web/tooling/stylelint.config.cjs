// stylelint.config.cjs — the web layer's stylelint config: no raw design value in the style layer or in a
// component's CSS (facts UI-WEB-8..13). Extend it from a consumer config and set none of its rules to off:
//   module.exports = { extends: ['./.claude/stack/ui-web/tooling/stylelint.config.cjs'] };
//
// Built-in stylelint rules only, so a consumer installs stylelint and nothing else. A value is judged by
// its text, the way the facts state it:
//   - a colour literal (hex, a colour function, a named colour other than transparent / currentColor);
//   - a number with a length, time or angle unit unless the number is zero, and a bare number in
//     font-weight, line-height, z-index and opacity unless it is zero;
//   - a var() naming a custom property that tokens.css, the style layer files and the entity design/ stylesheets do not define, and a
//     var() fallback that is not itself a var();
//   - a font-family that is not a token reference or a keyword.
// A percentage, a `fr` track, a keyword, zero, a string, url(), and calc()/min()/max()/clamp() over tokens
// and unitless numbers pass. Not judged: tokens.css itself, at-rule conditions (@media, @container,
// @supports: they are not declarations), and the declarations of a file named `*.fonts.css`, where the
// @font-face descriptors (a quoted font-family, a numeric font-weight) live: no built-in rule can skip one
// at-rule block, so the exemption is by file name and the Designer keeps @font-face blocks there.
//
// A layout-only stylesheet (UI-WEB-117: a file in the `design/` subfolder of a block, a screen or a layout entity, found by
// ui-entities.cjs, nested folders included) is layout and nothing else, since those entities have no look of their own
// (UI-DSG-40); the `design/` subfolder of a base element paints and has no such limit. Only the properties below,
// `position` only as sticky or static, the values token-only by the rules above. At-rules are not
// declarations, and only @media, @container and @supports are allowed. A custom property (`--x`) matches no entry of the
// property list, so it is a finding too (measured with stylelint 17.16.0: `property-allowed-list` reports `--*`).
const LAYOUT_PROPERTIES = new RegExp(
  '^(?:display|gap|row-gap|column-gap|order|grid(?:-.*)?|flex(?:-.*)?|align-.*|justify-.*|place-.*|padding(?:-.*)?|margin(?:-.*)?' +
  '|(?:min-|max-)?(?:width|height|inline-size|block-size)|overflow(?:-.*)?|position|inset(?:-.*)?|top|bottom|left|right' +
  '|box-sizing|container-type|container-name)$',
  'i',
);

// The set of defined custom properties is read from `<style>/tokens.css`, from every `*.css` under `<style>` and
// from every `*.css` under the `design/` subfolder of every entity (UI-WEB-8), of the project the command runs in
// (the current directory), once, when the config loads. Visibility is global: a hook one entity declares is
// defined for the stylesheets of all.

'use strict';

const fs = require('fs');
const path = require('path');
const { loadConfig, listFiles } = require('./ui-web-config.cjs');
const { discover } = require('../../ui/tooling/ui-entities.cjs');

const UNITS = [
  'px', 'rem', 'em', 'ch', 'ex', 'vw', 'vh', 'vmin', 'vmax', 'pt', 'pc', 'cm', 'mm', 'in', 'q', 'lh', 'rlh',
  'vi', 'vb', 'svw', 'svh', 'lvw', 'lvh', 'dvw', 'dvh', 'cqw', 'cqh', 'cqi', 'cqb', 'cqmin', 'cqmax',
  's', 'ms', 'deg', 'rad', 'turn', 'grad',
].sort((a, b) => b.length - a.length).join('|');
const COLOUR_FUNCTIONS = ['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix', 'light-dark'];
const KEYWORD_FONT_FAMILIES = [
  'inherit', 'initial', 'unset', 'revert', 'revert-layer', 'serif', 'sans-serif', 'monospace', 'cursive',
  'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong',
];

// A text position outside every quoted string, so "10px" in `content: "10px"` is not a size.
const OUTSIDE_STRINGS = '(?=(?:[^"\']|"[^"]*"|\'[^\']*\')*$)';
// A number that is not zero, followed by a unit; the lookbehinds skip a digit inside an identifier
// (`--space-4px`, `h1`) and inside url(...).
// A number may carry an exponent (`1e1px`, `1.5E1px`); the exponent needs digits, so `1em` stays a unit.
const EXPONENT = '(?:e[+-]?\\d+)?';
const RAW_UNIT = new RegExp(
  `(?<![\\w.#$])(?<!\\w-)(?<!\\burl\\([^)]*)(?!0*\\.?0*${EXPONENT}(?:${UNITS})(?![\\w%-]))(?:\\d+\\.?\\d*|\\.\\d+)${EXPONENT}(?:${UNITS})(?![\\w%-])${OUTSIDE_STRINGS}`,
  'i',
);
// The whole value is one number (exponent allowed) and the number is not zero.
const RAW_BARE_NUMBER = /^\s*[+-]?(?!0*\.?0*(?:e[+-]?\d+)?\s*$)(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*$/i;
// A var() whose fallback (after the first comma) does not start with another var().
const RAW_FALLBACK = /var\(\s*--[\w-]+\s*,(?!\s*var\()/;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// The names (without the leading "--") of the custom properties declared in the style layer.
function definedCustomProperties(root, style) {
  const names = new Set();
  const declared = /(?:^|[;{}\s])--([A-Za-z0-9_-]+)\s*:/g;
  const registered = /@property\s+--([A-Za-z0-9_-]+)/g;
  // A block sets the hook of a base element nested in it, so the hooks of an entity are not private (UI-WEB-8).
  const dirs = [style, ...discover(root).entries.map((e) => `${e.path}/design`)];
  const files = [...new Set(dirs.flatMap((d) => listFiles(root, d, '.css')))];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const re of [declared, registered]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) names.add(m[1]);
    }
  }
  return [...names].sort();
}

// A var() naming anything but a defined name. With no definition at all every var() is unknown.
function unknownVariable(names) {
  const known = names.length === 0 ? '(?!)' : `(?:${names.map(escapeRegExp).join('|')})`;
  return new RegExp(`var\\(\\s*--(?!${known}\\s*[,)])`);
}

function fontFamilyPart() {
  return `(?:var\\(\\s*--[\\w-]+\\s*(?:,\\s*var\\(\\s*--[\\w-]+\\s*\\))?\\)|${KEYWORD_FONT_FAMILIES.map(escapeRegExp).join('|')})`;
}

// A path as literal glob text: each metacharacter goes into a one-character class. A backslash escape does not
// work (measured with stylelint 17.16.0: the glob then matches nothing), the class does.
function globLiteral(p) {
  return p.replace(/[()[\]{}!@+?*|]/g, '[$&]');
}

function build(root) {
  const cfg = loadConfig(root);
  const defined = definedCustomProperties(root, cfg.style);
  const everyProperty = '/.*/';
  const fourProperties = '/^(?:font-weight|line-height|z-index|opacity)$/i';
  const part = fontFamilyPart();
  const fontFamily = new RegExp(`^\\s*${part}(?:\\s*,\\s*${part})*\\s*$`, 'i');
  const valueRules = (withFourProperties) => {
    const list = { [everyProperty]: [RAW_UNIT, unknownVariable(defined), RAW_FALLBACK] };
    if (withFourProperties) list[fourProperties] = [RAW_BARE_NUMBER];
    return list;
  };
  const slash = (p) => p.split(path.sep).join('/');
  // One glob per block, screen and layout entity: its `design/` subfolder (UI-WEB-117). A base element paints, so its
  // subfolder has none. A directory of the old layout under the root is the error of the discovery (UI-WEB-119).
  const layoutOnly = discover(root).entries.filter((e) => e.level === 'block' || e.level === 'screen' || e.level === 'layout')
    .map((e) => `${globLiteral(slash(path.join(root, ...e.path.split('/'), 'design')))}/**/*.css`);
  const blockOnly = discover(root).entries.filter((e) => e.level === 'block')
    .map((e) => `${globLiteral(slash(path.join(root, ...e.path.split('/'), 'design')))}/**/*.css`);
  return {
    // The generated file is the one place a value is written down. A generated style copy (`*.inline.css`,
    // UI-WEB-55) is its stylesheet with icons inlined as data: URLs; the original is what is linted.
    // Both entries are absolute: stylelint resolves a relative glob against the directory of the config file
    // that declares it, and a consumer extends this config from the vendored directory, so `**/*.inline.css`
    // would match nothing under the consumer's style directory (UI-WEB-13).
    // The root is literal text inside a glob, so its metacharacters are neutralised (a Windows checkout under
    // `Program Files (x86)` otherwise matches nothing).
    ignoreFiles: [
      `${globLiteral(slash(path.join(root, ...cfg.style.split('/'))))}/tokens.css`,
      `${globLiteral(slash(path.join(root, ...cfg.style.split('/'))))}/**/*.inline.css`,
      // The generated copies in the `design/` subfolder of an entity are not linted either (UI-WEB-13, UI-WEB-55).
      `${globLiteral(slash(root))}/**/design/**/*.inline.css`,
    ],
    rules: {
      'color-no-hex': true,
      'color-named': 'never',
      'function-disallowed-list': [new RegExp(`^(?:${COLOUR_FUNCTIONS.map(escapeRegExp).join('|')})$`, 'i')],
      'declaration-property-value-disallowed-list': valueRules(true),
      'declaration-property-value-allowed-list': { 'font-family': [fontFamily] },
    },
    overrides: [
      // Stylelint refuses an override with no file: a project with no such entity has no such stylesheet.
      ...(layoutOnly.length === 0 ? [] : [{
        // Absolute, like ignoreFiles above: a consumer extends this config from the vendored directory.
        files: layoutOnly,
        rules: {
          'property-allowed-list': [LAYOUT_PROPERTIES],
          'at-rule-allowed-list': ['media', 'container', 'supports'],
          'declaration-property-value-allowed-list': { position: [/^\s*(?:sticky|static)\s*$/i] },
        },
      }]),
      // A block stylesheet keeps its one required top-level `@scope` block (UI-WEB-83) and inside it holds layout properties
      // and token values only, which the override above judges at any depth; a screen or a layout has no `@scope` block, so
      // `@scope` there stays a disallowed at-rule (UI-WEB-109). That the block is single and top-level is the scope rule of the
      // class-ownership check (UI-WEB-85), not a stylelint rule. Listed after the override above so its at-rule list wins.
      ...(blockOnly.length === 0 ? [] : [{
        files: blockOnly,
        rules: { 'at-rule-allowed-list': ['media', 'container', 'supports', 'scope'] },
      }]),
      {
        files: ['**/*.fonts.css'],
        rules: {
          'declaration-property-value-disallowed-list': valueRules(false),
          'declaration-property-value-allowed-list': null,
        },
      },
    ],
  };
}

module.exports = build(process.cwd());
// Not enumerable, so stylelint never sees it as a config key; the tests build a config for a fixture root.
Object.defineProperty(module.exports, 'build', { value: build });
