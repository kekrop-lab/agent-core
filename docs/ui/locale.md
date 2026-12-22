### UI-LOC-1 — `ui-locale.cjs` checks the key catalogue of JSON locale files against the code that uses the keys
- **kind:** req
- **depends:** UI-LAY-3

The layer ships `.claude/stack/ui/tooling/ui-locale.cjs`, a Node-core-only script like `ui-linkage.cjs`, with one command `check` and the option `--root <dir>` (default: the current directory). It reads only the working tree.
It names no framework, UI platform or file kind beyond JSON locale files, so the web and the native platform layers use it as it is and ship no locale check of their own.

### UI-LOC-2 — The config is `.claude/ui-locale.json` with optional keys, five of them here
- **kind:** req
- **depends:** UI-LOC-1, UI-LOC-4, UI-LOC-14

`localeDir` is the directory of the locale files (default `locales`); `sourceLocale` is the locale whose catalogue is the reference (default `en`); `sources` is an array of directories and files scanned for key usage (default `["src"]`); `usagePatterns` is an array of regular expression strings, each with exactly one capture group that captures the key (default: UI-LOC-4); `dynamicPrefixes` is an array of key prefixes whose keys count as used (default `[]`).
Paths are repo-root-relative with `/` separators. An absent file means all defaults. An unreadable file, an unknown key, a value of the wrong type, or a pattern that is not a valid expression with one capture group is a usage error: exit 2 with one message naming the key. The two layout keys are in UI-LOC-14.

### UI-LOC-3 — In the `file` layout a locale is one JSON file named after it, and a key is the dot-joined path of its string leaf
- **kind:** req
- **depends:** UI-LOC-2, UI-LOC-14, UI-LOC-15

In the `file` layout (the default, UI-LOC-14) each locale is exactly one file `<localeDir>/<locale>.json`; the locale is the base name without `.json`, and a directory in `localeDir` is ignored. The file is a JSON object whose values are strings or nested objects; a key is the names along the path to a string, joined with `.`.
A file that is not valid JSON, whose top level is not an object, that has a leaf which is not a string (a number, array, boolean or null), or that reaches one key twice (nested `a: {b}` and flat `"a.b"`) is malformed. The same rules for the content of a file hold in the `namespaced` layout (UI-LOC-15).

### UI-LOC-4 — The default usage patterns find a string literal passed to `t` or piped into `translate`
- **kind:** req
- **depends:** UI-LOC-2

Without `usagePatterns` a key is used where the source has a call `t("key")` or `t('key')` (also `$t(...)`, or `t` as the last name of a member call such as `i18n.t(...)`), or `"key" | translate` or `'key' | translate`. The key must be a plain string literal.
A key built at run time (concatenation, a template with a substitution, a variable) is not seen; the project lists the constant part of such keys in `dynamicPrefixes` (UI-LOC-2).

### UI-LOC-5 — Key usage is read from the code files that `sources` names or contains
- **kind:** req
- **depends:** UI-LOC-2, UI-LOC-3

The scan reads each `sources` entry that is a file, and every file under each entry that is a directory, with the extension `.ts`, `.tsx`, `.js`, `.jsx` or `.html`; it skips `node_modules` and directories whose name starts with `.` below a directory entry, files named `*.spec.*` or `*.test.*`, and the files of `localeDir`. A file reached twice (named, and inside a named directory) is read once. Every match of every usage pattern is one use of its captured key.
A `sources` entry that is a file these rules exclude is a usage error (UI-LOC-2): exit 2 with one message naming the entry. An absent entry is empty. The scan never evaluates code and reads no other file kind.

### UI-LOC-6 — A key used in the code and absent from the source locale is reported as MISSING
- **kind:** req
- **depends:** UI-LOC-3, UI-LOC-5, UI-LOC-8, UI-LOC-11, UI-LOC-15

The catalogue of reference is that of `sourceLocale` (its file, or its namespace files, UI-LOC-15); an absent locale is an empty catalogue. A used key that is not a key of it, directly, or as the base or a form of a plural group (UI-LOC-8), is reported as `MISSING <key> <file>`, where `<file>` is the first file in byte order that uses it. A key is reported once.
A used key that names a branch of the catalogue (an object, not a string) is missing as well.

