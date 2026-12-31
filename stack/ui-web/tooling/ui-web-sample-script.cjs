// ui-web-sample-script.cjs — how the screenshot key reads the structure of a page and the scripts of a sample page (facts UI-WEB-633
// and UI-WEB-693 to UI-WEB-696). Not a command: ui-web-shot-key.cjs requires it. Node core only.
//
// Owns: what of a page is a comment, its script elements and the elements whose content is text, and the judgement of one script
// text: it is read as loading nothing, or it is not.
//
// Deliberately NOT here: the files a `src` or a string names and what a doubt does to a key (ui-web-shot-key.cjs), and the reading
// of the scripts a build takes (ui-story-parameters.cjs tokenizes those).
//
// The judgement is a strict grammar: a script loads nothing only when the reader below accepts it from its first to its last character.
// It never guesses where a statement or an element ends. A wrong "loads nothing" keeps a stale picture, a wrong doubt costs one render, so
// every form the grammar does not know is a doubt. There is no list of loading names to look for.

'use strict';

const words = (text) => new Set(text.trim().split(/\s+/));

// ---------------------------------------------------------------------------
// The structure of a page
// ---------------------------------------------------------------------------

// HTML white space only: a wider class would end a tag or a script where a browser goes on.
const TAG_NAME = /[^\t\n\f\r />]*/y;
const BETWEEN = /[\t\n\f\r /]*/y;
const ATTRIBUTE = /[^\t\n\f\r />][^\t\n\f\r />=]*/y;
const EQUALS = /[\t\n\f\r ]*=[\t\n\f\r ]*/y;
const UNQUOTED = /[^\t\n\f\r >]*/y;
// A character an unquoted value or a name takes in a browser, but which shows that the author may have meant something else.
const ODD_VALUE = /["'`<=]/;
const ODD_NAME = /["'<]/;
const VOID_ELEMENTS = words('area base br col embed hr img input keygen link meta param source track wbr');
// The elements whose end tag may be left out.
const OPTIONAL_END = words('html head body li p dt dd tr td th thead tbody tfoot option optgroup colgroup caption rt rp');
// The elements whose content is text up to their end tag (`noscript` since scripts run).
const TEXT_ELEMENTS = words('script style textarea title xmp iframe noembed noframes noscript');
const FOREIGN = words('svg math');
// UI-WEB-693: text directly in a `<template>` widens. A browser ends some elements at a start tag, or ignores the tag, and puts the
// text behind it higher up than this reader, so in a template such a tag is a doubt. What ends a `<p>`:
const ENDS_P = words(`address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer form h1 h2 h3 h4
h5 h6 header hgroup hr li listing main menu nav ol p pre search section summary table ul dd dt plaintext xmp`);
// Tags a browser ignores there or reads as another element.
const NOT_AS_WRITTEN = words('html head body frame frameset image bgsound basefont');
// The elements that hold text a browser moves out of them, and what else may stand directly in them.
const TABLE_PARTS = words('table tbody thead tfoot tr colgroup');
const IN_TABLE = {
  table: words('caption colgroup col tbody thead tfoot tr script style template'),
  tbody: words('tr script style template'),
  thead: words('tr script style template'),
  tfoot: words('tr script style template'),
  tr: words('td th script style template'),
  colgroup: words('col template'),
};
const TABLE_ONLY = words('caption colgroup col tbody thead tfoot tr td th');
// What an icon of a template draws and writes with. Inside SVG an HTML tag as `<p>` or `<b>` ends it for a browser, so that the text
// behind it lies in the template: an allow-list, and every other tag there widens. What `use` and `image` load is read with their `href`.
const SVG_IN_TEMPLATE = words(`svg g path circle ellipse line polyline polygon rect defs symbol use image title desc text tspan textpath
lineargradient radialgradient stop clippath mask pattern marker`);

// Whether the start tag `tag` ends the element `name` where nothing else is open inside it.
const ends = (name, tag) => (name === 'p' && ENDS_P.has(tag)) || (name === 'li' && tag === 'li') || ((name === 'dd' || name === 'dt') && (tag === 'dd' || tag === 'dt'))
  || ((name === 'option' || name === 'optgroup') && (tag === 'option' || tag === 'optgroup')) || (/^h[1-6]$/.test(name) && /^h[1-6]$/.test(tag));
// An element of these names hides the list items around it from a new one.
const LIST_OF = { li: words('ul ol'), dd: words('dl'), dt: words('dl') };

// The start tag `tag` inside a template: takes from `open` what a browser ends there. True where it may read the tag otherwise than as
// one more element in the innermost open one, so that the reader does not know where the text behind it goes.
function movesText(open, tag) {
  while (ends(open[open.length - 1], tag)) open.pop();
  const top = open[open.length - 1];
  // Inside a `<select>` a browser ignores most tags, or ends the select at them.
  if (NOT_AS_WRITTEN.has(tag) || (tag !== 'option' && tag !== 'optgroup' && open.includes('select'))) return true;
  if (TABLE_PARTS.has(top)) return !IN_TABLE[top].has(tag);
  if (TABLE_ONLY.has(tag)) return true;
  const hidden = new Set();
  for (let k = open.length - 1; k >= 0 && open[k] !== 'template'; k--) {
    const name = open[k];
    if ((ends(name, tag) && !hidden.has(name)) || (name === tag && (tag === 'a' || tag === 'button' || tag === 'nobr'))) return true;
    for (const [item, lists] of Object.entries(LIST_OF)) if (lists.has(name)) hidden.add(item);
  }
  return false;
}

const at = (re, text, i) => {
  re.lastIndex = i;
  const m = re.exec(text);
  return m === null ? null : m[0];
};

// The attributes of a tag from `i`: {attributes: Map name -> raw value, the first of a name counts; end: behind the `>`, or -1;
// closed: the tag ends with a self-closing solidus, which a `/` of an unquoted value is not; odd: a quote or the like stands where an
// author would not write one}.
function readTag(html, i) {
  const attributes = new Map();
  let odd = false;
  const done = (end, closed) => ({ attributes, end, closed, odd });
  for (;;) {
    const between = at(BETWEEN, html, i);
    i += between.length;
    if (i >= html.length) return done(-1, false);
    if (html[i] === '>') return done(i + 1, between.endsWith('/'));
    const name = at(ATTRIBUTE, html, i).toLowerCase();
    if (ODD_NAME.test(name)) odd = true;
    i += name.length;
    const equals = at(EQUALS, html, i);
    let value = '';
    if (equals !== null) {
      i += equals.length;
      if (html[i] === '"' || html[i] === '\'') {
        const end = html.indexOf(html[i], i + 1);
        if (end === -1) return done(-1, false);
        value = html.slice(i + 1, end);
        i = end + 1;
      } else {
        value = at(UNQUOTED, html, i);
        if (ODD_VALUE.test(value)) odd = true;
        i += value.length;
      }
    }
    if (!attributes.has(name)) attributes.set(name, value);
  }
}

// The one reading of a page, for the references and for the scripts, so that both take the same text for a comment:
//   scripts  [{attributes, text}]
//   markup   the page without what the scripts hold
//   comments [from, to] of what is surely a comment: it starts where one can start and ends as the HTML standard ends it
//   texts    {tag, from, to} of the content of each element that holds text
//   tags     [{tag, attributes}] of every start tag, the values as a browser splits them
//   doubt    null, or why the scripts of a page that has some may not be read as a browser reads them
// A comment is not in `comments` where this reader is not sure of it, so that nothing is hidden there.
function readPage(html) {
  const scripts = [];
  const cut = [];
  const texts = [];
  // Set where the whole reading may be out of step with a browser's: then no comment is sure.
  let unsure = false;
  // Where the text `<script` is accounted for: the start tag of a script read here, or a comment. Any other place of it is a doubt, as
  // a browser may read an element there that this reader does not.
  const tags = new Set();
  const comments = [];
  const elements = [];
  let doubt = null;
  let foreign = 0;
  // Whether an SVG or MathML element stood anywhere before: a browser may still be inside it where this reader has left it, and there
  // it reads `&` and `<` of a script as markup.
  let foreignSeen = false;
  // The elements that are open, as far as their tags say.
  const open = [];
  let templates = 0;
  const commentEnd = /--!?>/g;
  // Where the text behind the last tag or comment starts.
  let textFrom = 0;
  const textTo = (to) => {
    const top = open[open.length - 1];
    if (templates > 0 && (top === 'template' || TABLE_PARTS.has(top)) && /[^\t\n\f\r ]/.test(html.slice(textFrom, to))) doubt = 'text directly in a template';
  };
  let i = 0;
  while ((i = html.indexOf('<', i)) !== -1) {
    if (html.startsWith('<!--', i)) {
      textTo(i);
      let end;
      if (html[i + 4] === '>') end = i + 5;
      else if (html.startsWith('->', i + 4)) end = i + 6;
      else {
        commentEnd.lastIndex = i + 4;
        end = commentEnd.exec(html) === null ? html.length : commentEnd.lastIndex;
      }
      // In SVG and MathML a browser may have left them where this reader has not.
      if (foreign === 0) comments.push([i, end]);
      i = end;
      textFrom = i;
      continue;
    }
    const closing = html[i + 1] === '/';
    const from = i + (closing ? 2 : 1);
    if (!/[A-Za-z]/.test(html[from] || '')) {
      // A CDATA section ends at another place than the bogus comment it is taken for here.
      if (html.startsWith('<![CDATA[', i)) {
        doubt = 'a CDATA section';
        unsure = true;
      }
      if (closing || html[i + 1] === '!' || html[i + 1] === '?') {
        textTo(i);
        const end = html.indexOf('>', i + 1);
        i = end === -1 ? html.length : end + 1;
        textFrom = i;
      } else i++;
      continue;
    }
    const name = at(TAG_NAME, html, from);
    const tag = name.toLowerCase();
    textTo(i);
    const { attributes, end, closed, odd } = readTag(html, from + name.length);
    if (odd) doubt = 'a quote or a "<" where a tag is not expected to hold one';
    if (end === -1) {
      doubt = 'a tag that does not end';
      break;
    }
    i = end;
    textFrom = end;
    if (closing) {
      while (open.length > 0 && open[open.length - 1] !== tag && OPTIONAL_END.has(open[open.length - 1])) open.pop();
      if (open[open.length - 1] !== tag) doubt = `an end tag </${tag}> that does not match`;
      else {
        open.pop();
        if (FOREIGN.has(tag)) foreign--;
        if (tag === 'template') templates--;
      }
      continue;
    }
    elements.push({ tag, attributes });
    // In MathML, and in a template that SVG or MathML holds, the reader does not know where a browser is.
    if (tag === 'math' && templates > 0) doubt = 'a math element in a template';
    if (tag === 'template' && foreign > 0) doubt = 'a template in an SVG or MathML element';
    // Each tag of a template is looked up in the elements open around it: no honest one nests deeper than this.
    if (templates > 0 && (open.length > DEPTH || (foreign > 0 ? !SVG_IN_TEMPLATE.has(tag) : movesText(open, tag)))) doubt = `a <${tag}> in a template where a browser may move what follows it`;
    // A `/` closes an element in SVG and MathML only; an HTML element stays open.
    if (!VOID_ELEMENTS.has(tag) && !(closed && (foreign > 0 || FOREIGN.has(tag)))) {
      open.push(tag);
      if (FOREIGN.has(tag)) foreign++;
      if (tag === 'template') templates++;
    }
    if (FOREIGN.has(tag)) {
      foreignSeen = true;
      continue;
    }
    if (tag === 'script') {
      tags.add(from - 1);
      // In SVG and MathML the text of a script is read differently.
      if (foreign > 0) doubt = 'a script in an SVG or MathML element';
      if (templates > 0) doubt = 'a script in a template';
    }
    if (tag === 'noscript') doubt = 'a noscript element';
    // Read on: what stands behind it is text to a browser outside SVG and MathML, and more references cost nothing.
    if (tag === 'plaintext') doubt = 'a plaintext element';
    // Inside SVG and MathML an element of these names holds markup, so it is read on.
    if (!TEXT_ELEMENTS.has(tag) || foreign > 0) continue;
    const close = new RegExp(`</${tag}(?=[\\t\\n\\f\\r />])`, 'gi');
    close.lastIndex = end;
    const found = close.exec(html);
    if (found === null) doubt = `a <${tag}> element that does not end`;
    const stop = found === null ? html.length : found.index;
    texts.push({ tag, from: end, to: stop });
    textFrom = stop;
    if (tag === 'script') {
      const code = html.slice(end, stop);
      // Behind `<!--` a browser may go on past this end tag.
      if (code.includes('<!--')) unsure = true;
      if (foreignSeen && /[&<]/.test(code)) doubt = 'a "&" or a "<" in a script behind an SVG or MathML element';
      scripts.push({ attributes, text: code });
      cut.push([end, stop]);
    }
    i = stop;
  }
  textTo(html.length);
  const unclosed = open.find((name) => !OPTIONAL_END.has(name));
  if (unclosed !== undefined) doubt = `a <${unclosed}> element that is not closed`;
  if (unsure) comments.length = 0;
  const occurrence = /<script/gi;
  let m;
  let c = 0;
  while ((m = occurrence.exec(html)) !== null) {
    while (c < comments.length && comments[c][1] <= m.index) c++;
    if (!tags.has(m.index) && !(c < comments.length && comments[c][0] <= m.index)) doubt = 'the text <script where no script element is read';
  }
  let markup = '';
  let kept = 0;
  for (const [a, b] of cut) {
    markup += html.slice(kept, a);
    kept = b;
  }
  return { scripts, markup: markup + html.slice(kept), comments, texts, tags: elements, doubt: /<script/i.test(html) ? doubt : null };
}

// ---------------------------------------------------------------------------
// One script (UI-WEB-694, UI-WEB-695, UI-WEB-696)
// ---------------------------------------------------------------------------

// UI-WEB-694 and UI-WEB-695: the names a script may use by themselves or after a dot.
const NAMES = words(`document window Array from querySelector querySelectorAll getElementById getElementsByClassName getElementsByTagName
closest matches documentElement body shadowRoot activeElement parentElement children firstElementChild lastElementChild nextElementSibling
previousElementSibling forEach map filter find some every includes indexOf slice item length textContent show showModal showPopover
hidePopover togglePopover close classList add remove toggle replace contains getAttribute hasAttribute
addEventListener target currentTarget key preventDefault stopPropagation focus blur scrollIntoView scrollTo scrollBy scrollWidth
scrollHeight clientWidth clientHeight innerWidth innerHeight String Number Boolean toString toFixed padStart Math random floor ceil round
min max Date now getTime getFullYear getMonth getDate getHours getMinutes toLocaleDateString toLocaleTimeString toISOString`);
// UI-WEB-702: what finds one node, what finds a list of them, what walks a list, what of a node is a node again, and what moves them.
const FINDERS = words('querySelector getElementById closest');
const LISTERS = words('querySelectorAll getElementsByClassName getElementsByTagName');
const ITERATORS = words('forEach map filter find some every');
const NODE_MEMBERS = words('parentNode parentElement firstElementChild lastElementChild nextElementSibling previousElementSibling body documentElement activeElement');
const DOCUMENT_NODES = words('body documentElement activeElement firstElementChild lastElementChild');
const MOVES = words('append prepend before after replaceWith replaceChildren appendChild insertBefore');
const TEMPLATE_SELECTOR = /^template(?:\.[\w-]+|#[\w-]+|\[[\w-]+(?:[~|^$*]?=(?:[\w-]+|"[^"\\\]]*"|'[^'\\\]]*'))?\])*$/;
// A script that declares one of these could put its own function where the browser's finder is read, on `window`.
const UNSHADOWED = new Set([...FINDERS, ...LISTERS, 'matchMedia']);
// UI-WEB-696: after a dot only; assigned, and read but for `open`.
const PROPERTIES = words('hidden open checked selected disabled indeterminate inert value className tabIndex scrollTop scrollLeft');
const ATTRIBUTE_CALLS = words('setAttribute removeAttribute toggleAttribute');
const ATTRIBUTE_NAMES = /^(?:hidden|open|checked|selected|disabled|inert|readonly|required|tabindex|role|popover|(?:aria|data)-[a-z0-9_.-]*)$/i;

// The names of the browser's global object that can load something. A script that declares one is not read, so that no slip of the
// scopes below can turn a use of the global one into a use of the script's own.
const LOADING_GLOBALS = words(`fetch fetchLater XMLHttpRequest Image Audio Video Option Worker SharedWorker Worklet EventSource WebSocket
WebTransport Request Response open eval Function setTimeout setInterval setImmediate execScript importScripts FontFace Notification
RTCPeerConnection DOMParser CSSStyleSheet XSLTProcessor WebAssembly ShadowRealm customElements createImageBitmap caches cookieStore
localStorage sessionStorage indexedDB navigator navigation location history document window self top parent frames globalThis postMessage
PaymentRequest PresentationRequest MediaSource speechSynthesis requestIdleCallback requestAnimationFrame queueMicrotask reportError`);

// The words the grammar reads itself; none is a name a script may declare or use as a value.
const KEYWORDS = words(`const let var function return if else for while do of in break continue switch case default typeof instanceof void
throw try catch finally async await true false null undefined new`);
const UNDECLARABLE = new Set([...KEYWORDS, ...words('import export this super class with delete yield location')]);
const LITERALS = words('true false null undefined');
const ASSIGNS = words('= += -= *= /= %= **= <<= >>= >>>= &= |= ^= &&= ||= ??=');
const BINARY = words('== != === !== < > <= >= + - * / % ** && || ?? & | ^ << >> >>>');
const PREFIXES = words('! - + ~ typeof void await ++ --');
// Longest first.
const PUNCTUATORS = `>>>= === !== **= <<= >>= >>> &&= ||= ??= ... => == != <= >= && || ?? ?. ++ -- += -= *= /= %= &= |= ^= ** << >>
{ } ( ) [ ] ; , < > + - * / % & | ^ ! ~ ? : = .`.split(/\s+/);
// What may continue the line above, and so is not read behind a line break.
const LEADING = /^[([+\-*/`]/;
// No honest sample nests this deep; the reader calls itself for each level.
const DEPTH = 100;

const SPACE = /[\t\v\f ]+/y;
const NAME = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy;
const NUMBER = /(?:0[xX][\da-fA-F]+(?:_[\da-fA-F]+)*n?|0[bB][01]+(?:_[01]+)*n?|0[oO][0-7]+(?:_[0-7]+)*n?|(?:(?:0|[1-9](?:_?\d)*)(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d+)?n?)/y;
const AFTER_NUMBER = /[$_\\\d\p{ID_Start}]/u;

class Doubt extends Error {}
const doubtOf = (why) => { throw new Doubt(why); };

// The value of a string as written, and with the escapes of JavaScript read: either may name a file.
function values(raw) {
  if (!raw.includes('\\')) return [raw];
  const decoded = raw.replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(\r\n|[\r\n])|([\s\S]))/g,
    (all, point, four, two, line, one) => (line !== undefined ? '' : one !== undefined ? one : String.fromCodePoint(Math.min(parseInt(point || four || two, 16), 0x10ffff))));
  return [raw, decoded];
}

// The tokens {t: 'id' | 'num' | 'str' | 'punct' | 'end', v, nl, template}. A template without a substitution is a string; one with is
// the tokens of its substitutions between the punctuators '`(', '`,' and '`)'. No regular expression is read: the parser stops at the
// `/` that would start one, and what stands before it is read right.
function lex(text) {
  // A browser reads these as comments or as the end of a line where this reader does not.
  if (/<!--|-->/.test(text)) doubtOf('an HTML comment in the script');
  if (/\r(?!\n)|[\u2028\u2029]/.test(text)) doubtOf('a line end the reader does not know');
  const out = [];
  // 'b' for each open `{`, 't' for each open substitution of a template.
  const braces = [];
  let i = 0;
  let nl = false;
  const push = (t, v, template = false) => { out.push({ t, v, nl, template }); nl = false; };
  const sticky = (re) => {
    re.lastIndex = i;
    const m = re.exec(text);
    return m === null ? null : m[0];
  };
  // The text of a template from `i` to its end or to the next substitution; true at its end.
  const piece = () => {
    for (; i < text.length; i++) {
      if (text[i] === '\\') i++;
      else if (text[i] === '`') { i++; return true; }
      else if (text[i] === '$' && text[i + 1] === '{') { i += 2; braces.push('t'); return false; }
    }
    return doubtOf('a template that does not end');
  };
  while (i < text.length) {
    const c = text[i];
    let read;
    if (c === '\n' || c === '\r') {
      nl = true;
      i++;
    } else if ((read = sticky(SPACE)) !== null) {
      i += read.length;
    } else if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
    } else if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) doubtOf('a comment that does not end');
      if (text.slice(i, end).includes('\n')) nl = true;
      i = end + 2;
    } else if (c === '"' || c === '\'') {
      let j = i + 1;
      for (; j < text.length && text[j] !== c; j++) {
        if (text[j] === '\n' || text[j] === '\r') doubtOf('a string that does not end');
        if (text[j] === '\\') j += text[j + 1] === '\r' ? 2 : 1;
      }
      if (j >= text.length) doubtOf('a string that does not end');
      push('str', text.slice(i + 1, j));
      i = j + 1;
    } else if (c === '`') {
      const start = ++i;
      if (piece()) push('str', text.slice(start, i - 1), true);
      else push('punct', '`(', true);
    } else if (c === '}' && braces[braces.length - 1] === 't') {
      braces.pop();
      i++;
      if (piece()) push('punct', '`)');
      else push('punct', '`,');
    } else if ((read = sticky(NUMBER)) !== null) {
      i += read.length;
      if (AFTER_NUMBER.test(text.charAt(i))) doubtOf('a number of a form that is not read');
      push('num', read);
    } else if ((read = sticky(NAME)) !== null) {
      push('id', read);
      i += read.length;
    } else {
      // `?.5` is a conditional and a number.
      const p = PUNCTUATORS.find((x) => text.startsWith(x, i) && !(x === '?.' && /\d/.test(text.charAt(i + 2))));
      if (p === undefined) doubtOf(`the character ${JSON.stringify(c)}`);
      if (p === '{') braces.push('b');
      if (p === '}') braces.pop();
      push('punct', p);
      i += p.length;
    }
  }
  nl = true;
  push('end', '');
  return out;
}

// Reads the tokens as a script. Returns its outermost scope, every name declared in it, the names no node may be held by and the uses
// that must be of a node. A scope is {names: name -> binding, uses, inner, fn}; a binding is {node: null, or {template} where it holds
// a node of its page}.
// Each reader of an expression returns what the expression is, as far as what stands around it asks: {kind: 'name', use} for a name by
// itself, 'property' for a member that may be assigned, 'function' for a function written there, 'node' with the uses it needs to be
// nodes, 'list' for what a lister returns, the method about to be called, else 'other'.
function parse(tokens) {
  const declared = new Set();
  // UI-WEB-702: a name assigned anywhere, or declared by `var` or `function` (which a browser may bind further out than its block),
  // holds no node.
  const unfit = new Set();
  const needed = [];
  // For each `(` its `)`, to tell an arrow from a group.
  const closeOf = new Map();
  const groups = [];
  tokens.forEach((tk, k) => {
    if (tk.t !== 'punct') return;
    if (tk.v === '(') groups.push(k);
    else if (tk.v === ')') closeOf.set(groups.pop(), k);
  });
  let i = 0;
  let depth = 0;
  const root = { names: new Map(), uses: [], inner: [], fn: false };
  let scope = root;
  const OTHER = { kind: 'other' };

  const peek = (ahead = 0) => tokens[Math.min(i + ahead, tokens.length - 1)];
  // Whether the token is this punctuator or this word; a string never is.
  const is = (v, ahead = 0) => { const tk = peek(ahead); return tk.v === v && (tk.t === 'punct' || tk.t === 'id'); };
  const eat = (v) => {
    if (!is(v)) return false;
    i++;
    return true;
  };
  const expect = (v) => { if (!eat(v)) doubtOf(`no "${v}" where one is expected`); };
  const deeper = (read) => {
    if (++depth > DEPTH) doubtOf('a script that nests too deep');
    const result = read();
    depth--;
    return result;
  };
  // Called where the token is read as going on with the expression before it.
  const goesOn = () => {
    const tk = peek();
    if (tk.nl && LEADING.test(tk.v)) doubtOf('a line that may or may not go on with the one above');
  };
  // A statement ends with `;`, before `}`, at the end, or at a line break before a token that cannot go on with it.
  const end = () => {
    if (eat(';') || is('}') || peek().t === 'end') return;
    const tk = peek();
    if (!tk.nl || (tk.t === 'punct' && LEADING.test(tk.v)) || tk.template) doubtOf(`a statement whose end is not certain before "${tk.v}"`);
  };

  const within = (fn, read) => {
    const outer = scope;
    scope = { names: new Map(), uses: [], inner: [], fn: fn || outer.fn };
    outer.inner.push(scope);
    read();
    scope = outer;
  };
  const declarable = () => {
    const tk = peek();
    if (tk.t !== 'id' || UNDECLARABLE.has(tk.v)) doubtOf('a declaration of a form that is not read');
    if (LOADING_GLOBALS.has(tk.v)) doubtOf(`a declaration of "${tk.v}", a name of the browser that can load`);
    if (UNSHADOWED.has(tk.v)) doubtOf(`a declaration of "${tk.v}", a name the reader takes for the browser's`);
    i++;
    return tk.v;
  };
  const declare = (name) => {
    declared.add(name);
    const binding = { node: null };
    // Declared twice in one scope, as two parameters of one name, it holds what the reader does not know.
    if (scope.names.has(name)) unfit.add(name);
    scope.names.set(name, binding);
    return binding;
  };
  // The expression is a node of the page: what it needs to be one is checked once every name is resolved.
  const needNode = (value) => {
    if (value.kind === 'name' && (is(',') || is(')'))) needed.push({ use: value.use, template: false });
    else if (value.kind === 'node') for (const use of value.needs) needed.push({ use, template: false });
    else doubtOf('something that may not be a node is moved');
  };
  const node = (needs, template = false) => ({ kind: 'node', needs, template });

  const listening = () => {
    if (!is('(') && !(is('?.') && is('(', 1))) doubtOf('addEventListener that is not called');
    return { kind: 'listen' };
  };
  const called = () => is('(') || (is('?.') && is('(', 1));
  // UI-WEB-702: `matchMedia` behind its name: called with one literal string, and only its `matches` is read.
  const media = () => {
    eat('?.');
    expect('(');
    if (peek().t !== 'str') doubtOf('"matchMedia" with no literal string');
    i++;
    expect(')');
    if (!eat('.') && !eat('?.')) doubtOf('"matchMedia" read for something but "matches"');
    expect('matches');
    if (called() || is('++') || is('--') || (peek().t === 'punct' && ASSIGNS.has(peek().v))) doubtOf('"matches" of a media query is not read only');
    return OTHER;
  };
  // The member behind a `.` or a `?.` of `base`.
  const member = (base) => {
    const tk = peek();
    if (tk.t !== 'id') doubtOf('a "." with no name behind it');
    i++;
    const name = tk.v;
    if (ATTRIBUTE_CALLS.has(name)) {
      const paren = is('?.') ? 1 : 0;
      const first = peek(paren + 1);
      if (!is('(', paren) || first.t !== 'str' || !ATTRIBUTE_NAMES.test(first.v) || !(is(',', paren + 2) || is(')', paren + 2))) doubtOf(`${name} with an attribute that is not listed`);
      return OTHER;
    }
    if (PROPERTIES.has(name)) {
      if (name === 'open' && !is('=')) doubtOf('"open" read');
      return { kind: 'property' };
    }
    if (MOVES.has(name)) {
      if (!called()) doubtOf(`"${name}" that is not called`);
      return { kind: 'move' };
    }
    if (name === 'matchMedia') return media();
    if (name === 'content') {
      if (base.kind === 'name') {
        needed.push({ use: base.use, template: true });
        return node([]);
      }
      if (base.kind !== 'node' || !base.template) doubtOf('"content" of something that is not a template');
      return node(base.needs);
    }
    if (NODE_MEMBERS.has(name)) {
      if (base.kind === 'name' && base.use.name === 'document') return DOCUMENT_NODES.has(name) ? node([]) : OTHER;
      if (base.kind === 'name') return node([base.use]);
      return base.kind === 'node' ? node(base.needs) : OTHER;
    }
    if (!NAMES.has(name)) doubtOf(`the member "${name}"`);
    if (name === 'addEventListener') return listening();
    if (FINDERS.has(name)) return { kind: 'finder', name };
    if (LISTERS.has(name)) return { kind: 'lister', name };
    return ITERATORS.has(name) && base.kind === 'list' ? { kind: 'iterate', template: base.template } : OTHER;
  };

  // The arguments of a call. UI-WEB-696: the listener of `addEventListener` is a function written there or one the script declares.
  // Returns what the call returns, as far as the reader knows it.
  const args = (callee) => {
    const listen = callee.kind === 'listen';
    expect('(');
    // The one literal string that is all the arguments, for a selector.
    const only = peek().t === 'str' && is(')', 1) ? peek().v : null;
    for (let k = 0; !eat(')'); k++) {
      const spread = eat('...');
      if (spread && listen && k < 2) doubtOf('a listener that is not a function of the script');
      if (spread && callee.kind === 'move') doubtOf('something that may not be a node is moved');
      // UI-WEB-702: the first parameter of a function written here, walking a list of nodes, is one of them.
      let walked = null;
      if (callee.kind === 'iterate' && k === 0 && !spread && (arrowAhead() !== -1 || is('function') || (is('async') && is('function', 1)))) param = walked = { template: callee.template, binding: null };
      const value = assignment();
      param = null;
      // A function that is called where it stands is not the one that walks.
      if (walked !== null && walked.binding !== null && !(value.kind === 'function' && (is(',') || is(')')))) walked.binding.node = null;
      if (listen && k === 1) {
        if (value.kind === 'name' && (is(',') || is(')'))) value.use.local = true;
        else if (value.kind !== 'function') doubtOf('a listener that is not a function of the script');
      }
      if (callee.kind === 'move') needNode(value);
      if (!is(')')) expect(',');
    }
    const template = only !== null && TEMPLATE_SELECTOR.test(only) && callee.name !== 'getElementById' && !/^getElementsBy/.test(callee.name || '');
    if (callee.kind === 'finder') return { kind: 'node', needs: [], template, found: true };
    return callee.kind === 'lister' ? { kind: 'list', template } : OTHER;
  };

  const primary = () => {
    const tk = peek();
    if (tk.t === 'num' || tk.t === 'str') {
      i++;
      return OTHER;
    }
    if (eat('`(')) {
      do expression(); while (eat('`,'));
      expect('`)');
      return OTHER;
    }
    if (eat('(')) {
      expression();
      expect(')');
      return OTHER;
    }
    if (eat('[')) {
      while (!eat(']')) {
        if (eat(',')) continue;
        eat('...');
        assignment();
        if (!is(']')) expect(',');
      }
      return OTHER;
    }
    if (tk.t !== 'id') doubtOf(tk.v === '/' || tk.v === '/=' ? 'a "/" that may start a regular expression' : `"${tk.v}" where a value is expected`);
    if (LITERALS.has(tk.v)) {
      i++;
      return OTHER;
    }
    if (tk.v === 'function' || (tk.v === 'async' && is('function', 1) && !peek(1).nl)) {
      functionRead(false);
      return { kind: 'function' };
    }
    if (eat('new')) {
      expect('Date');
      if (is('(')) args(OTHER);
      else if (is('.') || is('?.') || is('[')) doubtOf('"new" of something other than Date');
      return OTHER;
    }
    if (KEYWORDS.has(tk.v)) doubtOf(`the word "${tk.v}" where a value is expected`);
    i++;
    if (tk.v === 'matchMedia' && !declared.has(tk.v)) return media();
    const use = { name: tk.v, local: false, binding: null };
    scope.uses.push(use);
    return tk.v === 'addEventListener' ? listening() : { kind: 'name', use };
  };

  // What may be assigned to: a name the script declares, or a listed property.
  const written = (value) => {
    if (value.kind === 'name') {
      value.use.local = true;
      unfit.add(value.use.name);
    } else if (value.kind !== 'property') doubtOf('an assignment to something other than a name or a property');
  };

  const postfix = () => {
    let value = primary();
    for (;;) {
      const tk = peek();
      if (tk.template) doubtOf('a tagged template');
      if (tk.t !== 'punct') return value;
      if (tk.v === '.') {
        i++;
        value = member(value);
      } else if (tk.v === '?.') {
        i++;
        if (is('(')) value = args(value);
        else if (!is('[')) value = member(value);
      } else if (tk.v === '[') {
        // A number in brackets is the only access by brackets.
        goesOn();
        i++;
        if (peek().t !== 'num' || !is(']', 1)) doubtOf('a member in brackets that is not a number');
        i += 2;
        value = OTHER;
      } else if (tk.v === '(') {
        goesOn();
        value = args(value);
      } else if ((tk.v === '++' || tk.v === '--') && !tk.nl) {
        written(value);
        i++;
        value = OTHER;
      } else return value;
    }
  };

  const unary = () => {
    let last = null;
    let prefixed = false;
    while ((peek().t === 'punct' || peek().t === 'id') && PREFIXES.has(peek().v)) {
      if (last === '++' || last === '--') doubtOf(`${last} before something other than a name`);
      last = peek().v;
      prefixed = true;
      i++;
    }
    const value = postfix();
    if (last === '++' || last === '--') written(value);
    return prefixed ? OTHER : value;
  };

  // Which operator binds first changes no name and no end, so the operators are read one after another.
  const conditional = () => {
    let value = unary();
    for (;;) {
      const tk = peek();
      if (!((tk.t === 'punct' && BINARY.has(tk.v)) || (tk.t === 'id' && (tk.v === 'in' || tk.v === 'instanceof')))) break;
      goesOn();
      i++;
      unary();
      value = OTHER;
    }
    if (!eat('?')) return value;
    assignment();
    expect(':');
    assignment();
    return OTHER;
  };

  // How many tokens stand before the parameters of an arrow function that starts here, or -1 where none does.
  const arrowAhead = () => {
    const from = is('async') && !peek(1).nl && (peek(1).t === 'id' || is('(', 1)) ? 1 : 0;
    if (peek(from).t === 'id' && is('=>', from + 1)) return from;
    const close = is('(', from) ? closeOf.get(i + from) : undefined;
    return close !== undefined && tokens[close + 1].t === 'punct' && tokens[close + 1].v === '=>' ? from : -1;
  };
  // `walked`: the function walks a list of nodes, so its first parameter is one.
  const parameter = (walked) => {
    const binding = declare(declarable());
    if (walked !== null && walked.binding === null) {
      walked.binding = binding;
      binding.node = { template: walked.template };
    }
  };
  const parameters = (walked) => {
    expect('(');
    while (!eat(')')) {
      parameter(walked);
      walked = null;
      if (!is(')')) expect(',');
    }
  };
  // What `args` hands to the function that stands next.
  let param = null;
  const takeParam = () => {
    const walked = param;
    param = null;
    return walked;
  };
  const block = () => {
    expect('{');
    while (!eat('}')) statement(true, true);
  };
  const assignment = () => deeper(() => {
    for (let assigned = false; ; assigned = true) {
      const arrow = arrowAhead();
      if (arrow !== -1) {
        const walked = takeParam();
        i += arrow;
        within(true, () => {
          if (is('(')) parameters(walked);
          else parameter(walked);
          if (peek().nl) doubtOf('an arrow on a line of its own');
          expect('=>');
          if (is('{')) block();
          else assignment();
        });
        return assigned ? OTHER : { kind: 'function' };
      }
      const value = conditional();
      if (!(peek().t === 'punct' && ASSIGNS.has(peek().v))) return assigned ? OTHER : value;
      written(value);
      goesOn();
      i++;
    }
  });
  const expression = () => {
    assignment();
    while (eat(',')) assignment();
  };

  // `function` at the current token: a declaration names it where it stands, an expression inside itself only.
  const functionRead = (declaration) => {
    const walked = takeParam();
    eat('async');
    expect('function');
    const name = declaration || !is('(') ? declarable() : null;
    if (name !== null) unfit.add(name);
    if (declaration) declare(name);
    within(true, () => {
      if (!declaration && name !== null) declare(name);
      // A function with a name can be called by it, with anything.
      parameters(name === null ? walked : null);
      block();
    });
  };

  // `const`, `let` or `var` at the current token.
  const keyword = () => {
    if (is('var') && !scope.fn) doubtOf('a "var" outside a function');
    i++;
  };
  const declarations = () => {
    const lexical = !is('var');
    keyword();
    do {
      const name = declarable();
      if (!lexical) unfit.add(name);
      const binding = declare(name);
      if (!eat('=')) continue;
      const value = assignment();
      if (value.found) binding.node = { template: value.template };
    } while (eat(','));
  };
  const isDeclaration = () => is('const') || is('let') || is('var');
  const condition = () => {
    expect('(');
    expression();
    expect(')');
  };

  const forRead = () => within(false, () => {
    eat('await');
    expect('(');
    let each = false;
    if (isDeclaration()) {
      if (peek(1).t === 'id' && (is('of', 2) || is('in', 2))) {
        keyword();
        declare(declarable());
        i++;
        assignment();
        each = true;
      } else declarations();
    } else if (!is(';')) expression();
    if (!each) {
      expect(';');
      if (!is(';')) expression();
      expect(';');
      if (!is(')')) expression();
    }
    expect(')');
    statement(false, false);
  });

  const switchRead = () => {
    condition();
    expect('{');
    within(false, () => {
      let clause = false;
      while (!eat('}')) {
        if (eat('case')) {
          expression();
          expect(':');
          clause = true;
        } else if (eat('default')) {
          expect(':');
          clause = true;
        } else if (clause) statement(true, false);
        else doubtOf('a "switch" of a form that is not read');
      }
    });
  };

  const tryRead = () => {
    within(false, block);
    let handled = false;
    if (eat('catch')) {
      within(false, () => {
        if (eat('(')) {
          declare(declarable());
          expect(')');
        }
        block();
      });
      handled = true;
    }
    if (eat('finally')) within(false, block);
    else if (!handled) doubtOf('a "try" with nothing behind it');
  };

  // One statement. `lexical`: it may declare with `const`, `let` or `var`; `functions`: a `function` declaration may stand here, which
  // is where a statement of a block, of a function body or of the script starts and nowhere else.
  const statement = (lexical, functions) => deeper(() => {
    if (eat(';')) return;
    if (is('{')) within(false, block);
    else if (isDeclaration()) {
      if (!lexical) doubtOf('a declaration where none is read');
      declarations();
      end();
    } else if (is('function') || (is('async') && is('function', 1) && !peek(1).nl)) {
      if (!functions) doubtOf('a function declared where its name may not be declared');
      functionRead(true);
    } else if (eat('if')) {
      condition();
      statement(false, false);
      if (eat('else')) statement(false, false);
    } else if (eat('for')) forRead();
    else if (eat('while')) {
      condition();
      statement(false, false);
    } else if (eat('do')) {
      statement(false, false);
      expect('while');
      condition();
      eat(';');
    } else if (eat('switch')) switchRead();
    else if (eat('try')) tryRead();
    else if (eat('return')) {
      if (!peek().nl && !is(';') && !is('}')) expression();
      end();
    } else if (eat('break') || eat('continue')) {
      if (peek().t === 'id' && !peek().nl) doubtOf('a label');
      end();
    } else if (eat('throw')) {
      if (peek().nl) doubtOf('a "throw" with nothing on its line');
      expression();
      end();
    } else {
      expression();
      end();
    }
  });

  while (peek().t !== 'end') statement(true, true);
  return { root, declared, unfit, needed };
}

// UI-WEB-693: every name a script uses is one it declares where the use stands, or a listed one, and what it moves is a node.
function resolve({ root, declared, unfit, needed }) {
  // The bindings of a name in the scopes around the walk, the innermost last.
  const live = new Map();
  const stack = [[root, false]];
  while (stack.length > 0) {
    const [scope, leaving] = stack.pop();
    if (leaving) {
      for (const name of scope.names.keys()) live.get(name).pop();
      continue;
    }
    for (const [name, binding] of scope.names) {
      if (!live.has(name)) live.set(name, []);
      live.get(name).push(binding);
    }
    for (const use of scope.uses) {
      const { name, local } = use;
      const bindings = live.get(name);
      if (bindings !== undefined && bindings.length > 0) {
        use.binding = bindings[bindings.length - 1];
        continue;
      }
      if (declared.has(name)) doubtOf(`"${name}" used outside the scope of its declaration`);
      if (local) doubtOf(`"${name}" assigned or listened with and not declared`);
      if (!NAMES.has(name)) doubtOf(`the name "${name}"`);
    }
    stack.push([scope, true]);
    for (const inner of scope.inner) stack.push([inner, false]);
  }
  // UI-WEB-702
  for (const { use, template } of needed) {
    const held = use.binding === null || unfit.has(use.name) ? null : use.binding.node;
    if (held === null) doubtOf(`"${use.name}" is not surely a node`);
    if (template && !held.template) doubtOf(`"${use.name}" is not surely a template`);
  }
}

// {doubt: null, strings: every string of it} for a script that is read as loading nothing, else {doubt: why}.
function judgeScript(text) {
  try {
    const tokens = lex(text);
    resolve(parse(tokens));
    return { doubt: null, strings: tokens.filter((tk) => tk.t === 'str').flatMap((tk) => values(tk.v)) };
  } catch (e) {
    return { doubt: e instanceof Doubt ? e.message : 'it cannot be parsed', strings: [] };
  }
}

module.exports = { readPage, judgeScript };
