#!/usr/bin/env node
// VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
// report-schema-normalize.cjs — detects, reports, and (on request) removes
// keys a finalized kekrop-task-report/1 execution-report note carries that
// its own schema level does not define; ALSO (--repair, Task #461) decodes
// exactly two legacy `dispatches[]` fields through a narrow, closed
// vocabulary — see "THE REPAIR MODE" below before assuming this is the same
// "never repair a value" tool it used to be described as.
//
// PROBLEM. A kekrop-task-report/1 report comment is a Markdown note whose
// fenced ```json block carries the report GitLab tracker mining consumes.
// core/task-close.md is explicit that this block holds MACHINE DATA
// ONLY — nothing else belongs inside the fence. In practice, an
// already-finalized report can carry content the schema
// (`.claude/tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`)
// does not define at all: a stray prose key tacked onto a nested entry
// (e.g. a `dispatches[]`/`review.rounds[]`/`qa.rounds[]` element) or onto
// the report's own top level, a key sitting at a level the schema never
// puts it at, or a whole non-schema object parked somewhere in the tree —
// and, separately, a `dispatches[].model` recorded as a legacy bare string
// or a `dispatches[].kind` recorded under a now-retired synonym. None of
// this is reachable through the ordinary report-mutation MCP tools:
// `report_correct_mined_fields` never reaches `dispatches[]` at all (it is
// not a mined field), `report_patch_dispatch` refuses outright on an
// already-finalized report, and `comment_update` refuses a report note
// outright (it is not a free-prose comment). This script exists because no
// existing tool can reach either defect at all — it is not a substitute for
// any of them, and nothing else in this stack validates or repairs an
// ALREADY-STORED report against the schema, after the fact. Since agent-core
// Task #486, `schema-validate.cjs` — through `tools/lib/report-schema-store.cjs`
// and `tools/lib/report-persist.cjs`'s single `persistReport` chokepoint — IS
// the runtime authority on every report WRITE, refusing a non-conforming
// write outright; `tools/lib/report-schema.cjs` hand-mirrors the shape's
// hand-coded cross-field rules and enforces them the same way, on write. Both
// have no notion of a report that already drifted before #486 shipped, or
// one a direct GitLab edit put out of shape outside every MCP tool entirely
// — a report that drifted after being written is otherwise undetectable, let
// alone repairable. This script's own schema KNOWLEDGE is no longer a third,
// private interpretation of the same document: it loads the identical,
// already-validated schema object `report-schema-store.cjs` vends (see
// "Schema loading" below), never its own disk read/parse of the shipped
// schema file. What genuinely stays this script's own is the WALK over that
// object — `pruneUnknownKeys`, a structural, MUTATING prune-and-anomaly-report
// pass with no equivalent in `schema-validate.cjs`'s `validateValue`, which
// only ever accepts or refuses a value wholesale and never deletes a key or
// collects a list of anomalies to report back; see "Schema loading" below for
// why that walk is a normalizer-specific need, not a gap to fold into the
// shared validator.
//
// WHAT IT DOES, and does not do — TWO SEPARATE CAPABILITIES, never conflated
// in one pass or one write. Task #454 built the first (PRUNE); Issue #459 /
// Task #461 added the second (REPAIR) as a deliberately narrow exception
// carved into this same script rather than answered by a second tool or a
// widened `report_correct_mined_fields` call — see
// docs/decisions/dispatch-model-kind-legacy-decode.md for the shape decision
// and the two rejected alternatives.
//
// PRUNE (the default sweep, --check, --dump-baseline — unchanged since
// Task #454). Walks the schema's own `properties`/`items` tree (never a
// hand-rolled key list, and never a JSON-Schema validation engine — a plain
// recursive walk over `properties`/`items` is the entire mechanism) to
// derive, at every nesting level, the exact set of keys that level is
// allowed to carry. Any key NOT in that set is deleted. Nothing else is
// ever touched by THIS mode: no key is added, no value changed, no type
// coerced, no out-of-enum value repaired, nothing reordered. A `kind` of
// `"resume"`/`"verify"`/`"recheck"` on a dispatch entry, a report missing
// its required `draft` field, a schema-typed-non-nullable field holding
// `null`, a date-only timestamp where the schema expects a full ISO
// instant, or a value whose own JS type matches NONE of the schema's
// declared types at all (`type-mismatch` — added by Task #453; e.g. a
// prose string sitting where the schema declares an object-or-null or an
// array-or-null, exactly Issue #452's shape) — every one of these is
// REPORTED as an anomaly and left exactly as found by this mode. Fixing any
// of them would mean guessing what the original author meant, and this walk
// never guesses (`manifesto.md` §3).
//
// REPAIR (--repair — Task #461/Issue #459, a SEPARATE mode from PRUNE, never
// combined with --check/--dump-baseline/--audit-crlf/the default sweep in
// the same invocation). A narrow, explicit, CLOSED-VOCABULARY decode of
// exactly two `dispatches[]` fields, never the generic schema walk above and
// never extended to any other field. Full contract: "THE REPAIR MODE" below.
//
// It is NOT wired into any role's routine duties, any slash command, or
// any release checklist step — the same "human-invoked, occasional,
// decision-gated" posture `backfill-dispatch-tokens.cjs` records for
// itself. A project maintainer runs it by hand, occasionally, never as
// part of an ordinary Task's own close. `--check` being cheap is not an
// argument for making it a gate either — that would be a separate,
// deliberate decision this script does not make on its own.
//
// Usage:
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       [--task <iid> ...] [--write] [--log <path>]
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --check [--task <iid> ...] [--full] [--baseline <path>]
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --dump-baseline <path> [--task <iid> ...]
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --audit-crlf [--task <iid> ...]
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --repair [--task <iid> ...] [--write] [--repair-log <path>]
//
//   --host <base-url>   REQUIRED. GitLab base URL, e.g. http://localhost:8929
//                        (no trailing /api).
//   --project <p>       REQUIRED. The project's full path (e.g.
//                        group/subgroup/project) or its numeric id.
//   --task <iid>        Repeatable. Restrict the sweep to these Task iids.
//                        Default: every Task the project lists.
//   --write              Explicit write-pass flag. Absent (the default):
//                        DRY RUN — nothing is ever sent to GitLab, and the
//                        run says so plainly in its summary line.
//   --log <path>         Where the removal log is written (JSON array — see
//                        "The log is the safety net" below). Default (Task
//                        #533): a FRESH directory OUTSIDE the repository
//                        working tree (`fs.mkdtempSync(path.join(os.tmpdir(),
//                        'report-schema-normalize-'))`), holding
//                        report-schema-normalize.log.json — never a plain
//                        repo-root-relative filename any more, per
//                        core/field-notes.md §13 (Task #529). Written in
//                        BOTH dry-run and write mode, so a dry run alone
//                        already produces the full audit trail.
//   --check              READ-ONLY schema-drift detector. Fetches every
//                        finalized kekrop-task-report/1 report note (same
//                        discovery as the ordinary sweep) and walks each one
//                        against the schema exactly as the ordinary sweep
//                        does, but performs NO write of any kind — not a
//                        PUT, not even a `--log` file. Exits non-zero if any
//                        report carries at least one key its own schema
//                        level does not define, OR at least one schema-shape
//                        anomaly (an out-of-enum value, an unexpected null,
//                        a date-only timestamp, a missing required key, or a
//                        `type-mismatch` — a value whose own JS type matches
//                        none of the schema's declared types, e.g. a prose
//                        string where an object/array-or-null is declared;
//                        Task #453 closed the earlier gap where `--check`
//                        computed these same anomalies via the shared walk
//                        but never looked at them, so a report drifted only
//                        this way read back "clean" — see
//                        docs/decisions/task-close.md's "Mined-field
//                        validation gap" entry), or a discovery error
//                        occurred; exits 0 on a clean sweep. Mutually
//                        exclusive with the ordinary
//                        sweep/prune pass (`--write`) in the same
//                        invocation, the same way `--audit-crlf` is: giving
//                        both `--check` and `--write` together is a usage
//                        error, refused outright, naming the conflict.
//                        BASELINE-AWARE BY DEFAULT (agent-core Task #454,
//                        stage 2) -- see "THE BASELINE" below: a report whose
//                        ENTIRE current drift signature already sits in the
//                        checked-in baseline file contributes nothing to
//                        `reports_drifted`/`keys_found`/`anomalies_found` and
//                        prints no `TASK` line; only drift NOT already in the
//                        baseline (a brand-new report, a brand-new anomaly on
//                        an already-baselined report, or every report's drift
//                        when no baseline file exists at all) is counted and
//                        printed. Give `--full` to bypass the baseline
//                        entirely and get the old, unfiltered picture back.
//   --baseline <path>    Only meaningful with `--check` (silently ignored
//                        otherwise). Path to the checked-in baseline file --
//                        see "THE BASELINE" below. Default:
//                        report-schema-normalize.baseline.json (repo root,
//                        relative to the current working directory -- the
//                        identical convention `--log` already uses, and
//                        DELIBERATELY NOT next to this script/`__dirname`
//                        like the schema file: a baseline is one project's
//                        own accepted-legacy DATA, never portable tooling —
//                        this script itself ships inside a vendored layer,
//                        a file living beside it would ship into every
//                        consumer's checkout at the next re-vendor). A
//                        missing file is treated as an EMPTY baseline
//                        (nothing accepted yet) -- never fabricated, never
//                        auto-created; a malformed one is a hard usage error.
//   --full               Only meaningful with `--check`. Ignores the
//                        baseline file entirely (loaded or not) and reports
//                        the complete, unfiltered drift picture -- the exact
//                        pre-#454 `--check` behaviour. The "SINCE the
//                        accepted state" framing is the DEFAULT, not the only
//                        view; this flag is how the full view stays reachable.
//   --dump-baseline <p>  Generates a fresh baseline file at path `<p>` from
//                        the CURRENT drift picture (same discovery and walk
//                        as `--check --full`) and exits -- see "THE BASELINE"
//                        below for why this is the ONLY way any baseline
//                        content is ever produced, and why that is still a
//                        deliberate, reviewable act rather than the tool
//                        quietly re-certifying its own drift. Read-only
//                        toward GitLab (no PUT, no `--log`); mutually
//                        exclusive with `--write`/`--check`/`--audit-crlf` in
//                        the same invocation, refused outright naming the
//                        conflict, the same way `--check`/`--write` are.
//   --audit-crlf         READ-ONLY diagnostic mode. Fetches every finalized
//                        kekrop-task-report/1 report note (same discovery as
//                        the ordinary sweep) and reports how many of them
//                        currently carry a `\r` byte anywhere in the note
//                        body, listing the Task iids that do. Makes NO write
//                        of any kind — not a PUT, not even a `--log` file —
//                        and ignores `--write`/`--log` entirely when given.
//                        Mutually exclusive with the ordinary sweep in the
//                        same invocation: when `--audit-crlf` is present the
//                        script runs ONLY the audit and exits, never the
//                        prune/write pass below.
//   --repair             THE REPAIR MODE (Task #461/Issue #459, widened by
//                        agent-core Task #491, further widened by Task
//                        #500) — see "THE REPAIR MODE" below for the full
//                        contract: dispatches[].model/kind, qa/review
//                        presence, pipelines[].kind's closed master->branch
//                        decode, code's unmeasured-count fields, and
//                        review.rounds[].by_severity folding. DRY RUN
//                        by default, exactly like the ordinary sweep: prints
//                        what it WOULD decode; add `--write` to apply.
//                        Mutually exclusive with
//                        `--check`/`--dump-baseline`/`--audit-crlf` and with
//                        the ordinary prune sweep in the same invocation —
//                        refused outright naming the conflict, the same way
//                        `--check`/`--write` are.
//   --repair-log <path>  Only meaningful with `--repair` (silently ignored
//                        otherwise). Where the repair log is written (JSON
//                        array of `{task, noteId, path, from, to}` —
//                        "THE REPAIR MODE" below). Default (Task #533): the
//                        same scratch directory `--log` defaults into (see
//                        above), holding report-schema-normalize.repair.log.json
//                        — never a plain repo-root-relative filename any
//                        more. Written in BOTH dry-run and write mode.
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \n//       --clear-dispatch-tokens --entries <task>:<seq>[,<task>:<seq>...] [--write] [--clear-log <path>]
//
//   --clear-dispatch-tokens  A THIRD, separate mode from --repair (see "THE
//                        CLEAR-DISPATCH-TOKENS MODE" above) -- never combined
//                        with --check/--dump-baseline/--audit-crlf/--repair/the
//                        ordinary sweep in the same invocation, refused
//                        outright naming the conflict. Requires --entries.
//                        DRY RUN by default, exactly like --repair; add
//                        --write to apply.
//   --entries <list>     REQUIRED with --clear-dispatch-tokens, refused as a
//                        usage error when absent or empty (silently
//                        omitted is never guessed to mean "every eligible
//                        entry"). A comma-separated list of exact
//                        <task>:<seq> pairs (e.g. "450:1,450:2,451:1") --
//                        the dispatches[] entries to clear, named by the
//                        caller, never inferred from a report's own shape.
//   --clear-log <path>   Only meaningful with --clear-dispatch-tokens
//                        (silently ignored otherwise). Where the clear log
//                        is written (JSON array of {task, noteId, seq, from,
//                        to} -- Default (Task #533): the same scratch
//                        directory --log/--repair-log default into, holding
//                        report-schema-normalize.clear.log.json -- never a
//                        plain repo-root-relative filename any more).
//                        Written in BOTH dry-run and write mode.
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --fix-legacy-fence [--task <iid> ...] [--write] [--fix-legacy-fence-log <path>]
//
//   --fix-legacy-fence    A FOURTH, separate mode (agent-core Task #500) --
//                        see "THE LEGACY-FENCE MODE" above -- never
//                        combined with --check/--dump-baseline/--audit-crlf/
//                        --repair/--clear-dispatch-tokens in the same
//                        invocation, refused outright naming the conflict.
//                        Rewrites a pre-#350 report note's own fence info
//                        string (the legacy "```kekrop-task-report/1" tag)
//                        to "```json" -- the closed vocabulary this mode
//                        recognizes, and the ONLY change it ever makes; the
//                        JSON content between the delimiters is never
//                        touched. DRY RUN by default; add --write to apply.
//   --fix-legacy-fence-log <path>  Only meaningful with --fix-legacy-fence
//                        (silently ignored otherwise). Where the fix log is
//                        written (JSON array of {task, noteId, from_tag,
//                        to_tag} -- Default (Task #533): the same scratch
//                        directory every other --*-log flag defaults into,
//                        holding report-schema-normalize.legacy-fence.log.json
//                        -- never a plain repo-root-relative filename any
//                        more). Written in BOTH dry-run and write mode.
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --fill-decided-model --entries <task>:<seq>[,<task>:<seq>...] [--write] [--fill-decided-model-log <path>]
//
//   --fill-decided-model  A FIFTH, separate mode (agent-core Task #507) --
//                        see "THE FILL-DECIDED-MODEL MODE" above -- never
//                        combined with --check/--dump-baseline/--audit-crlf/
//                        --repair/--clear-dispatch-tokens/--fix-legacy-fence/
//                        --remove-decided-key in the same invocation,
//                        refused outright naming the conflict. Requires
//                        --entries. Sets exactly the
//                        named dispatches[].model:null entries to
//                        {"family":"sonnet","id":null} -- the user's own
//                        decision on residual item #4, never
//                        repairModelField's own closed vocabulary -- and
//                        appends one corrections[] entry per touched report
//                        recording the fact that the value was SET BY
//                        DECISION, not measured. Refuses (a caller-visible
//                        error, never a silent skip) a named seq that does
//                        not exist, or whose model is anything other than
//                        the literal null this mode exists to fill. DRY RUN
//                        by default, exactly like --repair; add --write to
//                        apply.
//   --fill-decided-model-log <path>  Only meaningful with
//                        --fill-decided-model (silently ignored otherwise).
//                        Where the fill log is written (JSON array of
//                        {task, noteId, seq, from, to, correctionAt} --
//                        Default (Task #533): the same scratch directory
//                        every other --*-log flag defaults into, holding
//                        report-schema-normalize.fill-decided-model.log.json
//                        -- never a plain repo-root-relative filename any
//                        more). Written in BOTH dry-run and write mode.
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --remove-decided-key --key <name> --entries <task>:<seq>[,<task>:<seq>...] [--write] [--remove-decided-key-log <path>]
//
//   --remove-decided-key  A SIXTH, separate mode (agent-core Task #507
//                        rework r1) -- see "THE REMOVE-DECIDED-KEY MODE"
//                        above -- never combined with --check/--dump-
//                        baseline/--audit-crlf/--repair/--clear-dispatch-
//                        tokens/--fix-legacy-fence/--fill-decided-model in
//                        the same invocation, refused outright naming the
//                        conflict. Requires --key and --entries. The
//                        scoped counterpart to DISPATCH_ENTRY_DECIDED_
//                        REMOVE_KEYS's own blanket-by-name removal, for a
//                        key whose VALUE can carry meaningful per-instance
//                        content (SCOPED_DECIDED_REMOVE_KEYS -- currently
//                        just "aborted"): removes --key from exactly the
//                        named dispatches[] entries, never inferred from
//                        every entry that happens to carry the key name
//                        right now. Refuses (a caller-visible error, never
//                        a silent skip) a named seq that does not exist, or
//                        whose entry does not carry --key at all. DRY RUN
//                        by default, exactly like --repair; add --write to
//                        apply.
//   --key <name>         REQUIRED with --remove-decided-key, refused as a
//                        usage error when absent or not a member of the
//                        closed SCOPED_DECIDED_REMOVE_KEYS vocabulary.
//   --remove-decided-key-log <path>  Only meaningful with
//                        --remove-decided-key (silently ignored
//                        otherwise). Where the removal log is written
//                        (JSON array of {task, noteId, seq, path, from} --
//                        Default (Task #533): the same scratch directory
//                        every other --*-log flag defaults into, holding
//                        report-schema-normalize.remove-decided-key.log.json
//                        -- never a plain repo-root-relative filename any
//                        more). Written in BOTH dry-run and write mode.
//   -h, --help           Print this usage block and exit 2.
//
// DISCOVERING THE REPORTS. Every project Task is listed over REST
// (`issue_type=task&state=all`); for each, every note is fetched and the
// ONE note whose body's own ```json fence actually PARSES to an object with
// `.schema === "kekrop-task-report/1"` AND `.draft === false` (a FINALIZED
// report -- an in-progress draft report is not this script's concern) is
// treated as that Task's report -- the fence is extracted and JSON.parse'd,
// the same way `report_get` establishes a report note, never a pair of
// independent regex substring tests against the raw Markdown body (that
// would misidentify a note that merely QUOTES both literal substrings in
// prose as the report itself). A Task with no such note is skipped
// silently: that is the ordinary case for the great majority of Tasks,
// never an error. A Task with more than one matching note is ambiguous and
// is reported as an error, contributing to a non-zero exit code, but does
// not stop the rest of the sweep.
//
// A malformed-but-real report is never confused with "no report at all". A
// note whose fence does NOT parse is only ever silently treated as a
// non-match when the fence's raw text carries NO textual evidence of being
// a kekrop-task-report/1 report (no `"schema": "kekrop-task-report/1"`
// marker in the fence's own raw text -- checked before parsing, and only
// against the isolated fence text, never the surrounding Markdown prose).
// When that marker IS present but the JSON still fails to parse, the note
// is treated as a discovery FAILURE for that Task -- reported as an error
// and contributing to a non-zero exit code, exactly like the 2+-match
// ambiguous case -- never as a silent skip. A tool whose entire purpose is
// sweeping every finalized report must never shrink its own candidate set
// on a parse failure: a corrupt report is exactly the case someone runs
// this to find.
//
// THE LOG IS THE SAFETY NET. Every key this script actually removes is
// recorded — in BOTH dry-run and write mode — to the `--log` file as a
// flat JSON array of `{task, noteId, path, value}` objects: the Task's own
// iid, the note's id, the removed key's dotted path (e.g.
// `dispatches[2].note`, `review.rounds[0].note`, the bare `gate` for a
// top-level key), and the removed value VERBATIM, unmodified. Nothing is
// ever removed from a live report that is not also in this log — and that
// guarantee holds even if the process dies partway through: the log file is
// flushed to disk (`fs.writeFileSync`) immediately after a report's own
// removals are computed, BEFORE that report's live write (if any) is even
// attempted, not only at the end of the whole sweep or on an explicit
// verify-mismatch hard stop. A live write itself is also wrapped so that an
// exception on the PUT or the follow-up verification GET (a network blip is
// the obvious case) is caught, reported as a hard stop, and never allowed to
// propagate past the point where this report's log entries are already
// durable — a mutated note with no log record of it is exactly the state
// this section rules out. `--check` never reaches any of this: it makes no
// write of any kind, so there is nothing for a log to protect against.
//
// THE BASELINE (agent-core Task #454, stage 2). Task #454's own stage-1
// analysis (docs/report-schema-drift-classes.md) found ~215 already-
// finalized reports carrying schema drift the Architect deliberately decided
// to leave untouched — real historical facts a repair would either fabricate
// or destroy (an unknown key like `verify`/`extra_mrs` records something the
// schema has no home for; a null in an early report is an honest "never
// measured", not a defect to paper over). Left unaddressed, that acceptance
// decision has no mechanical memory: `--check` would keep reporting the same
// ~215-report, ~1096-anomaly headline FOREVER, indistinguishable from a
// report that drifted yesterday — training every future reader to stop
// reading it, exactly the unmeasurable gate `core/workflow.md` §5 warns
// against. The baseline file is that memory.
//
// A baseline is a plain, checked-in JSON file (default
// `report-schema-normalize.baseline.json`, repo root — project-owned data,
// never a file this script ships or reads from its own vendored layer)
// shaped
// `{"<taskIid>": ["<token>", ...], ...}`, where a token is either
// `unknown-key:<path>` (one of `ctx.removed`'s own entries) or
// `<anomalyKind>:<path>` (one of `ctx.anomalies`'s own entries) — the exact
// same vocabulary this script's own `TASK ...` lines already print, so a
// baseline entry is legible without a second decoder. `--check` (the
// DEFAULT, not merely one mode among several) loads this file, recomputes
// each report's CURRENT drift tokens exactly as it always has, and reports
// only the tokens NOT already present in that report's own baseline entry —
// a report whose entire current signature is already baselined contributes
// nothing to `reports_drifted`/`keys_found`/`anomalies_found` and prints no
// `TASK` line at all. A token the baseline names that the report no longer
// carries (someone repaired it without touching the baseline) is silently
// fine — the baseline is a ceiling on what is FORGIVEN, never a floor on
// what must be PRESENT, so a shrinking report never counts as new drift. A
// report with NO baseline entry at all — a brand-new Task, or every report
// when no baseline file exists — has its FULL current signature counted as
// new drift, exactly the pre-#454 behaviour. This is why a missing baseline
// file is treated as an empty one rather than a hard error: the detector
// must keep working, unfiltered, for a project that has never adopted this
// mechanism at all.
//
// `--full` bypasses the baseline entirely (loaded or not) and restores the
// complete, unfiltered picture in one run, without deleting or renaming the
// baseline file — the full view stays one flag away, never gone.
//
// THE ONE RULE THIS MECHANISM EXISTS TO ENFORCE: adding to the baseline is
// NEVER a side effect of running this tool ordinarily. Neither the default
// `--check` (read-only, exactly as before) nor `--write`/`--audit-crlf` ever
// touches the baseline file — there is no code path anywhere in this script
// that opens it for writing except the one built for exactly that purpose,
// `--dump-baseline <path>`. That mode computes the SAME full, unfiltered
// signature `--check --full` would report and writes it to `<path>` as an
// ordinary local file — nothing is sent to GitLab, no note is touched — and
// then STOPS: the resulting file is not committed, not staged, not written
// to the default baseline location unless the caller explicitly named it.
// Getting a new drift class (or a newly-accepted Task) INTO the baseline a
// future `--check` run actually reads is therefore always a distinct, later,
// human act — reviewing the dumped file (deciding what belongs, e.g.
// dropping a Task that is about to be repaired rather than accepted) and
// committing it like any other tracked change, subject to the same review
// this repository already requires for everything else. The tool proposes;
// it never ratifies its own proposal.
//
// THE REPAIR MODE (--repair, agent-core Task #461, closing Issue #459). A
// SEPARATE, NARROW capability from PRUNE above — never combined with
// --check/--dump-baseline/--audit-crlf/the default sweep in the same
// invocation, refused outright naming the conflict, the same way
// --check/--write already are. Unlike PRUNE, REPAIR does not consult the
// schema's `properties`/`items` tree at all: it is a fixed, hand-written,
// CLOSED-VOCABULARY decode of exactly two `dispatches[]` fields, never a
// generic mechanism and never extended to any other field or shape — see
// docs/decisions/dispatch-model-kind-legacy-decode.md for why this shape was
// chosen over a separate migration script or a widened
// `report_correct_mined_fields` call, and for the full per-value reasoning
// summarized below.
//
// `dispatches[].model`, when it is a bare STRING (the pre-#254 legacy
// shape — an already-`{family,id}`-shaped or already-`null` model is left
// completely untouched either way, since there is nothing to decode):
//   - `"sonnet"`/`"opus"`/`"haiku"`/`"fable"` (a name from the CURRENT
//     model-family enum, policy.cjs's own MODEL_FAMILIES) decodes to
//     `{family: "<the same name>", id: null}` — the family survives
//     exactly, because the legacy string named it exactly; `id` was never
//     recorded in the legacy shape and is NEVER invented.
//   - `"default"`/`"inherit"` (a legacy value that named NO specific family
//     at all — a group-wide dispatch-time default, not a family) decodes
//     to `{family: null, id: null}` — honestly unknown on both axes, the
//     identical "no invention" answer as an unrecoverable id.
//   - any OTHER string — not observed in the corpus this capability was
//     designed against (Task #461), but a consumer's own data is not this
//     script's to assume — is left COMPLETELY untouched and reported under
//     UNREPAIRED: this decode table is closed, never "any string that
//     looks plausible".
//
// `dispatches[].kind`, when it holds a value OUTSIDE the current
// `["initial","rework"]` enum: THE RULE (converged on across MR !499's
// review rounds 1-2, stated here so the next person adding a retired
// synonym applies it directly rather than re-deriving it from scratch) is
// that a retired value decodes losslessly to `"rework"` ONLY when at least
// one of two conditions holds:
//   (a) its own MORPHOLOGY carries an explicit again-or-prior marker — a
//       literal `re-` prefix denoting repetition (`"recheck"`,
//       `"reverify"`, and `"qa-rework"`, whose second half is itself
//       `re-work`), or a compound whose own object names an
//       already-completed prior action (`"verify-fix"` — you can only
//       verify a fix that already exists); or
//   (b) it is CORROBORATED by a real, confirmed record in the corpus this
//       capability was designed against, showing the value actually
//       described a non-first
//       dispatch (`"followup"` — Task #193's occurrence, confirmed via
//       `report_get` to be a genuine post-review rework dispatch;
//       docs/report-schema-drift-classes.md §5.10).
// A value that fails BOTH — one that names an action or a role's whole job
// generically, with no `re-`/prior-object marker of its own, and with no
// corroborating record in this corpus either way — is left COMPLETELY
// untouched and reported under UNREPAIRED, never guessed, because the word
// could equally describe a Task's ENTIRE, SOLE purpose (its first-ever
// dispatch) as it could a later round: `"fix"` (a `kind::bug` Task's very
// first dispatch is routinely, literally "fix the bug", MR !499 review
// round 1) and `"verify"` (a project's own canonical verb for QA'S
// whole job -- a Task whose entire scope is "verify X" could equally have
// tagged its first-ever dispatch this way, MR !499 review round 2) both
// fail the rule the identical way. `"resume"` fails it too, for a related
// but distinct reason: it names a continuation without saying WHICH round
// was interrupted — a Task's still-open first attempt (properly "initial")
// or a later rework round (properly "rework") — and nothing mechanically
// distinguishes the two per instance, for any project's own dispatch
// history.
//
// Applying the rule: five values pass — `"recheck"`, `"qa-rework"`,
// `"followup"`, `"verify-fix"`, `"reverify"` — and decode to `"rework"`.
// Three fail this VALUE-ONLY rule: `"resume"`, `"fix"`, `"verify"`. Guessing
// "initial" or "rework" for any of the three FROM THE WORD ALONE would be
// exactly the falsification `manifesto.md` §3 rules out.
//
// None of the three is actually left UNREPAIRED, though: the objection
// above is correct on its own terms (the word alone never says whether an
// entry is a Task's first dispatch) and is never disputed, but it is not
// the only evidence available. `repairKindFieldPositional` (below) decodes
// all three from the report's own `dispatches[]` ARRAY POSITION instead —
// agent-core Task #500's own follow-up ruling for `"resume"`/`"verify"`,
// extended to `"fix"` by Task #519 on the identical reasoning. See that
// function's own header, and
// docs/decisions/dispatch-model-kind-legacy-decode.md, for the full
// account of why position succeeds where the word fails.
//
// Like PRUNE, REPAIR is DRY-RUN BY DEFAULT: it reports, per Task, exactly
// what it WOULD change before anything changes, and writing requires the
// same explicit `--write` flag PRUNE already uses. Every change actually
// made (or, in dry run, that WOULD be made) is recorded to `--repair-log`
// (default `report-schema-normalize.repair.log.json`, the same "repo root,
// relative to cwd" convention `--log`/`--baseline` already use) as a flat
// JSON array of `{task, noteId, path, from, to}` objects — the identical
// safety net "THE LOG IS THE SAFETY NET" above describes for PRUNE, written
// in BOTH dry-run and write mode, flushed before any live write is even
// attempted, via the same `writeLive`/fence-splice machinery the ordinary
// sweep already uses (see "WRITING BACK" immediately below — it applies to
// both modes identically). An UNREPAIRED item is reported to stdout only,
// never to `--repair-log`: nothing was PROPOSED for it, so there is nothing
// for that particular safety net (which protects a proposed-but-unwritten
// or proposed-but-unverified change) to protect against. It IS, however,
// this mode's own machine-readable record of a deliberate decline: every
// entry names the report, the field, and (Task #495) WHY it was left alone,
// via `reason` on the `{path, value, reason}` object -- printed to stdout as
// `UNREPAIRED task #<n>: <path> = <value> (<reason>)` and folded into the
// `unrepaired=<n>` count in both the per-Task `TASK ...` line and the final
// `REPAIR: ...` summary line. Task #495 closed a gap Task #491's own review
// round found: a value this mode genuinely could not and should not decode
// (`dispatches[].model === null` is the measured, confirmed case — real iid
// #14) used to be indistinguishable, in this SAME output, from a value that
// needed no decoding at all (an already-`{family,id}`-shaped model) —
// `repairModelField`/`repairKindField` both returned the bare `{changed:
// false}` for either case, so neither contributed to `unrepaired`, and a
// `--repair` re-run reported those nine reports as fully clean while they
// stayed schema-invalid. The fix is not "log the null case" alone: every
// value a rule genuinely declines to touch now carries `unrecognized: true`
// plus a `reason`, so a re-run keeps reporting it every time, exactly like
// any other still-broken report — this output has no persisted "already
// seen" state to suppress it, by design.
//
// The three rules THE REPAIR MODE'S VOCABULARY WIDENED (below) added were
// each re-examined for this same gap at Task #495 — first by READING them
// (the audit this paragraph originally stated), which wrongly cleared two of
// the three, and then, after MR !535's own review round 1 caught it, by
// checking each against a REAL report that actually exercises its null
// path, exactly the way `dispatches[].model`'s own fix was proven (real iid
// #14). "A silent branch that looks principled" is precisely what reading
// alone cannot catch — only running it against data can:
//   - `repairMissingQa` only ever inspects `qa` KEY PRESENCE, never `qa`'s
//     own value, so there is no "genuinely invalid value" this rule could
//     ever silently wave through — a `qa` key already present, holding any
//     value including `null`, is correctly and unambiguously nothing for
//     THIS rule to do. This one genuinely has no gap; re-reading it a second
//     time changed nothing.
//   - `repairCodeUnmeasuredFields` treats `code === null` as a legitimately
//     DIFFERENT, schema-VALID state (the schema's own `code` field is typed
//     `["object", "null"]` — "no code produced at all" is honest, not a
//     defect) — that part of the original audit was right. What it MISSED:
//     the schema's own `code` description names FIVE fields under the
//     "unmeasured is 0, never null" convention, and the fixed field list
//     only ever handled three of them (`tests_added`/`loc_added`/
//     `loc_removed`) — `commits`/`files_changed` were silently left out,
//     with no `unrecognized`/`reason` path to report either of them even if
//     they DID turn up `null`. Unobserved in the corpus this capability was
//     designed against as of this fix (`docs/report-schema-drift-classes.md`
//     §5.6), which is exactly why reading the code alone did not catch it —
//     but it is the SAME defect shape regardless of whether a real report
//     has hit it yet.
//     Fixed: both fields added to `CODE_UNMEASURED_ZERO_FIELDS`, and a
//     present-but-non-object, non-null `code` now reports through
//     `unrepaired` the same way `model`/`kind` do.
//   - `repairBySeverityFold`/`repairReviewBySeverity`: the original audit
//     claimed a present-but-malformed `by_severity` (e.g. `null`) "would be
//     a genuine, different schema anomaly ... PRUNE's own `type-mismatch`
//     anomaly (not this mode) is where that shape is already surfaced" — as
//     if `by_severity: null` were a merely hypothetical shape outside this
//     rule's own remit. It is not hypothetical: real iid #14 — THIS Task's
//     own flagship `dispatches[].model: null` example — carries `by_severity:
//     null` on BOTH of its `review.rounds[]` entries, right now, and
//     `repairReportFields` run against that report's exact shape produced
//     `unrepaired: []` for either one. `bySeverity === null` was falling into
//     the SAME silent bucket as `bySeverity === undefined` (the ordinary,
//     schema-legit "nothing to fold" case) — the identical masked-refusal
//     pattern `model`/`kind` were fixed for, on the schema's own `by_severity`
//     type (`"object"` alone, no `"null"` alternative — the same shape as
//     `model`). Fixed: `repairBySeverityFold` now distinguishes `undefined`
//     (silent, correct) from `null`/any other non-array-object shape
//     (`unrecognized: true` plus a `reason`, threaded through
//     `repairReviewBySeverity` into `unrepaired` exactly like every other
//     rule). This narrow fold rule still never becomes a second, informal
//     validator for a `by_severity` shape unrelated to folding (a wrong
//     TYPE for one of the four numeric counters it does carry, say) — that
//     stays PRUNE's `type-mismatch` territory, untouched by this change; only
//     the object-vs-not-object gate this rule already had to pass through
//     anyway is now reported instead of silently absorbed.
//
// MR !535's OWN REVIEW ROUND 2 FOUND A FURTHER PROBLEM IN THE ROUND-1 FIX
// ITSELF (Architect's decision, stated here so it is never re-litigated by a
// future reading of the code alone): adding `commits`/`files_changed` to
// `CODE_UNMEASURED_ZERO_FIELDS` made `--write` silently turn `null` into `0`
// for exactly the two fields agent-core Task #487 (commit 31db9f5) already
// fought this identical battle over, at a DIFFERENT layer. #487's own fix was
// to make `report_finalize`'s code-mining ERROR OUT when a diff genuinely
// cannot be measured (a 404 after branch deletion), rather than write a
// plausible-looking `commits: 0` indistinguishable from a real empty diff --
// "did not measure" silently becoming "measured zero". Extending the
// auto-zero-fill convention to `commits`/`files_changed` reopens, at the
// REPAIR layer, exactly the loss of information #487 closed at the MINING
// layer: a future `null` here (a bug, a manual edit, a new code path --
// unobserved in the corpus as of this Task, `docs/report-schema-drift-
// classes.md` §5.6, but not therefore impossible) could mean "measurement
// genuinely failed", not merely "long-ago, honestly unmeasured", and
// `--write` would erase that distinction from the report's own text
// permanently (the `--repair-log` records `from: null, to: 0` at the moment
// of the write, but that is a separate file, never read back alongside the
// report itself).
//
// DECISION: `tests_added`/`loc_added`/`loc_removed` (secondary counters -- a
// test count and an LOC delta, not the field #487's whole argument is about)
// KEEP the auto-zero-fill; every `null` instance of theirs in the corpus
// this capability was designed against is a known, studied Cohort A
// artifact (bulk-backfill predating the schema, `docs/report-schema-drift-
// classes.md` §5.6). `commits`/
// `files_changed` do NOT get the auto-zero-fill -- they stay in
// `CODE_UNMEASURED_ZERO_FIELDS`'s sibling vocabulary FOR LOGGING ONLY: a
// `null` there is reported through `unrepaired`, with a reason, exactly like
// `dispatches[].model`/`by_severity`, but `--write` never turns it into `0`.
// Repairing an actual `commits`/`files_changed: null` stays a deliberate,
// per-case act through `report_correct_mined_fields`, with its own explicit
// reason -- never a blanket auto-fill this script performs on its own
// initiative, exactly as `docs/report-schema-drift-classes.md` §6 already
// recommended for these two fields before this convention existed at all.
//

