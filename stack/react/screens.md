# React — what a screen and a layout may hold

The React part of `stack/ui` `screens.md`: the elements its structure check (`ui-structure.cjs`) accepts in the JSX of a screen or a layout.

<!-- id: containers -->
## Containers and the place of a screen

Besides blocks, a screen and a layout may hold only these layout containers:

* the HTML elements `div`, `section`, `main`, `nav`, `header`, `footer`, `aside`, `article`, `ul`, `ol` and `li`;
* the fragment: `<>`, `Fragment` imported from `react` (under its own name or a renamed one) or `React.Fragment`.

The place of a screen in a layout is `Outlet` imported from `react-router` or `react-router-dom`, under its own name or a renamed one. A screen holds no `Outlet`.

Every other element is a finding: any other HTML element (`button`, `input`, `span`, `p` among them), an SVG or custom element, a member or namespaced element (a context `Provider`), a component of a library (`Link`, `Suspense`), of a helper file or of the file itself, and a component of the entity itself. Move such markup into a block.

Not read: `createElement`, a `.ts` file, the route configuration, and an element that only an expression yields, such as the result of `useOutlet()`, so a layout that places its screen that way has no place for one.
