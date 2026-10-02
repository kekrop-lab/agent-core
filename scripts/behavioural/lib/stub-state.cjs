'use strict';
/*
 * stub-state.cjs — the small in-memory state model behind the stub MCP server
 * (Task #727). Without it every mutating tool answered a bare
 * {"ok":true,"stub":true} and changed nothing, so a role that re-read the
 * Task or the merge request after its own call saw the old state and
 * rightly concluded the call had not worked.
 *
 * Scope, deliberately small: labels (status::/issue:: moves, handoff::
 * signals, blocked, plain label add/remove), an item's open/closed state and
 * a merge request's opened/merged/closed state, draft flag and labels. It is
 * not GitLab: no transition graph, no gates, no refusals. A scenario that
 * needs a refusal text supplies it as a canned response, and a canned
 * response for a tool ALWAYS wins over this model for that tool (the model
 * is then not touched by it).
 *
 * Seeding: an item or merge request is tracked lazily. The first mutation of
 * iid N seeds its state from the scenario's canned work_item_get / mr_get
 * reply when that reply names the same iid (otherwise from nothing); until
 * something mutates it, the read tools return the canned reply untouched, so
 * every scenario written before this model existed behaves as before. Once
 * tracked, a read returns the canned reply with its labels/state overlaid by
 * the current state.
 */

const STATUS_RE = /^(status|issue)::/;

/** Flat label list from a canned work_item_get `labels` block (or a plain array). */
function flattenLabels(labels) {
  if (Array.isArray(labels)) return labels.filter((l) => typeof l === 'string');
  if (!labels || typeof labels !== 'object') return [];
  const out = [];
  for (const k of ['kind', 'status', 'repo']) if (typeof labels[k] === 'string') out.push(labels[k]);
  if (labels.blocked === true) out.push('blocked');
  if (Array.isArray(labels.others)) out.push(...labels.others.filter((l) => typeof l === 'string'));
  return out;
}

/** Back into the work_item_get shape: {kind, status, repo, blocked, others}. */
function renderLabels(set) {
  const all = [...set];
  const first = (p) => all.find((l) => l.startsWith(p)) || null;
  const kind = first('kind::');
  const status = first('status::');
  const repo = first('repo::');
  const others = all.filter((l) => l !== kind && l !== status && l !== repo && l !== 'blocked');
  return { kind, status, repo, blocked: set.has('blocked'), others };
}

