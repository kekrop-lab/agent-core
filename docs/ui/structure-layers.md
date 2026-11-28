### UI-STL-1 — In an Angular project a base element lives in `src/ui/base/<group>/<name>/` and a block in `src/ui/blocks/<domain>/<name>/`
- **kind:** info
- **depends:** UI-STR-1, UI-STR-10, UI-ANG-7, UI-STR-8

The base elements lie under `src/ui/base/`, one group folder per control type, and the blocks that need nothing from a feature lie under `src/ui/blocks/`, one domain folder per domain (UI-STR-10).
The entity folder of each is `<name>/` in its group folder, and its `design/` subfolder lies in it (UI-STR-8).

### UI-STL-2 — In an Angular project a block that needs something from a feature lives in `src/features/<feature>/blocks/<name>/`, and `src/ui` imports nothing from `src/features` or `src/app`
- **kind:** info
- **depends:** UI-STL-1, UI-STR-4, UI-STR-7, UI-ANG-10

A block that needs something from a feature lives in `src/features/<feature>/blocks/<name>/`; every other block lives in `src/ui/blocks/<domain>/<name>/` (UI-STL-1). The core store is not a feature: a block bound to it may live in `src/ui/blocks/`.
The import rule is that code under `src/ui/` imports nothing from `src/features/` or `src/app/`, code under `src/ui/base/` imports no `core`, and code under `src/ui/blocks/` imports only the store signals and commands of `core` (UI-STR-7).

### UI-STL-3 — In an Angular project a screen lives in `src/features/<feature>/screens/<screen>/` and a layout in `src/app/layouts/<name>/`
- **kind:** info
- **depends:** UI-STR-5, UI-STR-6, UI-ANG-10, UI-STR-8, UI-STP-6

The entity folder of a screen is `<screen>/` under the `screens/` folder of its feature, and the entity folder of a layout is `<name>/` under `src/app/layouts/`. Each holds its `design/` subfolder (UI-STR-8).
A screen names its layout by the folder name `<name>` (UI-STP-6).

### UI-STL-4 — In a React Native project the paths mirror the Angular ones: `src/ui/base/<group>/<name>/`, `src/ui/blocks/<domain>/<name>/`, `src/features/<feature>/blocks/<name>/`, `src/features/<feature>/screens/<screen>/` and `src/app/layouts/<name>/`
- **kind:** info
- **depends:** UI-STL-1, UI-STL-2, UI-STL-3, UI-RN-1, UI-STR-8

The base element, the block that needs nothing from a feature, the block of a feature, the screen and the layout lie at the paths of the title, the rules of UI-STL-1 to UI-STL-3 holding with `src` of the React Native project, and each entity folder holds its `design/` subfolder (UI-STR-8).
Code under `src/ui/` imports nothing from `src/features/`.

### UI-STL-5 — In a web project the `design/` subfolder holds `<name>.css`, HTML samples and PNG baselines, and the source paths come from the framework layer
- **kind:** info
- **depends:** UI-STP-10, UI-STP-11, UI-WEB-1, UI-STL-1, UI-STL-3, UI-DSG-40

The platform layer `stack/ui-web` states what `design/` holds and who owns it, and no source path: where the entity folders lie is stated by the framework layer in use (for Angular, UI-STL-1 to UI-STL-3).
The stylesheet is `<name>.css` and a sample is `samples/<state>.html` (UI-STP-10, UI-STP-11). The Designer owns the `design/` subfolder; the Coder writes the code of the entity and nothing inside `design/`. A base stylesheet paints and a block stylesheet lays out (UI-DSG-40).

### UI-STL-6 — In a React Native project the `design/` subfolder holds `<name>.styles.ts`, `*.sample.tsx` samples and PNG baselines
- **kind:** info
- **depends:** UI-STP-10, UI-STP-11, UI-RN-1, UI-RN-4, UI-RN-16, UI-DSG-40

The stylesheet is `<name>.styles.ts`, plain style objects (UI-RN-4), and a sample is `samples/<state>.sample.tsx` (UI-RN-16). The Designer owns the `design/` subfolder; the Coder writes the code of the entity and nothing inside `design/`. A base stylesheet paints and a block stylesheet lays out (UI-DSG-40).
