#!/usr/bin/env bash
# VENDORED from agent-core@v2.50.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# agent-core identity provisioning — the symmetric counterpart of
# provision-tracker.sh: instead of the label taxonomy, this creates the
# GitLab USERS the vendored per-role identity model assumes (workflow.md §9),
# adds each to the target project at the access level its own role implies,
# mints one personal access token per identity (scopes `api` + `write_repository`),
# and writes each token to its own `.claude/secrets/gitlab/<role>.pat` file.
#
# Onboarding-time, one-shot in spirit but genuinely re-runnable: idempotent
# PER USER, never per token (a PAT is shown by the API exactly once and can
# never be read back) — see "IDEMPOTENCE" below.
#
# THE REAL AXIS IS ADMIN, NOT SOLO-VS-PER-ROLE. Creating another GitLab user
# and minting a token *for* that user are both admin-only GitLab operations
# (POST /users, POST /users/:id/personal_access_tokens) — nothing weaker than
# instance-admin can do either one, on any GitLab edition. On a self-hosted
# instance with an admin account this whole per-role table is scriptable
# end to end; on gitlab.com without admin rights on the instance it is not
# scriptable AT ALL, by construction, not by this script's choice. So this
# script PROVES the token it was given is a genuine admin token before doing
# anything (see "ADMIN CHECK" below) and, whenever that proof fails — no
# token given, or a token given that is not an admin's — prints the manual
# recipe for the exact same identity table and exits 0. It never fails
# halfway through a partially-provisioned set: every mutation below is
# either fully skipped (no admin) or attempted with its own outcome reported.
#
# WHERE THE IDENTITY TABLE COMES FROM: `.claude/project_params.md` §7 ("Agent
# identities"), read directly from that file's own current text at run time —
# never a second, hand-maintained copy of it. Two shapes are recognized
# there, matching the two real instances of that section seen in this
# project's own history (the shipped template's placeholder wording, and
# this project's own filled-in worked example):
#   * the execution roles, as a markdown table row each (the six core ones, and one per role a selected
#     layer ships, MCP-LROLE-12):
#       | Role | GitLab username | Commit email | PAT file |
#   * the Architect, as a separate prose line elsewhere in the same section,
#     carrying exactly three backtick-quoted values in order (username,
#     email, PAT file path) as the LAST three backtick spans on that line —
#     both known real phrasings satisfy this, even the template's, whose
#     line opens with an unrelated `agents/architect.md` backtick span
#     first.
# A row/line whose username or email is still a `<...>` placeholder is
# reported and skipped, never guessed past — this is what makes it safe to
# call this script before Step 5/6 of README chapter 2 have been done at all
# (e.g. from install.sh, unconditionally, at the end of its own run): with
# nothing real to provision yet, every row is skipped and the script exits 0
# having written nothing.
#
# ACCESS LEVEL is NOT read from prose (the "Project role each user needs"
# bullet's own wording differs between the template placeholder and a filled
# project's worked example, and parsing that reliably is not worth the
# fragility) — it is the one fact this script hardcodes, exactly as stated
# by the Task that added it: the Architect gets Owner (50), every execution
# role gets Developer (30). A project that genuinely needs a different
# mapping edits this script's own ACCESS_LEVEL_ARCHITECT/ACCESS_LEVEL_ROLE
# constants below, the same way it would edit provision-tracker.sh's own
# hardcoded label table.
#
# IDEMPOTENCE:
#   * User: looked up by username (GET /users?username=); created only if
#     absent. Never edited once it exists.
#   * Project membership: looked up by GET .../members/:user_id (direct
#     membership only); added only if absent. Never re-leveled once it
#     exists — the same "only ever creates" discipline provision-tracker.sh
#     already applies to labels.
#   * Token / `.pat` file: THIS is the one thing that is idempotent PER USER,
#     not per token, by design (a PAT is shown once, never re-readable): a
#     user whose `.pat` file is missing or empty gets a FRESH token minted
#     and written, even if that user already holds other, unrelated tokens
#     from an earlier run — this never fails, it mints an additional one. A
#     user whose `.pat` file already exists and is non-empty is left alone;
#     no new token is minted for them, ever.
#
# GIT-IGNORE REFUSAL (before the first byte of any token is written): a
# `git check-ignore` probe against a path under `.claude/secrets/gitlab/`
# must resolve to an ignore rule before this script writes anything for
# real. A warning would not be enough here — the next `git add .claude` is
# what actually leaks a live token — so this is a hard refusal, not a
# printed caveat, and it runs once, before the per-identity loop, never
# discovered midway through a partially-written set.
#
# NO TOKEN EVER TOUCHES argv (field-notes.md §7): the admin PAT goes to curl
# through a config fed on stdin (`-K -`), exactly like provision-tracker.sh's
# own `curl_auth()` — never `--header "PRIVATE-TOKEN: ..."` on the command
# line, where the process list and this session's own transcript would both
# capture it. A freshly minted per-role token is written straight to its own
# `.pat` file via a redirect, never echoed to stdout/the transcript either.
#
# Usage:
#   GITLAB_ADMIN_TOKEN=<admin-pat> provision-identities.sh --project <id-or-encoded-path> \
#                                                          --host <base-url> \
#                                                          [--params-file <path>] \
#                                                          [--repo-root <path>] \
#                                                          [--token-ttl-days <n>] \
#                                                          [--dry-run]
#
#   --project         Numeric project id (e.g. 1234) or the URL-encoded full path
#                      (e.g. my-group%2Fmy-project) — same convention as
#                      provision-tracker.sh's own --project.
#   --host             GitLab base URL, e.g. https://gitlab.example.com (no
#                      trailing /api).
#   --params-file      Path to the project_params.md carrying the §7 identity
#                      table. Default: .claude/project_params.md, resolved
#                      relative to --repo-root (i.e. run this from the
#                      repository root, the same convention README chapter 2
#                      Step 7 uses for every other script here, unless a
#                      caller passes both flags explicitly).
#   --repo-root        The repository the git-ignore refusal checks and every
#                       `.pat` file is written into. Default: `.` (the current
#                       working directory) — resolved to an absolute path
#                       immediately, then used for EVERY git invocation this
#                       script makes (`git -C <repo-root> ...`, never a bare
#                       `git ...` that trusts the caller's own cwd) and to
#                       resolve every relative PAT-file path the §7 table
#                       names. This is deliberate, not a convenience default:
#                       a caller whose OWN cwd is not the target repository
#                       (install.sh, calling this script against
#                       `--target <dir>`) MUST pass `--repo-root` explicitly —
#                       the git-ignore refusal below is worthless if it can
#                       silently validate a directory nobody is writing
#                       tokens into, or a DIFFERENT repository's own
#                       `.gitignore` (Task #590 rework round 1).
#   --token-ttl-days   Days from creation until a freshly minted token
#                      expires (GitLab requires an expiry on most current
#                      instance configurations). Default: 365. A `.pat` file
#                      approaching expiry is refreshed by deleting it and
#                      re-running this script — the per-user idempotence
#                      rule above mints a fresh token for that identity and
#                      leaves every other identity untouched.
#   --dry-run          Preview only. With GITLAB_ADMIN_TOKEN set and genuinely
#                      admin, performs the same read-only lookups a real run
#                      would (user exists? already a member? `.pat` present?)
#                      and reports the plan without writing anything. Without
#                      a working admin token, prints the manual recipe
#                      instead — a dry run can never do more than a real run
#                      could have.
#
#   GITLAB_ADMIN_TOKEN — a PAT belonging to a GitLab INSTANCE ADMINISTRATOR,
#   scope `api` at least. Required for automated provisioning; its absence
#   is not an error — see "THE REAL AXIS IS ADMIN" above. Never pass it on
#   the command line; export it, or inline it in front of the call.
#
#   Classified human-only, Task #590 — needs a manually-exported instance
#   ADMIN token, which no execution role's own `<role>.pat` file could ever
#   satisfy (an execution role's own PAT is Developer-scoped, never admin),
#   and this script provisions the very `.pat` files a role's own identity
#   fail-stop depends on in the first place — there is no bootstrapping
#   order in which an agent session could hold the credential this needs.
#   No role's SKILL.md, agent-def or slash command ever names this script;
#   README chapter 2 Step 7 and install.sh (best-effort, at the end of its
#   own run) are its only callers, both addressed to a human operator.
#
# Requires: bash, curl, coreutils, git (for the git-ignore refusal), node (the role set, MCP-LROLE-12). No
# jq/python — JSON is picked apart with grep -o, the same discipline
# provision-tracker.sh already applies.
# ---------------------------------------------------------------------------
set -euo pipefail