// `started`/`ended` are never read, referenced, or touched by this mode,
// under any flag, at any point — `core/task-close.md`'s own "no repair path
// at all" argument (an eyewitness timestamp is not recomputable) stays
// permanently true, unaffected by anything above.
//
// THE REPAIR MODE'S VOCABULARY WIDENED (agent-core Task #491, closing
// Issue #480's part 1). Three further closed-vocabulary rules, added to
// this SAME mode rather than a second script or a fourth mode, per the
// decision table on Task #481's comments of 2026-09-04 (parts 1-3): the
// report's own `qa` key PRESENCE (add `qa: null` when the key itself is
// absent — decision #7), a present `code` object's unmeasured-count fields
// held as `null` (`tests_added`/`loc_added`/`loc_removed` → `0`, `modules`
// → `[]` — decisions #13/#14/#18, the schema's own documented "unmeasured
// is 0, never null" convention applied to `loc_removed` too, its own
// undecided-but-identical sibling field, since `code` is corrected as one
// whole object), and `review.rounds[].by_severity`'s three retired counters
// (`unspecified`/`untagged`/`observation`, folded into `major`, never
// dropped or redistributed — decisions #19-21). Full contract, with the
// EXACT reasoning for each rule, sits right above `repairMissingQa`/
// `repairBySeverityFold`/`repairReviewBySeverity`/`repairCodeUnmeasuredFields`
// below — this paragraph is a pointer, not a second copy of it. All five
// rules (the original two plus these three) now run together in ONE pass
// per report, via `repairReportFields()`, which `main()`'s `--repair`
// handler calls instead of `repairDispatches()` alone.
//
// THE CLEAR-DISPATCH-TOKENS MODE (--clear-dispatch-tokens, agent-core Task
// #467). A THIRD, separate mode from PRUNE and REPAIR above, added for a
// defect class neither of them reaches: an already-finalized report whose
// `dispatches[]` entry carries a token split that is known, from evidence
// OUTSIDE this script (a local-transcript audit — see
// docs/token-split-backfill-audit-run.md), to be WRONG — not an unknown key
// (PRUNE's concern) and not a legacy `model`/`kind` encoding (REPAIR's
// concern), but six numeric fields whose CURRENT value should never have
// been written and must be cleared back to `null`, exactly the honest gap
// the field represents everywhere else it is legitimately unmeasured.
//
// No existing tool reaches this. `report_patch_dispatch` refuses outright
// on an already-finalized report (`report-already-finalized`) before it
// ever reaches the ambiguity this mode exists to resolve; `report_correct_
// mined_fields` never reaches `dispatches[]` at all (route/timing/review/
// qa/pipelines/code only); `comment_update` refuses a report note outright.
//
// EXPLICIT, NEVER BY OMISSION — the whole reason this is a separate mode
// rather than a `report_patch_dispatch` change. Setting every one of a
// dispatch entry's six token fields to `null` in a PATCH is, by
// construction, indistinguishable from a patch that touches nothing at
// all — `report_patch_dispatch`'s own refusal on that shape
// (`dispatch-patch-empty`) is CORRECT and is never weakened or routed
// around. This mode instead takes the caller's INTENT as its own separate,
// unambiguous input: `--entries <task>:<seq>[,<task>:<seq>...]`, a
// required, non-empty, explicit list of the exact `(task, seq)` pairs to
// clear — never inferred from the reports' own current shape (an "all six
// fields already look empty-ish" heuristic would be exactly the guessing
// `manifesto.md` §3 rules out; a report can legitimately carry a real `0`
// or a real small number that happens to look suspicious without being
// wrong). Naming a `(task, seq)` pair here is the caller's own asserted
// fact, established elsewhere (this script does not, and cannot, verify
// FROM the report alone that a given entry's split is actually
// contaminated) — the same division of labour PRUNE and REPAIR already
// keep: this script applies a decision, it does not make one.
//
// For each named `(task, seq)`: the report's `dispatches[]` entry at that
// `seq` (refused if no such `seq` exists on that Task's report — never a
// silent skip) has ALL SIX token fields (`input`, `output`, `cache_read`,
// `cache_write`, `cache_write_1h`, `tokens`) set to `null`, unconditionally
// — no attempt is made to distinguish "already null" from "currently
// holds a value being cleared"; naming the entry IS the instruction,
// regardless of what it currently holds. `role`/`kind`/`model`/`started`/
// `ended`/`seq`/`autoClosed` are never touched, exactly like
// `report_patch_dispatch`'s own untouched-field list. A report contributing
// no actual byte change (every named entry on it was ALREADY fully null)
// is left un-written, the same "no needless note-edit-history churn" rule
// REPAIR and the sibling `backfill-dispatch-tokens.cjs` already apply.
//
// Same safety net as REPAIR: DRY RUN by default (`--write` required to
// apply), a durable log (`--clear-log`, default
// `report-schema-normalize.clear.log.json`, one `{task, noteId, seq, from,
// to}` entry per entry actually cleared or that would be, flushed before
// any live write is attempted), and the identical
// `writeLive`/fence-splice/deep-equal-plus-outside-fence-byte-identical
// verification WRITING BACK below describes for PRUNE and REPAIR alike —
// this mode shares that same function, never a parallel write path of its
// own. See docs/decisions/task-close.md's "Sub-session resumption and the
// one-agentId-one-dispatch assumption" entry for why this defect class
// exists at all, and docs/token-split-backfill-audit-run.md for the one
// run that used this mode and its own before/after record.
//
// WRITING BACK — shared by PRUNE and REPAIR alike. A change is spliced into
// the note body by locating the
// ```json fence via the same regex/slice idiom `backfill-dispatch-tokens.cjs`
// already uses, replacing ONLY the fence's own JSON text (re-serialized via
// `JSON.stringify(updatedObject, null, 2)`, whether `updatedObject` is
// PRUNE's own pruned copy or REPAIR's own decoded copy) and leaving every
// byte outside
// the fence — the human-readable summary table and prose paragraph
// `report_finalize` renders alongside it — untouched. The fence's own
// position is located in, and the splice is built from, the note's
// ORIGINAL, un-normalized body: normalization (CRLF -> LF) is applied ONLY
// to the extracted fence text, and only to help `JSON.parse` — never to the
// body bytes actually sent back. This is deliberate: normalizing the whole
// body before slicing would silently rewrite every `\r\n` outside the fence
// too (the human-readable table and prose) on every write. After every
// write, the note is re-fetched and two things are checked, not one: its
// fence re-parses to an object DEEPLY EQUAL (key order is irrelevant --
// this compares parsed structures, not raw bytes) to the object this run
// intended to write, AND every byte outside the re-fetched fence is
// byte-IDENTICAL to the corresponding bytes in the body this run sent. A
// 200 response alone is never treated as evidence. Any mismatch in either
// check is a HARD STOP: the run reports the offending Task's iid and exits
// non-zero immediately, without touching any further Task.
//
// CREDENTIALS. Exactly the pattern `tooling/milestone-reconcile.sh`
// documents in its own header, ported to Node: `GITLAB_TOKEN` from the
// environment wins outright when set. When it is unset, this script
// resolves `<main-worktree-root>/.claude/secrets/gitlab/architect.pat`,
// falling back to `agent.pat` — the main-worktree root found via `git
// rev-parse --path-format=absolute --git-common-dir`, so a role dispatched
// into a linked worktree needs no PAT file copied into it
// (`field-notes.md` §7) — and ONLY when `--host` names the exact same
// GitLab instance as this checkout's own `origin` remote (scheme +
// host[:port], userinfo stripped — the identical `host_of()` identity rule
// `milestone-reconcile.sh`/`sync-instructions.sh` both use): a PAT belongs
// to exactly one instance, and reading one off disk to send at an arbitrary
// `--host` argument would leak a this-instance-only credential to a host it
// was never scoped for. The token is sent ONLY as a `PRIVATE-TOKEN` request
// header, built inside this Node process — it is never accepted as a CLI
// argument, never placed on any command line, and never printed, logged,
// or written to the `--log` file.
//
// Node built-ins only (`node:http`/`node:https`, `node:fs`, `node:path`,
// `node:child_process` for the one local, no-network `git rev-parse` call).
// No npm dependency, no `package.json` change. Runs on Windows.
//
// Exit codes: 0 clean (including a clean dry run under either PRUNE or
// REPAIR, a clean --check -- baseline-filtered by default, #454 -- a clean
// --dump-baseline, a clean --audit-crlf, or a --repair run that finds
// nothing to decode, or finds only UNREPAIRED items -- those are reported,
// never a failure, #461); 1 a per-Task processing error occurred
// (ambiguous/unparseable report, a write-verify mismatch, a --baseline file
// that exists but does not parse as the documented shape (#454 -- caught by
// the same top-level handler as any other runtime error, never treated as a
// usage error: it depends on file content read after argument parsing, not
// on the arguments themselves), or -- for --check -- at least one report
// carrying, beyond whatever the baseline already accepts (all of it, under
// --full), a key its own schema level does not define, or at least one
// schema-shape anomaly including a type-mismatch, #453) -- except a
// write-verify mismatch is itself a hard stop, see above; 2 usage error
// (bad/missing flags, --check combined with --write, --dump-baseline
// combined with --write/--check/--audit-crlf, --repair combined with
// --check/--dump-baseline/--audit-crlf, --clear-dispatch-tokens/--fill-
// decided-model/--remove-decided-key combined with any of the above or
// given without a non-empty --entries, --remove-decided-key given without
// --key or with a --key outside SCOPED_DECIDED_REMOVE_KEYS, --help).
//
// Classified architect-only, Task #547 -- narrowed from agent-facing (Task
// #445): this is a WRITE-capable report-maintenance tool (task-close.md)
// and must run only from the Architect's own interactive, main-checkout
// session, never from a dispatched sub-session's isolated worktree; carries
// the same architect.pat/agent.pat resolution as the release-checklist
// scripts; not wired into any CI job. See
// docs/decisions/tooling-execution-contexts.md.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');

