---
model: opus
description: Interview a freshly-bootstrapped consumer and fill in project_params.md, the seven project_patterns.md files and AGENTS.md#global-directives — infers what the repository and its git remote already show, asks only what genuinely cannot be inferred, and never invents a value. Ends with an honest list of what is still unanswered.
argument-hint: none
---
<!-- VENDORED from agent-core@v2.66.1 — do not edit here; open a task in agent-core -->

# /onboard

Carries a freshly-bootstrapped consumer from "`bootstrap.sh` has run" to "every project-owned file is
answered" — README chapter 2, Steps 5-6 — without the user opening each file by hand. It fills
`.claude/project_params.md`, the seven `.claude/skills/<role>/project_patterns.md` files, and
`.claude/AGENTS.md#global-directives`. From Step 7 (agent identities) it writes only the one-word identity mode
(`solo`/`per-role`) into `project_params.md#agent-identities`; creating the identities and their PATs stays Step 7. It does
not touch Step 8 (tracker label provisioning) — a separate step; see "Boundaries" below.

**The one rule everything else here serves: never invent a value (`manifesto.md#zero-hallucination`).** A field this
command infers with genuine confidence gets filled; a field it can only guess stays `<...>`, exactly as
`bootstrap.sh` left it. A guessed tracker host or numeric project id is worse than a blank — a blank
halts the first role that needs it; a guess drives that role into confident, wrong, hard-to-undo action
against a real tracker.

## Three decisions, settled here, once — never re-litigated per run

**1. Which role runs this command: the Architect.** Every file this command writes is a project-wide
coordinate or convention, never application code — the same class of fact `architect/SKILL.md` already
names as the Architect's own ("the Architect owns the repository and the task tracker"). It is also the
one role a human interacts with directly in plain conversation before any Task exists to dispatch — there
is no tracker yet for this command to hand work through, so no execution role is the right fit. Run this
from an interactive Architect session, the same session that will go on to fill Steps 7-8 and press
`/dispatch` for the first time.

