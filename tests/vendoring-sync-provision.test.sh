#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the sync button and the provisioning scripts documented as facts in docs/vendoring/ (agent-core
# Task #781, parent Issue #766). Everything runs against stubs on PATH, never a network or a GitLab: a fake
# `curl` that logs every request and answers from a rule table, and (for the sync button) a fake `git` that
# logs and redirects only the network-shaped calls (clone, ls-remote, push, fetch) to a local scratch
# "agent-core" repository, delegating every other call to the real git.
#
#   Part A - tooling/provision-tracker.sh: only absent labels are created, a re-run is a no-op, --dry-run
#     writes nothing.
#   Part B - tooling/provision-identities.sh: membership and token per role, idempotent per user; the
#     git-ignore refusal; the manual recipe when the token is absent or not an administrator's. The creation
#     of a user that does not exist yet is not asserted (the script aborts at that lookup).
#   Part C - tooling/milestone-reconcile.sh: GraphQL pagination, git truth by commit ancestry across two
#     pages and two target branches, the three buckets by source branch alone, the three blocking lists.
#   Part D - tooling/sync-instructions.sh (the sync button): tag and layer resolution, the credential only
#     sent to its own host, the in-network URL override, the bump merge request, the up-to-date exit, the wait
#     for the pushed branch, the repair on a second run, the printed refusal.
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-PROV-1 (Part A)
#   VEN-PROV-3 (Part B: the manual recipe without an administrator token)
#   VEN-PROV-4 (Part C: the three blocking lists and the never-blocking no-diff list)
#   VEN-PROV-5 (Part C: GraphQL, every page must carry hasNextPage)
#   VEN-PROV-6 (Part C: merged MRs of two target branches by commit ancestry, X-Next-Page pagination)
#   VEN-PROV-7 (Part C: attributed, excluded or unattributable by the source branch alone)
#   VEN-SYNC-7 (Part D: the tag and the manifest's source URL, apply.sh of the clone)
#   VEN-SYNC-9 (Part D: up to date only when the default branch has the sync, one bump MR per branch)
#   VEN-SYNC-15 (Part D: the endings the turnkey command follows)
#   VEN-SYNC-20 (Part D: the bounded wait for the pushed branch, the retried 400)
#   VEN-SYNC-21 (Part D: status and body of a refusal, never the token)
#   VEN-SYNC-22 (Part D: notes, new layers and restart notice cover the step from the default branch's pin)
#   VEN-SYNC-23 (Part D: a repaired or already open merge request still prints the blocks)
#   VEN-SYNC-24 (Part D: a second run opens the missing merge request)
#   VEN-SYNC-11 (Part D: the token required up front, sent only to its own host)
#   VEN-SYNC-12 (Part D: the in-network override retargets the consumer's endpoints only)
#   VEN-SYNC-10 (Part D: the bump MR description links each in-range adoption note at its own tag, never the note text)
#   VEN-SYNC-13 (Part D: the button presser's identity passed inline to apply.sh, no git config written)
#   VEN-SYNC-2, VEN-SYNC-25 (Part E: a new or finished bump branch starts at the remote default tip)
#   VEN-SYNC-26 (Part E: no local branch but the bump branch moves; an ignored file is not overwritten)
#   VEN-SYNC-27 (Part E: the sync script of v2.70.0 drives this apply.sh)
#   VEN-SYNC-28 (Part E: the left-tag block, and the bump branch that cannot bring the tag)
#   VEN-SYNC-29, VEN-SYNC-30 (Part E: no token in any argument, every authenticated call still succeeds)
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core-coreutils CI job.
# Needs bash, git, node, awk, sed; no network, no token, no GitLab.
#   TLS-15 (docs/tooling) - sync-instructions.sh resolves its credential, reports new layers and stops before the push in dry-run
#
# Usage: bash tests/vendoring-sync-provision.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TRACKER="$REPO_ROOT/tooling/provision-tracker.sh"
IDENTITIES="$REPO_ROOT/tooling/provision-identities.sh"
RECONCILE="$REPO_ROOT/tooling/milestone-reconcile.sh"
SYNC="$REPO_ROOT/tooling/sync-instructions.sh"
APPLY="$REPO_ROOT/tooling/apply.sh"

for f in "$TRACKER" "$IDENTITIES" "$RECONCILE" "$SYNC" "$APPLY"; do
  [ -f "$f" ] || { echo "ERROR: not found: $f" >&2; exit 1; }
done
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
REAL_GIT="$(command -v git)"

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/vendoring-sync-provision-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "unexpectedly has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }
# count_in <text> <fixed string> -> how many lines of the text contain the string
count_in() { printf '%s\n' "$1" | grep -cF -- "$2" || true; }
GIT_ID=(-c user.name=oracle -c user.email=oracle@example.invalid -c commit.gpgsign=false -c core.autocrlf=false)

# ------------------------------- the fake curl --------------------------------------------------------
# Every request is logged as one line `METHOD URL ?QUERY ##BODY`; the first rule whose glob matches that
# line answers (unit-separator-delimited fields: glob, HTTP code, body, X-Next-Page value). Nothing
# matching answers 404 so a request the oracle did not foresee shows up as a failure, not a hang.
STUB_BIN="$WORK_DIR/stub-bin"
mkdir -p "$STUB_BIN"
cat > "$STUB_BIN/curl" <<'STUB'
#!/bin/sh
printf 'CURL_ARGV %s\n' "$*" >> "$FAKE_LOG.argv"
CFG=""
OUT=""; HDR=""; WFMT=""; METHOD=""; URL=""; QUERY=""; BODYIN=""; FAIL=0; STDINCFG=0
while [ $# -gt 0 ]; do
  case "$1" in
    -K) if [ "$2" = "-" ]; then STDINCFG=1; else CFG="$(cat "$2")"; fi; shift 2 ;;
    -o) OUT="$2"; shift 2 ;;
    -D) HDR="$2"; shift 2 ;;
    -w) WFMT="$2"; shift 2 ;;
    -X) METHOD="$2"; shift 2 ;;
    --max-time) shift 2 ;;
    -G|--get) shift ;;
    --fail) FAIL=1; shift ;;
    --data-urlencode) QUERY="${QUERY:+$QUERY&}$2"; shift 2 ;;
    --data-binary)
      case "$2" in
        @-) BODYIN="$(cat)" ;;
        @*) BODYIN="$(cat "${2#@}")" ;;
        *) BODYIN="$2" ;;
      esac
      shift 2 ;;
    -*) shift ;;
    *) URL="$1"; shift ;;
  esac
done
[ "$STDINCFG" -eq 0 ] || CFG="$(cat)"
if [ -z "$METHOD" ]; then
  if [ -n "$BODYIN" ]; then METHOD=POST; else METHOD=GET; fi
fi
KEY="$METHOD $URL ?$QUERY ##$(printf '%s' "$BODYIN" | tr '\n' ' ')"
printf '%s\n' "$KEY" >> "$FAKE_LOG"
SEP="$(printf '\037')"
CODE=404; BODY='{"message":"unmatched"}'; NEXT=""; N=0; USED=0
while IFS="$SEP" read -r PAT RCODE RBODY RNEXT RONCE; do
  N=$((N + 1))
  [ -n "$PAT" ] || continue
  case "$KEY" in
    $PAT) CODE="$RCODE"; BODY="$RBODY"; NEXT="$RNEXT"; [ -z "$RONCE" ] || USED="$N"; break ;;
  esac
done < "$FAKE_RULES"
if [ "$USED" != 0 ]; then
  awk -v n="$USED" 'NR != n' "$FAKE_RULES" > "$FAKE_RULES.tmp" && mv "$FAKE_RULES.tmp" "$FAKE_RULES"
fi
# @BRANCH@: the branches API, answered from the consumer's fake remote
if [ "$BODY" = "@BRANCH@" ]; then
  B="$(printf '%s' "${URL##*/}" | sed 's#%2F#/#g')"
  if SHA="$("$FAKE_REAL_GIT" --git-dir="$FAKE_REMOTE" rev-parse --verify --quiet "refs/heads/$B")"; then
    BODY="{\"name\":\"$B\",\"commit\":{\"id\":\"$SHA\"}}"
  else
    CODE=404; BODY='{"message":"404 Branch Not Found"}'
  fi
fi
if [ -n "${FAKE_EXPECT_TOKEN:-}" ]; then
  case "$CFG" in
    *"PRIVATE-TOKEN: $FAKE_EXPECT_TOKEN\""*) printf 'CURL_AUTHED\n' >> "$FAKE_LOG" ;;
    *) CODE=401; BODY='{"message":"401 Unauthorized"}' ;;
  esac
fi
if [ -n "$HDR" ]; then printf 'HTTP/1.1 %s\r\nX-Next-Page: %s\r\n\r\n' "$CODE" "$NEXT" > "$HDR"; fi
if [ -n "$OUT" ]; then printf '%s' "$BODY" > "$OUT"; else printf '%s' "$BODY"; fi
case "$WFMT" in *http_code*) printf '%s' "$CODE" ;; esac
if [ "$FAIL" -eq 1 ] && [ "$CODE" -ge 400 ]; then exit 22; fi
exit 0
STUB
chmod +x "$STUB_BIN/curl"

FAKE_LOG="$WORK_DIR/curl.log"
FAKE_RULES="$WORK_DIR/rules.txt"
export FAKE_LOG FAKE_RULES
rules_reset() { : > "$FAKE_RULES"; : > "$FAKE_LOG"; : > "$FAKE_LOG.argv"; }
# rule <glob> <http code> <body> [x-next-page]
rule() { printf '%s\037%s\037%s\037%s\n' "$1" "$2" "$3" "${4:-}" >> "$FAKE_RULES"; }
# rule_once <glob> <http code> <body>: answers one request, then is gone
rule_once() { printf '%s\037%s\037%s\037\037once\n' "$1" "$2" "$3" >> "$FAKE_RULES"; }
log_text() { cat "$FAKE_LOG"; }
posts() { grep -c '^POST ' "$FAKE_LOG" || true; }