usage() {
  sed -n '/^# Usage:/,/^# Requires:/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

PROJECT=""
HOST=""
PARAMS_FILE=""
REPO_ROOT="."
TOKEN_TTL_DAYS=365
DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --params-file) PARAMS_FILE="$2"; shift 2 ;;
    --repo-root) REPO_ROOT="$2"; shift 2 ;;
    --token-ttl-days) TOKEN_TTL_DAYS="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

[ -n "$PROJECT" ] || { echo "ERROR: --project is required" >&2; exit 1; }
[ -n "$HOST" ]    || { echo "ERROR: --host is required" >&2; exit 1; }

# --token-ttl-days feeds shell arithmetic in expiry_date(), where an unvalidated string would be
# evaluated as an expression (command execution included), a bare word as a variable (-> 0) and a
# leading-zero value as octal (fact VEN-PROV-9). Digits only, checked before anything is minted.
case "$TOKEN_TTL_DAYS" in
  ''|*[!0-9]*)
    echo "ERROR: --token-ttl-days must be a non-negative integer (got '$TOKEN_TTL_DAYS')" >&2; exit 1 ;;
esac
# Strip leading zeros so "08" is decimal 8, not an invalid octal literal; keep one digit for "0".
while [ "${#TOKEN_TTL_DAYS}" -gt 1 ] && [ "${TOKEN_TTL_DAYS#0}" != "$TOKEN_TTL_DAYS" ]; do
  TOKEN_TTL_DAYS="${TOKEN_TTL_DAYS#0}"
