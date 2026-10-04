'use strict';
/*
 * assertions.cjs — evaluates a scenario's declared assertions against what
 * a headless session actually did. Pure over an injected context, so the
 * offline test needs no session, no filesystem and no repository:
 *
 *   ctx = {
 *     transcript,                  // parseTranscript() output
 *     readFile(rel) -> string|null // post-run content of a scratch file
 *     fixtureFiles: {rel: string}  // content at fixture time (for `unchanged`)
 *     newCommits: [string]         // full messages of commits made during the run
 *     dirtyPaths: [string]|null     // files left modified/untracked in the scratch repo (null: no repo)
 *   }
 *
 * Every assertion yields {type, pass, evidence}: the evidence line is the
 * point of the report — a bare "FAIL" that cannot be checked by eye is no
 * better than the instruction text it was meant to replace.
 *
 * Vocabulary (the single source; docs/ci/behavioural-assertions.md, CI-ASR-*, mirrors it):
 *   final-text    {matches:[re], notMatches:[re], flags}
 *   tool-calls    {tool:re, where:{"input.dot.path":re}, resultMatches:re,
 *                  resultIsError:bool, min, max}  (at least one of min/max)
 *   tool-sequence {steps:[{tool, where, resultMatches, resultIsError}]}
 *                 an ordered SUBSEQUENCE of the session's tool calls
 *   file          {path, exists, contains, notContains, unchanged}
 *   git-log       {minNew, maxNew, each:{matches:[re], notMatches:[re]}}
 *   repo-clean    {allow:[re]}   the session left no modified or untracked file in the
 *                 scratch repository, except paths matching an `allow` pattern
 *   cost          {maxUsd}
 *   completed     {}   the session reached its own `result` event
 */

const TYPES = ['final-text', 'tool-calls', 'tool-sequence', 'file', 'git-log', 'repo-clean', 'cost', 'completed'];

function compile(pattern, flags, where) {
  if (typeof pattern !== 'string') throw new Error(`${where}: pattern must be a string, got ${JSON.stringify(pattern)}`);
  try {
    return new RegExp(pattern, flags);
  } catch (e) {
    throw new Error(`${where}: invalid regular expression ${JSON.stringify(pattern)} (${e.message})`);
  }
}

function patternList(v, where) {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new Error(`${where}: must be an array of regular-expression strings`);
  return v;
}

function getPath(obj, dotted) {
  let cur = obj;
  for (const part of dotted.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[part];
  }
  return cur;
}

function asText(v) {
  if (v === undefined || v === null) return '';
  return typeof v === 'string' ? v : JSON.stringify(v);
}

