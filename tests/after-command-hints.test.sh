#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/after-command-hints.cjs (Task #698) — the one
# shared PostToolUse / PostToolUseFailure hint hook: a table of rows, each a
# hint handed to the agent as `additionalContext` after a matching call, and
# NOTHING at all when no row matches. Lives at the repository root, outside
# every vendored layer, like every sibling oracle; run by the
# `tests-core` job. Needs only node.
#
# Every case runs the REAL hook under Node, feeding it a payload built with
# JSON.stringify() (never hand-rolled escaping) on stdin, and asserts on
# stdout: a hint is a JSON body whose `additionalContext` carries the row's
# text; silence is EMPTY stdout. Exit is always 0 — never the signal here.
#
# Usage: sh tests/after-command-hints.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333) — see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
HOOK="$SCRIPT_DIR/../tooling/hooks/after-command-hints.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# payload <event> <command> <exit-code|-> <output-text> [tool_name]
#   exit-code "-" omits the field entirely (a payload with no exit info);
#   for PostToolUseFailure the output goes into `error` as "Exit code N\n<out>".
payload() {
  node -e '
    const [event, command, code, out, tool] = process.argv.slice(1);
    const p = { hook_event_name: event, tool_name: tool || "Bash", tool_input: { command } };
    if (process.env.HINT_CWD) p.cwd = process.env.HINT_CWD;
    if (process.env.HINT_SID) p.session_id = process.env.HINT_SID;
    if (event === "PostToolUseFailure") {
      p.error = "Exit code " + (code === "-" ? "1" : code) + "\n" + out;
    } else {
      p.tool_response = { stdout: out, stderr: "" };
      if (code !== "-") p.tool_response.exit_code = Number(code);
    }
    process.stdout.write(JSON.stringify(p));
  ' "$@"
}

run() { node "$HOOK" 2>&1; }

# expect_hint <label> <needle> <event> <command> <code> <output>
expect_hint() {
  label="$1"; needle="$2"; shift 2
  out="$(payload "$@" | run)"
  case "$out" in
    *'"additionalContext"'*) : ;;
    *) fail "$label: expected a hint, got: [$out]"; return ;;
  esac
  case "$out" in
    *"$needle"*) : ;;
    *) fail "$label: expected hint to contain [$needle], got: [$out]" ;;
  esac
}

# expect_not_in_hint <label> <needle> <event> <command> <code> <output>
expect_not_in_hint() {
  label="$1"; needle="$2"; shift 2
  out="$(payload "$@" | run)"
  case "$out" in
    *"$needle"*) fail "$label: hint must NOT contain [$needle], got: [$out]" ;;
    *) : ;;
  esac
}

# expect_silent <label> <event> <command> <code> <output> [tool]
expect_silent() {
  label="$1"; shift
  out="$(payload "$@" | run)"
  [ -z "$out" ] || fail "$label: expected silence, got: [$out]"
}

PUSH='git push coder HEAD:task/1-x'
DENIED='remote: HTTP Basic: Access denied. The provided password or token is incorrect'

# --- push + Access denied: the credential hint (both failure shapes) ---------
expect_hint "denied/PostToolUse-exit-128" 'pre-existing credential helper' PostToolUse "$PUSH" 128 "$DENIED"
expect_hint "denied/PostToolUseFailure" 'pre-existing credential helper' PostToolUseFailure "$PUSH" 128 "$DENIED"
expect_hint "denied/names-the-role-remote" 'did not go to a provisioned role remote' PostToolUse "$PUSH" 128 "$DENIED"
expect_hint "denied/names-the-provisioning-command" 'sh .claude/tooling/provision-push-remotes.sh' PostToolUse "$PUSH" 128 "$DENIED"
expect_not_in_hint "denied/never-teaches-the-old-recipe" 'credential.helper=' PostToolUse "$PUSH" 128 "$DENIED"
expect_hint "denied/names-how-to-find-the-remote-used" 'to see which remote the push used' PostToolUse "$PUSH" 128 "$DENIED"
expect_hint "denied/prefix-assignment-form-resolved" 'pre-existing credential helper' PostToolUse 'TOK=$(cat f) git push coder HEAD:task/1-x' 128 "$DENIED"
expect_hint "denied/sh-c-wrapped" 'pre-existing credential helper' PostToolUse 'sh -c "git push origin HEAD:task/1-x"' 128 "$DENIED"
expect_hint "denied/chained" 'pre-existing credential helper' PostToolUse 'echo hi && git push coder HEAD:task/1-x' 128 "$DENIED"

