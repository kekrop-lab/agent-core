### UI-DSG-1 — The Designer is a role of the `stack/ui` layer and draws screens and palette elements
- **kind:** info
- **depends:** UI-LAY-1, UI-LAY-2

The Designer is shipped by `stack/ui`, not by the core: a project that does not select the layer has no Designer. It draws a screen as a mockup against the requirements recorded as facts, and it owns the palette element specs, the style layer and the screen layout.
It never writes component logic; the Coder never writes styles.

### UI-DSG-2 — The layer manifest declares the Designer as a role entry with a skill, an agent, a patterns template and a hook
- **kind:** req
- **depends:** VEN-ROLE-1, VEN-ROLE-3, VEN-ROLE-7, UI-DSG-1

`stack/ui/layer.json` has a `roles` entry named `designer` with all of `skill`, `agent`, `patterns` and `hook`, each naming a file of the layer; the agent file carries the hook entry and nothing of the hook is wired in settings. A project that selects `stack/ui` gets the Designer's skill, agent definition and `project_patterns.md` template installed where a core role's are; a project that does not select it gets none of them.
The template leaves the project specifics (target platforms, brand, locales, breakpoints) as placeholders for the consumer's own `project_patterns.md`; the layer fixes none of them.

### UI-DSG-3 — The Designer's MCP tool set is the Tech-Writer's plus the reading of a CI job artifact and the on-demand screenshot run
- **kind:** req
- **depends:** MCP-ID-8, MCP-LROLE-1, MCP-LROLE-2, MCP-LROLE-16, MCP-PIPE-11, UI-DSG-2, UI-DSG-30

The `tools` declaration of the entry is `{"like": "tech-writer", "add": ["ui_screenshots_run"]}`: the Designer holds every write tool the policy grants the Tech-Writer, the read tools of every role and `ui_screenshots_run` (MCP-PIPE-11). It holds `job_artifact_get`, which every role's read tools include, so the entry needs no `add` for it.
It holds no tool reserved to the Architect and no other write tool the Tech-Writer lacks. The set follows the policy by reference: a tool the policy grants the Tech-Writer is granted to the Designer without editing the manifest.
The harness tool `Artifact` of UI-DSG-30 is not a tool of this set: it belongs to no GitLab MCP server, so the single `mcp__mcp-gitlab-designer` prefix of MCP-ID-8 and MCP-LROLE-16 stays the only MCP grant.

### UI-DSG-4 — The Designer stamps the banner `[Claude Log | Designer]` through the manifesto's Silent Mode rule
- **kind:** req
- **depends:** MCP-LROLE-17, UI-DSG-2

The banner name of the role `designer` is `Designer`, so the role stamps exactly `[Claude Log | Designer]` once on receiving a task, as the manifesto's Silent Mode rule requires of every role, and the one-session-one-role gate recognises that spelling. Its skill carries no banner line of its own.

### UI-DSG-5 — The write-boundary hook reads its paths from `.claude/ui-design.json`
- **kind:** req
- **depends:** UI-DSG-2, UI-STR-8

The file has two optional keys: `styleLayer`, an array of repo-relative paths (a file, or a directory that covers everything below it) naming the style layer, default none; and `designDir`, one repo-relative directory, default `design`.
The `design/` subfolder of every entity folder is allowed too (UI-STR-8), so the passports, the entity stylesheets, the samples and the baselines stay writable wherever the entity folders lie, even when no `styleLayer` entry or `designDir` covers them. An absent file means the defaults. An unreadable file, an unknown key, a value of the wrong type, or a configured path that equals the repo root (`.`), is absolute or escapes the repo, makes the hook refuse every write, with a message naming the file and the key: a boundary that opens on a configuration error is no boundary.

### UI-DSG-6 — The hook allows a write only inside the style layer, the design directory, the `design/` subfolder of an entity folder or the temporary directory
- **kind:** req
- **depends:** UI-DSG-5, UI-DSG-35, UI-DSG-132, UI-STR-8, UI-STR-11, UI-ENT-2

