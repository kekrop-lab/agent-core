#!/usr/bin/env node
// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
// remine-report-fields.cjs — re-mines route/timing/pipelines/code back into
// an ALREADY-FINALIZED kekrop-task-report/1 report, for an explicitly named
// list of Task iids, when GitLab itself still carries what report_finalize
// would have mined at close time (agent-core Task #493, Issue #480, gap
// classes 5/24/25/26 of Task #481's own class table; the `code` path added
// by Task #525, gap class named by Task #524).
//
// PROBLEM. Task #481's inventory found 26 finalized reports on this project
// carrying a silent `null` for route (16), timing (8) or pipelines (2) —
// each one a "finalized-field-missing" close-gate refusal
// (tools/lib/report-schema.cjs's validateFinalizedCompleteness) — plus 2
// more whose `pipelines[].seconds` is an explicit `null` (a base-schema
// violation: `seconds` must be an integer when present, never null). All
// four gap classes share ONE source: GitLab's own resource_label_events and
// pipelines API, which report_finalize already mines unconditionally
// (agent-core Task #477/#478) — this script exists because
// report_correct_mined_fields (the ONLY tool that can correct a mined field
// on an already-finalized report) is a PER-REPORT call, and 28 of them by
// hand is exactly the "no batch tool exists yet" repair cost Task #481's
// own inventory recorded for these classes. Three other GitLab-lab projects
// (kekrop-framework, dashboard, dnd-helper) carry the identical gap shape
// and were told to re-mine from GitLab the same way — this script is meant
// to be run against any of them via --host/--project, never hardcoded to
// this one.
//
// Task #524 fixed a SEPARATE, later-discovered defect: `mineCode` used to
// silently under-count `loc_added`/`loc_removed` whenever GitLab's own
// `GET /repository/compare` marked a `diffs[]` entry `collapsed`/
// `too_large` (its body omitted server-side, but the entry itself real) —
// the omitted lines simply never got counted, indistinguishable from a
// genuinely small change. #524 fixed the mining path forward (still via
// `/repository/compare`, still capable of collapsing) and named
// `loc_unmeasured_reason` for the residual case, but left every report
// already finalized before the fix untouched (explicitly out of #524's own
// scope). Task #525 is the decision to repair those too (REPAIR, not "leave
// it and rely on the new field going forward" — a stored silent under-count
// is indistinguishable from a true small number, and the dashboard/every
// effort measurement reads these fields), and this script's own `code` path
// (behind `--remine-code`, see below) is how it runs.
//
// #525's own rework round (measured, not assumed) found that #524's own
// sizing figure (63 of 407 finalized reports on this project) was ITSELF an
// under-count of the true incidence — a fresh, exhaustive live re-scan of
// every finalized report with a real diff found 359 of 405 (~89%) carrying
// at least one collapsed/too_large `/repository/compare` entry, confirmed
// against real `git diff --numstat` ground truth on several samples (e.g.
// Task #506: stored `loc_added: 118`, true total `583` — a 465-line new file
// entirely missing, not a rounding difference). The SAME rework round also
// found `/repository/compare` was never the only way to reach a merged MR's
// diff: `GET /merge_requests/:iid/diffs` (paginated) returns the SAME
// content WITHOUT collapsing it, verified live against a report
// `/repository/compare` marks collapsed. So `--remine-code`'s own `code`
// path below does NOT annotate an unrecoverable partial count — it recovers
// the REAL, complete one, via the MR's own diffs/commits endpoints instead
// of `/repository/compare` (see `mineCodeFor`'s own comment for the full
// decision record and the one path — no `mr` at all — that still has no
// better source than `/repository/compare` and so still needs the honest
// `loc_unmeasured_reason` annotation on the rare occasion it collapses
// there).
//
// REUSE, NEVER A SECOND IMPLEMENTATION. Every function this script calls to
// mine a value or to persist a correction is the SAME code
// report_finalize/report_correct_mined_fields already run in-process inside
// the MCP server — never a re-derivation of either:
//   - mining: tools/lib/report-mining.cjs's mineRoute/mineTiming/
//     minePipelines/mineCode, unchanged, fed with data read through the SAME
//     gitlab.cjs client/restPaginated helper the server itself uses. The
//     `code` path feeds `mineCode` a `{commits, diffs}` shape assembled from
//     `GET /merge_requests/:iid/diffs`+`/commits` (an mr-backed report) or
//     `GET /repository/compare` (the no-mr fallback, Task #487's own
//     branch-vs-default-branch decision, unchanged) — `mineCode` itself is
//     never touched or re-derived either way; see `mineCodeFor`'s own
//     comment for why the MR path no longer reaches for `/repository/compare`
//     at all. Refuses (never silently zeroing) when the diff genuinely
//     cannot be read (a 404) — the identical `code-diff-unreadable` refusal
//     `mineReportFields` itself raises for its own, still-`/repository/compare`-based
//     path (a DELIBERATELY UNCHANGED, separate defect — see the PROBLEM
//     section above and this file's own `CODE_CORRECTION_REASON`).
//   - persisting: tools/lib/report-schema.cjs's applyMinedFieldsCorrection
//     (the exact function report_correct_mined_fields.cjs's own handler
//     calls) builds the corrected report + its `corrections[]` entry, and
//     tools/lib/report-persist.cjs's persistReport (the ONE chokepoint
//     every report write goes through, agent-core Task #486) validates,
//     renders and writes it — the identical shape/byte-safety guarantees a
//     live report_correct_mined_fields call gets, because it IS that call,
//     driven from a standalone script instead of an MCP session.
//   - proving: tools/lib/report-schema-store.cjs's validateFinalizedReport
//     (the same shipped-schema authority persistReport itself consults) is
//     run in DRY-RUN mode too, before any write is even attempted, so a
//     wrong mined value is caught here rather than at write time.
//
// WHICH FIELD GETS RE-MINED, PER TASK — auto-detected from the report's own
// CURRENT state, never asked for on the command line (a caller only names
// WHICH tasks, never which field each one needs):
//   - route:     current value is null              -> mine (class 24)
//   - timing:    current value is null              -> mine (class 25), OR
//                current value is a non-null object missing at least one of
//                its own mined sub-keys ("created"/"closed"/"stage_seconds"/
//                "awaiting_answer" — mineTiming's own key set) -> mine
//                (Task #538: widened from the original null-only check.
//                Every report this widening was written for was finalized
//                BEFORE Task #478 ever taught report_finalize to mine
//                "timing.closed" at all, so its stored `timing` carries no
//                `closed` key whatsoever rather than an explicit null — the
//                identical "the key was never populated in the first
//                place" shape `code`/`loc_unmeasured_reason` already has
//                above, just on a different field. This is not a new
//                mining path: `mineTimingFor` below is called exactly the
//                same way for either trigger, and always re-mines the
//                WHOLE `timing` object fresh from GitLab, never a
//                key-by-key patch.)
//   - pipelines: current value is null               -> mine (class 26), OR
//                current value is an array carrying at least one entry
//                whose own "seconds" key is explicitly null              (class 5)
//   - code:      ONLY when --remine-code is given (see FLAGS below — an
//                ordinary run never inspects or touches `code` at all, so a
//                caller re-mining route/timing/pipelines cannot accidentally
//                rewrite a field it never asked to touch). UNLIKE
//                route/timing/pipelines, this one is deliberately NOT a
//                stored-value pre-check: every report Task #525 repairs was
//                finalized BEFORE #524 ever introduced `loc_unmeasured_reason`,
//                so the stored `code` carries no trace of the under-count at
//                all — the key is simply absent, indistinguishable by itself
//                from a report that was always correct. With --remine-code
//                given, `code` is ALWAYS re-mined fresh from GitLab (the
//                MR's own `/diffs`+`/commits` when the report carries an
//                `mr` — this is the REAL, non-collapsing count, see
//                `mineCodeFor`'s own comment — else branch-vs-default-branch
//                via `/repository/compare`) and compared field-by-field
//                against what is stored (`codeUnchanged`); it becomes a
//                correction only when the two genuinely differ. An mr-backed
//                report recovers a REAL, complete count (never a partial
//                annotation); the rare no-mr report still replaces a SILENT
//                under-count with an HONEST one that may carry its own
//                non-null `loc_unmeasured_reason` when `/repository/compare`
//                itself still collapses something (see the PROBLEM section
//                above).
// A field NOT matching one of the conditions above is left untouched and
// not reported as a gap — this script only ever touches what it can name a
// reason to touch.
//
// NO AVERAGES, NO PLAUSIBLE FILLS (Task #481's own rule for this class,
// repeated in Task #493's own dispatch). Two honest-limit cases, MEASURED
// on this project's own live data while building this script, are never
// silently smoothed over — regression-covered by this script's own test,
// tests/mcp-gitlab-remine-report-fields.test.sh:
//   - a pipeline whose own `duration` is not a number (GitLab genuinely
//     never measured it — e.g. failed before any job ran) stays WITHOUT a
//     "seconds" key on that one pipeline entry, never a fabricated 0 or an
//     averaged figure (minePipelines's own per-entry omission rule) — the
//     REPORT as a whole can still be schema-valid even though one entry
//     stays incomplete, and this script says so per-entry rather than
//     treating the whole task as unminable;
//   - a report whose "branch" is not a real git ref (a pre-Task-#490
//     placeholder string on a data-repair Task that shipped no branch at
//     all) mines an honest EMPTY pipelines list — GitLab's own /pipelines
//     endpoint genuinely returns nothing for a ref that does not exist,
//     which is a real, accurate answer, never a guess dressed up as one.
//   - route/timing genuinely unminable (resource_label_events carries no
//     status:: event at all) is refused by name, per task, and that task is
//     left completely untouched — never a fabricated array/object.
//
// CREDENTIALS — architect.pat, falling back to agent.pat, NO WIDER. Same
// resolution as every other Architect-only maintenance script in this
// family (report-schema-normalize.cjs, milestone-reconcile.sh) — built
// directly on gitlab.cjs's own createClient(), never a hand-rolled HTTP
// client. Deliberately does NOT try this role's own coder.pat first: Task
// #491 tried exactly that widening (coder.pat ahead of architect.pat/
// agent.pat in the search order) and it was reverted as a defect — a Coder
// identity does not hold edit rights on a report note authored under the
// Architect identity, so trying its PAT first only wastes a round before
// falling through anyway, and normalizes "try every role's credential" as
// an acceptable shape this family deliberately refuses (field-notes.md
// §6, "a permission floor is an escalation, not grounds to borrow a
// stronger identity"). The token is never accepted as a CLI argument, never
// printed, never written to --log/--out — gitlab.cjs's own client sends it
// ONLY as a "PRIVATE-TOKEN" request header, built inside that module, never
// assembled a second time by this file (script-api-facts, "credential":
// declared in .claude/project_params.md §4 — this script reaches the real
// GitLab API on its own, through gitlab.cjs rather than the MCP server, so
// it is declared there like every sibling maintenance script rather than
// left an invisible bypass of the MCP channel every role is otherwise
// fenced into).
//
// DRY-RUN IS THE DEFAULT — the identical discipline report-schema-
// normalize.cjs already uses. Neither mode ever writes anything to GitLab
// unless --write is given explicitly; a dry run still performs every GET
// (mining needs live data to prove a value, not merely to plan one) but
// makes no PUT. --write persists ONE task at a time and HARD-STOPS on the
// first write-verify failure — see persistReport/updateNote's own
// byte-safe verify (gitlab.cjs's client.rest "verify" block) — never
// silently continuing past a mismatch.
//
// Node built-ins plus this repository's own tooling/mcp-gitlab/ library
// modules only — no npm dependency, no package.json change, no shell-out,
// no second GitLab client.
//
// Exit codes: 0 clean (dry run or --write, including a run that finds
// nothing to repair on every named task); 1 a per-task error occurred
// (report not found, report still a draft, a field genuinely unminable, a
// write-verify failure — the last one is also a HARD STOP, no further task
// is attempted); 2 usage error (bad/missing flags, no --task given,
// --help).
//
// Usage:
//   node tooling/remine-report-fields.cjs --host <base-url> --project <path-or-id> \
//     --task <iid> [--task <iid> ...] [--remine-code] [--write] [--out <path>] [--log <path>]
//
// Flags:
//   --host <base-url>     REQUIRED. GitLab base URL, e.g. http://localhost:8929.
//   --project <path-or-id> REQUIRED. The project to read/write reports on.
//   --task <iid>          REQUIRED, repeatable. One Task iid to inspect. This
//                          script never sweeps a whole project — every iid it
//                          touches is named explicitly by the caller, e.g.
//                          from a fresh tooling/inventory-report-gaps.cjs run.
//   --remine-code          Explicit opt-in for the `code` path (Task #525).
//                          Absent: `code` is never inspected or touched at
//                          all, whatever route/timing/pipelines need. Given:
//                          `code` is ALWAYS re-mined fresh from GitLab — the
//                          MR's own non-collapsing /diffs+/commits when an
//                          mr is recorded (a REAL, complete count, NOT what
//                          report_finalize itself would do — see
//                          mineCodeFor's own header), else
//                          branch-vs-default-branch via /repository/compare
//                          — and compared field-by-field against what is
//                          stored — it becomes a correction only when the
//                          two actually differ (never a stored-field
//                          pre-check — see
//                          this file's own header, "WHICH FIELD GETS
//                          RE-MINED").
//   --write                Explicit write-pass flag. Absent: dry-run — every
//                          value is mined and validated, nothing is written.
//   --out <path>           Where the machine-readable per-task plan/result is
//                          written (JSON). Default (Task #532): a FRESH
//                          directory OUTSIDE the repository working tree
//                          (`fs.mkdtempSync(path.join(os.tmpdir(),
//                          'remine-report-fields-'))`, the same idiom
//                          tooling/backfill-dispatch-tokens.cjs and
//                          tooling/detect-timing-closed-drop.cjs already
//                          use), holding a file named
//                          remine-report-fields.out.json — never a plain
//                          repo-root-relative filename any more, per
//                          core/field-notes.md §13 (Task #529). Pass --out
//                          explicitly to write anywhere else, repo tree
//                          included, if that is genuinely wanted.
//   --log <path>           Durable per-write record (task/noteId/field/from/to),
//                          flushed BEFORE each live write is even attempted —
//                          same discipline as report-schema-normalize.cjs's
//                          own --log. Default (Task #532): the SAME fresh
//                          scratch directory --out defaults into (see just
//                          above), holding remine-report-fields.log.json —
//                          never a plain repo-root-relative filename any
//                          more. Only ever written during a --write run;
//                          untouched on a dry run.
//   --secrets-dir <path>   TEST-ONLY escape hatch, passed straight through to
//                          gitlab.cjs's own createClient() (stays
//                          fallback-free once given). Omitted in ordinary
//                          use — see this file's own header, "CREDENTIALS".
//
// Classified architect-only, Task #547 -- narrowed from agent-facing (Task
// #493): this is a WRITE-capable report-repair tool for the mined-field gap
// classes GitLab itself can still answer (core/task-close.md), and must run
// only from the Architect's own interactive, main-checkout session, never
// from a dispatched Coder/Reviewer/etc. sub-session's isolated worktree;
// carries the same architect.pat/agent.pat resolution as
// report-schema-normalize.cjs/the release-checklist scripts; not wired into
// any CI job. See docs/decisions/tooling-execution-contexts.md.
//
// CROSS-PROJECT SAFETY -- RECORDED SAFE (agent-core Task #601, Issue #595,
// auditing the SAME bare-Task-iid cross-project join agent-core Task #600
// fixed in tools/lib/token-split-resolve.cjs: a Task iid is unique only
// WITHIN one GitLab project, and this machine's local ~/.claude/projects
// routinely holds transcripts for several projects whose numbering
// overlaps). This script never reads a local Claude Code transcript,
// journal, or ~/.claude/projects at all -- every field it re-mines (route/
// timing/pipelines/code) comes straight from GitLab's own
// resource_label_events/pipelines/repository-compare/merge-request APIs,
// against the ONE --host/--project the operator names for the whole run.
// There is no local join on a bare Task iid anywhere in this file for a
// second project's own numbering to collide with.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const { createClient, restPaginated, GitlabTokenError, GitlabRequestError } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'gitlab.cjs',
));
const { listNotes } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'notes.cjs'));
const {
  findReportNote,
  applyMinedFieldsCorrection,
  mergePreservingOmittedKeys,
} = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));
const { mineRoute, mineTiming, minePipelines, mineCode } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'report-mining.cjs',
));
const { validateFinalizedReport } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'report-schema-store.cjs',
));
const { persistReport } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-persist.cjs'));

