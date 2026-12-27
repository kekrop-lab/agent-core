### UI-WEB-161 — `ui-web-embed.cjs check` reports an instance as drift exactly when `refresh` would rewrite it, and changes no file
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-152, UI-WEB-155, UI-WEB-159, UI-WEB-162, UI-WEB-169, UI-WEB-170, UI-WEB-171, UI-WEB-177, UI-WEB-229

`node .claude/stack/ui-web/tooling/ui-web-embed.cjs check [--only <ID>[:<state>]]... [--elements <file>] [--release]` takes every selected instance of another element in a sample that carries `data-ds-state` (UI-WEB-171), builds the expansion that `refresh` would write for it (UI-WEB-177) and compares it with the bytes of the instance, the instances inside its fills left as written. An instance that differs in any byte, the `data-ds` tag included, is drift; a byte-equal one is clean; an extension (UI-WEB-159) is neither. An instance inside a fill, inside an unmarked copy or inside an extension is judged on its own, so a drift is reported where it lies and `refresh` rewrites exactly it.
What makes the expansion the same as the one of `refresh` is UI-WEB-170. The options and the no-write rule are UI-WEB-169. An instance of several states is judged as UI-WEB-229 says.

### UI-WEB-162 — `check` prints one `EMBED-DRIFT` line per drifted instance, the other findings as `refresh` defines them, and exits 0, 1 or 2 as `refresh` does
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-154, UI-WEB-159, UI-WEB-161, UI-WEB-169, UI-WEB-171, UI-WEB-172, UI-WEB-181, UI-WEB-182, UI-WEB-187, UI-WEB-218, UI-WEB-222, UI-WEB-224, UI-WEB-580, UI-WEB-660, UI-WEB-668

A drifted instance is `EMBED-DRIFT <file>:<line> <ID> <state>`, the line being that of its start tag as in UI-WEB-153. The findings of UI-WEB-181, UI-WEB-182, UI-WEB-187, UI-WEB-218, UI-WEB-222, UI-WEB-224 and UI-WEB-660 are printed for the same causes and in the same shape, and `EMBED-EXTENSION` (UI-WEB-159) is a non-failing line. All lines are sorted by text in byte order. The line may end with the tail of UI-WEB-668, which follows `<state>`.
An instance skipped for want of a state (UI-WEB-171) prints no line, and `EMBED-UNPARSABLE` follows UI-WEB-172. With no finding the output ends with `ui-web-embed: OK (<K> checked, <S> unmarked)`, K being the number of instances compared and S the number skipped, after the non-failing lines; the copies of UI-WEB-580 are part of S and lengthen the line. Exit 0 is no finding, 1 a finding, 2 a usage error or a bad config, each as UI-WEB-154 decides it; an unknown option, `--adopt-state` and an unreadable `--elements` file are exit 2.

### UI-WEB-163 — `check --elements <file>` judges, in every sample, the instances of the listed elements and of the elements that embed them, and the default is every instance in every sample
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-161, UI-WEB-177, UI-WEB-372, UI-WEB-393

`--elements <file>` is a file of element IDs, one per line, as the file of the screenshot `compare` is. The check then judges the instances of a listed element and of every element whose sample holds an instance of a listed one, directly or through the samples of others (UI-WEB-177), in every sample of every element, screen and layout: a changed element is found where it is embedded, not in its own sample. An ID that is no palette element is exit 2 naming it. Without the option every instance is judged. The option narrows no declaration judgement: the `data-ds-attr` of every state sample of every palette element is judged with or without it (UI-WEB-372), and so is every pair of states of every element (UI-WEB-393).
`--only` narrows the instances further by the element and state they stand for; the two options both apply.

### UI-WEB-164 — Without `--release` a drift of an instance tagged with an older plain-integer version is the non-failing line `DEBT-EMBED-DRIFT`, and with `--release` it fails
- **kind:** req
- **depends:** UI-LNK-27, UI-MCK-5, UI-WEB-34, UI-WEB-53, UI-WEB-62, UI-WEB-162

In a run without the flag `--release`, an `EMBED-DRIFT` whose instance is tagged `<ID>@<declared>` with a plain-integer `<declared>` below the current version of the element (the condition of UI-LNK-27, judged by the same parser as UI-WEB-53) is printed as `DEBT-EMBED-DRIFT <file>:<line> <ID>@<declared> <state>, current version is <current>`. It sits in the sorted list, is not a failure and does not change the exit status, so a run with only such lines prints the OK line of UI-WEB-162 and exits 0.
Every other drift, an instance tagged with the current version or with no version, is a failing `EMBED-DRIFT` in every run. With `--release` the exception does not apply. This follows UI-WEB-62: an instance that still shows an older version of the element is the sample's catch-up debt, which merge requests tolerate and the release checkpoint (UI-WEB-34) does not.

### UI-WEB-165 — The job `ui-web-screenshots` runs `check` first, before the Storybook build and `compare`, in the same job, in its modes `mr`, `push` and `full`
- **kind:** req
- **depends:** UI-WEB-32, UI-WEB-33, UI-WEB-34, UI-WEB-67, UI-WEB-163, UI-WEB-164, UI-WEB-613, UI-WEB-653

`sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh` runs, before the Storybook build of UI-WEB-33, `ui-web-embed.cjs check`: with `--elements ui-web-screenshots/elements.txt` in the merge request mode, with no `--elements` in the push mode and the release mode, and with `--release` in the release mode only (UI-WEB-164). A merge request run does not judge the instances of other elements (UI-WEB-163); the push and release runs do. A run that ends at once for lack of an element (UI-WEB-32) runs no check, and the other jobs of the layer run none.
The findings are in the job log; any build and `compare` run whatever `check` found, so one run reports both. A `check` status other than 0 or 1 (2 usage or config error, 3 UI-WEB-613) ends the job at once with it, before install and build; otherwise it exits 1 when either step exits 1 and 0 when both exit 0. A drift therefore fails the job in the same pipeline as the mismatch it explains, with a line that names the instance.