For a call of a file-writing tool made by the Designer, the hook allows the call when its target resolves inside one of the allowed paths of the configuration (a path equal to an allowed file, or below an allowed directory) or inside the `design/` subfolder of an entity folder (UI-STR-8). An entity folder is recognised by the path alone, by the shapes of UI-ENT-2 (a `_support` folder of a group or a domain, and everything below it, is no entity folder), and needs no passport yet, so the first file of a new entity (UI-STR-11) is writable. A path is resolved against the project root, case-insensitively, with `..` segments and symlinks followed.
The project root is the one defined by UI-DSG-35.
A target in the temporary directory is allowed too, on the terms of UI-DSG-132. A component source file, a test, a script, a document or any other path outside the allowed set is not allowed.

### UI-DSG-7 — The hook refuses every other write with a message naming the path and the allowed set
- **kind:** req
- **depends:** UI-DSG-6, UI-DSG-132

A call whose target is outside the allowed set, or whose target the hook cannot resolve to a real ancestor, is denied before the tool runs. The message names the refused path, the allowed paths and the temporary directory allowance (UI-DSG-132), and says that component logic belongs to the Coder.
A call by a tool outside the file-writing tools its matcher names, or with an unexpected payload, is not judged.

### UI-DSG-8 — The hook is wired in the Designer agent definition and binds the Designer subagent alone
- **kind:** req
- **depends:** VEN-ROLE-8, VEN-ROLE-19, VEN-ROLE-20, VEN-ROLE-21, UI-DSG-2, UI-DSG-6

The hook is the single `hooks.PreToolUse` entry in the frontmatter of the layer's Designer agent file, written in block style, with the matcher `Write|Edit|MultiEdit|NotebookEdit`; nothing of it is wired in `.claude/settings.json`. Claude Code runs it only while the Designer subagent is active, so a write by the main session or by another role is never seen by it.
The entry runs only in a workspace that has accepted the Claude Code workspace trust dialog; without that acceptance the boundary is not enforced.

### UI-DSG-9 — The hook judges the file-writing tools only, so a shell command is not fenced
- **kind:** info
- **depends:** UI-DSG-6

The hook covers the calls of the file-writing tools its matcher names (Write, Edit, MultiEdit and NotebookEdit) and nothing else. A write made by a shell command the Designer runs, such as the render command or git, is not judged by it and not blocked; the role's rule forbids such a write outside the allowed set, and a Reviewer check of the merge request's diff catches it.

### UI-DSG-10 — The layer declares the kind `design` with the route Designer then Reviewer
- **kind:** req
- **depends:** VEN-KIND-1, VEN-KIND-2, VEN-KIND-3, UI-DSG-2

The `kinds` key of `stack/ui/layer.json` has an entry named `design` with a `description` for its label, `follows` set to `chore`, and the `route` `["designer", "reviewer"]`. A project that selects `stack/ui` can label a Task `kind::design`; one that does not select it cannot.
The route has no Tech-Writer stage: the requirements a design Task draws against are facts written before it exists.

### UI-DSG-11 — The kind `design` follows `chore`, because a design Task adds and edits no fact
- **kind:** req
- **depends:** VEN-KIND-4, UI-DSG-10

A design Task produces a mockup, screenshots, an estimate and palette and style files, none of which is a requirement. By the rule that a layer kind which produces no fact follows `chore`, its `follows` is `chore`: the doc-first legs treat it as a chore, with no Facts field, no new fact and no edit of an existing fact. The merge gate does not ask it for `review::no-behaviour-change`.
A Task whose design work needs a new or changed fact is not a design Task: the fact is written first, in the feature or change work that asks for it.

### UI-DSG-12 — The files of a design Task are never fact assets
- **kind:** info
- **depends:** UI-DSG-11, UI-DSG-36

A chore may change a fact file or an asset file of a fact only in a Tech-Writer commit. The mockup, the screenshots and the estimate are therefore not listed in the `assets` of any fact, so that the Designer commits them in its own commits.
With `stack/ui` selected, `docs-facts check` enforces this for the design directory and the `design/` subfolders of the entities (UI-DSG-36).

