### UI-EST-1 — `ui-estimate.cjs` reads one mockup and reports its palette impact
- **kind:** req
- **depends:** UI-LAY-3, UI-MCK-1, UI-EST-2, UI-EST-3, UI-EST-5, UI-EST-9, UI-EST-10, UI-EST-11, UI-EST-33, UI-EST-34, UI-EST-35

The layer ships the script at `.claude/stack/ui/tooling/ui-estimate.cjs`, run as `node .claude/stack/ui/tooling/ui-estimate.cjs <mockup> [--json] [--allow-untagged] [--root <dir>]`. `<mockup>` is the mockup folder, resolved against `--root` (default: the current directory). Without `--json` the output is the text form of UI-EST-10, with it the JSON form of UI-EST-11.
Like the linkage script it is a Node-core-only `.cjs` that reads only the working tree. Exit 0: the report was printed, with no untagged element or with `--allow-untagged` (UI-EST-9). Exit 1: findings (UI-EST-2, UI-EST-3, UI-EST-5, and by default an untagged element, UI-EST-9). Exit 2: usage error (an unknown option, a missing or extra `<mockup>`, a `<mockup>` that is not a directory, a bad linkage config, or a directory of the old layout under `--root`, UI-EST-2); the usage line names `--allow-untagged`.

### UI-EST-2 — The palette is the base elements and the blocks that the entity discovery finds under `--root`
- **kind:** req
- **depends:** UI-PAL-1, UI-PAL-4, UI-PAL-11, UI-LNK-1, UI-LNK-8, UI-LNK-9, UI-EST-1, UI-ENT-1, UI-ENT-6

The palette is the set of the base elements and the blocks that the entity discovery (UI-ENT-1) finds under `--root`, each read in the form of its passport (UI-PAL-1); the estimate defines no palette format or config key of its own. A root with no base element and no block is an empty palette, so every tagged ID is new. A directory of the old layout under `--root` is the error of UI-ENT-6, never an empty palette: exit 2, no report.
The estimate reads the resolved contract of an element (UI-PAL-11), and a tagged instance of a derived element is judged against it.
A passport that is malformed in the sense of UI-LNK-9 prints its `MALFORMED <path>: <reason>` line, in the order of UI-LNK-8, the estimate prints no report, and the exit code is 1.

### UI-EST-3 — Every `*.html` file under the mockup folder is read, in path order
- **kind:** req
- **depends:** UI-MCK-1, UI-EST-1

The files are those whose name ends in `.html` (case-insensitive), found recursively under the mockup folder, skipping directories named `node_modules`, and read in byte order of their folder-relative path. Other file kinds are not read.
A folder with no such file prints `EMPTY <mockup>: no HTML file` and exits 1, so a mockup with nothing to read is never reported as an estimate of nothing.

### UI-EST-4 — A tagged element is any HTML start tag with a `data-ds` attribute
- **kind:** req
- **depends:** UI-MCK-5, UI-MCK-6, UI-EST-3, UI-EST-14, UI-EST-21

The HTML is read as written, not executed: an element a script creates at run time is not seen. The reader follows the HTML tokenization rules, so markup inside a comment, an attribute value or text content (UI-EST-14) is not a tag, and a tag a browser would see as markup is seen. It does not run the full tree-construction algorithm (UI-EST-21).
Attribute names are matched case-insensitively; a value is quoted with `"` or `'`, or unquoted. When an attribute repeats on one tag, the first occurrence wins. Character references in a value are decoded: decimal and hexadecimal numeric ones, and the names `amp`, `lt`, `gt`, `quot`, `apos` and `nbsp`; any other name stays as written.
A tag is located by its file and the 1-based line of its start tag.

### UI-EST-5 — A tag that is not a valid value, or names an old version, fails the estimate
- **kind:** req
- **depends:** UI-MCK-5, UI-PAL-3, UI-LNK-5, UI-LNK-8, UI-EST-4

