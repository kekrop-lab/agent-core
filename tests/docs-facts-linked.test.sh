#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for the linked-repositories feature of stack/docs/tooling/docs-facts.cjs: the
# offline half (config, lock copies, lookup, uniqueness, pins, staleness) and the CI template text.
# The network half (linked-fetch, linked-compare against a local fake GitLab) lives in
# tests/lib/docs-facts-linked-cases.cjs, which this file runs and reports.
#
# Every case builds a producer corpus and a consumer corpus with a committed copy of the producer's
# lock under a scratch directory and runs the REAL script with --root. Each red class is driven red
# (message asserted) and back to green, so it never passes merely because the checker fails for an
# unrelated reason.
#
# Deliberately at the repository ROOT, outside every vendored layer: consumers vendor the script, never
# this repository's test of it. Runs the WORKING-TREE copy of the script and of the CI template.
#
# Needs: node (present in the agent-core-ci image); no network beyond 127.0.0.1, no token.
# Usage: sh tests/docs-facts-linked.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
#
# Docs facts (docs/docs-layer) checked here:
#   DFL-1 - the optional linkedRepositories config key and its errors
#   DFL-2 - nothing configured: unchanged output of every command, jobs that do nothing
#   DFL-3 - a linked fact is referenced by its plain ID, no alias
#   DFL-4 - the lock copy is the producer's lock; missing, invalid and unknown-version copies are errors
#   DFL-5 - a copy is read as it is, never validated against its producer
#   DFL-6 - the fetch job's artifact and its CI template (no commit, no push)
#   DFL-7 - the job-token request shape
#   DFL-8 - the API base override
#   DFL-9 - the configured branch is used, no default branch lookup
#   DFL-10 - check and accept stay offline
#   DFL-11 - a referenced ID missing from the own corpus resolves in the copies; a test file's mention of one is not checked
#   DFL-12 - an ID in two corpora is a structure error naming both
#   DFL-13 - copy facts are not own facts and are never expanded
#   DFL-14 - the lock pins the stamp of an external dependency
#   DFL-15 - a changed pinned stamp is red
#   DFL-16 - a pinned fact missing from its copy is red
#   DFL-17 - an external ID no copy holds is red
#   DFL-18 - the live comparison
#   DFL-19 - allow_failure in the MR job, strict release job
#   DFL-20 - the tool and the templates name no concrete project
#   DFL-21 - the three CI jobs are created only when DOCS_LINKED_REPOSITORIES is "true"
#   DFL-22 - check in a CI job fails when the config and the variable disagree
#   DFL-23 - the consumer setup (documented in docs-facts.md and the README)
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

# CI runs this with CI=true; the gate check of DFL-22 reads it, and only the DFL-22 cases may set it
unset CI DOCS_LINKED_REPOSITORIES || true

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/stack/docs/tooling/docs-facts.cjs"
TEMPLATE="$REPO_ROOT/stack/docs/ci/docs-linked.yml"
CASES_JS="$SCRIPT_DIR/lib/docs-facts-linked-cases.cjs"
GOLDEN="$SCRIPT_DIR/fixtures/docs-facts-linked/no-linked.golden"
[ -f "$SCRIPT" ] || { echo "ERROR: docs-facts.cjs not found at $SCRIPT" >&2; exit 1; }
[ -f "$TEMPLATE" ] || { echo "ERROR: CI template not found at $TEMPLATE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/docs-facts-linked-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0
N=0
D=""
P=""
OUT=""
RC=0

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2
--- output (rc=$RC) ---
$OUT
-----------------------"
}
assert_rc() { CASES=$((CASES + 1)); [ "$RC" -eq "$2" ] || fail "$1" "expected exit $2, got $RC"; }
assert_contains() { CASES=$((CASES + 1)); case "$OUT" in *"$2"*) ;; *) fail "$1" "output lacks: $2" ;; esac; }
assert_not_contains() { CASES=$((CASES + 1)); case "$OUT" in *"$2"*) fail "$1" "output unexpectedly contains: $2" ;; esac; }
assert_eq() { CASES=$((CASES + 1)); [ "$2" = "$3" ] || fail "$1" "expected [$2] got [$3]"; }

