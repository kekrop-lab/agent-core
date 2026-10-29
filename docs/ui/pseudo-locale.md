### UI-PSL-1 — The pseudo-locale toggle is one drop-in classic script with no dependency
- **kind:** req
- **depends:** UI-LAY-3, UI-MCK-2

The layer ships it at `.claude/stack/ui/tooling/ui-pseudo-locale.js`. A mockup includes it with a plain `<script src="ui-pseudo-locale.js"></script>` after copying the file into its folder, or pastes its text inline; it needs no configuration, no other file, no module syntax and no network.
It never reads its own address, so the inline and the file form behave the same. It stands for the check that a layout survives a longer language and diacritics without a translation of the mockup.

### UI-PSL-2 — The script offers a global `pseudoLocale` object with five members
- **kind:** req
- **depends:** UI-PSL-1

`pseudoLocale.enable()`, `.disable()` and `.toggle()` change the state, `.isEnabled()` returns it as a boolean, and `.transform(text)` returns the pseudo-locale form of a string without touching the page. The same object is also the value of `module.exports` where a `module` exists, so a script run by Node can call `transform`.
The state is off after load and is not kept across a reload. `enable()` on an enabled page and `disable()` on a disabled one change nothing.

### UI-PSL-3 — The toggle adds one button that is itself never transformed
- **kind:** req
- **depends:** UI-PSL-2

When the document has loaded, the script adds one fixed-position button to the page that calls `toggle()`; clicking it switches the pseudo-locale. The button is excluded from the transformation, so it stays readable in either state.

### UI-PSL-4 — Every ASCII letter of a string becomes an accented letter of the same case
- **kind:** req
- **depends:** UI-PSL-2

`transform` replaces each ASCII letter by one precomposed accented Latin letter (one code point), through a fixed map: the same letter always gives the same result, and the result for an uppercase letter is the uppercase of the result for its lowercase letter.
Digits, punctuation, whitespace and every non-ASCII character stay as they are. The output has no ASCII letter, so a text still containing one is visibly untransformed.

### UI-PSL-5 — A string grows by 40 percent of its length in code points
- **kind:** req
- **depends:** UI-PSL-4

The core of a string is the string without its leading and trailing whitespace. A string with an empty core is returned unchanged. For any other, the result is the original leading whitespace, the accented core of UI-PSL-4 followed by padding, and the original trailing whitespace.
The padding is made of accented letters, taken cyclically from the accented letters of the core (`é` when the core has none), and its length is the core's length in code points times 0.4, rounded up. The core therefore grows to 140 percent, rounded up.

### UI-PSL-6 — Visible text and four text attributes are transformed, code and opted-out elements are not
- **kind:** req
- **depends:** UI-PSL-2, UI-PSL-5

`enable()` transforms every text node of the page, and the `placeholder`, `title`, `alt` and `aria-label` attributes, outside `script`, `style`, `template`, `noscript` and any element with the attribute `data-pseudo-skip` or inside one.
The values of form fields typed by the user are not touched, nor is the page title.

### UI-PSL-7 — `disable()` restores every original exactly
- **kind:** req
- **depends:** UI-PSL-6

After `disable()`, each transformed text node and attribute holds the exact string it had before `enable()`, and any number of `enable()` and `disable()` rounds in a row leave the page as it started. `enable()` twice never lengthens a string twice.
The script keeps the originals itself; it reads no key catalogue and writes nothing outside the page.

### UI-PSL-8 — Text that appears or changes while enabled is transformed too
- **kind:** req
- **depends:** UI-PSL-6, UI-PSL-7

While the pseudo-locale is on, a text node or one of the four attributes that the mockup's own script adds or rewrites is transformed by the same rules. The string the script wrote counts as the original: `disable()` restores that string and not an earlier one.