A `data-ds` value that is empty or not of the form of UI-MCK-5 prints `BADTAG <file>:<line>: <reason>` (the reason wording is free). A value `<ID>@<version>` whose ID is in the palette and whose version token is not the element's current version, as text against the canonical integer, prints `STALE <file>:<line>: <ID>@<declared> tagged, current version is <current>`.
Every such line is printed, sorted as in UI-LNK-8, no report follows, and the exit code is 1. A version on an ID that is not in the palette is ignored. A mockup is therefore never estimated against a version it was not drawn for.

### UI-EST-6 — An ID the palette has, tagged without any change, is reused
- **kind:** req
- **depends:** UI-MCK-6, UI-EST-5, UI-EST-39

The group `reused` holds each palette ID that at least one tagged element names and no tagged element extends. Its entry carries the element's level (UI-EST-39), its current version and the number of tagged elements naming it.

### UI-EST-7 — An ID the palette has, tagged with at least one change, is extended
- **kind:** req
- **depends:** UI-MCK-6, UI-EST-5, UI-EST-39

The group `extended` holds each palette ID that at least one tagged element extends (UI-MCK-6). Its entry carries the element's level (UI-EST-39), its current version, the number of all tagged elements naming it, extended or not, and the list of changes: every change of every extending element, without duplicates.
An ID is in exactly one group, so an ID with one extending occurrence and nine plain ones is extended, never also reused.

### UI-EST-8 — An ID the palette lacks is new or draft
- **kind:** req
- **depends:** UI-MCK-5, UI-EST-2, UI-EST-5, UI-EST-39

The group `new` holds each tagged ID with no element in the palette. Its entry carries the ID, the level of its draft spec (UI-EST-39) and the number of tagged elements naming it, and no version. The estimate does not check that the Designer ever adds the element to the palette.

### UI-EST-9 — An interactive or structural element outside every tagged element is untagged
- **kind:** req
- **depends:** UI-EST-4, UI-EST-5, UI-EST-10, UI-EST-11, UI-MCK-5, UI-EST-15, UI-EST-17, UI-EST-19, UI-EST-20

The candidates are the HTML elements `a`, `button`, `input` (except `type="hidden"`), `select`, `textarea`, `img`, `table`, `dialog`, `nav`, `form`, `ul` and `ol`. A candidate that has no `data-ds` itself and lies inside no tagged element (between its start and end tag, as UI-EST-19 and UI-EST-20 decide) is untagged.
An element of `svg` or `math` content is never a candidate, an `a` included (UI-EST-15), while HTML inside an integration point is (UI-EST-17). Layout containers such as `div` and `section` are never candidates. By default an untagged element is a finding: it is printed as `UNTAGGED <file>:<line> <element>`, sorted as in UI-EST-10, the estimate prints no report and the exit code is 1, as for UI-EST-5, also with `--json`. With `--allow-untagged` it is only an entry of the report (UI-EST-10, UI-EST-11) and the exit code stays 0.

### UI-EST-10 — The text form is one summary line followed by one line per entry
- **kind:** req
- **depends:** UI-EST-6, UI-EST-7, UI-EST-8, UI-EST-9, UI-EST-33, UI-EST-39, UI-EST-40

With `--allow-untagged` (without it an untagged element is a finding and no report is printed, UI-EST-9), the first line is `ui-estimate: <R> reused, <E> extended, <N> new, <U> untagged, <S> screens`. Then come the entries of the groups in that order: `REUSED <level> <ID>@<version> x<count>`, `EXTENDED <level> <ID>@<version> x<count>: <change> | <change>`, `NEW <level> <ID> x<count>` and `UNTAGGED <file>:<line> <element>`; `<level>` is the level of UI-EST-39, written `unknown` when it is `null`. The `SCREEN` lines of UI-EST-40 come last, after the similar-elements lines of UI-EST-33.
Entries within a group are sorted by level (UI-EST-39), then by ID in byte order (untagged ones by file in byte order, then line ascending); changes are sorted in byte order. The element is the lowercase tag name.

### UI-EST-11 — The JSON form is one document with seven fixed top-level keys
- **kind:** req
- **depends:** UI-EST-6, UI-EST-7, UI-EST-8, UI-EST-9, UI-EST-1, UI-EST-40

