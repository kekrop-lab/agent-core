#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for the requirements check of a local package (Task #958), implemented in
# stack/docs/tooling/docs-facts.cjs and switched on by the config key requirements.path.
#
# Every case builds a small fixture repository under a scratch directory (docs/req = the requirements
# package, docs/*.md = implementation facts, tests/) and runs the REAL script against it with --root.
# Each red class is driven red (the message is asserted: it names the file or fact and the requirement)
# and then back to green by undoing the defect. The same file also asserts that, with the config key
# absent, the tool treats the layer's lines as ordinary text.
#
# Lives at the repository ROOT, outside every vendored layer: consumers vendor the script, never this
# repository's test of it. Runs the WORKING-TREE copy of the script (DOCS_FACTS_SCRIPT overrides the
# path, used to prove that each red assertion fails on an unfixed tool).
#
# Needs: node (present in the agent-core-ci image); no network, no token, no git history.
# Usage: sh tests/requirements-check.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
#
# Docs facts (docs/requirements) checked here:
#   REQ-CHK-1 - the package location is the config key requirements.path
#   REQ-CHK-2 - without requirements.path the tool behaves as without the layer
#   REQ-CHK-3 - a fact under the package path is a requirement and every other fact is an implementation fact
#   REQ-CHK-4 - every requirement carries a status, draft or approved
#   REQ-CHK-5 - the status is not part of the fingerprint and of the stamp
#   REQ-CHK-6 - an implementation fact file states the requirements it implements in one implements line
#   REQ-CHK-7 - a name in implements has to be an existing requirement
#   REQ-CHK-8 - an implementation fact file with a req fact must carry implements
#   REQ-CHK-9 - the lock pins, per implementation fact file, the stamp of each requirement it implements
#   REQ-CHK-10 - accept and init write the pins
#   REQ-CHK-11 - a pin that is absent, not current or orphaned is reported
#   REQ-CHK-12 - a pinned stamp that differs from the requirement's current one fails check, except in a same-repository package
#   REQ-CHK-13 - a test file that references a requirement directly fails check
#   REQ-CHK-14 - an approved requirement that no implementation fact file names is a debt of check, not a failure
#   REQ-CHK-20 - check prints the number of approved requirements not implemented as the debt line
#   REQ-CHK-15 - a draft requirement needs no implementation
#   REQ-CHK-16 - requirements are not counted by the req test coverage
#   REQ-CHK-17 - the writing section states how a requirement is placed and marked
#   REQ-CHK-18 - the using section states how an implementation names and pins a requirement
#   REQ-CHK-19 - a repo-file asset of a requirement has to lie inside the package
#   REQ-CHK-21 - in a same-repository package a pin made stale by a requirement edit is a debt line of check, not a failure
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="${DOCS_FACTS_SCRIPT:-$REPO_ROOT/stack/docs/tooling/docs-facts.cjs}"
LAYER_DOC="$REPO_ROOT/stack/requirements/requirements.md"
[ -f "$SCRIPT" ] || { echo "ERROR: docs-facts.cjs not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/requirements-check-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0
N=0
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
assert_rc() { # name expected
  CASES=$((CASES + 1))
  [ "$RC" -eq "$2" ] || fail "$1" "expected exit $2, got $RC"
}
assert_contains() { # name needle
  CASES=$((CASES + 1))
  case "$OUT" in *"$2"*) ;; *) fail "$1" "output lacks: $2" ;; esac
}
assert_not_contains() { # name needle
  CASES=$((CASES + 1))
  case "$OUT" in *"$2"*) fail "$1" "output unexpectedly contains: $2" ;; esac
}
assert_eq() { # name expected actual
  CASES=$((CASES + 1))
  [ "$2" = "$3" ] || fail "$1" "expected [$2] got [$3]"
}

run() { OUT="$(node "$SCRIPT" --root "$D" "$@" 2>&1)" && RC=0 || RC=$?; }
expect_red() { # name needle
  run check
  assert_rc "$1 (red)" 1
  assert_contains "$1 (red message)" "$2"
}
expect_green() { # name
  run check
  assert_rc "$1 (green)" 0
  assert_contains "$1 (green ok line)" "OK:"
}
lock_has() { grep -q -F -- "$1" "$D/docs/facts.lock"; }
# One value of the lock, read with node: lockjs '<JS expression over L>'.
lockjs() { node -e 'const L = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log(String(eval(process.argv[2])));' "$D/docs/facts.lock" "$1" 2>/dev/null || echo LOCKERR; }