run() { OUT="$(node "$SCRIPT" --root "$D" "$@" 2>&1)" && RC=0 || RC=$?; }
expect_red() { run check; assert_rc "$1 (red)" 1; assert_contains "$1 (red message)" "$2"; }
expect_green() { run check; assert_rc "$1 (green)" 0; assert_contains "$1 (green ok line)" "OK:"; }

# jget <file> <js expression over x> : prints a value of a JSON file
jget() { node -e 'const x = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const v = eval(process.argv[2]); process.stdout.write(v === undefined ? "undefined" : String(v));' "$1" "$2"; }

# producer: a corpus with P-X-1 and P-X-2 and its lock; $P is its directory
producer() {
  N=$((N + 1))
  P="$WORK_DIR/producer$N"
  mkdir -p "$P/docs" "$P/tests" "$P/.claude"
  printf '{ "testPaths": ["tests"] }\n' > "$P/.claude/docs-facts.json"
  cat > "$P/docs/p.md" <<'EOF'
### P-X-1 — Alpha
- **kind:** info

Alpha body text.

### P-X-2 — Beta
- **kind:** info
- **depends:** P-X-1

Beta builds on P-X-1.
EOF
  node "$SCRIPT" --root "$P" init >/dev/null
}

CFG_ONE='{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "branch": "main", "copyPath": "vendor/producer.lock" } ] }'

# consumer: a corpus whose C-A-1 depends on the producer's P-X-1, with the producer's lock committed as the copy
consumer() {
  N=$((N + 1))
  D="$WORK_DIR/consumer$N"
  mkdir -p "$D/docs" "$D/tests" "$D/.claude" "$D/vendor"
  printf '%s\n' "$CFG_ONE" > "$D/.claude/docs-facts.json"
  cat > "$D/docs/c.md" <<'EOF'
### C-A-1 — Uses alpha
- **kind:** req
- **depends:** P-X-1

Builds on P-X-1.
EOF
  printf 'covers C-A-1\n' > "$D/tests/c.test.txt"
  cp "$P/docs/facts.lock" "$D/vendor/producer.lock"
  run init
}

# ---------------------------------------------------------------- DFL-1 config
producer
consumer
assert_rc "DFL-1 a valid linkedRepositories config: init" 0
expect_green "DFL-1 a valid linkedRepositories config"
cfg() { printf '%s\n' "$1" > "$D/.claude/docs-facts.json"; }
cfg '{ "testPaths": ["tests"], "linkedRepositories": "grp/producer" }'
expect_red "DFL-1 not an array" 'linkedRepositories must be an array'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ 5 ] }'
expect_red "DFL-1 entry not an object" 'linkedRepositories[0] must be an object'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "branch": "main", "copyPath": "vendor/producer.lock" } ] }'
expect_red "DFL-1 project missing" 'linkedRepositories[0].project must be a GitLab project path'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "copyPath": "vendor/producer.lock" } ] }'
expect_red "DFL-1 branch missing" 'linkedRepositories[0].branch must be a non-empty branch name'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "branch": "main" } ] }'
expect_red "DFL-1 copyPath missing" 'linkedRepositories[0].copyPath must be a non-empty string path'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "branch": "main", "copyPath": "../x.lock" } ] }'
expect_red "DFL-1 copyPath escaping the repository" 'linkedRepositories[0].copyPath'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "branch": "main", "copyPath": "v/a.lock", "alias": "x" } ] }'
expect_red "DFL-1 unknown entry key" 'unknown key "linkedRepositories[0].alias"'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "branch": "main", "copyPath": "v/a.lock" }, { "project": "grp/producer", "branch": "dev", "copyPath": "v/b.lock" } ] }'
expect_red "DFL-1 project named twice" 'linkedRepositories[1].project "grp/producer" is named twice'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/one", "branch": "main", "copyPath": "v/a.lock" }, { "project": "grp/two", "branch": "main", "copyPath": "v/a.lock" } ] }'
expect_red "DFL-1 copy path named twice" 'linkedRepositories[1].copyPath "v/a.lock" is named twice'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "branch": "main", "copyPath": "vendor/producer.lock", "lockPath": 3 } ] }'
expect_red "DFL-1 lockPath of the wrong type" 'linkedRepositories[0].lockPath'
cfg "$CFG_ONE"
expect_green "DFL-1 config restored"

