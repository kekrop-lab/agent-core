# CI job facts — agent-core / instructions

**Project-owned. Not vendored, not drift-guarded.** Split out of `.claude/project_params.md` §4 (the
`### CI job facts` block): the declared block is parsed by `scripts/check-ci-params-drift.cjs` and read
by no role as prose, so it lives apart from the file every role reads whole. Nothing in a consumer reads
this file — no vendored tool parses it.

Every job `.gitlab-ci.yml` defines has exactly one entry below. `scripts/check-ci-params-drift.cjs`
reads this fenced block and nothing else in this document — see that script's own header for the full
comparison model (existence both directions, stage, image, installs, rules, command, and
successSignature where declared) and its own explicit "what remains trusted" list.

```ci-job-facts
[
  {
    "job": "publish-release",
    "stage": "publish",
    "image": "alpine:3.20",
    "installs": [
      "git",
      "curl",
      "jq",
      "bash"
    ],
    "rules": "tag",
    "command": [
      "apk add --no-cache git curl jq bash >/dev/null",
      "bash scripts/publish-release.sh"
    ],
    "successSignature": null
  },
  {
    "job": "publish-maven-parent",
    "stage": "publish",
    "image": "maven:3.9-eclipse-temurin-17",
    "installs": [],
    "rules": "tag",
    "command": [
      "export MAVEN_ARTIFACT_VERSION=\"${CI_COMMIT_TAG#v}\"",
      "export CI_API_V4_URL=\"${PRIVATE_API_V4_URL_OVERRIDE:-$CI_API_V4_URL}\"",
      "echo \"publish-maven-parent - publishing pom.xml as ${MAVEN_ARTIFACT_VERSION} to project ${CI_PROJECT_ID}'s Maven Package Registry via ${CI_API_V4_URL}\"",
      "mvn --batch-mode --no-transfer-progress -s scripts/ci-maven-settings.xml -Drevision=\"${MAVEN_ARTIFACT_VERSION}\" -Dmaven.auth.header.name=Job-Token -Dmaven.auth.header.value=\"${CI_JOB_TOKEN}\" deploy"
    ],
    "successSignature": null
  },
  {
    "job": "contract-check",
    "stage": "publish",
    "image": "alpine:3.20",
    "installs": [
      "nodejs"
    ],
    "rules": "tag-or-release-branch",
    "command": [
      "apk add --no-cache nodejs >/dev/null",
      "export CONTRACT_CHECK_API_V4_URL=\"${PRIVATE_API_V4_URL_OVERRIDE:-$CI_API_V4_URL}\"",
      "export CONTRACT_CHECK_HOST=\"${CONTRACT_CHECK_API_V4_URL%/api/v4}\"",
      "export GITLAB_TOKEN=\"${CONTRACT_CHECK_TOKEN:?CONTRACT_CHECK_TOKEN is not set - a Maintainer/Owner must provision a masked+protected read_api PAT CI/CD variable before this job can run live (see this job's own comment)}\"",
      "echo \"contract-check - live run against ${CONTRACT_CHECK_HOST}\"",
      "node scripts/contract-check.cjs --host \"${CONTRACT_CHECK_HOST}\" --project \"kekrop-lab/agent-core/instructions\""
    ],
    "successSignature": null
  },
  {
    "job": "check-merge-gate-legs",
    "stage": "publish",
    "image": "alpine:3.20",
    "installs": [
      "nodejs"
    ],
    "rules": "tag-or-release-branch",
    "command": [
      "apk add --no-cache nodejs >/dev/null",
      "export CONTRACT_CHECK_API_V4_URL=\"${PRIVATE_API_V4_URL_OVERRIDE:-$CI_API_V4_URL}\"",
      "export CONTRACT_CHECK_HOST=\"${CONTRACT_CHECK_API_V4_URL%/api/v4}\"",
      "export GITLAB_TOKEN=\"${CONTRACT_CHECK_TOKEN:?CONTRACT_CHECK_TOKEN is not set - a Maintainer/Owner must provision a masked+protected read_api PAT CI/CD variable before this job can run live (see this job's own comment)}\"",
      "echo \"check-merge-gate-legs - live run against ${CONTRACT_CHECK_HOST}\"",
      "node scripts/check-merge-gate-legs.cjs --host \"${CONTRACT_CHECK_HOST}\" --project \"kekrop-lab/agent-core/instructions\""
    ],
    "successSignature": null
  },
  {
    "job": "closing-keyword-guard",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "git fetch origin \"$CI_MERGE_REQUEST_TARGET_BRANCH_NAME\"",
      "sh .claude/tooling/closing-keyword-guard.sh --default-branch \"origin/${CI_MERGE_REQUEST_TARGET_BRANCH_NAME}\" --ref HEAD --commit-channel-only"
    ],
    "successSignature": "OK: no closing-keyword references found in $COMMIT_COUNT commit(s) in $RANGE — MR title/description was NOT scanned (--commit-channel-only given)"
  },
  {
    "job": "closing-keyword-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/closing-keyword-guard.test.sh"
    ],
    "successSignature": "OK: all closing-keyword-guard.sh table-driven cases passed (commit-message channel + MR title/description channel + default-posture / --commit-channel-only)"
  },
  {
    "job": "hook-tokenizers-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/hook-tokenizers.test.sh"
    ],
    "successSignature": "OK: all hook-tokenizers.test.sh table-driven cases passed (glab-identity.cjs + bash-host-guard.cjs + gitlab-fence.cjs + gitlab-secrets-file-fence.cjs + commit-message-guard.cjs, shared shell-tokenize.cjs, host platform: $HOST_PLATFORM)"
  },
  {
    "job": "version-check-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/version-check.test.sh"
    ],
    "successSignature": "OK: all version-check.test.sh table-driven cases passed (live success behind/current writes the cache, live failure warns from a same-source cache with its own cached+dated marker, a live timeout stays bounded to its own overridden budget while still warning from cache, no-cache/corrupt-cache/wrong-source-cache all degrade to silence, a failed live lookup's own detached background refresh writes a fresh cache within a bounded poll, and a forced writeCacheAtomic() rename failure still exits 0 and leaves no stray *.tmp file)"
  },
  {
    "job": "parked-tasks-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/parked-tasks.test.sh"
    ],
    "successSignature": "OK: all parked-tasks.test.sh cases passed (four categories incl. label-missing via user comment and via park-answer note, system notes ignored, waiting-only, none parked is silent, GET-only with PAT, failures 401/refused/hang/no-PAT/no-config each one bounded line exit 0 without token leak, no architect server is silent)"
  },
  {
    "job": "worktree-isolation-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/worktree-isolation-guard.test.sh"
    ],
    "successSignature": "OK: worktree-isolation-guard.cjs is withdrawn as of #465 and unconditionally allows every case it used to deny (direct, sh -c-wrapped, env-wrapped, and here-doc-body-fed alike), including the exact shape that used to regress the Architect's own interactive session in the main checkout"
  },
  {
    "job": "git-bans-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/git-bans-guard.test.sh"
    ],
    "successSignature": "OK: git-bans-guard.cjs denies git remote set-url, git config [--replace-all] remote.<name>.url/pushurl sets (reads and unrelated keys stay allowed), a credential-shaped argument on a git command line (bare URL, -c remote.<name>.url=/pushurl=) without ever reproducing the matched secret in its own deny message, a force-push (-f/--force/--force-with-lease/+refspec), and --no-verify (git commit's own -n alias included, git push's own -n/--dry-run excluded) on git commit/git push — direct, sh -c-wrapped, env-wrapped, VAR=-prefixed, and here-doc-fed (quoted and unquoted delimiter alike) — while allowing an ordinary push, git remote -v/add, git push -n (dry-run), a non-git command containing the word push, a prose here-doc body, and the project's own sanctioned read-only credential-helper push recipe; and, as of #386, fails CLOSED (never open) once its shared MAX_RECURSION_DEPTH bound is reached with content still left uninspected"
  },
  {
    "job": "commit-identity-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/commit-identity-guard.test.sh"
    ],
    "successSignature": "OK: commit-identity-guard.cjs allows a git commit whose GIT_AUTHOR_*/GIT_COMMITTER_* match a §7 row (direct prefix, export+&&, sh -c-wrapped, --amend, the Architect's own inline row, here-doc-body-fed as of #397), fails open when project_params.md/§7 is absent, denies a missing, wrong-domain, cross-role-mismatched, partially-set, decoy-section, or here-doc-body-hidden identity, and (WIDENED leg) denies a git commit whose checkout carries a repository-local user.name/user.email even with an otherwise-valid inline identity, independently of project_params.md/§7, while a non-repository checkout still fails open; and, as of #386, fails CLOSED (never open) once its shared MAX_RECURSION_DEPTH bound is reached with content still left uninspected"
  },
  {
    "job": "vendored-file-write-fence-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/vendored-file-write-fence.test.sh"
    ],
    "successSignature": "OK: vendored-file-write-fence.cjs denies a Write or Edit whose file_path names a .claude/instructions.yml-listed path, allows the identical call for a project-owned neighbour, .claude/instructions.yml itself, and a path outside .claude/, and fails open when the manifest is absent or malformed"
  },
  {
    "job": "dispatch-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/dispatch-guard.test.sh"
    ],
    "successSignature": "OK: dispatch-guard.cjs refuses a role dispatch whose MCP server is provably dead (every logged launch has no live child; any live launch, no log or an unreadable one allows), denies a role (coder/qa/reviewer/devops/runner/tech-writer) Agent dispatch whose label misses the §11 grammar, whose label names a different role than subagent_type, or whose isolation is not exactly \\\"worktree\\\", allows every non-role subagent_type regardless of label/isolation, and fails open on every unexpected payload shape"
  },
  {
    "job": "script-allowlist-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/script-allowlist-guard.test.sh"
    ],
    "successSignature": "OK: script-allowlist-guard.cjs denies a governed tooling/.claude/tooling script (direct, sh-c-wrapped, env/timeout/nice/subshell/eval/heredoc/substitution-wrapped alike) unless its own header carries a Classified agent-facing/hybrid marker, denies an undeclared/unreadable/decoy-marker script the same way, leaves a nested tooling/hooks/ script and anything outside tooling/ (scripts/, tests/) untouched regardless of marker, never misreads a node -e/--eval inline-text invocation as a script-file invocation, resolves a relative candidate against the Bash call's own effective cwd (tracked across a cd/pushd segment, and read from the payload's own cwd with no cd at all, delivered genuinely POSIX-form via MSYS_NO_PATHCONV=1 rather than silently MSYS-converted) rather than unconditionally against the project root, does not carry a cd/pushd's own cwd mutation across an || boundary, gives a vendored-path deny message that never advises hand-editing a vendored file, is proven live against this repository's own real ci-only and hybrid scripts including the cwd-bypass, POSIX-cwd, ||-guarded and pushd shapes, (Task #547) conditionally permits the sixth architect-only bucket based on the Bash call's own cwd rather than identity -- denying it inside a linked worktree (a fresh dispatch and a sibling live worktree alike) and permitting it from the main-checkout root, a plain subdirectory of it, or a payload carrying no cwd at all, with a dedicated deny message naming the bucket and the stated resumed-dispatch-fallback gap, proven both against a fixture and against this repository's own real remine-report-fields.cjs, and (Task #547 rework round 1) recognizes the identical governed script under a linked worktree's own physical tooling/.claude/tooling copy (any worktree name, main checkout or vendored-mirror shape alike) so a PLAIN RELATIVE invocation from inside a worktree is correctly governed too -- denying architect-only and human-only alike from a worktree cwd where both were previously silently permitted, while agent-facing (direct and vendored-mirror) stays correctly permitted now that it is finally actually governed"
  },
  {
    "job": "push-credential-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/push-credential-guard.test.sh"
    ],
    "successSignature": "OK: push-credential-guard.cjs denies a git push (direct, &&/;-chained, sh -c-wrapped, env-wrapped, and here-doc-body-fed alike) missing either half of the credential-helper recipe or carrying the two halves out of order, for every resolved role including the Architect and an unresolvable one alike, with a ready-to-paste remedy naming the resolved role's own PAT file (or a generic placeholder when unresolvable) and never the worktree-absent literal .claude/secrets/gitlab/ path; denies a heredoc used to AUTHOR a document whose own body merely quotes a bare push (the documented Task #471 false positive, never a bug to route around); and allows the full recipe regardless of which PAT file it names (the PAT-ownership leg was removed at Task #455 — see the hook's own header), an ordinary git push wrapped in --dry-run, and any non-push/non-git command, and carries in its deny message the plain-literal path rule, the placeholder-branch route (only for a push naming no explicit refspec) and the heredoc-authoring rule (only for a refused push inside a heredoc body)"
  },
  {
    "job": "after-command-hints-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/after-command-hints.test.sh"
    ],
    "successSignature": "OK: after-command-hints.cjs hands the push-now hint after a successful commit, the own-branch hint after a successful checkout or switch, the placeholder-branch recipe once per worktree per session after a git command in a linked worktree on a worktree-agent branch, hands the push credential hint (a pre-existing credential helper, a prefix assignment that does not expand, how to tell them apart) after a failed git push saying Access denied, whether the failure arrives as PostToolUseFailure or as a PostToolUse with a non-zero exit code, direct, env/assignment-prefixed, sh -c-wrapped and chained alike, hands the stop-and-report hint after any failed git commit or push, stays silent on a successful push (even one whose output mentions Access denied), on a failure with no exit information, on a failed command that is not a commit or push, and on another tool, hands the shell-trap hints (Out-File -Encoding utf8 BOM, curl piped into python reading sys.stdin, python -c in double quotes with a backtick, whole-string cp1251-to-utf-8 round-trip) on both the Bash and PowerShell tools while staying silent on their near-misses, and fails open on unparsable input"
  },
  {
    "job": "mine-severity-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/mine-severity.test.sh"
    ],
    "successSignature": "OK: all mine-severity.cjs table-driven cases passed"
  },
  {
    "job": "milestone-reconcile-outcome-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/milestone-reconcile-outcome.test.sh"
    ],
    "successSignature": "OK: all milestone-reconcile-outcome.test.sh cases passed (rules 1-4 incl. #339's own no-change shape and an absorbed iid that never merged, extractOutcomeFacts against realistic REST-notes fixtures, and the CLI's stdin/stdout wiring)"
  },
  {
    "job": "milestone-reconcile-adoption-outcome-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/milestone-reconcile-adoption-outcome.test.sh"
    ],
    "successSignature": "OK: all milestone-reconcile-adoption-outcome.test.sh cases passed (missing/no-entry-needed/requires-entry buckets incl. the case-insensitive, prefix-only sentinel match, extractAdoptionFacts against realistic REST-notes fixtures, and the CLI's stdin/stdout wiring)"
  },
  {
    "job": "milestone-reconcile-adoption-state-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/milestone-reconcile-adoption-state.test.sh"
    ],
    "successSignature": "OK: milestone-reconcile-adoption.sh state-parsing cases passed (live lowercase vocabulary classifies correctly [#403 regression], iid/state parity mismatch refuses loudly, a genuinely empty milestone reports OK honestly, a multi-paragraph adoptionEntryText counts as one entry not several [#403 rework r1 regression], an embedded '#NNN: ' cross-reference inside adoptionEntryText never falsely trips the internal consistency assert [#403 rework r2 regression], equal counts over unequal heading-anchor sets is caught and blocks [#404 regression])"
  },
  {
    "job": "milestone-reconcile-ancestry-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/milestone-reconcile-ancestry.test.sh"
    ],
    "successSignature": "OK: milestone-reconcile.sh's local ancestry preflight refuses a non-ancestor --previous-tag before any network call, naming both resolved SHAs and the 'git fetch --tags --force' remedy [#594], and an ordinary ancestor tag still reaches the first network call [#598]"
  },
  {
    "job": "check-status-transitions-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-status-transitions.test.sh"
    ],
    "successSignature": "OK: all check-status-transitions.cjs table-driven cases passed"
  },
  {
    "job": "mode-detector-parentless-task-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/mode-detector-parentless-task.test.sh"
    ],
    "successSignature": "OK: the Architect core detects a parentless status::ready Task as Task mode, never HALT (5 scenario(s), plus no second detector in the 4 gate command files)"
  },
  {
    "job": "inventory-report-gaps-classify-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/inventory-report-gaps-classify.test.sh"
    ],
    "successSignature": "OK: all inventory-report-gaps.cjs classifier table-driven cases passed (classifyTaskNotes found/none/legacy/ambiguous-error/unparseable-error + normalizeSchemaPath/ruleSummary/schemaGapClassKey + classifyReportAgainstSchema valid/missing-required/nullable-not-a-gap against the real shipped schema files + detectImplausibility hit/no-mr/real-commits/outcome-present-not-flagged + closeGatePathForRule/classifyAgainstCloseGate clean/token-split-unmeasured/mr-null-no-outcome against the real validateFinalizedCompleteness + describeSchemaGapRepairCost/describeCloseGateRepairCost + unionOfClasses/unionOfClassMap/buildClassSample)"
  },
  {
    "job": "measure-shadowed-report-notes-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/measure-shadowed-report-notes.test.sh"
    ],
    "successSignature": "OK: all measure-shadowed-report-notes.cjs classifier table-driven cases passed (classifyShadowImpact zero/one/two/many + non-empty detail)"
  },
  {
    "job": "report-completeness-oracle-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/report-completeness-oracle.test.sh"
    ],
    "successSignature": "OK: all report-completeness-oracle.cjs table-driven cases passed (module self-test subprocess + classifyDispatchEntry/classifyDispatchesForReport/classifyTiming/enumerateReportNotes/measureTaskFromNotes/aggregateProject/mergeProjectSummaries + default --out outside the working tree)"
  },
  {
    "job": "mine-dispatch-tokens-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/mine-dispatch-tokens.test.sh"
    ],
    "successSignature": "OK: all mine-dispatch-tokens.cjs table-driven cases passed"
  },
  {
    "job": "backfill-dispatch-tokens-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/backfill-dispatch-tokens.test.sh"
    ],
    "successSignature": "OK: all backfill-dispatch-tokens.cjs table-driven cases passed"
  },
  {
    "job": "backfill-dispatch-tokens-live-project-check-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/backfill-dispatch-tokens-live-project-check.test.sh"
    ],
    "successSignature": "OK: backfill-dispatch-tokens.cjs LIVE mode refuses a wholly-foreign --transcripts-dir before ever listing a single Task from GitLab (agent-core Task #605)"
  },
  {
    "job": "dispatch-token-journal-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/dispatch-token-journal.test.sh"
    ],
    "successSignature": "OK: tooling/dispatch-token-journal.cjs — journalPathForTranscript, parseDispatchLabel, mineTranscriptUsage (cross-checked against mine-dispatch-tokens.cjs), buildJournalEntry, appendJournalLine/readJournalEntries round-trip and malformed-line tolerance, deriveRoundUsage (first-stop passthrough, second-stop delta, a real measured five-stop sequence summing back to its own last cumulative total, and a decrease clamped at zero), and every documented error case all verified"
  },
  {
    "job": "transcript-message-cache-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/transcript-message-cache.test.sh"
    ],
    "successSignature": "OK: tooling/transcript-message-cache.cjs — cold read (one real open) vs. warm read (zero opens, identical answer), ten consecutive sweeps byte-identical to one, appends interleaved with reads matching one cold full read at the end (including a checkpoint-then-final message.id overwrite, never a sum), a partial trailing line withheld until it grows a real newline, a shrunk/truncated file forcing a full re-read rather than a stale offset, a deleted sidecar cache costing a real re-open but never changing the answer, bucketAgentMessagesCached() agreeing byte-for-byte with mine-dispatch-tokens.cjs's own uncached bucketAgentMessages(), and a genuinely missing transcript throwing rather than guessing"
  },
  {
    "job": "subagent-token-journal-hook-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/subagent-token-journal-hook.test.sh"
    ],
    "successSignature": "OK: tooling/hooks/subagent-token-journal.cjs — a good SubagentStop payload journals exactly one entry (numbers cross-checked against mine-dispatch-tokens.cjs), malformed stdin / no agent_transcript_path / a deleted transcript / a corrupted transcript line / a blocked journal target all leave the hook exiting 0 with no stderr, and a resumed agent's second stop over the same growing transcript journals only that round's own delta usage with started equal to the first stop's own ended"
  },
  {
    "job": "rule-hit-journal-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/rule-hit-journal.test.sh"
    ],
    "successSignature": "OK: rule-hit journal writer shape/no-secret/fail-safe, hook + server wiring, registry pin, refusal extractor and report all passed"
  },
  {
    "job": "report-schema-normalize-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/report-schema-normalize.test.sh"
    ],
    "successSignature": "OK: report-schema-normalize.cjs: all cases passed"
  },
  {
    "job": "sync-instructions-layers-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/sync-instructions-layers.test.sh"
    ],
    "successSignature": "OK: all sync-instructions-layers table-driven cases passed (discover_layers() vs. exclusion case + literal genuine-layer set, extract_adoption_versions()/build_adoption_section() vs. the closing-keyword gate)"
  },
  {
    "job": "sync-instructions-layer-argument-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/sync-instructions-layer-argument.test.sh"
    ],
    "successSignature": "OK: sync layer argument -- flag and variable adopt a layer in one commit (the variable also through an old sync script and the target apply.sh), a dropping or unknown set is refused untouched, no argument unchanged"
  },
  {
    "job": "restart-notice-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/sync-restart-notice.test.sh"
    ],
    "successSignature": "OK: sync restart notice -- server/hook/settings changes print and carry into the MR description; markdown-only syncs stay silent (6 case groups)"
  },
  {
    "job": "docs-facts-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/docs-facts.test.sh"
    ],
    "successSignature": "OK: docs-facts.cjs - $CASES assertions: parser/structure/limit failure classes red then green"
  },
  {
    "job": "docs-facts-impact-hook-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/docs-facts-impact-hook.test.sh"
    ],
    "successSignature": "OK: docs-facts-impact hook - $CASES assertions: non-docs path silent"
  },
  {
    "job": "shipped-commands-vs-hooks-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/shipped-commands-vs-hooks.test.sh"
    ],
    "successSignature": "OK: every shipped bash block in core/commands/*.md and tooling/commands/*.md passes every Bash-matcher PreToolUse hook ($TESTED_FILES command file(s), $TOTAL_BLOCKS bash block(s) checked)"
  },
  {
    "job": "shipped-commands-preprocessor-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/shipped-commands-preprocessor.test.sh"
    ],
    "successSignature": "OK: no shipped command file in core/commands/*.md or tooling/commands/*.md contains a preprocessor-triggering bang-backtick sequence ($TESTED_FILES command file(s) checked)"
  },
  {
    "job": "mcp-gitlab-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "set -eu\nfor t in tests/mcp-gitlab-*.test.sh; do\n  echo \"=== running $t ===\"\n  sh \"$t\"\ndone"
    ],
    "successSignature": null
  },
  {
    "job": "git-credential-agent-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/git-credential-agent.test.sh"
    ],
    "successSignature": "OK: all git-credential-agent.sh cases passed (get/store/erase protocol + host refusal + token absent from traced command line + end-to-end push against a local throwaway git repository)"
  },
  {
    "job": "merge-gate-legs-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/merge-gate-legs.test.sh"
    ],
    "successSignature": "OK: all merge-gate-legs.sh table-driven cases passed (role_scoped_access_levels() + access_level:0 sentinel + --accept-discipline validation + exit-code contract)"
  },
  {
    "job": "check-shared-checkout-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-shared-checkout.test.sh"
    ],
    "successSignature": "OK: all check-shared-checkout.sh cases passed (usage, non-checkout, clean-on-default, clean-on-foreign-branch [the reproduced #489 regression], dirty-on-default, dirty-on-foreign-branch, detached HEAD, custom default-branch argument, registered-worktree-unignored, untracked-dir-under-worktree-prefix-not-registered [the #617 regression], worktree-plus-dirty-tracked-file, worktree-ignored-via-exclude, worktree-plus-wrong-branch, worktree-plus-sibling-dirt [the review-round-1 collapsed-parent regression])"
  },
  {
    "job": "task-cleanup-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/task-cleanup.test.sh"
    ],
    "successSignature": "OK: all task-cleanup.sh cases passed (usage errors, happy path with Task-branch worktree + placeholder at tip, re-run, placeholder-only, branch-only, other-Task placeholder untouched + explicit path, MM empty-diff forced removal, STOP on tracked changes with patch saved outside / untracked files / unmerged branch (with and without a worktree) / unlanded worktree HEAD / locked worktree (siblings untouched) / main checkout off default / diverged default branch and fast-forward path collision (both with a worktree that must survive) / failing git diff is not an empty diff / run from inside a target, no force branch delete, --force only on the empty-diff path [observed through a git shim])"
  },
  {
    "job": "pipeline-wait-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/pipeline-wait.test.sh"
    ],
    "successSignature": "OK: all pipeline-wait.sh table-driven cases passed (success after a genuine still-running poll + failed/canceled terminal statuses + timeout distinct from both + --mr-iid head-pipeline resolution incl. no-head-pipeline refusal + unknown pipeline id + usage error makes no network call + manual/blocked awaiting-action exit 5 naming the waiting job + scheduled delayed group still waits until timeout + unrecognized status still waits until timeout + manual pipeline with a failed jobs GET still exits 5 + STATUS_GROUPS cross-checked against pipeline-poll.cjs's own real, live object and this script's own real case arms, proven to fail on real drift by mutation + classifyPipelineStatus direct unit check)"
  },
  {
    "job": "bootstrap-target-resolution-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-target-resolution.test.sh"
    ],
    "successSignature": "OK: all bootstrap-target-resolution table-driven cases passed (TARGET canonicalization: . / ../x / absolute + arming-check outcomes: ARMED / NOT wired / ARMING CHECK FAILED / DISARMED + exit status: zero for genuine negatives, non-zero for check-could-not-run + reuse: same target/settings.json, second-call ARMING CHECK FAILED via the unchanged-detection early-exit path + #301 MCP-approval sibling: ARMED writes all 7 mcp-gitlab-<role> names / NOT wired / DISARMED removes them / shares the fence's shared-check-failed outcome / its OWN distinct ARMING CHECK FAILED when policy.cjs alone is missing + #303 value-level settings.json comparison: hand-formatted-but-equivalent (4-space, reversed key order) survives untouched / a consumer's own unrelated key survives and does not itself trip changed-detection / a genuine value change is still detected and lands byte-identical to the canonical output / not-valid-JSON still refuses and exits non-zero, file untouched + #698 after-command-hints.cjs wired under both PostToolUse and PostToolUseFailure + #405 a non-canonically-repointed hook (array-shaped and subagentStatusLine alike) survives a re-vendor byte-identical and is named in a summary line, while a co-existing already-canonical hook in the SAME run still gets refreshed)"
  },
  {
    "job": "bootstrap-mcp-json-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-mcp-json.test.sh"
    ],
    "successSignature": "OK: all bootstrap-mcp-json.test.sh table-driven cases passed (--mcp-host/--mcp-project-id pairing preflight + coordinate resolution: flags / project_params.md §1 / placeholder-as-absent / missing-file + merge_js: SKIPPED outcomes + fresh creation + custom server path + merge preserves unrelated entries and existing command/args + repo-label/secrets-dir optionality + idempotent re-run + hand-formatted .mcp.json survives a no-op self-re-vendor byte-identical + invalid/non-object .mcp.json refused + agent-core Task #578: the MCP_PROJECT_CONFIG default-computation line standalone (omitted -> .claude/mcp-gitlab-config.json, given -> wins verbatim) and composed with the real merge_js, proving MCP_GITLAB_PROJECT_CONFIG lands unconditionally on a fresh entry even with no --mcp-project-config flag at all)"
  },
  {
    "job": "bootstrap-gitattributes-block-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-gitattributes-block.test.sh"
    ],
    "successSignature": "OK: all bootstrap-gitattributes-block.test.sh table-driven cases passed (no file created / no-block CRLF-encoded file gets the block appended with foreign content byte-for-byte / stale block updated in place / block+foreign-both-sides CRLF byte-for-byte on both sides / no-trailing-newline foreign content byte-for-byte / duplicated marker pair fully stripped down to one, foreign content between and around byte-for-byte / marker substring inside an ordinary line never mistaken for the real marker / *.bat line added only when a real .bat file exists, .git-only .bat excluded / idempotent re-run byte-identical)"
  },
  {
    "job": "bootstrap-gitlab-ci-crlf-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-gitlab-ci-crlf.test.sh"
    ],
    "successSignature": "OK: all bootstrap-gitlab-ci-crlf.test.sh table-driven cases passed (no file created / foreign CRLF job survives wire_gitlab_ci()'s own collapsing awk byte-for-byte / block+foreign-both-sides CRLF byte-for-byte on both sides / idempotent re-run byte-identical)"
  },
  {
    "job": "bootstrap-gitignore-block-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-gitignore-block.test.sh"
    ],
    "successSignature": "OK: all bootstrap-gitignore-block.test.sh table-driven cases passed (no file created / hand-maintained .gitignore content survives byte-for-byte above and below the block / second run refreshes the block in place, exactly one marker pair, a further identical run reports unchanged / seeded .claude/worktrees/ pattern actually ignores a real .claude/worktrees/<name>/ path via git check-ignore / the three never-commit paths (temp_md/, the secrets directory, agent_config.md) are seeded on a fresh target, genuinely ignored per git check-ignore, and added inside the block when an old three-entry block is updated in place / half-deleted block — begin marker, no end marker — is refused outright by preflight_gitignore(), nothing written)"
  },
  {
    "job": "bootstrap-output-style-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-output-style.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh delivers the Architect core as an output style — sets outputStyle only when absent (style file vendored, default prompt kept), leaves an existing architect untouched, never overwrites another style and ends its run with a loud warning naming both ways out, and removes a legacy SessionStart entry that printed the old payload while keeping every other SessionStart hook"
  },
  {
    "job": "bootstrap-worktreeinclude-seed-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-worktreeinclude-seed.test.sh"
    ],
    "successSignature": "OK: all bootstrap-worktreeinclude-seed.test.sh table-driven cases passed (core/templates/.worktreeinclude carries the .claude/secrets/ warning and the .claude/agent_config.md default entry, never a VENDORED header at the source + header_for() stamps a '#'-comment header for .worktreeinclude, never HTML-comment, while an unrelated extension is unaffected + seed_project_file()'s header-strip recognizes the '#'-comment form + the REAL .worktreeinclude call: no file present -> seeded byte-for-byte / file present with unrelated content -> left untouched / consumer deliberately emptied the file -> left untouched, never re-seeded / no template vendored -> silent no-op)"
  },
  {
    "job": "bootstrap-mcp-gitlab-config-seed-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-mcp-gitlab-config-seed.test.sh"
    ],
    "successSignature": "OK: all bootstrap-mcp-gitlab-config-seed.test.sh table-driven cases passed (core/templates/mcp-gitlab-config.json carries the schema tag and ships every field as a <...> placeholder, is valid JSON, never a VENDORED header at the source + header_for() returns an EMPTY header for .json (agent-core Task #621), no longer the default HTML-comment guess + seed_project_file() + the REAL mcp-gitlab-config.json call: no file present -> seeded byte-for-byte identical to the source template and valid JSON / file present and filled in -> left untouched / no template vendored -> silent no-op / a pre-#621 target still carrying the stamped header -> header stripped back off byte-for-byte, backward compat preserved)"
  },
  {
    "job": "bootstrap-header-stamp-nul-safe-test",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "bash",
      "coreutils",
      "nodejs"
    ],
    "rules": "mr",
    "command": [
      "apk add --no-cache bash coreutils nodejs >/dev/null",
      "bash tests/bootstrap-header-stamp-nul-safe.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh's header-stamping delivers a NUL-carrying source file byte-for-byte (shebang branch + frontmatter branch, both proven against an independently-computed expectation via byte comparison AND sha256, never by re-deriving the implementation's own logic), the frontmatter branch's no-closing-marker fallback still ships unstamped, and commit-identity-guard.cjs itself carries no raw NUL byte"
  },
  {
    "job": "bootstrap-header-for-extension-coverage-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-header-for-extension-coverage.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh's header_for() carries an explicit case arm for every extension actually vendored under core/stack/tooling (structural check of the real case-pattern text, not runtime behaviour alone — verified separately to go red against the pre-#621 header_for() body, which had no case for .json or .md), no vendored extension triggers the '*)' default fallthrough warning at runtime, and a genuinely uncased extension still does (the warning mechanism itself is proven live, not vacuous)"
  },
  {
    "job": "bootstrap-vendored-json-parses-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-vendored-json-parses.test.sh"
    ],
    "successSignature": "OK: a real end-to-end bootstrap.sh run (--tag HEAD against this repository's own current checkout) vendors output whose .json files all parse — never zero, a run that finds none is itself a failure — and a .yml/.yaml file found under the same target is reported SKIPPED explicitly rather than silently ignored, since no parser is wired for that format yet"
  },
  {
    "job": "generated-ci-job-deps-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/generated-ci-job-deps.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh's generated instructions-drift/sync-instructions apk add lines match tooling/instructions-drift.sh's and tooling/sync-instructions.sh's own declared apk-deps, and the oracle itself catches the #378 historical defect shape (a script declaring git while its job installs only coreutils)"
  },
  {
    "job": "check-tests-wired",
    "stage": "wire-check",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr-always",
    "command": [
      "node scripts/check-tests-wired.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-tests-wired-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-tests-wired.test.sh"
    ],
    "successSignature": "OK: all check-tests-wired.cjs table-driven cases passed (marker-present + marker-absent + marker-for-missing-file + unwired-and-stale-both + mixed-clean-tree + missing-markers-dir + empty-tree + non-test-suffixed-marker-entry-ignored)"
  },
  {
    "job": "behavioural-runner-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/behavioural-runner.test.sh",
      "node scripts/behavioural/run.cjs --validate"
    ],
    "successSignature": null
  },
  {
    "job": "measure-start-context-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/measure-start-context.test.sh"
    ],
    "successSignature": null
  },
  {
    "job": "check-contract-coverage",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-contract-coverage.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-contract-coverage-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-contract-coverage.test.sh"
    ],
    "successSignature": "OK: all check-contract-coverage.cjs table-driven cases passed (mention-covered + restPaginated + fetchAllPages + uncovered-reported + delete-only-ignored + commented-out-call-ignored + url-in-string-detected + negative-comment-not-covered + get-call-no-method-key-detected + exclusion-with-reason + exclusion-with-empty-reason + breakdown-by-zone)"
  },
  {
    "job": "instructions-drift",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "coreutils",
      "git"
    ],
    "rules": "default",
    "command": [
      "apk add --no-cache coreutils git >/dev/null",
      "sh .claude/tooling/instructions-drift.sh"
    ],
    "successSignature": "OK: vendored hashes and file list match $MANIFEST"
  },
  {
    "job": "sync-instructions",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "bash",
      "git",
      "coreutils",
      "nodejs",
      "curl"
    ],
    "rules": "manual",
    "command": [
      "apk add --no-cache bash git coreutils nodejs curl >/dev/null",
      "bash .claude/tooling/sync-instructions.sh"
    ],
    "successSignature": null
  },
  {
    "job": "check-ci-params-drift",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-ci-params-drift.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-ci-params-drift-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-ci-params-drift.test.sh"
    ],
    "successSignature": "OK: all check-ci-params-drift.cjs table-driven cases passed (clean-pass + job_no_entry + entry_no_job + stage/image mismatch + installs mismatch both directions + rules mismatch + rules canonical variety + command mismatch + literal-block script + successSignature pass/missing/unsupported-command + duplicate/malformed entry + fatal block-missing/block-duplicated/invalid-json + four historical bypass classes structurally immune both directions)"
  },
  {
    "job": "check-script-api-facts-drift",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-script-api-facts-drift.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-script-api-facts-drift-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-script-api-facts-drift.test.sh"
    ],
    "successSignature": "OK: all check-script-api-facts-drift.cjs table-driven cases passed (clean_pass + undeclared_candidate + stale_entry + missing_file + context_mismatch + context_marker_missing + endpoint_not_found + see_own_header pass/fail + malformed_entry (no-tool-yet without trackedBy) + duplicate_entry + scripts_dir_bad_context + fatal_block_missing + indirect_undeclared_transitive + indirect_declared_pass + unresolvable_require_target)"
  },
  {
    "job": "check-mcp-coverage-matrix-drift",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-mcp-coverage-matrix-drift.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-mcp-coverage-matrix-drift-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-mcp-coverage-matrix-drift.test.sh"
    ],
    "successSignature": "OK: all check-mcp-coverage-matrix-drift.cjs table-driven cases passed (clean_pass + tool_no_entry + entry_no_tool + script_no_entry + entry_no_script + duplicate_entry + malformed_entry (unrecognized kind + stray key) + fatal block-missing/block-duplicated/invalid-json/tools-dir-missing + a non-API-reaching script correctly ignored)"
  },
  {
    "job": "check-default-output-paths",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-default-output-paths.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-default-output-paths-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-default-output-paths.test.sh"
    ],
    "successSignature": "OK: all check-default-output-paths.cjs table-driven cases passed (clean scratchDir-wrapped pass + unsafe bare CLI-flag default + unsafe env-override resolver (log-paths.cjs shape) + read-only file correctly never swept + real KNOWN_EXEMPTIONS entry genuinely applied + unused default flagged + non-path DEFAULT_* constant ignored + multiline helper vs. cross-flag laundering regression + stale-exemption NOTE + rework round 1's ternary/||/?? proximity false-clear regressions + comment/string mentions never mistaken for a real usage + rework round 2's reassignment-branch/helper-return-branch/zero-returns/non-leading-argument/duplicate-helper-name every()-not-some() regressions)"
  },
  {
    "job": "assemble-cores",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/assemble-cores.cjs --check"
    ],
    "successSignature": null
  },
  {
    "job": "assemble-cores-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/assemble-cores.test.sh"
    ],
    "successSignature": "OK: assemble-cores oracle passed"
  },
  {
    "job": "check-core-budget",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-core-budget.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-core-reads",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-core-reads.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-core-limits-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-core-limits.test.sh"
    ],
    "successSignature": "OK: check-core-limits oracle passed"
  },
  {
    "job": "check-hooks-wired",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node tooling/check-hooks-wired.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-hooks-wired-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-hooks-wired.test.sh"
    ],
    "successSignature": "OK: all check-hooks-wired.cjs table-driven cases passed (clean-tree + missing-reference + orphan + required-helper + multi-hop + non-cjs + unmatcher-shaped-key + both-directions + dedup + malformed-json + missing-hooks-dir + source-mode clean-pass/missing/orphan + source-mode leftover-vendored-ref missing/resolves + zero-refs-either-anchor never vacuous + gitlab fence hooks unwired without/with a host-naming .mcp.json)"
  },
  {
    "job": "revendor-rehearsal",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [
      "coreutils"
    ],
    "rules": "mr",
    "command": [
      "PREVIOUS_TAG=\"$(git tag --sort=-v:refname -l 'v[0-9]*.[0-9]*.[0-9]*' | sed -n '2p')\"",
      "'[ -n \"$PREVIOUS_TAG\" ] || { echo \"ERROR - could not resolve a second-latest release tag to rehearse from\" >&2; exit 1; }'",
      "echo \"Rehearsing a re-vendor from $PREVIOUS_TAG to HEAD ($CI_COMMIT_SHA)\"",
      "OLD_TREE_DIR=\"$(mktemp -d)\"",
      "git worktree add --detach -q \"$OLD_TREE_DIR\" \"$PREVIOUS_TAG\"",
      "REHEARSAL_DIR=\"$(mktemp -d)\"",
      "git init -q \"$REHEARSAL_DIR\"",
      "cp -r \"$OLD_TREE_DIR/.claude\" \"$REHEARSAL_DIR/.claude\"",
      "cp \"$OLD_TREE_DIR/.mcp.json\" \"$REHEARSAL_DIR/.mcp.json\"",
      "git worktree remove --force \"$OLD_TREE_DIR\"",
      "cp -r tooling \"$REHEARSAL_DIR/tooling\"",
      "cp .claude/settings.json \"$REHEARSAL_DIR/.claude/settings.json\"",
      "'sed -i \"s|^# source:.*|# source: file://$CI_PROJECT_DIR|\" \"$REHEARSAL_DIR/.claude/instructions.yml\"'",
      "git -C \"$REHEARSAL_DIR\" add -A",
      "git -C \"$REHEARSAL_DIR\" -c user.email=revendor-rehearsal@ci.local -c user.name=revendor-rehearsal commit -q -m \"rehearsal - seed a consumer vendored at $PREVIOUS_TAG, with this project's own hook-source repoint already applied and its manifest source pointed at this job's own checkout (never pushed)\"",
      "git tag -f v99.99.99 HEAD",
      "apk add --no-cache coreutils >/dev/null",
      "cd \"$REHEARSAL_DIR\"",
      "AGENT_CORE_TAG=v99.99.99 AGENT_CORE_SYNC_DRY_RUN=1 bash \"$CI_PROJECT_DIR/tooling/sync-instructions.sh\"",
      "sh .claude/tooling/instructions-drift.sh",
      "node .claude/tooling/check-hooks-wired.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-task-numbers",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh scripts/check-task-numbers.sh"
    ],
    "successSignature": null
  },
  {
    "job": "check-task-numbers-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-task-numbers.test.sh"
    ],
    "successSignature": "OK: all check-task-numbers.sh table-driven cases passed (bare/parenthesized/start-of-line/backtick-wrapped/colon-glued/hyphen-glued references caught + shebang/URL-fragment/placeholder-token/exemption-marker/clean-prose/file-anchor-glued excluded + no-vendor-dir/no-md-files structural errors + a stack/-only reference caught alongside a clean core/ + a tooling/ *.md reference caught while a tooling/ *.cjs reference is never scanned + recursive multi-file clean scan spanning core/ and stack/)"
  },
  {
    "job": "check-references",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-references.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-references-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-references.test.sh"
    ],
    "successSignature": "OK: all check-references.cjs table-driven cases passed (file#anchor and same-file anchor resolve + missing file/anchor caught + duplicate/malformed anchor and anchor-not-above-heading caught + rule-tag bullet anchor + section-number and heading-name references rejected and per-line allow marker honoured + vendored spelling mapped + shipped-text consumer paths ignored while shipped-tree and own-file paths checked + link and docs fragment + fenced code skipped + file:line named + shipped text may not name an existing docs/ path (consumer-only docs/ paths free) + shipped .cjs/.js/.sh/.yml/.json files obey only the docs/ rule + a docs/ path wrapped across two lines caught in markdown and non-markdown (consumer-only, prose, fenced and allow-marked pairs pass) + thirteen resolver faults injected and caught)"
  },
  {
    "job": "gitignore-diagnostic-reports-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/gitignore-diagnostic-reports.test.sh"
    ],
    "successSignature": "OK: .gitignore's report.*.json entry claims Node's default diagnostic-report shape at any depth and leaves neighbouring legitimate .json files alone, and its dedicated report-gap-inventory*.json entry claims those two root files"
  },
  {
    "job": "instructions-drift-test",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "bash",
      "git",
      "coreutils"
    ],
    "rules": "mr",
    "command": [
      "apk add --no-cache bash git coreutils >/dev/null",
      "sh tests/instructions-drift.test.sh"
    ],
    "successSignature": "OK: all instructions-drift.sh cases passed (green with an untracked .claude/worktrees/ copy of tooling/, red on a genuine tracked orphan vendored file, loud non-zero refusal instead of a silent filesystem-walk fallback outside a git checkout, green on a foreign .claude/stack/<artifactId>/ tree never listed in the manifest, and still red on a genuine orphan file under a stack/<name>/ layer name the manifest DOES list)"
  },
  {
    "job": "publish-release-test",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "bash",
      "git"
    ],
    "rules": "mr",
    "command": [
      "apk add --no-cache bash git >/dev/null",
      "bash tests/publish-release.test.sh"
    ],
    "successSignature": "OK: publish-release.sh publishes a first release as one synthetic commit plus tag, is a no-op once the tag exists, reuses the public master tip (no second commit) when a retry follows a partial publish with the same tree and 'Release <tag>' message, chains a new commit for another tree or another message, fails loud on an unreachable remote, refuses a same-tag same-subject tip with another tree, and reuses a checkout whose scratch ref is non-fast-forward, and the inverted-tree-comparison, removed-tree-clause and non-forced-fetch mutants are all caught"
  },
  {
    "job": "agent-layers-sync-test",
    "stage": "verify",
    "image": "maven:3.9-eclipse-temurin-17",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/agent-layers-sync.test.sh"
    ],
    "successSignature": "OK: all agent-layers-sync.sh table-driven cases passed (absent/empty-list no-op, version resolved via dependency management never a pom.xml text grep, stale file removed on version bump, missing agent-layer zip is a named hard error while a sibling artifact still syncs, name collision with an agent-core stack/<name> layer refused before any resolution, --check red on drift and green in step and never writes, a REAL multi-module reactor resolves a dependency declared only in a non-last module, conflicting versions across two reactor modules is a named hard error citing both versions and modules, an artifact absent from every <dependency> at all is the named 'not a dependency of the build' hard error, resolution stays correct under a consumer's own .mvn/maven.config carrying -q and under forced -Dstyle.color=always, Maven producing no resolution data at all is its own distinct 'could not resolve dependencies' hard error never collapsed into 'not a dependency', a module with its own <build><directory> overridden to an absolute path OUTSIDE the reactor's own tree still resolves correctly with nothing leaked into that external directory, and every layer validation (agent-core Task #658) now runs against a REAL, ACTUALLY-STAMPED copy of the shared AgentLayerCheck.java -- the same program the producer's own build runs, never a second hand-ported bash re-implementation -- checked before any write in both sync and --check modes: full structural completeness (a role table naming a file the zip does not actually contain is a newly-rejected named hard error) AND the agent-core-min-version marker, satisfied at an equal consumer tag, satisfied and blocked respectively at a numeric-vs-lexical v2.10.0-vs-v2.9.0 pair proving the comparison stays numeric never lexical, a malformed marker missing its leading 'v', a manifest with no parsable '# tag:' line, a marker declared at/after the role table's own header row, a marker declared more than once, a version bump whose new marker the consumer no longer satisfies leaves the previously-synced directory completely untouched, --check itself goes red on a below-minimum tag and stays green once already in sync, ordinary prose merely mentioning the marker's own term is accepted as no marker at all, and a tight differently-spaced role-table header still marks the boundary so a marker declared after it is still rejected)"
  },
  {
    "job": "agent-layer-check-test",
    "stage": "verify",
    "image": "maven:3.9-eclipse-temurin-17",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/agent-layer-check.test.sh"
    ],
    "successSignature": "OK: all AgentLayerCheck.java table-driven cases passed (valid layer, missing directory, missing index.md, missing referenced file, empty role table, duplicate/malformed/misplaced compatibility marker, a tight differently-spaced header still marking the table boundary, --marker-only reporting the version/absence/duplicate-error while skipping file-completeness checks, and every usage-error shape)"
  },
  {
    "job": "agent-layer-packaging-test",
    "stage": "verify",
    "image": "maven:3.9-eclipse-temurin-17",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/agent-layer-packaging.test.sh"
    ],
    "successSignature": "OK: agent-layer producer packaging works end to end with no agent-core <parent>, against ACTUALLY-STAMPED vendored files (real mvn package: a valid layer builds and attaches the classifier-agent-layer zip with exactly its expected entries; a broken layer fails before packaging, naming what is wrong; and the documented .mvn/ requirement for a module-relative build is reproduced -- maven-enforcer-plugin's own clear 'Some required files are missing' message, never the opaque ClassNotFoundException it replaces -- and fixed by adding an empty .mvn/ at the true root)"
  },
  {
    "job": "agent-layers-bootstrap-coexistence-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/agent-layers-bootstrap-coexistence.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh coexists with stack/java's agent-layers feature (agent-core Task #652) -- ci/agent-layers-sync.yml passes the real CI-fragment preflight, a consumer's own '# agent-layers:' line survives a re-vendor verbatim, and a foreign .claude/stack/<artifactId>/ tree it names is neither pruned nor rewritten across that same re-vendor"
  },
  {
    "job": "bootstrap-modules-layer-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-modules-layer.test.sh"
    ],
    "successSignature": "OK: the stack/modules layer vendors per role, seeds its override once and never overwrites it, and bootstrap.sh warns loudly (naming the exact --layers) on signs of modules without the layer — an old-default override, a commented-out section 0, a filled module map — while staying silent for an active section 0, noModules:true, a placeholder-only map and a selected layer, and flags a dangling @module-lifecycle.md import"
  },
  {
    "job": "bootstrap-docs-layer-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [
      "coreutils"
    ],
    "rules": "mr",
    "command": [
      "apk add --no-cache coreutils >/dev/null",
      "bash tests/bootstrap-docs-layer.test.sh"
    ],
    "successSignature": "OK: the stack/docs layer vendors its files, wires its PostToolUse hook and its blocking docs-facts-check job, seeds .claude/docs-facts.json once and never overwrites it, removes job and hook on deselect, goes red on an empty docs/ and green after init, and check-hooks-wired covers a stack-layer hook in both directions"
  },
  {
    "job": "drift-seeded-project-files-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [
      "coreutils"
    ],
    "rules": "mr",
    "command": [
      "apk add --no-cache coreutils >/dev/null",
      "bash tests/drift-seeded-project-files.test.sh"
    ],
    "successSignature": "OK: instructions-drift.sh passes on a fresh consumer for every layer combination ($n bootstraps: core,tooling; each stack/<name>; all together) -- every file bootstrap.sh seeds under .claude/ is classified project-owned"
  },
  {
    "job": "agent-layers-ci-extends-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/agent-layers-ci-extends.test.sh"
    ],
    "successSignature": "OK: java-agent-layers-check extends: [.java-verify-defaults, .java-verify-project] in the same order as java-verify, declares no job-level image:/variables.JAVA_VERIFY_IMAGE of its own, and .java-verify-defaults carries no script:/before_script:/rules:/artifacts: to leak into it"
  }
]
```

### Per-job context

Task numbers and the one-line why behind each job — history, not read by any checker — moved to
`docs/decisions/project_params.md` §4 (`docs/instruction-authoring.md`'s rules-not-rationale split).
