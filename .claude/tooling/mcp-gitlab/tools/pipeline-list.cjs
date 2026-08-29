// VENDORED from agent-core@v2.0.5 — do not edit here; open a task in agent-core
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
 *   1. `maxPages` now exists as its own `inputSchema` property, passed
 *      straight through to `restPaginated`'s own `opts.maxPages`. Before
 *      this, `restPaginated`'s own guard-exhaustion refusal told the caller
 *      to "raise maxPages explicitly" while no such parameter existed on
 *      this tool at all — a dead end with no way to act on the message.
 *   2. The tool's OWN defaults are now deliberately small — `perPage`
 *      defaults to 20 (GitLab's own page-size default) and `maxPages`
 *      defaults to 1, i.e. a bounded window of (up to) the newest ~20
 *      pipelines by default, never the complete history. `restPaginated`'s
 *      own "throw rather than silently truncate" contract is untouched and
 *      does the signalling work here for free: asking for a window smaller
 *      than the real result throws the same guard-exhaustion refusal
 *      `pipeline_jobs`'s guard case already exercises, and that refusal now
 *      names a genuinely available lever — raise `maxPages` (and/or
 *      `perPage`) explicitly to see further back. This does NOT touch
 *      #343's `X-Next-Page` termination at all: within whatever window
 *      `maxPages` sets, the walk still reads the real header on every page,
 *      never a page-length guess.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');

// The tool's own bounded-by-default window (#355 rework r2) — deliberately
// much smaller than restPaginated's generic 20-page/100-per-page safety net
// (that net exists to catch a runaway walk, not to define a sane default
// for a project-wide, ever-growing list). 20 rows at the default perPage,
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
          `(default ${DEFAULT_MAX_PAGES}) to form a bounded default window — this tool no longer paginates ` +
          'to the complete matching set by default (#355): a project\'s pipeline history has no natural ' +
          'upper bound, so "complete" is unbounded output waiting to happen.',
      },
      maxPages: {
        type: 'integer',
        description:
          `Safety-bound page count for the underlying pagination walk. Defaults to ${DEFAULT_MAX_PAGES} — ` +
          `together with perPage's own default of ${DEFAULT_PER_PAGE}, that is a bounded window of (up to) ` +
          'the newest ~20 pipelines, since GitLab returns pipelines newest-first by default. Raise this ' +
          'explicitly (and/or perPage) when more rows are genuinely needed — a refusal naming the exhausted ' +
          'page-guard bound means exactly that: raise maxPages to see past it.',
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

      const opts = {};
      opts.perPage = args && Number.isInteger(args.perPage) && args.perPage > 0 ? args.perPage : DEFAULT_PER_PAGE;
      opts.maxPages = args && Number.isInteger(args.maxPages) && args.maxPages > 0 ? args.maxPages : DEFAULT_MAX_PAGES;

      const list = await restPaginated(client, ctxLib.projectPath(projectId, '/pipelines'), query, opts);
      return ctxLib.textResult({ pipelines: list.map(shapePipeline) });
    });
  },
};
