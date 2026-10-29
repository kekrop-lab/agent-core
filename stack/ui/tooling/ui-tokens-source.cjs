// ui-tokens-source.cjs — reads the design token sources, the part of the token build that does not depend on the
// platform (fact UI-WEB-5, used by UI-RN-6): every `*.json` file under the `tokens` directory is a source in the
// W3C design token format, together one token set, a token's name being the names along its path joined with
// "-". Shared by stack/ui-web and stack/ui-react-native. Not a command: it is required. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { cmp } = require('./ui-linkage.cjs');
const { listFiles } = require('./ui-files.cjs');

const SEGMENT_RE = /^[a-z0-9]+$/;

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Walks one parsed source. A node with `$value` is a token; any other key not starting with "$" is a
// group or a token and a segment of the name. Appends problems to `errors`, tokens to `tokens`. A token
// carries its `$type` (its own, else the nearest group's, as the format says) and its `$value`.
function walkSource(file, node, trail, inheritedType, tokens, errors) {
  const groupType = typeof node.$type === 'string' ? node.$type : inheritedType;
  for (const key of Object.keys(node)) {
    if (key.startsWith('$')) continue;
    const here = [...trail, key];
    const label = here.join('.');
    if (!SEGMENT_RE.test(key)) {
      errors.push(`${file}: "${label}": a name segment must match [a-z0-9]+, got ${JSON.stringify(key)}`);
      continue;
    }
    const child = node[key];
    if (!isObject(child)) {
      errors.push(`${file}: "${label}" must be a group or a token (an object)`);
    } else if ('$value' in child) {
      const extra = Object.keys(child).filter((k) => !k.startsWith('$'));
      if (extra.length > 0) {
        errors.push(`${file}: "${label}" is a token ($value) and cannot hold "${extra[0]}"`);
      } else {
        tokens.push({ name: here.join('-'), path: here, file, type: typeof child.$type === 'string' ? child.$type : groupType, value: child.$value });
      }
    } else {
      walkSource(file, child, here, groupType, tokens, errors);
    }
  }
}

// Returns {files, tokens: [{name, path, file, type, value}], errors: [line]}. Two tokens with one name are an error.
function collect(root, cfg) {
  const files = listFiles(root, cfg.tokens, '.json');
  const tokens = [];
  const errors = [];
  for (const file of files) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(root, ...file.split('/')), 'utf8').replace(/^﻿/, ''));
    } catch (e) {
      errors.push(`${file}: not valid JSON: ${e.message}`);
      continue;
    }
    if (!isObject(data)) { errors.push(`${file}: the top level must be an object`); continue; }
    if ('$value' in data) { errors.push(`${file}: a token needs a name; the top level cannot hold "$value"`); continue; }
    walkSource(file, data, [], undefined, tokens, errors);
  }
  const first = new Map();
  for (const t of tokens) {
    if (first.has(t.name)) errors.push(`${t.file}: token "${t.name}" is already defined in ${first.get(t.name)}`);
    else first.set(t.name, t.file);
  }
  return { files, tokens, errors: errors.sort(cmp) };
}

module.exports = { collect, isObject };