# --- any failed commit or push: stop and report -------------------------------
expect_hint "stop/push-rejected" 'STOP and report' PostToolUse 'git push origin HEAD:task/1-x' 1 'error: failed to push some refs'
expect_hint "stop/commit-failed" 'STOP and report' PostToolUse 'git commit -F msg.txt' 1 'hook rejected the commit'
expect_hint "stop/commit-failed-PostToolUseFailure" 'never force-push' PostToolUseFailure 'git commit -m x' 1 'rejected'
expect_hint "stop/never-no-verify" '`--no-verify`' PostToolUse 'git push origin HEAD:task/1-x' 1 'error: failed to push some refs'
# A non-"Access denied" failure carries the stop hint but NOT the credential one.
expect_not_in_hint "stop/no-credential-hint-on-plain-rejection" 'credential helper' PostToolUse 'git push origin HEAD:task/1-x' 1 'error: failed to push some refs'
expect_not_in_hint "stop/no-credential-hint-on-failed-commit" 'credential helper' PostToolUse 'git commit -m x' 1 'Access denied'

# A PostToolUseFailure whose `error` carries NO "Exit code N" text is still a
# failure by the event itself — the event branch of didFail, not the text.
out="$(node -e '
process.stdout.write(JSON.stringify({ hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_input: { command: "git commit -m x" }, error: "boom" }));
' | run)"
case "$out" in
  *'If the failed command was a `git commit` or `git push`: STOP and report'*) : ;;
  *) fail "failure-event-without-exit-code: expected the stop hint, got: [$out]" ;;
esac
# The stop hint is conditional on the failed command, never a flat claim.
expect_hint "stop/hint-is-conditional" 'If the failed command was a' PostToolUse 'git commit -m x && npm test' 1 'npm ERR!'

# --- silent on success ---------------------------------------------------------
expect_silent "success/push" PostToolUse "$PUSH" 0 'To gitlab.example.com:g/p.git
   abc..def  HEAD -> task/1-x'
expect_silent "success/push-with-denied-text-but-exit-0" PostToolUse "$PUSH" 0 "$DENIED"
expect_silent "success/no-exit-info-at-all" PostToolUse "$PUSH" - "$DENIED"

# --- silent on a failed command that is not a commit/push ---------------------
expect_silent "failure/git-status" PostToolUse 'git status' 1 "$DENIED"
expect_silent "failure/non-git" PostToolUse 'npm test' 1 "$DENIED"
expect_silent "failure/echo-with-push-word" PostToolUse 'echo git push origin' 1 "$DENIED"
expect_silent "failure/non-bash-tool" PostToolUse 'git push' 1 "$DENIED" Read

# --- successful commit: push now (Task #699) ------------------------------------
expect_hint "commit-ok/push-now" 'push this commit now' PostToolUse 'git commit -F msg.txt' 0 '[task/1-x abc] x'
expect_hint "commit-ok/chained" 'push this commit now' PostToolUse 'git add -A && git commit -m x' 0 '[task/1-x abc] x'
expect_hint "commit-ok/no-exit-info" 'push this commit now' PostToolUse 'git commit -m x' - '[task/1-x abc] x'
expect_not_in_hint "commit-ok/not-the-failure-hint" 'STOP and report' PostToolUse 'git commit -m x' 0 'ok'
expect_not_in_hint "commit-failed/no-push-now" 'push this commit now' PostToolUse 'git commit -m x' 1 'rejected'
expect_silent "commit-ok/other-git" PostToolUse 'git log --oneline' 0 'abc x'
expect_silent "commit-ok/echo-only" PostToolUse 'echo git commit' 0 'git commit'

