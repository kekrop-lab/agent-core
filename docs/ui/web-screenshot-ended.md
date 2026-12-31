### UI-WEB-700 — A compare that was killed, ran out of memory or lost its browser says so in one line, as the accessibility scan does
- **kind:** req
- **depends:** UI-WA-116, UI-WA-118, UI-WA-119, UI-WEB-137, UI-WEB-689, UI-WEB-691

The rules of UI-WA-116, UI-WA-118 and UI-WA-119 about the line, the exit status, the lost browser and what is not promised hold for `compare` in `ui-web-screenshots`, its release job and `ui-web-screenshots-ondemand` (UI-WEB-137), with `ui-web-screenshots` in place of `ui-web-a11y`.
The states are those UI-WEB-689 counts. One is done when every render it needs is rendered or taken. The open ones are the renders begun and not finished, a story as `story <story-id>` and a sample as UI-WEB-691 names it.
A lost browser or page process gives no finding line of the renders open then, and nothing of them is kept, written or proposed as a baseline.

### UI-WEB-701 — What a compare rendered before it was ended is in the store, by the rules of the accessibility scan
- **kind:** req
- **depends:** UI-WA-117, UI-WEB-644, UI-WEB-647, UI-WEB-648, UI-WEB-651, UI-WEB-652, UI-WEB-653, UI-WEB-700

`compare` keeps a run record as UI-WA-117 says, per render: one append when it begins and one when it is done, a picture that may be kept (UI-WEB-644) written before the second.
After a signal the job script of a run that publishes a store (UI-WEB-651, UI-WEB-652) builds it from the record, as UI-WA-117 says: every render done and kept, a torn last line dropped, `store.json` whole or absent, none with nothing to keep, with the store lines of the log (UI-WEB-648). After a lost browser it is published as in any failing run (UI-WEB-647).
The store has no story list, so the next run installs and builds (UI-WEB-653) and renders only what has no usable entry.
A run pays those appends for each render; `store.json` is still written once, at its end.
