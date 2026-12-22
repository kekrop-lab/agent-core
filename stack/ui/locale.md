# UI Layer — Locale Check

The contract of `.claude/stack/ui/tooling/ui-locale.cjs`, the mechanical half of translation quality for JSON locale files. It names no framework or UI platform, so a web layer and a native layer use it as it is. It judges no wording: whether a text is right, a key name follows the convention, a placeholder is kept or a plural set is complete stays with the role that owns the locale files. A mockup carries no keys and is outside the check.

<!-- id: config -->
## 1. Project config

`.claude/ui-locale.json`, every key optional; an absent file means all defaults. Paths are relative to the application root, with `/` separators.

| key | type | default | meaning |
|---|---|---|---|
| `localeDir` | string | `locales` | directory of the locale files |
| `sourceLocale` | string | `en` | the locale whose catalogue is the reference |
| `sources` | array of strings | `["src"]` | directories and files scanned for key usage; an entry that does not exist is empty |
| `usagePatterns` | array of strings | the two shapes below | regular expressions, each with exactly one capture group, the key |
| `dynamicPrefixes` | array of strings | `[]` | key prefixes whose keys count as used |
| `layout` | `file` or `namespaced` | `file` | one file per locale, or one directory per locale with namespace files |
| `defaultNamespace` | string without `:` | `translation` | the namespace of a key written without one (`namespaced` only) |

An unreadable file, an unknown key, a value of the wrong type or a pattern that is not a valid expression with one capture group exits 2 with a message naming the key.

<!-- id: files -->
## 2. Locale files and key usage

* `file` layout: `<localeDir>/<locale>.json`. `namespaced` layout: `<localeDir>/<locale>/<namespace>.json`, a key is `<namespace>:<path>`.
* A file is a JSON object of strings and nested objects; a key is the dot-joined path of a string. A top level that is not an object, a leaf that is not a string, a key reached twice (nested and flat), or a namespace name containing `:` is malformed.
* A key ending in `_zero`, `_one`, `_two`, `_few`, `_many` or `_other` is a plural form of the base key without that ending only when the same locale (and namespace) also has the base's `_other` key; the base and its forms are a plural group, compared as one unit, and a use of the base or of any form is a use of the group. Without `_other`, `step_one` and `step_two` are ordinary keys.
* Without `usagePatterns` a key is used where the source has `t("key")` / `t('key')` (also `$t(...)` and `x.t(...)`), or `"key" | translate`. The key must be a plain string literal; a key built at run time is not seen, so list its constant part in `dynamicPrefixes`.
* The scan reads `.ts`, `.tsx`, `.js`, `.jsx` and `.html` files that a `sources` entry names or a directory entry contains, skipping `node_modules` and directories starting with `.` below a directory entry, `*.spec.*`, `*.test.*` and the locale directory. A file reached twice is read once. A file entry inside a skipped directory is read, because the project named it; a file entry these rules exclude (another extension, `*.spec.*`, `*.test.*`, a file of the locale directory) exits 2 with a message naming it. In the `namespaced` layout a key with `:` names its namespace and one without is in `defaultNamespace`.

<!-- id: constant-keys -->
### Keys held in constants

A key written in a constant and passed on by name (`t(ERRORS.notFound)`) is no use for the default patterns, so it is reported `UNUSED`. Add a pattern built on the key prefixes of the project (here `errors.` and `status.`); `usagePatterns` replaces the defaults, so keep their four entries. List the constant part of a key built at run time (here `plan.`) in `dynamicPrefixes`.

```json
{
  "usagePatterns": [
    "(?<![\\w$])\\$?t\\(\\s*\"([^\"\\\\\\n]+)\"\\s*[,)]",
    "(?<![\\w$])\\$?t\\(\\s*'([^'\\\\\\n]+)'\\s*[,)]",
    "\"([^\"\\\\\\n]+)\"\\s*\\|\\s*translate\\b",
    "'([^'\\\\\\n]+)'\\s*\\|\\s*translate\\b",
    "[\"']((?:errors|status)\\.[\\w.-]+)[\"']"
  ],
  "dynamicPrefixes": ["plan."]
}
```

Every string literal with such a prefix now counts as a use, also in a constant nothing reads. Keep the prefixes narrow: a pattern that matches any string literal hides keys that really are unused.

<!-- id: findings -->
## 3. Findings

`node .claude/stack/ui/tooling/ui-locale.cjs [--root <dir>] check` prints every finding on its own line, sorted in byte order, and exits 1.

| line | when |
|---|---|
| `MISSING <key> <file>` | the code uses a key the source locale lacks (also a key naming a branch); `<file>` is the first user in byte order |
| `UNUSED <key>` | a unit (plural group base or other key) of the source locale that no code uses and no dynamic prefix covers |
| `DEAD-PREFIX <entry>: covers no key` | a `dynamicPrefixes` entry (as written in the config) that no key of any locale is equal to or below; it would silently exempt a future key from `UNUSED`. With an absent locale directory every entry is reported |
| `PARITY-MISSING <locale> <key>` / `PARITY-EXTRA <locale> <key>` | another locale lacks, or has beyond, a unit of the source locale; an empty string is a present key |
| `PARITY-MISSING-NAMESPACE <locale> <namespace>` / `PARITY-EXTRA-NAMESPACE ...` | `namespaced` layout: a namespace file present for one locale only; its keys are not reported again |
| `MALFORMED <file>: <reason>` | a locale file cannot be read; while any exists only these lines are printed (DEAD-PREFIX included) |

A clean tree prints `ui-locale: OK (<L> locales, <K> keys)` and exits 0; an absent locale directory with no key used and no `dynamicPrefixes` entry is `ui-locale: OK (0 locales, 0 keys)`. The CI job `ui-locale-check` (`.claude/stack/ui/ci/ui-locale.yml`) runs `check` on every pipeline and is blocking.

<!-- id: review-translation -->
## 4. Reviewing a translation merge request (Reviewer)

* The Translator hook does not judge a write made by a shell command, so the diff is the check: every path the merge request touches lies inside the Translator's allowed write set, that is a file under the locale directory (`localeDir` of `.claude/ui-locale.json`, default `locales`) or one of the glossary paths in `.claude/ui-translator.json`.
* A path outside that set is a finding, whatever it contains. A change to either config file is a finding too: the Translator does not write them.
* Then judge what the locale check leaves: wording, key names against the convention in the Translator's `project_patterns.md`, a duplicate in meaning, a placeholder dropped from a form or a locale, a plural form missing for the language.
