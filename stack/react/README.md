# React Layer — README (human-facing)

**Not auto-read.** This file is for the person deciding whether to vendor `stack/react` into a consumer. A role reads `index.md` (the machine-facing routing table) and the file it points at.

## Who needs this layer

A React web frontend whose application is built with Vite and routed with React Router. This layer is the React part on top of `stack/ui-web` (the style layer, the design tokens, the lint, Storybook, the screenshot checks) and, through it, the stack-neutral `stack/ui`. It adds what only React needs: the composition adapter that reads the JSX of the entity folders, the list of layout containers of a screen and a layout (`screens.md#containers`), the conventions (`structure.md`) and invariants (`invariants.md`) of the code, an ESLint boundaries config, a structure checker and its CI job. Next.js and other meta frameworks are out of scope, and the layer prescribes no state library and no data library.

It ships no role and one CI job, `react-structure`.

## Selecting it

* `--layers core,tooling,stack/react`. It requires `stack/ui-web`, which bootstrap adds on its own and announces on one line; `stack/ui` arrives through `stack/ui-web`. A selection that keeps `stack/react` and drops `stack/ui-web` is refused.
* **Not together with `stack/ui-react-native`.** Both claim the `.tsx` files, so `ui-structure.cjs check` and `ui-board.cjs build` stop with a usage error that names both layers.
* **Application root.** `src/` and `design/` in this layer are read below the application root, which the key `appRoot` of `.claude/project-layout.json` sets: [Application sources in a subfolder](https://gitlab.com/kekrop-lab/agent-core/instructions/-/blob/master/README.md#application-sources-in-a-subfolder). <!-- check-references: allow -->
* **Not prescribed.** The layer prescribes no state library, no data library, no form library and no translation library.

## Supported versions

| package | majors |
|---|---|
| `storybook`, `@storybook/react-vite` | the major of the Storybook row of the version table of `stack/ui-web` |
| React (`react`, `react-dom`) | 18 and 19 |
| Vite | 6 and 8 |

A Storybook build of a project on the templates of this layer succeeded with React 18 and Vite 6 and with React 19 and Vite 8. The Storybook major is that of the Storybook row of the version table of `stack/ui-web` ([README](../ui-web/README.md), "Tool versions"), which states the version the shared jobs were tested with. All of these are your project's own dependencies, and the layer pins none of them:

```sh
npm install --save-dev storybook@^10 @storybook/react-vite@^10
```

## Steps for a new project

1. Select the layer: `--layers core,tooling,stack/react` on the first run of `bootstrap.sh`. A later sync passes no `--layers`: it keeps the selection, and the short list would be refused, because it drops the layers that were added on their own.
2. Do the setup steps of `stack/ui-web`: [its README](../ui-web/README.md), section "Using it". Steps 3 and 5 of it are completed below.
3. Lay the code out as `structure.md` says.
4. State your path aliases in `tsconfig.json` ([Path aliases](#path-aliases)).
5. Wire the ESLint config ([below](#the-eslint-boundaries-config)).
6. Install Storybook ([Supported versions](#supported-versions)) and copy the two templates:
   * `.claude/stack/react/templates/storybook-main.ts` to `.storybook/main.ts` of the application root;
   * `.claude/stack/ui-web/templates/storybook-preview.ts` to `.storybook/preview.ts` beside it. The layer ships no preview file of its own. List in it the token CSS and the global stylesheets that `src/main.tsx` imports, in the same order. It sets no theme attribute, and it adds no wrapper with `data-ds`: the component renders that element itself.

With a non-root `appRoot`, each import of `.claude/` in the copied preview takes one more `../` per folder level (`../../.claude/` for `app`). The same holds for every `./.claude/...` path that these steps and the linked steps write into a config file of the application: in `eslint.config.js`, and in the stylelint and Prettier configs, it is `../.claude/...` for `app`. Run the `npm install` commands in the application root.

The layer has no Storybook build script: the jobs run `npx storybook build -o storybook-static`, unless you set `UI_WEB_STORYBOOK_BUILD`.

## Steps for a project on `stack/ui-web` with no framework layer

This is how a project on `stack/ui-web` alone adopts the layer.

1. See what is red first ([below](#what-is-red-on-existing-code)).
2. Add `stack/react` to your `--layers` selection, the whole list with the layers you have, and sync.
3. State your path aliases in `tsconfig.json` ([Path aliases](#path-aliases)).
4. Wire the ESLint config ([below](#the-eslint-boundaries-config)).
5. Where the project has no Storybook main configuration for React with Vite, install Storybook ([Supported versions](#supported-versions): the majors and the command) and copy `.claude/stack/react/templates/storybook-main.ts` to `.storybook/main.ts` of the application root. Compare your preview with the template of `stack/ui-web`: it lists the token CSS and the global stylesheets of `src/main.tsx` in the same order, sets no theme attribute and adds no wrapper with `data-ds`.

Your entity folders, passports and `.claude/` config files stay as they are.

With a non-root `appRoot`, run the `npm install` commands in the application root and write every `./.claude/...` path of a config file of the application with one more `../` per folder level (`../.claude/...` for `app`, in `.storybook/` `../../.claude/...`).

## What is red on existing code

The blocking job `react-structure` judges the whole source directory against `structure.md` and `invariants.md`, so existing code that departs from them turns it red. Before you select the layer, see these findings with a clone of the instructions repository at the tag you are going to vendor. In your project's repository root:

```sh
node <clone>/stack/react/tooling/react-structure.mjs src
```

It installs nothing and writes nothing. The findings of `ui-structure.cjs check` on screens and layouts show only after the layer is selected: an element that is no container, slot or block, or an `Outlet` in a screen.

## Path aliases

Aliases are read from `paths` and `baseUrl` of the `tsconfig.json` of the application root and its `extends` chain only. An alias set only in the Vite configuration, or only in a file that `tsconfig.json` names under `references`, is not resolved, and a component imported through it is reported as foreign. A project made from the Vite template keeps its aliases in such a referenced file: state them in `tsconfig.json` too.

## What selecting it does to your project

| what | where | owner |
|---|---|---|
| the containers (`screens.md`) and the composition adapter that `stack/ui` reads the JSX with (`tooling/`, declared by `compositionAdapter` in `layer.json`), vendored | `.claude/stack/react/` | agent-core (drift-guarded, never hand-edited) |
| the conventions (`structure.md`), the invariants (`invariants.md`), the ESLint config and the structure checker (`tooling/`), vendored | `.claude/stack/react/` | agent-core |
| the wiring of the config, with your own paths | your `eslint.config.*` | **you** |
| the job `react-structure`, spliced into the managed block | your `.gitlab-ci.yml` | agent-core (the job); **you** (the optional `.react-structure-project` hook, for example another source directory) |
| its `localChecks` entry `react-structure` (`node .claude/stack/react/tooling/react-structure.mjs src`), which `.claude/tooling/layer-checks.sh` runs | `.claude/stack/react/layer.json` | agent-core (drift-guarded, never hand-edited) |
| the layers it requires, vendored with it | `.claude/stack/ui-web/`, `.claude/stack/ui/` | agent-core |

## The ESLint boundaries config

| package | version |
|---|---|
| eslint | 10.14.0 |
| eslint-plugin-boundaries | 7.4.2 |
| @eslint-community/eslint-plugin-eslint-comments | 4.8.1 |

The parser for TypeScript and JSX is your project's own.

```sh
npm install --save-dev eslint@10.14.0 eslint-plugin-boundaries@7.4.2 @eslint-community/eslint-plugin-eslint-comments@4.8.1
```

```js
// eslint.config.js
import reactBoundaries from './.claude/stack/react/tooling/eslint.boundaries.mjs';
export default [
  // ...your parser entry for .ts and .tsx
  ...reactBoundaries({ core: 'src/core', ui: 'src/ui', features: 'src/features', app: 'src/app' }),
];
```

With a non-root `appRoot` the config file lies in the application root and the import takes one more `../` per folder level (`../.claude/stack/react/tooling/eslint.boundaries.mjs` for `app`); install the packages in the application root, where the config finds them. Each directory is relative to the application root and defaults to `src/<layer>`; set none of its rules to off. The cycle rule reads `tsconfig.json` for path aliases; the layer rules resolve aliases only with an `import/resolver` of your own in a later entry.

## One project, two frameworks

A project with Angular and React code in one `src` is not supported: each structure checker judges everything under the directory it is given, so `angular-structure` and `react-structure` cannot both pass on it.
