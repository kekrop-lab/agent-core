### TOOL-ROW-1 — The subagent row mod lives in tooling/mods/agent-row/ and keeps its row logic in a module that node can import
- **kind:** req

The mod is named `agent-row` and its source folder is `tooling/mods/agent-row/`. It holds a plugin manifest, a hooks list, the hooks module and the row logic.
The row logic is a plain JavaScript module of its own, imported by the hooks module and importable by `node` without Claude Code.

### TOOL-ROW-2 — The mod needs Claude Code 2.1.326 or later
- **kind:** info

The mod replaces the deprecated `subagentStatusLine` command as the way to draw the row of a subagent.

### TOOL-ROW-3 — Every subagent is one line of an aligned table with seven columns in a fixed order
- **kind:** req

A row is always one line. Its columns, left to right:

1. state mark and role; 2. task; 3. context bar, used tokens and percentage; 4. activity;
5. elapsed time; 6. model, with the effort when set; 7. cost.

Each column starts at the same position in every row. Numbers are right-aligned, text is left-aligned.

### TOOL-ROW-4 — The role comes from the agent type, is at most 16 characters wide and every shipped role fits uncut
- **kind:** req

The role cell shows the agent's `type`, cut to 16 characters when longer. The name of every role the repository ships, the roles of the opt-in layers included, is shown whole.

### TOOL-ROW-5 — The task cell shows the agent's description without a repeated role
- **kind:** req
- **depends:** TOOL-ROW-4

The task text is the agent's `description`, never its `label`, which turns into the current activity. A description that starts by repeating the role is shown without that repetition. Without a description the cell is empty.

### TOOL-ROW-6 — The task column is as wide as the longest task text shown and a longer text is cut with an ellipsis
- **kind:** req
- **depends:** TOOL-ROW-15

The task column is as wide as the longest task text of the agents the widths come from (TOOL-ROW-15), and at most what the other columns leave. A task text that does not fit ends in `…`.
Control characters and line breaks in the text are shown as spaces. A wide character counts as two columns of width, and a presentation selector after it adds nothing. Joined and skin-tone emoji sequences differ between terminals and get no further handling.

### TOOL-ROW-7 — The state mark tells a running agent from a quiet, finished, failed, stopped or waiting one
- **kind:** req
- **depends:** TOOL-ROW-8, TOOL-ROW-18

A running agent is marked `●`, and `◌` while it is quiet (TOOL-ROW-18). A finished, failed, stopped or waiting agent carries a mark other than that of a running one, the state being decided as in TOOL-ROW-8.

### TOOL-ROW-8 — The state follows status, and an ended taskStatus only while status still reads running
- **kind:** req

An agent whose `status` is ended (`completed`, `failed` or `killed`) has that state.
While `status` still reads `running` and `taskStatus` reads `completed`, `failed` or `killed`, the agent has the state `taskStatus` names.
An agent whose `status` reads `waiting` stays waiting, also with `taskStatus` reading `completed`: it is not finished, as it may still own background work.

### TOOL-ROW-9 — The context bar has ten cells filled by the share of the context window used
- **kind:** req

The bar is filled with `█` and empty with `░`, the number of filled cells being the used share (`tokenCount` of `contextWindowSize`) rounded to the nearest cell and never above the bar's length.
The percentage beside it is the same share as a whole number, at most 100%.

### TOOL-ROW-10 — The bar is green below half of the window, yellow from half and red from four fifths
- **kind:** req
- **depends:** TOOL-ROW-9

The colour is taken from the unrounded share: below 50% green, from 50% yellow, from 80% red.

### TOOL-ROW-11 — Used tokens stand directly before the percentage in a compact form
- **kind:** req
- **depends:** TOOL-ROW-9

No step of narrowing drops the used token count.
Below 1000 the count is shown as is. From 1000 it is shown in thousands with the suffix `k`, and from 1000000 in millions with the suffix `M`; below ten of either unit with one decimal, otherwise as a whole number: `420`, `1.4k`, `88k`, `1.4M`.

### TOOL-ROW-12 — Elapsed time is shown in seconds, then minutes and seconds, then hours and minutes
- **kind:** req

Below a minute the time reads like `45s`, below an hour like `3m12s`, from an hour on like `1h04m`. A value that cannot be derived from the agent's `startTime` leaves the cell empty.

### TOOL-ROW-13 — The model is shown under a short name with the effort when the agent has one set
- **kind:** req

The model name drops the `claude-` prefix, a date suffix and a bracketed suffix, and joins the version numbers with a dot: `claude-opus-5-6` is shown as `opus-5.6`.
The effort follows the model in the same cell only when the `effort` property is set.

### TOOL-ROW-14 — Cost is shown in dollars with two decimals
- **kind:** req

