# UI Layer — Palette Format and Linkage Check

The contract of the shared `stack/ui` layer: the format of a palette element spec and the check that keeps components in step with it. It holds nothing that depends on a UI platform; a platform layer on top of it names the kind of file behind a style pointer.

<!-- id: ownership -->
## 1. Who owns what

* The Designer owns the element specs and the style files they point at. The Coder owns component behaviour.
* A spec never describes component logic. A component writes no styles of its own: it uses the Designer's.
* A component names the element version it implements. The linkage check (`.claude/stack/ui/tooling/ui-linkage.cjs`) fails when a declared version is not the element's current one.

<!-- id: project-config -->
## 2. Project config

`.claude/ui-linkage.json`, every key optional; an absent file means all defaults.

| key | type | default | meaning |
|---|---|---|---|
| `palette` | string | `design/palette` | directory of the element specs |
| `components` | array of strings | `["src"]` | directories scanned for component sources |
| `requireAllImplemented` | boolean | `false` | report an element no component declares |
| `tsconfig` | string | `tsconfig.json` | TypeScript config read for import aliases (`baseUrl`, `paths`, relative `extends`); the default may be absent, a set path must exist |
| `screenStyles` | string | `design/style/screens` | directory of the screen stylesheets, one per screen: layout properties and token values only, owned by the Designer (`design.md#mockup`) |

Paths are repo-root-relative with `/` separators and stay inside the repository. An unreadable file, an unknown key or a value of the wrong type makes the script exit 2 with a message naming the key. A `tsconfig` that is set but missing, or any tsconfig file that is read and cannot be parsed (comments and trailing commas are allowed), exits 2 naming the file.

<!-- id: element-spec -->
## 3. Element spec

One file `<palette>/<ID>.json` per element; the base name equals the spec's `id`. JSON, no comments. The format names no framework, style language or file kind.

```json
{
  "id": "DS-FIELD-TEXT",
  "version": 3,
  "sizes": ["compact", "regular"],
  "variants": ["outlined", "filled"],
  "states": [
    { "name": "default", "sample": "design/samples/field-text-default.html" },
    { "name": "error", "sample": "design/samples/field-text-error.html" }
  ],
  "events": [
    { "name": "change", "meaning": "the user changed the text", "payload": "value" }
  ],
  "textSlots": [
    { "name": "label", "purpose": "the visible caption of the field" }
  ],
  "styles": ["design/styles/field-text.css"]
}
```

* `id`: `DS-` plus uppercase segments, matching `DS-[A-Z0-9]+(-[A-Z0-9]+)*`. Never renamed, never reused for another element: a renamed element is a new element and the old ID is removed.
* `version`: an integer of 1 or more, written without a fraction or exponent. Increase it whenever a change obliges implementing components to change: a size, variant, state, event or text slot added, removed or changed in meaning. A purely visual change to the styles leaves it as is.
* `sizes`, `variants`: arrays of unique lowercase names matching `[a-z0-9]+(-[a-z0-9]+)*`; empty for an element with a single look.
* `states`: a non-empty array of `{name, sample}`; `name` as above and unique; `sample` is a pointer to a sample showing the element in exactly that state. With `extends` the own array may be empty, because the resolved states must be non-empty.
* `events`: an array of `{name, meaning, payload}`; `name` as above and unique; `meaning` a non-empty sentence about what the user did or intends; `payload` optional, the value handed to the listener. Name an event by meaning, never by a platform event.
* `textSlots`: an array of `{name, purpose}`; `name` as above and unique; `purpose` a non-empty sentence. Text reaches the element only through its slots; a spec holds no literal user-facing string and no translation key.
* `styles`: a non-empty array of pointers to the files that carry the element's styles.
* A pointer is a repo-root-relative path with `/` separators that stays inside the repository and names an existing file.
* `extends` (optional): a string `DS-<BASE>@<version>`, one base element and the base version the element was written against, spelled as a plain integer (the spelling rule of a declaration, section 4). Any other spelling is a MALFORMED spec.
* The other eight keys are required. Any key outside these nine is ignored by the check, so another reader of the palette can add one.

<!-- id: extends -->
### Inheritance

An element with `extends` takes the contract of its base, then adds its own entries; the base may itself extend another, to any depth. There is no syntax to remove an inherited entry.