done
# 10+ digits would risk overflowing 64-bit arithmetic into a bogus date.
[ "${#TOKEN_TTL_DAYS}" -le 9 ] || { echo "ERROR: --token-ttl-days is too large (at most 9 digits)" >&2; exit 1; }

# --repo-root is resolved to an ABSOLUTE path immediately, once, so it is
# unambiguous for the rest of this script regardless of what it was given as
# (relative, absolute, or the untouched "." default) and regardless of any
# later `cd` this script never does but a future edit might. Every git
# invocation and every relative PAT-file path below is anchored to THIS
# value, never to `$PWD` directly (Task #590 rework round 1 — see the
# --repo-root usage entry above for the defect this closes).
[ -d "$REPO_ROOT" ] || {
  echo "ERROR: --repo-root '$REPO_ROOT' is not a directory." >&2
  exit 1
}
REPO_ROOT="$(cd "$REPO_ROOT" && pwd)"

# --params-file defaults to project_params.md UNDER repo-root, not under
# whatever directory the caller happens to be sitting in — the identical
# anchoring fix, applied to the read side too, so a caller that passes
# --repo-root alone (no --params-file) still resolves the right file.
[ -n "$PARAMS_FILE" ] || PARAMS_FILE="$REPO_ROOT/.claude/project_params.md"
[ -f "$PARAMS_FILE" ] || {
  echo "ERROR: --params-file '$PARAMS_FILE' does not exist (run this from the repository root, pass" >&2
  echo "       --repo-root, or pass --params-file with the real path explicitly)." >&2
  exit 1
}

HOST="${HOST%/}"
API="$HOST/api/v4"
ADMIN_TOKEN="${GITLAB_ADMIN_TOKEN:-}"

