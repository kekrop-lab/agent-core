### UI-BRD-86 — A web base element or block lists after its states one button per combination its stories name, named by the token, and lists no other
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-24, UI-BRD-87, UI-WEB-267, UI-WEB-268, UI-WEB-272, UI-WEB-273, UI-PAL-38

On the page of a web base element or block, the stories that UI-BRD-24 finds with `ds` equal to the `id` are read as the screenshot job reads them: a `state` that is a set of names (UI-WEB-267, UI-WEB-273) is a combination, named by its token (UI-WEB-268), and not a state of UI-BRD-24. Each distinct combination that at least one such story names gets one switcher button (UI-BRD-7) after the buttons of the states, named by its token, the combinations in byte order of the token. Two stories naming one set give one button.
A combination no story names is not listed. A set of one distinct name is that state (UI-WEB-267) and adds no button: a state is never listed twice. A set with a name that is not declared for the element, an empty name included, is undeclared (UI-WEB-272, UI-WEB-273) and is not listed, and neither is a set that holds a state with `noVisual` (UI-PAL-38).

### UI-BRD-87 — A combination is previewed by the first story naming it by story id in byte order, in a frame sized as a state frame is
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-10, UI-BRD-24, UI-BRD-35, UI-BRD-80, UI-BRD-86, UI-BRD-88

The preview of a selected combination (UI-BRD-86) is a frame onto the story page of the copied Storybook, as UI-BRD-10 says for a state. Of several stories naming the combination the first by story id in byte order is shown, as UI-BRD-24 picks the story of a state. The frame takes the height of its content by the report of its page (UI-BRD-35).
The panel of a combination is a state panel for UI-BRD-80: the chosen width applies to its frames, the story frame and the composed-sample frame (UI-BRD-88), as it does to those of a state, and the width switch keeps a selected combination selected.

### UI-BRD-88 — The second view of a combination is its sample composed as the screenshot job composes it, and a composition the composer refuses shows its reason in a line and fails nothing
- **kind:** req
- **depends:** UI-BRD-26, UI-BRD-35, UI-BRD-46, UI-BRD-86, UI-BRD-87, UI-WEB-270, UI-WEB-274

Beside the story of a combination (UI-BRD-87) is its second view (UI-BRD-26): the sample of the combination composed as UI-WEB-274 says, the same composition the screenshot job compares, in a frame sized as UI-BRD-35 says. Nothing compares the two views.
A combination that the composer refuses (UI-WEB-270) shows its story and, in place of the second view, one visible line that shows the `<reason>` of UI-WEB-270 verbatim, with no prefix. The refusal is no failure of the board: the build exits as UI-BRD-46 says, never 1, and it prints nothing for the refusal beyond what it prints today.

### UI-BRD-89 — A page with no combination story, a state, a screen, a layout and the React Native board are written as before, and a combination triggers a rebuild of its element's page like a state
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-52, UI-BRD-54, UI-BRD-59, UI-BRD-86

A page whose element has no combination story, every state, screen and layout page, and the React Native board are byte-identical to those of a build that knows no combination (UI-BRD-16). The story map of UI-BRD-59 holds the `state` of a story as read, so a story that began or stopped naming a combination, or a changed set, re-looks up that story and rebuilds the page of its element as a changed state does (UI-BRD-52), and an incremental build gives the same output as a full one (UI-BRD-54).