with_stubs() { PATH="$STUB_BIN:$PATH" "$@"; }

# ================================ Part A - provision-tracker.sh ===========================================
rules_reset
RC=0
OUT="$(with_stubs env -u GITLAB_TOKEN bash "$TRACKER" --project 7 --host https://gitlab.example.invalid --dry-run 2>&1)" || RC=$?
assert_eq "VEN-PROV-1 dry run without a token: exit" "0" "$RC"
LABEL_NAMES="$(printf '%s\n' "$OUT" | sed -n 's/^CREATE : \([^ ]*\) .*/\1/p')"
LABEL_COUNT="$(printf '%s\n' "$LABEL_NAMES" | grep -c . || true)"
[ "$LABEL_COUNT" -gt 10 ] || fail "VEN-PROV-1 the taxonomy is listed" "only $LABEL_COUNT label(s) in: $OUT"
assert_has "VEN-PROV-1 dry run without a token says it wrote nothing" "$OUT" "No write call was made"
assert_eq "VEN-PROV-1 dry run without a token: no request at all" "" "$(log_text)"
assert_eq "VEN-PROV-1 module::* labels are not provisioned" "0" "$(count_in "$LABEL_NAMES" "module::")"
assert_eq "VEN-PROV-1 repo::* labels are not provisioned" "0" "$(count_in "$LABEL_NAMES" "repo::")"
assert_has "VEN-PROV-1 the lifecycle statuses are in the taxonomy" "$LABEL_NAMES" "status::impl"
assert_has "MCP-POL-9 the kind::change label is in the taxonomy" "$LABEL_NAMES" "kind::change"

# two labels already exist: only the others are created
rules_reset
rule 'GET */api/v4/projects/7/labels?per_page=100&page=1*' 200 '[{"id":1,"name":"kind::chore"},{"id":2,"name":"status::impl"}]'
rule 'POST */api/v4/projects/7/labels ?*' 201 '{"id":99}'
RC=0
OUT="$(GITLAB_TOKEN=tok-a with_stubs bash "$TRACKER" --project 7 --host https://gitlab.example.invalid 2>&1)" || RC=$?
assert_eq "VEN-PROV-1 a run with two labels present: exit" "0" "$RC"
assert_eq "VEN-PROV-1 only the absent labels are created" "$((LABEL_COUNT - 2))" "$(posts)"
assert_eq "VEN-PROV-1 an existing label is never re-created" "0" "$(grep -c 'POST .*name=kind::chore&' "$FAKE_LOG" || true)"
assert_eq "VEN-PROV-1 nothing is edited or deleted" "0" "$(grep -c '^\(PUT\|PATCH\|DELETE\) ' "$FAKE_LOG" || true)"
assert_has "VEN-PROV-1 the summary counts the present ones" "$OUT" "2 already present"

# everything exists: a re-run is a no-op
ALL_EXISTING="[$(printf '%s\n' "$LABEL_NAMES" | sed 's/.*/{"name":"&"}/' | paste -sd, -)]"
rules_reset
rule 'GET */api/v4/projects/7/labels?per_page=100&page=1*' 200 "$ALL_EXISTING"
RC=0
OUT="$(GITLAB_TOKEN=tok-a with_stubs bash "$TRACKER" --project 7 --host https://gitlab.example.invalid 2>&1)" || RC=$?
assert_eq "VEN-PROV-1 a re-run on a provisioned project: exit" "0" "$RC"
assert_eq "VEN-PROV-1 a re-run writes nothing" "0" "$(posts)"
assert_has "VEN-PROV-1 a re-run says so" "$OUT" "0 label(s) created"

# --dry-run with a token queries, prints the real delta, writes nothing
rules_reset
rule 'GET */api/v4/projects/7/labels?per_page=100&page=1*' 200 '[{"id":1,"name":"kind::chore"}]'
RC=0
OUT="$(GITLAB_TOKEN=tok-a with_stubs bash "$TRACKER" --project 7 --host https://gitlab.example.invalid --dry-run 2>&1)" || RC=$?
assert_eq "VEN-PROV-1 dry run with a token: exit" "0" "$RC"
assert_eq "VEN-PROV-1 dry run with a token: no write call" "0" "$(posts)"
assert_has "VEN-PROV-1 dry run with a token: the present label is reported as existing" "$OUT" "exists : kind::chore"
assert_lacks "VEN-PROV-1 dry run with a token: the present label is not planned" "$OUT" "CREATE : kind::chore "
assert_has "VEN-PROV-1 dry run with a token: an absent label is planned" "$OUT" "CREATE : kind::feature "

# ================================ Part B - provision-identities.sh ========================================
make_identity_repo() { # <name> <gitignore: yes|no> -> $D with .claude/project_params.md
  D="$WORK_DIR/$1"
  rm -rf "$D"; mkdir -p "$D/.claude"
  git init -q -b main "$D"
  [ "$2" = yes ] && printf '/.claude/secrets/\n' > "$D/.gitignore"
  cat > "$D/.claude/project_params.md" <<'PARAMS'
## 6. Something

irrelevant

## 7. Agent identities

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `kekrop-coder` | `coder@example.invalid` | `.claude/secrets/gitlab/coder.pat` |
| QA | `kekrop-qa` | `qa@example.invalid` | `.claude/secrets/gitlab/qa.pat` |
| Runner | `<username>` | `<email>` | `.claude/secrets/gitlab/runner.pat` |

**Architect** identity: `kekrop-architect`, `architect@example.invalid`, `.claude/secrets/gitlab/architect.pat`.

## 8. Next section

irrelevant
PARAMS
}
identity_rules() {
  rules_reset
  rule 'GET */api/v4/user ?*' 200 '{"id":1,"username":"root","is_admin":true}'
  rule 'GET */api/v4/users ?username=kekrop-coder*' 200 '[{"id":501,"username":"kekrop-coder"}]'
  rule 'GET */api/v4/users ?username=kekrop-qa*' 200 '[{"id":503,"username":"kekrop-qa"}]'
  rule 'GET */api/v4/users ?username=kekrop-architect*' 200 '[{"id":502,"username":"kekrop-architect"}]'
  rule 'GET */api/v4/projects/7/members/501 ?*' 404 '{"message":"404 Not found"}'
  rule 'GET */api/v4/projects/7/members/50* ?*' 200 '{"id":1}'
  rule 'POST */api/v4/projects/7/members ?*' 201 '{"id":1}'
  rule 'POST */api/v4/users/501/personal_access_tokens ?*' 201 '{"id":9,"token":"glpat-fresh-coder"}'
  rule 'POST */api/v4/users/503/personal_access_tokens ?*' 201 '{"id":10,"token":"glpat-fresh-qa"}'
}
make_identity_repo ident yes
mkdir -p "$D/.claude/secrets/gitlab"
printf 'existing-architect-token\n' > "$D/.claude/secrets/gitlab/architect.pat"
IDENT="$D"
identity_rules
RC=0
OUT="$(GITLAB_ADMIN_TOKEN=admin-tok with_stubs bash "$IDENTITIES" --project 7 --host https://gitlab.example.invalid --repo-root "$IDENT" 2>&1)" || RC=$?
# NOTE: the creation of a user that does not exist yet is deliberately NOT asserted: the script aborts silently
# at the lookup of such a user (see the handoff of Task #781). Only the legs that work are checked here.
assert_eq "identities: admin run: exit" "0" "$RC"
[ "$RC" -eq 0 ] || fail "identities: admin run output" "$OUT"
assert_eq "identities: an existing user is never created again" "0" "$(grep -c '^POST .*/api/v4/users ' "$FAKE_LOG" || true)"
assert_eq "identities: the membership is added where it is missing, at Developer level" "1" "$(grep -c '^POST .*/projects/7/members .*user_id=501&access_level=30' "$FAKE_LOG" || true)"
assert_eq "identities: no membership is added for a user who is already a member" "1" "$(grep -c '^POST .*/projects/7/members ' "$FAKE_LOG" || true)"
assert_eq "identities: a user whose .pat file is missing gets a fresh token written to it" "glpat-fresh-coder" "$(cat "$IDENT/.claude/secrets/gitlab/coder.pat")"
assert_eq "identities: a second user with a missing .pat file gets its own token" "glpat-fresh-qa" "$(cat "$IDENT/.claude/secrets/gitlab/qa.pat")"
assert_eq "identities: a user whose .pat exists is left untouched" "existing-architect-token" "$(cat "$IDENT/.claude/secrets/gitlab/architect.pat")"
assert_eq "identities: no token is minted for that user" "0" "$(grep -c 'users/502/personal_access_tokens' "$FAKE_LOG" || true)"
assert_eq "identities: the token scopes are api and write_repository" "2" "$(grep -c '^POST .*personal_access_tokens .*scopes\[\]=api&scopes\[\]=write_repository' "$FAKE_LOG" || true)"
assert_has "identities: an unfilled row is skipped, not guessed" "$OUT" "SKIP   : Runner"
assert_lacks "identities: no token ever reaches the output" "$OUT" "glpat-fresh"
# a dry run reads and plans but writes nothing
make_identity_repo ident-dry yes
identity_rules
RC=0
OUT="$(GITLAB_ADMIN_TOKEN=admin-tok with_stubs bash "$IDENTITIES" --project 7 --host https://gitlab.example.invalid --repo-root "$D" --dry-run 2>&1)" || RC=$?
assert_eq "identities dry run: exit" "0" "$RC"
assert_eq "identities dry run: no write call" "0" "$(posts)"
assert_has "identities dry run: the plan names the membership to add" "$OUT" "PLAN   : Coder — would add 'kekrop-coder' as a project member (Developer, 30)"
[ ! -e "$D/.claude/secrets/gitlab/coder.pat" ] || fail "identities dry run: no .pat file written" "coder.pat exists"
# the git-ignore refusal comes before the first token is written
make_identity_repo ident-open no
identity_rules
RC=0
OUT="$(GITLAB_ADMIN_TOKEN=admin-tok with_stubs bash "$IDENTITIES" --project 7 --host https://gitlab.example.invalid --repo-root "$D" 2>&1)" || RC=$?
assert_eq "identities: secrets not git-ignored: refused" "1" "$RC"
assert_has "identities: secrets not git-ignored: message" "$OUT" "is NOT git-ignored"
assert_eq "identities: secrets not git-ignored: no write call" "0" "$(posts)"
[ ! -e "$D/.claude/secrets" ] || fail "identities: secrets not git-ignored: nothing written" ".claude/secrets exists"

