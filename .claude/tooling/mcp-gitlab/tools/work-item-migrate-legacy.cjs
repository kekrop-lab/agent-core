// VENDORED from agent-core@v2.18.1 — do not edit here; open a task in agent-core
/*
 * tools/work-item-migrate-legacy.cjs — `work_item_migrate_legacy` (#263,
 * sibling of #252's work-item family, parent #248). The ONE-OFF migration
 * half of #263's own Task text ("Read tolerates the legacy shapes —
 * permanently ... Write upgrades ... One-off migration of the open items
 * only"): rewrites every currently-OPEN item's description into the new
 * format wherever that can be done MECHANICALLY, and reports — never
 * writes — every item it cannot handle, naming it, rather than guessing.
 *
 * This tool is the ONLY place a genuinely legacy value is ever given a
 * chance to become a write: `work_item_create`/`work_item_update` already
 * require `dependsOn` as a fully-specified, schema-valid array whenever
 * they touch a description at all (never a partial set), so a raw legacy
 * string has never been able to reach GitLab through those two tools. Here
 * it can — which is exactly why every entry below is refused, by name,
 * unless it survives ALL of: (a) `policy.classifyLegacyDependsOn` reports a
 * mechanically parseable value (`legacy-list` or `legacy-none` — never
 * `legacy-prose` or `absent`), and (b) every bare-iid entry in it resolves,
 * by a live lookup, to an EXISTING Task or Issue on this project, whose
 * type becomes that entry's `kind` (`'unresolved'` is never written to
 * GitLab — only ever a real `'task'`/`'issue'`). Closed items are
 * deliberately never touched at all (never listed, never in scope) — this
 * project's own Task text: "Closed items are explicitly out of scope ...
 * for many of them no honest depends-on value exists at all", and writing
 * "none" there would be exactly the fabrication `policy.cjs`'s own
 * `PROJECT_CONFIG_SCHEMA` drift note and #263's Task text both already
 * refuse for other fields.
 *
 * DRY-RUN FIRST, ALWAYS EXPLICIT. `dryRun` is a REQUIRED boolean, never
 * defaulted — the same "never assume a project's own posture" discipline
 * `mr_merge`'s own `requireQaPassed` argument already established for this
 * tool family. `dryRun:true` makes NO GitLab write of any kind (no
 * `patchIssue` PUT for any item, mechanically fixable or not) — every
 * report line below is produced identically whether this call mutates or
 * not, so a dry run's own report IS this Task's proof of work, verbatim.
 *
 * NO relates_to LINK CREATION. `work-items.cjs`'s own `createRelatesToLinks`
 * (used by work_item_create/work_item_update) is decoration for navigation,
 * never the authoritative record — this tool deliberately does not call it:
 * migrating the authoritative `depends-on` field itself is this Task's own
 * Scope; a new decorative link on 19+ historical items is a separate,
 * heavier decision this Task was never asked to make.
 *
 * ARCHITECT-ONLY (this project's Task text: "the migration tool mutates
 * tracker items, which is the Architect's exclusive authority",
 * workflow.md §3). Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in the
 * SAME commit that adds this module — server.cjs's own tool-registry doc
 * comment ("Route the new tool name in the SAME commit that adds its
 * module") — and deliberately absent from every non-Architect role's own
 * ROLE_TOOL_MATRIX entry. A dry run is still Architect-only: it still reads
 * this project's currently-open items and is not a read any other role's
 * own READ_TOOLS entry has ever covered — no non-Architect execution role
 * has a legitimate need to run it at all.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

/**
 * Resolves every 'unresolved' (bare-iid, kind not yet known) entry in
 * `entries` against the live project, one at a time (deliberately serial —
 * a small per-item list, same convention `findUnresolvedInternalDependsOn`
 * already uses). Returns `{ok:true, entries}` with every entry's `kind`
 * replaced by the REAL `'task'`/`'issue'` GitLab reports, or
 * `{ok:false, reason}` naming the first entry that does not resolve to an
 * existing item — NEVER a guessed kind, and never a partial write.
 */
async function resolveUnresolvedKinds(client, fullPath, entries) {
  const resolved = [];
  for (const entry of entries) {
    if (entry.kind !== 'unresolved') {
      resolved.push(entry);
      continue;
    }
    // eslint-disable-next-line no-await-in-loop -- one small per-item list, deliberately serial (see file header)
    const node = await wi.fetchWorkItemNodeByIid(client, fullPath, entry.link);
    if (!node) {
      return { ok: false, reason: `depends-on entry #${entry.link} does not exist on this project — cannot resolve task/issue kind` };
    }
    const kind = node.workItemType && node.workItemType.name === 'Task' ? 'task' : 'issue';
    resolved.push({ link: entry.link, kind });
  }
  return { ok: true, entries: resolved };
}

