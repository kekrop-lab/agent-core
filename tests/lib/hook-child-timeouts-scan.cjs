'use strict';
// Scanner behind tests/hook-child-timeouts.test.sh: finds every use of the
// child_process module in a hook source that is not provably a call carrying
// an explicit `timeout`. Enforces TOOL-HOOKS-26 for every form, failing
// closed where a form cannot be decided statically.
//
// Usage: node hook-child-timeouts-scan.cjs <file.cjs>...   (prints one
// `file:line: message` per violation, exit 1 when any, 0 when none).
//
// How it decides:
//  1. Comments, string contents and regex literals are blanked (offsets and
//     newlines kept). Template literals are tracked with a nesting stack and
//     the code inside `${ ... }` is KEPT, so a call there is still checked.
//  2. Every `require('child_process')` / `require('node:child_process')`
//     must be in a form the scanner understands, else it is reported:
//       const cp = require(...)                  -> module alias `cp`
//       const { a, b: c } = require(...)         -> function bindings (renames ok)
//       require(...).execSync(...)               -> inline call
//  3. Every use of such a binding is then checked:
//       a call `f(...)` / `cp.f(...)` / `require(...).f(...)` of exec,
//       execFile, execSync, execFileSync, spawn, spawnSync or fork must
//       carry an inline options object literal with a top-level `timeout`
//       key whose value is not `undefined`/`null`. A nested `timeout`
//       (e.g. inside `env`) does not count; a quoted key does. Options passed
//       by variable cannot be inspected and FAIL.
//       Any other use of a binding or of the alias (passed as a value,
//       `promisify(execFile)`, `const run = execSync`, `cp[name]`,
//       destructuring the alias later, `...rest`) is undecidable and FAILS.
//     Asynchronous exec/execFile/spawn/fork are checked like the synchronous
//     ones: whether a caller waits on them is not decidable statically, so
//     all need a timeout (spawn/fork/exec/execFile all accept the option).
//  4. Exemption: the comment `hook-child-timeout: allow <reason>` on the
//     offending line or the line directly above (a detached child the hook
//     never waits on).
//  5. Fail closed on the two ways a child-process module could be reached
//     unseen: any dynamic `import(` call, and `require` used as a bare value
//     (not directly called, not a `require.x` property access), e.g.
//     `const r = require; r('child_process')` or `fn(require)`. The same
//     allow marker exempts a site. A non-literal `require(name)` call stays
//     allowed (hooks load sibling modules that way) and is not followed.
const fs = require('fs');

const FUNCS = ['exec', 'execFile', 'execSync', 'execFileSync', 'spawn', 'spawnSync', 'fork'];
const ALLOW = /hook-child-timeout:\s*allow\b/;

// A `/` opens a regex literal (not a division) after an operator/opening
// punctuation or a keyword like `return`; the heuristic is enough for the
// hook sources, and the real-tree run plus its fixtures guard against drift.
function regexAllowedAfter(out) {
  const t = out.replace(/\s+$/, '');
  if (t === '') return true;
  if ('(,=:[!&|?{};+-*%<>~^'.includes(t[t.length - 1])) return true;
  return /\b(return|typeof|case|in|of|delete|void|throw)$/.test(t);
}

