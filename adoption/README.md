# Adoption Notes — Format

This directory is the second, structured channel for telling a consumer what a release of this
repository asks of it — next to, and deliberately narrower than, the prose release notes GitLab
records as the tag's Release object (the release plan's `release-notes` step). Where release notes are prose for a
human reader, an adoption entry is written to be read equally by a human and by an agent: one item,
one fixed shape, no inference required to tell "must act" from "safe to skip".

**Not vendored — read this directly from this repository's own tree.** Nothing under `adoption/` is
copied into a consumer's `.claude/`; see `docs/reference.md`, "The layer seam", for what that means and
why it holds by construction rather than by convention.

## File naming

One file per release, named exactly after its tag: `v<X.Y.Z>.md` (e.g. `v1.15.0.md`), matching the
git tag verbatim including the leading `v`.

**A missing file is the normal case.** Most releases ask nothing of a consumer — wording fixes,
internal refactors of this repository's own tooling, a new role behavior with no project-owned knob
attached. Do not create an empty or placeholder file for such a release; its absence *is* the answer
("nothing to decide here"). Author a file only for a release where at least one item genuinely
qualifies (see "When an item belongs here" below).

## Shape of a file

A short paragraph identifying the release may open the file, but the substance is **one section per
item** — normally one `##` heading per item, its title naming the knob or change in a few words. As of
this release, that heading is also mechanically required to lead with the originating Task's iid —
`## #NNN — <title>` — see "No tracker references" below for the exact shape and why. Each section
states, in this order, and explicitly enough that skipping straight to one field still answers its
question on its own:

* **What appeared** — the change itself, in plain prose: what is new or different, named precisely
  enough that a reader can match it against their own project (a file path, a job name, a variable
  name, a hook name — whatever the reader would grep for).
* **Who it concerns** — which layer this belongs to (`core`, `tooling`, `stack/<name>`, or a specific
  file/job within one), so a reader who has not vendored that layer can tell at a glance that this
  section does not apply to them and move on without reading the rest of it.
* **What to decide** — the concrete action available: a value to set, a hook to fill in, a file to
  create, a setting to flip. Phrased as something the reader actually does, not as a restatement of
  "what appeared". **Where the only way to act on it is to run something, this field carries that
  command itself, verbatim and ready to paste** — never a description the reader has to turn back into
  an invocation (the release plan's `adoption-notes` step and the `adoptionEntryText` parameter of `report_finalize` state the same
  requirement for the entry this field belongs to). An entry that says a new capability is available and
  stops there has not told the reader what to decide; it has only told them something happened.
  **For a new opt-in layer the command is the sync with an explicit layer set**, never a hand-run
  `bootstrap.sh`: `/sync-instructions --layers <current layers>,<new layer>` locally (or the same
  argument on `/sync-instructions-turnkey`), or the `AGENT_CORE_LAYERS` variable set to that same full
  set when pressing the CI sync button. The set is the consumer's FULL set plus the new layer (a set that
  drops a layer is refused), and the layer and the project files it seeds then arrive in the same bump
  commit as the tag. The `--layers` argument is read by the sync script the consumer already vendors,
  so it takes effect only from the sync after the one that brought that script in: on the first sync to
  the release that ships the argument it is silently ignored. The `AGENT_CORE_LAYERS` variable has no
  such gap: the target tag's own `apply.sh` reads it, so a note for a layer shipped in that same release
  (or earlier) says to use `AGENT_CORE_LAYERS=<full set>` on that first sync, and `--layers` from the
  next one on.
* **What happens if it is ignored** — load-bearing, never omitted. This is what separates "must act"
  from "safe to skip": for most items, ignoring it is completely safe and this line should say so
  plainly (e.g. "nothing changes; the previous behavior is preserved") — silence here would leave a
  reader guessing whether inaction is dangerous.

## When an item belongs here

**Only when a consumer has something to decide.** A pure internal change — wording, an internal
refactor of this repository's own `tooling/`, a documentation reorganization, a fix that changes no
consumer-visible behavior — does not get an entry, however large the diff. The test is not "did
something change" but "does a consumer now face a choice they did not face before, or a default that
changed under them".

## Language

English, per this project's language contract (`AGENTS.md` §0) — this is a repository file read by
both humans and agents across every consumer, not a user-facing chat surface subject to
`communication_language`.

## No tracker references