# ---------------------------------------------------------------- DFL-2 no linked repositories: output unchanged
# The golden was recorded from the tool as it was before the feature existed.
D="$WORK_DIR/nolinked"
mkdir -p "$D/docs" "$D/tests" "$D/.claude"
printf '{ "testPaths": ["tests"] }\n' > "$D/.claude/docs-facts.json"
printf '### R-A-1 — First\n- **kind:** req\n\nFirst rule text.\n\n### R-A-2 — Second\n- **kind:** req\n- **depends:** R-A-1\n\nSecond rule text.\n' > "$D/docs/a.md"
printf 'covers R-A-1 and R-A-2\n' > "$D/tests/t.test.txt"
{
  for c in init check "show R-A-2 --deps 1" toc "find rule" "pack docs"; do
    echo "== $c"; node "$SCRIPT" --root "$D" $c 2>&1 && echo "rc=0" || echo "rc=$?"
  done
  printf '### R-A-1 — First\n- **kind:** req\n\nFirst rule text changed.\n\n### R-A-2 — Second\n- **kind:** req\n- **depends:** R-A-1\n\nSecond rule text.\n' > "$D/docs/a.md"
  for c in "check stale:check" "impact:impact"; do
    echo "== ${c%%:*}"; node "$SCRIPT" --root "$D" "${c##*:}" 2>&1 && echo "rc=0" || echo "rc=$?"
  done
  echo "== accept"; node "$SCRIPT" --root "$D" accept R-A-1 R-A-2 2>&1 && echo "rc=0" || echo "rc=$?"
  echo "== lock"; cat "$D/docs/facts.lock"
} > "$WORK_DIR/nolinked.out"
OUT="$(diff "$GOLDEN" "$WORK_DIR/nolinked.out" 2>&1 || true)"
assert_eq "DFL-2 every command's output without linked repositories is byte-identical to the pre-feature tool" "" "$OUT"
# an empty list behaves exactly like an absent key
printf '{ "testPaths": ["tests"], "linkedRepositories": [] }\n' > "$D/.claude/docs-facts.json"
run check; assert_rc "DFL-2 an empty list: check" 0
assert_contains "DFL-2 an empty list: same ok line" "OK: 2 facts in 1 file(s)"
# the network commands do nothing and succeed
run linked-fetch; assert_rc "DFL-2 linked-fetch with an empty list succeeds" 0
assert_contains "DFL-2 linked-fetch says it has nothing to do" "no linked repositories configured"
assert_eq "DFL-2 linked-fetch wrote no artifact directory" "no" "$([ -e "$D/linked-locks" ] && echo yes || echo no)"
run linked-compare; assert_rc "DFL-2 linked-compare with an empty list succeeds" 0
assert_contains "DFL-2 linked-compare says it has nothing to do" "no linked repositories configured"
printf '{ "testPaths": ["tests"] }\n' > "$D/.claude/docs-facts.json"
run linked-fetch; assert_rc "DFL-2 linked-fetch with the key absent succeeds" 0

# ---------------------------------------------------------------- DFL-3, DFL-11 plain IDs resolve in the copies
producer
consumer
expect_green "DFL-11 a depends entry naming a copy's fact is valid"
assert_eq "DFL-11 init recorded the dependent" "req" "$(jget "$D/docs/facts.lock" 'x.facts["C-A-1"].kind')"
# a body mention of a copy's fact must be listed in depends, as for an own fact
cat > "$D/docs/c.md" <<'EOF'
### C-A-1 — Uses alpha
- **kind:** req
- **depends:** P-X-1

Builds on P-X-1 and also on P-X-2.
EOF
expect_red "DFL-11 a body mention of a copy's fact missing from depends" 'fact C-A-1 mentions P-X-2 in its body but does not list it in depends'
cat > "$D/docs/c.md" <<'EOF'
### C-A-1 — Uses alpha
- **kind:** req
- **depends:** P-X-1, P-X-2

