### UI-WA-97 — A run of the web accessibility job judges every selected state and screen and scans only those with no usable kept result
- **kind:** req
- **depends:** UI-WA-2, UI-WA-21, UI-WA-100, UI-WA-102, UI-WEB-631, UI-WEB-643, UI-WA-98, UI-WA-99, UI-WA-101

`ui-web-a11y` keeps the result of a scanned story state and listed screen state under a key (UI-WA-98, UI-WA-99) and, by the rules of UI-WEB-631, takes it in place of a scan only when the key is that of this run.
Every state and screen the run selects (UI-WA-2, UI-WA-21) is judged in every run. The finding lines, the debt lines, the files of `ui-web-a11y/` and the exit code are those of a run with no store whose scans give the same results (UI-WA-101); only the store's own files and log lines are added. So a kept result with findings reports them again and turns the job red again.
A run of an unchanged checkout scans only what has no kept result (UI-WA-100, UI-WA-102).

### UI-WA-98 — The key of a story state is the story key of the screenshot job plus what only the scan depends on
- **kind:** req
- **depends:** UI-WA-14, UI-WA-57, UI-WA-38, UI-WEB-632, UI-WEB-634, UI-WEB-635, UI-WEB-636, UI-WEB-637, UI-WEB-638, UI-WEB-639, UI-WEB-640, UI-WEB-674, UI-WEB-675, UI-WEB-676, UI-WEB-677, UI-WEB-678, UI-WEB-679, UI-WEB-680, UI-WEB-631, UI-WA-99

