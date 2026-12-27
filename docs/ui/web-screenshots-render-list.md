### UI-WEB-671 — `compare` renders from one list of render jobs, each story once, and keeps every worker busy while jobs are left
- **kind:** req
- **depends:** UI-WEB-126, UI-WEB-132, UI-WEB-269, UI-WEB-282, UI-LAY-8

The `compare` of UI-WEB-132 takes its renders from one list of render jobs: the sample of each wanted state that has one of its own, and each story of the components of the wanted elements. A story is in the list once, however many states or components ask for it. The workers (UI-LAY-8) take single jobs, not whole states: with N workers and at least N jobs left in the list, N renderer calls are in flight, whether the jobs belong to one element or to many.
A story enters the list only once the run is sure to need it: when a sample of a state of an element that its component declares has given a root of non-zero size (UI-WEB-126).
The composed samples of the combinations (UI-WEB-269), the story parameter lookups and the screen state stories at their widths (UI-WEB-282) keep the workers busy in the same way.

### UI-WEB-672 — With more workers `compare` gives the result of the run with one worker, whose order of renderer calls is fixed
- **kind:** req
- **depends:** UI-WEB-126, UI-WEB-132, UI-WEB-269, UI-WEB-282, UI-WEB-671, UI-LAY-9, UI-LAY-10

With `UI_RENDER_WORKERS` 1 the renderer calls keep this order: the states of the wanted elements in their order, each rendering its sample and then the stories, not yet rendered, of the components that declare its element; then the combinations; then the parameter lookups; then the screen state stories. A state with no sample of its own, or whose sample gives no root of non-zero size, renders no story.
With a higher count the calls overlap and end in any order, and the findings, their order, the files, the exit code and the sample or story that a failed run names are those of the run with 1 (UI-LAY-9, UI-LAY-10). A story that the run with 1 does not render adds no finding, file or failure.

### UI-WEB-673 — `compare` holds the picture of a sample or story only until the last state that is compared with it is judged
- **kind:** req
- **depends:** UI-WEB-269, UI-WEB-671, UI-LAY-8

The picture of a sample is needed by its own state or combination, and the picture of a story only by the states and combinations of the element its `ds` names whose state it names. `compare` holds a picture in memory only until the last of them is judged, and judges a state as soon as its pictures are there, not after the whole list. A story that none of them needs keeps no picture once its parameters are read.
So the number of pictures held in memory at once does not grow with the number of elements of the run: with N workers it is at most the pictures of N + 1 of the largest elements, the pictures of an element being its samples and the stories that name it.