const REPORT_SCHEMA = 'kekrop-task-report/1';
// This script ships as a sibling of mcp-gitlab/ both in this repository's
// own tooling/ and in a consumer's vendored .claude/tooling/ -- the same
// relative layout either way, so this require resolves the same way in
// both. #488: this replaces a private `fs.readFileSync` + `JSON.parse` of
// the shipped schema file (this script's own second, independent reader of
// the same document, alongside the one `schema-validate.cjs` already used on
// the write path) with the SAME already-loaded, already-`assertSchemaSupported`-
// checked schema object the MCP server's own `persistReport` chokepoint
// validates every report write against -- one schema interpretation, not two
// that could quietly drift apart.
const { BASE_SCHEMA } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema-store.cjs'));
// Unlike the schema file above (this script's own portable companion,
// shipped inside the SAME vendored `tooling` layer this script itself is
// part of), the baseline is PROJECT-OWNED DATA -- one project's own record
// of which drift it has deliberately accepted, meaningless to any other
// project a consumer runs this same vendored script against. It therefore
// defaults to a bare, CWD-relative name (exactly like `--log`'s own
// default, "repo root, relative to the current working directory"), never
// an `__dirname`-relative path next to the script itself: this script sits
// inside a vendored layer (a layer's own sync sweeps every tracked file
// under the layer directory this script lives in, no per-file exclusion
// list exists), so a baseline living beside it would ship THIS project's
// own accepted-legacy Task numbers into every consumer's checkout at the
// next re-vendor. A baseline is project-owned data, not portable tooling,
// and defaults accordingly. See "THE BASELINE" below.
const DEFAULT_BASELINE_FILE = 'report-schema-normalize.baseline.json';
const DEFAULT_LOG_FILE = 'report-schema-normalize.log.json';
const DEFAULT_REPAIR_LOG_FILE = 'report-schema-normalize.repair.log.json';
const DEFAULT_CLEAR_LOG_FILE = 'report-schema-normalize.clear.log.json';
const DEFAULT_LEGACY_FENCE_LOG_FILE = 'report-schema-normalize.legacy-fence.log.json';
const DEFAULT_FILL_DECIDED_MODEL_LOG_FILE = 'report-schema-normalize.fill-decided-model.log.json';
const DEFAULT_REMOVE_DECIDED_KEY_LOG_FILE = 'report-schema-normalize.remove-decided-key.log.json';

/**
 * The shared default location for EVERY `--*-log` flag below that the
 * caller leaves unset (Task #533, `core/field-notes.md` §13, Task #529) —
 * a FRESH directory OUTSIDE the repository working tree, never a plain
 * repo-root-relative filename. Same `os.tmpdir()` + `fs.mkdtempSync` idiom
 * `tooling/backfill-dispatch-tokens.cjs`, `tooling/detect-timing-closed-
 * drop.cjs` (#531) and `tooling/apply-token-split-averages.cjs`/
 * `tooling/measure-shadowed-report-notes.cjs`/`tooling/remine-report-
 * fields.cjs` (#532) already use. Memoized so every default this ONE run
 * resolves lands in the SAME scratch directory (mirroring
 * `apply-token-split-averages.cjs`'s own `scratchDir()`), even though in
 * practice at most one `--*-log` flag is ever read per invocation (every
 * mode above is mutually exclusive with every other). Deliberately
 * DISTINCT from `--baseline`'s own default (`DEFAULT_BASELINE_FILE`,
 * "repo root, relative to cwd") — that one is genuinely project-owned,
 * checked-in acceptance data (see its own header above), never a one-off
 * scratch dump; nothing about that default changes here.
 */
let scratchDirCache = null;
function scratchDir() {
  if (!scratchDirCache) {
    scratchDirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'report-schema-normalize-'));
  }
  return scratchDirCache;
}
const FENCE_RE = /```json\r?\n([\s\S]*?)\r?\n```/;
const GIT_COMMON_DIR_TIMEOUT_MS = 5000;
const TIMESTAMP_KEYS = new Set(['started', 'ended', 'created', 'closed']);

// ---------------------------------------------------------------------
// THE REPAIR MODE (--repair, Task #461) -- see this file's own header,
// "THE REPAIR MODE", for the full contract. Two fixed, closed vocabularies,
// never a generic schema-driven walk: this is deliberately NOT
// pruneUnknownKeys with a different action, because a schema-driven walk
// would have to guess how to generalize to any future drifted field, which
// is exactly the falsification this Task refuses to introduce. Every
// decode here is an exact, enumerated lookup -- an input outside the table
// is left alone, never coerced toward "the nearest bucket".
// ---------------------------------------------------------------------

// The CURRENT model-family enum (policy.cjs's own MODEL_FAMILIES, mirrored
// here rather than required from tooling/mcp-gitlab/policy.cjs -- this
// script has no dependency on the mcp-gitlab server today, and Node's own
// require() caching makes a fresh, deliberate copy safer than a live
// cross-module import for a list this small and this stable; see
// docs/decisions/dispatch-model-kind-legacy-decode.md).
const MODEL_FAMILY_NAMES = new Set(['sonnet', 'opus', 'haiku', 'fable']);
// Named NO specific family at all -- a group-wide dispatch-time default,
// never a family of its own -- so the honest decode is `family: null`,
// never a guessed name.
const MODEL_FAMILY_UNKNOWN_VALUES = new Set(['default', 'inherit']);

/**
 * Decodes ONE dispatch entry's `model` field. Returns:
 *   - `{changed: false}` when `model` is already `{family,id}`-shaped (or
 *     any other non-null object/array) -- nothing for this closed-vocabulary
 *     decode to do, and NOT a defect: an already-migrated model object is
 *     the ordinary, ever-more-common case -- never reported.
 *   - `{changed: true, value: {family, id: null}}` for a recognized family
 *     name -- the family survives exactly; `id` was never recorded in the
 *     legacy shape and is NEVER invented.
 *   - `{changed: true, value: {family: null, id: null}}` for
 *     `"default"`/`"inherit"` -- honestly unknown on both axes.
 *   - `{changed: false, unrecognized: true, reason}` for any OTHER string,
 *     OR for `model === null` -- never observed as a bare-string legacy
 *     shape in this project's own corpus as of Task #461, or (the `null`
 *     case, Task #495, real iid #14) genuinely schema-invalid with no
 *     legacy family name recorded to recover. UNLIKE the already-object
 *     case above, this IS a deliberate decline this mode's own caller must
 *     surface, exactly the way an unrecognized string always has -- see
 *     this file's own header, "THE REPAIR MODE", and Task #495 (closing the
 *     gap Task #491's own review round found: `model === null` used to fall
 *     into the SAME silent `{changed: false}` bucket as an already-decoded
 *     object, so a --repair re-run reported these reports as fully clean
 *     while they stayed schema-invalid).
 */
function repairModelField(model) {
  if (typeof model === 'string') {
    if (MODEL_FAMILY_NAMES.has(model)) return { changed: true, value: { family: model, id: null } };
    if (MODEL_FAMILY_UNKNOWN_VALUES.has(model)) return { changed: true, value: { family: null, id: null } };
    return {
      changed: false,
      unrecognized: true,
      reason: `unrecognized legacy model string "${model}" -- not in the closed decode vocabulary (sonnet/opus/haiku/fable/default/inherit)`,
    };
  }
  if (model === null) {
    return {
      changed: false,
      unrecognized: true,
      reason: 'model is null -- no legacy family name recorded to recover; inventing one would falsify the record',
    };
  }
  // Already {family,id}-shaped (or any other non-null object/array) --
  // nothing to decode, and not a defect either.
  return { changed: false };
}

// Five now-retired dispatch-kind synonyms that pass THE RULE this file's
// own header states under "THE REPAIR MODE" (own morphology carries an
// explicit again-or-prior marker, OR a real corroborated record in this
// corpus confirms non-first-dispatch usage) -- decode to "rework" because
// none of them could name a Task's first dispatch, so mapping every one of
// them to "rework" loses no information the original word actually
// carried. "resume"/"verify"/"fix" are handled separately, by
// `repairKindFieldPositional` below (agent-core Task #500's own follow-up
// ruling for "resume"/"verify": the Architect's own ruling was that
// decision #16 asks for something this value-only function structurally
// cannot see. Task #519's own follow-up ruling, 2026-09-05, extends the
// identical positional answer to "fix" -- the morphological objection this
// file's own header states for "fix" (MR !499 review round 1: a kind::bug
// Task's very first dispatch is routinely, literally "fix the bug", no
// re-/prior-object marker of its own) is correct on its own terms and is
// not disputed; it simply never needed the word to answer either. See that
// function's own header for the full account of both). No further retired
// value is excluded here with no decision naming it: every one of the
// eight out-of-enum values Issue #459 found group-wide is now either a
// decided value-only synonym above, or decoded positionally below.
const KIND_REWORK_SYNONYMS = new Set(['recheck', 'qa-rework', 'followup', 'verify-fix', 'reverify']);

/**
 * Decodes ONE dispatch entry's `kind` field, VALUE ONLY -- never consulted
 * for `"resume"`/`"verify"`/`"fix"` any more (see `repairKindFieldPositional`
 * below, checked FIRST by `repairDispatches`); this function's own
 * treatment of those three strings stays exactly as shipped so it remains
 * correct when called in isolation (e.g. by a test), it simply never gets
 * the chance to run for them in the ordinary `--repair` pipeline. Returns:
 *   - `{changed: false}` when `kind` is already `"initial"`/`"rework"` --
 *     nothing to do, never reported.
 *   - `{changed: true, value: 'rework'}` for one of the five synonyms
 *     above.
 *   - `{changed: false, unrecognized: true, reason}` for `"resume"`,
 *     `"fix"`, `"verify"`, any other out-of-enum STRING, or `kind === null`
 *     -- left completely untouched and reported under UNREPAIRED. The
 *     `null` leg mirrors `repairModelField`'s own Task #495 fix: `kind` is a
 *     required, string-typed, two-value enum in the schema, so `null` is
 *     genuinely invalid here too -- there is no "already a different,
 *     legitimate shape" bucket for `kind` the way an already-`{family,id}`
 *     model object is for `repairModelField`, since the schema never allows
 *     `kind` to be anything but one of the two enum strings.
 *   - `{changed: false}` for any OTHER non-string shape (the key missing
 *     entirely, a number, ...) -- deliberately OUT OF SCOPE for this narrow
 *     rule and left unreported here: a missing required key is PRUNE's own
 *     `missing-required` anomaly, never something --repair's closed
 *     vocabulary decodes or declines on its own account.
 */
function repairKindField(kind) {
  if (kind === 'initial' || kind === 'rework') return { changed: false };
  if (typeof kind === 'string') {
    if (KIND_REWORK_SYNONYMS.has(kind)) return { changed: true, value: 'rework' };
    return {
      changed: false,
      unrecognized: true,
      reason: `unrecognized legacy kind string "${kind}" -- not in the closed decode vocabulary`,
    };
  }
  if (kind === null) {
    return { changed: false, unrecognized: true, reason: 'kind is null -- no value to classify as initial or rework' };
  }
  return { changed: false };
}

/**
 * Decodes `"resume"`/`"verify"`/`"fix"` (agent-core Task #500's own
 * follow-up ruling on decision #16 of Task #481's class table, for
 * `"resume"`/`"verify"`; Task #519's own follow-up ruling, 2026-09-05,
 * extends the identical rule to `"fix"`) -- the three dispatch-kind
 * strings `repairKindField` above deliberately excludes, because its own
 * value-only signature cannot see what decision #16/#519 actually ask for:
 * POSITION, not morphology. `repairKindField`'s objection stands on its own
 * terms for all three (the WORD "resume"/"verify"/"fix" alone never says
 * whether an entry is a Task's first dispatch) -- neither ruling disputes
 * that objection, both simply never need the word to answer, because they
 * ask the report's OWN dispatches[] array instead:
 *
 *   - `"resume"` -> always `"rework"`. The schema's own `kind` enum is
 *     binary (`"initial"`/`"rework"`), and a resume is, by definition,
 *     never a Task's first dispatch -- "which round was interrupted" is
 *     unknown, but that is the round NUMBER, a fact this two-value enum
 *     never records at all, not the fact of being a repeat.
 *   - `"verify"`/`"fix"` -> `"initial"` when this is the FIRST entry for
 *     `role` (in array order) anywhere in `dispatches`; `"rework"`
 *     otherwise. Reading "first entry for this role" straight off the
 *     report's own `dispatches[]` is exactly the evidence `repairKindField`
 *     never had access to (a single `kind` string, nothing else) -- it is
 *     not a new inference on top of the record, it already sits in the
 *     record. Both strings share the identical rule because neither one's
 *     own morphological objection ever depended on WHICH of the two words
 *     was used -- only on the word never encoding a round number.
 *   - Every OTHER `kind` value (already `"initial"`/`"rework"`, one of the
 *     five morphological synonyms, any other unrecognized string, `null`,
 *     or a non-string) is untouched here: `{changed: false}`, leaving
 *     `repairDispatches` to fall through to `repairKindField`'s own
 *     value-only rule for it.
 *
 * `index`/`dispatches`/`role` are read-only: this function returns a
 * decision, never mutates the array or any entry in it.
 */
function repairKindFieldPositional(kind, index, dispatches, role) {
  if (kind === 'resume') return { changed: true, value: 'rework' };
  if (kind === 'verify' || kind === 'fix') {
    const list = Array.isArray(dispatches) ? dispatches : [];
    const isFirstForRole = !list
      .slice(0, index)
      .some((e) => e && typeof e === 'object' && !Array.isArray(e) && e.role === role);
    return { changed: true, value: isFirstForRole ? 'initial' : 'rework' };
  }
  return { changed: false };
}

// The decided-BY-NAME unrecognized dispatch-entry key(s) `--repair` removes
// UNCONDITIONALLY, wherever the key name is found -- agent-core Task #500's
// own follow-up ruling on decision #9 of Task #481's class table
// ("dispatches[].note" only) plus agent-core Task #507's own follow-up
// ruling on decision #3 of the #503 residual table
// (docs/group-report-final-residual.md §5): `round` (18 occurrences,
// agent-core) is now ALSO decided -- safe to discard, carrying nothing
// anyone wants preserved in another form -- scoped to these two key names,
// never the generic schema-driven prune walk (which would ALSO remove
// every OTHER still-undecided key on the same entries; see
// docs/group-report-form-repair-run.md for the full account of why a
// blanket sweep was deliberately never run here). A CLOSED, named list,
// exactly like BY_SEVERITY_FOLD_KEYS/PIPELINE_KIND_MAP above -- adding a
// further decided key name is a decision for a future Task, never an
// inference this rule makes on its own.
//
// `aborted` is DELIBERATELY NOT on this list, even though decision #10 of
// the same #503 table also named it "safe to discard" -- agent-core Task
// #507's own rework r1, correcting the FIRST version of this Task, which
// had put it here. The decision was taken against a count of ONE
// (`dashboard` #50, value the plain boolean `true`), the only occurrence
// visible at decision time; a SECOND, unrelated occurrence
// (`agent-core` #60, `dispatches[3].aborted`, value a human-written prose
// incident note: "parked by user before any action; re-dispatch reviewer
// verification on resume") was masked behind that same report's own
// `dispatches[].model: null` gap and surfaced only once THIS Task's OTHER
// half (the null-model fill) unmasked it -- after the decision had already
// been made. Unlike `note`/`round` (structural leftovers of an older form,
// carrying no content of their own -- there is nothing a decision could
// possibly leave un-reviewed by naming the key alone), `aborted` can carry
// meaningful per-instance prose, so "this key name is safe to discard"
// is not a fact this tool may infer from one counted occurrence: it would
// silently apply the SAME decision to #60's materially different value the
// next time anyone runs an unscoped `--repair --write`, the exact
// substitution-of-one-decided-fact-for-another this whole class of Task
// exists to prevent (`manifesto.md` §3). `aborted` is removed instead
// through `--remove-decided-key`, below, which requires the caller to name
// the EXACT `(task, seq)` pair(s) the decision actually covers -- see "THE
// REMOVE-DECIDED-KEY MODE" further down.
const DISPATCH_ENTRY_DECIDED_REMOVE_KEYS = ['note', 'round'];

/**
 * Removes any of `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` actually present on
 * ONE dispatch entry. Returns `{changed: false}` when none of them is an
 * own key of `entry` (the ordinary case -- nothing to do), or
 * `{changed: true, value, removed}` — `value` a shallow copy of `entry`
 * with only the decided key(s) deleted, `removed` the flat list of
 * `{key, value}` pairs actually removed (the value each key held, for the
 * change log). Never touches any OTHER key `pruneUnknownKeys`' own generic
 * walk would also flag — this rule only ever looks at the one name (or
 * names) a decision actually covers.
 */
function repairRemoveDecidedDispatchKeys(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return { changed: false };
  const removed = [];
  for (const key of DISPATCH_ENTRY_DECIDED_REMOVE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(entry, key)) removed.push({ key, value: entry[key] });
  }
  if (removed.length === 0) return { changed: false };
  const value = Object.assign({}, entry);
  for (const r of removed) delete value[r.key];
  return { changed: true, value, removed };
}

// The decided-BY-NAME unrecognized TOP-LEVEL report key(s) `--repair`
// removes -- agent-core Task #507's own ruling on decision #11 of the #503
// residual table (docs/group-report-final-residual.md §5): "verify" (1
// occurrence, agent-core, iid 6) -- safe to discard, the same "carries
// nothing anyone wants preserved in another form" judgment already applied
// to `note`/`round` above, applied one level up -- `verify` is a
// structural leftover exactly like those two, never observed to carry
// per-instance content, unlike `aborted` (see the long comment above
// `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS`). A CLOSED, single-name list,
// exactly like `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` -- adding a further
// decided top-level key name is a decision for a future Task, never an
// inference this rule makes on its own.
const TOP_LEVEL_DECIDED_REMOVE_KEYS = ['verify'];

/**
 * Removes any of `TOP_LEVEL_DECIDED_REMOVE_KEYS` actually present on the
 * report's OWN top level. Same shape as `repairRemoveDecidedDispatchKeys`
 * above, applied one level up (a report is a plain object, never an array,
 * so no per-entry loop is needed here). Returns `{changed: false}` when
 * none of them is an own key of `report`, or `{changed: true, value,
 * removed}` -- `value` a shallow copy of `report` with only the decided
 * key(s) deleted, `removed` the flat list of `{key, value}` pairs actually
 * removed.
 */
