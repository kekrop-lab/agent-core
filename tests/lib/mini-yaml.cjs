// tests/lib/mini-yaml.cjs — a small reader for the YAML subset the shipped CI fragments use, so a test
// can parse a fragment with Node core only (this repository's CI test images have no npm packages).
// Supported: block mappings, block lists, `- key: value` list items that are mappings (as YAML does: any plain item holding `: ` or ending in `:`), flow lists
// `[a, b]`, plain / single-quoted / double-quoted scalars, `|` block scalars (as mapping values and as list
// items), full-line comments and trailing ` #` comments of plain scalars. Anything else is not parsed:
// the reader throws on a tab indent or a line it cannot classify, so a fragment that leaves the subset
// fails the test instead of being half-read.

'use strict';

const { renderFragment } = require('./app-root-render.cjs');

function parse(text) {
  const raw = text.replace(/\r\n/g, '\n').split('\n');
  for (let n = 0; n < raw.length; n++) if (/^\s*\t/.test(raw[n])) throw new Error(`line ${n + 1}: tab indent`);
  let i = 0;
  const indentOf = (l) => l.length - l.trimStart().length;
  const skip = () => { while (i < raw.length && (raw[i].trim() === '' || raw[i].trim().startsWith('#'))) i++; };

  function scalar(s) {
    const t = s.trim();
    if (t.startsWith('[') && t.endsWith(']')) {
      const inner = t.slice(1, -1).trim();
      return inner === '' ? [] : inner.split(',').map((p) => scalar(p));
    }
    if ((t.startsWith("'") && t.endsWith("'") && t.length >= 2)) return t.slice(1, -1).replace(/''/g, "'");
    if ((t.startsWith('"') && t.endsWith('"') && t.length >= 2)) return t.slice(1, -1);
    const noComment = t.replace(/\s+#.*$/, '');
    if (noComment === 'true') return true;
    if (noComment === 'false') return false;
    return noComment;
  }

  // The lines of a block scalar whose parent sits at `parentIndent`, dedented, joined by LF.
  function blockScalar(parentIndent) {
    const lines = [];
    let base = -1;
    while (i < raw.length && (raw[i].trim() === '' || indentOf(raw[i]) > parentIndent)) {
      if (raw[i].trim() !== '' && base < 0) base = indentOf(raw[i]);
      lines.push(raw[i].trim() === '' ? '' : raw[i].slice(base));
      i++;
    }
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    return `${lines.join('\n')}\n`;
  }

  function block() {
    skip();
    if (i >= raw.length) return null;
    const ind = indentOf(raw[i]);
    if (raw[i].trim().startsWith('- ') || raw[i].trim() === '-') return list(ind);
    return mapping(ind);
  }

  // YAML reads a plain (not quoted, not flow, not a block scalar) list item as a one-key mapping as soon as the
  // scalar holds `: ` or ends in `:` (a trailing ` #` comment is not part of the scalar). A reader laxer than
  // that would call `- echo "x: y"` a string and hide the very defect the CI fragments must not have (Task #1087).
  function isMappingItem(body) {
    if (body === '' || /^['"[{|>&*!%@`#]/.test(body)) return false;
    return /:(?:\s|$)/.test(body.replace(/\s+#.*$/, ''));
  }

  function list(ind) {
    const out = [];
    for (;;) {
      skip();
      if (i >= raw.length || indentOf(raw[i]) !== ind || !raw[i].trim().startsWith('-')) break;
      const body = raw[i].trim().slice(1).trim();
      if (body === '|') { i++; out.push(blockScalar(ind)); continue; }
      if (isMappingItem(body)) {
        // A mapping item: re-read the rest of the line as the first key of a mapping two columns deeper.
        raw[i] = `${' '.repeat(ind + 2)}${body}`;
        out.push(mapping(ind + 2));
      } else {
        out.push(scalar(body));
        i++;
      }
    }
    return out;
  }

  function mapping(ind) {
    const obj = {};
    for (;;) {
      skip();
      if (i >= raw.length || indentOf(raw[i]) !== ind || raw[i].trim().startsWith('- ')) break;
      const line = raw[i].trim();
      const m = /^([^:\s][^:]*?):(?:\s+(.*))?$/.exec(line);
      if (m === null) throw new Error(`line ${i + 1}: cannot read ${JSON.stringify(line)}`);
      const key = m[1];
      const rest = m[2] === undefined ? '' : m[2].trim();
      i++;
      if (rest === '|') {
        obj[key] = blockScalar(ind);
      } else if (rest === '') {
        skip();
        obj[key] = i < raw.length && indentOf(raw[i]) > ind ? block() : null;
      } else {
        obj[key] = scalar(rest);
      }
    }
    return obj;
  }

  return block();
}

// The leading rule every job of a shipped fragment carries, so that a pipeline created for one on-demand job holds that job alone.
const EXCLUSION_IF = '$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB';

// parse(), then each job's leading exclusion rule (and the `- when: on_success` tail a job with no rules of its own got with it) taken out
// again: the cases of the jobs' own pipelines and rules read the shape those jobs had before the exclusion rule. The exclusion rule
// itself is the cases of tests/ui-web-ondemand.test.sh, which use parse().
// The fragment is read as the project sees it: the token and the marked lines of a fragment are resolved for `appRoot` first (`.`, the
// repository root, unless the caller names a folder), so a case about a root project reads the paths it always read.
function parseFragment(text, appRoot) {
  const doc = parse(renderFragment(text, appRoot === undefined ? "." : appRoot));
  for (const [name, job] of Object.entries(doc)) {
    if (name.startsWith('.') || job === null || typeof job !== 'object' || !Array.isArray(job.rules)) continue;
    const first = job.rules[0];
    if (!first || first.if !== EXCLUSION_IF || first.when !== 'never') continue;
    const rest = job.rules.slice(1);
    if (rest.length === 1 && Object.keys(rest[0]).join() === 'when' && rest[0].when === 'on_success') delete job.rules;
    else job.rules = rest;
  }
  return doc;
}

module.exports = { parse, parseFragment };
