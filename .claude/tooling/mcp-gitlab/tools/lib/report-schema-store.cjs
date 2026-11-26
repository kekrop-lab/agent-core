// VENDORED from agent-core@v2.38.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/report-schema-store.cjs — loads the TWO shipped report schema
 * documents from disk (agent-core Task #486) and exposes them, ALREADY
 * validated as loadable by `schema-validate.cjs`'s own dialect, as the
 * single runtime authority for report shape:
 *
 *   - `kekrop-task-report-1.schema.json` — the base document schema, the one
 *     `report-schema.cjs` already documented but never actually applied at
 *     runtime before this Task.
 *   - `kekrop-task-report-1-finalized.schema.json` — the stricter
 *     completeness profile a FINALIZED report (draft: false) must satisfy,
 *     composed from the base file via `allOf` + a local `$ref` (never a
 *     second copy of the shape — see that file's own `description`).
 *
 * THIS MODULE OWNS THE FILESYSTEM/RESOLUTION CONCERN, DELIBERATELY KEPT OUT
 * OF `schema-validate.cjs` ITSELF (that module's own header states this):
 * `schema-validate.cjs` is a generic, dialect-only validator that resolves
 * NOTHING on its own — every place it can encounter a "$ref" takes an
 * OPTIONAL `refResolver` function, and this module is the one place that
 * builds a real one: a bare schema filename (e.g.
 * "kekrop-task-report-1.schema.json", exactly as the finalized profile's own
 * `$ref` names it) resolves to the already-loaded, already-parsed schema
 * object for that file, never a second disk read per lookup.
 *
 * FAILS LOUD AT REQUIRE TIME, THE SAME DISCIPLINE `server.cjs` ALREADY
 * APPLIES TO EVERY `tools/*.cjs` INPUTSCHEMA (`schema-validate.cjs`'s own
 * header: "a validator that silently PASSED a construct it does not
 * understand would reproduce exactly the defect being fixed"): both shipped
 * schema files are run through `assertSchemaSupported` once, here, at module
 * load — a schema-validate.cjs dialect gap or a malformed schema file turns
 * into an immediate, loud `require()`-time throw naming the offending file
 * and construct, never a silent pass that only surfaces the first time a
 * report is actually validated.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { assertSchemaSupported, validateValue } = require('../../schema-validate.cjs');

const SCHEMAS_DIR = path.join(__dirname, '..', '..', 'schemas');
const BASE_FILE = 'kekrop-task-report-1.schema.json';
const FINALIZED_FILE = 'kekrop-task-report-1-finalized.schema.json';

/**
 * Loads and parses one shipped schema file. Strips a leading vendored
 * `<!-- VENDORED from agent-core@vX.Y.Z ... -->` HTML-comment line first
 * (#488) — UNTIL agent-core Task #621, `bootstrap.sh`'s `header_for()`
 * stamped exactly that comment onto every `.json` file it vendored (its own
 * default case, no `.json`-specific branch), so a real consumer's copy of
 * this schema file under `.claude/tooling/mcp-gitlab/schemas/` was NOT
 * parseable JSON as-is. Since Task #621, `header_for()` returns an empty
 * string for `.json` instead — no header is stamped at all — so this strip
 * is a no-op for any consumer vendored from a tag at or after that fix, and
 * load-bearing only for one still running an older vendored copy of
 * `bootstrap.sh`, or one that has not yet re-vendored past it. The source
 * copy under this repository's own `tooling/` (where THIS repo's own MCP
 * server actually runs from, per `.mcp.json`) never carried a header at
 * all, so the strip has always been a harmless no-op here regardless. This
 * module is the ONE place any file under `SCHEMAS_DIR` is ever read from
 * disk — retired report-schema-normalize.cjs's own private, duplicate strip
 * used to cover this for that one caller; this is now the only copy.
 */
function loadSchemaFile(filename) {
  const raw = fs.readFileSync(path.join(SCHEMAS_DIR, filename), 'utf8');
  const stripped = raw.replace(/^\s*<!--.*-->\s*\r?\n?/, '');
  return JSON.parse(stripped);
}

const schemasByFile = new Map([
  [BASE_FILE, loadSchemaFile(BASE_FILE)],
  [FINALIZED_FILE, loadSchemaFile(FINALIZED_FILE)],
]);

/**
 * The one `refResolver` this whole module ever hands to
 * `schema-validate.cjs` — a bare shipped-schema FILENAME (never a JSON
 * Pointer, never a URL) resolves to the already-parsed schema object for
 * that file. Throws, naming the unresolved reference and the known file set,
 * rather than returning `undefined` and letting a downstream `isPlainObject`
 * check fail with a confusing, unrelated message.
 */
function resolveRef(ref) {
  const schema = schemasByFile.get(ref);
  if (!schema) {
    throw new Error(
      `report-schema-store.cjs: "$ref": "${ref}" does not resolve to a known shipped schema file — known: ${JSON.stringify([...schemasByFile.keys()])}`,
    );
  }
  return schema;
}

// Fail loud, at load time, for BOTH files — see this module's own header.
for (const [filename, schema] of schemasByFile) {
  assertSchemaSupported(schema, `report-schema-store:${filename}`, '', resolveRef);
}

const BASE_SCHEMA = schemasByFile.get(BASE_FILE);
const FINALIZED_SCHEMA = schemasByFile.get(FINALIZED_FILE);

/**
 * Validates `value` against `schema` via `schema-validate.cjs`'s own
 * `validateValue`, wired to this module's `resolveRef`, and turns the
 * `{path, message}` shape it returns on failure into the SAME
 * `{ok, rule, reason}` refusal shape every other validator in
 * `report-schema.cjs` already returns — so a caller (`report-persist.cjs`)
 * never has to special-case "this refusal came from the JSON Schema layer"
 * versus "this one came from a hand-coded rule".
 */
function validateAgainst(schema, value) {
  const err = validateValue(value, schema, '', resolveRef);
  if (!err) return { ok: true, rule: 'report-schema' };
  const fieldPath = err.path === '' ? '(root)' : err.path;
  return {
    ok: false,
    rule: 'report-schema',
    reason: `field "${fieldPath}" ${err.message}`,
    path: err.path,
  };
}

/** The base document shape — applies to EVERY report, draft or finalized. */
function validateReportDocument(report) {
  return validateAgainst(BASE_SCHEMA, report);
}

/** The stricter completeness profile — applies only once `draft` is `false`. */
function validateFinalizedReport(report) {
  return validateAgainst(FINALIZED_SCHEMA, report);
}

module.exports = {
  BASE_FILE,
  FINALIZED_FILE,
  BASE_SCHEMA,
  FINALIZED_SCHEMA,
  resolveRef,
  validateReportDocument,
  validateFinalizedReport,
};