* `sizes`, `variants`: the union of the inherited and the own names, inherited first.
* `states`, `events`, `textSlots`: matched by `name`. An own entry with the name of an inherited one replaces it in place; new ones follow the inherited ones.
* `styles`: the base's resolved styles first, then the own ones (cascade order), a repeated pointer dropped.
* The linkage map, the affected-components selection and the estimate read this resolved contract. The state enumeration of the accessibility and screenshot checks covers every resolved state and takes a sample only from the element's own `states`; a base's sample is never used in its place, so an inherited state the element does not redefine is reported by the screenshot check as `MISSING-SAMPLE <ID> <state>`.

<!-- id: declaration -->
## 4. Declaring an implemented element

A component declares the element version it implements with the text `implements DS-<NAME>@<version>` in a comment line (first non-blank characters `//`, `/*` or `*`):

```ts
// implements DS-FIELD-TEXT@3
```

* The same text works in a TypeScript/Angular file and in a React Native file. The class keyword `implements` in code never matches, because a line outside a comment is not read.
* One file may carry several declarations, one per line; each is judged on its own.
* The version is the text after `@` up to the next whitespace, without trailing sentence or comment punctuation (`.` `,` `;` `:` `)` `]` `}` `>` quotes and `*/`), compared as written. Any spelling other than a plain integer (`@3.1`, `@03`, `@3x`, `@3.x`, `@3_`) is never read as a shorter number: it is a STALE finding, or an UNKNOWN one when the element does not exist. A plain integer is ordered against the element's version: an older one is a DEBT line, a newer one a NEWER finding.
* A comment that reads like a declaration but is not one (a space before `@`, a lowercase ID, no version) is a NEAR-MISS finding that fails the check; it never makes its file a component, and `map` ignores it.
* A component is a `.ts`, `.tsx`, `.js` or `.jsx` file with at least one declaration under a `components` directory. `node_modules` and files named `*.spec.*`, `*.test.*` or `*.stories.*` are skipped. A component is identified by its repo-root-relative path.

<!-- id: check -->
## 5. The check

`node .claude/stack/ui/tooling/ui-linkage.cjs [--root <dir>] check`. Every finding is printed on its own line, sorted in byte order; the check never stops at the first.

| line | when |
|---|---|
| `DEBT <component>: <ID>@<declared> declared, current version is <current>` | the declared version is a plain integer below the element's version; not a failure, on every branch |
| `NEWER <component>: <ID>@<declared> declared, current version is <current>` | the declared version is a plain integer above the element's version |
| `STALE <component>: <ID>@<declared> declared, current version is <current>` | the declared version is not a plain integer (`3.1`, `03`), so it cannot be ordered against the element's version |
| `UNKNOWN <component>: <ID>@<declared> names no palette element` | the palette has no such element |
| `DEBT <spec path>: <ID> extends <BASE>@<pinned>, current version is <current>` | the pinned base version is a plain integer below the base's version; not a failure |
| `NEWER <spec path>: <ID> extends <BASE>@<pinned>, current version is <current>` | the pinned base version is above the base's version |
| `UNKNOWN-BASE <spec path>: <ID> extends <BASE>@<pinned>, which names no usable palette element` | the base is no palette element, or its spec is malformed |
| `CYCLE <ID> -> <ID> -> ... -> <ID>: extends forms a cycle` | the chain of `extends` reaches an element again; printed once per cycle, starting at its smallest ID |
| `UNIMPLEMENTED <ID>: no component declares it` | only with `requireAllImplemented`; no component declares the element at any version |
| `MALFORMED <path>: <reason>` | a `*.json` in the palette directory is not valid JSON, breaks this format or points at a missing file |
| `NEAR-MISS <path>:<line>: <text>` | a comment line has `implements` (any letter case) followed by a `ds-` operand but no valid declaration, e.g. `implements DS-A @3`, `implements ds-a@3`, `implements DS-A` |

* A declaration naming a malformed element gets no STALE or UNKNOWN line; the MALFORMED line is its only report.
* A tree with no finding prints `ui-linkage: OK (<E> elements, <C> components)` as its last line and exits 0; DEBT lines, if any, come first, sorted with the rest. Any finding means exit 1 and no OK line. An absent palette directory is an empty palette.
* Exit codes: 0 success (DEBT lines do not count as findings); 1 findings; 2 usage error (unknown command or option, bad config).
* The CI job `ui-linkage-check` (`.claude/stack/ui/ci/ui-linkage.yml`) runs `check` on every pipeline and is blocking.