# --- fixture writers (rewritten whole, so no sed -i is needed) --------------------------------------
write_req() { # status-of-RQ-1 body-of-RQ-1 status-of-RQ-2 [extra-text-of-RQ-2]
  cat > "$D/docs/req/r.md" <<EOF
### RQ-1 — Login
- **kind:** req
- **status:** $1

$2

### RQ-2 — Export
- **kind:** req
- **status:** $3

Export the data.${4:-}
EOF
}
write_impl() { # implements-line-or-empty
  { [ -n "$1" ] && printf '%s\n\n' "$1"; cat <<'EOF'
### IM-1 — Login implementation
- **kind:** req

The login form posts the credentials.
EOF
  } > "$D/docs/impl.md"
}
write_info() { # implements-line-or-empty
  { [ -n "$1" ] && printf '%s\n\n' "$1"; cat <<'EOF'
### IN-1 — Background
- **kind:** info

Some background.
EOF
  } > "$D/docs/info.md"
}

# fresh: empty fixture with the layer configured
fresh() {
  N=$((N + 1))
  D="$WORK_DIR/case$N"
  mkdir -p "$D/docs/req" "$D/tests" "$D/.claude"
  printf '{ "testPaths": ["tests"], "requirements": { "path": "docs/req" } }\n' > "$D/.claude/docs-facts.json"
}
# base: RQ-1 approved, RQ-2 draft, IM-1 implements RQ-1, a test referencing the implementation fact
base() {
  fresh
  write_req approved "The user logs in." draft
  write_impl "implements: RQ-1"
  printf 'covers IM-1\n' > "$D/tests/t.txt"
  run init
}
setconfig() { printf '%s\n' "$1" > "$D/.claude/docs-facts.json"; }

# ================================================================ baseline
base
assert_rc "init" 0
expect_green "baseline"
assert_contains "baseline counts only the implementation fact (REQ-CHK-16)" "coverage: 1/1 req facts (100.0%)"

# ================================================================ REQ-CHK-1 config key
fresh; write_req approved "x" draft
cfg_red() { # name json needle
  setconfig "$2"
  run check
  assert_rc "config error: $1" 1
  assert_contains "config error message: $1" "$3"
}
cfg_red "path is not a string" '{ "requirements": { "path": 5 }, "testPaths": ["tests"] }' 'config: requirements.path must be a non-empty string path'
cfg_red "path names no directory" '{ "requirements": { "path": "docs/nope" }, "testPaths": ["tests"] }' 'requirements.path directory "docs/nope" does not exist'
cfg_red "path outside docsPaths" '{ "requirements": { "path": "tests" }, "testPaths": ["tests"] }' 'requirements.path "tests" lies outside every docsPaths directory'
cfg_red "object without path" '{ "requirements": {}, "testPaths": ["tests"] }' 'requirements needs the key "path"'
cfg_red "unknown key inside" '{ "requirements": { "path": "docs/req", "extra": 1 }, "testPaths": ["tests"] }' 'unknown key "requirements.extra"'
cfg_red "not an object" '{ "requirements": "docs/req", "testPaths": ["tests"] }' 'config: requirements must be an object'
setconfig '{ "requirements": { "path": "docs/req" }, "testPaths": ["tests"] }'
run check
assert_not_contains "valid config is no config error" "config:"

# ================================================================ REQ-CHK-2 key absent
base
setconfig '{ "testPaths": ["tests"] }'
run check
assert_rc "key absent: layer lines are ordinary text, check red" 1
assert_contains "key absent: implements line is text before the first fact" "content outside a fact block"
assert_contains "key absent: a status line breaks the blank-line rule" "needs exactly one blank line between its metadata list and its body"
run init
assert_rc "key absent: init refuses the unreadable corpus" 1
# a lock with requirementPins is malformed when the key is absent
fresh; setconfig '{ "testPaths": ["tests"] }'
printf '### A-1 — A\n- **kind:** info\n\nbody\n' > "$D/docs/a.md"
run init
printf '{\n  "facts": {},\n  "requirementPins": {},\n  "tests": {},\n  "version": 1\n}\n' > "$D/docs/facts.lock"
run check
assert_rc "key absent: lock with requirementPins is malformed" 1
assert_contains "key absent: lock with requirementPins message" 'unknown key "requirementPins"'
# the corpus of a repository that never configured the layer is unchanged by it
run init
expect_green "key absent: plain corpus green"
assert_eq "key absent: init writes no requirementPins" "0" "$(grep -c requirementPins "$D/docs/facts.lock" || true)"

