---
model: opus
description: Interview a freshly-bootstrapped consumer and fill in project_params.md, the seven project_patterns.md files and AGENTS.md Part 2 §1 — infers what the repository and its git remote already show, asks only what genuinely cannot be inferred, and never invents a value. Ends with an honest list of what is still unanswered.
argument-hint: none
---
<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->

# /onboard

Carries a freshly-bootstrapped consumer from "`bootstrap.sh` has run" to "every project-owned file is
answered" — README chapter 2, Steps 5-6 — without the user opening each file by hand. It fills
`.claude/project_params.md`, the seven `.claude/skills/<role>/project_patterns.md` files, and
`.claude/AGENTS.md` Part 2 §1. It does not touch Step 7 (agent identities) or Step 8 (tracker label
provisioning) — both stay their own, separate step; see "Boundaries" below for why.

**The one rule everything else here serves: never invent a value (`manifesto.md` §3).** A field this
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
unanswerable as the other three interview questions below (domain, identity mode, release convention),
so it belongs in the same interview (§3 below) rather than being left for the user to discover on their
own later. This command writes only the one key it governs
(`communication_language`), creating the file from `.claude/templates/agent_config.md` if it is absent
(README Step 6's "Optional tail"); it never invents a value for it — skipping the question leaves the
file absent, which already defaults to English by design, not a gap.

**3. The two `*_overrides.md` files: left untouched, on purpose.** `.claude/workflow_overrides.md` and
`.claude/module-lifecycle_overrides.md` both ship **already filled** — "no deviations" and the full
Active/Frozen model respectively — which is a materially different shape from every other file this
command touches, all of which ship as open `<...>` questions. There is nothing here for an infer/ask
loop to fill in: a genuine deviation is a judgment call about *changing* an already-correct default, not
answering a blank, and README Step 6 already documents the one deviation common enough to name (a
no-modules project dropping the `@module-lifecycle.md` import) as a deliberate, multi-spot edit the user
takes "in full" by hand — not a field to fill. This command's own modules inference (§2d below) is
reported, never acted on: it names the fact, the edit stays the user's own call.

## Preconditions

1. **The role is Architect** (see decision 1 above). Another role's banner in this session ⇒ refuse
   (`manifesto.md` §8).
2. `bootstrap.sh` has already run at least once: `.claude/project_params.md`, `.claude/AGENTS.md` and the
   seven `.claude/skills/<role>/project_patterns.md` files all exist. If any is missing, this is not a
   first vendor — stop and point at README chapter 2 Step 2 instead.
3. **Re-runnable, by design.** A value already answered (anything that is not still literally `<...>`) is
   authoritative and is never silently overwritten. On a partially-filled project, this command reports
   what it found already answered, fills whatever is still blank and newly inferable or answered in this
   run, and leaves the rest exactly as it stood. Revisiting an already-answered value is the user's own
   explicit instruction in this session, never this command's own initiative.

## What it does

### 1. Inventory pass

Read the current content of every target file — `.claude/project_params.md`, each
`.claude/skills/<role>/project_patterns.md`, `.claude/AGENTS.md` Part 2 §1 — and note, per file, which
`<...>` placeholders are still open and which are already answered. This is a read-only pass; nothing is
written here. A file already carrying one of the two verbatim stock answers ("Role not used in this
project." / "Role used as-is: no project-specific delta.") is already answered in full — skip it, don't
re-interview it.

### 2. Gather facts, once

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

**2b. Language, toolchain, build/test/gate commands — read, not scripted.** Use Read/Grep/Glob to find,
at the repository root and one level into any obvious module directories: a language manifest
(`package.json`, `pom.xml`, `build.gradle[.kts]`, `go.mod`, `Cargo.toml`, `pyproject.toml`/
`requirements.txt`, a `.csproj`/`.sln`, a `Gemfile`, …), and a CI pipeline file (`.gitlab-ci.yml`,
`.github/workflows/*.yml`, …). Prefer whatever command CI itself already runs over a command invented by
convention — a command genuinely exercised by a green pipeline is proven, a hand-derived guess is not.
Absence of a manifest or a CI file is itself a fact ("no build tool detected" / "no CI gate wired") —
report it, don't paper over it with an invented command (`project_params.md`'s own template: "this
project has no gate" is a legitimate answer; an invented command is not).

**2c. Stack-layer applicability.** Compare the language(s) found in 2b against `.claude/stack/*` already
vendored in this checkout. A language with no matching vendored layer (e.g. Java with no `stack/java/`
present) is reported as a follow-up — the user re-runs `bootstrap.sh`/`/sync-instructions` with that
layer added — never vendored by this command itself, which touches no file under `.claude/` that
`.claude/instructions.yml` lists.

**2d. Modules — inferred, reported, never acted on.** More than one manifest found in 2b under distinct
subdirectories (a multi-module Maven reactor, a Go workspace, npm/Gradle workspaces, …) is evidence of
modules; exactly one at the root is evidence of none. State the finding plainly in the closing report
(§6) — see decision 3 above for why this command stops at reporting it.

### 3. The interview — genuinely unanswerable only

Ask, once, in a single batch, only the questions §1's inventory found still open — never re-ask a value
already found answered there:

* **Domain** — two or three sentences, for someone who has never seen this repository: what it IS, what
  it produces, and what a newcomer would wrongly assume it is (`AGENTS.md` Part 2 §1).
* **Identity mode** — `solo` (one shared `agent.pat`) or `per-role` (one PAT/user per role)
  (`project_params.md` §7's **Mode** line only — the identity table itself, usernames, emails and PAT
  provisioning, stays README Step 7's own job; this command writes the one-word mode, nothing else in
  that section).
* **Communication language** — `en` or `ru` (`.claude/agent_config.md`; see decision 2 above).
* **Release convention** — SemVer policy (what counts as major/minor/patch here) and whether milestones
  are used at all (`project_params.md` §9's two most load-bearing rows). The remaining §9 rows (publish
  steps, adoption-notes channel, verification recipe) are asked too if the user volunteers them in the
  same breath, but are never chased down separately — they stay `<...>` otherwise, listed in §6.

Anything else still open after §2's inference is **not** asked — it is listed as unanswered in §6, honest
and unfilled, exactly `manifesto.md` §3's standing rule.

### 4. Write

Edit each target file with the MCP-adjacent discipline every other project-owned edit in this repository
already follows: a surgical placeholder replacement, never a wholesale rewrite of a file whose other
content you did not just verify — preserve every heading, every already-answered value, every stock
one-line role answer exactly as found. A value inferred in §2 with genuine confidence, or answered in §3,
replaces its own `<...>` only; every other placeholder is left exactly as `bootstrap.sh` seeded it.

The single toolchain fact-set gathered in §2b (language/version, build tool, build command, test
framework, test command, gate command) is the same fact used everywhere it recurs — `AGENTS.md` Part 2
§1's "Stack" bullet, `project_patterns.md`'s coder/devops/qa build-and-test sections, and so on — filled
once, consistently, never re-derived per file and never allowed to disagree with itself across files.

### 5. What this command never fills

The module map, style/idiom rules, error-handling idiom, infrastructure/secrets handling, the document
set of record's design-of-record pointer, and every other field that is a project **decision** rather
than an observable fact — none of these can be read off a repository by inference, and none of them is
one of §3's four askable questions either. They stay `<...>`, named in §6, for the user (or a later,
explicit conversation with the Architect) to answer directly.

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
* **Follow-ups** — a detected-but-not-vendored stack layer (§2c), a modules finding not yet acted on in
  `AGENTS.md` (§2d/decision 3), an `.mcp.json` id mismatch (§2a).

## Boundaries

* **Writes only project-owned files.** Never a file `.claude/instructions.yml` lists — that would turn
  the drift guard red, correctly. This command edits the working tree only; it does not commit or push —
  review the diff and commit it yourself, the same as any other manual edit to these files.
* **Never touches `.claude/secrets/`.** Identities — usernames, emails, PAT provisioning — are README
  Step 7's own, separate job; this command writes at most the one-word identity **mode** (§3 above),
  never a credential and never a username.
* **Never mutates the tracker.** The one network call this command makes (§2a) is an unauthenticated
  read against the GitLab REST API — no label, Issue, Task or MR is created, changed, or read through any
  authenticated channel. Tracker label provisioning stays README Step 8's own script.
