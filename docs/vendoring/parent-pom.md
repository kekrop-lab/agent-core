### VEN-POM-1 — The parent POM is published to Maven Central, signed, as `org.kekrop.agent-core:agent-core-parent`
- **kind:** req

The published artifact of `pom.xml` at the repository root has groupId `org.kekrop.agent-core`, artifactId `agent-core-parent` and packaging `pom`. It is published to Maven Central, signed.

### VEN-POM-2 — The parent has its own version, written in `pom.xml` and raised by hand
- **kind:** req
- **depends:** VEN-POM-1

The version of the parent is written in `pom.xml` and is raised by hand when `pom.xml` changes. It is not taken from the release tag. The first version on Maven Central is `1.0.0`. The published pom carries a literal version of its own.

### VEN-POM-3 — The `revision` property a child inherits is not the parent's version
- **kind:** req
- **depends:** VEN-POM-2

The `revision` property that a child of the parent inherits never takes the parent's version as its value. A child that does not declare `revision` builds as `0-SNAPSHOT`.

### VEN-POM-4 — The parent POM carries the project metadata Maven Central requires
- **kind:** req
- **depends:** VEN-POM-1

`pom.xml` declares `name`, `description`, `url`, `licenses`, `developers` and `scm`. The license is MIT, as in `LICENSE`. The developer entry names the repository owner by name only and has no `email` element. `scm` has `connection`, `developerConnection` and `url`, and names the public repository.

### VEN-POM-5 — A child that declares no `licenses`, `developers`, `scm` or `url` of its own inherits the parent's
- **kind:** req
- **depends:** VEN-POM-4

A project that takes the parent and declares no `licenses`, `developers`, `scm` and `url` of its own inherits those of the parent, so its poms claim the MIT license, the parent's developer and the parent's repository. A project for which these are wrong declares its own.

### VEN-POM-6 — A child keeps the inherited `distributionManagement` and gets no publishing or signing step
- **kind:** req
- **depends:** VEN-POM-1

The `distributionManagement` that children inherit from the parent keeps working for them, so a consumer's own `mvn deploy` may rely on it. The upload of the parent to Maven Central does not depend on it. No publishing plugin and no signing step is active in a child build.

### VEN-POM-7 — The tag pipeline publishes the version of `pom.xml` only when Maven Central does not have it
- **kind:** req
- **depends:** VEN-POM-1, VEN-POM-2

On a `vX.Y.Z` tag pipeline, in project `3` only, the publish job asks Maven Central whether the version of `pom.xml` exists. When it is present, the job says so and ends green without an upload. When it is absent, which only a definite 404 answer means, the job signs, uploads, waits for validation and publishes. On any other answer, such as a network error or a 5xx, the job is red and the version is not read as absent.

### VEN-POM-8 — A failed publish is red with its reason, and a retry never uploads a second time
- **kind:** req
- **depends:** VEN-POM-7

A rejected validation, a missing credential or a failed signature ends the publish job red with the reason printed. A missing credential is refused before anything is uploaded. A retry of the job after a success is green, as the version is then present (VEN-POM-7). A retry while an earlier upload is still being published either uploads nothing or fails with a clear message.

### VEN-POM-9 — Nothing more is published to the private Maven registry
- **kind:** req
- **depends:** VEN-POM-1

The parent is not published to the Maven registry of the private GitLab instance. The versions already there are not touched.

### VEN-POM-10 — A release-branch pipeline rehearses the upload of a version Maven Central does not have, and never publishes
- **kind:** req
- **depends:** VEN-POM-7

On a pipeline of a release branch `chore/release-vX.Y.Z`, when the version of `pom.xml` is not on Maven Central, the whole upload runs as a user-managed deployment under a throwaway version, waits for validation and then drops the deployment, also after a failure or a cancel. The rehearsal can never publish. When the version is already on Maven Central it does nothing and is green.

### VEN-POM-11 — The merge-request pipeline refuses a changed `pom.xml` whose version did not rise
- **kind:** req
- **depends:** VEN-POM-2

When `pom.xml` differs from the `pom.xml` of the latest `vX.Y.Z` tag, its version must be strictly greater than the version in the tag's file; otherwise the merge-request job is red and says what to raise. An unchanged `pom.xml` passes. The change from the tag-derived version to `1.0.0` passes. The check needs no network access to Maven Central.

### VEN-POM-12 — The signing key and the Central token come from protected CI/CD variables and never leak
- **kind:** req
- **depends:** VEN-POM-1

The signing key and the Central token are protected CI/CD variables of project `3`, provisioned by the user: `SIGNING_KEY` (base64 of the armored private key), `SIGNING_KEY_PASSPHRASE`, `CENTRAL_TOKEN_USERNAME` and `CENTRAL_TOKEN_PASSWORD`. No value of any of them reaches a command line, a log, an artifact or the checkout, whether or not GitLab masks that variable.