# VEN-PROV-3: without a genuine administrator token the recipe is printed instead of failing
make_identity_repo ident-noadmin yes
identity_rules
RC=0
OUT="$(with_stubs env -u GITLAB_ADMIN_TOKEN bash "$IDENTITIES" --project 7 --host https://gitlab.example.invalid --repo-root "$D" 2>&1)" || RC=$?
assert_eq "VEN-PROV-3 no token: exit 0" "0" "$RC"
assert_has "VEN-PROV-3 no token: the recipe is printed" "$OUT" "printing the manual recipe instead"
assert_has "VEN-PROV-3 no token: the recipe names an identity" "$OUT" "Username:  kekrop-coder"
assert_eq "VEN-PROV-3 no token: no request at all" "" "$(log_text)"
identity_rules
# the not-admin answer must win over the admin rule identity_rules wrote: put it first
{ printf '%s\037%s\037%s\037%s\n' 'GET */api/v4/user ?*' 200 '{"id":3,"username":"dev","is_admin":false}' ''; cat "$FAKE_RULES"; } > "$FAKE_RULES.new" && mv "$FAKE_RULES.new" "$FAKE_RULES"
RC=0
OUT="$(GITLAB_ADMIN_TOKEN=dev-tok with_stubs bash "$IDENTITIES" --project 7 --host https://gitlab.example.invalid --repo-root "$D" 2>&1)" || RC=$?
assert_eq "VEN-PROV-3 a token that is not an administrator's: exit 0" "0" "$RC"
assert_has "VEN-PROV-3 a token that is not an administrator's: said so" "$OUT" "is not an instance-administrator token"
assert_has "VEN-PROV-3 a token that is not an administrator's: the recipe follows" "$OUT" "printing the manual recipe instead"
assert_eq "VEN-PROV-3 a token that is not an administrator's: no write call" "0" "$(posts)"

# ================================ Part C - milestone-reconcile.sh =========================================
R="$WORK_DIR/reconcile-repo"
mkdir -p "$R"
git init -q -b main "$R"
git -C "$R" "${GIT_ID[@]}" commit -q --allow-empty -m "A before the previous tag"
git -C "$R" tag v1.0.0
for n in 1 2 3 4; do git -C "$R" "${GIT_ID[@]}" commit -q --allow-empty -m "C$n"; eval "C$n=\"\$(git -C \"$R\" rev-parse HEAD)\""; done
git -C "$R" tag v1.1.0
A_SHA="$(git -C "$R" rev-parse v1.0.0)"
DEAD_SHA="deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
mr() { # <iid> <branch> <merge sha|null> <squash sha|null> [description]
  local m s
  if [ "$3" = null ]; then m=null; else m="\"$3\""; fi
  if [ "$4" = null ]; then s=null; else s="\"$4\""; fi
  printf '{"iid":%s,"source_branch":"%s","merge_commit_sha":%s,"squash_commit_sha":%s,"description":"%s"}' "$1" "$2" "$m" "$s" "${5:-no description}"
}
GQL='POST */api/graphql ?*'
reconcile_rules_base() { # <milestone nodes page 1 json> [page 2 json: omitted = single page]
  rules_reset
  rule "$GQL##*milestones(title*" 200 '{"data":{"project":{"milestones":{"nodes":[{"id":"gid://gitlab/Milestone/5"}]}}}}'
  if [ -n "${2:-}" ]; then
    rule "$GQL##*after*CUR1*" 200 "{\"data\":{\"project\":{\"issues\":{\"pageInfo\":{\"hasNextPage\":false,\"endCursor\":null},\"nodes\":$2}}}}"
    rule "$GQL##*issues(milestoneTitle*" 200 "{\"data\":{\"project\":{\"issues\":{\"pageInfo\":{\"hasNextPage\":true,\"endCursor\":\"CUR1\"},\"nodes\":$1}}}}"
  else
    rule "$GQL##*issues(milestoneTitle*" 200 "{\"data\":{\"project\":{\"issues\":{\"pageInfo\":{\"hasNextPage\":false,\"endCursor\":null},\"nodes\":$1}}}}"
  fi
  rule 'GET */api/v4/projects/grp%2Fproj ?*' 200 '{"id":1,"default_branch":"main"}'
}
run_reconcile() { # [extra args...] -> OUT, RC
  RC=0
  OUT="$(GITLAB_TOKEN=tok-r with_stubs sh "$RECONCILE" --host http://gitlab.example.invalid --project grp/proj \
    --milestone v1.1.0 --previous-tag v1.0.0 --release-ref main --repo "$R" "$@" 2>&1)" || RC=$?
}
# section <output> <header words> -> the body of the "== <header words> ..." section of the reconcile report
section() { printf '%s
' "$1" | awk -v h="== $2" 'index($0, h) == 1 { s = 1; next } /^== / { s = 0 } s && NF'; }
MAIN_P1='GET */merge_requests ?*target_branch=main&per_page=100&page=1 ##*'
MAIN_P2='GET */merge_requests ?*target_branch=main&per_page=100&page=2 ##*'
REL_P1='GET */merge_requests ?*target_branch=chore/release-v1.1.0&per_page=100&page=1 ##*'

# run P1: two pages of merged MRs, every bucket, an unattributable one -> exit 1
reconcile_rules_base '[{"iid":"10"}]' '[{"iid":"11"}]'
rule "$MAIN_P1" 200 "[$(mr 90 task/10-feature "$C1" null),$(mr 91 task/11-fix "$DEAD_SHA" "$C2"),$(mr 92 chore/release-v1.1.0 "$C3" null)]" 2
rule "$MAIN_P2" 200 "[$(mr 93 feature/other "$C4" null 'mentions #999'),$(mr 94 task/12-old "$A_SHA" null),$(mr 95 task/13-nosha null null)]"
rule "$REL_P1" 200 '[]'
run_reconcile
LOG_P1="$(log_text)"
assert_eq "VEN-PROV-4 an unattributable MR keeps the run red" "1" "$RC"
assert_has "VEN-PROV-4 the run names the reconciliation as failed" "$OUT" "is not reconciled against git truth"
assert_eq "VEN-PROV-7 both attributed Tasks (merge commit and squash commit) match the milestone: nothing merged-but-unmilestoned" "  (none)" "$(section "$OUT" "merged but unmilestoned")"
assert_eq "VEN-PROV-4 no milestoned Task is missing a landing commit" "  (none)" "$(section "$OUT" "milestoned but not merged")"
assert_has "VEN-PROV-7 the release-branch MR on the exclude pattern is counted as excluded" "$OUT" "1 MR(s) in v1.0.0..main matching --exclude-branch-regex"
assert_has "VEN-PROV-7 ... and listed" "$OUT" "!92 (branch: chore/release-v1.1.0, target: main)"
assert_has "VEN-PROV-7 a branch matching neither regex is unattributable" "$OUT" "!93 (branch: feature/other, target: main): matches neither --task-branch-regex nor --exclude-branch-regex"
assert_has "VEN-PROV-7 an MR with no landing commit is unattributable, never dropped" "$OUT" "!95 (branch: task/13-nosha, target: main): no merge_commit_sha or squash_commit_sha recorded"
assert_lacks "VEN-PROV-7 an MR landed before the previous tag is out of range everywhere" "$OUT" "!94"
assert_lacks "VEN-PROV-7 a number in a description is never used for attribution" "$OUT" "#999"
assert_lacks "VEN-PROV-6 the squash commit wins over a merge commit that does not exist (iid 11 is in range)" "$OUT" "!91"
assert_has "VEN-PROV-6 the second page was fetched (iid 93 is only there)" "$LOG_P1" "page=2"
assert_has "VEN-PROV-6 the default branch is read from the project when --target-branch is absent" "$LOG_P1" "GET http://gitlab.example.invalid/api/v4/projects/grp%2Fproj ?"
assert_has "VEN-PROV-6 the release branch is enumerated as a second target" "$LOG_P1" "target_branch=chore/release-v1.1.0"
assert_has "VEN-PROV-5 the milestone's Tasks are read over GraphQL" "$LOG_P1" "POST http://gitlab.example.invalid/api/graphql"
assert_eq "VEN-PROV-5 the REST milestone-issues endpoint is never used" "0" "$(grep -v 'api/graphql' "$FAKE_LOG" | grep -c '/milestones' || true)"
assert_eq "VEN-PROV-5 both GraphQL pages were fetched (the second carries the cursor)" "1" "$(grep -c 'after.*CUR1' "$FAKE_LOG" || true)"

# run P2: only consistent MRs (one of them targeting the release branch) -> exit 0
reconcile_rules_base '[{"iid":"10"},{"iid":"11"},{"iid":"14"}]'
rule "$MAIN_P1" 200 "[$(mr 90 task/10-feature "$C1" null),$(mr 91 task/11-fix "$DEAD_SHA" "$C2"),$(mr 92 chore/release-v1.1.0 "$C3" null),$(mr 94 task/12-old "$A_SHA" null)]"
rule "$REL_P1" 200 "[$(mr 96 task/14-release-fix "$C4" null)]"
run_reconcile
assert_eq "VEN-PROV-4 every list empty: exit 0" "0" "$RC"
assert_has "VEN-PROV-4 every list empty: the OK line" "$OUT" "OK: milestone 'v1.1.0' matches git truth exactly for v1.0.0..main"
assert_has "VEN-PROV-6 a release-branch fix counts as landed (iid 14 matched the milestone)" "$OUT" "target branches: 'main', 'chore/release-v1.1.0'"

# run P3: merged but not milestoned -> exit 1, named; --target-branch skips the project read, an empty --release-branch skips the second enumeration
reconcile_rules_base '[{"iid":"10"}]'
rule "$MAIN_P1" 200 "[$(mr 90 task/10-feature "$C1" null),$(mr 91 task/11-fix "$DEAD_SHA" "$C2")]"
run_reconcile --target-branch main --release-branch ""
assert_eq "VEN-PROV-4 a merged Task without the milestone: exit 1" "1" "$RC"
assert_has "VEN-PROV-4 ... listed under merged but unmilestoned" "$(printf '%s\n' "$OUT" | awk '/^== merged but unmilestoned/ { s = 1; next } /^==/ { s = 0 } s')" "#11"
assert_has "VEN-PROV-6 an empty --release-branch skips the second enumeration" "$OUT" "--release-branch is explicitly empty"
assert_eq "VEN-PROV-6 and the project is not read when --target-branch is given" "0" "$(grep -c '^GET [^ ]*/api/v4/projects/grp%2Fproj ' "$FAKE_LOG" || true)"

# run P4: milestoned but not merged, no finalized report -> blocks; P5: a recorded no-change decision never blocks
NOTES_NO_REPORT='[]'
reconcile_rules_base '[{"iid":"10"},{"iid":"11"},{"iid":"13"}]'
rule "$MAIN_P1" 200 "[$(mr 90 task/10-feature "$C1" null),$(mr 91 task/11-fix "$DEAD_SHA" "$C2")]"
rule "$REL_P1" 200 '[]'
rule 'GET */issues/13/notes ?*' 200 "$NOTES_NO_REPORT"
run_reconcile
assert_eq "VEN-PROV-4 a milestoned Task with nothing merged and no report: exit 1" "1" "$RC"
assert_has "VEN-PROV-4 ... listed under milestoned but not merged" "$(printf '%s\n' "$OUT" | awk '/^== milestoned but not merged/ { s = 1; next } /^==/ { s = 0 } s')" "#13:"
NOTES_NO_CHANGE='[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":13,\"issue\":null,\"branch\":\"task/13-x\",\"mr\":375,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":{\"commits\":0,\"files_changed\":0,\"loc_added\":0,\"loc_removed\":0,\"modules\":[],\"tests_added\":0},\"draft\":false,\"outcome\":{\"value\":\"no-change\"}}\n```\n"}]'
reconcile_rules_base '[{"iid":"10"},{"iid":"11"},{"iid":"13"}]'
rule "$MAIN_P1" 200 "[$(mr 90 task/10-feature "$C1" null),$(mr 91 task/11-fix "$DEAD_SHA" "$C2")]"
rule "$REL_P1" 200 '[]'
rule 'GET */issues/13/notes ?*' 200 "$NOTES_NO_CHANGE"
run_reconcile
assert_eq "VEN-PROV-4 a recorded no-change decision never blocks: exit 0" "0" "$RC"
assert_has "VEN-PROV-4 ... and is reported in its own list" "$(printf '%s\n' "$OUT" | awk '/^== no-diff decisions/ { s = 1; next } /^==/ { s = 0 } s')" "#13:"

# VEN-PROV-5 / VEN-PROV-6: a 200 that is not the expected shape is an error, never an empty page
rules_reset
rule "$GQL##*milestones(title*" 200 '{"data":{"project":{"milestones":{"nodes":[{"id":"gid://gitlab/Milestone/5"}]}}}}'
rule "$GQL##*issues(milestoneTitle*" 200 '{"data":{"project":{"issues":{"nodes":[{"iid":"10"}]}}}}'
run_reconcile --target-branch main
assert_eq "VEN-PROV-5 a GraphQL page without hasNextPage: exit 1" "1" "$RC"
assert_has "VEN-PROV-5 ... names the missing field" "$OUT" "did not carry the expected 'hasNextPage' pagination field"
reconcile_rules_base '[{"iid":"10"}]'
rule "$MAIN_P1" 200 '{"message":"maintenance page"}'
run_reconcile --target-branch main
assert_eq "VEN-PROV-6 a merge-request page that is not a JSON array: exit 1" "1" "$RC"
assert_has "VEN-PROV-6 ... says it does not start with '['" "$OUT" "does not start with '['"

# ================================ Part D - tooling/sync-instructions.sh ===================================
# The scratch "agent-core": tooling/apply.sh (the real one) plus a stub bootstrap.sh that writes the manifest
# and one seeded file; tags v1.0.0 and v1.1.0 (with an adoption note), and noise tags the resolver must ignore.
AC="$WORK_DIR/ac-src"
mkdir -p "$AC/tooling" "$AC/core" "$AC/adoption"
cp "$APPLY" "$AC/tooling/apply.sh"
echo core-v1 > "$AC/core/a.md"
cat > "$AC/bootstrap.sh" <<'STUB'
#!/usr/bin/env bash
set -eu
target=""; layers=""; tag=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) target="$2" ;; --layers) layers="$2" ;; --tag) tag="$2" ;; --source-url) url="$2" ;; esac
  shift 2