# A relative PAT-file path from the §7 table (the only shape it is ever
# written in) resolves under --repo-root, never under $PWD; an already
# absolute one (not a shape this project's own project_params.md ever uses,
# but not refused either) passes through untouched.
resolve_under_repo_root() {
  case "$1" in
    /*) printf '%s\n' "$1" ;;
    *) printf '%s\n' "$REPO_ROOT/$1" ;;
  esac
}

# Hardcoded per the Task that added this script (see the header) — not
# parsed from project_params.md §7's own "Project role each user needs"
# prose, which is not mechanically stable across the template and a filled
# project's own worked example.
ACCESS_LEVEL_ARCHITECT=50
ACCESS_LEVEL_ROLE=30
TOKEN_SCOPE_1="api"
TOKEN_SCOPE_2="write_repository"

# The admin PAT is handed to curl through a config read from STDIN, never as
# an argument — see the header's "NO TOKEN EVER TOUCHES argv".
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\n' "$ADMIN_TOKEN" | curl -K - "$@"
}

RESP_FILE="$(mktemp)"
trap 'rm -f "$RESP_FILE"' EXIT

# --- §7 extraction ----------------------------------------------------------
# Isolates the "## 7. Agent identities" section's own raw text, up to (not
# including) the next "## " heading — the same "capture between two markers"
# shape bootstrap.sh's own mcp_extract_param_row() uses for §1, just over a
# whole section instead of one table row.
extract_section_7() {
  awk '
    index($0, "## 7. Agent identities") == 1 { capture=1; next }
    capture && index($0, "## ") == 1 { capture=0 }
    capture { print }
  ' "$PARAMS_FILE"
}

SECTION_7="$(extract_section_7)"
if [ -z "$SECTION_7" ]; then
  echo "ERROR: '$PARAMS_FILE' carries no '## 7. Agent identities' section — nothing to provision." >&2
  exit 1
fi

# Table rows: "| Role | `user` | `email` | `pat-file` |" — any row of this
# exact shape. The header/separator rows never match (neither carries three
# backtick-quoted cells).
TABLE_ROWS="$(printf '%s\n' "$SECTION_7" | \
  grep -E '^\| *[^|]+ *\| *`[^`]*` *\| *`[^`]*` *\| *`[^`]*` *\|$' || true)"

# --- layer roles (MCP-LROLE-12) ------------------------------------------------------------------------
# EVERY table row is provisioned, whatever its first cell says: that cell is a free label ("Coder (backend)",
# "Technical Writer"), never matched against role names. The role set is asked of layer-roles.cjs (the one reader
# of the layer manifests; this script keeps no list of role names, MCP-LROLE-4) only to find the roles of the
# selected LAYERS: such a role is matched to its row by the folded label (lower-cased, spaces to hyphens), and
# one with no row is reported by name below and counted as a failed identity. A core role without a row stays
# the project's choice (it may dispatch fewer roles).
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if ! LAYER_ROLE_SET="$(node "$SCRIPT_DIR/layer-roles.cjs" roles --project "$REPO_ROOT" --only layer)"; then
  echo "ERROR: could not determine the layer roles of '$REPO_ROOT' (node and tooling/layer-roles.cjs are needed," >&2
  echo "       and every layer manifest of the project must be valid) — refusing to guess which rows are roles." >&2
  exit 1
fi
# Membership by a `case` over newline-delimited text, not by `printf | grep -q`: an early-exiting reader
# at the end of a pipeline can break the writer under pipefail (tests/pipefail-early-reader.test.sh).
SEEN_ROLES=" "
while IFS= read -r ROW; do
  [ -n "$ROW" ] || continue
  ROW_LABEL="$(printf '%s\n' "$ROW" | sed -E 's/^\| *([^|]+[^| ]) *\|.*$/\1/')"
  SEEN_ROLES="$SEEN_ROLES$(printf '%s' "$ROW_LABEL" | tr '[:upper:] ' '[:lower:]-') "
done <<< "$TABLE_ROWS"
MISSING_LAYER_ROWS=0
while IFS= read -r LAYER_ROLE; do
  [ -n "$LAYER_ROLE" ] || continue
  case "$SEEN_ROLES" in
    *" $LAYER_ROLE "*) ;;
    *)
      echo "ERROR  : layer role '$LAYER_ROLE' has no row in '$PARAMS_FILE' §7 — no user, membership or token" >&2
      echo "         can be provisioned for it; add its row (| ${LAYER_ROLE} | \`user\` | \`email\` | \`...${LAYER_ROLE}.pat\` |)." >&2
      MISSING_LAYER_ROWS=$((MISSING_LAYER_ROWS + 1))
      ;;
  esac
done <<< "$LAYER_ROLE_SET"

# The Architect: a separate prose line, not a table row — and, in both known
# real phrasings (the shipped template and this project's own filled-in
# worked example), its three identity values (username, email, PAT file path)
# are wrapped across that anchor line PLUS the one immediately after it,
# never further, so a 2-line window is exact, not a heuristic guess: a wider
# window risks pulling in the NEXT sentence's own unrelated backtick span
# (this project's own filled text has exactly that trap one line later —
# "(no `.claude/agents/architect.md`)" — a 3-line window would wrongly shift
# "last three" onto it).
#
# The anchor itself is `**Architect` (a bold-marker immediately followed by
# the word, no space) rather than a bare case-insensitive "architect" match:
# this section mentions "the Architect" in plain prose more than once before
# reaching the identity line itself (e.g. the "Mode:" summary line), and
# none of those incidental mentions is itself bolded this way.
ARCH_ANCHOR="$(printf '%s\n' "$SECTION_7" | grep -n '\*\*Architect' | head -1 | cut -d: -f1 || true)"
ARCH_USER=""
ARCH_EMAIL=""
ARCH_PAT=""
if [ -n "$ARCH_ANCHOR" ]; then
  ARCH_WINDOW="$(printf '%s\n' "$SECTION_7" | sed -n "${ARCH_ANCHOR},$((ARCH_ANCHOR + 1))p" | tr '\n' ' ')"
  # `|| true`: a window with no backtick span makes grep exit 1, which aborted silently under
  # set -e/pipefail (VEN-PROV-10). Empty tokens fall into the `*.pat` backstop below and the
  # WARNING after it: the Architect identity is skipped, never a hard failure.
  ARCH_TOKENS="$(printf '%s\n' "$ARCH_WINDOW" | grep -o '`[^`]*`' | sed 's/^`//; s/`$//' || true)"
  ARCH_USER="$(printf '%s\n' "$ARCH_TOKENS" | tail -3 | sed -n '1p')"
  ARCH_EMAIL="$(printf '%s\n' "$ARCH_TOKENS" | tail -3 | sed -n '2p')"
  ARCH_PAT="$(printf '%s\n' "$ARCH_TOKENS" | tail -3 | sed -n '3p')"
  # Sanity backstop on the window, not on the VALUES: the 3rd token must be a
  # `.pat` path either way (real value or `.claude/secrets/gitlab/architect.pat`
  # verbatim in the template — never a placeholder itself). Deliberately NOT
  # an "email contains @" check on the 2nd token: the template's own 2nd
  # token is the literal placeholder `<email>`, which must still come through
  # here so the placeholder-skip branch below can report it, the same way an
  # unfilled execution-role row already is.
  case "$ARCH_PAT" in *.pat) : ;; *) ARCH_USER=""; ARCH_EMAIL=""; ARCH_PAT="" ;; esac
fi
if [ -z "$ARCH_USER" ]; then
  echo "WARNING: could not locate a well-formed Architect identity line in '$PARAMS_FILE' §7 —" >&2
  echo "         the Architect identity will be skipped; the six execution roles are unaffected." >&2
fi

# --- expiry -------------------------------------------------------------
# Portable across GNU, BSD and BusyBox `date` (fact VEN-PROV-9): the only `date` feature used is
# `+%s`, which all three support. GNU `-d "+N days"` and BSD `-v+Nd` are mutually unsupported and
# BusyBox has neither (#789), so the day arithmetic is done in plain shell: epoch seconds -> days
# since 1970-01-01, add the TTL, convert back to a civil date (Hinnant's civil_from_days).
expiry_date() {
  local now days z era doe yoe y doy mp d m
  now="$(date -u +%s)"
  days=$(( now / 86400 + TOKEN_TTL_DAYS ))
  z=$(( days + 719468 ))
  era=$(( z / 146097 ))
  doe=$(( z - era * 146097 ))
  yoe=$(( (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365 ))
  y=$(( yoe + era * 400 ))
  doy=$(( doe - (365 * yoe + yoe / 4 - yoe / 100) ))
  mp=$(( (5 * doy + 2) / 153 ))
  d=$(( doy - (153 * mp + 2) / 5 + 1 ))
  if [ "$mp" -lt 10 ]; then m=$(( mp + 3 )); else m=$(( mp - 9 )); fi
  if [ "$m" -le 2 ]; then y=$(( y + 1 )); fi
  printf '%04d-%02d-%02d\n' "$y" "$m" "$d"
}

# --- the manual recipe (no admin available, or none proven) ----------------
print_manual_recipe() {
  echo ""
  echo "-- no working instance-admin token available: printing the manual recipe instead."
  echo "   (Creating another user and minting a token for them are both admin-only GitLab"
  echo "    operations on any edition — see this script's own header, 'THE REAL AXIS IS ADMIN'.)"
  echo ""
  print_identity_row() {
    local role="$1" user="$2" email="$3" pat="$4" level="$5" level_name="$6"
    echo "  Role:      $role"
    case "$user" in *'<'*|'') echo "    -- not yet filled in $PARAMS_FILE §7; fill it in first." ;; esac
    echo "  Username:  ${user:-<unfilled>}"
    echo "  Email:     ${email:-<unfilled>}"
    echo "  PAT file:  $(resolve_under_repo_root "$pat")"
    echo "  Access:    $level_name ($level)"
    echo ""
  }
  while IFS='|' read -r ROLE USER EMAIL PATFILE; do
    [ -n "$ROLE" ] || continue
    print_identity_row "$ROLE" "$USER" "$EMAIL" "$PATFILE" "$ACCESS_LEVEL_ROLE" "Developer"
  done <<< "$(parsed_table_rows)"
  if [ -n "$ARCH_USER" ]; then
    print_identity_row "Architect" "$ARCH_USER" "$ARCH_EMAIL" "$ARCH_PAT" "$ACCESS_LEVEL_ARCHITECT" "Owner"
  fi
  cat <<EOF
For each identity above, done by hand on $HOST:
  1. Admin Area > Users > New user — create the account with the username and email shown.
  2. Add the user to project $PROJECT as a member at the access level shown (Project > Members).
  3. As that user (Admin Area > Users > <user> > Impersonate, then User Settings > Access Tokens,
     or have the user create their own), create a personal access token with scopes '$TOKEN_SCOPE_1'
     and '$TOKEN_SCOPE_2'.
  4. Verify '/.claude/secrets/' is listed in $REPO_ROOT/.gitignore BEFORE doing step 5 for the first
     identity — 'git -C "$REPO_ROOT" check-ignore -q .claude/secrets/gitlab/probe.pat' must succeed —
     or the next 'git add .claude' there commits a live token.
  5. Save the token value into the PAT file path shown, with a trailing newline and nothing else:
       printf '%s\n' '<token>' > <pat file>
EOF
}

# Re-derives the table rows as ROLE|USER|EMAIL|PATFILE, pipe-delimited (the
# same internal separator provision-tracker.sh's own LABELS heredoc uses —
# none of these four fields ever contains a literal '|').
parsed_table_rows() {
  printf '%s\n' "$TABLE_ROWS" | sed -E \
    's/^\| *([^|]+[^| ]) *\| *`([^`]*)` *\| *`([^`]*)` *\| *`([^`]*)` *\|$/\1|\2|\3|\4/'
}

if [ -z "$ADMIN_TOKEN" ]; then
  print_manual_recipe
  exit 0
fi

# --- ADMIN CHECK: prove the token before starting, not mid-run -------------
USER_HTTP_CODE="$(curl_auth -sS -o "$RESP_FILE" -w '%{http_code}' "$API/user")"
case "$USER_HTTP_CODE" in
  200) : ;;
  *)
    echo "ERROR: GET $API/user failed with HTTP $USER_HTTP_CODE — GITLAB_ADMIN_TOKEN is set but does" >&2
    echo "       not authenticate at all (bad token, or $HOST unreachable). Refusing to guess." >&2
    cat "$RESP_FILE" >&2
    exit 1
    ;;
esac
# GitLab omits `is_admin` for a non-admin caller, so a missing field is the designed non-admin outcome
# (manual recipe below), not a failure; without `|| true` grep's exit 1 aborted silently (VEN-PROV-10).
IS_ADMIN="$(grep -o '"is_admin":[a-z]*' "$RESP_FILE" | head -1 | sed 's/.*://' || true)"
if [ "$IS_ADMIN" != "true" ]; then
  echo "-- GITLAB_ADMIN_TOKEN authenticates, but is not an instance-administrator token."
  print_manual_recipe
  exit 0
fi

# --- git-ignore refusal, once, before the first token is ever written ------
# Both checks are pinned to --repo-root via `git -C`, NEVER a bare `git ...`
# that would silently trust the caller's own $PWD (Task #590 rework round 1):
# a bare `git rev-parse`/`git check-ignore` here could pass against the
# WRONG repository (or none at all) when this script's own caller has not
# `cd`-ed into the target first — exactly the failure the refuse-before-
# writing condition exists to prevent. A repository this script cannot
# positively confirm is refused outright; there is no "assume it's fine"
# fallback for either check.
if [ "$DRY_RUN" -eq 0 ]; then
  if ! git -C "$REPO_ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "ERROR: --repo-root '$REPO_ROOT' is not inside a git working tree — cannot verify its" >&2
    echo "       /.claude/secrets/ is git-ignored. Refusing to write any token." >&2
    exit 1
  fi
  if ! git -C "$REPO_ROOT" check-ignore --quiet ".claude/secrets/gitlab/__provision_identities_probe.pat"; then
    echo "ERROR: '$REPO_ROOT'/.claude/secrets/ is NOT git-ignored (git check-ignore found no matching" >&2
    echo "       rule there). Add '/.claude/secrets/' to that repository's .gitignore BEFORE running" >&2
    echo "       this for real, or the next 'git add .claude' commits live tokens. Refusing to write" >&2
    echo "       anything." >&2
    exit 1
  fi
fi

CREATED_USERS=0
CREATED_MEMBERS=0
CREATED_TOKENS=0
SKIPPED=0
SKIPPED_UNFILLED=0
FAILED=$MISSING_LAYER_ROWS

provision_identity() {
  local role="$1" username="$2" email="$3" patfile="$4" access_level="$5" level_name="$6"
  # patfile stays the RAW, relative-to-repo-root table value for display; every actual filesystem
  # operation below uses patfile_abs, anchored to --repo-root (Task #590 rework round 1).
  local patfile_abs
  patfile_abs="$(resolve_under_repo_root "$patfile")"

  case "$username" in *'<'*|'') username="" ;; esac
  case "$email" in *'<'*|'') email="" ;; esac
  if [ -z "$username" ] || [ -z "$email" ]; then
    echo "SKIP   : $role — $PARAMS_FILE §7 entry not filled in yet (placeholder)."
    SKIPPED_UNFILLED=$((SKIPPED_UNFILLED + 1))
    return
  fi

  # --- 1. user -------------------------------------------------------------
  local http_code user_id
  http_code="$(curl_auth -sS -o "$RESP_FILE" -w '%{http_code}' -G \
    --data-urlencode "username=$username" "$API/users")"
  if [ "$http_code" != "200" ]; then
    echo "ERROR  : GET /users?username=$username failed with HTTP $http_code" >&2
    cat "$RESP_FILE" >&2
    FAILED=$((FAILED + 1))
    return
  fi
  # An empty lookup (`[]`, user absent) makes grep exit 1, which aborted the script silently under
  # set -e/pipefail (#786). `|| true` is scoped to this one extraction; a real lookup failure is
  # already caught by the HTTP-status check above.
  user_id="$(grep -o '"id":[0-9]*' "$RESP_FILE" | head -1 | sed 's/[^0-9]*//' || true)"

  if [ -z "$user_id" ]; then
    if [ "$DRY_RUN" -eq 1 ]; then
      echo "PLAN   : $role — would create user '$username' <$email>"
    else
      http_code="$(curl_auth -sS -o "$RESP_FILE" -w '%{http_code}' -X POST \
        --data-urlencode "username=$username" \
        --data-urlencode "email=$email" \
        --data-urlencode "name=$role" \
        --data-urlencode "skip_confirmation=true" \
        --data-urlencode "force_random_password=true" \
        --data-urlencode "reset_password=false" \
        "$API/users")"
      if [ "$http_code" = "201" ]; then
        # A 201 without an id is a real failure: name it and stop (VEN-PROV-10). `|| true` only keeps
        # grep's exit 1 from aborting silently under set -e/pipefail; the empty check below is the guard.
        user_id="$(grep -o '"id":[0-9]*' "$RESP_FILE" | head -1 | sed 's/[^0-9]*//' || true)"
        if [ -z "$user_id" ]; then
          echo "ERROR  : POST /users returned 201 for '$username' but the response carried no readable 'id' field (missing user id)" >&2
          cat "$RESP_FILE" >&2
          FAILED=$((FAILED + 1))
          return
        fi
        echo "created: user $username (id $user_id)"
        CREATED_USERS=$((CREATED_USERS + 1))
      else
        echo "ERROR  : POST /users failed for '$username' with HTTP $http_code" >&2
        cat "$RESP_FILE" >&2
        FAILED=$((FAILED + 1))
        return
      fi
    fi
  else
    echo "exists : user $username (id $user_id)"
  fi

  if [ "$DRY_RUN" -eq 1 ] && [ -z "$user_id" ]; then
    # Dry-run and the user does not exist yet: membership/token lookups below
    # need a real user_id, so there is nothing further to preview for this
    # identity beyond the "would create" line already printed.
    SKIPPED=$((SKIPPED + 1))
    return
  fi

  # --- 2. project membership ------------------------------------------------
  http_code="$(curl_auth -sS -o /dev/null -w '%{http_code}' "$API/projects/$PROJECT/members/$user_id")"
  if [ "$http_code" = "200" ]; then
    echo "exists : $username already a project member"
  else
    if [ "$DRY_RUN" -eq 1 ]; then
      echo "PLAN   : $role — would add '$username' as a project member ($level_name, $access_level)"
    else
      http_code="$(curl_auth -sS -o "$RESP_FILE" -w '%{http_code}' -X POST \
        --data-urlencode "user_id=$user_id" \
        --data-urlencode "access_level=$access_level" \
        "$API/projects/$PROJECT/members")"
      case "$http_code" in
        201)
          echo "created: $username added as project member ($level_name, $access_level)"
          CREATED_MEMBERS=$((CREATED_MEMBERS + 1))
          ;;
        409)
          # Added concurrently since the GET above — the desired end state holds either way.
          echo "exists : $username already a project member (race)"
          ;;
        *)
          echo "ERROR  : POST /projects/$PROJECT/members failed for '$username' with HTTP $http_code" >&2
          cat "$RESP_FILE" >&2
          FAILED=$((FAILED + 1))
          ;;
      esac
    fi
  fi

  # --- 3. PAT file — idempotent per USER, never per token -------------------
  if [ -s "$patfile_abs" ]; then
    echo "exists : $patfile_abs — no-op (idempotent per user, not per token)"
    SKIPPED=$((SKIPPED + 1))
    return
  fi

  if [ "$DRY_RUN" -eq 1 ]; then
    echo "PLAN   : $role — would mint a fresh token and write $patfile_abs"
    return
  fi

  local expires token_value
  expires="$(expiry_date)"
  http_code="$(curl_auth -sS -o "$RESP_FILE" -w '%{http_code}' -X POST \
    --data-urlencode "name=agent-core-$(printf '%s' "$role" | tr '[:upper:]' '[:lower:]')" \
    --data-urlencode "scopes[]=$TOKEN_SCOPE_1" \
    --data-urlencode "scopes[]=$TOKEN_SCOPE_2" \
    --data-urlencode "expires_at=$expires" \
    "$API/users/$user_id/personal_access_tokens")"
  if [ "$http_code" != "201" ]; then
    echo "ERROR  : POST /users/$user_id/personal_access_tokens failed for '$username' with HTTP $http_code" >&2
    cat "$RESP_FILE" >&2
    FAILED=$((FAILED + 1))
    return
  fi
  token_value="$(grep -o '"token":"[^"]*"' "$RESP_FILE" | head -1 | sed 's/^"token":"//; s/"$//' || true)"
  if [ -z "$token_value" ]; then
    echo "ERROR  : token minted for '$username' but the response carried no readable 'token' field" >&2
    FAILED=$((FAILED + 1))
    return
  fi
  mkdir -p "$(dirname "$patfile_abs")"
  printf '%s\n' "$token_value" > "$patfile_abs"
  # Best-effort permission hardening — 2>/dev/null || true because not every filesystem this project
  # is checked out on honours POSIX permission bits (a FAT/exFAT mount, for instance); the git-ignore
  # refusal above is the real protection either way, this is only belt-and-suspenders on top of it.
  chmod 600 "$patfile_abs" 2>/dev/null || true
  echo "created: $patfile_abs (token minted, expires $expires)"
  CREATED_TOKENS=$((CREATED_TOKENS + 1))
}

while IFS='|' read -r ROLE USERNAME EMAIL PATFILE; do
  [ -n "$ROLE" ] || continue
  provision_identity "$ROLE" "$USERNAME" "$EMAIL" "$PATFILE" "$ACCESS_LEVEL_ROLE" "Developer"
done <<< "$(parsed_table_rows)"

if [ -n "$ARCH_USER" ]; then
  provision_identity "Architect" "$ARCH_USER" "$ARCH_EMAIL" "$ARCH_PAT" "$ACCESS_LEVEL_ARCHITECT" "Owner"
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "-- dry run: no write call was made against $HOST."
else
  echo "-- done: $CREATED_USERS user(s) created, $CREATED_MEMBERS membership(s) added, $CREATED_TOKENS" \
    "token(s) minted, $SKIPPED already satisfied, $SKIPPED_UNFILLED unfilled table entr(y/ies)," \
    "$FAILED failed, project $PROJECT on $HOST."
  [ "$FAILED" -eq 0 ] || exit 1
fi
