### UI-WA-116 — A scan or self-test ended by a signal gives one line with the signal, the states done and the open ones, and the job stays red
- **kind:** req
- **depends:** UI-WA-3, UI-WA-8, UI-WA-12, UI-WA-20, UI-WA-112, UI-WA-117, UI-WA-118, UI-WA-119

When `scan` or `self-test` in `ui-web-a11y` or `ui-web-a11y-release` ends with a status above 128, as one that was killed, got TERM or ran out of heap memory does, the job script prints on standard error:
`ui-web-a11y: the run was ended from outside or ran out of memory (signal KILL, status 137): 3 of 6 states done; open: story <story-id>, screen <id>`
The signal is the name of the status less 128. The states, of which those scanned or taken are done, are the run's stories and screen states; the open ones are those begun and not done, named as UI-WA-112 does, or `none`. Before the run has counted its states, the self-test included, the line has `: the states were not counted yet` after the status instead.
The job ends with that status, so it stays red. A TERM that reaches the job script too changes nothing of this.

### UI-WA-117 — What a scan finished before a signal ended it is in the store, built by the job script from a run record of two appends a state
- **kind:** req
- **depends:** UI-WA-97, UI-WA-101, UI-WA-102, UI-WA-103, UI-WA-104, UI-WA-105, UI-WA-116, UI-LAY-17, UI-WEB-645, UI-WEB-648, UI-WEB-681, UI-WEB-684

`scan` keeps a run record outside the artifact: per state one append when it begins and one when it is done, before its worker takes the next. A state that may be kept (UI-WA-102) has its result file written before the second.
After an end of UI-WA-116 in a run that publishes a store, the job script builds it from the record: every state done and kept, in whatever order, none that the stop of UI-LAY-17 drops, within the limit of UI-WEB-681, with the store lines of the log (UI-WEB-648, UI-WEB-684). A last line of the record not written whole is dropped; `store.json` appears whole or not at all. With nothing to keep, none is published, so an earlier one is still found (UI-WEB-645).
The store has no story list, so the next run builds Storybook (UI-WA-105), and no entry the ended run had not reached.
A run pays those appends; `store.json` is still written once, at its end.

### UI-WA-118 — A browser or page process that ends under the scan ends the run with exit 1 and the line of a run ended from outside
- **kind:** req
- **depends:** UI-WA-8, UI-WA-102, UI-WA-103, UI-WA-116, UI-LAY-19

When the browser of `scan` or `self-test`, or a process of one of its pages, is gone without the run closing it, the run starts no further state and exits 1. It prints on standard error the line of UI-WA-116 with `(the browser was lost, status 1)` in place of the signal and status.
A state open then is not tried again, gives no finding line, not even that of a failed step or `setup`, and nothing of it is kept (UI-WA-102). The states done before are published in the store as in any failing run (UI-WA-103). A page that only stops answering is frozen (UI-LAY-19), not lost.

### UI-WA-119 — No line and no kept result is promised for a job stopped by its time limit or cancelled, or whose job script dies with the scan
- **kind:** info
- **depends:** UI-WA-116, UI-WA-117

A job stopped by its own time limit is promised nothing: GitLab uploads no artifact of a job that timed out, so nothing could be kept, and a scan that stopped itself early would fail runs that finish in time. Nor is a cancelled job, or one whose job script is ended together with the scan, as when its whole container is killed: nothing is left to speak. A TERM that reaches only the job script waits for the scan and does not end it.
The findings of a run ended by a signal or a lost browser are not promised in the log; the next run judges its kept results again.
