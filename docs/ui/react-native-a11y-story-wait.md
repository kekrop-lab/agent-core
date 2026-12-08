### UI-RNA-56 — A state story is waited for as UI-WA-55 and UI-WA-56 say before it is scanned and walked, and the screens keep their own settle
- **kind:** req
- **depends:** UI-RNA-4, UI-RNA-12, UI-RNA-13, UI-RNA-14, UI-RNA-15, UI-RNA-17, UI-WA-55, UI-WA-56, UI-WEB-302, UI-WEB-303

The engine of this layer is the shared core of UI-RNA-4, so each state story is waited for after `sb-show-main` as UI-WA-55 states, with the waits, bounds, skips and failure paths of UI-WA-55 and UI-WA-56 (that is, of UI-WEB-302 and UI-WEB-303), before the axe scan of UI-RNA-13 and the walk of UI-RNA-14. A story that fails these waits is a story that fails to render (UI-RNA-12), exit 1.
A screen of the application (UI-RNA-15) is not a story and is settled as UI-RNA-17 says.