**2. `.claude/agent_config.md` (the git-ignored `communication_language` tail): covered.**
Communication language cannot be inferred from a repository, only stated by the user — it is exactly as
unanswerable as the other interview questions below (domain, identity mode, modules, release convention),
so it belongs in the same interview (#interview below) rather than being left for the user to discover on their
own later. This command writes only the one key it governs
(`communication_language`), creating the file from `.claude/templates/agent_config.md` if it is absent
(README Step 6's "Optional tail"); it never invents a value for it — skipping the question leaves the
file absent, which already defaults to English by design, not a gap.

**3. The override files: left untouched, on purpose.** `.claude/workflow_overrides.md` (and
`.claude/module-lifecycle_overrides.md`, where the `modules` layer is selected) ship **already filled**
with "no deviations", which is a materially different shape from every other file this command touches,
all of which ship as open `<...>` questions. There is nothing here for an infer/ask loop to fill in: a
genuine deviation is a judgment call about *changing* an already-correct default, not answering a blank,
and it stays the user's own edit.

## Preconditions

1. **The role is Architect** (see decision 1 above). Another role's banner in this session ⇒ refuse
   (`manifesto.md#single-role-per-session`).
2. `bootstrap.sh` has already run at least once: `.claude/project_params.md`, `.claude/AGENTS.md` and the
   seven `.claude/skills/<role>/project_patterns.md` files all exist. If any is missing, this is not a
   first vendor — stop and point at README chapter 2 Step 2 instead.
3. **Re-runnable, by design.** A value already answered (anything that is not still literally `<...>`) is
   authoritative and is never silently overwritten. On a partially-filled project, this command reports
   what it found already answered, fills whatever is still blank and newly inferable or answered in this
   run, and leaves the rest exactly as it stood. Revisiting an already-answered value is the user's own
   explicit instruction in this session, never this command's own initiative.

## What it does

<!-- id: inventory-pass -->
### 1. Inventory pass

Read the current content of every target file — `.claude/project_params.md`, each
`.claude/skills/<role>/project_patterns.md`, `.claude/AGENTS.md#global-directives` — and note, per file, which
`<...>` placeholders are still open and which are already answered. This is a read-only pass; nothing is
written here. A file already carrying one of the two verbatim stock answers ("Role not used in this
project." / "Role used as-is: no project-specific delta.") is already answered in full — skip it, don't
re-interview it.

<!-- id: gather-facts -->
### 2. Gather facts, once

<!-- id: git-remote-facts -->
**2a. Git remote → host, project path, default branch, numeric id — mechanical, never pattern-matched.**
Run the following via the Bash tool, from the repository root:

```bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

REMOTE_URL="$(git remote get-url origin)"
case "$REMOTE_URL" in
  https://* | http://*)
    # The scheme here is literally what the remote already states — read,
    # never guessed. Still only ONE candidate to try below: an explicit
    # https:// remote is never silently retried against http, or vice versa.
    SCHEME="${REMOTE_URL%%://*}"
    AUTHORITY_AND_PATH="${REMOTE_URL#*://}"
    AUTHORITY_AND_PATH="${AUTHORITY_AND_PATH#*@}"
    ;;
  ssh://* | git@*)
    # An ssh/scp-like remote carries NO web/API scheme at all — this project's
    # own GitLab instance is exactly the counter-example to assuming https
    # (http://localhost:8929). SCHEME stays unset here; both candidates are
    # tried below, and only whichever one actually verifies is ever printed.
    case "$REMOTE_URL" in
      ssh://*)
        AUTHORITY_AND_PATH="${REMOTE_URL#ssh://}"
        AUTHORITY_AND_PATH="${AUTHORITY_AND_PATH#*@}"
        ;;
      *)
        AUTHORITY_AND_PATH="${REMOTE_URL#git@}"
        AUTHORITY_AND_PATH="${AUTHORITY_AND_PATH/:/\/}"
        ;;
    esac
    ;;
  *)
    echo "UNRECOGNIZED remote URL shape: $REMOTE_URL — host/path stay <...>, report it as such" >&2
    exit 0
    ;;
esac

HOST="${AUTHORITY_AND_PATH%%/*}"
PROJECT_PATH="${AUTHORITY_AND_PATH#*/}"
PROJECT_PATH="${PROJECT_PATH%.git}"
echo "path=$PROJECT_PATH"

# The numeric id is NEVER pattern-matched out of a URL — GitLab's git/web
# remotes never carry it, and neither does an ssh/scp-like remote's scheme.
# `host=` (scheme included) is therefore NEVER printed unconditionally: it
# is printed only once one candidate scheme has actually produced a real
# project via an unauthenticated read — never before, and never as a
# fallback default. An explicit https/http remote tries only its own
# stated scheme; an ssh/scp-like remote tries https then http, in that
# order, and stops at the first one that verifies.
ENC_PATH="$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$PROJECT_PATH")"
CANDIDATES="${SCHEME:-https http}"
VERIFIED=""
for TRY_SCHEME in $CANDIDATES; do
  RESPONSE="$(curl -fsS "$TRY_SCHEME://$HOST/api/v4/projects/$ENC_PATH" 2>/dev/null)" || continue
  ID_LINE="$(printf '%s' "$RESPONSE" | node -e '
    const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
    if (d && d.id) { console.log("id=" + d.id); console.log("default_branch=" + d.default_branch); }
  ' 2>/dev/null)" || continue
  [ -n "$ID_LINE" ] || continue
  VERIFIED="$TRY_SCHEME"
  echo "host=$TRY_SCHEME://$HOST"
  printf '%s\n' "$ID_LINE"
  break
done
[ -n "$VERIFIED" ] || echo "UNVERIFIED: no candidate scheme against $HOST returned a real project (private project, instance disallows unauthenticated reads, or — for an ssh/scp-like remote — a scheme other than https/http) — host, id and default_branch all stay <...> unless independently confirmed" >&2
```

If the lookup succeeds, `host` (scheme included), `id` and `default_branch` are all **verified** facts
together, printed together — never a guess, and never printed ahead of the call that verified them. If
none of the tried candidates succeeds, all three stay `<...>`; do not fall back to any other pattern (a
`.git/config` comment, a CI variable file, a remembered convention, or defaulting an ssh/scp-like remote
to `https`) as a substitute for this check — a pattern match, including "https is the common case", is
exactly what this whole procedure exists to avoid trusting for a value this consequential. If `.mcp.json`
already exists from an earlier run (re-run case), the scheme/host/numeric id it carries are
**re-verified** against this same live call, never copied over silently — a mismatch is reported, never
resolved by guessing which one is stale.

<!-- id: toolchain-facts -->
**2b. Language, toolchain, build/test/gate commands — read, not scripted.** Use Read/Grep/Glob to find,
at the repository root and one level into any obvious module directories: a language manifest
(`package.json`, `pom.xml`, `build.gradle[.kts]`, `go.mod`, `Cargo.toml`, `pyproject.toml`/
`requirements.txt`, a `.csproj`/`.sln`, a `Gemfile`, …), and a CI pipeline file (`.gitlab-ci.yml`,
`.github/workflows/*.yml`, …). Prefer whatever command CI itself already runs over a command invented by
convention — a command genuinely exercised by a green pipeline is proven, a hand-derived guess is not.
Absence of a manifest or a CI file is itself a fact ("no build tool detected" / "no CI gate wired") —
report it, don't paper over it with an invented command (`project_params.md`'s own template: "this
project has no gate" is a legitimate answer; an invented command is not).

<!-- id: stack-layer-applicability -->
**2c. Stack-layer applicability.** Compare the language(s) found in 2b against `.claude/stack/*` already
vendored in this checkout. A language with no matching vendored layer (e.g. Java with no `stack/java/`
present) is reported as a follow-up — the user re-runs `bootstrap.sh`/`/sync-instructions` with that
layer added — never vendored by this command itself, which touches no file under `.claude/` that
`.claude/instructions.yml` lists.

<!-- id: modules-inference -->
**2d. Modules — inferred here, asked in #interview.** More than one manifest found in 2b under distinct
subdirectories (a multi-module Maven reactor, a Go workspace, npm/Gradle workspaces, …) is evidence of
modules; exactly one at the root is evidence of none. The inference only proposes the default answer to
the #interview modules question; the user's answer decides.

<!-- id: application-root -->
**2e. Application root — looked for only when the repository root has no `package.json` and no `pom.xml`.**
With either in the root, say nothing about the application root and skip this step. So does an existing
`.claude/project-layout.json`: it is already an answer, neither asked about nor changed.

* A candidate is a folder at any depth holding a `package.json` or a `pom.xml` that git does not ignore
  (`git ls-files -co --exclude-standard` lists them).
* Not candidates: a folder under `node_modules`, `.claude`, `docs` or `.git`; a folder below another
  candidate; a folder that a candidate lists as a reactor module or a workspace package, wherever it lies.
  So a reactor or a workspace whose root is found counts once.
* No candidate: say nothing. Otherwise ask in #interview; a folder is usable only if its path is
  `/`-separated segments of `[A-Za-z0-9._-]`, none of them `.`, `..` or ending with a dot. Report any other
  as unusable and never write it.

<!-- id: interview -->
### 3. The interview — genuinely unanswerable only

Ask, once, in a single batch, only the questions #inventory-pass's inventory found still open — never re-ask a value
already found answered there:

* **Domain** — two or three sentences, for someone who has never seen this repository: what it IS, what
  it produces, and what a newcomer would wrongly assume it is (`AGENTS.md#global-directives`).
* **Identity mode** — `solo` (one shared `agent.pat`) or `per-role` (one PAT/user per role)
  (`project_params.md#agent-identities`'s **Mode** line only — the identity table itself, usernames, emails and PAT
  provisioning, stays README Step 7's own job; this command writes the one-word mode, nothing else in
  that section).
* **Communication language** — `en` or `ru` (`.claude/agent_config.md`; see decision 2 above).
* **Modules** — does this project have modules: parts of the source tree built, tested, reviewed and
  declared done as a whole, consumed by other parts through a stated contract? Propose the #modules-inference inference
  as the default. **No** → set `"noModules": true` in `.claude/mcp-gitlab-config.json` (a surgical edit
  of that one value; the `modules` layer is not selected). **Yes** → ask for the module list, one line
  each (what it is responsible for, and Active or Frozen — Active when unsure), and write it as a
  `## Module map` section of `.claude/skills/architect/project_patterns.md`; name that section as the map's
  home in `project_params.md#document-set-of-record` ("Document set of record"). The `modules` layer must then be selected:
  report the exact `bootstrap.sh`/`/sync-instructions` invocation (the current `--layers` set with
  `stack/modules` added, never the new name alone) for the user to run — this command never vendors
  anything itself (#stack-layer-applicability). That sync seeds `.claude/module-lifecycle_overrides.md`.
* **Application root** (only where #application-root found candidates) — with one, name the folder, show
  the file `{ "appRoot": "<folder>" }` and ask for confirmation; with several, list them and ask which one,
  or none. No answer or a refusal writes nothing, and #closing-report names the question as unanswered.
* **Release convention** — SemVer policy (what counts as major/minor/patch here) and whether milestones
  are used at all (`project_params.md#release-and-versioning`'s two most load-bearing rows). The remaining project_params.md#release-and-versioning rows (publish
  steps, adoption-notes channel, verification recipe) are asked too if the user volunteers them in the
  same breath, but are never chased down separately — they stay `<...>` otherwise, listed in #closing-report.

Anything else still open after #gather-facts's inference is **not** asked — it is listed as unanswered in #closing-report, honest
and unfilled, exactly `manifesto.md#zero-hallucination`'s standing rule.

<!-- id: setup-checks -->
### 3b. One-time setup checks — read-only, reported, never fixed silently

These are facts a consumer needs exactly once, at install, which is why they live here and in the
README instead of in every session's instructions. This command only **checks and reports**; it never
flips a host setting, edits `.claude/settings.json`, or touches a credential.

* **Merge-gate settings (`project_params.md#merge-strategy`; README Step 5).** Read the live values with
  `project_settings_get` (or `.claude/tooling/merge-gate-legs.sh` where that tool is unavailable) and
  show `only_allow_merge_if_pipeline_succeeds`, `only_allow_merge_if_all_discussions_are_resolved`, the
  merge method and `remove_source_branch_after_merge`. The recommended default is both settings ON (a
  single unresolved thread then blocks a merge outright — the accepted cost). Ask the user to confirm
  the posture, and record each leg's state (host-enforced / checked by hand / deliberately off, with its
  reason) in #never-fills; turning a setting on stays the user's own act on the host.
* **MCP connection.** Call `health` (`ok: true`). If the
  `mcp-gitlab-<role>` tools are absent or the call fails, name which of the two gates is missing:
  server pre-approval is written by `bootstrap.sh` itself (`enabledMcpjsonServers` in the committed
  `.claude/settings.json`, once a committed `.mcp.json` names the host) — so a missing entry means
  re-running it after project_params.md#tracker-coordinates is filled; workspace trust is a one-time, per-machine, interactive step no file
  can seed (run `claude` once in the project's top-level directory and accept the trust prompt, before
  the first dispatch).
* **`.worktreeinclude` (README Step 4).** `bootstrap.sh` seeds it; just confirm the file exists at the
  repository root and report if not. Never list the secrets directory in it.
* **Identities (README Step 7).** Not written here beyond the one-word mode. Remind the user that
  `solo` needs one `agent.pat`, `per-role` one PAT per role, scopes `api` + `write_repository`, and that
  the secrets directory must be git-ignored before the first `git add .claude`.

### 4. Write

Edit each target file with the MCP-adjacent discipline every other project-owned edit in this repository
already follows: a surgical placeholder replacement, never a wholesale rewrite of a file whose other
content you did not just verify — preserve every heading, every already-answered value, every stock
one-line role answer exactly as found. A value inferred in #gather-facts with genuine confidence, or answered in #interview,
replaces its own `<...>` only; every other placeholder is left exactly as `bootstrap.sh` seeded it.

The single toolchain fact-set gathered in #toolchain-facts (language/version, build tool, build command, test
framework, test command, gate command) is the same fact used everywhere it recurs — `AGENTS.md` Part 2
AGENTS.md#global-directives's "Stack" bullet, `project_patterns.md`'s coder/devops/qa build-and-test sections, and so on — filled
once, consistently, never re-derived per file and never allowed to disagree with itself across files.

Only after an answer under #interview, write `.claude/project-layout.json` with that one key, then tell the
user to run the sync of the instructions at the same tag: the drift guard fails without it.

<!-- id: never-fills -->
### 5. What this command never fills

Style/idiom rules, error-handling idiom, infrastructure/secrets handling, the document
set of record's design-of-record pointer, and every other field that is a project **decision** rather
than an observable fact — none of these can be read off a repository by inference, and none of them is
one of #interview's askable questions either. They stay `<...>`, named in #closing-report, for the user (or a later,
explicit conversation with the Architect) to answer directly.

<!-- id: closing-report -->
### 6. Closing report

End with, plainly, in the communication language:

* **Filled** — one line per file, naming what was inferred (with its source — "from `.gitlab-ci.yml`'s
  `test` job", "from the verified GitLab API read") versus what was answered in the interview.
* **Left untouched (already answered)** — files/sections the inventory pass found already filled, not
  touched this run.
* **Still unanswered** — every remaining `<...>`, grouped by file, each one naming which role's
  `SKILL.md` HALTs on it and when (the deadline column each template already states — "before you
  dispatch any role", "before the first commit", "before the first release", …). Never silently dropped,
  never papered over — an unlisted unanswered field is exactly the failure this report exists to prevent.
* **Setup checks** — the #setup-checks findings (merge-gate settings, MCP connection, `.worktreeinclude`).
* **Follow-ups** — a detected-but-not-vendored stack layer (#stack-layer-applicability), the `modules` layer when the modules
  answer was yes and it is not yet vendored (#interview), an `.mcp.json` id mismatch (#git-remote-facts).

## Boundaries

* **Writes only project-owned files.** Never a file `.claude/instructions.yml` lists — that would turn
  the drift guard red, correctly. This command edits the working tree only; it does not commit or push —
  review the diff and commit it yourself, the same as any other manual edit to these files.
* **Never touches `.claude/secrets/`.** Creating identities — usernames, emails, PAT provisioning — is
  README Step 7's own, separate job; this command writes only the one-word identity **mode** (#interview above),
  never a credential and never a username.
* **Never mutates the tracker.** The one network call this command makes (#git-remote-facts) is an unauthenticated
  read against the GitLab REST API — no label, Issue, Task or MR is created, changed, or read through any
  authenticated channel. Tracker label provisioning stays README Step 8's own script.