const DEFAULT_OUT_FILE = 'remine-report-fields.out.json';
const DEFAULT_LOG_FILE = 'remine-report-fields.log.json';

// The default --out/--log location — a FRESH directory OUTSIDE the
// repository working tree, never a plain repo-root-relative filename (Task
// #532, core/field-notes.md §13, Task #529). Same os.tmpdir()+
// fs.mkdtempSync idiom tooling/backfill-dispatch-tokens.cjs and
// tooling/detect-timing-closed-drop.cjs already use. --out and --log share
// ONE scratch directory when both are left to default, so the two files
// this run's own scratch output produces still sit next to each other, the
// way they did at the repo root under the old default. Lazily created —
// only when the caller actually left at least one of the two flags unset —
// and memoized so a run needing both defaults gets the SAME directory for
// both, never two different ones from two separate mkdtempSync calls.
let scratchDirCache = null;
function scratchDir() {
  if (!scratchDirCache) {
    scratchDirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'remine-report-fields-'));
  }
  return scratchDirCache;
}
const CORRECTION_REASON =
  "Re-mined from GitLab (report_finalize's own mining path — resource_label_events / the pipelines " +
  'API) via tooling/remine-report-fields.cjs, repairing a mined field this report was finalized with stale, ' +
  'unmeasured, or otherwise unrepaired.';
