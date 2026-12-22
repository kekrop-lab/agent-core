// ui-angular-composition.cjs — the composition adapter of `stack/angular` (`compositionAdapter` in its layer.json).
// Not a command: `stack/ui/tooling/ui-composition.cjs` loads it; its header states the contract. Node core only.
//
// Owns the Angular recognition (UI-SCK-3, UI-SCK-4, UI-SCK-40): the `.ts` component files of an entity folder, their
// inline `template` and their `templateUrl` file, the containers, the `router-outlet` slot and the selector rule.
// A change of the platform lint's rule is a change here. The text helpers come from the shared module.

'use strict';

const path = require('path');

const ANGULAR_CONTAINERS = ['div', 'section', 'main', 'nav', 'header', 'footer', 'aside', 'article', 'ul', 'ol', 'li', 'ng-container', 'ng-template'];
const ANGULAR_SLOT = 'router-outlet';
// A selector counts when it is a single hyphenated element name; an attribute selector or a list makes no tag a use.
const ANGULAR_SELECTOR_RE = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+$/;

// 'container' | 'slot' | 'use' (with the entity path) | 'foreign' for one tag of an Angular template.
function classifyAngularTag(name, selectors, ownPath) {
  if (ANGULAR_CONTAINERS.includes(name.toLowerCase())) return { kind: 'container' };
  if (name === ANGULAR_SLOT) return { kind: 'slot' };
  const owner = selectors.get(name);
  if (owner !== undefined && owner !== ownPath) return { kind: 'use', path: owner };
  return { kind: 'foreign' };
}

// The end of the value that starts at `i` in an object literal: the index of its `,` or of the `}` that closes the object.
function skipValue(t, i, { skipQuoted, skipTemplate }) {
  let depth = 0;
  let j = i;
  while (j < t.length) {
    const c = t[j];
    if (c === '\'' || c === '"') { const e = skipQuoted(t, j); j = e < 0 ? t.length : e; continue; }
    if (c === '`') { const e = skipTemplate(t, j); j = e < 0 ? t.length : e; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (depth === 0) return j; depth--; }
    else if (c === ',' && depth === 0) return j;
    j++;
  }
  return t.length;
}

// The properties of the `@Component(` argument that opens at `open` (the index of its `(`), read from the
// comment-masked text: {props: Map key -> {start, end, line}, objectLine} or {notObject: true}.
function componentProps(t, open, lineOf, lex) {
  const { skipSpace, skipQuoted } = lex;
  let i = skipSpace(t, open + 1);
  if (t[i] !== '{') return { notObject: true, line: lineOf(open) };
  i++;
  const props = new Map();
  while (i < t.length) {
    i = skipSpace(t, i);
    while (t[i] === ',') i = skipSpace(t, i + 1);
    if (i >= t.length || t[i] === '}') break;
    if (t.startsWith('...', i)) { i = skipValue(t, i, lex); continue; }
    const keyStart = i;
    let key;
    if (t[i] === '\'' || t[i] === '"') {
      const e = skipQuoted(t, i);
      if (e < 0) break;
      key = t.slice(i + 1, e - 1);
      i = e;
    } else {
      const m = /^[\w$]+/.exec(t.slice(i, i + 80));
      if (m === null) { i = skipValue(t, i, lex); continue; }
      key = m[0];
      i += key.length;
    }
    i = skipSpace(t, i);
    if (t[i] !== ':') {
      // a shorthand `template,` or a method: not a literal
      const end = skipValue(t, i, lex);
      props.set(key, { start: keyStart, end, line: lineOf(keyStart), shorthand: true });
      i = end;
      continue;
    }
    i = skipSpace(t, i + 1);
    const end = skipValue(t, i, lex);
    props.set(key, { start: i, end, line: lineOf(keyStart) });
    i = end;
  }
  return { props };
}

