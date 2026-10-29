### TOOL-PHOOK-1 — A fragment hook named .<job>-project is a consumer-owned extension point discovered from the fragment's extends values
- **kind:** req

`discover_ci_fragment_hooks()` reads every `extends:` value of every fragment in all three shapes GitLab accepts: an inline scalar, an inline bracketed list, and a block list of `- .foo` items (flat-YAML `awk`, no `yq`).
A value matching `.*-project` (a leading dot and a `-project` suffix, nothing else about the name) is recorded once, in first-seen order (layer order, then file name).
An `extends:` value of any other shape, such as a hidden job the fragment defines itself, is ignored without error. The hook is the channel for what a job-level `variables:` string cannot express (`services:`, extra `rules:`, `tags:`).

### TOOL-PHOOK-2 — A missing project hook is seeded once as a stub outside the managed block and an existing one is never touched
- **kind:** req

`seed_ci_project_hooks()` checks only the consumer's own `.gitlab-ci.yml` content outside the managed block, never resolving an `include:` chain, for a top-level key of that exact name (`grep -qE "^<hook>:"`, tolerant of CRLF).
When absent it appends the comment `# project-owned - edit freely; agent-core never regenerates this`, then `<hook>:` and an indented `  variables: {}`, and prints a CI wiring notice. When present, hand-filled or seeded earlier, nothing is written and the lines survive byte for byte.
It is the same "seed only when absent, never overwrite" contract Step 5 applies to `project_params.md` and its siblings.

### TOOL-PHOOK-3 — The seeded stub is variables: {} because an empty mapping is rejected by GitLab's CI Lint
- **kind:** info

Found live on a disposable scratch branch against this instance's CI Lint API: `.probe-project: {}` (extended by a real job) failed with `jobs:<hook> config can't be blank`, even though a hidden job never runs standalone.
`.probe-project:` with `variables: {}` linted clean, and the `merged_yaml` of a job extending it equalled the same job without `extends:` apart from the harmless empty `variables`.
It is therefore the minimal value that lints clean and merges as a no-op.

### TOOL-PHOOK-4 — Stage detection ignores project hooks and runs before seeding so that seeding is idempotent
- **kind:** req

In `wire_gitlab_ci()` the order is load-bearing: (1) stage detection reads a copy of the consumer's content with every project-hook block stripped (`ci_content_without_project_hooks()`), computed before seeding; (2) `seed_ci_project_hooks()` appends missing hooks to the unfiltered content; (3) `has_content` (whether consumer content is printed ahead of the managed block, with a blank-line separator) is computed after step 2.
A hook that is already present never counts as the consumer's own content, so a re-run does not flip the stage and a second run is byte-identical to the first.

### TOOL-PHOOK-5 — Swapping the order of the three wiring steps reopens a defect, found by the two-run idempotence check
- **kind:** info

Without the stage filter, the run after the one that first seeds a hook would see it in the content and the "any non-comment line" test would flip the block from `stages: [verify]` (nothing of the consumer's own yet) to the four-stage default list with `verify` (what own content without `stages:` gets): a self-inflicted non-idempotent side effect.
Computing `has_content` before seeding would reopen the "nothing printed" case for a consumer who had nothing of their own.
### TOOL-PHOOK-6 — A hook name that a fragment both extends and defines as its own top-level key is a hard stop
- **kind:** req

`preflight_ci_fragment_hook_collisions()` runs after `validate_ci_fragment_jobs()` and before `preflight_ci_fragment_collisions()`, once the hook list and the fragment key list are populated.
It refuses a name in both, because the stub written outside the managed block and the fragment's own definition spliced inside it would produce a duplicate top-level key; it refuses rather than guess which should win, and nothing is written.
The seeding presence check reads only the consumer's own file, so it cannot see this fragment-versus-fragment clash.
