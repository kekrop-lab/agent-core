#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for the cross-repository half of the requirements layer (Task #959), implemented
# in stack/docs/tooling/docs-facts.cjs on top of the linked-repositories mechanism: the package in another
# repository (requirements.linked), the package's implementing repositories (requirements.implementers,
# implemented-by, requirementIds), the cross-repository coverage and the change notification gate
# (command requirements-gate, CI job requirements-change-gate).
#
# Every case builds a world under a scratch directory: a package repository PKG and two implementing
# repositories A and B, each holding the other side's committed lock copy, and runs the REAL script with
# --root. Each red class is driven red (the message is asserted) and back to green. The gate cases build
# a real repository with a base commit and a head and feed the merge-request variables in.
#
# Lives at the repository ROOT, outside every vendored layer. Runs the WORKING-TREE copy of the script
# (DOCS_FACTS_SCRIPT overrides the path, used to prove that each red assertion fails on an unfixed tool).
#
# Needs: node and git; no network, no token.
# Usage: sh tests/requirements-xrepo.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
#
# Docs facts (docs/requirements) checked here:
#   REQ-XR-1 - the package location may name a linked repository through requirements.linked
#   REQ-XR-2 - a lock with requirements.path lists its requirement IDs in the key requirementIds
#   REQ-XR-3 - with requirements.linked, a requirement is a fact of the copy whose ID is in requirementIds
#   REQ-XR-4 - an implements name is resolved in the requirements of the copy and pinned with the copy's stamp
#   REQ-XR-5 - a pinned requirement stamp that differs from the copy's is red
#   REQ-XR-6 - a pinned requirement that is absent from the copy is red
#   REQ-XR-7 - a test file that references a requirement of the copy is red
#   REQ-XR-8 - check of the implementing repository raises no debt line and no failure for a requirement that no file names
#   REQ-XR-9 - the package lists its implementing repositories in requirements.implementers
#   REQ-XR-10 - without implementers the package behaves as a local package
#   REQ-XR-11 - a requirement names its implementing repositories in the item implemented-by
#   REQ-XR-12 - an approved requirement names at least one implementing repository, a draft may name none
#   REQ-XR-13 - the item implemented-by is outside the fingerprint, the stamp and the lock
#   REQ-XR-14 - the requirements an implementing repository names are read from the requirementPins of its lock copy
#   REQ-XR-15 - an approved requirement that an implementing repository named in implemented-by does not name is a debt of check
#   REQ-XR-16 - an approved requirement that a repository not named in implemented-by names is red
#   REQ-XR-17 - a draft requirement is never red in the cross-repository coverage
#   REQ-XR-18 - the package sees an implementing repository as of its committed lock copy
#   REQ-XR-19 - a CI job of the layer gates merge requests that change an approved requirement
#   REQ-XR-20 - the docs facts check fails when implementers and the variable REQUIREMENTS_CHANGE_GATE disagree
#   REQ-XR-21 - a merge request changes an approved requirement when its stamp differs at the head or it is gone (base and head packages by ID)
#   REQ-XR-22 - the affected repositories are those whose lock copy names a changed requirement, at the base or the head
#   REQ-XR-23 - the gate reads the merge request description from a predefined CI variable and calls no API
#   REQ-XR-24 - the gate fails unless the description references an Issue in each affected project
#   REQ-XR-25 - the gate does not check that the referenced Issue exists
#   REQ-XR-26 - the writing section states the cross-repository rules of the package
#   REQ-XR-28 - the adoption baseline works with requirements.linked as with a local package
#   REQ-XR-29 - a base commit that cannot be read fails the gate closed
#   REQ-XR-27 - the using section states how a package in another repository is named, pinned and updated
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

