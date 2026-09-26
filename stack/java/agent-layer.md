# Java Stack — Publishing an Agent Layer

Describes how a Java library, built against agent-core's own published parent POM
(`maven-parent.md`), ships its own framework/library-specific agent rules as a separate Maven
artifact next to its jar — never inside the jar itself, so the rules never leak into application
runtime.

## Why this exists

Some agent rules are specific to one library or framework, not to agent-core's own portable
vocabulary, and change in lockstep with the library's own behavior. Duplicating them by hand into
every consumer, or growing a dedicated stack layer inside agent-core for a private or
framework-specific library, both keep the rules out of step with the code they describe. Instead,
the library publishes its own rules next to its jar, at the exact version a consumer's `pom.xml`
already pins — a consumer picks them up through its own dependency version, with no second version
to track.

## What gets published

* A separate artifact at the same `groupId:artifactId:version` as the library's own jar — classifier
  `agent-layer`, type `zip`. Never inside the jar itself.
* Zip root: `index.md`, in exactly the same role-table format as any `stack/<name>/index.md`
  (`role | file | when`), plus every file it names. A single file may serve more than one role.
* An optional compatibility marker naming the minimum agent-core vocabulary version the layer's
  content assumes — see "Compatibility marker" below.

## Enabling packaging: one property, off by default

Add to the module's own `<properties>`:

```xml
<properties>
  <agent-layer.enabled>true</agent-layer.enabled>
</properties>
```

This activates a profile the published parent POM already carries (see `maven-parent.md` for how a
module takes that POM as `<parent>`). A module that never sets this property builds and publishes
nothing extra — the profile stays inactive, no plugin runs, no zip is created or attached.

## Directory layout

Fixed convention, not configurable: `src/agent-layer/` at the module's own root, alongside
`src/main/`. Everything under it becomes the zip's own root — `src/agent-layer/index.md` becomes the
zip's own `index.md`, `src/agent-layer/foo.md` becomes the zip's own `foo.md`, and the same for any
subdirectory underneath.

## `index.md` format and authoring rules

Same shape as any `stack/<name>/index.md`: a role table (`role | file | when`) naming every file a
role reads, `when: always` or `when: on-demand: <trigger>`. Refer to agent-core's own portable
concepts (roles, labels, the workflow contract) **by name**, never restate their definitions — a
reader already has agent-core's own vendored files loaded. Content here is the library's own
knowledge — schema or API conventions, migration rules, anything a role needs that agent-core cannot
know because the library is not agent-core's own dependency.

## Build-time sanity check

Packaging fails, before any zip is written, when:

* the module has `agent-layer.enabled=true` but `src/agent-layer/` does not exist, or carries no
  `index.md`;
* `index.md`'s own role table names a file that is not actually present under `src/agent-layer/`;
* `index.md` declares the compatibility marker (below) more than once, declares one that does not
  match its required form exactly, or declares one after the role table's own header row.

A layer that would unpack into a broken role table, or an ambiguous/malformed compatibility claim,
is never published — the build fails naming exactly what is wrong, rather than shipping a zip a
consumer's own sync step would fail to resolve or trust.

## Compatibility marker

Optional. At most **one** line, **anywhere in `index.md` before the role table's own header row**
(the `| role | file | when |` line) — never relying on an "index.md always starts with a
machine-facing comment" assumption, which nothing requires of a third-party layer's own `index.md` —
matching **exactly**:

```
<!-- agent-core-min-version: vX.Y.Z -->
```

**The version uses the `vX.Y.Z` form — with the leading `v` — never the bare `X.Y.Z` form.** This is
the same spelling already used everywhere agent-core's own version is recorded machine-readably:
`.claude/instructions.yml`'s own `tag:` field, and every vendored file's own `VENDORED from
agent-core@vX.Y.Z` header. Matching that spelling here, rather than inventing a second one, means a
future consumer-side check can compare this marker's value directly against that same `tag:` field
with no format translation of its own.

States the minimum agent-core version whose vocabulary (roles, labels, the review/QA closure model)
the layer's own content assumes. Picking that value up at sync time (comparing it against a
consumer's own vendored version) is not this layer's own job — nothing here enforces it beyond the
shape check above; this spelling is fixed so a future consumer-side check has one format to read.
The packaging build DOES reject a malformed, duplicated, or wrongly-positioned marker outright (see
"Build-time sanity check" above) — a library author gets the shape error at build time, not at some
later, unrelated consumer's sync step.

Example, in a library's own `src/agent-layer/index.md`:

```
<!-- machine-facing: auto-read by every role's SKILL.md Project Patterns rule. -->
<!-- agent-core-min-version: v2.8.0 -->
# <Library> — Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
```

(The `machine-facing` line above is this repository's own `stack/*/index.md` convention, kept here
only because a role table usually wants one — it is not itself required by this layer's own
packaging or the marker's position rule; only the marker's own line, and its position before the
role table's header row, is checked.)

## What this recipe deliberately does not decide

* Which files a layer actually contains, or their content — that is the library's own subject
  matter.
* How a consumer picks the layer up (a sync script, a `.claude/instructions.yml` entry, a committed
  `.claude/stack/<artifactId>/` copy) — a separate, consumer-side concern.
