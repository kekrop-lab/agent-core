# Decisions & History — push PAT ownership from the pushed commits' identity (feasibility, not implemented)

Measurement record for a candidate `push-credential-guard.cjs` leg: refuse a push whose named PAT file
is not the `<role>.pat` (or shared `agent.pat`) of the identity on the commits being pushed. Outcome:
**not sound, nothing in the hook changed, the `core/workflow.md` §9 line "never use another role's
token" stays.** No file under `core/`, `stack/` or `tooling/` was moved to produce this record.

## Method

Scratch repositories (a bare origin plus clones, created with `mktemp -d`), commits made with
`GIT_AUTHOR_*`/`GIT_COMMITTER_*` set per role. The set the hook could compute from the push command
alone is `git rev-list <src> --not --remotes=<remote>` (local, no network; `<src>` from an explicit
refspec, or `HEAD`/the upstream branch for a bare push, resolved by spawning `git` in the hook's cwd).

**Measured vs reasoned.** Only the "Committers" column is measured, on scratch repos. Everything about what
a hook would do with those sets (the "Hook can compute it?" column, the refusal verdicts and the points
below) is reasoning; no hook was prototyped or run.

## What the commit set looks like, per case

| # | Case | Committers of the new commits | Hook can compute it? (reasoning) |
|---|---|---|---|
| 1 | New branch, Coder commits | coder | yes |
| 2 | Branch with no new commits | none | yes (nothing to check, must allow) |
| 3 | New commit on an already-pushed branch (upstream push) | coder | yes |
| 4 | Task branch merged `origin/master` (fetched) | coder (merge commit only; master's commits are already on a remote ref) | yes |
| 5 | Task branch merged a local `master` that is ahead of `origin/master` | architect, coder | yes, but mixed |
| 6 | Remote-tracking ref stale (someone pushed meanwhile) | coder | yes; the server rejects the non-ff push anyway |
| 7 | Fast-forward of an empty task branch to `origin/master` | none | yes (must allow) |
| 8 | Coder commits pushed by the Architect | coder | yes, committer is not the pusher |
| 9 | Coder commit rebased by the Architect (author coder, committer architect) | committer architect, author coder | yes; author and committer disagree |
| 10 | Human-only commit (identity not in the role table) | none of the table | yes; no role to compare |
| 11 | Human plus Coder commits | coder, human | yes, mixed |
| 12 | Tag on an already-pushed commit | none | yes |
| 13 | `--all`/`--branches`/`--mirror` | every role that has unpushed work | yes, mixed by construction |
| 14 | Delete refspec `:dst` | no source | nothing to compare |
| 15 | Explicit source other than `HEAD` | per source | yes |
| 16 | Coder commit (the one amended in case 9) plus Reviewer commit, unpushed | architect, reviewer (measured; authors coder, reviewer) | yes, mixed |
| 17 | Push to a URL or a remote with no tracking refs | everything not reachable from any ref of that remote | over-counts |
| 18 | Placeholder form `HEAD:<task-branch>` | as 1/3/4 (HEAD resolved in cwd) | yes, unless the command `cd`s first or uses `-C` (then unresolvable, would have to fail open) |

Cases 1-4, 6, 7, 12, 15 and 18 give a single, correct pusher identity or an empty set, so a rule keyed on
the committer would behave. Case 4, the one the Task singled out, is fine: the default branch's commits
by other authors are already on a remote ref and drop out of the set.

## The blocking case — a correct push that the rule refuses (cases 8, 9, 16)

`core/workflow.md` §12 ("Who pushes to the release branch") and `.claude/project_params.md`
("Release-branch push authority") settle it in advance: on a protected release branch a dispatched role **commits and
returns without pushing, and the Architect performs the push.** The Architect then pushes commits
whose committer is `kekrop-devops`/`kekrop-techwriter`/`kekrop-coder` with `architect.pat`. That is the
methodology's own, mandatory path, and "PAT file must be the commits' role's `<role>.pat` or
`agent.pat`" refuses it every release. The same shape appears whenever the Architect recovers a role's
unpushed commits, and for any push of mixed-identity commits (cases 5, 11, 16, 13).

## Why the leg cannot be repaired by loosening it (reasoning, not measured)

1. Exempting `architect.pat` (always allowed) removes the false refusal but also the main thing the leg
   would catch: a dispatched role pushing with the Architect's more privileged token (Owner) passes.
2. The signal is the commits' identity, not the pusher's. The Architect pushing with `coder.pat`
   commits made by the Coder is byte-for-byte the same as the Coder pushing them. The leg can only
   detect "a role pushed its own commits with a different role's token", never "a role used a token that
   was not its own".
3. Keying on author instead of committer (case 9) or skipping unknown identities (cases 10, 11) each
   trade one false refusal for another hole.

Remaining legitimate gap inventory is unchanged from the removed leg's own rationale in the hook
header: the transcript still carries no signal reflecting the dispatched role's identity while it
runs, and the commit identity is only a proxy that fails exactly where the methodology has the Architect
push other roles' work.

## Decision

Nothing in `push-credential-guard.cjs` changes; its header's note on the removed leg stays; the §9
one-line rule stays. A weakened variant (committers must match the PAT's role unless the PAT is
`architect.pat`) is possible but catches only "role X pushes its own commits with role Y's non-Architect
token"; whether that narrow protection is worth a hook is the Architect's and the user's call, not
taken here.
