### MCP-VAL-1 — Every `tools/call` is validated against the tool's `inputSchema` before its handler runs
- **kind:** req

`schema-validate.cjs`, wired into `handleToolsCall`, refuses an unrecognized key, a wrong type, a missing required field or a value outside a declared `enum` as a JSON-RPC `INVALID_PARAMS` error and never forwards it to the handler. The message names the tool, the exact field as a dotted/bracketed path from the argument root (for example `entry.model.family` or `dependsOn[0].link`) and what was expected.

### MCP-VAL-2 — A tool's own domain refusal stays as a second line behind the central schema check
- **kind:** info

Before schema enforcement, `additionalProperties: false` was documentation only: a handler read its object argument field by field and silently discarded the rest, and one stray field even persisted into the tracker through a depends-on entry. A tool's own refusal for the same fact (such as the report validator's allowed-keys rule) is now reachable only by code that bypasses the server, such as unit tests.

### MCP-VAL-3 — The schema dialect is deliberately narrow and covers only the keywords this repository's schemas use
- **kind:** info

Supported: `type` (`object`, `array`, `string`, `integer`, `number`, `boolean`, `null`, singly or as a union array), `properties`, `required`, `additionalProperties` (boolean or a schema for every key not in `properties`), `items` (one schema, never tuple form), `enum`, `const`, `minimum`, `minLength`, `allOf`, and a local-file `$ref` resolved through a caller-supplied `refResolver`. `description`, `$schema`, `$id` and `title` are never inspected.
The same dialect validates the shipped report schemas; tool inputSchemas use no `$ref`.

### MCP-VAL-4 — A schema using a construct outside the dialect refuses to load at startup
- **kind:** req

`assertSchemaSupported` runs once per registered tool (in `loadTools`) and once per shipped report schema file (at `report-schema-store.cjs` load). An unsupported keyword (`pattern`, `maximum`, `oneOf`/`anyOf`, tuple `items`, `if`/`then`/`else`) or unknown `type` fails with one stderr line (a `require()`-time throw for a report schema) naming the schema and the construct: never a stack trace, never a silent partial registry.
Why: a validator that silently passed a construct it does not understand would repeat the defect it exists to fix.

### MCP-VAL-5 — A new schema keyword must be taught to both the startup check and the runtime validator in one change
- **kind:** info

Otherwise a schema either skips the new constraint silently or becomes permanently unloadable. A constraint may instead be restated in terms the dialect already supports.

### MCP-VAL-6 — A business refusal is a tool result with `isError: true`, and only protocol failures are transport errors
- **kind:** req

A handler's own refusal and the per-role permission gate's refusal return a tool result carrying `isError: true`. A JSON-RPC transport error is reserved for an unknown tool name, malformed `tools/call` params, an unrecognized or unset `MCP_GITLAB_ROLE`, a schema-validation failure, or a handler that threw.

### MCP-VAL-7 — Each tool's detailed input schema, rules and failure modes are in its module's header comment
- **kind:** info

The server's internal contract (tool registry, byte safety, policy-as-data) is documented in each module's own header comment under `tooling/mcp-gitlab/`. The live count of operations comes from the coverage registry checked on every merge request, never from a hand-typed number in prose.

### MCP-VAL-8 — No registered MCP tool description and no parameter description carries a tracker reference
- **kind:** req

Every tool the server registers, for every role, has a tool description and parameter descriptions free of a tracker reference: no `#` followed by two or more digits, and no word `Task` followed by a number with or without `#`.
A caller reads a description without access to this repository's tracker, so such a number is history that tells it nothing. The rule covers the whole registry, not a named subset.

### MCP-VAL-9 — No refusal, error or warning text a tool returns carries a tracker reference of this repository
- **kind:** req
- **depends:** MCP-VAL-8

The fixed wording of every refusal, error and warning an MCP tool returns to its caller, for every role, is free of a tracker reference: no `#` followed by two or more digits, and no word `Task` followed by a number with or without `#`.
A caller's agent reads this text at run time without access to this repository's tracker, so a number in it is history that tells it nothing. A value the tool interpolates from the caller's own project (an item iid it was asked about) is not part of the fixed wording and is outside the rule. It is a sibling of MCP-VAL-8, which covers descriptions only, so each fact stays one checkable claim over one surface.