Builds on P-X-1 and also on P-X-2.
EOF
run accept C-A-1; assert_rc "DFL-11 accept after listing the mention" 0
expect_green "DFL-11 mention listed in depends"
# a test file's mention of a copy's fact is not checked: no coverage hit, no pin, no error
printf 'covers C-A-1 and also P-X-1\n' > "$D/tests/c.test.txt"
run accept C-A-1; assert_rc "DFL-11 accept with a test file mentioning an external ID" 0
expect_green "DFL-11 a test file's mention of an external ID is not checked"
assert_contains "DFL-11 the mention is not a coverage hit (own req facts only)" "coverage: 1/1 req facts"
assert_eq "DFL-11 the mention records no pin" "undefined" "$(jget "$D/docs/facts.lock" 'x.tests["tests/c.test.txt"]["P-X-1"]')"
printf 'a test file that names only the external ID\n P-X-1\n' > "$D/tests/c.test.txt"
expect_red "DFL-11 a mention alone does not cover an own fact" 'uncovered req facts: C-A-1'
# an ID-shaped token nowhere in a corpus is still ignored outside depends
printf 'covers C-A-1 and also Q-Z-9\n' > "$D/tests/c.test.txt"
expect_green "DFL-11 an unknown token in a test file stays ignored"
printf 'covers C-A-1\n' > "$D/tests/c.test.txt"
# DFL-3: no alias prefix exists
cat > "$D/docs/c.md" <<'EOF'
### C-A-1 — Uses alpha
- **kind:** req
- **depends:** producer:P-X-1

Builds on it.
EOF
expect_red "DFL-3 an alias-prefixed depends entry is not a valid ID" 'depends: entry "producer:P-X-1" is not a valid ID'
cfg '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "branch": "main", "copyPath": "vendor/producer.lock", "alias": "producer" } ] }'
expect_red "DFL-3 no alias key in the config" 'unknown key "linkedRepositories[0].alias"'

# a lock copy placed under testPaths is never scanned as a test file: its text may contain own fact IDs
producer
consumer
printf 'nothing here\n' > "$D/tests/c.test.txt"
mkdir -p "$D/tests/copies"
node -e 'const fs=require("fs"); const l=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); l.tests={"t.txt":{"C-A-1":"0123456789abcdef"}}; fs.writeFileSync(process.argv[2], JSON.stringify(l,null,2)+"\n");' "$P/docs/facts.lock" "$D/tests/copies/producer.lock"
rm -f "$D/vendor/producer.lock"
printf '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/producer", "branch": "main", "copyPath": "tests/copies/producer.lock" } ] }\n' > "$D/.claude/docs-facts.json"
run init; assert_rc "DFL-4 init with the copy under testPaths" 0
expect_red "DFL-4 a copy under testPaths is not scanned as a test file" 'uncovered req facts: C-A-1'
assert_eq "DFL-4 and its text records no test reference" "undefined" "$(jget "$D/docs/facts.lock" 'x.tests["tests/copies/producer.lock"]')"

# ---------------------------------------------------------------- DFL-4 / DFL-5 the copy
producer
consumer
rm "$D/vendor/producer.lock"
expect_red "DFL-4 a missing copy names the copy's file" 'vendor/producer.lock: linked repository grp/producer: lock copy is missing'
printf '{ not json' > "$D/vendor/producer.lock"
expect_red "DFL-4 a copy that is not JSON names the copy's file" 'vendor/producer.lock: linked repository grp/producer: lock copy is unusable: not valid JSON'
node -e 'const fs=require("fs"); const l=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); l.version=2; l.newKeyOfTheFuture={}; fs.writeFileSync(process.argv[2], JSON.stringify(l));' "$P/docs/facts.lock" "$D/vendor/producer.lock"
expect_red "DFL-4 a copy with an unknown version names the copy's file" 'vendor/producer.lock: linked repository grp/producer: lock copy is unusable: unknown format version 2'
run accept C-A-1; assert_rc "DFL-4 a structure error stops accept" 1
cp "$P/docs/facts.lock" "$D/vendor/producer.lock"
expect_green "DFL-4 the producer's lock as the copy"
assert_eq "DFL-4 the copy is the producer's lock byte for byte" "$(cat "$P/docs/facts.lock")" "$(cat "$D/vendor/producer.lock")"
# DFL-5: the copy is read as it is; a hand-added fact resolves, nothing compares it with the producer
node -e 'const fs=require("fs"); const l=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); l.facts["P-X-9"]={depends:{},fingerprint:"0123456789abcdef",kind:"info"}; fs.writeFileSync(process.argv[1], JSON.stringify(l,null,2)+"\n");' "$D/vendor/producer.lock"
cat > "$D/docs/c.md" <<'EOF'
### C-A-1 — Uses alpha
- **kind:** req
- **depends:** P-X-1, P-X-9