### UI-DSG-13 — The design-first flow starts from requirements recorded as facts and ends at approval
- **kind:** info
- **depends:** UI-DSG-10, UI-DSG-11

In a project that does not select `stack/requirements`:
1. The Tech-Writer records the screen's functional requirements as facts, like any feature.
2. A design Task (`kind::design`) goes to the Designer, who draws the mockup and the new or changed palette elements against those facts, and iterates with the user through the merge request and the approval viewer.
3. Approval is the closing of the design Task.
4. Only then are implementation Tasks cut.
A feature is always an Issue; the design Task is one of its Tasks.

### UI-DSG-34 — In a project that selects `stack/requirements` the Analyst's drafts replace the Tech-Writer's facts as what the design draws against
- **kind:** info
- **depends:** UI-DSG-13, REQ-LIFE-3, REQ-LIFE-4, REQ-LIFE-6, REQ-LIFE-7, REQ-LIFE-8

The flow of UI-DSG-13 then runs in this sequence:
1. The Analyst writes the requirements as `draft` in a `requirements` Task (REQ-LIFE-3); the Tech-Writer does not.
2. A design Task draws against those draft requirements (REQ-LIFE-6); its outcome is accept, rework or reject (REQ-LIFE-4).
3. The owner's approval is recorded on the Issue and a `requirements` Task sets `approved` (REQ-LIFE-7).
4. Implementation Tasks follow (REQ-LIFE-8).

### UI-DSG-14 — The repository keeps the mockup, the screenshots of the approved state and the palette impact estimate
- **kind:** info
- **depends:** UI-MCK-1, UI-EST-1, UI-EST-9, UI-DSG-13

When the design Task is closed, the design directory holds the mockup folder, the baseline screenshots of the approved state and the output of `ui-estimate.cjs` for that mockup, produced without `--allow-untagged`, so it carries no `UNTAGGED` entry (UI-EST-9). The repository files are the record; the approval viewer is not.

### UI-DSG-15 — The Architect cuts the implementation Tasks from the estimate
- **kind:** info
- **depends:** UI-EST-1, UI-DSG-14

From the estimate's groups the Architect cuts: palette element work for the new and extended elements (Designer), components (Coder), translations (Translator), wiring and screens (Coder) and tests (QA). The Designer cuts nothing and starts no implementation Task.
The cutting and the routing of `kind::design` are carried to the Architect by rows of the layer's `index.md`.

### UI-DSG-16 — A purely visual change of an existing element is a design Task alone
- **kind:** info
- **depends:** UI-DSG-11, UI-DSG-13

A change that only restyles an existing palette element needs no requirements facts and no implementation Tasks: the Designer changes the element and the style layer in one design Task, and the Task's closing is its approval.
A change that defines or alters the states, events or text slots of an element, a new one or an existing one, or the behaviour of a screen, is not purely visual and starts from the facts: the Designer stops and asks before it draws or changes them, because what a control does must be documented first.

### UI-DSG-17 — Screen layout belongs to the Designer and is delivered in the mockup and as the screen stylesheet
- **kind:** info
- **depends:** UI-LAY-2, UI-DSG-1, UI-DSG-40, UI-STP-10

How the elements of a screen are arranged is drawn by the Designer in the mockup and delivered by the Designer as the stylesheet of the screen, in the `design/` subfolder of the screen folder (UI-STP-10). The Coder implements the layout from the mockup and the screen stylesheet and writes no style of its own; a layout the mockup does not show is a question to the Architect, not a Coder decision.

### UI-DSG-38 — A screen is the state logic and the layout of what a route opens, and has no text or control of its own
- **kind:** info
- **depends:** UI-DSG-17, UI-DSG-39, UI-IFC-1, UI-STR-5

