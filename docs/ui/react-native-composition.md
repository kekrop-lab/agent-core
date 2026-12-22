### UI-SCK-5 — The composition adapter of `stack/ui-react-native` reads the JSX of the `.tsx` and `.jsx` files of the entity folder and finds a use by the import of its name
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-18, UI-SCK-35, UI-SCK-36, UI-RN-61

The adapter claims the extensions `.tsx` and `.jsx` (UI-SCK-35). A file read is such a file in the entity folder outside `design/`, not a `*.test.*`, `*.spec.*` or `*.stories.*`; each is a component file. It is scanned for JSX elements with the shared scan (UI-SCK-36), and a file the scan cannot end is `unreadable`.
The name of an element is looked up in the imports of the file, and the import is resolved as UI-SCK-36 says. A name that resolves to a file in the folder of another entity is a use of it.
What an element that is not a use is, UI-SCK-18 states.

### UI-SCK-18 — For `stack/ui-react-native` a container of the platform and the fragment are nothing, and every other element that is not a use is foreign
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-5, UI-SCK-41, UI-RN-61

A name imported from `react-native` or `react-native-safe-area-context` that is a container of UI-SCK-41 (UI-RN-61), and the fragment, are nothing: neither a use nor foreign. A container name that is imported from another package is foreign.
Every other element is foreign: a member element such as `Animated.View`, a name that resolves to no entity (UI-SCK-5) and a primitive such as `Text`. There is no slot: the place of a screen in a layout is an expression, not an element, so the list `slots` of a composition record (UI-SCK-2) is empty.

### UI-SCK-41 — The containers of `stack/ui-react-native` are the six of UI-RN-57 and the fragment
- **kind:** req
- **depends:** UI-SCK-6, UI-RN-57

The containers (UI-SCK-6) are `View`, `ScrollView`, `SafeAreaView`, `KeyboardAvoidingView`, `FlatList` and `SectionList`, and the fragment (`<>`, `React.Fragment` or `Fragment` from `react`), the list of UI-RN-57.