Builds on P-X-1 and P-X-9.
EOF
run accept C-A-1; assert_rc "DFL-5 accept reads a hand-edited copy as it is" 0
expect_green "DFL-5 a hand-edited copy is not detected as such"

# ---------------------------------------------------------------- DFL-10 offline
producer
consumer
# no server exists on this address; a request would fail the job, so green proves none was made
OUT="$(AGENT_CORE_CI_SERVER_URL=http://127.0.0.1:9 CI_API_V4_URL=http://127.0.0.1:9/api/v4 CI_JOB_TOKEN=x node "$SCRIPT" --root "$D" check 2>&1)" && RC=0 || RC=$?
assert_rc "DFL-10 check works with every network address dead" 0
OUT="$(AGENT_CORE_CI_SERVER_URL=http://127.0.0.1:9 CI_JOB_TOKEN=x node "$SCRIPT" --root "$D" accept C-A-1 2>&1)" && RC=0 || RC=$?
assert_rc "DFL-10 accept works with every network address dead" 0

# ---------------------------------------------------------------- DFL-12 duplicates across corpora
producer
consumer
cat >> "$D/docs/c.md" <<'EOF'

### P-X-1 — A second definition
- **kind:** info

The same ID in the own corpus.
EOF
expect_red "DFL-12 an own fact whose ID a copy holds" 'duplicate ID P-X-1 across corpora: found in docs/c.md:'
assert_contains "DFL-12 names the copy's file and its repository" 'vendor/producer.lock (linked repository grp/producer)'
producer
consumer
cat > "$D/.claude/docs-facts.json" <<'EOF'
{ "testPaths": ["tests"], "linkedRepositories": [
  { "project": "grp/producer", "branch": "main", "copyPath": "vendor/producer.lock" },
  { "project": "grp/second", "branch": "main", "copyPath": "vendor/second.lock" } ] }
EOF
cp "$P/docs/facts.lock" "$D/vendor/second.lock"
expect_red "DFL-12 an ID in two copies" 'duplicate ID P-X-1 across corpora'
assert_contains "DFL-12 names the first copy" 'vendor/producer.lock (linked repository grp/producer)'
assert_contains "DFL-12 names the second copy" 'vendor/second.lock (linked repository grp/second)'

# ---------------------------------------------------------------- DFL-13 copy facts are not own facts, never expanded
producer
consumer
node -e 'const fs=require("fs"); const l=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); l.facts["P-X-1"].depends={"Z-Q-1":"0123456789abcdef"}; fs.writeFileSync(process.argv[1], JSON.stringify(l,null,2)+"\n");' "$D/vendor/producer.lock"
expect_green "DFL-13 what a copy's fact depends on is ignored"
assert_eq "DFL-13 the own lock has no entry for a copy's fact" "undefined" "$(jget "$D/docs/facts.lock" 'x.facts["P-X-1"]')"
assert_eq "DFL-13 nor for the copy's other facts" "undefined" "$(jget "$D/docs/facts.lock" 'x.facts["P-X-2"]')"
assert_eq "DFL-13 the pin is the one direct dependency only" "P-X-1" "$(jget "$D/docs/facts.lock" 'Object.keys(x.facts["C-A-1"].depends).join(",")')"
run check
assert_contains "DFL-13 the copy's facts take no part in coverage" "coverage: 1/1 req facts"

