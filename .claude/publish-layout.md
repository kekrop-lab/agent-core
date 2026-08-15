<!-- VENDORED from agent-core@v1.19.0 — do not edit here; open a task in agent-core -->
# Publish Layout Contract — Shared Directory Layout for Published Reports

Portable, cross-stack contract for any CI job that publishes a browsable report (Qodana's SARIF/HTML
output, a Playwright run's traces/video, an operational dashboard's static build, and whatever else
follows). It fixes the one thing every such producer must agree on — the directory layout its output
lands under — so that unrelated producer jobs and a shared publishing host can interoperate without
knowing about each other: the coincidence of layout is what glues them, not shared code between them.
This document is deliberately explanatory, not enforcing: the layout itself ships to a consumer as
**code** — a vendored CI job (e.g. a stack layer's publishing job) — not as a rule an agent has to
remember and re-apply by hand each time one is written. A producer job's own vendored source is the
place that actually implements what this document describes.

Project facts — the publishing host's mount point value, its container/volume/port names, which
`REPORTS_ROOT` value a given GitLab instance actually sets, and which producers a given consumer has
vendored — never belong here. They live in whichever document records the publishing host for that
instance and in each producer's own stack layer. Everything below is true regardless of which project,
which GitLab instance, or which producer is doing the publishing.

**The publishing host itself is an instance prerequisite, not a vendored layer** — stood up once per
GitLab instance, the same way the instance's own CI runner is, and documented rather than shipped as
instruction content to any consumer repository; agent-core's own `docs/reports-host.md` records one way
to satisfy the contract below (a self-contained compose block) as a starting point, never an obligation.

## Two storage modes, and only two

A producer is either **per-run** or **single-slot** — never a hybrid, and never a third shape invented
per producer:

* **Per-run.** One directory per pipeline, `pipeline-<iid>/` (see "Path shape" below), plus a `latest/`
  directory refreshed alongside it so a reader who does not care about history has a stable link.
  Retention (below) applies. This is the shape for a producer whose output is only meaningful pinned to
  the pipeline that generated it and whose history has standalone value — a static-analysis run
  (Qodana), an end-to-end test run with traces and video (Playwright).
* **Single-slot.** One directory, unconditionally overwritten on every publish. No history, no
  retention — there is nothing to retain, because there is only ever one copy. This is the shape for a
  producer whose output is a current-state snapshot with no standalone value once superseded — an
  operational dashboard's static build is the working example.

A producer names which mode it uses; nothing here decides that for it. A producer job must not switch
modes silently between runs — mixing per-run and single-slot paths for the same `<tool>`/`<slot>` name
corrupts both retention accounting and the entry point a reader expects to find.

## Path shape — computed, never typed by hand

Every path below is built entirely from GitLab's own predefined CI variables plus one fixed literal the
producer job itself owns (`<tool>` or `<slot>`) — never guessed, hand-typed, or copied from another
producer's job:

* per-run: `$REPORTS_ROOT/<tool>/$CI_PROJECT_PATH/pipeline-$CI_PIPELINE_IID/`, with
  `$REPORTS_ROOT/<tool>/$CI_PROJECT_PATH/latest/` refreshed alongside it on every publish.
* single-slot: `$REPORTS_ROOT/<slot>/`.

`<tool>` (per-run) or `<slot>` (single-slot) is a short, fixed name the producer's own job declares once
(e.g. `qodana`) — it is that job's contract, not a value computed at runtime. `$CI_PROJECT_PATH` nests
every per-run producer's tree under the repository that produced it, so two projects vendoring the same
producer (e.g. two Java-stack repositories both running the Qodana job) never collide under the same
`<tool>` root.

**Use `CI_PIPELINE_IID`, never `CI_PIPELINE_ID`.** `CI_PIPELINE_ID` is scoped such that it expands to
nothing when used inside `environment:name` — a job that built its per-run path from `CI_PIPELINE_ID`
there does not fail loudly, it silently resolves to a path with an empty pipeline segment, which
different pipelines then collide on. This has already cost one sibling repository three pipelines
silently overwriting a single environment before the mistake was noticed. `CI_PIPELINE_IID` does not
have that failure mode and is the only variable this contract permits for the pipeline segment of a
per-run path.

## The tier switch — `REPORTS_ROOT`

`REPORTS_ROOT` is the single variable that switches a producer between two tiers, and it is the whole
of the switch — no second variable, no per-producer opt-out:

* **Unset.** The publish step this document describes simply does not exist for that run: the output
  stays an ordinary GitLab job artifact (see "Artifact `expire_in`" below) and nothing about the job
  fails. This is what keeps a producer portable to a consumer who has vendored no publishing host at
  all — running the producer costs that consumer nothing extra and asks nothing of their
  infrastructure.
* **Set.** The publish step runs, and the output is copied into `$REPORTS_ROOT` under the path shape
  above, in whichever mode the producer declared.

## Mandatory fail-stop

When `REPORTS_ROOT` is set but the directory it names is not actually mounted into the job (a runner
misconfiguration, a volume that failed to attach, a typo in the mount path), the publish step **MUST
fail the job loudly** — never report success having copied nothing. A publish step that treats a
missing mount as "nothing to do, exit 0" is exactly the silent-loss failure mode this whole contract
exists to prevent: the output looks published from the pipeline's point of view, and the loss is
discovered only much later, if at all, by someone looking for an output that was never actually
written. Check that the target directory exists (and is writable) before copying into it, and fail the
job non-zero, with an explicit message naming the missing path, when it does not.

## Retention semantics

Applies to the per-run mode only — single-slot has nothing to retain by construction (there is only
ever the one, current copy).

* **Keep the last N per (tool, project).** The unit retention is scoped to is the pair of the
  producer's `<tool>` name and `$CI_PROJECT_PATH` — the same pair the path shape above nests under —
  never the whole `$REPORTS_ROOT` tree and never a single global count across every producer.
* **N is a per-tool default, not per-repository.** Different producers put very different pressure on
  storage for the same "N runs" — a Playwright report carrying traces and video is orders of magnitude
  heavier than a Qodana report — so the retention count is a property of the producer (`<tool>`), set
  once for every project that vendors it, not a value a given repository tunes for itself.
* **Mandatory floor: the last successful output of a source is never deleted, whatever N says.**
  Deletion here is irreversible — there is no undo and no recycle bin for a publishing host's own
  storage — so a retention sweep that would otherwise evict every output of a `(tool, project)` pair (N
  reached zero, or the pair's most recent run happens to fall outside an otherwise-correct N-window
  count) MUST instead retain that last successful one. A source with no surviving output at all is
  worse than a source with one stale output; the floor exists precisely to make that trade explicit
  rather than letting a retention sweep make it by accident.

## Artifact `expire_in` — the transport's backstop, not the archive

A producer job still declares an ordinary GitLab `artifacts: expire_in:` on the output it uploads as a
job artifact, exactly as it would with no `REPORTS_ROOT` tier in play at all. That declaration is the
**transport's** backstop — it bounds how long GitLab's own artifact storage carries the transient,
per-job copy — and nothing more. It is never the archive of record: where `REPORTS_ROOT` is set, the
publishing host's own copy (governed by the retention semantics above, including the mandatory floor)
is the durable one, and the two lifetimes are independent — a short `expire_in` on the GitLab artifact
does not shorten what the publishing host retains, and a long `expire_in` does not substitute for the
host's own retention or its floor.