# --- checkout / switch: own branch only (Task #699) -----------------------------
expect_hint "switch/checkout" 'only on your own Task' PostToolUse 'git checkout task/1-x' 0 "Switched to branch 'task/1-x'"
expect_hint "switch/switch" 'only on your own Task' PostToolUse 'git switch -c task/1-x' 0 "Switched to a new branch"
expect_hint "switch/dash-C" 'only on your own Task' PostToolUse 'git -C /tmp/r checkout main' 0 'ok'
expect_silent "switch/failed-checkout" PostToolUse 'git checkout nope' 1 'error: pathspec'
expect_silent "switch/status" PostToolUse 'git status' 0 'clean'
expect_silent "switch/other-tool" PostToolUse 'git checkout x' 0 'ok' Read

# --- placeholder worktree (Task #699): real repo + linked worktree --------------
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
git init -q "$TMP/main"
(
  cd "$TMP/main"
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@e GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@e \
    git -c commit.gpgsign=false commit -q --allow-empty -m init
  git worktree add -q -b worktree-agent-abc "$TMP/wt-ph"
  git worktree add -q -b task/1-x "$TMP/wt-task"
)
SID="s-$$"
export HINT_SID="$SID"
HINT_CWD="$TMP/wt-ph" expect_hint "placeholder/fires" 'harness placeholder branch' PostToolUse 'git status' 0 'ok'
HINT_CWD="$TMP/wt-ph" expect_silent "placeholder/once-per-session" PostToolUse 'git log' 0 'ok'
HINT_SID="other-$$" HINT_CWD="$TMP/wt-ph" expect_hint "placeholder/names-recipe" 'HEAD:<task-branch>' PostToolUse 'git log' 0 'ok'
HINT_SID="f-$$" HINT_CWD="$TMP/wt-ph" expect_hint "placeholder/fires-on-failure-too" 'harness placeholder branch' PostToolUseFailure 'git checkout task/1-x' 128 'fatal: already used by worktree'
HINT_SID="n-$$" HINT_CWD="$TMP/wt-ph" expect_silent "placeholder/non-git-command" PostToolUse 'ls' 0 'ok'
HINT_SID="n2-$$" HINT_CWD="$TMP/wt-task" expect_silent "placeholder/task-branch-worktree" PostToolUse 'git status' 0 'ok'
HINT_SID="n3-$$" HINT_CWD="$TMP/main" expect_silent "placeholder/main-checkout" PostToolUse 'git status' 0 'ok'
HINT_SID="n4-$$" HINT_CWD="$TMP/does-not-exist" expect_silent "placeholder/bad-cwd" PostToolUse 'git status' 0 'ok'
git -C "$TMP/main" checkout -q -b worktree-agent-main-ph
HINT_SID="n5-$$" HINT_CWD="$TMP/main" expect_silent "placeholder/main-checkout-on-placeholder-name" PostToolUse 'git status' 0 'ok'
unset HINT_SID
# No session id: cannot deduplicate, so it fires every time.
HINT_CWD="$TMP/wt-ph" expect_hint "placeholder/no-sid-fires-1" 'harness placeholder branch' PostToolUse 'git status' 0 'ok'
HINT_CWD="$TMP/wt-ph" expect_hint "placeholder/no-sid-fires-2" 'harness placeholder branch' PostToolUse 'git status' 0 'ok'

# --- shell-trap hints (Task #700): matched on the command text alone ----------
PS=PowerShell

# Out-File -Encoding utf8 (BOM)
expect_hint "bom/out-file-utf8" 'writes a UTF-8 BOM' PostToolUse '$j | Out-File -FilePath a.json -Encoding utf8' 0 ''
expect_hint "bom/out-file-utf-8-dash" 'writes a UTF-8 BOM' PostToolUse 'Out-File a.json -Encoding "utf-8"' 0 '' "$PS"
expect_hint "bom/fires-on-PowerShell-tool" 'no-BOM encoding API' PostToolUse 'Out-File x.json -Encoding UTF8' 0 '' "$PS"
expect_hint "bom/via-powershell-from-bash" 'writes a UTF-8 BOM' PostToolUse 'powershell -Command "$j | Out-File a.json -Encoding utf8"' 0 ''
expect_hint "bom/fires-on-failure-too" 'writes a UTF-8 BOM' PostToolUseFailure '$j | Out-File a.json -Encoding utf8' 1 'boom' "$PS"
expect_silent "bom/utf8NoBOM" PostToolUse '$j | Out-File a.json -Encoding utf8NoBOM' 0 '' "$PS"
expect_silent "bom/ascii" PostToolUse '$j | Out-File a.txt -Encoding ascii' 0 '' "$PS"
expect_silent "bom/no-encoding-param" PostToolUse '$j | Out-File a.txt' 0 '' "$PS"
expect_silent "bom/set-content-not-out-file" PostToolUse 'Set-Content a.txt -Encoding utf8 -Value x' 0 '' "$PS"
expect_silent "bom/encoding-in-next-statement" PostToolUse '$j | Out-File a.txt; Get-Content b -Encoding utf8' 0 '' "$PS"
expect_silent "bom/other-tool" PostToolUse 'Out-File a.json -Encoding utf8' 0 '' Read

