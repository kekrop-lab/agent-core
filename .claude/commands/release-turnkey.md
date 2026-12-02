---
model: opus
description: Human gate — run a milestone's remaining open work to completion by the existing dispatch/close machinery, then drive the release with the release_plan tool and cut the tag, in one authorization. Stops instead of cutting whenever anything is left parked, and asks instead of cutting whenever a loose end surfaced during the run or an item was added to the milestone mid-run.
argument-hint: [vX.Y.Z milestone, required]
---
<!-- VENDORED from agent-core@v2.43.0 — do not edit here; open a task in agent-core -->

# /release-turnkey

This opens the **release turnkey** gate for the open milestone named here: $ARGUMENTS (required, `vX.Y.Z`; a bare `X.Y.Z` means the same).

What the gate authorizes, the two phases, the three outcomes between them and what it may never do are defined once, in the Architect core delivered at session start: sections "Gates" and "Release-readiness watch". This file adds nothing of its own.