done
mkdir -p "$target/.claude"
printf '# source: %s\n# tag: %s\n# layers: %s\n' "$url" "$tag" "$layers" > "$target/.claude/instructions.yml"
echo "vendored at $tag" > "$target/.claude/seed.txt"
STUB
git init -q -b main "$AC"
git -C "$AC" add -A
git -C "$AC" "${GIT_ID[@]}" commit -q -m v1.0.0
git -C "$AC" tag v1.0.0
echo core-v2 > "$AC/core/a.md"
echo "note text of v1.1.0" > "$AC/adoption/v1.1.0.md"
# A layer that exists only from v1.1.0 on: the sync must announce it as new (TLS-15).
mkdir -p "$AC/stack/xlayer"
echo x > "$AC/stack/xlayer/a.md"
git -C "$AC" add -A
git -C "$AC" "${GIT_ID[@]}" commit -q -m v1.1.0
git -C "$AC" tag v1.1.0
git -C "$AC" tag v1.1.0-rc1
git -C "$AC" tag nightly

cat > "$STUB_BIN/git" <<'STUB'
#!/bin/sh
# fake git: logs, redirects the network-shaped calls to the local scratch source, real git for the rest
printf 'GIT_ARGV %s\n' "$*" >> "$FAKE_LOG.argv"
while [ "${1:-}" = -c ]; do
  case "${3:-}" in -c|clone|ls-remote|push|fetch) shift 2 ;; *) break ;; esac
done
printf 'git %s\n' "$*" >> "$FAKE_LOG"
case "${1:-}" in clone|ls-remote|push|fetch) printf 'AUTH_%s %s\n' "$1" "$(cat "${AGENT_CORE_GIT_TOKEN_FILE:-/dev/null}" 2>/dev/null | grep . || echo none)" >> "$FAKE_LOG" ;; esac
# FAKE_OLD_GIT=1: a git before 2.38, which has no `merge-tree --write-tree`
if [ -n "${FAKE_OLD_GIT:-}" ]; then
  case " $* " in *" merge-tree --write-tree "*) printf 'OLD_GIT_REFUSED\n' >> "$FAKE_LOG"; exit 128 ;; esac
fi
case "$1" in
  clone)
    LAST=""; PREV=""
    for a in "$@"; do PREV="$LAST"; LAST="$a"; done
    printf 'CLONE_URL %s\n' "$PREV" >> "$FAKE_LOG"
    TAGARG=""
    while [ $# -gt 0 ]; do [ "$1" != "--branch" ] || TAGARG="$2"; shift; done
    exec "$FAKE_REAL_GIT" clone --quiet --depth 1 --branch "$TAGARG" "file://$FAKE_SRC" "$LAST" ;;
  ls-remote|push|fetch)
    case "$1" in
      push) printf 'PUSH %s\n' "$*" >> "$FAKE_LOG" ;;
      fetch) printf 'FETCH %s\n' "$*" >> "$FAKE_LOG" ;;
      *) case " $* " in *" --tags "*) printf 'LSREMOTE_TAGS %s\n' "$*" >> "$FAKE_LOG" ;; esac ;;
    esac
    case " $* " in *" --tags "*) exec "$FAKE_REAL_GIT" ls-remote --tags "file://$FAKE_SRC" ;; esac
    n=$#
    while [ "$n" -gt 0 ]; do
      a="$1"; shift
      case "$a" in */g/p.git) a="file://$FAKE_REMOTE" ;; esac
      set -- "$@" "$a"; n=$((n - 1))
    done
    exec "$FAKE_REAL_GIT" "$@" ;;
  *) exec "$FAKE_REAL_GIT" "$@" ;;
esac
STUB
chmod +x "$STUB_BIN/git"
export FAKE_REAL_GIT="$REAL_GIT" FAKE_SRC="$AC"

OWN_URL="https://gitlab.example.invalid/ac/instructions.git"
new_consumer() { # <name> <source url> -> $D
  D="$WORK_DIR/consumer-$1"
  rm -rf "$D"; mkdir -p "$D/.claude"
  git init -q -b main "$D"
  printf '# source: %s\n# tag: v1.0.0\n# layers: core,tooling\n' "$2" > "$D/.claude/instructions.yml"
  echo "vendored at v1.0.0" > "$D/.claude/seed.txt"
  git -C "$D" add -A
  git -C "$D" "${GIT_ID[@]}" commit -q -m seed
  # the consumer's own project on the fake GitLab, its default branch at the seed
  rm -rf "$D.git"
  git clone -q --bare "$D" "$D.git"
}
# api_rules [mr list json] [creation code] [creation body]: the branches API follows the fake remote
api_rules() {
  rule 'GET */projects/1/repository/branches/* ?*' 200 '@BRANCH@'
  rule 'GET */projects/1/merge_requests ?*' 200 "${1:-[]}"
  rule 'POST */projects/1/merge_requests ?*' "${2:-201}" "${3:-{\"iid\":5\}}"
}
remote_sha() { git --git-dir="$1.git" rev-parse --verify --quiet "refs/heads/$2" || true; }
# run_sync <consumer dir> [VAR=value ...] -> OUT, RC; the CI-shaped environment of the real entry points
run_sync() {
  local dir="$1"; shift
  : > "$FAKE_LOG"
  RC=0
  OUT="$(cd "$dir" && env -u AGENT_CORE_TAG -u AGENT_CORE_LAYERS -u AGENT_CORE_CI_SERVER_URL -u AGENT_CORE_SYNC_DRY_RUN \
    PATH="$STUB_BIN:$PATH" FAKE_REMOTE="$dir.git" \
    CI_SERVER_URL=https://gitlab.example.invalid CI_API_V4_URL=https://gitlab.example.invalid/api/v4 \
    CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
    GITLAB_USER_NAME="Pressed By" GITLAB_USER_EMAIL=presser@example.invalid \
    AGENT_CORE_SYNC_TOKEN=tok-SECRET-123 "$@" bash "$SYNC" 2>&1)" || RC=$?
}
manifest_line() { awk -v k="$2" '$0 ~ "^#[[:space:]]*" k ":" { sub(/^#[[:space:]]*[a-z]+:[[:space:]]*/, ""); print; exit }' "$1/.claude/instructions.yml"; }