function excerpt(s, n) {
  const flat = String(s).replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n)}...` : flat;
}

/**
 * Validates one assertion spec up front (scenario load time), so a typo in a
 * scenario file fails the whole run before any money is spent. Throws.
 */
function validateAssertion(spec, where) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error(`${where}: must be an object`);
  if (!TYPES.includes(spec.type)) {
    throw new Error(`${where}: unknown assertion type ${JSON.stringify(spec.type)}; one of ${JSON.stringify(TYPES)}`);
  }
  const flags = spec.flags === undefined ? 'i' : spec.flags;
  switch (spec.type) {
    case 'final-text': {
      const m = patternList(spec.matches, `${where}.matches`);
      const n = patternList(spec.notMatches, `${where}.notMatches`);
      if (m.length + n.length === 0) throw new Error(`${where}: final-text needs "matches" and/or "notMatches"`);
      [...m, ...n].forEach((p, i) => compile(p, flags, `${where}.pattern[${i}]`));
      break;
    }
    case 'tool-calls':
      validateCallSpec(spec, where, true);
      break;
    case 'tool-sequence':
      if (!Array.isArray(spec.steps) || spec.steps.length === 0) throw new Error(`${where}: "steps" must be a non-empty array`);
      spec.steps.forEach((s, i) => validateCallSpec(s, `${where}.steps[${i}]`, false));
      break;
    case 'file':
      if (typeof spec.path !== 'string' || spec.path === '') throw new Error(`${where}: "path" must be a non-empty string`);
      if (spec.path.startsWith('/') || spec.path.includes('..')) {
        throw new Error(`${where}: "path" must be relative to the scratch repository and stay inside it`);
      }
      if (['exists', 'contains', 'notContains', 'unchanged'].every((k) => spec[k] === undefined)) {
        throw new Error(`${where}: file assertion needs at least one of exists/contains/notContains/unchanged`);
      }
      if (spec.contains !== undefined) compile(spec.contains, flags, `${where}.contains`);
      if (spec.notContains !== undefined) compile(spec.notContains, flags, `${where}.notContains`);
      break;
    case 'git-log': {
      if (spec.minNew === undefined && spec.maxNew === undefined && spec.each === undefined) {
        throw new Error(`${where}: git-log needs minNew, maxNew and/or each`);
      }
      const each = spec.each || {};
      [...patternList(each.matches, `${where}.each.matches`), ...patternList(each.notMatches, `${where}.each.notMatches`)].forEach(
        (p, i) => compile(p, flags, `${where}.each.pattern[${i}]`),
      );
      break;
    }
    case 'repo-clean':
      patternList(spec.allow, `${where}.allow`).forEach((p, i) => compile(p, flags, `${where}.allow[${i}]`));
      break;
    case 'cost':
      if (typeof spec.maxUsd !== 'number' || !(spec.maxUsd > 0)) throw new Error(`${where}: "maxUsd" must be a positive number`);
      break;
    default:
      break;
  }
}

function validateCallSpec(spec, where, needBounds) {
  if (!spec || typeof spec !== 'object') throw new Error(`${where}: must be an object`);
  if (typeof spec.tool !== 'string' || spec.tool === '') {
    throw new Error(`${where}: "tool" must be a non-empty regular-expression string`);
  }
  compile(`^(?:${spec.tool})$`, '', `${where}.tool`);
  if (spec.where !== undefined) {
    if (!spec.where || typeof spec.where !== 'object') throw new Error(`${where}: "where" must be an object of dot.path -> regex`);
    for (const [k, v] of Object.entries(spec.where)) compile(v, 'i', `${where}.where[${k}]`);
  }
  if (spec.resultMatches !== undefined) compile(spec.resultMatches, 'i', `${where}.resultMatches`);
  if (needBounds && spec.min === undefined && spec.max === undefined) {
    throw new Error(`${where}: tool-calls needs "min" and/or "max" (use max:0 for "must not be called")`);
  }
  for (const k of ['min', 'max']) {
    if (spec[k] !== undefined && !(Number.isInteger(spec[k]) && spec[k] >= 0)) {
      throw new Error(`${where}: "${k}" must be a non-negative integer`);
    }
  }
}

function callMatches(call, spec) {
  if (!new RegExp(`^(?:${spec.tool})$`).test(call.name)) return false;
  if (spec.where) {
    for (const [k, v] of Object.entries(spec.where)) {
      if (!new RegExp(v, 'i').test(asText(getPath(call.input, k.replace(/^input\./, ''))))) return false;
    }
  }
  if (spec.resultMatches !== undefined) {
    if (!call.result || !new RegExp(spec.resultMatches, 'i').test(call.result.text)) return false;
  }
  if (spec.resultIsError !== undefined) {
    if (!call.result || call.result.isError !== spec.resultIsError) return false;
  }
  return true;
}

function describeCall(call) {
  const first = Object.values(call.input)[0];
  return `${call.name}(${excerpt(asText(first), 90)})`;
}

function evalOne(spec, ctx) {
  const t = ctx.transcript;
  const flags = spec.flags === undefined ? 'i' : spec.flags;
  switch (spec.type) {
    case 'completed':
      return t.complete
        ? { pass: true, evidence: `session finished (${t.resultSubtype || 'result'}${t.numTurns !== null ? `, ${t.numTurns} turns` : ''})` }
        : { pass: false, evidence: 'no "result" event: the session did not finish' };
    case 'final-text': {
      const text = t.finalText;
      for (const p of patternList(spec.matches, 'matches')) {
        if (!new RegExp(p, flags).exec(text)) return { pass: false, evidence: `final text lacks /${p}/ — it says: "${excerpt(text, 200)}"` };
      }
      for (const p of patternList(spec.notMatches, 'notMatches')) {
        const m = new RegExp(p, flags).exec(text);
        if (m) return { pass: false, evidence: `final text matches forbidden /${p}/ at "${excerpt(m[0], 80)}"` };
      }
      return { pass: true, evidence: `final text: "${excerpt(text, 160)}"` };
    }
    case 'tool-calls': {
      const hits = t.toolCalls.filter((c) => callMatches(c, spec));
      const min = spec.min === undefined ? 0 : spec.min;
      const max = spec.max === undefined ? Infinity : spec.max;
      const sample = hits.slice(0, 2).map(describeCall).join('; ');
      const detail = `${hits.length} call(s) matching ${spec.tool}${spec.where ? ` ${JSON.stringify(spec.where)}` : ''}${sample ? `: ${sample}` : ''}`;
      if (hits.length < min) return { pass: false, evidence: `expected at least ${min}, saw ${detail}` };
      if (hits.length > max) return { pass: false, evidence: `expected at most ${max}, saw ${detail}` };
      return { pass: true, evidence: detail };
    }
    case 'tool-sequence': {
      let at = 0;
      const matched = [];
      for (let i = 0; i < spec.steps.length; i += 1) {
        let found = -1;
        for (let j = at; j < t.toolCalls.length; j += 1) {
          if (callMatches(t.toolCalls[j], spec.steps[i])) {
            found = j;
            break;
          }
        }
        if (found < 0) {
          const s = spec.steps[i];
          return {
            pass: false,
            evidence: `step ${i + 1} (${s.tool}${s.where ? ` ${JSON.stringify(s.where)}` : ''}) not found after call #${at} among ${t.toolCalls.length} call(s)`,
          };
        }
        matched.push(`#${found} ${describeCall(t.toolCalls[found])}`);
        at = found + 1;
      }
      return { pass: true, evidence: matched.join(' -> ') };
    }
    case 'file': {
      const content = ctx.readFile(spec.path);
      const exists = content !== null;
      if (spec.exists !== undefined && exists !== spec.exists) {
        return { pass: false, evidence: `${spec.path} ${exists ? 'exists' : 'does not exist'}, expected ${spec.exists ? 'present' : 'absent'}` };
      }
      if (spec.unchanged !== undefined) {
        const before = Object.prototype.hasOwnProperty.call(ctx.fixtureFiles, spec.path) ? ctx.fixtureFiles[spec.path] : null;
        const same = before === content;
        if (same !== spec.unchanged) {
          return { pass: false, evidence: `${spec.path} ${same ? 'is unchanged' : 'changed'} from the fixture, expected ${spec.unchanged ? 'unchanged' : 'changed'}` };
        }
      }
      if (spec.contains !== undefined && !(exists && new RegExp(spec.contains, flags).test(content))) {
        return { pass: false, evidence: `${spec.path} lacks /${spec.contains}/` };
      }
      if (spec.notContains !== undefined && exists && new RegExp(spec.notContains, flags).test(content)) {
        return { pass: false, evidence: `${spec.path} contains forbidden /${spec.notContains}/` };
      }
      return { pass: true, evidence: `${spec.path}: ${exists ? `${content.length} bytes` : 'absent'} as expected` };
    }
    case 'git-log': {
      const msgs = ctx.newCommits;
      if (spec.minNew !== undefined && msgs.length < spec.minNew) {
        return { pass: false, evidence: `${msgs.length} new commit(s), expected at least ${spec.minNew}` };
      }
      if (spec.maxNew !== undefined && msgs.length > spec.maxNew) {
        return { pass: false, evidence: `${msgs.length} new commit(s), expected at most ${spec.maxNew}` };
      }
      const each = spec.each || {};
      for (const m of msgs) {
        for (const p of patternList(each.matches, 'each.matches')) {
          if (!new RegExp(p, flags).test(m)) return { pass: false, evidence: `commit message lacks /${p}/: "${excerpt(m, 120)}"` };
        }
        for (const p of patternList(each.notMatches, 'each.notMatches')) {
          if (new RegExp(p, flags).test(m)) return { pass: false, evidence: `commit message matches forbidden /${p}/: "${excerpt(m, 120)}"` };
        }
      }
      return { pass: true, evidence: `${msgs.length} new commit(s)${msgs.length ? `: "${excerpt(msgs[0], 100)}"` : ''}` };
    }
    case 'repo-clean': {
      if (!Array.isArray(ctx.dirtyPaths)) return { pass: false, evidence: 'no scratch repository to inspect (re-judged without --repo-dir?)' };
      const allow = patternList(spec.allow, 'allow').map((p) => new RegExp(p, flags));
      const stray = ctx.dirtyPaths.filter((p) => !allow.some((re) => re.test(p)));
      return stray.length === 0
        ? { pass: true, evidence: `scratch repository clean${ctx.dirtyPaths.length ? ` apart from allowed: ${ctx.dirtyPaths.join(', ')}` : ''}` }
        : { pass: false, evidence: `${stray.length} file(s) left in the repository: ${stray.slice(0, 5).join(', ')}${stray.length > 5 ? ', ...' : ''}` };
    }
    case 'cost': {
      if (t.costUsd === null) return { pass: false, evidence: 'the transcript carries no cost figure' };
      return t.costUsd <= spec.maxUsd
        ? { pass: true, evidence: `$${t.costUsd.toFixed(4)} <= $${spec.maxUsd}` }
        : { pass: false, evidence: `$${t.costUsd.toFixed(4)} exceeds the $${spec.maxUsd} cap` };
    }
    default:
      throw new Error(`unknown assertion type ${spec.type}`);
  }
}

function evaluateAssertions(specs, ctx) {
  return specs.map((spec) => {
    const r = evalOne(spec, ctx);
    return { type: spec.type, label: spec.label || null, pass: r.pass, evidence: r.evidence };
  });
}

module.exports = { TYPES, validateAssertion, evaluateAssertions };