With `--allow-untagged` (UI-EST-9), `--json` prints an object with `version` (the integer 1), `mockup` (the folder path relative to the root, `/` separators), the four arrays `reused`, `extended`, `new` and `untagged`, and the array `screens` (UI-EST-40). An empty group is an empty array, never absent.
The document is indented by 2 spaces, has object keys in byte order and ends with a single trailing newline, so equal inputs give identical bytes. Nothing but the document is printed.

### UI-EST-12 — Each JSON entry has a fixed shape per group
- **kind:** req
- **depends:** UI-EST-11, UI-EST-10, UI-EST-37, UI-EST-38, UI-EST-39, UI-EST-40

`reused`: `{"id", "level", "version", "count"}`. `extended`: `{"id", "level", "version", "count", "changes"}` with `changes` an array of strings. `new`: `{"count", "id", "level", "similar", "similarReason"}` (UI-EST-37, UI-EST-38). `untagged`: `{"file", "line", "element"}` with `file` relative to the root. `screens`: UI-EST-40. `level` is UI-EST-39.
`version` and `count` and `line` are JSON integers. Arrays are sorted as in UI-EST-10.

### UI-EST-13 — The estimate judges nothing about the quality of the mockup
- **kind:** info
- **depends:** UI-EST-1, UI-MCK-2

It does not check the rules of UI-MCK-2, does not execute the mockup and does not write to the palette or the mockup. The Architect cuts the palette, component and wiring work from the report; the report is the input, not the verdict.

### UI-EST-14 — The content of text elements, comments and declarations is text, never markup
- **kind:** req
- **depends:** UI-EST-4

The content of `script`, `style`, `textarea`, `title`, `xmp`, `iframe`, `noembed` and `noframes` is text up to the matching end tag, or to the end of the file when there is none; the content of `plaintext` is text to the end of the file. The content of a `script` follows the HTML script data rules: after `<!--`, an inner `<script>` pair is escaped, so the first `</script>` after it does not end the element.
A tag-like text inside such content is neither a tagged nor an untagged element. A comment ends at `-->` or `--!>` (`<!-->` and `<!--->` are empty comments); a `<!...>` or `<?...>` construct is skipped to the next `>`.

### UI-EST-15 — The content of `svg` and `math` is markup and its elements are never candidates
- **kind:** req
- **depends:** UI-EST-4, UI-EST-14, UI-EST-16, UI-EST-18, UI-EST-22, UI-EST-23

Inside `svg` or `math`, a `textarea`, `title`, `script` or `style` start tag is an ordinary foreign element with no text content, and `<![CDATA[...]]>` is skipped as text. A foreign element may carry `data-ds` and counts as tagged, but it is never an untagged candidate.
A self-closing foreign element, `<svg/>` and `<math/>` included, is closed at once and has no content. A foreign element is void by its own self-closing slash alone, whatever its name: a foreign `link` or `source` without the slash stays open until its end tag or until the content ends. The end tag `</svg>` or `</math>` closes the content (UI-EST-23); a start tag of UI-EST-16 or an end tag of UI-EST-22 ends it too. Foreign content that opens inside a `template` has no effect (UI-EST-18).

### UI-EST-16 — A fixed list of HTML start tags ends `svg` and `math` content
- **kind:** req
- **depends:** UI-EST-15, UI-EST-17, UI-EST-19, UI-EST-20, UI-EST-21

A start tag of `b`, `big`, `blockquote`, `body`, `br`, `center`, `code`, `dd`, `div`, `dl`, `dt`, `em`, `embed`, `h1` to `h6`, `head`, `hr`, `i`, `img`, `li`, `listing`, `menu`, `meta`, `nobr`, `ol`, `p`, `pre`, `ruby`, `s`, `small`, `span`, `strong`, `strike`, `sub`, `sup`, `table`, `tt`, `u`, `ul` or `var` ends the open `svg` and `math` content, and the tag is read as HTML. The foreign elements it ends are closed in the nesting that decides "inside a tagged element" (UI-EST-19, UI-EST-20), up to the nearest integration point or HTML element (UI-EST-17), so a later candidate is judged outside them: in `<svg data-ds="DS-ICON"><div></div><button>z</button>` the `div` ends the `svg`, and the `button` is untagged.
The `font` start tag that carries a `color`, `face` or `size` attribute also ends it in a browser; the reader does not treat it so (UI-EST-21).

