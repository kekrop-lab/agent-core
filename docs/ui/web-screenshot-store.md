### UI-WEB-642 — `ui-web-screenshots` keeps what each render produced, never a finding or a verdict
- **kind:** req
- **depends:** UI-WEB-126, UI-WEB-275, UI-WEB-292, UI-WEB-305, UI-WEB-631

The job keeps, under the key of UI-WEB-631, the picture and everything else `compare` reads from that render: the story parameters, what the geometry rules (UI-WEB-275) and the drift judgement (UI-WEB-305) need from the page, and the list of stories of the build with their parameters (UI-WEB-292).
It keeps no finding line, no comparison result and no baseline. Which states a run selects, what a story stands for against the passports, and every finding are computed by each run from its own checkout, config and flags.

### UI-WEB-643 — Every selected state is judged in every run, and a run with the store gives the findings, files and exit code of a run without it
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-68, UI-WEB-133, UI-WEB-642, UI-WEB-655, UI-WEB-671, UI-WEB-672, UI-WEB-684, UI-WEB-687, UI-WEB-690, UI-WEB-691, UI-LAY-17

Each selected state is compared with its baseline on every run, from the kept picture or a fresh one, but for what a story that did not open (UI-WEB-687), a frozen render (UI-WEB-690, UI-WEB-691) or the stop of UI-LAY-17 leaves unchecked. The finding lines and their order, the proposed baselines, story images, difference images and the other files of the output directory, byte for byte, and the exit code are those of a run with no store whose renders give the same pictures; only the store's own files and the log lines of UI-WEB-655 and UI-WEB-684 are added.
So after a commit of baselines a run renders nothing and is still a full judgement: a kept picture that differs from its new baseline is a `MISMATCH` or `STALE-BASELINE` as a fresh one would be.

### UI-WEB-644 — A render that failed, timed out, had no root, did not settle or reached outside its sources is never kept
- **kind:** req
- **depends:** UI-WEB-303, UI-WEB-316, UI-WEB-633, UI-WEB-642

Nothing is kept of a render that failed or timed out, whose story or sample did not reach the completed render or a quiet DOM (UI-WEB-303), or that found no root or a root of zero size. The next run renders it again. Of a drift pair (UI-WEB-316) the side that failed is not kept; the side that rendered may be.
Neither is a render whose page asked for anything beyond the built Storybook, a `data:` URL or a file of the checkout or its installed packages (a missing path its key holds included), so a picture that depends on the network is taken afresh every time. A sample render that loaded a file of the checkout that its key (UI-WEB-633) does not hold is not kept.

### UI-WEB-645 — The store is part of the job's artifact, and a merge request run reads that of its own merge request, else that of the default branch
- **kind:** req
- **depends:** UI-WEB-68, UI-WEB-128, UI-WEB-642

The kept results are job artifacts of `ui-web-screenshots`, not a CI cache: the job publishes them with its other artifacts (UI-WEB-68), whether it passes or fails.
A merge request run reads the store of the newest earlier run of that job on the ref of its own merge request pipeline (a pipeline of merged results has another ref than one without) that published one, a retried job of the same pipeline included. With none, it reads that of the newest push pipeline of the default branch that published one. A run is found by its job, green or red, never by the newest successful pipeline. It reads one store.
A run writes only its own job's artifact, so a merge request never writes what another merge request or the default branch reads. The read uses the job's own token and needs no variable or secret of the project.

### UI-WEB-646 — The search for a store is bounded, and concurrent, cancelled and expired runs cost renders only
- **kind:** req
- **depends:** UI-WEB-645, UI-WEB-650

The search walks back over at most 20 pipelines of the merge request ref and then at most 20 of the default branch in which the job ran; one where it was skipped or is not there does not count. It lists at most 100 pipelines of each. Both are constants of the layer and no config key.
One deadline of ten minutes covers the whole search and download; when it passes, everything is rendered and the reason is logged (UI-WEB-650).
Two pipelines of one merge request at once each publish their own store and overwrite nothing; neither waits for the other or reads an unfinished job.
A cancelled or timed-out job may publish no store, and an artifact expires with the job's one expiry (UI-WEB-645): the search goes on to an earlier one, and with none the run renders everything.

### UI-WEB-647 — A red or failing run keeps every render that succeeded, and a run that renders nothing publishes the store again
- **kind:** req
- **depends:** UI-WEB-642, UI-WEB-644, UI-WEB-645, UI-WEB-681, UI-LAY-17