# ---------------------------------------------------------------- DFL-14 the pin
producer
consumer
assert_eq "DFL-14 init pins the copy's stamp of the external dependency" "$(jget "$P/docs/facts.lock" 'x.facts["P-X-1"].fingerprint')" "$(jget "$D/docs/facts.lock" 'x.facts["C-A-1"].depends["P-X-1"]')"
# accept takes the stamp from the copy: after the copy changes, accept re-records it
printf '### P-X-1 — Alpha\n- **kind:** info\n\nAlpha body text, revised.\n\n### P-X-2 — Beta\n- **kind:** info\n- **depends:** P-X-1\n\nBeta builds on P-X-1.\n' > "$P/docs/p.md"
run_p() { OUT="$(node "$SCRIPT" --root "$P" "$@" 2>&1)" && RC=0 || RC=$?; }
run_p accept P-X-1 P-X-2
cp "$P/docs/facts.lock" "$D/vendor/producer.lock"
run accept C-A-1; assert_rc "DFL-14 accept after the copy changed" 0
assert_eq "DFL-14 accept recorded the copy's new stamp" "$(jget "$P/docs/facts.lock" 'x.facts["P-X-1"].fingerprint')" "$(jget "$D/docs/facts.lock" 'x.facts["C-A-1"].depends["P-X-1"]')"
# a fact with a repo-file asset: the pin is the stamp (digest of fingerprint and asset hashes), not the bare fingerprint
producer
mkdir -p "$P/docs/assets"
printf 'mockup-bytes' > "$P/docs/assets/m.png"
printf '### P-X-1 — Alpha\n- **kind:** info\n- **assets:** docs/assets/m.png\n\nAlpha body text.\n' > "$P/docs/p.md"
node "$SCRIPT" --root "$P" init >/dev/null
consumer
FP="$(jget "$P/docs/facts.lock" 'x.facts["P-X-1"].fingerprint')"
AH="$(jget "$P/docs/facts.lock" 'x.facts["P-X-1"].assets["docs/assets/m.png"]')"
WANT="$(node -e 'const c=require("crypto"); process.stdout.write(c.createHash("sha256").update(process.argv[1]+"\n"+"docs/assets/m.png "+process.argv[2],"utf8").digest("hex").slice(0,16));' "$FP" "$AH")"
assert_eq "DFL-14 an asset-carrying external fact is pinned by its stamp" "$WANT" "$(jget "$D/docs/facts.lock" 'x.facts["C-A-1"].depends["P-X-1"]')"
[ "$WANT" != "$FP" ] || fail "DFL-14 asset stamp differs from the fingerprint" "fixture is degenerate"

# ---------------------------------------------------------------- DFL-15 a changed pin is red
producer
consumer
expect_green "DFL-15 baseline"
printf '### P-X-1 — Alpha\n- **kind:** info\n\nAlpha body text, revised.\n\n### P-X-2 — Beta\n- **kind:** info\n- **depends:** P-X-1\n\nBeta builds on P-X-1.\n' > "$P/docs/p.md"
run_p accept P-X-1 P-X-2
cp "$P/docs/facts.lock" "$D/vendor/producer.lock"
expect_red "DFL-15 a changed fingerprint in the copy" 'stale: C-A-1: dependency P-X-1 (linked repository grp/producer) changed'
run accept C-A-1; assert_rc "DFL-15 accepting the dependent" 0
expect_green "DFL-15 accepting re-records the stamp"

# ---------------------------------------------------------------- DFL-16 a pinned fact absent from the copy is red
producer
consumer
node -e 'const fs=require("fs"); const l=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); delete l.facts["P-X-1"]; fs.writeFileSync(process.argv[1], JSON.stringify(l,null,2)+"\n");' "$D/vendor/producer.lock"
expect_red "DFL-16 a pinned fact deleted from the copy" 'stale: C-A-1: pinned external fact P-X-1 is absent from the lock copies of the linked repositories (grp/producer)'
# removing the dependency is the way out
printf '### C-A-1 — Uses nothing\n- **kind:** req\n\nSelf-contained.\n' > "$D/docs/c.md"
run accept C-A-1; assert_rc "DFL-16 accept after dropping the dependency" 0
expect_green "DFL-16 dependency dropped"

# ---------------------------------------------------------------- DFL-17 an external ID no copy holds
producer
consumer
printf '### C-A-1 — Uses a ghost\n- **kind:** req\n- **depends:** P-X-77\n\nBuilds on the ghost.\n' > "$D/docs/c.md"
expect_red "DFL-17 a depends entry no corpus holds" 'fact C-A-1 depends on P-X-77, which names no fact in the own docs or in the lock copies of the linked repositories (grp/producer)'
run accept C-A-1; assert_rc "DFL-17 a structure error stops accept" 1

# ---------------------------------------------------------------- search and pack stay usable beside external dependencies
producer
consumer
run show C-A-1 --deps 1; assert_rc "DFL-13 show --deps beside an external dependency" 0
run scopes; assert_rc "DFL-13 scopes beside an external dependency" 0