# VEN-SYNC-7: no AGENT_CORE_TAG -> the latest release tag (noise tags ignored), the URL from the manifest
new_consumer latest "$OWN_URL"
rules_reset
run_sync "$D" AGENT_CORE_SYNC_DRY_RUN=1
assert_eq "VEN-SYNC-7 latest tag: exit" "0" "$RC"
[ "$RC" -eq 0 ] || fail "VEN-SYNC-7 latest tag output" "$OUT"
assert_has "VEN-SYNC-7 the tag is the latest vX.Y.Z of the manifest's source (no rc tag, no nightly)" "$OUT" "Tag: v1.1.0 (latest tag of $OWN_URL)"
assert_has "VEN-SYNC-7 the tags were listed with ls-remote --tags" "$(log_text)" "LSREMOTE_TAGS"
assert_has "VEN-SYNC-7 agent-core is cloned at that tag" "$(log_text)" "git clone --depth 1 --branch v1.1.0"
assert_eq "VEN-SYNC-7 the clone's own apply.sh vendored the tag (the manifest pin moved)" "v1.1.0" "$(manifest_line "$D" tag)"
assert_eq "VEN-SYNC-7 the manifest's source URL is the single pin, passed through unchanged" "$OWN_URL" "$(manifest_line "$D" source)"
assert_eq "VEN-SYNC-7 the layer set is the manifest's when none is given" "core,tooling" "$(manifest_line "$D" layers)"
assert_eq "VEN-SYNC-7 the sync is one commit on the bump branch" "chore/agent-core-v1.1.0" "$(git -C "$D" symbolic-ref --short HEAD)"
new_consumer pinned "$OWN_URL"
run_sync "$D" AGENT_CORE_SYNC_DRY_RUN=1 AGENT_CORE_TAG=v1.1.0
assert_has "VEN-SYNC-7 the AGENT_CORE_TAG variable wins, no tag listing" "$OUT" "Tag: v1.1.0 (from the AGENT_CORE_TAG pipeline variable)"
assert_eq "VEN-SYNC-7 an explicit tag lists no tags" "0" "$(grep -c '^LSREMOTE_TAGS' "$FAKE_LOG" || true)"

# VEN-SYNC-11: the token is required up front
new_consumer notoken "$OWN_URL"
BEFORE_NT="$(git -C "$D" rev-parse HEAD)"
run_sync "$D" AGENT_CORE_SYNC_TOKEN= AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-11 no token: exit" "1" "$RC"
assert_has "VEN-SYNC-11 no token: message" "$OUT" "AGENT_CORE_SYNC_TOKEN is not set"
assert_eq "VEN-SYNC-11 no token: nothing cloned, nothing pushed" "0" "$(grep -c '^\(CLONE_URL\|PUSH\|FETCH\)' "$FAKE_LOG" || true)"
assert_eq "VEN-SYNC-11 no token: the working copy is untouched" "$BEFORE_NT" "$(git -C "$D" rev-parse HEAD)"

# VEN-SYNC-11 / VEN-SYNC-12: which clone URL carries the token, which host an override retargets
new_consumer samehost "$OWN_URL"
run_sync "$D" AGENT_CORE_SYNC_DRY_RUN=1 AGENT_CORE_TAG=v1.1.0
assert_has "VEN-SYNC-11 a source on the consumer's own host is cloned from a URL without the token" "$(log_text)" "CLONE_URL https://oauth2@gitlab.example.invalid/ac/instructions.git"
assert_has "VEN-SYNC-11 ... and with the token" "$(log_text)" "AUTH_clone tok-SECRET-123"
FOREIGN_URL="https://public.example.invalid/ac/instructions.git"
new_consumer foreign "$FOREIGN_URL"
run_sync "$D" AGENT_CORE_SYNC_DRY_RUN=1 AGENT_CORE_TAG=v1.1.0
assert_has "VEN-SYNC-11 a foreign source is cloned anonymously" "$(log_text)" "CLONE_URL $FOREIGN_URL"
assert_eq "VEN-SYNC-11 the token is nowhere in the log of a foreign-source run" "0" "$(grep -c 'tok-SECRET' "$FAKE_LOG" || true)"
new_consumer override-same "$OWN_URL"
run_sync "$D" AGENT_CORE_SYNC_DRY_RUN=1 AGENT_CORE_TAG=v1.1.0 AGENT_CORE_CI_SERVER_URL=http://gitlab:8929
assert_has "VEN-SYNC-12 the override says so" "$OUT" "AGENT_CORE_CI_SERVER_URL is set — rewriting network endpoints to http://gitlab:8929"
assert_has "VEN-SYNC-12 a source on the consumer's own host is retargeted, path kept" "$(log_text)" "CLONE_URL http://oauth2@gitlab:8929/ac/instructions.git"
assert_has "VEN-SYNC-12 ... token kept" "$(log_text)" "AUTH_clone tok-SECRET-123"
assert_eq "VEN-SYNC-12 the manifest keeps the real-world URL, not the alias" "$OWN_URL" "$(manifest_line "$D" source)"
new_consumer override-foreign "$FOREIGN_URL"
run_sync "$D" AGENT_CORE_SYNC_DRY_RUN=1 AGENT_CORE_TAG=v1.1.0 AGENT_CORE_CI_SERVER_URL=http://gitlab:8929
assert_has "VEN-SYNC-12 a foreign source is not retargeted" "$(log_text)" "CLONE_URL $FOREIGN_URL"
new_consumer override-bad "$OWN_URL"
run_sync "$D" AGENT_CORE_SYNC_DRY_RUN=1 AGENT_CORE_TAG=v1.1.0 AGENT_CORE_CI_SERVER_URL=ftp://gitlab:21
assert_eq "VEN-SYNC-12 a value that is not an http(s) base: exit" "1" "$RC"
assert_has "VEN-SYNC-12 a value that is not an http(s) base: message" "$OUT" "AGENT_CORE_CI_SERVER_URL must be a bare scheme://host[:port] base (http/https only)"

# VEN-SYNC-9 / VEN-SYNC-12: the real path - push the branch, open one bump merge request, retargeted by the override
new_consumer press "$OWN_URL"
rules_reset
api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0 AGENT_CORE_CI_SERVER_URL=http://gitlab:8929
assert_eq "VEN-SYNC-9 a new bump: exit" "0" "$RC"
[ "$RC" -eq 0 ] || fail "VEN-SYNC-9 a new bump output" "$OUT"
LOG_PRESS="$(log_text)"
# the real bootstrap.sh names all it writes, so nothing of it is taken for someone else's and left out
assert_lacks "VEN-SYNC-26 nothing the vendoring wrote is left uncommitted" "$OUT" "Left as they are and not committed"
assert_eq "VEN-SYNC-26 the working tree is clean after the sync" "" "$(git -C "$D" status --porcelain --untracked-files=all)"
assert_has "VEN-SYNC-12 the branch is pushed to the consumer's own project at the in-network alias" "$LOG_PRESS" "PUSH push http://oauth2@gitlab:8929/g/p.git refs/heads/chore/agent-core-v1.1.0:refs/heads/chore/agent-core-v1.1.0"
assert_has "VEN-SYNC-12 the merge request API base is retargeted, path kept" "$LOG_PRESS" "GET http://gitlab:8929/api/v4/projects/1/merge_requests ?source_branch=chore/agent-core-v1.1.0&state=opened"
assert_has "VEN-SYNC-9 an existing open MR for the branch is looked up first" "$LOG_PRESS" "state=opened"
assert_eq "VEN-SYNC-9 exactly one merge request is opened" "1" "$(grep -c '^POST http://gitlab:8929/api/v4/projects/1/merge_requests' "$FAKE_LOG" || true)"
assert_has "VEN-SYNC-9 it is opened from the bump branch to the default branch" "$LOG_PRESS" '"source_branch":"chore/agent-core-v1.1.0","target_branch":"main"'
assert_has "VEN-SYNC-9 the run says it opened it" "$OUT" "Opened bump-MR: chore/agent-core-v1.1.0 -> main"
# VEN-SYNC-10 / VEN-SYNC-13. What reaches the MR description: one link per in-range adoption note at its own tag, never the note text; and
# the commit is attributed to whoever pressed the button, with nothing written to the git config.
assert_has "VEN-SYNC-10 the MR description carries the adoption section heading" "$LOG_PRESS" "## Adoption notes for this sync"
assert_has "VEN-SYNC-10 the MR description links the note at its own tag" "$LOG_PRESS" "/-/blob/v1.1.0/adoption/v1.1.0.md"
# TLS-15: a layer that exists at the target tag, not at the previous pin and not in `# layers:` is printed between
# the new-layer markers and put into the MR description.
assert_has "TLS-15 the new layer is announced between its markers" "$OUT" "=== agent-core new layers ==="
assert_has "TLS-15 the new layer block names the layer" "$OUT" "New layer -- stack/xlayer"
assert_has "TLS-15 the new layer block closes" "$OUT" "=== end agent-core new layers ==="
assert_has "TLS-15 the MR description carries the new-layer section" "$LOG_PRESS" "## New layers available in this sync"
assert_has "TLS-15 the MR description names the layer" "$LOG_PRESS" "New layer -- stack/xlayer"
POST_LINES="$(grep '^POST ' "$FAKE_LOG" || true)"
assert_eq "VEN-SYNC-10 the MR description never carries the note text" "0" "$(count_in "$POST_LINES" 'note text of v1.1.0')"
assert_eq "VEN-SYNC-13 the sync commit is attributed to the user who pressed the button" "Pressed By <presser@example.invalid>" "$(git -C "$D" log -1 --format='%an <%ae>')"
assert_eq "VEN-SYNC-13 no identity was written to the repository's git config" "" "$(git -C "$D" config --local --get user.name || true)"
assert_has "VEN-SYNC-20 the pushed branch is asked for before the merge request" "$LOG_PRESS" "GET http://gitlab:8929/api/v4/projects/1/repository/branches/chore%2Fagent-core-v1.1.0"
assert_eq "VEN-SYNC-20 ... first of all requests" "repository/branches" "$(grep -m1 -o '^GET http[^ ]*' "$FAKE_LOG" | grep -o 'repository/branches' || true)"

