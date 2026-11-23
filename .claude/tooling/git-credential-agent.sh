#!/bin/sh
# VENDORED from agent-core@v2.37.1 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# git-credential-agent.sh — a read-only git credential helper (#264, by-user mode #1042).
#
# WHY. Before this script, the agent-defs pushed with the token in the
# command line itself:
#
#   git -c remote.origin.pushurl='http://<user>:<token>@<host>/<path>.git' push origin <branch>
#
# — which puts the token in the session transcript AND in the machine's
# process list, where any other process on the host can read it (`ps`).
# This script answers git's own credential protocol instead: git calls it,
# on stdin, asking "what credential do you have for this host?"; it reads
# a role's PAT file directly and answers on stdout. The token never
# appears as a command-line argument anywhere, on this process or its
# parent, because it is read from a file, not passed as an argument or an
# environment variable holding the secret itself.
#
# INTERFACE. Invoked by git as (see `credential.helper` in gitconfig(5)):
#
#   <this script> <expected-host> <pat-file> <get|store|erase>
#   <this script> <expected-host> --by-user <secrets-dir> <get|store|erase>
#
# git itself appends the trailing "get"/"store"/"erase" operation whenever
# the configured helper command already carries its own arguments (the
# `sh -c '<cmd> "$@"'` wrapping `run_command()` applies to any helper string
# beginning with "!") — the leading arguments are therefore static
# configuration, not something a caller fills in per call.
#
# BY-USER MODE (Task #1042) is the one `tooling/provision-push-remotes.sh`
# writes into the repository-local `.git/config`, once per clone, under a
# `[credential "<scheme>://<role>@<host>"]` section of each role remote. git
# sends the URL's user as the `username=` line; this mode reads
# `<secrets-dir>/<user>.pat` for it (falling back to `<secrets-dir>/agent.pat`
# when that file is absent) and answers `username=<user>` plus the token, so
# a role selects its identity only by the remote it pushes to. The user is
# refused unless it is a plain role name (letters, digits, hyphen): no path
# is ever built from anything else, so `..`, a slash or a drive letter in a
# username can never reach outside the secrets directory.
#
# The explicit-PAT-file mode (`<expected-host> <pat-file> <op>`) stays for a
# caller that names the file itself; it answers the placeholder user `token`.
#
# READ-ONLY, ON PURPOSE. This is a view onto an existing secret, never a
# credential manager: `store` and `erase` (which git calls after every
# successful push) are silent no-ops: stdin is read and discarded, nothing is
# written anywhere, nothing is printed, exit 0 (#1043: an ERROR line after a
# push that succeeded read as a failure). The property is "never writes", not
# "complains". Only `get` is answered; an unknown operation is refused.
#
# HOST-SCOPED, ON PURPOSE. The helper answers only for the exact host it was
# configured for (<expected-host> above, matched against the `host=` line
# git sends on stdin) — a `credential.helper` entry that ends up applying
# more broadly than intended (a global gitconfig, a copy-pasted invocation
# against a different remote) can never leak the token to a host it was not
# meant for: an unrecognized host is refused outright.
#
# NEVER LOGS, NEVER WRITES. No diagnostic below ever prints the token value
# itself, not even on the refusal paths — only the file path and the host
# that were rejected.
#
# Classified agent-facing, Task #445 — invoked by git itself as the
# credential helper of a push (the role remotes' configuration, identical for
# every role); never run by CI,
# never a human-only step.
# ---------------------------------------------------------------------------
set -eu

usage() {
  echo "Usage: $0 <expected-host> <pat-file> <get|store|erase>" >&2
  echo "       $0 <expected-host> --by-user <secrets-dir> <get|store|erase>" >&2
  exit 1
}

by_user=0
if [ "$#" -eq 4 ] && [ "$2" = "--by-user" ]; then
  by_user=1
  expected_host=$1
  secrets_dir=$3
  operation=$4
  pat_file=""
else
  [ "$#" -eq 3 ] || usage
  expected_host=$1
  pat_file=$2
  operation=$3
fi

# store/erase: drain the request body (so git's write to the pipe never meets
# a closed reader) and discard it; the helper never accepts a write and says
# nothing about it.
case "$operation" in
  get) ;;
  store | erase)
    cat > /dev/null || true
    exit 0
    ;;
  *)
    echo "ERROR: git-credential-agent.sh: unknown operation '$operation' (expected get/store/erase)" >&2
    exit 1
    ;;
esac

# git's credential protocol sends "key=value" lines on stdin, terminated by
# a blank line (some callers close stdin at EOF instead of sending the
# blank line — both are handled by the loop condition below). Only the
# "host" key (and, in by-user mode, "username") is needed; every other line
# is read (so the pipe is drained cleanly) and discarded.
host=""
user=""
while IFS= read -r line || [ -n "$line" ]; do
  [ -z "$line" ] && break
  case "$line" in
    host=*) host=${line#host=} ;;
    username=*) user=${line#username=} ;;
  esac
done

if [ "$host" != "$expected_host" ]; then
  echo "ERROR: git-credential-agent.sh: refusing credentials for host '$host' (configured for '$expected_host')" >&2
  exit 1
fi

if [ "$by_user" -eq 1 ]; then
  if [ -z "$user" ]; then
    echo "ERROR: git-credential-agent.sh: no username= line in the request (by-user mode needs the remote URL's user)" >&2
    exit 1
  fi
  # A plain role name only (letters, digits, hyphen): the user becomes part of
  # a file name below, so nothing that could climb out of the secrets directory
  # (slash, backslash, dot, colon) is ever accepted.
  case "$user" in
    *[!A-Za-z0-9-]*)
      echo "ERROR: git-credential-agent.sh: refusing username '$user' (not a plain role name: letters, digits, hyphen)" >&2
      exit 1
      ;;
  esac
  if [ -f "$secrets_dir/$user.pat" ]; then
    pat_file="$secrets_dir/$user.pat"
  elif [ -f "$secrets_dir/agent.pat" ]; then
    pat_file="$secrets_dir/agent.pat"
  else
    echo "ERROR: git-credential-agent.sh: no PAT file for user '$user' in $secrets_dir (neither $user.pat nor agent.pat)" >&2
    exit 1
  fi
fi

if [ ! -f "$pat_file" ]; then
  echo "ERROR: git-credential-agent.sh: PAT file not found: $pat_file" >&2
  exit 1
fi

# Strip CR and LF only (the PAT file is a single token with a trailing
# newline, per project_params.md's "Agent identities" section) — never a
# blanket trim that could silently eat leading/trailing characters that are
# genuinely part of the token.
token=$(tr -d '\r\n' < "$pat_file")

if [ -z "$token" ]; then
  echo "ERROR: git-credential-agent.sh: PAT file is empty: $pat_file" >&2
  exit 1
fi

# The username git basic-auths with is not load-bearing for a GitLab PAT
# (the password field is what authenticates the request; GitLab does not
# validate the username against it). By-user mode echoes the role it was
# asked about; the explicit-file mode keeps a fixed placeholder so this
# script stays free of any project-specific username, as portable as every
# other file under tooling/.
if [ "$by_user" -eq 1 ]; then
  printf 'username=%s\n' "$user"
else
  printf 'username=%s\n' "token"
fi
printf 'password=%s\n' "$token"