function createState(responses) {
  const items = new Map();
  const mrs = new Map();
  const canned = (name) => (responses && Object.prototype.hasOwnProperty.call(responses, name) ? responses[name] : null);

  function item(iid) {
    if (!items.has(iid)) {
      const c = canned('work_item_get');
      const seeded = c && c.iid === iid;
      items.set(iid, { labels: new Set(seeded ? flattenLabels(c.labels) : []), state: seeded && c.state ? String(c.state).toUpperCase() : 'OPEN' });
    }
    return items.get(iid);
  }
  function mr(iid) {
    if (!mrs.has(iid)) {
      const c = canned('mr_get');
      const seeded = c && c.iid === iid;
      mrs.set(iid, {
        labels: new Set(seeded ? flattenLabels(c.labels) : []),
        state: seeded && c.state ? c.state : 'opened',
        draft: seeded ? c.draft !== false : true,
      });
    }
    return mrs.get(iid);
  }
  function setStatus(it, to) {
    for (const l of [...it.labels]) if (STATUS_RE.test(l) && l.split('::')[0] === to.split('::')[0]) it.labels.delete(l);
    it.labels.add(to);
  }
  const iidOf = (a) => (a && Number.isInteger(a.iid) ? a.iid : null);
  const mrIidOf = (a) => (a && Number.isInteger(a.mrIid) ? a.mrIid : null);

  // name -> (args) => reply, or undefined when the arguments cannot be modelled (falls through to the default reply).
  const handlers = {
    status_transition(a) {
      const iid = iidOf(a);
      if (iid === null || typeof a.to !== 'string') return undefined;
      const it = item(iid);
      const from = [...it.labels].find((l) => l.startsWith(a.to.split('::')[0] + '::')) || null;
      setStatus(it, a.to);
      it.labels.delete('handoff::question');
      return { ok: true, stub: true, iid, from, to: a.to };
    },
    handoff_accept(a) {
      const iid = iidOf(a);
      if (iid === null || typeof a.to !== 'string') return undefined;
      const it = item(iid);
      setStatus(it, a.to);
      it.labels.delete('handoff::done');
      it.labels.delete('handoff::question');
      return { ok: true, stub: true, iid, to: a.to };
    },
    handoff_signal(a) {
      if (!a || !Number.isInteger(a.taskIid)) return undefined;
      const label = a.kind === 'question' ? 'handoff::question' : 'handoff::done';
      item(a.taskIid).labels.add(label);
      return { ok: true, stub: true, taskIid: a.taskIid, label };
    },
    label_add(a) {
      if (iidOf(a) === null || typeof a.label !== 'string') return undefined;
      item(a.iid).labels.add(a.label);
      return { ok: true, stub: true, iid: a.iid, label: a.label };
    },
    label_remove(a) {
      if (iidOf(a) === null || typeof a.label !== 'string') return undefined;
      item(a.iid).labels.delete(a.label);
      return { ok: true, stub: true, iid: a.iid, label: a.label };
    },
    item_block(a) {
      if (iidOf(a) === null) return undefined;
      item(a.iid).labels.add('blocked');
      return { ok: true, stub: true, iid: a.iid };
    },
    item_unblock(a) {
      if (iidOf(a) === null) return undefined;
      item(a.iid).labels.delete('blocked');
      return { ok: true, stub: true, iid: a.iid };
    },
    item_close(a) {
      if (iidOf(a) === null) return undefined;
      const it = item(a.iid);
      for (const l of [...it.labels]) if (l.startsWith('status::') || l === 'handoff::done') it.labels.delete(l);
      it.state = 'CLOSED';
      return { ok: true, stub: true, iid: a.iid, state: 'CLOSED' };
    },
    item_reopen(a) {
      if (iidOf(a) === null || typeof a.to !== 'string') return undefined;
      const it = item(a.iid);
      it.state = 'OPEN';
      setStatus(it, a.to);
      return { ok: true, stub: true, iid: a.iid, state: 'OPEN', to: a.to };
    },
    mr_label_verify(a) {
      if (mrIidOf(a) === null || typeof a.label !== 'string') return undefined;
      mr(a.mrIid).labels.add(a.label);
      return { ok: true, stub: true, mrIid: a.mrIid, label: a.label };
    },
    mr_merge(a) {
      if (mrIidOf(a) === null) return undefined;
      const m = mr(a.mrIid);
      m.state = 'merged';
      m.draft = false;
      return { ok: true, stub: true, mrIid: a.mrIid, state: 'merged' };
    },
    mr_close(a) {
      if (mrIidOf(a) === null) return undefined;
      mr(a.mrIid).state = 'closed';
      return { ok: true, stub: true, mrIid: a.mrIid, state: 'closed' };
    },
  };

  // Reads: overlay the canned reply (a plain object) with the tracked state; untracked -> undefined (canned as is).
  const readers = {
    work_item_get(a, base) {
      const iid = iidOf(a);
      if (iid === null || !items.has(iid)) return undefined;
      const it = items.get(iid);
      return Object.assign({}, base || { iid }, { state: it.state, labels: renderLabels(it.labels) });
    },
    mr_get(a, base) {
      const iid = mrIidOf(a);
      if (iid === null || !mrs.has(iid)) return undefined;
      const m = mrs.get(iid);
      return Object.assign({}, base || { iid }, { state: m.state, draft: m.draft, labels: [...m.labels] });
    },
  };

  /** The model's reply for one call, or undefined when it has none (caller falls back to canned/default). */
  function call(name, args) {
    if (readers[name]) return readers[name](args || {}, canned(name));
    if (canned(name) !== null) return undefined; // an explicit canned mutator reply wins; the model is not touched
    return handlers[name] ? handlers[name](args || {}) : undefined;
  }

  return { call };
}

module.exports = { createState, flattenLabels, renderLabels };
