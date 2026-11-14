// tests/lib/ci-rules-eval.cjs — a small evaluator of the `rules:` of a CI job, so a test can say which pipelines a
// shipped fragment puts the job into (facts CI-FP-1..5). Node core only, no GitLab, no network.
//
// What it models, and where each choice was MEASURED on the project's own GitLab CE (not assumed from the docs):
//   * `if:` expressions of the subset the fragments use: `$VAR`, "literal", /regex/, `==`, `!=`, `=~`, `!~`, `&&`,
//     `||`, parentheses; an unset variable is null.
//   * `changes: {paths: [...]}`: a path is expanded for `$VAR` / `${VAR}` from the variables of the job, then matched
//     with Ruby File.fnmatch semantics (FNM_PATHNAME, FNM_DOTMATCH, FNM_EXTGLOB), the way GitLab matches it:
//       `*` and `?` never cross a `/`; a `**/` matches zero or more directories; a `**` that is not followed by `/`
//       acts as `*` (so `docs/**` matches no file in a subdirectory of docs); `{a,b}` alternation; a dot file is matched
//       by `*`; the match is case sensitive; a bare directory name matches no file; a path list is an OR.
//     Variables in `paths` expand from the job's own variables, defaults job and hook included, but NOT from the
//     `variables:` of the rule; an undefined variable leaves a path that matches nothing.
//   * `compare_to` is not evaluated: the caller passes the files the merge request changes against that ref.
//   * The first rule whose `if` is true (and whose `changes`, when given, match) decides; a rule with `when: never`
//     excludes the job; no rule matching excludes the job.
//
// The measurement record (a throwaway branch with a probe-only .gitlab-ci.yml, since deleted; every probe job had
// `rules: [{if: $CI_PIPELINE_SOURCE == "push", changes: {paths: [P]}}]`, and "in" means the job was created):
//   pipeline 12475, push changing docs/ci/probe.txt and .claude/probe-dot.txt (before = the previous push):
//     in:  docs/ci/**/*  ($PROBE_HIT, ${PROBE_HIT}, $PROBE_DIR/**/* with PROBE_DIR=docs/ci, and a job-level
//          variable $PJ all in); compare_to literal and compare_to: $PROBE_REF; **/*.txt; **/probe.txt;
//          {zzz,docs/ci}/*.txt; docs/**/*.{md,txt}; .claude/**/*
//     out: nonexistent/**/*; $PROBE_MISS; $PROBE_DIR/zzz/**/*; $NOPE_UNDEFINED/**/* and $NOPE_UNDEFINED (undefined
//          variable); a rule-level `variables: {RJ: ...}` read as $RJ in paths; *.txt; docs/*.txt; docs; docs/**
//   pipeline 12477, push changing probe-root.txt (root) and .gitlab-ci.yml:
//     in:  *.txt; **/*.txt; **/probe-root.txt; **/*; probe-root.txt; a list [nonexistent/**/*, probe-root.txt] (OR);
//          **/*.{ts,txt}
//     out: PROBE-ROOT.TXT (case sensitive)
// Pipeline 12474 (the first push of the branch) was cancelled and carries no evidence. Everything else in this file
// (the `if:` grammar, resolveJob's extends merge, `when: never`) is modelled from GitLab's documentation, not measured.
//
// Deliberately NOT modelled: `exists:`, `allow_failure` of a rule, `workflow:` rules, rule-level `variables:`.

'use strict';

// ---- glob -------------------------------------------------------------------------------------------------
function expandBraces(glob) {
  const open = glob.indexOf('{');
  if (open === -1) return [glob];
  let depth = 0;
  let close = -1;
  for (let i = open; i < glob.length; i++) {
    if (glob[i] === '{') depth++;
    else if (glob[i] === '}') {
      depth--;
      if (depth === 0) { close = i; break; }
    }
  }
  if (close === -1) return [glob];
  const parts = [];
  let cur = '';
  depth = 0;
  for (const ch of glob.slice(open + 1, close)) {
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    cur += ch;
  }
  parts.push(cur);
  const head = glob.slice(0, open);
  const tail = glob.slice(close + 1);
  return parts.flatMap((p) => expandBraces(head + p + tail));
}

function plainGlobToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*' && glob[i + 2] === '/' && (i === 0 || glob[i - 1] === '/')) {
        re += '(?:[^/]+/)*'; // `**/`: zero or more whole directories
        i += 2;
      } else {
        while (glob[i + 1] === '*') i++; // `**` not followed by `/` is a single `*`
        re += '[^/]*';
      }
    } else if (ch === '?') {
      re += '[^/]';
    } else {
      re += ch.replace(/[.+^$()|\\[\]{}]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

/** True when the repository-root-relative `file` matches the GitLab `changes:paths` pattern. */
function globMatches(glob, file) {
  return expandBraces(glob).some((g) => plainGlobToRegExp(g).test(file));
}

// ---- variables --------------------------------------------------------------------------------------------
function expandVars(text, vars) {
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (m, a, b) => {
    const v = vars[a || b];
    return v === undefined ? '' : v;
  });
}

// ---- `if:` expressions ------------------------------------------------------------------------------------
function tokenize(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }
    let m;
    if ((m = /^\$([A-Za-z_][A-Za-z0-9_]*)/.exec(expr.slice(i)))) { tokens.push({ t: 'var', v: m[1] }); i += m[0].length; continue; }
    if ((m = /^"((?:[^"\\]|\\.)*)"/.exec(expr.slice(i))) || (m = /^'((?:[^'\\]|\\.)*)'/.exec(expr.slice(i)))) { tokens.push({ t: 'str', v: m[1] }); i += m[0].length; continue; }
    if ((m = /^\/((?:[^/\\]|\\.)*)\/([a-z]*)/.exec(expr.slice(i)))) { tokens.push({ t: 're', v: new RegExp(m[1], m[2]) }); i += m[0].length; continue; }
    if ((m = /^(==|!=|=~|!~|&&|\|\||\(|\))/.exec(expr.slice(i)))) { tokens.push({ t: 'op', v: m[1] }); i += m[0].length; continue; }
    if (/^null\b/.test(expr.slice(i))) { tokens.push({ t: 'null' }); i += 4; continue; }
    throw new Error(`rules:if: cannot read "${expr.slice(i)}" in: ${expr}`);
  }
  return tokens;
}

function evalIf(expr, vars) {
  const tokens = tokenize(expr);
  let pos = 0;
  const peek = () => tokens[pos];
  const value = (tok) => {
    if (tok.t === 'var') return vars[tok.v] === undefined ? null : vars[tok.v];
    if (tok.t === 'str') return tok.v;
    if (tok.t === 'null') return null;
    throw new Error(`rules:if: an operand is expected in: ${expr}`);
  };
  function primary() {
    const tok = tokens[pos];
    if (!tok) throw new Error(`rules:if: unexpected end of: ${expr}`);
    if (tok.t === 'op' && tok.v === '(') {
      pos++;
      const r = or();
      if (!peek() || peek().v !== ')') throw new Error(`rules:if: missing ) in: ${expr}`);
      pos++;
      return r;
    }
    pos++;
    const left = value(tok);
    const op = peek();
    if (op && op.t === 'op' && ['==', '!=', '=~', '!~'].includes(op.v)) {
      pos++;
      const rhs = tokens[pos++];
      if (!rhs) throw new Error(`rules:if: missing right side in: ${expr}`);
      if (op.v === '=~' || op.v === '!~') {
        if (rhs.t !== 're') throw new Error(`rules:if: ${op.v} needs a /regex/ in: ${expr}`);
        const hit = left !== null && rhs.v.test(left);
        return op.v === '=~' ? hit : !hit;
      }
      const eq = left === value(rhs);
      return op.v === '==' ? eq : !eq;
    }
    return left !== null && left !== '';
  }
  function and() {
    let r = primary();
    while (peek() && peek().v === '&&') { pos++; const rhs = primary(); r = r && rhs; }
    return r;
  }
  function or() {
    let r = and();
    while (peek() && peek().v === '||') { pos++; const rhs = and(); r = r || rhs; }
    return r;
  }
  const result = or();
  if (pos !== tokens.length) throw new Error(`rules:if: trailing tokens in: ${expr}`);
  return result;
}

// ---- the job ----------------------------------------------------------------------------------------------
/**
 * The job as GitLab merges it: the `extends` chain (the hook last, so it wins), the `variables` of each link merged.
 * `doc` is the parsed fragment, `hooks` the consumer's hooks by name (`{'.ui-web-a11y-project': {variables: {...}}}`).
 */
function resolveJob(doc, name, hooks = {}) {
  const job = doc[name];
  if (!job) throw new Error(`no job ${name} in the fragment`);
  const chain = [...(job.extends || []).map((n) => doc[n] || hooks[n] || {}), job];
  const merged = { variables: {} };
  for (const link of chain) {
    Object.assign(merged.variables, link.variables || {});
    for (const key of Object.keys(link)) if (key !== 'variables') merged[key] = link[key];
  }
  return merged;
}

/**
 * Whether the job is in the pipeline.
 *   job      the result of resolveJob
 *   pipeline {vars: {CI_PIPELINE_SOURCE, CI_COMMIT_BRANCH, CI_COMMIT_TAG, CI_DEFAULT_BRANCH, ...}, changed: [paths]}
 * Returns {included, rule} where rule is the index of the deciding rule (null when none matched).
 */
function evaluate(job, pipeline) {
  const vars = Object.assign({}, job.variables, pipeline.vars);
  const rules = job.rules;
  if (!Array.isArray(rules)) return { included: true, rule: null };
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (rule.if !== undefined && !evalIf(rule.if, vars)) continue;
    if (rule.changes !== undefined) {
      const paths = Array.isArray(rule.changes) ? rule.changes : rule.changes.paths;
      const globs = paths.map((p) => expandVars(p, vars));
      if (!(pipeline.changed || []).some((f) => globs.some((g) => globMatches(g, f)))) continue;
    }
    return { included: rule.when !== 'never', rule: i };
  }
  return { included: false, rule: null };
}

module.exports = { globMatches, expandBraces, expandVars, evalIf, resolveJob, evaluate };