const CODE_CORRECTION_REASON =
  'Re-mined `code` from GitLab via tooling/remine-report-fields.cjs --remine-code, repairing a ' +
  '`loc_added`/`loc_removed` under-count for a diffs[] entry GitLab itself marked collapsed/too_large — ' +
  "an mr-backed report is re-mined against the MR's own /diffs+/commits (a REAL, non-collapsing count, NOT " +
  'the /repository/compare path report_finalize itself still uses), recovering the true number rather than ' +
  'merely annotating the old one; the rare no-mr report still falls back to /repository/compare and may carry ' +
  'its own loc_unmeasured_reason when that endpoint still collapses something.';

// Markers below are deliberately NOT plain string literals matching this
// file's own header verbatim — usage() searches its OWN source text, so a
// marker written the same way the header spells it would find this
// function's own code first (a real defect measured while building this
// script: this file has no "/* */" block, only "//" line comments, and the
// two markers below happened to collide with usage()'s own source until
// this comment explains why they are built from concatenated fragments
// instead of one literal that would match itself).
const USAGE_START_MARKER = '// ' + 'Usage:';
const USAGE_END_MARKER = 'Classified ' + 'architect-only';

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(USAGE_START_MARKER);
  const end = src.indexOf(USAGE_END_MARKER);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^\/\/ ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

