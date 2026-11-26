### MCP-LROLE-1 — A layer role declares its MCP tool set in an optional `tools` object of its manifest entry
- **kind:** req
- **depends:** VEN-ROLE-3, MCP-LROLE-2

The `tools` key of a role entry in `stack/<name>/layer.json` is an object with three optional keys: `like` (a string, the name of a core role), `add` (an array of tool names) and `remove` (an array of tool names). Every key is optional and an empty `tools` object is valid.
An entry without `tools` declares the smallest set: the read tools that every role holds (MCP-LROLE-2), and no write tool.

### MCP-LROLE-2 — The tool set of a layer role is the base set of `like`, plus `add`, minus `remove`
- **kind:** req
- **depends:** MCP-LROLE-1, MCP-ID-10

The base set is the read tools of every role together with the write tools the policy grants the core role named by `like`; without `like` it is the read tools alone. The declared set is the base set with every `add` tool included and every `remove` tool taken out.
The declaration is by reference: a tool that the policy grants the base role is granted to every layer role that names it in `like`, and a tool listed neither in `add` nor in the base set is never granted.

### MCP-LROLE-3 — An invalid `tools` declaration is refused in the bootstrap preflight, naming the layer, the entry, the key and the offending name
- **kind:** req
- **depends:** MCP-LROLE-1, MCP-LROLE-2, VEN-ROLE-5

The same preflight as the other manifest checks, so the target stays untouched, refuses: a `tools` that is not an object or has a key other than `like`, `add` and `remove`; a `like` that does not name a core role other than the Architect (a layer role is never a base); an `add` or `remove` that is not an array of strings; a tool name that no registered tool module carries.
It also refuses an `add` that names a tool reserved to the Architect, and a `remove` that names a tool outside the write tools of the base role (a read tool, or a tool the base does not hold). A layer role never holds an Architect-only tool.

### MCP-LROLE-4 — The set of roles of a project is the seven core roles followed by the roles of the selected layers
- **kind:** req
- **depends:** VEN-ROLE-13, VEN-ROLE-14, MCP-ID-1

The role set is the seven core roles, then the roles declared in the `layer.json` manifests of the selected layers, in manifest order. In a consumer the manifests are the vendored `.claude/stack/<layer>/layer.json` files; in this repository's source tree every layer directory with a manifest counts.
The `.mcp.json` entries, the settings pre-approval list, the launch validation of `MCP_GITLAB_ROLE` and the policy checks all use this one set, so a role is either accepted by all of them or by none.

### MCP-LROLE-5 — A server launched for a layer role authenticates as that role, and a role no selected layer declares is refused by name
- **kind:** req
- **depends:** MCP-LROLE-4, MCP-ID-1, MCP-ID-3, MCP-ID-4

`MCP_GITLAB_ROLE=<layer role>` is accepted exactly when the role's layer is selected, and the server then reads the PAT from `<secrets dir>/<role>.pat` like a core role. A name that no selected layer declares and that is not a core role is a startup refusal that names the value, with no fallback to any other credential. The PAT file of a missing role is never replaced by another role's file.
A layer manifest that is unreadable or invalid at startup fails the launch with the layer and the manifest named, instead of silently dropping its roles.

### MCP-LROLE-6 — The policy grants a layer role exactly its declared set and refuses every other tool the way it refuses a core role
- **kind:** req
- **depends:** MCP-LROLE-2, MCP-LROLE-4, MCP-ID-10

For a layer role the permission check allows a tool exactly when it is in the declared set of MCP-LROLE-2 and refuses it, before the handler runs, with the refusal a core role gets. The Architect's blanket access and the tools reserved to the Architect are unchanged.
Any per-tool narrowing that the policy applies to roles other than the Architect applies to a layer role that holds the tool, in the same way as to a core role.

### MCP-LROLE-7 — The policy consistency checks cover the declared sets of layer roles
- **kind:** req
- **depends:** MCP-LROLE-2, MCP-LROLE-4

The check that no Architect-only tool is reachable by another role, the check that every granted tool name has a registered module, and the check that every registered tool is reachable by some role take the declared sets of layer roles into account as they do the core matrix. A declared set that violates one of them fails the check by naming the layer role and the tool.

### MCP-LROLE-8 — `.mcp.json` and the server pre-approval list carry one entry per role of the set, layer roles included
- **kind:** req
- **depends:** MCP-LROLE-4, MCP-REG-3, MCP-REG-4, MCP-REG-11

`bootstrap.sh` writes an `mcp-gitlab-<role>` entry to `.mcp.json`, and the name to the `enabledMcpjsonServers` list of `.claude/settings.json`, for every role in the set of MCP-LROLE-4, with the launch command, the environment and the merge discipline of a core role's entry.
A layer that is not selected adds no entry, and a role of the set gets an entry whether or not the project dispatches it.

