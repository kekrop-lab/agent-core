#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the refusal-text rule MCP-VAL-9: the fixed wording of every refusal, error and
# warning an MCP tool returns carries no tracker reference (a `#` followed by two or more digits,
# or the word `Task` followed by a number, with or without `#`).
#
# Method: a static scan of every string literal and every template-literal text chunk in every
# `*.cjs` under tooling/mcp-gitlab/ (tools, tools/lib, the server and its helper modules). A
# refusal-path sample would cover only the paths a fixture reaches; message text lives in many lib
# modules (report-schema, close-time-backfill, ...) whose branches no fixture set exhausts, while
# the scan sees every literal. Comments are skipped (a comment may cite a tracker number, it never
# reaches a caller) and so are the `${...}` parts of a template literal (a value interpolated from
# the caller's own project is outside the rule); the code inside `${...}` is still scanned for
# further literals. The scan is deliberately wider than "messages": a string literal that is not
# message text must not carry such a reference either, so a hit is fixed, never waved through.
# The only exemptions are values that merely look like a reference and never reach a caller as
# text: a whole-literal hex colour (#428BCA) and the three fixed control samples the closing-keyword
# self-check feeds to its own regex (closing-keywords.cjs).
#
# The tokenizer knows line/block comments, single/double-quoted strings, template literals with
# nested `${...}`, and regex literals (told apart from division by the previous token). It
# fails loudly when a file ends inside a string, template or comment, so a lexing slip can never
# pass silently as "no hits".
#
# Lives at the repo root, outside every vendored layer; runs against the WORKING TREE modules,
# needs only node. Picked up by the shared mcp-gitlab-test job's tests/mcp-gitlab-* glob.
#
# Docs facts (docs/mcp/validation.md) this file checks, named by ID:
#   MCP-VAL-9 (no refusal, error or warning text a tool returns carries a tracker reference)
#
# Usage: sh tests/mcp-gitlab-refusal-text-rules.test.sh
# Exit: 0 on success, 1 on any failure.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"

REPO_ROOT="$REPO_ROOT" node -e '
const fs = require("fs");
const path = require("path");
const root = path.join(process.env.REPO_ROOT, "tooling", "mcp-gitlab");

function listCjs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listCjs(p));
    else if (e.name.endsWith(".cjs")) out.push(p);
  }
  return out.sort();
}

const REGEX_PREV_WORDS = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "yield", "await"]);

// Returns [{line, text}] for every string literal / template text chunk in src.
function literals(src, file) {
  const out = [];
  let i = 0, line = 1;
  const braces = []; // per open template "${": the brace depth to restore when it closes
  let depth = 0;
  let prev = { t: "start" }; // last significant token: word | punct | value
  const fail = (m) => { throw new Error(file + ":" + line + ": " + m); };
  function readString(q) {
    const start = line;
    let s = "";
    i++;
    while (i < src.length && src[i] !== q) {
      if (src[i] === "\\") { s += src[i++]; }
      if (src[i] === "\n") fail("newline inside a quoted string");
      s += src[i++];
    }
    if (i >= src.length) fail("unterminated string");
    i++;
    out.push({ line: start, text: s });
  }
  // Reads template text from the current index to the closing backtick or a "${".
  // Returns true when stopped at "${" (code resumes), false at the closing backtick.
  function readTemplateChunk() {
    const start = line;
    let s = "";
    while (i < src.length) {
      const c = src[i];
      if (c === "\\") { s += c + src[i + 1]; if (src[i + 1] === "\n") line++; i += 2; continue; }
      if (c === "`") { i++; out.push({ line: start, text: s }); return false; }
      if (c === "$" && src[i + 1] === "{") { i += 2; out.push({ line: start, text: s }); return true; }
      if (c === "\n") line++;
      s += c; i++;
    }
    fail("unterminated template literal");
  }
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      if (end < 0) fail("unterminated block comment");
      for (let k = i; k < end; k++) if (src[k] === "\n") line++;
      i = end + 2; continue;
    }
    if (c === "#" && i === 0 && src[1] === "!") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "\"" || c === "\x27") { readString(c); prev = { t: "value" }; continue; }
    if (c === "`") {
      i++;
      if (readTemplateChunk()) { braces.push(depth); depth = 0; prev = { t: "punct", v: "{" }; }
      else prev = { t: "value" };
      continue;
    }
    if (c === "{") { depth++; prev = { t: "punct", v: c }; i++; continue; }
    if (c === "}") {
      if (depth === 0 && braces.length) {
        // End of a template "${...}" expression: back into template text.
        depth = braces.pop();
        if (readTemplateChunk()) { braces.push(depth); depth = 0; prev = { t: "punct", v: "{" }; }
        else prev = { t: "value" };
        continue;
      }
      depth--; prev = { t: "punct", v: c }; i++; continue;
    }
    if (c === "/") {
      const regexOk = prev.t === "start" || (prev.t === "punct" && !")]}".includes(prev.v)) || (prev.t === "word" && REGEX_PREV_WORDS.has(prev.v));
      if (regexOk) {
        i++;
        let inClass = false;
        while (i < src.length) {
          const d = src[i];
          if (d === "\n") fail("newline inside a regex literal");
          if (d === "\\") { i += 2; continue; }
          if (d === "[") inClass = true;
          else if (d === "]") inClass = false;
          else if (d === "/" && !inClass) break;
          i++;
        }
        if (i >= src.length) fail("unterminated regex literal");
        i++;
        while (i < src.length && /[a-z]/i.test(src[i])) i++;
        prev = { t: "value" };
        continue;
      }
      prev = { t: "punct", v: c }; i++; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i; while (j < src.length && /[\w$]/.test(src[j])) j++;
      prev = { t: "word", v: src.slice(i, j) }; i = j; continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i; while (j < src.length && /[\w.]/.test(src[j])) j++;
      prev = { t: "value" }; i = j; continue;
    }
    prev = { t: "punct", v: c }; i++;
  }
  if (braces.length || depth !== 0) fail("unbalanced braces at end of file");
  return out;
}

// Exact literals that match a rule yet are not message text (see the header).
const EXEMPT = new Set(["Closes #123", "Fixes #456", "See #123"]);
const isExempt = (t) => EXEMPT.has(t) || /^#[0-9A-Fa-f]{6}$/.test(t);
const rules = [[/#\d{2,}/, "a tracker number"], [/\bTask #?\d/, "a Task reference"]];
let fails = 0, files = 0, lits = 0;
for (const file of listCjs(root)) {
  files++;
  const rel = path.relative(process.env.REPO_ROOT, file).split(path.sep).join("/");
  let found;
  try { found = literals(fs.readFileSync(file, "utf8"), rel); }
  catch (e) { console.error("FAIL [lexer] " + e.message); fails++; continue; }
  for (const { line, text } of found) {
    lits++;
    if (isExempt(text)) continue;
    for (const [re, what] of rules) {
      if (re.test(text)) { console.error("FAIL [" + rel + ":" + line + "] carries " + what + ": " + text.replace(/\s+/g, " ").slice(0, 160)); fails++; }
    }
  }
}
if (files === 0) { console.error("FAIL: no module found under " + root); process.exit(1); }
if (fails) process.exit(1);
console.log("OK: " + files + " mcp-gitlab modules, " + lits + " string literals carry no tracker number and no Task reference");
'