# VEN-SYNC-9 guard: once the default branch has the sync, a re-run (from a stale local main) says up to date
PRESS="$D"
git -C "$PRESS" push -q "file://$PRESS.git" chore/agent-core-v1.1.0:main
git -C "$PRESS" checkout -q main
rules_reset
api_rules
run_sync "$PRESS" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-9 the default branch has the sync: exit 0" "0" "$RC"
assert_has "VEN-SYNC-9 the existing remote branch is fetched first" "$(log_text)" "FETCH fetch --quiet https://oauth2@gitlab.example.invalid/g/p.git refs/heads/chore/agent-core-v1.1.0"
assert_has "VEN-SYNC-25 a merged bump branch is finished, not continued" "$OUT" "chore/agent-core-v1.1.0 is finished"
assert_has "VEN-SYNC-15 an explicit up-to-date ending" "$OUT" "Already up to date with agent-core@v1.1.0"
assert_eq "VEN-SYNC-9 up to date: nothing pushed, no request made" "0" "$(grep -c '^\(PUSH\|POST\|GET http\)' "$FAKE_LOG" || true)"
assert_lacks "VEN-SYNC-22 nothing to merge: no notes block" "$OUT" "=== agent-core adoption notes ==="

# VEN-SYNC-9 on a git without `merge-tree --write-tree`: the same two endings through merge-base
rules_reset
api_rules
run_sync "$PRESS" AGENT_CORE_TAG=v1.1.0 FAKE_OLD_GIT=1
assert_eq "VEN-SYNC-9 old git, the default branch has the sync: exit 0" "0" "$RC"
assert_has "VEN-SYNC-9 old git: the fallback was taken" "$(log_text)" "OLD_GIT_REFUSED"
assert_has "VEN-SYNC-9 old git: up to date" "$OUT" "Already up to date with agent-core@v1.1.0"
assert_eq "VEN-SYNC-9 old git, up to date: nothing pushed or created" "0" "$(grep -c '^\(PUSH\|POST\)' "$FAKE_LOG" || true)"
new_consumer oldgit "$OWN_URL"
rules_reset
api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0 FAKE_OLD_GIT=1
assert_eq "VEN-SYNC-9 old git, the default branch lacks the sync: exit 0" "0" "$RC"
assert_eq "VEN-SYNC-9 old git, sync lacking: exactly one merge request" "1" "$(posts)"

# VEN-SYNC-9: a diverged bump branch stops the run; the advice works while the branch is checked out
new_consumer diverged "$OWN_URL"
rules_reset
api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
git -C "$D" "${GIT_ID[@]}" commit -q --allow-empty -m theirs
git -C "$D" push -q "file://$D.git" HEAD:chore/agent-core-v1.1.0
git -C "$D" reset -q --hard HEAD~1
git -C "$D" "${GIT_ID[@]}" commit -q --allow-empty -m ours
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-9 diverged: exit" "1" "$RC"
assert_has "VEN-SYNC-9 diverged: the local-only commit is named" "$OUT" "$(git -C "$D" log -1 --format='%h %s' chore/agent-core-v1.1.0)"
assert_has "VEN-SYNC-9 diverged, on the branch: leave it, then rename it" "$OUT" "git switch main
         git branch -m chore/agent-core-v1.1.0 chore/agent-core-v1.1.0-saved"
assert_lacks "VEN-SYNC-9 diverged, on the branch: nothing is deleted" "$OUT" "git branch -D"
git -C "$D" checkout -q main
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_has "VEN-SYNC-9 diverged, off the branch: the rename command" "$OUT" "git branch -m chore/agent-core-v1.1.0 chore/agent-core-v1.1.0-saved"
assert_lacks "VEN-SYNC-9 diverged, off the branch: nothing is deleted" "$OUT" "git branch -D"
assert_lacks "VEN-SYNC-9 diverged, off the branch: no switch needed" "$OUT" "git switch"

# VEN-SYNC-9: an open MR already exists for the branch -> pushed, no second MR, the blocks still printed
new_consumer openmr "$OWN_URL"
rules_reset
api_rules '[{"iid":7}]'
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-9 an open MR exists: exit 0" "0" "$RC"
assert_has "VEN-SYNC-9 an open MR exists: creation skipped" "$OUT" "An open MR for chore/agent-core-v1.1.0 already exists — skipping MR creation"
assert_eq "VEN-SYNC-9 an open MR exists: no second one is opened" "0" "$(posts)"
assert_eq "VEN-SYNC-23 an open MR: the notes are printed, once" "1" "$(count_in "$OUT" '=== agent-core adoption notes ===')"
assert_eq "VEN-SYNC-23 an open MR: the new layers are printed, once" "1" "$(count_in "$OUT" '=== agent-core new layers ===')"

# VEN-SYNC-20: a 400 naming source_branch as not existing is tried again, one merge request results
NOT_EXIST='{"message":{"source_branch":["does not exist"]}}'
new_consumer retry "$OWN_URL"
rules_reset
rule_once 'POST */projects/1/merge_requests ?*' 400 "$NOT_EXIST"
api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-20 400 then 201: exit 0" "0" "$RC"
assert_eq "VEN-SYNC-20 400 then 201: two attempts" "2" "$(posts)"
assert_has "VEN-SYNC-20 400 then 201: opened" "$OUT" "Opened bump-MR"

# VEN-SYNC-20 / VEN-SYNC-21: the branch never appears -> non-zero within the bound, and the message
new_consumer never "$OWN_URL"
rules_reset
rule 'GET */projects/1/repository/branches/* ?*' 404 '{"message":"404 Branch Not Found"}'
STARTED=$SECONDS
run_sync "$D" AGENT_CORE_TAG=v1.1.0 AGENT_CORE_SYNC_BRANCH_WAIT_SECONDS=3
assert_eq "VEN-SYNC-20 never visible: exit" "1" "$RC"
[ $((SECONDS - STARTED)) -lt 40 ] || fail "VEN-SYNC-20 never visible: within the bound" "took $((SECONDS - STARTED)) s"
assert_has "VEN-SYNC-20 never visible: says the branch is pushed, no MR" "$OUT" "The branch is pushed, but no merge"
assert_has "VEN-SYNC-20 never visible: says a second run opens it" "$OUT" "the second run opens it"
assert_has "VEN-SYNC-21 never visible: the last answer is printed" "$OUT" "404 Branch Not Found"
assert_eq "VEN-SYNC-20 never visible: no merge request call" "0" "$(grep -c '/merge_requests' "$FAKE_LOG" || true)"
assert_eq "VEN-SYNC-23 never visible: the notes are printed all the same" "1" "$(count_in "$OUT" '=== agent-core adoption notes ===')"

# VEN-SYNC-21 / 24: another refusal is final at once, printed without the token (also traced); the second run
# opens the missing merge request, complete
new_consumer refused "$OWN_URL"
rules_reset
api_rules '[]' 400 '{"message":"Title is too long; you sent PRIVATE-TOKEN: tok-SECRET-123"}'
run_sync "$D" AGENT_CORE_TAG=v1.1.0 SHELLOPTS=xtrace
assert_eq "VEN-SYNC-20 another 400: final, one attempt" "1" "$(posts)"
assert_eq "VEN-SYNC-21 another 400: exit" "1" "$RC"
assert_has "VEN-SYNC-21 the status is printed" "$OUT" "HTTP 400"
assert_has "VEN-SYNC-21 the body is printed, the token masked" "$OUT" "Title is too long; you sent PRIVATE-TOKEN: ***"
assert_lacks "VEN-SYNC-21 no token in the output, traced or not" "$OUT" "tok-SECRET"
STDERR_ONLY="$(cd "$D" && env PATH="$STUB_BIN:$PATH" FAKE_REMOTE="$D.git" CI_SERVER_URL=https://gitlab.example.invalid \
  CI_API_V4_URL=https://gitlab.example.invalid/api/v4 CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
  AGENT_CORE_TAG=v1.1.0 AGENT_CORE_SYNC_TOKEN=tok-SECRET-123 bash "$SYNC" 2>&1 >/dev/null)" || true
assert_has "VEN-SYNC-21 the refusal goes to standard error" "$STDERR_ONLY" "Title is too long"
git -C "$D" checkout -q main
PUSHED="$(remote_sha "$D" chore/agent-core-v1.1.0)"
rules_reset
api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-24 second run: exit" "0" "$RC"
assert_eq "VEN-SYNC-24 second run: the merge request is created" "1" "$(posts)"
assert_eq "VEN-SYNC-24 second run: no new commit, no push" "0" "$(grep -c '^PUSH' "$FAKE_LOG" || true)"
assert_eq "VEN-SYNC-24 the remote branch is unchanged" "$PUSHED" "$(remote_sha "$D" chore/agent-core-v1.1.0)"
POST_LINES="$(grep '^POST ' "$FAKE_LOG" || true)"
assert_has "VEN-SYNC-22 the repaired MR links the adoption note" "$POST_LINES" "/-/blob/v1.1.0/adoption/v1.1.0.md"
assert_has "VEN-SYNC-23 the repaired MR carries the new layers" "$POST_LINES" "New layer -- stack/xlayer"
assert_eq "VEN-SYNC-23 the second run prints the notes, once" "1" "$(count_in "$OUT" '=== agent-core adoption notes ===')"
assert_eq "VEN-SYNC-23 the second run prints the new layers, once" "1" "$(count_in "$OUT" '=== agent-core new layers ===')"