<!-- id: map -->
## 6. The linkage map

`node .claude/stack/ui/tooling/ui-linkage.cjs [--root <dir>] map` prints one JSON document to standard output: 2-space indent, object keys and every array sorted in byte order, one trailing newline, so equal trees give identical bytes.

```json
{
  "components": {
    "src/form/login.component.ts": {
      "composes": ["src/field/field-text.component.ts"],
      "implements": { "DS-FORM": 1 }
    },
    "src/field/field-text.component.ts": { "composes": [], "implements": { "DS-FIELD-TEXT": 3 } }
  },
  "elements": {
    "DS-FIELD-TEXT": {
      "components": ["src/field/field-text.component.ts"],
      "styles": ["design/styles/field-text.css"],
      "version": 3
    },
    "DS-FORM": {
      "components": ["src/form/login.component.ts"],
      "styles": ["design/styles/form.css"],
      "version": 1
    }
  },
  "version": 1
}
```

* `elements`: one entry per palette element, keyed by its ID; `components` lists every component declaring it at any version, `styles` is its resolved style pointers.
* An entry also carries `extends` (the base ID or `null`), `derived` (the IDs extending it directly, sorted) and the resolved `states`, `events` and `textSlots`. The resolved `states`, `events`, `textSlots` and `styles` keep the order of resolution; every other array is sorted.
* `components`: one entry per component, keyed by its path; `implements` lists every declared element, an unknown one included, with the declared version.
* `composes` lists the components that the declaring file reaches by imports in `import ... from`, `export ... from`, `import "<specifier>"` (side effect), `require()` or a dynamic `import()`, type-only imports included. A relative specifier is resolved as written, then with each of `.ts`, `.tsx`, `.js`, `.jsx` appended, then as a directory `index` with each; a `.js`, `.jsx`, `.mjs` or `.cjs` spelling whose literal path is no file also tries the same stem with `.ts`, then `.tsx`, first. Any other specifier is resolved through the tsconfig `baseUrl` and `paths` (one `*` at most; an exact key before any pattern, else the longest matching prefix; targets in the order written; when no key matches or its targets all fail, `baseUrl` is tried next; a backslash in `baseUrl`, a target or an `extends` value is read as `/`; the nearest `extends` that sets a key wins and `paths` is replaced whole). **A package specifier that no tsconfig mapping resolves (a package name, a workspace package, an undeclared alias) is never followed**: a component reached only that way is not in `composes`, so a project that composes components through such specifiers must select with `--full`. A resolved file that declares an element is listed and the walk stops there; a resolved file without a declaration (a barrel, wrapper or helper, also a scan-skipped one or one outside the component directories) is followed through its own imports; cycles end the walk and a file reaching itself is ignored. Import-like text inside a comment counts too, so an extra edge only widens the set. When a file declares the same element more than once, `implements` keeps the first declaration in file order.
* The consumer of the map computes the transitive closure over the `composes` edges.
* `map` judges nothing: stale, older, newer and unknown declarations do not change its exit code. A malformed spec makes it print the MALFORMED lines, no JSON, and exit 1.

<!-- id: reuse -->
## 7. Reuse before adding

* **Designer.** Before adding an element to the palette, name the closest existing elements and say why a new variant, size or state of one of them, or an element extending one of them (`extends`, section 3), does not fit. The `SIMILAR` lines of `ui-estimate.cjs` are the starting list, not the whole search. Record the reason in the merge request description or in the spec of the new element.
* **Coder.** Before adding a component for a palette element, check whether an existing component does the job: a variant of it, or a component that extends it. A component of a derived element may inherit the component of its base element, for example `FieldNumber extends InputBase<number>`. When a new component is added instead, say in the merge request description why no existing one fits.
* **Shared styling.** What is common to the whole application goes in the design tokens and the global base stylesheets (`stack/ui-web/style.md#ownership`). What several elements share is a base element that the others extend, so they inherit its styles; a rule copied into the stylesheets of several elements is not the way.
