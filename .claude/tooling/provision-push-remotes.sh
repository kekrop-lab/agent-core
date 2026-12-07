#!/bin/sh
# VENDORED from agent-core@v2.50.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# provision-push-remotes.sh — write each role's push remote and credential
# routing into the repository-local `.git/config`, ONCE per clone (Task #1042,
# TOOL-CRED-5):
#
#   sh .claude/tooling/provision-push-remotes.sh
#
# WHY. A role pushes with a plain `git push <role> HEAD:<branch>`: no `-c`, no
# substitution, no path. The harness refuses any command-time credential
# injection inside a worktree-isolated agent, so the credential routing is
# persistent repository configuration instead, and a role selects its identity
# only by the remote it names. Every linked worktree shares the main checkout's
# `.git/config`, so a worktree needs no setup of its own.
#
# WHAT IT WRITES, for every role that has a PAT file (`<role>.pat`, or the
# shared `agent.pat`, in the secrets directory) among the roles of
# `.claude/project_params.md` section 7 (the role is the PAT file's stem there):
#
#   [remote "<role>"]
#       url = <scheme>://<role>@<host>[:<port>]/<path>   (origin's, user swapped; push only, no fetch refspec)
#   [credential "<scheme>://<role>@<host>[:<port>]"]
#       helper =
#       helper = !"<abs>/git-credential-agent.sh" "<host>[:<port>]" --by-user "<abs secrets dir>"
#
# The scheme, host, port and path come from `origin` (never hard-coded: a local
# instance is `http://localhost:8929/...`). The first `helper =` is the empty
# reset: without it a pre-existing global helper (Git Credential Manager) would
# answer first with the human's stored credential (the #448 defect).
#
# SECRETS DIRECTORY, the resolution the GitLab MCP server uses: MCP_GITLAB_SECRETS_DIR
# when set, else `.claude/secrets/gitlab` of the main checkout.
#
# RUN IT in the MAIN checkout, by a human or the Architect, never by a dispatched
# role (it refuses a linked worktree). A re-run converges: nothing is duplicated
# and an unchanged config is left byte for byte as it was. A remote name already
# held by a DIFFERENT url is refused for that role (nothing written for it, exit 1
# at the end); the other roles are still provisioned. The output names every
# remote and credential section it wrote or found already in place; no PAT is
# ever read into a variable, printed, or put on a command line.
#
# Classified agent-facing, Task #1042 — run by the Architect (or a human) once per
# clone before the first dispatch, never by CI; the push guard's refusal of an
# unprovisioned push prints this command.
# ---------------------------------------------------------------------------
set -eu

[ "$#" -eq 0 ] || { echo "Usage: sh .claude/tooling/provision-push-remotes.sh" >&2; exit 2; }

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
helper="$script_dir/git-credential-agent.sh"
[ -f "$helper" ] || { echo "ERROR: credential helper not found next to this script: $helper" >&2; exit 1; }

git_dir=$(git rev-parse --path-format=absolute --git-dir 2>/dev/null) \
  || { echo "ERROR: not inside a git repository" >&2; exit 1; }
common_dir=$(git rev-parse --path-format=absolute --git-common-dir)
if [ "$git_dir" != "$common_dir" ]; then
  echo "ERROR: run this from the main checkout, not a linked worktree (it writes the shared .git/config once per clone; a dispatched role escalates to the Architect)" >&2
  exit 1
fi
root=$(git rev-parse --show-toplevel)

origin_url=$(git config --local --get remote.origin.url 2>/dev/null) \
  || { echo "ERROR: no 'origin' remote: the role remotes take their scheme, host, port and path from it" >&2; exit 1; }
case "$origin_url" in
  http://* | https://*) ;;
  *)
    echo "ERROR: origin url '$origin_url' is not http(s): the credential helper only routes http(s) remotes" >&2
    exit 1
    ;;