A cost reads like `$1.24` or `$12.05`. An agent without a `cost` has an empty cost cell.

### TOOL-ROW-15 — All rows take their column widths from the same set of agents that are not completed
- **kind:** req
- **depends:** TOOL-ROW-8, TOOL-ROW-23

The widths are computed from every agent that has a row, whose model and context window are known and whose state (TOOL-ROW-8) is not completed; failed and stopped agents count like running ones, idle and paused agents too.
The engine keeps the rows of failed and stopped agents on screen for a while, whereas a completed agent's row leaves the screen at once although the agent is still listed.
An agent whose model or context window is not known yet does not count, because its row is the engine's own (TOOL-ROW-23).
When the row of a completed agent is drawn, that agent joins the set.

### TOOL-ROW-16 — The connector of a nested agent is part of the first column, so later columns start at the same place on screen
- **kind:** req
- **depends:** TOOL-ROW-15

The engine's connector takes two columns of `columns` for each level of nesting. The first column is as wide as the widest connector, state mark and role together, and a nested row pads it by its own connector less.
Every later column therefore starts at the same place on screen in every row, and the table, connector included, fits `columns`.

### TOOL-ROW-17 — The activity column is a small graph of token growth
- **kind:** req

The graph is drawn from the agent's `tokenSamples` with block characters of differing height, and shows how much the token count grew between the latest readings.

### TOOL-ROW-18 — A running agent with no token growth for 30 seconds is shown as quiet with the quiet time
- **kind:** req
- **depends:** TOOL-ROW-17

In place of the graph the activity cell reads like `quiet 50s`. Quiet applies to a running agent only, and an agent is never called stuck: a long build or test run produces no tokens either.

### TOOL-ROW-19 — A quiet time of 75 seconds or more is shown with a plus sign
- **kind:** req
- **depends:** TOOL-ROW-18

Readings are five seconds apart and at most 16 are kept, so 75 seconds is the longest quiet time that can be known. From there on the cell reads `quiet 75s+`.

### TOOL-ROW-20 — A narrow terminal drops the activity, cost and elapsed time columns in that order, then shortens the bar
- **kind:** req
- **depends:** TOOL-ROW-3, TOOL-ROW-9

While the task column would get less than 24 characters, or less than its longest text if that is shorter:

1. the activity column goes;
2. then the cost column;
3. then the elapsed time column;
4. then the bar shrinks from 10 cells to 4.

A column goes from every row at once. Role, used tokens, percentage and model stay.

### TOOL-ROW-21 — On a very narrow terminal the task column goes, then the bar, then the row is cut
- **kind:** req
- **depends:** TOOL-ROW-20

After the steps of TOOL-ROW-20:

1. the task column narrows below 24 characters, and goes when fewer than 6 characters are left for it;
2. then the bar goes;
3. a row that still does not fit is cut at the edge with `…`.

### TOOL-ROW-22 — No row with its connector is wider than the width given to it
- **kind:** req
- **depends:** TOOL-ROW-16, TOOL-ROW-21

A row together with the connector of its nesting level (TOOL-ROW-16) is never wider than `columns`.

### TOOL-ROW-23 — Without a model or a context window size the engine's own row stands
- **kind:** req

While `model` or `contextWindowSize` is missing, the mod leaves the row to the engine. A guessed value is never drawn.

### TOOL-ROW-24 — The table is drawn only in the terminal and only when a width is given
- **kind:** req

On any surface other than the terminal, or without `columns`, the engine's own row stands: other surfaces draw text in a proportional font, where a table does not line up.

### TOOL-ROW-25 — A row that arrives already drawn is passed on unchanged
- **kind:** req

A row with `body` set, by a consumer's own `subagentStatusLine` command or by another mod, is passed on as it is: the consumer's choice wins.

### TOOL-ROW-26 — Any failure in the mod leaves the engine's own row
- **kind:** req

A hook that throws, a missing property or a broken module never blanks a row or stops the agent or the session; the engine's own row stands.

### TOOL-ROW-27 — A failure of the mod is written to the engine's debug log only
- **kind:** info
- **depends:** TOOL-ROW-26

Nothing about it is shown on screen.

### TOOL-ROW-28 — The mod only draws
- **kind:** req

The mod uses no network, starts no process, reads or writes no file, makes no model call and changes no tool call.

### TOOL-ROW-29 — The mod has no settings
- **kind:** req

Neither the columns nor the colours can be configured. A consumer that wants another look switches the mod off and brings its own.

### TOOL-ROW-30 — Direction-changing control characters are removed from every text of an agent
- **kind:** req

Bidirectional control characters never reach a row: they are removed from the task, the role, the model, the effort and any other text taken from an agent, so none of them can reorder the rest of the line.