# CI runs this with CI=true; only the cases of REQ-XR-20 may set CI and the gate variable.
unset CI REQUIREMENTS_CHANGE_GATE DOCS_LINKED_REPOSITORIES CI_JOB_TOKEN \
  CI_MERGE_REQUEST_DESCRIPTION CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED CI_MERGE_REQUEST_DIFF_BASE_SHA \
  CI_MERGE_REQUEST_TARGET_BRANCH_NAME || true

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="${DOCS_FACTS_SCRIPT:-$REPO_ROOT/stack/docs/tooling/docs-facts.cjs}"
LAYER_DOC="$REPO_ROOT/stack/requirements/requirements.md"
TEMPLATE="$REPO_ROOT/stack/requirements/ci/requirements-change-gate.yml"
[ -f "$SCRIPT" ] || { echo "ERROR: docs-facts.cjs not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/requirements-xrepo-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0
N=0
W=""
PKG=""
A=""
B=""
D=""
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

# run <repo> <args...>: the real script against one repository of the world
run() { _r="$1"; shift; OUT="$(node "$SCRIPT" --root "$_r" "$@" 2>&1)" && RC=0 || RC=$?; }
expect_red() { # name repo needle
  run "$2" check
  assert_rc "$1 (red)" 1
  assert_contains "$1 (red message)" "$3"
}
expect_green() { # name repo
  run "$2" check
  assert_rc "$1 (green)" 0
  assert_contains "$1 (green ok line)" "OK:"
}
# Green with the debt line of REQ-CHK-20 at the given count: an approved requirement that is not yet
# named is no failure.
expect_debt() { # name repo count
  run "$2" check
  assert_rc "$1 (green)" 0
  assert_contains "$1 (green ok line)" "OK:"
  assert_contains "$1 (debt line)" "approved, not implemented: $3"
  assert_not_contains "$1 (no failure text)" "does not name it"
}
# setup step that must work; a failure is reported as a failed case instead of aborting the file
must() { # name repo args...
  _n="$1"; _r="$2"; shift 2
  run "$_r" "$@"
  CASES=$((CASES + 1))
  [ "$RC" -eq 0 ] && return 0
  # a failed setup step leaves nothing meaningful to assert after it: report it at once
  fail "setup: $_n" "command failed: $*"
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: setup step '$_n' (assertions so far: $CASES)" >&2
  exit 1
}

# --- fixture writers -------------------------------------------------------------------------------
write_pkg_config() { # [implementers-json]
  # (a default inside ${..:-..} would end at the first closing brace of the JSON)
  _impl='[ { "name": "app-a", "project": "grp/app-a" }, { "name": "app-b", "project": "grp/app-b" } ]'
  [ $# -eq 0 ] || _impl="$1"
  cat > "$PKG/.claude/docs-facts.json" <<EOF
{ "testPaths": ["tests"],
  "linkedRepositories": [
    { "project": "grp/app-a", "branch": "main", "copyPath": "vendor/app-a.lock" },
    { "project": "grp/app-b", "branch": "main", "copyPath": "vendor/app-b.lock" }
  ],
  "requirements": { "path": "docs/req", "implementers": $_impl } }
EOF
}
write_impl_config() { # repo
  cat > "$1/.claude/docs-facts.json" <<'EOF'
{ "testPaths": ["tests"],
  "linkedRepositories": [ { "project": "grp/pkg", "branch": "main", "copyPath": "vendor/pkg.lock" } ],
  "requirements": { "linked": "grp/pkg" } }
EOF
}
# RQ-1 approved (implemented by both apps), RQ-2 draft
write_pkg_req() { # [RQ-1 body] [RQ-1 implemented-by names]
  cat > "$PKG/docs/req/r.md" <<EOF
### RQ-1 — Login
- **kind:** req
- **status:** approved
- **implemented-by:** ${2:-app-a, app-b}

${1:-The user logs in.}

### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
}
write_impl() { # repo id implements-line
  { printf '%s\n\n' "$3"; cat <<EOF
### $2 — Implementation
- **kind:** info

The component does its part.
EOF
  } > "$1/docs/impl.md"
}
sync_a() { cp "$A/docs/facts.lock" "$PKG/vendor/app-a.lock"; }
sync_b() { cp "$B/docs/facts.lock" "$PKG/vendor/app-b.lock"; }
sync_pkg() { cp "$PKG/docs/facts.lock" "$A/vendor/pkg.lock"; cp "$PKG/docs/facts.lock" "$B/vendor/pkg.lock"; }
# jlock <repo> <js expression over L>: one value of a lock
jlock() { node -e 'const L = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log(String(eval(process.argv[2])));' "$1/docs/facts.lock" "$2" 2>/dev/null || echo LOCKERR; }

# world: PKG names RQ-1 for both apps; A and B both implement RQ-1; everything initialised and synced
world() {
  N=$((N + 1))
  W="$WORK_DIR/w$N"
  PKG="$W/pkg"; A="$W/a"; B="$W/b"
  mkdir -p "$PKG/docs/req" "$PKG/tests" "$PKG/vendor" "$PKG/.claude"
  for r in "$A" "$B"; do mkdir -p "$r/docs" "$r/tests" "$r/vendor" "$r/.claude"; write_impl_config "$r"; done
  write_pkg_config
  write_pkg_req
  # the first init needs a usable copy of each implementer; an empty lock is one
  printf '{"version":1,"facts":{},"tests":{}}\n' > "$PKG/vendor/app-a.lock"
  printf '{"version":1,"facts":{},"tests":{}}\n' > "$PKG/vendor/app-b.lock"
  must "pkg init" "$PKG" init
  sync_pkg
  write_impl "$A" APA-1 "implements: RQ-1"
  write_impl "$B" APB-1 "implements: RQ-1"
  must "A init" "$A" init
  must "B init" "$B" init
  sync_a; sync_b
  D="$PKG"
}

# ================================================================ REQ-XR-1 / REQ-XR-9 config
world
expect_green "the world is green: package and both implementers" "$PKG"
expect_green "implementer A" "$A"
expect_green "implementer B" "$B"

cfgcase() { # name json needle : a one-off config for the package
  printf '%s\n' "$2" > "$PKG/.claude/docs-facts.json"
  run "$PKG" check
  assert_rc "$1" 1
  assert_contains "$1 (message)" "$3"
}
LINKS='"linkedRepositories": [ { "project": "grp/app-a", "branch": "main", "copyPath": "vendor/app-a.lock" }, { "project": "grp/app-b", "branch": "main", "copyPath": "vendor/app-b.lock" } ]'
cfgcase "REQ-XR-1: path and linked together" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"linked\": \"grp/app-a\" } }" 'requirements.path and requirements.linked are both set'
cfgcase "REQ-XR-1: linked is not a string" "{ $LINKS, \"requirements\": { \"linked\": 5 } }" 'requirements.linked must be the project path'
cfgcase "REQ-XR-1: linked names no configured entry" "{ $LINKS, \"requirements\": { \"linked\": \"grp/nowhere\" } }" 'requirements.linked "grp/nowhere" names no entry of linkedRepositories'
cfgcase "REQ-XR-1: neither path nor linked" "{ $LINKS, \"requirements\": { \"implementers\": [ { \"name\": \"x\", \"self\": true } ] } }" 'requirements needs the key "path"'
cfgcase "REQ-XR-9: implementers together with linked" "{ $LINKS, \"requirements\": { \"linked\": \"grp/app-a\", \"implementers\": [ { \"name\": \"x\", \"self\": true } ] } }" 'requirements.implementers cannot be set together with requirements.linked'
IMPL_OK='{ "name": "app-a", "project": "grp/app-a" }'
cfgcase "REQ-XR-9: implementers is not an array" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": \"app-a\" } }" 'requirements.implementers must be a non-empty array'
cfgcase "REQ-XR-9: an entry is not an object" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": [ 3 ] } }" 'requirements.implementers[0] must be an object'
cfgcase "REQ-XR-9: a bad name" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": [ { \"name\": \"App_A\", \"project\": \"grp/app-a\" } ] } }" 'requirements.implementers[0].name must match'
cfgcase "REQ-XR-9: a name used twice" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": [ $IMPL_OK, { \"name\": \"app-a\", \"project\": \"grp/app-b\" } ] } }" 'requirements.implementers[1].name "app-a" is used twice'
cfgcase "REQ-XR-9: a project used twice" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": [ $IMPL_OK, { \"name\": \"other\", \"project\": \"grp/app-a\" } ] } }" 'requirements.implementers[1].project "grp/app-a" is used twice'
cfgcase "REQ-XR-9: self used twice" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": [ { \"name\": \"s1\", \"self\": true }, { \"name\": \"s2\", \"self\": true } ] } }" 'requirements.implementers[1].self is used twice'
cfgcase "REQ-XR-9: both project and self" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": [ { \"name\": \"s1\", \"self\": true, \"project\": \"grp/app-a\" } ] } }" 'needs exactly one of "project" and "self"'
cfgcase "REQ-XR-9: neither project nor self" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": [ { \"name\": \"s1\" } ] } }" 'needs exactly one of "project" and "self"'
cfgcase "REQ-XR-9: a project that is no linked repository" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"implementers\": [ { \"name\": \"s1\", \"project\": \"grp/else\" } ] } }" 'names no entry of linkedRepositories'
cfgcase "REQ-XR-9: an unknown key" "{ $LINKS, \"requirements\": { \"path\": \"docs/req\", \"nope\": 1 } }" 'unknown key "requirements.nope"'
write_pkg_config
expect_green "REQ-XR-9: the valid config is green again" "$PKG"

# ================================================================ REQ-XR-10 / REQ-XR-11 / REQ-XR-12 implemented-by
# without implementers the package is a local package
world
write_pkg_config_local() {
  cat > "$PKG/.claude/docs-facts.json" <<'EOF'
{ "testPaths": ["tests"], "requirements": { "path": "docs/req" } }
EOF
}
write_pkg_config_local
rm -f "$PKG/vendor/app-a.lock" "$PKG/vendor/app-b.lock"
run "$PKG" check
assert_rc "REQ-XR-10: implemented-by without implementers" 1
assert_contains "REQ-XR-10: names the fact" "requirement RQ-1 carries an implemented-by item but .claude/docs-facts.json lists no requirements.implementers"
assert_contains "REQ-XR-10: names the file" "docs/req/r.md"
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved

The user logs in.
EOF
run "$PKG" init
expect_debt "REQ-XR-10: the local rule applies (an approved requirement no file names is a debt, REQ-CHK-14)" "$PKG" 1
write_impl "$PKG" PI-1 "implements: RQ-1"
must "local init" "$PKG" init
expect_debt "REQ-XR-10: a local package with an implementation file has no debt" "$PKG" 0

world
chk() { # name needle : package rewritten by the caller, then red
  run "$PKG" check
  assert_rc "$1" 1
  assert_contains "$1 (message)" "$2"
}
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved

The user logs in.
EOF
chk "REQ-XR-12: an approved requirement without implemented-by" "approved requirement RQ-1 has no implemented-by item"
assert_contains "REQ-XR-12: names the file" "docs/req/r.md"
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved
- **implemented-by:** app-a, app-b

The user logs in.

### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
expect_green "REQ-XR-12: a draft may omit the item" "$PKG"
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved
- **implemented-by:** app-a, app-b

The user logs in.

### RQ-2 — Export
- **kind:** req
- **status:** draft
- **implemented-by:** app-a

Export the data.
EOF
expect_green "REQ-XR-12: a draft may carry the item" "$PKG"

world
w1() { # item lines for RQ-1 (after status)
  { printf '### RQ-1 — Login\n- **kind:** req\n- **status:** approved\n%s\n\nThe user logs in.\n' "$1"; } > "$PKG/docs/req/r.md"
}
w1 '- **implemented-by:** app-a, nobody'
chk "REQ-XR-11: a name the list does not hold" 'names "nobody", which requirements.implementers does not list'
assert_contains "REQ-XR-11: names the fact" "implemented-by of requirement RQ-1"
w1 '- **implemented-by:** app-a, app-a'
chk "REQ-XR-11: a duplicated name" "lists app-a more than once"
w1 '- **implemented-by:** app-a,'
chk "REQ-XR-11: an empty name" "has an empty entry"
w1 '- **implemented-by:**'
chk "REQ-XR-11: an empty value" "has an empty value"
w1 '- **implemented-by:** app-a
- **implemented-by:** app-b'
chk "REQ-XR-11: a second item" "metadata item out of position in RQ-1"
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **implemented-by:** app-a
- **status:** approved

The user logs in.
EOF
chk "REQ-XR-11: an item before the status" "metadata item out of position in RQ-1"
printf 'implements: RQ-1\n\n### IM-1 — Impl\n- **kind:** info\n- **status:** draft\n- **implemented-by:** app-a\n\nBody text.\n' > "$PKG/docs/impl.md"
write_pkg_req
chk "REQ-XR-11: an item on a fact that is no requirement" "fact IM-1 is not a requirement"
assert_contains "REQ-XR-11: names the item" "must not carry an implemented-by item"

# ================================================================ REQ-XR-13 outside fingerprint and lock
world
cp "$PKG/docs/facts.lock" "$W/lock.before"
write_pkg_req "The user logs in." "app-b"
expect_red "REQ-XR-13: dropping a name makes only the coverage red, nothing stale" "$PKG" "implementing repository app-a (grp/app-a) names approved requirement RQ-1"
assert_not_contains "REQ-XR-13: nothing is stale" "stale:"
write_pkg_req "The user logs in." "app-b, app-a"
expect_green "REQ-XR-13: reordering the names changes nothing" "$PKG"
must "REQ-XR-13 init after the edits" "$PKG" init
assert_eq "REQ-XR-13: the lock is byte-identical" "$(cat "$W/lock.before")" "$(cat "$PKG/docs/facts.lock")"
assert_eq "REQ-XR-13: no implemented-by in the lock" "false" "$(grep -c implemented "$PKG/docs/facts.lock" | sed 's/^0$/false/;s/^[1-9].*/true/')"

# ================================================================ REQ-XR-2 requirementIds
world
assert_eq "REQ-XR-2: init writes the sorted requirement IDs" "RQ-1,RQ-2" "$(jlock "$PKG" 'L.requirementIds.join(",")')"
node -e 'const fs=require("fs");const f=process.argv[1];const L=JSON.parse(fs.readFileSync(f,"utf8"));delete L.requirementIds;fs.writeFileSync(f,JSON.stringify(L,null,2)+"\n")' "$PKG/docs/facts.lock"
expect_red "REQ-XR-2: a lock without the key is red" "$PKG" "requirementIds is missing and must list the IDs under the package path docs/req"
run "$PKG" accept RQ-1
assert_rc "REQ-XR-2: accept rewrites the key" 0
assert_eq "REQ-XR-2: accept wrote the IDs" "RQ-1,RQ-2" "$(jlock "$PKG" 'L.requirementIds.join(",")')"
expect_green "REQ-XR-2: accept clears the failure" "$PKG"
# a new requirement makes the recorded list differ (and the new fact stale); init clears both
cat >> "$PKG/docs/req/r.md" <<'EOF'

### RQ-3 — Search
- **kind:** req
- **status:** draft

Search the data.
EOF
expect_red "REQ-XR-2: a requirement missing from the key is red" "$PKG" "requirementIds differs from the IDs under the package path"
must "REQ-XR-2: init clears it" "$PKG" init
expect_green "REQ-XR-2: green after init" "$PKG"
assert_eq "REQ-XR-2: three IDs" "RQ-1,RQ-2,RQ-3" "$(jlock "$PKG" 'L.requirementIds.join(",")')"
# the key where requirements.path is not set is malformed
node -e 'const fs=require("fs");const f=process.argv[1];const L=JSON.parse(fs.readFileSync(f,"utf8"));L.requirementIds=["RQ-1"];fs.writeFileSync(f,JSON.stringify(L,null,2)+"\n")' "$A/docs/facts.lock"
run "$A" check
assert_rc "REQ-XR-2: requirementIds in a lock of a repository without requirements.path" 1
assert_contains "REQ-XR-2: malformed, naming the key" 'unknown key "requirementIds"'
must "REQ-XR-2: init repairs it" "$A" init
expect_green "REQ-XR-2: A green again" "$A"
assert_eq "REQ-XR-2: A writes no key" "undefined" "$(jlock "$A" 'L.requirementIds')"

# ================================================================ REQ-XR-3 / 4 / 5 / 6 / 7 / 8 the implementing side
world
assert_eq "REQ-XR-4: A pins the stamp the copy gives" "$(jlock "$PKG" 'L.facts["RQ-1"].fingerprint')" "$(jlock "$A" 'L.requirementPins["docs/impl.md"]["RQ-1"]')"
expect_green "REQ-XR-4: a name found among the requirements of the copy" "$A"
write_impl "$A" APA-1 "implements: RQ-9"
expect_red "REQ-XR-4: a name that is no fact of the copy" "$A" "docs/impl.md:1: docs/impl.md implements RQ-9, which names no requirement of linked repository grp/pkg"
write_impl "$A" APA-1 "implements: APA-1"
expect_red "REQ-XR-4: a name that is an own fact" "$A" "docs/impl.md implements APA-1, which is an own fact of this repository, not a requirement of linked repository grp/pkg"
# a fact of the copy that is no requirement: the package holds an implementation fact PI-1
printf 'implements: RQ-1\n\n### PI-1 — Package part\n- **kind:** info\n\nThe package own part.\n' > "$PKG/docs/pimpl.md"
must "pkg init with an implementation fact" "$PKG" init
sync_pkg
write_impl "$A" APA-1 "implements: PI-1"
expect_red "REQ-XR-3: a fact of the copy that is not listed in requirementIds is no requirement" "$A" "implements PI-1, which is a fact of linked repository grp/pkg but no requirement"
write_impl "$A" APA-1 "implements: RQ-1"
must "A accept" "$A" accept APA-1
expect_green "REQ-XR-3: back to a real requirement" "$A"
# the copy lacks the key
node -e 'const fs=require("fs");const f=process.argv[1];const L=JSON.parse(fs.readFileSync(f,"utf8"));delete L.requirementIds;fs.writeFileSync(f,JSON.stringify(L,null,2)+"\n")' "$A/vendor/pkg.lock"
run "$A" check
assert_rc "REQ-XR-3: a copy without requirementIds" 1
assert_contains "REQ-XR-3: names the copy file" "vendor/pkg.lock: linked repository grp/pkg: lock copy has no requirementIds"
sync_pkg
node -e 'const fs=require("fs");const f=process.argv[1];const L=JSON.parse(fs.readFileSync(f,"utf8"));L.requirementIds.push("ZZ-9");fs.writeFileSync(f,JSON.stringify(L,null,2)+"\n")' "$A/vendor/pkg.lock"
run "$A" check
assert_rc "REQ-XR-3: requirementIds names an ID the facts do not hold" 1
assert_contains "REQ-XR-3: names the copy and the ID" "vendor/pkg.lock: linked repository grp/pkg: requirementIds names ZZ-9, which its facts do not hold"
sync_pkg
# the copy carries no status: an own status item is an error on an own fact
printf 'implements: RQ-1\n\n### APA-1 — Implementation\n- **kind:** info\n- **status:** draft\n\nThe component does its part.\n' > "$A/docs/impl.md"
expect_red "REQ-XR-1: the repository itself holds implementation facts only (a status item is refused)" "$A" "fact APA-1 is not a requirement"
write_impl "$A" APA-1 "implements: RQ-1"
expect_green "REQ-XR-1: green with an implementation fact" "$A"

# stale pin: the package edits RQ-1 and the copy is refreshed
world
write_pkg_req "The user logs in with a password."
must "pkg init after the edit" "$PKG" init
sync_pkg
run "$A" check
assert_rc "REQ-XR-5: a stale pin from the package copy" 1
assert_contains "REQ-XR-5: names file, requirement and project" "docs/impl.md:1: stale: docs/impl.md implements RQ-1 of linked repository grp/pkg (pinned requirement stamp differs from the current one"
must "REQ-XR-5: accept re-records" "$A" accept APA-1
expect_green "REQ-XR-5: green after accept" "$A"
# a requirement deleted from the package
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
must "pkg init after the deletion" "$PKG" init
sync_pkg
run "$A" check
assert_rc "REQ-XR-6: a pinned requirement gone from the copy" 1
assert_contains "REQ-XR-6: says gone and names file, requirement, project" "docs/impl.md implements RQ-1, but that requirement is gone from linked repository grp/pkg"
write_impl "$A" APA-1 "implements: RQ-2"
must "A accept after renaming" "$A" accept APA-1
expect_green "REQ-XR-6: naming a live requirement is green" "$A"

# test references and no implemented-check
world
printf 'covers RQ-1\n' > "$A/tests/t.txt"
expect_red "REQ-XR-7: a test file that contains a requirement of the copy" "$A" "test file tests/t.txt references requirement RQ-1 directly"
printf 'implements: RQ-1\n\n### PI-1 — Package part\n- **kind:** info\n\nThe package own part.\n' > "$PKG/docs/pimpl.md"
must "pkg init with an implementation fact" "$PKG" init
sync_pkg
printf 'covers APA-1; PI-1 is a fact of the copy that is no requirement; PI-9 is nothing\n' > "$A/tests/t.txt"
must "A accept the test reference" "$A" accept APA-1
expect_green "REQ-XR-7: a test naming an own fact, a non-requirement fact of the copy and an unknown ID is fine" "$A"
# REQ-XR-8: RQ-1 is approved in the package and no file of B names it
rm -f "$B/docs/impl.md"
must "B init without any implementation" "$B" init
expect_green "REQ-XR-8: an approved requirement that no file names is no failure here" "$B"
assert_not_contains "REQ-XR-8: and no debt line either, the copy carries no status" "approved, not implemented"

# ================================================================ REQ-XR-14..18 coverage across repositories
world
# B stops implementing; the package still sees the old copy (REQ-XR-18)
rm -f "$B/docs/impl.md"
must "B init" "$B" init
expect_green "REQ-XR-18: the package sees B as of its committed copy" "$PKG"
sync_b
expect_debt "REQ-XR-15: an approved requirement that a named repository does not name is a debt, not a failure" "$PKG" 1
assert_not_contains "REQ-XR-15: the debt names no repository" "app-a (grp/app-a)"
# a requirement unnamed by two listed repositories still counts once (REQ-CHK-20)
write_impl "$A" APA-1 "implements: RQ-2"
must "A init without RQ-1" "$A" init
sync_a
expect_debt "REQ-CHK-20: unnamed by two repositories counts once" "$PKG" 1
write_impl "$A" APA-1 "implements: RQ-1"
must "A init with RQ-1 again" "$A" init
sync_a
write_impl "$B" APB-1 "implements: RQ-1"
must "B init again" "$B" init
expect_debt "REQ-XR-18: still a debt until the copy is refreshed" "$PKG" 1
sync_b
expect_debt "REQ-XR-15: no debt once the refreshed copy names it" "$PKG" 0
# a requirement named in any file counts (REQ-XR-14)
printf 'implements: RQ-1\n\n### APB-2 — Second part\n- **kind:** info\n\nAnother part.\n' > "$B/docs/second.md"
write_impl "$B" APB-1 "implements: RQ-2"
must "B init with a second file" "$B" init
sync_b
expect_green "REQ-XR-14: a name in any file of the copy's requirementPins counts (RQ-1 via second.md, RQ-2 draft)" "$PKG"
# a repository not in implemented-by that names the requirement (REQ-XR-16)
write_pkg_req "The user logs in." "app-a"
must "pkg init" "$PKG" init
expect_red "REQ-XR-16: a repository not named in implemented-by that names the requirement" "$PKG" "implementing repository app-b (grp/app-b) names approved requirement RQ-1, but its implemented-by does not list app-b"
assert_not_contains "REQ-XR-16: a listed repository is not reported" "implementing repository app-a (grp/app-a) names"
write_pkg_req "The user logs in." "app-a, app-b"
must "pkg init back" "$PKG" init
expect_green "REQ-XR-16: green with both listed" "$PKG"
# a copy without requirementPins names nothing (REQ-XR-14)
printf '{"version":1,"facts":{},"tests":{}}\n' > "$PKG/vendor/app-b.lock"
expect_debt "REQ-XR-14: a copy without requirementPins names nothing" "$PKG" 1
sync_b
# an implementer whose copy is missing is one error naming the copy, not a coverage error per requirement
rm -f "$PKG/vendor/app-b.lock"
run "$PKG" check
assert_rc "REQ-XR-14: a missing copy of an implementer" 1
assert_contains "REQ-XR-14: names the copy" "vendor/app-b.lock: linked repository grp/app-b: lock copy is missing"
assert_not_contains "REQ-XR-14: no coverage line from a copy that cannot be read" "does not name it"
assert_not_contains "REQ-XR-14: and no debt counted from a copy that cannot be read" "approved, not implemented: 1"
assert_not_contains "REQ-XR-14: no crash" "TypeError"
sync_b
# only implementer copies have their pins read (REQ-XR-14): a third linked repository naming RQ-1 is ignored
cat > "$PKG/.claude/docs-facts.json" <<'EOF'
{ "testPaths": ["tests"],
  "linkedRepositories": [
    { "project": "grp/app-a", "branch": "main", "copyPath": "vendor/app-a.lock" },
    { "project": "grp/app-b", "branch": "main", "copyPath": "vendor/app-b.lock" },
    { "project": "grp/other", "branch": "main", "copyPath": "vendor/other.lock" }
  ],
  "requirements": { "path": "docs/req", "implementers": [ { "name": "app-a", "project": "grp/app-a" }, { "name": "app-b", "project": "grp/app-b" } ] } }
EOF
cp "$A/docs/facts.lock" "$PKG/vendor/other.lock"
node -e 'const fs=require("fs");const f=process.argv[1];const L=JSON.parse(fs.readFileSync(f,"utf8"));L.facts={"OT-1":L.facts["APA-1"]};L.requirementPins={"x.md":{"RQ-1":"0123456789abcdef"}};fs.writeFileSync(f,JSON.stringify(L,null,2)+"\n")' "$PKG/vendor/other.lock"
expect_green "REQ-XR-14: the pins of a linked repository that is no implementer are tolerated and ignored" "$PKG"
write_pkg_config
# draft requirements are never red (REQ-XR-17)
write_pkg_req "The user logs in."
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved
- **implemented-by:** app-a, app-b

The user logs in.

### RQ-2 — Export
- **kind:** req
- **status:** draft
- **implemented-by:** app-a

Export the data.
EOF
write_impl "$B" APB-1 "implements: RQ-2, RQ-1"
must "B init naming the draft" "$B" init
sync_b
expect_green "REQ-XR-17: a repository naming a draft not listed for it, and a listed one that does not name it" "$PKG"

# the package itself as an implementer (REQ-XR-12, REQ-XR-14 self)
world
cat > "$PKG/.claude/docs-facts.json" <<'EOF'
{ "testPaths": ["tests"],
  "linkedRepositories": [
    { "project": "grp/app-a", "branch": "main", "copyPath": "vendor/app-a.lock" },
    { "project": "grp/app-b", "branch": "main", "copyPath": "vendor/app-b.lock" }
  ],
  "requirements": { "path": "docs/req", "implementers": [ { "name": "pkg", "self": true }, { "name": "app-a", "project": "grp/app-a" }, { "name": "app-b", "project": "grp/app-b" } ] } }
EOF
write_pkg_req "The user logs in." "pkg, app-a, app-b"
must "pkg init" "$PKG" init
expect_debt "REQ-XR-14: self is named only through the own implements lines (otherwise a debt)" "$PKG" 1
write_impl "$PKG" PI-1 "implements: RQ-1"
must "pkg init with the own implementation" "$PKG" init
expect_green "REQ-XR-12: the package may name itself" "$PKG"

# ================================================================ REQ-XR-20 the CI variable
world
ci() { # name var-value-or-unset rc needle repo
  if [ "$2" = unset ]; then
    OUT="$(env CI=true DOCS_LINKED_REPOSITORIES=true node "$SCRIPT" --root "$5" check 2>&1)" && RC=0 || RC=$?
  else
    OUT="$(env CI=true DOCS_LINKED_REPOSITORIES=true REQUIREMENTS_CHANGE_GATE="$2" node "$SCRIPT" --root "$5" check 2>&1)" && RC=0 || RC=$?
  fi
  assert_rc "$1" "$3"
  assert_contains "$1 (message)" "$4"
}
ci "REQ-XR-20: implementers without the variable in a CI job" unset 1 "REQUIREMENTS_CHANGE_GATE is not \"true\"" "$PKG"
ci "REQ-XR-20: implementers with the variable set to another value" yes 1 "REQUIREMENTS_CHANGE_GATE is not \"true\"" "$PKG"
ci "REQ-XR-20: implementers with the variable true" true 0 "OK:" "$PKG"
ci "REQ-XR-20: the variable true and no implementers" true 1 "REQUIREMENTS_CHANGE_GATE is \"true\" but .claude/docs-facts.json lists no requirements.implementers" "$A"
ci "REQ-XR-20: no implementers and no variable" unset 0 "OK:" "$A"
run "$PKG" check
assert_rc "REQ-XR-20: outside CI the variable is not read" 0
OUT="$(env REQUIREMENTS_CHANGE_GATE=true node "$SCRIPT" --root "$A" check 2>&1)" && RC=0 || RC=$?
assert_rc "REQ-XR-20: outside CI the variable true is not read either" 0

# ================================================================ REQ-XR-19 the CI template
CASES=$((CASES + 1)); [ -f "$TEMPLATE" ] || fail "REQ-XR-19" "CI template not found: $TEMPLATE"
OUT="$(cat "$TEMPLATE")"; RC=0
assert_contains "REQ-XR-19: the job name" "requirements-change-gate:"
assert_contains "REQ-XR-19: created only for the variable and a merge-request pipeline" "- if: '\$REQUIREMENTS_CHANGE_GATE == \"true\" && \$CI_PIPELINE_SOURCE == \"merge_request_event\"'"
assert_eq "REQ-XR-19: exactly two rules: the exclusion rule of UI-WEB-142 first, then the gated one" "2" "$(grep -c '^    - if:' "$TEMPLATE")"
assert_eq "REQ-XR-19 UI-WEB-142: the first rule is the exclusion rule, exactly, with when: never" "    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'
      when: never" "$(grep -A1 -m1 '^    - if:' "$TEMPLATE")"
assert_eq "REQ-XR-19: the second rule is the gated one" "    - if: '\$REQUIREMENTS_CHANGE_GATE == \"true\" && \$CI_PIPELINE_SOURCE == \"merge_request_event\"'" "$(grep '^    - if:' "$TEMPLATE" | sed -n 2p)"
assert_not_contains "REQ-XR-19: no fallback rule that always creates it" "when: always"
assert_contains "REQ-XR-19: the job runs the gate command" "docs-facts.cjs requirements-gate"
assert_not_contains "REQ-XR-23: the job uses no token" "CI_JOB_TOKEN"
assert_not_contains "REQ-XR-23: the job makes no API request" "curl"
assert_not_contains "REQ-XR-23: the job calls no API" "/api/v4"

# ================================================================ gate: REQ-XR-21..25
G_TIME=0
git_in() { _d="$1"; shift; git -c core.autocrlf=false -c user.name=t -c user.email=t@t.invalid -C "$_d" "$@"; }
gworld() { # a world whose package is a repository with a base commit; BASE is that commit
  world
  git_in "$PKG" init -q
  git_in "$PKG" add -A
  git_in "$PKG" commit -q -m base
  BASE="$(git_in "$PKG" rev-parse HEAD)"
}
gate() { # description [truncated]
  OUT="$(env CI_MERGE_REQUEST_DIFF_BASE_SHA="$BASE" CI_MERGE_REQUEST_DESCRIPTION="$1" CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED="${2:-false}" node "$SCRIPT" --root "$PKG" requirements-gate 2>&1)" && RC=0 || RC=$?
}
gate_red() { # name description needle [truncated]
  gate "$2" "${4:-false}"
  assert_rc "$1 (red)" 1
  assert_contains "$1 (message)" "$3"
}
gate_green() { # name description
  gate "$2"
  assert_rc "$1 (green)" 0
  assert_contains "$1 (ok line)" "OK:"
}

gworld
gate_green "REQ-XR-21: no change at all" ""
write_pkg_req "The user logs in with a password."
gate_red "REQ-XR-24: an edited approved requirement and an empty description" "" "affected implementing repository grp/app-a has no Issue reference grp/app-a#<iid> in the merge request description"
assert_contains "REQ-XR-24: names the second project too" "affected implementing repository grp/app-b has no Issue reference"
assert_contains "REQ-XR-24: names the changed requirement" "changed approved requirement(s) RQ-1"
gate_red "REQ-XR-24: one project referenced, the other still named" "Docs: grp/app-a#12" "affected implementing repository grp/app-b has no Issue reference"
assert_not_contains "REQ-XR-24: the referenced project is not named" "grp/app-a has no"
gate_green "REQ-XR-24: both projects referenced" "Issues grp/app-a#12 and grp/app-b#3."
gate_green "REQ-XR-24: a reference inside punctuation and lines" "(grp/app-a#1)
- grp/app-b#22,"
gate_red "REQ-XR-24: a project path with a longer prefix is no reference" "xgrp/app-a#12 and grp/app-b#3" "affected implementing repository grp/app-a has no Issue reference"
gate_red "REQ-XR-24: a space before the number is no reference" "grp/app-a #12 and grp/app-b#3" "affected implementing repository grp/app-a has no Issue reference"
gate_red "REQ-XR-24: digits followed by letters are no reference" "grp/app-a#12abc and grp/app-b#3" "affected implementing repository grp/app-a has no Issue reference"
gate_red "REQ-XR-24: no digits is no reference" "grp/app-a# and grp/app-b#3" "affected implementing repository grp/app-a has no Issue reference"
gate_red "REQ-XR-24: a longer project path is no reference" "grp/app-a-extra#4 and grp/app-b#3" "affected implementing repository grp/app-a has no Issue reference"
gate_red "REQ-XR-23: a truncated description is said to be cut" "" "the description was cut by GitLab (CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED is \"true\"), so the references have to stand early in it" true
gate "grp/app-a#1"; assert_not_contains "REQ-XR-23: an untruncated description is not said to be cut" "was cut"
# no token, no network: the gate ran above without CI_JOB_TOKEN and without any server
gate_green "REQ-XR-25: the Issue is not looked up (a reference to an Issue that cannot exist passes)" "grp/app-a#999999 grp/app-b#999999"

# what is no change (REQ-XR-21)
gworld
# B names the draft RQ-2 as well, so a wrongly counted draft would make B affected
write_impl "$B" APB-1 "implements: RQ-1, RQ-2"
must "B init naming the draft" "$B" init
sync_b
git_in "$PKG" add -A
git_in "$PKG" commit -q -m draft-named
BASE="$(git_in "$PKG" rev-parse HEAD)"
write_pkg_req "The user logs in." "app-a, app-b"
sed 's/status: approved/status: draft/' "$PKG/docs/req/r.md" > "$W/r.tmp" && cp "$W/r.tmp" "$PKG/docs/req/r.md"
gate_green "REQ-XR-21: a status change alone is no change" ""
write_pkg_req "The user logs in." "app-a"
gate_green "REQ-XR-21: an implemented-by change alone is no change" ""
write_pkg_req "The user logs in." "app-a, app-b"
cat >> "$PKG/docs/req/r.md" <<'EOF'

### RQ-3 — Search
- **kind:** req
- **status:** approved
- **implemented-by:** app-a

Search the data.
EOF
gate_green "REQ-XR-21: a new requirement is no change" ""
# a draft at the base that is edited is no change
write_pkg_req "The user logs in." "app-a, app-b"
sed 's/Export the data\./Export the data as CSV./' "$PKG/docs/req/r.md" > "$W/r.tmp" && cp "$W/r.tmp" "$PKG/docs/req/r.md"
gate_green "REQ-XR-21: a requirement that was a draft at the base is no change" ""
# removal
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
gate_red "REQ-XR-21: a removed approved requirement is a change" "" "changed approved requirement(s) RQ-1"
# an asset change counts like a body change
gworld
mkdir -p "$PKG/docs/req/assets"
printf 'v1\n' > "$PKG/docs/req/assets/login.txt"
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **assets:** docs/req/assets/login.txt
- **status:** approved
- **implemented-by:** app-a, app-b

The user logs in.

### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
must "pkg init with an asset" "$PKG" init
sync_pkg
git_in "$PKG" add -A
git_in "$PKG" commit -q -m asset
BASE="$(git_in "$PKG" rev-parse HEAD)"
gate_green "REQ-XR-21: unchanged asset" ""
printf 'v2\n' > "$PKG/docs/req/assets/login.txt"
gate_red "REQ-XR-21: a changed asset of an approved requirement is a change" "" "changed approved requirement(s) RQ-1"

# affected repositories (REQ-XR-22): by the copy, not by implemented-by; the package itself never
gworld
write_pkg_req "The user logs in." "app-a"
git_in "$PKG" add -A
git_in "$PKG" commit -q -m two
BASE="$(git_in "$PKG" rev-parse HEAD)"
write_pkg_req "The user logs in again." "app-a"
gate_red "REQ-XR-22: B names RQ-1 in its copy though implemented-by omits it" "grp/app-a#1" "affected implementing repository grp/app-b has no Issue reference"
# a repository whose copy does not name the changed requirement at the base or the head is not affected
rm -f "$B/docs/impl.md"
must "B init without implementation" "$B" init
sync_b
git_in "$PKG" add -A
git_in "$PKG" commit -q -m b-stopped
BASE="$(git_in "$PKG" rev-parse HEAD)"
write_pkg_req "The user logs in a third time." "app-a"
gate_green "REQ-XR-22: only repositories whose lock copy names the requirement are listed" "grp/app-a#1"
cat > "$PKG/.claude/docs-facts.json" <<'EOF'
{ "testPaths": ["tests"],
  "linkedRepositories": [
    { "project": "grp/app-a", "branch": "main", "copyPath": "vendor/app-a.lock" },
    { "project": "grp/app-b", "branch": "main", "copyPath": "vendor/app-b.lock" }
  ],
  "requirements": { "path": "docs/req", "implementers": [ { "name": "pkg", "self": true }, { "name": "app-a", "project": "grp/app-a" }, { "name": "app-b", "project": "grp/app-b" } ] } }
EOF
write_pkg_req "The user logs in once more." "pkg, app-a"
write_impl "$PKG" PI-1 "implements: RQ-1"
gate_green "REQ-XR-22: the entry with self is never listed" "grp/app-a#1"
assert_not_contains "REQ-XR-22: self is not named" "pkg has no"

# gate preconditions
OUT="$(node "$SCRIPT" --root "$PKG" requirements-gate 2>&1)" && RC=0 || RC=$?
assert_rc "REQ-XR-23: without the base variable the gate refuses" 1
assert_contains "REQ-XR-23: names the variable" "CI_MERGE_REQUEST_DIFF_BASE_SHA is not set to a commit id"
OUT="$(env CI_MERGE_REQUEST_DIFF_BASE_SHA=0123456789abcdef0123456789abcdef01234567 node "$SCRIPT" --root "$PKG" requirements-gate 2>&1)" && RC=0 || RC=$?
assert_rc "REQ-XR-23: a base commit that is not in the clone" 1
assert_contains "REQ-XR-23: asks for the full history" "GIT_DEPTH: 0"
assert_contains "REQ-XR-29: the unfetched base names the variable" "named by CI_MERGE_REQUEST_DIFF_BASE_SHA"
assert_contains "REQ-XR-29: and says history has to be fetched" "enough history has to be fetched"
OUT="$(env CI_MERGE_REQUEST_DIFF_BASE_SHA= node "$SCRIPT" --root "$PKG" requirements-gate 2>&1)" && RC=0 || RC=$?
assert_rc "REQ-XR-29: an empty base variable fails the gate" 1
assert_contains "REQ-XR-29: names the variable" "CI_MERGE_REQUEST_DIFF_BASE_SHA is not set to a commit id"
OUT="$(node "$SCRIPT" --root "$A" requirements-gate 2>&1)" && RC=0 || RC=$?
assert_rc "REQ-XR-29: fail closed even where the head has no implementers" 1
assert_contains "REQ-XR-29: names the variable there too" "CI_MERGE_REQUEST_DIFF_BASE_SHA"

# a base that is readable but holds no requirements configuration has nothing to compare (REQ-XR-29)
gworld
mv "$PKG/.claude/docs-facts.json" "$W/cfg.bak"
git_in "$PKG" add -A
git_in "$PKG" commit -q -m noconfig
BASE="$(git_in "$PKG" rev-parse HEAD)"
mv "$W/cfg.bak" "$PKG/.claude/docs-facts.json"
write_pkg_req "The user logs in with a password."
gate_green "REQ-XR-29: a readable base without requirements configuration passes" ""
assert_contains "REQ-XR-29: nothing is changed" "OK: 0 changed approved requirement(s)"

# the merge request cannot hide an affected repository by editing what the gate reads (REQ-XR-21, REQ-XR-22)
gworld
write_pkg_req "The user logs in with a password."
printf '{"version":1,"facts":{},"tests":{}}\n' > "$PKG/vendor/app-a.lock"
printf '{"version":1,"facts":{},"tests":{}}\n' > "$PKG/vendor/app-b.lock"
gate_red "REQ-XR-22: lock copies replaced by pin-less ones in the same MR" "" "affected implementing repository grp/app-a has no Issue reference"
assert_contains "REQ-XR-22: the other copy too" "affected implementing repository grp/app-b has no Issue reference"
gate_green "REQ-XR-22: the union still passes once both are referenced" "grp/app-a#1 grp/app-b#2"

# a copy that names the requirement only at the head (the MR brings B's pins in) still counts
gworld
printf '{"version":1,"facts":{},"tests":{}}\n' > "$PKG/vendor/app-b.lock"
git_in "$PKG" add -A
git_in "$PKG" commit -q -m b-copy-empty
BASE="$(git_in "$PKG" rev-parse HEAD)"
sync_b
write_pkg_req "The user logs in with a password."
gate_red "REQ-XR-22: a repository named only by the head's copy is affected" "grp/app-a#1" "affected implementing repository grp/app-b has no Issue reference"

gworld
write_pkg_config '[ { "name": "app-b", "project": "grp/app-b" } ]'
write_pkg_req "The user logs in with a password." "app-b"
gate_red "REQ-XR-22: an implementers entry removed in the same MR" "grp/app-b#2" "affected implementing repository grp/app-a has no Issue reference"
cat > "$PKG/.claude/docs-facts.json" <<'EOF'
{ "testPaths": ["tests"],
  "linkedRepositories": [
    { "project": "grp/app-a", "branch": "main", "copyPath": "vendor/app-a.lock" },
    { "project": "grp/app-b", "branch": "main", "copyPath": "vendor/app-b.lock" }
  ],
  "requirements": { "path": "docs/req" } }
EOF
cat > "$PKG/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved

The user logs in with a password.

### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
write_impl "$PKG" PI-1 "implements: RQ-1"
gate_red "REQ-XR-22: the whole implementers key removed in the same MR" "" "affected implementing repository grp/app-a has no Issue reference"

gworld
mkdir -p "$PKG/docs/req2"
cp "$PKG/docs/req/r.md" "$PKG/docs/req2/r.md"
rm -f "$PKG/docs/req/r.md"
sed 's#"docs/req"#"docs/req2"#' "$PKG/.claude/docs-facts.json" > "$W/cfg.tmp" && cp "$W/cfg.tmp" "$PKG/.claude/docs-facts.json"
gate_green "REQ-XR-21: a package moved without an edit is no change" ""
assert_contains "REQ-XR-21: compared by ID, nothing changed" "OK: 0 changed approved requirement(s)"
sed 's/The user logs in\./The user logs in with a password./' "$PKG/docs/req2/r.md" > "$W/r.tmp" && cp "$W/r.tmp" "$PKG/docs/req2/r.md"
gate_red "REQ-XR-21: a package moved together with an edit is still a change" "" "affected implementing repository grp/app-a has no Issue reference"
assert_contains "REQ-XR-21: the changed requirement is named" "changed approved requirement(s) RQ-1"
rm -f "$PKG/docs/req2/r.md"
printf '### RQ-2 — Export\n- **kind:** req\n- **status:** draft\n- **implemented-by:** app-a\n\nExport the data.\n' > "$PKG/docs/req2/r.md"
gate_red "REQ-XR-21: a requirement missing under the moved path is removed" "" "changed approved requirement(s) RQ-1"

# ================================================================ REQ-XR-28 the baseline under requirements.linked
BL=".claude/req-baseline.json"
write_old_a() { # file id: a req fact without implements, in the implementing repository
  cat > "$A/docs/$1" <<EOF
### $2 — Old area
- **kind:** req

Behaviour that existed before the layer was adopted.
EOF
}
write_a_config() { # baseline-key-json-fragment
  cat > "$A/.claude/docs-facts.json" <<EOF
{ "testPaths": ["tests"], "baseRef": "base",
  "linkedRepositories": [ { "project": "grp/pkg", "branch": "main", "copyPath": "vendor/pkg.lock" } ],
  "requirements": { "linked": "grp/pkg"$1 } }
EOF
}
write_bl() { # entries... (sorted by the caller)
  { printf '{\n  "files": ['
    _first=1
    for e in "$@"; do [ "$_first" = 1 ] || printf ','; _first=0; printf '\n    "%s"' "$e"; done
    [ $# -eq 0 ] || printf '\n  '
    printf ']\n}\n'; } > "$A/$BL"
}
acheck() { # name rc needle : check of A, in a CI job when CIV is set
  OUT="$(env CI="${CIV:-}" DOCS_LINKED_REPOSITORIES=true CI_MERGE_REQUEST_TARGET_BRANCH_NAME="${MRT:-}" CI_MERGE_REQUEST_DIFF_BASE_SHA="${MRB:-}" node "$SCRIPT" --root "$A" check 2>&1)" && RC=0 || RC=$?
  assert_rc "$1" "$2"
  assert_contains "$1 (message)" "$3"
}
CIV=""; MRT=""; MRB=""
world
write_a_config ", \"baseline\": \"$BL\""
write_old_a old1.md OLD-1
printf 'covers OLD-1 OLD-2\n' > "$A/tests/t.txt"
must "A init" "$A" init
acheck "REQ-XR-28: the key is accepted with linked; without a baseline the file is red" 1 'docs/old1.md holds req fact OLD-1 but has no "implements:" line'
assert_not_contains "REQ-XR-28: no config error" "config:"
run "$A" baseline
assert_rc "REQ-XR-28: the baseline command records under linked" 0
assert_contains "REQ-XR-28: it reports the count" "baseline: wrote $BL (1 file(s))"
assert_eq "REQ-XR-28: the recorded entry" "docs/old1.md" "$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).files.join(","))' "$A/$BL")"
must "A init after recording" "$A" init
acheck "REQ-XR-28: a listed file is exempt (green)" 0 "OK:"
assert_contains "REQ-XR-28: the count line" "baseline: 1 file(s) still without implements"
# a file outside the baseline is not exempt
write_old_a old2.md OLD-2
must "A init with a second old file" "$A" init
acheck "REQ-XR-28: a file outside the baseline is red" 1 'docs/old2.md holds req fact OLD-2 but has no "implements:" line'
rm -f "$A/docs/old2.md"
# a stale entry: the listed file is linked now
printf 'implements: RQ-1\n\n' | cat - "$A/docs/old1.md" > "$W/old1.tmp" && cp "$W/old1.tmp" "$A/docs/old1.md"
must "A init after linking" "$A" init
acheck "REQ-XR-28: a linked file still in the baseline is a stale entry" 1 "stale baseline entry docs/old1.md now carries an implements: line"
# growth against the base in a merge-request pipeline
world
write_a_config ", \"baseline\": \"$BL\""
write_old_a old1.md OLD-1
printf 'covers OLD-1 OLD-2\n' > "$A/tests/t.txt"
write_bl docs/old1.md
must "A init" "$A" init
git_in "$A" init -q
git_in "$A" checkout -q -b base
git_in "$A" add -A
git_in "$A" commit -q -m base
git_in "$A" checkout -q -b head
write_old_a old2.md OLD-2
write_bl docs/old1.md docs/old2.md
must "A init on head" "$A" init
CIV=1; MRB="$(git -C "$A" rev-parse base)"
acheck "REQ-XR-28: a baseline that grew against the base is red in a CI job" 1 "baseline entry docs/old2.md is not in the baseline $BL at the base of \"$MRB\""
CIV=""; MRB=""
write_bl docs/old1.md
rm -f "$A/docs/old2.md"
must "A init shrunk" "$A" init
CIV=1; MRB="$(git -C "$A" rev-parse base)"
acheck "REQ-XR-28: an unchanged baseline passes the comparison" 0 "OK:"
CIV=""; MRB=""

# ================================================================ REQ-XR-26 / REQ-XR-27 layer document
section() { awk -v a="<!-- id: $1 -->" -v b="<!-- id: $2 -->" '$0 == a { on = 1; next } $0 == b { on = 0 } on' "$LAYER_DOC"; }
OUT="$(section writing using)"; RC=0
for needle in 'requirements.implementers' '`self: true`' 'implemented-by' 'at least one implementing repository' 'a draft may name none' 'every repository in its `implemented-by`' 'a repository not in its `implemented-by`' 'requirements-change-gate' '<project path>#<iid>' 'REQUIREMENTS_CHANGE_GATE'; do
  CASES=$((CASES + 1)); case "$OUT" in *"$needle"*) ;; *) fail "REQ-XR-26 writing section" "lacks: $needle" ;; esac
done
OUT="$(awk '$0 == "<!-- id: using -->" { on = 1; next } on' "$LAYER_DOC")"
for needle in 'requirements.linked' 'lock copy' 'pinned from it' 'unchanged artifact of the fetch job' 'job-artifact tool' 'never by hand' '`accept` a fact of the file' 'never a requirement' 'lock copy of this repository too' 'job token allowlist'; do
  CASES=$((CASES + 1)); case "$OUT" in *"$needle"*) ;; *) fail "REQ-XR-27 using section" "lacks: $needle" ;; esac
done

# ================================================================ report
if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT of $CASES assertions" >&2
  exit 1
fi
echo "OK: requirements-xrepo - $CASES assertions: requirements.linked and requirements.implementers config errors, implemented-by item rules, requirementIds in the lock, the implementing side (lookup in the copy, pins, stale, gone, test references), cross-repository coverage in both directions with drafts, self and committed copies, the CI variable agreement, the CI template, the change gate (changed set, affected set, reference matching, truncation, preconditions), layer document sections"