# VEN-SYNC-24: a run that committed but did not push is repaired too; a person's commit on the branch stays
new_consumer unpushed "$OWN_URL"
rules_reset
api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
git --git-dir="$D.git" update-ref -d refs/heads/chore/agent-core-v1.1.0
git -C "$D" checkout -q main
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-24 unpushed commit: exit" "0" "$RC"
assert_eq "VEN-SYNC-24 unpushed commit: pushed" "$(git -C "$D" rev-parse chore/agent-core-v1.1.0)" "$(remote_sha "$D" chore/agent-core-v1.1.0)"
echo person > "$D/person.txt"
git -C "$D" add person.txt
git -C "$D" "${GIT_ID[@]}" commit -q -m person
git -C "$D" push -q "file://$D.git" HEAD:chore/agent-core-v1.1.0
PERSON="$(git -C "$D" rev-parse HEAD)"
git -C "$D" reset -q --hard HEAD~1
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-9 a person's commit, run from the stale bump branch: exit" "0" "$RC"
assert_eq "VEN-SYNC-9 ... continued from it" "$PERSON" "$(git -C "$D" rev-parse HEAD)"

# VEN-SYNC-21: a refused lookup of the merge request is final at once
new_consumer lookup "$OWN_URL"
rules_reset
rule 'GET */projects/1/merge_requests ?*' 500 '{"message":"500 Internal Server Error"}'
api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-21 refused lookup: exit" "1" "$RC"
assert_has "VEN-SYNC-21 refused lookup: status and body" "$OUT" "HTTP 500"
assert_eq "VEN-SYNC-21 refused lookup: nothing created" "0" "$(posts)"

# VEN-SYNC-20: a bound that is not a positive whole number is refused before anything is written
new_consumer badwait "$OWN_URL"
for bad in 0 -1 1.5 abc; do
  run_sync "$D" AGENT_CORE_TAG=v1.1.0 "AGENT_CORE_SYNC_BRANCH_WAIT_SECONDS=$bad"
  assert_eq "VEN-SYNC-20 bound '$bad': exit" "1" "$RC"
  assert_eq "VEN-SYNC-20 bound '$bad': nothing cloned or fetched" "0" "$(grep -c '^\(CLONE_URL\|FETCH\|PUSH\)' "$FAKE_LOG" || true)"
done
assert_eq "VEN-SYNC-20 bad bound: still on main" "main" "$(git -C "$D" symbolic-ref --short HEAD)"

# a CI checkout: shallow and detached
new_consumer deep "$OWN_URL"
git -C "$D" "${GIT_ID[@]}" commit -q --allow-empty -m second
git -C "$D" push -q "file://$D.git" main
SHALLOW="$WORK_DIR/consumer-shallow"
git clone -q --depth 1 "file://$D.git" "$SHALLOW"
git -C "$SHALLOW" checkout -q --detach
cp -r "$D.git" "$SHALLOW.git"
rules_reset
api_rules
run_sync "$SHALLOW" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-9 shallow detached checkout: exit" "0" "$RC"
assert_eq "VEN-SYNC-9 shallow detached checkout: one merge request" "1" "$(posts)"

# VEN-SYNC-22: a target tag whose apply.sh cannot report from the default pin still syncs, and says so
git -C "$AC" checkout -q -b old v1.0.0
sed 's/AGENT_CORE_REPORT_/UNKNOWN_/g' "$APPLY" > "$AC/tooling/apply.sh"
git -C "$AC" add -A
git -C "$AC" "${GIT_ID[@]}" commit -q -m v1.0.1
git -C "$AC" tag v1.0.1
git -C "$AC" checkout -q main
new_consumer oldapply "$OWN_URL"
rules_reset
api_rules
run_sync "$D" AGENT_CORE_TAG=v1.0.1
assert_eq "VEN-SYNC-22 an older apply.sh: exit" "0" "$RC"
assert_eq "VEN-SYNC-22 an older apply.sh: merge request" "1" "$(posts)"
assert_has "VEN-SYNC-22 an older apply.sh: says what is missing" "$OUT" "older than the re-run report"

# TLS-15: the credential. No AGENT_CORE_SYNC_TOKEN -> architect.pat, then agent.pat, under the main worktree's
# .claude/secrets/gitlab/ (CR and LF stripped); never CI_JOB_TOKEN; neither file -> a failure naming the problem.
pat_consumer() { # <name> -> $D, with the secrets directory git-excluded so the tree stays clean
  new_consumer "$1" "$OWN_URL"
  mkdir -p "$D/.claude/secrets/gitlab"
  printf '.claude/secrets/\n' >> "$D/.git/info/exclude"
}
pat_consumer patboth
printf 'file-ARCH-tok\r\n' > "$D/.claude/secrets/gitlab/architect.pat"
printf 'file-AGENT-tok\n' > "$D/.claude/secrets/gitlab/agent.pat"
rules_reset
api_rules
run_sync "$D" AGENT_CORE_SYNC_TOKEN= AGENT_CORE_TAG=v1.1.0
assert_eq "TLS-15 PAT file fallback: exit" "0" "$RC"
assert_has "TLS-15 architect.pat is used first, CR/LF stripped" "$(log_text)" "AUTH_clone file-ARCH-tok"
assert_eq "TLS-15 agent.pat is not used when architect.pat exists" "0" "$(grep -c 'file-AGENT-tok' "$FAKE_LOG" || true)"
pat_consumer patagent
printf 'file-AGENT-tok\n' > "$D/.claude/secrets/gitlab/agent.pat"
run_sync "$D" AGENT_CORE_SYNC_TOKEN= AGENT_CORE_TAG=v1.1.0
assert_eq "TLS-15 agent.pat fallback: exit" "0" "$RC"
assert_has "TLS-15 agent.pat is used when architect.pat is absent" "$(log_text)" "AUTH_clone file-AGENT-tok"
pat_consumer patnone
run_sync "$D" AGENT_CORE_SYNC_TOKEN= CI_JOB_TOKEN=job-SECRET-9 AGENT_CORE_TAG=v1.1.0
assert_eq "TLS-15 no token and no PAT file: exit" "1" "$RC"
assert_has "TLS-15 no token and no PAT file: message" "$OUT" "no PAT file was found"
assert_eq "TLS-15 CI_JOB_TOKEN is never used as a fallback" "0" "$(printf '%s\n%s\n' "$OUT" "$(cat "$FAKE_LOG")" | grep -c 'job-SECRET-9' || true)"
# AGENT_CORE_SYNC_DRY_RUN needs no token and exits before the push and the MR call.
new_consumer dryrun "$OWN_URL"
run_sync "$D" AGENT_CORE_SYNC_TOKEN= AGENT_CORE_SYNC_DRY_RUN=1 AGENT_CORE_TAG=v1.1.0
assert_eq "TLS-15 dry run without a token: exit" "0" "$RC"
assert_has "TLS-15 dry run stops locally" "$OUT" "AGENT_CORE_SYNC_DRY_RUN: sync landed locally"
assert_eq "TLS-15 dry run pushes nothing and calls no API" "0" "$(grep -c '^\(PUSH\|POST\|GET http\)' "$FAKE_LOG" || true)"

# ================================ Part E - the branch point, a left tag, the token ========================
TAG_BRANCH=chore/agent-core-v1.1.0
# no line-ending rewrite of the fixtures, whatever the machine is set to
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false
g() { local dir="$1"; shift; git -C "$dir" "${GIT_ID[@]}" "$@"; }
# merge_on_remote <consumer> <branch>: what merging the bump merge request does on GitLab (a merge commit on
# main, the source branch removed)
merge_on_remote() {
  local tmp="$WORK_DIR/merger"
  rm -rf "$tmp"
  git clone -q "file://$1.git" "$tmp"
  g "$tmp" merge -q --no-ff -m "Merge $2" "origin/$2"
  g "$tmp" push -q origin main ":$2"
}
# revert_on_remote <consumer>: reverts the last merge of main; prints the revert's id
revert_on_remote() {
  local tmp="$WORK_DIR/reverter"
  rm -rf "$tmp"
  git clone -q "file://$1.git" "$tmp"
  g "$tmp" revert --no-edit -m 1 HEAD >/dev/null
  g "$tmp" push -q origin main
  git -C "$tmp" rev-parse HEAD
}
remote_tag_of() { local sha; sha="$(git --git-dir="$1.git" rev-parse --verify --quiet "refs/heads/$2")" || return 0; git --git-dir="$1.git" show "$sha:.claude/instructions.yml" | awk '/^#[[:space:]]*tag:/ { sub(/^#[[:space:]]*tag:[[:space:]]*/, ""); print }'; }
remote_parent() { git --git-dir="$1.git" rev-parse --verify --quiet "$2^" || true; }
argv_lines() { cat "$FAKE_LOG.argv"; }

