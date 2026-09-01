// VENDORED from agent-core@v2.0.10 — do not edit here; open a task in agent-core
/*
 * tooling/mcp-gitlab/schema-validate.cjs — the central argument validator
 * that closes the class of gap Task #304 exists to fix: `server.cjs` used
 * to hand a "tools/call" request's raw `arguments` object straight to a
 * tool's `handler(args)` with no check against that same tool's own
 * `inputSchema` at all. A schema's `additionalProperties: false` was
 * therefore documentation, never enforcement — any handler that read its
 * object argument field-by-field silently dropped whatever else arrived
 * (four such places, #302/#304's own survey; the worst of them,
 * `policy.cjs`'s `validateDependsOnEntry`, did not even drop the stray key —
 * `serializeDependsOn` wrote it, raw, straight into the tracker).
 *
 * THE FIX IS STRUCTURAL, NOT FOUR PATCHES. `server.cjs` now validates every
 * "tools/call" request's `arguments` against the target tool's own
 * `inputSchema` BEFORE the handler ever runs (see server.cjs's own
 * `handleToolsCall`) — this module is that check, plus its own startup
 * counterpart (`assertSchemaSupported`, called once per registered tool by
 * `loadTools`) that refuses to let a schema this validator cannot fully
 * enforce load at all. That ordering is the whole point: a validator that
 * silently PASSED a construct it does not understand would reproduce
 * exactly the defect being fixed here — a promise of checking, without
 * checking. A loud failure at load time (naming the tool and the exact
 * unsupported keyword) is acceptable; a silent pass at call time is not.
 *
 * THE DIALECT THIS MODULE COVERS IS DELIBERATELY NARROW — not a general
 * JSON-Schema engine, but exactly the keyword set this repository's own
 * `tools/*.cjs` schemas actually use (surveyed mechanically for #304, every
 * `inputSchema` block in `tools/*.cjs` read end to end):
 *
 *   - "type"                 — 'object' | 'array' | 'string' | 'integer' |
 *                               'number' | 'boolean' | 'null', OR an array
 *                               of those names (a union — e.g. the token-
 *                               split fields' own `['number', 'null']`,
 *                               meaning "not measured yet" reads as an
 *                               explicit null rather than an absent key).
 *   - "properties"           — a plain object mapping a property name to
 *                               its own nested schema (recursive).
 *   - "required"              — an array of property-name strings that MUST
 *                               be present (and not literally `undefined`)
 *                               on an object value.
 *   - "additionalProperties" — boolean ONLY. `false` refuses any object key
 *                               not named in "properties" (this is the
 *                               enforcement half of the fix — every schema
 *                               below is expected to set this explicitly at
 *                               every object level a caller's stray key
 *                               could otherwise slip through, exactly the
 *                               four places #304 names). Omitted (or `true`)
 *                               stays permissive, matching plain JSON
 *                               Schema's own default — used deliberately by
 *                               `report_finalize`'s own `fields` object,
 *                               whose own top-level-key check is that tool's
 *                               domain business rule, not a shape fact this
 *                               validator should also own.
 *   - "items"                 — a single nested schema applied to every
 *                               element of an array value (this dialect has
 *                               no tuple-form "items" — no schema currently
 *                               uses one).
 *   - "enum"                  — an array of exact allowed values.
 *   - "description"           — never a validation keyword; carried for the
 *                               MCP client to read, always allowed, never
 *                               inspected here.
 *
 * ANY OTHER KEYWORD (oneOf/anyOf/allOf, pattern, minimum/maximum,
 * minLength/maxLength, const, format, minItems/maxItems, uniqueItems, a
 * schema-shaped "additionalProperties", a tuple-array "items", ...) is an
 * UNSUPPORTED CONSTRUCT: `assertSchemaSupported` throws, naming the tool and
 * the exact keyword and path, and `server.cjs` turns that into a startup
 * failure — see this file's own header above and server.cjs's `loadTools`.
 * Extending the dialect (a real future need, not a hypothetical one) means
 * teaching BOTH `assertSchemaSupported` (self-check) and `validateValue`
 * (runtime check) the new keyword together, in the same change — teaching
 * only one half would either reintroduce a silent skip (self-check allows
 * it, runtime never enforces it) or make every schema using it unloadable
 * forever (runtime enforces it, self-check still refuses it).
 */