# curl | python ... sys.stdin (codepage)
expect_hint "curl-py/json-load-stdin" 'locale codepage' PostToolUse 'curl -s https://h/api | python -c "import sys,json; print(json.load(sys.stdin))"' 0 ''
expect_hint "curl-py/python3" 'PYTHONUTF8=1' PostToolUse 'curl -s https://h/api | python3 -c "import sys; sys.stdin.read()"' 0 ''
expect_hint "curl-py/python-exe-path" 'locale codepage' PostToolUse 'curl -s https://h/api | C:/Python/python.exe -c "import sys; sys.stdin.read()"' 0 ''
expect_hint "curl-py/PowerShell-tool" 'locale codepage' PostToolUse 'curl.exe -s https://h/api | python -c "import sys; sys.stdin.read()"' 0 '' "$PS"
expect_silent "curl-py/utf8-env-set" PostToolUse 'curl -s https://h/api | PYTHONUTF8=1 python -c "import sys; sys.stdin.read()"' 0 ''
expect_silent "curl-py/utf8-env-set-before-curl" PostToolUse 'PYTHONUTF8=1 curl -s https://h/api | python -c "import sys; sys.stdin.read()"' 0 ''
expect_silent "curl-py/pythonioencoding-utf8" PostToolUse 'curl -s https://h/api | PYTHONIOENCODING=utf-8 python -c "import sys; sys.stdin.read()"' 0 ''
expect_hint "curl-py/other-env-prefix-still-hints" 'locale codepage' PostToolUse 'curl -s https://h/api | FOO=1 python -c "import sys; sys.stdin.read()"' 0 ''
expect_silent "curl-py/dash-X-utf8" PostToolUse 'curl -s https://h/api | python -X utf8 -c "import sys; sys.stdin.read()"' 0 ''
expect_silent "curl-py/no-stdin-read" PostToolUse 'curl -s https://h/api | python script.py' 0 ''
expect_silent "curl-py/curl-to-jq" PostToolUse 'curl -s https://h/api | jq .' 0 ''
expect_silent "curl-py/python-without-curl" PostToolUse 'echo x | python -c "import sys; sys.stdin.read()"' 0 ''
expect_silent "curl-py/curl-output-to-file" PostToolUse 'curl -s -o out.json https://h/api && python -c "import json; json.load(open(\"out.json\"))"' 0 ''
expect_silent "curl-py/python-in-url" PostToolUse 'curl -s https://h/python/sys.stdin | cat' 0 ''