function repairRemoveDecidedTopLevelKeys(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) return { changed: false };
  const removed = [];
  for (const key of TOP_LEVEL_DECIDED_REMOVE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(report, key)) removed.push({ key, value: report[key] });
  }
  if (removed.length === 0) return { changed: false };
  const value = Object.assign({}, report);
  for (const r of removed) delete value[r.key];
  return { changed: true, value, removed };
}

/**
 * Applies `repairModelField`/`repairKindFieldPositional`-then-
 * `repairKindField` across one report object's
 * own `dispatches[]` array, returning a NEW array (entries that changed are
 * shallow copies with only the changed field(s) replaced; untouched entries
 * are the SAME reference, never copied for no reason) plus the flat list of
 * `{path, from, to}` changes actually made (or, in dry-run, that WOULD be
 * made -- this function performs no I/O and does not know about --write)
 * and the flat list of `{path, value, reason}` items left alone because no
 * entry in either closed vocabulary above matched, OR the value was
 * genuinely schema-invalid with nothing recoverable to decode from it (Task
 * #495) -- `reason` names, in prose, exactly why. Never mutates `dispatches`
 * or any of its entries in place.
 */
function repairDispatches(dispatches) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  const changes = [];
  const unrepaired = [];
  const repaired = list.map((entry, i) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    const patch = {};

    const modelResult = repairModelField(entry.model);
    if (modelResult.changed) {
      patch.model = modelResult.value;
      changes.push({ path: `dispatches[${i}].model`, from: entry.model, to: modelResult.value });
    } else if (modelResult.unrecognized) {
      unrepaired.push({ path: `dispatches[${i}].model`, value: entry.model, reason: modelResult.reason });
    }

    // Position-aware rule FIRST (decision #16's own "resume"/"verify"
    // cases -- Task #500's follow-up ruling), falling through to the
    // value-only rule for every other kind value; see
    // `repairKindFieldPositional`'s own header for why the two are split
    // this way rather than merged into one function.
    const positionalResult = repairKindFieldPositional(entry.kind, i, list, entry.role);
    const kindResult = positionalResult.changed ? positionalResult : repairKindField(entry.kind);
    if (kindResult.changed) {
      patch.kind = kindResult.value;
      changes.push({ path: `dispatches[${i}].kind`, from: entry.kind, to: kindResult.value });
    } else if (kindResult.unrecognized) {
      unrepaired.push({ path: `dispatches[${i}].kind`, value: entry.kind, reason: kindResult.reason });
    }

    // Decided-by-name key removal (decision #9) -- deletes a key, which
    // `Object.assign({}, entry, patch)` below could never do (assign only
    // ever ADDS/overwrites a key, never removes one) -- so this becomes
    // the new BASE the model/kind patch above is applied on top of,
    // instead of `entry` itself.
    const removeResult = repairRemoveDecidedDispatchKeys(entry);
    if (removeResult.changed) {
      for (const r of removeResult.removed) {
        changes.push({ path: `dispatches[${i}].${r.key}`, from: r.value, to: undefined });
      }
    }
    const base = removeResult.changed ? removeResult.value : entry;

    return Object.keys(patch).length > 0 ? Object.assign({}, base, patch) : base;
  });
  return { dispatches: repaired, changes, unrepaired };
}

// ---------------------------------------------------------------------
// THE REPAIR MODE — TOP-LEVEL/NESTED-FIELD DECODE (agent-core Task #491,
// closing Task #480's part 1). Three further CLOSED-VOCABULARY decode rules,
// added to the SAME --repair mode above rather than a second script (Task
// #491's own instruction) — the decision table from Task #481's comments of
// 2026-09-04 (parts 1-3) IS the vocabulary, exactly as narrow and
// exactly as enumerated as `repairModelField`/`repairKindField` already are:
//
//   - `qa` key ABSENT from the report (never present-but-something-else):
//     add `qa: null` — the schema's own completeness profile requires the
//     key to be PRESENT, and `null` is the honest value for a Task that
//     never dispatched a `qa` role at all (the schema's own `qa` field
//     description: an unmeasured entry here is legitimately absent, never a
//     guessed round). Decision #7.
//   - `code.tests_added`/`code.loc_added`/`code.loc_removed` held as `null`
//     on a PRESENT `code` object: replaced with `0` — the schema's own
//     `code` field description states the identical convention already,
//     verbatim: "An unmeasured count here (commits, files_changed,
//     loc_added, loc_removed, tests_added) is 0, never null." Decisions #13
//     (tests_added) and #14 (loc_added) name two of these three fields
//     explicitly; `loc_removed` is the SAME already-decided rule applied to
//     its own sibling field — never a fourth, separately-invented value —
//     included because `code` is corrected as one whole object and a report
//     carrying `loc_removed: null` alongside a named field cannot be written
//     back through this mode as "half-repaired, half-null" without
//     misrepresenting the very convention the decision cites.
//     `commits`/`files_changed` are DELIBERATELY EXCLUDED from this
//     auto-zero-fill, even though the schema names all five fields under the
//     identical convention and types both `"integer"` alone (no `"null"`
//     alternative) — see this file's own header, the paragraph starting "MR
//     !535's OWN REVIEW ROUND 2 FOUND A FURTHER PROBLEM", for the full
//     reasoning (agent-core Task #495, round 2; agent-core Task #487, commit
//     31db9f5): unlike the three secondary counters above, these are the
//     exact fields #487 already fought to keep an honest, unmeasurable `null`
//     from becoming a plausible-looking `0`. A `null` on either one is still
//     reported through `unrepaired`, with a reason — it is a defect exactly
//     as real as `dispatches[].model:null` — but `--write` never silently
//     fills it in; repairing it is a deliberate, per-case
//     `report_correct_mined_fields` call instead.
//   - `code.modules` held as `null` on a PRESENT `code` object: replaced
//     with `[]` (an empty array) — the schema's own `modules` field is
//     array-typed, never nullable; "no module touched" is honestly `[]`,
//     never `null`. Decision #18.
//   - `review.rounds[].by_severity`: the three retired counters
//     `unspecified`/`untagged`/`observation`, wherever present, are FOLDED
//     into `major` (added to whatever `major` already holds, defaulting to
//     `0` when absent) and then removed — never simply deleted (that would
//     silently drop a real finding count the report always intended to
//     carry as a severity-tagged one), and never redistributed to `minor`
//     or dropped as noise. Decisions #19-21 (`unspecified`/`untagged`/
//     `observation` respectively) — the SAME fold rule for all three,
//     stated once here rather than three near-identical functions.
//
// `qa`/`code` sit at the report's own top level; `review` is corrected as a
// whole object the same way `code` is. None of these three rules ever
// touches `dispatches[]` — that stays `repairModelField`/`repairKindField`'s
// own, unchanged, closed vocabulary above.
// ---------------------------------------------------------------------

/**
 * Decodes the report's own top-level `qa` PRESENCE (never its value once
 * present — a `qa` key already present, holding ANY value including `null`,
 * is a different, unrelated state this rule never touches). Returns
 * `{changed: false}` when `qa` is already an own key of `report` (nothing
 * to do), or `{changed: true, value: null}` when it is absent — decision
 * #7's own "add qa: null" rule, never a guessed round/count.
 */
function repairMissingQa(report) {
  if (report && typeof report === 'object' && Object.prototype.hasOwnProperty.call(report, 'qa')) {
    return { changed: false };
  }
  return { changed: true, value: null };
}

/**
 * Decodes the report's own top-level `review` PRESENCE — the exact same
 * shape as `repairMissingQa` above, applied to `review` instead of `qa`
 * (agent-core Task #500, decision #17 of Task #481's own class table:
 * "add `review: null`, same reasoning" as #7's `qa: null`). Returns
 * `{changed: false}` when `review` is already an own key of `report`
 * (nothing to do, whatever its value), or `{changed: true, value: null}`
 * when the key itself is absent.
 */
function repairMissingReview(report) {
  if (report && typeof report === 'object' && Object.prototype.hasOwnProperty.call(report, 'review')) {
    return { changed: false };
  }
  return { changed: true, value: null };
}

// The only bad `pipelines[].kind` value this decode vocabulary recognizes
// -- agent-core Task #500, decision #10 of Task #481's own class table:
// "the only bad value observed is `master`, a default-branch pipeline
// recorded by branch name instead of by kind: `master` -> `branch`". A
// CLOSED map, exactly like BY_SEVERITY_FOLD_KEYS above -- any OTHER
// out-of-enum value (the schema's own enum is `["branch","mr"]`) is left
// untouched and reported through `unrepaired`, never guessed at.
const PIPELINE_KIND_MAP = { master: 'branch' };

/**
 * Decodes a report's own `pipelines[]` array: any entry whose `kind` is a
 * key of `PIPELINE_KIND_MAP` is rewritten to that value; any entry whose
 * `kind` is present but neither already schema-valid (`branch`/`mr`) nor a
 * key of that map is reported, per entry, through `unrepaired`. Returns
 * `{changed: false}` when `pipelines` is not an array (nothing this rule
 * can safely touch — a `null`/missing `pipelines` is a different,
 * unrelated gap this rule never invents a fix for) or when no entry needed
 * decoding. Mirrors `repairDispatches`'s own per-entry shape (never a
 * whole-array replace when only one entry changed).
 */
function repairPipelineKind(pipelines) {
  if (!Array.isArray(pipelines)) return { changed: false, unrepaired: [] };
  const changes = [];
  const unrepaired = [];
  const repaired = pipelines.map((entry, i) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    const kind = entry.kind;
    if (kind === 'branch' || kind === 'mr' || kind === undefined) return entry;
    if (Object.prototype.hasOwnProperty.call(PIPELINE_KIND_MAP, kind)) {
      const to = PIPELINE_KIND_MAP[kind];
      changes.push({ path: `pipelines[${i}].kind`, from: kind, to });
      return Object.assign({}, entry, { kind: to });
    }
    unrepaired.push({
      path: `pipelines[${i}].kind`,
      value: kind,
      reason: `unrecognized pipelines[].kind "${kind}" -- not in the closed decode vocabulary (master->branch only)`,
    });
    return entry;
  });
  if (changes.length === 0) return { changed: false, unrepaired };
  return { changed: true, value: repaired, changes, unrepaired };
}

// The three retired by_severity counters this rule folds into `major` --
// decisions #19 (unspecified), #20 (untagged), #21 (observation). A CLOSED
// list, never "any key `pruneUnknownKeys` would otherwise remove" -- adding
// a fourth retired counter name here is a decision for a future Task, not
// an inference this function makes on its own.
const BY_SEVERITY_FOLD_KEYS = ['unspecified', 'untagged', 'observation'];

/**
 * Decodes ONE `review.rounds[]` entry's own `by_severity` object: folds
 * whichever of `BY_SEVERITY_FOLD_KEYS` are present into `major` (added to
 * `major`'s own current value, defaulting to `0` when `major` itself is
 * absent -- never invented beyond that arithmetic) and removes them.
 * Returns:
 *   - `{changed: false}` when `bySeverity` is `undefined` (the round simply
 *     carries no `by_severity` at all -- schema-legit, nothing to look at)
 *     OR is already a well-formed object carrying none of the three retired
 *     keys (nothing to fold) -- never reported either way.
 *   - `{changed: true, value, folded}` — `value` the corrected object (a
 *     shallow copy; `bySeverity` itself is never mutated in place), `folded`
 *     the flat list of `{key, amount}` actually folded in, for the caller's
 *     own change log.
 *   - `{changed: false, unrecognized: true, reason}` when `bySeverity` is
 *     PRESENT but genuinely schema-invalid -- `null`, or any other non-array
 *     object shape (Task #495, real iid #14: BOTH of that report's own
 *     `review.rounds[]` entries carry `by_severity: null`). The schema's own
 *     `by_severity` type is `"object"` alone, with no `"null"` alternative —
 *     the identical shape `repairModelField`'s own `null` case fixes, so it
 *     gets the identical treatment: distinguished from "absent, nothing to
 *     look at" and surfaced through `unrepaired`, never silently folded into
 *     the SAME bucket as "already fine".
 */
function repairBySeverityFold(bySeverity) {
  if (bySeverity === undefined) return { changed: false };
  if (bySeverity === null || typeof bySeverity !== 'object' || Array.isArray(bySeverity)) {
    return {
      changed: false,
      unrecognized: true,
      reason:
        bySeverity === null
          ? 'by_severity is null -- schema requires an object; nothing here can safely reconstruct blocker/critical/major/minor'
          : `by_severity is neither an object nor null (got ${JSON.stringify(bySeverity)}) -- nothing here can safely reconstruct blocker/critical/major/minor`,
    };
  }
  const present = BY_SEVERITY_FOLD_KEYS.filter((k) => Object.prototype.hasOwnProperty.call(bySeverity, k));
  if (present.length === 0) return { changed: false };

  const folded = present.map((k) => ({ key: k, amount: bySeverity[k] }));
  const addend = present.reduce((sum, k) => sum + (typeof bySeverity[k] === 'number' ? bySeverity[k] : 0), 0);
  const currentMajor = typeof bySeverity.major === 'number' ? bySeverity.major : 0;

  const value = {};
  for (const key of Object.keys(bySeverity)) {
    if (present.includes(key)) continue; // deliberately dropped -- folded, not carried across
    value[key] = key === 'major' ? currentMajor + addend : bySeverity[key];
  }
  if (!Object.prototype.hasOwnProperty.call(bySeverity, 'major')) {
    value.major = currentMajor + addend;
  }
  return { changed: true, value, folded };
}

/**
 * Applies `repairBySeverityFold` across every `review.rounds[]` entry.
 * Returns `{changed, value, changes, unrepaired}` always (never a bare
 * `{changed: false}` any more, Task #495 — the caller needs `unrepaired`
 * whether or not anything was actually foldable): `changed` is `false` when
 * `review` is absent/`null`, has no `rounds` array, or no round's
 * `by_severity` carried anything to fold; `value` (only meaningful when
 * `changed`) is a corrected copy of the WHOLE `review` object (only the
 * touched round entries are shallow copies; an untouched round is the SAME
 * reference); `changes` the flat list of `{path, from, to}` entries for the
 * caller's own log, one per folded key (e.g.
 * `review.rounds[0].by_severity.unspecified`); `unrepaired` the flat list of
 * `{path, value, reason}` entries for a round whose `by_severity` was
 * PRESENT but genuinely undecodable (Task #495's own `by_severity: null`
 * case) — always present, possibly empty, exactly like
 * `repairDispatches`'s own `unrepaired`.
 */
function repairReviewBySeverity(review) {
  if (review === null || typeof review !== 'object' || Array.isArray(review) || !Array.isArray(review.rounds)) {
    return { changed: false, unrepaired: [] };
  }
  const changes = [];
  const unrepaired = [];
  let anyChanged = false;
  const rounds = review.rounds.map((round, i) => {
    if (round === null || typeof round !== 'object') return round;
    const result = repairBySeverityFold(round.by_severity);
    if (result.changed) {
      anyChanged = true;
      for (const f of result.folded) {
        changes.push({
          path: `review.rounds[${i}].by_severity.${f.key}`,
          from: f.amount,
          to: undefined, // removed, folded into major -- never a straight rename
        });
      }
      return Object.assign({}, round, { by_severity: result.value });
    }
    if (result.unrecognized) {
      unrepaired.push({ path: `review.rounds[${i}].by_severity`, value: round.by_severity, reason: result.reason });
    }
    return round;
  });
  if (!anyChanged) return { changed: false, unrepaired };
  return { changed: true, value: Object.assign({}, review, { rounds }), changes, unrepaired };
}

/**
 * Decodes a PRESENT `code` object's own unmeasured-count fields (see this
 * section's own header for the schema-canonical "unmeasured is 0, never
 * null" convention and the `modules: null -> []` array-typing rule). The
 * schema's own `code` field description names FIVE fields under that
 * convention -- `commits, files_changed, loc_added, loc_removed,
 * tests_added` -- every one of them typed `"integer"` alone, no `"null"`
 * alternative, exactly like `model`'s own type -- but this function
 * DELIBERATELY does NOT auto-zero-fill all five: see this file's own header,
 * the "MR !535's OWN REVIEW ROUND 2" paragraph, and
 * `CODE_UNMEASURED_ZERO_FIELDS`'s own comment just below, for why
 * `commits`/`files_changed` are excluded (agent-core Task #495 round 2;
 * agent-core Task #487, commit 31db9f5) while `tests_added`/`loc_added`/
 * `loc_removed` keep the auto-fill.
 * Returns:
 *   - `{changed: false}` when `code` is `null` (a legitimately DIFFERENT,
 *     schema-VALID state — "no code produced at all", the schema's own
 *     `code` type is `["object", "null"]` — this rule never touches it) or
 *     `undefined` (the key entirely absent, the identical "nothing recorded
 *     here" fact for an older report), or already carries no `null` among
 *     any field it knows (zero-fillable or log-only alike).
 *   - `{changed: true, value, changes[, unrepaired]}` when at least one
 *     zero-fillable field (`tests_added`/`loc_added`/`loc_removed`/
 *     `modules`) was `null` — `value` a shallow copy of `code` with only
 *     those `null` fields replaced, `changes` the flat list of `{field,
 *     from, to}` entries actually applied. `unrepaired` is present (a flat
 *     list of `{field, reason}`) only when `commits` and/or `files_changed`
 *     was ALSO `null` on the same object — logged, never auto-filled,
 *     alongside whatever else on the same `code` object WAS repaired.
 *   - `{changed: false, unrepaired}` when NO zero-fillable field was `null`
 *     but `commits`/`files_changed` was — nothing to write, but the decline
 *     still needs recording, exactly like a `code` that fails the shape
 *     check below.
 *   - `{changed: false, unrepaired: [{field: 'code', reason}]}` when `code`
 *     is PRESENT but is neither `null` nor an object (Task #495: unobserved
 *     in this project's own corpus as of this Task, per
 *     `docs/report-schema-drift-classes.md` §5.6, but the same masked-
 *     refusal shape `model`/`kind`/`by_severity` were all fixed for — a
 *     value here that is neither the schema-valid `null` nor a decodable
 *     object must never fall into the SAME silent bucket as "nothing to
 *     do").
 */
// Auto-zero-filled by `--write` -- secondary counters (a test count, an LOC
// delta), every null instance of which in this project's own corpus is a
// known, studied Cohort A bulk-backfill artifact (docs/report-schema-drift-
// classes.md §5.6). `modules` (array-typed, `null -> []`) is handled
// separately below, alongside these three, since `code` is corrected as one
// whole object.
const CODE_UNMEASURED_ZERO_FIELDS = ['tests_added', 'loc_added', 'loc_removed'];
// LOGGED but NEVER auto-zero-filled -- the schema names these two under the
// identical "unmeasured is 0, never null" convention above, and types them
// the same way (`"integer"` alone, no `"null"` alternative), but they are
// the exact fields agent-core Task #487 (commit 31db9f5) already fought to
// keep an honest "did not measure" from silently becoming a plausible
// "measured zero" -- see this file's own header for the full reasoning. A
// `null` here is reported through `unrepaired`, with a reason, exactly like
// `dispatches[].model`/`by_severity`; repairing it is a deliberate, per-case
// `report_correct_mined_fields` call, never this script's own initiative.
const CODE_UNMEASURED_LOG_ONLY_FIELDS = ['commits', 'files_changed'];

function repairCodeUnmeasuredFields(code) {
  // `null` is the schema-valid "no code produced at all" state; `undefined`
  // (the `code` key entirely absent from the report) is the identical
  // "nothing recorded here" fact for an older report predating this key --
  // neither is a defect this rule declines to fix, so neither is reported.
  if (code === null || code === undefined) return { changed: false };
  if (typeof code !== 'object' || Array.isArray(code)) {
    return {
      changed: false,
      unrepaired: [
        {
          field: 'code',
          reason: `code is neither null nor an object (got ${JSON.stringify(code)}) -- schema requires an object or null; nothing here can safely reconstruct commits/files_changed/loc_added/loc_removed/modules/tests_added`,
        },
      ],
    };
  }
  const changes = [];
  const unrepaired = [];
  const value = Object.assign({}, code);
  for (const field of CODE_UNMEASURED_ZERO_FIELDS) {
    if (value[field] === null) {
      changes.push({ field, from: null, to: 0 });
      value[field] = 0;
    }
  }
  if (value.modules === null) {
    changes.push({ field: 'modules', from: null, to: [] });
    value.modules = [];
  }
  for (const field of CODE_UNMEASURED_LOG_ONLY_FIELDS) {
    if (value[field] === null) {
      unrepaired.push({
        field,
        reason: `code.${field} is null -- schema types it "integer" alone (no "null" alternative), the same shape as tests_added/loc_added/loc_removed, but this field is deliberately excluded from the auto-zero-fill: a null here can mean "genuinely never measured" or "measurement failed" (e.g. a 404 diff after branch deletion), and writing a plausible-looking 0 would erase that distinction -- the same distinction report_finalize's own mining path already takes care to preserve. Reconstruct via report_correct_mined_fields with an explicit per-case reason instead.`,
      });
    }
  }
  if (changes.length === 0 && unrepaired.length === 0) return { changed: false };
  if (changes.length === 0) return { changed: false, unrepaired };
  return unrepaired.length > 0 ? { changed: true, value, changes, unrepaired } : { changed: true, value, changes };
}

/**
 * THE COMBINATOR — applies `repairDispatches` (unchanged) plus the three
 * new rules above across one WHOLE report object, in a single pass, so
 * `main()`'s `--repair` handler has ONE function to call rather than four.
 * Returns `{updatedObj, changes, unrepaired}` — `updatedObj` is `obj`
 * itself (the SAME reference) when nothing changed anywhere, or a shallow
 * copy with only the touched top-level keys (`dispatches`/`qa`/`code`/
 * `review`) replaced. Never mutates `obj` or any nested value in place.
 */
