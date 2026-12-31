### TOOL-NBR-1 — `tooling/neighbour.cjs` is one agent-facing script with the commands list, ask and start
- **kind:** req

An agent session uses it to find the neighbouring projects, ask one a read-only question and start its session, because a session message reaches only a running session and nothing is queued for a closed one. It is vendored, needs no configuration, and is run with node from `.claude/tooling/` in a consumer:
`neighbour.cjs list`
`neighbour.cjs ask [--timeout <seconds>] <folder> [<question>]`
`neighbour.cjs start <folder> [<text>]`
`<folder>` is the path of a neighbour's folder, as `list` prints it.

### TOOL-NBR-2 — A neighbour is a project beside this one, or the project of a live session, that has `.claude/instructions.yml`
- **kind:** req

A neighbour is a folder that holds `.claude/instructions.yml` and is either a folder beside the main checkout of the current project or the project of any live session on the machine, wherever that project lies. This holds also when the script is run from a worktree: the folders beside the main checkout are the ones searched. Nothing is configured.
The current project itself and worktrees are never neighbours.

### TOOL-NBR-3 — `neighbour.cjs list` prints one line per neighbour with its live sessions, or says that none is open
- **kind:** req
- **depends:** TOOL-NBR-2

Each line names the folder of one neighbour (TOOL-NBR-2) and then either every live session open in that project, with its name and state, or that none is open. A session is found by the folder it works in: one that works anywhere inside the neighbour's project, in a subfolder or in one of its worktrees, a worktree outside the main checkout's folder included, is a session of that project and is listed on the line of its main checkout. Sub-sessions are not listed, and the current project has no line, its own worktrees included.
With no neighbour the command still succeeds and says that there is none.

### TOOL-NBR-4 — `neighbour.cjs ask` answers one question in a one-off session in the neighbour's folder and leaves no session behind
- **kind:** req
- **depends:** TOOL-NBR-12

The session runs in the neighbour's folder, so its instructions, model and permission settings apply. Its hooks, skills, custom commands and MCP servers are off, as they can run commands or write, except one: the tracker server vendored there, under the read-only role `runner`. The script, never the neighbour's `.mcp.json`, chooses program and role. Without a tracker server that starts and has a credential, `ask` answers from the files and says it has no tracker.
`ask` and `start` both demand that the user has trusted the folder, as `claude` records it for the folder or a parent up to the root of its git repository, any parent outside one; an unreadable or unknown state counts as not trusted. Without that trust nothing of `claude` is started there, and the command fails (TOOL-NBR-12). It answers and ends, the answer is the output of the command, and the caller gets it at once, whether or not a session of the neighbour is open. No session is left behind, after an answer or a failure.

### TOOL-NBR-5 — The session of `neighbour.cjs ask` is read-only: it changes nothing in the neighbour's files or tracker
- **kind:** req
- **depends:** TOOL-NBR-4

The one-off session (TOOL-NBR-4) can read the neighbour's files and its tracker. It changes, creates and deletes no file of the neighbour, and it runs no command that would change one. It gets no tool that writes to the tracker and none that saves a file to the disk, a tool that only reads the tracker included. The neighbour gets no tracker, and standard error says why, when its settings cannot be read, its server or token folder or a token file cannot be read or leads outside its folder, or its folder holds no token, as in a subfolder with the token at the repository root. The server gets no proxy variables. This holds also when the question asks for a write, and whatever the neighbour's own settings allow. The promise covers what the session itself does: a program that the neighbour's settings name for signing in (such as `apiKeyHelper`) is run by `claude` itself, not by the session; it runs only because the user has trusted that folder (TOOL-NBR-4).

### TOOL-NBR-6 — `neighbour.cjs ask` is bounded in time, 5 minutes by default
- **kind:** req
- **depends:** TOOL-NBR-4, TOOL-NBR-12

A question that is not answered within 5 minutes, or within the seconds given with `--timeout`, ends in a clear failure that says the time ran out (TOOL-NBR-12). The one-off session is ended then and nothing of it keeps running (TOOL-NBR-4).

