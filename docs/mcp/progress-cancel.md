### MCP-VAL-10 — A call that carries a progress token receives `notifications/progress` until its response
- **kind:** req

A `tools/call` request with `params._meta.progressToken` may receive `notifications/progress` carrying that token. `progress` strictly increases, `total` and `message` are optional, and none is sent after the call's response or its cancellation. Without a token no progress is sent and the server's output is byte for byte the same.
The server offers the mechanism to every tool.

### MCP-VAL-11 — `notifications/cancelled` and the end of input abort the running call, and a cancelled request gets no response
- **kind:** req
- **depends:** MCP-DIAG-3, MCP-DIAG-4, MCP-DIAG-5

`notifications/cancelled` whose `requestId` names a running request aborts that call, and the end of the client's input aborts every running call. A cancelled request gets no response. An unknown or finished id is ignored.
The call journal records a cancelled call with the outcome it ended with (`refusal` when the abort stopped it) and a `reason` naming the cancellation and its `reason` parameter, so an `ok` line with that reason is a call that succeeded with no response sent.
At the end of input the process exits, so a running call gets no journal line of its own, only the `disconnect` line.
