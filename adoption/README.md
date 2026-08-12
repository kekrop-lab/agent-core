# Adoption Notes — Format

This directory is the second, structured channel for telling a consumer what a release of this
repository asks of it — next to, and deliberately narrower than, the prose release notes GitLab
records as the tag's Release object (`workflow.md` §12 step 8). Where release notes are prose for a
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
item** — normally one `##` heading per item, its title naming the knob or change in a few words. Each
section states, in this order, and explicitly enough that skipping straight to one field still answers
its question on its own:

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
  an invocation (`workflow.md` §12 step 8 and `task-close.md`'s adoption-entry section state the same
  requirement for the entry this field belongs to). An entry that says a new capability is available and
  stops there has not told the reader what to decide; it has only told them something happened.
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

An entry never names an internal tracker item — no bare `#<iid>`, no issue/task link, no "shipped
across #N and #M" footer. Same rule, and the same reason, as the sibling release-notes artifact
(`workflow.md` §12 step 8, "no tracker iid links (the items are internal to this tracker)"): this
project's tracker is local-only and not mirrored to the public repository every consumer clones, so a
tracker reference here is a dangling link to a reader who is not this project's own Architect. State
the originating mechanism in plain prose instead (a file path, a job name, a hook name — whatever
"What appeared" already names), never the iid that produced it.

## Worked example

`adoption/v1.15.0.md`, in this same directory, is the first real file and is written to this format —
read it alongside this spec when writing a new entry.
