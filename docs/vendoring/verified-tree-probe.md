### VEN-VTP-1 — A tag pipeline and a release merge-request pipeline each carry exactly one verified-tree probe job
- **kind:** req
- **depends:** UI-WEB-142

On a `vX.Y.Z` tag pipeline the vendored CI fragment defines one probe job, in an early stage and on a small image. It asks the GitLab API whether the tagged tree was already verified green by the release merge request's pipeline. On a merge-request pipeline whose source branch is `chore/release-vX.Y.Z` the same job asks instead about the branch's push pipeline of the same commit. Its `rules:` are the exclusion rule of UI-WEB-142 first and then exactly two, the tag rule and the release merge-request rule, so it exists on no other pipeline.

### VEN-VTP-2 — The probe declares the tree verified only when every one of five conditions holds on a tag pipeline
- **kind:** req
- **depends:** VEN-VTP-1

(1) A merged merge request exists whose source branch is `chore/release-<tag>` and whose target is the default branch. (2) The merge request's own pipeline (source `merge_request_event`, ref `refs/merge-requests/<iid>/head`) for its final head commit is `success`. (3) The tag commit's tree equals the tree of that head commit. (4) At least one heavy job named in the declared list ran in that pipeline and succeeded. (5) All of the above were read without an API error.
Any one failing condition makes the verdict "not verified". The declared jobs are judged one by one: one that is missing, skipped or failed there does not change the verdict while another succeeded, and runs in full.

### VEN-VTP-3 — The probe never fails the pipeline and gives a one-line reason when the tree is not verified
- **kind:** req
- **depends:** VEN-VTP-2

The probe job ends successfully whatever it finds. On an API error, a missing merge request or push pipeline, a pipeline that is not `success`, no declared job succeeded, or a tree mismatch, the verdict is "not verified" and the job prints one line naming the reason. A probe that cannot decide therefore costs nothing but the full run of the heavy jobs. On a verified verdict the probe's log line names every declared job that did not succeed in the evidence pipeline.

### VEN-VTP-4 — The probe's verdict is a plain file artifact carrying the evidence pipeline id and the current pipeline id as a nonce
- **kind:** req
- **depends:** VEN-VTP-2

The probe publishes the file `verified-tree.env`, a plain artifact and not a dotenv report, because project and pipeline variables outrank dotenv values and could forge them. On a verified verdict it holds `VERIFIED_TREE_VERDICT=verified`, `VERIFIED_TREE_EVIDENCE_PIPELINE` (the evidence pipeline id), `VERIFIED_TREE_NONCE` (the probe's own `CI_PIPELINE_ID`) and `VERIFIED_TREE_JOBS_VERIFIED` (exactly the declared jobs that succeeded there). On a not-verified verdict it holds only `VERIFIED_TREE_VERDICT` and `VERIFIED_TREE_REASON`.

### VEN-VTP-5 — A heavy job skips only on a verified verdict file with a matching nonce, and otherwise runs in full
- **kind:** req
- **depends:** VEN-VTP-4

The skip script reads only that file, never a `VERIFIED_TREE_*` environment variable. It prints `tree already verified at pipeline <id> (job <name>)` and exits 0 only when the verdict is verified, the nonce equals its own `CI_PIPELINE_ID`, the evidence id is numeric and its own job name is in the verified job list. Anything else, including no file, runs the job in full.
`FORCE_FULL_TESTS` or `VERIFIED_TREE_FORCE_FULL`, non-empty and not `0`, forces a full run. When the default branch moved after the release merge request merged, the trees differ and the job runs in full.

### VEN-VTP-6 — On a release merge-request pipeline the probe reuses the branch's push pipeline for the same commit, and no other branch pipeline is affected
- **kind:** req
- **depends:** VEN-VTP-1, VEN-VTP-3, VEN-VTP-4, VEN-VTP-5

On a `merge_request_event` pipeline whose source branch is `chore/release-vX.Y.Z`, the probe finds the newest push pipeline of that branch for exactly `$CI_COMMIT_SHA`. It declares the tree verified only if that pipeline is `success` and at least one declared heavy job succeeded in it, with the file, nonce and never-fail rule of VEN-VTP-3 to VEN-VTP-5. A running or pending, missing, other-sha, failed-pipeline or no-green-job case is "not verified" with a reason, and the probe never waits. The probe job does not exist on a task-branch merge-request pipeline, a task-branch pipeline or the push pipeline of a release branch, and a heavy job's behaviour there is unchanged: it runs in full. Push-only jobs are untouched.

### VEN-VTP-7 — `java-qodana` uses the verified-tree probe on the tag and release merge-request cases
- **kind:** req
- **depends:** VEN-VTP-5, VEN-VTP-6, UI-WEB-142

In `stack/java/ci/qodana.yml` the tag-pipeline and release merge-request cases of `java-qodana` follow VEN-VTP-5, with no `needs:` on the probe: the verdict file reaches later-stage jobs through default artifact dependencies. Its `rules:` are the exclusion rule of UI-WEB-142 first and then its three cases, and its release-branch push case is unchanged. The tag case still defines the job for the publish and deploy `needs:`; the third case stays non-redundant exactly when the trees differ.

### VEN-VTP-8 — A consumer may apply the verified-tree probe to its own heavy jobs
- **kind:** req
- **depends:** VEN-VTP-3, VEN-VTP-4, VEN-VTP-5, VEN-VTP-9

The vendored fragment is an opt-in: a consumer names its own heavy jobs in the probe's declared list, adds nothing for ordering, since the file reaches jobs of later stages by default, and wraps each job's script with the skip rule of VEN-VTP-5. A job with its own `dependencies:` or `needs:` must include the probe job, or it runs in full. A job absent from the `VERIFIED_TREE_JOBS_VERIFIED` list of VEN-VTP-4 is never skipped, and a consumer's own job that is not wired this way sees no change. A consumer's own value of the declared list replaces the default of VEN-VTP-9, so a shipped job it leaves out runs in full.

### VEN-VTP-9 — `java-verify` finishes early on a tree the verified-tree probe found green for it
- **kind:** req
- **depends:** VEN-VTP-2, VEN-VTP-4, VEN-VTP-5, VEN-VTP-6

The default declared list `VERIFIED_TREE_JOBS` of the probe is `java-qodana java-verify`. The first `script:` line of `java-verify` in `stack/java/ci/java-verify.yml` is the skip rule of VEN-VTP-5, with no `needs:` on the probe, so on the tag and release merge-request cases the job finishes early under the same guarantees as any wired heavy job. An early finish uploads no JaCoCo artifact, no JUnit report and no coverage number; those are in the evidence pipeline the log line names. `java-agent-layers-check` shares the job's project hook but has no skip rule and runs in full.
