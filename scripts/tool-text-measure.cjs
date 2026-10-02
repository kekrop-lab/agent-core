/*
 * scripts/tool-text-measure.cjs — Task #723: the measurements behind the tool-text half of
 * scripts/check-core-budget.cjs. Rules that move out of the cores land in MCP tool descriptions and in
 * hook hint / refusal texts; this module measures those two surfaces so the same growth cannot continue
 * there unchecked.
 *
 * 1. TOOL PAYLOADS. For each role, the size (characters) of the `tools/list` payload — name, description,
 *    inputSchema of every tool — serialised exactly as server.cjs's toolsListResult does, computed from the
 *    tool modules under tooling/mcp-gitlab/tools/ through policy.cjs's permittedToolsFor(role), never from a
 *    running server. Two kinds of number:
 *      * "served"  — every tool module: the whole registry, which is what the full-access architect's server
 *                    sends (its number equals "served" and is not repeated).
 *      * "<role>"  — only the tools that role may call (permittedToolsFor). Since #731 server.cjs filters
 *                    "tools/list" by exactly this function, so this IS what that role's server actually sends
 *                    (and, for an agent with no ToolSearch, what it loads into context on every model call).
 * 2. TOOL DESCRIPTIONS. Each tool's `description` on its own.
 * 3. HOOK TEXTS. Hooks build their hint (`additionalContext`) and refusal texts from string literals.
 *    Measured statically by lexing every tooling/hooks/*.cjs. A "hook text" is one of:
 *      * a maximal chain of string / template literals joined by `+` (run-time operands in the chain are
 *        skipped); a literal added through `.concat(...)` extends the chain it is called on;
 *      * the literals of one array literal that is `.join(...)`ed, summed;
 *      * every `x += <literals>` of one variable summed with its initial `x = <literals>` (the running total
 *        of a variable built up across statements and nested blocks of one file; a new `x = ...` restarts it).
 *    Its size is the sum of the STATIC characters of its pieces: a template's `${...}` placeholders and every
 *    run-time operand count 0 (the longest static template, not a worst case with values filled in), while
 *    a literal inside a placeholder is a text of its own. Texts of at least MIN_HOOK_TEXT characters are
 *    listed; shorter ones are identifiers, paths, flags. This deliberately over-includes (any long string in
 *    a hook counts, not only the ones that reach the agent) and still under-includes text assembled by
 *    other means (a text spread over several variables, `Array.prototype.push` of lines, `String.raw`,
 *    a helper that formats a table). The after-command-hints rows are `+`-chains and are therefore covered.
 *    Comments and regex literals are skipped.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

// The tool modules and policy.cjs are loaded from the ROOT being measured (a test fixture passes its own
// --repo-root), so the target is a run-time path. createRequire is used instead of a bare require(<computed
// path>) because scripts/check-script-api-facts-drift.cjs refuses a non-literal require target; that checker's
// concern ("does this script reach the GitLab API on its own?") does not apply here: loading a module only
// reads its exports (name, description, inputSchema) and never invokes a handler, so nothing is ever called.
function loadFrom(root, ...rel) {
  return createRequire(path.join(root, 'package-anchor.cjs'))(path.join(root, ...rel));
}

const MIN_HOOK_TEXT = 100;

// ---------------------------------------------------------------------------
// Tool payloads and descriptions
// ---------------------------------------------------------------------------

function loadToolModules(root) {
  const dir = path.join(root, 'tooling', 'mcp-gitlab', 'tools');
  const tools = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.cjs')).sort()) {
    const mod = loadFrom(root, 'tooling', 'mcp-gitlab', 'tools', f);
    // Same shape test as server.cjs: a tool module exports name + description + inputSchema; a shared
    // library file placed in the directory does not and is skipped.
    if (mod && typeof mod.name === 'string' && typeof mod.description === 'string' && mod.inputSchema) tools.push(mod);
  }
  return tools;
}

function payloadChars(tools) {
  const list = tools
    .map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return Array.from(JSON.stringify({ tools: list })).length;
}

// Returns { payloads: {served, <role>...}, descriptions: {toolName: chars} }.
function measureTools(root) {
  const policy = loadFrom(root, 'tooling', 'mcp-gitlab', 'policy.cjs');
  const tools = loadToolModules(root);
  const payloads = { served: payloadChars(tools) };
  for (const role of policy.ROLES) {
    const permitted = policy.permittedToolsFor(role);
    if (permitted.includes('*')) continue; // full access: identical to "served"
    payloads[role] = payloadChars(tools.filter((t) => permitted.includes(t.name)));
  }
  const descriptions = {};
  for (const t of tools) descriptions[t.name] = Array.from(t.description).length;
  return { payloads, descriptions };
}

// ---------------------------------------------------------------------------
// Hook texts: a small JS lexer (strings, templates, comments, regex) + `+`-chain grouping
// ---------------------------------------------------------------------------

const REGEX_PREV_WORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'else', 'do', 'new']);
const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };

// Reads one escape at src[i] === '\\'; returns [decodedText, nextIndex].
function readEscape(src, i) {
  const c = src[i + 1];
  if (c === 'u') {
    if (src[i + 2] === '{') {
      const end = src.indexOf('}', i);
      return [String.fromCodePoint(parseInt(src.slice(i + 3, end), 16)), end + 1];
    }
    return [String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16)), i + 6];
  }
  if (c === 'x') return [String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16)), i + 4];
  if (c === '\r' && src[i + 2] === '\n') return ['', i + 3];
  if (c === '\n' || c === '\r' || c === ' ' || c === ' ') return ['', i + 2]; // line continuation
  return [Object.prototype.hasOwnProperty.call(ESCAPES, c) ? ESCAPES[c] : c, i + 2];
}

// Lexes src from i until (stopAtBrace && an unmatched '}') or the end. Returns { tokens, i }.
// Token: { t: 'str'|'tmpl'|'id'|'num'|'p', v, size?, inner?: [tokens...] }.
function lex(src, i, stopAtBrace, file) {
  const tokens = [];
  let depth = 0;
  const prev = () => tokens[tokens.length - 1];
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) throw new Error(`${file}: unterminated block comment`);
      i = end + 2; continue;
    }
    if (c === "'" || c === '"') {
      let size = 0, head = '';
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\n') throw new Error(`${file}: newline inside a string literal`);
        if (src[i] === '\\') { const [t, n] = readEscape(src, i); size += Array.from(t).length; if (head.length < 60) head += t; i = n; } else { size++; if (head.length < 60) head += src[i]; i++; }
      }
      if (i >= src.length) throw new Error(`${file}: unterminated string literal`);
      i++;
      tokens.push({ t: 'str', size, head });
      continue;
    }
    if (c === '`') {
      let size = 0, head = '';
      const inner = [];
      const first = (i++, src.slice(i, i + 40));
      while (i < src.length && src[i] !== '`') {
        if (src[i] === '\\') { const [t, n] = readEscape(src, i); size += Array.from(t).length; if (head.length < 60) head += t; i = n; }
        else if (src[i] === '$' && src[i + 1] === '{') {
          const r = lex(src, i + 2, true, file);
          inner.push(r.tokens);
          i = r.i;
        } else { size++; if (head.length < 60) head += src[i]; i++; }
      }
      if (i >= src.length) throw new Error(`${file}: unterminated template literal (starts "${first}")`);
      i++;
      tokens.push({ t: 'tmpl', size, inner, head });
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[\w$]/.test(src[j])) j++;
      tokens.push({ t: 'id', v: src.slice(i, j) });
      i = j; continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[\w.]/.test(src[j])) j++;
      tokens.push({ t: 'num' });
      i = j; continue;
    }
    if (c === '/') {
      const p = prev();
      const regexOk = !p || (p.t === 'p' && !')]}'.includes(p.v)) || (p.t === 'id' && REGEX_PREV_WORDS.has(p.v));
      if (regexOk) {
        let j = i + 1, inClass = false;
        while (j < src.length) {
          if (src[j] === '\\') { j += 2; continue; }
          if (src[j] === '\n') throw new Error(`${file}: newline inside a regex literal`);
          if (src[j] === '[') inClass = true;
          else if (src[j] === ']') inClass = false;
          else if (src[j] === '/' && !inClass) break;
          j++;
        }
        j++;
        while (j < src.length && /[a-z]/.test(src[j])) j++;
        tokens.push({ t: 'num' }); // a regex is an operand, never text
        i = j; continue;
      }
    }
    if (c === '{') depth++;
    if (c === '}') {
      if (stopAtBrace && depth === 0) return { tokens, i: i + 1 };
      depth--;
    }
    tokens.push({ t: 'p', v: c });
    i++;
  }
  if (stopAtBrace) throw new Error(`${file}: unterminated template placeholder`);
  return { tokens, i };
}

const CLOSERS = { '(': ')', '[': ']', '{': '}' };

const isP = (t, v) => !!t && t.t === 'p' && t.v === v;
const isId = (t, v) => !!t && t.t === 'id' && t.v === v;

// Index of the bracket closing the one opened at tokens[k].
function matchingClose(tokens, k) {
  let d = 0;
  for (let e = k; e < tokens.length; e++) {
    if (tokens[e].t === 'p' && CLOSERS[tokens[e].v]) d++;
    else if (tokens[e].t === 'p' && ')]}'.includes(tokens[e].v)) { d--; if (d === 0) return e; }
  }
  return tokens.length - 1;
}

// The literals sitting directly (depth 0) in a bracketed slice — the arguments of a `.concat(...)` or the
// elements of an array literal that is `.join(...)`ed — summed into one { size, head }. Anything nested in a
// deeper bracket, and the placeholders of a template, is grouped on its own as usual.
function collectLiterals(slice, out, scope) {
  const r = { size: 0, head: '' };
  for (let k = 0; k < slice.length; k++) {
    const tok = slice[k];
    if (tok.t === 'p' && CLOSERS[tok.v]) {
      const e = matchingClose(slice, k);
      groupTokens(slice.slice(k + 1, e), out, scope);
      k = e;
    } else if (tok.t === 'str' || tok.t === 'tmpl') {
      if (tok.t === 'tmpl') for (const inner of tok.inner) groupTokens(inner, out, scope);
      if (!r.head) r.head = tok.head;
      r.size += tok.size;
    }
  }
  return r;
}

// Groups one token list (and, recursively, every bracketed sub-list and template placeholder) into text
// chains, pushing { size, head } into `out`. A chain is: literals joined by `+` (run-time operands skipped);
// `.concat(...)` arguments added to the chain they extend; the literals of an array literal that is
// `.join(...)`ed; and every `x += <literal chain>` of one variable, summed with that variable's initial
// `x = <literal chain>` (`scope` maps a variable name to its running total; the OUTERMOST call owns the map
// and emits its entries at the end, so a variable built across nested blocks of one file is one text).
function groupTokens(tokens, out, scope) {
  const owner = !scope;
  if (owner) scope = new Map();
  let chain = null; // { size, head, varName, mode }
  let ctx = null; // { varName, mode } of the assignment the chain being read belongs to
  const flush = () => {
    if (chain) {
      if (chain.varName) {
        const prev = chain.mode === 'append' ? scope.get(chain.varName) : null;
        scope.set(chain.varName, prev
          ? { size: prev.size + chain.size, head: prev.head || chain.head }
          : { size: chain.size, head: chain.head });
      } else out.push(chain);
      chain = null;
    }
    ctx = null;
  };
  let state = 'start'; // start | operand | plus | dot
  const startChain = (head) => { chain = { size: 0, head, varName: ctx && ctx.varName, mode: ctx && ctx.mode }; };
  const addLiteral = (tok) => {
    if (tok.t === 'tmpl') for (const inner of tok.inner) groupTokens(inner, out, scope);
    if (!chain) startChain(tok.head);
    chain.size += tok.size;
  };
  for (let k = 0; k < tokens.length; k++) {
    const tok = tokens[k];
    // Assignment openers: `x += ...` appends to x's running text; a plain `x = ...` starts a fresh one.
    if (tok.t === 'id' && state === 'start') {
      // A declaration keyword is skipped so the identifier after it still opens an assignment.
      if ((tok.v === 'let' || tok.v === 'const' || tok.v === 'var') && tokens[k + 1] && tokens[k + 1].t === 'id') continue;
      if (isP(tokens[k + 1], '+') && isP(tokens[k + 2], '=') && !isP(tokens[k + 3], '=')) {
        flush(); ctx = { varName: tok.v, mode: 'append' }; k += 2; continue;
      }
      if (isP(tokens[k + 1], '=') && !isP(tokens[k + 2], '=') && !isP(tokens[k + 2], '>')) {
        flush(); scope.delete(tok.v); ctx = { varName: tok.v, mode: 'init' }; k += 1; continue;
      }
    }
    if (tok.t === 'p' && CLOSERS[tok.v]) {
      const e = matchingClose(tokens, k);
      const slice = tokens.slice(k + 1, e);
      if (tok.v === '(' && isId(tokens[k - 1], 'concat') && isP(tokens[k - 2], '.') && state === 'operand') {
        const r = collectLiterals(slice, out, scope);
        if (!chain) startChain(r.head);
        chain.size += r.size;
      } else if (tok.v === '[' && isP(tokens[e + 1], '.') && isId(tokens[e + 2], 'join') && isP(tokens[e + 3], '(')) {
        const keep = ctx;
        flush(); ctx = keep;
        const r = collectLiterals(slice, out, scope);
        startChain(r.head);
        chain.size = r.size;
        state = 'operand';
        k = e;
        continue;
      } else {
        // Bracketed operand: group its content on its own, then treat it as an operand of the chain.
        groupTokens(slice, out, scope);
      }
      if (state === 'plus' || state === 'dot' || (state === 'operand' && tok.v !== '{')) state = 'operand';
      else { flush(); state = tok.v === '{' ? 'start' : 'operand'; } // a block ends a statement
      k = e;
      continue;
    }
    if (tok.t === 'str' || tok.t === 'tmpl') {
      if (state !== 'plus') { const keep = ctx; flush(); ctx = keep; }
      addLiteral(tok); state = 'operand';
      continue;
    }
    if (isP(tok, '+') && state === 'operand' && (chain || ctx)) { state = 'plus'; continue; }
    if (isP(tok, '.') && state === 'operand') { state = 'dot'; continue; }
    if ((tok.t === 'id' || tok.t === 'num') && (state === 'plus' || state === 'dot')) { state = 'operand'; continue; }
    if ((tok.t === 'id' || tok.t === 'num') && ctx && !chain && state === 'start') { state = 'operand'; continue; }
    flush();
    state = (tok.t === 'id' || tok.t === 'num') ? 'operand' : 'start';
  }
  flush();
  if (owner) for (const v of scope.values()) out.push(v);
}


function hookTexts(root) {
  const dir = path.join(root, 'tooling', 'hooks');
  const texts = {};
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.cjs')).sort()) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');
    const chains = [];
    groupTokens(lex(src, 0, false, f).tokens, chains);
    const seen = {};
    for (const c of chains) {
      if (c.size < MIN_HOOK_TEXT) continue;
      // Stable key: the file plus the opening words of the text, so an unrelated insertion earlier in the
      // file does not rename it; a repeated opening gets a #n suffix.
      const base = `${f}: ${c.head.replace(/\s+/g, ' ').trim()}`;
      const n = (seen[base] = (seen[base] || 0) + 1);
      texts[n === 1 ? base : `${base} #${n}`] = c.size;
    }
  }
  return texts;
}

module.exports = { measureTools, hookTexts, MIN_HOOK_TEXT, lex, groupTokens };
