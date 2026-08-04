# Module Lifecycle & Review Closure (project)

**Project-specific — on reuse, rewrite or delete this file wholesale.** It is imported into
`AGENTS.md` as **Part 3** and loaded every session.

## Part 3: Module Lifecycle & Review Closure — Not Applicable Here

This repository (`agent-core/instructions`) is a layered-instructions **source**, not a software
codebase with compiled modules, a compiler/lint gate, or Bucket-A invariant tests. The Active/Frozen
lifecycle and the Bucket A / Bucket B closure model (the portable Part 3 shape this file replaces) are
built for exactly that kind of codebase and do not fit a repo whose only artifacts are markdown
(`core/`, `stack/<name>/`, `README.md`) and one bash script (`bootstrap.sh`).

There is nothing here to freeze: every vendored file under `core/` and `stack/<name>/` is either
correct as merged, or fixed by an ordinary follow-up edit reviewed through the normal MR flow
(`AGENTS.md` Part 2 §3). No module ever enters a narrowed-review "Frozen" state, and no reviewer
mandate is narrowed by this file.

This stub exists solely so the `@module-lifecycle.md` import in `AGENTS.md` resolves to something
explicit, rather than a role silently assuming a per-module lifecycle model that does not apply to
this project. If this repository ever grows genuine build/test artifacts (e.g. a test harness for
`bootstrap.sh`), replace this stub wholesale with a real Part 3 — do not retrofit the framework model
piecemeal.