// ---------------------------------------------------------------------
// Credentials — architect.pat, falling back to agent.pat, NO WIDER. See
// this file's own header, "CREDENTIALS", for why coder.pat is deliberately
// never tried here.
// ---------------------------------------------------------------------

function resolveClient(host, secretsDir) {
  for (const role of ['architect', 'agent']) {
    try {
      return createClient({ host, role, secretsDir });
    } catch (e) {
      if (!(e instanceof GitlabTokenError)) throw e;
    }
  }
  throw new Error(
    'no GitLab PAT file found for role "architect" or "agent" — this script deliberately never falls back to ' +
      'coder.pat or any other role (a wider fallback was tried on this project and reverted as a defect)',
  );
}

// ---------------------------------------------------------------------
// Per-field detection — see this file's own header, "WHICH FIELD GETS
// RE-MINED, PER TASK".
// ---------------------------------------------------------------------

function pipelinesNeedsRemining(pipelines) {
  if (pipelines === null || pipelines === undefined) return true;
  if (!Array.isArray(pipelines)) return false; // already schema-invalid in a way this script does not touch
  return pipelines.some((p) => p && Object.prototype.hasOwnProperty.call(p, 'seconds') && p.seconds === null);
}

// The full set of keys `mineTiming` (report-mining.cjs) itself ever
// produces on a non-null result — "created" always, "stage_seconds" always
// (even as an empty object), "awaiting_answer" always, "closed" only when a
// closedAt was actually available at mining time. Kept local to this
// script rather than imported from mineTiming's own module: mineTiming is a
// pure function with no reason to export its own output-key list, and this
// script's caller already has the freshly-mined VALUE to compare against,
// never a need to import the shape a second way.
const TIMING_KEYS = ['created', 'closed', 'stage_seconds', 'awaiting_answer'];