### UI-LOC-7 — A key of the source locale that no code uses is reported as UNUSED
- **kind:** req
- **depends:** UI-LOC-2, UI-LOC-5, UI-LOC-8, UI-LOC-9, UI-LOC-16

Each plural group (UI-LOC-8), by its base key, and each other key of the source locale that is not used, and not equal to or below a `dynamicPrefixes` entry (a key is below a prefix when it starts with it), is reported as `UNUSED <key>`. Used means that some match of UI-LOC-5 captured the key itself (in the `namespaced` layout, as resolved by UI-LOC-16); for a group, the base or any of its forms.
The finding is about the reference catalogue only; keys of other locales are judged by parity (UI-LOC-9).

### UI-LOC-18 — A `dynamicPrefixes` entry that covers no key of any locale is reported as DEAD-PREFIX
- **kind:** req
- **depends:** UI-LOC-2, UI-LOC-3, UI-LOC-7, UI-LOC-10, UI-LOC-15, UI-LOC-16

Each `dynamicPrefixes` entry (UI-LOC-2) that no key of any locale catalogue is equal to or below, by the prefix rule of UI-LOC-7, is reported as `DEAD-PREFIX <entry>: covers no key`, one line per entry. In the `namespaced` layout the entry is read as in UI-LOC-16 and compared with the `<namespace>:<path>` keys of UI-LOC-15; `<entry>` prints as written in the config.
With no catalogue at all (an absent `localeDir`) no key is covered, so every `dynamicPrefixes` entry is reported as DEAD-PREFIX.
The finding fails the check like UNUSED, and it is silenced like every other verdict while a locale file is malformed (UI-LOC-10). Such an entry would silently exempt any future key under it from UNUSED.

### UI-LOC-8 — Plural forms are folded into one base key only when the base has an `_other` form in the same locale
- **kind:** req
- **depends:** UI-LOC-3

A key whose last segment ends in `_zero`, `_one`, `_two`, `_few`, `_many` or `_other` is a plural form of the base key made by dropping that ending only when the same locale (and, in the namespaced layout, the same namespace) also has the key of that base ending in `_other`, because i18next requires `_other` in every plural set. The base and its forms are a plural group.
Without `_other` the key is an ordinary key: `step_one` and `step_two` with no `step_other` are two keys, each used, missing and compared on its own. The use of a plural group's base, or of any of its forms, is the use of the whole group.
So a language with two plural forms and one with four can both be complete. Whether a locale has every form its language needs is not checked.

### UI-LOC-9 — Every other locale is compared with the source locale by plural group or key
- **kind:** req
- **depends:** UI-LOC-3, UI-LOC-8, UI-LOC-15, UI-LOC-17

The unit of comparison is the base key of a plural group (UI-LOC-8) and the full key of any other key. For each locale in `localeDir` other than the source locale, a unit of the source locale that it lacks is reported as `PARITY-MISSING <locale> <key>`, and a unit of the locale that the source locale lacks as `PARITY-EXTRA <locale> <key>`. A key of the `namespaced` layout carries its namespace (UI-LOC-15), so parity is per namespace; a missing namespace file is UI-LOC-17.
So with `s.step_one` and `s.step_two` in the source locale, a locale with only `s.step_one` lacks `s.step_two`; and a locale that carries the forms of a base but no `_other` has ordinary keys there and is reported against the group. The forms inside a group are not compared.
An empty string is a present key, and the check never compares the text of a value.

### UI-LOC-10 — A malformed locale file is reported as MALFORMED and silences every other verdict
- **kind:** req
- **depends:** UI-LOC-3

A malformed file (UI-LOC-3) is reported as `MALFORMED <file>: <reason>`, with the path relative to `--root`. While any file is malformed, `check` prints only the MALFORMED lines, because a catalogue that cannot be read gives no trustworthy missing, unused or dead-prefix verdict.

### UI-LOC-11 — Findings are printed one per line in a fixed order, and a clean tree prints one OK line
- **kind:** req
- **depends:** UI-LOC-2, UI-LOC-6, UI-LOC-7, UI-LOC-9, UI-LOC-10, UI-LOC-18