function repairReportFields(obj) {
  const changes = [];
  const unrepaired = [];
  const patch = {};

  // Top-level decided-key removal (decision #11, "verify") -- deletes a
  // key, which `Object.assign({}, obj, patch)` below could never do (assign
  // only ever ADDS/overwrites a key, never removes one) -- so this becomes
  // the new BASE every other field below is applied on top of, instead of
  // `obj` itself. Every OTHER read below still reads from `obj` directly
  // (unaffected: `verify`'s presence/absence never changes `dispatches`/
  // `qa`/`review`/`pipelines`/`code`), only the final assembly needs it.
  const topLevelRemoveResult = repairRemoveDecidedTopLevelKeys(obj);
  if (topLevelRemoveResult.changed) {
    for (const r of topLevelRemoveResult.removed) {
      changes.push({ path: r.key, from: r.value, to: undefined });
    }
  }
  const base = topLevelRemoveResult.changed ? topLevelRemoveResult.value : obj;

  const dispatchResult = repairDispatches(obj.dispatches);
  if (dispatchResult.changes.length > 0) {
    patch.dispatches = dispatchResult.dispatches;
    changes.push(...dispatchResult.changes);
  }
  unrepaired.push(...dispatchResult.unrepaired);

  const qaResult = repairMissingQa(obj);
  if (qaResult.changed) {
    patch.qa = qaResult.value;
    changes.push({ path: 'qa', from: undefined, to: qaResult.value });
  }

  const reviewPresenceResult = repairMissingReview(obj);
  if (reviewPresenceResult.changed) {
    patch.review = reviewPresenceResult.value;
    changes.push({ path: 'review', from: undefined, to: reviewPresenceResult.value });
  }

  const pipelineKindResult = repairPipelineKind(obj.pipelines);
  if (pipelineKindResult.changed) {
    patch.pipelines = pipelineKindResult.value;
    changes.push(...pipelineKindResult.changes);
  }
  unrepaired.push(...pipelineKindResult.unrepaired);

  const codeResult = repairCodeUnmeasuredFields(obj.code);
  if (codeResult.changed) {
    patch.code = codeResult.value;
    for (const c of codeResult.changes) changes.push({ path: `code.${c.field}`, from: c.from, to: c.to });
  }
  // `codeResult.unrepaired` may be present whether or not anything else on
  // the same `code` object was actually repaired — a `commits`/
  // `files_changed:null` decline (or a not-null/not-object `code` shape)
  // never masks, and is never masked by, a sibling field that DID get
  // zero-filled (Task #495, round 2).
  if (codeResult.unrepaired) {
    for (const u of codeResult.unrepaired) {
      unrepaired.push({ path: u.field === 'code' ? 'code' : `code.${u.field}`, value: u.field === 'code' ? obj.code : obj.code[u.field], reason: u.reason });
    }
  }

  const reviewResult = repairReviewBySeverity(obj.review);
  if (reviewResult.changed) {
    patch.review = reviewResult.value;
    changes.push(...reviewResult.changes);
  }
  unrepaired.push(...reviewResult.unrepaired);

  const updatedObj =
    Object.keys(patch).length > 0 || topLevelRemoveResult.changed ? Object.assign({}, base, patch) : obj;
  return { updatedObj, changes, unrepaired };
}

// ---------------------------------------------------------------------
// THE CLEAR-DISPATCH-TOKENS MODE (--clear-dispatch-tokens, Task #467) --
// see this file's own header, "THE CLEAR-DISPATCH-TOKENS MODE", for the
// full contract. Pure functions only here -- no network, no fs -- exactly
// mirroring repairDispatches()'s own separation of the pure decode from
// main()'s I/O.
// ---------------------------------------------------------------------

const TOKEN_SPLIT_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h', 'tokens'];

/**
 * Parses "--entries" into a Map<taskIid, Set<seq>>. Throws a plain Error
 * (caught by main() as a usage error, exit 2) naming exactly what is wrong
 * -- never silently drops a malformed pair. Refuses: an empty/absent
 * string, a pair not shaped "<int>:<int>", a non-positive task or seq, and
 * a (task, seq) pair repeated more than once in the same list (repetition
 * is never meaningful here and is far more likely a copy-paste mistake
 * than a deliberate instruction).
 */
function parseEntriesArg(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error('--entries is required and must be a non-empty comma-separated list of <task>:<seq> pairs');
  }
  const byTask = new Map();
  const seen = new Set();
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    const m = /^(\d+):(\d+)$/.exec(trimmed);
    if (!m) {
      throw new Error(`--entries: "${trimmed}" is not a valid <task>:<seq> pair (both must be positive integers)`);
    }
    const task = Number(m[1]);
    const seq = Number(m[2]);
    if (task <= 0 || seq <= 0) {
      throw new Error(`--entries: "${trimmed}" -- task and seq must both be positive integers`);
    }
    const key = `${task}:${seq}`;
    if (seen.has(key)) {
      throw new Error(`--entries: "${trimmed}" is repeated more than once in the list`);
    }
    seen.add(key);
    if (!byTask.has(task)) byTask.set(task, new Set());
    byTask.get(task).add(seq);
  }
  return byTask;
}

/**
 * Applies the clear to ONE report's `dispatches[]` array, for exactly the
 * `seq`s named for this Task in `entriesForTask` (a `Set<seq>`, never
 * empty when called -- main() only calls this for a Task actually present
 * in the parsed --entries map). Returns `{dispatches, changes, missing}`:
 *   - `changes`: one `{seq, from}` entry per NAMED seq whose entry was
 *     found and had at least one of the six fields not already `null` --
 *     `from` is a snapshot of the six fields' PRE-clear values, for the log.
 *     A named seq whose entry is found but ALREADY fully null contributes
 *     no change (nothing to clear) but is not an error either.
 *   - `missing`: seqs named for this Task that do not exist on its own
 *     `dispatches[]` array at all -- always a caller-visible ERROR
 *     (surfaced by main()), never a silent skip: naming a seq that is not
 *     there is far more likely a copy-paste/task-mismatch than a
 *     legitimate no-op.
 * Never mutates the input array or its entries in place.
 */
function clearDispatchEntries(dispatches, entriesForTask) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  const foundSeqs = new Set(list.map((d) => (d && typeof d === 'object' ? d.seq : undefined)));
  const missing = [...entriesForTask].filter((seq) => !foundSeqs.has(seq)).sort((a, b) => a - b);

  const changes = [];
  const cleared = list.map((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    if (!entriesForTask.has(entry.seq)) return entry;

    const from = {};
    let anyNonNull = false;
    for (const f of TOKEN_SPLIT_FIELDS) {
      from[f] = Object.prototype.hasOwnProperty.call(entry, f) ? entry[f] : null;
      if (from[f] !== null && from[f] !== undefined) anyNonNull = true;
    }
    if (!anyNonNull) return entry; // already fully null -- nothing to clear, not an error

    changes.push({ seq: entry.seq, from });
    const patch = {};
    for (const f of TOKEN_SPLIT_FIELDS) patch[f] = null;
    return Object.assign({}, entry, patch);
  });

  return { dispatches: cleared, changes, missing };
}

// ---------------------------------------------------------------------
// THE FILL-DECIDED-MODEL MODE (--fill-decided-model, agent-core Task #507,
// closing decision #4 of the #503 residual table,
// docs/group-report-final-residual.md §5). A FIFTH, separate mode from
// PRUNE/REPAIR/CLEAR-DISPATCH-TOKENS/FIX-LEGACY-FENCE above -- deliberately
// NOT folded into `repairModelField`'s own closed vocabulary (THE REPAIR
// MODE, this file's header), because that would silently apply the SAME
// decode to every future report --repair ever sees, forever, with no
// per-report record of the fact that this value was DECIDED rather than
// RECOVERED. `repairModelField`'s null branch stays exactly as agent-core
// Task #495 left it (a deliberate decline, reported under UNREPAIRED,
// "inventing one would falsify the record") -- that rule is not weakened or
// routed around by this mode; it is deliberately overridden, per-entry, by
// an explicit caller instruction, the exact same shape THE CLEAR-DISPATCH-
// TOKENS MODE already uses for its own "the caller's intent is the input,
// never inferred from the report's own shape" discipline.
//
// `dispatches[].model === null` (the schema-invalid class `repairModelField`
// declines to touch) becomes `{"family": "sonnet", "id": null}` -- the
// user's own decision on residual item #4: the model FAMILY was never
// recorded at all for these reports (unlike a legacy bare-string model,
// where the family WAS recorded and only the object shape needed fixing --
// Task #481 decision #2, Task #491's `repairModelField` decode), so this is
// a value SET BY DECISION, not one restored from any source. Because
// inventing it would otherwise be exactly the falsification `manifesto.md`
// section 3 rules out, this mode ALSO appends one entry to the report's own
// top-level `corrections[]` array (schema-legit since #447/#470, additive,
// never rewritten) recording `reason` in those terms -- so the override is
// visible IN THE DATA, not only in this Task's own description, and a later
// reader can tell one of these 16 apart from a model that was genuinely
// measured or decoded from a legacy string.
//
// EXPLICIT, NEVER BY OMISSION -- the identical discipline
// clearDispatchEntries() already applies: `--entries <task>:<seq>[,...]`,
// a required, non-empty, explicit list of the exact `(task, seq)` pairs to
// fill, never inferred from "every dispatches[].model that happens to be
// null right now" (a blanket sweep would apply this decision to a report
// nobody has actually looked at, and would keep applying it forever to any
// FUTURE null model too -- exactly the unbounded, undecided-by-name
// widening this whole class of mode exists to avoid). Naming a `(task,
// seq)` pair here is the caller's own asserted fact, established elsewhere
// (a fresh `inventory-report-gaps.cjs --group` run, per this Task's own
// dispatch) -- this script applies a decision, it does not make one.
// ---------------------------------------------------------------------

// The one decided replacement value (residual item #4) -- never any other
// shape, never guessed per-entry.
const MODEL_NULL_DECIDED_VALUE = Object.freeze({ family: 'sonnet', id: null });
const MODEL_NULL_DECIDED_REASON =
  'set by user decision, for a named batch of entries: dispatches[].model was null -- the model family was ' +
  'never recorded at dispatch time for this entry, unlike a legacy bare-string model where the family WAS ' +
  'recorded and only the object shape needed fixing -- so this value is SET BY DECISION, not measured or ' +
  'recovered from any source, and is recorded here so it stays distinguishable from a genuinely measured model.';

/**
 * Applies THE FILL-DECIDED-MODEL MODE's decode to ONE report's
 * `dispatches[]` array, for exactly the `seq`s named for this Task in
 * `entriesForTask` (a `Set<seq>`, never empty when called -- main() only
 * calls this for a Task actually present in the parsed --entries map).
 * Returns `{dispatches, changes, missing, notNull}`:
 *   - `changes`: one `{seq, path}` entry per NAMED seq whose entry was found
 *     with `model === null` -- exactly the schema-invalid class this mode
 *     exists to resolve.
 *   - `missing`: seqs named for this Task that do not exist on its own
 *     `dispatches[]` array at all -- always a caller-visible ERROR
 *     (surfaced by main()), never a silent skip.
 *   - `notNull`: seqs named for this Task whose entry's `model` is NOT
 *     `null` (already an object, or an unrecognized legacy string) --
 *     refused, never silently overwritten: naming a seq whose `model`
 *     already carries a value would mean asserting this decision over a
 *     fact that is not this class at all. Also a caller-visible ERROR.
 * Never mutates the input array or its entries in place.
 */
function fillDecidedModelEntries(dispatches, entriesForTask) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  const foundSeqs = new Set(list.map((d) => (d && typeof d === 'object' ? d.seq : undefined)));
  const missing = [...entriesForTask].filter((seq) => !foundSeqs.has(seq)).sort((a, b) => a - b);

  const changes = [];
  const notNull = [];
  const filled = list.map((entry, i) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    if (!entriesForTask.has(entry.seq)) return entry;
    if (entry.model !== null) {
      notNull.push(entry.seq);
      return entry;
    }
    changes.push({ seq: entry.seq, path: `dispatches[${i}].model` });
    return Object.assign({}, entry, { model: MODEL_NULL_DECIDED_VALUE });
  });

  return { dispatches: filled, changes, missing, notNull };
}

/**
 * Builds the ONE `corrections[]` entry this mode appends per report --
 * `{at, reason, fields}`, the exact shape
 * `kekrop-task-report-1.schema.json`'s own `corrections[]` items require
 * (`report_correct_mined_fields`/`report_correct_dispatch_entry`'s shared
 * shape). `at` is stamped from THIS script's own clock at the moment of the
 * write (this script writes the note body directly, outside every MCP tool,
 * so there is no server-side stamping to defer to here -- the identical
 * "this script is the authority for its own writes" posture every other
 * mode in this file already has). One entry covers every `(task, seq)`
 * pair actually filled on that SAME report -- never one correction per seq
 * -- since they share the identical reason.
 */
function buildFillDecidedModelCorrection(changes, at) {
  const fields = {};
  for (const c of changes) {
    fields[c.path] = { from: null, to: MODEL_NULL_DECIDED_VALUE };
  }
  return { at, reason: MODEL_NULL_DECIDED_REASON, fields };
}

// ---------------------------------------------------------------------
// THE REMOVE-DECIDED-KEY MODE (--remove-decided-key, agent-core Task #507
// rework r1). A SIXTH, separate mode -- the scoped counterpart to
// `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` above, for exactly the kind of key
// that closed list must never hold: one whose VALUE can carry meaningful,
// per-instance content, so "this key name is safe to discard" is not a
// fact any single counted occurrence can establish for every future one.
// `aborted` is the motivating (and, so far, only) case -- see the long
// comment above `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` for the full account
// of why it was pulled OUT of that blanket list after `agent-core` #60
// turned up carrying a human-written incident note under the identical key
// name that `dashboard` #50 carried a bare `true` under.
//
// Same discipline as THE FILL-DECIDED-MODEL MODE just above, and for the
// identical reason: `--entries <task>:<seq>[,...]`, a required, non-empty,
// explicit list of the exact `(task, seq)` pairs to remove the key from --
// never inferred from "every dispatch entry that happens to carry this key
// name right now" (that would be exactly the blanket sweep this mode
// exists to avoid, one call at a time instead of one closed list forever).
// Naming a `(task, seq)` pair here is the caller's own asserted fact,
// established elsewhere -- this script applies a decision, it does not
// make one.
// ---------------------------------------------------------------------

// The closed set of key names this scoped mode is allowed to remove --
// deliberately NOT open to an arbitrary `--key` value: the safety of this
// mode comes from BOTH the explicit per-instance scoping AND a reviewed,
// named vocabulary, exactly like every other closed list in this file.
// Adding a further name here is a decision for a future Task, never an
// inference this rule makes on its own.
const SCOPED_DECIDED_REMOVE_KEYS = ['aborted'];

/**
 * Removes ONE named key (a member of `SCOPED_DECIDED_REMOVE_KEYS`) from
 * exactly the `dispatches[]` entries named in `entriesForTask` (a
 * `Set<seq>`, never empty when called). Returns `{dispatches, changes,
 * missing, notPresent}`:
 *   - `changes`: one `{seq, path, from}` entry per NAMED seq whose entry
 *     was found actually carrying `key` -- `from` the value removed, for
 *     the caller's own log.
 *   - `missing`: seqs named for this Task that do not exist on its own
 *     `dispatches[]` array at all -- always a caller-visible ERROR
 *     (surfaced by main()), never a silent skip.
 *   - `notPresent`: seqs named for this Task whose entry does NOT carry
 *     `key` at all -- also a caller-visible ERROR: naming a seq that has
 *     nothing to remove is far more likely a copy-paste/task-mismatch than
 *     a legitimate no-op, the identical "explicit, never by omission"
 *     posture `clearDispatchEntries`'s own `missing` already has.
 * Never mutates the input array or its entries in place.
 */
function removeDecidedKeyAtEntries(dispatches, key, entriesForTask) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  const foundSeqs = new Set(list.map((d) => (d && typeof d === 'object' ? d.seq : undefined)));
  const missing = [...entriesForTask].filter((seq) => !foundSeqs.has(seq)).sort((a, b) => a - b);

  const changes = [];
  const notPresent = [];
  const filtered = list.map((entry, i) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    if (!entriesForTask.has(entry.seq)) return entry;
    if (!Object.prototype.hasOwnProperty.call(entry, key)) {
      notPresent.push(entry.seq);
      return entry;
    }
    const from = entry[key];
    const value = Object.assign({}, entry);
    delete value[key];
    changes.push({ seq: entry.seq, path: `dispatches[${i}].${key}`, from });
    return value;
  });

  return { dispatches: filtered, changes, missing, notPresent };
}

// ---------------------------------------------------------------------
// usage
// ---------------------------------------------------------------------

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf('// Usage:');
  const end = src.indexOf('\n\'use strict\';');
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
// Schema loading — the schema is the authority, never a hardcoded key list.
// #488: this module no longer reads or parses the shipped schema file
// itself — `BASE_SCHEMA`, required above from `report-schema-store.cjs`, IS
// the schema object every call site below walks; that module already ran it
// through `schema-validate.cjs`'s own `assertSchemaSupported` once, at
// require time, the identical fail-loud discipline `server.cjs` applies to
// every MCP tool's own inputSchema. There is no private schema-reading path
// left in this file.
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// The pure key-stripping walk — reachable without any network call for
// testing (see the bottom of this file, `require.main !== module`). This
// walk is NOT `schema-validate.cjs`'s `validateValue` wearing a different
// name, and moving it there would be wrong, not merely redundant:
// `validateValue` answers one question, pass-or-refuse-the-whole-value, for
// a caller (`persistReport`) that must reject a bad write outright — it
// never mutates its input and never returns a partial list of what was
// wrong with it. This script's whole job is the opposite: given an
// ALREADY-STORED, already-drifted report nothing can simply refuse any more
// (it is already sitting in GitLab), report every offending key/anomaly by
// path AND optionally strip the prunable ones — a normalizer-specific
// capability `schema-validate.cjs`'s validator deliberately has no reason to
// grow, since none of its other callers (an MCP tool's own inputSchema, a
// report at `persistReport` time) ever wants a value mutated out from under
// them.
// ---------------------------------------------------------------------

/**
 * Recursively walks `data` against `schema` (a JSON-Schema-shaped plain
 * object — `BASE_SCHEMA`, the identical object `report-schema-store.cjs`
 * vends to the MCP server's own write-path validator — walked structurally,
 * never through a real JSON-Schema engine), deleting every object key that
 * level's own `additionalProperties: false` does not admit, and leaving every other
 * value untouched — no addition, no coercion, no reordering beyond a key's
 * own removal. `ctx.removed` collects `{path, value}` for every key
 * actually deleted (or, for `--check`, every key that WOULD be deleted --
 * the same computation, never written); `ctx.anomalies` collects
 * `{kind, path, value}` for a schema-shape mismatch that is reported but
 * never touched (an out-of-enum value, a missing required key, a
 * non-nullable field holding `null`, a date-only string where a full
 * timestamp is expected) or — `type-mismatch`, below — a value whose own
 * JS type matches none of `schema.type`'s declared types at all, e.g. a
 * prose string sitting where the schema declares an object-or-null or an
 * array-or-null. Added by Task #453: this shape walked through completely
 * unreported before, since none of the checks above fires for it (a string
 * is neither `null` nor an array, and `typeof data === 'object'` is false
 * for it, so the walk fell through to `return data` with nothing recorded)
 * — see `docs/decisions/task-close.md`'s "Mined-field validation gap and
 * the --check blind spot" entry.
 *
 * `additionalProperties` semantics honoured here, precisely:
 *   - `false`   — any key not in `properties` is unknown: removed.
 *   - a schema  — any key not in `properties` is legal (an arbitrary map
 *                 key, e.g. `timing.stage_seconds`'s stage names, or
 *                 `corrections[].fields`'s mined-field names): kept, and
 *                 recursed into using that schema.
 *   - absent    — no constraint recorded at this level: every key is kept
 *                 untouched, with no further recursion (this shape never
 *                 actually occurs in the report schema's own object nodes,
 *                 but is handled the conservative way — leave alone —
 *                 rather than guessed at).
 *
 * `schema` may be `undefined`/`null` (no schema knowledge at all for this
 * position, e.g. a `corrections[].fields.<name>.from`/`.to` value, which is
 * deliberately schema-less/opaque) — `data` is then returned completely
 * unmodified, with no recursion and no anomaly check.
 */
/**
 * Whether `data`'s own JS shape satisfies one JSON-Schema primitive type
 * name ("object"/"array"/"string"/"boolean"/"integer"/"number"/"null").
 * Deliberately narrow — this is not a JSON-Schema engine, only the same
 * plain structural check `pruneUnknownKeys` already makes by hand for
 * `null`/array/object elsewhere in this function, factored out so the
 * type-mismatch check below can try every name `schema.type` declares. An
 * unrecognized type name (never occurs in this project's own schema, but a
 * future schema edit might introduce one) matches everything — conservative
 * by construction, exactly like the "absent additionalProperties" case
 * above: never flag a shape this function does not actually understand.
 */
function matchesJsonSchemaType(typeName, data) {
  switch (typeName) {
    case 'null':
      return data === null;
    case 'array':
      return Array.isArray(data);
    case 'object':
      return data !== null && typeof data === 'object' && !Array.isArray(data);
    case 'string':
      return typeof data === 'string';
    case 'boolean':
      return typeof data === 'boolean';
    case 'integer':
    case 'number':
      return typeof data === 'number';
    default:
      return true;
  }
}

