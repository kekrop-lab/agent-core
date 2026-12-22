### UI-RCT-10 — The composition adapter of `stack/react` reads the JSX of the `.tsx` and `.jsx` files of the entity folder
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-32, UI-SCK-35, UI-SCK-36

The adapter claims the extensions `.tsx` and `.jsx` (UI-SCK-35). A file it reads is such a file in the entity folder outside `design/`, or below a `_support/` folder (UI-SCK-32), that is not a `*.test.*`, `*.spec.*` or `*.stories.*`; each is a component file.
It is scanned for JSX elements with the shared scan (UI-SCK-36), and imports are read and resolved by the shared readers. A file that cannot be read, or that the scan cannot end, is `unreadable`.

### UI-RCT-11 — The containers of `stack/react` are eleven layout HTML elements and the fragment
- **kind:** req
- **depends:** UI-RCT-10, UI-SCK-6

The containers (UI-SCK-6) are the elements `div`, `section`, `main`, `nav`, `header`, `footer`, `aside`, `article`, `ul`, `ol`, `li` and the fragment. A container is nothing: neither a use, a slot nor foreign. Tag names are compared case-sensitively.
The fragment is `<>`, or `Fragment` imported from `react`, under its own name or a renamed one, or `React.Fragment` where `React` is imported from `react` or not imported. A `Fragment` imported from another module, or not imported, and a `React.Fragment` whose `React` comes from another module are not the fragment.

### UI-RCT-12 — The slot of `stack/react` is `Outlet` imported from `react-router` or `react-router-dom`
- **kind:** req
- **depends:** UI-RCT-10, UI-SCK-2, UI-SCK-11

An element whose name is bound by an import of `Outlet` from `react-router` or `react-router-dom`, under its own name or a renamed one, is a slot (UI-SCK-2). In a screen it is therefore a finding (UI-SCK-11); in a layout it is the place of a screen.
An `Outlet` from any other module, or not imported, is no slot: it is judged as any other element. So are a member element of a namespace import, such as `<Router.Outlet />`, and an `Outlet` imported from a project file that re-exports the one of React Router.

### UI-RCT-13 — For `stack/react` an element whose imported name resolves to another entity is a use of it
- **kind:** req
- **depends:** UI-RCT-10, UI-SCK-36

A tag that begins with a lower-case letter or holds a hyphen is an HTML, SVG or custom element and is never looked up in the imports: `<button />` is the HTML button even where a `button` is imported.
Any other tag that is a plain name, not a member or a namespaced one, is looked up in the imports of the file, and the import is resolved as UI-SCK-36 says. A name that resolves to a file in the folder of another entity is a use of it.

### UI-RCT-14 — For `stack/react` every element that is no container, slot or use is foreign
- **kind:** req
- **depends:** UI-RCT-11, UI-RCT-12, UI-RCT-13, UI-SCK-2

Foreign (UI-SCK-2) are every other HTML element, such as `button`, `input`, `span` and `p`; an SVG element; a custom element; a member or namespaced element, such as a context `Provider`; a component that resolves to no entity, from a library (such as `Link` of React Router or `Suspense` of React), from a helper file or declared in the file itself; and a component of the entity itself, since an entity never uses itself.

### UI-RCT-15 — The adapter of `stack/react` gives equal results with the application in the repository root and in `appRoot`
- **kind:** req
- **depends:** UI-RCT-10, UI-RCT-13, UI-ROOT-4, UI-ROOT-19

The adapter takes every file and resolves every import from the application root, so a React project laid out with `appRoot` and the same project in the repository root give equal findings and composition records (UI-ROOT-19).

### UI-RCT-16 — What the adapter of `stack/react` does not read
- **kind:** info
- **depends:** UI-RCT-10, UI-RCT-12, UI-SCK-36

The adapter reads JSX elements. It does not read the route configuration, a `createElement` call, a `.ts` file, or an element that only an expression yields, such as the result of `useOutlet()`: a layout that places its screen that way has no slot in its record.
A path alias is resolved from `paths` and `baseUrl` of the `tsconfig.json` of the application root and its `extends` chain. An alias set only in the Vite configuration, or only in a file that `tsconfig.json` names under `references`, is not resolved, so a component imported through it is foreign.