// Task #538: widened from the original "timing === null" check alone. A
// report finalized before Task #478 taught report_finalize to mine
// "timing.closed" at all carries a `timing` object with every OTHER key
// present and complete but no "closed" key whatsoever — non-null, so the
// original check never reached it (Task #536 repaired one such report,
// #462, by hand; this project's six remaining ones, #312/#322/#323/#325/
// #329/#330, are the same shape, found by #536's own closing sweep and
// named in Task #538). This function is the general form of that same
// question: "does this report's own `timing` still need a re-mine", never
// hardcoded to "closed" alone — a future gap in any of mineTiming's own
// other keys is caught by the identical rule, not a fifth special case.
function timingNeedsRemining(timing) {
  if (timing === null || timing === undefined) return true;
  if (typeof timing !== 'object' || Array.isArray(timing)) return false; // already schema-invalid in a way this script does not touch
  return TIMING_KEYS.some((k) => !Object.prototype.hasOwnProperty.call(timing, k));
}

// `code` is deliberately NEVER pre-fetch-detected the way route/timing/
// pipelines are above (a stored `null`, or a stored array carrying a known-
// bad shape) — it CANNOT be: every report this Task #525 repair targets was
// finalized BEFORE #524 ever introduced `loc_unmeasured_reason` at all, so
// its stored `code` carries no trace of the under-count whatsoever — the
// key is simply absent, indistinguishable by itself from a report that was
// always correct. The only way to know whether a report is actually
// affected is to re-mine `code` from GitLab today and see whether the
// result DIFFERS from what is stored (`codeUnchanged` below) — never a
// stored-field pre-check, and never gated on `--remine-code` deciding NOT
// to fetch (unlike route/timing/pipelines, which skip the fetch entirely
// when the stored value already looks complete). `--remine-code` therefore
// gates whether `code` is fetched/compared AT ALL (an ordinary run never
// touches it), never which reports within that fetch are "candidates" —
// every report in the caller's own explicit --task list is fetched and
// compared once the flag is given.
//
// Comparison is field-by-field, never a raw JSON.stringify equality check:
// a pre-#524 stored `code` carries no `loc_unmeasured_reason` key at all
// (undefined), which must read as identical to a freshly-mined `null` —
// GitLab returning a full, uncollapsed diff today, the "the under-count
// silently disappeared because the file shrank below GitLab's own size
// trigger" case, still real and still worth an honest report. `modules` is
// compared as its own (already-sorted, by `mineCode`) array; every other
// key by plain equality.
function codeUnchanged(oldCode, newCode) {
  if (!oldCode || !newCode) return false;
  // `tests_added` is included here for the SAME reason every other scalar
  // key is — Task #525 rework round 2 (reviewer-found Blocker): `mineCode`
  // never produces it (see `mergePreservingOmittedKeys`'s own header in
  // tools/lib/report-schema.cjs, this call site's own `code` merge just
  // below), so without this key in the comparison a `tests_added`-only mismatch
  // (the caller genuinely failed to preserve it) would silently read as
  // "unchanged" and never surface at all. The `hasOwnProperty` normalization
  // already used for every other key here handles it identically: absent on
  // both sides reads as equal, a real value on one side and absent on the
  // other does not.
  const scalarKeys = ['commits', 'files_changed', 'loc_added', 'loc_removed', 'loc_unmeasured_reason', 'tests_added'];
  for (const key of scalarKeys) {
    const a = Object.prototype.hasOwnProperty.call(oldCode, key) ? oldCode[key] : null;
    const b = Object.prototype.hasOwnProperty.call(newCode, key) ? newCode[key] : null;
    if (a !== b) return false;
  }
  const oldModules = Array.isArray(oldCode.modules) ? oldCode.modules : [];
  const newModules = Array.isArray(newCode.modules) ? newCode.modules : [];
  return JSON.stringify(oldModules) === JSON.stringify(newModules);
}

// `mineCode` (tools/lib/report-mining.cjs) never produces `tests_added` —
// that module's own header states why: no portable definition of "test
// method" exists for this project's own mixed shell/CommonJS test files, so
// inventing a heuristic would be exactly the guessed fact AGENTS.md Part 1
// §3 forbids. When a project records the field at all, it is a
// DELIBERATELY AUTHORED fact (`core/task-close.md`'s own escape hatch),
// never a mined one.
//
// #528: this script used to carry a LOCAL copy of the fix
// (`preserveTestsAdded`, hardcoded to one key name) purely so THIS caller's
// own freshly-mined `code` object did not silently drop a stored
// `tests_added` before ever reaching `applyMinedFieldsCorrection` ->
// `appendCorrectionEntry` (tools/lib/report-schema.cjs). That local copy is
// gone now — `appendCorrectionEntry` itself carries `code`'s omitted keys
// forward (`mergePreservingOmittedKeys`, generalized to any key, not just
// `tests_added`), for EVERY caller, not only this script's. This call site
// keeps calling the SAME shared function directly (imported above, never
// re-implemented) purely so this script's own DRY-RUN preview
// (`--out`, no `--write`) shows the value that will actually be persisted —
// `processTask` below only reaches `applyMinedFieldsCorrection` at all on a
// `--write` run, so without this call a dry-run preview would show
// `tests_added` missing even though the eventual write would not drop it.

// ---------------------------------------------------------------------
// Mining — reads live GitLab data, then hands it straight to
// report-mining.cjs's own pure functions. Never a second implementation.
// ---------------------------------------------------------------------