'use strict';

const ALLOWED_SCHEMA_KEYS = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'description',
]);

const KNOWN_TYPE_NAMES = new Set(['object', 'array', 'string', 'integer', 'number', 'boolean', 'null']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function describePath(path) {
  return path === '' ? '(root)' : path;
}

function childPath(path, key) {
  return path === '' ? key : `${path}.${key}`;
}

function typeListOf(schema) {
  return Array.isArray(schema.type) ? schema.type : [schema.type];
}

/**
 * Recursively asserts that `schema` (and everything nested under its own
 * "properties"/"items") uses ONLY the keyword/type vocabulary this module
 * enforces. Throws a plain Error naming the offending TOOL, the exact
 * unsupported keyword or type name, and the schema PATH it was found at —
 * never returns a partial "mostly fine" verdict. This is the fail-loud half
 * of the fix: called once per registered tool at server startup
 * (server.cjs's own `loadTools`), never at call time.
 */
function assertSchemaSupported(schema, toolName, path) {
  const at = path === undefined ? '' : path;

  if (!isPlainObject(schema)) {
    throw new Error(`tool "${toolName}": inputSchema at "${describePath(at)}" must be a plain object schema, got ${JSON.stringify(schema)}`);
  }

  for (const key of Object.keys(schema)) {
    if (!ALLOWED_SCHEMA_KEYS.has(key)) {
      throw new Error(
        `tool "${toolName}": inputSchema at "${describePath(at)}" uses unsupported keyword "${key}" — ` +
          'this validator\'s dialect does not cover it (extend tooling/mcp-gitlab/schema-validate.cjs\'s ' +
          'ALLOWED_SCHEMA_KEYS and its runtime check together, or simplify the schema)',
      );
    }
  }

  let typesDeclared = null;
  if (Object.prototype.hasOwnProperty.call(schema, 'type')) {
    typesDeclared = typeListOf(schema);
    if (typesDeclared.length === 0 || typesDeclared.some((t) => typeof t !== 'string' || !KNOWN_TYPE_NAMES.has(t))) {
      throw new Error(
        `tool "${toolName}": inputSchema at "${describePath(at)}" declares unsupported "type" ${JSON.stringify(schema.type)} — ` +
          `known type names are ${JSON.stringify([...KNOWN_TYPE_NAMES])} (singly or as a union array)`,
      );
    }
  }

  if (Object.prototype.hasOwnProperty.call(schema, 'enum') && !Array.isArray(schema.enum)) {
    throw new Error(`tool "${toolName}": inputSchema at "${describePath(at)}"'s "enum" must be an array, got ${JSON.stringify(schema.enum)}`);
  }

  if (Object.prototype.hasOwnProperty.call(schema, 'additionalProperties') && typeof schema.additionalProperties !== 'boolean') {
    throw new Error(
      `tool "${toolName}": inputSchema at "${describePath(at)}"'s "additionalProperties" must be a boolean — a schema-shaped ` +
        '"additionalProperties" (constraining the TYPE of extra properties, rather than forbidding them) is not in this dialect',
    );
  }

  if (Object.prototype.hasOwnProperty.call(schema, 'required')) {
    if (!Array.isArray(schema.required) || schema.required.some((r) => typeof r !== 'string')) {
      throw new Error(`tool "${toolName}": inputSchema at "${describePath(at)}"'s "required" must be an array of strings`);
    }
  }

  const hasProperties = Object.prototype.hasOwnProperty.call(schema, 'properties');
  const hasItems = Object.prototype.hasOwnProperty.call(schema, 'items');

  if (hasProperties) {
    if (!isPlainObject(schema.properties)) {
      throw new Error(`tool "${toolName}": inputSchema at "${describePath(at)}"'s "properties" must be a plain object`);
    }
    for (const propName of Object.keys(schema.properties)) {
      assertSchemaSupported(schema.properties[propName], toolName, childPath(at, propName));
    }
  }

  if (hasItems) {
    // No tuple-form "items" anywhere in this repository's own schemas — a
    // bare array would silently mean something entirely different (one
    // schema per position) than this dialect's single-schema-for-every-
    // element meaning, so it is refused outright rather than guessed at.
    if (Array.isArray(schema.items)) {
      throw new Error(
        `tool "${toolName}": inputSchema at "${describePath(at)}" declares a tuple-form (array) "items" — this dialect only ` +
          'supports a single nested schema applied to every array element',
      );
    }
    assertSchemaSupported(schema.items, toolName, `${at}[]`);
  }
}

function matchesType(value, typeName) {
  switch (typeName) {
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'null':
      return value === null;
    default:
      // Unreachable once assertSchemaSupported has already run over every
      // registered tool's schema at startup — never reached for a schema
      // this module itself accepted.
      return false;
  }
}

function describeValue(value) {
  if (value === undefined) return 'undefined (missing)';
  if (value === null) return 'null';
  if (Array.isArray(value)) return `array (length ${value.length})`;
  const t = typeof value;
  if (t === 'string') return `string ${JSON.stringify(value.length > 60 ? `${value.slice(0, 60)}…` : value)}`;
  if (t === 'object') return 'object';
  return `${t} (${JSON.stringify(value)})`;
}

/**
 * Validates `value` against `schema` (already known-supported — this is
 * ALWAYS called after `assertSchemaSupported` has accepted the schema at
 * startup). Returns `null` on success, or `{ path, message }` naming the
 * exact field and what was expected — the shape `validateToolArgs` turns
 * into one human-readable line naming the tool too.
 */
function validateValue(value, schema, path) {
  if (Object.prototype.hasOwnProperty.call(schema, 'type')) {
    const typeNames = typeListOf(schema);
    if (!typeNames.some((t) => matchesType(value, t))) {
      const wanted = typeNames.length === 1 ? typeNames[0] : `one of [${typeNames.join(', ')}]`;
      return { path, message: `must be of type ${wanted} — got ${describeValue(value)}` };
    }
  }

  if (Object.prototype.hasOwnProperty.call(schema, 'enum')) {
    const found = schema.enum.some((allowed) => allowed === value || (Number.isNaN(allowed) && Number.isNaN(value)));
    if (!found) {
      return { path, message: `must be one of ${JSON.stringify(schema.enum)} — got ${describeValue(value)}` };
    }
  }

  if (isPlainObject(value)) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, key) || value[key] === undefined) {
          return { path: childPath(path, key), message: 'is required but missing' };
        }
      }
    }
    if (isPlainObject(schema.properties)) {
      for (const key of Object.keys(value)) {
        const childSchema = schema.properties[key];
        if (childSchema === undefined) {
          if (schema.additionalProperties === false) {
            return { path: childPath(path, key), message: 'is not a recognized argument — remove it, or check this tool\'s inputSchema' };
          }
          continue;
        }
        const err = validateValue(value[key], childSchema, childPath(path, key));
        if (err) return err;
      }
    } else if (schema.additionalProperties === false) {
      const keys = Object.keys(value);
      if (keys.length > 0) {
        return {
          path: childPath(path, keys[0]),
          message: 'is not a recognized argument — this tool declares no properties at all here',
        };
      }
    }
  }

  if (Array.isArray(value) && schema.items !== undefined) {
    for (let i = 0; i < value.length; i += 1) {
      const err = validateValue(value[i], schema.items, `${path}[${i}]`);
      if (err) return err;
    }
  }

  return null;
}

/**
 * Validates one "tools/call" request's `args` against `tool.inputSchema`.
 * Returns `{ ok: true }` or `{ ok: false, message }` — `message` always
 * names the TOOL, the offending FIELD (a dotted/bracketed path from the
 * argument root), and what was expected, so a caller reading it back knows
 * what to change without opening this server's source (#304's own
 * requirement — the error message is part of the product).
 */
function validateToolArgs(tool, args) {
  const err = validateValue(args, tool.inputSchema, '');
  if (!err) return { ok: true };
  return {
    ok: false,
    message: `invalid arguments for tool "${tool.name}": field "${describePath(err.path)}" ${err.message}`,
  };
}

module.exports = {
  ALLOWED_SCHEMA_KEYS,
  KNOWN_TYPE_NAMES,
  assertSchemaSupported,
  validateValue,
  validateToolArgs,
};
