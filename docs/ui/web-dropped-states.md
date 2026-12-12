### UI-WEB-440 — The screenshot check enumerates no state for a state an element drops: no sample, baseline or story is expected for it, and a story that names it is `UNDECLARED-STATE`
- **kind:** req
- **depends:** UI-PAL-22, UI-PAL-24, UI-WEB-18, UI-WEB-29, UI-WEB-30, UI-WEB-99, UI-WEB-125, UI-WEB-272

A state that an element drops with `dropStates` (UI-PAL-22) is not one of its resolved states, so `compare` enumerates nothing for it (UI-WEB-29, UI-WEB-99): it prints no `MISSING-SAMPLE`, `MISSING-BASELINE` or `MISSING-STORY` for it, renders no sample and compares no image of it, and a component of the element needs no state story of it (UI-WEB-18). The state that an element extending the dropping one declares again is an ordinary own state of that element and is enumerated as any other (UI-PAL-22).
A story whose `state` names a dropped state is `UNDECLARED-STATE` (UI-WEB-125), because the states declared for the element are its resolved ones; a combination story that names it is judged by UI-WEB-272 in the same way, compared with nothing and composed for nothing.

### UI-WEB-441 — An instance naming a state its element drops is `EMBED-UNKNOWN-STATE`, and `EMBED-STATE-INDISTINCT` pairs no dropped state
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-22, UI-PAL-24, UI-WEB-153, UI-WEB-181, UI-WEB-218, UI-WEB-390

A `data-ds-state` that names a state which the element drops (UI-PAL-22), alone or in a combination, names a state that the element does not declare (UI-PAL-6, UI-WEB-218), so it is refused with the finding the layer already gives for that case, `EMBED-UNKNOWN-STATE <file>:<line> <ID> <state>` of UI-WEB-181, which names the element and the state. No finding of its own exists for a dropped state, and the instance is left untouched as UI-WEB-153 says.
`check` pairs only the resolved states of an element (UI-WEB-390), so a dropped state is in no pair and no `EMBED-STATE-INDISTINCT` names it; the samples that `refresh` and `convert` read for the element are those of its resolved states, so the sample that the element it extends names for a dropped state is read for that element only.