esac
scheme=${origin_url%%://*}
rest=${origin_url#*://}
authority=${rest%%/*}
case "$rest" in */*) path=/${rest#*/} ;; *) path="" ;; esac
hostport=${authority##*@} # drop an existing userinfo
[ -n "$hostport" ] || { echo "ERROR: origin url '$origin_url' has no host" >&2; exit 1; }

secrets_dir=${MCP_GITLAB_SECRETS_DIR:-}
if [ -z "$secrets_dir" ]; then
  secrets_dir=$(dirname -- "$common_dir")/.claude/secrets/gitlab
fi
[ -d "$secrets_dir" ] || { echo "ERROR: secrets directory not found: $secrets_dir" >&2; exit 1; }
secrets_dir=$(CDPATH= cd -- "$secrets_dir" && pwd)
# git runs the helper value through `sh -c`, with these paths and the host inside double quotes: anything `sh` would
# expand or unescape there (a double quote, `$`, a backtick, a backslash) or split on (a newline) would start the helper
# with another path, or run a substitution, while this script reports success. Forward-slash Windows paths (`/c/dev/...`,
# `C:/dev/...`) from `pwd` contain none of these and stay accepted.
case "$secrets_dir$helper" in
  *\"* | *\$* | *\`* | *\\* | *'
'*) echo "ERROR: refusing a secrets directory or helper path containing a double quote, \$, a backtick, a backslash or a newline: nothing written" >&2; exit 1 ;;
esac
# The host goes into the same quoted helper value and into the remote url: host characters and an optional numeric port only.
case "$hostport" in
  *[!A-Za-z0-9.:-]* | *:*:* | :* | *: | '')
    echo "ERROR: origin host '$hostport' is not <host>[:<port>] (letters, digits, dots, hyphens, optional numeric port): nothing written" >&2
    exit 1
    ;;
esac
case "$hostport" in
  *:*)
    case "${hostport#*:}" in
      *[!0-9]*) echo "ERROR: origin port in '$hostport' is not numeric: nothing written" >&2; exit 1 ;;
    esac
    ;;
esac

params="$root/.claude/project_params.md"
[ -f "$params" ] || { echo "ERROR: $params not found (the identities table names the roles)" >&2; exit 1; }
# Role = the PAT file stem named in section 7 (table rows and the Architect bullet alike).
roles=$(awk '
  /^##[ \t]+7\./ { in7 = 1; next }
  in7 && /^##[ \t]+[0-9]/ { in7 = 0 }
  in7 { line = $0
        while (match(line, /[A-Za-z0-9_-]+\.pat/)) {
          print substr(line, RSTART, RLENGTH - 4)
          line = substr(line, RSTART + RLENGTH)
        } }
' "$params" | sort -u)
[ -n "$roles" ] || { echo "ERROR: no PAT file named in section 7 of $params" >&2; exit 1; }

rc=0
provisioned=0
for role in $roles; do
  case "$role" in
    *[!A-Za-z0-9-]*) echo "skip   $role: not a plain role name (letters, digits, hyphen)"; continue ;;
  esac
  if [ ! -f "$secrets_dir/$role.pat" ] && [ ! -f "$secrets_dir/agent.pat" ]; then
    echo "skip   $role: neither $role.pat nor agent.pat in $secrets_dir"
    continue
  fi
  url="$scheme://$role@$hostport$path"
  helper_value="!\"$helper\" \"$hostport\" --by-user \"$secrets_dir\""
  section="credential.$scheme://$role@$hostport.helper"

  current_url=$(git config --local --get "remote.$role.url" 2>/dev/null || true)
  if [ -n "$current_url" ] && [ "$current_url" != "$url" ]; then
    echo "ERROR: remote '$role' already exists with a different url ($current_url, expected $url): nothing written for $role" >&2
    rc=1
    continue
  fi
  if [ -z "$current_url" ]; then
    git config --local "remote.$role.url" "$url"
    echo "wrote  remote $role -> $url"
  else
    echo "found  remote $role -> $url"
  fi

  # Converge the credential section to exactly [reset, helper]; rewrite only
  # when it differs, so a re-run leaves .git/config untouched.
  want=$(printf '\n%s' "$helper_value")
  have=$(git config --local --get-all "$section" 2>/dev/null || true)
  # `have` loses a trailing newline in substitution; `want` starts with the empty reset line.
  if [ "$have" = "$want" ]; then
    echo "found  credential section [credential \"$scheme://$role@$hostport\"]"
  else
    git config --local --unset-all "$section" 2>/dev/null || true
    git config --local --add "$section" ""
    git config --local --add "$section" "$helper_value"
    echo "wrote  credential section [credential \"$scheme://$role@$hostport\"]"
  fi
  provisioned=$((provisioned + 1))
done

echo "provisioned $provisioned role remote(s) from $origin_url"
exit "$rc"