### UI-EST-22 — A stray `</p>` or `</br>` end tag ends `svg` and `math` content
- **kind:** req
- **depends:** UI-EST-9, UI-EST-15, UI-EST-16, UI-EST-17, UI-EST-20

An end tag `</p>` or `</br>` inside `svg` or `math` content, outside an integration point, ends the foreign content as a start tag of UI-EST-16 does: the open foreign elements are closed in the nesting up to the nearest integration point or HTML element, and the tag is then read as HTML. At an integration point (UI-EST-17) the tag is already HTML and ends nothing foreign.
Read as HTML, `</p>` closes the nearest open `p` and, with none open, stands for an empty `p` element; the search does not leave an integration point (UI-EST-20), so an outer `p` stays open when the `</p>` comes from inside one; `</br>` stands for a `br` start tag, its attributes dropped. Neither element is a candidate (UI-EST-9), so the effect is that later candidates are judged outside the closed foreign elements: in `<svg data-ds="DS-ICON"></p><button>z</button>` the `button` is untagged.

### UI-EST-23 — The end tag `</svg>` or `</math>` closes the content past a foreign element named like a barrier
- **kind:** req
- **depends:** UI-EST-9, UI-EST-15, UI-EST-20

The end tag `</svg>` or `</math>` closes the nearest open foreign element of that name and every foreign element inside it. A foreign element named like an HTML barrier of UI-EST-20 (`table`, `td`, `th`, `caption`, `html`, `object`, `applet`, `marquee` or `template`) is no barrier here, so it does not stop the closing: in `<svg data-ds="S"><object></svg><a href=#>y</a>` the `</svg>` closes the `object` and the `svg`, and the `a` is untagged.

### UI-EST-24 — An HTML end tag inside foreign content closes up to the matching open HTML element
- **kind:** req
- **depends:** UI-EST-9, UI-EST-15, UI-EST-17, UI-EST-20, UI-EST-22, UI-EST-23, UI-EST-26

An end tag inside `svg` or `math` content, outside an integration point (UI-EST-17), is looked up first among the open foreign elements: with one of its name open, it closes that element and every foreign element inside it, as UI-EST-23 does for `</svg>` and `</math>`. With none open, and the end tag not `</p>` or `</br>` (UI-EST-22), it follows the HTML rule "any other end tag": the open elements are searched from the innermost outward for an HTML element of that name, and the foreign elements met on the way are closed together with that element and everything inside it. The search does not cross an integration point or a barrier of UI-EST-20, and stops at a special element (UI-EST-26). So in `<div data-ds="D"><svg></div><button>z</button>` the `</div>` closes the `svg` and the `div`, and the `button` is untagged; the same holds with `</span>` in place of `</div>` and a `span` open. The end tag `</p>` does not come here: it ends the foreign content as UI-EST-22 says.

### UI-EST-25 — An HTML end tag inside foreign content with no matching open HTML element is ignored
- **kind:** req
- **depends:** UI-EST-17, UI-EST-20, UI-EST-24, UI-EST-26, UI-EST-31

When no HTML element of the end tag's name is open, or the search of UI-EST-24 reaches an integration point, a barrier of UI-EST-20 or a special element (UI-EST-26, which includes an `annotation-xml`, UI-EST-31) first, the end tag is ignored, as in a browser, and the foreign content stays open: in `<div data-ds="D"><svg></span></svg><button>z</button>` the `</span>` changes nothing and the `button` is covered by `D`; in `<span><div data-ds="D"><svg></span><button>z</button>` the search meets the special `div` before the `span`, so `</span>` is ignored and the `button` stays inside `D`.

### UI-EST-26 — The search for the element an end tag closes stops at an HTML special element
- **kind:** req
- **depends:** UI-EST-17, UI-EST-20, UI-EST-24, UI-EST-25, UI-EST-27, UI-EST-28, UI-EST-31

