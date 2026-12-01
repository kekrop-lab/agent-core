### UI-WEB-123 — The preview template copies the story parameters `ds`, `screen` and `state` to the body of the page and imports the height reporter
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-37, UI-WEB-16, UI-WEB-18, UI-WEB-125, UI-ANG-39

For the story on screen the decorator sets on `<body>` `data-ui-web-ds` from `ds`, `data-ui-web-screen` from `screen` and `data-ui-web-state` from `state`, and removes an attribute whose parameter is not a string. `state` is set only together with `ds` or with `screen`, and a story with neither shows no `data-ui-web-*` attribute. `ds` stays an element ID (UI-WEB-18); `screen` is the entity `path` of a screen or a layout and names no element.
The readers are `ui-web-renderer.cjs` and the UI board (UI-BRD-24). The screenshot and accessibility jobs read `data-ui-web-ds` and compare or scan no story marked only with `screen`; the screenshot job reads its `screen` and `state` only for the check of UI-WEB-125. The template also imports the height reporter of UI-BRD-37, which styles nothing, so a story frame of the board is sized like a sample frame. The Angular copy of the template does the same (UI-ANG-39).
