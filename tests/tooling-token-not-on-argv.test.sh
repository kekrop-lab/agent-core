#!/bin/sh
# ---------------------------------------------------------------------------
# Fact checked here (docs/tooling/credentials.md): TOOL-CRED-1 -- a tooling
# script that authenticates against GitLab never puts a token on any command
# line: every vendored `curl` script under tooling/ that sends a
# PRIVATE-TOKEN passes it as a `curl` config fed through `-K`, never as
# `-H`/`--header "PRIVATE-TOKEN: ..."` on the command line (visible in `ps`
# and in log lines).
#
# A STATIC scan of the real tooling/ tree, run through one function that is
# ALSO driven against synthetic fixtures: a script with the token as a
# --header argument must be reported (so the scan is proven able to fail, not
# a pass-by-looking-at-nothing), and the `printf 'header = ...' | curl -K -`
# shape must pass. The real-tree run additionally refuses to pass when it
# finds no `-K` script at all.
#
# Scope: every `*.sh` file under tooling/ (recursive). Comment lines are
# skipped: a header may quote the forbidden shape to forbid it.
#
# Usage: sh tests/tooling-token-not-on-argv.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every
# offending line and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else -- see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# scan_dir <dir>: prints one "file:line: text" per non-comment line that puts
# a PRIVATE-TOKEN header on a command line (-H / --header, with or without a
# space or "=" before the quoted value). Prints nothing when clean.
scan_dir() {
  find "$1" -type f -name '*.sh' | sort | while IFS= read -r f; do
    grep -n -E '(-H|--header)[[:space:]=]*["'"'"']?PRIVATE-TOKEN' "$f" 2>/dev/null \
      | grep -v -E '^[0-9]+:[[:space:]]*#' \
      | sed "s#^#$f:#" || true
  done
}

# count_k_scripts <dir>: number of *.sh files that feed a config to `curl -K`.
count_k_scripts() {
  find "$1" -type f -name '*.sh' | while IFS= read -r f; do
    grep -q -E 'curl[[:space:]]+(-[A-Za-z]+[[:space:]]+)*-K' "$f" && echo "$f" || true
  done | wc -l | tr -d ' '
}

# --- Fixtures: the scan must be able to fail, and must accept the -K shape.
BAD_DIR="$WORK_DIR/bad"
mkdir -p "$BAD_DIR"
cat > "$BAD_DIR/leak.sh" <<'EOF'
#!/bin/sh
curl --header "PRIVATE-TOKEN: $TOKEN" "$HOST/api/v4/projects"
EOF
cat > "$BAD_DIR/leak-short.sh" <<'EOF'
#!/bin/sh
curl -s -H "PRIVATE-TOKEN: $TOKEN" "$HOST/api/v4/projects"
EOF
cat > "$BAD_DIR/leak-equals.sh" <<'EOF'
#!/bin/sh
curl --header='PRIVATE-TOKEN: '"$TOKEN" "$HOST/api/v4/projects"
EOF
[ -n "$(scan_dir "$BAD_DIR")" ] || fail "fixture: the scan did not report a --header token"
[ "$(scan_dir "$BAD_DIR" | wc -l | tr -d ' ')" = "3" ] || fail "fixture: expected all three leaking shapes reported, got: [$(scan_dir "$BAD_DIR")]"

GOOD_DIR="$WORK_DIR/good"
mkdir -p "$GOOD_DIR"
cat > "$GOOD_DIR/ok.sh" <<'EOF'
#!/bin/sh
# never --header "PRIVATE-TOKEN: ..." on the command line
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\n' "$TOKEN" | curl -K - "$@"
}
EOF
[ -z "$(scan_dir "$GOOD_DIR")" ] || fail "fixture: the -K shape (and a comment quoting the ban) must pass, got: [$(scan_dir "$GOOD_DIR")]"
[ "$(count_k_scripts "$GOOD_DIR")" = "1" ] || fail "fixture: the -K script was not counted"

# --- The real tree.
REAL_HITS="$(scan_dir "$REPO_ROOT/tooling")"
[ -z "$REAL_HITS" ] || fail "tooling/ passes a token as a command-line header:
$REAL_HITS"
REAL_K="$(count_k_scripts "$REPO_ROOT/tooling")"
[ "$REAL_K" -ge 1 ] || fail "tooling/ has no curl -K script at all; the scan would pass over nothing"

if [ "$FAILED" -eq 0 ]; then
  echo "OK: no tooling/ shell script passes a PRIVATE-TOKEN as a command-line header ($REAL_K script(s) feed the token through curl -K); the scan reports --header, -H and --header= leaks in fixtures and accepts the -K shape"
  exit 0
fi
exit 1