A screen is what a route opens. It owns the state logic (what to show when) and layout-only markup, built from the allowed containers of its platform layer; this fact names the principle and the platform layers state the lists of allowed containers.
A screen is built only from blocks (UI-STR-5). It has no text of its own, not even a plain paragraph, and no heading, paragraph, button, input or icon of its own: every such thing comes from a block, and text reaches it through the text slots of the elements the block is built from.
The Coder's text of these rules is the topic file `stack/ui/screens.md`, which `stack/ui/index.md` routes to the Coder in a row for the role `coder`, read when implementing a screen. It is a file of its own, not a section of `interface.md` (UI-IFC-1). The Designer reads the rules in `design.md`.

### UI-DSG-39 — A palette element is screen-agnostic
- **kind:** info
- **depends:** UI-DSG-38

No screen is named in the ID or the spec of a palette element, and the element could stand on another screen. The Coder reads this rule in `stack/ui/screens.md` (UI-DSG-38), the Designer in `design.md`.

### UI-DSG-40 — The stylesheet of a block, a screen or a layout is owned by the Designer and has layout properties and token values only
- **kind:** req
- **depends:** UI-DSG-5, UI-DSG-17, UI-DSG-38, UI-STR-4, UI-STP-10

A block, a screen and a layout have no look of their own (UI-STR-4): the stylesheet of each lies in the `design/` subfolder of its entity folder (UI-STP-10) and has layout properties only and token values only. The check of this is enforced per platform by the platform layers. The stylesheet of a base element paints and is not limited this way.
The Designer owns these stylesheets: the write boundary of the Designer includes every `design/` subfolder (UI-DSG-5).

### UI-DSG-41 — A design review checks that no new or renamed element is bound to one screen
- **kind:** req
- **depends:** UI-DSG-24, UI-DSG-39

The checklist (UI-DSG-24) has the item: a new or renamed element whose ID or spec names a screen, or whose only purpose is one screen's layout or state, is a failed item.

### UI-DSG-47 — A new or renamed element whose ID or spec names a screen gets one of two outcomes at design review: a block named by meaning, or a base element renamed by its look
- **kind:** req
- **depends:** UI-DSG-41, UI-STR-2, UI-STR-4

The element UI-DSG-41 fails is resolved by what it does:
1. It composes other palette entities: it is a block (UI-STR-4) of its feature or domain, named by its meaning without the screen. `ItemPagePanel` becomes the block `ItemPanel`.
2. It only paints and composes nothing: it is a base element (UI-STR-2) renamed by its look. `LoginScreenHeader` becomes `Heading` with the variant `large`.

### UI-DSG-42 — Before adding a palette element the Designer names the closest existing elements and says why none of them fits
- **kind:** req
- **depends:** UI-PAL-10, UI-DSG-1, UI-DSG-14, UI-EST-33, UI-EST-35, UI-EST-37

Before the Designer adds an element to the palette it names the closest existing palette elements and states why a new variant, size or state of one of them, or an element that extends one of them with `extends` (UI-PAL-10), does not fit.
The `SIMILAR` lines of the palette impact estimate (UI-EST-33; `SIMILAR <newID> no data: <reason>` when the draft spec of the new element is missing or invalid, UI-EST-37) are the starting list, not the whole search; the draft spec they need is the one of UI-EST-35.
The reason is recorded in the description of the merge request or in the spec of the new element.

### UI-DSG-43 — Before adding a palette component the Coder checks whether an existing component does the job, and a component of a derived element may inherit the component of its base
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-DSG-42

Before the Coder adds a component for a palette element it checks whether an existing component does the job: a variant of it, or a component that extends it. A component of a derived element (UI-PAL-10) may inherit the component of its base element, for example a number field component extending a base input component.
When the Coder adds a new component instead, it records in the description of the merge request why no existing component fits, as UI-DSG-42 requires of the Designer for an element.

### UI-DSG-44 — Styling common to the whole application goes in the tokens and the global base stylesheets, and styling shared by several elements goes in a base element
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-WEB-73, UI-STR-15, UI-STR-4

What is common to the whole application belongs in the design tokens and the global base stylesheets (UI-WEB-73). What several elements share is a base element, which another base element extends with `extends` (UI-PAL-10, within one level, UI-STR-15) and so inherits its styles (UI-PAL-11), or which several blocks use as a part (UI-STR-4); a rule copied into the stylesheets of several elements is not the way.

