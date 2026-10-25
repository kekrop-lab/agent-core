### MCP-SINK-1 — A shared secret-sink module takes a secret GitLab has just issued and stores it in one of two sinks, and exposes no tool
- **kind:** info

The tools that issue a secret (tokens, runner authentication) hand the value to the module instead of returning it. The caller names exactly one sink: a file (`{ "file": "<path>" }`) or a CI/CD variable (`{ "variable": { "level", "key", "environmentScope", "protected" } }`). The file sink is local to the machine running the server: no remote-host sink exists, and a container reads the file through a bind mount.

### MCP-SINK-2 — A file sink writes only under a directory listed in `secretSinkDirs`, checked before any network call
- **kind:** req
- **depends:** MCP-CONF-18

The path is normalised and every symlink in it is resolved. The resolved target must lie inside a listed directory, itself resolved. A `..` escape, a symlink pointing outside the list, a relative path and a path equal to the directory itself are refused. With `secretSinkDirs` absent or empty every file sink is refused. The check runs before the request that would issue the secret, so a refused sink issues nothing.

### MCP-SINK-3 — A sink refuses an existing target unless the caller is a rotate
- **kind:** req
- **depends:** MCP-SINK-2, MCP-SINK-4

On a create, a file sink whose resolved target already exists, whatever it is, is refused and the file is left untouched. A variable sink is refused when a variable with the same key and environment scope already exists at that level (project or group), the refusal naming the key and the scope. Only a rotate may replace either. Like MCP-SINK-2, this is decided before the secret is issued, so a refused sink issues nothing. The write itself also never replaces on a create (MCP-SINK-4 for a file, a create request that GitLab refuses for a variable).

### MCP-SINK-4 — A file sink writes through a temporary file in the same directory, then puts it in place without ever replacing on a create
- **kind:** req
- **depends:** MCP-SINK-2

The temporary file is created in the target's directory with permissions 0600 on POSIX, written completely (a short write is continued, never accepted) and flushed. A rotate then renames it over the target. A create links it into place with a call that fails if the target exists, so a file that appeared after the check is never replaced; a filesystem without hard links refuses the create. Removing the temporary file after a successful link is best-effort: a failure there does not fail the write. Any earlier failure leaves the previous file intact and removes the temporary file. The content is the value plus one trailing newline and nothing else, as in a PAT file.

### MCP-SINK-5 — A variable sink creates a masked and hidden CI/CD variable at project or group level
- **kind:** req
- **depends:** MCP-CONF-15, MCP-CONF-16, MCP-CONF-17

The variable is always created masked and hidden, with the given key, environment scope and `protected` flag. Level `project` writes through the project-variable code; level `group` writes through the group-variable code, only when `groupWrites` is on, and with the target group chosen and checked by the ancestor guard. A group sink with `groupWrites` off, or a group the guard refuses, is refused before any network call.

### MCP-SINK-6 — When a sink write fails after the secret was issued, the error says the secret is lost and names the item and the recovery
- **kind:** req
- **depends:** MCP-SINK-2, MCP-SINK-3, MCP-SINK-4, MCP-SINK-5

The error states plainly that the secret was issued and is lost, names the item by id and name, and gives the recovery: rotate it again. It is never a generic failure, because a rotate revokes the old value at once and the new one cannot be read back. A sink refused before the secret was issued (MCP-SINK-2, MCP-SINK-3) is an ordinary refusal that issues nothing and does not carry this wording.

### MCP-SINK-7 — The secret value never appears in a tool result, an error, a thrown exception's text or the call journal
- **kind:** req
- **depends:** MCP-SINK-6

This holds on every path: success, refusal before issue, and failure after issue (MCP-SINK-6). The result reports only the sink, the target path or variable key, and the item; a sink failure's message may name the path but never the value.

### MCP-SINK-8 — Windows has no 0600: a file sink there relies on the ACL of the allowlisted directory
- **kind:** info
- **depends:** MCP-SINK-4

The 0600 mode of MCP-SINK-4 has no effect on Windows. The protection there is the access control list of the directory listed in `secretSinkDirs`, which the operator sets so that only the intended accounts can read it. The module does not read or change an ACL.