# ================================================================ REQ-CHK-3 kind by location
base
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** info

An info fact under the package is still a requirement.
EOF
expect_red "info fact under the package needs a status" "requirement RQ-1 has no status item"
write_req approved "The user logs in." draft
expect_green "status added"
# the same shape outside the package is an ordinary fact and needs no status
printf '### OUT-1 — Outside\n- **kind:** info\n\nNot a requirement.\n' > "$D/docs/out.md"
run accept IM-1; run init
expect_green "a fact outside the package needs no status"

# ================================================================ REQ-CHK-4 status item
base
write_req "" "x" draft
expect_red "empty status value" 'status of requirement RQ-1 must be exactly "draft" or "approved"'
write_req final "x" draft
expect_red "status other than the two words" 'got "final"'
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req

No status here.
EOF
expect_red "missing status" "requirement RQ-1 has no status item"
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved
- **status:** draft

Two statuses.
EOF
expect_red "second status" "metadata item out of position in RQ-1"
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved
- **depends:** RQ-2

Status before depends.

### RQ-2 — Export
- **kind:** req
- **status:** draft

Export.
EOF
expect_red "status out of position" "metadata item out of position in RQ-1 (kind first, then depends, then assets, then status, each once)"
write_req approved "The user logs in." draft
expect_green "status fixed"
cat > "$D/docs/impl.md" <<'EOF'
implements: RQ-1

### IM-1 — Login implementation
- **kind:** req
- **status:** approved

The login form posts the credentials.
EOF
expect_red "status on an implementation fact" "fact IM-1 is not a requirement"
write_impl "implements: RQ-1"
expect_green "status removed from the implementation fact"

# ================================================================ REQ-CHK-5 status outside fingerprint
base
cp "$D/docs/facts.lock" "$WORK_DIR/lock.before" 2>/dev/null || : # absent on an unfixed tool: the asserts below then fail
write_req draft "The user logs in." draft
expect_green "an approved requirement turned draft leaves everything current"
run impact
assert_eq "a status flip stales nothing" "" "$OUT"
cmp -s "$D/docs/facts.lock" "$WORK_DIR/lock.before" && CASES=$((CASES + 1)) || fail "status flip" "lock changed"
run init
cmp -s "$D/docs/facts.lock" "$WORK_DIR/lock.before" && CASES=$((CASES + 1)) || fail "init after status flip" "lock changed"
assert_eq "the lock never records a status" "0" "$(grep -c -E 'draft|approved|status' "$D/docs/facts.lock" || true)"

# ================================================================ REQ-CHK-6 implements line
base
write_impl "implements: "
expect_red "empty implements list" "implements: has an empty value"
write_impl "implements: RQ-1,, RQ-2"
expect_red "empty implements entry" "implements: has an empty entry"
write_impl "implements: rq 1"
expect_red "malformed implements ID" 'implements: entry "rq 1" is not a valid ID'
write_impl "implements: RQ-1, RQ-1"
expect_red "duplicate implements ID" "implements: lists RQ-1 more than once"
cat > "$D/docs/impl.md" <<'EOF'
implements: RQ-1
implements: RQ-2

### IM-1 — Login implementation
- **kind:** req

The login form posts the credentials.
EOF
expect_red "second implements line" "a second implements: line"
cat > "$D/docs/impl.md" <<'EOF'
Some text first.

implements: RQ-1

### IM-1 — Login implementation
- **kind:** req

The login form posts the credentials.
EOF
expect_red "implements line not first" "must be the first non-blank line"
cat > "$D/docs/impl.md" <<'EOF'
### IM-1 — Login implementation
- **kind:** req

