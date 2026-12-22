### UI-DSG-132 — The hook allows a write into the temporary directory of the operating system when the target lies in no git working tree
- **kind:** req
- **depends:** UI-DSG-5, UI-DSG-6, UI-DSG-35, UI-DSG-133

The Designer's write-boundary hook also allows a target that lies below a temporary directory of the operating system (UI-DSG-133) and in no git working tree: neither the target nor any directory above it holds a `.git` entry, a directory or a file. So a checkout that lies inside the temporary directory gets nothing from this allowance, and there the rest of the boundary alone decides.
Where the temporary directory itself lies inside a git working tree, nothing is allowed this way.
It needs no key in `.claude/ui-design.json` (UI-DSG-5), and under a configuration error the hook refuses these writes like every other.

### UI-DSG-133 — The temporary directory is the one Node reports, plus `/tmp` on macOS and Linux, and every path is judged where the write would land
- **kind:** req
- **depends:** UI-DSG-6, UI-DSG-35

The temporary directories are the one Node reports (`os.tmpdir()`: on Windows from `TEMP`, then `TMP`; on macOS and Linux from `TMPDIR`, then `TMP`, then `TEMP`, else `/tmp`) and, on macOS and Linux, `/tmp` too.
A candidate that is not absolute, does not exist, is a filesystem root, or is the home directory or a directory above it is ignored.
Candidates and target are compared after `..` segments and symlinks are resolved, for a target that does not exist yet too. So a symlinked `/tmp` and a link leading out of the temporary directory are judged by where the write lands, and a Windows short name and its long name are one directory. A symlink whose own target does not exist is followed, never taken as a new file; where the landing place cannot be determined, the hook refuses.

### UI-DSG-134 — The Designer's instructions say that a scratch script is written with Write into the temporary directory and run with one plain command
- **kind:** req
- **depends:** UI-DSG-9, UI-DSG-132, UI-DSG-133

The Designer's role text tells it to write a scratch script with Write into the temporary directory of the operating system, outside any git working tree, and to run it with one plain command: an interpreter and the script's path, with no heredoc, pipe or chaining.
It tells how to get the directory, by the command `node -p "require('os').tmpdir()"`, and to give Write that native absolute path, because on Windows the shell's `/tmp` is not the same path for Write.
It says that what the script itself writes is bound by the same write set, which the hook does not judge for a shell command (UI-DSG-9).