### MCP-LROLE-9 — Deselecting a layer on a re-vendor removes the entries of its roles from `.mcp.json` and from the pre-approval list
- **kind:** req
- **depends:** MCP-LROLE-8, VEN-ROLE-10

A role that the previous run's layer set declared and the new one does not loses its `mcp-gitlab-<role>` entry in `.mcp.json` and its name in `enabledMcpjsonServers`, because the server would refuse that role at launch. An entry that no layer role of the previous run owns is never removed by this step.
A re-run at the same tag with the same layers changes neither file.

### MCP-LROLE-10 — A layer role's `roles` entry in the project config has a core role's shape and is read by the same readers
- **kind:** req
- **depends:** MCP-CONF-6, MCP-LROLE-4

`.claude/mcp-gitlab-config.json` `roles` takes the key `<role>` for a layer role with the value `{username, patFile}` and the optional `email`, validated as a core role's. Nothing reads the entry of a role that is not in the set of MCP-LROLE-4, so such a leftover entry is inert and never an error.
The project fills the entry; the vendored template ships none for a layer role.

### MCP-LROLE-11 — The dispatch guard checks the dispatch of a role of a selected layer like a core execution role's and leaves any other subagent type untouched
- **kind:** req
- **depends:** MCP-LROLE-4, TOOL-HOOKS-13

The execution roles the guard checks are the six core execution roles plus the roles of the selected layers (the Architect is in neither). A dispatch of such a layer role needs the label forms, the role in the label equal to `subagent_type`, the `isolation` value and the live MCP server that a core role's dispatch needs; the server checked is the layer role's own.
A `subagent_type` that is not a role of the set passes the guard untouched, like `Explore`. A role of a layer that is not selected has no installed agent definition, so the harness itself refuses to dispatch it; the guard does not.

### MCP-LROLE-12 — provision-identities provisions the identity row of a layer role like a core role's and flags a mismatch with the role set
- **kind:** req
- **depends:** MCP-LROLE-4, VEN-PROV-2, VEN-PROV-10

Every row of the section 7 table, whatever its first cell says (`Coder`, `Coder (backend)`, `Technical Writer`), gets its user, membership and token: the first cell is a free label and is not matched against role names. A layer role's row is provisioned with the same idempotence and the execution-role access level.
A layer role is matched to its row by the folded label: lower-cased, with spaces turned into hyphens, it equals the role name (`UI Designer` matches `ui-designer`). A role of the selected layers with no such row is reported on stderr by name and counted as a failed identity, so the run exits non-zero.

### MCP-LROLE-13 — provision-tracker creates the same labels whatever the role set
- **kind:** req
- **depends:** VEN-PROV-1

The label taxonomy has no role-named label, so a project with layer roles gets the same labels as one without; a layer role works with the labels of the taxonomy.

### MCP-LROLE-14 — The agent-identity checks recognise a layer role by its row of the identity table
- **kind:** req
- **depends:** MCP-LROLE-12

The commit-identity guard and the push credential guard derive the known identities and the `<role>.pat` file names from the section 7 table, so a layer role's commit identity and PAT file are accepted exactly like a core role's, and an identity that matches no row is refused.

### MCP-LROLE-15 — A project that selects no layer with roles has exactly the seven core roles at runtime
- **kind:** req
- **depends:** MCP-LROLE-4, MCP-LROLE-8, MCP-LROLE-11, MCP-LROLE-12, VEN-ROLE-16

For a layer set none of whose layers ships roles, the role set is the seven core roles in the order architect, coder, devops, tech-writer, reviewer, qa, runner. `.mcp.json` and the pre-approval list carry exactly those seven servers, the dispatch guard checks exactly the six execution roles, and `provision-identities` provisions exactly the rows of the section 7 table.

### MCP-LROLE-17 — A layer role's session banner is its role name with each hyphen-separated part capitalised and joined
- **kind:** req
- **depends:** MCP-LROLE-4

The banner name of a layer role is derived from its role name: `designer` gives `Designer` and `ui-designer` gives `UiDesigner`. The role must stamp exactly `[Claude Log | <that name>]`, as the manifesto's Silent Mode rule requires of every role; the one-session-one-role gate recognises that banner for every role of the selected layers, and a role that stamps another spelling is not protected by it.

### MCP-LROLE-16 — A layer role's agent definition grants the tools of its own server only
- **kind:** info
- **depends:** MCP-ID-8

The `tools:` frontmatter of the agent file named by a layer role entry lists the `mcp__mcp-gitlab-<role>` prefix of that role and no other role's. The allowlist and the PAT-file fail-stop of MCP-ID-8 apply to it unchanged.