// Replace comment, string and template-text contents with spaces (newlines
// kept so offsets and line numbers stay valid). Template interpolations
// `${ ... }` are code: they are kept and may nest further templates.
function blank(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  const stack = []; // brace depth of the code level that opened each open `${`
  let braces = 0;
  const keep = (c) => (c === '\n' ? '\n' : ' ');

  // Positioned just after an opening backtick or the `}` closing an
  // interpolation. Returns true when it stops at a `${` (code resumes).
  function template() {
    while (i < n) {
      const c = src[i];
      if (c === '\\') {
        out += ' '; i++;
        if (i < n) { out += keep(src[i]); i++; }
        continue;
      }
      if (c === '`') { out += '`'; i++; return false; }
      if (c === '$' && src[i + 1] === '{') { out += '${'; i += 2; return true; }
      out += keep(c); i++;
    }
    return false;
  }
  function enterTemplate() {
    if (template()) { stack.push(braces); braces = 0; }
  }

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') { out += ' '; i++; }
    } else if (c === '/' && d === '*') {
      out += '  '; i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { out += keep(src[i]); i++; }
      out += '  '; i += 2;
    } else if (c === '/' && regexAllowedAfter(out)) {
      // Regex literal: a quote or backtick inside it must not open a string.
      out += c; i++;
      let inClass = false;
      while (i < n && src[i] !== '\n' && (inClass || src[i] !== '/')) {
        if (src[i] === '\\') { out += ' '; i++; }
        else if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        out += ' '; i++;
      }
      out += '/'; i++;
    } else if (c === '`') {
      out += c; i++;
      enterTemplate();
    } else if (c === "'" || c === '"') {
      out += c; i++;
      while (i < n && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') { out += ' '; i++; }
        out += keep(src[i]); i++;
      }
      out += c; i++;
    } else if (c === '{') {
      braces++; out += c; i++;
    } else if (c === '}') {
      out += c; i++;
      if (braces === 0 && stack.length) {
        braces = stack.pop();
        enterTemplate();
      } else {
        braces--;
      }
    } else {
      out += c; i++;
    }
  }
  return out;
}

// Top-level arguments (or properties) of the bracket opened at text[open];
// returns [{s, e}] offsets of each piece, or null when unbalanced.
function pieces(text, open) {
  const res = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      depth--;
      if (depth === 0) {
        if (text.slice(start, i).trim() !== '') res.push({ s: start, e: i });
        return res;
      }
    } else if (c === ',' && depth === 1) {
      res.push({ s: start, e: i });
      start = i + 1;
    }
  }
  return null;
}