async function mineRouteFor(client, projectId, iid) {
  const events = await restPaginated(client, `/projects/${projectId}/issues/${iid}/resource_label_events`);
  return mineRoute(events);
}

async function mineTimingFor(client, projectId, iid) {
  const events = await restPaginated(client, `/projects/${projectId}/issues/${iid}/resource_label_events`);
  const issueRes = await client.rest({ method: 'GET', path: `/projects/${projectId}/issues/${iid}` });
  const issue = (issueRes && issueRes.json) || {};
  const closedAt =
    issue.state === 'closed' && typeof issue.closed_at === 'string' && issue.closed_at !== ''
      ? issue.closed_at
      : new Date().toISOString();
  return mineTiming(events, closedAt);
}

async function minePipelinesFor(client, projectId, branch) {
  if (typeof branch !== 'string' || branch === '') {
    return { pipelines: null, reason: 'report carries no branch to filter GET /pipelines by' };
  }
  const listEntries = await restPaginated(client, `/projects/${projectId}/pipelines`, { ref: branch });
  const detailById = new Map();
  for (const p of listEntries) {
    const res = await client.rest({ method: 'GET', path: `/projects/${projectId}/pipelines/${p.id}` });
    detailById.set(p.id, res.json || {});
  }
  return { pipelines: minePipelines(listEntries, detailById), reason: null };
}

// `code` — DELIBERATELY DOES NOT mirror mineReportFields/`/repository/compare`
// (Task #487's decision) for the MR path any more. Measured directly against
// this project's own live data while answering the Architect's Task #525
// rework question: `/repository/compare` collapses/too-large's a real
// fraction of this project's own diffs (dense long-line prose files hit its
// per-file size trigger routinely), but GitLab's own MR-scoped endpoints,
// `GET /merge_requests/:iid/diffs` (paginated) and
// `GET /merge_requests/:iid/commits` (paginated, for the commit count
// `/repository/compare`'s own top-level `commits[]` would otherwise supply),
// return the SAME diff content WITHOUT collapsing it — verified live, not
// assumed: `/repository/compare` on agent-core Task #4's own MR !9 marked
// `bootstrap.sh` collapsed (empty body), while `/merge_requests/9/diffs`
// returned its full ~23KB body, `collapsed: false`. So the MR path below
// mines a REAL, complete count, never an honest-but-partial one — the
// resulting `{commits, diffs}` shape is fed to the SAME, unchanged `mineCode`
// pure function either way (never a second implementation), which will
// simply never see a collapsed entry from this source and so never sets
// `loc_unmeasured_reason` for an MR-backed report. A report with no `mr` at
// all keeps the ORIGINAL `/repository/compare` branch-vs-default-branch path
// (Task #487's own reasoning: no diff_refs, no MR-scoped diffs endpoint to
// reach for) — GitLab's collapse behaviour there is a genuine, currently
// unavoidable limit for that one path, still honestly named via
// `loc_unmeasured_reason` when it fires. **Follow-up, not folded in here**
// (the Architect's own instruction): `report-mining.cjs`'s own
// `mineReportFields` — the LIVE `report_finalize` mining path every NEW
// report goes through — still uses `/repository/compare` for its MR path
// too, so a brand-new report can still be silently under-counted the same
// way; that fix is a separate Task.
//
// A diff that genuinely cannot be read (missing diff_refs on the no-mr
// fallback, or a 404) is REFUSED by throwing — the identical
// `code-diff-unreadable` shape `mineReportFields` itself raises — never
// silently recorded as a corrected value; a report with no branch at all
// mines the identical genuine zero `mineCode(null)` already produces.
async function mineCodeFor(client, projectId, taskIid, branch, mrIid) {
  if (typeof branch !== 'string' || branch === '') {
    return { code: mineCode(null), reason: null };
  }
  if (mrIid) {
    let diffs;
    let commits;
    try {
      diffs = await restPaginated(client, `/projects/${projectId}/merge_requests/${mrIid}/diffs`);
      commits = await restPaginated(client, `/projects/${projectId}/merge_requests/${mrIid}/commits`);
    } catch (e) {
      if (e instanceof GitlabRequestError && e.statusCode === 404) {
        throw new Error(
          `code-diff-unreadable: GET /merge_requests/${mrIid}/diffs or /commits for Task #${taskIid} failed ` +
            '(404, not found) — refused rather than recorded as a corrected value',
        );
      }
      throw e;
    }
    return { code: mineCode({ commits, diffs }), reason: null };
  }
  const projectRes = await client.rest({ method: 'GET', path: `/projects/${projectId}` });
  const fromRef = projectRes.json && projectRes.json.default_branch;
  if (!fromRef) {
    return { code: null, reason: 'project carries no default_branch to compare against (and report carries no mr)' };
  }
  try {
    const cmpRes = await client.rest({
      method: 'GET',
      path: `/projects/${projectId}/repository/compare`,
      query: { from: fromRef, to: branch },
    });
    return { code: mineCode(cmpRes.json), reason: null };
  } catch (e) {
    if (e instanceof GitlabRequestError && e.statusCode === 404) {
      throw new Error(
        `code-diff-unreadable: GET /repository/compare?from=${fromRef}&to=${branch} for Task #${taskIid} failed ` +
          '(404, not found) — refused rather than recorded as a corrected value',
      );
    }
    throw e;
  }
}