/**
 * Removes the exact raw legacy `depends-on:` line — as reported verbatim by
 * `policy.classifyLegacyDependsOn`'s own `raw` field (`shaped.dependsOn.raw`
 * here) — from `text`, if that exact line is present. `work-items.cjs`'s
 * own `shapeWorkItem` doc comment is explicit that the legacy-tolerant read
 * NEVER drops text: "nothing preceding the header is discarded ... folded
 * into english". That is correct for READ, but it means the raw legacy
 * line is STILL sitting inside `shaped.description.english` (and, for an
 * item with no language header at all, inside `shaped.description.summary`
 * too, since the two are then the identical string) whenever this tool
 * reaches a mechanically-migratable item. Left alone, `renderDescription`
 * carries that old line straight through into the new body, right next to
 * the fresh fenced block it renders from `dependsOn` — a permanent
 * duplicate on every migrated item (review finding on this Task's own MR).
 * Never a regex reconstruction of "the depends-on line": the EXACT string
 * `classifyLegacyDependsOn` already matched is the one removed, line by
 * line, so there is nothing to get subtly wrong a second time. Returns
 * `{found:false, text}` (text unchanged) when that exact line is not
 * present in `text` — the caller decides what "not found" means for the
 * field it passed in; this function never guesses or partially matches.
 */
function stripLegacyDependsOnLine(text, raw) {
  if (typeof text !== 'string' || typeof raw !== 'string' || raw.trim() === '') {
    return { found: false, text };
  }
  const target = raw.trim();
  const lines = text.split('\n');
  const idx = lines.findIndex((line) => line.trim() === target);
  if (idx === -1) return { found: false, text };
  lines.splice(idx, 1);
  // Collapse the blank-line run the removed line leaves behind (it was a
  // standalone line, so both neighbours are commonly blank) down to a
  // single paragraph break, and drop a blank line stranded at either edge.
  const cleaned = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');
  return { found: true, text: cleaned };
}