### UI-DSG-94 — The Designer's instructions say when a derived element drops an inherited state with `dropStates`, and that it is no way to silence a finding
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-22, UI-PAL-27, UI-DSG-95, UI-WEB-99, UI-WEB-390

The text the Designer gets tells that a derived element (`extends`, UI-PAL-10) lists in `dropStates` (UI-PAL-22) the inherited states that it genuinely does not have, a state of an interaction or a look that its component never renders, so that it neither needs a sample for it (`MISSING-SAMPLE`, UI-WEB-99) nor has to make it differ from another state (`EMBED-STATE-INDISTINCT`, UI-WEB-390).
A dropped state is gone from the element and from every element that extends it, unless a further element declares a state of that name again as an own state with its own sample (UI-PAL-27). What the key must never be used for, and what makes it malformed, is told by UI-DSG-95.

### UI-DSG-95 — The Designer's instructions say that `dropStates` is no way to silence a finding for a look the element has, and which names make it malformed
- **kind:** req
- **depends:** UI-PAL-23, UI-DSG-80, UI-DSG-94, UI-WEB-441

The text the Designer gets tells that `dropStates` is never a way to silence a finding for a look the element does have: such a state gets a sample of its own, and two states that cannot be told apart are made to differ at a place no instance owns (UI-DSG-80).
It also tells that the key is allowed only with `extends`, lists each name once, and never names `default`, the base state, a state the base does not resolve or a state the element declares itself (UI-PAL-23), and that an instance naming a dropped state is `EMBED-UNKNOWN-STATE` (UI-WEB-441).

### UI-DSG-18 — The mockup covers a state matrix, is interactive and uses tokens only
- **kind:** info
- **depends:** UI-MCK-1, UI-DSG-1

The Designer shows, for every screen and element it draws, the states of the element, the empty, loading and error cases, overflow of long content, the variants for each permission level, each locale of the project (the pseudo-locale included) and each breakpoint of the project.
The matrix is drawn as static frames, so that every state is reachable as a frame for the screenshot baselines; that duty stays.
In addition the mockup is interactive: every interaction the Task's requirements name (a toggle such as a password-visibility eye, the locale switch, a field error or a form notice appearing, a loading and a result state, a popup or a dialog opening) can be triggered in the mockup itself, so the owner can check by hand how the layout behaves. It works both in the published artifact and when the folder is opened from `file://`, by the quick script and the inline data that UI-MCK-1 allows.
Every colour, size, spacing and font in a style is a design token; a raw value is not used.

### UI-DSG-19 — The Designer designs for accessibility
- **kind:** info
- **depends:** UI-A11Y-2, UI-DSG-18

Text and controls meet WCAG AA contrast in every state and in each palette of the project; every interactive element can be reached and used with the keyboard alone, in a logical order; focus is visible in every state that can take it.
The source of this bar is `stack/ui/accessibility.md` (UI-A11Y-2); the mockup is drawn to it.

### UI-DSG-20 — The Designer must render and view its own screenshots before it hands off
- **kind:** info
- **depends:** UI-DSG-18

The self-check is mandatory: the Designer renders its mockup with the platform layer's render command, looks at the resulting screenshots of every cell of the state matrix, fixes what is wrong and only then hands off. A handoff without that check is incomplete.
These local screenshots are for the check only and are never committed as baselines.

### UI-DSG-21 — Baselines change only in a design Task, are produced by CI and are committed by the Designer
- **kind:** info
- **depends:** UI-DSG-14, UI-DSG-20

A baseline screenshot is produced in the CI image, because a pixel-exact comparison across machines is impossible. A CI job publishes the new screenshots as a job artifact; the Designer fetches them with `job_artifact_get` and commits them in its design Task. No bot pushes, and no other Task kind changes a baseline.