The login form posts the credentials.
implements: RQ-1
EOF
expect_red "implements line inside a fact" "only allowed as the first non-blank line"
write_impl "implements:RQ-1,RQ-2"
run accept IM-1
expect_green "whitespace around commas is ignored (or absent)"
cat > "$D/docs/req/r.md" <<'EOF'
implements: RQ-1

### RQ-1 — Login
- **kind:** req
- **status:** approved

The user logs in.
EOF
expect_red "implements in a package file" "must not carry an implements: line"
write_req approved "The user logs in." draft
write_impl "

implements: RQ-1"
run accept IM-1
expect_green "leading blank lines before the implements line are allowed"

# ================================================================ REQ-CHK-7 names
base
write_impl "implements: IM-1"
expect_red "implements names an implementation fact" "docs/impl.md implements IM-1, which is an implementation fact, not a requirement"
write_impl "implements: RQ-9"
expect_red "implements names an unknown ID" "docs/impl.md implements RQ-9, which names no fact"
assert_not_contains "an unknown ID that was never pinned is not 'gone'" "is gone"
write_impl "implements: RQ-1"
expect_green "name fixed"
# the requirement is removed after the lock pinned it
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
expect_red "implements names a removed requirement" "docs/impl.md implements RQ-1, but that requirement is gone"
run init
assert_rc "init still runs while the name is wrong" 0
expect_red "removed requirement after init is an unknown name again" "RQ-1, which names no fact"

# ================================================================ REQ-CHK-8 req fact needs implements
base
write_impl ""
expect_red "req fact without implements" "implementation fact file docs/impl.md holds req fact IM-1 but has no \"implements:\" line"
write_impl "implements: RQ-1"
expect_green "implements added"
write_info ""
run init
expect_green "an info-only file needs no implements"
assert_eq "an info-only file without the line has no pins" "0" "$(lockjs '"docs/info.md" in L.requirementPins ? 1 : 0')"
write_info "implements: RQ-1"
run check
assert_rc "an info-only file may carry the line, not pinned yet" 1
assert_contains "the line on an info-only file is pinned like any other" "docs/info.md implements RQ-1 (not pinned yet)"
run accept IN-1
expect_green "pinned after accept"
assert_eq "info-only file pin recorded" "1" "$(lockjs '"docs/info.md" in L.requirementPins ? 1 : 0')"
write_info "implements: IM-1"
expect_red "the name rules apply to an info-only file" "docs/info.md implements IM-1, which is an implementation fact"

# ================================================================ REQ-CHK-9 / REQ-CHK-10 pins in the lock
base
assert_eq "init pins the requirement the file names" "1" "$(lockjs 'Object.keys(L.requirementPins).length')"
assert_eq "the pin is the requirement stamp (no assets: equal to the fingerprint)" "$(lockjs 'L.facts["RQ-1"].fingerprint')" "$(lockjs 'L.requirementPins["docs/impl.md"]["RQ-1"]')"
assert_eq "a file is pinned only for the names it lists" "RQ-1" "$(lockjs 'Object.keys(L.requirementPins["docs/impl.md"]).join(",")')"
assert_eq "the pins are kept apart from facts.depends" "" "$(lockjs 'Object.keys(L.facts["IM-1"].depends).join(",")')"
assert_eq "a requirement lock entry has no pins and no status" "depends,fingerprint,kind" "$(lockjs 'Object.keys(L.facts["RQ-1"]).sort().join(",")')"
write_impl "implements: RQ-1, RQ-2"
run accept IM-1
assert_eq "accept of a fact of the file re-records its pins" "RQ-1,RQ-2" "$(lockjs 'Object.keys(L.requirementPins["docs/impl.md"]).sort().join(",")')"
write_req approved "The user logs in with a password." draft
run check
assert_rc "changed requirement stales the pin" 1
OLD_PIN="$(lockjs 'L.requirementPins["docs/impl.md"]["RQ-1"]')"
run accept RQ-1
assert_eq "accept of a requirement writes no pin" "$OLD_PIN" "$(lockjs 'L.requirementPins["docs/impl.md"]["RQ-1"]')"
run check
assert_rc "after accepting only the requirement the pin is still stale: a debt in a same-repository package (REQ-CHK-21)" 0
assert_contains "after accepting only the requirement the pin is listed as debt" "  docs/impl.md -> RQ-1"
run accept IM-1
assert_eq "accept of the implementation fact moves the pin" "$(lockjs 'L.facts["RQ-1"].fingerprint')" "$(lockjs 'L.requirementPins["docs/impl.md"]["RQ-1"]')"
expect_green "pin current again"
write_req approved "The user logs in again." draft
run init
assert_eq "init re-records every pin" "$(lockjs 'L.facts["RQ-1"].fingerprint')" "$(lockjs 'L.requirementPins["docs/impl.md"]["RQ-1"]')"