// The string literal of a property value: {text, offset} (the offset of its content in the file) or null.
function stringLiteral(t, prop, { skipQuoted, skipTemplate }) {
  if (prop.shorthand) return null;
  const end = prop.start + t.slice(prop.start, prop.end).trimEnd().length;
  const q = t[prop.start];
  let e;
  if (q === '\'' || q === '"') e = skipQuoted(t, prop.start);
  else if (q === '`') e = skipTemplate(t, prop.start);
  else return null;
  if (e !== end) return null;
  const text = t.slice(prop.start + 1, end - 1);
  if (q === '`' && text.includes('${')) return null;
  return { text, offset: prop.start + 1 };
}

// The components of one `.ts` file: [{selector, template, templateUrl, unreadable: [{line, reason}]}].
function angularComponents(raw, lex) {
  const { lineTable, maskTs } = lex;
  const lineOf = lineTable(raw);
  const noComments = maskTs(raw, false);
  const noStrings = maskTs(raw, true);
  const comps = [];
  const re = /@Component\s*\(/g;
  let m;
  while ((m = re.exec(noStrings)) !== null) {
    const open = m.index + m[0].length - 1;
    const c = { selector: null, template: null, templateUrl: null, unreadable: [], lineOf };
    comps.push(c);
    const r = componentProps(noComments, open, lineOf, lex);
    if (r.notObject) { c.unreadable.push({ line: r.line, reason: 'the argument of @Component is not an object literal' }); continue; }
    const sel = r.props.get('selector');
    if (sel !== undefined) {
      const lit = stringLiteral(noComments, sel, lex);
      if (lit !== null && ANGULAR_SELECTOR_RE.test(lit.text.trim())) c.selector = lit.text.trim();
    }
    for (const key of ['template', 'templateUrl']) {
      const p = r.props.get(key);
      if (p === undefined) continue;
      const lit = stringLiteral(noComments, p, lex);
      if (lit === null) c.unreadable.push({ line: p.line, reason: `${key} is not a string literal` });
      else c[key] = { text: lit.text, offset: lit.offset, line: p.line };
    }
  }
  return comps;
}

// The elements of an Angular template text: [{name, offset}] for each opening or self-closing tag. Text, comments,
// interpolation, attribute values and the control flow are not elements (UI-SCK-3).
function angularElements(t, { skipSpace, skipQuoted }) {
  const out = [];
  const CONTROL_RE = /^@(if|else|for|switch|case|default|defer|placeholder|loading|error|empty|let)\b/;
  let i = 0;
  while (i < t.length) {
    const c = t[i];
    if (c === '{' && t[i + 1] === '{') {
      const e = t.indexOf('}}', i + 2);
      if (e < 0) break;
      i = e + 2;
    } else if (c === '@') {
      const m = CONTROL_RE.exec(t.slice(i, i + 16));
      if (m === null) { i++; continue; }
      i += m[0].length;
      if (m[1] === 'let') {
        // the declaration ends at the first `;` outside a string
        while (i < t.length && t[i] !== ';') {
          if (t[i] === '\'' || t[i] === '"') { const e = skipQuoted(t, i); i = e < 0 ? t.length : e; } else i++;
        }
        continue;
      }
      let j = skipSpace(t, i);
      if (m[1] === 'else' && /^if\b/.test(t.slice(j, j + 3))) j = skipSpace(t, j + 2);
      if (t[j] === '(') {
        let depth = 0;
        for (; j < t.length; j++) {
          const d = t[j];
          if (d === '\'' || d === '"') { const e = skipQuoted(t, j); j = (e < 0 ? t.length : e) - 1; } else if (d === '(') depth++;
          else if (d === ')' && --depth === 0) { j++; break; }
        }
        i = j;
      }
    } else if (c === '<') {
      if (t.startsWith('<!--', i)) {
        const e = t.indexOf('-->', i + 4);
        i = e < 0 ? t.length : e + 3;
        continue;
      }
      const next = t[i + 1];
      if (next === '/' || next === '!') {
        const e = t.indexOf('>', i);
        i = e < 0 ? t.length : e + 1;
        continue;
      }
      if (!/[A-Za-z]/.test(next || '')) { i++; continue; }
      const m = /^[^\s/>]+/.exec(t.slice(i + 1, i + 120));
      out.push({ name: m[0], offset: i });
      // to the end of the tag: an attribute value may hold a `>`
      let j = i + 1 + m[0].length;
      while (j < t.length && t[j] !== '>') {
        if (t[j] === '"' || t[j] === '\'') { const e = t.indexOf(t[j], j + 1); j = e < 0 ? t.length : e + 1; } else j++;
      }
      i = j + 1;
      // the body of these is raw text, never markup
      const lower = m[0].toLowerCase();
      if (lower === 'style' || lower === 'script') {
        const e = t.toLowerCase().indexOf(`</${lower}`, i);
        i = e < 0 ? t.length : e;
      }
    } else i++;
  }
  return out;
}

const isComponentName = (f) => !f.endsWith('.d.ts') && !/\.(?:spec|stories)\.ts$/.test(f);

function create(shared) {
  const { readText, lineTable } = shared;
  const parsed = new Map(); // file -> its components
  const selectors = new Map(); // selector -> the entity path, the first in byte order wins (UI-SCK-4)

  const componentsOf = (raw) => (raw.includes('@Component') ? angularComponents(raw, shared) : []);

  const prepare = (entityPath, files) => {
    for (const file of files.filter(isComponentName)) {
      let raw;
      try { raw = readText(file); } catch (_) { continue; }
      const comps = componentsOf(raw);
      parsed.set(file, comps);
      for (const c of comps) {
        if (c.selector === null) continue;
        const first = selectors.get(c.selector);
        if (first === undefined || Buffer.compare(Buffer.from(entityPath), Buffer.from(first)) < 0) selectors.set(c.selector, entityPath);
      }
    }
  };

  const read = (file, ownPath) => {
    if (!isComponentName(file)) return null;
    const record = { uses: [], slots: [], foreign: [], unreadable: [] };
    let comps = parsed.get(file);
    if (comps === undefined) {
      // a file of an entity that prepare() could not read is skipped; a `_support/` one is never a silent pass
      if (ownPath !== null) return null;
      let raw;
      try { raw = readText(file); } catch (e) {
        record.unreadable.push({ file, line: 1, reason: `the file cannot be read: ${e.message}` });
        return record;
      }
      comps = componentsOf(raw);
    }
    if (comps.length === 0) return null;

    for (const c of comps) {
      for (const u of c.unreadable) record.unreadable.push({ file, line: u.line, reason: u.reason });
      const templates = [];
      if (c.template !== null) templates.push({ file, text: c.template.text, base: c.template.offset, lineOf: c.lineOf });
      if (c.templateUrl !== null) {
        const rel = path.posix.normalize(path.posix.join(path.posix.dirname(file), c.templateUrl.text));
        // a templateUrl whose file is absent is skipped: the Angular build reports it
        if (!(rel === '..' || rel.startsWith('../')) && shared.isFile(rel)) {
          const raw = readText(rel);
          templates.push({ file: rel, text: raw, base: 0, lineOf: lineTable(raw) });
        }
      }
      for (const tpl of templates) {
        for (const el of angularElements(tpl.text, shared)) {
          // an inline template is read from its content, so the line of an element is the line of its offset in the file
          const line = tpl.lineOf(tpl.base + el.offset);
          const k = classifyAngularTag(el.name, selectors, ownPath);
          if (k.kind === 'use') record.uses.push({ path: k.path, file: tpl.file, line });
          else if (k.kind === 'slot') record.slots.push({ file: tpl.file, line });
          else if (k.kind === 'foreign') record.foreign.push({ name: el.name, file: tpl.file, line });
        }
      }
    }
    return record;
  };

  return { prepare, read };
}

module.exports = { extensions: ['.ts'], containers: ANGULAR_CONTAINERS.slice(), create };