function pruneUnknownKeys(schema, data, pathStr, ctx) {
  if (schema === undefined || schema === null) return data;

  if (Object.prototype.hasOwnProperty.call(schema, 'enum') && data !== undefined && !schema.enum.includes(data)) {
    ctx.anomalies.push({ kind: 'enum-violation', path: pathStr, value: data });
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (data === null && !types.includes('null')) {
      ctx.anomalies.push({ kind: 'unexpected-null', path: pathStr, value: data });
    } else if (
      data !== undefined &&
      data !== null &&
      !types.some((t) => matchesJsonSchemaType(t, data))
    ) {
      // The exact shape #452/#453 exists for: a prose string sitting where
      // the schema declares e.g. an object-or-null or array-or-null. Only
      // reported, never coerced — the schema is right and the record is
      // wrong (this Task's own scope boundary).
      ctx.anomalies.push({ kind: 'type-mismatch', path: pathStr, expected: types, actual: Array.isArray(data) ? 'array' : typeof data, value: data });
    }
  }

  if (typeof data === 'string') {
    const lastSeg = pathStr.replace(/\[\d+\]$/, '').split('.').pop();
    if (TIMESTAMP_KEYS.has(lastSeg) && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(data)) {
      ctx.anomalies.push({ kind: 'date-only-timestamp', path: pathStr, value: data });
    }
  }

  if (Array.isArray(data)) {
    const itemSchema = schema.items;
    return data.map((el, i) => pruneUnknownKeys(itemSchema, el, `${pathStr}[${i}]`, ctx));
  }

  if (data !== null && typeof data === 'object') {
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(data, req)) {
          ctx.anomalies.push({ kind: 'missing-required', path: pathStr ? `${pathStr}.${req}` : req, value: undefined });
        }
      }
    }
    const props = schema.properties || null;
    const hasAddl = Object.prototype.hasOwnProperty.call(schema, 'additionalProperties');
    const addl = hasAddl ? schema.additionalProperties : undefined;
    const result = {};
    for (const key of Object.keys(data)) {
      const childPath = pathStr ? `${pathStr}.${key}` : key;
      if (props && Object.prototype.hasOwnProperty.call(props, key)) {
        result[key] = pruneUnknownKeys(props[key], data[key], childPath, ctx);
      } else if (addl === false) {
        ctx.removed.push({ path: childPath, value: data[key] });
        // deliberately not copied into result — this is the removal.
      } else if (addl && typeof addl === 'object') {
        result[key] = pruneUnknownKeys(addl, data[key], childPath, ctx);
      } else {
        // no additionalProperties constraint recorded at this level: leave
        // this key completely untouched, including any further nesting.
        result[key] = data[key];
      }
    }
    return result;
  }

  return data;
}

// ---------------------------------------------------------------------
// The baseline -- see "THE BASELINE" in this file's own header. Pure
// functions, no network call, reachable for testing the same way
// pruneUnknownKeys is (bottom of this file, require.main !== module).
// ---------------------------------------------------------------------

/**
 * Turns one report's already-computed `ctx` (the exact `{removed, anomalies}`
 * shape `pruneUnknownKeys` fills) into the flat, sorted token vocabulary a
 * baseline file stores: `unknown-key:<path>` for a removed key, or
 * `<anomalyKind>:<path>` for an anomaly -- the identical strings this
 * script's own `TASK ...` lines already print, so a baseline entry is never
 * a second, undocumented vocabulary.
 */
function driftTokensFor(ctx) {
  const tokens = [];
  for (const r of ctx.removed) tokens.push(`unknown-key:${r.path}`);
  for (const a of ctx.anomalies) tokens.push(`${a.kind}:${a.path}`);
  tokens.sort();
  return tokens;
}

/**
 * Loads the baseline file at `filePath`. A MISSING file is treated as an
 * empty baseline (`{}`) -- never fabricated, never auto-created, and never a
 * hard error: the detector must keep working, fully unfiltered, for any
 * project (or any first run of this one) that has not adopted the mechanism
 * yet. A file that EXISTS but does not parse as a `{taskIid: [tokens...]}`
 * map, or names a value that is not itself an array of strings for some key,
 * IS a hard error -- a corrupt baseline must never be silently treated as an
 * empty one, which would make every previously-accepted report look like
 * fresh drift, and must never be silently treated as "accept everything"
 * either.
 */