`check` prints every finding, sorted by line text in byte order, and exits 1; usage errors exit 2 (UI-LOC-2) and success exits 0. With no finding it prints exactly `ui-locale: OK (<L> locales, <K> keys)`, where L is the number of locales (locale files, or locale directories in the `namespaced` layout) and K the number of units of comparison of the source locale (UI-LOC-9).
An absent `localeDir` with no key used in the code and an empty or absent `dynamicPrefixes` is `ui-locale: OK (0 locales, 0 keys)`; with a non-empty `dynamicPrefixes` each entry is a DEAD-PREFIX finding (UI-LOC-18).

### UI-LOC-12 — The shipped CI job `ui-locale-check` runs `check` on every pipeline but the on-demand one
- **kind:** req
- **depends:** UI-LAY-3, UI-LNK-15, UI-LOC-11, UI-WEB-142

`.claude/stack/ui/ci/ui-locale.yml` defines the job `ui-locale-check` in the `verify` stage, running `node .claude/stack/ui/tooling/ui-locale.cjs check`. It is blocking and has the same `rules:` as the linkage job (UI-LNK-15), the exclusion rule of UI-WEB-142 and nothing else, and needs nothing but Node.
A consumer without locale files and without key usage passes it unchanged.

### UI-LOC-13 — The check is the mechanical half of translation quality and judges no wording
- **kind:** info
- **depends:** UI-LOC-1

Missing and unused keys and locale parity are the only things the check decides. Whether a text is right, a key name follows the convention, two keys duplicate each other in meaning, a placeholder is kept or a plural form is complete stays with the role that owns the locale files.
A mockup carries no keys, so it is outside the check.

### UI-LOC-14 — The config key `layout` chooses between a file per locale and a directory per locale with namespace files
- **kind:** req
- **depends:** UI-LOC-2, UI-LOC-3, UI-LOC-15, UI-LOC-16

`layout` is `file` (default: `<localeDir>/<locale>.json`, UI-LOC-3) or `namespaced` (`<localeDir>/<locale>/<namespace>.json`, UI-LOC-15). `defaultNamespace` is a non-empty string without `:` (default `translation`) and is read only in the `namespaced` layout (UI-LOC-16).
Any other `layout` value, or a `defaultNamespace` of the wrong type or shape, is a usage error: exit 2 with one message naming the key. The layouts exist so that a platform whose i18n library keeps namespace files (i18next) uses the check without moving its files.

### UI-LOC-15 — In the `namespaced` layout a locale is a directory of namespace files, and a key is `<namespace>:<path>`
- **kind:** req
- **depends:** UI-LOC-3, UI-LOC-8, UI-LOC-14

Each locale is a directory `<localeDir>/<locale>/` and each file `<namespace>.json` in it is one namespace; a file directly in `localeDir`, a nested directory, and a file that is not `.json` are ignored. The content of a namespace file follows UI-LOC-3, and a key is the namespace, a `:`, and the dot-joined path of the string.
A namespace name containing `:` makes its file malformed. Plural folding (UI-LOC-8) acts on the path after the `:`, so `common:items_one` and `common:items_other` are forms of the base key `common:items`.

### UI-LOC-16 — In the `namespaced` layout a key in the code names its namespace before a `:`, and a key without one is in the default namespace
- **kind:** req
- **depends:** UI-LOC-4, UI-LOC-5, UI-LOC-14, UI-LOC-15, UI-LOC-6, UI-LOC-7

A captured key (UI-LOC-5) that contains `:` is split at its first `:` into namespace and path; one without `:` is read as `<defaultNamespace>:<key>`. The result is the key judged by the MISSING and UNUSED findings (UI-LOC-6, UI-LOC-7), so both work per namespace.
A `dynamicPrefixes` entry is read the same way. A namespace passed to the library by another means (an option, a hook argument) is not seen, like any key built at run time (UI-LOC-4).

### UI-LOC-17 — A namespace file present for one locale and absent for another is a parity finding
- **kind:** req
- **depends:** UI-LOC-9, UI-LOC-15

For each locale other than the source locale, a namespace the source locale has and the locale lacks is reported as `PARITY-MISSING-NAMESPACE <locale> <namespace>`, and a namespace the locale has and the source locale lacks as `PARITY-EXTRA-NAMESPACE <locale> <namespace>`.
The keys of such a namespace are not reported again as `PARITY-MISSING` or `PARITY-EXTRA` for that locale; for the namespaces both have, parity is by unit of comparison as in UI-LOC-9.