For an end tag read as HTML, in plain HTML and inside foreign content alike, the search of UI-EST-20 and UI-EST-24 for the open element of its name stops at a special element (UI-EST-27), an HTML one not of that name or a MathML `annotation-xml`: nothing is closed and the tag is ignored, as the HTML rule "any other end tag" says. So in `<span><div></span>` the `</span>` is ignored and the `span` stays open. The names UI-EST-28 lists are exempt, except at an `annotation-xml` (UI-EST-31).

### UI-EST-28 — End tag names with steps of their own keep the search of UI-EST-20
- **kind:** req
- **depends:** UI-EST-20, UI-EST-21, UI-EST-26, UI-EST-29

The stop at a special element (UI-EST-26) holds for every end tag name except those the HTML spec gives steps of their own: `a`, `b`, `big`, `code`, `em`, `font`, `i`, `nobr`, `s`, `small`, `strike`, `strong`, `tt`, `u`, `body`, `html`, `form`, `p`, `br`, `li`, `dd`, `dt`, `h1` to `h6`, `applet`, `marquee`, `object`, `template` and the block names `address`, `article`, `aside`, `blockquote`, `button`, `center`, `details`, `dialog`, `dir`, `div`, `dl`, `fieldset`, `figcaption`, `figure`, `footer`, `header`, `hgroup`, `listing`, `main`, `menu`, `nav`, `ol`, `pre`, `search`, `section`, `summary`, `ul`. For those the search is the one of UI-EST-20 only; the adoption agency for the formatting names is not modelled (UI-EST-21). The table parts are exempt too (UI-EST-29).

### UI-EST-29 — The end tags of table parts keep the search of UI-EST-20
- **kind:** req
- **depends:** UI-EST-20, UI-EST-26, UI-EST-28

The end tags `table`, `tr`, `td`, `th`, `tbody`, `thead`, `tfoot` and `caption` are exempt from the stop at a special element, like the names of UI-EST-28: the HTML spec gives them steps of their own, and they close the cells and rows they hold (UI-EST-20). So in `<table><tr><td>x</table>` the `</table>` closes the `td`, the `tr` and the `table`.

### UI-EST-30 — The lookup of a foreign end tag among the open foreign elements stops at an HTML element
- **kind:** req
- **depends:** UI-EST-17, UI-EST-20, UI-EST-24, UI-EST-26

The lookup of UI-EST-24 for an open foreign element of the end tag's name stops at the nearest open HTML element: a foreign element beyond it is not closed. The search then goes on as UI-EST-26 says and stops at an integration point (UI-EST-17) at the latest, so a tag that finds no HTML element of its name is ignored. In `<svg><g><foreignObject><span data-ds="D"><svg></g><img>` the `</g>` is ignored, the `g` and the `span` stay open, and the `img` is covered by `D`.

### UI-EST-31 — A foreign `annotation-xml` stops the search for an HTML element for every end tag name
- **kind:** req
- **depends:** UI-EST-17, UI-EST-24, UI-EST-26, UI-EST-27, UI-EST-28, UI-EST-29

A MathML `annotation-xml` that is not an integration point (its `encoding` is not `text/html` or `application/xhtml+xml`) stops the search of UI-EST-24 for an HTML element, as a special element and a scope marker: the end tag is ignored, whatever its name, the names of UI-EST-28 included. The table parts of UI-EST-29 are not stopped by it. In `<div data-ds="D"><math><annotation-xml></div><img>` the `</div>` is ignored and the `img` is covered by `D`.

### UI-EST-27 — The HTML special elements the reader can meet
- **kind:** req
- **depends:** UI-EST-17, UI-EST-20