function loadBaseline(filePath) {
  if (!fs.existsSync(filePath)) return {};
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    throw new Error(`--baseline file ${filePath} does not parse as JSON: ${e.message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`--baseline file ${filePath} must be a JSON object mapping Task iid (as a string key) to an array of tokens`);
  }
  for (const key of Object.keys(parsed)) {
    const value = parsed[key];
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
      throw new Error(`--baseline file ${filePath}: entry "${key}" must be an array of string tokens, got ${JSON.stringify(value)}`);
    }
  }
  return parsed;
}

// ---------------------------------------------------------------------
// Deep-equality for the post-write verification (structural, not byte).
// ---------------------------------------------------------------------

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (typeof a === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return false;
    return ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

// ---------------------------------------------------------------------
// Fence extraction/splice — same idiom backfill-dispatch-tokens.cjs uses.
// ---------------------------------------------------------------------

function normalizeLF(s) {
  return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function extractJsonFence(body) {
  const m = FENCE_RE.exec(body);
  if (!m) return null;
  const jsonText = m[1];
  const jsonStart = m.index + m[0].indexOf(jsonText);
  const jsonEnd = jsonStart + jsonText.length;
  return { jsonText, jsonStart, jsonEnd };
}

/** Textual evidence that an extracted fence's own raw JSON text is a
 * kekrop-task-report/1 report -- checked BEFORE parsing, and only ever
 * against the fence's own isolated text, never the raw Markdown body (that
 * would misidentify a note that merely quotes the substring in prose; see
 * this file's own "DISCOVERING THE REPORTS" header section). This is
 * evidence used to decide loud-failure-vs-silent-skip when the fence does
 * NOT parse (see `classifyReportNote` below) -- it is never used, on its
 * own, to accept a note as an actual match; that still requires a
 * successful parse plus the real `.schema`/`.draft` field check. */
const REPORT_SCHEMA_MARKER_RE = /"schema"\s*:\s*"kekrop-task-report\/1"/;

/**
 * Classifies `note.body`'s own ```json fence against the finalized
 * kekrop-task-report/1 shape. Returns one of three outcomes, distinguished
 * on EVIDENCE (whether the fence's raw text carries the schema marker),
 * never on whether `JSON.parse` happens to succeed -- the two are not the
 * same question, and conflating them silently shrinks the candidate set on
 * a corrupt report, exactly the case this script exists to surface:
 *
 *   - `{ match: true }`         the fence PARSES to an object identifying
 *                                itself as a finalized report -- the same
 *                                thing `report_get` checks: `.schema ===
 *                                "kekrop-task-report/1"` AND `.draft ===
 *                                false`.
 *   - `{ match: false }`        no fence at all, OR a fence that parses
 *                                fine but is not a finalized report (wrong
 *                                schema, or a still-open draft -- not this
 *                                script's concern). The ordinary, silent
 *                                case: a Task with no report note looks
 *                                exactly like this.
 *   - `{ match: 'unparseable', error }`  the fence IS present and its raw
 *                                text already carries the schema marker --
 *                                textual proof this note IS a report --
 *                                but `JSON.parse` fails on it (corrupt or
 *                                truncated JSON). This note must never be
 *                                treated as "no report": the caller is
 *                                responsible for surfacing it loudly and
 *                                failing the run, never silently skipping
 *                                it alongside the ordinary no-report case
 *                                above.
 */
function classifyReportNote(note) {
  if (!note || typeof note.body !== 'string') return { match: false };
  const fence = extractJsonFence(note.body);
  if (!fence) return { match: false };
  const looksLikeReport = REPORT_SCHEMA_MARKER_RE.test(fence.jsonText);
  let obj;
  try {
    obj = JSON.parse(normalizeLF(fence.jsonText));
  } catch (e) {
    return looksLikeReport ? { match: 'unparseable', error: e.message } : { match: false };
  }
  const isMatch = Boolean(obj) && typeof obj === 'object' && obj.schema === REPORT_SCHEMA && obj.draft === false;
  return { match: isMatch };
}

// ---------------------------------------------------------------------
// Credentials — env wins; else a same-host PAT-file fallback (architect.pat,
// falling back to agent.pat), resolved from the MAIN worktree root.
// ---------------------------------------------------------------------

/** Same identity rule as milestone-reconcile.sh's / sync-instructions.sh's own host_of(): scheme + host[:port], userinfo stripped, path/query dropped. Returns null for a non-http(s) or unparseable URL. */
function hostOf(urlStr) {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

function resolveMainWorktreeRoot() {
  try {
    const out = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
    if (!out) return null;
    return path.dirname(out);
  } catch {
    return null;
  }
}

function resolveOriginUrl() {
  try {
    return execFileSync('git', ['remote', 'get-url', 'origin'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Resolves the GitLab token to use. Never accepts one as a CLI argument,
 * never prints one. See this file's own header, "CREDENTIALS".
 */
function resolveToken(host) {
  const envToken = process.env.GITLAB_TOKEN;
  if (envToken) return envToken;

  const mainRoot = resolveMainWorktreeRoot();
  if (!mainRoot) return null;

  const targetHostId = hostOf(host);
  const originHostId = hostOf(resolveOriginUrl());
  if (!targetHostId || !originHostId || targetHostId !== originHostId) return null;

  const secretsDir = path.join(mainRoot, '.claude', 'secrets', 'gitlab');
  for (const role of ['architect', 'agent']) {
    const file = path.join(secretsDir, `${role}.pat`);
    if (fs.existsSync(file)) {
      const token = fs.readFileSync(file, 'utf8').trim();
      if (token) return token;
    }
  }
  return null;
}

// ---------------------------------------------------------------------
// GitLab REST — plain http(s), no shell, token sent only as a header.
// ---------------------------------------------------------------------

function apiCall(method, baseUrl, urlPath, token, bodyObj) {
  return new Promise((resolve, reject) => {
    let full;
    try {
      full = new URL(baseUrl.replace(/\/+$/, '') + '/api/v4' + urlPath);
    } catch (e) {
      reject(new Error(`invalid --host/URL: ${e.message}`));
      return;
    }
    const lib = full.protocol === 'https:' ? https : http;
    const payload = bodyObj !== undefined ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : null;
    const headers = { 'PRIVATE-TOKEN': token };
    if (payload) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = String(payload.length);
    }
    const req = lib.request(full, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`HTTP ${res.statusCode} on ${method} ${urlPath}: ${text.slice(0, 500)}`));
          return;
        }
        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          // leave json null; caller decides whether that is fatal
        }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function paginate(baseUrl, urlPath, token) {
  let page = 1;
  const all = [];
  for (;;) {
    const sep = urlPath.includes('?') ? '&' : '?';
    const res = await apiCall('GET', baseUrl, `${urlPath}${sep}per_page=100&page=${page}`, token);
    if (!Array.isArray(res.json)) {
      throw new Error(`expected a JSON array from ${urlPath}, got: ${res.text.slice(0, 200)}`);
    }
    all.push(...res.json);
    const next = res.headers['x-next-page'];
    if (!next) break;
    page = Number(next);
    if (!Number.isInteger(page) || page < 1) break;
  }
  return all;
}

/**
 * Lists every Task-type work item (or just --task's subset) and, for each,
 * finds its ONE finalized kekrop-task-report/1 note. A Task with no such
 * note is silently skipped (the ordinary case). More than one match is
 * reported as an error and skipped -- and a single note that carries the
 * report schema marker but does not parse counts as a match here too: it
 * is a report this run cannot read, never indistinguishable from a Task
 * that genuinely carries no report at all. Both the 2+-match case and the
 * one-unparseable-match case are reported as an error, contributing to a
 * non-zero exit code, but never stop the rest of the sweep.
 */
async function discoverReports(baseUrl, projectPath, token, onlyTasks) {
  const encodedProject = encodeURIComponent(projectPath);
  const tasks = await paginate(baseUrl, `/projects/${encodedProject}/issues?issue_type=task&state=all`, token);
  const filtered = onlyTasks && onlyTasks.length ? tasks.filter((t) => onlyTasks.includes(t.iid)) : tasks;

  const reports = [];
  const errors = [];
  for (const t of filtered) {
    const notes = await paginate(baseUrl, `/projects/${encodedProject}/issues/${t.iid}/notes`, token);
    const matched = [];
    const unparseable = [];
    for (const n of notes) {
      const result = classifyReportNote(n);
      if (result.match === true) matched.push(n);
      else if (result.match === 'unparseable') unparseable.push({ note: n, error: result.error });
    }
    const totalHits = matched.length + unparseable.length;
    if (totalHits === 0) continue;
    if (totalHits > 1) {
      const parts = [];
      if (matched.length > 0) parts.push(`${matched.length} parseable`);
      if (unparseable.length > 0) parts.push(`${unparseable.length} unparseable-but-report-shaped`);
      errors.push(
        `task #${t.iid}: ${parts.join(' + ')} notes matched a finalized kekrop-task-report/1 body -- ambiguous, skipped`,
      );
      continue;
    }
    if (unparseable.length === 1) {
      // Loud, not a silent skip: this note's fence already carries the
      // schema marker -- textual proof it IS a report -- so a parse
      // failure here must never look identical to "this Task has no
      // report at all".
      errors.push(
        `task #${t.iid}: note ${unparseable[0].note.id} carries the kekrop-task-report/1 schema marker but its ` +
          '```json fence does not parse (' + unparseable[0].error + ') -- treated as a discovery failure, never as "no report"',
      );
      continue;
    }
    reports.push({ task: t.iid, noteId: matched[0].id, body: matched[0].body });
  }
  return { reports, errors };
}

// ---------------------------------------------------------------------
// THE LEGACY-FENCE MODE (--fix-legacy-fence, agent-core Task #500,
// decision #11 of Task #481's own class table: "the JSON is fully present;
// only the rendering changes. No data is lost or reconstructed."). A
// PRE-#350 render fences its report JSON as ``` + the schema name itself
// (` ```kekrop-task-report/1 `) instead of ` ```json ` -- invisible to
// `classifyReportNote`/`discoverReports` above (`FENCE_RE` matches only the
// ` ```json ` tag), which is exactly why `inventory-report-gaps.cjs` buckets
// it as a DISCOVERY-level gap (`legacy-no-fence`), never a schema gap on an
// already-discovered report. THE ONLY REPAIR: rewrite the fence's own info
// string from the legacy tag to `json` -- the JSON body inside it is never
// touched, parsed-then-reserialized, or otherwise reconstructed; the exact
// bytes between the two fence delimiters carry over unchanged, byte for
// byte, into the new body.
// ---------------------------------------------------------------------

// The one legacy tag this decode vocabulary recognizes -- CLOSED, exactly
// like PIPELINE_KIND_MAP above. A note fenced under any OTHER non-`json`
// tag is a genuinely new shape this mode has never seen and refuses to
// guess about; it is reported, never silently skipped or force-fit.
const LEGACY_FENCE_TAG = 'kekrop-task-report/1';
const LEGACY_FENCE_OPEN_RE = /```([^\n`]*)\r?\n/g;

/**
 * Scans `body` for every fenced block (any info string, never only
 * `json`), and returns the ones whose OWN fenced text parses as JSON and
 * carries `schema === "kekrop-task-report/1"` and `draft === false` --
 * the identical finalized-report identification `classifyReportNote` uses,
 * just not restricted to the `json` tag. Never matches a fence already
 * tagged `json` (that shape is `discoverReports`'s own concern, not this
 * mode's -- the two are mutually exclusive by construction: a note this
 * function matches is, by definition, one `discoverReports` could not).
 */
function findLegacyFencedReports(body) {
  const hits = [];
  LEGACY_FENCE_OPEN_RE.lastIndex = 0;
  let openMatch;
  while ((openMatch = LEGACY_FENCE_OPEN_RE.exec(body)) !== null) {
    const tag = openMatch[1];
    if (tag === 'json') continue; // discoverReports's own concern
    const contentStart = openMatch.index + openMatch[0].length;
    const closeIdx = body.indexOf('\n```', contentStart - 1);
    if (closeIdx === -1) continue;
    const jsonText = body.slice(contentStart, closeIdx);
    let obj;
    try {
      obj = JSON.parse(normalizeLF(jsonText));
    } catch (_ignored) {
      continue; // not JSON at all -- some other, unrelated fenced block
    }
    if (!obj || typeof obj !== 'object' || obj.schema !== REPORT_SCHEMA || obj.draft !== false) continue;
    hits.push({ tag, openStart: openMatch.index, openEnd: contentStart, jsonText, jsonEnd: closeIdx, obj });
  }
  return hits;
}

/**
 * Discovery for `--fix-legacy-fence`: lists every Task (or `--task`'s
 * subset) and finds, per Task, exactly one note whose body carries a
 * legacy-tagged finalized-report fence (`findLegacyFencedReports` above).
 * Zero hits is the ordinary, silent case (no legacy-fenced report on this
 * Task). More than one hit (whether on one note or split across several)
 * is reported as an error and skipped, mirroring `discoverReports`'s own
 * ambiguity handling -- never a guess about which one is "the" report.
 */
async function discoverLegacyFenceReports(baseUrl, projectPath, token, onlyTasks) {
  const encodedProject = encodeURIComponent(projectPath);
  const tasks = await paginate(baseUrl, `/projects/${encodedProject}/issues?issue_type=task&state=all`, token);
  const filtered = onlyTasks && onlyTasks.length ? tasks.filter((t) => onlyTasks.includes(t.iid)) : tasks;

  const reports = [];
  const errors = [];
  for (const t of filtered) {
    const notes = await paginate(baseUrl, `/projects/${encodedProject}/issues/${t.iid}/notes`, token);
    const hits = [];
    for (const n of notes) {
      const found = findLegacyFencedReports(n.body);
      for (const f of found) hits.push({ note: n, hit: f });
    }
    if (hits.length === 0) continue;
    if (hits.length > 1) {
      errors.push(`task #${t.iid}: ${hits.length} legacy-tagged finalized-report fences found -- ambiguous, skipped`);
      continue;
    }
    const { note, hit } = hits[0];
    if (hit.tag !== LEGACY_FENCE_TAG) {
      errors.push(
        `task #${t.iid}: note ${note.id} carries a legacy-tagged report fence under "\`\`\`${hit.tag}" -- not in ` +
          `the closed decode vocabulary (only "\`\`\`${LEGACY_FENCE_TAG}" is recognized), left untouched`,
      );
      continue;
    }
    reports.push({ task: t.iid, noteId: note.id, body: note.body, hit });
  }
  return { reports, errors };
}

/**
 * Writes `newBody` live and verifies the result two ways, not one: the
 * re-fetched fence must parse to an object DEEPLY EQUAL to `intendedObj`,
 * AND every byte outside the re-fetched fence must be byte-IDENTICAL to
 * `outsideFenceExpected` -- the outside-fence bytes this run actually
 * intended to leave in place, computed by the caller from the note's
 * ORIGINAL, un-normalized body, never from a normalized copy. The PUT and
 * the verification GET are the caller's own responsibility to guard against
 * an exception leaving no log record (see "THE LOG IS THE SAFETY NET"
 * above); this function itself never touches the log.
 */
async function writeLive(baseUrl, projectPath, token, taskIid, noteId, newBody, intendedObj, outsideFenceExpected) {
  if (newBody.includes('\u0000')) {
    return { ok: false, reason: 'refusing to send a body containing a NUL byte' };
  }
  const encodedProject = encodeURIComponent(projectPath);
  const urlPath = `/projects/${encodedProject}/issues/${taskIid}/notes/${noteId}`;
  await apiCall('PUT', baseUrl, urlPath, token, { body: newBody });
  const verify = await apiCall('GET', baseUrl, urlPath, token);
  const fetchedBody = verify.json && typeof verify.json.body === 'string' ? verify.json.body : '';
  const fence = extractJsonFence(fetchedBody);
  if (!fence) return { ok: false, reason: 're-fetched note carries no ```json fence at all' };
  let fetchedObj;
  try {
    fetchedObj = JSON.parse(normalizeLF(fence.jsonText));
  } catch (e) {
    return { ok: false, reason: `re-fetched fence does not parse: ${e.message}` };
  }
  if (!deepEqual(fetchedObj, intendedObj)) {
    return { ok: false, reason: 're-fetched fence does not deep-equal the intended object' };
  }
  const fetchedOutside = fetchedBody.slice(0, fence.jsonStart) + fetchedBody.slice(fence.jsonEnd);
  if (fetchedOutside !== outsideFenceExpected) {
    return {
      ok: false,
      reason: 're-fetched note body outside the ```json fence is not byte-identical to what this run intended to leave in place',
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------
// main
// ---------------------------------------------------------------------

function parseArgs(argv) {
  // No `log` default here any more (Task #533) -- an explicit --log stays
  // exactly what the caller typed; an OMITTED one is resolved to the
  // shared scratch directory in main(), never eagerly here, so parseArgs
  // itself never touches the filesystem (mirrors apply-token-split-
  // averages.cjs's own parseArgs, #532).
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
      case '--log':
        args.log = argv[++i];
        break;
      case '--check':
        args.check = true;
        break;
      case '--baseline':
        args.baseline = argv[++i];
        break;
      case '--full':
        args.full = true;
        break;
      case '--dump-baseline':
        args.dumpBaseline = argv[++i];
        break;
      case '--audit-crlf':
        args.auditCrlf = true;
        break;
      case '--repair':
        args.repair = true;
        break;
      case '--repair-log':
        args.repairLog = argv[++i];
        break;
      case '--clear-dispatch-tokens':
        args.clearDispatchTokens = true;
        break;
      case '--entries':
        args.entries = argv[++i];
        break;
      case '--clear-log':
        args.clearLog = argv[++i];
        break;
      case '--fix-legacy-fence':
        args.fixLegacyFence = true;
        break;
      case '--fix-legacy-fence-log':
        args.fixLegacyFenceLog = argv[++i];
        break;
      case '--fill-decided-model':
        args.fillDecidedModel = true;
        break;
      case '--fill-decided-model-log':
        args.fillDecidedModelLog = argv[++i];
        break;
      case '--remove-decided-key':
        args.removeDecidedKey = true;
        break;
      case '--key':
        args.key = argv[++i];
        break;
      case '--remove-decided-key-log':
        args.removeDecidedKeyLog = argv[++i];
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

  if (args.check && args.write) {
    process.stderr.write(
      'ERROR: --check and --write are mutually exclusive: --check is a read-only detector, --write performs ' +
        'the prune pass. Drop one of them.\n',
    );
    process.exit(2);
  }

  if (args.dumpBaseline && (args.write || args.check || args.auditCrlf)) {
    process.stderr.write(
      'ERROR: --dump-baseline is mutually exclusive with --write/--check/--audit-crlf in the same invocation ' +
        '-- it is its own read-only mode (generates a baseline file and exits). Drop the other flag(s).\n',
    );
    process.exit(2);
  }

  if (args.repair && (args.check || args.dumpBaseline || args.auditCrlf)) {
    process.stderr.write(
      'ERROR: --repair is mutually exclusive with --check/--dump-baseline/--audit-crlf in the same invocation ' +
        '-- it is its own mode (a closed-vocabulary decode of dispatches[].model/kind, qa/review presence, ' +
        'pipelines[].kind\'s closed master->branch decode, code\'s unmeasured-count fields, and ' +
        'review.rounds[].by_severity folding -- never the generic schema-driven prune walk). Drop the other flag(s).\n',
    );
    process.exit(2);
  }

  const token = resolveToken(args.host);

  if (args.clearDispatchTokens && (args.check || args.dumpBaseline || args.auditCrlf || args.repair)) {
    process.stderr.write(
      'ERROR: --clear-dispatch-tokens is mutually exclusive with --check/--dump-baseline/--audit-crlf/--repair ' +
        'in the same invocation -- it is its own mode (an explicit, caller-named clear of dispatches[] token ' +
        'fields, never inferred). Drop the other flag(s).\n',
    );
    process.exit(2);
  }

  if (
    args.fixLegacyFence &&
    (args.check || args.dumpBaseline || args.auditCrlf || args.repair || args.clearDispatchTokens)
  ) {
    process.stderr.write(
      'ERROR: --fix-legacy-fence is mutually exclusive with --check/--dump-baseline/--audit-crlf/--repair/' +
        '--clear-dispatch-tokens in the same invocation -- it is its own mode (a legacy report fence\'s own ' +
        'info-string rewrite, never a JSON value change). Drop the other flag(s).\n',
    );
    process.exit(2);
  }

  if (
    args.fillDecidedModel &&
    (args.check || args.dumpBaseline || args.auditCrlf || args.repair || args.clearDispatchTokens || args.fixLegacyFence || args.removeDecidedKey)
  ) {
    process.stderr.write(
      'ERROR: --fill-decided-model is mutually exclusive with --check/--dump-baseline/--audit-crlf/--repair/' +
        '--clear-dispatch-tokens/--fix-legacy-fence/--remove-decided-key in the same invocation -- it is its own ' +
        'mode (an explicit, caller-named fill of a decided dispatches[].model:null value, never inferred). Drop ' +
        'the other flag(s).\n',
    );
    process.exit(2);
  }

  if (
    args.removeDecidedKey &&
    (args.check || args.dumpBaseline || args.auditCrlf || args.repair || args.clearDispatchTokens || args.fixLegacyFence || args.fillDecidedModel)
  ) {
    process.stderr.write(
      'ERROR: --remove-decided-key is mutually exclusive with --check/--dump-baseline/--audit-crlf/--repair/' +
        '--clear-dispatch-tokens/--fix-legacy-fence/--fill-decided-model in the same invocation -- it is its own ' +
        'mode (an explicit, caller-named removal of one decided per-instance key, never inferred, never a ' +
        'blanket sweep). Drop the other flag(s).\n',
    );
    process.exit(2);
  }

  let clearEntries = null;
  if (args.clearDispatchTokens) {
    try {
      clearEntries = parseEntriesArg(args.entries);
    } catch (e) {
      process.stderr.write(`ERROR: ${e.message}\n`);
      process.exit(2);
    }
  }

  let fillEntries = null;
  if (args.fillDecidedModel) {
    try {
      fillEntries = parseEntriesArg(args.entries);
    } catch (e) {
      process.stderr.write(`ERROR: ${e.message}\n`);
      process.exit(2);
    }
  }

  let removeEntries = null;
  if (args.removeDecidedKey) {
    if (!args.key || !SCOPED_DECIDED_REMOVE_KEYS.includes(args.key)) {
      process.stderr.write(
        `ERROR: --key is required with --remove-decided-key and must be one of ` +
          `${JSON.stringify(SCOPED_DECIDED_REMOVE_KEYS)} (got ${JSON.stringify(args.key || null)})\n`,
      );
      process.exit(2);
    }
    try {
      removeEntries = parseEntriesArg(args.entries);
    } catch (e) {
      process.stderr.write(`ERROR: ${e.message}\n`);
      process.exit(2);
    }
  }

  if (!token) {
    process.stderr.write('ERROR: GITLAB_TOKEN is not set, and no same-host PAT file was found.\n');
    process.stderr.write('       Export GITLAB_TOKEN yourself, or place a PAT at\n');
    process.stderr.write('       <main-worktree-root>/.claude/secrets/gitlab/architect.pat (or agent.pat),\n');
    process.stderr.write('       scoped to the SAME GitLab instance named by --host.\n');
    process.exit(1);
  }

  if (args.auditCrlf) {
    // READ-ONLY diagnostic mode: fetches every finalized report note (same
    // discovery as the ordinary sweep) and reports how many currently carry
    // a `\r` byte anywhere in the RAW note body, listing the Task iids that
    // do. No PUT is ever issued here, and `--log`/`--write` are ignored.
    const { reports, errors } = await discoverReports(args.host, args.project, token, args.tasks);
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    const withCr = reports.filter((r) => r.body.includes('\r'));
    process.stdout.write(
      `AUDIT --audit-crlf: reports_seen=${reports.length} with_cr_byte=${withCr.length}\n`,
    );
    if (withCr.length > 0) {
      process.stdout.write('Task iids whose report note body currently contains a \\r byte:\n');
      for (const r of withCr) process.stdout.write(`  #${r.task}\n`);
    }
    process.stdout.write('AUDIT MODE: read-only — no note was written, nothing was logged to disk.\n');
    if (errors.length > 0) process.exit(1);
    return;
  }

  if (args.repair) {
    // THE REPAIR MODE (Task #461, widened by agent-core Task #491, further
    // widened by Task #500) -- see this file's own header for the full
    // contract. Deliberately does NOT load the JSON schema: this is a
    // fixed, closed-vocabulary decode -- now seven rules (dispatches[].
    // model/kind, qa/review presence, pipelines[].kind's closed
    // master->branch decode, code's unmeasured-count fields,
    // review.rounds[].by_severity folding), never
    // the generic schema-driven walk pruneUnknownKeys performs -- applied
    // in ONE pass per report via repairReportFields().
    const repairLogPath = args.repairLog || path.join(scratchDir(), DEFAULT_REPAIR_LOG_FILE);
    const { reports, errors } = await discoverReports(args.host, args.project, token, args.tasks);
    let hadError = errors.length > 0;
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    const allChanges = []; // {task, noteId, path, from, to}
    let reportsWithRepairs = 0;
    let modelRepaired = 0;
    let kindRepaired = 0;
    let qaAdded = 0;
    let reviewAdded = 0;
    let pipelineKindRepaired = 0;
    let codeFieldsRepaired = 0;
    let bySeverityFolded = 0;
    let decidedKeysRemoved = 0;
    let totalUnrepaired = 0;
    let notesWritten = 0;

    for (const report of reports) {
      // Same "splice from the ORIGINAL, un-normalized body" discipline as
      // the ordinary sweep -- see "WRITING BACK" above.
      const rawBody = report.body;
      const fence = extractJsonFence(rawBody);
      if (!fence) {
        process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
        hadError = true;
        continue;
      }
      let obj;
      try {
        obj = JSON.parse(normalizeLF(fence.jsonText));
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
        hadError = true;
        continue;
      }

      const { updatedObj, changes, unrepaired } = repairReportFields(obj);

      for (const c of changes) {
        allChanges.push({ task: report.task, noteId: report.noteId, path: c.path, from: c.from, to: c.to });
        if (c.path.endsWith('.model')) modelRepaired++;
        else if (c.path.startsWith('dispatches[') && c.path.endsWith('.kind')) kindRepaired++;
        else if (c.path.startsWith('pipelines[') && c.path.endsWith('.kind')) pipelineKindRepaired++;
        else if (c.path === 'qa') qaAdded++;
        else if (c.path === 'review') reviewAdded++;
        else if (c.path.startsWith('code.')) codeFieldsRepaired++;
        else if (c.path.includes('.by_severity.')) bySeverityFolded++;
        else if (DISPATCH_ENTRY_DECIDED_REMOVE_KEYS.some((k) => c.path.endsWith(`.${k}`))) decidedKeysRemoved++;
        else if (TOP_LEVEL_DECIDED_REMOVE_KEYS.includes(c.path)) decidedKeysRemoved++;
      }
      totalUnrepaired += unrepaired.length;

      // Durable BEFORE any live write is even attempted -- identical
      // discipline to "THE LOG IS THE SAFETY NET" above.
      if (changes.length > 0) {
        fs.writeFileSync(repairLogPath, JSON.stringify(allChanges, null, 2), 'utf8');
      }

      const verb = args.write ? 'repaired' : 'would repair';
      process.stdout.write(
        `TASK ${report.task}: ${verb}=${changes.length} paths=${JSON.stringify(changes.map((c) => c.path))} ` +
          `unrepaired=${unrepaired.length}\n`,
      );
      if (unrepaired.length > 0) {
        for (const u of unrepaired) {
          // Task #495: the reason is part of the machine-readable output
          // itself, not merely a commit message a later reader will not
          // have -- "not decoded" and "nothing needed decoding" must never
          // read the same on a re-run.
          const reasonSuffix = u.reason ? ` (${u.reason})` : '';
          process.stdout.write(`  UNREPAIRED task #${report.task}: ${u.path} = ${JSON.stringify(u.value)}${reasonSuffix}\n`);
        }
      }

      if (changes.length === 0) continue;
      reportsWithRepairs++;

      if (!args.write) continue;

      const newJsonText = JSON.stringify(updatedObj, null, 2);
      const newBody = rawBody.slice(0, fence.jsonStart) + newJsonText + rawBody.slice(fence.jsonEnd);
      const outsideFenceExpected = rawBody.slice(0, fence.jsonStart) + rawBody.slice(fence.jsonEnd);

      let outcome;
      try {
        outcome = await writeLive(
          args.host,
          args.project,
          token,
          report.task,
          report.noteId,
          newBody,
          updatedObj,
          outsideFenceExpected,
        );
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: write attempt raised: ${e && e.stack ? e.stack : e}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after an unexpected error during a live write.\n');
        fs.writeFileSync(repairLogPath, JSON.stringify(allChanges, null, 2), 'utf8');
        process.exit(1);
      }
      if (!outcome.ok) {
        process.stderr.write(`ERROR: task #${report.task}: write-verify failed: ${outcome.reason}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after a write-verify mismatch.\n');
        fs.writeFileSync(repairLogPath, JSON.stringify(allChanges, null, 2), 'utf8');
        process.exit(1);
      }
      notesWritten++;
      process.stdout.write(`WROTE TASK ${report.task}: note ${report.noteId} updated, fence re-parsed and verified\n`);
    }

    fs.writeFileSync(repairLogPath, JSON.stringify(allChanges, null, 2), 'utf8');

    process.stdout.write(
      `REPAIR: reports_seen=${reports.length} reports_with_repairs=${reportsWithRepairs} ` +
        `model_repaired=${modelRepaired} kind_repaired=${kindRepaired} ` +
        `pipeline_kind_repaired=${pipelineKindRepaired} qa_added=${qaAdded} review_added=${reviewAdded} ` +
        `code_fields_repaired=${codeFieldsRepaired} by_severity_folded=${bySeverityFolded} ` +
        `decided_keys_removed=${decidedKeysRemoved} ` +
        `unrepaired=${totalUnrepaired} notes_written=${notesWritten} write=${Boolean(args.write)} log=${repairLogPath}\n`,
    );
    if (!args.write) {
      process.stdout.write('DRY RUN: nothing was written to GitLab. Re-run with --write to apply.\n');
    }
    if (hadError) process.exit(1);
    return;
  }

  if (args.fixLegacyFence) {
    // THE LEGACY-FENCE MODE (--fix-legacy-fence, agent-core Task #500) --
    // see this file's own header, "THE LEGACY-FENCE MODE", for the full
    // contract. Rewrites ONLY the fence's own info string (the legacy
    // `kekrop-task-report/1` tag becomes `json`) -- the JSON body between
    // the delimiters is never touched, never reparsed-and-reserialized.
    const legacyFenceLogPath = args.fixLegacyFenceLog || path.join(scratchDir(), DEFAULT_LEGACY_FENCE_LOG_FILE);
    const { reports, errors } = await discoverLegacyFenceReports(args.host, args.project, token, args.tasks);
    let hadError = errors.length > 0;
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    const allFixes = []; // {task, noteId, from_tag, to_tag}
    let notesWritten = 0;

    for (const report of reports) {
      const rawBody = report.body;
      const { hit } = report;
      // Surgical substitution: only the opening delimiter's own info
      // string changes (`kekrop-task-report/1` -> `json`); the exact bytes
      // of the fence's JSON content (`hit.jsonText`) and everything else in
      // the note carry over byte-for-byte, unparsed, unreserialized.
      const newBody =
        rawBody.slice(0, hit.openStart) + '```json\n' + hit.jsonText + rawBody.slice(hit.jsonEnd);
      // Computed from `newBody`'s OWN (new) ```json fence position, never
      // from the old legacy-tagged one -- `writeLive`'s own verification
      // re-derives the re-fetched note's outside-fence bytes the identical
      // way (`extractJsonFence`'s jsonStart/jsonEnd, which -- unlike
      // `hit.openStart`/`hit.jsonEnd` above -- sit INSIDE the fence
      // delimiters, so the opening "```json\n"/closing "\n```" text itself
      // counts as "outside" on both sides of the comparison).
      const newFence = extractJsonFence(newBody);
      const outsideFenceExpected = newBody.slice(0, newFence.jsonStart) + newBody.slice(newFence.jsonEnd);

      allFixes.push({ task: report.task, noteId: report.noteId, from_tag: hit.tag, to_tag: 'json' });
      // Durable BEFORE any live write is even attempted -- "THE LOG IS THE
      // SAFETY NET" discipline, same as every other mode above.
      fs.writeFileSync(legacyFenceLogPath, JSON.stringify(allFixes, null, 2), 'utf8');

      const verb = args.write ? 'rewrote' : 'would rewrite';
      process.stdout.write(`TASK ${report.task}: ${verb} fence tag "\`\`\`${hit.tag}" -> "\`\`\`json"\n`);

      if (!args.write) continue;

      let outcome;
      try {
        outcome = await writeLive(
          args.host,
          args.project,
          token,
          report.task,
          report.noteId,
          newBody,
          hit.obj,
          outsideFenceExpected,
        );
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: write attempt raised: ${e && e.stack ? e.stack : e}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after an unexpected error during a live write.\n');
        process.exit(1);
      }
      if (!outcome.ok) {
        process.stderr.write(`ERROR: task #${report.task}: write-verify failed: ${outcome.reason}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after a write-verify mismatch.\n');
        process.exit(1);
      }
      notesWritten++;
      process.stdout.write(`WROTE TASK ${report.task}: note ${report.noteId} updated, fence re-parsed and verified\n`);
    }

    process.stdout.write(
      `FIX-LEGACY-FENCE: reports_seen=${reports.length} notes_written=${notesWritten} ` +
        `write=${Boolean(args.write)} log=${legacyFenceLogPath}\n`,
    );
    if (!args.write) {
      process.stdout.write('DRY RUN: nothing was written to GitLab. Re-run with --write to apply.\n');
    }
    if (hadError) process.exit(1);
    return;
  }

  if (args.clearDispatchTokens) {
    // THE CLEAR-DISPATCH-TOKENS MODE (Task #467) -- see this file's own
    // header for the full contract. Deliberately does NOT load the JSON
    // schema, exactly like --repair: this touches only the six token-split
    // fields the caller named, never a schema-driven walk.
    const clearLogPath = args.clearLog || path.join(scratchDir(), DEFAULT_CLEAR_LOG_FILE);
    const onlyTasks = [...clearEntries.keys()];
    const { reports, errors } = await discoverReports(args.host, args.project, token, onlyTasks);
    let hadError = errors.length > 0;
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    // A Task named in --entries with no discovered report at all (not
    // finalized, no report note, or a discovery error already reported
    // above) is its own loud error -- never silently skipped, since it
    // means the caller's own instruction cannot be carried out at all for
    // that Task.
    const discoveredTasks = new Set(reports.map((r) => r.task));
    for (const t of onlyTasks) {
      if (!discoveredTasks.has(t)) {
        process.stderr.write(`ERROR: task #${t}: named in --entries but no finalized kekrop-task-report/1 report was found\n`);
        hadError = true;
      }
    }

    const allLogEntries = []; // {task, noteId, seq, from, to}
    let entriesCleared = 0;
    let entriesAlreadyNull = 0;
    let notesWritten = 0;

    for (const report of reports) {
      const entriesForTask = clearEntries.get(report.task);
      if (!entriesForTask) continue; // discovered via a different --task filter path -- not named here

      const rawBody = report.body;
      const fence = extractJsonFence(rawBody);
      if (!fence) {
        process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
        hadError = true;
        continue;
      }
      let obj;
      try {
        obj = JSON.parse(normalizeLF(fence.jsonText));
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
        hadError = true;
        continue;
      }

      const { dispatches, changes, missing } = clearDispatchEntries(obj.dispatches, entriesForTask);

      if (missing.length > 0) {
        process.stderr.write(
          `ERROR: task #${report.task}: --entries names seq(s) ${JSON.stringify(missing)} that do not exist ` +
            `on this report's own dispatches[] array\n`,
        );
        hadError = true;
      }

      const namedButAlreadyNull = [...entriesForTask].filter(
        (seq) => !missing.includes(seq) && !changes.some((c) => c.seq === seq),
      );
      entriesAlreadyNull += namedButAlreadyNull.length;

      for (const c of changes) {
        allLogEntries.push({ task: report.task, noteId: report.noteId, seq: c.seq, from: c.from, to: 'null (all six fields)' });
      }
      entriesCleared += changes.length;

      // Durable BEFORE any live write is even attempted -- identical
      // discipline to "THE LOG IS THE SAFETY NET" above.
      if (changes.length > 0) {
        fs.writeFileSync(clearLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');
      }

      const verb = args.write ? 'cleared' : 'would clear';
      process.stdout.write(
        `TASK ${report.task}: ${verb}=${changes.length} seqs=${JSON.stringify(changes.map((c) => c.seq))} ` +
          `already_null=${namedButAlreadyNull.length} missing=${JSON.stringify(missing)}\n`,
      );

      if (changes.length === 0) continue;
      if (!args.write) continue;

      const updatedObj = Object.assign({}, obj, { dispatches });
      const newJsonText = JSON.stringify(updatedObj, null, 2);
      const newBody = rawBody.slice(0, fence.jsonStart) + newJsonText + rawBody.slice(fence.jsonEnd);
      const outsideFenceExpected = rawBody.slice(0, fence.jsonStart) + rawBody.slice(fence.jsonEnd);

      let outcome;
      try {
        outcome = await writeLive(
          args.host,
          args.project,
          token,
          report.task,
          report.noteId,
          newBody,
          updatedObj,
          outsideFenceExpected,
        );
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: write attempt raised: ${e && e.stack ? e.stack : e}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after an unexpected error during a live write.\n');
        fs.writeFileSync(clearLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');
        process.exit(1);
      }
      if (!outcome.ok) {
        process.stderr.write(`ERROR: task #${report.task}: write-verify failed: ${outcome.reason}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after a write-verify mismatch.\n');
        fs.writeFileSync(clearLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');
        process.exit(1);
      }
      notesWritten++;
      process.stdout.write(`WROTE TASK ${report.task}: note ${report.noteId} updated, fence re-parsed and verified\n`);
    }

    fs.writeFileSync(clearLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');

    process.stdout.write(
      `CLEAR: tasks_named=${onlyTasks.length} entries_named=${[...clearEntries.values()].reduce((n, s) => n + s.size, 0)} ` +
        `entries_cleared=${entriesCleared} entries_already_null=${entriesAlreadyNull} ` +
        `notes_written=${notesWritten} write=${Boolean(args.write)} log=${clearLogPath}\n`,
    );
    if (!args.write) {
      process.stdout.write('DRY RUN: nothing was written to GitLab. Re-run with --write to apply.\n');
    }
    if (hadError) process.exit(1);
    return;
  }

  if (args.fillDecidedModel) {
    // THE FILL-DECIDED-MODEL MODE (agent-core Task #507) -- see this
    // file's own header, "THE FILL-DECIDED-MODEL MODE", for the full
    // contract. Deliberately does NOT touch `repairModelField`'s own closed
    // vocabulary -- this mode only ever acts on the exact (task, seq) pairs
    // the caller named, and refuses outright rather than overwrite a
    // dispatches[].model that is not already the literal `null` this
    // mode's own decision exists to resolve.
    const fillLogPath = args.fillDecidedModelLog || path.join(scratchDir(), DEFAULT_FILL_DECIDED_MODEL_LOG_FILE);
    const onlyTasks = [...fillEntries.keys()];
    const { reports, errors } = await discoverReports(args.host, args.project, token, onlyTasks);
    let hadError = errors.length > 0;
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    // A Task named in --entries with no discovered report at all is its
    // own loud error -- never silently skipped, same discipline as
    // --clear-dispatch-tokens above.
    const discoveredTasks = new Set(reports.map((r) => r.task));
    for (const t of onlyTasks) {
      if (!discoveredTasks.has(t)) {
        process.stderr.write(`ERROR: task #${t}: named in --entries but no finalized kekrop-task-report/1 report was found\n`);
        hadError = true;
      }
    }

    const allLogEntries = []; // {task, noteId, seq, from, to, correctionAt}
    let entriesFilled = 0;
    let notesWritten = 0;

    for (const report of reports) {
      const entriesForTask = fillEntries.get(report.task);
      if (!entriesForTask) continue; // discovered via a different --task filter path -- not named here

      const rawBody = report.body;
      const fence = extractJsonFence(rawBody);
      if (!fence) {
        process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
        hadError = true;
        continue;
      }
      let obj;
      try {
        obj = JSON.parse(normalizeLF(fence.jsonText));
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
        hadError = true;
        continue;
      }

      const { dispatches, changes, missing, notNull } = fillDecidedModelEntries(obj.dispatches, entriesForTask);

      if (missing.length > 0) {
        process.stderr.write(
          `ERROR: task #${report.task}: --entries names seq(s) ${JSON.stringify(missing)} that do not exist ` +
            `on this report's own dispatches[] array\n`,
        );
        hadError = true;
      }
      if (notNull.length > 0) {
        process.stderr.write(
          `ERROR: task #${report.task}: --entries names seq(s) ${JSON.stringify(notNull)} whose dispatches[].model ` +
            `is NOT null -- refusing to overwrite an already-recorded value; this mode only fills the decided ` +
            `null-model class\n`,
        );
        hadError = true;
      }

      const verb = args.write ? 'filled' : 'would fill';
      process.stdout.write(
        `TASK ${report.task}: ${verb}=${changes.length} seqs=${JSON.stringify(changes.map((c) => c.seq))} ` +
          `not_null=${JSON.stringify(notNull)} missing=${JSON.stringify(missing)}\n`,
      );

      if (changes.length === 0) continue;
      entriesFilled += changes.length;

      const correctionAt = new Date().toISOString();
      const correction = buildFillDecidedModelCorrection(changes, correctionAt);
      const existingCorrections = Array.isArray(obj.corrections) ? obj.corrections : [];

      for (const c of changes) {
        allLogEntries.push({
          task: report.task,
          noteId: report.noteId,
          seq: c.seq,
          from: null,
          to: MODEL_NULL_DECIDED_VALUE,
          correctionAt,
        });
      }
      // Durable BEFORE any live write is even attempted -- identical
      // discipline to "THE LOG IS THE SAFETY NET" above.
      fs.writeFileSync(fillLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');

      if (!args.write) continue;

      const updatedObj = Object.assign({}, obj, {
        dispatches,
        corrections: [...existingCorrections, correction],
      });
      const newJsonText = JSON.stringify(updatedObj, null, 2);
      const newBody = rawBody.slice(0, fence.jsonStart) + newJsonText + rawBody.slice(fence.jsonEnd);
      const outsideFenceExpected = rawBody.slice(0, fence.jsonStart) + rawBody.slice(fence.jsonEnd);

      let outcome;
      try {
        outcome = await writeLive(
          args.host,
          args.project,
          token,
          report.task,
          report.noteId,
          newBody,
          updatedObj,
          outsideFenceExpected,
        );
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: write attempt raised: ${e && e.stack ? e.stack : e}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after an unexpected error during a live write.\n');
        fs.writeFileSync(fillLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');
        process.exit(1);
      }
      if (!outcome.ok) {
        process.stderr.write(`ERROR: task #${report.task}: write-verify failed: ${outcome.reason}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after a write-verify mismatch.\n');
        fs.writeFileSync(fillLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');
        process.exit(1);
      }
      notesWritten++;
      process.stdout.write(`WROTE TASK ${report.task}: note ${report.noteId} updated, fence re-parsed and verified\n`);
    }

    fs.writeFileSync(fillLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');

    process.stdout.write(
      `FILL-DECIDED-MODEL: tasks_named=${onlyTasks.length} ` +
        `entries_named=${[...fillEntries.values()].reduce((n, s) => n + s.size, 0)} ` +
        `entries_filled=${entriesFilled} notes_written=${notesWritten} write=${Boolean(args.write)} log=${fillLogPath}\n`,
    );
    if (!args.write) {
      process.stdout.write('DRY RUN: nothing was written to GitLab. Re-run with --write to apply.\n');
    }
    if (hadError) process.exit(1);
    return;
  }

  if (args.removeDecidedKey) {
    // THE REMOVE-DECIDED-KEY MODE (agent-core Task #507 rework r1) -- see
    // this file's own header, "THE REMOVE-DECIDED-KEY MODE", for the full
    // contract. Deliberately does NOT touch `DISPATCH_ENTRY_DECIDED_REMOVE_
    // KEYS`'s own blanket-by-name removal -- this mode only ever acts on
    // the exact (task, seq) pairs the caller named, for a key from the
    // separate, closed `SCOPED_DECIDED_REMOVE_KEYS` vocabulary, and refuses
    // outright rather than silently no-op when a named entry does not
    // actually carry that key.
    const removeLogPath = args.removeDecidedKeyLog || path.join(scratchDir(), DEFAULT_REMOVE_DECIDED_KEY_LOG_FILE);
    const onlyTasks = [...removeEntries.keys()];
    const { reports, errors } = await discoverReports(args.host, args.project, token, onlyTasks);
    let hadError = errors.length > 0;
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    // A Task named in --entries with no discovered report at all is its
    // own loud error -- never silently skipped, same discipline as
    // --clear-dispatch-tokens/--fill-decided-model above.
    const discoveredTasks = new Set(reports.map((r) => r.task));
    for (const t of onlyTasks) {
      if (!discoveredTasks.has(t)) {
        process.stderr.write(`ERROR: task #${t}: named in --entries but no finalized kekrop-task-report/1 report was found\n`);
        hadError = true;
      }
    }

    const allLogEntries = []; // {task, noteId, seq, path, from}
    let entriesRemoved = 0;
    let notesWritten = 0;

    for (const report of reports) {
      const entriesForTask = removeEntries.get(report.task);
      if (!entriesForTask) continue; // discovered via a different --task filter path -- not named here

      const rawBody = report.body;
      const fence = extractJsonFence(rawBody);
      if (!fence) {
        process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
        hadError = true;
        continue;
      }
      let obj;
      try {
        obj = JSON.parse(normalizeLF(fence.jsonText));
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
        hadError = true;
        continue;
      }

      const { dispatches, changes, missing, notPresent } = removeDecidedKeyAtEntries(obj.dispatches, args.key, entriesForTask);

      if (missing.length > 0) {
        process.stderr.write(
          `ERROR: task #${report.task}: --entries names seq(s) ${JSON.stringify(missing)} that do not exist ` +
            `on this report's own dispatches[] array\n`,
        );
        hadError = true;
      }
      if (notPresent.length > 0) {
        process.stderr.write(
          `ERROR: task #${report.task}: --entries names seq(s) ${JSON.stringify(notPresent)} whose entry does ` +
            `not carry "${args.key}" at all -- refusing to no-op silently\n`,
        );
        hadError = true;
      }

      const verb = args.write ? 'removed' : 'would remove';
      process.stdout.write(
        `TASK ${report.task}: ${verb}=${changes.length} seqs=${JSON.stringify(changes.map((c) => c.seq))} ` +
          `not_present=${JSON.stringify(notPresent)} missing=${JSON.stringify(missing)}\n`,
      );

      if (changes.length === 0) continue;
      entriesRemoved += changes.length;

      for (const c of changes) {
        allLogEntries.push({ task: report.task, noteId: report.noteId, seq: c.seq, path: c.path, from: c.from });
      }
      // Durable BEFORE any live write is even attempted -- identical
      // discipline to "THE LOG IS THE SAFETY NET" above.
      fs.writeFileSync(removeLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');

      if (!args.write) continue;

      const updatedObj = Object.assign({}, obj, { dispatches });
      const newJsonText = JSON.stringify(updatedObj, null, 2);
      const newBody = rawBody.slice(0, fence.jsonStart) + newJsonText + rawBody.slice(fence.jsonEnd);
      const outsideFenceExpected = rawBody.slice(0, fence.jsonStart) + rawBody.slice(fence.jsonEnd);

      let outcome;
      try {
        outcome = await writeLive(
          args.host,
          args.project,
          token,
          report.task,
          report.noteId,
          newBody,
          updatedObj,
          outsideFenceExpected,
        );
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: write attempt raised: ${e && e.stack ? e.stack : e}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after an unexpected error during a live write.\n');
        fs.writeFileSync(removeLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');
        process.exit(1);
      }
      if (!outcome.ok) {
        process.stderr.write(`ERROR: task #${report.task}: write-verify failed: ${outcome.reason}\n`);
        process.stderr.write('HARD STOP: refusing to touch any further Task after a write-verify mismatch.\n');
        fs.writeFileSync(removeLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');
        process.exit(1);
      }
      notesWritten++;
      process.stdout.write(`WROTE TASK ${report.task}: note ${report.noteId} updated, fence re-parsed and verified\n`);
    }

    fs.writeFileSync(removeLogPath, JSON.stringify(allLogEntries, null, 2), 'utf8');

    process.stdout.write(
      `REMOVE-DECIDED-KEY: key=${args.key} tasks_named=${onlyTasks.length} ` +
        `entries_named=${[...removeEntries.values()].reduce((n, s) => n + s.size, 0)} ` +
        `entries_removed=${entriesRemoved} notes_written=${notesWritten} write=${Boolean(args.write)} log=${removeLogPath}\n`,
    );
    if (!args.write) {
      process.stdout.write('DRY RUN: nothing was written to GitLab. Re-run with --write to apply.\n');
    }
    if (hadError) process.exit(1);
    return;
  }

  const schema = BASE_SCHEMA;

  if (args.dumpBaseline) {
    // READ-ONLY toward GitLab: generates a fresh baseline file at the given
    // path from the CURRENT, unfiltered drift picture, and exits. See "THE
    // BASELINE" in this file's own header for why this is the ONLY code
    // path in this script that ever writes a baseline file, and why that
    // alone does not put it into use -- a future --check run only reads
    // whatever file --baseline (or its default) names, which is a wholly
    // separate, later, human decision (review + commit) from generating one.
    const { reports, errors } = await discoverReports(args.host, args.project, token, args.tasks);
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    const result = {};
    let taskCount = 0;
    let tokenCount = 0;
    for (const report of reports) {
      const fence = extractJsonFence(report.body);
      if (!fence) {
        process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
        continue;
      }
      let obj;
      try {
        obj = JSON.parse(normalizeLF(fence.jsonText));
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
        continue;
      }
      const ctx = { removed: [], anomalies: [] };
      pruneUnknownKeys(schema, obj, '', ctx);
      const tokens = driftTokensFor(ctx);
      if (tokens.length === 0) continue;
      result[String(report.task)] = tokens;
      taskCount++;
      tokenCount += tokens.length;
    }

    fs.writeFileSync(args.dumpBaseline, JSON.stringify(result, null, 2) + '\n', 'utf8');
    process.stdout.write(`DUMP-BASELINE: wrote ${args.dumpBaseline} -- tasks=${taskCount} tokens=${tokenCount}\n`);
    process.stdout.write(
      'DUMP-BASELINE MODE: read-only toward GitLab -- nothing was sent to GitLab, nothing was logged. ' +
        'This file is NOT wired into any --check run automatically: review it (drop any Task you intend to ' +
        'repair rather than accept), then commit it like any other tracked change before --check will read it.\n',
    );
    return;
  }

  if (args.check) {
    // READ-ONLY schema-drift detector: same discovery and the same
    // pruneUnknownKeys walk the ordinary sweep uses, but NEVER writes
    // anything -- not a PUT, not even a --log file. See this file's own
    // header, "--check", for the exit-code contract.
    //
    // #454: baseline-aware by default (see "THE BASELINE" above) -- --full
    // restores the old, unfiltered picture in one flag.
    const baselinePath = args.baseline || DEFAULT_BASELINE_FILE;
    const baseline = args.full ? {} : loadBaseline(baselinePath);
    const baselineEntryCount = Object.keys(baseline).length;

    const { reports, errors } = await discoverReports(args.host, args.project, token, args.tasks);
    let hadCheckError = errors.length > 0;
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    // #453: --check used to look ONLY at ctx.removed (prunable unknown
    // keys) and silently ignore ctx.anomalies -- the same walk already
    // computes enum-violation/unexpected-null/date-only-timestamp/
    // missing-required/type-mismatch, but a --check run reported none of
    // them, so a report drifted in one of those ways read back "clean".
    // That gap is exactly why #452's seven prose-in-a-structured-field
    // reports were never caught by this detector: a string sitting where
    // the schema declares an object/array-or-null is a `type-mismatch`
    // anomaly, not an unknown key -- see docs/decisions/task-close.md's
    // "Mined-field validation gap and the --check blind spot" entry for the
    // reproduction. `--check` now treats a report with EITHER a removable
    // key OR any anomaly as drifted, and reports both.
    let reportsDrifted = 0;
    let keysFound = 0;
    let anomaliesFound = 0;
    let reportsBaselineAccepted = 0;
    for (const report of reports) {
      const fence = extractJsonFence(report.body);
      if (!fence) {
        process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
        hadCheckError = true;
        continue;
      }
      let obj;
      try {
        obj = JSON.parse(normalizeLF(fence.jsonText));
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
        hadCheckError = true;
        continue;
      }
      const ctx = { removed: [], anomalies: [] };
      pruneUnknownKeys(schema, obj, '', ctx);
      if (ctx.removed.length === 0 && ctx.anomalies.length === 0) continue;

      // #454: subtract whatever this Task's own baseline entry already
      // accepts — a report whose entire signature is already there
      // contributes nothing further and prints nothing, by design (see
      // "THE BASELINE" above). --full loaded an empty baseline above, so
      // baselineTokens is always empty there and every drifted report is
      // "new" — the exact pre-#454 behaviour, byte-for-byte.
      const baselineTokens = new Set(baseline[String(report.task)] || []);
      const newRemoved = ctx.removed.filter((r) => !baselineTokens.has(`unknown-key:${r.path}`));
      const newAnomalies = ctx.anomalies.filter((a) => !baselineTokens.has(`${a.kind}:${a.path}`));

      if (newRemoved.length === 0 && newAnomalies.length === 0) {
        reportsBaselineAccepted++;
        continue;
      }

      reportsDrifted++;
      keysFound += newRemoved.length;
      anomaliesFound += newAnomalies.length;
      process.stdout.write(
        `TASK ${report.task}: drifted=${newRemoved.length + newAnomalies.length} ` +
          `paths=${JSON.stringify(newRemoved.map((r) => r.path))} ` +
          `anomalies=${JSON.stringify(newAnomalies.map((a) => ({ kind: a.kind, path: a.path })))}\n`,
      );
    }
    process.stdout.write(
      `CHECK: reports_seen=${reports.length} reports_drifted=${reportsDrifted} keys_found=${keysFound} ` +
        `anomalies_found=${anomaliesFound} reports_baseline_accepted=${reportsBaselineAccepted} ` +
        `baseline_entries=${baselineEntryCount} mode=${args.full ? 'full' : 'since-baseline'}\n`,
    );
    process.stdout.write('CHECK MODE: read-only — no note was written, nothing was logged to disk.\n');
    if (reportsDrifted > 0 || hadCheckError) process.exit(1);
    return;
  }

  // The ordinary prune sweep's own --log default (Task #533) -- resolved
  // here, lazily, only when this mode actually runs and only when the
  // caller did NOT pass --log explicitly. See scratchDir()'s own header.
  if (!args.log) args.log = path.join(scratchDir(), DEFAULT_LOG_FILE);

  const { reports, errors } = await discoverReports(args.host, args.project, token, args.tasks);
  for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

  const allRemovals = []; // {task, noteId, path, value}
  const anomaliesByKind = new Map();
  let reportsWithRemovals = 0;
  let totalKeysRemoved = 0;
  let notesWritten = 0;
  let hadError = errors.length > 0;

  for (const report of reports) {
    // The ORIGINAL, un-normalized body is the splice base throughout — see
    // "WRITING BACK" above. Normalization is applied ONLY to the extracted
    // fence text, only to help JSON.parse, never to the bytes that get sent
    // back or used to locate the fence's own position.
    const rawBody = report.body;
    const fence = extractJsonFence(rawBody);
    if (!fence) {
      process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
      hadError = true;
      continue;
    }
    let obj;
    try {
      obj = JSON.parse(normalizeLF(fence.jsonText));
    } catch (e) {
      process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
      hadError = true;
      continue;
    }

    const ctx = { removed: [], anomalies: [] };
    const pruned = pruneUnknownKeys(schema, obj, '', ctx);

    for (const r of ctx.removed) {
      allRemovals.push({ task: report.task, noteId: report.noteId, path: r.path, value: r.value });
    }
    for (const a of ctx.anomalies) {
      const list = anomaliesByKind.get(a.kind) || [];
      list.push({ task: report.task, path: a.path });
      anomaliesByKind.set(a.kind, list);
    }

    // Durable BEFORE any live write is even attempted (see "THE LOG IS THE
    // SAFETY NET" above): a removal recorded here can never end up live
    // with no trace of it on disk, whatever happens next in this iteration.
    if (ctx.removed.length > 0) {
      fs.writeFileSync(args.log, JSON.stringify(allRemovals, null, 2), 'utf8');
    }

    const verb = args.write ? 'removed' : 'would remove';
    process.stdout.write(
      `TASK ${report.task}: ${verb}=${ctx.removed.length} paths=${JSON.stringify(ctx.removed.map((r) => r.path))} ` +
        `anomalies=${ctx.anomalies.length}\n`,
    );

    if (ctx.removed.length === 0) continue;
    reportsWithRemovals++;
    totalKeysRemoved += ctx.removed.length;

    if (!args.write) continue;

    const newJsonText = JSON.stringify(pruned, null, 2);
    const newBody = rawBody.slice(0, fence.jsonStart) + newJsonText + rawBody.slice(fence.jsonEnd);
    const outsideFenceExpected = rawBody.slice(0, fence.jsonStart) + rawBody.slice(fence.jsonEnd);

    let outcome;
    try {
      outcome = await writeLive(
        args.host,
        args.project,
        token,
        report.task,
        report.noteId,
        newBody,
        pruned,
        outsideFenceExpected,
      );
    } catch (e) {
      // An exception here (e.g. a network blip on the verification GET
      // after a successful PUT) must never propagate past this point with
      // the log for this Task's removals unflushed — it already was,
      // above, before this call was even made. Re-flush regardless (a
      // no-op if the array has not grown) and hard-stop rather than let the
      // uncaught rejection at the bottom of this file swallow the state.
      process.stderr.write(`ERROR: task #${report.task}: write attempt raised: ${e && e.stack ? e.stack : e}\n`);
      process.stderr.write('HARD STOP: refusing to touch any further Task after an unexpected error during a live write.\n');
      fs.writeFileSync(args.log, JSON.stringify(allRemovals, null, 2), 'utf8');
      process.exit(1);
    }
    if (!outcome.ok) {
      // Hard stop — report and exit non-zero, nothing further attempted.
      process.stderr.write(`ERROR: task #${report.task}: write-verify failed: ${outcome.reason}\n`);
      process.stderr.write('HARD STOP: refusing to touch any further Task after a write-verify mismatch.\n');
      fs.writeFileSync(args.log, JSON.stringify(allRemovals, null, 2), 'utf8');
      process.exit(1);
    }
    notesWritten++;
    process.stdout.write(`WROTE TASK ${report.task}: note ${report.noteId} updated, fence re-parsed and verified\n`);
  }

  fs.writeFileSync(args.log, JSON.stringify(allRemovals, null, 2), 'utf8');

  process.stdout.write(
    `SUMMARY: reports_seen=${reports.length} reports_with_removals=${reportsWithRemovals} ` +
      `keys_removed=${totalKeysRemoved} notes_written=${notesWritten} write=${Boolean(args.write)} ` +
      `log=${args.log}\n`,
  );
  if (!args.write) {
    process.stdout.write('DRY RUN: nothing was written to GitLab. Re-run with --write to apply.\n');
  }

  if (anomaliesByKind.size > 0) {
    process.stdout.write('ANOMALIES (reported, left untouched — never guessed at):\n');
    for (const [kind, list] of anomaliesByKind) {
      process.stdout.write(`  ${kind}: ${list.length}\n`);
      for (const item of list) process.stdout.write(`    task #${item.task}: ${item.path}\n`);
    }
  }

  if (hadError) process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(`ERROR: ${e && e.stack ? e.stack : e}\n`);
    process.exit(1);
  });
} else {
  // Reachable for testing without any network call. `BASE_SCHEMA` (#488) is
  // the same already-loaded schema object every call site above walks — a
  // test exercising `pruneUnknownKeys` against "the real schema" reads it
  // from here, never from a private `loadSchema`/`SCHEMA_FILE` pair (retired
  // in favour of `report-schema-store.cjs`'s own loader — see "Schema
  // loading" above).
  module.exports = {
    pruneUnknownKeys,
    BASE_SCHEMA,
    deepEqual,
    hostOf,
    normalizeLF,
    extractJsonFence,
    classifyReportNote,
    driftTokensFor,
    loadBaseline,
    repairModelField,
    repairKindField,
    repairKindFieldPositional,
    repairRemoveDecidedDispatchKeys,
    repairRemoveDecidedTopLevelKeys,
    repairDispatches,
    repairMissingQa,
    repairMissingReview,
    repairPipelineKind,
    repairBySeverityFold,
    repairReviewBySeverity,
    repairCodeUnmeasuredFields,
    repairReportFields,
    parseEntriesArg,
    clearDispatchEntries,
    fillDecidedModelEntries,
    buildFillDecidedModelCorrection,
    MODEL_NULL_DECIDED_VALUE,
    MODEL_NULL_DECIDED_REASON,
    DISPATCH_ENTRY_DECIDED_REMOVE_KEYS,
    TOP_LEVEL_DECIDED_REMOVE_KEYS,
    SCOPED_DECIDED_REMOVE_KEYS,
    removeDecidedKeyAtEntries,
  };
}