# ================================================================ REQ-CHK-11 absent / orphan pins
base
write_impl "implements: RQ-1, RQ-2"
expect_red "a name the lock does not pin" "docs/impl.md implements RQ-2 (not pinned yet)"
run impact
assert_contains "impact lists the stale pin" "STALE REQUIREMENT PINS"
assert_contains "impact names file and requirement" "docs/impl.md: RQ-2 (not pinned yet)"
run accept IM-1
expect_green "pin recorded"
write_impl "implements: RQ-1"
expect_red "a pin of a name the file no longer lists is an orphan" "docs/impl.md: orphan: lock pins RQ-2 for this file"
run impact
assert_contains "impact lists the orphan pin" "ORPHAN REQUIREMENT PINS"
run accept IM-1
expect_green "orphan pin cleared by accept of a fact of the file"
write_impl ""
printf '### IM-1 — Login implementation\n- **kind:** info\n\nThe login form posts the credentials.\n' > "$D/docs/impl.md"
run check
assert_contains "a pin of a file without an implements line is an orphan" "docs/impl.md: orphan: lock pins RQ-1 for this file"
write_req draft "The user logs in." draft
run init
expect_green "orphan pin cleared by init"
assert_eq "no entry for a file without implements" "0" "$(lockjs 'Object.keys(L.requirementPins).length')"

# ================================================================ REQ-CHK-12 pin differs
base
write_req approved "The user logs in with a token." draft
run accept RQ-1
# REQ-CHK-12, REQ-CHK-21: this package is in the same repository, so the differing stamp is a debt line;
# the failure itself is proved for a linked implementer in tests/requirements-xrepo.test.sh.
run check
assert_rc "pinned stamp differs: debt in a same-repository package, no failure" 0
assert_contains "pinned stamp differs: debt line" "stale pins, debt: 1"
run accept IM-1
expect_green "cleared by accept of a fact of the file"
assert_contains "cleared: the debt line is back at zero" "stale pins, debt: 0"

# only an asset of the requirement changes (body untouched): the stamp moves, the fingerprint does not
base
:
printf 'table v1\n' > "$D/docs/req/m.txt"
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **assets:** docs/req/m.txt
- **status:** approved

The user logs in.

### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
run init
expect_green "requirement with an asset, pinned"
assert_eq "the pin is the stamp, not the body fingerprint" "$(lockjs 'L.requirementPins["docs/impl.md"]["RQ-1"] !== L.facts["RQ-1"].fingerprint')" "true"
printf 'table v2\n' > "$D/docs/req/m.txt"
run accept RQ-1
run check
assert_rc "only a requirement asset changed: debt, no failure" 0
assert_contains "only a requirement asset changed: the pair is listed" "  docs/impl.md -> RQ-1"
run accept IM-1
run accept RQ-1
expect_green "cleared by accepting the requirement and the implementation file"

# ================================================================ REQ-CHK-19 a requirement's repo-file asset lies inside the package
base
mkdir -p "$D/assets"
printf 'table v1\n' > "$D/assets/m.txt"
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **assets:** assets/m.txt
- **status:** approved

The user logs in.
EOF
expect_red "requirement asset outside the package" "docs/req/r.md:3: requirement RQ-1: asset assets/m.txt lies outside the requirements package docs/req"
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **assets:** https://example.test/mockup, docs/req/m.txt
- **status:** approved

The user logs in.
EOF
printf 'table v1\n' > "$D/docs/req/m.txt"
run init
expect_green "a URL asset and an asset inside the package are not judged by the rule"
# an implementation fact keeps its asset where it likes
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved

The user logs in.
EOF
write_impl "implements: RQ-1"
cat > "$D/docs/impl.md" <<'EOF'
implements: RQ-1

