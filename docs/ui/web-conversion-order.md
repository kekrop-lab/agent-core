### UI-WEB-479 — In the comparison of `convert` two start tags are equal when they have the same tag name, the same set of attributes and the same closing, whatever the order of the attributes
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-216, UI-WEB-230, UI-WEB-480

In the comparison of UI-WEB-194 two start tags are equal when they have the same tag name, the same set of attributes and the same closing `>` or `/>`, whatever the order of the attributes. An attribute is the same in both when its name, letter case included, and its value are the same as written (UI-WEB-216). The order of the attributes carries no meaning: a copy and an expansion that hold the same attributes in another order are equal, and no finding names the order.
The rule holds at every start tag of a copy, the root and every element inside it, the roots of the copies nested in it included, and for a copy of one state as well as for a copy of a set of several states (UI-WEB-230). A start tag that repeats an attribute name is the case of UI-WEB-480.

### UI-WEB-480 — A start tag that repeats an attribute name is compared as written, the order of its attributes included
- **kind:** req
- **depends:** UI-WEB-216, UI-WEB-479

When the start tag of the copy or the start tag of the expansion holds one attribute name more than once, letter case included, the two tags are equal only when they hold the same attributes in the same order, with the same names and values as written; UI-WEB-479 does not apply to that tag. The other start tags of the same copy are compared as UI-WEB-479 says.

### UI-WEB-481 — A copy that equals its expansion only up to the order of attributes is converted, and each start tag whose order differs is written with its attributes in the order the expansion writes them
- **kind:** req
- **depends:** UI-WEB-178, UI-WEB-194, UI-WEB-203, UI-WEB-204, UI-WEB-230, UI-WEB-252, UI-WEB-257, UI-WEB-465, UI-WEB-479, UI-WEB-482, UI-WEB-484

A copy that matches a state or a set of states (UI-WEB-194, UI-WEB-230) up to the order of the attributes of some start tags is converted as UI-WEB-204 says. `convert` rewrites each start tag whose order differs, the root and every inner element, so that its attributes stand in the order that the expansion writes them (UI-WEB-178, UI-WEB-252, UI-WEB-257, UI-WEB-465). Each attribute of the copy is written from the start of its name to the end of its value as the copy has it, the value byte for byte and never decoded. The whitespace of the tag is kept as UI-WEB-484 says.
The rewrite is the second write of `convert` that is no mark, beside the root `class` value of UI-WEB-203 (UI-WEB-482).

### UI-WEB-484 — In a start tag that `convert` reorders the whitespace keeps its places, and a start tag already in the order of the expansion keeps every byte
- **kind:** req
- **depends:** UI-WEB-204, UI-WEB-216, UI-WEB-481

In the start tag that UI-WEB-481 rewrites, the whitespace of UI-WEB-216 keeps its places: the gap after the tag name, each gap between two attributes and the gap before the closing stay where the copy has them, and the attributes take the places of the new order. The instance marks that `convert` adds are written as UI-WEB-204 says. A start tag whose attributes already stand in the order of the expansion keeps every byte.

### UI-WEB-482 — A copy converted in the order of the expansion is that expansion up to insignificant whitespace, a second `convert` changes nothing, and the first `refresh` writes whitespace only
- **kind:** req
- **depends:** UI-WEB-203, UI-WEB-204, UI-WEB-210, UI-WEB-211, UI-WEB-479, UI-WEB-481

After the rewrite of UI-WEB-481 the converted copy is the expansion of its instance up to the insignificant whitespace of UI-WEB-210 (UI-WEB-204): a second `convert` finds the instance and changes nothing, and the first `refresh` rewrites whitespace only (UI-WEB-211), since the order of the attributes is already that of the expansion.
A copy whose attributes already stand in the order of the expansion is converted to the bytes it has when the attributes are compared in their order, and no screenshot changes: the order of attributes is read by no stylesheet and no shot (UI-WEB-203).

### UI-WEB-483 — The order of attributes is no difference in the alignment of a copy with a sample either, so a copy aligned in one order is aligned in every order
- **kind:** req
- **depends:** UI-WEB-198, UI-WEB-199, UI-WEB-200, UI-WEB-465, UI-WEB-479

The alignment of UI-WEB-198 and the marks that the copies give (UI-WEB-199, UI-WEB-200) compare start tags as UI-WEB-479 says: a copy that holds the attributes of the sample, or an optional attribute (UI-WEB-465), in another order than the expansion writes them is aligned as the same copy in that order is, and the marks inferred from it are those of that copy.