// ---------------------------------------------------------------------
// One task — mine whatever it needs, validate, and (only with --write)
// persist through the exact same applyMinedFieldsCorrection + persistReport
// pair report_correct_mined_fields.cjs's own handler calls.
// ---------------------------------------------------------------------

async function processTask(client, projectId, iid, write, logEntries, logPath, opts) {
  const remineCode = Boolean(opts && opts.remineCode);
  const notes = await listNotes(client, projectId, iid);
  const found = findReportNote(notes);
  if (!found) {
    return { iid, ok: false, reason: `Task #${iid} carries no kekrop-task-report/1 note` };
  }
  const report = found.report;
  if (report.draft !== false) {
    return { iid, ok: false, reason: `Task #${iid}'s report is still a draft (draft=true) — nothing to correct` };
  }

  const fields = {};
  const skipped = [];

  if (report.route === null || report.route === undefined) {
    const route = await mineRouteFor(client, projectId, iid);
    if (route === null) {
      skipped.push({ field: 'route', reason: 'resource_label_events carries no status:: add event — genuinely unminable' });
    } else {
      fields.route = route;
    }
  }

  if (timingNeedsRemining(report.timing)) {
    const timing = await mineTimingFor(client, projectId, iid);
    if (timing === null) {
      skipped.push({ field: 'timing', reason: 'resource_label_events is empty — genuinely unminable' });
    } else {
      fields.timing = timing;
    }
  }

  if (pipelinesNeedsRemining(report.pipelines)) {
    const { pipelines, reason } = await minePipelinesFor(client, projectId, report.branch);
    if (reason) {
      skipped.push({ field: 'pipelines', reason });
    } else {
      fields.pipelines = pipelines;
    }
  }

  // `code` is opt-in only — never fetched/inspected at all without
  // --remine-code. Given the flag: ALWAYS fetch and compare (see
  // codeUnchanged's own comment for why a pre-fetch stored-value check is
  // impossible for this specific gap class), then only keep it as a
  // correction when the freshly-mined value actually differs from what is
  // stored.
  if (remineCode) {
    const { code: minedCode, reason } = await mineCodeFor(client, projectId, iid, report.branch, report.mr);
    if (reason) {
      skipped.push({ field: 'code', reason });
    } else {
      // mergePreservingOmittedKeys (tools/lib/report-schema.cjs, #528) MUST
      // run before codeUnchanged/assignment — mineCode never produces
      // tests_added, and this is the SAME merge appendCorrectionEntry itself
      // now applies on every code correction; calling it here too keeps this
      // script's own dry-run preview honest (see this file's own header,
      // "mineCode never produces `tests_added`", just above).
      const code = mergePreservingOmittedKeys(report.code, minedCode);
      if (codeUnchanged(report.code, code)) {
        skipped.push({
          field: 'code',
          reason: 'freshly-mined code matches the stored value exactly — no under-count found, nothing to correct',
        });
      } else {
        fields.code = code;
      }
    }
  }

  if (Object.keys(fields).length === 0) {
    return {
      iid,
      ok: true,
      nothingToDo: true,
      skipped,
      reason: skipped.length > 0 ? 'every candidate field was genuinely unminable' : 'no candidate field needed re-mining',
    };
  }

  const candidate = Object.assign({}, report, fields);
  const check = validateFinalizedReport(candidate);
  if (!check.ok) {
    return {
      iid,
      ok: false,
      reason: `re-mined value(s) still fail the finalized schema: ${check.reason}`,
      fields,
      skipped,
    };
  }

  if (!write) {
    return { iid, ok: true, wrote: false, fields, skipped, valid: true };
  }

  // `code`'s own correction reason is distinct (Task #525, the #524
  // under-count repair) from every other field's (Task #493) — when a task
  // needs BOTH in the same call, both reasons are recorded together so the
  // audit trail names the real cause for each, never one borrowing the
  // other's justification.
  const reason = Object.prototype.hasOwnProperty.call(fields, 'code')
    ? Object.keys(fields).length > 1
      ? `${CORRECTION_REASON} ${CODE_CORRECTION_REASON}`
      : CODE_CORRECTION_REASON
    : CORRECTION_REASON;
  const { report: corrected, entry } = applyMinedFieldsCorrection(report, fields, reason);

  // Durable BEFORE the live write is even attempted (report-schema-
  // normalize.cjs's own "THE LOG IS THE SAFETY NET" discipline) — a
  // planned correction can never end up live with no trace of it on disk,
  // whatever happens next.
  logEntries.push({ iid, noteId: found.note.id, fields: entry.fields, reason: entry.reason, at: entry.at });
  fs.writeFileSync(logPath, JSON.stringify(logEntries, null, 2), 'utf8');

  const persisted = await persistReport(client, projectId, iid, found.note.id, corrected);
  if (!persisted.ok) {
    return { iid, ok: false, reason: `write refused: ${persisted.rule}: ${persisted.reason}`, fields, skipped };
  }

  return { iid, ok: true, wrote: true, fields, skipped, valid: true, noteId: found.note.id };
}

// ---------------------------------------------------------------------
// main
// ---------------------------------------------------------------------

