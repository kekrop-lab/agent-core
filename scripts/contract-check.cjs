#!/usr/bin/env node
'use strict';
/*
 * contract-check.cjs — the repository's first EXPENSIVE-leg check (#289).
 *
 * WHY THIS EXISTS (read this before touching the assertion tables below).
 * tests/mcp-gitlab-status.test.sh and tests/mcp-gitlab-work-items.test.sh
 * each drive a hand-written stub HTTP server standing in for GitLab's own
 * REST + GraphQL surface. One of those stubs LIED: it seeded REST's own
 * `state: 'opened'` into a node shaped like a GraphQL `workItems(iids:...)`
 * response, where the real value is `'OPEN'` (#286). The fake agreed with
 * the bug it was supposed to catch, so a fully green suite hid three dead
 * tools (#280 §6.2). Nothing in this repository compared a fake against
 * the thing it imitates — a green suite was a second source of false
 * confidence, not evidence.
 *
 * WHAT THIS CHECKS. Response SHAPE and VALUE VOCABULARY only, never
 * behaviour: for each contract point below, ask the LIVE GitLab instance
 * for a REAL response (an already-existing item this project's own
 * tracker holds — never a throwaway item this script creates itself, see
 * "No mutation, ever" below) and run the SAME assertion function this
 * script's own self-test exercises offline. A fake's job is to answer in
 * the same shape and vocabulary as the real thing; this script is the only
 * place that ever actually checks that claim.
 *
 * SELF-TEST FIRST, ALWAYS, NO NETWORK. Every assertion function below is a
 * pure function: JSON in, an array of violation strings out (empty =
 * clean). SELF_TEST_CASES feeds each one both a GOOD fixture (the shape a
 * correct fake produces) and a fixture reproducing the #286 defect
 * byte-for-byte (the reverted `state: item.state` line — see commit
 * ce9cc4a's own diff of tests/mcp-gitlab-status.test.sh for the exact
 * before/after). If the GOOD fixture is flagged, or the BAD one is not,
 * this script's own predicate cannot be trusted and it HALTS before ever
 * touching the network — the same "verify the gate before trusting it"
 * discipline devops/project_patterns.md already documents for the drift
 * guard's own positive control. This is also the Task's own required
 * proof: run `node scripts/contract-check.cjs --self-test-only` and read
 * the PROVED-CATCHES-#286 line.
 *
 * SCOPE DISCIPLINE (Task #289's own text: "a check that covers some fakes
 * and silently skips others reproduces the original failure at one
 * remove... whatever is not covered is named in the output, not
 * omitted"). NOT_COVERED below enumerates every stub endpoint this script
 * does not exercise, one line per tests/mcp-gitlab-*.test.sh file, printed
 * unconditionally on every run — informational, never a failure. Thirteen of
 * the fifteen tests/mcp-gitlab-*.test.sh files (updated count, TASK #338 —
 * see that Task's own header section below for why "server" moved out of the
 * no-fake list below) stub an actual GitLab-shaped HTTP fake and are
 * accounted for, endpoint by endpoint, in either CONTRACT_POINTS' own
 * `standsFor` or NOT_COVERED. The other two (permissions, policy) carry no
 * such fake at all — pure local-logic oracles, verified by grep for
 * `createServer(` returning zero hits in each — and are named separately in
 * NO_GITLAB_FAKE_TO_COMPARE, so a reader sees why they are silent rather
 * than wondering whether they were simply forgotten. Two deliberate scope
 * boundaries, stated once here rather than repeated per entry:
 *   - No mutation, ever. Every live call below is a GET or a read-only
 *     GraphQL query against an item this project's tracker ALREADY holds
 *     (discovered via a `per_page=1` list call, never a hardcoded iid) —
 *     never a POST/PUT/DELETE. A create-then-clean-up shape check would
 *     litter the real tracker on every run, exactly what the Task's own
 *     text says this expensive leg must not do. Every stub endpoint whose
 *     REAL counterpart is a mutation (issue/note/label/discussion/branch
 *     create, MR create/merge, tag/release create, ...) is therefore named
 *     in NOT_COVERED, not checked live.
 *   - The two GraphQL queries checked (workItemTypes, workItems(iids:...))
 *     are extracted BY TEXT, at run time, from the real
 *     tooling/mcp-gitlab/work-items.cjs source (extractBacktickConst
 *     below) — never a hand-copied lookalike string. If that module's own
 *     query text changes, this check follows it automatically; the two
 *     GraphQL MUTATIONS in that same file (workItemCreate, workItemUpdate)
 *     are not extracted or checked, for the same "no mutation" reason.
 *
 * REWORK #289 R1 (MR !312 review, three Major threads, all fixed by deriving
 * coverage from what production code actually reads off each response
 * rather than from the three named holes alone — the trap the Task's own
 * text names: "patching exactly these holes and stopping reproduces the
 * original failure one level up"):
 *   1. violationsForWorkItemsResponse checked `state` exhaustively but left
 *      workItemType.name (checked for non-empty only, no vocabulary — real
 *      code branches on it via === in eight files) and the milestone/
 *      hierarchy widgets (requested by the SAME real query, parsed by the
 *      SAME real parseWidgets()) entirely unchecked. Now checks all four.
 *   2. violationsForRestMergeRequest never checked `draft` (an exact-boolean
 *      field two tools strict-compare against), `diff_refs` or `web_url`.
 *      Now checks all three.
 *   3. tests/mcp-gitlab-status.test.sh's own PUT .../merge_requests/:iid
 *      stub (a distinct, narrower response shape) was named in neither
 *      CONTRACT_POINTS' standsFor nor NOT_COVERED. Re-deriving NOT_COVERED
 *      BY SHAPE (not by helper/file name alone) surfaced two more instances
 *      of the identical pattern — tests/mcp-gitlab-legacy.test.sh's and
 *      tests/mcp-gitlab-work-items.test.sh's own PUT .../issues/:iid
 *      handlers (narrower than their GET: no `state` at all), and
 *      tests/mcp-gitlab-misc.test.sh's own GET /projects/1 (narrower than
 *      rest-project: no `path_with_namespace`) — all now named in
 *      NOT_COVERED, and the standsFor text corrected to stop overclaiming
 *      them as covered.
 * This script's own new divergence experiments (constructed independently
 * of the three threads above — a different fake, a different field, a
 * shape change rather than a vocabulary change) are recorded in this
 * Task's own MR thread replies and Task report, not here — SELF_TEST_CASES
 * below is the permanent regression lock; the exploratory experiments were
 * one-off proof, not fixtures this file carries forward.
 *
 * REWORK #289 R2 (MR !312's remaining Major thread, line 341: the ONE
 * assertion function r1 left at its original narrowness — a human noticing
 * one more unchecked field is the SAME failure mode found three times over,
 * never again a fourth). r1 fixed the three THREADS; r2's own scope was
 * wider than the one named thread — this Task's own dispatch text: "for
 * EVERY assertion function, not only the named one, enumerate MECHANICALLY
 * which fields the corresponding production code actually reads". Method
 * actually used, so it can be checked rather than taken on faith: for each
 * of this file's eight assertion functions, `grep`/read every production
 * call site of the response it stands for (every `.rest(...)`/`.graphql(...)`
 * call whose path/query matches, and every place that destructures the
 * returned `.json`), list the fields actually read, and diff that list
 * against the assertion function's own checks — a field present in neither
 * the checked set nor NOT_COVERED is exactly the defect class this Task
 * exists to close. Findings:
 *   1. violationsForRestIssue (the named thread) — work_item_list's own
 *      shapeListEntry() reads labels/milestone.{id,title,state}/issue_type
 *      /type off this SAME response; none were checked. Now checks all
 *      four, including the live-verified fact that issue_type ("task"/
 *      "issue", lowercase) and the deprecated top-level type ("TASK"/
 *      "ISSUE", uppercase) are TWO DIFFERENT VOCABULARIES for the identical
 *      fact on the identical object — the #286 pattern found a third time,
 *      on REST this time, by the same mechanical read rather than by luck.
 *   2. violationsForRestMergeRequest — mr-merge.cjs's own merge-gate legs
 *      read title/description (closing-keyword leg), the top-level `sha`
 *      (a separate top-level field from diff_refs.head_sha, read
 *      independently by mr-merge.cjs's own sha leg) and head_pipeline.
 *      {status,id} (the pipeline-green leg) off the identical GET-by-iid
 *      response r1 already fixed for draft/diff_refs/web_url. None of these
 *      four were checked. Now checks all four; head_pipeline null/absent (no
 *      pipeline yet) is legitimate and not itself flagged. CORRECTED at
 *      rework r3: this bullet originally also claimed `sha` was
 *      "live-verified as its own distinct value" from diff_refs.head_sha —
 *      that claim was false; see REWORK #289 R3 below and
 *      violationsForRestMergeRequest's own doc comment for the correction
 *      and the re-check that found it false.
 *   3. violationsForRestPipeline — pipeline-get.cjs/pipeline-list.cjs read
 *      source/ref/sha/created_at/updated_at/web_url (both) and duration
 *      (get only) off the pipeline response; only id/status were checked.
 *      Re-deriving this ALSO surfaced a SECOND instance of r1's own
 *      list-vs-single divergence pattern (rest-merge-request's own finding
 *      #3): `duration` is live-verified ABSENT from the list endpoint's own
 *      entries, present only on the single GET-by-id response — this
 *      contract point now discovers-then-fetches-single, exactly like
 *      rest-issue/rest-merge-request already do, so `duration` is checked
 *      against the shape that actually carries it.
 *   4. violationsForRestMilestone — milestone-list.cjs/milestone-get.cjs
 *      read iid/title/description/due_date/start_date/web_url in addition
 *      to id/state; none of the former were checked. Now checks all six.
 *      List and single-GET are live-verified IDENTICAL in shape here (project
 *      3, milestone 137) — unlike pipelines/MRs, no restructuring of the
 *      live contract point itself was needed.
 *   5. violationsForRestBranch — branch-get.cjs reads protected/default/
 *      merged in addition to name/commit.id; none of the three were
 *      checked. Now checks all three. List and single-branch-by-name are
 *      live-verified IDENTICAL in shape here too (project 3, branch
 *      "master").
 *   6-8. violationsForWorkItemsResponse, violationsForWorkItemTypesResponse
 *      and violationsForRestProject were re-derived the same way and found
 *      ALREADY COMPLETE against every production read site (r1 had already
 *      closed the first; the other two had no gap to begin with) — recorded
 *      here as a negative result rather than left unstated, since "found
 *      nothing to fix" is itself part of the derivation this rework was
 *      asked to show its work for, not merely the positive findings.
 *
 * REWORK #289 R3 (MR !312's three remaining Major threads — lines 520, 513,
 * 181 — this is the third and last rework round the Coder<->Reviewer loop
 * allows; all three fixed, plus the wider re-derivation the dispatch itself
 * required once the first finding showed the unit had been wrong):
 *   1. (line 520) r1/r2's own derivation walked each contract point's SINGLE
 *      GET-by-iid/id response and the tool(s) that read it, but never asked
 *      "which OTHER response shape does the SAME resource have, and who
 *      reads THAT one" — the unit was "per tool file", not "per response
 *      shape". mr-list.cjs (tooling/mcp-gitlab/tools/mr-list.cjs:53-61)
 *      reads iid/title/state/draft/source_branch/target_branch/web_url off
 *      the LIST response (`GET .../merge_requests`) directly — a response
 *      rest-merge-request itself already fetches (to discover an iid) but
 *      never once runs through any assertion function; the single-GET check
 *      it does run checks a DIFFERENT response object. New
 *      `violationsForRestMergeRequestListEntry` checks exactly the fields
 *      mr-list.cjs reads, run against the LIST entry itself
 *      (`mrs[0]`) in the SAME contract point, alongside (not instead of) the
 *      existing single-GET check. Live-checked (project 3, 30 most recent
 *      MRs): source_branch/target_branch (and every other field this new
 *      function checks) are present on every LIST entry.
 *   2. (line 513) The SAME regression class as finding 1, found independently
 *      by applying finding 1's own corrected unit (per RESPONSE SHAPE, not
 *      per contract-point name) to every OTHER contract point that also
 *      discovers-then-fetches-single: rest-pipeline (r2's own fix for
 *      `duration`, item 3 above) restructured itself to fetch-and-check the
 *      single-GET pipeline response ONLY. That fixed `duration`, but as a
 *      side effect the pipeline LIST response — which pipeline-list.cjs
 *      itself actually reads (id/source/status/ref/sha/created_at/
 *      updated_at/web_url, tools/pipeline-list.cjs:14-24) — stopped being
 *      checked against ANY live response at all: violationsForRestPipeline's
 *      own `duration` clause tolerates an absent key exactly like a
 *      legitimate still-running `null`, so it was never going to fail on a
 *      genuine list entry either way — the list response simply stopped
 *      being examined, unnoticed until this round's own re-derivation. New
 *      `violationsForRestPipelineListEntry` checks exactly the fields
 *      pipeline-list.cjs reads (never `duration` — pipeline-list.cjs does not
 *      read it), run against the LIST entry (`pipelines[0]`) in the SAME
 *      contract point, alongside the existing single-GET check.
 *   3. (line 513, the false empirical claim) Both this file's own r2 comment
 *      (item 2 above) and violationsForRestMergeRequest's runtime violation
 *      text claimed the top-level `sha` was "live-verified as its own
 *      distinct value" from diff_refs.head_sha on the same MR. Re-checked
 *      live, freshly, this round: across the 30 most recent MRs on this
 *      project (opened and merged alike, including this MR itself), `sha`
 *      and `diff_refs.head_sha` are EQUAL in every single case — no
 *      exception. The claim was false, not merely imprecise. The check on
 *      `sha` is KEPT (mr-merge.cjs genuinely reads it as its own field,
 *      independently of diff_refs.head_sha), but every place that asserted
 *      the false "distinct value" claim (this file's own r2 header note,
 *      violationsForRestMergeRequest's doc comment, and the runtime
 *      violation string itself) is corrected to say why the field is
 *      actually checked: because production code reads it directly, not
 *      because it is known to diverge on this instance.
 *   4. (line 181) The honest limit this file's own header already stated —
 *      "a future field added to a tool's own `.json.<field>` read is not
 *      caught automatically ... it is caught the next time a human re-runs
 *      this SAME grep-read-diff exercise" — was true but useless: nothing at
 *      the point where that new read is actually written points a human at
 *      this file (`grep -rl "contract-check" tooling/mcp-gitlab/` returned
 *      zero hits). Fixed at the point of change, not by trying to build a
 *      structural scraper (rejected below, for the same reason as before): a
 *      one-line pointer comment — "New field read here?
 *      scripts/contract-check.cjs's violationsForRest* / violationsForWorkItems*
 *      must be re-derived (see that file's own header)." — is now next to
 *      every actual `.json.<field>`/GraphQL-response read site this file's
 *      own eight assertion functions stand for: work-items.cjs (all three
 *      GraphQL/REST work-item shapes it owns), item-unblock.cjs, mr-list.cjs,
 *      mr-get.cjs, mr-create.cjs, mr-update.cjs, mr-merge.cjs,
 *      mr-thread-create.cjs, pipeline-get.cjs, pipeline-list.cjs,
 *      milestone-list.cjs, milestone-get.cjs, milestone-items.cjs and
 *      branch-get.cjs. A tool that only ever reads an ALREADY-SHAPED object
 *      returned by work-items.cjs's own exported helpers (work-item-list.cjs,
 *      work-item-get.cjs, work-item-children.cjs) carries no pointer of its
 *      own — the raw parse it would point at does not live there, it lives in
 *      work-items.cjs, which already carries one.
 *   Also re-checked THIS ROUND, as a direct consequence of finding 3 above
 *   (a false "live-verified" claim inside the artifact whose whole purpose is
 *   to stop false confidence deserved auditing every other such claim in this
 *   file, not only the one flagged): milestone list-vs-single still IDENTICAL
 *   (project 3, re-checked live) — HOLDS; branch list-vs-single still
 *   IDENTICAL (project 3, re-checked live) — HOLDS; pipeline `duration` still
 *   ABSENT from the list endpoint, present only on single-GET (re-checked
 *   live) — HOLDS; REST issue_type/type vocabulary still lowercase
 *   task/issue vs. uppercase TASK/ISSUE (100 issues re-sampled live) — HOLDS;
 *   GraphQL milestone.iid on work item #289 itself still the numeric STRING
 *   "45" (re-queried live) — HOLDS; the real WORK_ITEM_QUERY
 *   (work-items.cjs:171) still requests no `state` field on the hierarchy
 *   widget's `parent` (re-read from the real source text, not re-queried,
 *   since the claim is about what the query ASKS FOR, not what the API is
 *   capable of returning) — HOLDS. One new check run this round that no
 *   earlier round had made at all: issue LIST (`GET .../issues`) vs.
 *   single-GET (`GET .../issues/:iid`) shape, live (project 3) — IDENTICAL
 *   for every field violationsForRestIssue inspects (the sole difference is
 *   `subscribed`, present on single-GET only, read by nothing this file
 *   checks) — so, unlike merge-request/pipeline, rest-issue's existing
 *   single-GET check already also stands for shapeListEntry's/
 *   milestone-items.cjs's own LIST-shaped reads; no restructuring was needed
 *   there. The one claim that did NOT hold is finding 3 above (the `sha`
 *   claim) — corrected, not merely flagged.
 *
 * TASK #292 — the merge-order gap #289's own header text already predicted
 * ("a future field added to a tool's own `.json.<field>` read is not caught
 * automatically ... it is caught the next time a human re-runs this SAME
 * grep-read-diff exercise"), found by doing exactly that re-run at a later
 * merge head. #287 (tools/mr-thread-list.cjs, the `mr_thread_list` tool, and
 * its own fake tests/mcp-gitlab-mr-thread-list.test.sh) had already been
 * written before #289's own sweep but merged onto master AFTER it
 * (git-verified merge-commit timestamps: #287 2026-08-24T11:36:18Z, #289
 * 2026-08-24T12:07:02Z) — so #287's own read site carried no pointer comment
 * and its fake was named in none of this file's three bookkeeping lists.
 * Method actually run (the same one #289 r2/r3 used, restated so it can be
 * checked rather than taken on faith): `grep -rn "client\.rest(\|\.graphql("
 * tooling/mcp-gitlab/ --include=*.cjs` for every live network call site,
 * `grep -c "createServer(" tests/mcp-gitlab-*.test.sh` for every fake that
 * genuinely stubs GitLab's own HTTP surface, then a manual diff of both
 * lists against this file's own pointer comments / CONTRACT_POINTS
 * `standsFor` / NOT_COVERED / NO_GITLAB_FAKE_TO_COMPARE.
 *   1. tests/mcp-gitlab-mr-thread-list.test.sh — confirmed a genuine
 *      GitLab-shaped fake (`createServer(` present), named nowhere. Fixed
 *      two ways: (a) mr-thread-list.cjs's own read site now carries the
 *      identical pointer comment its fourteen siblings already do (this
 *      Task's own DevOps dispatch carried a one-off, explicitly-recorded
 *      authorization to touch that one Coder-surface file for the comment
 *      alone — see this Task's own report/commit, not restated here); (b) a
 *      NEW live contract point, `rest-mr-discussions` below, checks the
 *      `GET .../merge_requests/:iid/discussions` response shape and value
 *      vocabulary — a CONTRACT POINT, not a NOT_COVERED entry, because the
 *      shape genuinely CAN be checked read-only: this project's own
 *      workflow mandates a Reviewer dispatch before merge (`workflow.md`
 *      §6), so its own merged-MR history reliably carries discussion
 *      threads, live-verified directly (project 3, 2026-08-26) across MRs
 *      !312/!315/!316 — all three of the note-type vocabulary members
 *      production code cares about (`null`, `"DiffNote"`, `"DiscussionNote"`)
 *      are attested live, not merely asserted from documentation. Declaring
 *      this NOT_COVERED instead — the weaker answer for a shape that can
 *      actually be checked — is exactly the fitted-not-general failure
 *      #289's own text warns against, one level up; recording the choice
 *      here rather than leaving it implied is #289's own convention, which
 *      this Task inherits rather than reinventing.
 *      `rest-mr-discussions` ALSO stands for mr-support.cjs's own
 *      `countUnresolvedDiscussions()` (`notes[].resolvable`/`notes[].resolved`
 *      — read by mr-discussions.cjs, a read site that PREDATES #289 and was
 *      never itself one of the fourteen pointer-comment sites; recorded here
 *      as now covered by this SAME contract point rather than left a second,
 *      separate gap).
 *   2. A second, independent instance of the identical defect class, found by
 *      the SAME mechanical sweep (not hypothesized — verified against the
 *      real merge history: #288's own merge commit is 2026-08-24T12:28:47Z,
 *      AFTER #289's 12:07:02Z too, and no other Task merged in between):
 *      tests/mcp-gitlab-missing-ops.test.sh (#288) also stubs a genuine
 *      GitLab-shaped fake, also named nowhere. Its seven tool modules
 *      (variable-list.cjs, variable-get.cjs, variable-set.cjs, tag-delete.cjs,
 *      release-delete.cjs, pipeline-retry.cjs, job-retry.cjs) read a live
 *      GitLab response at four read sites — variable-list.cjs
 *      (`shapeVariable()`), variable-get.cjs, pipeline-retry.cjs and
 *      job-retry.cjs each destructure `res.json` fields directly; tag-delete.cjs
 *      and release-delete.cjs read no field off their DELETE response at all
 *      (their own result is built from the caller's input, not the response),
 *      and variable-set.cjs's own write-verify path reads the stored value
 *      only inside gitlab.cjs's own `performVerification`, never destructured
 *      in that module itself — so four of the seven, not all seven, are
 *      actual read sites in this file's own sense. Fixed here: this fake is
 *      now named in NOT_COVERED, not a new contract point — unlike the
 *      discussions shape above, five of its seven operations
 *      (`tag_delete`/`release_delete`/`pipeline_retry`/`job_retry`/
 *      `variable_set`) are mutations, squarely inside this file's own
 *      standing "no mutation, ever" boundary (this file's own header,
 *      "Scope discipline"), and the remaining two reads
 *      (`variable_list`/`variable_get`) are gated behind a Maintainer+
 *      project-role floor this script's own read-only token is not
 *      guaranteed to hold (`field-notes.md` §6's documented bare-403 trap) —
 *      probing a real CI/CD-variable-value endpoint for a shape check is also
 *      simply the wrong kind of value to go anywhere near for a check whose
 *      whole point is never to touch anything sensitive it does not have to.
 *      UPDATE (same Task, same branch, second pass): the four missing
 *      pointer comments were initially left for a follow-up Coder Task, this
 *      file's own bookkeeping gap being closed regardless — the DevOps
 *      dispatch's own file-edit exception named mr-thread-list.cjs alone.
 *      The Architect then EXTENDED that exception, verbatim in its
 *      reasoning, to exactly these four files (variable-list.cjs,
 *      variable-get.cjs, pipeline-retry.cjs, job-retry.cjs), pointer
 *      comments only, no behavioural change — reasoning: this Task's own
 *      "Done when" is "no fake file is left unnamed AND no REST/GraphQL read
 *      site is left without a pointer"; closing the Task with four read
 *      sites still pointerless would close it against its own stated
 *      oracle, and a follow-up Task for four comment lines costs strictly
 *      more than the lines do. All four now carry the identical pointer
 *      comment their fifteen siblings already do (mr-thread-list.cjs,
 *      finding 1 above, having been the fifteenth) — re-swept mechanically
 *      below, not merely asserted.
 *   No further gap was found IN THIS TASK'S OWN SCOPE (the merge-order defect
 *   #287/#288 share): `git log --merges` shows #288's own merge commit is the
 *   ONLY one that landed between #289's merge and this Task's own branch
 *   point — every other Task merged before #289 (and therefore already
 *   inside its sweep) or is this Task itself. The two findings above, and
 *   only those two, are that specific defect.
 *
 *   FINAL RE-DERIVATION (same Task, third pass, run mechanically — not an
 *   inspection — after finding 2's own four pointer comments landed): every
 *   `client\.rest(\|\.graphql(` call site under tooling/mcp-gitlab/ (excluding
 *   tests/) diffed against every file this file's own pointer comments now
 *   name. Result: every read site this Task's own two findings cover is now
 *   pointed, confirmed by re-running the grep, not merely asserted. That
 *   sweep ALSO surfaced a WIDER, PRE-EXISTING inconsistency that is NOT part
 *   of the #287/#288 merge-order defect (it predates even #289's own r3
 *   sweep, which was never a totalized pass over every raw-parse site of a
 *   COVERED endpoint — only over the specific fields each rework round's own
 *   finding named) — named here rather than left implied, per this Task's
 *   own dispatch instruction to report plainly rather than narrow the claim:
 *   milestone-close.cjs/milestone-create.cjs/milestone-rename.cjs each
 *   raw-parse the milestone PUT/POST response themselves (mirroring
 *   milestone-get.cjs/milestone-list.cjs, which DO carry the pointer) but
 *   read only {id, iid, title, state} — a strict SUBSET of what
 *   violationsForRestMilestone already checks; branch-create.cjs reads
 *   `project.json.default_branch` off the SAME `/projects/:id` GET the
 *   'rest-project' contract point already checks, reading only that one
 *   already-checked field; mr-thread-reply.cjs and mr-thread-resolve.cjs read
 *   `notes[].body`/`notes[].resolvable`/`notes[].resolved` off the discussion/
 *   note shape `rest-mr-discussions` (this Task's own new contract point,
 *   finding 1 above) now checks — again, fields already covered, not new
 *   ones. Mechanically verified: NONE of these five files reads a field
 *   beyond what an existing, passing assertion function already checks —
 *   there is no live-value gap of the #286/#289 kind sitting behind any of
 *   them today. What is real is a DISCOVERABILITY inconsistency: a future
 *   field added to ANY of these five would not carry the same "go re-derive
 *   contract-check.cjs" prompt its siblings already give a human at the
 *   exact point of change, because the pointer convention was applied
 *   per-finding across #289's rework rounds rather than as one totalized
 *   sweep over every raw-parse site of a covered endpoint. NOT fixed here:
 *   these five files are Coder-surface edits beyond the Architect's own
 *   extension (which named exactly variable-list.cjs, variable-get.cjs,
 *   pipeline-retry.cjs and job-retry.cjs, tied to the #288 finding) — a
 *   DIFFERENT, wider decision than the one that extension made, surfaced
 *   here for the Architect to decide rather than assumed. (labels.cjs,
 *   branch-compare.cjs, label-events.cjs, release-create.cjs and
 *   tag-create.cjs were also checked by this same final sweep and correctly
 *   need no pointer — their endpoints are NOT_COVERED, so there is no
 *   assertion function for a new field there to require re-deriving.)
 *
 * REWORK #292 R1 (MR !317 review) — two independent findings, both from a
 * reviewer sweep run against the branch, not merely reasoned about:
 *
 *   1. BLOCKER — `rest-mr-discussions`'s own discovery query was reproducibly
 *      wrong, live, twice, in this project's own actual concurrency posture
 *      (up to 3 dispatches in flight, each opening a Draft MR at dispatch
 *      time — workflow.md §3/§6): a bare `GET .../merge_requests?per_page=1`
 *      with no `state` filter returns the most recently CREATED merge
 *      request project-wide, draft or merged, thread-free or not — never
 *      "the most recently reviewed one". Reproduced: the point SKIPped on
 *      !317 itself (zero discussions at that moment), then SKIPped again
 *      moments later against !318, a brand-new, concurrently-opened, empty
 *      Draft MR that had become the newest-created MR project-wide — while
 *      `state=merged&per_page=1` returned !316 (11 discussions) at the exact
 *      same instant. Fixed as a PROPERTY, not a query patch: see this
 *      contract point's own `standsFor` text for the corrected discovery
 *      (state=merged, walk up to a bounded window of candidates for the
 *      first one that actually carries discussions) and for why NO SKIP
 *      PATH survives for this point at all — both former SKIP outcomes are
 *      now a loud FAIL, reasoned specifically from this project's own
 *      mandatory-Reviewer-before-merge workflow, not a general policy.
 *
 *   2. MAJOR — this file's own "FINAL RE-DERIVATION" above (the same Task,
 *      same branch) was itself not total: it grepped ONLY for literal
 *      `client\.rest(\|\.graphql(` call sites, so it could not see a read
 *      that reaches GitLab through a SHARED HELPER instead of calling
 *      `client.rest`/`.graphql` at its own call site — a derivation blind
 *      spot, not an oversight of effort. `tooling/mcp-gitlab/tools/lib/
 *      mr-support.cjs`'s own `fetchAllPages()` is exactly such a helper: it
 *      wraps `client.rest()` internally, so a caller's own line reads only
 *      `fetchAllPages(client, ...)`, invisible to a grep for the literal
 *      wrapped call. CORRECTED METHOD, re-run: `grep -rln "fetchAllPages("
 *      tooling/mcp-gitlab/tools/*.cjs` alongside the original
 *      `client\.rest(\|\.graphql(` sweep, then every hit traced to the
 *      endpoint it actually reaches. Four callers total, all reaching an
 *      endpoint already named above: mr-list.cjs (already pointed) and
 *      mr-thread-list.cjs (already pointed, finding 1's own fix) both stood
 *      already; mr-discussions.cjs and mr-merge.cjs did not — both reach the
 *      identical `GET .../merge_requests/:iid/discussions` shape
 *      `rest-mr-discussions` already checks (via mr-support.cjs's own
 *      `countUnresolvedDiscussions()`), so both now carry the same pointer
 *      comment their siblings do — fixed here, in this Task's own scope,
 *      since this Task is what introduced coverage for that exact shape.
 *      `mr-merge.cjs` also calls `fetchAllPages()` a second time, for
 *      `.../commits` — that endpoint was already NOT_COVERED (see
 *      NOT_COVERED's own mcp-gitlab-merge.test.sh entry) before this rework
 *      and needs no pointer, by the same "no assertion function, nothing to
 *      re-derive" convention finding 3 (FINAL RE-DERIVATION) already states
 *      for labels.cjs et al. A THIRD read the same sweep surfaced is NOT a
 *      `fetchAllPages()` case at all: `milestone-close.cjs` makes a direct,
 *      literal `client.rest()` call (`GET .../milestones/:id/issues`,
 *      reading `it.state`/`it.iid`/`it.title` off each list entry) that the
 *      ORIGINAL, unextended `client\.rest(\|\.graphql(` grep should already
 *      have caught — and evidently did not get reasoned about at the by-hand
 *      diff step, since only that same file's OTHER call (the milestone
 *      PUT, folded into finding 3's five-file "discoverability only" list
 *      above) was named there. Classified, not fixed, here: every field this
 *      read touches (`state`/`iid`/`title`) is already checked live by
 *      `rest-issue`'s own assertion function — the SAME "discoverability
 *      only, already-covered fields, missing only the pointer comment"
 *      shape as the five files already carved out to #294, not a new
 *      shape/value gap this Task introduced coverage for. Left for #294 to
 *      absorb rather than widened here, on the record for the Architect to
 *      re-scope; not touched by this rework round.
 *      THE LESSON, so this class of miss cannot recur the same way twice: a
 *      "final" mechanical re-derivation over this codebase is only as total
 *      as the set of call forms it greps for. A grep for the raw
 *      `client.rest`/`.graphql` call is not enough on its own — it must
 *      ALSO enumerate every shared function that itself wraps one (today:
 *      `fetchAllPages()` alone; `tools/lib/notes.cjs`'s own
 *      `listNotes`/`createNote`/`updateNote` wrap `client.rest()` too, but
 *      every one of their nine call sites reads the `notes` endpoint, which
 *      is already NOT_COVERED wholesale — so those calls carry no
 *      assertion function to re-derive either, and correctly need no
 *      pointer, exactly like labels.cjs et al. above) — and even a grep that
 *      is wide enough still needs its OWN hit list read in full, call site
 *      by call site, rather than stopping once a file's first hit has been
 *      accounted for, as the `milestone-close.cjs` miss shows a purely
 *      literal, non-helper case can still slip through the by-hand diff step
 *      on its own.
 *
 * TASK #294 — THE POINTER CONVENTION DECIDED: IT TOTALIZES. Recorded here,
 * in this file's own voice, so the next sweep never rediscovers this
 * boundary as a finding (this Task's own "What to do" text, verbatim: "the
 * decision and its reasoning go into scripts/contract-check.cjs's own
 * header ... record the choice, do not leave it implied").
 *
 * THE QUESTION. #292's own header (TASK #292 above) left open whether the
 * pointer convention covers ANY raw parse of a field off a covered
 * endpoint's response, or only the canonical reader for that endpoint —
 * naming six files (milestone-close.cjs/milestone-create.cjs/
 * milestone-rename.cjs, branch-create.cjs, mr-thread-reply.cjs,
 * mr-thread-resolve.cjs) plus a seventh read inside milestone-close.cjs
 * itself (`GET .../milestones/:id/issues`) that read only fields an
 * existing, passing assertion function already checks, yet carried no
 * pointer — a DISCOVERABILITY gap, not a coverage gap, explicitly routed
 * here for the convention itself to be decided rather than absorbed
 * piecemeal a third time.
 *
 * DECISION: THE CONVENTION TOTALIZES. Any raw parse of a field off a
 * covered endpoint's response is a read site that needs a pointer —
 * canonical reader or not, a direct `client.rest()`/`.graphql()` call site
 * or one reached through a shared helper (`fetchAllPages()` today, any
 * future such helper tomorrow) alike. The narrower "canonical reader only"
 * reading was considered and rejected:
 *   - The entire reason a pointer exists is to put a forcing function at
 *     the exact point a human is about to add an unread field (REWORK
 *     #289 R3, finding 4's own reasoning, "naming this file ... right
 *     where a human is about to add the next unread field"). A pointer
 *     that sits only on the canonical reader gives that forcing function
 *     to ONE caller and leaves every OTHER raw-parse site of the identical
 *     response permanently blind to it — a future field added to, say,
 *     milestone-rename.cjs would carry none of the "go re-derive
 *     contract-check.cjs" prompt its sibling milestone-get.cjs already
 *     gives, for no reason other than which file happened to be written
 *     first. That is precisely the shape of gap #292's reviewer surfaced
 *     as "discoverability only" — narrowing the convention on purpose
 *     would make that gap PERMANENT policy instead of a one-off backlog.
 *   - #292's own header already reasoned exactly this way about these same
 *     six files ("What is real is a DISCOVERABILITY inconsistency ...")
 *     without drawing the totalizing conclusion, only because deciding the
 *     convention itself was explicitly this Task's job, not #292's — the
 *     reasoning was already here, the decision was the missing piece.
 *   - The cost side is small and bounded, not open-ended: totalizing over
 *     THIS codebase, TODAY, adds eight pointer comments across six files
 *     (below) — every one of them a strict subset read of a shape an
 *     assertion function already validates in full. It is not "point at
 *     every read anywhere in this codebase" — NOT_COVERED/
 *     NO_GITLAB_FAKE_TO_COMPARE reads still correctly carry no pointer,
 *     because there is nothing to re-derive against there; totalizing only
 *     removes the "but this one happens not to be the canonical reader"
 *     carve-out for a read that IS off a covered shape.
 *
 * WHAT CHANGES MECHANICALLY.
 *   1. All eight read sites across the six files now carry the identical
 *      one-line pointer comment their canonical-reader siblings already
 *      do (`grep -rc "contract-check" tooling/mcp-gitlab/tools/*.cjs`
 *      confirms none of the six carried one before this Task):
 *        - milestone-close.cjs — TWO read sites: the milestone PUT
 *          response (`id`/`iid`/`title`/`state`, a subset of
 *          violationsForRestMilestone) AND, separately, the
 *          `GET .../milestones/:id/issues` list response
 *          (`state`/`iid`/`title` per list entry, a subset of
 *          violationsForRestIssue) — this second read is the seventh read
 *          #292's own rework r1 explicitly routed here rather than fixing
 *          in place; classified now as the SAME discoverability-only shape
 *          as the other six (no field beyond what violationsForRestIssue
 *          already checks), not a new coverage gap, and pointed
 *          accordingly.
 *        - milestone-create.cjs, milestone-rename.cjs — one read site each
 *          (the milestone POST/PUT response, a subset of
 *          violationsForRestMilestone).
 *        - branch-create.cjs — TWO read sites: `project.json.default_branch`
 *          off the SAME `/projects/:id` GET rest-project already checks
 *          (the read #292's header named), AND a second read THIS TASK'S
 *          OWN widened sweep surfaced that #292's header did not name: the
 *          branch-creation response itself (`res.json.name`,
 *          `res.json.commit.id`), a subset of what violationsForRestBranch
 *          already checks. GitLab's own REST API documents "Create
 *          repository branch" as returning the identical Branch object
 *          shape as "Get single repository branch" (name/commit/merged/
 *          protected/default) — the SAME same-shape convention this file
 *          already relies on for milestone-create.cjs/milestone-rename.cjs's
 *          own POST/PUT responses being checked by the GET-derived
 *          violationsForRestMilestone. Stated honestly rather than
 *          overclaimed (REWORK #289 R3 finding 3's own lesson about a false
 *          "live-verified" claim, applied to itself here): this specific
 *          equivalence was NOT independently re-verified live against this
 *          project's own instance for this Task, because doing so would
 *          mean creating a real branch — this script's own "no mutation,
 *          ever" boundary (this file's header, "Scope discipline") binds
 *          this Task's own verification exactly as much as it binds the
 *          script itself.
 *        - mr-thread-reply.cjs — one read site: the reply's own
 *          verify-refetch `extract` function, `notes[...].body` off the
 *          discussion GET response (a subset of
 *          violationsForRestMrDiscussions). The SAME module's OTHER read,
 *          `res.json.id` off the POST `.../discussions/:id/notes` response
 *          (a bare Note object's own `id`), is DELIBERATELY left
 *          unpointed: no assertion function in this file checks a
 *          standalone Note's `id` on any shape this file covers —
 *          violationsForRestMrDiscussions checks `discussion.id` and each
 *          note's `author.username`/`created_at`/`body`/`resolvable`/
 *          `resolved`/`type`, never a bare note's own `id` — so there is
 *          nothing to re-derive against, the identical "no assertion
 *          function, nothing to point at" reason labels.cjs et al. already
 *          carry no pointer for.
 *        - mr-thread-resolve.cjs — one read site (`res.json.notes[].
 *          resolvable`/`.resolved` off the PUT `.../discussions/:id`
 *          response, a subset of violationsForRestMrDiscussions).
 *   2. THE DERIVATION ITSELF IS A WRITTEN, REPEATABLE METHOD, not reasoned
 *      about fresh each time (this Task's own "Done when": "the derivation
 *      follows helpers, not just direct call sites alone").
 *
 *      SCOPE, STATED EXPLICITLY (REWORK #294 R2 — a hand-picked pair of
 *      globs was wrong; see that section below for why): the search space
 *      is the WHOLE tree the decision above talks about — every `.cjs`
 *      file anywhere under `tooling/mcp-gitlab/`, found by walking the
 *      directory itself, never a hand-picked list of subdirectories:
 *      `find tooling/mcp-gitlab -type f -name '*.cjs'` (75 files, as of
 *      this Task). A file added tomorrow, in a directory nobody has
 *      thought of yet, is inside this scope BY CONSTRUCTION — the scope is
 *      DERIVED from "anywhere this server's own code can read a GitLab
 *      response", not assembled by remembering which directories exist
 *      today.
 *
 *      Run, in order, from the repository root, against that scope:
 *        a. `find tooling/mcp-gitlab -type f -name '*.cjs' | xargs grep -l
 *           "\.rest(\|\.graphql("` — every file ANYWHERE in scope making a
 *           direct network call (36 files, as of this Task). NOT anchored
 *           on `client\.` (REWORK #294 R1 — a receiver-name anchor missed a
 *           call site split across a line break) and NOT limited to
 *           `tools/`/`tools/lib/` (REWORK #294 R2 — a hand-picked pair of
 *           directories missed `tooling/mcp-gitlab/`'s own root). The
 *           pattern fix and the scope fix are two separate corrections,
 *           from two separate rounds, and both are load-bearing on their
 *           own.
 *        b. `find tooling/mcp-gitlab -type f -name '*.cjs' | xargs grep -l
 *           "fetchAllPages("` — every file reaching GitLab through
 *           mr-support.cjs's shared pagination helper instead of a direct
 *           call (#292 rework r1's own fix for mr-discussions.cjs/
 *           mr-merge.cjs; today: mr-list.cjs, mr-thread-list.cjs,
 *           mr-discussions.cjs, mr-merge.cjs — unchanged by the widened
 *           scope, since nothing outside tools/ calls this helper today).
 *        c. THE MANUAL-READ SET ITSELF IS DERIVED, NOT HAND-LISTED (REWORK
 *           #294 R2 — this is the fix, not merely a wider version of the
 *           R1 fix). Reading every one of the 75 files in (a)'s own scope,
 *           in full, on every run, is disproportionate — but restricting
 *           that manual read to "tools/lib/" alone, as REWORK #294 R1 did,
 *           is exactly the hand-picked-directory-list mistake this round
 *           exists to correct. The set is instead DERIVED from a real fact
 *           about this codebase's own architecture, not chosen by hand:
 *           server.cjs's own auto-discovery boundary treats a `.cjs` file
 *           as a standalone tool ONLY when it sits DIRECTLY inside
 *           `tools/` (server.cjs's own header: auto-discovery is
 *           non-recursive) — every OTHER `.cjs` file under
 *           `tooling/mcp-gitlab/` is, BY THAT SAME DEFINITION, shared code
 *           some tool routes through, the one place a single read site can
 *           be a fan-in point for many callers at once. `find
 *           tooling/mcp-gitlab -maxdepth 1 -type f -name '*.cjs'` (6:
 *           context.cjs, gitlab.cjs, labels.cjs, policy.cjs, server.cjs,
 *           work-items.cjs) plus `find tooling/mcp-gitlab/tools/lib
 *           -maxdepth 1 -type f -name '*.cjs'` (8, as REWORK #294 R1
 *           already established) — 14 files total, small enough to read
 *           in full every run — is the PRIMARY step for this class; (a)/
 *           (b)'s own greps, run over the SAME 14 files, are a fast triage
 *           aid a human runs first and checks their own reading against,
 *           never the other way around (REWORK #294 R1's own reasoning,
 *           now applied through a DERIVED RULE — "not a direct child of
 *           tools/" — instead of a hand-picked directory name, so it does
 *           not miss the NEXT shared-helper location the way naming
 *           "tools/lib/" alone missed `tooling/mcp-gitlab/`'s own root the
 *           first time). The remaining 61 files (tools/*.cjs itself, one
 *           tool per file, no fan-in) keep the grep as primary — large
 *           enough that a full manual read every run is a real cost, and
 *           structurally unable to hide a "many callers, one read site"
 *           risk the way shared code can, since each serves exactly one
 *           tool.
 *        d. For every hit from (a)-(c), read the call site: which response
 *           object is destructured, which fields are actually read off it.
 *        e. Match each field against CONTRACT_POINTS' own standsFor (an
 *           existing assertion function already checks it — needs a
 *           pointer if none is present yet) or NOT_COVERED/
 *           NO_GITLAB_FAKE_TO_COMPARE (no assertion function exists for
 *           this shape at all — correctly needs no pointer, nothing to
 *           re-derive against).
 *
 *      RUN AGAINST THIS TASK'S OWN BRANCH, AFTER every pointer below
 *      landed — this is the "prove the widened derivation actually finds
 *      everything" proof this Task's own dispatch demanded, not merely
 *      asserted, re-run against the CORRECTED scope (REWORK #294 R2):
 *      step (a) returns 36 files (`find tooling/mcp-gitlab -type f -name
 *      '*.cjs' | xargs grep -l "\.rest(\|\.graphql(" | wc -l` => 36 — the
 *      32 tools/*.cjs files already walked plus mr-support.cjs/notes.cjs
 *      under tools/lib/ plus labels.cjs/work-items.cjs at the
 *      tooling/mcp-gitlab/ root, none of which the OLD, hand-picked-glob
 *      step (a) ever looked at); step (b) returns the same four
 *      fetchAllPages() callers named above, unaffected by the widened
 *      scope; step (c)'s manual read of the 14 DERIVED shared/helper files
 *      finds exactly FOUR that touch a GitLab response at all —
 *      mr-support.cjs (fetchAllPages's own internal call, already
 *      accounted for in step (b)), notes.cjs (NOT_COVERED, REWORK #294
 *      R1), labels.cjs (two calls, both against the NOT_COVERED `/labels`
 *      endpoint — correctly pointerless) and work-items.cjs (ten calls —
 *      see REWORK #294 R2 finding 1 below for the two that were missing a
 *      pointer) — the other ten (closing-keywords.cjs, gitlab-context.cjs,
 *      handler-utils.cjs, park-schema.cjs, report-schema.cjs,
 *      user-label-guard.cjs, context.cjs, gitlab.cjs, policy.cjs,
 *      server.cjs) read no GitLab response shape whatsoever (verified by
 *      reading each in full, not merely grepped: handler-utils.cjs builds
 *      a client via gitlab.cjs's own createClient() and hands it to its
 *      caller's own body() callback but never itself calls `.rest(`/
 *      `.graphql(` or destructures a response; gitlab.cjs's own
 *      performVerification extracts a field GENERICALLY, through a
 *      `check.extract` FUNCTION the CALLER supplies — the actual field
 *      name is chosen at the call site, not inside gitlab.cjs, so the call
 *      site itself, already covered by (a)/(d)/(e), is the real read site,
 *      not this file; the remaining seven touch no client, no response, no
 *      network concept at all). Cross-checking (d)/(e) against every file
 *      from (a) and (b) finds ZERO remaining pointerless read site for an
 *      already-covered field WITHIN THIS SCOPE — stated explicitly because
 *      "zero" is only meaningful against a stated search space (REWORK
 *      #294 R2): branch-delete.cjs, job-log.cjs and mr-label-verify.cjs
 *      read no field off their own response at all (destructure nothing
 *      from it); tag-delete.cjs/release-delete.cjs read no field off
 *      their DELETE response either; variable-set.cjs's write-verify path
 *      never destructures the response in that module itself (gitlab.cjs's
 *      own performVerification does, generically, for every write);
 *      labels.cjs, branch-compare.cjs, label-events.cjs, release-create.cjs
 *      and tag-create.cjs read fields off endpoints that are NOT_COVERED;
 *      work-items.cjs's own findUnresolvedInternalDependsOn/
 *      createRelatesToLinks/setWorkItemParent/patchIssue read no field a
 *      NOT_COVERED/mutation boundary does not already excuse (patchIssue's
 *      own return value is never even captured at any of its fourteen call
 *      sites, `grep -rn "await wi\.patchIssue(" tooling/mcp-gitlab/tools/
 *      --include=*.cjs` confirms none assigns the result) — correctly
 *      pointerless, all CONFIRMING this file's own prior findings rather
 *      than contradicting any of them.
 *
 * REWORK #294 R1 (MR !322 review, two threads — both from a reviewer sweep
 * run against the branch, not merely reasoned about):
 *
 *   1. CRITICAL — the recorded step (c) grep, as this file's own r0 text
 *      had it (`grep -l "client\.rest(\|\.graphql(" tooling/mcp-gitlab/tools/lib/*.cjs`),
 *      DOES NOT RETURN TWO FILES. Run verbatim it returns ONE:
 *      mr-support.cjs. notes.cjs's own three calls split the receiver from
 *      the method across a line break (`client` on one line, `.rest({` on
 *      the next, at notes.cjs:28-29/38-39/56-57) — a literal, single-line
 *      `client\.rest(` pattern structurally cannot match that shape. This
 *      is not a typo in the write-up: THE RECORDED METHOD REPRODUCED, INSIDE
 *      ITSELF, THE EXACT BLIND SPOT THIS #289 -> #292 -> #294 CHAIN EXISTS
 *      TO CLOSE. #289's original grep could not see a read reached through
 *      a shared helper; this file's own r0 grep could not see a call site
 *      split across a line break — both are the SAME failure, a derivation
 *      that looks total because it found things, blind to a shape nobody
 *      thought to construct. The r0 text reached the right conclusion about
 *      notes.cjs anyway (by reading the file), but the WRITTEN step a later
 *      person would actually run does not get them there — a method is only
 *      as good as what a stranger running it verbatim actually sees.
 *      FIXED, two ways, not one — the review offered a choice and both were
 *      worth taking rather than picking one to the exclusion of the other:
 *        - The grep pattern itself is corrected: dropping the `client\.`
 *          receiver anchor (steps a and c above now read `\.rest(\|\.graphql(`
 *          with no receiver prefix) closes the SPECIFIC gap found — the
 *          method-call keyword and its own opening paren are the load-
 *          bearing anchor, not the receiver's variable name, and empirically
 *          this repository never splits a method name from its own paren
 *          across a line break anywhere (re-run, confirmed: step (a)'s count
 *          is unchanged at 32 files; step (c) now correctly returns BOTH
 *          mr-support.cjs and notes.cjs).
 *        - THE FIXED GREP IS STILL NOT TRUSTED AS SOLE AUTHORITY — this is
 *          the part the review asked for by name ("make the method state
 *          what it CANNOT see"). Even the corrected pattern rests on an
 *          assumption narrower than before but still an assumption: that
 *          `.rest(`/`.graphql(` themselves (the dot, the method name, and
 *          the opening paren together) never split across a line break. A
 *          call written as `.rest\n(...)`, one reached through a computed/
 *          dynamic property access (`client[methodName](...)`), or one
 *          added under a NEW subdirectory beneath tools/lib/ (the glob
 *          `tools/lib/*.cjs` is non-recursive, mirroring server.cjs's own
 *          non-recursive auto-discovery boundary — invisible to this step
 *          exactly as it is invisible to auto-discovery) would ALL defeat
 *          it too, the identical defect class one layer down. Because of
 *          that, step (c) above no longer presents the grep as the
 *          derivation for tools/lib/: a MANUAL, FULL READ of every file in
 *          that directory (eight files today, small enough to read in
 *          full every time) is now the PRIMARY step, with the grep
 *          demoted to a fast triage aid a human runs first and then
 *          checks their own reading against — never the other way around.
 *          tools/*.cjs at the top level (step a, 32 files) keeps the grep
 *          as primary, since it is empirically complete there today and
 *          the file count is large enough that a full manual read every
 *          run is a real cost — but the SAME residual risk (a call split
 *          across its own method-name/paren boundary) applies there in
 *          principle too, stated here rather than left to be assumed safe
 *          by the file count alone.
 *      RE-VERIFIED AT THIS HEAD, not restated from #292: notes.cjs's own
 *      three calls (`grep -n "\.rest(\|\.graphql(" tooling/mcp-gitlab/tools/lib/notes.cjs`
 *      => three hits, lines 29/39/57) all target
 *      `/projects/:id/issues/:iid/notes` (GET/POST/PUT) — independently
 *      named NOT_COVERED by THREE separate entries already in this file's
 *      own NOT_COVERED array (tests/mcp-gitlab-client.test.sh,
 *      tests/mcp-gitlab-identity.test.sh, tests/mcp-gitlab-report.test.sh,
 *      all naming `.../notes`) — no assertion function anywhere in this
 *      file checks this shape, so notes.cjs genuinely needs no pointer
 *      under the totalizing convention, confirmed fresh at this Task's own
 *      rework head rather than carried forward on faith.
 *
 *   2. MAJOR — this file's own "DECISION" section above argued totalizing's
 *      BENEFIT at length (the forcing-function reasoning) and bounded only
 *      the pointer COUNT ("eight pointer comments ... not an unbounded
 *      proliferation") — it never named the COST the decision itself
 *      carries, so the record read upside-only. Named here, honestly,
 *      because a decision recorded without its price gets copied as if it
 *      were free: A POINTER COMMENT IS PROSE, NOT CODE. It does not run,
 *      does not fail a build, and nothing checks that its own claim
 *      ("this read is a subset of X's already-checked fields") stays true
 *      as the code beside it changes. A pointer that goes STALE — a later
 *      edit to a pointed read site starts reading a genuinely NEW field
 *      alongside the old, already-covered ones, without the pointer text
 *      being touched — is WORSE than no pointer at all: it actively
 *      asserts "already covered, nothing to re-derive" beside code that has
 *      silently outgrown that claim. An UNpointed read site invites
 *      suspicion (a reader has no reason to assume it is safe); a POINTED
 *      one invites false confidence — the exact shape of failure this
 *      whole file exists to fight (a check that LOOKS authoritative and is
 *      not), relocated from the fake-vs-live boundary #286 exposed to the
 *      pointer-vs-code boundary this Task's own decision just widened.
 *      Totalizing multiplies the number of exactly such drift-able
 *      assertions by eight, on top of however many already existed before
 *      this Task. THIS IS RECORDED AS AN OPEN COST, NOT SOLVED HERE: no
 *      mechanism beyond ordinary code review currently catches pointer
 *      drift, and none is invented in this rework round — inventing one
 *      would be a different, larger Task than deciding and recording a
 *      convention, and papering over the gap with an unbuilt mitigation
 *      would be exactly the kind of overclaim this file's own culture
 *      (REWORK #289 R3, finding 3's corrected false "live-verified" claim)
 *      already exists to refuse.
 *
 * REWORK #294 R2 (MR !322 review, one further Critical, note 16360 — found
 * by a reviewer sweep run against the branch AFTER REWORK #294 R1 landed,
 * not merely reasoned about; the Architect verified it independently
 * before sending it back):
 *
 *   1. CRITICAL, AND STRUCTURALLY DIFFERENT FROM THE THREE RECOGNITION
 *      LIMITS REWORK #294 R1 ALREADY NAMED. R1's own written method scoped
 *      its search to a HAND-PICKED PAIR of globs — `tools/*.cjs` and
 *      `tools/lib/*.cjs` — and never walked `tooling/mcp-gitlab/` itself,
 *      one directory up. Two real, currently-unpointed reads of fields an
 *      existing assertion already checks live exactly there, inside
 *      work-items.cjs: `fetchProjectFullPath()` reading
 *      `res.json.path_with_namespace` (a subset of what rest-project
 *      already checks) and `resolveOpenMilestone()` reading the
 *      milestone's own `json.state` (a subset of what rest-milestone
 *      already checks). This is the FIFTH time in this chain that a
 *      derivation has been found blind, and the first time the cause is
 *      not a pattern-matching limit: the three limits R1 named (a
 *      line-break split, dynamic/computed property access, a future
 *      `tools/lib/` subdirectory) are all about RECOGNISING a read once
 *      the search has reached the file that contains it. This one is
 *      about WHERE THE SEARCH LOOKED AT ALL: the DECISION text says any
 *      raw parse of a field off a covered endpoint's response, anywhere;
 *      the METHOD looked in two directories. That mismatch also made the
 *      previous "zero remaining pointerless read site" claim false as
 *      written — "zero" was only ever true of the two directories the
 *      method happened to search, never of the scope the decision itself
 *      names.
 *      NOT PATCHED AS A THIRD GLOB. The fix is not adding
 *      `tooling/mcp-gitlab/*.cjs` as a third hand-picked entry to the list
 *      — that would repeat the identical mistake with a longer list, one
 *      more directory closer to correct today and exactly as capable of
 *      being wrong again the next time this server's own code grows a new
 *      directory. Instead the SCOPE ITSELF IS NOW DERIVED FROM THE
 *      DECISION, not assembled by hand: steps (a)-(c) above walk
 *      `tooling/mcp-gitlab/` in full, via `find`, rather than naming
 *      subdirectories — see the "SCOPE, STATED EXPLICITLY" paragraph and
 *      steps (a)-(c) above, rewritten this round. The manual-read set for
 *      shared/helper code (step c) is likewise now a DERIVED RULE —
 *      "every `.cjs` file that is not a direct child of `tools/`, i.e.
 *      not one server.cjs's own auto-discovery treats as a standalone
 *      tool" — rather than the single hand-picked name "tools/lib/" R1
 *      left it as; that rule happens to widen the manual-read set from 8
 *      files to 14 (adding context.cjs, gitlab.cjs, labels.cjs, policy.cjs,
 *      server.cjs, work-items.cjs), and would widen it again, correctly,
 *      the next time a shared module is added anywhere outside `tools/`
 *      itself, WITHOUT this file's own text needing to change to say so.
 *      A hand-listed scope is a list that goes stale the moment the tree
 *      grows past it; a derived scope is a rule that keeps holding.
 *      FIXED: the two work-items.cjs read sites now carry the identical
 *      pointer comment their siblings do (comment-only; the file-edit
 *      exception is extended again, on the same terms, to every .cjs file
 *      anywhere under tooling/mcp-gitlab/ (recursively) — pointer comments
 *      only, no behavioural change, covering the level above `tools/` the
 *      exception did not reach before). RE-RUN, over the corrected scope,
 *      per the "RUN AGAINST THIS TASK'S OWN BRANCH" paragraph above: 36
 *      direct-call
 *      files (up from the 32 the old scope ever considered), the same four
 *      fetchAllPages() callers, and a manual read of all 14 derived
 *      shared/helper files finding exactly four that touch a GitLab
 *      response — mr-support.cjs, notes.cjs, labels.cjs and work-items.cjs
 *      — with work-items.cjs now fully pointed and every other read in
 *      that file already excused by an existing NOT_COVERED/mutation
 *      boundary, not merely asserted (see that paragraph for the full
 *      account, including the specific fields checked at each of
 *      work-items.cjs's other eight call sites).
 *
 *      A THEORETICAL EXTENSION OF THE RECOGNITION-LIMIT TRIO, NOTED FOR
 *      COMPLETENESS RATHER THAN ADDED AS A FOURTH ITEM: the reviewer also
 *      raised, non-blocking, a method reference destructured off the
 *      client before being called (e.g. `const doRest = client.rest; await
 *      doRest(...)`), which no `.rest(`/`.graphql(` text pattern —
 *      anchored or not — can ever see, since the literal token never
 *      appears at the call site at all. Checked, not assumed: `find
 *      tooling/mcp-gitlab -type f -name '*.cjs' | xargs grep -n
 *      "client\.rest\b[^(]\|client\.graphql\b[^(]"` finds nothing but a
 *      prose mention of "client.rest" inside a comment
 *      (variable-set.cjs:44) — this pattern is used NOWHERE in this
 *      codebase today. Judged here, as asked: this belongs folded into the
 *      SAME already-named "dynamic/computed property access" limit (REWORK
 *      #294 R1, finding 1), not recorded as a distinct fourth item — both
 *      defeat the grep by the identical mechanism (no literal `.rest(`/
 *      `.graphql(` substring at the call site, whether because the method
 *      is looked up by a computed key or because it was captured into a
 *      local variable first), and both belong to the RECOGNITION axis
 *      REWORK #294 R1 already opened, not the SCOPE axis this section
 *      opens. Keeping the two dimensions distinct — WHERE the search looks
 *      versus WHAT SHAPE of call it can recognise once it is looking in
 *      the right place — is itself the thing worth stating plainly here,
 *      since conflating them (treating this round's scope fix as "a fourth
 *      pattern-matching limit") would understate what actually went wrong:
 *      a stranger re-running R1's own corrected pattern, verbatim, inside
 *      the two directories it named, would still have missed
 *      work-items.cjs entirely — not because the pattern was wrong, but
 *      because the search never went there.
 *
 * THE HONEST LIMIT THIS DECISION DOES NOT REMOVE: totalizing the
 * CONVENTION does not make the POINTER mechanical. A future field added to
 * an ALREADY-pointed file still only prompts a human who reads the comment
 * and chooses to act on it — nothing enforces the re-derivation
 * automatically (the same limit REWORK #289 R3 finding 4 already recorded
 * for the pointer mechanism as a whole; restated here because totalizing
 * widens WHERE the prompt sits, not WHAT KIND of prompt it is or how hard
 * it is enforced). REWORK #294 R1 finding 2 above names a DIFFERENT,
 * additional cost (drift of an EXISTING pointer) that this paragraph, being
 * about under-enforcement of a still-accurate pointer, does not cover —
 * the two are companion limits, not duplicates of each other.
 *
 * WHY AN EXPLICIT TABLE, NOT A SOURCE-SCRAPER: this file's own
 * "extractBacktickConst" mechanism already proves the point the OTHER way —
 * it exists BECAUSE hand-copying the two GraphQL query strings would drift
 * silently the moment work-items.cjs's own query text changed. Reusing that
 * same idea for "which JS property names does this handler destructure"
 * would need a structural JS parse of eleven-plus tool files (mr-merge.cjs's
 * own leg-by-leg reads alone span six separate fields pulled from different
 * places across one function body) to stay honestly mechanical rather than
 * degrading into a regex over property-access syntax — exactly the kind of
 * brittle scraper this Task's own dispatch text warns against ("an honest
 * explicit table beats a clever brittle one"). The derivation above (grep +
 * read + diff, done BY HAND but AGAINST THE REAL FILES, every finding
 * pointing at the exact call site that justifies it) is the chosen form
 * instead: each assertion function's own doc comment now names, in prose,
 * which tool module and which read justifies each check — the same
 * "traceable to a real call site" property extractBacktickConst gives the
 * two GraphQL queries automatically, done by discipline instead of tooling
 * for the REST side, where the response shapes are JSON objects rather than
 * a single extractable query string. A future field added to a tool's own
 * `.json.<field>` read is still not caught AUTOMATICALLY by this file — that
 * remains the honest limit of the explicit-table choice, stated rather than
 * hidden — but as of rework #289 r3 it is no longer silent at the point
 * where it matters: a one-line pointer comment now sits next to every actual
 * read site this file's assertion functions stand for (see REWORK #289 R3,
 * finding 4, for the exact list), naming this file and the re-derivation
 * obligation right where a human is about to add the next unread field —
 * never a structural scraper, still a mechanical text marker a human can act
 * on without first knowing this file exists.
 *
 * TASK #317 — one further pointed field, found the ordinary way (a Coder
 * dispatch on #313 noticing a new read, not a sweep): #313 gave
 * mr-merge.cjs's own `isRevendorMr` leg a read of `mr.source_branch` off
 * the SAME single-GET-by-iid response `violationsForRestMergeRequest`
 * already stands for (that read site already carried the r3 pointer
 * comment; the field itself was simply never added here). Not a security
 * gap — `isRevendorMr` reads it as `String(mr.source_branch || '')`, so a
 * missing/wrong-shaped value collapses to the empty string, matches
 * nothing, and falls back to REQUIRING review::approved, the safe
 * direction — but exactly the oracle-coverage gap this file exists to
 * close. Fixed the same way every prior single-field addition was:
 * `violationsForRestMergeRequest` now also checks `source_branch` is a
 * non-empty string (the same `isNonEmptyString` check
 * violationsForRestMergeRequestListEntry already runs against the LIST
 * shape's own `source_branch`, applied here to the single-GET shape).
 * SELF_TEST_CASES' two clean fixtures for this function now carry the
 * field, and a new bad fixture proves a missing `source_branch` is
 * flagged.
 *
 * TASK #329 — the defect this file's own written derivation method
 * (REWORK #292 R1 finding 2, TASK #294) still let through, closed
 * mechanically rather than by one more manual sweep.
 *
 *   1. THE NAMED GAP. #326 added `tools/pipeline-jobs.cjs` over `GET
 *      /projects/:id/pipelines/:pipeline_id/jobs` — no CONTRACT_POINTS
 *      entry, no NOT_COVERED mention, nothing, unlike its immediate
 *      siblings `pipeline_get`/`pipeline_list` just above. Closed here: new
 *      `violationsForRestPipelineJob` (id/name/stage/status/duration/
 *      web_url — every field `pipeline-jobs.cjs`'s own `shapeJob()`
 *      destructures) and a new `rest-pipeline-jobs` CONTRACT_POINTS entry,
 *      discovering a real pipeline then a real job off it, never a
 *      hardcoded id, same as every other point in this file.
 *
 *   2. THE SWEEP (this Task's own scope item 2 — its own first real
 *      output, reported in full in this Task's own report/MR thread, not
 *      restated here). Every `tooling/mcp-gitlab/**\/*.cjs` file making a
 *      REST GET read call (`client.rest({method:'GET',...})`,
 *      `restPaginated(...)` or `fetchAllPages(...)`) was checked against
 *      whether its own basename appears anywhere in THIS file's text —
 *      mechanized as the new `scripts/check-contract-coverage.cjs` (see
 *      that script's own header for the full method and why it checks
 *      THIS DIRECTION, tool-file-named-in-contract-check rather than the
 *      reverse). Exactly TWO files came back with zero mentions:
 *      `pipeline-jobs.cjs` (item 1 above) and `tools/sibling-issue-create.
 *      cjs` (#322, entirely unrelated to #326 — landed with no
 *      contract-check mention of its own either). Classified, not left
 *      silent:
 *        - `sibling-issue-create.cjs`'s `GET /projects/:targetPath` reads
 *          `id`/`path_with_namespace` off the SAME REST endpoint
 *          `rest-project` already checks (`/projects/:id`, on a different
 *          — target, not this — project id/path) — a strict SUBSET of
 *          `violationsForRestProject`'s own checks (it does not read
 *          `default_branch`), the identical "discoverability only, no new
 *          field, correctly no NEW assertion function needed" shape
 *          REWORK #289 R3's own FINAL RE-DERIVATION already carved out for
 *          five other files. NOT independently probed live against a
 *          second, foreign project by `rest-project`'s own contract point
 *          — doing so would need this script to already know a second
 *          project to read, which it does not, and inventing one would
 *          widen this script's own "no mutation, ever" scope in a
 *          different direction than this Task's own text asked for.
 *        - `sibling-issue-create.cjs`'s `GET /projects/:id/issues/:iid`
 *          reads `web_url` — genuinely NOT checked before this Task; fixed
 *          directly (`violationsForRestIssue`'s own header, "TASK #329").
 *          `milestone-items.cjs`'s own `shapeItem()` reads the identical
 *          field off the identical endpoint, independently — the SAME fix
 *          covers both, one real gap, two production readers.
 *      Neither file needed a NEW CONTRACT_POINTS entry of its own — both
 *      read shapes/fields an EXISTING entry already checks (rest-project,
 *      rest-issue) once the one real field gap above was closed — so both
 *      are now accounted for by this file's own text naming them here,
 *      which is also what makes `check-contract-coverage.cjs` treat them
 *      as covered (see that script's own "RIGHT side" definition).
 *
 *   3. A STUB FILE NAMED NOWHERE. `tests/mcp-gitlab-label-events.test.sh`
 *      (added after #289's original twelve-file sweep, for the dedicated
 *      `label_events` tool) stubs BOTH `GET .../issues/:iid/
 *      resource_label_events` and `GET .../merge_requests/:iid/
 *      resource_label_events` — neither the file itself nor the
 *      merge_request variant was ever named in NOT_COVERED (only the OLDER,
 *      narrower issues-only stub inside `misc.test.sh` was). Added to
 *      NOT_COVERED below — genuinely no assertion function exists for this
 *      shape (the raw event feed, never mined — same "no mutation, ever"
 *      reasoning already covers a read-only feed with nothing this script
 *      would gain by probing it: `label_events` never writes, but there is
 *      also no live vocabulary risk here worth the added live call, the
 *      same judgment call already made for `resource_label_events` under
 *      `misc.test.sh`).
 *
 *   4. A SECOND BLIND SPOT IN THIS FILE'S OWN WRITTEN DERIVATION METHOD
 *      (TASK #294's own steps a/b, informational — `check-contract-
 *      coverage.cjs` supersedes it for THIS question going forward, so
 *      this is a record of why the manual method missed what it missed,
 *      not a call to re-run it). Step (a) greps for `\.rest(\|\.graphql(`;
 *      step (b) extends that to `fetchAllPages(` (`tools/lib/mr-support.
 *      cjs`'s own pagination helper). Neither step ever mentions
 *      `restPaginated()` — `gitlab.cjs`'s OWN, separate pagination helper
 *      (#327), which `fetchAllPages()` itself is built on but which SIX
 *      files call directly: `label-events.cjs`, `milestone-items.cjs`,
 *      `milestone-list.cjs`, `pipeline-jobs.cjs`, `pipeline-list.cjs`,
 *      `variable-list.cjs`. Five of the six happen to already be named in
 *      this file's text regardless (their own endpoints were derived and
 *      pointed correctly, by hand, at some point after #327 shipped) —
 *      only `pipeline-jobs.cjs` (item 1 above) had NOTHING, which is
 *      exactly how the named gap survived a written method that would, on
 *      paper, have looked total. `check-contract-coverage.cjs` recognizes
 *      `restPaginated(` directly, structurally, rather than inheriting
 *      this same blind spot a third time.
 *
 *   5. THE MECHANICAL CHECK ITSELF (this Task's own scope item 3):
 *      `scripts/check-contract-coverage.cjs`, wired into `.gitlab-ci.yml`
 *      on every MR pipeline (`check-contract-coverage`) alongside its own
 *      table-driven oracle (`check-contract-coverage-test`) — see that
 *      script's own header for the full design, and this Task's own report
 *      for why it compares real call sites against this file's real text
 *      rather than reproducing the "two lists, neither examined" shape
 *      this Task's own dispatch named as the trap to avoid.
 *
 * TASK #338 — #329's own fourth zone (a numbered TASK/REWORK derivation
 * section) correctly kept 17 real REST-GET-reading files from false-
 * flagging as uncovered, but `check-contract-coverage.cjs`'s summary line
 * gave them the SAME confidence as the 18 backed by a real assertion —
 * this Task's own scope item 1 is that script's problem, not this one's;
 * item 2 is HERE: convert as many of the 17 as genuinely feasible into a
 * real, structural zone (an existing assertion's own JSDoc naming the new
 * reader, a new CONTRACT_POINTS entry, or an existing NOT_COVERED/
 * NO_GITLAB_FAKE_TO_COMPARE entry naming the new reader), and report why
 * for whichever cannot.
 *
 *   1. SIX OF THE SEVENTEEN WERE ALREADY A SUBSET OF SOMETHING REAL, AND ONE
 *      MORE (`mr-get.cjs`) SHARES THE SAME LIVE-CHECKED ENDPOINT FOR A
 *      DIFFERENT, HONEST REASON — the prose zone was hiding a TRUTH, not
 *      standing in for a missing one, but not the identical truth for all
 *      seven (see the `mr-get.cjs` correction below). Six already carried
 *      their OWN "this read is a subset of <point>'s own checked fields"
 *      pointer comment — the fact was correct, it simply never got
 *      mirrored into THIS file's own structural zones, which is the only
 *      place `check-contract-coverage.cjs` is willing to look (REWORK #329
 *      R1's own reasoning about not trusting a tool file's own claim,
 *      applied here to confirm each claim independently before repeating
 *      it). Added, by basename, to the JSDoc of the assertion function
 *      each one is a genuine subset of: `branch-create.cjs` (rest-project —
 *      `default_branch`), `milestone-close.cjs` (rest-issue —
 *      `iid`/`title`/`state`, read off `/milestones/:id/issues`, the same
 *      fields on the same issue resource), `mr-thread-reply.cjs` and
 *      `server.cjs`'s own `resolveThreadAuthorRoleContext` (rest-mr-
 *      discussions — `notes[].body` and `notes[].author.username`
 *      respectively, off the single-discussion-by-id endpoint, the same
 *      resource shape as the discussion-list entries this point already
 *      checks), and `milestone-create.cjs`/`milestone-rename.cjs` (rest-
 *      milestone — `id`/`iid`/`title`/`state`, read back through
 *      gitlab.cjs's own generic write-verify refetch, but the EXTRACT
 *      function is this file's own — genuinely a reader, not merely a
 *      mutation echo).
 *
 *      `mr-get.cjs` is NOT one of the six — CORRECTED, REWORK #338 R1 (MR
 *      !380 review, Critical finding): this item originally filed it
 *      alongside the six as "a genuine subset", which is false. `mr-
 *      get.cjs`'s handler forwards the ENTIRE unfiltered `GET /projects/
 *      :id/merge_requests/:iid` response to its own caller — no
 *      destructuring at all (`tools/mr-get.cjs`, `JSON.stringify(
 *      res.json)`) — so its own caller sees every field this endpoint
 *      returns: a SUPERSET of what `violationsForRestMergeRequest` checks,
 *      never a subset. What justifies keeping its mention on that same
 *      assertion's own JSDoc is a DIFFERENT, honest fact, not the "subset"
 *      one: the `rest-merge-request` contract point's own `run()` already
 *      fetches this IDENTICAL full response as its own `evidence` before
 *      asserting only the fields listed there — so the endpoint mr-get.cjs
 *      reads is exercised live, end to end, on every run, regardless of
 *      subset-or-superset framing. Only the fields BEYOND that checked
 *      subset stay unverified — disclosed, not hidden; see
 *      `violationsForRestMergeRequest`'s own JSDoc, corrected the same way.
 *
 *   2. ONE WAS A GENUINE, PREVIOUSLY UNNOTICED GAP, NOW CLOSED LIVE.
 *      `server.cjs`'s own `resolveThreadAuthorRoleContext` (#335) also
 *      calls `GET /user` (`whoami`) to learn the calling identity's own
 *      username — a DIFFERENT endpoint, never checked by anything. Closed
 *      with a genuinely new twelfth contract point, `rest-whoami`
 *      (`violationsForRestWhoami`, below) — the simplest point in this
 *      file: no discovery walk needed at all (an authenticated token
 *      always resolves an identity), checks only the one field production
 *      code actually reads. Its own stand-in fake already existed and was
 *      previously MISCLASSIFIED: `tests/mcp-gitlab-server.test.sh` gained
 *      its own loopback GitLab-shaped fixture at #335 (`GET /api/v4/user`
 *      and `GET .../discussions/:id`, both real, both HTTP) to prove
 *      `mr_thread_resolve`'s own-thread-authorship narrowing end to end —
 *      but this file's NO_GITLAB_FAKE_TO_COMPARE array still listed it as
 *      carrying "no HTTP fake, no network, no token" (a claim that WAS
 *      true when #329 wrote it, and went stale the moment #335 landed
 *      without anyone re-checking this file's own text against it — the
 *      exact "a marked section can go stale, not merely lie" residual
 *      #329's own Reviewer already named as out of scope, reproduced here
 *      for real rather than hypothetically). Verified: `grep -c
 *      "createServer(" tests/mcp-gitlab-server.test.sh` now returns 1, not
 *      0. Fixed by REMOVING `tests/mcp-gitlab-server.test.sh` from
 *      NO_GITLAB_FAKE_TO_COMPARE (two entries remain: permissions, policy —
 *      genuinely still pure local-logic, re-verified the same way) and
 *      letting `rest-whoami`'s own `standsFor` name that file's own
 *      thread-fixture directly, alongside a `server.cjs` mention added to
 *      rest-mr-discussions's own JSDoc for the discussion-GET half (item 1
 *      above).
 *
 *   3. THE REMAINING NINE WERE GENUINELY NOT FEASIBLE AS A NEW LIVE
 *      ASSERTION — not "not attempted", each checked and reported:
 *      `job-log.cjs` destructures NOTHING off its own response (`res.text`,
 *      a raw trace body — REWORK
 *      #294 R2's own prior finding, re-confirmed); `labels.cjs`/
 *      `branch-compare.cjs`/`label-events.cjs`/`tag-create.cjs`/
 *      `release-create.cjs`/`variable-get.cjs`/`variable-list.cjs`/
 *      `variable-set.cjs` each read an endpoint a NOT_COVERED entry
 *      ALREADY excludes for a real, stated reason (mutation-only surface,
 *      or — for the three `variable-*.cjs` tools — a Maintainer+ role floor
 *      this script's own token is not guaranteed to hold, `tests/mcp-
 *      gitlab-missing-ops.test.sh`'s own entry) — genuinely nothing for a
 *      NEW CONTRACT_POINTS entry to add here, since the fake this class of
 *      endpoint would be checked against does not exist and building a
 *      live probe against a role-gated CI/CD-variable endpoint is the
 *      wrong kind of value to go near regardless (that entry's own text,
 *      unchanged). Each of these basenames is instead added directly to
 *      the SAME NOT_COVERED entry that already excludes its endpoint — an
 *      honest move from the prose zone into the explicit-exclusion zone,
 *      not a new exclusion invented for this Task.
 *
 *      `notes.cjs` is NOT one of the nine — CORRECTED, REWORK #338 R1 (MR
 *      !380 review, Major finding): this item originally filed it here on
 *      the claim that `listNotes()` "reads only `.body`", already excluded
 *      by `tests/mcp-gitlab-report.test.sh`'s own NOT_COVERED entry — that
 *      claim was false. `comment-update.cjs` matches its target note by
 *      `.id` (`notes.find((n) => n.id === noteId)`), every `report-*.cjs`
 *      tool built on `listNotes()` (`report-append-dispatch.cjs`, `report-
 *      finalize.cjs`, `report-get.cjs`, `report-open.cjs`, `report-patch-
 *      dispatch.cjs`) targets the note it updates by `found.note.id`, and
 *      `comments-list.cjs` additionally reads `.author.username`/
 *      `.created_at`. None of those four fields is a write-verify-echo
 *      concern the way BODY CONTENT matching is (the actual, narrower
 *      reason `.body` alone stays excluded here) — reading an EXISTING
 *      note's `id`/`author.username`/`created_at` off a read-only GET is
 *      exactly the same live, no-mutation shape/vocabulary check every
 *      other contract point in this file already performs (rest-issue,
 *      rest-merge-request, ...). Given a genuine new live contract point
 *      instead, `rest-note` (`violationsForRestNote`, below), rather than
 *      staying folded into a NOT_COVERED entry whose stated reason never
 *      covered three of the four fields its own reader actually consumes.
 *      `tests/mcp-gitlab-report.test.sh`'s own NOT_COVERED entry is
 *      narrowed to name only the two mutations it still excludes (POST
 *      create, PUT update) — see that entry's own text, corrected the same
 *      way.
 *
 *   4. WHAT THE PROSE ZONE MEANS NOW (this Task's own scope item 3). A
 *      SHRINKING BACKLOG, not a permanent category: `check-contract-
 *      coverage.cjs` now reports its own size on every run (that script's
 *      own header, "PROSE ZONE POLICY"), and this Task shrinks it from
 *      seventeen files to zero — every one of the seventeen now has a real
 *      structural home (assertion, contract point, or explicit exclusion).
 *      The fourth zone itself is NOT removed from `check-contract-
 *      coverage.cjs`: the "REWORK #294 R2" paragraph above (and this
 *      Task's own section here) stay as real, load-bearing derivation
 *      history — deleting them would not make the underlying investigation
 *      any less true, only harder to find — but the guard's own prose-
 *      backed COUNT going forward is the signal: zero means every claim of
 *      coverage in this file currently rests on something structural a
 *      human can check directly (a real function, a real array entry), a
 *      nonzero count on a future run means a newly-landed file's real
 *      backing (if any exists) was never migrated out of prose, and should
 *      be closed the same way this Task closed these seventeen — read the
 *      call site, confirm the fields, add ONE truthful mention in the
 *      right structural zone — not left standing as an unverified balance.
 *
 * TASK #403 — the #286 defect class found a THIRD time, this time outside
 * this file's own coverage set entirely. `tooling/milestone-reconcile-
 * adoption.sh` (and its sibling `tooling/milestone-reconcile.sh`) hand-build
 * GraphQL `issues(milestoneTitle: ..., types: [TASK]) { nodes { iid state } }`
 * and parse the response with a bare grep/sed — never through
 * `tooling/mcp-gitlab/work-items.cjs`, so `violationsForWorkItemsResponse`'s
 * own OPEN/CLOSED check (the DIFFERENT `WorkItemState` enum) never applied
 * to it. The live instance answers `Project.issues[].state` lowercase
 * (`IssueState`: opened/closed/locked — REST's own vocabulary), while
 * `milestone-reconcile-adoption.sh`'s own regex demanded uppercase — zero
 * matches, an empty classified set, and a printed `OK` having read no Task
 * at all (Task #403's own live measurement). This is also why this file's
 * OWN scope note near the top ("its coverage set is tests/mcp-gitlab-
 * *.test.sh") was itself part of the gap: NEITHER of these two shell
 * scripts is exercised by any `tests/mcp-gitlab-*.test.sh` fake — they talk
 * to GraphQL directly, bypassing the MCP server this file's coverage set
 * was scoped to, the same way `rest-pagination-headers` (TASK #343) already
 * had to reach past that scope for `milestone-reconcile.sh`'s own pagination
 * reading. Closed here with a genuine new live contract point,
 * `graphql-issues-milestone-state` (`violationsForGraphqlIssuesMilestoneState`
 * above) — not a NOT_COVERED entry, because unlike a mutation endpoint this
 * one is a plain read this script can check live with zero risk of writing
 * anything.
 *
 * USAGE
 *   node scripts/contract-check.cjs --self-test-only
 *   node scripts/contract-check.cjs --host <base-url> --project <full-path>
 *
 *   --host      GitLab base URL, no trailing /api. Default
 *               http://localhost:8929. From inside a CI job container the
 *               same instance is reachable as http://gitlab:8929 (recorded
 *               fact, project_params.md §9's PRIVATE_API_V4_URL_OVERRIDE) —
 *               the CI job passes that explicitly, this script never
 *               guesses a container-internal host on its own.
 *   --project   full path, not url-encoded, not the numeric id. Default
 *               kekrop-lab/agent-core/instructions.
 *   --self-test-only  run only the offline regression-lock cases; makes no
 *               network call at all, needs no token.
 *
 *   GITLAB_TOKEN — required unless --self-test-only. A PAT with at least
 *   read_api scope on the target project. Sent as the PRIVATE-TOKEN header,
 *   the same convention tooling/merge-gate-legs.sh already uses for this
 *   project's own read-only reporting scripts. Never pass it on the
 *   command line — export it, or inline it in front of the call
 *   (field-notes.md §7).
 *
 * EXIT CODE: 0 when the self-test passes AND (in live mode) every live
 * contract point is clean. Non-zero when the self-test itself is broken
 * (network never attempted), when a live contract point disagrees in
 * shape or vocabulary, or when a live call fails outright (bad host, bad
 * token, project not found).
 *
 * Node built-ins only (http/https) — no npm dependency, so the CI job
 * needs nothing beyond `apk add --no-cache nodejs`, the same alpine:3.20
 * base every other verify/publish job in this repository already uses.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

// ---------------------------------------------------------------------------
// Assertion functions — pure, JSON in, array of violation strings out.
// Each is exercised twice: once offline by SELF_TEST_CASES, once live by
// the matching CONTRACT_POINTS entry. Never duplicated between the two.
// ---------------------------------------------------------------------------

function isNonEmptyString(v) {
  return typeof v === 'string' && v.length > 0;
}

// GraphQL `MergeRequest.mergeabilityChecks` (agent-core Task #630, child of
// Issue #628) — the shape and value vocabulary Task #629 measured LIVE
// against this instance (its own comment on Issue #628), never guessed from
// GitLab's developer docs, which got the identifier casing wrong
// (`ci_must_pass` — the docs' own lower snake case — vs. this host's real
// `CI_MUST_PASS`, the exact #286 defect class). Identifiers are an OPEN
// vocabulary (18 measured, more may exist) — this only checks the SHAPE
// (non-empty, UPPER_SNAKE_CASE) never a closed enumeration of names.
// Statuses are a CLOSED, 5-value vocabulary, measured directly:
// SUCCESS/CHECKING/FAILED/INACTIVE/WARNING — an unrecognized status is a
// contract violation, not silently accepted. `mr-merge-checks.cjs`'s own
// tools/lib/mergeability-checks.cjs reads this identical field/shape.
const MERGEABILITY_CHECK_IDENTIFIER_RE = /^[A-Z][A-Z0-9_]*$/;
const MERGEABILITY_CHECK_STATUS_VALUES = ['SUCCESS', 'CHECKING', 'FAILED', 'INACTIVE', 'WARNING'];

/** GraphQL `MergeRequest.mergeabilityChecks` — tests/mcp-gitlab-merge.test.sh's own mr_merge_checks stub stands in for this (its GraphQL endpoint). */
function violationsForMergeabilityChecks(body) {
  const checks = body && body.data && body.data.project && body.data.project.mergeRequest && body.data.project.mergeRequest.mergeabilityChecks;
  if (!Array.isArray(checks)) {
    return ['mergeabilityChecks: missing .data.project.mergeRequest.mergeabilityChecks array'];
  }
  const out = [];
  for (const c of checks) {
    if (!c || typeof c.identifier !== 'string' || !MERGEABILITY_CHECK_IDENTIFIER_RE.test(c.identifier)) {
      out.push(`mergeabilityChecks: entry with bad identifier shape (expected UPPER_SNAKE_CASE): ${JSON.stringify(c)}`);
    }
    if (!c || !MERGEABILITY_CHECK_STATUS_VALUES.includes(c.status)) {
      out.push(
        `mergeabilityChecks: entry with unrecognized status (expected one of ${JSON.stringify(MERGEABILITY_CHECK_STATUS_VALUES)}): ${JSON.stringify(c)}`,
      );
    }
  }
  return out;
}

// `comment_post` command-only create response (agent-core Task #678, the
// follow-up of #676) — MEASURED live against this instance (GitLab CE,
// localhost:8929, 2026-10-01; Task #678's own comments 44019 and 44021): a
// create-note POST whose body is a quick action and nothing else answers HTTP
// 202 Accepted with a JSON object {commands_changes: object (EMPTY when the
// command could not apply), summary: array of strings} and NO `id`/`body`/
// `note` key, so no note exists. The tool surfaces that as {noteCreated:
// false, statusCode, responseBody} (responseBody = the raw text).
// SELF-TEST-ONLY BY DESIGN: reproducing it live needs a POST, and this
// script's own "No mutation, ever" rule (header) forbids one against the real
// tracker — even a /subscribe-then-restore round trip would post to a real
// item and flip its subscription state on every run. The measured shape is
// therefore locked offline only, like every other mutation response here.
/** comment_post's {noteCreated:false,...} result — tests/mcp-gitlab-report.test.sh's own comment_post no-id stub stands in for this (a mutation, so named in NOT_COVERED, never live). */
function violationsForCommentPostCommandOnly(result) {
  if (!result || typeof result !== 'object') return ['comment-post-command-only: result is not an object'];
  const out = [];
  if (result.noteCreated !== false) out.push(`comment-post-command-only: noteCreated must be exactly false, got ${JSON.stringify(result.noteCreated)}`);
  if (result.statusCode !== 202) out.push(`comment-post-command-only: statusCode must be 202 (Accepted), got ${JSON.stringify(result.statusCode)}`);
  if (typeof result.responseBody !== 'string') {
    out.push('comment-post-command-only: responseBody must be the raw response text (a string)');
    return out;
  }
  let parsed;
  try { parsed = JSON.parse(result.responseBody); } catch (e) {
    return out.concat(`comment-post-command-only: responseBody is not JSON: ${e.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return out.concat('comment-post-command-only: responseBody must be a JSON object');
  }
  if (!parsed.commands_changes || typeof parsed.commands_changes !== 'object' || Array.isArray(parsed.commands_changes)) {
    out.push(`comment-post-command-only: commands_changes must be an object (empty when the command could not apply), got ${JSON.stringify(parsed.commands_changes)}`);
  }
  if (!Array.isArray(parsed.summary) || !parsed.summary.every((x) => typeof x === 'string')) {
    out.push(`comment-post-command-only: summary must be an array of strings, got ${JSON.stringify(parsed.summary)}`);
  }
  for (const k of ['id', 'body', 'note']) {
    if (Object.prototype.hasOwnProperty.call(parsed, k)) out.push(`comment-post-command-only: unexpected "${k}" key — a command-only create carries no note, the noteCreated:false branch would be wrong`);
  }
  return out;
}

// GraphQL `project.issue(iid).timelogs` + time_stats (agent-core Task #675,
// child of Issue #671) — the shape tools/lib/time-tracking.cjs's
// TIME_TRACKING_QUERY reads, measured live against this instance (GitLab
// 19.2.0 CE) when the Task was written: timeEstimate/totalTimeSpent are Int
// seconds; Timelog.timeSpent is an Int and NEGATIVE for a subtraction;
// Timelog.id is a "gid://gitlab/Timelog/<n>" gid (the tool derives the numeric
// id from it); summary/user/note are nullable; the connection's count is an
// Int while totalSpentTime is a STRING of digits (sic) — the very
// REST/GraphQL/string-vs-number vocabulary class of #286.
const TIMELOG_GID_RE = /^gid:\/\/gitlab\/Timelog\/[1-9][0-9]*$/;

/** GraphQL `Issue.timelogs`/time_stats — tests/mcp-gitlab-time-tracking.test.sh's own stub server (its /api/graphql read handler) stands in for this. */
function violationsForGraphqlTimeTracking(body) {
  const issue = body && body.data && body.data.project && body.data.project.issue;
  if (!issue) return ['graphql-time-tracking: missing .data.project.issue'];
  const out = [];
  if (typeof issue.id !== 'string' || !/^gid:\/\/gitlab\/Issue\/[1-9][0-9]*$/.test(issue.id)) {
    out.push(`graphql-time-tracking: issue.id must be a "gid://gitlab/Issue/<n>" gid, got ${JSON.stringify(issue.id)}`);
  }
  if (typeof issue.iid !== 'string' || !/^[1-9][0-9]*$/.test(issue.iid)) {
    out.push(`graphql-time-tracking: issue.iid must be a numeric STRING (the tool does Number(issue.iid)), got ${JSON.stringify(issue.iid)}`);
  }
  for (const f of ['timeEstimate', 'totalTimeSpent']) {
    if (!Number.isInteger(issue[f])) out.push(`graphql-time-tracking: issue.${f} must be an integer (seconds), got ${JSON.stringify(issue[f])}`);
  }
  const conn = issue.timelogs;
  if (!conn || !Array.isArray(conn.nodes)) {
    out.push('graphql-time-tracking: missing issue.timelogs.nodes array');
    return out;
  }
  if (!conn.pageInfo || typeof conn.pageInfo.hasNextPage !== 'boolean') {
    out.push('graphql-time-tracking: issue.timelogs.pageInfo.hasNextPage must be a boolean (the tool paginates on it)');
  } else if (conn.pageInfo.endCursor !== null && typeof conn.pageInfo.endCursor !== 'string') {
    out.push(`graphql-time-tracking: pageInfo.endCursor must be a string or null, got ${JSON.stringify(conn.pageInfo.endCursor)}`);
  }
  for (const n of conn.nodes) {
    if (!n || typeof n.id !== 'string' || !TIMELOG_GID_RE.test(n.id)) {
      out.push(`graphql-time-tracking: timelog id must be a "gid://gitlab/Timelog/<n>" gid, got ${JSON.stringify(n && n.id)}`);
    }
    if (!n || !Number.isInteger(n.timeSpent)) {
      out.push(`graphql-time-tracking: timelog timeSpent must be an integer (signed seconds), got ${JSON.stringify(n && n.timeSpent)}`);
    }
    if (!n || typeof n.spentAt !== 'string' || n.spentAt === '') {
      out.push(`graphql-time-tracking: timelog spentAt must be a non-empty string, got ${JSON.stringify(n && n.spentAt)}`);
    }
    if (n && n.summary !== null && typeof n.summary !== 'string') {
      out.push(`graphql-time-tracking: timelog summary must be a string or null, got ${JSON.stringify(n.summary)}`);
    }
    if (n && n.user !== null && !(n.user && typeof n.user.username === 'string')) {
      out.push(`graphql-time-tracking: timelog user must be null or {username: string}, got ${JSON.stringify(n.user)}`);
    }
    if (n && n.note !== null && !(n.note && typeof n.note.id === 'string')) {
      out.push(`graphql-time-tracking: timelog note must be null or {id: string}, got ${JSON.stringify(n.note)}`);
    }
  }
  return out;
}

/** GraphQL `workItemTypes` — tests/mcp-gitlab-status.test.sh's TYPE_GIDS and tests/mcp-gitlab-work-items.test.sh's own workItemTypes stub both stand in for this. */
function violationsForWorkItemTypesResponse(body) {
  const nodes = body && body.data && body.data.project && body.data.project.workItemTypes && body.data.project.workItemTypes.nodes;
  if (!Array.isArray(nodes)) return ['workItemTypes: missing .data.project.workItemTypes.nodes array'];
  const out = [];
  for (const n of nodes) {
    if (!n || typeof n.id !== 'string' || !/^gid:\/\/gitlab\/WorkItems::Type\//.test(n.id)) {
      out.push(`workItemTypes: node with bad id shape: ${JSON.stringify(n)}`);
    }
    if (!n || !isNonEmptyString(n.name)) {
      out.push(`workItemTypes: node with bad/empty name: ${JSON.stringify(n)}`);
    }
  }
  const names = nodes.filter((n) => n && typeof n.name === 'string').map((n) => n.name);
  if (!names.includes('Issue')) out.push(`workItemTypes: vocabulary — no node named "Issue" found among ${JSON.stringify(names)}`);
  if (!names.includes('Task')) out.push(`workItemTypes: vocabulary — no node named "Task" found among ${JSON.stringify(names)}`);
  return out;
}

// The exact strings production code branches on via `===` against
// node.workItemType.name (item-close.cjs, item-reopen.cjs,
// status-transition.cjs, handoff-signal.cjs, handoff-accept.cjs,
// work-item-update.cjs, work-item-create.cjs, work-item-migrate-legacy.cjs).
// This project's own REST issues list (the discovery call every live
// contract point below uses) only ever returns Issue/Task work items — this
// project's tracker never creates an Incident/Ticket/Epic — so restricting
// the live vocabulary to exactly these two, rather than "any non-empty
// string", is a live-verified fact about this project, not a guess (see
// this Task's own live workItemTypes probe: project 3 also HAS Incident and
// Ticket types provisioned by GitLab CE itself, but this tracker's own
// items are never one).
const WORK_ITEM_TYPE_NAME_VOCAB = ['Task', 'Issue'];

/** Shared by a top-level node's own workItemType and a hierarchy child/parent ref's — same field, same vocabulary, same production-code exact-match risk. */
function violationsForWorkItemTypeName(typeName, label) {
  if (!isNonEmptyString(typeName) || !WORK_ITEM_TYPE_NAME_VOCAB.includes(typeName)) {
    return [
      `${label}: workItemType.name vocabulary mismatch — got ${JSON.stringify(typeName)}, want exactly ` +
        `${WORK_ITEM_TYPE_NAME_VOCAB.map((v) => `"${v}"`).join(' or ')} (production code branches on this via === in ` +
        `item-close.cjs, item-reopen.cjs, status-transition.cjs, handoff-signal.cjs, handoff-accept.cjs, ` +
        `work-item-update.cjs, work-item-create.cjs, work-item-migrate-legacy.cjs)`,
    ];
  }
  return [];
}

/** GraphQL Milestone.state — REST AND GraphQL both use active/closed (see violationsForRestMilestone's own comment); no OPEN/CLOSED split here, unlike WorkItem.state. */
function violationsForMilestoneRef(m) {
  const out = [];
  if (!m || typeof m.id !== 'string' || !/^gid:\/\/gitlab\/Milestone\/\d+$/.test(m.id)) {
    out.push(`workItems: milestone widget present but milestone.id has bad gid shape: ${JSON.stringify(m && m.id)}`);
  }
  if (!m || typeof m.iid !== 'string' || !/^\d+$/.test(m.iid)) {
    out.push(`workItems: milestone widget present but milestone.iid has bad shape (must be a numeric STRING, not a number — live-verified on #289 itself: "45"): ${JSON.stringify(m && m.iid)}`);
  }
  if (!m || typeof m.title !== 'string') out.push('workItems: milestone widget present but milestone.title missing');
  if (!m || typeof m.state !== 'string' || (m.state !== 'active' && m.state !== 'closed')) {
    out.push(`workItems: milestone widget present but milestone.state vocabulary mismatch — got ${JSON.stringify(m && m.state)}, want exactly "active" or "closed"`);
  }
  return out;
}

/**
 * GraphQL `workItems(iids: ...)` — the #286 contract point. Every
 * tests/mcp-gitlab-*.test.sh file that stubs this query (status,
 * work-items, legacy) stands in for this shape. Checks every field
 * WORK_ITEM_QUERY (tooling/mcp-gitlab/work-items.cjs) requests and
 * parseWidgets()/shapeWorkItem() actually reads: state, workItemType.name,
 * description, labels, milestone AND hierarchy (parent/children) — not
 * state alone (rework #289 r1: the first cut checked state exhaustively
 * but left workItemType.name, milestone and hierarchy unchecked, the same
 * defect class as #286 one field over).
 */
function violationsForWorkItemsResponse(body) {
  const nodes = body && body.data && body.data.project && body.data.project.workItems && body.data.project.workItems.nodes;
  if (!Array.isArray(nodes)) return ['workItems: missing .data.project.workItems.nodes array'];
  const out = [];
  for (const n of nodes) {
    if (!n || typeof n.id !== 'string' || !/^gid:\/\/gitlab\/WorkItem\/\d+$/.test(n.id)) {
      out.push(`workItems: bad id shape: ${JSON.stringify(n && n.id)}`);
    }
    if (!n || typeof n.iid !== 'string' || !/^\d+$/.test(n.iid)) {
      out.push(`workItems: bad iid shape (must be a numeric STRING, not a number): ${JSON.stringify(n && n.iid)}`);
    }
    if (!n || typeof n.title !== 'string') {
      out.push(`workItems: missing title`);
    }
    if (!n || typeof n.state !== 'string' || (n.state !== 'OPEN' && n.state !== 'CLOSED')) {
      out.push(
        `workItems: state vocabulary mismatch — got ${JSON.stringify(n && n.state)}, want exactly "OPEN" or ` +
          `"CLOSED" (GraphQL WorkItemState enum, never REST's opened/closed — this is the #286 defect class)`,
      );
    }
    const typeName = n && n.workItemType && n.workItemType.name;
    out.push(...violationsForWorkItemTypeName(typeName, 'workItems'));
    const widgets = n && Array.isArray(n.widgets) ? n.widgets : null;
    if (!widgets) {
      out.push('workItems: missing widgets array');
      continue;
    }
    // rework #289 r1's own new divergence experiment (independent of the
    // three MR !312 threads): the ORIGINAL check (and the first cut of this
    // rework) checked only that a widget carries the "description" key,
    // never the VALUE's own type — a number/boolean/array value passed with
    // zero violations. Production code's own tolerance
    // (`typeof description === 'string' ? parseDescriptionLegacyTolerant(description) : null`,
    // work-items.cjs shapeWorkItem()) only ever treats string-or-null as
    // meaningful; anything else silently becomes a `null` description
    // rather than surfacing the shape break. Caught here now, named in this
    // Task's own report rather than left silent.
    const descriptionWidget = widgets.find((w) => w && Object.prototype.hasOwnProperty.call(w, 'description'));
    if (!descriptionWidget) {
      out.push('workItems: no widget carries a "description" key (WorkItemWidgetDescription)');
    } else if (descriptionWidget.description !== null && typeof descriptionWidget.description !== 'string') {
      out.push(`workItems: description widget value is neither a string nor null: ${JSON.stringify(descriptionWidget.description)}`);
    }
    const labelsWidget = widgets.find((w) => w && Object.prototype.hasOwnProperty.call(w, 'labels'));
    if (!labelsWidget) {
      out.push('workItems: no widget carries a "labels" key (WorkItemWidgetLabels)');
    } else {
      const labelNodes = (labelsWidget.labels && Array.isArray(labelsWidget.labels.nodes)) ? labelsWidget.labels.nodes : null;
      if (!labelNodes) {
        out.push('workItems: labels widget missing .labels.nodes array');
      } else {
        for (const l of labelNodes) {
          if (!l || typeof l.title !== 'string') out.push('workItems: label node without string title');
        }
      }
    }
    // WorkItemWidgetMilestone — parsed by parseWidgets()/shapeWorkItem() into
    // the milestone object every read tool returns. milestone: null is a
    // legitimate, common value (no milestone assigned) — only a non-null
    // milestone gets its own shape/vocabulary checked.
    const milestoneWidget = widgets.find((w) => w && Object.prototype.hasOwnProperty.call(w, 'milestone'));
    if (!milestoneWidget) {
      out.push('workItems: no widget carries a "milestone" key (WorkItemWidgetMilestone)');
    } else if (milestoneWidget.milestone !== null && milestoneWidget.milestone !== undefined) {
      out.push(...violationsForMilestoneRef(milestoneWidget.milestone));
    }
    // WorkItemWidgetHierarchy — parent AND children, both requested by the
    // SAME real query (work-items.cjs:169-173) and both parsed by
    // parseWidgets()/shapeWorkItem() into the parent/children this project's
    // read tools return. A node with hasOwnProperty('parent') OR
    // hasOwnProperty('children') is how production code itself detects this
    // widget (parseWidgets, work-items.cjs) — mirrored here rather than
    // re-deriving a different detector.
    const hierarchyWidget = widgets.find(
      (w) => w && (Object.prototype.hasOwnProperty.call(w, 'parent') || Object.prototype.hasOwnProperty.call(w, 'children')),
    );
    if (!hierarchyWidget) {
      out.push('workItems: no widget carries a "parent"/"children" key (WorkItemWidgetHierarchy)');
    } else {
      if (!hierarchyWidget.children || !Array.isArray(hierarchyWidget.children.nodes)) {
        out.push('workItems: hierarchy widget missing children.nodes array');
      } else {
        for (const c of hierarchyWidget.children.nodes) {
          if (!c || typeof c.iid !== 'string' || !/^\d+$/.test(c.iid)) out.push(`workItems: hierarchy child bad iid shape: ${JSON.stringify(c && c.iid)}`);
          if (!c || typeof c.title !== 'string') out.push('workItems: hierarchy child missing title');
          if (!c || typeof c.state !== 'string' || (c.state !== 'OPEN' && c.state !== 'CLOSED')) {
            out.push(`workItems: hierarchy child state vocabulary mismatch — got ${JSON.stringify(c && c.state)}, want exactly "OPEN" or "CLOSED"`);
          }
          out.push(...violationsForWorkItemTypeName(c && c.workItemType && c.workItemType.name, 'workItems: hierarchy child'));
        }
      }
      if (hierarchyWidget.parent !== null && hierarchyWidget.parent !== undefined) {
        const p = hierarchyWidget.parent;
        if (!p || typeof p.iid !== 'string' || !/^\d+$/.test(p.iid)) out.push(`workItems: hierarchy parent bad iid shape: ${JSON.stringify(p && p.iid)}`);
        if (!p || typeof p.title !== 'string') out.push('workItems: hierarchy parent missing title');
        // Real WORK_ITEM_QUERY does not request `state` on parent, only on
        // children (work-items.cjs:171-172) — live-verified on #289 itself
        // (its own parent, #279, came back with no `state` key at all).
        // Checking it here would be a false demand this contract point must
        // never make.
        out.push(...violationsForWorkItemTypeName(p && p.workItemType && p.workItemType.name, 'workItems: hierarchy parent'));
      }
    }
    // WorkItemWidgetAssignees (agent-core Task #582) — parsed by
    // parseWidgets()/shapeWorkItem() into the single `assignee` field
    // work_item_get now returns (GitLab CE carries at most one, never a raw
    // array — tools/lib/assignee.cjs's own "CE HAS EXACTLY ONE ASSIGNEE"
    // note). An empty `nodes` array is a legitimate, common value (item
    // genuinely unassigned) — only a non-empty list gets its own node shape
    // checked.
    const assigneesWidget = widgets.find((w) => w && Object.prototype.hasOwnProperty.call(w, 'assignees'));
    if (!assigneesWidget) {
      out.push('workItems: no widget carries an "assignees" key (WorkItemWidgetAssignees)');
    } else {
      const assigneeNodes = assigneesWidget.assignees && Array.isArray(assigneesWidget.assignees.nodes) ? assigneesWidget.assignees.nodes : null;
      if (!assigneeNodes) {
        out.push('workItems: assignees widget missing .assignees.nodes array');
      } else {
        for (const u of assigneeNodes) {
          if (!u || typeof u.id !== 'string' || !/^gid:\/\/gitlab\/User\/\d+$/.test(u.id)) {
            out.push(`workItems: assignee node bad id shape: ${JSON.stringify(u && u.id)}`);
          }
          if (!u || typeof u.username !== 'string') out.push('workItems: assignee node without string username');
        }
      }
    }
  }
  return out;
}

/**
 * GraphQL `Project.issues(...).nodes[].state` — the #403 defect class,
 * one field over from #286: `tooling/milestone-reconcile.sh` and
 * `tooling/milestone-reconcile-adoption.sh` both hand-build
 * `issues(milestoneTitle: ..., types: [TASK]) { nodes { iid state } }`
 * (see their own headers) and parse the response with a bare grep/sed —
 * neither goes through `tooling/mcp-gitlab/work-items.cjs`'s own
 * `workItems(iids:...)` query, so violationsForWorkItemsResponse above
 * (which checks the DIFFERENT `WorkItemState` enum: uppercase OPEN/CLOSED)
 * never covers this shape at all. `Project.issues` returns plain `Issue`
 * nodes, typed `state: IssueState!` — REST's own lowercase vocabulary
 * (opened/closed/locked), never WorkItemState's. #403's own incident:
 * `milestone-reconcile-adoption.sh` grepped for `"state":"(OPEN|CLOSED)"`
 * (the WRONG, uppercase vocabulary) against this exact query's real
 * response, matched zero rows, and printed `OK` having classified no Task
 * at all — see this function's own SELF_TEST_CASES entry for the
 * PROVED-CATCHES-#403 fixture, reproducing that regex's blind spot
 * byte-for-byte.
 */
function violationsForGraphqlIssuesMilestoneState(body) {
  const nodes = body && body.data && body.data.project && body.data.project.issues && body.data.project.issues.nodes;
  if (!Array.isArray(nodes)) return ['graphql-issues-milestone-state: missing .data.project.issues.nodes array'];
  const out = [];
  for (const n of nodes) {
    if (!n || typeof n.iid !== 'string' || !/^\d+$/.test(n.iid)) {
      out.push(`graphql-issues-milestone-state: bad iid shape (must be a numeric STRING, not a number): ${JSON.stringify(n && n.iid)}`);
    }
    if (!n || typeof n.state !== 'string' || (n.state !== 'opened' && n.state !== 'closed' && n.state !== 'locked')) {
      out.push(
        `graphql-issues-milestone-state: state vocabulary mismatch — got ${JSON.stringify(n && n.state)}, want ` +
          'exactly "opened", "closed" or "locked" (GraphQL IssueState enum — REST\'s own lowercase vocabulary, ' +
          'never WorkItemState\'s uppercase OPEN/CLOSED; #403: milestone-reconcile.sh and ' +
          'milestone-reconcile-adoption.sh both hand-build issues(...){iid state} and must track THIS ' +
          'vocabulary, not WorkItemState\'s)',
      );
    }
  }
  return out;
}

/**
 * REST GET /projects/:id — tests/mcp-gitlab-misc.test.sh and
 * tests/mcp-gitlab-work-items.test.sh's own `projectBase` GET stand in for
 * this. Also stands for `branch-create.cjs`'s own default-branch lookup
 * (TASK #338): a strict SUBSET of this check — it reads only
 * `default_branch`, already asserted below — never a new field, so no new
 * assertion function is needed for it.
 *
 * TASK #477 adds a THIRD consumer of the identical field:
 * `tools/lib/report-mining.cjs`'s `mineReportFields` reads
 * `default_branch` off this SAME endpoint as its fallback "from" ref for
 * diffing a Task's own branch when no MR exists (mirroring
 * `branch-create.cjs`'s own read above) — a strict SUBSET of this check,
 * same as that one, so no new assertion function or contract point is
 * needed for it either.
 */
function violationsForRestProject(obj) {
  const out = [];
  if (!obj || typeof obj.id !== 'number') out.push('project: missing/invalid numeric id');
  if (!obj || !isNonEmptyString(obj.path_with_namespace)) out.push('project: missing path_with_namespace');
  if (!obj || !isNonEmptyString(obj.default_branch)) out.push('project: missing default_branch');
  return out;
}

/**
 * REST GET /projects/:id — the SAME endpoint violationsForRestProject
 * checks above, but a DIFFERENT, non-overlapping set of fields: TASK #353's
 * project-settings-get.cjs reads the five merge-gate/branch-settings fields
 * this function checks (plus default_branch, already asserted above), never
 * id/path_with_namespace — a genuinely new reader of new fields on an
 * already-covered endpoint, per #329's own guard ("a new REST-reading tool
 * ... must carry its own contract point"), not a strict subset of an
 * existing check the way branch-create.cjs's default-branch-only lookup is
 * (see the comment immediately above).
 *
 * merge_method / squash_option vocabulary is GitLab's own PUBLICLY
 * DOCUMENTED REST API enum (Projects API, "Edit project"/"Get single
 * project") — disclosed here as such, not independently re-verified against
 * THIS instance's own live response the way e.g. REST_ISSUE_TYPE_VOCAB
 * above was (this Task's own scope note: "within this run there is nothing
 * to exercise it with beyond the offline tests" — a live contract-check run
 * against this instance is the mechanism that would catch a real divergence
 * here, exactly the way it already does for every other vocabulary check in
 * this file).
 *
 * TASK #627 adds project-settings-set.cjs, the write counterpart to
 * project-settings-get.cjs: its own before-write and after-write reads hit
 * the IDENTICAL `GET /projects/:id` endpoint and the IDENTICAL five fields
 * this function already checks — a strict reuse of this same contract
 * point, not a new reader of new fields, so no new assertion function or
 * CONTRACT_POINTS entry is needed for it (same reasoning as the
 * branch-create.cjs/report-mining.cjs note on violationsForRestProject
 * above, one function over).
 */
const PROJECT_MERGE_METHOD_VOCAB = ['merge', 'rebase_merge', 'ff'];
const PROJECT_SQUASH_OPTION_VOCAB = ['never', 'always', 'default_on', 'default_off'];

function violationsForRestProjectSettings(obj) {
  const out = [];
  if (!obj || typeof obj.merge_method !== 'string' || !PROJECT_MERGE_METHOD_VOCAB.includes(obj.merge_method)) {
    out.push(
      `project: merge_method vocabulary mismatch — got ${JSON.stringify(obj && obj.merge_method)}, ` +
        `want one of ${PROJECT_MERGE_METHOD_VOCAB.join('/')} (project-settings-get.cjs's own mergeMethod field)`,
    );
  }
  if (!obj || typeof obj.squash_option !== 'string' || !PROJECT_SQUASH_OPTION_VOCAB.includes(obj.squash_option)) {
    out.push(
      `project: squash_option vocabulary mismatch — got ${JSON.stringify(obj && obj.squash_option)}, ` +
        `want one of ${PROJECT_SQUASH_OPTION_VOCAB.join('/')} (project-settings-get.cjs's own squashOption field)`,
    );
  }
  for (const field of [
    'remove_source_branch_after_merge',
    'only_allow_merge_if_pipeline_succeeds',
    'only_allow_merge_if_all_discussions_are_resolved',
  ]) {
    if (!obj || typeof obj[field] !== 'boolean') {
      out.push(`project: ${field} must be an exact boolean — got ${JSON.stringify(obj && obj[field])} (project-settings-get.cjs reads it directly)`);
    }
  }
  if (!obj || !isNonEmptyString(obj.default_branch)) out.push('project: missing default_branch (project-settings-get.cjs\'s own defaultBranch field — same check as violationsForRestProject above, over the identical response)');
  return out;
}

/**
 * TASK #1114 — container-registry-get.cjs / container-registry-set.cjs and
 * registry-cleanup-policy-get.cjs / registry-cleanup-policy-set.cjs read two
 * more fields off the IDENTICAL GET /projects/:id response:
 * `container_registry_access_level` (always present, vocabulary
 * disabled/private/enabled) and the `container_expiration_policy` object.
 * The object is checked only when GitLab returns it (it is not guaranteed to
 * this script's read-only token's project role), and each field inside it
 * only when present, with null accepted for the unset ones — the same "a
 * field GitLab omits is reported absent, never invented" stance the getter
 * takes, so a clean instance must never read as a violation.
 */
const REGISTRY_ACCESS_LEVEL_VOCAB = ['disabled', 'private', 'enabled'];
const EXPIRATION_CADENCE_VOCAB = ['1d', '7d', '14d', '1month', '3month'];
const EXPIRATION_OLDER_THAN_VOCAB = ['7d', '14d', '30d', '90d'];
const EXPIRATION_KEEP_N_VOCAB = [1, 5, 10, 25, 50, 100];

function violationsForRestProjectRegistry(obj) {
  const out = [];
  if (!obj || !REGISTRY_ACCESS_LEVEL_VOCAB.includes(obj.container_registry_access_level)) {
    out.push(
      `project: container_registry_access_level vocabulary mismatch — got ${JSON.stringify(obj && obj.container_registry_access_level)}, ` +
        `want one of ${REGISTRY_ACCESS_LEVEL_VOCAB.join('/')} (container-registry-get.cjs's own field)`,
    );
  }
  const policy = obj ? obj.container_expiration_policy : undefined;
  if (policy === undefined || policy === null) return out;
  if (typeof policy !== 'object' || Array.isArray(policy)) {
    out.push(`project: container_expiration_policy must be an object when present — got ${JSON.stringify(policy)}`);
    return out;
  }
  const checks = [
    ['enabled', (v) => typeof v === 'boolean', 'an exact boolean'],
    ['cadence', (v) => EXPIRATION_CADENCE_VOCAB.includes(v), `one of ${EXPIRATION_CADENCE_VOCAB.join('/')}`],
    ['keep_n', (v) => EXPIRATION_KEEP_N_VOCAB.includes(v), `one of ${EXPIRATION_KEEP_N_VOCAB.join('/')}`],
    ['older_than', (v) => EXPIRATION_OLDER_THAN_VOCAB.includes(v), `one of ${EXPIRATION_OLDER_THAN_VOCAB.join('/')}`],
    ['name_regex', (v) => typeof v === 'string', 'a string'],
    ['name_regex_keep', (v) => typeof v === 'string', 'a string'],
  ];
  for (const [field, ok, want] of checks) {
    if (!Object.prototype.hasOwnProperty.call(policy, field)) continue;
    const v = policy[field];
    if (v === null && field !== 'enabled') continue; // unset, GitLab's own "absent" for these
    if (!ok(v)) {
      out.push(`project: container_expiration_policy.${field} must be ${want} or null — got ${JSON.stringify(v)} (registry-cleanup-policy-get.cjs reads it directly)`);
    }
  }
  return out;
}

// The REST issue_type/type fields carry TWO DIFFERENT vocabularies for the
// exact SAME fact, on the SAME response object — live-verified directly
// (project 3, rework #289 r2's own probe, 100 live issues sampled):
// `issue_type` is lowercase ("task"/"issue"), the older top-level `type` is
// uppercase ("TASK"/"ISSUE") — the WorkItemState/#286 pattern one field
// over, on REST this time rather than GraphQL-vs-REST. work_item_list's own
// shapeListEntry() reads `issue.issue_type || issue.type` — whichever is
// truthy wins; on this project's own live data `issue_type` is never empty,
// so the value production code actually SEES is always the lowercase one,
// but the fallback exists in the real code, so both vocabularies are
// accepted here rather than assuming only the branch this project happens
// to exercise.
const REST_ISSUE_TYPE_VOCAB = ['task', 'issue', 'TASK', 'ISSUE'];

/**
 * REST issue.milestone — {id, title, state} only, the exact three fields
 * shapeListEntry() reads. A REST milestone's own `id` is a NUMBER (unlike a
 * GraphQL widget's milestone.id, a `gid://...` STRING) — this is
 * deliberately NOT violationsForMilestoneRef, which is GraphQL-shaped and
 * would false-flag every genuine REST value.
 */
function violationsForRestIssueMilestoneRef(m) {
  const out = [];
  if (!m || typeof m.id !== 'number') out.push(`issue: milestone present but milestone.id is not a number: ${JSON.stringify(m && m.id)}`);
  if (!m || !isNonEmptyString(m.title)) out.push('issue: milestone present but milestone.title missing');
  if (!m || typeof m.state !== 'string' || (m.state !== 'active' && m.state !== 'closed')) {
    out.push(`issue: milestone present but milestone.state vocabulary mismatch — got ${JSON.stringify(m && m.state)}, want exactly "active" or "closed"`);
  }
  return out;
}

/**
 * REST GET/PUT /projects/:id/issues/:iid — every stub server's own
 * `issueMatch` handler stands in for this.
 *
 * REWORK #289 R2 (MR !312's remaining Major thread, line 341): the original
 * cut checked only iid/title/state, while work_item_list's own
 * shapeListEntry() (tooling/mcp-gitlab/work-items.cjs, ~line 455) reads
 * `labels`, `milestone.{id,title,state}` and `issue_type`/`type` off this
 * SAME response — none of which was checked, and the gap was named nowhere.
 * All four are now checked. (item-unblock.cjs's own fetchIssueState() reads
 * `state` off the identical GET response too — a second, independent
 * production reader of a field already checked, not a new one. #324's own
 * work-items.cjs `checkInternalDependsOnState()` — driving work_item_create's
 * "blocked" derivation — is a THIRD independent reader of the same `state`
 * field off the same GET response; same reasoning, still not a new field.)
 *
 * TASK #329 — `web_url` added. This Task's own sweep (mechanized by the new
 * scripts/check-contract-coverage.cjs) re-derived every REST-GET-reading
 * file's own destructured fields, the same #289 R2 method, and found
 * `web_url` read off this IDENTICAL response by TWO independent production
 * readers that were never checked here: `milestone-items.cjs`'s own
 * `shapeItem()` (`webUrl: it.web_url`, no fallback) and
 * `sibling-issue-create.cjs`'s own post-create read (`issueRes.json &&
 * issueRes.json.web_url`, defensively falling back to `null` — the fallback
 * itself is evidence the author was NOT confident this field is always
 * present, exactly the kind of unverified assumption this file exists to
 * pin down rather than leave standing). Checked the same way every other
 * `web_url` field in this file already is (`violationsForRestMergeRequest`/
 * `violationsForRestPipeline`/`violationsForRestMilestone`'s own identical
 * `isNonEmptyString` clause).
 *
 * TASK #338 — also stands for `milestone-close.cjs`'s own open-item check
 * (`GET /projects/:id/milestones/:id/issues`): a strict SUBSET of this
 * check — it reads only `iid`/`title`/`state` off each returned issue,
 * all three already asserted below, off the SAME issue resource shape
 * (a milestone's own issues list, not a new endpoint family).
 *
 * TASK #478 — `closed_at` added. `tools/lib/report-mining.cjs`'s own
 * `mineReportFields` reads it off this IDENTICAL response (alongside
 * `state`, already checked above) to resolve `report_finalize`'s own
 * `timing.closed` stamp: the item's real `closed_at` when `state ===
 * "closed"`, otherwise the tool's own clock. Only the invariant that field
 * actually depends on is checked — `closed_at` must be a non-empty string
 * whenever `state` is `"closed"` — never a stricter round-trip claim about
 * an OPENED issue's own `closed_at` (null/absent), which no production
 * reader here depends on either way.
 *
 * TASK #592 — the `milestone` field's own "absent" half now checked too,
 * not only its "present" shape (already checked below via
 * `violationsForRestIssueMilestoneRef`). `item-unschedule.cjs`'s own
 * `assertMilestoneCleared()` reads this IDENTICAL field off the PUT
 * response `wi.patchIssue` returns (same shape as this GET) after sending
 * `milestone_id: 0`, and strict-compares it against `null` — never a
 * missing key, never some other falsy sentinel. This script never sends
 * that PUT itself ("No mutation, ever", file header), so the closest live
 * check available is the identical field's "absent" vocabulary on whichever
 * issue this contract point happens to discover.
 */
function violationsForRestIssue(obj) {
  const out = [];
  if (!obj || typeof obj.iid !== 'number') out.push('issue: missing/invalid numeric iid');
  if (!obj || typeof obj.title !== 'string') out.push('issue: missing title');
  if (!obj || !isNonEmptyString(obj.web_url)) {
    out.push('issue: missing/invalid web_url (milestone-items.cjs/sibling-issue-create.cjs both read it off THIS response)');
  }
  if (!obj || typeof obj.state !== 'string' || (obj.state !== 'opened' && obj.state !== 'closed')) {
    out.push(
      `issue: state vocabulary mismatch — got ${JSON.stringify(obj && obj.state)}, want exactly "opened" or ` +
        `"closed" (REST issue state, never GraphQL's OPEN/CLOSED)`,
    );
  }
  if (obj && obj.state === 'closed' && !isNonEmptyString(obj.closed_at)) {
    out.push(
      `issue: state is "closed" but closed_at is missing/invalid: ${JSON.stringify(obj && obj.closed_at)} ` +
        '(report-mining.cjs\'s mineReportFields reads it off THIS response to stamp timing.closed)',
    );
  }
  if (!obj || !Array.isArray(obj.labels)) {
    out.push('issue: missing labels array (work_item_list\'s shapeListEntry() reads it directly off THIS response — unlike GraphQL\'s widget-nested labels)');
  } else if (obj.labels.some((l) => typeof l !== 'string')) {
    out.push('issue: labels array contains a non-string entry');
  }
  const typeValue = obj && (obj.issue_type || obj.type);
  if (!isNonEmptyString(typeValue) || !REST_ISSUE_TYPE_VOCAB.includes(typeValue)) {
    out.push(
      `issue: issue_type/type vocabulary mismatch — got issue_type=${JSON.stringify(obj && obj.issue_type)}, ` +
        `type=${JSON.stringify(obj && obj.type)} (shapeListEntry reads \`issue.issue_type || issue.type\`), want one of ` +
        `${JSON.stringify(REST_ISSUE_TYPE_VOCAB)}`,
    );
  }
  // TASK #592 — item-unschedule.cjs's own assertMilestoneCleared() reads
  // this SAME PUT-response `milestone` field (patchIssue's own res.json,
  // identical shape to this GET) after sending `milestone_id: 0`, and
  // depends on "no milestone" being represented as exactly `null` — never a
  // missing key, never some other falsy sentinel. Checked here against
  // whichever milestone value the LIVE-discovered issue actually carries
  // (present or absent), never a mutation: the "present" shape was already
  // checked above; this closes the "absent" half of the SAME field's own
  // value vocabulary, the one the documented "milestone_id: 0 clears it"
  // mechanic is judged against without this script ever sending that PUT
  // itself (file header, "No mutation, ever").
  if (!obj || !Object.prototype.hasOwnProperty.call(obj, 'milestone')) {
    out.push(
      'issue: missing milestone key entirely — work_item_list\'s shapeListEntry() and item-unschedule.cjs\'s own ' +
        'assertMilestoneCleared() both read `issue.milestone` directly off THIS response and require it present, ' +
        'null when absent, never an absent key',
    );
  } else if (obj.milestone === null) {
    // Absent, correctly represented — nothing to flag.
  } else if (typeof obj.milestone === 'object') {
    out.push(...violationsForRestIssueMilestoneRef(obj.milestone));
  } else {
    out.push(
      `issue: milestone present but neither null nor an object: ${JSON.stringify(obj.milestone)} ` +
        '(item-unschedule.cjs\'s own assertMilestoneCleared() strict-compares "absent" against exactly null)',
    );
  }
  return out;
}

/**
 * REST GET /projects/:id/merge_requests(/:iid) — tests/mcp-gitlab-mr.test.sh
 * and tests/mcp-gitlab-merge.test.sh's own `mrMatch` handlers stand in for
 * this. Checks every field this project's own mr-*.cjs tools actually read
 * off the response with a STRICT (`===`/`typeof`) comparison — not state
 * alone (rework #289 r1): `draft` (mr-create.cjs:146 `!== true`,
 * mr-merge.cjs:199/215 `=== true`/`!== false` — both exact-boolean
 * compares), `diff_refs.{base_sha,head_sha,start_sha}` (mr-thread-create.cjs
 * -> lib/mr-support.cjs buildPosition(), required truthy strings before an
 * inline discussion thread can even be positioned), and `web_url`
 * (mr-create.cjs reports it back to the caller as the created MR's address).
 *
 * REWORK #289 R2 — re-deriving coverage from mr-merge.cjs's own field reads
 * (a full leg-by-leg re-read of that module, not just the three r1 threads)
 * surfaced FOUR more fields read off this identical GET-by-iid response and
 * never checked: `title`/`description` (the closing-keyword leg, and
 * mr-update.cjs's own carry-over of whichever field a call is NOT changing),
 * `sha` (mr_merge's own sha leg — a separate top-level field from
 * diff_refs.head_sha, read independently by mr-merge.cjs), and
 * `head_pipeline.{status,id}` (mr_merge's own pipeline-green leg). All four
 * now checked; `head_pipeline: null`/absent is legitimate (no pipeline yet)
 * and is not itself a violation, mirroring the milestone-widget-null
 * precedent in violationsForWorkItemsResponse.
 *
 * CORRECTED, REWORK #289 R3 (MR !312 review, line 513): this comment and the
 * runtime violation text below both used to assert that `sha` was
 * "live-verified as its own distinct value" from diff_refs.head_sha on the
 * same MR — that claim was FALSE, not merely imprecise. Re-checked live
 * against the 30 most recent MRs on this project (opened and merged alike,
 * including this MR itself): `sha` and `diff_refs.head_sha` are EQUAL in
 * every single case observed, no exception. The check on `sha` stays —
 * mr-merge.cjs really does read it as its own field, independently of
 * diff_refs.head_sha — but the justification is now the honest one: it is
 * checked because production code reads it directly, not because it is
 * known to diverge from diff_refs.head_sha on this instance.
 *
 * TASK #317 — also checks `source_branch` (mr-merge.cjs's `isRevendorMr`
 * leg, added by #313, reads `String(mr.source_branch || '')` off this
 * identical GET-by-iid response to decide whether a re-vendor MR is
 * exempt from the review::approved/qa::passed legs) — see this file's own
 * header, "TASK #317".
 *
 * TASK #338 — also stands for `mr-get.cjs`'s own `mr_get` tool, which calls
 * this IDENTICAL `GET /projects/:id/merge_requests/:iid` endpoint.
 * CORRECTED, REWORK #338 R1 (MR !380 review, Critical finding): this used
 * to claim mr-get.cjs's own read was a SUBSET of the fields checked below —
 * false. `mr-get.cjs` returns the response UNFILTERED (`JSON.stringify(
 * res.json)`, no destructuring at all), so its own caller sees every field
 * this endpoint returns — a SUPERSET of the fields checked below, never a
 * subset. What stays true, and is the real reason no new assertion
 * function is needed: this contract point's own `run()` (below) already
 * fetches and records this IDENTICAL full response as its own `evidence`
 * before asserting only the fields listed here, so the endpoint mr-get.cjs
 * reads is exercised live on every run regardless. Only the fields BEYOND
 * this checked subset stay unverified — disclosed, not hidden: chasing an
 * exhaustive field-by-field assertion against GitLab's own full response
 * schema is out of scope here the same way it is for every other contract
 * point in this file (none asserts every field its own evidence object
 * carries, only the ones production code is proven to read).
 *
 * TASK #415 — also stands for `mr-close.cjs`'s own `mr_close` tool, which
 * calls this IDENTICAL `GET /projects/:id/merge_requests/:iid` endpoint
 * (its own read comment: "the SAME GET .../merge_requests/:iid endpoint
 * violationsForRestMergeRequest already checks (state, source_branch), no
 * new field") before deciding which of its two distinct refusals applies
 * (already merged / already closed) or proceeding to the close PUT. Its
 * own read is a SUBSET of the fields checked below — `state` alone — so no
 * new assertion function is needed, the same reasoning as the `mr-get.cjs`
 * entry directly above, just on the subset side of it rather than the
 * superset side.
 *
 * TASK #1081 — also stands for `mr-pipeline-create.cjs`'s own
 * `mr_pipeline_create` tool, which reads this IDENTICAL
 * `GET /projects/:id/merge_requests/:iid` endpoint (`state` alone, a SUBSET
 * of the fields checked below) before the one `POST .../merge_requests/:iid/pipelines`
 * that starts the pipeline, refusing a merged or closed MR first. The merge
 * gate's push-time read (`merge-gate.cjs`'s `readHeadPushedAtMs`,
 * `GET .../merge_requests/:iid/versions`, fields `head_commit_sha` and
 * `created_at`) is NOT live-checked here, disclosed: an unreadable or
 * unmatched answer degrades to "push time unknown", which keeps the gate
 * waiting as before, never refusing early. No new assertion function.
 *
 * TASK #633 — also stands for `pipeline-wait.cjs`'s own `pipeline_wait`
 * tool, which calls this IDENTICAL `GET /projects/:id/merge_requests/:iid`
 * endpoint when resolving its optional `mrIid` argument, reading
 * `head_pipeline.id` (its own `resolveHeadPipelineId()`) — a SUBSET of the
 * `head_pipeline.{status,id}` pair the REWORK #289 R2 paragraph above
 * already checks, and the identical "`head_pipeline: null`/absent is
 * legitimate, not a violation" reading that same paragraph already
 * establishes (`pipeline-wait.cjs`'s own refusal path for exactly that
 * shape). No new field, no new assertion function.
 *
 * TASK #634 — also stands for `tools/lib/pipeline-poll.cjs`'s own
 * `resolveHeadPipelineId()`, extracted from `pipeline-wait.cjs` (Task #633)
 * so `mr_merge`'s own waiting legs (`tools/lib/merge-gate.cjs`) could reuse
 * it rather than a second implementation — reads the IDENTICAL
 * `head_pipeline.id` off this SAME endpoint, the same subset as the #633
 * paragraph directly above. No new field, no new assertion function.
 */
function violationsForRestMergeRequest(obj) {
  const out = [];
  if (!obj || typeof obj.iid !== 'number') out.push('merge_request: missing/invalid numeric iid');
  const validStates = ['opened', 'closed', 'merged', 'locked'];
  if (!obj || typeof obj.state !== 'string' || !validStates.includes(obj.state)) {
    out.push(`merge_request: state vocabulary mismatch — got ${JSON.stringify(obj && obj.state)}, want one of ${validStates.join('/')}`);
  }
  if (!obj || !Array.isArray(obj.labels)) out.push('merge_request: missing labels array');
  if (!obj || typeof obj.draft !== 'boolean') {
    out.push(
      `merge_request: draft must be an exact boolean — got ${JSON.stringify(obj && obj.draft)} (mr-create.cjs:146 ` +
        `\`!== true\`, mr-merge.cjs:199/215 \`=== true\`/\`!== false\` both strict-compare against a boolean)`,
    );
  }
  if (!obj || !isNonEmptyString(obj.web_url)) {
    out.push(`merge_request: missing/invalid web_url (mr-create.cjs reports it back to the caller as the created MR's address)`);
  }
  if (!obj || !isNonEmptyString(obj.source_branch)) {
    out.push(
      `merge_request: missing/invalid source_branch (mr-merge.cjs's isRevendorMr leg reads ` +
        '`String(mr.source_branch || \'\')` to decide whether a re-vendor MR is exempt from the review::approved/' +
        'qa::passed legs — #313, #317)',
    );
  }
  // TASK #477: closes a real gap, not a re-description of one — this
  // single-GET-by-iid response's own `target_branch` was read live
  // (report-mining.cjs's `mineReportFields`, the "from" ref for code
  // mining when a Task carries an MR) but never actually asserted here; a
  // pointer comment once claimed it was "already checked below", which was
  // false (violationsForRestMergeRequestListEntry checks it on the LIST
  // response, a DIFFERENT endpoint — see that function's own header on why
  // list and single-GET shapes are not interchangeable). Mirrors
  // source_branch's own check immediately above, the sibling field GitLab
  // returns alongside it on every MR object.
  if (!obj || !isNonEmptyString(obj.target_branch)) {
    out.push('merge_request: missing/invalid target_branch (report-mining.cjs\'s own read, the "from" ref for code mining)');
  }
  const diffRefs = obj && obj.diff_refs;
  if (!diffRefs || typeof diffRefs !== 'object') {
    out.push('merge_request: missing diff_refs object (mr-thread-create.cjs\'s buildPosition() reads base_sha/head_sha/start_sha off it)');
  } else {
    for (const key of ['base_sha', 'head_sha', 'start_sha']) {
      if (!isNonEmptyString(diffRefs[key])) out.push(`merge_request: diff_refs.${key} missing/invalid`);
    }
  }
  // #516 rework r1: a NEW field read this Task added — mr-merge.cjs's own
  // not-applicable-diff leg and the doc-first gate cross-check this against
  // the length of the paginated MR diffs (Task #1162; formerly
  // repository/compare's, capped at 1000) before trusting that list as
  // exhaustive (the truncation defense; see mr-support.cjs's
  // readMrChangedDiffs). GitLab reports it
  // as a numeric string, or its own overflow shape with a trailing "+"
  // (e.g. "1000+") on a large enough MR — both shapes accepted here, since
  // mr-merge.cjs itself treats the overflow shape as its own distinct
  // refusal, not a malformed value.
  if (!obj || typeof obj.changes_count !== 'string' || !/^\d+\+?$/.test(obj.changes_count)) {
    out.push(
      `merge_request: missing/invalid changes_count — got ${JSON.stringify(obj && obj.changes_count)} (mr-merge.cjs's ` +
        "not-applicable-diff leg and the doc-first gate cross-check it against the paginated MR diffs' length before trusting that " +
        'list as exhaustive)',
    );
  }
  if (!obj || typeof obj.title !== 'string') {
    out.push('merge_request: missing/invalid title (mr-merge.cjs reads mr.title for the closing-keyword leg and the un-draft prefix strip)');
  }
  if (!obj || typeof obj.description !== 'string') {
    out.push('merge_request: missing/invalid description (mr-merge.cjs\'s closing-keyword leg, mr-update.cjs\'s carry-over both read it as a string — empty string is a legitimate value, absent/non-string is not)');
  }
  if (!obj || typeof obj.sha !== 'string' || !/^[0-9a-f]{40}$/i.test(obj.sha)) {
    out.push(
      `merge_request: missing/invalid top-level "sha" — got ${JSON.stringify(obj && obj.sha)} (a separate top-level ` +
        'field from diff_refs.head_sha that mr-merge.cjs\'s own sha leg reads directly — checked because production ' +
        'code reads it as its own field, not because it is known to diverge from diff_refs.head_sha: re-checked live ' +
        'across the 30 most recent MRs on this instance, sha and diff_refs.head_sha were EQUAL in every case)',
    );
  }
  const pipeline = obj && obj.head_pipeline;
  if (pipeline !== null && pipeline !== undefined) {
    if (typeof pipeline !== 'object') {
      out.push('merge_request: head_pipeline present but not an object');
    } else {
      if (typeof pipeline.status !== 'string') {
        out.push('merge_request: head_pipeline present but .status is not a string (mr-merge.cjs\'s pipeline leg strict-compares it against "success")');
      }
      if (typeof pipeline.id !== 'number') out.push('merge_request: head_pipeline present but .id is not a number');
      // #980: the pipeline leg covers a head pipeline only when its sha equals the MR's head sha, so a head
      // pipeline without a string sha would silently stop being covered.
      if (typeof pipeline.sha !== 'string' || pipeline.sha === '') {
        out.push('merge_request: head_pipeline present but .sha is not a non-empty string (the merge gate covers a head pipeline only when its sha equals the MR head sha)');
      }
    }
  }
  return out;
}

/**
 * REST GET /projects/:id/merge_requests (LIST) — the shape mr-list.cjs
 * itself actually reads and reshapes for every entry (iid, title, state,
 * draft, source_branch, target_branch, web_url — mr-list.cjs:53-61), a
 * NARROWER shape than violationsForRestMergeRequest above checks: that
 * function's own diff_refs/head_pipeline/sha/description checks would
 * false-flag a genuine list entry, which this contract point's own standsFor
 * text already establishes never carries diff_refs/head_pipeline/
 * changes_count.
 *
 * REWORK #289 R3 (MR !312 line 520): mr-list.cjs's own read of
 * source_branch/target_branch off this exact LIST response was checked by
 * NEITHER the list call itself (the rest-merge-request contract point only
 * ever used it to discover an iid, `mrs[0].iid` — the list entry was never
 * run through any assertion function) NOR the single-GET check (which
 * checks a DIFFERENT response object). The lesson generalized: coverage
 * must be derived per RESPONSE SHAPE across every consumer of that shape,
 * not per contract-point name or per tool file happened to be opened.
 * Live-checked directly (project 3, 30 most recent MRs): source_branch and
 * target_branch are present on every LIST entry, same as draft/state/
 * labels/web_url already established at r1.
 *
 * TASK #702 — also stands for `tools/lib/close-config.cjs`'s
 * `resolveMrFromBranch` (what `report_finalize` calls to find a Task's MR
 * when `mr` is omitted): it lists `GET /projects/:id/merge_requests` with
 * `source_branch=<branch>&state=all` and reads `iid`, `state` and
 * `source_branch` off each entry — a SUBSET of what is checked below, so no
 * new field and no new assertion. (`state=all` is GitLab's own documented
 * filter value; tests/mcp-gitlab-report-finalize-derive.test.sh's stub
 * honours both filters the way GitLab does.)
 */
function violationsForRestMergeRequestListEntry(obj) {
  const out = [];
  if (!obj || typeof obj.iid !== 'number') out.push('merge_request(list): missing/invalid numeric iid');
  if (!obj || typeof obj.title !== 'string') out.push('merge_request(list): missing/invalid title');
  const validStates = ['opened', 'closed', 'merged', 'locked'];
  if (!obj || typeof obj.state !== 'string' || !validStates.includes(obj.state)) {
    out.push(`merge_request(list): state vocabulary mismatch — got ${JSON.stringify(obj && obj.state)}, want one of ${validStates.join('/')}`);
  }
  if (!obj || typeof obj.draft !== 'boolean') {
    out.push(`merge_request(list): draft must be an exact boolean — got ${JSON.stringify(obj && obj.draft)} (mr-list.cjs reads it directly)`);
  }
  if (!obj || !isNonEmptyString(obj.source_branch)) out.push('merge_request(list): missing/invalid source_branch (mr-list.cjs reads it directly)');
  if (!obj || !isNonEmptyString(obj.target_branch)) out.push('merge_request(list): missing/invalid target_branch (mr-list.cjs reads it directly)');
  if (!obj || !isNonEmptyString(obj.web_url)) out.push('merge_request(list): missing/invalid web_url (mr-list.cjs reads it directly)');
  return out;
}

/**
 * REST GET /projects/:id/pipelines(/:id) — tests/mcp-gitlab-misc.test.sh's
 * own pipelines stub stands in for this.
 *
 * REWORK #289 R2: pipeline-get.cjs/pipeline-list.cjs both reshape every one
 * of id/source/status/ref/sha/created_at/updated_at/web_url — only id and
 * status were checked. `duration` (pipeline-get.cjs only) is checked too but
 * is legitimately `null` while a pipeline is still running — not itself a
 * violation, same precedent as head_pipeline/milestone-widget nullability
 * elsewhere in this file.
 *
 * TASK #633 — also stands for `pipeline-wait.cjs`'s own `pipeline_wait`
 * tool, which polls this IDENTICAL `GET /projects/:id/pipelines/:id`
 * endpoint on a real, awaited delay (never a synchronous spin) until the
 * response's own `status` reaches one of the terminal-for-waiting groups
 * (below) or its own timeout elapses, reading `id`/`status`/`web_url` — a
 * SUBSET of the fields checked below, the same "no new field" reasoning as
 * the `mr-close.cjs` entry on `violationsForRestMergeRequest` above.
 *
 * TASK #634 — also stands for `tools/lib/pipeline-poll.cjs`'s own
 * `waitForPipelineTerminal()`, extracted from `pipeline-wait.cjs` (Task
 * #633) so it is the SINGLE implementation both `pipeline_wait` and
 * `mr_merge`'s own waiting legs (`tools/lib/merge-gate.cjs`'s
 * `evaluatePipelineStatusLegWait`/`evaluateBarrierLeg`) poll this IDENTICAL
 * `GET /projects/:id/pipelines/:id` endpoint through — reading the same
 * `id`/`status`/`web_url` subset, never a new field.
 *
 * TASK #638 (child of Issue #636) — `status` values this tool tree treats as
 * TERMINAL FOR WAITING are `success`, the `failed` group
 * (`failed`/`canceled`/`skipped`) and, as of this Task, the `awaiting-
 * action` group (`manual`/`blocked` — a pipeline parked there has finished
 * everything it will ever do on its own, so it is never waited on further
 * either) — the CURRENT, five-group classification is
 * `tools/lib/pipeline-poll.cjs`'s own `STATUS_GROUPS`/`classifyPipelineStatus()`,
 * the single source; pointed at here rather than restated, to avoid this
 * exact staleness recurring (a prior version of this comment named only the
 * OLD two-group "success/failed" terminal set, and `validStatuses` below
 * lacked `blocked` entirely, even though a live pipeline resting in it is
 * an expected, first-class shape this toolchain now handles). The
 * `delayed` group (`scheduled`/`waiting_for_resource`) is NOT terminal —
 * still treated as "keep polling", same as every other non-terminal value
 * (e.g. `running`) — never asserted against on its own here.
 */
function violationsForRestPipeline(obj) {
  const out = [];
  const validStatuses = [
    'created', 'waiting_for_resource', 'preparing', 'pending', 'running',
    'success', 'failed', 'canceled', 'skipped', 'manual', 'blocked', 'scheduled',
  ];
  if (!obj || typeof obj.id !== 'number') out.push('pipeline: missing/invalid numeric id');
  if (!obj || typeof obj.status !== 'string' || !validStatuses.includes(obj.status)) {
    out.push(`pipeline: status vocabulary mismatch — got ${JSON.stringify(obj && obj.status)}`);
  }
  if (!obj || !isNonEmptyString(obj.source)) {
    out.push('pipeline: missing/invalid source (pipeline_get/pipeline_list both report it back to the caller as "kind")');
  }
  if (!obj || !isNonEmptyString(obj.ref)) out.push('pipeline: missing/invalid ref');
  if (!obj || typeof obj.sha !== 'string' || !/^[0-9a-f]{40}$/i.test(obj.sha)) {
    out.push(`pipeline: missing/invalid sha — got ${JSON.stringify(obj && obj.sha)} (expected a 40-hex commit sha)`);
  }
  if (!obj || !isNonEmptyString(obj.created_at)) out.push('pipeline: missing/invalid created_at');
  if (!obj || !isNonEmptyString(obj.updated_at)) out.push('pipeline: missing/invalid updated_at');
  if (!obj || !isNonEmptyString(obj.web_url)) out.push('pipeline: missing/invalid web_url');
  if (obj && obj.duration !== null && obj.duration !== undefined && typeof obj.duration !== 'number') {
    out.push(`pipeline: duration present but neither a number nor null: ${JSON.stringify(obj.duration)}`);
  }
  return out;
}

/**
 * REST GET /projects/:id/pipelines (LIST) — the shape pipeline-list.cjs
 * itself actually reads and reshapes for every entry (id, source, status,
 * ref, sha, created_at, updated_at, web_url — pipeline-list.cjs:14-24), a
 * NARROWER shape than violationsForRestPipeline above checks; that function
 * tolerates `duration` being entirely absent (same as a legitimate
 * still-running `null`), and this function omits the check entirely since
 * pipeline-list.cjs never reads `duration` off the list response at all.
 *
 * REWORK #289 R3: the SAME regression class as the mr-list.cjs finding
 * (line 520), found independently by applying that finding's own corrected
 * unit — coverage derived per RESPONSE SHAPE, not per contract-point name —
 * to every OTHER contract point that also discovers-then-fetches-single. r2's
 * own fix for `duration` (this file's header, REWORK #289 R2 item 3)
 * restructured rest-pipeline to fetch-and-check the single-GET response
 * ONLY, which fixed `duration` but, as a side effect, left the LIST
 * response — pipeline-list.cjs's own actual read — checked against no live
 * response at all: violationsForRestPipeline's `duration` clause was never
 * going to fail on a genuine list entry either way (absent is tolerated same
 * as null), so nothing about that restructuring was ever going to surface
 * this gap on its own. Live-checked directly (project 3): every field this
 * function checks is present on the LIST entry, same names as the single-GET
 * response, `duration` alone excepted.
 */
function violationsForRestPipelineListEntry(obj) {
  const out = [];
  const validStatuses = [
    'created', 'waiting_for_resource', 'preparing', 'pending', 'running',
    'success', 'failed', 'canceled', 'skipped', 'manual', 'blocked', 'scheduled',
  ];
  if (!obj || typeof obj.id !== 'number') out.push('pipeline(list): missing/invalid numeric id');
  if (!obj || typeof obj.status !== 'string' || !validStatuses.includes(obj.status)) {
    out.push(`pipeline(list): status vocabulary mismatch — got ${JSON.stringify(obj && obj.status)}`);
  }
  if (!obj || !isNonEmptyString(obj.source)) {
    out.push('pipeline(list): missing/invalid source (pipeline-list.cjs reports it back to the caller as "kind")');
  }
  if (!obj || !isNonEmptyString(obj.ref)) out.push('pipeline(list): missing/invalid ref');
  if (!obj || typeof obj.sha !== 'string' || !/^[0-9a-f]{40}$/i.test(obj.sha)) {
    out.push(`pipeline(list): missing/invalid sha — got ${JSON.stringify(obj && obj.sha)} (expected a 40-hex commit sha)`);
  }
  if (!obj || !isNonEmptyString(obj.created_at)) out.push('pipeline(list): missing/invalid created_at');
  if (!obj || !isNonEmptyString(obj.updated_at)) out.push('pipeline(list): missing/invalid updated_at');
  if (!obj || !isNonEmptyString(obj.web_url)) out.push('pipeline(list): missing/invalid web_url');
  return out;
}

/**
 * REST GET /projects/:id/pipelines?ref=&sha=&source= (FILTERED LIST) — the
 * read tools/lib/merge-gate.cjs's resolveCoveredPipelines() makes (Task #949)
 * to find the newest `push` pipeline of the MR's source branch for its head
 * sha. Takes ONE evidence object `{filters: {ref, sha, source}, list}`. Beyond
 * the per-entry shape violationsForRestPipelineListEntry already checks
 * (id, status, source, ref, sha, web_url — every field the gate destructures),
 * it checks that the server HONOURED the three filters: every returned entry
 * carries the requested ref, sha and source. The gate re-filters locally on
 * sha and source, so a server that ignored a filter would not make the gate
 * unsafe, but it would silently turn a one-entry answer into a page of
 * unrelated pipelines; this live check is what notices that.
 */
function violationsForRestPipelineFilteredList(evidence) {
  const out = [];
  const list = evidence && evidence.list;
  const filters = (evidence && evidence.filters) || {};
  if (!Array.isArray(list)) return ['pipeline(filtered list): response is not a JSON array'];
  list.forEach((entry, i) => {
    for (const v of violationsForRestPipelineListEntry(entry)) out.push(`entry ${i}: ${v}`);
    if (entry && entry.ref !== filters.ref) out.push(`pipeline(filtered list): entry ${i} ref ${JSON.stringify(entry.ref)} ignores the ref filter ${JSON.stringify(filters.ref)}`);
    if (entry && entry.sha !== filters.sha) out.push(`pipeline(filtered list): entry ${i} sha ${JSON.stringify(entry.sha)} ignores the sha filter ${JSON.stringify(filters.sha)}`);
    if (entry && entry.source !== filters.source) out.push(`pipeline(filtered list): entry ${i} source ${JSON.stringify(entry.source)} ignores the source filter ${JSON.stringify(filters.source)}`);
  });
  return out;
}

/**
 * REST GET /projects/:id/pipelines/:pipeline_id/jobs (LIST, one entry) —
 * TASK #329, this repository's own scope item 1. `pipeline-jobs.cjs`'s own
 * `shapeJob()` reshapes id/name/stage/status/duration/web_url off every job
 * in the response — every one of the six is checked below, the same bar the
 * rest of this file's `violationsForRest*` functions were re-derived to
 * (#289 R2's own method: read the real production call site, check every
 * field it destructures, not merely the field(s) a single bug report named).
 *
 * `status` reuses the SAME vocabulary `violationsForRestPipeline`/
 * `violationsForRestPipelineListEntry` already check — GitLab CI jobs and
 * pipelines share one underlying state machine, confirmed against
 * `tests/mcp-gitlab-pipeline-jobs.test.sh`'s own fixture (`success`,
 * `failed`, `skipped` all present there, all in this list already).
 *
 * `duration` is the ONE field this shape legitimately carries as `null` —
 * `tests/mcp-gitlab-pipeline-jobs.test.sh`'s own `skipped` job fixture
 * (never run) is `duration: null`; a still-running/queued job is `null` the
 * same way a still-running PIPELINE's own `duration` is (see
 * `violationsForRestPipeline`'s own precedent) — never itself a violation.
 *
 * agent-core Task #624 (child of Issue #620) adds a SECOND consumer of this
 * identical endpoint: the declared-barrier-jobs leg (agent-core Task #630
 * moved it from mr-merge.cjs into the shared `tools/lib/merge-gate.cjs`'s
 * own `evaluateBarrierLeg()`, read by both mr-merge.cjs and
 * mr-merge-checks.cjs) reads the SAME response to check each declared job's
 * own status individually, destructuring `id`/`name`/`status`/`web_url` — a
 * subset of what this function already checks — never `stage`/`duration`.
 * Same precedent `violationsForRestJob`'s own header already recorded for
 * job-play.cjs reusing job-cancel.cjs's contract point: a second consumer
 * reading a SUBSET of an already-checked shape adds no new CONTRACT_POINTS
 * entry of its own.
 *
 * rework r1 on #624 (Reviewer Critical finding) adds a NEW field this
 * function did not check before: `allow_failure` — `evaluateBarrierLeg()`'s
 * own "never play into an already-broken branch" guard reads it to tell a
 * genuine pipeline failure apart from one GitLab itself does not fail the
 * pipeline for. Checked below as a plain boolean, the same bar every other
 * field in this function is already held to.
 */
function violationsForRestPipelineJob(obj) {
  const out = [];
  const validStatuses = [
    'created', 'waiting_for_resource', 'preparing', 'pending', 'running',
    'success', 'failed', 'canceled', 'skipped', 'manual', 'blocked', 'scheduled',
  ];
  if (!obj || typeof obj.id !== 'number') out.push('pipeline_job: missing/invalid numeric id');
  if (!obj || !isNonEmptyString(obj.name)) out.push('pipeline_job: missing/invalid name');
  if (!obj || !isNonEmptyString(obj.stage)) out.push('pipeline_job: missing/invalid stage');
  if (!obj || typeof obj.status !== 'string' || !validStatuses.includes(obj.status)) {
    out.push(`pipeline_job: status vocabulary mismatch — got ${JSON.stringify(obj && obj.status)}`);
  }
  if (obj && obj.duration !== null && obj.duration !== undefined && typeof obj.duration !== 'number') {
    out.push(`pipeline_job: duration present but neither a number nor null: ${JSON.stringify(obj.duration)}`);
  }
  if (!obj || !isNonEmptyString(obj.web_url)) out.push('pipeline_job: missing/invalid web_url');
  if (!obj || typeof obj.allow_failure !== 'boolean') {
    out.push(`pipeline_job: missing/invalid boolean allow_failure — got ${JSON.stringify(obj && obj.allow_failure)}`);
  }
  return out;
}

/**
 * REST GET /projects/:id/pipelines/:pipeline_id/test_report_summary — TASK
 * #662 (child of Issue #661), re-pointed by #822 (child of Issue #821) at
 * the `executed-tests` release_plan step (`tools/lib/release-plan-checks.cjs`'s
 * `testCount()`; the same step's `GET .../pipelines?ref=&status=success`
 * baseline lookup is the already-covered `rest-pipeline` LIST shape, and it
 * reads only `id` off it). The step destructures ONE field,
 * `total.count`, and its not-measurable decision hinges on GitLab's answer
 * for a pipeline that uploaded NO JUnit report being an HTTP 200 with an
 * all-zero `total` (count 0) and an empty `test_suites` — never a 404. A
 * fake that answered that case any other way would make every "no report"
 * case in tests/mcp-gitlab-release-plan-executed-tests.test.sh a lie, so the numeric
 * members of `total` and the `test_suites` array are checked, not just
 * `count`.
 */
function violationsForRestTestReportSummary(obj) {
  const out = [];
  const total = obj && obj.total;
  if (!total || typeof total !== 'object') {
    out.push(`test_report_summary: missing/invalid total object — got ${JSON.stringify(total)}`);
  } else {
    if (!Number.isInteger(total.count) || total.count < 0) {
      out.push(`test_report_summary: total.count is not a non-negative integer — got ${JSON.stringify(total.count)}`);
    }
    for (const k of ['success', 'failed', 'skipped', 'error']) {
      if (!Number.isInteger(total[k]) || total[k] < 0) {
        out.push(`test_report_summary: total.${k} is not a non-negative integer — got ${JSON.stringify(total[k])}`);
      }
    }
    if (typeof total.time !== 'number') {
      out.push(`test_report_summary: total.time is not a number — got ${JSON.stringify(total.time)}`);
    }
  }
  if (!obj || !Array.isArray(obj.test_suites)) {
    out.push(`test_report_summary: missing/invalid test_suites array — got ${JSON.stringify(obj && obj.test_suites)}`);
  } else if (total && total.count === 0 && obj.test_suites.length !== 0) {
    out.push('test_report_summary: total.count is 0 but test_suites is not empty');
  }
  return out;
}

/**
 * REST GET /projects/:id/jobs/:job_id (SINGLE job by id) — TASK #367. A
 * DISTINCT endpoint from the LIST just above (`.../pipelines/:pipeline_id/
 * jobs`, what `violationsForRestPipelineJob` checks): `job_cancel`'s own
 * precheck read (`tools/job-cancel.cjs`) calls this single-job endpoint, not
 * the list one, and no live contract point covered it before this Task.
 * TASK #427 adds a SECOND consumer of this identical endpoint and field:
 * `job_play`'s own precheck read (`tools/job-play.cjs`) calls the SAME `GET
 * .../jobs/:job_id`, destructures the SAME `current.json.status` (nothing
 * else), and reuses the SAME `PLAYABLE_JOB_STATUSES` decision the way
 * `job_cancel` reuses `CANCELABLE_JOB_STATUSES` — this one assertion
 * function and its live CONTRACT_POINTS entry (below) already exercise the
 * exact shape both tools read, so #427 adds no new contract point of its
 * own.
 *
 * Checks EXACTLY the field job-cancel.cjs's/job-play.cjs's own precheck
 * reads off this response — `current.json.status`, nothing else (see this
 * Task's own scope: "checking exactly the fields job-cancel.cjs reads").
 * `job_log.cjs` reads a DIFFERENT endpoint (`.../jobs/:job_id/trace`, a
 * plain-text response, `res.text` not `res.json`) and destructures nothing
 * off THIS shape at all, so it adds no field to check here.
 *
 * `status` reuses the identical vocabulary `violationsForRestPipeline`/
 * `violationsForRestPipelineJob` already check above — this file's own
 * `rest-pipeline-jobs` entry already established that GitLab CI jobs and
 * pipelines share one status vocabulary; a single job by id is the same
 * underlying resource type, never a distinct one.
 */
function violationsForRestJob(obj) {
  const out = [];
  const validStatuses = [
    'created', 'waiting_for_resource', 'preparing', 'pending', 'running',
    'success', 'failed', 'canceled', 'skipped', 'manual', 'blocked', 'scheduled',
  ];
  if (!obj || typeof obj.status !== 'string' || !validStatuses.includes(obj.status)) {
    out.push(`job: status vocabulary mismatch — got ${JSON.stringify(obj && obj.status)}`);
  }
  // job-artifact-get.cjs (TASK #917) classifies a refusal from these two fields. Both keys are tolerated
  // absent (a job that never had artifacts); when present: artifacts_file is {filename, size}, and
  // artifacts_expire_at is an ISO string or null.
  if (obj && obj.artifacts_file !== undefined && obj.artifacts_file !== null) {
    const af = obj.artifacts_file;
    if (typeof af !== 'object' || typeof af.filename !== 'string' || typeof af.size !== 'number') {
      out.push(`job: artifacts_file shape mismatch — expected {filename: string, size: number}, got ${JSON.stringify(af)}`);
    }
  }
  if (obj && obj.artifacts_expire_at !== undefined && obj.artifacts_expire_at !== null &&
      (typeof obj.artifacts_expire_at !== 'string' || Number.isNaN(Date.parse(obj.artifacts_expire_at)))) {
    out.push(`job: artifacts_expire_at is neither null nor an ISO timestamp string — got ${JSON.stringify(obj.artifacts_expire_at)}`);
  }
  return out;
}

/**
 * REST GET /projects/:id/milestones(/:id) — tests/mcp-gitlab-misc.test.sh's
 * and tests/mcp-gitlab-work-items.test.sh's own milestone stubs stand in for
 * this. Same field, "state", GitLab's REST AND GraphQL Milestone type both
 * use active/closed — unlike WorkItem.state, there is no vocabulary split to
 * catch here; shape only.
 *
 * REWORK #289 R2: milestone-list.cjs/milestone-get.cjs both reshape
 * iid/title/description/due_date/start_date/web_url in addition to id/state
 * — none of the former five were checked. List and single-GET are the
 * IDENTICAL shape on live GitLab (live-verified directly, project 3,
 * milestone 137 — unlike the MR and pipeline list-vs-single divergences
 * elsewhere in this file), so no discover-then-fetch-single restructuring
 * was needed here, only the missing field checks.
 *
 * TASK #338 — also stands for `milestone-create.cjs`/`milestone-update.cjs`
 * (#593 — `milestone-update.cjs` replaces `milestone-rename.cjs`, removed
 * the same change; this pointer moved with it, since the replacement calls
 * the identical write-verify shape): both read `id`/`iid`/`title`/`state`
 * (`milestone-update.cjs` also `description`) back off gitlab.cjs's own
 * generic write-verify refetch (a GET against this identical milestone
 * resource), all fields already checked below — the refetch call itself
 * lives in gitlab.cjs, but the EXTRACT function that reads each field off
 * it, and the final shape each tool returns to its own caller, are these
 * two tools' own code, so they are genuine readers of this shape, not a
 * mutation echo with nothing to check.
 *
 * TASK #788 — also stands for `milestone-reopen.cjs`: its precondition
 * `GET /projects/:id/milestones/:id` reads `id`/`iid`/`title`/`state` off
 * this identical resource (and the activate PUT echoes the same four), a
 * strict subset of the fields checked below.
 */
function violationsForRestMilestone(obj) {
  const out = [];
  if (!obj || typeof obj.id !== 'number') out.push('milestone: missing/invalid numeric id');
  if (!obj || typeof obj.iid !== 'number') out.push('milestone: missing/invalid numeric iid');
  if (!obj || !isNonEmptyString(obj.title)) out.push('milestone: missing title');
  if (!obj || typeof obj.state !== 'string' || (obj.state !== 'active' && obj.state !== 'closed')) {
    out.push(`milestone: state vocabulary mismatch — got ${JSON.stringify(obj && obj.state)}, want exactly "active" or "closed"`);
  }
  if (obj && obj.description !== null && typeof obj.description !== 'string') {
    out.push(`milestone: description present but neither a string nor null: ${JSON.stringify(obj.description)}`);
  }
  if (obj && obj.due_date !== null && typeof obj.due_date !== 'string') {
    out.push(`milestone: due_date present but neither a string nor null: ${JSON.stringify(obj.due_date)}`);
  }
  if (obj && obj.start_date !== null && typeof obj.start_date !== 'string') {
    out.push(`milestone: start_date present but neither a string nor null: ${JSON.stringify(obj.start_date)}`);
  }
  if (!obj || !isNonEmptyString(obj.web_url)) out.push('milestone: missing/invalid web_url');
  return out;
}

/**
 * REST GET /projects/:id/repository/branches(/:name) —
 * tests/mcp-gitlab-identity.test.sh's and tests/mcp-gitlab-misc.test.sh's
 * own branches stubs stand in for this. The LIST endpoint (what the live
 * contract point below actually calls) and the single-branch-by-name
 * endpoint (what branch-get.cjs actually calls) are live-verified IDENTICAL
 * in shape (project 3, branch "master") — unlike the MR/pipeline
 * list-vs-single divergences elsewhere in this file, so checking the list
 * response genuinely stands for branch_get's own single-GET read too.
 *
 * REWORK #289 R2: branch-get.cjs reshapes `protected`/`default`/`merged` in
 * addition to `name`/`commit.id` — none of the three were checked.
 */
function violationsForRestBranch(obj) {
  const out = [];
  if (!obj || !isNonEmptyString(obj.name)) out.push('branch: missing name');
  if (!obj || !obj.commit || typeof obj.commit.id !== 'string' || !/^[0-9a-f]{40}$/.test(obj.commit.id)) {
    out.push('branch: missing/invalid commit.id (expected a 40-hex sha)');
  }
  if (!obj || typeof obj.protected !== 'boolean') out.push('branch: missing/invalid "protected" (boolean) — branch-get.cjs reads it directly');
  if (!obj || typeof obj.default !== 'boolean') out.push('branch: missing/invalid "default" (boolean) — branch-get.cjs reads it directly');
  if (!obj || typeof obj.merged !== 'boolean') out.push('branch: missing/invalid "merged" (boolean) — branch-get.cjs reads it directly');
  return out;
}

/**
 * REST GET /projects/:id/releases (list) and GET /projects/:id/releases/
 * :tag_name (single) — TASK #429, the first live contract point for the
 * Releases surface (release-create.cjs/release-update.cjs/release-delete.cjs
 * are all mutations and stay in NOT_COVERED below; release-get.cjs and
 * release-list.cjs are #429's own new READ tools, this contract point's own
 * reason to exist). Checks exactly the fields both tools' own `shapeRelease`
 * reshapes: tag_name, name, description, released_at, created_at.
 *
 * ONE assertion function for BOTH the list entry and the single-GET object,
 * unlike rest-merge-request/rest-pipeline's own list-vs-single split above —
 * GitLab's own Release resource is NOT known (as of this Task) to diverge
 * between its list and single-GET shape the way those two do; both
 * release-get.cjs and release-list.cjs read the identical field set off
 * whichever shape they call, so one check standing for both is not a
 * shortcut, it is the accurate shape.
 *
 * `description` is checked for TYPE only (string or null), never
 * non-emptiness — release-get.cjs's own header states explicitly that a
 * Release with `description: ""` is a real, meaningful case (distinct from
 * no Release existing at all, its own refusal path) that this check must
 * never reject.
 */
function violationsForRestRelease(obj) {
  const out = [];
  if (!obj || !isNonEmptyString(obj.tag_name)) out.push('release: missing/invalid tag_name');
  if (!obj || !isNonEmptyString(obj.name)) out.push('release: missing/invalid name');
  if (obj && obj.description !== null && typeof obj.description !== 'string') {
    out.push(`release: description present but neither a string nor null: ${JSON.stringify(obj.description)}`);
  }
  if (obj && obj.released_at !== null && typeof obj.released_at !== 'string') {
    out.push(`release: released_at present but neither a string nor null: ${JSON.stringify(obj.released_at)}`);
  }
  if (!obj || !isNonEmptyString(obj.created_at)) out.push('release: missing/invalid created_at');
  return out;
}

const NOTE_TYPE_VOCAB = [null, 'DiffNote', 'DiscussionNote'];

/**
 * REST GET /projects/:id/merge_requests/:iid/discussions (Task #292 — see
 * this file's own header, "TASK #292", for the derivation and why this is a
 * contract point rather than a NOT_COVERED entry). Checks every field
 * production code actually reads off this response:
 *   - mr-thread-list.cjs (tools/mr-thread-list.cjs): discussion.id,
 *     notes[].author.username, notes[].created_at, notes[].body,
 *     notes[].resolvable, notes[].resolved, notes[].type,
 *     notes[].position.new_path / notes[].position.new_line (the last two
 *     only when notes[].type === "DiffNote" — its own shaping condition).
 *   - mr-support.cjs's countUnresolvedDiscussions() (read by
 *     mr-discussions.cjs): notes[].resolvable, notes[].resolved.
 * VOCABULARY, live-verified (project 3, 2026-08-26, MRs !312/!315/!316):
 * notes[].type is exactly one of three values — "DiffNote" (an inline,
 * position-anchored note), "DiscussionNote" (a threaded, resolvable note
 * carrying NO position — live example: !315), or `null` (a plain/system
 * note, e.g. "mentioned in commit ..."; resolvable:false, and GitLab omits
 * the `resolved` key ENTIRELY on such a note rather than sending `false` —
 * live-verified). mr-thread-list.cjs's own shaping
 * (`n.type === 'DiffNote' && n.position ? {...} : null`) branches on exactly
 * this vocabulary; this function checks the same three-way set, not merely
 * "any string or null". `resolved` is therefore checked only when
 * `resolvable === true` — both mr-thread-list.cjs (`n.resolved === true`)
 * and countUnresolvedDiscussions (`n.resolvable === true && n.resolved ===
 * false`) already read it the same defensive way, never assuming the key is
 * present.
 *
 * TASK #477 — also stands for tools/lib/report-mining.cjs's own
 * `mineReviewQaRounds`, reading the SAME LIST endpoint above: only
 * `notes[0].created_at` (to bucket a thread into a review/qa dispatch
 * window) and `notes[0].body` (fed to `tooling/mine-severity.cjs`'s own
 * `classify()` — already exercised by that script's own oracle, never
 * re-derived here) — a strict subset of what this contract point already
 * checks live, no new assertion function needed.
 *
 * TASK #338 — also stands for two readers of the SINGLE-discussion-by-id
 * endpoint (`GET .../merge_requests/:iid/discussions/:discussionId`, the
 * identical discussion resource shape this point checks on the LIST
 * endpoint above — GitLab returns one discussion object either way):
 * `mr-thread-reply.cjs`'s own post-write verify refetch reads
 * `notes[].body` (already checked above), and `server.cjs`'s own
 * `resolveThreadAuthorRoleContext` (#335, `mr_thread_resolve`'s own-
 * thread-authorship narrowing) reads `notes[0].author.username` (already
 * checked above as `notes[].author.username`). Neither is a new field or
 * needs a new assertion function; `server.cjs`'s OTHER read on this same
 * code path — `GET /user` — is a different endpoint entirely, closed by
 * the new `rest-whoami` contract point below, not here.
 */
function violationsForRestMrDiscussions(discussions) {
  if (!Array.isArray(discussions)) return ['mr-discussions: response is not an array'];
  const out = [];
  for (const d of discussions) {
    if (!d || !isNonEmptyString(d.id)) {
      out.push(`mr-discussions: discussion with missing/invalid id: ${JSON.stringify(d && d.id)}`);
    }
    const notes = Array.isArray(d && d.notes) ? d.notes : null;
    if (!notes) {
      out.push(`mr-discussions: discussion ${JSON.stringify(d && d.id)} has no notes array`);
      continue;
    }
    for (const n of notes) {
      const discussionId = JSON.stringify(d.id);
      if (!n || !n.author || !isNonEmptyString(n.author.username)) {
        out.push(`mr-discussions: note with missing/invalid author.username on discussion ${discussionId}`);
      }
      if (!n || !isNonEmptyString(n.created_at)) {
        out.push(`mr-discussions: note with missing/invalid created_at on discussion ${discussionId}`);
      }
      if (!n || typeof n.body !== 'string') {
        out.push(`mr-discussions: note with missing/invalid body (string) on discussion ${discussionId}`);
      }
      if (!n || typeof n.resolvable !== 'boolean') {
        out.push(`mr-discussions: note with missing/invalid resolvable (boolean) on discussion ${discussionId}`);
      }
      if (n && n.resolvable === true && typeof n.resolved !== 'boolean') {
        out.push(`mr-discussions: resolvable note missing/invalid resolved (boolean) on discussion ${discussionId}`);
      }
      if (!n || !NOTE_TYPE_VOCAB.includes(n.type)) {
        out.push(`mr-discussions: note type vocabulary mismatch — got ${JSON.stringify(n && n.type)}, want exactly null, "DiffNote" or "DiscussionNote"`);
      }
      if (n && n.type === 'DiffNote') {
        if (!n.position || typeof n.position !== 'object') {
          out.push(`mr-discussions: DiffNote missing position object on discussion ${discussionId}`);
        } else {
          if (!isNonEmptyString(n.position.new_path)) {
            out.push(`mr-discussions: DiffNote position missing/invalid new_path on discussion ${discussionId}`);
          }
          if (n.position.new_line !== null && typeof n.position.new_line !== 'number') {
            out.push(`mr-discussions: DiffNote position.new_line present but neither a number nor null on discussion ${discussionId}`);
          }
        }
      }
    }
  }
  return out;
}

/**
 * REST GET /user (whoami) — TASK #338's own scope item 2, finding 2: the
 * one genuine, previously-unnoticed gap the sweep for this Task found. The
 * only production reader is `server.cjs`'s own `resolveThreadAuthorRoleContext`
 * (#335, `mr_thread_resolve`'s own-thread-authorship narrowing), which reads
 * exactly one field — `username`, the calling identity's own GitLab
 * username, compared directly against the thread's own author username
 * (both read live, no per-project role->username table). Stands for
 * `tests/mcp-gitlab-server.test.sh`'s own loopback thread-fixture (added at
 * #335), which answers this identical endpoint — see this file's own
 * header, "TASK #338", for why that fixture used to be misclassified as
 * carrying no GitLab fake at all.
 */
function violationsForRestWhoami(obj) {
  const out = [];
  if (!obj || !isNonEmptyString(obj.username)) out.push('whoami: missing/invalid username');
  return out;
}

/**
 * REST GET /projects/:id/users?search=<username> — agent-core Task #566:
 * `tooling/mcp-gitlab/tools/lib/assignee.cjs`'s own `resolveUserId()` reads
 * exactly two fields off each element of this response before ever trusting
 * a result — the numeric `id` (used, unresolved, as the eventual
 * `assignee_ids` array entry) and `username` (matched EXACTLY against the
 * configured role's own username, `u.username === username`, never GitLab's
 * own fuzzy `search` semantics: `assignee.cjs` re-filters the array itself,
 * `candidates.find((u) => u && u.username === username)`, rather than
 * trusting the first hit `search` happens to return). PROJECT-SCOPED (never
 * the instance-wide `/users` listing) and genuinely a response-reading
 * call — `assignee.cjs` parses the array to find its exact match, exactly
 * the "you parse the returned users to match a username" case this file's
 * own "no mutation, ever" boundary still requires checking live (a GET,
 * read-only, no create-then-clean-up litter).
 *
 * Takes ONE evidence object (`{searchedUsername, list}` — CONTRACT_POINTS'
 * own `run` below builds it), the same shape `violationsForRestPaginationPage`
 * already uses, rather than two positional arguments: `runSelfTest()` calls
 * every assertion function with a single `c.input`.
 *
 * `list` must be a non-empty array (GitLab's `?search=` filter finding
 * NOTHING for a username this contract point's own discovery step just
 * confirmed is real would itself be the live divergence this file exists to
 * catch), every element must carry a well-shaped `id`/`username`, and — the
 * check `assignee.cjs`'s own exact-match logic actually depends on —
 * at least one element's `username` must equal `searchedUsername` exactly,
 * never merely CONTAIN it (GitLab's `search` parameter is itself a
 * substring match, so a response containing only near-miss usernames would
 * still pass a weaker "search returned something" check while silently
 * breaking `assignee.cjs`'s own `===` comparison).
 */
function violationsForRestProjectUsers(evidence) {
  const { searchedUsername, list } = evidence || {};
  const out = [];
  if (!Array.isArray(list)) {
    out.push('project-users: response is not an array');
    return out;
  }
  if (list.length === 0) {
    out.push(
      `project-users: search for "${searchedUsername}" returned zero results — expected at least the exact ` +
        'match assignee.cjs itself relies on (this contract point only searches for a username its own ' +
        'discovery step just confirmed is a real project member)',
    );
    return out;
  }
  for (const u of list) {
    if (!u || typeof u.id !== 'number') out.push(`project-users: an entry is missing/invalid numeric "id": ${JSON.stringify(u)}`);
    if (!u || !isNonEmptyString(u.username)) out.push(`project-users: an entry is missing/invalid "username": ${JSON.stringify(u)}`);
  }
  const exact = list.some((u) => u && u.username === searchedUsername);
  if (!exact) {
    out.push(
      `project-users: no entry's own "username" exactly equals "${searchedUsername}" — assignee.cjs's own ` +
        'exact-match read (never GitLab\'s own fuzzy "search") would find nothing usable in this response',
    );
  }
  return out;
}

/**
 * REST GET /projects/:id/issues/:iid/notes — `tools/lib/notes.cjs`'s own
 * `listNotes()` (restPaginated over this endpoint) is the ONE shared reader
 * every report/park/comment tool in the notes family is built on. Checks
 * every field a real caller destructures off a returned note element: `id`
 * (`comment-update.cjs`'s own `notes.find((n) => n.id === noteId)` match,
 * and every `report-*.cjs` tool's own `found.note.id` used to target the
 * note it updates), `body` (every report/park schema extractor, and
 * `comments-list.cjs`'s own shaped output), and `author.username`/
 * `created_at` (`comments-list.cjs`'s own shapeItem — the one caller that
 * reads these two). `body` itself is checked only for TYPE (a non-empty
 * string), never for content matching a specific known value — verifying a
 * note's text matches what was WRITTEN is a write-verify-echo concern
 * `gitlab.cjs`'s own `verify` block already owns on the write path (this
 * file never mutates — file header, "Scope discipline"); reading an
 * EXISTING note's shape live needs no mutation at all.
 *
 * TASK #338 — CORRECTS a false claim this file's own header used to carry
 * (REWORK #329 R1's "genuinely not feasible" list, item 3, and REWORK #338
 * R1's own correction of it): "`notes.cjs`'s `listNotes()` reads only
 * `.body`" was never true — `comment-update.cjs` and every `report-*.cjs`
 * tool also match on `.id` to target a note for update, and
 * `comments-list.cjs` additionally reads `.author.username`/`.created_at`.
 * The prose-zone/NOT_COVERED mention this file carried
 * (`tests/mcp-gitlab-report.test.sh`'s own entry) excluded the ENTIRE
 * endpoint on a reason ("comment-body verification is a mutation-echo
 * concern") that only ever applied to `.body` CONTENT matching a known
 * value — it never applied to `.id`/`.author.username`/`.created_at` at
 * all, none of which needs any mutation to check: reading an EXISTING
 * note's shape live is exactly the same read-only pattern every other
 * contract point here already uses (rest-issue, rest-merge-request, ...).
 * Given its own real live contract point instead of staying folded into a
 * NOT_COVERED entry whose stated reason never covered three of its four
 * fields.
 */
function violationsForRestNote(obj) {
  const out = [];
  if (!obj || typeof obj.id !== 'number') out.push('note: missing/invalid numeric id');
  if (!obj || !isNonEmptyString(obj.body)) out.push('note: missing/invalid body');
  if (!obj || !obj.author || !isNonEmptyString(obj.author.username)) {
    out.push('note: missing/invalid author.username');
  }
  if (!obj || !isNonEmptyString(obj.created_at)) out.push('note: missing/invalid created_at');
  return out;
}

/**
 * TASK #343's own scope item 2 — NOT a shape/vocabulary check like every
 * other function in this file (file header, "WHAT THIS CHECKS"): the
 * disagreement class this checks is one a hand-written fake can never
 * reproduce even in principle, since every fake in this project "honours
 * the requested size exactly" (that file header's own words). Only a real
 * GitLab response — or a proxy sitting in front of one — can ever fail this.
 *
 * Pins the two facts gitlab.cjs's restPaginated (#343) now depends on for
 * every report tool that walks a REST list to completion:
 *   (a) the response actually carries the `X-Next-Page` header restPaginated
 *       reads as its own end-of-list signal (that function's own doc
 *       comment records the deliberate choice, and its deliberate fail-stop
 *       when the header is missing/unparseable) — an endpoint or a proxy
 *       that drops it is exactly the case restPaginated now refuses on;
 *   (b) a page GitLab itself says is NOT the last one (`X-Next-Page`
 *       non-empty) actually carries the FULL requested `per_page` rows —
 *       the live-vs-fake disagreement #339 tested for on this instance
 *       (and disproved, today) and #343 exists to keep catching should the
 *       answer ever change here, or differ on a consumer's own instance.
 *
 * `evidence` is `{label, requestedPerPage, body, headers}` — a single
 * object, matching this file's own `fn(input)` self-test shape, rather than
 * positional arguments spread across a live-only call site.
 */
function violationsForRestPaginationPage(evidence) {
  const { label, requestedPerPage, body, headers } = evidence;
  const out = [];
  if (!Array.isArray(body)) {
    out.push(`rest-pagination-headers(${label}): response body is not a JSON array`);
    return out;
  }
  const rawNextPage = headers ? headers['x-next-page'] : undefined;
  if (rawNextPage === undefined) {
    out.push(
      `rest-pagination-headers(${label}): response carries no X-Next-Page header at all — gitlab.cjs's ` +
        'restPaginated (#343) reads this header as its own end-of-list signal and refuses rather than ' +
        'guessing when it is absent; every report tool that walks this endpoint would now refuse instead ' +
        'of silently truncating, but the signal the fix depends on is not actually present here',
    );
    return out;
  }
  const hasNextPage = rawNextPage.trim() !== '';
  if (hasNextPage && body.length < requestedPerPage) {
    out.push(
      `rest-pagination-headers(${label}): requested per_page=${requestedPerPage} but got ${body.length} row(s) ` +
        `on a page GitLab itself says is not the last one (X-Next-Page=${JSON.stringify(rawNextPage)}) — the ` +
        '#343 disagreement class: the server (or a proxy in front of it) is capping the page size below what ' +
        'was requested; every hand-written fake in this project honours the requested size exactly and can ' +
        'never reproduce this',
    );
  }
  return out;
}

/**
 * Pure: the shape of one page of `GET /projects/:id/merge_requests/:iid/diffs` (Task #1162) that
 * tools/lib/mr-support.cjs's `readMrChangedDiffs` relies on, for both the doc-first gate and the
 * not-applicable-diff leg: the `X-Next-Page` header its restPaginated walk ends on (checked through
 * violationsForRestPaginationPage, including the page-size cap), and per entry the path fields the
 * gates classify (`old_path`, `new_path`) plus the `new_file`/`deleted_file`/`renamed_file` booleans
 * that tell an added, deleted or renamed path apart. `evidence` is `{label, requestedPerPage, body, headers}`.
 */
function violationsForRestMrDiffsPage(evidence) {
  const out = violationsForRestPaginationPage(evidence).map((v) => v.replace('rest-pagination-headers', 'rest-mr-diffs'));
  const { body } = evidence;
  if (!Array.isArray(body)) return out;
  if (body.length === 0) {
    out.push('rest-mr-diffs: the page of an MR with a non-empty diff is empty — readMrChangedDiffs would see no changed path');
  }
  body.forEach((d, idx) => {
    if (!d || typeof d !== 'object') {
      out.push(`rest-mr-diffs: entry ${idx} is not an object`);
      return;
    }
    for (const key of ['old_path', 'new_path']) {
      if (!isNonEmptyString(d[key])) out.push(`rest-mr-diffs: entry ${idx} .${key} missing/not a non-empty string (the gates classify both paths of a rename)`);
    }
    for (const key of ['new_file', 'deleted_file', 'renamed_file']) {
      if (typeof d[key] !== 'boolean') out.push(`rest-mr-diffs: entry ${idx} .${key} missing/not a boolean (marks an added/deleted/renamed path)`);
    }
  });
  return out;
}

/** Self-test helper: rows `[path, id, mode]` -> Map path -> {id, mode}. */
function treeMap(rows) {
  return new Map(rows.map(([p, id, mode]) => [p, { id, mode }]));
}

/**
 * Pure: the proof that the recursive repository tree walk (Task #1167) of tools/lib/repo-tree.cjs is complete AND
 * carries the values its readers use. `evidence` is
 * `{sha, apiFiles, localFiles}`: two Maps path -> {id, mode}, `apiFiles` from the SAME walk the reader uses
 * (walkRecursiveTreeFiles, directories dropped), `localFiles` parsed from `git ls-tree -r --full-tree -z <sha>` of the
 * job's own checkout. This repository's tree spans many pages, so equal counts prove the paginated walk is not capped or
 * running on an ignored pagination mode; and since the reader marks a path changed only when its blob id or mode differs,
 * every path must also carry the identical id and mode on both sides (an id/mode that did not track content would keep
 * the counts equal and silently hide every modified-in-place file). Any difference is a violation.
 */
function violationsForRestRepositoryTree(evidence) {
  const out = [];
  const { sha, apiFiles, localFiles } = evidence || {};
  if (!isNonEmptyString(sha)) out.push('rest-repository-tree: no commit sha to read the tree of');
  if (!(apiFiles instanceof Map) || !(localFiles instanceof Map)) {
    out.push('rest-repository-tree: apiFiles/localFiles must both be Maps of path -> {id, mode}');
    return out;
  }
  for (const [key, m] of [['apiFiles', apiFiles], ['localFiles', localFiles]]) {
    if (m.size === 0) out.push(`rest-repository-tree: ${key} is empty — an empty tree proves nothing`);
  }
  if (out.length > 0) return out;
  if (apiFiles.size !== localFiles.size) {
    out.push(
      `rest-repository-tree: the paginated recursive tree walk returned ${apiFiles.size} file entries for ${sha} but ` +
        `git ls-tree -r --full-tree lists ${localFiles.size} — the walk is incomplete (capped, or its pagination mode is not honoured)`,
    );
  }
  const mismatches = [];
  for (const [p, l] of localFiles) {
    const a = apiFiles.get(p);
    if (a === undefined) mismatches.push(`${p} (only in git ls-tree)`);
    else if (a.id !== l.id) mismatches.push(`${p} (id API ${a.id} vs git ${l.id})`);
    else if (a.mode !== l.mode) mismatches.push(`${p} (mode API ${a.mode} vs git ${l.mode})`);
  }
  for (const p of apiFiles.keys()) {
    if (!localFiles.has(p)) mismatches.push(`${p} (only in the API walk)`);
  }
  if (mismatches.length > 0) {
    out.push(
      `rest-repository-tree: ${mismatches.length} path(s) differ between the API tree and git ls-tree in id/mode/presence — the reader ` +
        `compares exactly these fields, so a changed file could go unseen; first: ${mismatches.slice(0, 5).join('; ')}`,
    );
  }
  return out;
}

/** Self-test helper: rows `[name, id, mode, type]` -> Map name -> {id, mode, type}. */
function listingMap(rows) {
  return new Map(rows.map(([name, id, mode, type]) => [name, { id, mode, type }]));
}

/** `git ls-tree -z` of the job's own checkout as Map name -> {id, mode, type}; `args` are the flags and the tree. */
function gitListing(args) {
  const out = new Map();
  for (const rec of execFileSync('git', ['ls-tree', '-z', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\0')) {
    if (rec === '') continue;
    const m = /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]*)$/.exec(rec);
    if (!m) throw new Error(`rest-repository-tree-directory: cannot parse a git ls-tree record: ${JSON.stringify(rec)}`);
    out.set(m[4], { id: m[3], mode: m[1], type: m[2] });
  }
  return out;
}

/**
 * Read-only: what the one-directory listing of tools/lib/repo-tree.cjs returns for commit `sha`, next to git's own
 * listing of the same commit, plus the changed paths of `sha` against its first parent read level by level and from two
 * recursive walks. The listed directory is the one with the most direct children, so it spans more than one page.
 */
async function collectTreeDirectoryEvidence(client, projectId, sha) {
  const tree = require(path.join(__dirname, '..', 'tooling', 'mcp-gitlab', 'tools', 'lib', 'repo-tree.cjs'));
  const rootGit = gitListing(['--full-tree', sha]);
  const perDir = new Map();
  for (const p of gitListing(['-r', '-t', '--full-tree', sha]).keys()) {
    const cut = p.lastIndexOf('/');
    if (cut > 0) perDir.set(p.slice(0, cut), (perDir.get(p.slice(0, cut)) || 0) + 1);
  }
  const [dir] = [...perDir].sort((a, b) => b[1] - a[1])[0] || [''];
  if (dir === '') throw new Error(`rest-repository-tree-directory: the tree of ${sha} has no directory to list`);
  const treeId = gitListing(['--full-tree', sha, '--', dir]).get(dir).id;
  let pages = 0;
  const counting = {
    rest(req) {
      if (req.query && req.query.path === dir) pages += 1;
      return client.rest(req);
    },
  };
  const rootApi = await tree.listDirectory(counting, projectId, sha, '', null, false);
  const dirApi = await tree.listDirectory(counting, projectId, sha, dir, treeId, false);
  const dirRequests = pages; // read before the level walk, which may list `dir` again
  const commit = await client.rest({ method: 'GET', path: `/projects/${projectId}/repository/commits/${sha}` });
  const parent = commit.json && commit.json.parent_ids && commit.json.parent_ids[0];
  if (!parent) throw new Error(`rest-repository-tree-directory: ${sha} has no first parent to compare with`);
  const changed = (diffs) => diffs.map((d) => `${d.new_path}${d.new_file ? ' (added)' : d.deleted_file ? ' (deleted)' : ''}`);
  const levels = changed(await tree.diffCommitTrees(counting, projectId, parent, sha));
  const walks = changed(tree.diffTreeFiles(await tree.walkRecursiveTreeFiles(client, projectId, parent), await tree.walkRecursiveTreeFiles(client, projectId, sha)));
  return { sha, parent, dir, treeId, rootApi, rootGit, dirApi, dirGit: gitListing([`${sha}:${dir}`]), pages: dirRequests, perPage: tree.TREE_PER_PAGE, levels, walks };
}

/**
 * Pure: the proof for the one-directory tree listing the doc-first gate and the overflowed-MR reader depend on. Evidence
 * of collectTreeDirectoryEvidence: the listings must carry git's own names, ids (a subtree's id included: listings are
 * kept by it), modes and types; a directory longer than one page must come back whole; and walking the levels must give
 * the changed paths the two recursive walks give.
 */
function violationsForRestRepositoryTreeDirectory(evidence) {
  const at = 'rest-repository-tree-directory';
  const { sha, rootApi, rootGit, dirApi, dirGit, pages, perPage, levels, walks } = evidence || {};
  const out = [];
  if (!isNonEmptyString(sha)) out.push(`${at}: no commit sha to list the tree of`);
  for (const [what, api, git] of [['root', rootApi, rootGit], ['directory', dirApi, dirGit]]) {
    if (!(api instanceof Map) || !(git instanceof Map) || git.size === 0) {
      out.push(`${at}: the ${what} listing is missing or git's own is empty, which proves nothing`);
      continue;
    }
    const wrong = [];
    for (const [name, g] of git) {
      const a = api.get(name);
      if (a === undefined) wrong.push(`${name} (only in git ls-tree)`);
      else for (const key of ['id', 'mode', 'type']) if (a[key] !== g[key]) wrong.push(`${name} (${key} API ${a[key]} vs git ${g[key]})`);
    }
    for (const name of api.keys()) if (!git.has(name)) wrong.push(`${name} (only in the API listing)`);
    if (wrong.length > 0) out.push(`${at}: the ${what} listing differs from git ls-tree; first: ${wrong.slice(0, 5).join('; ')}`);
  }
  if (rootGit instanceof Map && ![...rootGit.values()].some((e) => e.type === 'tree')) out.push(`${at}: the root holds no subtree, so no subtree id was checked`);
  if (!(dirGit instanceof Map) || !(dirGit.size > perPage)) out.push(`${at}: the listed directory fits one page, so keyset paging was not exercised`);
  else if (!(pages > 1)) out.push(`${at}: a directory of ${dirGit.size} entries was read with ${pages} request(s), so keyset paging was not exercised`);
  if (!Array.isArray(levels) || !Array.isArray(walks) || walks.length === 0) {
    out.push(`${at}: the commit pair has no changed path, which proves nothing`);
  } else if (JSON.stringify([...levels].sort()) !== JSON.stringify([...walks].sort())) {
    out.push(`${at}: walking the levels gives ${levels.length} changed path(s), the recursive walks ${walks.length}: the two file sets differ`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Local sub-agent transcript shape (Task #539) — a DIFFERENT kind of
// contract point than every one above: not a GitLab response, a Claude Code
// sub-agent transcript's own `message.usage` object, the shape
// `tooling/hooks/subagent-token-journal.cjs` (the SubagentStop journal hook,
// Issue #537's design) depends on to measure a dispatch's own token split.
// A Claude Code update that renames or restructures these fields must turn
// THIS pipeline red rather than silently stop producing measurements —
// exactly the same "a fake or an assumption that quietly stops matching
// reality is worse than no check at all" principle this whole file already
// enforces for GitLab, applied to the one non-GitLab assumption this
// project's own tooling depends on.
//
// SCOPE, STATED HONESTLY. This checks the TRANSCRIPT FILE'S OWN shape —
// whether a real, on-disk usage-bearing message still carries
// `input_tokens`/`output_tokens`/`cache_read_input_tokens`/
// `cache_creation_input_tokens` (and, when present, a well-shaped
// `cache_creation.ephemeral_1h_input_tokens`) — never the LIVE
// `SubagentStop` hook payload's own field names (`agent_transcript_path`
// itself). That second assumption can only be exercised by a real dispatch,
// which this expensive-tier, no-network check does not run; it is instead
// proven by tests/subagent-token-journal-hook.test.sh feeding the hook
// script a real payload shape directly. This function is the ONE place
// checking the OTHER assumption.
// ---------------------------------------------------------------------------

const SUBAGENT_USAGE_FIELDS = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];

/**
 * Pure: JSON in (one sub-agent transcript line's own `message.usage`
 * object), array of violation strings out. Mirrors the exact field set
 * `tooling/mine-dispatch-tokens.cjs`'s own `mineUsage()` (reused, not
 * duplicated, by `tooling/dispatch-token-journal.cjs`) reads.
 */
function violationsForSubagentUsage(usage) {
  const out = [];
  if (!usage || typeof usage !== 'object') {
    out.push('subagent-usage: message.usage is missing or not an object');
    return out;
  }
  for (const field of SUBAGENT_USAGE_FIELDS) {
    if (typeof usage[field] !== 'number') {
      out.push(`subagent-usage: usage.${field} is not a number (got ${JSON.stringify(usage[field])})`);
    }
  }
  if (usage.cache_creation !== undefined && usage.cache_creation !== null) {
    if (typeof usage.cache_creation !== 'object') {
      out.push(`subagent-usage: usage.cache_creation is present but not an object (got ${JSON.stringify(usage.cache_creation)})`);
    } else if (
      usage.cache_creation.ephemeral_1h_input_tokens !== undefined &&
      typeof usage.cache_creation.ephemeral_1h_input_tokens !== 'number'
    ) {
      out.push(
        `subagent-usage: usage.cache_creation.ephemeral_1h_input_tokens is present but not a number ` +
          `(got ${JSON.stringify(usage.cache_creation.ephemeral_1h_input_tokens)})`,
      );
    }
  }
  return out;
}

// Bounded, non-recursive-`find` local walk (core/field-notes.md §10's own
// "find / on Windows" trap is exactly what this avoids): plain
// fs.readdirSync at each of three FIXED levels
// (`~/.claude/projects/<project>/<session>/subagents/agent-*.jsonl`), never
// an unbounded recursive descent. Caps exist purely so a machine with an
// unusually large local transcript history still terminates promptly, not
// because the real search is expected to need them.
const LOCAL_SCAN_MAX_PROJECT_DIRS = 200;
const LOCAL_SCAN_MAX_SESSION_DIRS_PER_PROJECT = 200;
const LOCAL_SCAN_MAX_USAGE_MESSAGES = 20;

function listSubdirs(dirPath) {
  let names;
  try {
    names = fs.readdirSync(dirPath);
  } catch {
    return [];
  }
  return names.filter((n) => {
    try {
      return fs.statSync(path.join(dirPath, n)).isDirectory();
    } catch {
      return false;
    }
  });
}

/**
 * Best-effort local search for ONE real sub-agent transcript file carrying
 * at least one usage-bearing message, under `~/.claude/projects` — this
 * MACHINE's own local Claude Code transcript history, genuinely absent in a
 * CI job's own container filesystem (REP-TOKEN-13, the former "Recorded
 * live" section). Returns `{found: false, reason}` when the directory does
 * not exist at all, or exists but nothing usable was found within the
 * bounded walk; `{found: true, filePath, messages}` otherwise, `messages`
 * capped at `LOCAL_SCAN_MAX_USAGE_MESSAGES` for the first file that had any.
 */
function findLocalSubagentUsageSample() {
  const projectsRoot = path.join(os.homedir(), '.claude', 'projects');
  if (!fs.existsSync(projectsRoot) || !fs.statSync(projectsRoot).isDirectory()) {
    return { found: false, reason: `no local Claude Code transcripts directory at ${projectsRoot} (expected in a CI job's own container)` };
  }

  const projectDirs = listSubdirs(projectsRoot).slice(0, LOCAL_SCAN_MAX_PROJECT_DIRS);
  for (const projName of projectDirs) {
    const projDir = path.join(projectsRoot, projName);
    const sessionDirs = listSubdirs(projDir).slice(0, LOCAL_SCAN_MAX_SESSION_DIRS_PER_PROJECT);
    for (const sessionName of sessionDirs) {
      const subagentsDir = path.join(projDir, sessionName, 'subagents');
      if (!fs.existsSync(subagentsDir)) continue;
      let agentFiles;
      try {
        agentFiles = fs.readdirSync(subagentsDir).filter((f) => /^agent-.+\.jsonl$/.test(f));
      } catch {
        continue;
      }
      for (const fileName of agentFiles) {
        const filePath = path.join(subagentsDir, fileName);
        let lines;
        try {
          lines = fs.readFileSync(filePath, 'utf8').split('\n');
        } catch {
          continue;
        }
        const messages = [];
        for (const raw of lines) {
          const line = raw.trim();
          if (!line) continue;
          let obj;
          try {
            obj = JSON.parse(line);
          } catch {
            continue;
          }
          const usage = obj && obj.message && obj.message.usage;
          if (usage) messages.push(usage);
          if (messages.length >= LOCAL_SCAN_MAX_USAGE_MESSAGES) break;
        }
        if (messages.length > 0) {
          return { found: true, filePath, messages };
        }
      }
    }
  }
  return {
    found: false,
    reason: `no sub-agent transcript with at least one usage-bearing message found under ${projectsRoot} (searched up to ${LOCAL_SCAN_MAX_PROJECT_DIRS} project dir(s))`,
  };
}

/**
 * Runs the local sub-agent transcript shape check and prints its own
 * PASS/NOT-COVERED/FAIL line(s) — modeled on the live-contract-point loop's
 * own output shape, but never a network call and never gated by
 * `--self-test-only`/`GITLAB_TOKEN` (there is nothing here that needs
 * either).
 *
 * NOT COVERED, never a silent SKIP (Task #539 rework r1, Reviewer thread
 * d57a013). This check's own designated home — the `contract-check` CI job —
 * runs in a fresh container that never has `~/.claude/projects` at all (Claude
 * Code never runs there), so on that job this reports `NOT COVERED` on every
 * single run, by construction, not merely "this one happened to have no
 * data". Printed with the SAME `NOT COVERED:` vocabulary and the SAME
 * `n.file — n.reason` shape the static `NOT_COVERED` array below already
 * uses for a fake-file endpoint this script deliberately does not check live
 * — a reader scanning the job log for that literal string sees this point
 * exactly where every other uncovered one already is, never a differently-
 * spelled, easy-to-miss `SKIP`. Counted in the final summary line the same
 * way (see `main()`'s own `notCoveredTotal`). Meaningfully exercising this
 * point at all needs a machine that genuinely has local transcript history —
 * recorded as its own release precondition in
 * `.claude/workflow_overrides.md` §12, not something this CI job can ever
 * satisfy on its own.
 */
function checkLocalSubagentTranscriptShape() {
  const sample = findLocalSubagentUsageSample();
  if (!sample.found) {
    process.stdout.write(`  NOT COVERED: local-subagent-transcript-usage-shape — ${sample.reason}\n`);
    return { anyFail: false, notCovered: true };
  }
  const violations = [];
  for (const usage of sample.messages) {
    violations.push(...violationsForSubagentUsage(usage));
  }
  if (violations.length === 0) {
    process.stdout.write(
      `  PASS [local-subagent-transcript-usage-shape] — ${sample.messages.length} usage message(s) from ` +
        `${sample.filePath} carry every field tooling/hooks/subagent-token-journal.cjs depends on\n`,
    );
    return { anyFail: false, notCovered: false };
  }
  process.stdout.write(`  FAIL [local-subagent-transcript-usage-shape] — ${sample.filePath}\n`);
  for (const v of [...new Set(violations)]) {
    process.stdout.write(`    - ${v}\n`);
  }
  return { anyFail: true, notCovered: false };
}

// ---------------------------------------------------------------------------
// Self-test — offline, no network, run first and unconditionally. The BAD
// fixtures reproduce the #286 defect (or an equivalent divergence for the
// other contract points) byte-for-byte where practical.
// ---------------------------------------------------------------------------

// Shaped after the LIVE response this Task's own rework r1 probed directly
// (project 3, work item #289 itself) — a milestone assigned, a parent, no
// children: the widgets array below is the real shape (plus the extra empty
// `{}` entries a live response also carries for widget types this query's
// inline fragments select no fields from — the assertion functions below
// must ignore those, exactly like production's own parseWidgets() does).
const GOOD_WORK_ITEM_NODE = {
  id: 'gid://gitlab/WorkItem/30',
  iid: '30',
  title: 'Legal/illegal transition subject',
  state: 'OPEN',
  workItemType: { name: 'Task' },
  widgets: [
    {},
    { description: 'body' },
    {},
    { parent: { id: 'gid://gitlab/WorkItem/20', iid: '20', title: 'Parent issue', workItemType: { name: 'Issue' } }, children: { nodes: [] } },
    { labels: { nodes: [{ title: 'kind::chore' }] } },
    { milestone: { id: 'gid://gitlab/Milestone/136', iid: '45', title: 'v2.0.0', state: 'active' } },
    // agent-core Task #582: WorkItemWidgetAssignees — an empty nodes array
    // is the legitimate, common "unassigned" shape; the assigned case is
    // its own separate fixture below (GOOD_WORK_ITEM_NODE_ASSIGNED), built
    // once `withWidget` exists.
    { assignees: { nodes: [] } },
    {},
  ],
};

// The reverted #286 fixture, reproduced exactly: tests/mcp-gitlab-status.test.sh
// (before commit ce9cc4a) built shapeNode() with `state: item.state` unchanged
// — item.state is the REST vocabulary ('opened'/'closed') the stub's own REST
// handlers use verbatim, seeded straight into a node standing in for GraphQL.
const BAD_WORK_ITEM_NODE_286 = { ...GOOD_WORK_ITEM_NODE, state: 'opened' };

// rework #289 r1 — the three MR !312 review findings, reproduced as their
// own BAD fixtures so the self-test actually proves each hole is closed,
// not merely that the assertion function grew longer.
function withWidget(node, matchKey, replacement) {
  return {
    ...node,
    widgets: node.widgets.map((w) => (w && Object.prototype.hasOwnProperty.call(w, matchKey) ? replacement : w)),
  };
}
// Review thread 1 (line 165), part a: workItemType.name wrong-case typo —
// live-verified to pass with zero violations before this rework.
const BAD_WORK_ITEM_NODE_TYPE_TYPO = { ...GOOD_WORK_ITEM_NODE, workItemType: { name: 'task' } };
// Review thread 1, part b: milestone widget missing entirely (not merely
// milestone: null, which is legitimate — the WIDGET ITSELF absent).
const BAD_WORK_ITEM_NODE_NO_MILESTONE_WIDGET = {
  ...GOOD_WORK_ITEM_NODE,
  widgets: GOOD_WORK_ITEM_NODE.widgets.filter((w) => !(w && Object.prototype.hasOwnProperty.call(w, 'milestone'))),
};
// Review thread 1, part b again: hierarchy widget missing entirely.
const BAD_WORK_ITEM_NODE_NO_HIERARCHY_WIDGET = {
  ...GOOD_WORK_ITEM_NODE,
  widgets: GOOD_WORK_ITEM_NODE.widgets.filter((w) => !(w && (Object.prototype.hasOwnProperty.call(w, 'parent') || Object.prototype.hasOwnProperty.call(w, 'children')))),
};
// Milestone widget present but its own state vocabulary wrong (uppercase) —
// the same defect class as #286, one field over, inside the new check.
const BAD_WORK_ITEM_NODE_MILESTONE_STATE_TYPO = withWidget(GOOD_WORK_ITEM_NODE, 'milestone', {
  milestone: { id: 'gid://gitlab/Milestone/136', iid: '45', title: 'v2.0.0', state: 'ACTIVE' },
});
// Hierarchy widget present but children is null rather than {nodes: []} — a
// SHAPE divergence, not a vocabulary one.
const BAD_WORK_ITEM_NODE_CHILDREN_NULL = withWidget(GOOD_WORK_ITEM_NODE, 'children', {
  parent: null,
  children: null,
});
// rework #289 r1's own new divergence experiment #4: description widget
// present but its value is a number, not a string or null.
const BAD_WORK_ITEM_NODE_DESCRIPTION_WRONG_TYPE = withWidget(GOOD_WORK_ITEM_NODE, 'description', { description: 12345 });
// agent-core Task #582: the same good node, but genuinely assigned — proves
// the assignees widget's own node-shape checks (id/username) actually run
// against a non-empty list, not only the empty-array "unassigned" case
// GOOD_WORK_ITEM_NODE itself carries.
const GOOD_WORK_ITEM_NODE_ASSIGNED = withWidget(GOOD_WORK_ITEM_NODE, 'assignees', {
  assignees: { nodes: [{ id: 'gid://gitlab/User/501', username: 'stub-architect' }] },
});
// Assignees widget missing entirely (not merely an empty nodes array, which
// is legitimate) — the same defect class as the milestone/hierarchy
// "widget itself absent" cases above, one widget over.
const BAD_WORK_ITEM_NODE_NO_ASSIGNEES_WIDGET = {
  ...GOOD_WORK_ITEM_NODE,
  widgets: GOOD_WORK_ITEM_NODE.widgets.filter((w) => !(w && Object.prototype.hasOwnProperty.call(w, 'assignees'))),
};
// Assignees widget present and non-empty, but its node's own "id" is not a
// GraphQL User gid (the #582 defect class this check exists to catch: a
// caller could otherwise treat this string as already a numeric id).
const BAD_WORK_ITEM_NODE_ASSIGNEE_BAD_ID = withWidget(GOOD_WORK_ITEM_NODE, 'assignees', {
  assignees: { nodes: [{ id: '501', username: 'stub-architect' }] },
});

const SELF_TEST_CASES = [
  // agent-core Task #678 — violationsForCommentPostCommandOnly (measured shape; self-test-only).
  {
    name: 'commentPostCommandOnly-good-applied',
    fn: violationsForCommentPostCommandOnly,
    input: { noteCreated: false, statusCode: 202, responseBody: '{"commands_changes":{"subscription_event":"subscribe"},"summary":["Subscribed to notifications."]}' },
    expectClean: true,
  },
  {
    name: 'commentPostCommandOnly-good-not-applied',
    fn: violationsForCommentPostCommandOnly,
    input: { noteCreated: false, statusCode: 202, responseBody: '{"commands_changes":{},"summary":["Could not apply subscribe command."]}' },
    expectClean: true,
  },
  {
    name: 'commentPostCommandOnly-bad-status-201',
    fn: violationsForCommentPostCommandOnly,
    input: { noteCreated: false, statusCode: 201, responseBody: '{"commands_changes":{},"summary":[]}' },
    expectClean: false,
    mustMention: 'statusCode must be 202',
  },
  {
    name: 'commentPostCommandOnly-bad-commands-changes-array',
    fn: violationsForCommentPostCommandOnly,
    input: { noteCreated: false, statusCode: 202, responseBody: '{"commands_changes":[],"summary":["x"]}' },
    expectClean: false,
    mustMention: 'commands_changes must be an object',
  },
  {
    name: 'commentPostCommandOnly-bad-summary-string',
    fn: violationsForCommentPostCommandOnly,
    input: { noteCreated: false, statusCode: 202, responseBody: '{"commands_changes":{},"summary":"Subscribed."}' },
    expectClean: false,
    mustMention: 'summary must be an array of strings',
  },
  {
    name: 'commentPostCommandOnly-bad-carries-id',
    fn: violationsForCommentPostCommandOnly,
    input: { noteCreated: false, statusCode: 202, responseBody: '{"id":5,"commands_changes":{},"summary":[]}' },
    expectClean: false,
    mustMention: 'unexpected "id" key',
  },
  {
    name: 'commentPostCommandOnly-bad-not-json',
    fn: violationsForCommentPostCommandOnly,
    input: { noteCreated: false, statusCode: 202, responseBody: 'Accepted' },
    expectClean: false,
    mustMention: 'not JSON',
  },
  // agent-core Task #675 — violationsForGraphqlTimeTracking.
  {
    name: 'graphqlTimeTracking-good',
    fn: violationsForGraphqlTimeTracking,
    input: { data: { project: { issue: {
      id: 'gid://gitlab/Issue/2077', iid: '675', timeEstimate: 0, totalTimeSpent: 30,
      timelogs: { count: 2, totalSpentTime: '30', pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
        { id: 'gid://gitlab/Timelog/2049', timeSpent: 60, spentAt: '2026-10-01T05:30:00Z', summary: 'a', user: { username: 'kekrop-coder' }, note: null },
        { id: 'gid://gitlab/Timelog/2050', timeSpent: -30, spentAt: '2026-10-01T05:31:00Z', summary: null, user: null, note: { id: 'gid://gitlab/Note/9' } },
      ] },
    } } } },
    expectClean: true,
  },
  {
    name: 'graphqlTimeTracking-good-empty-timelogs',
    fn: violationsForGraphqlTimeTracking,
    input: { data: { project: { issue: {
      id: 'gid://gitlab/Issue/2077', iid: '675', timeEstimate: 0, totalTimeSpent: 0,
      timelogs: { count: 0, totalSpentTime: '0', pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
    } } } },
    expectClean: true,
  },
  {
    name: 'graphqlTimeTracking-missing-issue',
    fn: violationsForGraphqlTimeTracking,
    input: { data: { project: { issue: null } } },
    expectClean: false,
    mustMention: 'missing',
  },
  {
    name: 'graphqlTimeTracking-bad-timelog-id-not-a-gid',
    fn: violationsForGraphqlTimeTracking,
    input: { data: { project: { issue: {
      id: 'gid://gitlab/Issue/2077', iid: '675', timeEstimate: 0, totalTimeSpent: 60,
      timelogs: { count: 1, totalSpentTime: '60', pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
        { id: 2049, timeSpent: 60, spentAt: '2026-10-01T05:30:00Z', summary: null, user: null, note: null },
      ] },
    } } } },
    expectClean: false,
    mustMention: 'gid',
  },
  {
    name: 'graphqlTimeTracking-bad-seconds-as-string-and-iid-as-number',
    fn: violationsForGraphqlTimeTracking,
    input: { data: { project: { issue: {
      id: 'gid://gitlab/Issue/2077', iid: 675, timeEstimate: 0, totalTimeSpent: '60',
      timelogs: { count: 1, totalSpentTime: '60', pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
        { id: 'gid://gitlab/Timelog/2049', timeSpent: '60', spentAt: '2026-10-01T05:30:00Z', summary: null, user: null, note: null },
      ] },
    } } } },
    expectClean: false,
    mustMention: 'integer',
  },
  {
    name: 'graphqlTimeTracking-bad-missing-page-info',
    fn: violationsForGraphqlTimeTracking,
    input: { data: { project: { issue: {
      id: 'gid://gitlab/Issue/2077', iid: '675', timeEstimate: 0, totalTimeSpent: 0,
      timelogs: { nodes: [] },
    } } } },
    expectClean: false,
    mustMention: 'hasNextPage',
  },
  // agent-core Task #630 (child of Issue #628) — the 9 offline self-test
  // cases carried over from the now-retired scripts/mergeability-check-probe.cjs
  // (Task #629), re-targeted at violationsForMergeabilityChecks() rather than
  // that script's own discovery helpers (discovery is no longer needed —
  // Task #629 already measured the field/identifier-casing/status vocabulary
  // live; this contract point protects that measured shape from drifting
  // silently, never re-discovers it).
  {
    name: 'mergeabilityChecks-good',
    fn: violationsForMergeabilityChecks,
    input: { data: { project: { mergeRequest: { mergeabilityChecks: [
      { identifier: 'CI_MUST_PASS', status: 'SUCCESS' },
      { identifier: 'DRAFT_STATUS', status: 'SUCCESS' },
      { identifier: 'CONFLICT', status: 'FAILED' },
    ] } } } },
    expectClean: true,
  },
  {
    name: 'mergeabilityChecks-missing-field',
    fn: violationsForMergeabilityChecks,
    input: { data: { project: { mergeRequest: {} } } },
    expectClean: false,
    mustMention: 'missing',
  },
  {
    name: 'mergeabilityChecks-not-an-array',
    fn: violationsForMergeabilityChecks,
    input: { data: { project: { mergeRequest: { mergeabilityChecks: null } } } },
    expectClean: false,
  },
  {
    name: 'mergeabilityChecks-bad-identifier-lowercase-286-class',
    fn: violationsForMergeabilityChecks,
    // The exact #286 defect class this contract point exists to catch: the
    // planning-time hypothesis (GitLab's own developer docs) said lower
    // snake case ("ci_must_pass"); the live, measured value is UPPER_SNAKE_CASE.
    input: { data: { project: { mergeRequest: { mergeabilityChecks: [{ identifier: 'ci_must_pass', status: 'SUCCESS' }] } } } },
    expectClean: false,
    mustMention: 'identifier shape',
  },
  {
    name: 'mergeabilityChecks-bad-status-unrecognized-value',
    fn: violationsForMergeabilityChecks,
    input: { data: { project: { mergeRequest: { mergeabilityChecks: [{ identifier: 'CI_MUST_PASS', status: 'PASSED' }] } } } },
    expectClean: false,
    mustMention: 'unrecognized status',
  },
  {
    name: 'mergeabilityChecks-status-inactive-is-not-a-violation',
    fn: violationsForMergeabilityChecks,
    // INACTIVE is the host's OWN not-applicable representation (measured
    // live on MERGE_TIME/NEED_REBASE) — a legitimate vocabulary value, never
    // a shape defect.
    input: { data: { project: { mergeRequest: { mergeabilityChecks: [{ identifier: 'MERGE_TIME', status: 'INACTIVE' }] } } } },
    expectClean: true,
  },
  {
    name: 'mergeabilityChecks-status-checking-is-not-a-violation',
    fn: violationsForMergeabilityChecks,
    input: { data: { project: { mergeRequest: { mergeabilityChecks: [{ identifier: 'CI_MUST_PASS', status: 'CHECKING' }] } } } },
    expectClean: true,
  },
  {
    name: 'mergeabilityChecks-empty-list-is-not-a-violation',
    fn: violationsForMergeabilityChecks,
    input: { data: { project: { mergeRequest: { mergeabilityChecks: [] } } } },
    expectClean: true,
  },
  {
    name: 'mergeabilityChecks-entry-missing-identifier-or-status',
    fn: violationsForMergeabilityChecks,
    input: { data: { project: { mergeRequest: { mergeabilityChecks: [{ status: 'SUCCESS' }, { identifier: 'CONFLICT' }] } } } },
    expectClean: false,
  },
  {
    name: 'workItemTypes-good',
    fn: violationsForWorkItemTypesResponse,
    input: { data: { project: { workItemTypes: { nodes: [{ id: 'gid://gitlab/WorkItems::Type/1', name: 'Issue' }, { id: 'gid://gitlab/WorkItems::Type/5', name: 'Task' }] } } } },
    expectClean: true,
  },
  {
    name: 'workItemTypes-bad-missing-task',
    fn: violationsForWorkItemTypesResponse,
    input: { data: { project: { workItemTypes: { nodes: [{ id: 'gid://gitlab/WorkItems::Type/1', name: 'Issue' }] } } } },
    expectClean: false,
  },
  {
    name: 'workItems-good',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [GOOD_WORK_ITEM_NODE] } } } },
    expectClean: true,
  },
  {
    name: 'workItems-bad-286-state-vocabulary',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_286] } } } },
    expectClean: false,
    mustMention: '#286',
  },
  {
    name: 'workItems-bad-r1-workItemType-name-case-typo',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_TYPE_TYPO] } } } },
    expectClean: false,
  },
  {
    name: 'workItems-bad-r1-missing-milestone-widget',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_NO_MILESTONE_WIDGET] } } } },
    expectClean: false,
  },
  {
    name: 'workItems-bad-r1-missing-hierarchy-widget',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_NO_HIERARCHY_WIDGET] } } } },
    expectClean: false,
  },
  {
    name: 'workItems-bad-r1-milestone-state-vocabulary',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_MILESTONE_STATE_TYPO] } } } },
    expectClean: false,
  },
  {
    name: 'workItems-bad-r1-hierarchy-children-null-shape',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_CHILDREN_NULL] } } } },
    expectClean: false,
  },
  {
    name: 'workItems-bad-r1-description-value-wrong-type',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_DESCRIPTION_WRONG_TYPE] } } } },
    expectClean: false,
  },
  {
    name: 'workItems-good-assigned',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [GOOD_WORK_ITEM_NODE_ASSIGNED] } } } },
    expectClean: true,
  },
  {
    name: 'workItems-bad-582-missing-assignees-widget',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_NO_ASSIGNEES_WIDGET] } } } },
    expectClean: false,
  },
  {
    name: 'workItems-bad-582-assignee-id-not-a-gid',
    fn: violationsForWorkItemsResponse,
    input: { data: { project: { workItems: { nodes: [BAD_WORK_ITEM_NODE_ASSIGNEE_BAD_ID] } } } },
    expectClean: false,
  },
  {
    name: 'graphqlIssuesMilestoneState-good',
    fn: violationsForGraphqlIssuesMilestoneState,
    input: { data: { project: { issues: { nodes: [{ iid: '402', state: 'closed' }, { iid: '87', state: 'opened' }] } } } },
    expectClean: true,
  },
  {
    // PROVED-CATCHES-#403: byte-for-byte the shape milestone-reconcile-adoption.sh's
    // own broken regex (`grep -oE '"state":"(OPEN|CLOSED)"'`) demanded and the
    // live instance never sends — an uppercase state on a Project.issues node.
    // A fake seeded with this value would have hidden the same defect a
    // second time; this fixture is what proves this contract point would not
    // let it.
    name: 'graphqlIssuesMilestoneState-bad-403-uppercase-state-vocabulary',
    fn: violationsForGraphqlIssuesMilestoneState,
    input: { data: { project: { issues: { nodes: [{ iid: '402', state: 'CLOSED' }] } } } },
    expectClean: false,
    mustMention: '#403',
  },
  {
    name: 'graphqlIssuesMilestoneState-bad-iid-not-string',
    fn: violationsForGraphqlIssuesMilestoneState,
    input: { data: { project: { issues: { nodes: [{ iid: 402, state: 'closed' }] } } } },
    expectClean: false,
  },
  {
    name: 'restProject-good',
    fn: violationsForRestProject,
    input: { id: 3, path_with_namespace: 'kekrop-lab/agent-core/instructions', default_branch: 'master' },
    expectClean: true,
  },
  {
    name: 'restProject-bad-missing-default-branch',
    fn: violationsForRestProject,
    input: { id: 3, path_with_namespace: 'kekrop-lab/agent-core/instructions' },
    expectClean: false,
  },
  {
    name: 'restProjectSettings-good',
    fn: violationsForRestProjectSettings,
    input: {
      merge_method: 'merge',
      squash_option: 'default_off',
      remove_source_branch_after_merge: true,
      only_allow_merge_if_pipeline_succeeds: false,
      only_allow_merge_if_all_discussions_are_resolved: true,
      default_branch: 'master',
    },
    expectClean: true,
  },
  {
    name: 'restProjectSettings-bad-merge-method-vocabulary',
    fn: violationsForRestProjectSettings,
    input: {
      merge_method: 'squash-and-merge-not-a-real-value',
      squash_option: 'default_off',
      remove_source_branch_after_merge: true,
      only_allow_merge_if_pipeline_succeeds: false,
      only_allow_merge_if_all_discussions_are_resolved: true,
      default_branch: 'master',
    },
    expectClean: false,
  },
  {
    name: 'restProjectSettings-bad-boolean-as-string',
    fn: violationsForRestProjectSettings,
    input: {
      merge_method: 'merge',
      squash_option: 'default_off',
      remove_source_branch_after_merge: 'true',
      only_allow_merge_if_pipeline_succeeds: false,
      only_allow_merge_if_all_discussions_are_resolved: true,
      default_branch: 'master',
    },
    expectClean: false,
  },
  {
    name: 'restProjectSettings-bad-missing-default-branch',
    fn: violationsForRestProjectSettings,
    input: {
      merge_method: 'merge',
      squash_option: 'default_off',
      remove_source_branch_after_merge: true,
      only_allow_merge_if_pipeline_succeeds: false,
      only_allow_merge_if_all_discussions_are_resolved: true,
    },
    expectClean: false,
  },
  {
    name: 'restProjectRegistry-good',
    fn: violationsForRestProjectRegistry,
    input: {
      container_registry_access_level: 'private',
      container_expiration_policy: { enabled: true, cadence: '7d', keep_n: 10, older_than: '30d', name_regex: null, name_regex_keep: '.*' },
    },
    expectClean: true,
  },
  {
    name: 'restProjectRegistry-good-no-policy-object',
    fn: violationsForRestProjectRegistry,
    input: { container_registry_access_level: 'disabled' },
    expectClean: true,
  },
  {
    name: 'restProjectRegistry-bad-access-level-vocabulary',
    fn: violationsForRestProjectRegistry,
    input: { container_registry_access_level: 'public' },
    expectClean: false,
  },
  {
    name: 'restProjectRegistry-bad-cadence-vocabulary',
    fn: violationsForRestProjectRegistry,
    input: { container_registry_access_level: 'enabled', container_expiration_policy: { cadence: '2d' } },
    expectClean: false,
  },
  {
    name: 'restProjectRegistry-bad-enabled-as-string',
    fn: violationsForRestProjectRegistry,
    input: { container_registry_access_level: 'enabled', container_expiration_policy: { enabled: 'true' } },
    expectClean: false,
  },
  {
    name: 'restIssue-good',
    fn: violationsForRestIssue,
    input: {
      iid: 30,
      title: 'x',
      web_url: 'http://localhost:8929/kekrop-lab/agent-core/instructions/-/issues/30',
      state: 'opened',
      labels: ['kind::chore', 'repo::agent-core'],
      issue_type: 'task',
      type: 'TASK',
      milestone: { id: 137, iid: 46, title: 'v2.1.0', state: 'active' },
    },
    expectClean: true,
  },
  {
    name: 'restIssue-good-no-milestone',
    // milestone: null is a legitimate, common value (no milestone assigned) —
    // its own field checks must not fire.
    fn: violationsForRestIssue,
    input: {
      iid: 30,
      title: 'x',
      web_url: 'http://localhost:8929/x',
      state: 'opened',
      labels: [],
      issue_type: 'issue',
      type: 'ISSUE',
      milestone: null,
    },
    expectClean: true,
  },
  {
    // TASK #478 — the field this Task added a check for.
    name: 'restIssue-good-closed',
    fn: violationsForRestIssue,
    input: {
      iid: 30,
      title: 'x',
      web_url: 'http://localhost:8929/x',
      state: 'closed',
      closed_at: '2026-09-03T17:53:14.723Z',
      labels: [],
      issue_type: 'task',
      type: 'TASK',
      milestone: null,
    },
    expectClean: true,
  },
  {
    // TASK #478 — an issue reporting state:"closed" with no closed_at at
    // all is exactly the shape mineReportFields would otherwise silently
    // treat as "not a string", falling through to its own "otherwise stamp
    // the tool's own clock" branch as though the item were still open.
    name: 'restIssue-bad-478-closed-missing-closed-at',
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', web_url: 'http://localhost:8929/x', state: 'closed', labels: [], issue_type: 'task', type: 'TASK', milestone: null },
    mustMention: 'closed_at',
    expectClean: false,
  },
  {
    // TASK #329 — the field this Task added a check for.
    name: 'restIssue-bad-329-web-url-missing',
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', state: 'opened', labels: [], issue_type: 'task', type: 'TASK', milestone: null },
    mustMention: 'web_url',
    expectClean: false,
  },
  {
    name: 'restIssue-bad-graphql-vocabulary-leaked-into-rest',
    fn: violationsForRestIssue,
    input: {
      iid: 30, title: 'x', web_url: 'http://localhost:8929/x', state: 'OPEN', labels: [], issue_type: 'task',
      type: 'TASK', milestone: null,
    },
    expectClean: false,
  },
  {
    // Review thread (MR !312 line 341, #289): the exact live experiment
    // reproduced — an issue object missing/mistyping labels, milestone AND
    // issue_type/type all at once passed with zero violations before this
    // rework (rework #289 r2).
    name: 'restIssue-bad-r2-labels-milestone-type-all-missing',
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', state: 'opened' },
    expectClean: false,
  },
  {
    name: 'restIssue-bad-r2-labels-not-array',
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', state: 'opened', labels: undefined, issue_type: 'task', type: 'TASK', milestone: null },
    expectClean: false,
  },
  {
    name: 'restIssue-bad-r2-type-vocabulary-mismatch',
    // Neither vocabulary — a divergence aimed squarely at the field group
    // just classified, not merely at "missing".
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', state: 'opened', labels: [], issue_type: 'incident', type: 'INCIDENT', milestone: null },
    expectClean: false,
  },
  {
    name: 'restIssue-bad-r2-milestone-id-wrong-type',
    // The GraphQL/REST milestone.id split, one field over: a GraphQL gid
    // STRING leaked into a REST-shaped milestone ref, where it must be a
    // NUMBER.
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', state: 'opened', labels: [], issue_type: 'task', type: 'TASK', milestone: { id: 'gid://gitlab/Milestone/137', title: 'v2.1.0', state: 'active' } },
    expectClean: false,
  },
  {
    name: 'restIssue-bad-r2-milestone-state-vocabulary',
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', state: 'opened', labels: [], issue_type: 'task', type: 'TASK', milestone: { id: 137, title: 'v2.1.0', state: 'ACTIVE' } },
    expectClean: false,
  },
  {
    // "Attack your own result" — confirming NOT_COVERED is truthful, not a
    // blind spot: tests/mcp-gitlab-legacy.test.sh's and
    // tests/mcp-gitlab-work-items.test.sh's own PUT .../issues/:iid stub
    // returns a DISTINCT, narrower shape ({iid, title, description}, no
    // state/labels/milestone/type at all — NOT_COVERED's own words). Fed
    // through this SAME assertion function, that shape is (rightly) NOT
    // clean — so the reason it is never checked live is genuinely "no
    // mutation, ever" (scope), never "the assertion function would not have
    // caught it anyway".
    name: 'restIssue-not-covered-put-shape-would-fail-if-ever-checked',
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', description: 'y' },
    expectClean: false,
  },
  {
    // TASK #592 — the field this Task added a check for: the "absent
    // milestone" vocabulary, not only the "present milestone" shape
    // (already covered above). A response carrying no `milestone` key at
    // all — as opposed to `milestone: null` — is exactly the shape
    // item-unschedule.cjs's own assertMilestoneCleared() would otherwise
    // silently misread.
    name: 'restIssue-bad-592-milestone-key-missing',
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', web_url: 'http://localhost:8929/x', state: 'opened', labels: [], issue_type: 'task', type: 'TASK' },
    mustMention: 'milestone',
    expectClean: false,
  },
  {
    // TASK #592 — "absent" represented as some OTHER falsy value (here:
    // `false`) rather than exactly `null`. assertMilestoneCleared()
    // strict-compares against `null`, so this shape must be flagged too.
    name: 'restIssue-bad-592-milestone-absent-not-null',
    fn: violationsForRestIssue,
    input: { iid: 30, title: 'x', web_url: 'http://localhost:8929/x', state: 'opened', labels: [], issue_type: 'task', type: 'TASK', milestone: false },
    mustMention: 'milestone',
    expectClean: false,
  },
  {
    name: 'restMergeRequest-good',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70,
      state: 'opened',
      labels: ['kind::chore'],
      draft: false,
      web_url: 'http://localhost:8929/kekrop-lab/agent-core/instructions/-/merge_requests/70',
      source_branch: 'task/70-some-slug',
      target_branch: 'master',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: some MR',
      description: 'why this MR exists',
      sha: 'c'.repeat(40),
      head_pipeline: { id: 2840, status: 'success', sha: 'c'.repeat(40) },
      changes_count: '3',
    },
    expectClean: true,
  },
  {
    name: 'restMergeRequest-good-no-head-pipeline',
    // head_pipeline: null/absent is a legitimate value (no pipeline yet) —
    // its own field checks must not fire.
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70,
      state: 'opened',
      labels: [],
      draft: false,
      web_url: 'http://localhost:8929/x',
      source_branch: 'chore/agent-core-v2.0.1',
      target_branch: 'master',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: some MR',
      description: '',
      sha: 'c'.repeat(40),
      head_pipeline: null,
      // The overflow shape ("1000+") is a legitimate value too — mr-merge.cjs
      // treats it as its own distinct refusal, never a malformed field.
      changes_count: '1000+',
    },
    expectClean: true,
  },
  {
    name: 'restMergeRequest-bad-unknown-state',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70,
      state: 'draft',
      labels: [],
      draft: false,
      web_url: 'http://localhost:8929/x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: some MR',
      description: '',
      sha: 'c'.repeat(40),
      head_pipeline: null,
    },
    expectClean: false,
  },
  {
    // Review thread 2 (line 221): the exact live experiment reproduced — an
    // MR object with draft/diff_refs/web_url entirely absent passed with
    // zero violations before this rework.
    name: 'restMergeRequest-bad-r1-missing-draft-diffrefs-weburl',
    fn: violationsForRestMergeRequest,
    input: { iid: 1, state: 'opened', labels: [] },
    expectClean: false,
  },
  {
    name: 'restMergeRequest-bad-r1-draft-wrong-type',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70,
      state: 'opened',
      labels: [],
      draft: 'true', // string, not boolean — mr-create.cjs/mr-merge.cjs both strict-compare against the boolean
      web_url: 'http://localhost:8929/x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: some MR',
      description: '',
      sha: 'c'.repeat(40),
      head_pipeline: null,
    },
    expectClean: false,
  },
  {
    // Rework #289 r2's own new divergence experiments — the four fields
    // mr-merge.cjs reads that r1 left unchecked: title, description, the
    // top-level sha (distinct from diff_refs.head_sha), head_pipeline.
    name: 'restMergeRequest-bad-r2-title-missing',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      description: '', sha: 'c'.repeat(40), head_pipeline: null,
    },
    expectClean: false,
  },
  {
    name: 'restMergeRequest-bad-r2-description-wrong-type',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: x', description: 12345, sha: 'c'.repeat(40), head_pipeline: null,
    },
    expectClean: false,
  },
  {
    name: 'restMergeRequest-bad-r2-sha-short',
    // The exact live divergence this field's own comment warns about: a
    // short/invalid top-level sha, diff_refs itself still perfectly valid.
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: x', description: '', sha: 'deadbeef', head_pipeline: null,
    },
    expectClean: false,
  },
  {
    name: 'restMergeRequest-bad-r2-head-pipeline-status-wrong-type',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: x', description: '', sha: 'c'.repeat(40), head_pipeline: { id: 1, status: 200 },
    },
    expectClean: false,
  },
  {
    // #980: a head pipeline without its sha can never be matched to the MR head sha.
    name: 'restMergeRequest-bad-head-pipeline-sha-missing',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: x', description: '', sha: 'c'.repeat(40), head_pipeline: { id: 1, status: 'success' },
    },
    expectClean: false,
  },
  {
    // Task #317's own new divergence experiment — the exact live gap that
    // motivated it: source_branch entirely absent, otherwise a fully valid
    // MR. mr-merge.cjs's isRevendorMr leg tolerates this defensively at its
    // own read site (`String(mr.source_branch || '')` falls back to the
    // empty string, matching no revendor pattern), but the oracle must
    // still flag the missing field rather than silently agree with it.
    name: 'restMergeRequest-bad-317-source-branch-missing',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: x', description: '', sha: 'c'.repeat(40), head_pipeline: null,
    },
    mustMention: 'source_branch',
    expectClean: false,
  },
  {
    // TASK #477 — mutation-proof for the target_branch check just added:
    // an otherwise fully valid MR missing ONLY target_branch (source_branch
    // present, mirroring restMergeRequest-bad-317's own shape in reverse).
    name: 'restMergeRequest-bad-477-target-branch-missing',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      source_branch: 'task/477-x',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: x', description: '', sha: 'c'.repeat(40), head_pipeline: null,
    },
    mustMention: 'target_branch',
    expectClean: false,
  },
  {
    // #516 rework r1 — mutation-proof for the changes_count check just
    // added: an otherwise fully valid MR missing ONLY changes_count.
    name: 'restMergeRequest-bad-516-changes-count-missing',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      source_branch: 'task/516-x', target_branch: 'master',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: x', description: '', sha: 'c'.repeat(40), head_pipeline: null,
    },
    mustMention: 'changes_count',
    expectClean: false,
  },
  {
    // #516 rework r1 — same check, a malformed value (not GitLab's own
    // "<digits>" or "<digits>+" shape) rather than an absent field.
    name: 'restMergeRequest-bad-516-changes-count-malformed',
    fn: violationsForRestMergeRequest,
    input: {
      iid: 70, state: 'opened', labels: [], draft: false, web_url: 'http://localhost:8929/x',
      source_branch: 'task/516-x', target_branch: 'master',
      diff_refs: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), start_sha: 'a'.repeat(40) },
      title: 'Draft: x', description: '', sha: 'c'.repeat(40), head_pipeline: null,
      changes_count: 'many',
    },
    mustMention: 'changes_count',
    expectClean: false,
  },
  {
    // "Attack your own result" #2: tests/mcp-gitlab-status.test.sh's own
    // PUT-only, add-labels-only merge_requests/:iid stub returns a much
    // narrower {iid, labels} shape (NOT_COVERED's own words). Fed through
    // this assertion function it is (rightly) NOT clean either — the same
    // honesty check as restIssue's own, for the other contract point that
    // has a distinct NOT_COVERED PUT shape.
    name: 'restMergeRequest-not-covered-put-shape-would-fail-if-ever-checked',
    fn: violationsForRestMergeRequest,
    input: { iid: 70, labels: ['review::approved'] },
    expectClean: false,
  },
  {
    // Rework #289 r3's own new divergence experiments (MR !312 line 520):
    // the LIST-shaped entry mr-list.cjs itself actually reads.
    name: 'restMergeRequestListEntry-good',
    fn: violationsForRestMergeRequestListEntry,
    input: {
      iid: 70,
      title: 'Draft: some MR',
      state: 'opened',
      draft: true,
      source_branch: 'task/70-some-slug',
      target_branch: 'master',
      web_url: 'http://localhost:8929/kekrop-lab/agent-core/instructions/-/merge_requests/70',
    },
    expectClean: true,
  },
  {
    // The exact defect this thread named: a list entry with source_branch/
    // target_branch entirely absent (the pre-r3 shape) passed with zero
    // violations, because nothing ever ran a list entry through any
    // assertion function at all.
    name: 'restMergeRequestListEntry-bad-r3-source-target-branch-missing',
    fn: violationsForRestMergeRequestListEntry,
    input: { iid: 70, title: 'Draft: some MR', state: 'opened', draft: true, web_url: 'http://localhost:8929/x' },
    expectClean: false,
  },
  {
    name: 'restMergeRequestListEntry-bad-r3-draft-wrong-type',
    fn: violationsForRestMergeRequestListEntry,
    input: {
      iid: 70, title: 'Draft: some MR', state: 'opened', draft: 'true',
      source_branch: 'task/70-x', target_branch: 'master', web_url: 'http://localhost:8929/x',
    },
    expectClean: false,
  },
  {
    name: 'restMergeRequestListEntry-bad-r3-unknown-state',
    fn: violationsForRestMergeRequestListEntry,
    input: {
      iid: 70, title: 'Draft: some MR', state: 'draft', draft: true,
      source_branch: 'task/70-x', target_branch: 'master', web_url: 'http://localhost:8929/x',
    },
    expectClean: false,
  },
  {
    name: 'restPipeline-good',
    fn: violationsForRestPipeline,
    input: {
      id: 100,
      status: 'success',
      source: 'merge_request_event',
      ref: 'refs/merge-requests/312/head',
      sha: 'd'.repeat(40),
      created_at: '2026-08-24T09:52:29.501Z',
      updated_at: '2026-08-24T09:58:28.458Z',
      web_url: 'http://localhost:8929/kekrop-lab/agent-core/instructions/-/pipelines/100',
      duration: 180,
    },
    expectClean: true,
  },
  {
    name: 'restPipeline-good-duration-null-still-running',
    // duration: null is legitimate while a pipeline is still running — its
    // own check must not fire.
    fn: violationsForRestPipeline,
    input: {
      id: 100, status: 'running', source: 'push', ref: 'master', sha: 'd'.repeat(40),
      created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:52:29.501Z',
      web_url: 'http://localhost:8929/x', duration: null,
    },
    expectClean: true,
  },
  {
    name: 'restPipeline-bad-unknown-status',
    fn: violationsForRestPipeline,
    input: {
      id: 100, status: 'ok', source: 'push', ref: 'master', sha: 'd'.repeat(40),
      created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:52:29.501Z',
      web_url: 'http://localhost:8929/x', duration: 10,
    },
    expectClean: false,
  },
  {
    // Rework #289 r2's own new divergence experiment: the exact list-vs-single
    // shape gap this rework closed — a list-shaped entry (no `duration` key
    // at all) fed straight to the assertion function IS flagged, confirming
    // the discover-then-fetch-single restructuring above was necessary, not
    // cosmetic.
    name: 'restPipeline-bad-r2-list-shape-missing-duration-key-is-fine-but-missing-source-is-not',
    fn: violationsForRestPipeline,
    input: {
      id: 100, status: 'success', ref: 'master', sha: 'd'.repeat(40),
      created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:52:29.501Z', web_url: 'http://localhost:8929/x',
      // source deliberately omitted
    },
    expectClean: false,
  },
  {
    name: 'restPipeline-bad-r2-sha-invalid',
    fn: violationsForRestPipeline,
    input: {
      id: 100, status: 'success', source: 'push', ref: 'master', sha: 'not-a-sha',
      created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:52:29.501Z', web_url: 'http://localhost:8929/x', duration: 10,
    },
    expectClean: false,
  },
  {
    name: 'restPipeline-bad-r2-duration-wrong-type',
    fn: violationsForRestPipeline,
    input: {
      id: 100, status: 'success', source: 'push', ref: 'master', sha: 'd'.repeat(40),
      created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:52:29.501Z', web_url: 'http://localhost:8929/x', duration: '180',
    },
    expectClean: false,
  },
  {
    // Rework #289 r3's own new divergence experiments: the LIST-shaped entry
    // pipeline-list.cjs itself actually reads — genuinely absent `duration`
    // (unlike violationsForRestPipeline, this function does not even ask for
    // it, since pipeline-list.cjs never reads it).
    name: 'restPipelineListEntry-good',
    fn: violationsForRestPipelineListEntry,
    input: {
      id: 100, status: 'success', source: 'push', ref: 'master', sha: 'd'.repeat(40),
      created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:58:28.458Z',
      web_url: 'http://localhost:8929/kekrop-lab/agent-core/instructions/-/pipelines/100',
    },
    expectClean: true,
  },
  {
    // The exact regression this round's own re-derivation found: r2's
    // restructuring stopped checking the LIST response at all, so a list
    // entry missing `source` (the field pipeline-list.cjs reports back as
    // "kind") would have passed with zero violations from r2 onward.
    name: 'restPipelineListEntry-bad-r3-source-missing',
    fn: violationsForRestPipelineListEntry,
    input: {
      id: 100, status: 'success', ref: 'master', sha: 'd'.repeat(40),
      created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:58:28.458Z', web_url: 'http://localhost:8929/x',
    },
    expectClean: false,
  },
  {
    name: 'restPipelineListEntry-bad-r3-sha-invalid',
    fn: violationsForRestPipelineListEntry,
    input: {
      id: 100, status: 'success', source: 'push', ref: 'master', sha: 'not-a-sha',
      created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:58:28.458Z', web_url: 'http://localhost:8929/x',
    },
    expectClean: false,
  },
  {
    // Task #949 — the filtered list the merge gate's covered-pipelines
    // resolution reads: every entry matches the requested ref/sha/source.
    name: 'restPipelineFilteredList-good',
    fn: violationsForRestPipelineFilteredList,
    input: {
      filters: { ref: 'task/949-x', sha: 'd'.repeat(40), source: 'push' },
      list: [{
        id: 100, status: 'success', source: 'push', ref: 'task/949-x', sha: 'd'.repeat(40),
        created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:58:28.458Z', web_url: 'http://localhost:8929/x',
      }],
    },
    expectClean: true,
  },
  {
    // A server that ignored the sha filter returns another commit's pipeline.
    name: 'restPipelineFilteredList-bad-sha-filter-ignored',
    fn: violationsForRestPipelineFilteredList,
    input: {
      filters: { ref: 'task/949-x', sha: 'd'.repeat(40), source: 'push' },
      list: [{
        id: 100, status: 'success', source: 'push', ref: 'task/949-x', sha: 'e'.repeat(40),
        created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:58:28.458Z', web_url: 'http://localhost:8929/x',
      }],
    },
    expectClean: false,
  },
  {
    name: 'restPipelineFilteredList-bad-source-filter-ignored',
    fn: violationsForRestPipelineFilteredList,
    input: {
      filters: { ref: 'task/949-x', sha: 'd'.repeat(40), source: 'push' },
      list: [{
        id: 100, status: 'success', source: 'merge_request_event', ref: 'task/949-x', sha: 'd'.repeat(40),
        created_at: '2026-08-24T09:52:29.501Z', updated_at: '2026-08-24T09:58:28.458Z', web_url: 'http://localhost:8929/x',
      }],
    },
    expectClean: false,
  },
  {
    name: 'restPipelineFilteredList-bad-not-an-array',
    fn: violationsForRestPipelineFilteredList,
    input: { filters: { ref: 'a', sha: 'd'.repeat(40), source: 'push' }, list: { message: 'x' } },
    expectClean: false,
  },
  {
    // TASK #329 — the fixture shape tests/mcp-gitlab-pipeline-jobs.test.sh's
    // own stub server actually returns (its 'build'/success job).
    name: 'restPipelineJob-good',
    fn: violationsForRestPipelineJob,
    input: {
      id: 5001, name: 'build', stage: 'build', status: 'success', duration: 12.5,
      web_url: 'https://example.test/jobs/5001', allow_failure: false,
    },
    expectClean: true,
  },
  {
    // The stub's own 'lint'/skipped job — duration: null is legitimate (never run).
    name: 'restPipelineJob-good-duration-null-skipped',
    fn: violationsForRestPipelineJob,
    input: {
      id: 5003, name: 'lint', stage: 'test', status: 'skipped', duration: null,
      web_url: 'https://example.test/jobs/5003', allow_failure: true,
    },
    expectClean: true,
  },
  {
    // TASK #662 — the "report present" body tests/mcp-gitlab-release-plan-executed-tests.test.sh's own stub returns.
    name: 'restTestReportSummary-good-with-report',
    fn: violationsForRestTestReportSummary,
    input: {
      total: { time: 1.5, count: 100, success: 98, failed: 1, skipped: 1, error: 0, suite_error: null },
      test_suites: [{ name: 'rspec', total_time: 1.5, total_count: 100, success_count: 98, failed_count: 1, skipped_count: 1, error_count: 0, build_ids: [1], suite_error: null }],
    },
    expectClean: true,
  },
  {
    // TASK #662 — the "no report uploaded" body: HTTP 200, all-zero total, empty suites.
    name: 'restTestReportSummary-good-no-report-all-zero',
    fn: violationsForRestTestReportSummary,
    input: { total: { time: 0, count: 0, success: 0, failed: 0, skipped: 0, error: 0, suite_error: null }, test_suites: [] },
    expectClean: true,
  },
  {
    // TASK #662 — a fake that carried the count under a different key (the #286 class).
    name: 'restTestReportSummary-bad-662-count-missing',
    fn: violationsForRestTestReportSummary,
    input: { total: { time: 0, total: 5, success: 5, failed: 0, skipped: 0, error: 0 }, test_suites: [] },
    expectClean: false,
    mustMention: 'total.count',
  },
  {
    name: 'restTestReportSummary-bad-662-count-as-string',
    fn: violationsForRestTestReportSummary,
    input: { total: { time: 0, count: '5', success: 5, failed: 0, skipped: 0, error: 0 }, test_suites: [] },
    expectClean: false,
    mustMention: 'total.count',
  },
  {
    name: 'restTestReportSummary-bad-662-no-total',
    fn: violationsForRestTestReportSummary,
    input: { test_suites: [] },
    expectClean: false,
    mustMention: 'total object',
  },
  {
    name: 'restPipelineJob-bad-329-missing-name-stage-weburl',
    fn: violationsForRestPipelineJob,
    input: { id: 5001, status: 'success', duration: 12.5 },
    expectClean: false,
  },
  {
    // rework r1 on #624: allow_failure missing entirely — evaluateBarrierLeg()'s
    // own "never play into an already-broken branch" guard reads this field
    // to tell a genuine pipeline failure apart from one GitLab itself does
    // not fail the pipeline for; a response that omits it must not pass.
    name: 'restPipelineJob-bad-624-allow-failure-missing',
    fn: violationsForRestPipelineJob,
    input: {
      id: 5002, name: 'test', stage: 'test', status: 'failed', duration: 3.1,
      web_url: 'https://example.test/jobs/5002',
    },
    mustMention: 'allow_failure',
    expectClean: false,
  },
  {
    name: 'restPipelineJob-bad-624-allow-failure-wrong-type',
    fn: violationsForRestPipelineJob,
    input: {
      id: 5002, name: 'test', stage: 'test', status: 'failed', duration: 3.1,
      web_url: 'https://example.test/jobs/5002', allow_failure: 'false',
    },
    mustMention: 'allow_failure',
    expectClean: false,
  },
  {
    name: 'restPipelineJob-bad-329-status-vocabulary-mismatch',
    fn: violationsForRestPipelineJob,
    input: {
      id: 5001, name: 'build', stage: 'build', status: 'GraphQL-shaped-status',
      duration: 12.5, web_url: 'https://example.test/jobs/5001',
    },
    mustMention: 'status vocabulary mismatch',
    expectClean: false,
  },
  {
    name: 'restPipelineJob-bad-329-duration-wrong-type',
    fn: violationsForRestPipelineJob,
    input: {
      id: 5001, name: 'build', stage: 'build', status: 'success',
      duration: '12.5', web_url: 'https://example.test/jobs/5001',
    },
    mustMention: 'duration',
    expectClean: false,
  },
  {
    // TASK #367 — the fixture shape tests/mcp-gitlab-missing-ops.test.sh's
    // own single-job-by-id stub actually returns (its running job/800).
    // job-cancel.cjs's own precheck reads only `status` off this response —
    // the extra id/name/web_url fields here are exactly as real GitLab sends
    // them, never checked by this function, and their presence is not itself
    // a violation either way.
    name: 'restJob-good',
    fn: violationsForRestJob,
    input: { id: 800, name: 'build', status: 'running', web_url: 'w-job-800' },
    expectClean: true,
  },
  {
    // The stub's own terminal job/801 — job_cancel's own precheck reads this
    // exact shape for an already-finished job too (the refusal path).
    name: 'restJob-good-terminal-status',
    fn: violationsForRestJob,
    input: { id: 801, name: 'build', status: 'success', web_url: 'w-job-801' },
    expectClean: true,
  },
  {
    name: 'restJob-good-artifacts',
    fn: violationsForRestJob,
    input: {
      id: 802, name: 'build', status: 'success', web_url: 'w-job-802',
      artifacts_file: { filename: 'artifacts.zip', size: 1234 }, artifacts_expire_at: '2026-11-03T05:00:00.000Z',
    },
    expectClean: true,
  },
  {
    name: 'restJob-good-artifacts-keys-absent-or-null',
    fn: violationsForRestJob,
    input: { id: 803, name: 'build', status: 'success', web_url: 'w-job-803', artifacts_file: null, artifacts_expire_at: null },
    expectClean: true,
  },
  {
    name: 'restJob-bad-artifacts-file-shape',
    fn: violationsForRestJob,
    input: { id: 802, name: 'build', status: 'success', web_url: 'w', artifacts_file: { filename: 'a.zip' } },
    mustMention: 'artifacts_file shape mismatch',
    expectClean: false,
  },
  {
    name: 'restJob-bad-artifacts-expire-at-not-iso',
    fn: violationsForRestJob,
    input: { id: 802, name: 'build', status: 'success', web_url: 'w', artifacts_expire_at: 'next tuesday' },
    mustMention: 'artifacts_expire_at',
    expectClean: false,
  },
  {
    name: 'restJob-bad-367-status-vocabulary-mismatch',
    fn: violationsForRestJob,
    input: { id: 800, name: 'build', status: 'GraphQL-shaped-status', web_url: 'w-job-800' },
    mustMention: 'status vocabulary mismatch',
    expectClean: false,
  },
  {
    name: 'restJob-bad-367-status-missing',
    fn: violationsForRestJob,
    input: { id: 800, name: 'build', web_url: 'w-job-800' },
    mustMention: 'status vocabulary mismatch',
    expectClean: false,
  },
  {
    name: 'restMilestone-good',
    fn: violationsForRestMilestone,
    input: {
      id: 10, iid: 5, title: 'v2.1.0', state: 'active',
      description: 'some milestone', due_date: null, start_date: null,
      web_url: 'http://localhost:8929/kekrop-lab/agent-core/instructions/-/milestones/5',
    },
    expectClean: true,
  },
  {
    name: 'restMilestone-bad-unknown-state',
    fn: violationsForRestMilestone,
    input: {
      id: 10, iid: 5, title: 'v2.1.0', state: 'ACTIVE',
      description: null, due_date: null, start_date: null, web_url: 'http://localhost:8929/x',
    },
    expectClean: false,
  },
  {
    // Rework #289 r2's own new divergence experiments — milestone-list.cjs/
    // milestone-get.cjs's own reshaped fields, previously entirely unchecked.
    name: 'restMilestone-bad-r2-missing-title-and-weburl',
    fn: violationsForRestMilestone,
    input: { id: 10, iid: 5, state: 'active', description: null, due_date: null, start_date: null },
    expectClean: false,
  },
  {
    name: 'restMilestone-bad-r2-due-date-wrong-type',
    fn: violationsForRestMilestone,
    input: {
      id: 10, iid: 5, title: 'v2.1.0', state: 'active',
      description: null, due_date: 20260901, start_date: null, web_url: 'http://localhost:8929/x',
    },
    expectClean: false,
  },
  {
    name: 'restBranch-good',
    fn: violationsForRestBranch,
    input: { name: 'master', commit: { id: 'a'.repeat(40) }, protected: true, default: true, merged: false },
    expectClean: true,
  },
  {
    name: 'restBranch-bad-short-sha',
    fn: violationsForRestBranch,
    input: { name: 'master', commit: { id: 'deadbeef' }, protected: true, default: true, merged: false },
    expectClean: false,
  },
  {
    // Rework #289 r2's own new divergence experiment: protected/default/merged
    // entirely absent — branch-get.cjs reads all three directly.
    name: 'restBranch-bad-r2-protected-default-merged-missing',
    fn: violationsForRestBranch,
    input: { name: 'master', commit: { id: 'a'.repeat(40) } },
    expectClean: false,
  },
  {
    name: 'restBranch-bad-r2-protected-wrong-type',
    fn: violationsForRestBranch,
    input: { name: 'master', commit: { id: 'a'.repeat(40) }, protected: 'true', default: true, merged: false },
    expectClean: false,
  },
  {
    // TASK #429 — release-get.cjs/release-list.cjs's own new reader.
    name: 'restRelease-good',
    fn: violationsForRestRelease,
    input: {
      tag_name: 'v2.0.11', name: 'v2.0.11', description: 'Release notes body.',
      released_at: '2026-08-30T00:00:00.000Z', created_at: '2026-08-30T00:00:00.000Z',
    },
    expectClean: true,
  },
  {
    // release-get.cjs's own load-bearing case: an EMPTY description is a
    // real, meaningful value, never a violation on its own.
    name: 'restRelease-good-empty-description',
    fn: violationsForRestRelease,
    input: {
      tag_name: 'v9.9.9-empty-notes', name: 'v9.9.9-empty-notes', description: '',
      released_at: '2026-08-30T00:00:00.000Z', created_at: '2026-08-30T00:00:00.000Z',
    },
    expectClean: true,
  },
  {
    name: 'restRelease-bad-missing-tag-name',
    fn: violationsForRestRelease,
    input: { name: 'v2.0.11', description: 'x', released_at: null, created_at: '2026-08-30T00:00:00.000Z' },
    mustMention: 'missing/invalid tag_name',
    expectClean: false,
  },
  {
    name: 'restRelease-bad-description-wrong-type',
    fn: violationsForRestRelease,
    input: { tag_name: 'v2.0.11', name: 'v2.0.11', description: 42, released_at: null, created_at: '2026-08-30T00:00:00.000Z' },
    mustMention: 'description present but neither a string nor null',
    expectClean: false,
  },
  {
    name: 'restRelease-bad-missing-created-at',
    fn: violationsForRestRelease,
    input: { tag_name: 'v2.0.11', name: 'v2.0.11', description: null, released_at: null },
    mustMention: 'missing/invalid created_at',
    expectClean: false,
  },
  {
    // Task #292 — one discussion of each live-verified notes[].type
    // vocabulary member: a DiffNote (resolvable, resolved, WITH position), a
    // DiscussionNote (resolvable, resolved, NO position), and a plain/system
    // note (`type: null`, resolvable:false, no `resolved` key at all — GitLab
    // omits it rather than sending `false`, live-verified).
    name: 'mrDiscussions-good',
    fn: violationsForRestMrDiscussions,
    input: [
      {
        id: 'a'.repeat(40),
        notes: [
          {
            id: 1, type: 'DiffNote', body: 'inline finding', author: { username: 'kekrop-reviewer' },
            created_at: '2026-08-24T09:36:25.114Z', resolvable: true, resolved: true,
            position: { new_path: 'scripts/contract-check.cjs', new_line: 165 },
          },
        ],
      },
      {
        id: 'b'.repeat(40),
        notes: [
          {
            id: 2, type: 'DiscussionNote', body: 'round-trip probe', author: { username: 'kekrop-reviewer' },
            created_at: '2026-08-24T11:12:12.657Z', resolvable: true, resolved: true,
          },
        ],
      },
      {
        id: 'c'.repeat(40),
        notes: [
          {
            id: 3, type: null, body: 'mentioned in commit deadbeef', author: { username: 'kekrop-devops' },
            created_at: '2026-08-24T09:52:28.868Z', resolvable: false,
          },
        ],
      },
    ],
    expectClean: true,
  },
  {
    name: 'mrDiscussions-bad-type-vocabulary',
    fn: violationsForRestMrDiscussions,
    input: [
      {
        id: 'a'.repeat(40),
        notes: [
          {
            id: 1, type: 'DIFFNOTE', body: 'x', author: { username: 'kekrop-reviewer' },
            created_at: '2026-08-24T09:36:25.114Z', resolvable: true, resolved: true,
            position: { new_path: 'x.js', new_line: 1 },
          },
        ],
      },
    ],
    expectClean: false,
  },
  {
    name: 'mrDiscussions-bad-missing-author-username',
    fn: violationsForRestMrDiscussions,
    input: [
      {
        id: 'a'.repeat(40),
        notes: [
          { id: 1, type: null, body: 'x', author: {}, created_at: '2026-08-24T09:36:25.114Z', resolvable: false },
        ],
      },
    ],
    expectClean: false,
  },
  {
    name: 'mrDiscussions-bad-diffnote-missing-position',
    fn: violationsForRestMrDiscussions,
    input: [
      {
        id: 'a'.repeat(40),
        notes: [
          {
            id: 1, type: 'DiffNote', body: 'x', author: { username: 'kekrop-reviewer' },
            created_at: '2026-08-24T09:36:25.114Z', resolvable: true, resolved: true,
          },
        ],
      },
    ],
    expectClean: false,
  },
  {
    // resolvable:true with no `resolved` key at all — mr-thread-list.cjs and
    // countUnresolvedDiscussions both tolerate this defensively at the
    // READ site, but the LIVE shape they defend against is exactly this one
    // being genuinely malformed, not merely absent-because-not-resolvable.
    name: 'mrDiscussions-bad-resolvable-missing-resolved',
    fn: violationsForRestMrDiscussions,
    input: [
      {
        id: 'a'.repeat(40),
        notes: [
          { id: 1, type: null, body: 'x', author: { username: 'kekrop-reviewer' }, created_at: '2026-08-24T09:36:25.114Z', resolvable: true },
        ],
      },
    ],
    expectClean: false,
  },
  {
    // TASK #338.
    name: 'restWhoami-good',
    fn: violationsForRestWhoami,
    input: { id: 7, username: 'kekrop-reviewer', name: 'Reviewer' },
    expectClean: true,
  },
  {
    // TASK #338 — the shape server.cjs's own resolveThreadAuthorRoleContext
    // would silently mis-narrow against: no `username` at all.
    name: 'restWhoami-bad-missing-username',
    fn: violationsForRestWhoami,
    input: { id: 7, name: 'Reviewer' },
    mustMention: 'username',
    expectClean: false,
  },
  {
    // agent-core Task #566 — the exact shape assignee.cjs's resolveUserId()
    // relies on: an exact-match entry present among the search results.
    name: 'restProjectUsers-good',
    fn: violationsForRestProjectUsers,
    input: { searchedUsername: 'kekrop-coder', list: [{ id: 501, username: 'kekrop-coder' }] },
    expectClean: true,
  },
  {
    // agent-core Task #566 — GitLab's `search` is a SUBSTRING match:
    // a response containing only a near-miss username (never equal to the
    // one actually searched for) is exactly the shape assignee.cjs's own
    // `===` comparison would find nothing usable in, even though the
    // response is non-empty and each entry is individually well-shaped.
    name: 'restProjectUsers-bad-566-no-exact-match',
    fn: violationsForRestProjectUsers,
    input: { searchedUsername: 'kekrop-coder', list: [{ id: 909, username: 'kekrop-coder2' }] },
    mustMention: 'exactly equals',
    expectClean: false,
  },
  {
    // agent-core Task #566 — a malformed entry (missing numeric id) would
    // silently break assignee.cjs's own `exact.id` read one level up.
    name: 'restProjectUsers-bad-566-missing-id',
    fn: violationsForRestProjectUsers,
    input: { searchedUsername: 'kekrop-coder', list: [{ username: 'kekrop-coder' }] },
    mustMention: 'id',
    expectClean: false,
  },
  {
    // agent-core Task #566 — GitLab's own search returning zero results for
    // a username this contract point's discovery step just confirmed is
    // real is exactly the live divergence this file exists to catch.
    name: 'restProjectUsers-bad-566-empty-result',
    fn: violationsForRestProjectUsers,
    input: { searchedUsername: 'kekrop-coder', list: [] },
    mustMention: 'zero results',
    expectClean: false,
  },
  {
    // TASK #338, REWORK R1 — the exact shape tests/mcp-gitlab-report.test.sh's
    // own stub POST handler returns for a created note.
    name: 'restNote-good',
    fn: violationsForRestNote,
    input: { id: 42, body: 'some comment text', author: { username: 'kekrop-architect' }, created_at: '2026-08-28T09:36:25.114Z' },
    expectClean: true,
  },
  {
    // TASK #338, REWORK R1 — the shape comment-update.cjs's own
    // `notes.find((n) => n.id === noteId)` match would silently never find
    // a target for: no `id` at all.
    name: 'restNote-bad-missing-id',
    fn: violationsForRestNote,
    input: { body: 'some comment text', author: { username: 'kekrop-architect' }, created_at: '2026-08-28T09:36:25.114Z' },
    mustMention: 'id',
    expectClean: false,
  },
  {
    // TASK #338, REWORK R1 — the shape comments-list.cjs's own shapeItem
    // (`n.author && n.author.username`) would silently produce `undefined`
    // for: author present but its own username missing.
    name: 'restNote-bad-missing-author-username',
    fn: violationsForRestNote,
    input: { id: 42, body: 'some comment text', author: {}, created_at: '2026-08-28T09:36:25.114Z' },
    mustMention: 'author.username',
    expectClean: false,
  },
  {
    // TASK #338, REWORK R1 — the shape comments-list.cjs's own `createdAt:
    // n.created_at` would silently carry `undefined` for.
    name: 'restNote-bad-missing-created-at',
    fn: violationsForRestNote,
    input: { id: 42, body: 'some comment text', author: { username: 'kekrop-architect' } },
    mustMention: 'created_at',
    expectClean: false,
  },
  {
    // TASK #343.
    name: 'restPaginationPage-good-full-page-more-to-come',
    fn: violationsForRestPaginationPage,
    input: { label: 'pipelines', requestedPerPage: 2, body: [{}, {}], headers: { 'x-next-page': '2' } },
    expectClean: true,
  },
  {
    name: 'restPaginationPage-good-genuinely-last-page-short',
    fn: violationsForRestPaginationPage,
    input: { label: 'pipelines', requestedPerPage: 2, body: [{}], headers: { 'x-next-page': '' } },
    expectClean: true,
  },
  {
    // The #343 disagreement class itself: a page shorter than requested,
    // while GitLab's own header says more pages remain.
    name: 'restPaginationPage-bad-343-capped-below-request',
    fn: violationsForRestPaginationPage,
    input: { label: 'pipelines', requestedPerPage: 2, body: [{}], headers: { 'x-next-page': '2' } },
    expectClean: false,
    mustMention: '#343',
  },
  {
    name: 'restPaginationPage-bad-no-next-page-header-at-all',
    fn: violationsForRestPaginationPage,
    input: { label: 'pipelines', requestedPerPage: 2, body: [{}, {}], headers: {} },
    expectClean: false,
  },
  {
    name: 'restPaginationPage-bad-response-not-an-array',
    fn: violationsForRestPaginationPage,
    input: { label: 'pipelines', requestedPerPage: 2, body: { oops: true }, headers: { 'x-next-page': '' } },
    expectClean: false,
  },
  {
    // Task #1162.
    name: 'restMrDiffs-good-page',
    fn: violationsForRestMrDiffsPage,
    input: {
      label: 'merge_requests/9/diffs',
      requestedPerPage: 2,
      body: [{ old_path: 'a/b.md', new_path: 'a/b.md', new_file: false, deleted_file: false, renamed_file: false }, { old_path: 'x.md', new_path: 'y.md', new_file: false, deleted_file: false, renamed_file: true }],
      headers: { 'x-next-page': '2' },
    },
    expectClean: true,
  },
  {
    // Mutation: a dropped field (renamed_file) must be reported.
    name: 'restMrDiffs-bad-dropped-field',
    fn: violationsForRestMrDiffsPage,
    input: {
      label: 'merge_requests/9/diffs',
      requestedPerPage: 1,
      body: [{ old_path: 'a/b.md', new_path: 'a/b.md', new_file: false, deleted_file: false }],
      headers: { 'x-next-page': '' },
    },
    expectClean: false,
    mustMention: 'renamed_file',
  },
  {
    name: 'restMrDiffs-bad-dropped-new-path',
    fn: violationsForRestMrDiffsPage,
    input: {
      label: 'merge_requests/9/diffs',
      requestedPerPage: 1,
      body: [{ old_path: 'a/b.md', new_file: false, deleted_file: false, renamed_file: false }],
      headers: { 'x-next-page': '' },
    },
    expectClean: false,
    mustMention: 'new_path',
  },
  {
    name: 'restMrDiffs-bad-no-next-page-header',
    fn: violationsForRestMrDiffsPage,
    input: { label: 'merge_requests/9/diffs', requestedPerPage: 1, body: [{ old_path: 'a/b.md', new_path: 'a/b.md', new_file: false, deleted_file: false, renamed_file: false }], headers: {} },
    expectClean: false,
    mustMention: 'X-Next-Page',
  },
  {
    // Task #1167: complete and value-identical: same paths, same ids, same modes.
    name: 'restRepositoryTree-good-identical-trees',
    fn: violationsForRestRepositoryTree,
    input: { sha: 'a'.repeat(40), apiFiles: treeMap([['a.md', '1', '100644'], ['b.sh', '2', '100755'], ['sub', '3', '160000']]), localFiles: treeMap([['a.md', '1', '100644'], ['b.sh', '2', '100755'], ['sub', '3', '160000']]) },
    expectClean: true,
  },
  {
    // Mutation: a walk capped at a page limit returns fewer entries than git lists.
    name: 'restRepositoryTree-bad-capped-walk',
    fn: violationsForRestRepositoryTree,
    input: { sha: 'a'.repeat(40), apiFiles: treeMap([['a.md', '1', '100644']]), localFiles: treeMap([['a.md', '1', '100644'], ['b.md', '2', '100644']]) },
    expectClean: false,
    mustMention: 'incomplete',
  },
  {
    // Equal counts, one id differing: the count check alone would pass this.
    name: 'restRepositoryTree-bad-equal-counts-one-id-differs',
    fn: violationsForRestRepositoryTree,
    input: { sha: 'a'.repeat(40), apiFiles: treeMap([['a.md', '1', '100644'], ['b.md', '9', '100644']]), localFiles: treeMap([['a.md', '1', '100644'], ['b.md', '2', '100644']]) },
    expectClean: false,
    mustMention: 'b.md (id API 9 vs git 2)',
  },
  {
    // Equal counts, one mode differing.
    name: 'restRepositoryTree-bad-equal-counts-one-mode-differs',
    fn: violationsForRestRepositoryTree,
    input: { sha: 'a'.repeat(40), apiFiles: treeMap([['a.md', '1', '100644'], ['b.sh', '2', '100644']]), localFiles: treeMap([['a.md', '1', '100644'], ['b.sh', '2', '100755']]) },
    expectClean: false,
    mustMention: 'b.sh (mode API 100644 vs git 100755)',
  },
  {
    // Equal counts, a different path on each side.
    name: 'restRepositoryTree-bad-equal-counts-different-path',
    fn: violationsForRestRepositoryTree,
    input: { sha: 'a'.repeat(40), apiFiles: treeMap([['a.md', '1', '100644'], ['x.md', '2', '100644']]), localFiles: treeMap([['a.md', '1', '100644'], ['y.md', '2', '100644']]) },
    expectClean: false,
    mustMention: 'only in git ls-tree',
  },
  {
    name: 'restRepositoryTree-bad-empty-tree-proves-nothing',
    fn: violationsForRestRepositoryTree,
    input: { sha: 'a'.repeat(40), apiFiles: treeMap([]), localFiles: treeMap([]) },
    expectClean: false,
    mustMention: 'empty',
  },
  {
    name: 'restRepositoryTree-bad-no-sha',
    fn: violationsForRestRepositoryTree,
    input: { apiFiles: treeMap([['a.md', '1', '100644']]), localFiles: treeMap([['a.md', '1', '100644']]) },
    expectClean: false,
    mustMention: 'no commit sha',
  },
  // Task #1448: the one-directory listing.
  ...(() => {
    const root = [['a.md', '1', '100644', 'blob'], ['docs', '2', '040000', 'tree']];
    const long = [['x', '3', '100644', 'blob'], ['y', '4', '100755', 'blob'], ['z', '5', '040000', 'tree']];
    const good = () => ({
      sha: 'a'.repeat(40), rootApi: listingMap(root), rootGit: listingMap(root), dirApi: listingMap(long), dirGit: listingMap(long),
      pages: 2, perPage: 2, levels: ['docs/a.md', 'n (added)'], walks: ['n (added)', 'docs/a.md'],
    });
    const bad = (name, over, mustMention) => ({
      name: `restRepositoryTreeDirectory-bad-${name}`, fn: violationsForRestRepositoryTreeDirectory,
      input: Object.assign(good(), over), expectClean: false, mustMention,
    });
    return [
      { name: 'restRepositoryTreeDirectory-good', fn: violationsForRestRepositoryTreeDirectory, input: good(), expectClean: true },
      bad('subtree-id', { rootApi: listingMap([root[0], ['docs', '9', '040000', 'tree']]) }, 'docs (id API 9 vs git 2)'),
      bad('entry-type', { rootApi: listingMap([root[0], ['docs', '2', '040000', 'blob']]) }, 'type API blob vs git tree'),
      bad('lost-page', { dirApi: listingMap(long.slice(0, 2)) }, 'z (only in git ls-tree)'),
      bad('one-request', { pages: 1 }, 'keyset paging was not exercised'),
      bad('short-directory', { perPage: 100 }, 'fits one page'),
      bad('no-subtree', { rootApi: listingMap([root[0]]), rootGit: listingMap([root[0]]) }, 'no subtree id was checked'),
      bad('levels-differ', { levels: ['docs/a.md'] }, 'the two file sets differ'),
      bad('empty-pair', { levels: [], walks: [] }, 'proves nothing'),
      bad('no-sha', { sha: '' }, 'no commit sha'),
    ];
  })(),
  // subagent-usage (Task #539) — a real, well-shaped assistant-message
  // usage object (mirroring tests/fixtures/mine-dispatch-tokens' own
  // fixture shape) vs. the #539 harness-update regression: a field renamed
  // out from under the hook this check exists to protect.
  {
    name: 'subagentUsage-good',
    fn: violationsForSubagentUsage,
    input: {
      input_tokens: 5,
      output_tokens: 50,
      cache_read_input_tokens: 100,
      cache_creation_input_tokens: 20,
      cache_creation: { ephemeral_5m_input_tokens: 20, ephemeral_1h_input_tokens: 0 },
    },
    expectClean: true,
  },
  {
    // No cache_creation object at all is legitimate (mine-dispatch-tokens.cjs
    // itself treats a missing cache_creation as zero, never a violation).
    name: 'subagentUsage-good-no-cache-creation',
    fn: violationsForSubagentUsage,
    input: { input_tokens: 5, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    expectClean: true,
  },
  {
    name: 'subagentUsage-bad-missing-usage-object',
    fn: violationsForSubagentUsage,
    input: null,
    expectClean: false,
    mustMention: 'message.usage is missing',
  },
  {
    // The #539 regression this check exists to catch: a Claude Code update
    // renaming input_tokens to something else, silently starving the
    // SubagentStop journal hook of the field it sums.
    name: 'subagentUsage-bad-renamed-field',
    fn: violationsForSubagentUsage,
    input: { inputTokens: 5, output_tokens: 50, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 },
    expectClean: false,
    mustMention: 'usage.input_tokens is not a number',
  },
  {
    name: 'subagentUsage-bad-cache-creation-wrong-type',
    fn: violationsForSubagentUsage,
    input: {
      input_tokens: 5,
      output_tokens: 50,
      cache_read_input_tokens: 100,
      cache_creation_input_tokens: 20,
      cache_creation: { ephemeral_1h_input_tokens: 'zero' },
    },
    expectClean: false,
    mustMention: 'ephemeral_1h_input_tokens is present but not a number',
  },
];

function runSelfTest() {
  const failures = [];
  let catches286 = false;
  for (const c of SELF_TEST_CASES) {
    const violations = c.fn(c.input);
    const clean = violations.length === 0;
    if (clean !== c.expectClean) {
      failures.push(
        `${c.name}: expected ${c.expectClean ? 'CLEAN' : 'VIOLATIONS'}, got ${clean ? 'CLEAN' : JSON.stringify(violations)}`,
      );
      continue;
    }
    if (c.mustMention) {
      const hit = violations.some((v) => v.includes(c.mustMention));
      if (!hit) {
        failures.push(`${c.name}: violations did not mention ${JSON.stringify(c.mustMention)}: ${JSON.stringify(violations)}`);
      } else if (c.name === 'workItems-bad-286-state-vocabulary') {
        catches286 = true;
      }
    }
  }
  return { failures, catches286 };
}

// ---------------------------------------------------------------------------
// Live HTTP plumbing — Node built-ins only.
// ---------------------------------------------------------------------------

function httpRequestJson(method, urlStr, token, bodyObj) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const lib = u.protocol === 'https:' ? https : http;
    const headers = { Accept: 'application/json' };
    if (token) headers['PRIVATE-TOKEN'] = token;
    let payload;
    if (bodyObj !== undefined) {
      payload = Buffer.from(JSON.stringify(bodyObj), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }
    const req = lib.request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch (e) {
            reject(new Error(`non-JSON response (status ${res.statusCode}) from ${method} ${urlStr}: ${text.slice(0, 300)}`));
            return;
          }
          resolve({ status: res.statusCode, json, headers: res.headers });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function restGet(host, token, apiPath) {
  const res = await httpRequestJson('GET', `${host}/api/v4${apiPath}`, token, undefined);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`GET ${apiPath} -> HTTP ${res.status}: ${JSON.stringify(res.json)}`);
  }
  return res.json;
}

/**
 * Same GET as restGet, but ALSO returns the response headers — TASK #343's
 * own scope item 2, needed to compare the page size GitLab actually
 * returned against the one requested (restGet alone discards headers
 * entirely, since no contract point before this one ever needed them).
 */
async function restGetPage(host, token, apiPath) {
  const res = await httpRequestJson('GET', `${host}/api/v4${apiPath}`, token, undefined);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`GET ${apiPath} -> HTTP ${res.status}: ${JSON.stringify(res.json)}`);
  }
  return { body: res.json, headers: res.headers };
}

async function graphql(host, token, query, variables) {
  const res = await httpRequestJson('POST', `${host}/api/graphql`, token, { query, variables });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`POST /api/graphql -> HTTP ${res.status}: ${JSON.stringify(res.json)}`);
  }
  if (res.json && Array.isArray(res.json.errors) && res.json.errors.length > 0) {
    throw new Error(`GraphQL errors: ${JSON.stringify(res.json.errors)}`);
  }
  return res.json;
}

/** Extracts `const NAME = \`...\`;` verbatim out of a real source file — never a hand-copied lookalike (see file header, "Scope discipline"). */
function extractBacktickConst(sourceText, constName) {
  const re = new RegExp('const ' + constName + ' = `([\\s\\S]*?)`;');
  const m = re.exec(sourceText);
  if (!m) throw new Error(`could not find const ${constName} in the given source text`);
  return m[1];
}

// ---------------------------------------------------------------------------
// Live contract points.
// ---------------------------------------------------------------------------

// rest-mr-discussions's own discovery window (REWORK #292 R1 — see this file's
// own header for the finding this fixes). How many of the most-recently-updated
// MERGED merge requests the discovery walk is willing to try, in order, before
// giving up. Not tuned as a performance knob — it exists so the walk can skip
// past a genuinely thread-free merged MR without an unbounded loop.
const MR_DISCUSSIONS_DISCOVERY_WINDOW = 20;

// rest-job's own discovery window (TASK #367) — mirrors rest-mr-discussions'
// candidate-walk above rather than reinventing one. How many of the
// most-recent pipelines this walk is willing to try, in order, before giving
// up. Needed because "the most recent pipeline, its first job" (the pairing
// rest-pipeline-jobs above still uses) can land on a pipeline with zero jobs
// at all (e.g. one still being created) — exactly the SKIP this contract
// point must never emit (see standsFor on the entry below).
const JOB_DISCOVERY_WINDOW = 20;

// Task #1035 — the one MR discovery query the MR contract points share. A bare
// `GET .../merge_requests?per_page=1` returns the most recently CREATED MR of
// any state, and in this project a Draft MR opens at dispatch time, before its
// first commit: head == base, so GitLab answers `changes_count: null` and the
// shape check fails on a legitimate transient object (v2.24.0 tag pipeline).
// Same race #292 fixed for rest-mr-discussions, same fix: only MERGED MRs
// (never a draft/opened one, however new), newest-updated first. A merged MR
// always carries a diff, so every field the shape check requires is present.
async function discoverMergedMergeRequests(host, token, project) {
  const found = await restGet(
    host, token,
    `/projects/${encodeURIComponent(project)}/merge_requests` +
      `?state=merged&order_by=updated_at&sort=desc&per_page=${MR_DISCUSSIONS_DISCOVERY_WINDOW}`,
  );
  return Array.isArray(found) ? found : [];
}

function buildContractPoints(workItemsSource, mergeabilityChecksSource, timeTrackingSource) {
  const TIME_TRACKING_QUERY = extractBacktickConst(timeTrackingSource, 'TIME_TRACKING_QUERY');
  const WORK_ITEM_TYPE_IDS_QUERY = extractBacktickConst(workItemsSource, 'WORK_ITEM_TYPE_IDS_QUERY');
  const WORK_ITEM_QUERY = extractBacktickConst(workItemsSource, 'WORK_ITEM_QUERY');
  const MERGEABILITY_CHECKS_QUERY = extractBacktickConst(mergeabilityChecksSource, 'MERGEABILITY_CHECKS_QUERY');

  return [
    {
      name: 'graphql-work-item-types',
      standsFor: 'tests/mcp-gitlab-status.test.sh (TYPE_GIDS), tests/mcp-gitlab-work-items.test.sh (workItemTypes stub)',
      run: async (host, token, project) => {
        const body = await graphql(host, token, WORK_ITEM_TYPE_IDS_QUERY, { fullPath: project });
        return { evidence: body, violations: violationsForWorkItemTypesResponse(body) };
      },
    },
    {
      name: 'graphql-work-items-by-iid',
      standsFor: 'tests/mcp-gitlab-status.test.sh, tests/mcp-gitlab-work-items.test.sh, tests/mcp-gitlab-legacy.test.sh (workItems(iids:...) stubs) — the #286 contract point',
      run: async (host, token, project) => {
        const issues = await restGet(host, token, `/projects/${encodeURIComponent(project)}/issues?per_page=1`);
        if (!Array.isArray(issues) || issues.length === 0) {
          return { evidence: null, violations: ['graphql-work-items-by-iid: SKIPPED — project has no issues/tasks to discover an iid from'] };
        }
        const iid = String(issues[0].iid);
        const body = await graphql(host, token, WORK_ITEM_QUERY, { fullPath: project, iids: [iid] });
        return { evidence: body, violations: violationsForWorkItemsResponse(body) };
      },
    },
    {
      // agent-core Task #675 (child of Issue #671) — time_tracking_get /
      // time_tracking_correct's own GraphQL read, via
      // tools/lib/time-tracking.cjs's TIME_TRACKING_QUERY (read off that
      // file's own source by extractBacktickConst — never a second,
      // hand-typed copy of the live query). Discovery: the most recently
      // updated issues/tasks (a bounded window), preferring one that already
      // carries a timelog so the per-ENTRY shape is exercised live too; when
      // none in the window has any, the first one is still checked (the
      // time_stats half and the empty connection shape).
      name: 'graphql-time-tracking',
      standsFor: 'tests/mcp-gitlab-time-tracking.test.sh\'s own stub server (its /api/graphql timelogs read handler).',
      run: async (host, token, project) => {
        const issues = await restGet(host, token, `/projects/${encodeURIComponent(project)}/issues?per_page=20&order_by=updated_at&sort=desc`);
        if (!Array.isArray(issues) || issues.length === 0) {
          return { evidence: null, violations: ['graphql-time-tracking: SKIPPED — project has no issues/tasks to discover an iid from'] };
        }
        let chosen = null;
        for (const issue of issues) {
          const body = await graphql(host, token, TIME_TRACKING_QUERY, { fullPath: project, iid: String(issue.iid), after: null });
          if (chosen === null) chosen = body;
          const nodes = body && body.data && body.data.project && body.data.project.issue && body.data.project.issue.timelogs && body.data.project.issue.timelogs.nodes;
          if (Array.isArray(nodes) && nodes.length > 0) {
            chosen = body;
            break;
          }
        }
        return { evidence: chosen, violations: violationsForGraphqlTimeTracking(chosen) };
      },
    },
    {
      name: 'rest-project',
      standsFor:
        'tests/mcp-gitlab-status.test.sh, tests/mcp-gitlab-legacy.test.sh and tests/mcp-gitlab-work-items.test.sh (GET projectBase, full shape: id + path_with_namespace + default_branch). ' +
        'tests/mcp-gitlab-misc.test.sh\'s OWN GET /projects/1 stub is narrower ({id, default_branch} only, no path_with_namespace — it exists solely for branch_create\'s default-branch lookup) and does NOT stand for this contract point\'s full shape; see NOT_COVERED.',
      run: async (host, token, project) => {
        const body = await restGet(host, token, `/projects/${encodeURIComponent(project)}`);
        return { evidence: body, violations: violationsForRestProject(body) };
      },
    },
    {
      // TASK #353 — project-settings-get.cjs's own new reader over the
      // IDENTICAL GET /projects/:id endpoint rest-project (above) already
      // fetches, but a genuinely different field set (see
      // violationsForRestProjectSettings's own doc comment) — #329's guard
      // requires its own contract point rather than folding silently into
      // rest-project's existing check.
      name: 'rest-project-settings',
      standsFor: 'tests/mcp-gitlab-project-settings.test.sh\'s own GET /projects/:id fixture (merge_method/squash_option/remove_source_branch_after_merge/only_allow_merge_if_pipeline_succeeds/only_allow_merge_if_all_discussions_are_resolved/default_branch). TASK #627: the SAME fixture also stands for project-settings-set.cjs\'s own before-write and after-write reads (identical endpoint, identical five fields minus default_branch), plus its own PUT/GET round-trip cases in the same test file.',
      run: async (host, token, project) => {
        const body = await restGet(host, token, `/projects/${encodeURIComponent(project)}`);
        return { evidence: body, violations: violationsForRestProjectSettings(body) };
      },
    },
    {
      // TASK #1114 — the registry-access-level and cleanup-policy tools read
      // two more fields off the IDENTICAL GET /projects/:id endpoint; a
      // genuinely different field set, so its own contract point (#329's
      // guard), not a silent fold into rest-project-settings.
      name: 'rest-project-registry',
      standsFor: 'tests/mcp-gitlab-registry-settings.test.sh\'s own GET /projects/:id fixture (container_registry_access_level and the container_expiration_policy object: enabled/cadence/keep_n/older_than/name_regex/name_regex_keep), read by container-registry-get.cjs and registry-cleanup-policy-get.cjs, and by container-registry-set.cjs / registry-cleanup-policy-set.cjs for their own before-write and after-write reads; plus those tools\' PUT round-trip cases in the same test file.',
      run: async (host, token, project) => {
        const body = await restGet(host, token, `/projects/${encodeURIComponent(project)}`);
        return { evidence: body, violations: violationsForRestProjectRegistry(body) };
      },
    },
    {
      name: 'rest-issue',
      standsFor:
        'every stub server\'s own issueMatch GET handler (status, work-items, legacy) — all three return the ' +
        'identical {iid, title, state} shape this contract point checks. NOT every issueMatch PUT handler: ' +
        'status.test.sh\'s own PUT returns the same full shape, but legacy.test.sh\'s and work-items.test.sh\'s ' +
        'own PUT handlers return a DIFFERENT, narrower shape ({iid, title, description} — no state at all); see ' +
        'NOT_COVERED. This script never issues a PUT (no mutation, ever — file header), so no PUT response shape ' +
        'is ever actually checked live by any contract point, in this project or in any other. TASK #478: also ' +
        'stands for tools/lib/report-mining.cjs\'s own read of the SAME single-GET-by-iid endpoint (`closed_at`) ' +
        '— the closing-instant source for report_finalize\'s own timing.closed stamp. TASK #592: also stands for ' +
        'item-unschedule.cjs\'s own read of the IDENTICAL `milestone` field on the PUT response wi.patchIssue ' +
        'returns after sending `milestone_id: 0` — this contract point\'s own violationsForRestIssue now checks ' +
        'the field\'s "absent" vocabulary (exactly null, never a missing key or another falsy sentinel), the ' +
        'value item-unschedule.cjs\'s assertMilestoneCleared() strict-compares against; ' +
        'tests/mcp-gitlab-item-unschedule.test.sh is the tool\'s own binding fake. TASK #847: also stands for ' +
        'report-finalize.cjs\'s own read of the `labels` array on the SAME single-GET-by-iid response (its ' +
        'status::awaiting-answer refusal), the array violationsForRestIssue already requires.',
      run: async (host, token, project) => {
        const issues = await restGet(host, token, `/projects/${encodeURIComponent(project)}/issues?per_page=1`);
        if (!Array.isArray(issues) || issues.length === 0) {
          return { evidence: null, violations: ['rest-issue: SKIPPED — project has no issues/tasks to discover an iid from'] };
        }
        const body = await restGet(host, token, `/projects/${encodeURIComponent(project)}/issues/${issues[0].iid}`);
        return { evidence: body, violations: violationsForRestIssue(body) };
      },
    },
    {
      name: 'rest-merge-request',
      standsFor:
        'tests/mcp-gitlab-mr.test.sh and tests/mcp-gitlab-merge.test.sh (mrMatch GET-by-iid handler; mr.test.sh\'s ' +
        'own PUT mrMatch handler ALSO returns this identical full shape, so it needs no separate mention). ' +
        'TASK #477: also stands for tools/lib/report-mining.cjs\'s own read of the SAME single-GET-by-iid ' +
        'endpoint (`target_branch`) — the "from" ref for code mining when a Task DOES carry an MR. Review ' +
        'thread (MR !519): a first pass here claimed target_branch was "already checked below" — false; ' +
        'violationsForRestMergeRequest never asserted it before this Task, only ' +
        'violationsForRestMergeRequestListEntry did, on the DIFFERENT list endpoint. Fixed by ADDING the ' +
        'assertion to violationsForRestMergeRequest itself (see its own doc comment), closing the real gap ' +
        'rather than describing a coverage that did not exist. ' +
        'CORRECTION (rework #289 r1): the LIST endpoint (GET .../merge_requests) and the single GET-by-iid ' +
        'endpoint are NOT the same shape on live GitLab — live-verified directly (project 3): the list response ' +
        'carries draft/state/labels/web_url but never diff_refs/head_pipeline/changes_count, only the single ' +
        'GET-by-iid response does. The two fakes above happen to return the identical object either way (a ' +
        'divergence FROM live GitLab in its own right, though not one that misleads any real tool — nothing in ' +
        'this project reads diff_refs off a list response), so this contract point mirrors rest-issue\'s own ' +
        'discover-via-list-then-fetch-single pattern for the single-GET half, exactly so diff_refs gets checked ' +
        'against the response shape that is actually guaranteed to carry it. ' +
        'tests/mcp-gitlab-status.test.sh has its OWN, DIFFERENT merge_requests/:iid stub — a PUT-only, ' +
        'add-labels-only handler returning a much narrower {iid, labels} shape (no state/draft/diff_refs/' +
        'web_url) — that stub does NOT stand for this contract point at all; see NOT_COVERED. ' +
        'CORRECTED (rework #289 r3, line 520): the LIST response itself — which mr-list.cjs actually reads ' +
        '(iid/title/state/draft/source_branch/target_branch/web_url) — used to be fetched ONLY to discover an ' +
        'iid, never run through any assertion function at all. This contract point now ALSO checks the LIST ' +
        'entry directly, via violationsForRestMergeRequestListEntry, alongside the single-GET check below. ' +
        'DISCOVERY (Task #1035): the MR is the newest-updated MERGED one (discoverMergedMergeRequests), never the ' +
        'newest-created MR of any state. A Draft MR opened at dispatch time has head == base, so GitLab returns ' +
        '`changes_count: null` for it and the shape check failed on a legitimate transient object (the v2.24.0 tag ' +
        'pipeline). changes_count is null for ANY empty diff, so the walk takes the first merged candidate whose single-GET diff_refs differ (head != base), never one picked by a non-null changes_count; `changes_count` stays required on the chosen MR, unweakened. No SKIP ' +
        'path: an empty merged list is a FAIL, same reasoning as rest-mr-discussions.',
      run: async (host, token, project) => {
        const mrs = await discoverMergedMergeRequests(host, token, project);
        if (mrs.length === 0) {
          // No SKIP path, same reasoning as rest-mr-discussions: a project that reached a release checkpoint
          // has merged MRs by construction, so an empty answer means the discovery query is broken.
          return {
            evidence: null,
            violations: [
              'rest-merge-request: FAILED — the state=merged discovery query returned zero merge requests; this ' +
                'project has merged MRs by construction, so the query itself is broken (this contract point never SKIPs).',
            ],
          };
        }
        // GitLab sends changes_count null for ANY empty diff, a merged MR whose changes already sit in the
        // target included. Pick the first candidate whose single-GET shows a non-empty diff by diff_refs
        // (head != base) — never by "changes_count is non-null", which would hide a real regression where
        // GitLab stops sending changes_count on a normal MR. The chosen MR then goes through both checks unchanged.
        for (const mr of mrs) {
          // eslint-disable-next-line no-await-in-loop -- bounded discovery walk, stops at the first non-empty-diff MR.
          const body = await restGet(host, token, `/projects/${encodeURIComponent(project)}/merge_requests/${mr.iid}`);
          const refs = body && body.diff_refs;
          if (refs && typeof refs === 'object' && refs.base_sha && refs.head_sha && refs.base_sha !== refs.head_sha) {
            const listViolations = violationsForRestMergeRequestListEntry(mr);
            const singleViolations = violationsForRestMergeRequest(body);
            return { evidence: { list: mr, single: body }, violations: [...listViolations, ...singleViolations] };
          }
        }
        return {
          evidence: null,
          violations: [
            `rest-merge-request: FAILED — none of the ${mrs.length} most-recently-updated MERGED merge requests ` +
              'has a non-empty diff (diff_refs.head_sha differs from base_sha) to check the shape against; this ' +
              'contract point never SKIPs.',
          ],
        };
      },
    },
    {
      // agent-core Task #630 (child of Issue #628) — the live counterpart to
      // #629's own now-retired scripts/mergeability-check-probe.cjs. Reuses
      // the original bare newest-MR discovery (rest-merge-request, above, now
      // discovers merged MRs instead; this point keeps the bare one because
      // mergeabilityChecks is computed for an open MR, a draft included, and a
      // merged MR may carry none, which would blind the status vocabulary), and reads the query text off
      // tools/lib/mergeability-checks.cjs's own MERGEABILITY_CHECKS_QUERY
      // (mergeabilityChecksSource, via extractBacktickConst) — never a
      // second, hand-typed copy of the same live GraphQL query.
      name: 'graphql-mergeability-checks',
      standsFor: 'tests/mcp-gitlab-merge.test.sh\'s own mr_merge_checks stub server (its /api/graphql POST handler).',
      run: async (host, token, project) => {
        const mrs = await restGet(host, token, `/projects/${encodeURIComponent(project)}/merge_requests?per_page=1`);
        if (!Array.isArray(mrs) || mrs.length === 0) {
          return { evidence: null, violations: ['graphql-mergeability-checks: SKIPPED — project has no merge requests to discover an iid from'] };
        }
        const body = await graphql(host, token, MERGEABILITY_CHECKS_QUERY, { fullPath: project, iid: String(mrs[0].iid) });
        return { evidence: body, violations: violationsForMergeabilityChecks(body) };
      },
    },
    {
      name: 'rest-pipeline',
      standsFor:
        'TASK #477: also stands for tools/lib/report-mining.cjs\'s own pipeline mining — the SAME LIST endpoint ' +
        '(filtered by ref, id/source only) for kind classification, then the SAME single-GET-by-id endpoint ' +
        '(status/duration) per discovered id; every field it reads is already checked live by this contract ' +
        'point, no new assertion function needed. ' +
        'tests/mcp-gitlab-misc.test.sh (pipelines list/get stubs). CORRECTION (rework #289 r2): the LIST endpoint ' +
        '(GET .../pipelines) and the single GET-by-id endpoint are NOT the same shape on live GitLab — live-verified ' +
        'directly (project 3, pipeline 2844): the list response never carries `duration` (pipeline_get.cjs\'s own ' +
        'field, seconds), only the single GET-by-id response does. This contract point mirrors rest-issue\'s own ' +
        'discover-via-list-then-fetch-single pattern for the single-GET half, exactly so `duration` gets checked ' +
        'against the response shape that actually carries it — the same list-vs-single pattern rework #289 r1 ' +
        'already found for rest-merge-request, found again here independently by re-deriving from pipeline_get.cjs\'s ' +
        'own reads. CORRECTED (rework #289 r3): that same restructuring, as a side effect, stopped checking the LIST ' +
        'response at all — pipeline-list.cjs\'s own actual read (id/source/status/ref/sha/created_at/updated_at/ ' +
        'web_url off the LIST entry) went unchecked live from r2 until now. This contract point now ALSO checks the ' +
        'LIST entry directly, via violationsForRestPipelineListEntry, alongside the single-GET check below.',
      run: async (host, token, project) => {
        const pipelines = await restGet(host, token, `/projects/${encodeURIComponent(project)}/pipelines?per_page=1`);
        if (!Array.isArray(pipelines) || pipelines.length === 0) {
          return { evidence: null, violations: ['rest-pipeline: SKIPPED — project has no pipelines to discover an id from'] };
        }
        const listViolations = violationsForRestPipelineListEntry(pipelines[0]);
        const body = await restGet(host, token, `/projects/${encodeURIComponent(project)}/pipelines/${pipelines[0].id}`);
        const singleViolations = violationsForRestPipeline(body);
        return { evidence: { list: pipelines[0], single: body }, violations: [...listViolations, ...singleViolations] };
      },
    },
    {
      // Task #949 — the merge gate's covered-pipelines read: the newest
      // `push` pipeline of a branch for one sha. Discovery picks a real push
      // pipeline (never a hardcoded ref/sha), then re-queries with the exact
      // query mr_merge sends and requires the server to honour the three
      // filters and to return the discovered pipeline. SKIPs when the project
      // has no push pipeline to discover from.
      name: 'rest-pipelines-filtered',
      standsFor: 'tests/mcp-gitlab-merge-branch-pipeline.test.sh (its `GET .../pipelines` list stub, filtered by ref/sha/source).',
      run: async (host, token, project) => {
        const base = `/projects/${encodeURIComponent(project)}/pipelines`;
        const seed = await restGet(host, token, `${base}?source=push&per_page=1`);
        if (!Array.isArray(seed) || seed.length === 0) {
          return { evidence: null, violations: ['rest-pipelines-filtered: SKIPPED — project has no push pipeline to discover a ref/sha from'] };
        }
        const filters = { ref: seed[0].ref, sha: seed[0].sha, source: 'push' };
        const query = `ref=${encodeURIComponent(filters.ref)}&sha=${encodeURIComponent(filters.sha)}&source=push&order_by=id&sort=desc&per_page=100`;
        const list = await restGet(host, token, `${base}?${query}`);
        const violations = violationsForRestPipelineFilteredList({ filters, list });
        if (Array.isArray(list) && !list.some((p) => p && p.id === seed[0].id)) {
          violations.push(`pipeline(filtered list): the discovered push pipeline ${seed[0].id} is absent from the filtered answer`);
        }
        return { evidence: { filters, list }, violations };
      },
    },
    {
      // TASK #329 — this repository's own scope item 1: pipeline_jobs
      // (#326, `GET /projects/:id/pipelines/:pipeline_id/jobs`) landed with
      // no contract point at all, unlike its immediate siblings
      // pipeline_get/pipeline_list just above. Closed the same way every
      // other list-shaped point in this file discovers its own evidence:
      // never a hardcoded pipeline/job id.
      name: 'rest-pipeline-jobs',
      standsFor:
        'tests/mcp-gitlab-pipeline-jobs.test.sh (its own `GET .../pipelines/:pipeline_id/jobs` stub). ALSO the jobs read of ' +
        'ui-screenshots-run.cjs (name, id, status, duration, and queued_duration, a number or null that is NOT live-checked here, disclosed: a ' +
        'job that reports none gives queuedSeconds null, never a refusal).',
      run: async (host, token, project) => {
        const pipelines = await restGet(host, token, `/projects/${encodeURIComponent(project)}/pipelines?per_page=1`);
        if (!Array.isArray(pipelines) || pipelines.length === 0) {
          return { evidence: null, violations: ['rest-pipeline-jobs: SKIPPED — project has no pipelines to discover an id from'] };
        }
        const jobs = await restGet(host, token, `/projects/${encodeURIComponent(project)}/pipelines/${pipelines[0].id}/jobs?per_page=1`);
        if (!Array.isArray(jobs) || jobs.length === 0) {
          return {
            evidence: null,
            violations: [`rest-pipeline-jobs: SKIPPED — pipeline ${pipelines[0].id} has no jobs to check a shape against`],
          };
        }
        return { evidence: jobs[0], violations: violationsForRestPipelineJob(jobs[0]) };
      },
    },
    {
      // TASK #662, re-pointed by #822 — the release_plan executed-tests step's
      // own read, `GET .../pipelines/:pipeline_id/test_report_summary`. Discovery is
      // the newest pipeline (never a hardcoded id), the same way
      // rest-pipeline-jobs above discovers its own. This project's own
      // pipelines emit no JUnit report, so the body checked live is
      // normally the "no report" one (HTTP 200, all-zero total) — exactly
      // the answer the step's "not measurable" decision rests on; a 404
      // here would be a violation, since the step and its fake both
      // document 200 for that case.
      name: 'rest-test-report-summary',
      standsFor:
        'tests/mcp-gitlab-release-plan-executed-tests.test.sh (its own `GET .../pipelines/:pipeline_id/test_report_summary` ' +
        'stub, read by tools/lib/release-plan-checks.cjs\'s executed-tests step: `total.count`).',
      run: async (host, token, project) => {
        const pipelines = await restGet(host, token, `/projects/${encodeURIComponent(project)}/pipelines?per_page=1`);
        if (!Array.isArray(pipelines) || pipelines.length === 0) {
          return { evidence: null, violations: ['rest-test-report-summary: SKIPPED — project has no pipelines to discover an id from'] };
        }
        const body = await restGet(host, token, `/projects/${encodeURIComponent(project)}/pipelines/${pipelines[0].id}/test_report_summary`);
        return { evidence: body, violations: violationsForRestTestReportSummary(body) };
      },
    },
    {
      // TASK #367 — job_cancel's own precheck read, GET .../jobs/:job_id (a
      // SINGLE job by id, DISTINCT from the LIST endpoint rest-pipeline-jobs
      // just above checks), had no live contract point at all: recorded
      // honestly in NOT_COVERED as a genuine gap since #361, closed here.
      // DISCOVERY reuses rest-mr-discussions' own candidate-walk pattern
      // (this file's own header, "TASK #292") rather than pairing "the most
      // recent pipeline" with "its first job" the way rest-pipeline-jobs
      // above still does — that naive pairing is exactly what SKIPs when the
      // single most-recent pipeline happens to have zero jobs, and this
      // Task's own scope forbids a SKIP path here. Walks up to
      // JOB_DISCOVERY_WINDOW of the most-recent pipelines, in order, taking
      // the first job id found on ANY of them, then fetches that SPECIFIC
      // job by id off the single-job endpoint job-cancel.cjs itself reads —
      // never trusting the pipeline-jobs LIST response to stand in for it.
      // NO SKIP PATH: this project runs CI on every push (`.gitlab-ci.yml`),
      // so JOB_DISCOVERY_WINDOW consecutive pipelines with not one job
      // between them would mean the discovery query itself is broken, not
      // that the project genuinely has no jobs to check — a loud FAIL
      // instead, same reasoning as rest-mr-discussions.
      name: 'rest-job',
      standsFor:
        'job-cancel.cjs\'s own precheck read (tools/job-cancel.cjs: `current.json.status`, the one field it ' +
        'destructures off GET .../jobs/:job_id) — tests/mcp-gitlab-missing-ops.test.sh\'s own single-job-by-id ' +
        'stub; ALSO the classification read of job-artifact-get.cjs (artifacts_file {filename, size} and ' +
        'artifacts_expire_at ISO-or-null, both tolerated absent by violationsForRestJob). The live run prefers a job ' +
        'that carries artifacts_file, so those fields are really compared; when no job in the discovery window has one ' +
        'it reports SKIPPED naming that gap instead of passing vacuously. job_log.cjs reads a DIFFERENT endpoint (.../jobs/:job_id/trace, a plain-text response read off ' +
        '`res.text`, never `res.json`) and destructures nothing off THIS shape, so it stands for nothing here.',
      run: async (host, token, project) => {
        const pipelines = await restGet(
          host, token, `/projects/${encodeURIComponent(project)}/pipelines?per_page=${JOB_DISCOVERY_WINDOW}`,
        );
        if (!Array.isArray(pipelines) || pipelines.length === 0) {
          return {
            evidence: null,
            violations: [
              'rest-job: FAILED — the pipelines discovery query returned zero pipelines. This project runs CI ' +
                'on every push; a genuinely empty result here means the discovery query itself is broken, not ' +
                'that the project has no pipelines to discover a job from — this contract point never SKIPs on ' +
                'that account (see standsFor).',
            ],
          };
        }
        let firstJobId = null;
        for (const pipeline of pipelines) {
          // eslint-disable-next-line no-await-in-loop -- deterministic, bounded discovery walk (see standsFor);
          // stops at the FIRST pipeline holding a job with artifacts_file, not a fan-out.
          const jobs = await restGet(
            host, token, `/projects/${encodeURIComponent(project)}/pipelines/${pipeline.id}/jobs?per_page=100`,
          );
          if (Array.isArray(jobs) && jobs.length > 0) {
            if (!firstJobId) firstJobId = jobs[0].id;
            const withArtifacts = jobs.find((j) => j && j.artifacts_file && typeof j.artifacts_file === 'object');
            if (withArtifacts) {
              // eslint-disable-next-line no-await-in-loop -- see above; fetches the SINGLE-job endpoint under test.
              const job = await restGet(host, token, `/projects/${encodeURIComponent(project)}/jobs/${withArtifacts.id}`);
              return { evidence: job, violations: violationsForRestJob(job) };
            }
          }
        }
        if (firstJobId) {
          const job = await restGet(host, token, `/projects/${encodeURIComponent(project)}/jobs/${firstJobId}`);
          const found = violationsForRestJob(job);
          if (found.length > 0) return { evidence: job, violations: found };
          return {
            evidence: job,
            violations: [
              `rest-job: SKIPPED — job ${firstJobId} passed the status check, but none of the ${pipelines.length} most-recent ` +
                'pipelines had a job carrying artifacts_file, so the artifacts_file / artifacts_expire_at shape ' +
                'was NOT exercised live this run (see standsFor).',
            ],
          };
        }
        return {
          evidence: null,
          violations: [
            `rest-job: FAILED — none of the ${pipelines.length} most-recent pipelines had a single job to check ` +
              'a shape against. This project runs CI on every push, so that many consecutive job-free pipelines ' +
              'is a genuine anomaly, not a state this contract point silently waves through (see standsFor).',
          ],
        };
      },
    },
    {
      name: 'rest-milestone',
      standsFor:
        'tests/mcp-gitlab-misc.test.sh and tests/mcp-gitlab-work-items.test.sh (milestones GET stubs). List and ' +
        'single-GET are live-verified IDENTICAL in shape (project 3, milestone 137) — unlike pipelines/MRs, no ' +
        'discover-then-fetch-single restructuring was needed for the rework #289 r2 field additions below.',
      run: async (host, token, project) => {
        const milestones = await restGet(host, token, `/projects/${encodeURIComponent(project)}/milestones?per_page=1`);
        if (!Array.isArray(milestones) || milestones.length === 0) {
          return { evidence: null, violations: ['rest-milestone: SKIPPED — project has no milestones to discover an id from'] };
        }
        return { evidence: milestones[0], violations: violationsForRestMilestone(milestones[0]) };
      },
    },
    {
      name: 'rest-branch',
      standsFor:
        'tests/mcp-gitlab-identity.test.sh and tests/mcp-gitlab-misc.test.sh (repository/branches GET stubs). List ' +
        'and single-branch-by-name are live-verified IDENTICAL in shape (project 3, branch "master") — this ' +
        'contract point checks the list response, which therefore genuinely stands for branch-get.cjs\'s own ' +
        'single-GET read too, and for ui-screenshots-run.cjs\'s own single-branch read of `commit.id`.',
      run: async (host, token, project) => {
        const branches = await restGet(host, token, `/projects/${encodeURIComponent(project)}/repository/branches?per_page=1`);
        if (!Array.isArray(branches) || branches.length === 0) {
          return { evidence: null, violations: ['rest-branch: SKIPPED — project has no branches to discover a name from'] };
        }
        return { evidence: branches[0], violations: violationsForRestBranch(branches[0]) };
      },
    },
    {
      // TASK #429 — the first live contract point for the Releases surface:
      // release-get.cjs/release-list.cjs are #429's own new READ tools;
      // release-create.cjs/release-update.cjs/release-delete.cjs stay
      // mutations, named in NOT_COVERED below, never checked live (this
      // file's own "no mutation, ever" scope boundary).
      name: 'rest-release',
      standsFor: 'tests/mcp-gitlab-release-get.test.sh\'s own stub server (release-get.cjs, release-list.cjs, #429).',
      run: async (host, token, project) => {
        const releases = await restGet(host, token, `/projects/${encodeURIComponent(project)}/releases?per_page=1`);
        if (!Array.isArray(releases) || releases.length === 0) {
          return { evidence: null, violations: ['rest-release: SKIPPED — project has no Releases to discover a tag from'] };
        }
        const listViolations = violationsForRestRelease(releases[0]);
        const single = await restGet(
          host, token, `/projects/${encodeURIComponent(project)}/releases/${encodeURIComponent(releases[0].tag_name)}`,
        );
        const singleViolations = violationsForRestRelease(single);
        return { evidence: { list: releases[0], single }, violations: [...listViolations, ...singleViolations] };
      },
    },
    {
      name: 'rest-mr-discussions',
      standsFor:
        'tests/mcp-gitlab-mr-thread-list.test.sh\'s own stub server (Task #292 — see this file\'s own header, ' +
        '"TASK #292", for why this landed as a contract point rather than a NOT_COVERED entry, and why it was ' +
        'missing at all: #287 brought this fake and mr-thread-list.cjs\'s own read site in AFTER #289\'s sweep had ' +
        'already run). Also stands for mr-support.cjs\'s countUnresolvedDiscussions() (notes[].resolvable/resolved), ' +
        'read by mr-discussions.cjs and (agent-core Task #630) tools/lib/merge-gate.cjs\'s own ' +
        'evaluateUnresolvedThreadsLeg() — mr-merge.cjs and mr-merge-checks.cjs both delegate to it, rather than ' +
        'each reading this endpoint a second time (REWORK #292 R1 — see this file\'s own header). ' +
        'DISCOVERY (REWORK #292 R1 — replaces the original "most recent MR, period" walk after a live-reproduced ' +
        'Blocker, see this file\'s own header): a bare `GET .../merge_requests?per_page=1` with no state filter ' +
        'returns the most recently CREATED merge request project-wide — draft or merged, with or without a single ' +
        'discussion on it — because GitLab\'s default state filter is `state=all`, sorted by `created_at desc`. In ' +
        'this project up to 3 dispatches run in parallel and a Draft MR opens at dispatch time, before its own work ' +
        'even starts (workflow.md §3, §6); a brand-new, thread-free Draft MR sitting at the very top of that ' +
        'ordering is therefore an ordinary state of this project\'s tracker, not an edge case, and it is exactly the ' +
        'state a release-branch/tag pipeline can find itself in while other Tasks are still in flight. The fix is a ' +
        'PROPERTY, not a query-string patch: this contract point must select an MR that actually carries the shape ' +
        'it claims to check, deterministically. The discovery query now filters `state=merged&order_by=updated_at' +
        '&sort=desc` (excluding every draft/opened MR from consideration outright, however recently it was created) ' +
        `and walks up to ${MR_DISCUSSIONS_DISCOVERY_WINDOW} of the most-recently-updated MERGED candidates, in ` +
        'order, taking the first one whose own discussions are non-empty — never trusting the single most-recent ' +
        'merged MR alone to happen to carry a discussion. ' +
        'NO SKIP PATH SURVIVES FOR THIS CONTRACT POINT — both former SKIP outcomes ("no merge requests at all", ' +
        '"the one discovered MR has no discussions") are now a loud FAIL instead, and the reasoning is specific to ' +
        'THIS project rather than a general policy: (a) this project\'s workflow mandates a Reviewer dispatch, and ' +
        'therefore a merged MR, before ANY Task branch reaches a release checkpoint at all (workflow.md §6) — this ' +
        'project has hundreds of merged MRs by the time any release pipeline runs, so a `state=merged` query ' +
        `returning zero results can only mean the discovery query itself is broken, never that the project has no ` +
        `history to discover from; (b) a window of ${MR_DISCUSSIONS_DISCOVERY_WINDOW} consecutive merged MRs, none ` +
        'of them carrying a single discussion thread, would mean this project\'s own review discipline had silently ' +
        'stopped happening across dozens of Tasks in a row — a genuine anomaly worth surfacing loudly, not a normal ' +
        'state a release pipeline should shrug off as "nothing to check here". A SKIP that can fire in the exact ' +
        'situation this check exists to guard (the release pipeline, with other work in flight) is the "green ' +
        'light that checks nothing" #289 exists to eliminate one level up — so this point never emits one. ' +
        'Live-reproduced (2026-08-26): the pre-fix code SKIPped against MR !318 (a genuinely empty, concurrently-' +
        'opened Draft MR sitting at the top of created_at ordering, discussions.length === 0) while ' +
        '`state=merged&per_page=1` returned MR !316 (11 discussions) at the very same instant; the fixed code, run ' +
        'against that identical live state (MR !318 still the newest-created MR project-wide), PASSes by finding ' +
        'MR !316 through the merged-only walk — see this Task\'s own report for the exact commands and output.',
      run: async (host, token, project) => {
        const candidates = await restGet(
          host, token,
          `/projects/${encodeURIComponent(project)}/merge_requests` +
            `?state=merged&order_by=updated_at&sort=desc&per_page=${MR_DISCUSSIONS_DISCOVERY_WINDOW}`,
        );
        if (!Array.isArray(candidates) || candidates.length === 0) {
          return {
            evidence: null,
            violations: [
              'rest-mr-discussions: FAILED — the state=merged discovery query returned zero merge requests. This ' +
                'project has hundreds of merged MRs by construction (workflow.md §6 mandates a Reviewer dispatch, ' +
                'hence a merged MR, before any task branch reaches a release checkpoint); a genuinely empty result ' +
                'here means the discovery query itself is broken, not that the project has no history — this ' +
                'contract point never SKIPs on that account (see standsFor).',
            ],
          };
        }
        for (const mr of candidates) {
          // eslint-disable-next-line no-await-in-loop -- deterministic, bounded discovery walk (see standsFor); the
          // whole point is to stop at the FIRST merged MR that actually carries discussions, not to fan out.
          const discussions = await restGet(
            host, token, `/projects/${encodeURIComponent(project)}/merge_requests/${mr.iid}/discussions?per_page=100`,
          );
          if (Array.isArray(discussions) && discussions.length > 0) {
            return { evidence: discussions, violations: violationsForRestMrDiscussions(discussions) };
          }
        }
        return {
          evidence: null,
          violations: [
            `rest-mr-discussions: FAILED — none of the ${candidates.length} most-recently-updated MERGED merge ` +
              'requests carried any discussions to check. Given this project\'s mandatory-Reviewer workflow ' +
              `(workflow.md §6), ${MR_DISCUSSIONS_DISCOVERY_WINDOW} consecutive merged MRs with zero discussion ` +
              'threads between them is a genuine anomaly, not a state this contract point silently waves through ' +
              '(see standsFor).',
          ],
        };
      },
    },
    {
      // TASK #338 — this repository's own scope item 2, finding 2: closes
      // the one genuine gap the sweep for prose-backed readers found
      // (server.cjs's own resolveThreadAuthorRoleContext, #335). No
      // discovery walk needed, unlike almost every other point in this
      // file — an authenticated token always resolves an identity, so
      // there is no "does this project have one yet" question to ask
      // first.
      name: 'rest-whoami',
      standsFor:
        "tests/mcp-gitlab-server.test.sh's own loopback thread-fixture (added at #335): its own " +
        "GET /api/v4/user handler answers with the SAME {username} shape this point checks live — see " +
        'violationsForRestWhoami\'s own doc comment for why this file used to be misclassified as carrying ' +
        'no GitLab fake at all.',
      run: async (host, token, project) => {
        const body = await restGet(host, token, '/user');
        return { evidence: body, violations: violationsForRestWhoami(body) };
      },
    },
    {
      // agent-core Task #566 — tools/lib/assignee.cjs's own resolveUserId()
      // (status_transition/handoff_accept's automatic assignee derivation)
      // is the one production reader of this endpoint; see
      // violationsForRestProjectUsers's own doc comment for exactly which
      // fields it reads and why an exact-username match is checked, not
      // merely a non-empty result.
      name: 'rest-project-users',
      standsFor:
        'No tests/mcp-gitlab-*.test.sh fake needs correcting here for this Task — assignee.cjs is new, and its ' +
        'own dedicated oracle (tests/mcp-gitlab-assignee.test.sh) already builds a purpose-built GET ' +
        '/projects/:id/users?search=... stub matching this exact shape ({id, username}, filtered by ' +
        "assignee.cjs's own `username === search` predicate). This contract point is what proves that fake " +
        'still agrees with the LIVE instance (this file\'s whole "WHY THIS EXISTS", #286) — never mutates, ' +
        'never invents a throwaway member: discovers one REAL project member via an UNFILTERED ' +
        '`?per_page=1` list, then re-issues the SAME search-filtered query assignee.cjs itself sends, against ' +
        "that member's own real username.",
      run: async (host, token, project) => {
        const anyMember = await restGet(host, token, `/projects/${encodeURIComponent(project)}/users?per_page=1`);
        if (!Array.isArray(anyMember) || anyMember.length === 0 || !anyMember[0] || !isNonEmptyString(anyMember[0].username)) {
          return { evidence: null, violations: ['rest-project-users: SKIPPED — project has no members to discover a username from'] };
        }
        const searchedUsername = anyMember[0].username;
        const list = await restGet(
          host, token, `/projects/${encodeURIComponent(project)}/users?search=${encodeURIComponent(searchedUsername)}`,
        );
        const evidence = { searchedUsername, list };
        return { evidence, violations: violationsForRestProjectUsers(evidence) };
      },
    },
    {
      // TASK #338, REWORK R1 (MR !380 review, Major finding) — replaces the
      // false "listNotes() reads only .body" claim this file's header used
      // to carry with a real live contract point. Discovers an issue/task
      // the same way rest-issue does (list, take the first), then reads
      // that issue's own notes — SKIPPED (not a failure) if the project has
      // no issues/tasks, or if the discovered one happens to carry no
      // notes/comments yet.
      name: 'rest-note',
      standsFor:
        "tests/mcp-gitlab-report.test.sh's own notes-by-task stub — its own POST handler returns exactly the " +
        '{id, body, author: {username}, created_at} shape this point checks (see that file, "stub GitLab ' +
        'server: one project, notes keyed per Task iid"). See violationsForRestNote\'s own doc comment for the ' +
        'false ".body only" claim this corrects.',
      run: async (host, token, project) => {
        const issues = await restGet(host, token, `/projects/${encodeURIComponent(project)}/issues?per_page=1`);
        if (!Array.isArray(issues) || issues.length === 0) {
          return { evidence: null, violations: ['rest-note: SKIPPED — project has no issues/tasks to discover an iid from'] };
        }
        const notes = await restGet(host, token, `/projects/${encodeURIComponent(project)}/issues/${issues[0].iid}/notes?per_page=1`);
        if (!Array.isArray(notes) || notes.length === 0) {
          return { evidence: null, violations: ['rest-note: SKIPPED — discovered issue/task has no notes/comments to check'] };
        }
        return { evidence: notes[0], violations: violationsForRestNote(notes[0]) };
      },
    },
    {
      // TASK #343 — this repository's own scope item 2: a contract point
      // comparing the page size a LIVE list endpoint actually returns
      // against the one requested, for endpoints the report tooling
      // (milestone-reconcile.sh, mine-severity.cjs, mine-dispatch-tokens.cjs)
      // and this project's own MCP report tools (comments_list, mr_list,
      // ...) depend on. See violationsForRestPaginationPage's own doc
      // comment for why this is a disagreement class no hand-written fake
      // can ever reproduce, and gitlab.cjs's restPaginated own doc comment
      // for the header-reading fix this pins.
      name: 'rest-pagination-headers',
      standsFor:
        'No tests/mcp-gitlab-*.test.sh fake needs correcting here for the SAME reason none of them could ever ' +
        'fail this point: every one of them honours the requested page size exactly (file header, "WHAT THIS ' +
        'CHECKS") — this contract point exists to catch the live instance (or a proxy in front of it) diverging ' +
        'from that assumption, not to stand for any one fake\'s own stub. Checked against /pipelines and ' +
        '/merge_requests, per_page=2 — the two REST list shapes report_tools/milestone-reconcile.sh\'s own ' +
        '`rest_next_page()` and this project\'s comments_list/mr_list/pipeline_list MCP tools all read the same ' +
        'way (gitlab.cjs\'s restPaginated).',
      run: async (host, token, project) => {
        const requestedPerPage = 2;
        const targets = [
          ['pipelines', `/projects/${encodeURIComponent(project)}/pipelines?per_page=${requestedPerPage}`],
          [
            'merge_requests',
            `/projects/${encodeURIComponent(project)}/merge_requests` +
              `?per_page=${requestedPerPage}&order_by=created_at&sort=desc`,
          ],
        ];
        const violations = [];
        const evidence = {};
        for (const [label, apiPath] of targets) {
          // eslint-disable-next-line no-await-in-loop -- two independent, sequential read-only GETs; no fan-out needed
          const page = await restGetPage(host, token, apiPath);
          const pointEvidence = { label, requestedPerPage, body: page.body, headers: page.headers };
          evidence[label] = pointEvidence;
          violations.push(...violationsForRestPaginationPage(pointEvidence));
        }
        return { evidence, violations };
      },
    },
    {
      // Task #1162 — the paginated MR diffs the doc-first gate and the not-applicable-diff leg read through
      // mr-support.cjs's readMrChangedDiffs, replacing the 1000-capped repository/compare. Same MR discovery as
      // rest-merge-request above (newest-updated MERGED MR with head != base, no SKIP path).
      name: 'rest-mr-diffs',
      standsFor:
        'the GET .../merge_requests/:iid/diffs stubs of tests/mcp-gitlab-doc-first-gate.test.sh, ' +
        'tests/mcp-gitlab-merge.test.sh, tests/mcp-gitlab-handoff-accept-doc-first.test.sh, ' +
        'tests/mcp-gitlab-requirements-gate.test.sh and tests/mcp-gitlab-requirements-linked.test.sh (each serves ' +
        '{old_path, new_path} entries with an X-Next-Page header; the live answer also carries new_file/deleted_file/' +
        'renamed_file, checked here), and for report-mining.cjs\'s own read of the same endpoint.',
      run: async (host, token, project) => {
        const mrs = await discoverMergedMergeRequests(host, token, project);
        const requestedPerPage = 2;
        for (const mr of mrs) {
          // eslint-disable-next-line no-await-in-loop -- bounded discovery walk, stops at the first non-empty-diff MR.
          const body = await restGet(host, token, `/projects/${encodeURIComponent(project)}/merge_requests/${mr.iid}`);
          const refs = body && body.diff_refs;
          if (refs && typeof refs === 'object' && refs.base_sha && refs.head_sha && refs.base_sha !== refs.head_sha) {
            const page = await restGetPage(
              host,
              token,
              `/projects/${encodeURIComponent(project)}/merge_requests/${mr.iid}/diffs?per_page=${requestedPerPage}`,
            );
            const evidence = { label: `merge_requests/${mr.iid}/diffs`, requestedPerPage, body: page.body, headers: page.headers };
            return { evidence, violations: violationsForRestMrDiffsPage(evidence) };
          }
        }
        return {
          evidence: null,
          violations: [
            `rest-mr-diffs: FAILED — none of the ${mrs.length} most-recently-updated MERGED merge requests has a ` +
              'non-empty diff to read the diffs endpoint from; this contract point never SKIPs.',
          ],
        };
      },
    },
    {
      // Task #1167 — the recursive repository tree walk (the page loop of the requirements-package listing, the stale
      // guard and a one-sided directory of the level-by-level comparison). Runs the SAME walkRecursiveTreeFiles, over
      // a client adapter onto this script's own HTTP plumbing, never a reimplementation of the walk, and compares the
      // entry count with `git ls-tree -r --full-tree <sha>` of the job's own checkout (blobs and submodule entries, the
      // basis the walk keeps; directories are dropped on both sides). This repository's tree spans many pages, so equality
      // proves the walk is complete: not capped, and keyset pagination actually honoured. Never SKIPs: a missing git or
      // an unreadable sha is a FAIL.
      name: 'rest-repository-tree',
      standsFor:
        'the GET .../repository/tree?recursive=true&pagination=keyset stubs of tests/mcp-gitlab-mr-changed-trees.test.sh, ' +
        'tests/mcp-gitlab-doc-first-gate.test.sh and tests/mcp-gitlab-merge.test.sh (each serves rows in pages with a ' +
        'Link rel="next" page_token header); the live walk of this pipeline\'s own commit must return exactly as many ' +
        'file entries as git ls-tree -r --full-tree lists, which a capped or non-keyset walk cannot.',
      run: async (host, token, project) => {
        const { walkRecursiveTreeFiles } = require(path.join(__dirname, '..', 'tooling', 'mcp-gitlab', 'tools', 'lib', 'repo-tree.cjs'));
        const sha = (process.env.CI_COMMIT_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })).trim();
        const client = {
          async rest(req) {
            const qs = new URLSearchParams(Object.entries(req.query || {}).map(([k, v]) => [k, String(v)])).toString();
            const page = await restGetPage(host, token, `${req.path}${qs ? '?' + qs : ''}`);
            return { json: page.body, headers: page.headers };
          },
        };
        const files = await walkRecursiveTreeFiles(client, encodeURIComponent(project), sha);
        // -z: NUL-terminated records, so a path containing a newline cannot skew the count.
        const listing = execFileSync('git', ['ls-tree', '-r', '--full-tree', '-z', sha], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
        // Each record is `<mode> SP <type> SP <sha> TAB <path>`; -r already omits tree entries.
        const localFiles = new Map();
        for (const rec of listing.split('\0')) {
          if (rec === '') continue;
          const m = /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]*)$/.exec(rec);
          if (!m) throw new Error(`rest-repository-tree: cannot parse a git ls-tree record: ${JSON.stringify(rec)}`);
          localFiles.set(m[4], { id: m[3], mode: m[1] });
        }
        process.stdout.write(`  rest-repository-tree: API walk returned ${files.size} file entries, git ls-tree -r --full-tree ${sha} lists ${localFiles.size}\n`);
        const evidence = { sha, apiFiles: files, localFiles };
        return { evidence, violations: violationsForRestRepositoryTree(evidence) };
      },
    },
    {
      // Task #1448: the one-directory (non-recursive) listing the level-by-level tree comparison reads, over the SAME
      // functions the gate runs. Never SKIPs.
      name: 'rest-repository-tree-directory',
      standsFor:
        'the one-directory GET .../repository/tree?pagination=keyset&path= listings tests/lib/tree-listing.cjs serves to ' +
        'the fakes of tests/mcp-gitlab-mr-changed-trees.test.sh, tests/mcp-gitlab-doc-first-gate.test.sh, ' +
        'tests/mcp-gitlab-merge.test.sh and tests/mcp-gitlab-report-mining-overflow.test.sh (and the own fake of ' +
        'tests/mcp-gitlab-commit-paths.test.sh): entries, subtree ids and the paging of one directory against git ls-tree ' +
        'of this pipeline\'s own commit, and the level walk against two recursive walks of it and its first parent.',
      run: async (host, token, project) => {
        const sha = (process.env.CI_COMMIT_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })).trim();
        const client = {
          async rest(req) {
            const qs = new URLSearchParams(Object.entries(req.query || {}).map(([k, v]) => [k, String(v)])).toString();
            const page = await restGetPage(host, token, `${req.path}${qs ? '?' + qs : ''}`);
            return { json: page.body, headers: page.headers };
          },
        };
        const evidence = await collectTreeDirectoryEvidence(client, encodeURIComponent(project), sha);
        process.stdout.write(
          `  rest-repository-tree-directory: ${evidence.dir} has ${evidence.dirApi.size} entries, read in pages of ${evidence.perPage}; ` +
            `${evidence.levels.length} changed path(s) against the first parent\n`,
        );
        return { evidence, violations: violationsForRestRepositoryTreeDirectory(evidence) };
      },
    },
    {
      // TASK #403 — see this file's own header, "TASK #403", for the
      // incident and why this reaches past the tests/mcp-gitlab-*.test.sh
      // coverage set entirely: milestone-reconcile.sh and
      // milestone-reconcile-adoption.sh build this exact query by hand and
      // parse it with grep/sed, never through work-items.cjs.
      name: 'graphql-issues-milestone-state',
      standsFor:
        'No tests/mcp-gitlab-*.test.sh fake stands for this — milestone-reconcile.sh and ' +
        'milestone-reconcile-adoption.sh both talk to GraphQL directly (curl, hand-built query), bypassing ' +
        'the MCP server (tooling/mcp-gitlab/work-items.cjs) this file\'s coverage set is otherwise scoped to, ' +
        'the same reason rest-pagination-headers above needed no tests/mcp-gitlab-*.test.sh entry either. ' +
        'Checked live against Project.issues(types: [TASK], first: 5) — the same shape those two scripts query, ' +
        'minus the --milestone filter (a WHERE clause, not a shape/vocabulary change) since this contract point ' +
        'needs no specific milestone to exist to check the response shape and state vocabulary.',
      run: async (host, token, project) => {
        const body = await graphql(
          host,
          token,
          'query($fullPath: ID!) { project(fullPath: $fullPath) { issues(types: [TASK], first: 5) { nodes { iid state } } } }',
          { fullPath: project },
        );
        return { evidence: body, violations: violationsForGraphqlIssuesMilestoneState(body) };
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// Named, not covered — every stub endpoint the eleven tests/mcp-gitlab-*.test.sh
// stub servers hold that this Task's own scope (read-only, no litter — see
// file header) does not exercise live. Printed unconditionally, every run.
// ---------------------------------------------------------------------------

const NOT_COVERED = [
  {
    // TASK #1114 — the job-token allowlist tools' own reader.
    file: 'tests/mcp-gitlab-registry-settings.test.sh',
    endpoints:
      'GET .../job_token_scope/allowlist and GET .../job_token_scope/groups_allowlist (tools/lib/job-token-allowlist.cjs\'s ' +
      'readEntries, called by job_token_allowlist_list/add/remove alike) and POST/DELETE on the same two paths (the ' +
      'add/remove mutations, squarely inside this file\'s own "no mutation, ever" boundary). The two GETs are genuine ' +
      'reads with no live CONTRACT_POINTS check added yet: the allowlist endpoints need a Maintainer role, which this ' +
      'script\'s own read-only token is not guaranteed to hold, and the new tools cannot be exercised through this ' +
      'repository\'s own MCP server in the SAME session that wrote them (restart requirement) — a live comparison ' +
      'against the real {id, path_with_namespace, ...} (projects) and documented {id, web_url, name} (groups) entry shapes is PENDING for ' +
      'whoever next runs contract-check.cjs live with a Maintainer-level token, not performed here on an unverified ' +
      'reading.',
  },
  { file: 'tests/mcp-gitlab-client.test.sh', endpoints: 'POST/GET .../notes (comment create/read; the command-only create response, HTTP 202 {commands_changes, summary}, is shape-locked OFFLINE ONLY by violationsForCommentPostCommandOnly, never live: it is a POST, TASK #678); GET /api/v4/whoami-echo (an identity probe this stub invents, not a real GitLab endpoint)' },
  { file: 'tests/mcp-gitlab-identity.test.sh', endpoints: 'GET .../issues/:iid/notes' },
  {
    // TASK #329 finding 3 (this file's own header) — added after #289's
    // original sweep, for the dedicated label_events tool; never named here.
    file: 'tests/mcp-gitlab-label-events.test.sh',
    endpoints:
      'GET .../issues/:iid/resource_label_events AND GET .../merge_requests/:iid/resource_label_events ' +
      '(label_events, both itemType branches) — the raw event feed, never mined or aggregated by this ' +
      "tool (its own header); same reasoning as misc.test.sh's own narrower issues-only stub below. " +
      'Its own reader: label-events.cjs (TASK #338). TASK #477: tools/lib/report-mining.cjs\'s ' +
      '`mineRoute`/`mineTiming\' now read the identical GET .../issues/:iid/resource_label_events endpoint ' +
      'directly (never through label-events.cjs itself) — the SAME disclosed gap as above, read a second ' +
      'time, not a new one: no live CONTRACT_POINTS check exists for this shape at all, for either reader. ' +
      'Unlike label-events.cjs, report-mining.cjs DOES mine/aggregate this feed (route/stage_seconds/ ' +
      'awaiting_answer) — that computation is exercised by tests/mcp-gitlab-report-mining.test.sh\'s own ' +
      'fixture-fed oracle, never by this live-shape checker, which checks response shape only, never what a ' +
      'reader does with it. TASK #569: handoff-accept.cjs\'s own `fetchHandoffSignalTimestamp` reads the ' +
      'IDENTICAL GET .../issues/:iid/resource_label_events endpoint a third time (via `gitlab.restPaginated`, ' +
      'never a bare `restPaginated` call — outside THIS script\'s own static-scan detection, which looks for ' +
      'the bare identifier form, but named here anyway rather than left to depend on that blind spot) — same ' +
      'disclosed gap, read a third time, not a new one. AGENT-CORE TASK #610: tools/lib/label-event-reconcile.cjs' +
      '\'s own `fetchLabelAddTimestamps` reads the SAME endpoint a fourth time (bare `restPaginated` — the ' +
      'reader THIS script\'s own static scan actually finds), reconciling a candidate dispatches[] window\'s ' +
      'own [started, ended] span against a caller-named set of label-add events on this feed, before either of ' +
      'its two callers bills that window again — close-time-backfill.cjs, under the Architect\'s own identity ' +
      'at Task close, and (REWORK ROUND 1, Reviewer-caught) handoff-signal.cjs\'s own backfill loop, under the ' +
      'signalling role\'s own identity, for the identical reason: a window a role already billed while OPEN ' +
      'can be closed LATER by status_transition\'s own park-resume path (or report_append_dispatch\'s own ' +
      'same-stage auto-close) with no handoff_accept call, and therefore no "timeLogged" marker, anywhere near ' +
      'it — same disclosed gap, read a fourth time, from a fourth call site, never a new one.',
  },
  {
    file: 'tests/mcp-gitlab-labels-provision.test.sh',
    endpoints: 'GET/POST .../labels (project label list/create). Its own reader: labels.cjs (TASK #338).',
  },
  {
    file: 'tests/mcp-gitlab-legacy.test.sh',
    endpoints:
      'GET .../issues (list) — REST shape only, no new vocabulary beyond rest-issue above; PUT .../issues/:iid ' +
      '(description-only update path) — a DISTINCT, narrower shape than its own GET or than rest-issue checks ' +
      'live: {iid, title, description}, no state at all (rework #289 r1 — the same "distinct shape behind the ' +
      'same stub server" pattern the status.test.sh PUT below was originally missed under)',
  },
  {
    file: 'tests/mcp-gitlab-merge.test.sh',
    endpoints:
      'PUT .../merge_requests/:iid/merge; GET .../discussions; GET .../commits (agent-core Task #630: the ' +
      'commits read is now tools/lib/merge-gate.cjs\'s own evaluateClosingKeywordLeg(), which mr-merge.cjs and ' +
      'mr-merge-checks.cjs both delegate to; POST .../jobs/:id/play and POST .../discussions, this same tool\'s ' +
      'own barrier-leg mutations, stay a mutation squarely inside this file\'s own "no mutation, ever" boundary)',
  },
  {
    file: 'tests/mcp-gitlab-release-plan-executed-tests.test.sh',
    endpoints:
      'GET .../pipelines/:pipeline_id/test_report_summary — CHECKED live by the rest-test-report-summary ' +
      'contract point above (TASK #662, re-pointed by #822), not excluded; GET .../pipelines?ref=&status=success — ' +
      'the previous release branch\'s baseline lookup (listed by ref although the branch is normally deleted: ' +
      'verified live in #822), reading only `id` off the entry, the already-checked rest-pipeline LIST shape; ' +
      'GET .../repository/tags?search=^v — the tag list the previous release is picked from by semver, read for ' +
      '`name` only; the stub also answers the branches, tag, merge-request and pipeline shapes ' +
      'tests/mcp-gitlab-release-plan.test.sh above already accounts for.',
  },
  {
    file: 'tests/mcp-gitlab-misc.test.sh',
    endpoints:
      'POST/DELETE .../repository/branches; GET .../repository/compare (its own reader: branch-compare.cjs, ' +
      'TASK #338; TASK #477: tools/lib/report-mining.cjs\'s own `mineCode` reads the IDENTICAL success shape ' +
      '(commits[]/diffs[].diff) off the SAME endpoint — the same disclosed gap as branch-compare.cjs\'s own ' +
      'read, no live CONTRACT_POINTS check exists for it either, read a second time rather than a new gap. ' +
      'TASK #516/#1162: the `not-applicable-diff` leg (agent-core Task #630: now tools/lib/merge-gate.cjs\'s own ' +
      'evaluateNotApplicableDiffLeg(), which mr-merge.cjs and mr-merge-checks.cjs both delegate to) and the ' +
      'doc-first gate do NOT read this endpoint (Task #1162: it is capped at 1000 entries): both read the MR\'s ' +
      'changed paths through tools/lib/mr-support.cjs\'s readMrChangedDiffs from GET .../merge_requests/:iid/diffs, ' +
      'whose shape and X-Next-Page header are live-checked by the rest-mr-diffs contract point; that endpoint alone is ' +
      'NOT the complete source for an MR over the instance diff limits (Task #1167: it serves a truncated list, ' +
      'changes_count "N+"), so the reader then compares the repository trees of diff_refs.base_sha and head_sha level ' +
      'by level, whose listings are live-checked by the rest-repository-tree-directory contract point (the recursive ' +
      'walk by rest-repository-tree); the truncation ' +
      'cross-check against mr.changes_count is live-checked as a field on the rest-merge-request contract point. ' +
      'TASK #477 ALSO makes this endpoint\'s 404 STATUS CODE — for a deleted/nonexistent branch — load-bearing ' +
      'for the first time (report-mining.cjs\'s own header: a 404 there now mines code as a real zero rather ' +
      'than refusing the whole report_finalize call). That is a BEHAVIOUR dependency on an error path, not a ' +
      'response SHAPE — explicitly out of what this script ever checks (this file\'s own header: "Response ' +
      'SHAPE and VALUE VOCABULARY only, never behaviour"), so it is deliberately and visibly NOT a candidate ' +
      'for a live contract point here. Verified instead by tests/mcp-gitlab-report-mining.test.sh\'s own ' +
      'fake-client orchestrator cases (a 404 mines as zero; a non-404 error still propagates) — never by a ' +
      'live call against this project\'s own GitLab instance, since deliberately deleting a real branch to ' +
      'provoke a live 404 would be exactly the "no mutation, ever" boundary this file\'s own header forbids.); ' +
      'GET/POST .../repository/tags (its own reader: tag-create.cjs\'s existence-probe GET, ' +
      'TASK #338); POST .../releases (its own reader: release-create.cjs\'s existence-probe GET against ' +
      '.../repository/tags and its own post-write verify refetch against .../releases/:tag_name, TASK #338); ' +
      'GET/PUT .../releases/:tag_name (its own reader: release-update.cjs\'s existence-precheck GET and its ' +
      'own PUT + post-write verify refetch against the SAME endpoint release-create.cjs\'s post-write refetch ' +
      'already uses, TASK #428); ' +
      'GET .../jobs/:id/trace (its own reader: job-log.cjs, which destructures nothing off the response at all ' +
      '— TASK #338); GET/PUT/POST .../milestones (mutations + list-by-milestone); ' +
      'GET .../issues/:iid/resource_label_events; GET /projects/1 — a DISTINCT, narrower shape than rest-project ' +
      'checks live: {id, default_branch} only, no path_with_namespace (this stub exists solely for ' +
      "branch_create's own default-branch lookup — rework #289 r1); " +
      'GET .../protected_branches (its own reader: protected-branches-list.cjs, TASK #430) and ' +
      'GET .../protected_tags (its own reader: protected-tags-list.cjs, TASK #430) — same reasoning as ' +
      'label-events.cjs\'s own NOT_COVERED entry above: a genuine read, no CONTRACT_POINTS live check added ' +
      'yet. Task #430\'s own report records why: the tool modules land here but cannot be exercised through ' +
      'this repository\'s own MCP server in the SAME session that wrote them (TOOL-HOOKRT-6\'s ' +
      'require()-cache/restart requirement) — a live comparison against project_params.md §9\'s hand-carried ' +
      'push_access_levels/merge_access_levels/allow_force_push and create_access_levels facts is therefore ' +
      "left PENDING for whoever next runs contract-check.cjs live against this project, not performed here " +
      'on an unverified reading.',
  },
  {
    file: 'tests/mcp-gitlab-mr-close.test.sh',
    endpoints:
      'PUT .../merge_requests/:iid (mr_close\'s state_event:"close" path) — a mutation, squarely inside this ' +
      'file\'s own "no mutation, ever" boundary (file header, "Scope discipline"). The GET .../merge_requests/:iid ' +
      'this stub also serves needs no separate mention here — it is the SAME endpoint/shape the live ' +
      'rest-merge-request CONTRACT_POINTS entry already checks (mr-merge.cjs/mr-update.cjs read it too).',
  },
  { file: 'tests/mcp-gitlab-mr.test.sh', endpoints: 'POST .../merge_requests (create); GET/PUT/POST .../discussions and .../discussions/:id/notes' },
  {
    file: 'tests/mcp-gitlab-protected-branch-protect.test.sh',
    endpoints:
      'GET .../protected_branches (its own reader, alongside protected-branches-list.cjs: TASK #647\'s own ' +
      'protected-branch-protect.cjs reuses the IDENTICAL list+shape read that tool already makes for its own ' +
      'precheck — never a second, independently-maintained read path — so this is the SAME already-disclosed ' +
      'gap the misc.test.sh entry above already names for protected-branches-list.cjs/protected-tags-list.cjs, ' +
      'read a second time by a second file, not a new one); ' +
      'POST .../protected_branches (protected-branch-protect.cjs\'s own create — a mutation, squarely inside ' +
      'this file\'s own "no mutation, ever" boundary, the same reasoning as every other create in this family).',
  },
  {
    file: 'tests/mcp-gitlab-report.test.sh',
    endpoints:
      'POST .../notes (create); PUT .../notes/:id (update) — both mutations, squarely inside this file\'s own ' +
      '"no mutation, ever" boundary (file header, "Scope discipline"). CORRECTED, REWORK #338 R1 (MR !380 ' +
      'review, Major finding): the GET half (.../issues/:iid/notes) used to be named here too, on the false ' +
      'claim that tools/lib/notes.cjs\'s listNotes() "reads only `.body`" — it also reads `.id`/' +
      '`.author.username`/`.created_at` (see violationsForRestNote\'s own doc comment). Moved OUT of this ' +
      'entry: the GET half is now the rest-note CONTRACT_POINTS entry, a real live check of listNotes()\'s ' +
      'own shape.',
  },
  {
    file: 'tests/mcp-gitlab-status.test.sh',
    endpoints:
      'PUT .../merge_requests/:iid (mr_label_verify\'s add-labels-only path, #270) — a DISTINCT, narrower shape ' +
      'than the rest-merge-request contract point checks live: {iid, labels} only, no state/draft/diff_refs/' +
      'web_url. Review thread MR !312 line 574 (#289): this file\'s own other endpoints (workItemTypes, ' +
      'workItems(iids:...), issueMatch GET/PUT) are accounted for via CONTRACT_POINTS\' own standsFor above, but ' +
      "this PUT was previously named in neither list — the original instance of the gap this file's own header" +
      ' now warns about generally.',
  },
  {
    file: 'tests/mcp-gitlab-work-items.test.sh',
    endpoints:
      'GraphQL workItemCreate(...) and workItemUpdate(...) mutations; POST .../issues/:iid/links; PUT .../issues/:iid ' +
      '— same distinct narrower shape as legacy.test.sh\'s own PUT above: {iid, title, description}, no state. ' +
      'TASK #645 (child of Issue #643) adds GET .../issues/:iid/links (its own reader: work-items.cjs\'s ' +
      'fetchIssueLinks, called by work-item-links.cjs and work-item-link-remove.cjs alike) and DELETE ' +
      '.../issues/:iid/links/:issue_link_id (work-items.cjs\'s deleteIssueLink, work-item-link-remove.cjs only — a ' +
      'mutation, squarely inside this file\'s own "no mutation, ever" boundary). The GET is a genuine read with no ' +
      'live CONTRACT_POINTS check added yet — same reasoning as protected_branches_list/protected_tags_list\'s own ' +
      'entry above (Task #430): the tool modules land here but cannot be exercised through this repository\'s own ' +
      'MCP server in the SAME session that wrote them (TOOL-HOOKRT-6\'s require()-cache/restart requirement) ' +
      '— a live comparison against a real relates_to link\'s own {iid, project_id, title, state, issue_link_id, ' +
      'link_type} shape is therefore left PENDING for whoever next runs contract-check.cjs live against this ' +
      'project, not performed here on an unverified reading.',
  },
  {
    // Task #292 finding 2 (this file's own header, "TASK #292") — #288's own
    // fake, merged after #289's sweep, named nowhere until now.
    file: 'tests/mcp-gitlab-missing-ops.test.sh',
    endpoints:
      'POST .../variables (variable_set create branch), PUT .../variables/:key (variable_set update branch), ' +
      'DELETE .../repository/tags/:name (tag_delete), DELETE .../releases/:tag_name (release_delete), ' +
      'POST .../pipelines/:id/retry (pipeline_retry), POST .../jobs/:id/retry (job_retry), ' +
      'POST .../pipelines/:id/cancel (pipeline_cancel), POST .../jobs/:id/cancel (job_cancel, #361), ' +
      'POST .../jobs/:id/play (job_play, #427) — eight ' +
      'mutations, squarely inside this file\'s own "no mutation, ever" boundary (file header, "Scope ' +
      'discipline"). pipeline-cancel.cjs\'s own precheck read (its own tool file — pipeline_cancel is the ' +
      'tool name), GET .../pipelines/:id, needs no separate mention here — it is the SAME endpoint/shape ' +
      'the live rest-pipeline CONTRACT_POINTS entry below already checks (pipeline-get.cjs reads it too). ' +
      'job_cancel\'s own precheck read, GET .../jobs/:job_id (a ' +
      'SINGLE job by id), likewise needs no separate mention here any more (TASK #367, closing the gap this ' +
      'entry used to name honestly) — it is now the rest-job CONTRACT_POINTS entry below, a real live check ' +
      'of the one field (`status`) job-cancel.cjs actually reads off it; rest-pipeline-jobs still checks a ' +
      'genuinely distinct endpoint, the LIST shape (.../pipelines/:id/jobs). job_play.cjs\'s own precheck ' +
      'read is the identical GET .../jobs/:job_id endpoint and the identical `status` field — the SAME ' +
      'rest-job CONTRACT_POINTS entry, no new entry needed for it either (see violationsForRestJob\'s own ' +
      'doc comment). ' +
      'GET .../variables (variable_list) and GET .../variables/:key (variable_get) are read-only but gated ' +
      'behind a Maintainer+ project-role floor this script\'s own token is not guaranteed to hold ' +
      '(field-notes.md §6\'s documented bare-403-on-Developer trap) — probing a live CI/CD-variable endpoint ' +
      'for a shape check is also simply the wrong kind of value to go near for a check whose whole point is ' +
      'never touching anything sensitive it does not have to. Own readers (TASK #338): variable-get.cjs and ' +
      'variable-list.cjs read the two GET endpoints named above; variable-set.cjs makes the identical ' +
      'existence-probe GET as its own first step, same endpoint, same role floor, same reasoning.',
  },
  {
    // Task #898 — the group-level variable tools' own fake.
    file: 'tests/mcp-gitlab-group-variables.test.sh',
    endpoints:
      'GET .../groups/:id/variables (group-variable-list.cjs) and GET .../groups/:id/variables/:key ' +
      '(group-variable-get.cjs, and the existence-probe GET group-variable-set.cjs makes first), POST ' +
      '.../groups/:id/variables and PUT .../groups/:id/variables/:key (group-variable-set.cjs, mutations ' +
      'inside this file\'s own "no mutation, ever" boundary). The reads sit behind the Owner role on the ' +
      'group (even reading needs it), which this script\'s own token does not hold, and a variable endpoint ' +
      'is the wrong value to probe for a shape check — the same reasoning as the project-level variable ' +
      'endpoints named in the entry above. The fake is written in the real CE shapes of the project-level ' +
      'variable endpoints plus the group-only `hidden` flag.',
  },
  {
    // Task #901 — variable_delete / group_variable_delete's own fake. Reader: tools/lib/variable-delete.cjs
    // (both tools call it; neither reads anything itself).
    file: 'tests/mcp-gitlab-variable-delete.test.sh',
    endpoints:
      'GET .../variables and GET .../groups/:id/variables (variable-delete.cjs, the selection list and the ' +
      'read-back list), DELETE .../variables/:key and DELETE .../groups/:id/variables/:key with ' +
      'filter[environment_scope] (variable-delete.cjs, a mutation inside this file\'s own "no mutation, ever" ' +
      'boundary). The reads are the same list endpoints the entries above already exclude (a Maintainer+ / ' +
      'group Owner role floor this script\'s own token does not hold, and a variable endpoint is the wrong ' +
      'value to probe for a shape check); variable-delete.cjs reads only `key` and `environment_scope` from ' +
      'each row. The fake is written in the real CE shapes (list array, 404 body for a missing key, 204 on delete).',
  },
  {
    // Task #902 — the shared secret sink's own fake.
    file: 'tests/mcp-gitlab-secret-sink.test.sh',
    endpoints:
      'GET .../projects/:id/variables/:key (the existence probe tools/lib/secret-sink.cjs makes before writing a ' +
      'project-level sink variable), POST .../projects/:id/variables and PUT .../projects/:id/variables/:key (its ' +
      'writes, mutations inside this file\'s own "no mutation, ever" boundary); the group-level sink goes through ' +
      'group-variable-set.cjs, named in the entry above. The reads sit behind the Maintainer role floor, and a ' +
      'variable endpoint is the wrong value to probe for a shape check, as in the entries above. The fake uses the ' +
      'real CE shapes of the project-level variable endpoints, with the `hidden` flag.',
  },
  {
    // Task #906 — the runner tools' own fake.
    file: 'tests/mcp-gitlab-runners.test.sh',
    endpoints:
      'GET .../projects/:id/runners and GET .../groups/:id/runners (runner-list.cjs), GET .../runners/:id (runner-list.cjs ' +
      'for each listed runner, and tools/lib/runner-support.cjs for the scope check runner-update.cjs and runner-delete.cjs ' +
      'make first), GET .../groups/:id (tools/lib/runner-support.cjs, the numeric group id), POST .../user/runners ' +
      '(runner-create.cjs), PUT .../runners/:id (runner-update.cjs), DELETE .../runners/:id (runner-delete.cjs), POST ' +
      '.../projects/:id/runners (runner-enable-for-project.cjs) and DELETE .../projects/:id/runners/:runner_id ' +
      '(runner-disable-for-project.cjs), mutations inside this file\'s own "no mutation, ever" boundary. Runner endpoints ' +
      'sit behind the Maintainer role on a project (Owner on a group) and POST /user/runners issues a runner ' +
      'authentication token, which is the wrong value to probe for a shape check. The fake uses the real CE shapes of ' +
      'the runner endpoints, including the `token` a creation returns once.',
  },
  {
    // Task #905 — the access-token tools' own fake.
    file: 'tests/mcp-gitlab-tokens.test.sh',
    endpoints:
      'GET .../projects/:id/access_tokens and GET .../groups/:id/access_tokens (token-list.cjs), GET ' +
      '.../access_tokens/:token_id (token-revoke.cjs, which reads the token to name it before the delete), POST ' +
      '.../access_tokens (token-create.cjs), POST .../access_tokens/:token_id/rotate (token-rotate.cjs) and DELETE ' +
      '.../access_tokens/:token_id (token-revoke.cjs) — the writes are mutations inside this file\'s own "no ' +
      'mutation, ever" boundary. The reads sit behind the project Maintainer / group Owner role, which this ' +
      'script\'s own token does not hold, and an access-token endpoint is the wrong thing to probe for a shape ' +
      'check (the response that issues a token carries its value). The fake uses the real CE response shapes ' +
      '(id, name, revoked, created_at, scopes, user_id, last_used_at, active, expires_at, access_level, and ' +
      '`token` only on create and rotate). Task #907 adds the deploy-token endpoints: GET .../projects/:id/deploy_tokens ' +
      'and GET .../groups/:id/deploy_tokens (token-list.cjs, and the lookup by id in token-revoke.cjs and the ' +
      'deploy-token rotate in lib/deploy-token.cjs), POST .../deploy_tokens (create, and the new token of a rotate) and ' +
      'DELETE .../deploy_tokens/:token_id (revoke) — mutations, behind the same Maintainer / Owner roles, and the ' +
      'create response carries the value (`token`). The fake uses the real CE shapes (id, name, username, expires_at, ' +
      'revoked, expired, scopes, and `token` only on create).',
  },
  {
    // Task #705 — release_plan's own fake. Reader: tools/lib/release-plan-checks.cjs (the READ half of
    // release_plan; tools/release-plan.cjs itself reads nothing directly).
    file: 'tests/mcp-gitlab-release-plan.test.sh',
    endpoints:
      'GET .../milestones?title= and .../milestones/:id/issues, GET .../repository/branches/:name, ' +
      '.../repository/tags/:name and .../repository/files/:path/raw, GET .../releases/:tag_name, GET ' +
      '.../pipelines?ref=, .../pipelines/:id/jobs, .../merge_requests?source_branch=&state= and ' +
      '.../merge_requests/:iid/pipelines, GET .../ (project settings) — all read-only, every one a shape ' +
      'another reader already pins live (milestone-list/-items, branch-get, release-get, pipeline-list/-jobs, ' +
      'mr-list, project-settings-get); the fake there is written in the real CE shapes from those same ' +
      'fields, but release-plan-checks.cjs reads a different subset (the pipeline `sha`/`ref`/`source`, the ' +
      'merge request `target_branch`/`draft`, the tag `message`, the raw file text) that no live check here ' +
      'compares yet — left PENDING for whoever next runs contract-check.cjs live, not asserted on an ' +
      'unverified reading.',
  },
  {
    // Task #749 — the doc-first merge-gate legs' own fake. Reader: tools/lib/doc-first-gate.cjs.
    file: 'tests/mcp-gitlab-doc-first-gate.test.sh',
    endpoints:
      'GET .../repository/files/:path/raw?ref= (the docs-facts config and the lock, at the MR head and base; a 404 ' +
      'means absent), GET .../merge_requests/:iid/commits (author_email, parent_ids), GET .../repository/commits/:sha/diff, ' +
      'GET .../repository/compare (diffs) and GET .../issues/:iid (labels) — all read-only, each one a shape another ' +
      'reader already pins live (the closing-keyword commits read of mr_merge, branch-compare, work-item-get); doc-first-gate.cjs ' +
      'reads a different subset (the commit `author_email`/`parent_ids`, the per-commit diff paths, the raw file text) that ' +
      'no live check here compares yet — left PENDING for whoever next runs contract-check.cjs live, not asserted on an ' +
      'unverified reading.',
  },
  {
    // Task #852 — handoff_accept's early doc-first check. Reader: tools/lib/handoff-doc-first-warnings.cjs.
    file: 'tests/mcp-gitlab-handoff-accept-doc-first.test.sh',
    endpoints:
      'GET .../merge_requests?state=opened (the `iid` and `source_branch` of each open MR, to find the Task branch\'s MR) and ' +
      'GET .../merge_requests/:iid (diff_refs), plus the doc-first reads doc-first-gate.cjs already makes (files/:path/raw, ' +
      'compare, issues/:iid) and the work-item GraphQL read handoff-accept.cjs already makes — all read-only, each one a shape ' +
      'another reader already pins live (mr-list, mr-get, work-item-get); handoff-doc-first-warnings.cjs reads a different ' +
      'subset (`source_branch` on the list) that no live check here compares yet — left PENDING for whoever next runs ' +
      'contract-check.cjs live, not asserted on an unverified reading.',
  },
  {
    // Task #1014 — the stack/ui stale-debt guard of item_close and the UI-elements write check. Reader: tools/lib/ui-stale-guard.cjs.
    file: 'tests/mcp-gitlab-ui-stale-close.test.sh',
    endpoints:
      'GET .../repository/tree?ref=&path=[&recursive=true] (the entries\' `type`, `path` and `mode` of the whole tree, which holds ' +
      'the entity passports, the directories of the old layout and the component directories), GET .../repository/files/:path/raw?ref= (the layer line, the linkage config, the ' +
      'passports of the base elements and blocks, the pointers they name and the component sources; a 404 means absent) and GET .../issues?state=opened ' +
      '(each open item\'s `iid`, `issue_type` and `description`) — all read-only, each one a shape another reader already ' +
      'pins live (the tree and raw reads of doc-first-gate.cjs, the list of work-item-list); ui-stale-guard.cjs reads a ' +
      'different subset (the tree `mode` of a symlink, the item `issue_type`) that no live check here compares yet — left ' +
      'PENDING for whoever next runs contract-check.cjs live, not asserted on an unverified reading.',
  },
  {
    // Task #1265 — the baseline look-accepted merge-gate leg and its recording tool. Readers: tools/lib/look-accepted.cjs, tools/mr-look-accept.cjs.
    file: 'tests/mcp-gitlab-look-accepted.test.sh',
    endpoints:
      'GET .../merge_requests/:iid (state, sha, target_branch), GET .../merge_requests/:iid/notes (each note\'s `body`, `system` and ' +
      '`author.username`), GET .../merge_requests/:iid/commits (`id`, `parent_ids`), GET .../repository/commits/:sha/diff (`old_path`, ' +
      '`new_path`), GET .../repository/compare (`commits`) and GET .../repository/files/:path/raw?ref= (the layer line; a 404 means ' +
      'absent), plus the note POST of mr_look_accept — each read a shape another reader already pins live (the commits and ' +
      'compare reads of mr_merge, the per-commit diff and raw reads of doc-first-gate.cjs, the notes list of comments-list); ' +
      'look-accepted.cjs reads a different subset (the MR note `author.username` and `system`) that no live check here compares ' +
      'yet — left PENDING for whoever next runs contract-check.cjs live, not asserted on an unverified reading.',
  },
];

// Two of the fifteen tests/mcp-gitlab-*.test.sh files hold no GitLab-shaped
// fake at all — verified by grep for `createServer(` returning zero hits in
// each — so they have nothing for this script to compare against a live
// response: permissions/policy are pure local-logic table-driven oracles
// (role->tool matrix, policy.cjs). Listed here, separately from NOT_COVERED
// above, so a reader of this script's output sees why these two of the
// fifteen are silent rather than wondering whether they were simply
// forgotten — the exact ambiguity Task #289's own scope-discipline text
// warns against.
//
// TASK #338 — `tests/mcp-gitlab-server.test.sh` used to be listed HERE too
// ("stdio JSON-RPC skeleton ... no HTTP fake, no network, no token"), true
// when #289 wrote it but stale from the moment #335 landed: that Task gave
// this file its own loopback GitLab-shaped fixture (`GET /api/v4/user` and
// `GET .../discussions/:id`, both real HTTP) to prove `mr_thread_resolve`'s
// own-thread-authorship narrowing end to end, and nobody re-checked this
// array's own claim against the file it described (`grep -c "createServer("
// tests/mcp-gitlab-server.test.sh` now returns 1, not 0). Moved OUT of this
// array — it does carry a real fake now — and its two endpoints are instead
// accounted for structurally: `rest-whoami`'s own standsFor (the new
// CONTRACT_POINTS entry below) and the `server.cjs` mention added to
// rest-mr-discussions's own JSDoc.
const NO_GITLAB_FAKE_TO_COMPARE = [
  { file: 'tests/mcp-gitlab-permissions.test.sh', reason: 'role/tool permission matrix — no HTTP fake, no network, no token' },
  { file: 'tests/mcp-gitlab-policy.test.sh', reason: 'tooling/mcp-gitlab/policy.cjs table-driven oracle — no HTTP fake, no network, no token' },
];

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { host: 'http://localhost:8929', project: 'kekrop-lab/agent-core/instructions', selfTestOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--host') { opts.host = argv[i + 1]; i += 1; }
    else if (a === '--project') { opts.project = argv[i + 1]; i += 1; }
    else if (a === '--self-test-only') { opts.selfTestOnly = true; }
    else if (a === '-h' || a === '--help') { opts.help = true; }
    else { throw new Error(`unrecognized argument: ${a}`); }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(fs.readFileSync(__filename, 'utf8').split('\n').filter((l) => l.startsWith(' *') || l === '/*').join('\n') + '\n');
    return;
  }

  process.stdout.write('=== contract-check: self-test (offline, no network) ===\n');
  const { failures, catches286 } = runSelfTest();
  if (failures.length > 0) {
    process.stderr.write('ERROR: contract-check\'s own self-test failed — its predicate cannot be trusted, so no live call was made:\n');
    failures.forEach((f) => process.stderr.write(`  FAIL: ${f}\n`));
    process.exitCode = 1;
    return;
  }
  if (!catches286) {
    process.stderr.write('ERROR: contract-check\'s own self-test never actually exercised the #286 regression case — the required proof did not run.\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`OK: self-test passed (${SELF_TEST_CASES.length} cases) — PROVED-CATCHES-#286: the reverted GraphQL/REST state-vocabulary fixture is flagged, the fixed one is not; PROVED-CATCHES-#403: the same holds for Project.issues' own lowercase IssueState vocabulary.\n`);

  process.stdout.write('\n=== contract-check: named, not covered by this Task\'s scope ===\n');
  for (const n of NOT_COVERED) {
    process.stdout.write(`  NOT COVERED: ${n.file} — ${n.endpoints}\n`);
  }
  for (const n of NO_GITLAB_FAKE_TO_COMPARE) {
    process.stdout.write(`  NO GITLAB FAKE: ${n.file} — ${n.reason}\n`);
  }

  process.stdout.write(
    '\n=== contract-check: local sub-agent transcript shape (Task #539 — the SubagentStop journal ' +
      'hook\'s own harness assumption; no live GitLab call, best-effort against THIS MACHINE\'S local data) ===\n',
  );
  const localResult = checkLocalSubagentTranscriptShape();

  if (opts.selfTestOnly) {
    if (localResult.anyFail) {
      process.stderr.write('\nERROR: the local sub-agent transcript shape check failed — see FAIL lines above.\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('\n--self-test-only given: no live GitLab call made.\n');
    return;
  }

  const token = process.env.GITLAB_TOKEN;
  if (!token || token.trim() === '') {
    process.stderr.write('ERROR: GITLAB_TOKEN is not set (required for a live run; pass --self-test-only to skip live checks).\n');
    process.exitCode = 1;
    return;
  }

  const workItemsSourcePath = path.join(__dirname, '..', 'tooling', 'mcp-gitlab', 'work-items.cjs');
  const workItemsSource = fs.readFileSync(workItemsSourcePath, 'utf8');
  const mergeabilityChecksSourcePath = path.join(__dirname, '..', 'tooling', 'mcp-gitlab', 'tools', 'lib', 'mergeability-checks.cjs');
  const mergeabilityChecksSource = fs.readFileSync(mergeabilityChecksSourcePath, 'utf8');
  const timeTrackingSourcePath = path.join(__dirname, '..', 'tooling', 'mcp-gitlab', 'tools', 'lib', 'time-tracking.cjs');
  const timeTrackingSource = fs.readFileSync(timeTrackingSourcePath, 'utf8');
  const contractPoints = buildContractPoints(workItemsSource, mergeabilityChecksSource, timeTrackingSource);

  process.stdout.write(`\n=== contract-check: live, against ${opts.host} (project ${opts.project}) ===\n`);
  let anyFail = false;
  for (const point of contractPoints) {
    let result;
    try {
      result = await point.run(opts.host, token, opts.project);
    } catch (e) {
      anyFail = true;
      process.stdout.write(`  FAIL [${point.name}]: transport/API error: ${e.message}\n`);
      continue;
    }
    const skipped = result.violations.length === 1 && result.violations[0].includes('SKIPPED');
    if (skipped) {
      process.stdout.write(`  SKIP [${point.name}]: ${result.violations[0]}\n`);
      continue;
    }
    if (result.violations.length === 0) {
      process.stdout.write(`  PASS [${point.name}] — stands for: ${point.standsFor}\n`);
    } else {
      anyFail = true;
      process.stdout.write(`  FAIL [${point.name}] — stands for: ${point.standsFor}\n`);
      result.violations.forEach((v) => process.stdout.write(`    - ${v}\n`));
    }
  }

  if (anyFail || localResult.anyFail) {
    process.stderr.write(
      '\nERROR: one or more live contract points disagree with the fakes they stand for, a live call failed, ' +
        'or the local sub-agent transcript shape check failed.\n',
    );
    process.exitCode = 1;
    return;
  }
  const notCoveredTotal = NOT_COVERED.length + (localResult.notCovered ? 1 : 0);
  process.stdout.write(
    `\nOK: contract-check passed (self-test + ${contractPoints.length} live contract points against ${opts.host}, ` +
      `${notCoveredTotal} not-covered group(s) named (${NOT_COVERED.length} fake-file group(s)` +
      `${localResult.notCovered ? ' + local-subagent-transcript-usage-shape (no local transcript history in this environment)' : ''}), ` +
      `${NO_GITLAB_FAKE_TO_COMPARE.length} named as carrying no GitLab fake to compare` +
      `${localResult.notCovered ? '' : ', local sub-agent transcript shape checked live'})\n`,
  );
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write('ERROR: uncaught exception in contract-check.cjs: ' + ((e && e.stack) || e) + '\n');
    process.exitCode = 1;
  });
}

module.exports = {
  violationsForWorkItemTypesResponse,
  violationsForWorkItemsResponse,
  violationsForMergeabilityChecks,
  violationsForGraphqlTimeTracking,
  violationsForRestProject,
  violationsForRestProjectSettings,
  violationsForRestProjectRegistry,
  violationsForRestIssue,
  violationsForRestMergeRequest,
  violationsForRestMergeRequestListEntry,
  violationsForRestPipeline,
  violationsForRestPipelineListEntry,
  violationsForRestPipelineFilteredList,
  violationsForRestPipelineJob,
  violationsForRestTestReportSummary,
  violationsForRestMilestone,
  violationsForRestBranch,
  violationsForRestRelease,
  violationsForRestMrDiscussions,
  violationsForRestWhoami,
  violationsForRestNote,
  violationsForRestPaginationPage,
  violationsForRestRepositoryTree,
  violationsForRestRepositoryTreeDirectory,
  collectTreeDirectoryEvidence,
  violationsForSubagentUsage,
  findLocalSubagentUsageSample,
  extractBacktickConst,
  discoverMergedMergeRequests,
  buildContractPoints,
};
