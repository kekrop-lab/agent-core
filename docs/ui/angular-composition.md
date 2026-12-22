### UI-SCK-3 — The composition adapter of `stack/angular` reads the inline `template` and the `templateUrl` file of every component of the entity folder
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-35, UI-ANG-67

The adapter claims the extension `.ts` (UI-SCK-35). A component file is a `.ts` file in the entity folder outside `design/`, not a `*.spec.ts`, `*.stories.ts` or `*.d.ts`, that holds `@Component(` outside a comment. Its template is the string literal of `template` and the file named by the string literal of `templateUrl`, resolved from the component file; the templates of all the component files of the folder are read together.
An element is an opening or self-closing tag. Text, comments, interpolation, attribute values and the control flow `@if`, `@for`, `@switch`, `@defer` and `@let` are not elements.
A `template` or `templateUrl` that is not a string literal is `unreadable`, with the line of the property. A `templateUrl` whose file is absent from the tree is skipped, as in UI-ANG-67: the Angular build reports it.

### UI-SCK-4 — For `stack/angular` an element is a use when its tag is the `selector` of a component of another entity, a slot when it is `router-outlet`, a container or a foreign element otherwise
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-3, UI-SCK-40, UI-ANG-66

The selectors are collected from the component files of every entity folder (UI-SCK-3), so the walk is over entities and no folder name decides. Only a selector that is a single hyphenated element name counts and the tag is compared case-sensitively, as UI-ANG-66 says; a component with an attribute selector makes no tag a use.
A tag that equals such a selector is a use of the entity whose folder holds that component. A tag that is `router-outlet` is a slot. A tag of the containers of UI-SCK-40 (compared case-insensitively) is nothing. Every other tag is foreign: `p`, `button`, `svg`, and a component that no entity folder holds.
When two entities declare the same selector, the tag is a use of the one whose `path` is first in byte order. A tag that equals a selector of a component of the entity itself is foreign, not a use: an entity never uses itself.

### UI-SCK-40 — The containers of `stack/angular` are the tags of UI-ANG-61, and `router-outlet` is its slot, not a container
- **kind:** req
- **depends:** UI-SCK-4, UI-SCK-6, UI-ANG-61

The containers (UI-SCK-6) are the tags `div`, `section`, `main`, `nav`, `header`, `footer`, `aside`, `article`, `ul`, `ol`, `li`, `ng-container` and `ng-template`, the list of UI-ANG-61. `router-outlet` is not a container but the slot of UI-SCK-4.