# ---------------------------------------------------------------- DFL-22 config and variable must agree in a CI job
producer
consumer
runenv() { # <env assignments as one string> : check with a scrubbed environment
  OUT="$(env -u CI -u DOCS_LINKED_REPOSITORIES $1 node "$SCRIPT" --root "$D" check 2>&1)" && RC=0 || RC=$?
}
runenv "CI=true"
assert_rc "DFL-22 linked repositories configured, variable unset, in CI (red)" 1
assert_contains "DFL-22 the message names the variable" 'DOCS_LINKED_REPOSITORIES is not "true"'
runenv "CI=true DOCS_LINKED_REPOSITORIES=false"
assert_rc "DFL-22 variable set to another value than true, in CI (red)" 1
runenv "CI=true DOCS_LINKED_REPOSITORIES=true"
assert_rc "DFL-22 configured and the variable true, in CI (green)" 0
runenv "CI=1"
assert_rc "DFL-22 CI set to a value other than true still counts as a CI job (red)" 1
assert_contains "DFL-22 and names the variable" 'DOCS_LINKED_REPOSITORIES is not "true"'
runenv "CI="
assert_rc "DFL-22 CI set but empty is not a CI job (green)" 0
runenv "DOCS_LINKED_REPOSITORIES=unset-outside-ci"
assert_rc "DFL-22 outside CI the variable is not read (green)" 0
runenv ""
assert_rc "DFL-22 outside CI nothing is required (green)" 0
cp "$D/.claude/docs-facts.json" "$WORK_DIR/cfg.keep"
printf '{ "testPaths": ["tests"] }\n' > "$D/.claude/docs-facts.json"
printf '### C-A-1 — Self contained\n- **kind:** req\n\nNo dependency.\n' > "$D/docs/c.md"
node "$SCRIPT" --root "$D" init >/dev/null
runenv "CI=true DOCS_LINKED_REPOSITORIES=true"
assert_rc "DFL-22 variable true with nothing configured, in CI (red)" 1
assert_contains "DFL-22 that message names the variable too" 'DOCS_LINKED_REPOSITORIES is "true" but'
runenv "CI=true"
assert_rc "DFL-22 nothing configured and the variable unset, in CI (green)" 0
runenv "DOCS_LINKED_REPOSITORIES=true"
assert_rc "DFL-22 variable true with nothing configured, outside CI (green)" 0

# ---------------------------------------------------------------- DFL-6, DFL-18, DFL-19 and DFL-20: the CI template text
job_block() { # <job name>: the lines of one top-level job
  awk -v j="$1:" '/^[[:space:]]*#/ { next } $0 == j { on = 1; print; next } on && /^[^[:space:]]/ { on = 0 } on { print }' "$TEMPLATE"
}
FETCH="$(job_block docs-linked-fetch)"
CMP="$(job_block docs-linked-compare)"
CMPREL="$(job_block docs-linked-compare-release)"
for j in docs-linked-fetch docs-linked-compare docs-linked-compare-release; do
  assert_eq "DFL-6 the template defines $j" "1" "$(grep -c "^$j:\$" "$TEMPLATE" || true)"