### IM-1 — Impl
- **kind:** req
- **assets:** assets/m.txt

Implements the login.
EOF
run init
expect_green "an implementation fact with an asset outside the package"

# ================================================================ REQ-CHK-13 test references a requirement
base
printf 'covers IM-1\nalso RQ-1 directly\n' > "$D/tests/t.txt"
expect_red "test references a requirement" "test file tests/t.txt references requirement RQ-1 directly"
run init
assert_eq "init records the implementation reference only" "IM-1" "$(lockjs 'Object.keys(L.tests["tests/t.txt"]).join(",")')"
printf 'a draft one RQ-2 too\n' > "$D/tests/u.txt"
run check
assert_contains "a reference to a draft requirement fails as well" "test file tests/u.txt references requirement RQ-2 directly"
printf 'RQ-1X is another token\n' > "$D/tests/u.txt"
printf 'covers IM-1\n' > "$D/tests/t.txt"
run init
expect_green "whole-token rule: no direct reference left"
assert_eq "no test entry for a requirement" "0" "$(lockjs '"tests/u.txt" in L.tests ? 1 : 0')"

# ================================================================ REQ-CHK-14 approved needs an implementation
base
write_impl "implements: RQ-2"
write_info ""
run accept IM-1
# REQ-CHK-14, REQ-CHK-20: an approved requirement that no file names is a debt line, never a failure.
run init
run check
assert_rc "approved requirement named by no file is no failure" 0
assert_contains "approved requirement named by no file: the debt line" "approved, not implemented: 1"
assert_not_contains "no failure text for the unnamed requirement" "is named by no implementation fact file"
write_impl "implements: RQ-1"
run init
expect_green "named by one file"
assert_contains "named by one file: no debt left, line printed at zero" "approved, not implemented: 0"

# REQ-CHK-20: the count is of approved requirements only (a draft is never a debt) and counts each once
base
write_req approved "The user logs in." approved
write_impl "implements: RQ-1"
run init
run check
assert_rc "two approved, one named" 0
assert_contains "two approved, one named: one in the debt" "approved, not implemented: 1"
write_req approved "The user logs in." draft
run init
run check
assert_contains "a draft is not counted" "approved, not implemented: 0"

# REQ-CHK-20: the debt line does not hide a real failure; the other rules stay red and the line is printed
base
write_impl "implements: RQ-1, NOPE-9"
expect_red "an unknown name stays a failure next to the debt line" "NOPE-9"
assert_contains "the debt line is printed in the failing output too" "approved, not implemented: 0"
base
write_req approved "The user logs in." draft " Changed text."
run check
assert_rc "an unaccepted requirement edit stays a failure" 1
assert_contains "an unaccepted requirement edit stays a failure: message" "stale: RQ-2 is a changed fact"

# REQ-CHK-20: without requirements.path nothing is printed
fresh
setconfig '{ "testPaths": ["tests"] }'
printf '### F-1 — Plain\n- **kind:** info\n\nText.\n' > "$D/docs/f.md"
printf 'x\n' > "$D/tests/t.txt"
run init
run check
assert_not_contains "no layer: no debt line" "approved, not implemented"