function parseArgs(argv) {
  // No `out`/`log` default here any more (Task #532) — an explicit --out/
  // --log stays exactly what the caller typed; an OMITTED one is resolved
  // to the shared scratch directory in main(), never eagerly here, so
  // parseArgs itself never touches the filesystem.
  const args = { tasks: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        usage();
        break;
      case '--host':
        args.host = argv[++i];
        break;
      case '--project':
        args.project = argv[++i];
        break;
      case '--task':
        args.tasks.push(Number(argv[++i]));
        break;
      case '--write':
        args.write = true;
        break;
      case '--remine-code':
        args.remineCode = true;
        break;
      case '--out':
        args.out = argv[++i];
        break;
      case '--log':
        args.log = argv[++i];
        break;
      case '--secrets-dir':
        // Test-only escape hatch — an explicit secretsDir, passed straight
        // through to gitlab.cjs's own createClient(), stays fallback-free
        // (tests/mcp-gitlab-client.test.sh case 10) so a table-driven
        // oracle can point this script at a scratch directory carrying a
        // FAKE architect.pat/agent.pat and never touch this checkout's own
        // real .claude/secrets/gitlab at all. Omitted in ordinary use — the
        // Architect's own real run relies on gitlab.cjs's own default
        // resolution (git-common-dir-relative), exactly like every sibling
        // script in this family.
        args.secretsDir = argv[++i];
        break;
      default:
        process.stderr.write(`ERROR: unrecognized argument: ${a}\n`);
        usage();
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.host || !args.project) {
    process.stderr.write('ERROR: --host and --project are both required\n');
    usage();
  }
  if (args.tasks.length === 0 || args.tasks.some((t) => !Number.isInteger(t) || t <= 0)) {
    process.stderr.write('ERROR: at least one valid --task <iid> is required — this script never sweeps a project\n');
    usage();
  }

  // Resolve --out/--log defaults now (Task #532) — only ever into the
  // shared scratch directory, only for whichever of the two the caller did
  // NOT pass explicitly. See scratchDir()'s own header above.
  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  if (!args.log) args.log = path.join(scratchDir(), DEFAULT_LOG_FILE);

  // gitlab.cjs's own path helpers (listNotes, restPaginated's callers, this
  // script's own client.rest() calls) all interpolate the given project id
  // RAW into the URL path, never encoding it themselves — correct for the
  // MCP server's own ordinary case (a numeric MCP_GITLAB_PROJECT_ID, where
  // encoding is a no-op) but wrong the moment --project is a "group/sub/
  // name" PATH, which GitLab's REST API requires URL-encoded (the slashes
  // would otherwise be read as path segments). Every sibling hand-rolled
  // script in this family (report-schema-normalize.cjs, inventory-report-
  // gaps.cjs) encodes its own --project once, up front, for the identical
  // reason — encodeURIComponent() on an already-numeric id is a harmless
  // no-op, so this is always safe to apply unconditionally.
  args.project = encodeURIComponent(args.project);

  let client;
  try {
    client = resolveClient(args.host, args.secretsDir);
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exit(1);
  }

  const results = [];
  const logEntries = [];
  let hadError = false;

  for (const iid of args.tasks) {
    let result;
    try {
      result = await processTask(client, args.project, iid, Boolean(args.write), logEntries, args.log, {
        remineCode: Boolean(args.remineCode),
      });
    } catch (e) {
      result = { iid, ok: false, reason: `raised: ${e && e.stack ? e.stack : String(e)}` };
    }
    results.push(result);

    if (!result.ok) {
      hadError = true;
      process.stderr.write(`ERROR: task #${iid}: ${result.reason}\n`);
      if (args.write) {
        process.stderr.write('HARD STOP: refusing to touch any further Task after a write-time failure.\n');
        break;
      }
      continue;
    }

    if (result.nothingToDo) {
      process.stdout.write(`TASK ${iid}: nothing to re-mine (${result.reason})\n`);
      continue;
    }

    const verb = result.wrote ? 'WROTE' : 'would-correct';
    process.stdout.write(
      `TASK ${iid}: ${verb} fields=${JSON.stringify(Object.keys(result.fields))} ` +
        `skipped=${JSON.stringify(result.skipped.map((s) => s.field))} valid=${result.valid}\n`,
    );
    for (const s of result.skipped) {
      process.stdout.write(`  TASK ${iid}: field "${s.field}" left untouched — ${s.reason}\n`);
    }
  }

  fs.writeFileSync(args.out, JSON.stringify(results, null, 2), 'utf8');
  process.stdout.write(
    `${args.write ? 'WRITE' : 'DRY-RUN'}: tasks=${results.length} errors=${results.filter((r) => !r.ok).length} ` +
      `out=${args.out}\n`,
  );
  if (hadError) process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
} else {
  // Reachable for testing without spawning a subprocess — same "expose
  // internals only when required, run as a CLI otherwise" shape
  // report-schema-normalize.cjs already uses (its own header comment on
  // this exact split explains why). `pipelinesNeedsRemining`/
  // `timingNeedsRemining`/`codeUnchanged` are for the e2e/pure per-field
  // detection logic (the e2e cases in this
  // script's own oracle still spawn a real subprocess for argv parsing,
  // --write's hard-stop behaviour, and the --out/--log files this module
  // scope alone cannot observe). `mineCodeFor`/`resolveClient` are exposed
  // for the SAME reuse reason this file's own header states throughout
  // (Task #525's read-only group-wide sizing pass reuses them directly
  // rather than re-deriving the identical MR-/diffs+/commits/branch-compare
  // orchestration or the identical architect.pat/agent.pat credential
  // resolution a second time).
  module.exports = { pipelinesNeedsRemining, timingNeedsRemining, codeUnchanged, mineCodeFor, resolveClient };
}