The special elements are the HTML elements `address`, `applet`, `area`, `article`, `aside`, `base`, `basefont`, `bgsound`, `blockquote`, `body`, `br`, `button`, `caption`, `center`, `col`, `colgroup`, `dd`, `details`, `dir`, `div`, `dl`, `dt`, `embed`, `fieldset`, `figcaption`, `figure`, `footer`, `form`, `frame`, `frameset`, `h1` to `h6`, `head`, `header`, `hgroup`, `hr`, `html`, `iframe`, `img`, `input`, `keygen`, `li`, `link`, `listing`, `main`, `marquee`, `menu`, `meta`, `nav`, `noembed`, `noframes`, `noscript`, `object`, `ol`, `p`, `param`, `plaintext`, `pre`, `script`, `search`, `section`, `select`, `source`, `style`, `summary`, `table`, `tbody`, `td`, `template`, `textarea`, `tfoot`, `th`, `thead`, `title`, `tr`, `track`, `ul`, `wbr` and `xmp`. The integration points of UI-EST-17 and the MathML `annotation-xml`, whatever its `encoding`, are special too. Every other HTML or foreign element (`span`, `label`, `a`) is not.

### UI-EST-17 — Inside an integration point a start tag is read as HTML
- **kind:** req
- **depends:** UI-EST-14, UI-EST-15, UI-EST-9

The HTML integration points are `foreignObject`, `desc` and `title` of `svg`, and `annotation-xml` of `math` whose `encoding` is `text/html` or `application/xhtml+xml` (case-insensitive); the MathML text integration points are `mi`, `mo`, `mn`, `ms` and `mtext`.
Inside one, a start tag is HTML (at a MathML text integration point, except `mglyph` and `malignmark`, which stay foreign): a `textarea` or `script` there has text content (UI-EST-14), and an `a` or `button` is a candidate (UI-EST-9). A nested `svg` or `math` opens foreign content again, and the integration point's own end tag returns to the foreign content around it, but only when no HTML element is open inside it: while one is, the end tag is ignored and the integration point stays open. In `<svg data-ds="S"><foreignObject><div data-ds="D"></foreignObject><button>z</button>` the `</foreignObject>` changes nothing and the `button` is covered by `D`. Foreign elements open inside the integration point do not stop it.

### UI-EST-18 — `noscript` is read as markup and the content of `template` is not read
- **kind:** req
- **depends:** UI-EST-4

The content of `noscript` is scanned for tags, as a browser with scripting off does. For `template`, the start tag itself is a tag like any other, but nothing between it and its matching end tag is read: nested `template` elements are counted, so an inner end tag does not end the outer one, and an `svg` or `math` opened there does not change how the rest of the file is read.
A `template` start tag inside `svg` or `math` content is an ordinary foreign element and hides nothing.

### UI-EST-19 — A start tag closes the open elements HTML says it implies, before it is judged
- **kind:** req
- **depends:** UI-EST-9

Block-level start tags (`div`, `ul`, `ol`, `table`, `form`, `nav`, `dialog`, headings, `li`, `dd`, `dt` and the other HTML block names) close an open `p`, unless a `button` lies between. `li` closes an open `li` inside the nearest `ul` or `ol`; `dt` and `dd` close an open `dt` or `dd` inside the nearest `dl`; `option` closes an open `option` and `optgroup` an open `option` or `optgroup`, inside the nearest `select` or `datalist`.
`tr`, `td`, `th`, `thead`, `tbody` and `tfoot` close the open row, cell or table section, inside the nearest `table`. The closing happens before the new element is judged, so a tagged `p` that a following `ul` closes does not cover that `ul`.

### UI-EST-20 — An end tag closes the nearest open element of its name, not reaching across a barrier
- **kind:** req
- **depends:** UI-EST-9, UI-EST-17, UI-EST-23, UI-EST-24, UI-EST-25, UI-EST-26

An end tag closes the nearest open element of its name and everything inside it; with no open match it is ignored, and `</html>` and `</body>` close nothing (inside `svg` or `math` content the end tag is first read as UI-EST-24 says). It does not reach across an HTML `table`, `td`, `th`, `caption`, `html`, `object`, `applet`, `marquee` or `template`, except that the end tags of table parts close the cells they hold; a foreign element of one of these names is no barrier (UI-EST-23). An end tag inside an integration point (UI-EST-17) never closes an element outside it, whatever its name; for most names the search also stops at a special element (UI-EST-26).
HTML void elements (`area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`, `link`, `meta`, `param`, `source`, `track`, `wbr`) have no content. A self-closing slash closes only a foreign element; on an HTML element it is ignored, so `<div/>` stays open.