function scan(file, src) {
  const text = blank(src);
  const rawLines = src.split('\n');
  const found = [];
  const lineOf = (idx) => text.slice(0, idx).split('\n').length;
  const allowedAt = (idx) => {
    const l = lineOf(idx);
    return ALLOW.test(rawLines[l - 1] || '') || ALLOW.test(rawLines[l - 2] || '');
  };
  const report = (idx, msg) => {
    if (!allowedAt(idx)) found.push(`${file}:${lineOf(idx)}: ${msg}`);
  };

  // Does the options object of a call (args starting at `open`) carry a
  // top-level, defined `timeout` key?
  function hasTimeout(open) {
    const args = pieces(text, open);
    if (args === null) return false;
    for (const a of args) {
      const t = text.slice(a.s, a.e);
      const lead = t.length - t.trimStart().length;
      if (t.trim()[0] !== '{') continue;
      const props = pieces(text, a.s + lead);
      if (props === null) return false;
      for (const p of props) {
        const pt = text.slice(p.s, p.e).trim();
        const rawPt = src.slice(p.s, p.e).trim();
        let value = null;
        let m = /^timeout\s*:\s*([\s\S]*)$/.exec(pt);
        if (m) value = m[1].trim();
        else if ((m = /^(['"])\s*\1\s*:\s*([\s\S]*)$/.exec(pt)) && /^(['"])timeout\1/.test(rawPt)) value = m[2].trim();
        else if (pt === 'timeout') value = 'timeout';
        if (value !== null && value !== '' && !/^(undefined|null)$/.test(value)) return true;
      }
    }
    return false;
  }

  const NOTE = 'needs an inline options object literal with a top-level, defined `timeout` key (options by variable fail closed)';
  function checkCall(idx, what, parenIdx) {
    if (!hasTimeout(parenIdx)) report(idx, `${what}(...) ${NOTE}`);
  }

  const modAliases = new Set();
  const fnBindings = new Map(); // local name -> imported function name
  const declSpans = []; // [start, end) of binding declarations, skipped in the use scan

  // --- step 2: every require of child_process -----------------------------
  const reqRe = /\brequire\s*\(\s*(['"])([ ]*)\1\s*\)/g;
  let m;
  while ((m = reqRe.exec(text)) !== null) {
    const rawArg = src.slice(m.index, m.index + m[0].length).replace(/\s+/g, '');
    if (!/^require\((['"])(node:)?child_process\1\)$/.test(rawArg)) continue;
    const end = m.index + m[0].length;
    const after = text.slice(end);
    const prop = /^\s*\??\.\s*([A-Za-z_$][\w$]*)/.exec(after);
    if (prop) {
      if (FUNCS.includes(prop[1])) {
        const nameEnd = end + prop[0].length;
        if (/^\s*\(/.test(text.slice(nameEnd))) checkCall(m.index, `require('child_process').${prop[1]}`, nameEnd + text.slice(nameEnd).indexOf('('));
        else report(m.index, `require('child_process').${prop[1]} used as a value (undecidable)`);
      }
      continue;
    }
    const before = text.slice(0, m.index);
    let d;
    if ((d = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*$/.exec(before))) {
      modAliases.add(d[1]);
      declSpans.push([d.index, end]);
    } else if ((d = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*$/.exec(before))) {
      for (const entry of d[1].split(',')) {
        const e = entry.trim();
        if (e === '') continue;
        const em = /^([A-Za-z_$][\w$]*)\s*(?::\s*([A-Za-z_$][\w$]*))?\s*(?:=[\s\S]*)?$/.exec(e);
        if (!em) { report(m.index, `child_process destructuring entry \`${e}\` not understood (undecidable)`); continue; }
        if (FUNCS.includes(em[1])) fnBindings.set(em[2] || em[1], em[1]);
      }
      declSpans.push([d.index, end]);
    } else {
      report(m.index, "require('child_process') in a form the scanner cannot follow (use `const cp = require(...)` or a destructuring)");
    }
  }

  const inDecl = (idx) => declSpans.some(([s, e]) => idx >= s && idx < e);

  // --- step 3a: uses of destructured/renamed function names ---------------
  for (const [local, imported] of fnBindings) {
    const re = new RegExp(`(?<![\\w$.])${local.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
    let u;
    while ((u = re.exec(text)) !== null) {
      if (inDecl(u.index)) continue;
      const rest = text.slice(u.index + local.length);
      const p = /^\s*\(/.exec(rest);
      if (p) checkCall(u.index, imported, u.index + local.length + rest.indexOf('('));
      else report(u.index, `child_process \`${imported}\` used as a value (undecidable: passed on, aliased or promisified)`);
    }
  }

  // --- step 3b: uses of whole-module aliases ------------------------------
  for (const alias of modAliases) {
    const re = new RegExp(`(?<![\\w$.])${alias.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
    let u;
    while ((u = re.exec(text)) !== null) {
      if (inDecl(u.index)) continue;
      const afterAlias = u.index + alias.length;
      const rest = text.slice(afterAlias);
      const prop = /^\s*\??\.\s*([A-Za-z_$][\w$]*)/.exec(rest);
      if (!prop) {
        report(u.index, `child_process module alias \`${alias}\` used as a value or indexed (undecidable)`);
        continue;
      }
      if (!FUNCS.includes(prop[1])) continue;
      const nameEnd = afterAlias + prop[0].length;
      const tail = text.slice(nameEnd);
      if (/^\s*\(/.test(tail)) checkCall(u.index, `${alias}.${prop[1]}`, nameEnd + tail.indexOf('('));
      else report(u.index, `${alias}.${prop[1]} used as a value (undecidable: passed on, aliased or promisified)`);
    }
  }

  // --- step 4: unseen routes to child_process ------------------------------
  const impRe = /(?<![\w$.])import\s*\(/g;
  while ((m = impRe.exec(text)) !== null) {
    report(m.index, 'dynamic import() cannot be followed (undecidable: could load child_process)');
  }
  const reqValRe = /(?<![\w$.])require(?![\w$])(?!\s*[(.])/g;
  while ((m = reqValRe.exec(text)) !== null) {
    report(m.index, '`require` used as a value (undecidable: could load child_process through an alias)');
  }

  const lineNo = (s) => Number((/:(\d+): /.exec(s) || [0, 0])[1]);
  found.sort((a, b) => lineNo(a) - lineNo(b));
  return found;
}

module.exports = { scan, blank };

if (require.main === module) {
  let bad = 0;
  for (const f of process.argv.slice(2)) {
    for (const v of scan(f, fs.readFileSync(f, 'utf8'))) { console.log(v); bad++; }
  }
  process.exit(bad ? 1 : 0);
}