# VEN-SYNC-2 / 25: started from a feature branch with a commit of its own, a detached HEAD, a main behind
new_consumer feature "$OWN_URL"
SEED="$(git -C "$D" rev-parse HEAD)"
g "$D" checkout -q -b feature/x
echo mine > "$D/feature.txt"; g "$D" add feature.txt; g "$D" commit -q -m feature
FEATURE="$(git -C "$D" rev-parse HEAD)"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-25 from a feature branch: exit" "0" "$RC"
assert_eq "VEN-SYNC-25 from a feature branch: the pushed branch starts at the remote's main" "$SEED" "$(remote_parent "$D" "$TAG_BRANCH")"
assert_eq "VEN-SYNC-26 the feature branch keeps its commit" "$FEATURE" "$(git -C "$D" rev-parse feature/x)"
for how in detached behind; do
  new_consumer "$how" "$OWN_URL"
  OLD_MAIN="$(git -C "$D" rev-parse HEAD)"
  g "$D" commit -q --allow-empty -m ahead
  g "$D" push -q "file://$D.git" main
  TIP="$(git -C "$D" rev-parse HEAD)"
  g "$D" reset -q --hard "$OLD_MAIN"
  [ "$how" = behind ] || g "$D" checkout -q --detach
  rules_reset; api_rules
  run_sync "$D" AGENT_CORE_TAG=v1.1.0
  assert_eq "VEN-SYNC-25 $how: exit" "0" "$RC"
  assert_eq "VEN-SYNC-25 $how: the branch starts at the remote's tip" "$TIP" "$(remote_parent "$D" "$TAG_BRANCH")"
  assert_eq "VEN-SYNC-26 $how: the local main is not moved" "$OLD_MAIN" "$(git -C "$D" rev-parse main)"
done

# VEN-SYNC-25: the source URL is the default branch's, not the checked-out branch's
new_consumer srcurl "$OWN_URL"
g "$D" checkout -q -b elsewhere
sed -i 's#^\# source:.*#\# source: https://elsewhere.example.invalid/x.git#' "$D/.claude/instructions.yml"
g "$D" commit -q -am elsewhere
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-25 source URL: exit" "0" "$RC"
assert_has "VEN-SYNC-25 the source URL is the default branch's" "$(log_text)" "CLONE_URL https://oauth2@gitlab.example.invalid/ac/instructions.git"

# VEN-SYNC-24 guard: a second run continues the existing remote bump branch
new_consumer again "$OWN_URL"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
FIRST="$(remote_sha "$D" "$TAG_BRANCH")"
g "$D" checkout -q main
g "$D" branch -q -D "$TAG_BRANCH"
rules_reset; api_rules '[{"iid":7}]'
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-9 second run: exit" "0" "$RC"
assert_eq "VEN-SYNC-9 second run: the remote bump branch is continued" "$FIRST" "$(git -C "$D" rev-parse HEAD)"
assert_has "VEN-SYNC-9 second run: says so" "$OUT" "Continuing from the existing $TAG_BRANCH"
assert_lacks "VEN-SYNC-28 a tag never left: no block" "$OUT" "=== agent-core left tag ==="

# VEN-SYNC-25 / 28: merged, reverted, the old local bump branch still there
new_consumer reverted "$OWN_URL"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
merge_on_remote "$D" "$TAG_BRANCH"
REVERT="$(revert_on_remote "$D")"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-28 reverted bump: exit" "0" "$RC"
assert_eq "VEN-SYNC-28 reverted bump: a merge request is opened" "1" "$(posts)"
assert_eq "VEN-SYNC-25 reverted bump: the branch starts anew at main" "$REVERT" "$(remote_parent "$D" "$TAG_BRANCH")"
assert_eq "VEN-SYNC-28 reverted bump: the pushed branch records the tag" "v1.1.0" "$(remote_tag_of "$D" "$TAG_BRANCH")"
assert_eq "VEN-SYNC-28 reverted bump: the block, once" "1" "$(count_in "$OUT" '=== agent-core left tag ===')"
assert_has "VEN-SYNC-28 reverted bump: the block closes" "$OUT" "=== end agent-core left tag ==="
assert_has "VEN-SYNC-28 reverted bump: names the revert" "$OUT" "$REVERT"
POST_LINES="$(grep '^POST ' "$FAKE_LOG" || true)"
assert_has "VEN-SYNC-28 reverted bump: the description names the revert" "$POST_LINES" "$REVERT"
assert_has "VEN-SYNC-28 reverted bump: the description has the section" "$POST_LINES" "left agent-core@v1.1.0"

# VEN-SYNC-28: back to an older tag; the commit that left it is the merge commit of the newer bump
new_consumer back "$OWN_URL"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
merge_on_remote "$D" "$TAG_BRANCH"
LEFT="$(git --git-dir="$D.git" rev-parse main)"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.0.0
assert_eq "VEN-SYNC-28 back to an older tag: exit" "0" "$RC"
[ "$RC" -eq 0 ] || fail "VEN-SYNC-28 back to an older tag output" "$OUT"
assert_eq "VEN-SYNC-28 back to an older tag: a merge request" "1" "$(posts)"
assert_has "VEN-SYNC-28 back to an older tag: names the merge commit" "$OUT" "$LEFT"
assert_eq "VEN-SYNC-28 back to an older tag: the branch records it" "v1.0.0" "$(remote_tag_of "$D" chore/agent-core-v1.0.0)"

# VEN-SYNC-28: an unfinished bump branch that merges cleanly and leaves another tag recorded (also on old git)
new_consumer stuck "$OWN_URL"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
merge_on_remote "$D" "$TAG_BRANCH"
revert_on_remote "$D" >/dev/null
echo person > "$D/person.txt"; g "$D" add person.txt; g "$D" commit -q -m person
PERSON="$(git -C "$D" rev-parse HEAD)"
for old_git in "" 1; do
  rules_reset; api_rules
  run_sync "$D" AGENT_CORE_TAG=v1.1.0 FAKE_OLD_GIT="$old_git"
  assert_eq "VEN-SYNC-28 cannot bring the tag ($old_git): exit" "1" "$RC"
  assert_eq "VEN-SYNC-28 cannot bring the tag ($old_git): nothing pushed or opened" "0" "$(grep -c '^\(PUSH\|POST\)' "$FAKE_LOG" || true)"
  assert_has "VEN-SYNC-28 cannot bring the tag ($old_git): says what to do" "$OUT" "delete or rename"
  assert_has "VEN-SYNC-28 a continued branch is named in the block ($old_git)" "$OUT" "continues the existing $TAG_BRANCH"
done
assert_eq "VEN-SYNC-26 cannot bring the tag: the person's commit is kept" "$PERSON" "$(git -C "$D" rev-parse "$TAG_BRANCH")"

# VEN-SYNC-26: a switch that would overwrite an ignored file is refused and the file kept
new_consumer ignored "$OWN_URL"
g "$D" checkout -q -b feature/y
echo /local.txt >> "$D/.git/info/exclude"
echo tracked > "$D/local.txt"; g "$D" add -f local.txt; g "$D" commit -q -m tracked
g "$D" push -q "file://$D.git" HEAD:main
g "$D" reset -q --hard HEAD~1
echo precious > "$D/local.txt"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
assert_eq "VEN-SYNC-26 ignored file: exit" "1" "$RC"
assert_eq "VEN-SYNC-26 ignored file: kept" "precious" "$(cat "$D/local.txt")"
assert_eq "VEN-SYNC-26 ignored file: still on the feature branch" "feature/y" "$(git -C "$D" symbolic-ref --short HEAD)"

# VEN-SYNC-29 / 30: no token in any argument of git or curl, and every authenticated call succeeds
new_consumer argv "$OWN_URL"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0 FAKE_EXPECT_TOKEN=tok-SECRET-123
assert_eq "VEN-SYNC-29 stubbed run: exit" "0" "$RC"
assert_eq "VEN-SYNC-29 stubbed run: the merge request is opened" "1" "$(posts)"
assert_eq "VEN-SYNC-29 every curl call authenticated" "$(grep -c '^CURL_ARGV ' "$FAKE_LOG.argv" || true)" "$(grep -c '^CURL_AUTHED' "$FAKE_LOG" || true)"
assert_eq "VEN-SYNC-29 no token in any argument, plain or encoded" "0" "$(argv_lines | grep -c -e 'tok-SECRET' -e "$(printf 'oauth2:tok-SECRET-123' | base64)" || true)"
assert_eq "VEN-SYNC-30 every network call of git got the token" "0" "$(grep -c '^AUTH_[a-z-]* none' "$FAKE_LOG" || true)"
assert_lacks "VEN-SYNC-29 no token in the consumer's git config" "$(cat "$D/.git/config")" "tok-SECRET"

# VEN-SYNC-27: the sync script of v2.70.0 drives this apply.sh, from a feature branch and over a finished branch
NEW_SYNC="$SYNC"
new_consumer oldsync "$OWN_URL"
g "$D" remote add origin "file://$D.git"   # a real consumer has one, and apply.sh reads it here
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
merge_on_remote "$D" "$TAG_BRANCH"
REVERT="$(revert_on_remote "$D")"
g "$D" checkout -q -b feature/z main
echo mine > "$D/feature.txt"; g "$D" add feature.txt; g "$D" commit -q -m feature
SYNC="$REPO_ROOT/tests/fixtures/sync-instructions-v2.70.0.sh"
rules_reset; api_rules
run_sync "$D" AGENT_CORE_TAG=v1.1.0
SYNC="$NEW_SYNC"
assert_eq "VEN-SYNC-27 old sync script: exit" "0" "$RC"
[ "$RC" -eq 0 ] || fail "VEN-SYNC-27 old sync script output" "$OUT"
assert_eq "VEN-SYNC-27 old sync script: a merge request" "1" "$(posts)"
assert_eq "VEN-SYNC-27 old sync script: the branch starts at the remote's main" "$REVERT" "$(remote_parent "$D" "$TAG_BRANCH")"
assert_eq "VEN-SYNC-28 old sync script: the block is printed by apply.sh, once" "1" "$(count_in "$OUT" '=== agent-core left tag ===')"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: provision-tracker creates only the absent labels (re-run no-op, dry run writes nothing); provision-identities adds the missing membership and token per role, is idempotent per user, refuses an un-ignored secrets directory and prints the manual recipe without an administrator token; milestone-reconcile derives git truth by commit ancestry over paginated REST pages and two target branches, buckets every MR by its source branch alone and blocks on the three lists while the no-diff list never does; the sync button resolves the tag and the manifest's source, sends the token only to its own host, honours the in-network override for the consumer's own endpoints only, opens one bump merge request after the API shows the pushed branch, repairs a missing one on a second run, prints a refusal without the token and says up to date only when the default branch has the sync"
  exit 0
fi
printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