**In the BODY of an entry** — the four fields listed under "Shape of a file" above — the rule is
absolute: an entry never names an internal tracker item there — no bare `#<iid>`, no issue/task link,
no "shipped across #N and #M" footer. Same rule, and the same reason, as the sibling release-notes
artifact (the release plan's `release-notes` step, "no tracker iid links (the items are internal to this tracker)"):
this project's tracker is local-only and not mirrored to the public repository every consumer clones,
so a tracker reference in the body is a dangling link to a reader who is not this project's own
Architect. State the originating mechanism in plain prose instead (a file path, a job name, a hook
name — whatever "What appeared" already names), never the iid that produced it.

**The `##` HEADING itself is the one deliberate exception, decided explicitly rather than left to
accident.** A heading is REQUIRED to lead with the originating Task's iid, `## #NNN — <title>` (or, for
a Tech-Writer consolidation folding several Tasks into one section, a comma-separated list — see
`adoption/v2.0.6.md`'s `## #366, #368, #369 — MCP tools fix and recomputation`). This is not a
dangling link the way an inline body reference would be: nobody reading the heading is asked to go
look the number up, the descriptive title after the em dash stands on its own, and the number instead
serves as a stable, mechanically-checkable **anchor** — the tooling identity key
`tooling/milestone-reconcile-adoption.sh` needs to compare "which Tasks recorded an adoption answer"
against "which sections this file actually carries" as SETS, not merely as counts (two errors in
opposite directions otherwise cancel and a genuinely missing entry looks reconciled).

**Decision record (2026-08-30, Task #404).** The heading anchor stays as the mechanical identity key.
This is a **new interpretation** that splits heading from body — NOT a restatement of what the body-ban
always meant, and NOT codification of universal prior practice; say so plainly rather than dressing a
convenient reading up as continuity. The honest history: `v1.15.0` through `v2.0.3` — 21 of 25
pre-existing files — use purely descriptive headings with no tracker anchor at all. The `#NNN — ` shape
appears partway through `v2.0.4` and becomes consistent from `v2.0.5` on. It stays anyway, for two
reasons worth recording rather than leaving as an accident: the shape has already shipped in three tags
(`v2.0.4`, `v2.0.5`, `v2.0.6`), so changing it now would make this release inconsistent with its own
recent predecessors; and a mechanical reconciliation needs some identity key, of which this is the only
one already present in the artifact today. An alternative was considered and deliberately deferred: an
HTML-comment anchor beneath the heading, invisible to a reader, machine-readable, and needing no
reinterpretation of the ban at all. It was not taken now because it would mean rewriting every heading
in this release's file mid-release; it remains available later. Older files keep their descriptive
headings — nothing is retrofitted. The mechanical gate only ever runs against the current release's
file.

## No closing-keyword phrasing

**Nowhere in the file** — the opening paragraph included, not only the four body fields "No tracker
references" above governs — may a work item be referenced with a GitLab closing-keyword phrase: a verb
from close/closes/closed/closing, fix/fixes/fixed/fixing, resolve/resolves/resolved/resolving, or
implement/implements/implemented/implementing, immediately followed by an item reference (`#N`,
optionally `owner/repo#N`). This binds independently of, and in addition to, "No tracker references"
above — that rule already keeps a bare `#<iid>` out of the four body fields, but the file's own opening
paragraph is not one of them, and a closing-keyword phrase there is exactly what caused the incident this
rule exists to prevent (`v2.5.2.md`'s own opening line, "This release closes Issue #615", read inside a
consumer project — see below).

**Why:** an adoption note is read inside a CONSUMER's own project, not only here. `#N` on a consumer's
own GitLab instance resolves against that consumer's OWN tracker, not this repository's — a coincidence
of numbering, not a real reference. A closing-keyword phrase written against THIS repository's own issue
therefore reads, wherever the note's text reaches a consumer's own merged MR description or commit (the
sync job's own log/stdout always carries the full note text, and a version's note is linked — never
inlined — from the bump-MR description as of Task #641, but the note file itself is still read directly,
quoted, and pasted by a human following `/sync-instructions-turnkey`), as a command to close THAT
consumer's unrelated item `#N`. State the originating mechanism in plain prose instead ("fixes the ...
defect", no verb+reference pairing at all) — the same shape "No tracker references" above already asks
for in the body, just without exempting the opening paragraph.

## Worked example

`adoption/v1.15.0.md`, in this same directory, is the first real file and is written to this format —
read it alongside this spec when writing a new entry.
