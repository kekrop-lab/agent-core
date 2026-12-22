### UI-RCT-1 — The `stack/react` layer holds what a React web frontend built with Vite and React Router adds to `stack/ui-web`
- **kind:** info
- **depends:** UI-WEB-1, UI-SCK-34, UI-RCT-20, UI-RCT-36, UI-RCT-40, UI-RCT-52, UI-RCT-60

It is the framework layer of a React web frontend whose application is built with Vite and routed with React Router. Next.js and other meta frameworks are out of scope, and the layer prescribes no state library and no data library.
The layer holds its composition adapter, the list of layout containers of its platform, the conventions and invariants of the code (UI-RCT-20), an ESLint boundaries config (UI-RCT-36), a structure checker (UI-RCT-40), its CI job (UI-RCT-52) and a Storybook main configuration template (UI-RCT-60). Everything web-specific stays in `stack/ui-web` and everything stack-neutral in `stack/ui`, both used as they are.

### UI-RCT-2 — The layer requires `stack/ui-web` and declares its composition adapter in its manifest
- **kind:** req
- **depends:** UI-RCT-1, UI-SCK-34, UI-WEB-2, VEN-LREQ-1, VEN-LREQ-3, VEN-LREQ-4, VEN-LREQ-6

`stack/react/layer.json` has the top-level key `requires` with the single entry `stack/ui-web` and the key `compositionAdapter` with the value `tooling/ui-react-composition.cjs`. It has no `roles` key: the layer ships no role.
Selecting `stack/react` therefore selects `stack/ui-web`, announced on one line, and `stack/ui` arrives through it (UI-WEB-2). A selection that keeps `stack/react` and drops `stack/ui-web` is refused.

### UI-RCT-3 — The layer has `index.md`, `README.md` and a topic file `screens.md` that lists the allowed containers
- **kind:** req
- **depends:** UI-RCT-1, UI-RCT-5, UI-RCT-11, UI-RCT-12, MAP-STK-1, VEN-SEAM-5, UI-SCK-37

`stack/react/screens.md` states under the anchor `#containers` which elements a screen and a layout may hold besides blocks (UI-RCT-11), and that the place of a screen in a layout is `Outlet` (UI-RCT-12). `stack/react/index.md` routes `coder` and `reviewer` to that section, each row with a non-empty `when`: writing or reviewing a screen or a layout.
`stack/react/README.md` gives the layer's selection, its scope (UI-RCT-1), that one project cannot select it together with `stack/ui-react-native`, since both claim `.tsx` (UI-SCK-37), and how a project on `stack/ui-web` alone adopts it (UI-RCT-5).

### UI-RCT-5 — A React project on `stack/ui-web` alone adopts the layer by selecting it, its entity folders, passports and `.claude/` config files unchanged
- **kind:** info
- **depends:** UI-RCT-2, UI-RCT-10, UI-RCT-14, UI-RCT-16, UI-RCT-52, UI-SCK-39, UI-ENT-2

Without a layer that supplies an adapter, `ui-structure.cjs check` refuses a project whose entities have code (UI-SCK-39). The project adds `stack/react` to its `--layers` selection and syncs; `stack/ui-web` and `stack/ui` stay selected. The entity folders are those of UI-ENT-2, unchanged.
The check then reads the `.tsx` and `.jsx` files, so it can report findings the project has not seen: an element of UI-RCT-14 in a screen or a layout, or an `Outlet` in a screen. Path aliases are read from `tsconfig.json` and its `extends` chain only (UI-RCT-16), so a project whose template, such as the Vite one, keeps them in a file under `references` states them in `tsconfig.json` too.
The job `react-structure` (UI-RCT-52) judges the source directory, so code that departs from the structure of the layer turns it red.