# ================================================================ REQ-CHK-21 stale pin is a debt line (same repository)
# Edits RQ-1 after the accept, then accepts RQ-1 only: the pin of docs/impl.md is the one stale item.
# With implementers the approved RQ-1 also carries implemented-by.
write_req_self() { # body-of-RQ-1
  cat > "$D/docs/req/r.md" <<EOF
### RQ-1 — Login
- **kind:** req
- **status:** approved
- **implemented-by:** core

$1

### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
}
debt_case() { # name self-or-empty
  if [ "${2:-}" = self ]; then write_req_self "The user logs in with a token."; else write_req approved "The user logs in with a token." draft; fi
  run accept RQ-1
  run check
  assert_rc "$1: stale pin leaves exit 0" 0
  assert_contains "$1: count line" "stale pins, debt: 1"
  assert_contains "$1: pair line" "  docs/impl.md -> RQ-1"
  assert_not_contains "$1: no failure text" "stale:"
  run accept IM-1
  expect_green "$1: accept of a fact of the file clears it"
  assert_contains "$1: count line at zero after accept" "stale pins, debt: 0"
  assert_not_contains "$1: no pair line after accept" "docs/impl.md -> RQ-1"
}
base
run check
assert_contains "no implementers: the line is printed at zero" "stale pins, debt: 0"
debt_case "no implementers"
base
# In a CI job, implementers and linkedRepositories need their gate variables, or check fails
# on the config before it reaches the pin; set them for the cases that configure either, then unset.
export REQUIREMENTS_CHANGE_GATE=true
setconfig '{ "testPaths": ["tests"], "requirements": { "path": "docs/req", "implementers": [ { "name": "core", "self": true } ] } }'
write_req_self "The user logs in."
run init
expect_green "implementers with self: true: baseline green"
debt_case "implementers with self: true" self
unset REQUIREMENTS_CHANGE_GATE
# a pair per file and requirement
base
write_impl "implements: RQ-1, RQ-2"
printf 'implements: RQ-2\n\n### IN-1 — Background\n- **kind:** info\n\nSome background.\n' > "$D/docs/info.md"
run init
write_req approved "The user logs in with a token." draft " More."
run accept RQ-1; run accept RQ-2
run check
assert_rc "three pairs: exit 0" 0
assert_contains "three pairs: count" "stale pins, debt: 3"
assert_contains "three pairs: first" "  docs/impl.md -> RQ-1"
assert_contains "three pairs: second" "  docs/impl.md -> RQ-2"
assert_contains "three pairs: third" "  docs/info.md -> RQ-2"
# the debt does not hide a real failure, and the line is printed next to it
write_impl "implements: RQ-1, RQ-2, NOPE-9"
run check
assert_rc "debt next to a real failure: still red" 1
assert_contains "debt next to a real failure: the failure" "NOPE-9"
assert_contains "debt next to a real failure: the debt line" "stale pins, debt:"
# everything else stays a failure
base
write_req approved "The user logs in with a token." draft
run accept RQ-1
printf '\nA changed word.\n' >> "$D/docs/impl.md"
expect_red "a stale implementation fact stays a failure (debt next to it)" "stale: IM-1 is a changed fact"
assert_contains "stale implementation fact: the debt line is printed too" "stale pins, debt: 1"
base
write_impl "implements: RQ-1, RQ-2"
expect_red "an absent pin stays a failure" "docs/impl.md implements RQ-2 (not pinned yet)"
assert_contains "an absent pin is no debt pair" "stale pins, debt: 0"
base
write_impl "implements: RQ-9"
expect_red "a pin to an unknown name stays a failure" "docs/impl.md implements RQ-9, which names no fact"
base
cat > "$D/docs/req/r.md" <<'EOF2'
### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF2
expect_red "a pin to a removed requirement stays a failure" "docs/impl.md implements RQ-1, but that requirement is gone"
base
write_info "implements: RQ-1"
run accept IN-1
write_info ""
expect_red "an orphaned pin stays a failure" "docs/info.md: orphan: lock pins RQ-1 for this file"
assert_contains "an orphaned pin is no debt pair" "stale pins, debt: 0"
# no requirements.path, no line
fresh
setconfig '{ "testPaths": ["tests"] }'
printf '### F-1 — Plain\n- **kind:** info\n\nText.\n' > "$D/docs/f.md"
printf 'x\n' > "$D/tests/t.txt"
run init
run check
assert_not_contains "no layer: no stale pin debt line" "stale pins, debt"
# implementers present but without a self entry: the pinning files are not the package's own implementation,
# so a requirement edit stays a failure and no debt line is printed (guards a gate widened to any implementers).
base
export REQUIREMENTS_CHANGE_GATE=true DOCS_LINKED_REPOSITORIES=true
setconfig '{ "testPaths": ["tests"], "linkedRepositories": [ { "project": "grp/app-a", "branch": "main", "copyPath": "vendor/app-a.lock" } ], "requirements": { "path": "docs/req", "implementers": [ { "name": "app-a", "project": "grp/app-a" } ] } }'
mkdir -p "$D/vendor"
printf '{"version":1,"facts":{},"tests":{}}\n' > "$D/vendor/app-a.lock"
cat > "$D/docs/req/r.md" <<'EOF'
### RQ-1 — Login
- **kind:** req
- **status:** approved
- **implemented-by:** app-a

The user logs in.