### UI-DSG-22 — Approval is viewed in a Claude artifact the Designer publishes, with no CI preview hosting
- **kind:** info
- **depends:** UI-MCK-3, UI-DSG-13, UI-DSG-30, UI-DSG-31, UI-DSG-32

For approval the Designer publishes the mockup as a Claude artifact, so that it opens on a phone and on a desktop: the entry HTML is the page, and every file the published pages reference (scripts, stylesheets, fonts, images, the mockup's further pages) goes through the `files` of the `Artifact` tool at the same relative path, with nothing pasted inline (UI-MCK-3). It publishes it with its own `Artifact` tool (UI-DSG-30), once per design Task (UI-DSG-31). The artifact is only a viewer of the repository files.
Where the tool is absent or the publish fails, the hand-off carries the local files instead (UI-DSG-32).
The pipeline hosts no per-merge-request preview of a mockup.

### UI-DSG-30 — The Designer's agent definition grants the harness tool `Artifact` besides its own MCP server
- **kind:** req
- **depends:** MCP-ID-8, MCP-LROLE-16, UI-DSG-2, UI-DSG-22

The `tools:` line of the Designer's agent file names `Artifact` and exactly one `mcp__mcp-gitlab-` prefix, `mcp__mcp-gitlab-designer`. `Artifact` is a tool of the Claude Code harness, not of a GitLab MCP server, so MCP-ID-8 and MCP-LROLE-16 keep their meaning.
The Designer publishes without calling the Skill tool: the page contract the `Artifact` tool's own description carries is enough.

### UI-DSG-31 — One artifact per design Task, republished to the same URL in every further round
- **kind:** req
- **depends:** UI-DSG-22, UI-DSG-30

The first round of a design Task publishes the mockup as an artifact. Each further round of the same Task republishes to the same URL, so the URL gets a new version and never a second artifact.
The Designer records the URL in the description of the Task's merge request, where the next round finds it, and gives the URL in its final message.

### UI-DSG-32 — Without the `Artifact` tool or on a failed publish, the Designer hands back local paths with a `Warning:` line and commits nothing extra
- **kind:** req
- **depends:** UI-DSG-21, UI-DSG-22, UI-DSG-30

When the `Artifact` tool is absent or the publish fails, the Designer still completes the hand-off and commits nothing extra. Its final message carries a `Warning:` line naming the failure, with the error verbatim when there is one, and the absolute paths of the mockup's entry HTML file and of the rendered screenshots.
The rendered screenshots stay outside the repository or in a git-ignored directory. A screenshot is committed only as an approved-state baseline fetched from the CI job artifact (UI-DSG-21).

### UI-DSG-33 — The Architect is told how option comparison reaches the user: the artifact link, or the local files the Designer named
- **kind:** req
- **depends:** UI-DSG-13, UI-DSG-22, UI-DSG-32

The routing text of `kind::design` tells the Architect that the user compares design options through the Designer's artifact link, or, on the fallback of UI-DSG-32, by the Architect showing the local files the Designer named.
A design Task's text never asks for screenshots attached to the merge request or committed in it.

### UI-DSG-37 — After every publish the Designer lists the published files and confirms every relative reference resolves to one
- **kind:** req
- **depends:** UI-MCK-3, UI-DSG-20, UI-DSG-22, UI-DSG-31, UI-WEB-21

After every publish, the first and every republish, the Designer lists the artifact's published files (the `Artifact` list with scope `files`) and confirms that every relative reference in every published HTML and CSS file resolves to a published file: a script `src`, a stylesheet `href`, a CSS `url()`, an image `src` and a link between the mockup's pages. A reference that does not resolve is fixed and the artifact republished before the hand-off.
The Designer has no browser on the published page, so this checks the completeness of what was published, not rendered behaviour; rendered behaviour stays with the local self-check (UI-WEB-21).

### UI-DSG-23 — The Architect's additions are rows of the layer's index for the architect role, never core text
- **kind:** req
- **depends:** VEN-ROLE-17, UI-DSG-15, UI-DSG-2, UI-SCB-5

`stack/ui/index.md` carries rows for the role `architect`, on-demand, that route the Architect to the text on cutting implementation Tasks from an estimate and on routing a `kind::design` Task, and a row on showing the owner the board before a look-changing merge request merges (UI-SCB-5), and rows for the role `designer` that route it to the palette and mockup contracts.
No core file is edited for them, so a project without the layer reads none of them.

### UI-DSG-24 — One reviewer row of the layer's index routes a design merge request to the design checklist, which keeps the write-set check
- **kind:** req
- **depends:** VEN-ROLE-17, UI-DSG-6, UI-DSG-9, UI-DSG-23, UI-DSG-40

`stack/ui/index.md` carries one on-demand row for the role `reviewer`, triggered by a merge request of a `kind::design` Task. It routes the Reviewer to the section `review-diff` of the layer's design document, which holds the design checklist stated by the facts that follow; the checklist extends this row and adds no parallel one.
The checklist keeps the first check of the row: every path the diff touches lies inside the Designer's allowed write set, that is the style layer and the design directory of the project configuration and the `design/` subfolder of every entity folder (UI-DSG-6). It is the backstop for the shell writes the hook does not judge.
The row and the section are installed with the layer and absent without it. No core file is edited for them.

### UI-DSG-25 — The checklist checks the state matrix, the operability and the tokens of the mockup
- **kind:** req
- **depends:** UI-DSG-18, UI-DSG-19, UI-PSL-1, UI-DSG-24

The Reviewer checks that the mockup shows the state matrix of UI-DSG-18 complete: the states of each element, the empty, loading and error cases, overflow of long content, the variants for each permission level, each locale of the project (the pseudo-locale of UI-PSL-1 included) and each breakpoint of the project. A missing cell is a failed item.
It checks that each interaction the Task's requirements name is operable in the mockup, as UI-DSG-18 requires, in addition to the static matrix: a toggle, the locale switch, an appearing field error or form notice, a loading and a result state, an opening popup or dialog. An interaction that cannot be triggered in the mockup is a failed item.
It checks that every colour, size, spacing and font in a style is a design token and no raw value is used.

### UI-DSG-26 — The checklist checks the element tags, the estimate, the screen coverage and the version linkage
- **kind:** req
- **depends:** UI-MCK-5, UI-EST-1, UI-EST-9, UI-DSG-14, UI-LNK-2, UI-LNK-27, UI-WEB-53, UI-WEB-61, UI-DSG-24

The Reviewer checks that every mockup element that is an instance of a palette element carries `data-ds` (UI-MCK-5), and that the output of `ui-estimate.cjs` (UI-EST-1) for the mockup is committed in the design directory (UI-DSG-14) and is current: it was produced from the mockup as it stands in the diff, `UNTAGGED`-free (UI-EST-9).
It checks that the mockup covers every screen fact the Task names, and that each element version bump in the diff is accompanied by the result of the linkage check (`ui-linkage.cjs check`, UI-LNK-2) in the merge request.
The review accepts the `DEBT` lines (UI-LNK-27) that a version bump introduces: a component still declaring the older version is the expected catch-up work of a later Task, and the design merge request carries no code for it. It also accepts the `DEBT-MISMATCH` (UI-WEB-53) and `DEBT-MISSING-STORY` (UI-WEB-61) lines of the merge request's runs. Any other line of the check (`STALE`, `NEWER`, `UNKNOWN`, `NEAR-MISS`, `MALFORMED`) is a finding.

### UI-DSG-27 — The checklist checks that baselines change only in the design Task and come from the CI artifact
- **kind:** req
- **depends:** UI-DSG-21, UI-WEB-26, UI-WEB-38, UI-DSG-24

The Reviewer checks that a baseline screenshot changes only in the design Task and that the changed files are the ones the CI job published as its job artifact (UI-DSG-21, UI-WEB-38), not a screenshot rendered on the Designer's machine (UI-WEB-26). A baseline changed in a Task of another kind, or differing from the artifact, is a failed item.

### UI-DSG-28 — A failed checklist item is an ordinary inline finding of the merge request
- **kind:** req
- **depends:** UI-DSG-24, UI-DSG-25, UI-DSG-26, UI-DSG-27, UI-DSG-29, UI-DSG-41

Each checklist item that fails is reported as an inline finding of the merge request, like any other review finding, and is cleared the same way. The checklist adds no verdict, label or step of its own.

### UI-DSG-29 — The checklist checks the accessibility rules of the mockup as UI-DSG-19 states them
- **kind:** req
- **depends:** UI-A11Y-2, UI-DSG-19, UI-DSG-24, UI-DSG-25

The Reviewer checks each rule of UI-DSG-19 on the mockup as stated there, not in one state or one palette only: contrast meets WCAG AA in every state and in each palette of the project; every interactive element can be reached and used with the keyboard alone, in a logical order; focus is visible in every state that can take it.
The states are those of the state matrix checked by UI-DSG-25, so a state missing from the matrix is also a state not checked here. A rule that fails in any state or palette is a failed item.
The bar the rules come from is `stack/ui/accessibility.md` (UI-A11Y-2).

### UI-DSG-45 — The checklist checks that every new element in the diff names the closest existing elements and the reason none of them fits
- **kind:** req
- **depends:** UI-DSG-24, UI-DSG-28, UI-DSG-42, UI-EST-33, UI-EST-37

The Reviewer checks that every new palette element in the diff has the record UI-DSG-42 requires: the closest existing elements and the reason none of them (a variant, a size, a state, or an element extending one of them) fits. A new element without that record is a failed item, and so is one whose reason the `SIMILAR` lines of the committed estimate (UI-EST-33) plainly contradict.

### UI-DSG-35 — The write-boundary project root is the top of the role's own git working tree, found from the payload cwd
- **kind:** req
- **depends:** UI-DSG-5

The project root is the top of the git working tree that contains the `cwd` of the hook payload: the nearest ancestor directory (the `cwd` itself included) that holds a `.git` entry, a directory or a file, so the role's own checkout, a linked worktree included, is its root. A payload without a usable `cwd` falls back to `CLAUDE_PROJECT_DIR`, else the process working directory; a `cwd` with no `.git` ancestor is itself the root. The root is never derived from the target, and `.claude/ui-design.json` is read from that same root: a target in another checkout (the main checkout, for a Designer dispatched into a worktree) is outside the boundary and denied.

### UI-DSG-36 — With `stack/ui` selected, `docs-facts check` fails a repo-file asset inside the design directory or the `design/` subfolder of an entity
- **kind:** req
- **depends:** UI-DSG-5, UI-DSG-6, UI-DSG-12, UI-STR-8, UI-ENT-2, VEN-ROLE-14

`stack/ui` is selected when the `# layers:` line of `.claude/instructions.yml` lists `stack/ui`; a missing file or line means not selected, and then the rule is off and `check` behaves as before.
The off-limits places are the design directory, `designDir` of `.claude/ui-design.json` (default `design`), and the `design/` subfolder of every entity folder (UI-STR-8), recognised by the path alone as UI-DSG-6 recognises it (the shapes of UI-ENT-2). An absent file means the default, and a config that UI-DSG-5 refuses makes `check` fail with a message naming the file and the key.
A repo-file asset of any fact (a URL is not judged) whose path equals one of these places or lies below it, compared on `/`-separated paths and case-insensitively, is an error. It names the fact ID, the asset path and the fix: remove that asset from the fact.

### UI-DSG-46 — The write-boundary hook reads no key of `.claude/ui-linkage.json`, because no directory of the palette or of the screen stylesheets is configured
- **kind:** req
- **depends:** UI-DSG-5, UI-DSG-6, UI-STR-8, UI-LNK-1

The configured and entity parts of the allowed set of UI-DSG-6 come from `.claude/ui-design.json` (UI-DSG-5) and from the `design/` subfolders of the entity folders (UI-STR-8) alone. A `.claude/ui-linkage.json` that is absent, unreadable or invalid, or that still holds the keys `palette` and `screenStyles` of the former layout (UI-LNK-1), changes nothing in the decision of the hook.