A run that ends with findings publishes the store with every result it rendered or took, the pictures that do not match their baselines included, but for what the limit on the artifact leaves out (UI-WEB-681) and what follows the stop of UI-LAY-17. So does a run that `compare` fails part way, with what it had rendered.
A run that takes results from the store publishes them in its own store, so the newest store holds what the run judged, but for what that limit leaves out, and the expiry starts anew.

### UI-WEB-648 — The store holds only what its run judged, adds no second copy of a picture to the artifact, and is bounded
- **kind:** req
- **depends:** UI-WEB-647, UI-WEB-649, UI-WEB-681

An entry that the run neither rendered nor took is dropped, so the store does not grow with the history of the merge request. A picture the artifact already holds as a proposed baseline or a story image is not stored a second time.
A store, its own list of entries included, is at most 1 GiB and one picture in it 32 MiB: a run publishes nothing larger, the limit on the whole artifact (UI-WEB-681) holds besides, and anything larger that it reads is not used (UI-WEB-649). The job log states the number of entries and the size of the store it publishes.

### UI-WEB-649 — A store is untrusted input: a damaged, foreign, older or hand-made one is checked and never trusted by name
- **kind:** req
- **depends:** UI-WEB-633, UI-WEB-642, UI-WEB-650

The run checks a store before it uses it: the marker of the format of this version of the layer, every entry complete and of the expected shape, every picture present, a readable PNG, of the recorded checksum and within the bounds. One failed check of the store as a whole means none of it is used; a failed entry is rendered.
The run takes no path, file name or command from a store. It reads no file through an entry that is an absolute path, leaves the store's folder or is a symbolic link, and every file it writes it names itself inside its output directory.
A store is never a reason to fail the job: every case renders and says why (UI-WEB-650).

### UI-WEB-650 — A store that cannot be used means every selected state is rendered, with the reason in the log
- **kind:** req
- **depends:** UI-WEB-645, UI-WEB-649, UI-WEB-655, UI-WEB-646

A store that is absent, expired, unreadable, of another format or version, refused by the check of UI-WEB-649, not downloaded within the deadline of UI-WEB-646, or that the job's token may not read (a fork, or a project with other job token or artifact settings) is not used. The run then renders everything selected, writes its own store and gives its own result, with one line that names the reason (UI-WEB-655). A failed request or download is such a reason, never an exit status.

### UI-WEB-651 — The release run and the default-branch push read no store, and one variable stops a run reading it
- **kind:** req
- **depends:** UI-WEB-34, UI-WEB-67, UI-WEB-647

A run with `--release` and a run on a push to the default branch never read the store and render everything, so a hole in a key is found by them. The push publishes a store; the release run publishes none.
With the job variable `UI_WEB_SCREENSHOTS_STORE` set to `off` a merge request run reads no store, renders everything selected and publishes its own store as any run does. Unset or empty reads it. Any other value is a usage error, exit 2 naming the variable, before the install.

### UI-WEB-652 — The on-demand job and the React Native screenshot job use no store
- **kind:** req
- **depends:** UI-WEB-137, UI-WEB-643, UI-RN-18

`ui-web-screenshots-ondemand` (UI-WEB-137) neither reads nor publishes a store and renders everything it names, because it is how the Designer tests whether an image is stable.
`ui-react-native-screenshots` keeps nothing and reads nothing: the findings, files and exit code of its `compare` (UI-RN-18) are unchanged by the store of the web layer.

### UI-WEB-653 — A merge request run with nothing to render ends without the install, the Storybook build and the browser, when the story list is known from sources
- **kind:** req
- **depends:** UI-WEB-32, UI-WEB-292, UI-WEB-643, UI-WEB-654

A merge request run installs nothing, builds no Storybook and starts no browser when every picture it has to judge has a usable kept result and the kept story list is that of the checkout. The list is that of the checkout only when the set of `*.stories.*` files is the same, each of them and the Storybook configuration has an unchanged key, and the configuration takes no other files as stories. That last is certain only when the last segment of every story glob is `*.stories.` with a list of extensions and no folder of the glob is an extended pattern; any other form leaves the list open. In any doubt the run installs and builds, reads the list from the build and renders only the pictures with no usable result.
A run that needs a picture, a failed state of an earlier run included, installs and builds as before.

### UI-WEB-654 — A run that ends early still runs every step that needs no install and gives the full judgement
- **kind:** req
- **depends:** UI-WEB-42, UI-WEB-49, UI-WEB-128, UI-WEB-165, UI-WEB-643, UI-WEB-653