### RQ-2 — Export
- **kind:** req
- **status:** draft

Export the data.
EOF
run init
assert_rc "implementers without self: init" 0
write_req_other() { # body-of-RQ-1
  sed "s/^The user logs in\.$/$1/" "$D/docs/req/r.md" > "$D/docs/req/r.tmp" && mv "$D/docs/req/r.tmp" "$D/docs/req/r.md"
}
write_req_other "The user logs in with a token."
run accept RQ-1
run check
assert_rc "implementers without self: a stale pin stays a failure" 1
assert_contains "implementers without self: the stale pin message" "stale: docs/impl.md implements RQ-1"
assert_not_contains "implementers without self: no debt line" "stale pins, debt"
assert_not_contains "implementers without self: red for the pin, not for a CI gate config error" "CI/CD variable"
unset REQUIREMENTS_CHANGE_GATE DOCS_LINKED_REPOSITORIES

# ================================================================ REQ-CHK-15 draft needs nothing
base
assert_not_contains "a draft with no implementation is not reported" "RQ-2"
expect_green "draft RQ-2 named by no file"
write_impl "implements: RQ-1, RQ-2"
run accept IM-1
expect_green "a file may name a draft requirement"
assert_eq "a named draft requirement is pinned" "1" "$(lockjs '"RQ-2" in L.requirementPins["docs/impl.md"] ? 1 : 0')"
write_req approved "The user logs in." draft " Also as CSV."
run check
assert_rc "a changed named draft stales the pin: RQ-2 itself is unaccepted" 1
run accept RQ-2
run check
assert_rc "a changed named draft, accepted, leaves a debt pin" 0
assert_contains "a named draft is checked like any other" "  docs/impl.md -> RQ-2"

# ================================================================ REQ-CHK-16 coverage
fresh
write_req approved "The user logs in." draft
setconfig '{ "requirements": { "path": "docs/req" } }'
printf 'implements: RQ-1\n\n### IM-1 — Login implementation\n- **kind:** info\n\nThe login form posts the credentials.\n' > "$D/docs/impl.md"
run init
expect_green "only requirements as req facts: no testPaths needed, nothing to cover"
assert_contains "coverage counts no req fact" "coverage: 0/0 req facts (100%)"

# ================================================================ REQ-CHK-17 / REQ-CHK-18 layer document
section() { # id of the section, id of the next one
  awk -v a="<!-- id: $1 -->" -v b="<!-- id: $2 -->" '$0 == a { on = 1; next } $0 == b { on = 0 } on' "$LAYER_DOC"
}
OUT="$(section writing using)"; RC=0
for needle in 'requirements.path' 'every requirement' 'draft' 'approved' 'needs no implementation' 'named by' 'never references a requirement' 'approved, not implemented: N' 'only the owner'"'"'s decision' 'feature Issue closes'; do
  case "$OUT" in *"$needle"*) CASES=$((CASES + 1)) ;; *) fail "writing section" "lacks: $needle" ;; esac
done
OUT="$(awk '$0 == "<!-- id: using -->" { on = 1; next } on' "$LAYER_DOC")"
for needle in 'implements:' '`req` fact' '`info`' 'pins' 'requirementPins' '`accept`' 'never a requirement' 'requirement field' '`item_close`' 'merged to the default branch' 'stale pins, debt: N' 'does not fail for it'; do
  case "$OUT" in *"$needle"*) CASES=$((CASES + 1)) ;; *) fail "using section" "lacks: $needle" ;; esac
done
case "$OUT" in *'and, when the package is in this repository, no `implements` pin of it is stale there'*) CASES=$((CASES + 1)) ;; *) fail "using section" "lacks the stale-pin refusal of item_close" ;; esac

# ================================================================ report
if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT of $CASES assertions" >&2
  exit 1
fi
echo "OK: requirements-check - $CASES assertions: config key requirements.path and its errors, tool unchanged without the key, kind by location, status item (missing, wrong value, duplicate, out of position, on an implementation fact), status outside fingerprint and lock, implements line rules, name errors (implementation fact, unknown, removed), req fact without implements, pins in the lock (init, accept, requirement accept writes none), absent/orphan/differing pins, direct test references, approved without implementation, draft needs none, coverage leaves requirements out, layer document sections"
