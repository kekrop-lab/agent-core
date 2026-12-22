### UI-DSG-52 — During a design Task the Designer takes baselines with `ui_screenshots_run`, and the full merge request pipeline is the verifier
- **kind:** req
- **depends:** UI-DSG-20, UI-DSG-21, UI-WEB-33, UI-WEB-141, MCP-PIPE-11, MCP-PIPE-14

The Designer's instructions tell it to take baselines during a Task in this loop: push the branch, run `ui_screenshots_run` with the IDs of the elements it changed, wait for the pipeline as the tool's result says, fetch the artifact with `job_artifact_get`, and commit the proposed baselines `<ID>/<state>.png` unchanged as `design/baselines/<state>.png`; repeat for each iteration.
It never waits for a full pipeline to get a baseline and never renders one locally (UI-DSG-20). The full merge request pipeline of the Task, whose `ui-web-screenshots` job is blocking (UI-WEB-33), is the verifier, and the Designer hands off when it is green.

### UI-DSG-53 — The Designer names only the elements it changed in the Task
- **kind:** req
- **depends:** UI-DSG-52, UI-DSG-135, MCP-PIPE-13

The IDs the Designer names are those whose sample, passport or stylesheet it changed in the Task, and the new elements; the one exception is the element in doubt of UI-DSG-135. A run for the whole palette is the job of the full merge request pipeline and is never the Designer's request.
An element that the pushed branch head does not hold is refused by the tool (MCP-PIPE-13), so the Designer pushes before it runs the tool.

### UI-DSG-54 — The on-demand run is no merge check and no review evidence
- **kind:** info
- **depends:** UI-DSG-52, UI-WEB-33, UI-WEB-34, UI-WEB-38, UI-WEB-141

A green or a red on-demand pipeline decides nothing about a merge: only the pipelines of UI-WEB-33 and UI-WEB-34 do. A `MISMATCH` of a story that the on-demand job prints is cleared by changing the component, never by replacing a baseline (UI-WEB-38).

### UI-DSG-55 — The checklist accepts a baseline equal to a proposed baseline of the on-demand job as one of the full job
- **kind:** req
- **depends:** UI-DSG-27, UI-WEB-141

The check of UI-DSG-27 that the changed baseline files are those the CI job published accepts a file equal to a proposed baseline in the artifact of the job `ui-web-screenshots-ondemand` as it accepts one from the artifact of `ui-web-screenshots`, because the layer image produces both from the Designer's sample. A baseline equal to neither is a failed item as UI-DSG-27 says.

### UI-DSG-135 — The web layer's text says that in a doubt a second `ui_screenshots_run` on the same head checks whether a baseline is stable
- **kind:** req
- **depends:** UI-DSG-52, UI-DSG-53, UI-WEB-28, UI-WEB-137, UI-WEB-139, MCP-PIPE-11, MCP-PIPE-14

The Designer's instructions of the web layer say that the check is no step before every baseline commit. It is for a doubt: a run reported a difference on an element whose sample and story did not change.
Then, with nothing pushed in between, the Designer calls `ui_screenshots_run` with `ref` and that element, which starts a new pipeline; `pipelineId` alone renders nothing anew.
Equal bytes of the element's images in both artifacts prove a stable image. Different bytes alone do not prove an unstable one: the tolerance of the job (UI-WEB-28) decides, so a second run that reports no difference for the element is stable too. Otherwise it is not confirmed stable: the Designer reports it.

### UI-DSG-136 — A repeated on-demand run covers only the named elements, rendered by the on-demand job
- **kind:** info
- **depends:** UI-DSG-54, UI-DSG-135, UI-WEB-29, UI-WEB-137, UI-WEB-139, UI-WEB-282

A second run is a new job: it installs, builds Storybook and renders again the samples and the state stories of the named elements. The instructions claim no more than that. It says nothing about an element that was not named, or about the baselines of screens and layouts (UI-WEB-282), which the on-demand job does not render. Two equal runs do not prove that every later run gives the same images, and they are no merge check (UI-DSG-54).

### UI-DSG-137 — The web layer's text says that a baseline of an element the Task does not change is never committed to get past an unstable run
- **kind:** req
- **depends:** UI-DSG-21, UI-DSG-53, UI-DSG-135

The Designer's instructions of the web layer say that a baseline of an element the Task does not change is never committed to get past an unstable run; the Designer reports the unstable element instead.