module.exports = {
  name: 'work_item_migrate_legacy',
  description:
    'One-off migration of the currently-OPEN items only: rewrites each item\'s description into the new ' +
    'kekrop-depends-on/1 format wherever the legacy depends-on value is mechanically parseable (an explicit ' +
    '"none", or a comma list whose bare-iid entries all resolve to a real Task/Issue on this project). Every ' +
    'other item — a prose depends-on, or none at all — is reported by name/iid/reason and NEVER written to, ' +
    'never guessed. dryRun is REQUIRED: true reports only and mutates nothing; false performs the writes for ' +
    'every mechanically-migratable item. Closed items are never listed and never touched.',
  inputSchema: {
    type: 'object',
    properties: {
      dryRun: {
        type: 'boolean',
        description: 'REQUIRED. true: report only, no GitLab write. false: write the new-format description for every mechanically-migratable item.',
      },
      iids: {
        type: 'array',
        items: { type: 'integer' },
        description: 'Optional: restrict the sweep to these iids. Any iid not currently in state=opened is skipped and reported, never migrated. Omitted: every currently open Task/Issue on this project.',
      },
    },
    required: ['dryRun'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (typeof a.dryRun !== 'boolean') {
      return ctxLib.refusedResult('work_item_migrate_legacy requires a "dryRun" boolean — never assumed (dry-run-first, always explicit)');
    }
    if (a.iids !== undefined) {
      if (!Array.isArray(a.iids) || a.iids.some((v) => !Number.isInteger(v) || v <= 0)) {
        return ctxLib.refusedResult('"iids", when given, must be an array of positive integers');
      }
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);

      const openIssues = await wi.listIssues(client, projectId, { state: 'opened' });
      const openIidSet = new Set(openIssues.map((it) => it.iid));

      const requestedIids = Array.isArray(a.iids) && a.iids.length > 0 ? a.iids : Array.from(openIidSet);

      const alreadyNew = [];
      const migrated = [];
      const wouldMigrate = [];
      const cannotHandle = [];
      const skippedNotOpen = [];

      for (const iid of requestedIids) {
        if (!openIidSet.has(iid)) {
          skippedNotOpen.push({ iid, reason: 'not currently open — closed items are explicitly out of scope for this migration' });
          continue;
        }

        // eslint-disable-next-line no-await-in-loop -- one small sweep, deliberately serial (mirrors every other loop in this tool family)
        const node = await wi.fetchWorkItemNodeByIid(client, fullPath, iid);
        if (!node) {
          cannotHandle.push({ iid, title: null, reason: 'work item disappeared between the list and the read — re-run' });
          continue;
        }
        const shaped = wi.shapeWorkItem(node);
        const title = shaped.title;
        const format = shaped.dependsOn.format;

        if (format === 'new') {
          alreadyNew.push(iid);
          continue;
        }

        if (format === 'legacy-prose') {
          cannotHandle.push({
            iid,
            title,
            reason: `prose depends-on, not mechanically parseable — human decision required: ${JSON.stringify(shaped.dependsOn.raw)}`,
          });
          continue;
        }

        if (format === 'absent') {
          cannotHandle.push({
            iid,
            title,
            reason: 'no depends-on text at all — the true value is unknown; writing "none" would be fabrication (never done here)',
          });
          continue;
        }

        // format is 'legacy-list' or 'legacy-none' from here on — mechanically
        // parseable in shape; still needs every bare-iid entry's real
        // task/issue kind resolved before it can become a valid new-format
        // write.
        // eslint-disable-next-line no-await-in-loop -- one small per-item resolution, deliberately serial
        const resolvedKinds = await resolveUnresolvedKinds(client, fullPath, shaped.dependsOn.entries);
        if (!resolvedKinds.ok) {
          cannotHandle.push({ iid, title, reason: resolvedKinds.reason });
          continue;
        }

        // Strip the raw legacy line out of `english` before it is rendered
        // into the new body — see stripLegacyDependsOnLine's own doc
        // comment for why leaving it in place duplicates the field. A
        // legacy-list/legacy-none item's raw line was matched on its own
        // line by classifyLegacyDependsOn (never the mid-paragraph "mention"
        // fallback, which only ever yields legacy-prose — file header), so
        // it is expected to be found verbatim; if it is not, refuse rather
        // than risk shipping the duplicate this fix exists to prevent.
        const strippedEnglish = stripLegacyDependsOnLine(shaped.description.english, shaped.dependsOn.raw);
        if (!strippedEnglish.found) {
          cannotHandle.push({
            iid,
            title,
            reason: `legacy depends-on line not found verbatim in the body text — refusing rather than risk a duplicate: ${JSON.stringify(shaped.dependsOn.raw)}`,
          });
          continue;
        }
        // Strip the same raw legacy line out of `summary` too, UNCONDITIONALLY
        // — never gated on `summary === english`. That equality only proxies
        // the no-header case (where `splitLegacyDescriptionBody` folds the
        // same string into both fields); when a language header IS present,
        // `summary` and `english` can differ while BOTH independently still
        // contain the exact same raw legacy line verbatim — once folded into
        // `english` as leading text, once folded into `summary` from inside
        // the `**RU:** ...` header block itself (review finding, round 2).
        // Gating on equality then skips the summary strip entirely, so the
        // raw line silently survives inside the rendered header even though
        // `english`'s copy was removed and `renderCheck.ok` reports true.
        // `stripLegacyDependsOnLine` is already a safe no-op — `{found:false,
        // text}` unchanged — when the line is not present in `summary`, so
        // calling it unconditionally costs nothing in the ordinary
        // real-header case where `summary` never contains the line at all.
        const cleanSummary = stripLegacyDependsOnLine(shaped.description.summary, shaped.dependsOn.raw).text;

        const renderCheck = policy.renderDescription({
          summary: cleanSummary,
          summaryLanguage: shaped.description.summaryLanguage,
          english: strippedEnglish.text,
          dependsOn: resolvedKinds.entries,
        });
        if (!renderCheck.ok) {
          cannotHandle.push({ iid, title, reason: `rendered description failed validation: ${renderCheck.reason}` });
          continue;
        }

        if (a.dryRun) {
          wouldMigrate.push({ iid, title, dependsOn: resolvedKinds.entries });
        } else {
          // eslint-disable-next-line no-await-in-loop -- one small sweep, deliberately serial
          await wi.patchIssue(client, projectId, iid, { description: renderCheck.text });
          migrated.push({ iid, title, dependsOn: resolvedKinds.entries });
        }
      }

      return ctxLib.textResult({
        dryRun: a.dryRun,
        totalChecked: requestedIids.length,
        alreadyNew,
        wouldMigrate: a.dryRun ? wouldMigrate : undefined,
        migrated: a.dryRun ? undefined : migrated,
        cannotHandle,
        skippedNotOpen,
      });
    });
  },
};