### UI-WEB-166 — The check adds no job and opens no page: it reads sample files inside the job, in its image
- **kind:** req
- **depends:** UI-LAY-8, UI-WEB-35, UI-WEB-49, UI-WEB-165, UI-WEB-184

The check reads the sample files and the palette (UI-WEB-184); it opens no page and starts no browser, so it adds nothing to the pages open at once (UI-LAY-8) and no render job to a pipeline. It runs in the image of the job (UI-WEB-35), after the version preflight (UI-WEB-49), installs nothing and needs no Storybook build, which is why it runs before the build (UI-WEB-165).
The job prints `ui-web-screenshots: phase embed-check <N>s`, N being the whole seconds the step took, informationally: the line changes no finding, no file and no exit code.

### UI-WEB-167 — The check is a step of the screenshot job and not a job of its own because the job already holds the image and the preflight
- **kind:** info
- **depends:** UI-WEB-49, UI-WEB-165, UI-WEB-166

A separate job would start a runner and pull the image again for a step that needs only the sample files, and would be one more job in every pipeline. Placed first in the job it fails the run before the install of the Storybook build, so a drift is reported without waiting for the build.

### UI-WEB-168 — The check belongs to the web layer, and the React Native layer has no check of its sample copies
- **kind:** info
- **depends:** UI-WEB-157, UI-WEB-161

`check` works on HTML samples, as `refresh` does (UI-WEB-157). A React Native sample is a hand-written `*.sample.tsx` file, so no job and no command of the React Native layer judges the embedded elements of a sample.

### UI-WEB-169 — `check` takes the `--only` option and the instance rules of `refresh`, refuses every other option of it, and writes nothing
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-154, UI-WEB-161, UI-WEB-162, UI-WEB-184

`--only` and the rules of what an instance is are those of UI-WEB-150. `--storybook` and `--adopt-state` are no options of either command (UI-WEB-184): each is exit 2 (UI-WEB-162).
The command writes no sample file, no scratch file in the repository and no baseline (UI-WEB-154), so a run leaves the working tree as it found it.

### UI-WEB-170 — The expansion `check` compares an instance with is the one `refresh` writes, and comes from the samples of the instance's element and those it embeds
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-155, UI-WEB-161, UI-WEB-177, UI-WEB-221

The expansion is the one function of `refresh` (UI-WEB-155, UI-WEB-177), so the output of `check` has no drift line exactly when a `refresh` with the same selection rewrites nothing.
It reads the sample being judged, the samples of the element of the instance that its states and their base state need (UI-WEB-221) and, through UI-WEB-177, the samples that one embeds, and no other file.

### UI-WEB-171 — `check` judges only an instance that names a state, and skips the others without a line
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-153, UI-WEB-159, UI-WEB-161, UI-WEB-162, UI-WEB-172

`check` judges only an instance that names a state (UI-WEB-152). An element tagged with `data-ds` that has no determinable state and is not an extension is skipped: it prints no line, in particular no `EMBED-NO-STATE` (UI-WEB-153), so an element with no `data-ds-state` makes no run fail, while the marked instances inside it, and inside an extension, are judged as any other; a whole file with none is UI-WEB-172.
An instance that names a state but has no usable sample is still a finding of UI-WEB-162, because it declared a state.

### UI-WEB-172 — `check` does not judge the instances of a sample file that contains no `data-ds-state`, and reports `EMBED-UNPARSABLE` only for one that does
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-162, UI-WEB-171, UI-WEB-370, UI-WEB-580

A sample file whose bytes contain no `data-ds-state` has none of its instances judged: no instance line and no `EMBED-UNPARSABLE` (UI-WEB-153), whatever its markup or its encoding, so a sample written without state marks makes no run fail for an instance. Its `data-ds-attr` declarations are judged by their own rule, that of UI-WEB-370, which looks for `data-ds-attr` and not for `data-ds-state`.
`EMBED-UNPARSABLE <file>` is printed only for a file that contains `data-ds-state` and cannot be parsed or read, as UI-WEB-153 says it is for `refresh`; the instances of that file are not judged.
The copies of a file with no `data-ds-state` are counted as UI-WEB-580 says; a file with no `data-ds-state` that would be `EMBED-UNPARSABLE` if it held one is counted in no number of the OK line.

### UI-WEB-580 — `check` counts as unmarked the copies of a sample file with no `data-ds-state`, and the OK line says how many of them are such
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-152, UI-WEB-159, UI-WEB-162, UI-WEB-163, UI-WEB-172

A copy in a sample file whose bytes contain no `data-ds-state` (UI-WEB-172) is counted in S of the OK line (UI-WEB-162) when it would be counted there if the file held one marked instance elsewhere: an element tagged `data-ds` that is not the own element (UI-WEB-152), a copy nested in another included, that is no extension (UI-WEB-159) and that `--only` and `--elements` select (UI-WEB-150, UI-WEB-163).
With at least one such copy the line reads `ui-web-embed: OK (<K> checked, <S> unmarked, of them <N> in <M> samples that hold no mark)`: N is the number of these copies, a part of S, and M the number of sample files that hold them. With none, the line is byte for byte that of UI-WEB-162.
The count adds no line for a file or a copy, an extension included, no finding and no change of the exit status.