### UI-EST-21 — The reader is a tokenizer with a table of nesting rules, not a full HTML parser
- **kind:** info
- **depends:** UI-EST-4, UI-EST-16, UI-EST-19, UI-EST-20

The reader applies the HTML tokenization rules and the fixed nesting rules of UI-EST-19 and UI-EST-20. It does not run the tree-construction algorithm of HTML, so elements a parser would insert or move (implied `html`, `head`, `body` and `tbody`, foster parenting, the adoption agency for misnested formatting tags) are not modelled.
The `font` break-out of UI-EST-16 is not modelled either. A mockup written as well-formed HTML is read the same as in a browser.

### UI-EST-32 — The similarity of two elements is the Jaccard overlap of their feature sets
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-8, UI-PAL-11, UI-PAL-12, UI-EST-2, UI-EST-35, UI-EST-36, UI-PAL-34

The feature set of an element is the set of the names of its resolved states, events and textSlots (UI-PAL-11), each prefixed by its kind (`state:`, `event:`, `textSlot:`; for example `state:open`, `event:select`), plus the explicit ARIA roles of its state samples, each as `role:<value>` (UI-EST-36). The samples are those of UI-PAL-12, one per resolved state that has a visual (UI-PAL-34), so a derived element is read through its resolved contract, inheritance included.
The score of two elements is the size of the intersection of their feature sets divided by the size of their union, printed with two decimals. When both feature sets are empty the score is 0, never a division error. A score is a mechanical hint from names and roles: elements whose names differ can be duplicates and still score low.

### UI-EST-35 — A new element is scored from a draft spec in the mockup folder
- **kind:** req
- **depends:** UI-PAL-1, UI-PAL-4, UI-PAL-9, UI-PAL-11, UI-EST-3, UI-EST-8, UI-EST-13, UI-EST-32, UI-EST-39

A new element (UI-EST-8) is in no palette, so it has no spec of its own. Its feature set (UI-EST-32) comes from a draft spec, the file `<mockup>/<ID>.json` in the mockup folder, written in the palette element spec format (UI-PAL-4). The estimate validates the draft with the same spec rules as a palette spec, and a draft with `extends` is resolved against the palette like any spec (UI-PAL-11): the base must be an element of the palette, or the draft is invalid. A mismatch between the version the draft pins and the current version of its base is tolerated, because the output is only a hint.
A draft is read for the similar-elements output and for the level of UI-EST-39 only; the file is not an HTML file, so UI-EST-3 does not read it, and the estimate writes to neither the draft nor the palette (UI-EST-13).

### UI-EST-36 — A role is an explicit role value written in a state sample of the element
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-12, UI-EST-32, UI-EST-35

A `role:<value>` feature is the value of an explicit role written in one of the element's own state samples: the `role="..."` attribute of web markup, and the `role` or `accessibilityRole` prop of React Native. An implicit ARIA role of a native tag is not counted, and neither are the attributes `aria-role` and `data-role`. The attribute name is matched case-insensitively (`ROLE=` and `accessibilityrole=` count), the value is trimmed, and an empty value adds no feature.
Only the element's own state samples are read: a derived draft does not take the roles of its base.
For a new element the samples are those named by its draft spec (UI-EST-35), for an existing one those of its resolved states (UI-PAL-12).

### UI-EST-33 — Each new element lists up to three existing elements by score
- **kind:** req
- **depends:** UI-EST-8, UI-EST-10, UI-EST-11, UI-EST-32, UI-EST-35, UI-EST-37

For each element of the group `new` (UI-EST-8), the text form (UI-EST-10) and the JSON form (UI-EST-11) list up to 3 existing palette elements with the highest score (UI-EST-32), each with its score. They are sorted by score descending, and equal scores in byte order of the ID. An element with score 0 is not listed; when none is left, the output says there is none.
The new element is compared by its draft spec (UI-EST-35) against every palette element.
Text form: after the last `UNTAGGED` line there is one group per new ID, in the order of the `NEW` lines. A group has up to 3 lines `SIMILAR <newID> <existingID> <score>` with the score as in UI-EST-32, or the single line `SIMILAR <newID> none` when none is left.

