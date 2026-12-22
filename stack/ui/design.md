# UI Layer — Design-First Flow

How a screen goes from requirements to implementation Tasks, and what the Architect and the Designer each do in it. The palette format is `palette.md`; the Designer's own rules are its role contract.

`src/` and `design/` paths are read from the application root (`appRoot`).

<!-- id: flow -->
## 1. The flow

1. The screen's functional requirements are recorded as `docs/` facts by the Tech-Writer, like any feature. Where `stack/requirements` is selected, the Analyst writes them as `draft` in a `requirements` Task instead.
2. A Task of kind `design` goes to the Designer, who draws the mockup and the new or changed entities (the `design/` subfolder of each: its passport, stylesheet and samples, `palette.md#structure`) against those facts (where `stack/requirements` is selected, against those draft requirements) and iterates with the user through the merge request and the artifact.
3. Approval is the closing of the design Task. The design directory then holds the mockup folder, the baseline screenshots of the approved state and the output of `ui-estimate.cjs` for that mockup, produced without `--allow-untagged`; the `design/` subfolder of each new or changed entity holds its approved passport, stylesheet, samples and baselines (UI-STP-10, UI-STP-11).
4. Only then are the implementation Tasks cut (where `stack/requirements` is selected, after the owner's approval is recorded on the Issue and a `requirements` Task sets `approved`).

A feature is always an Issue; the design Task is one of its Tasks. A purely visual change of an existing element (restyling only; no change of states, events, text slots or screen behaviour) needs no facts and no implementation Tasks: it is a design Task alone. A change that defines or alters the states, events or text slots of an element, new or existing, or the behaviour of a screen, starts from the facts: the Designer stops and asks before drawing it. Before it adds an element, the Designer follows `palette.md#reuse`. Design comes first for every entity: its `design/` subfolder exists before its code, the merge gate fails code without it, and the release checkpoint treats a `design/` subfolder without code by UI-STR-11 and UI-STR-12.

<!-- id: routing -->
## 2. Routing a design Task (Architect)

* Label it `kind::design`; the route is Designer, then Reviewer. It has no Tech-Writer stage: the facts it draws against are written before it exists, and the Task itself adds and edits no fact.
* Name the facts it draws against in the Task. Where `stack/requirements` is selected, the facts it draws against are the draft requirements the Task names, written by the earlier `requirements` Task. A design Task whose work needs a new or changed fact is not a design Task: write the fact first.
* The files of a design Task (mockup, screenshots, estimate, palette and style files) are never listed as assets of a fact: the Designer commits them in its own commits, and the doc-first gate treats an asset as a fact file. `docs-facts check` fails an asset inside the design directory or the `design/` subfolder of an entity and names the fix (`stack/docs/docs-facts.md#assets`).
* Baselines change only in a design Task; the Designer fetches them from the CI job artifact and commits them into the `design/baselines/` of the entity (UI-STP-11).
* The user compares design options through the link of the artifact the Designer publishes. When the Designer reports it could not publish (a `Warning:` line with local file paths), show the user the files it named. Write no request for screenshots attached to the merge request or committed in it into a design Task.

<!-- id: cutting -->
## 3. Cutting implementation Tasks (Architect)

After the design Task is closed, run `ui-estimate.cjs` on the approved mockup (or read the committed output) and cut from its groups:

| estimate group | Task |
|---|---|
| new and extended palette elements (base elements and blocks) | palette element work, to the Designer |
| components | the Coder |
| translations | the Translator, where the project has one |
| wiring, screens and layouts | the Coder, from the mockup's layout |
| tests | QA |

The Designer cuts nothing. A layout the mockup does not show is a question to the Architect, not a Coder decision. Cut an implementation Task only for an entity whose `design/` subfolder the closed design Task delivered (UI-STR-11); cut by level, so that a base element, a block, a screen and a layout are separate units of work (UI-STR-1).

<!-- id: mockup -->
## 4. The Designer's tools and config (Designer)

* Palette impact estimate: `node .claude/stack/ui/tooling/ui-estimate.cjs <mockup> [--json] [--allow-untagged]`. Pseudo-locale toggle: copy `.claude/stack/ui/tooling/ui-pseudo-locale.js` into the mockup folder and include it with `<script src="ui-pseudo-locale.js"></script>`. Linkage check: `node .claude/stack/ui/tooling/ui-linkage.cjs check`.
* The write boundary reads `.claude/ui-design.json`, every key optional; an absent file means the defaults. The `design/` subfolder of every entity folder is writable too, wherever the entity folders lie and even when no `styleLayer` entry covers it (UI-DSG-5, UI-DSG-6). No key of `.claude/ui-linkage.json` is read by the boundary.
* The screen layout is delivered twice: drawn in the mockup, and written as the screen stylesheet in the `design/` subfolder of the screen folder (UI-STP-10). Like the stylesheet of a block and of a layout it holds layout properties and token values only (UI-DSG-40). A screen has no text or control of its own and a palette element names no screen (`screens.md#screens`).

| key | type | default | meaning |
|---|---|---|---|
| `styleLayer` | array of strings | none | application-root-relative files or directories of the style layer |
| `designDir` | string | `design` | application-root-relative directory of mockups, estimates and baselines |

An unreadable file, an unknown key or a value of the wrong type makes the hook refuse every write.

<!-- id: review-diff -->
## 5. Reviewing a design merge request (Reviewer)

The checklist below is the whole review of a `kind::design` merge request; it adds no verdict, label or step of its own, and the merge gate asks no `review::no-behaviour-change` of it. Go through every item. Item 15 alone also applies to any other merge request whose diff adds or changes a sample or a story of a base element, or a story of a block, a code merge request included; items 1 to 14 bind a `kind::design` merge request only.

1. **Write set.** The hook does not judge a write made by a shell command, so the diff is the check: every path the merge request touches lies inside the Designer's allowed write set, that is the style layer and the design directory from `.claude/ui-design.json` and the `design/` subfolder of every entity folder (UI-DSG-6, section 4). A path outside that set is a finding, whatever it contains.
2. **State matrix.** The mockup shows the state matrix complete: the states of each element, the empty, loading and error cases, overflow of long content, the variants for each permission level, each locale of the project (the pseudo-locale included) and each breakpoint of the project. A missing cell is a failed item.
3. **Operability.** Each interaction the Task's requirements name is operable in the mockup, in addition to the static state matrix: a toggle, the locale switch, an appearing field error or form notice, a loading and a result state, an opening popup or dialog. An interaction that cannot be triggered in the mockup is a failed item.
4. **Tokens.** Every colour, size, spacing and font in a style is a design token; a raw value is a failed item.
5. **Accessibility.** Check each accessibility rule in every state of the state matrix, not in one state or one palette only: contrast meets WCAG AA in every state and in each palette of the project; every interactive element can be reached and used with the keyboard alone, in a logical order; focus is visible in every state that can take it. A rule that fails in any state or palette is a failed item. The bar the rules come from is `accessibility.md#wcag-aa`.
6. **Element tags.** Every mockup element that is an instance of a palette element carries `data-ds`.
7. **Estimate.** The output of `ui-estimate.cjs` for the mockup is committed in the design directory and is current: it was produced from the mockup as it stands in the diff, without `--allow-untagged`, so it carries no `UNTAGGED` entry.
8. **Screen coverage.** The mockup covers every screen fact the Task names.
9. **Version linkage.** Each element version bump in the diff is accompanied by the result of the linkage check (`ui-linkage.cjs check`) in the merge request. The review accepts the `DEBT` lines that a bump introduces (a component still declaring the older version is the catch-up work of a later Task) and likewise the `DEBT-MISMATCH` and `DEBT-MISSING-STORY` lines that the screenshot and accessibility runs of the merge request print for those components, counting none of them as a failed item; any other line of the check (`STALE`, `NEWER`, `UNKNOWN`, `NEAR-MISS`, `MALFORMED`) is a failed item.
10. **Baselines.** A baseline screenshot changes only in the design Task, and the changed files are the ones the CI job published as its job artifact, not a screenshot rendered on the Designer's machine. A file equal to a proposed baseline in the artifact of the on-demand job `ui-web-screenshots-ondemand` counts as one from the artifact of `ui-web-screenshots`: the layer image renders both from the Designer's sample. A baseline changed in a Task of another kind, or differing from the artifact, is a failed item.
11. **Stability.** The mockup keeps A1 of `interface.md#a1-stability` in every cell of the state matrix, that is every state, every locale and every breakpoint: no change of state or locale, appearing message or appearing indicator changes an element's width or moves a container, space for what can appear is reserved (a message about an element takes the place of the text already shown for that element and adds no space beside or below it; each element has one reserved slot, sized for the longest single thing it can show, never for the sum of the things it can show; messages are written to fit the slot, and the slot does not grow to fit them), and the screens of one flow share one frame in every locale. A2 to A8 are orientation for the Designer and are not review items.
12. **Screen-agnostic elements.** A new or renamed palette element whose ID or spec names a screen, or whose only purpose is one screen's layout or state, is a failed item (`screens.md#screens`); the finding is resolved by one of the two outcomes of UI-DSG-47.
13. **Reuse.** Every new palette element in the diff names the closest existing elements and the reason none of them fits (a variant, a size, a state, or an element extending one of them), in the merge request description or the spec (`palette.md#reuse`). A new element without it, or one whose reason the `SIMILAR` lines of the committed estimate plainly contradict, is a failed item.
14. **Duplicates.** A new block that duplicates an existing one (identical, not merely similar with different data or context, UI-STR-4), and a new state or variant that differs from another of the same entity only in its sample data, or that is named by its data and not its look outside the exception of UI-STR-14 (UI-STR-13), is a failed item.
15. **Base samples and stories.** A sample or a story of a base element in the diff shows generic realistic content, never the data of one block that uses it (UI-DSG-48), and its visible text carries no domain word of the product (UI-DSG-50); a story of a block in the diff is not a state of a base the block is built from (UI-DSG-49). Held by review alone (UI-DSG-51).

A failed item is an ordinary inline finding of the merge request, reported and cleared like any other review finding.

<!-- id: look-acceptance -->
## 6. Showing the owner a look change (Architect)

* Applies to a merge request whose diff adds, changes or deletes a baseline, and to a Task that changes the look of an element, a screen or a layout.
* Before such a merge request merges, give the owner the link to the changes page of its board (the page `ui-board.cjs build --changes` writes, the `index.html` of the build) and ask for a verdict. The page shows each changed entity and every screen and layout that uses it, as a before and an after frame.
* Never show the owner an element alone, a cropped region or PNG baseline files as the thing to approve, and never a picture you cut out or attached in place of the page.
* Record "look accepted" with `mr_look_accept` only after the owner's explicit ok for that merge request in the session. A later commit that changes a baseline makes the record stale: show the page again and record again only after a new ok.
* Never record it on your own judgment, on a role's hand-off or on a green pipeline. The gate checks that a current record by the Architect exists, not that the owner looked, so this rule is what the acceptance rests on.
* A dispatch prompt may tell the Designer to commit the baselines the CI artifact proposes. That commit is not the acceptance and does not replace showing the board.