The run that ends early (UI-WEB-653) runs the version preflight (UI-WEB-49), `select`, the check of the instances (UI-WEB-165) and `compare` on the kept results, with all its findings and files and its exit code. The lockfile refusals of UI-WEB-42 are still made.
The push to the default branch never ends early, so its Storybook build and its artifact for the board (UI-WEB-128) are unchanged; no job of a merge request takes the build of this one.

### UI-WEB-655 — The job log says how many pictures were rendered and how many were taken from the store, from which pipeline, or why the store was not used
- **kind:** req
- **depends:** UI-WEB-645, UI-WEB-650, UI-WEB-651, UI-WEB-652, UI-WEB-700, UI-WEB-701

A run of `ui-web-screenshots` prints the number of pictures it rendered and the number it took from the store, with the pipeline the store came from and whether that is the merge request's or the default branch's. A run that used no store prints the reason, `off` and the release run included.
When the whole source tree entered keys, the log names the first cause, so a project can see why a small change renders everything. These lines go to the log and change no finding, no file and no exit code. A run ended by a signal prints the line of UI-WEB-700 and the store lines of UI-WEB-701 instead.

### UI-WEB-681 — What the screenshot and accessibility jobs publish stays within one limit, and only entries of the store are left out for it
- **kind:** req
- **depends:** UI-WEB-68, UI-WEB-128, UI-WEB-648, UI-WEB-649, UI-WEB-682, UI-WEB-683, UI-WA-5, UI-WA-103

What `ui-web-screenshots` and `ui-web-a11y` publish is as a whole at most the limit of UI-WEB-682, whether the job passes or fails, also when it fails before its store is complete. Counted is the size of every file under the artifact paths the layer ships for the job: its output directory, the store included, and on a push to the default branch the Storybook build (UI-WEB-128). A build the job removes before it ends does not count, nor does a path that a project's hook adds.
A run over the limit leaves entries out of the store it publishes (UI-WEB-683) until the whole fits. Nothing else of the artifact is removed or changed for it.
When the other files alone exceed the limit, the store is published with no entry, and findings and exit code are those of a run with no store.
An entry left out is rendered or scanned again by a later run that needs it. Which store a run reads and uses does not depend on the limit.

### UI-WEB-682 — The limit is 90 MB unless `UI_WEB_ARTIFACT_LIMIT_MB` names another from 1 to 1024
- **kind:** req
- **depends:** UI-WEB-32, UI-WEB-651, UI-WEB-681, UI-WA-4

The job variable `UI_WEB_ARTIFACT_LIMIT_MB`, one for `ui-web-screenshots`, `ui-web-a11y` and their release jobs, takes a whole number from 1 to 1024 in MB of 1048576 bytes. Unset or empty is 90. Any other value is a usage error, exit 2 naming the variable, before the install; a run that ends with nothing selected (UI-WEB-32, UI-WA-4) does not read it.
The default stays below the artifact size limit of 100 MB that GitLab has when nobody raised it; a project whose GitLab allows more raises it. The limit counts the files uncompressed, while GitLab limits the archive: compression keeps that below the sum but for the headers of its entries, for which the default leaves room.

### UI-WEB-683 — The entries that free the most bytes each are left out first, a tie decided by the id
- **kind:** req
- **depends:** UI-WEB-648, UI-WEB-681, UI-WA-103

A file of the store and every entry that names it are left out together, as one group. An entry whose picture or result the artifact holds outside the store anyway, or that has none, is a group of its own and frees only its line in the list of the store.
The group that frees the most bytes per entry goes first; of two equal ones, that with the lowest entry id, compared byte by byte. So the choice does not depend on chance, and it costs the next run few renders or scans, since the time of one hardly grows with the size of what is kept of it.

### UI-WEB-684 — The job log says how many entries the limit left out, the limit and the variable
- **kind:** req
- **depends:** UI-WEB-648, UI-WEB-655, UI-WEB-681, UI-WEB-682, UI-WA-107

A run of `ui-web-screenshots` or `ui-web-a11y` that leaves entries out of its store for the limit prints one line with their number, the limit in MB and the name `UI_WEB_ARTIFACT_LIMIT_MB`. When the files besides the store alone exceed the limit, the line says so, also when there was no entry to leave out. Any other run prints no such line.
The line goes to the log and changes no finding, file or exit code. The number of entries and the size of the published store (UI-WEB-648) are those after the leaving out.