### UI-EST-38 — The JSON form carries the similar elements in each `new` entry
- **kind:** req
- **depends:** UI-EST-11, UI-EST-12, UI-EST-33, UI-EST-37

Each `new` entry of the JSON form (UI-EST-11) has the keys `count`, `id`, `similar` and `similarReason`, in byte order. With a usable draft spec, `similar` is an array of `{"id", "score"}` in the order of UI-EST-33, where `score` is a string with two decimals, an empty array means none, and `similarReason` is `null`.
With a missing or invalid draft spec (UI-EST-37), `similar` is `null` and `similarReason` is the reason string.

### UI-EST-37 — A new element with no usable draft spec gets a no-data similar-elements line
- **kind:** req
- **depends:** UI-EST-35, UI-EST-33, UI-EST-34

When the draft spec of a new element (UI-EST-35) is missing or invalid under the spec rules, the similar-elements output for that element says there is no data. In the text form the line is `SIMILAR <newID> no data: <reason>`; in the JSON form `similar` is `null` and `similarReason` is the `<reason>` string. The reason is `no draft spec <mockup-rel>/<ID>.json` when the file is missing, and `draft spec <path> is invalid: <validator reason>` when it fails the spec rules, `<validator reason>` being the reason the validator gives. A leading byte order mark of the draft is stripped before it is validated. When the validation itself throws (for example a sample file that cannot be resolved), the reason is `draft spec <path> is unreadable: <message>`, `<message>` being the error message. That is not a finding: the exit code and every verdict stay as without the feature (UI-EST-34).

### UI-EST-34 — The similar-elements lines never change the verdict of the estimate
- **kind:** req
- **depends:** UI-EST-1, UI-EST-5, UI-EST-9, UI-EST-32, UI-EST-33, UI-EST-37, UI-EST-39

The similar-elements output (UI-EST-33, UI-EST-37) changes neither the exit code nor any other verdict or line of the estimate (UI-EST-1, UI-EST-5, UI-EST-9), with one exception: the `<level>` word of a `NEW` line and the `level` of a `new` entry come from the same draft spec (UI-EST-39). The similar-elements output is a hint for the reviewer of a design merge request, never a gate. A sample that cannot be read is skipped for the `role:` part of the feature set only, and the existing handling of a sample error stays as it is.

### UI-EST-39 — Each reused, extended and new entry carries a level, `base` or `block`, and the entries sort by level before ID
- **kind:** req
- **depends:** UI-EST-6, UI-EST-7, UI-EST-8, UI-EST-35, UI-EST-2, UI-EST-10, UI-EST-12, UI-ENT-3, UI-STP-2

The level of a `reused` or `extended` entry is the `level` of the passport of its palette element (UI-ENT-3, UI-STP-2), `base` or `block`. The level of a `new` entry is the `level` of its draft spec (UI-EST-35) when that is `base` or `block`, and `null` when the draft is missing or invalid or its `level` is another value; a new element is a palette element, so `screen` and `layout` are never its level.
The order of the levels is `base`, `block`, then `null`. Within a group the entries sort by that order, then by ID in byte order, in the text form (UI-EST-10) and in the JSON form (UI-EST-12). The level never changes which group an ID is in (UI-EST-6 to UI-EST-8).

### UI-EST-40 — The `screens` array lists each mockup HTML file with the IDs of the blocks it tags
- **kind:** req
- **depends:** UI-EST-3, UI-EST-4, UI-EST-10, UI-EST-11, UI-EST-39

A screen of the mockup is an HTML file read by UI-EST-3. The `screens` array has one entry for each of those files, `{"file", "blocks"}`, with `file` relative to the mockup folder with `/` separators and `blocks` the sorted, unique IDs of the tagged elements (UI-EST-4) in the file whose level is `block` (UI-EST-39). A file that tags no block has an empty `blocks`; an ID whose level is `base` or `null` is never listed.
The entries are sorted by `file` in byte order. In the text form each is one line `SCREEN <file>: <ID> <ID>`, or `SCREEN <file>: none` for an empty `blocks`, and the lines come last (UI-EST-10). The array is a report entry only: it changes no exit code and no verdict.
