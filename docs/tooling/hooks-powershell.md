### TOOL-PS-1 — The shared PowerShell tokenizer resolves quoting, escapes and command separators
- **kind:** req

A tokenizer under `tooling/hooks/`, the PowerShell counterpart of `shell-tokenize.cjs`, splits a PowerShell command into commands and their argument tokens for the hooks that guard the PowerShell tool.
It resolves single quotes (literal), double quotes (with `$()` subexpressions expanded for inspection) and the backtick escape, so a command word or argument split by quoting or escaping is seen as the token PowerShell would pass.
It splits commands at `;`, `|`, `&&`, `||` and a newline.

### TOOL-PS-2 — The tokenizer inspects the commands behind a call operator, dot-sourcing, a subexpression and a script block
- **kind:** req
- **depends:** TOOL-PS-1

The `&` call operator and `.` dot-sourcing are resolved to the command they invoke, which is checked like any other command word.
The commands inside a `$()` subexpression and inside a `{}` script block are tokenized and inspected as commands of their own, not skipped as opaque text.

### TOOL-PS-3 — The tokenizer recognises every PowerShell web command, including the aliases and the native curl and wget
- **kind:** req
- **depends:** TOOL-PS-1

The web commands are `Invoke-WebRequest`, `Invoke-RestMethod`, the aliases `iwr`, `irm`, `curl` and `wget` (aliases of `Invoke-WebRequest` in Windows PowerShell), and the native programs `curl.exe` and `wget.exe`.
Command names are matched case-insensitively, as PowerShell resolves them.

### TOOL-PS-4 — The tokenizer sees through Start-Process and Invoke-Expression of a literal string
- **kind:** req
- **depends:** TOOL-PS-1, TOOL-PS-6, TOOL-PS-13

`Start-Process <exe> -ArgumentList ...` is analysed as the command `<exe>` with those arguments, so `Start-Process curl.exe -ArgumentList '<url>'` is a web call to that URL.
An `-ArgumentList` given as an array is analysed as the full list (TOOL-PS-13).
`Invoke-Expression` and its alias `iex`, given a literal string, tokenize that string as a command line and inspect it.
An `Invoke-Expression` given an array of literal items joins the items with spaces and analyses the result.
An `Invoke-Expression` whose argument is not a literal string cannot be analysed (TOOL-PS-6).

### TOOL-PS-5 — The tokenizer recurses into the nested shells a PowerShell command can start
- **kind:** req
- **depends:** TOOL-PS-1, TOOL-PS-8, TOOL-PS-14, TOOL-PS-15, TOOL-PS-16, TOOL-PS-17

The command-string argument of `bash -c`, `sh -c`, `cmd /c`, `pwsh -c` / `pwsh -Command` and `powershell -Command` is tokenized with the tokenizer of that shell and inspected recursively, so `bash -c "glab mr list"` and `cmd /c glab ...` are seen as a `glab` call.
The flags of `pwsh` and `powershell` that precede the command string are walked as TOOL-PS-8 says.
Any executable whose name starts with `pwsh` or `powershell` (`pwsh-preview`, `powershell_ise`), with or without `.exe` or a directory path, is handled as a PowerShell launcher.
The flags of `bash` and `sh` are walked as TOOL-PS-14 says, the `cmd /c` text as TOOL-PS-15 and TOOL-PS-16 say, and a computed command text is unanalysable (TOOL-PS-17).

### TOOL-PS-8 — An unrecognised flag of pwsh or powershell makes the command unanalysable
- **kind:** req
- **depends:** TOOL-PS-6, TOOL-PS-11, TOOL-PS-12

When the tokenizer follows a `pwsh` or `powershell` launch into its `-c` / `-Command` string, it walks the launcher's flags with two fixed lists: the recognised switches, and the recognised flags that take a value (`-ExecutionPolicy`, `-WindowStyle`, `-OutputFormat`, `-InputFormat` and the others, each with its documented short forms such as `-ep`, `-w`, `-of`, `-if`).
A recognised flag is skipped together with its value, and a switch is skipped alone; the walk then follows `-c` / `-Command`, including the colon form `-Command:<text>`. The accepted flag prefixes are TOOL-PS-11 and the stdin launches are TOOL-PS-12.
Any other flag makes the command unanalysable (TOOL-PS-6): the flag may take a value, and guessing wrongly would read that value as the command string.

