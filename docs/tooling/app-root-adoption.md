### TOOL-ROOT-40 — A file of a UI layer that a role loads and that carries `src/` or `design/` paths says once, in one line, that they are read from the application root
- **kind:** req
- **depends:** UI-ROOT-1

The files are those an `index.md` row of `ui`, `ui-web`, `ui-react-native`, `angular` or `react` names for the Designer, Translator, Coder or Reviewer, and each `roles/*/SKILL.md` and `roles/*/agent.md` of those layers; `index.md` and `README.md` are not among them.
A file carries such a path when it holds `src/` or `design/` not preceded by a letter, a digit, `_`, `.`, `-` or `/`.
Each such file has exactly one line with the phrase `are read from the application root`, and that line names both `src/` and `design/`. A file without such a path needs none. The statement is not repeated at the paths.

### TOOL-ROOT-41 — `/onboard` looks for the application in subfolders only when the repository root has no `package.json` and no `pom.xml`
- **kind:** req
- **depends:** TOOL-ROOT-4, TOOL-ROOT-5

A candidate is a folder at any depth that holds a `package.json` or a `pom.xml` that git does not ignore.
Not candidates: a folder under `node_modules`, `.claude`, `docs` or `.git`; a folder below another candidate; a folder that a candidate lists as a reactor module or as a workspace package, wherever it lies. So a reactor or a workspace whose root is found counts once.
With a manifest in the repository root, or with no candidate, `/onboard` says nothing about the application root.

### TOOL-ROOT-42 — `/onboard` proposes `.claude/project-layout.json` for a single candidate, asks which of several, and writes it only after an answer
- **kind:** req
- **depends:** TOOL-ROOT-1, TOOL-ROOT-4, TOOL-ROOT-11, TOOL-ROOT-15, TOOL-ROOT-41

With one candidate of TOOL-ROOT-41 it names the folder, shows the file `{ "appRoot": "<folder>" }` and asks for confirmation. With several it lists them and asks which one, or none. Without an answer, or with a refusal, it writes nothing and reports the question as unanswered.
An existing layout file is an answer: `/onboard` neither asks nor changes it.
A folder whose path the value rules of TOOL-ROOT-4 refuse is reported as unusable and is never written.
After writing the file `/onboard` says to run the sync of the instructions at the same tag, without which the drift guard fails (TOOL-ROOT-15).

### TOOL-ROOT-43 — The repository `README.md` has one section on `appRoot`: what the setting does, what lies inside and outside the application root, and the base of each kind of path
- **kind:** req
- **depends:** TOOL-ROOT-1, TOOL-ROOT-25, UI-ROOT-1, UI-ROOT-3, UI-ROOT-28, UI-ROOT-32

The section is titled "Application sources in a subfolder" and names `.claude/project-layout.json`.
Inside the application root: the sources, `design/`, the package manifest or root `pom.xml`, the lockfile, `.storybook`, the tool configurations. Outside, in the repository root: `.claude/`, `docs/`, `.gitlab-ci.yml`, and any folder that is not part of the application.
Relative to the application root: paths in `.claude/ui-*.json` and whole-command CI variables. Relative to the repository root: paths of `.claude/docs-facts.json` and of the tracker configuration `.claude/mcp-gitlab-config.json`, input CI variables, and file options of `MAVEN_CLI_OPTS`.

### TOOL-ROOT-44 — The `appRoot` section of `README.md` gives the steps for a project that already runs an earlier version, all in one merge request
- **kind:** req
- **depends:** TOOL-ROOT-15, TOOL-ROOT-43, UI-ROOT-6, UI-ROOT-8, UI-ROOT-28, UI-ROOT-32

The steps: move the application into the folder; write the layout file; run the sync to a release of the instructions that supports `appRoot`; drop the folder prefix from paths in `.claude/ui-*.json` and from whole-command CI variables, while input CI variables keep it or gain it; update the paths in `.claude/docs-facts.json` and `.claude/mcp-gitlab-config.json`; change every relative path into `.claude/`, wherever the file lies: `extends`, `require` and `import` paths of tool configurations and of `.storybook/`, and package scripts. Each folder level adds one `../`: from `.storybook/` inside `app/` the path is `../../.claude/`.
Moving test files makes the test references of `docs/facts.lock` stale, so they are accepted again with `docs-facts.cjs accept`.
All of it is committed in one merge request.

### TOOL-ROOT-45 — The `appRoot` description is written once in the repository `README.md`, and the layer READMEs link to it
- **kind:** req
- **depends:** TOOL-ROOT-36, TOOL-ROOT-43, TOOL-ROOT-44, UI-ROOT-29

The `README.md` of each of the layers `java`, `ui`, `ui-web`, `ui-react-native`, `angular` and `react` links to the section of TOOL-ROOT-43 and repeats neither its list of what lies inside and outside nor the steps of TOOL-ROOT-44. What a layer says about its own variables and jobs stays in that layer's README.
The link is the URL of the canonical repository, not a relative path, because a consumer vendors the layer READMEs and not the repository `README.md`.

### TOOL-ROOT-46 — A web and Angular consumer gives equal findings of all local checks in the repository root and in `app/`, a planted violation included
- **kind:** req
- **depends:** TOOL-ROOT-12, UI-ROOT-4, UI-ROOT-19

One small consumer is bootstrapped with the web and Angular layers twice: with the application in the repository root, and with it in `app/`, named by the layout file, next to a folder that is not part of the application.
The local checks of the selected layers, run as `bootstrap.sh` delivers them, print equal lines and exit with equal codes in both, as UI-ROOT-19 says for the scripts. A violation planted at the same place of the application is reported in both, and nothing in the folder beside the application is reported.

### TOOL-ROOT-47 — In the bootstrapped consumer the drift guard is green, and turns red when `appRoot` changes without a sync
- **kind:** req
- **depends:** TOOL-ROOT-13, TOOL-ROOT-14, TOOL-ROOT-15, TOOL-ROOT-46

In both layouts of TOOL-ROOT-46 the drift guard passes right after `bootstrap.sh`. Changing the value of `appRoot` without a further sync makes it fail, and a sync at the same tag makes it pass again.
