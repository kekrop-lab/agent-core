#!/bin/sh
# VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# git-credential-agent.sh — a read-only git credential helper (#264).
#
# WHY. Before this script, the agent-defs pushed with the token in the
# command line itself:
#
#   git -c credential.helper= -c remote.origin.pushurl='http://<user>:<token>@<host>/<path>.git' \
#     push origin <branch>
#
# — which puts the token in the session transcript AND in the machine's
# process list, where any other process on the host can read it (`ps`).
# This script answers git's own credential protocol instead: git calls it,
# on stdin, asking "what credential do you have for this host?"; it reads
# the acting role's PAT file directly and answers on stdout. The token never
# appears as a command-line argument anywhere, on this process or its
# parent, because it is read from a file, not passed as an argument or an
# environment variable holding the secret itself.
#
# INTERFACE. Invoked by git as (see `credential.helper` in gitconfig(5)):
#
#   <this script> <expected-host> <pat-file> <get|store|erase>
#
# git itself appends the trailing "get"/"store"/"erase" operation whenever
# the configured helper command already carries its own arguments (the
# `sh -c '<cmd> "$@"'` wrapping `run_command()` applies to any helper string
# beginning with "!") — this script's two leading arguments are therefore
# static configuration, not something a caller fills in per call. Wire it
# from an agent-def / field-notes recipe as:
#
#   git -c credential.helper= -c \
#     credential.helper='!"<absolute-path-to>/tooling/git-credential-agent.sh" "<host>[:<port>]" "<pat-file>"' \
#     push origin <branch>
#
# The first `-c credential.helper=` resets whatever helper list is already
# configured (Git Credential Manager on a Git-for-Windows install is the
# common case, but any pre-existing entry can intercept the request first
# and answer with its own stored credential instead — the push guard's
# refusal prints the exact command) so THIS helper is the only one consulted for that
# one process; nothing is written to any config file either way.
#
# READ-ONLY, ON PURPOSE. This is a view onto an existing secret, never a
# credential manager: `store` and `erase` are refused outright (exit
# non-zero, one stderr line, nothing written anywhere, the request body
# never even parsed). Only `get` is answered.
#
# HOST-SCOPED, ON PURPOSE. The helper answers only for the exact host it was
# configured for (<expected-host> above, matched against the `host=` line
# git sends on stdin) — a `credential.helper` entry that ends up applying
# more broadly than intended (a global gitconfig, a copy-pasted invocation
# against a different remote) can never leak the token to a host it was not
# meant for: an unrecognized host is refused exactly like `store`/`erase`.
#
# NEVER LOGS, NEVER WRITES. No diagnostic below ever prints the token value
# itself, not even on the refusal paths — only the file path and the host
# that were rejected.
#
# Classified agent-facing, Task #445 — every role's own documented push
# recipe (printed by push-credential-guard's refusal, identical for every
# role); never run by CI,
# never a human-only step. See docs/decisions/tooling-execution-contexts.md.
# ---------------------------------------------------------------------------
set -eu

usage() {
  echo "Usage: $0 <expected-host> <pat-file> <get|store|erase>" >&2
  exit 1
}

[ "$#" -eq 3 ] || usage

expected_host=$1
pat_file=$2
operation=$3

# store/erase are refused before stdin is even read: this helper never
# accepts a write, so there is nothing in the request body it needs to see.
case "$operation" in
  get) ;;
  store | erase)
    echo "ERROR: git-credential-agent.sh is read-only; refusing '$operation'" >&2
    exit 1
    ;;
  *)
    echo "ERROR: git-credential-agent.sh: unknown operation '$operation' (expected get/store/erase)" >&2
    exit 1
    ;;
esac

# git's credential protocol sends "key=value" lines on stdin, terminated by
# a blank line (some callers close stdin at EOF instead of sending the
# blank line — both are handled by the loop condition below). Only the
# "host" key is needed to decide whether to answer; every other line is
# read (so the pipe is drained cleanly) and discarded.
host=""
while IFS= read -r line || [ -n "$line" ]; do
  [ -z "$line" ] && break
  case "$line" in
    host=*) host=${line#host=} ;;
  esac
done

if [ "$host" != "$expected_host" ]; then
  echo "ERROR: git-credential-agent.sh: refusing credentials for host '$host' (configured for '$expected_host')" >&2
  exit 1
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
# validate the username against it) — a fixed placeholder keeps this script
# free of any project-specific username, so it stays as portable as every
# other file under tooling/.
printf 'username=%s\n' "token"
printf 'password=%s\n' "$token"