### TOOL-PS-9 — A failure of the tokenizer of any kind is the unanalysable verdict, never an allow
- **kind:** req
- **depends:** TOOL-PS-6

For a PowerShell call every failure while tokenizing or evaluating the command is reported as unanalysable and the call is denied: an unexpected error as well as a stack overflow on deeply nested quotes or brackets.
No generic catch around the PowerShell path allows the call.
The failure direction of the Bash path is not changed by this.

### TOOL-PS-6 — A PowerShell command the tokenizer cannot analyse is denied
- **kind:** req
- **depends:** TOOL-PS-1

When the tokenizer cannot analyse a PowerShell command (for example an unterminated quote, or an `Invoke-Expression` of a non-literal argument), the guard denies the call instead of allowing it.
The refusal says that the command could not be analysed and how to rephrase it, as a plain command with literal arguments.

### TOOL-PS-7 — Unanalysable PowerShell is denied while unanalysable Bash is allowed, because PowerShell can hide a command word in forms a static pass cannot rule out
- **kind:** info
- **depends:** TOOL-PS-6, TOOL-HOOKS-7

The Bash guards fail open (TOOL-HOOKS-7) because a guard that dies breaks every Bash call and the guarded class is already narrow.
PowerShell reaches a command through variables, `Invoke-Expression`, script blocks and aliases, so a command the tokenizer cannot read is exactly where a fenced command can sit; reading doubt as a possible hit is the safer direction, and a refused call is cheap to rephrase (TOOL-PS-6).

### TOOL-PS-10 — The PowerShell fence does not see a command inside a script file, an alias, another client, or a computed secrets path
- **kind:** info
- **depends:** TOOL-PS-6, MCP-FENCE-22

Not caught, by design of a static pass over one command line:
- a command inside a script file (`pwsh -File x.ps1`, `.\x.ps1`);
- a `bash -c` string that itself calls `pwsh -c`;
- alias indirection (`Set-Alias x irm`, then `x <url>`);
- .NET HTTP clients (`[System.Net.WebClient]`) and `Start-BitsTransfer`;
- `wsl <cmd>` and `Invoke-Command ([scriptblock]::Create(...))`;
- a .NET process launch (`[Diagnostics.Process]::Start(...)`);
- other process wrappers (`env`, `forfiles`, `timeout`, `xargs`, `conhost`), which are not parsed as launchers; only the raw-text backstop of MCP-FENCE-22 catches the guarded words inside them;
- a computed or wildcard secrets path (`.claude/./secrets`, `.claude/secr*/`, a path built with `Join-Path`).
What the tokenizer can see but not resolve (TOOL-PS-6) is denied, not listed here. The boundary that holds is the credential.

### TOOL-PS-11 — Every flag prefix that pwsh accepts is treated exactly like a hyphen
- **kind:** req
- **depends:** TOOL-PS-6

`pwsh` and `powershell` accept a flag introduced by `-`, `--`, `/`, or one of the dashes U+2013, U+2014 and U+2015.
The tokenizer strips any of these prefixes before it matches the flag name, so `/c`, an en-dash `c` and a horizontal-bar `Command` are followed or, when the name is not recognised, make the command unanalysable (TOOL-PS-6).
A word that starts with `/` is therefore a flag and never a script path: `pwsh /tmp/x.ps1` is unanalysable.

### TOOL-PS-12 — A pwsh or powershell launch that would read its commands from stdin is unanalysable
- **kind:** req
- **depends:** TOOL-PS-6

These launches are unanalysable (TOOL-PS-6), whether or not a pipeline feeds them: `-Command -` (also `-CommandWithArgs -`), `-File -`, and a launch with none of `-Command`, `-File` and `-EncodedCommand`, such as a bare `pwsh` or `pwsh -NoProfile`.
Piped text is never inspected as a command, so nothing else would flag a `glab` call or a GitLab host inside it.
The same holds for `powershell`.
An empty command text (`pwsh ''`, `-c ''`, `-ArgumentList ''`) is treated like a stdin launch: it is unanalysable.

### TOOL-PS-13 — An array argument is analysed as the full list of its items, and a form that cannot be rebuilt is unanalysable
- **kind:** req
- **depends:** TOOL-PS-6