# python -c "..." with a backtick (Bash only)
expect_hint "py-c/backtick-in-double-quotes" 'evaluate backticks' PostToolUse 'python -c "print(1)  # `code`"' 0 '1'
expect_hint "py-c/python3-flags" 'evaluate backticks' PostToolUse 'python3 -u -c "print(\"a\", `date`)"' 0 ''
expect_hint "py-c/multiline-body" 'evaluate backticks' PostToolUse 'python -c "
body = 1
print(\"`x`\")
"' 0 ''
expect_silent "py-c/single-quotes" PostToolUse "python -c 'print(\"\`x\`\")'" 0 ''
expect_silent "py-c/escaped-backtick" PostToolUse 'python -c "print(\"\`x\`\")"' 0 ''
expect_silent "py-c/no-backtick" PostToolUse 'python -c "print(1)"' 0 ''
expect_silent "py-c/script-file" PostToolUse 'python script.py "a `b`"' 0 ''
expect_silent "py-c/PowerShell-tool-backtick-is-escape" PostToolUse 'python -c "print(1)  # `code`"' 0 '' "$PS"
expect_silent "py-c/other-command-backtick" PostToolUse 'echo "`date`"' 0 ''

# whole-string encoding round-trip
expect_hint "moji/cp1251-utf8" 'line by line' PostToolUse 'python -c "print(s.encode('"'"'cp1251'"'"').decode('"'"'utf-8'"'"'))"' 0 ''
expect_hint "moji/latin1-double-quotes" 'try/except' PostToolUse 'python3 fix.py && echo "t.encode(\"latin-1\").decode(\"utf8\")"' 0 ''
expect_hint "moji/windows-1251-spaced" 'line by line' PostToolUse 's.encode( "windows-1251" , errors="x").decode("utf-8")' 0 '' "$PS"
expect_silent "moji/per-line-with-except" PostToolUse 'python -c "
for l in t.splitlines():
    try: print(l.encode(\"cp1251\").decode(\"utf-8\"))
    except UnicodeError: print(l)
"' 0 ''
expect_silent "moji/except-only-no-splitlines" PostToolUse 'python -c "
for s in items:
    try: print(s.encode(\"cp1251\").decode(\"utf-8\"))
    except UnicodeError: print(s)
"' 0 ''
expect_hint "moji/cp866" 'line by line' PostToolUse 'python -c "print(s.encode(\"cp866\").decode(\"utf-8\"))"' 0 ''
expect_hint "bom/colon-form" 'writes a UTF-8 BOM' PostToolUse 'Out-File a.json -Encoding:utf8' 0 '' "$PS"
expect_silent "py-c/backtick-after-the-closing-quote" PostToolUse 'python -c "print(1)" && echo `date`' 0 ''
expect_hint "py-c/escaped-quote-then-real-backtick" 'evaluate backticks' PostToolUse 'python -c "print(\"a\")  # `x`"' 0 ''
expect_silent "moji/splitlines-only" PostToolUse 'python -c "[l.encode(\"cp1251\").decode(\"utf-8\") for l in t.splitlines()]"' 0 ''
expect_silent "moji/encode-only" PostToolUse 'python -c "s.encode(\"cp1251\")"' 0 ''
expect_silent "moji/utf8-to-utf8" PostToolUse 'python -c "s.encode(\"utf-8\").decode(\"utf-8\")"' 0 ''
expect_silent "moji/decode-first" PostToolUse 'python -c "s.decode(\"utf-8\").encode(\"cp1251\")"' 0 ''

# --- fails open ---------------------------------------------------------------
out="$(printf 'not json' | run)"; [ -z "$out" ] || fail "open/unparsable-stdin: got [$out]"
out="$(printf '' | run)"; [ -z "$out" ] || fail "open/empty-stdin: got [$out]"
out="$(printf '{"tool_name":"Bash"}' | run)"; [ -z "$out" ] || fail "open/no-tool-input: got [$out]"
out="$(printf 'null' | run)"; [ -z "$out" ] || fail "open/null-json: got [$out]"

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
# This exact line is a DECLARED FACT: the ci-job-facts registry
# (scripts/registry/ci-job-facts.json) declares it verbatim as this job's successSignature (see
# scripts/check-ci-params-drift.cjs).
echo "OK: after-command-hints.cjs hands the push-now hint after a successful commit, the own-branch hint after a successful checkout or switch, the placeholder-branch recipe once per worktree per session after a git command in a linked worktree on a worktree-agent branch, hands the push credential hint (the push did not go to a provisioned role remote so a pre-existing credential helper answered, the remote's routing is missing or stale and the provisioning command, how to find the remote used, never the old -c recipe) after a failed git push saying Access denied, whether the failure arrives as PostToolUseFailure or as a PostToolUse with a non-zero exit code, direct, env/assignment-prefixed, sh -c-wrapped and chained alike, hands the stop-and-report hint after any failed git commit or push, stays silent on a successful push (even one whose output mentions Access denied), on a failure with no exit information, on a failed command that is not a commit or push, and on another tool, hands the shell-trap hints (Out-File -Encoding utf8 BOM, curl piped into python reading sys.stdin, python -c in double quotes with a backtick, whole-string cp1251-to-utf-8 round-trip) on both the Bash and PowerShell tools while staying silent on their near-misses, and fails open on unparsable input"
