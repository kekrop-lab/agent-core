### UI-RNA-58 — The React Native scan tries a state that did not open once more, names it and stops after 5 as the web scan does
- **kind:** req
- **depends:** UI-RNA-4, UI-LAY-15, UI-LAY-16, UI-LAY-17, UI-WA-48, UI-WA-111, UI-WA-112

`ui-rn-a11y.cjs scan` is the shared core of UI-RNA-4, so UI-LAY-15 to UI-LAY-17 hold for its stories and the states of its screens, with the lines of the web scan: `STORY-FAILED <component> <story-id> open` with no `MISSING-STORY` for that component (UI-WA-111), `SCREEN-FAILED - screen <id> open` (UI-WA-48), and on standard error the lines of UI-WA-112 with the command name `ui-rn-a11y`.

### UI-RNA-60 — The React Native scan treats a frozen state as the web scan does
- **kind:** req
- **depends:** UI-RNA-4, UI-RNA-58, UI-LAY-18, UI-LAY-19, UI-LAY-20, UI-WA-113, UI-WA-114

UI-LAY-18 to UI-LAY-20 hold for the stories, the screen states and the `self-test` of `ui-rn-a11y.cjs`, the shared core of UI-RNA-4, with the lines of UI-WA-113, the end of the self-test of UI-WA-114 and the command name `ui-rn-a11y`.

### UI-RNA-59 — With route coverage on, a screen with no route is a `SCREEN-NO-ROUTE` finding of the shape of the screen lines
- **kind:** req
- **depends:** UI-RNA-17, UI-RNA-46

With route coverage on, `SCREEN-NO-ROUTE - screen <id>[/<state-name>] <path>` is a finding of the shape of the screen lines of UI-RNA-17 (UI-RNA-46); it is no result of opening the screen.

### UI-RNA-61 — The React Native scan says in the same line that it was ended or lost its browser, and keeps nothing
- **kind:** req
- **depends:** UI-RNA-4, UI-WA-108, UI-WA-116, UI-WA-118, UI-WA-119

The rules of UI-WA-116, UI-WA-118 and UI-WA-119 about the line, the exit status, the lost browser and what is not promised hold for `scan` and `self-test` of `ui-rn-a11y.cjs`, the shared core of UI-RNA-4, in `ui-react-native-a11y` and its release job, with the command name `ui-rn-a11y`. The job keeps no results (UI-WA-108), so no store is built.
