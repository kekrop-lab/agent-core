// VENDORED from agent-core@v2.39.2 — do not edit here; open a task in agent-core
/*
 * tools/pipeline-list.cjs — lists pipelines (#257's own Scope line:
 * "pipeline_list, pipeline_get (id, kind, status, duration in the shape the
 * report records)"). Optional filters pass through to GitLab's own query
 * parameters; each entry is reshaped to the same field names pipeline_get
 * returns for one pipeline, so a caller can use either tool's output
 * interchangeably.
 *
 * PAGINATION (#330): this tool accepted a `perPage` argument but never went
 * past that one page — a bound that was never signalled to the caller, so a
 * ref/status filter matching more pipelines than `perPage` silently lost
 * the rest. Decision recorded here rather than left implicit: full
 * pagination via gitlab.cjs's own `restPaginated` (#327's shared helper),
 * the same choice every other reader in this Task made.
 *
 * REWORK r1 (#330): reconsidered whether the "always full pagination" call
 * is still right now that its cost is visible (a recency lookup that used
 * to pass `perPage: 2` for "the 2 most recent" now walks the complete
 * history). Kept full pagination at the time, on the theory that a
 * project's pipeline history is not the kind of unbounded growth that makes
 * a hard cap worth keeping.
 *
 * REWORK r2 (#355) — that theory was wrong, measured live against project
 * 3's own history: `{ref: "master", perPage: 100}` returned 375 pipelines,
 * ~101 KB on one line — unusable in an agent's context, and it only gets
 * worse as the project keeps building. A pipeline list, unlike (say) the
 * items on one milestone or the jobs on one pipeline, has NO natural upper
 * bound: it grows by one row on every push, forever, and "the complete
 * matching set" was never actually what a caller needed — the release
 * checklist wants the release branch's OWN recent pipeline, CI-wait polling
 * wants the newest one, a recency lookup wants the top few. GitLab's own
 * default pipeline order is already newest-first, so "the newest N" is a
 * real, useful default, never an arbitrary cut. Two changes:
 *
 *   1. `maxPages` now exists as its own `inputSchema` property.
 *   2. The tool's OWN defaults became deliberately small — `perPage`
 *      defaults to 20 (GitLab's own page-size default) and `maxPages`
 *      defaults to 1.
 *
 * r2 implemented that "small window" default by simply lowering the bound it
 * passed to `restPaginated`'s own `opts.maxPages` — reusing `restPaginated`
 * for the default call too. That was the actual defect fixed here in
 * REWORK r3: `restPaginated`'s own contract is "exhausting the bound THROWS
 * — never silently return a partial list" (right for ITS level: a caller who
 * explicitly raised `maxPages` and still hit the wall genuinely needs to
 * know the walk stopped short). But a *default* call is not that caller —
 * nobody asked for completeness, so there is no "silent partial list" to
 * warn about in the first place. Because ANY live project's pipeline history
 * is longer than a 20-row window, r2's reuse meant the bound was hit, and
 * therefore thrown, on literally every default call — "a bounded window of
 * the newest ~20" was never actually reachable; it was a guaranteed refusal
 * wearing a window's description.
 *
 * The fix keeps two genuinely different modes, chosen by whether the caller
 * supplied `maxPages` at all — never by redefining what the parameter means,
 * and reusing `restPaginated`'s own loop and its own `X-Next-Page`-header
 * termination for BOTH modes, rather than a second hand-rolled walk:
 *
 *   - `maxPages` OMITTED (the default path): calls `restPaginated` with the
 *     explicit, opt-in `opts.onExhaustion: 'return'` (see gitlab.cjs's own
 *     doc comment on that option) — "take the newest `perPage * maxPages`
 *     rows and return them" is a deliberate cut, GitLab already orders
 *     pipelines newest-first, so this is a real window, never a silent
 *     truncation masquerading as a complete list (nothing here ever claims
 *     completeness). `restPaginated`'s ordinary throw-on-exhaustion contract
 *     never fires for this path.
 *   - `maxPages` GIVEN explicitly: the caller is opting into a real,
 *     bound-checked full walk — this still goes through `restPaginated`'s
 *     default `onExhaustion: 'throw'` behaviour, together with its "throws
 *     rather than silently returning a partial list" guarantee: if even
 *     that explicit bound is exhausted before the true end, this call
 *     throws, naming `maxPages` as the lever to raise further, exactly like
 *     `restPaginated`'s own doc comment promises every other caller.
 *     `restPaginated` itself is not modified for this pre-existing caller
 *     shape, and its behaviour for every other caller is unchanged.
 *
 * This does NOT touch #343's `X-Next-Page` termination at all: both modes
 * read the real header on every page via `restPaginated`, never a
 * page-length guess — the default window path simply stops after its own
 * bounded number of pages when `onExhaustion: 'return'` fires; it never
 * claims to have reached the true end in the first place, so it has no
 * termination correctness to get wrong.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');

// The tool's own bounded-by-default window (#355 rework r2, kept in rework
// r3) — deliberately much smaller than restPaginated's generic
// 20-page/100-per-page safety net (that net exists to catch a runaway walk
// on a caller who asked for the true end, not to define a sane default for
// a project-wide, ever-growing list). 20 rows at the default perPage,
// GitLab's own newest-first order, is "the newest ~20 pipelines" — small
// enough to fit an agent's context, large enough to be useful for the
// release-checklist / CI-wait / recency callers this tool actually serves.
const DEFAULT_PER_PAGE = 20;
const DEFAULT_MAX_PAGES = 1;

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header) —
// #289 rework r3, line 513.
function shapePipeline(p) {
  return {
    id: p.id,
    kind: p.source,
    status: p.status,
    ref: p.ref,
    sha: p.sha,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    webUrl: p.web_url,
  };
}

module.exports = {
  name: 'pipeline_list',
  description: 'Lists pipelines, optionally filtered by ref/status.',
  inputSchema: {
    type: 'object',
    properties: {
      ref: { type: 'string', description: 'Filter by branch/tag ref.' },
      status: { type: 'string', description: 'Filter by pipeline status (e.g. "failed", "success").' },
      perPage: {
        type: 'integer',
        description:
          `Page SIZE for each underlying request. Defaults to ${DEFAULT_PER_PAGE}. Paired with maxPages ` +
          `(default ${DEFAULT_MAX_PAGES}) to form the default window's own size — see maxPages for what ` +
          'happens when the real history is longer than that window.',
      },
      maxPages: {
        type: 'integer',
        description:
          `Left OMITTED (the default): a bounded window of (up to) the newest perPage*maxPages pipelines ` +
          `— ${DEFAULT_PER_PAGE * DEFAULT_MAX_PAGES} rows at the defaults — since GitLab returns pipelines ` +
          'newest-first by default. This is a deliberate "take the newest N and return them" cut, never a ' +
          'partial-list truncation: a history longer than the window returns rows, it never throws. Given ' +
          'EXPLICITLY: opts into a real, bound-checked walk toward the true end of the list instead (this ' +
          'tool\'s underlying restPaginated helper) — if even that explicit bound is exhausted before reaching ' +
          'the true end, the call throws naming this same parameter as the lever to raise further, never ' +
          'silently returning a partial list shaped like a complete one.',
      },
    },
    additionalProperties: false,
  },
  async handler(args) {
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const query = {};
      if (args && typeof args.ref === 'string' && args.ref.trim() !== '') query.ref = args.ref;
      if (args && typeof args.status === 'string' && args.status.trim() !== '') query.status = args.status;

      const perPage = args && Number.isInteger(args.perPage) && args.perPage > 0 ? args.perPage : DEFAULT_PER_PAGE;
      const explicitMaxPages = !!(args && Number.isInteger(args.maxPages) && args.maxPages > 0);
      const maxPages = explicitMaxPages ? args.maxPages : DEFAULT_MAX_PAGES;

      const reqPath = ctxLib.projectPath(projectId, '/pipelines');
      const opts = { perPage, maxPages };
      // maxPages omitted: the caller never asked for completeness, so
      // exhausting this tool's own small default window is a deliberate cut
      // to return, never an error to throw (see this file's own header).
      if (!explicitMaxPages) opts.onExhaustion = 'return';
      const list = await restPaginated(client, reqPath, query, opts);

      return ctxLib.textResult({ pipelines: list.map(shapePipeline) });
    });
  },
};