The key holds what a story key of the screenshot job holds, with its widenings and its refusals to use a store (UI-WEB-632, UI-WEB-634 to UI-WEB-640, UI-WEB-674 to UI-WEB-680), for the image and browser of this job; the settings and the layers' scan scripts are in it by UI-WEB-640. No width or outset is part of it.
It also holds the versions of `axe-core` and `@axe-core/playwright` (UI-WA-14) of the job image, else those installed (a copy of the project's own is in it through the lockfile), and whether the story emulates focus (UI-WA-57), read from the passports: design folders are otherwise in no key, and nothing else of a passport changes a scan.
`allowEmpty` (UI-WA-38) only judges and is in no key of this job, like the tolerances.
The key is that computed before the install (UI-WA-99); a story from a stories file that got none then is scanned and not kept in that run.

### UI-WA-99 — The key of a listed screen state holds the files that can change the screen, what starts the application, and the entry
- **kind:** req
- **depends:** UI-WA-17, UI-WA-18, UI-WA-19, UI-WA-27, UI-WA-28, UI-WA-33, UI-WA-90, UI-WA-92, UI-WA-98, UI-WA-110, UI-WEB-636, UI-WEB-639, UI-WEB-631

The key of a state of a listed screen (UI-WA-17) holds the files of UI-WA-110, the lockfile and manifests (UI-WEB-636), the environment of UI-WEB-639, the versions of UI-WA-98, `UI_WEB_APP_START`, `UI_WEB_APP_URL` (UI-WA-18) and the state itself: id, name, path, steps, `setup` file (UI-WA-28), `dialog` (UI-WA-33, UI-WA-27) and linked entities (UI-WA-90, UI-WA-92), by which UI-WA-19 opens and selects it.
Its variables also include those named by the start command or a script of the application's or repository's `package.json`, and those a script configuration file, or what it imports, reads by a literal name; not those read only by lint, format or test-runner configuration or by files under `.claude/`. A computed or whole read of the environment there lets no screen result be kept.
It is computed with the story keys before the install, and the scan computes none, so nothing the install, the build or the application's start writes changes it (UI-WEB-631).

### UI-WA-110 — The screen key of a linked entry holds the files whose change selects the entry, that of an unlinked entry the whole source tree
- **kind:** req
- **depends:** UI-WA-90, UI-WA-92, UI-WA-93, UI-WA-94, UI-WA-98, UI-AFF-37, UI-AFF-38, UI-AFF-39, UI-AFF-42, UI-AFF-46, UI-WEB-286, UI-WEB-617, UI-WEB-638, UI-WEB-636

Of the source tree (UI-WEB-638) a linked entry (UI-WA-90, UI-WA-92) holds every file the selection does not account for (UI-WA-94), `.claude/ui-web.json` by its values as UI-WA-98 says, and every accounted file whose change alone would make a merge request run select the entry (UI-WA-93): because `select` names one of its entities (UI-AFF-37) or a layout no passport names, or gives a full run. No other accounted file is in it.
The rule is that of the selection, with no second closure, asked for a change of the content of each file. A deleted or renamed file needs no wider answer: a deleted one was in the key of every entry that reached it, and a new one is judged on the tree that holds it.
The whole source tree is held by an unlinked entry, by a linked one whose reach the selection cannot tell, by one with a symbolic link among its files, and by every entry under an install command of the project's own that is not the standard one (UI-WEB-636).

### UI-WA-100 — A screen result is kept only when its page asked for no data and nothing of another origin, and no request failed; else the screen is scanned in every run
- **kind:** req
- **depends:** UI-WA-19, UI-WA-24, UI-WA-28, UI-WA-99, UI-WA-110

Watched is every request of the browser context of a screen state (UI-WA-19), `setup` (UI-WA-28) included, to the end of its checks. Kinds document, stylesheet, script, image, font and media load a part of the page; every other kind is a data request. The result is not kept when a request was aborted (UI-WA-24), failed, unanswered or answered 400 or more, or goes, whatever its kind, to another origin than the application's, `data:` and `blob:` apart; when there is a data request or a WebSocket; or when the page has a service worker or starts a shared worker, a WebRTC connection or a WebTransport. Excepted is a data `GET`, not of an event stream, to the application's own origin answered 200, by no redirect or service worker, with a body that is byte for byte a file of the source tree in the key of that entry (UI-WA-110). The log names one cause, a service worker before any request.
The rule does not see data that the server puts into a document, script, style or image it serves.

### UI-WA-101 — A kept result holds what the scan and the walk returned, and every run judges it by its own passports, settings and flags
- **kind:** req
- **depends:** UI-WA-5, UI-WA-7, UI-WA-20, UI-WA-32, UI-WA-38, UI-WA-41, UI-WA-46, UI-WA-67, UI-WEB-642, UI-WA-97

Kept are the whole raw result of axe and of the keyboard walk, and for a story the `ds` and `state` it names, also for a story that stands for no state of the run. No finding line and no verdict is kept (by the rule of UI-WEB-642).
Each run writes the finding lines (UI-WA-7, UI-WA-20, UI-WA-32) and the raw file of each state (UI-WA-5) from it, and decides itself what is missing, debt or ignored: `MISSING-STORY`, `DEBT-MISSING-STORY` (UI-WA-46), `NO-VISUAL-STORY` (UI-WA-67), `allowEmpty` (UI-WA-38) and route coverage (UI-WA-41).
The raw file of a kept result is that of the scan that made it, so the time and the Storybook server address axe writes into it are its.

### UI-WA-102 — A state that failed, timed out, did not settle or was not scanned and walked completely is never kept
- **kind:** req
- **depends:** UI-WA-11, UI-WA-47, UI-WA-48, UI-WA-56, UI-WA-83, UI-WA-85, UI-WA-100, UI-WEB-644, UI-WEB-302, UI-LAY-16, UI-LAY-19

Nothing is kept of a state not opened or frozen (UI-LAY-16, UI-LAY-19), of a story that fails to render (UI-WA-56) or has no root of non-zero size, of a `SCREEN-FAILED` screen (UI-WA-48, one that did not settle of UI-WA-47 included) or a missing dialog, of a walk cut off at its cap (UI-WA-11), of a state with a frame left out (UI-WA-83, UI-WA-85), or of one whose bounded wait ran out, as the wait for content (UI-WEB-302) of a story with nothing in its story container, its content only in a portal. The next run scans it again.
A story is kept only when its page asked for nothing but its Storybook server and `data:` or `blob:` URLs, narrower than UI-WEB-644, and started no shared worker, WebRTC connection or WebTransport.
Setting up the watch of a state, judging its requests and closing a browser context have a limit of 15 s each. A state that runs into one is not kept, the log says so and its findings still count; after a context that did not close, the next screen gets a new browser.

### UI-WA-103 — The kept results are a store in the artifact of `ui-web-a11y`, searched, checked, bounded and published as the screenshot store is
- **kind:** req
- **depends:** UI-WA-5, UI-WEB-645, UI-WEB-646, UI-WEB-647, UI-WEB-648, UI-WEB-649, UI-WEB-650, UI-WA-101, UI-WEB-681, UI-WEB-682, UI-WEB-683

The rules of UI-WEB-645 to UI-WEB-650 hold with `ui-web-a11y` as the job, a kept result as the picture, the states and screens as what is rendered, and `ui-web-a11y/` as the output directory: a merge request run reads the store of its merge request, else of the default branch, with the same bounds on the search; a red or failing run publishes what it scanned or took, but for what the limit on the artifact leaves out (UI-WEB-681, UI-WEB-682, UI-WEB-683); the store holds only that; its content is untrusted; and a store that cannot be used means a scan of everything selected, never a failed job.
A result whose raw file the artifact holds is not stored a second time. The job `ui-web-a11y` reads no store of the screenshot job, and that job none of this one.

### UI-WA-104 — `UI_WEB_A11Y_STORE=off` stops the accessibility job reading its store, and the release run and the default-branch push read none
- **kind:** req
- **depends:** UI-WA-3, UI-WA-103, UI-WEB-651, UI-WA-4

With the job variable `UI_WEB_A11Y_STORE` set to `off` a merge request run reads no store, scans everything selected and publishes its own store. Unset or empty reads it. Any other value is a usage error, exit 2 naming the variable, before the install; a run that ends at UI-WA-4 does not read it.
It is a variable of this job alone: it does not change the screenshot job, and `UI_WEB_SCREENSHOTS_STORE` (UI-WEB-651) does not change this one.
A run on a push to the default branch reads no store, scans everything and publishes a store. `ui-web-a11y-release` (UI-WA-3) reads none and publishes none. Both so find a hole in a key.

### UI-WA-105 — A merge request run of the accessibility job with nothing to scan installs, builds and starts nothing, and still judges everything
- **kind:** req
- **depends:** UI-WA-4, UI-WA-18, UI-WA-23, UI-WA-44, UI-WA-93, UI-WA-97, UI-WA-99, UI-WA-110, UI-WEB-653, UI-WEB-654, UI-WEB-42

When every selected state and screen has a usable kept result and, for the states, the kept story list is certainly that of the checkout (the test of UI-WEB-653), the run installs nothing, builds no Storybook, does not start the application and opens no browser. A screen key (UI-WA-99, UI-WA-110) needs no story list, install or running application, so which selected screens need a scan is known before the install. A selected screen with no usable result makes the run start the application; a needed state makes it build.
It still runs the preflight (UI-WA-23), `select`, the choice of screens (UI-WA-93), the checks of settings (UI-WA-18), the lockfile refusals of UI-WEB-42 and the full judgement, with its files and exit code, as UI-WEB-654 does for screenshots.
With route coverage on (UI-WA-44) it also installs and runs the routes command, so the route verdict is that of any run, and builds and starts only what a scan needs.

### UI-WA-106 — The accessibility job runs its self-test in every run that scans anything, and not in a run that scans nothing
- **kind:** req
- **depends:** UI-WA-12, UI-WA-13, UI-WA-97

A run that scans at least one story state or screen state runs `self-test` (UI-WA-12) first and, as UI-WA-13 says, trusts and keeps no scan result when it fails. A run that takes every result from the store runs none, also when it installs for another reason.

### UI-WA-107 — The job log says how many states were scanned and how many taken from the store, from which pipeline, or why no store was used
- **kind:** req
- **depends:** UI-WA-96, UI-WA-100, UI-WA-103, UI-WA-104, UI-WA-110, UI-WEB-648, UI-WEB-655, UI-WA-4, UI-WA-102, UI-WEB-684, UI-WA-116, UI-WA-117

A run of `ui-web-a11y` and `ui-web-a11y-release` prints, as UI-WEB-655 does for pictures, the number of states it scanned, screen states included, and the number it took from the store, with the pipeline and whether that is the merge request's or the default branch's; a run that used no store prints the reason, `off` and the release run included. A run with keys also names the first cause that put the whole source tree into story keys, each screen whose key holds the whole tree (UI-WA-110) or that UI-WA-100 or UI-WA-102 does not keep, with why, and the entries and size of the store it publishes (UI-WEB-648), with the line of UI-WEB-684 when the limit on the artifact applies. The lines go to the log and change no finding, file or exit code. A run that ends at UI-WA-4 prints none of them; one ended by a signal prints the line of UI-WA-116 and the store lines of UI-WA-117.

### UI-WA-108 — The React Native accessibility job keeps and reads no results
- **kind:** req
- **depends:** UI-RNA-4, UI-WA-97, UI-WEB-652

`ui-react-native-a11y` and its release job scan everything they select in every run; the engine they share with the web layer (UI-RNA-4) gives them the findings, files, output lines and exit code it gave without a store, like the screenshot job of that layer (UI-WEB-652).

### UI-WA-109 — A kept accessibility result trusts the screen selection, and does not see server-added data, the application's own variables or chance
- **kind:** info
- **depends:** UI-WEB-641, UI-WA-92, UI-WA-93, UI-WA-99, UI-WA-100, UI-WA-104, UI-WA-105, UI-WA-110, UI-AFF-8, UI-AFF-17

The limits of UI-WEB-641 hold for kept scans. A linked entry is trusted as far as the selection (UI-WA-93, UI-WA-110): its accepted limits, and the consumer's promises `entities` (UI-WA-92), `roots` (UI-AFF-8) and `ignore` (UI-AFF-17); a wrong one leaves a result kept that a change should renew. A screen also keeps its result when its server puts outside data into the files it serves (UI-WA-100), or reads a variable that its key does not hold (UI-WA-99), or a file git ignores. The job sees no request for an audio worklet module. Nor is a server told apart that computes an excepted answer of UI-WA-100 and happens to return the bytes of the file. A result that came out by chance is kept until its key changes; a retry does not scan it again, `UI_WEB_A11Y_STORE=off` does (UI-WA-104). The push to the default branch and the release run scan afresh and find these.
