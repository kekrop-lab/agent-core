# Angular Layer — README (human-facing)

**Not auto-read.** This file is for the person deciding whether to vendor `stack/angular` into a consumer. A role reads `index.md` (the machine-facing routing table) and the file it points at.

## Who needs this layer

An Angular web frontend. This layer is the Angular part on top of `stack/ui-web` (the style layer, the design tokens, the lint, Storybook for the coder palette, the screenshot checks) and, through it, the stack-neutral `stack/ui`. It adds only what depends on Angular: where the palette, the units, the features and the routes live in `src/`, the backend map, the description every public component starts with, and the stack the frontend is built on.

* **Selecting it:** `--layers core,tooling,stack/angular`. It requires `stack/ui-web`, which bootstrap adds on its own and announces on one line; `stack/ui` arrives through `stack/ui-web`. A selection that keeps `stack/angular` and drops `stack/ui-web` is refused.
* **It ships no role and no CI job.** It is instruction text and one ESLint config; nothing in it is blocking by itself, and no job is added to the pipeline. The check is your own ESLint run.
* **The conventions are instructions, not checks.** Nothing verifies the folder layout; the Coder follows it and the Reviewer judges it on a diff that adds or moves files under `src/`.
* **Of the invariants the linter checks the import arrows, the entry of a feature, the wiring of adapters and the cycles.** The rest are review judgements: the Coder follows them and the Reviewer judges them.

## What selecting it does to your project

| what | where | owner |
|---|---|---|
| the conventions (`structure.md`), the invariants (`invariants.md`) and the ESLint config (`tooling/`), vendored | `.claude/stack/angular/` | agent-core (drift-guarded, never hand-edited) |
| the wiring of the config, with your own paths | your `eslint.config.*` | **you** |
| the layers it requires, vendored with it | `.claude/stack/ui-web/`, `.claude/stack/ui/` | agent-core |

## What is in `structure.md`

Nine conventions, each one section with its own anchor:

| anchor | what it fixes |
|---|---|
| `palette` | the palette lives only in `src/ui/<group>/<element>/` |
| `unit-folder` | a folder per component, directive and pipe, with its test beside it |
| `palette-size` | at most 5 files per palette folder |
| `feature` | a feature is `src/features/<feature>/{pages,components,routing}/` plus `index.ts`; it holds only the folders it needs |
| `no-shared-feature` | a grab-bag shared package is forbidden; a feature several features need is one named capability reached only through its `index.ts`; the rest goes to the palette, `core` or `src/testing/` |
| `routing` | where the application's routes and guards and a feature's own routes live |
| `backend-map` | the backend map: port method, HTTP method and path, the refusal codes it maps |
| `description` | the description every public component starts with |
| `stack` | signals, standalone components, OnPush, CDK primitives, Transloco, Vitest, Playwright, Storybook |

## What is in `invariants.md`

Ten invariants, each one section with its own anchor:

| anchor | what it fixes |
|---|---|
| `layers` | the four layers `core`, `ui`, `features`, `app`; imports only go down; palette groups import each other without cycles |
| `feature-entry` | features among themselves go only through `index.ts`, without cycles |
| `adapter-wiring` | only `app` wires adapters |
| `data-flow` | server state in `core` stores by entity id, signals to views, inputs down, outputs and commands up |
| `own-model` | backend DTOs live and are mapped only in `core/adapters/api` | <!-- check-references: allow -->
| `no-literal-text` | translation keys only; the error shown is chosen by a machine-readable code |
| `hide-not-deny` | data a user must not see is never sent to that user's client |
| `heavy-islands` | canvas, WebGL, voice: `core` code behind a thin Angular wrapper |
| `styles-and-behaviour` | styles are the Designer's, behaviour the Coder's; a feature component carries no styles |
| `linter` | the boundaries config the layer ships, and what it checks |

## Tool versions

One table, the only place a version is stated; the install command below repeats the first two, and a test keeps them equal. Each is exact, never a range or `latest`. The last two rows are test-only: the versions the fixture tests of this repository install to parse TypeScript. They are not part of the install command below; your own ESLint config brings its parser.

| tool | version |
|---|---|
| eslint | 10.14.0 |
| eslint-plugin-boundaries | 7.4.2 |
| typescript-eslint (test-only) | 8.72.1 |
| typescript (test-only) | 6.0.3 |

## The boundaries linter

`tooling/eslint.boundaries.mjs` is an ESLint flat config built on `eslint-plugin-boundaries`, and `tooling/angular-no-cycle.mjs` is the cycle rule it registers (the plugin has no cycle check). Both are vendored with the layer, so a change reaches you through the instructions sync and is never made by hand.

1. **Install:** `npm install --save-dev eslint@10.14.0 eslint-plugin-boundaries@7.4.2`.
2. **Wire it** in your ESLint config file, spreading the entries into your config and setting none of its rules to off. The options are the directories of the four layers relative to the repository root; each defaults to `src/<layer>`:

```js
import angularBoundaries from './.claude/stack/angular/tooling/eslint.boundaries.mjs';

export default [
  // ... your own entries, with your TypeScript parser for src/**/*.ts
  ...angularBoundaries({ core: 'src/core', ui: 'src/ui', features: 'src/features', app: 'src/app' }),
];
```

3. **Run ESLint from the repository root.** The plugin matches the layer directories against the working directory.

A palette group is a direct subfolder of `ui`, a feature a direct subfolder of `features`, and the adapters are `core/adapters`. The layer rules resolve imports as relative paths with TypeScript extensions; a project with path aliases sets its own `import/resolver` in an entry after these. The cycle rule resolves aliases itself, as the linkage of `stack/ui` does: it reads `baseUrl` and `paths` from `tsconfig.json` at the repository root (and its relative `extends` chain; without the file it maps no alias), and a package specifier no mapping resolves is no edge. It follows a cycle through the barrel `index.ts` that sits directly in `features` or `ui`, and a barrel in `features` is held to `feature-entry` like an application file. <!-- check-references: allow -->

Every message starts with `[angular-boundaries/<rule>]`:

| rule | reported when |
|---|---|
| `layer-direction` | `ui` imports `core`, `features` or `app`; `core` imports `ui`, `features` or `app`; `features` imports `app` |
| `core-no-angular` | a file of `core` imports `@angular/*` |
| `feature-entry` | a file imports a feature other than its own by anything but its `index.ts` |
| `adapter-wiring` | a file outside `app` and outside `core/adapters` imports from `core/adapters` | <!-- check-references: allow -->
| `feature-cycle` | features import each other in a cycle; the message lists the members in order |
| `palette-cycle` | palette groups import each other in a cycle; the message lists the members in order |