done
OUT="$FETCH"
assert_contains "DFL-6 the fetch job runs linked-fetch" "docs-facts.cjs linked-fetch"
assert_contains "DFL-6 the fetch job publishes the artifact" "linked-locks/"
assert_not_contains "DFL-6 the fetch job makes no commit" "git commit"
assert_not_contains "DFL-6 the fetch job makes no push" "git push"
OUT="$CMP"
assert_contains "DFL-18 the MR job runs linked-compare" "docs-facts.cjs linked-compare"
assert_contains "DFL-19 the merge-request job carries allow_failure: true" "allow_failure: true"
assert_contains "DFL-19 the merge-request job runs in merge-request pipelines" 'merge_request_event'
OUT="$CMPREL"
assert_contains "DFL-18 the release job runs linked-compare" "docs-facts.cjs linked-compare"
assert_not_contains "DFL-19 the release job has no allow_failure" "allow_failure"
assert_contains "DFL-19 the release job runs on the release tag" 'CI_COMMIT_TAG'
assert_contains "DFL-19 the release job runs on the release branch" 'chore\/release-v'
# DFL-21: every rule of every job carries the gate, so no job exists without the variable
assert_eq "DFL-21 the template has six rules" "6" "$(grep '^    - if: ' "$TEMPLATE" | grep -vc 'ONDEMAND_JOB' || true)"
assert_eq "DFL-21 every rule starts with the DOCS_LINKED_REPOSITORIES gate" "6" "$(grep -c '^    - if: .\$DOCS_LINKED_REPOSITORIES == "true" && ' "$TEMPLATE" || true)"
for j in docs-linked-fetch docs-linked-compare docs-linked-compare-release; do
  blk="$(job_block "$j")"
  # The leading exclusion rule of an on-demand API pipeline only removes the job; it is no way for the job to exist, so it needs no gate.
  n_if="$(printf '%s\n' "$blk" | grep '^    - if: ' | grep -vc 'ONDEMAND_JOB' || true)"
  n_gate="$(printf '%s\n' "$blk" | grep -c '^    - if: .\$DOCS_LINKED_REPOSITORIES == "true" && ' || true)"
  assert_eq "DFL-21 $j has rules and all of them carry the gate" "$n_if" "$n_gate"
  [ "$n_if" -ge 1 ] || fail "DFL-21 $j has a rules entry" "none found"
  assert_eq "DFL-21 $j has no unconditional when: always or rules-less form" "0" "$(printf '%s\n' "$blk" | grep -c '^  when: ' || true)"
done
# DFL-23: the setup is documented where the layer documents the config
DOCS_MD="$(cat "$REPO_ROOT/stack/docs/docs-facts.md" "$REPO_ROOT/stack/docs/README.md")"
OUT="$DOCS_MD"
assert_contains "DFL-23 the layer docs name the variable" 'DOCS_LINKED_REPOSITORIES'
assert_contains "DFL-23 the layer docs name the job token allowlist" 'job token allowlist'
OUT="$(cat "$TEMPLATE")"
assert_eq "DFL-19 allow_failure appears in the MR variant and the fetch job only" "2" "$(grep -c '^  allow_failure: true$' "$TEMPLATE" || true)"
assert_contains "DFL-8 the template documents the API base override" "AGENT_CORE_CI_SERVER_URL"
assert_contains "DFL-7 the template documents the job token allowlist" "CI_JOB_TOKEN"
# DFL-20: nothing names a concrete project or anything requirements-specific
assert_not_contains "DFL-20 the template names no requirements notion" "requirement"
# the tool also carries the separate requirements check, so only the linked-repositories code is scanned
LINKED_CODE="$(awk '/^\/\/ Linked repositories \(.*the only code/ { on = 1 } /^\/\/ Translation \(/ { on = 0 } on' "$SCRIPT")"
CASES=$((CASES + 1)); [ -n "$LINKED_CODE" ] || fail "DFL-20 the linked section was found" "empty scan range"
OUT="$(printf '%s\n' "$LINKED_CODE" | grep -n 'kekrop\|requirement\|implemented-by' || true)"
assert_eq "DFL-20 the tool names no concrete project and nothing requirements-specific" "" "$OUT"

# ---------------------------------------------------------------- the network half
OUT="$(node "$CASES_JS" "$SCRIPT" 2>&1)" && RC=0 || RC=$?
assert_rc "network cases (DFL-6, DFL-7, DFL-8, DFL-9, DFL-10, DFL-18, DFL-2)" 0
case "$OUT" in *"FAIL"*) fail "network cases" "a case failed" ;; esac
NET_OK="$(printf '%s\n' "$OUT" | grep -c '^OK ' || true)"
CASES=$((CASES + NET_OK))
[ "$NET_OK" -ge 20 ] || fail "network cases ran" "only $NET_OK cases reported OK"

# ---------------------------------------------------------------- report
if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT of $CASES assertions" >&2
  exit 1
fi
echo "OK: docs-facts linked repositories - $CASES assertions: config errors, unchanged output without linked repositories, plain-ID lookup in lock copies, copy errors (missing, invalid, unknown version), offline check/accept, duplicate IDs across corpora, no transitive expansion, pinned stamps (incl. assets), changed/deleted/unknown external facts red, fetch and compare against a fake GitLab (job token, API base override, branch as written, no partial artifact), CI template allow_failure only in the MR variant"
