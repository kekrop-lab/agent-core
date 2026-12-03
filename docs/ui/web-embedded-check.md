### UI-WEB-161 — `ui-web-embed.cjs check` reports a copy as drift exactly when `refresh` would rewrite it, and changes no file
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-151, UI-WEB-152, UI-WEB-155, UI-WEB-156, UI-WEB-158, UI-WEB-159, UI-WEB-162, UI-WEB-169, UI-WEB-170, UI-WEB-171

`node .claude/stack/ui-web/tooling/ui-web-embed.cjs check [--only <ID>[:<state>]]... [--elements <file>] [--storybook <dir>] [--release]` takes every selected copy of another element in a sample that carries `data-ds-state` (UI-WEB-171), builds the replacement that `refresh` would write for it (UI-WEB-150: the story of that element for the state the copy names, serialized and cleaned by UI-WEB-158 and UI-WEB-156), and compares it with the bytes of the copy. A copy that differs in any byte, the `data-ds` tag included, is drift; a copy that is byte-equal is clean. A copy that is an extension (UI-WEB-159) is neither.
What makes the replacement the same as the one of `refresh` is UI-WEB-170. The options, the refusal of `--adopt-state` and the no-write rule are UI-WEB-169.

### UI-WEB-162 — `check` prints one `EMBED-DRIFT` line per drifted copy, the other findings as `refresh` defines them, and exits 0, 1 or 2 as `refresh` does
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-154, UI-WEB-159, UI-WEB-161, UI-WEB-169, UI-WEB-171, UI-WEB-172

A drifted copy is `EMBED-DRIFT <file>:<line> <ID> <state>`, the line being that of the copy as in UI-WEB-153. The findings of UI-WEB-153 (`EMBED-MISSING-STORY`, `EMBED-AMBIGUOUS-STORY`, `EMBED-NO-ROOT`, `EMBED-CLEAN-FAILED`, `EMBED-UNPARSABLE`) are printed for the same causes and in the same shape, and `EMBED-EXTENSION` (UI-WEB-159) is a non-failing line. All lines are sorted by text in byte order.
A copy that is skipped for want of a state (UI-WEB-171) prints no line, and `EMBED-UNPARSABLE` follows UI-WEB-172. With no finding the output ends with `ui-web-embed: OK (<K> checked, <S> unmarked)`, K being the number of copies compared with a story and S the number of copies skipped, after the non-failing lines. Exit 0 is no finding, 1 a finding, 2 a usage error or a bad config, each as UI-WEB-154 decides it and before anything is read from Storybook; an unknown option, `--adopt-state` and an unreadable `--elements` file are exit 2.

### UI-WEB-163 — `check --elements <file>` judges, in every sample, the copies of the listed elements, and the default is every copy in every sample
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-161

`--elements <file>` is a file of element IDs, one per line, as the file of the screenshot `compare` is. The check then judges the copies whose element ID is listed, in every sample of every element, screen and layout, as for `refresh`: a changed element is found where it is embedded, not in its own sample. An ID that is no palette element is exit 2 naming it. Without the option every copy in every sample is judged.
`--only` narrows the copies further by the element and state they stand for; the two options both apply.

### UI-WEB-164 — Without `--release` a drift of a copy tagged with an older plain-integer version is the non-failing line `DEBT-EMBED-DRIFT`, and with `--release` it fails
- **kind:** req
- **depends:** UI-LNK-27, UI-MCK-5, UI-WEB-34, UI-WEB-53, UI-WEB-62, UI-WEB-162

In a run without the flag `--release`, an `EMBED-DRIFT` whose copy is tagged `<ID>@<declared>` with a plain-integer `<declared>` below the current version of the element (the condition of UI-LNK-27, judged by the same parser as UI-WEB-53) is printed as `DEBT-EMBED-DRIFT <file>:<line> <ID>@<declared> <state>, current version is <current>`. It sits in the sorted list, is not a failure and does not change the exit status, so a run with only such lines prints the OK line of UI-WEB-162 and exits 0.
Every other drift, a copy tagged with the current version or with no version, is a failing `EMBED-DRIFT` in every run. With `--release` the exception does not apply. This follows UI-WEB-62: a copy that still shows an older version of the element is the sample's catch-up debt, which merge requests tolerate and the release checkpoint (UI-WEB-34) does not.

### UI-WEB-165 — The job `ui-web-screenshots` runs `check` after the Storybook build and before `compare`, in the same job, in its modes `mr`, `push` and `full`
- **kind:** req
- **depends:** UI-WEB-32, UI-WEB-33, UI-WEB-34, UI-WEB-67, UI-WEB-163, UI-WEB-164

`sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh` runs, between the Storybook build of UI-WEB-33 and `compare`, `ui-web-embed.cjs check --storybook storybook-static` on the build it just made: with `--elements ui-web-screenshots/elements.txt` in the merge request mode, with no `--elements` in the push mode and the release mode, and with `--release` in the release mode only (UI-WEB-164). A merge request run does not judge the copies of other elements (UI-WEB-163); the push and release runs do. A run that ends at once for lack of an element (UI-WEB-32) runs no check, and the other jobs of the layer run none.
The findings are in the job log; `compare` runs whatever `check` found, so one run reports both. The job exits 2 at once when `check` exits 2, without running `compare`; otherwise it exits 1 when either step exits 1 and 0 when both exit 0. A drift therefore fails the job in the same pipeline as the mismatch it explains, and fails it with a line that names the copy.

### UI-WEB-166 — The check adds no job and no render job at once: it runs inside the job and reuses its Storybook build and browser image
- **kind:** req
- **depends:** UI-LAY-8, UI-LAY-10, UI-WEB-35, UI-WEB-49, UI-WEB-165

The check runs before `compare` and ends before it starts, so no more pages are open at once than UI-LAY-8 allows and a pipeline holds no render job beyond the existing ones. It runs in the image of the job (UI-WEB-35), after the version preflight (UI-WEB-49), with the Storybook build of the job, so it installs nothing and builds nothing.
It opens one story page for each candidate story of an element that has a copy to judge, that is each story of the components that declare the element, because the story of a state is found by the page; a story is opened once however many copies need it. It opens at most `UI_RENDER_WORKERS` pages at once; with no such copy it starts no browser. Its cost is that of the browser start and those pages, and the job prints `ui-web-screenshots: phase embed-check <N>s`, N being the whole seconds it took, informationally: the line changes no finding, no file and no exit code.

### UI-WEB-167 — The check is a step of the screenshot job and not a job of its own because the install and the Storybook build dominate the cost of a render job
- **kind:** info
- **depends:** UI-LAY-8, UI-WEB-33, UI-WEB-165, UI-WEB-166

A separate job would repeat the dependency install and the Storybook build of UI-WEB-33, which cost far more than the pages the check opens, and would be one more render job competing for the bound of UI-LAY-8. A check before the build is impossible, because it needs the stories. So the check shares the job that already has both, and adds the seconds of UI-WEB-166 to a run that has an element to compare.

### UI-WEB-168 — The check belongs to the web layer, and the React Native layer has no check of its sample copies
- **kind:** info
- **depends:** UI-WEB-157, UI-WEB-161

`check` works on HTML samples and the stories of a built Storybook, as `refresh` does (UI-WEB-157). A React Native sample is a hand-written `*.sample.tsx` file, so no job and no command of the React Native layer compares the embedded elements of a sample with a story.

### UI-WEB-169 — `check` takes the options and the copy rules of `refresh`, refuses `--adopt-state`, and writes nothing
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-154, UI-WEB-160, UI-WEB-161, UI-WEB-162

`--only`, `--storybook` and the rules of what a copy is are those of UI-WEB-150. The option `--adopt-state` (UI-WEB-160) is no option of `check`: it is exit 2 (UI-WEB-162).
The command writes no sample file, no scratch file in the repository and no baseline (UI-WEB-154), so a run leaves the working tree as it found it.

### UI-WEB-170 — The replacement `check` compares a copy with is the one `refresh` writes, and comes from the story of the copy's own element only
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-151, UI-WEB-155, UI-WEB-161

The replacement is the one function of `refresh` (UI-WEB-155), so the output of `check` has no drift line exactly when a `refresh` with the same selection on the same Storybook rewrites nothing.
The copy is compared with the story of its own element only (UI-WEB-151), never with the story of the element the sample belongs to, and `check` opens no story of that element.

### UI-WEB-171 — `check` judges only a copy that names a state, and skips the others without a line
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-153, UI-WEB-159, UI-WEB-161, UI-WEB-162, UI-WEB-172

`check` judges only a copy that names a state (UI-WEB-152). A copy with no determinable state that is not an extension is skipped: it prints no line, in particular no `EMBED-NO-STATE` (UI-WEB-153), so a copy with no `data-ds-state` makes no run fail; a whole file with none is UI-WEB-172.
A copy that names a state but has no usable story is still a finding of UI-WEB-162, because the copy declared a state.

### UI-WEB-172 — `check` does not judge a sample file that contains no `data-ds-state`, and reports `EMBED-UNPARSABLE` only for one that does
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-162, UI-WEB-171

A sample file whose bytes contain no `data-ds-state` is not judged at all: no line, no `EMBED-UNPARSABLE` (UI-WEB-153) and no count in the OK line, whatever its markup or its encoding, so a sample written before the state marks existed makes no run fail.
`EMBED-UNPARSABLE <file>` is printed only for a file that contains `data-ds-state` and cannot be parsed or read, as UI-WEB-153 says it is for `refresh`; the copies of that file are not judged.
