# Java Stack — Maven Build Gates & Version Single-Sourcing

Stack-specific instance of the build-gate and versioning template the `devops`/Architect roles rely on;
those roles reach this file through this layer's `index.md` (see `README.md` here). Project-specific
mechanics (which pom, which module map, the exact release-verification recipe) stay in the consumer's
own `project_patterns.md` and its release rules — this file carries only the Maven-generic template.

## Compiler gate: "zero warnings" measured under `-Xlint:all` + `-Werror`

* Configure `maven-compiler-plugin` **once**, in your root `pom.xml`'s `<pluginManagement>`, with
  `<compilerArgs>-Xlint:all,-processing</compilerArgs>` plus `-Werror`. Every module inherits it, so a
  plain `mvn test` measures the bar, and a warning **fails** the build instead of merely printing —
  the compiler leg is machine-enforced (CI and locally), not read by eye.
* **Do NOT try to pass this flag on the command line.** `-DcompilerArgument` has no user property and
  is silently ignored; `-Dmaven.compiler.compilerArgs` does not exist. The pom is the only route — a
  "0 warnings" run obtained any other way is a false negative.
* **Two recorded exclusions/limits, so the gate is never read as stronger than what it delivers:**
  * **`-processing` is excluded.** It fires for every annotation no processor claims — including ones
    no processor is ever meant to claim, and for an `@AutoService`-style processor that runs and does
    emit its output but conventionally returns `false` from `process()`. It reports "not claimed", not
    "not processed", so it is structurally unable to reach zero and would only train you to ignore the
    gate.
  * **The `path` category is inert** under Maven's default in-process (`javax.tools`) compilation —
    file-manager diagnostics are not emitted. Enforcing it needs `<fork>true</fork>`, a separate
    decision with its own build-time cost.
  * Every other lint category is live — verify with a positive control (a deliberately dirty input),
    never assume zero from a quiet build.
* **The IDE-inspection leg is a separate, heavier gate** (a full static-analysis / "Inspect Code" run)
  that fires at merge/freeze/release checkpoints, not per commit — a multi-minute analysis demanded
  on every commit is not honoured in practice, and an unmeasurable gate is worse than no gate. Wire it
  into CI on the merge-request pipeline; the exact tool/command and known-noise triage list are
  project-specific and live in the consumer's own docs.

## Version single-sourcing: `<revision>` + `flatten-maven-plugin`

* The reactor version lives in **one place**: a `<revision>` property in the root `pom.xml`. Every
  module inherits it (`<parent><version>${revision}</version></parent>`); intra-reactor dependencies
  reference `${project.version}`, never a literal version.
* `flatten-maven-plugin` (`flattenMode = resolveCiFriendliesOnly`) rewrites `${revision}` to a
  **literal** version in the installed/published poms, so downstream consumers can resolve them —
  the unresolved property form is a Maven-internal convenience only.
* **Bumping the version = editing the one `<revision>` line**, plus keeping `flatten-maven-plugin`
  intact; nothing else in the reactor should ever hold a literal version.

## `-SNAPSHOT` convention

* Between releases, your trunk sits on `X.Y.Z-SNAPSHOT` and the version line is **not** touched during
  normal development.
* A `-SNAPSHOT` version is **never tagged** — it is by definition mutable, still moving. Tag only a
  release commit that has dropped the `-SNAPSHOT` suffix.