### TOOL-NBR-7 — The text of `neighbour.cjs ask` and `start` arrives byte for byte, from Git Bash and from PowerShell
- **kind:** req

The question and the start text reach the neighbour's session byte for byte as the script receives them, quotes, line breaks, Cyrillic and a leading `/` included, and a caller in Git Bash and a caller in PowerShell can both hand over any such text. The text may also come on standard input: that is where it is read from when the text argument is left out. A PowerShell pipe adds a final line break before the script sees the text, and that is passed on too; the usage text names a form that keeps the exact bytes.
A text that begins with `/` would be run by `claude` as a command, so `ask` sends it after one added line that says it is no command; the text itself follows unchanged. `start` needs no such line, because it always puts a line of its own first.

### TOOL-NBR-8 — `neighbour.cjs start` opens a background session of the neighbour with Remote Control, started with the text
- **kind:** req
- **depends:** TOOL-NBR-7

The session runs in the neighbour's folder, so the neighbour's instructions, output style and hooks apply to it, and it is connected to Remote Control, so the user sees it in the app on a phone. It starts with one added line, `From the <folder name> project's session:`, naming the folder of the main checkout of the project the script runs in, also from a worktree, and then the given text, unchanged (TOOL-NBR-7); a text that already begins with exactly that line does not get it twice. The session stays open after the command ends, and takes messages sent with `SendMessage`. The command prints the name of the session and does not wait for an answer.

### TOOL-NBR-9 — `neighbour.cjs start` is refused while a live session is open in that project
- **kind:** req
- **depends:** TOOL-NBR-3

A live session of the neighbour, idle or busy, makes `start` refuse and start nothing, so that two sessions of one project do not work in one folder. The message names the open session and says to write to it with `SendMessage`. What counts as a session of the project is what `list` shows for it (TOOL-NBR-3).

### TOOL-NBR-10 — Two starts for one project at the same moment on one machine give one session
- **kind:** req
- **depends:** TOOL-NBR-9

When two `start` commands for the same neighbour run at the same moment on one machine, one session is started and the other command is refused as for an open session (TOOL-NBR-9). Nothing is promised between two machines.

### TOOL-NBR-11 — `neighbour.cjs` leaves the neighbour's model, settings, permission mode and trust as they are and never writes into its folder
- **kind:** req
- **depends:** TOOL-NBR-4, TOOL-NBR-5

The script chooses no model for a neighbour and sets or changes no permission mode, setting or folder trust of it: the neighbour's own settings decide. It restricts only the one session of `ask`: read-only (TOOL-NBR-5), with the parts named in TOOL-NBR-4 off, without the neighbour's settings variables beyond what the model and sign-in need and without its `otelHeadersHelper`; nothing of this stays in the neighbour. The script reads the folder trust (TOOL-NBR-4) and never changes it. The script writes nothing into a neighbour's folder in any of its commands, and neither does the tracker server of `ask`, its logs included. From the neighbour's settings only variable names are taken, from its `.mcp.json` only that server's coordinates. The script takes, prints and stores no credential; the server finds its own.

### TOOL-NBR-12 — `neighbour.cjs` tells its kinds of failure apart by exit code, each with a message
- **kind:** req

Exit 0: the command did its work. 1: `start` refused because a session is open. 2: a wrong call (unknown command or option, a missing or empty text, a folder that is not a neighbour, an argument whose leading `/` Git Bash turned into a path, a start text that is too long together with its added first line, is not UTF-8 or holds a NUL byte). 3: the user has to act: `claude` is missing, its version lacks a needed option, the folder is not trusted yet, or the usage limits are spent. For the trust the message says to open `claude` in that folder once and, when the state could not be read, what could not be read. 4: the time of `ask` ran out. 5: any other failure of `claude`, with what it said.
Every non-zero exit puts a message on standard error that names the failure and, for 3, what the user has to do, and prints no answer.