A comma-separated array literal, with or without whitespace, line breaks or comments (`# ...` to the end of the line, `<# ... #>`) around the commas, and `@(...)`, given to `-ArgumentList` or as any argument of a command, contributes every item as an argument: `Start-Process curl.exe -ArgumentList 'a', 'b'` inspects both `a` and `b`, so no item escapes by following a comma and a space.
An array form the tokenizer cannot reconstruct into its items, such as an unterminated block comment or an `@(...)` that holds a command, is unanalysable (TOOL-PS-6).

### TOOL-PS-14 — The flags of bash and sh are walked like those of pwsh before the command string is followed
- **kind:** req
- **depends:** TOOL-PS-6

When the tokenizer follows `bash -c` or `sh -c`, it skips the recognised switches and the recognised value flags together with their values (`-o <option>`, `+o <option>`, `-O <shopt>`, `--rcfile <file>`, `--init-file <file>`, and clusters such as `-eo <option>`), then follows `-c`.
So `bash -o pipefail -c 'glab mr list'` is seen as a `glab` call.
A flag that is neither a recognised switch nor a recognised value flag makes the command unanalysable (TOOL-PS-6).
A first word that is not a flag, reached only after this walk, is a script file and is a documented limit.

### TOOL-PS-15 — The text of cmd /c is resolved for caret escapes and its compound command words are unanalysable
- **kind:** req
- **depends:** TOOL-PS-6

In the text given to `cmd /c`, the caret escape is resolved before analysis, so `g^lab` is read as `glab`.
A text whose command word is `call`, `start`, `if` or `for`, a word with a `%VAR%` expansion, or a command word with a leading `@` is unanalysable (TOOL-PS-6).
The command word is otherwise inspected like any other command.

### TOOL-PS-16 — Leading redirections of a cmd /c text are skipped to find its command word
- **kind:** req
- **depends:** TOOL-PS-15

cmd.exe accepts redirections before the command word, so the tokenizer skips leading redirections of the `cmd /c` text (`>nul`, `2>nul`, `1>nul`, `<nul`, `2>&1`) and takes the next word as the command word.
`cmd /c >nul glab mr list` is therefore seen as a `glab` call, as is the same text given through `Start-Process cmd -ArgumentList` or a nested `pwsh -c`.

### TOOL-PS-17 — The command text of a nested shell must be literal, and a computed text is unanalysable
- **kind:** req
- **depends:** TOOL-PS-6

The command string of `bash -c`, `sh -c`, `cmd /c`, `pwsh -c` and `powershell -Command` that holds a variable, a subexpression or any other computed part (`pwsh -c $cmd`, `pwsh -c "$cmd mr"`) is unanalysable (TOOL-PS-6).
This is an accepted false positive: a legitimate `pwsh -c "... $var ..."` is denied as well, because the text cannot be read before it runs.
The remedy is a literal command string.

### TOOL-PS-18 — Start-Process with a computed or unknown part, and a splat given to a launcher, are unanalysable
- **kind:** req
- **depends:** TOOL-PS-6

A `Start-Process` call is unanalysable (TOOL-PS-6) when it has a computed program, a computed `-ArgumentList` for a shell or web program, a parameter the tokenizer does not know, or no program.
A splatted word (`@args`) is a computed word, so it makes a launcher call or a `Start-Process` argument list unanalysable in the same way.

### TOOL-PS-19 — A wildcard character in an invocation target makes the command unanalysable
- **kind:** req
- **depends:** TOOL-PS-6

PowerShell expands wildcards in a command name, so `& C:/dir/gl*.exe mr list`, `gl?b.exe`, `[g]lab.exe` and `.\gl?b` reach `glab` without the word ever being spelled.
A `*`, `?` or `[` in an invocation target is therefore unanalysable (TOOL-PS-6): the command word, the target of `&` or `.`, the program of `Start-Process`, and the command word of a nested launcher.
A wildcard in an ordinary argument, such as `Get-ChildItem *.txt`, is not affected.

### TOOL-PS-20 — Secrets-path forms that the PowerShell fence does not catch
- **kind:** info
- **depends:** TOOL-PS-10, TOOL-HOOKS-28

Beyond the computed and wildcard paths of TOOL-PS-10, the secrets-path check does not catch `Set-Location .claude` followed by a relative path, an 8.3 short name such as `CLAUDE~1`, and a directory held in a variable.
The Bash fence has the same limit for the secrets path (TOOL-HOOKS-28).
The boundary that holds is the credential.

