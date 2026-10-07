#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-default-output-paths.cjs — see #534.
#
# Every case below drives the REAL script end-to-end via --repo-root against
# synthetic tooling/scripts fixtures built fresh per case under a scratch
# WORK_DIR — never this repository's own real tooling/ or scripts/ (the
# check-default-output-paths CI job is the one that runs the real script
# against the real tree).
#
# A handful of cases deliberately reuse the LITERAL real-repository relative
# paths this script's own KNOWN_EXEMPTIONS array names (e.g.
# "tooling/mcp-gitlab/log-paths.cjs") for their fixture files. This is
# intentional, not an accident of convenience: it exercises the SAME,
# real, checked-in exemption list end-to-end, rather than a second
# parallel list this test would otherwise have to invent and keep in sync
# by hand.
#
# Usage: sh tests/check-default-output-paths.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   SCR-7 - check-default-output-paths.cjs fails when a script defaults its write target into the working tree
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/check-default-output-paths.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: checker script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-default-output-paths-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"
  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# assert_contains <label> <haystack> <needle-grep-pattern (plain -F match)>
assert_contains() {
  AC_LABEL="$1"
  AC_HAYSTACK="$2"
  AC_NEEDLE="$3"
  if printf '%s\n' "$AC_HAYSTACK" | grep -qF "$AC_NEEDLE"; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$AC_LABEL]: expected output to contain [$AC_NEEDLE]
  got: [$AC_HAYSTACK]"
}

# assert_not_contains <label> <haystack> <needle-grep-pattern (plain -F match)>
assert_not_contains() {
  ANC_LABEL="$1"
  ANC_HAYSTACK="$2"
  ANC_NEEDLE="$3"
  if printf '%s\n' "$ANC_HAYSTACK" | grep -qF "$ANC_NEEDLE"; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$ANC_LABEL]: expected output to NOT contain [$ANC_NEEDLE]
  got: [$ANC_HAYSTACK]"
  fi
  return 0
}

# run_checker <case-dir>
# Sets RUN_RC and RUN_OUT (combined stdout+stderr).
run_checker() {
  RC_DIR="$1"
  RUN_RC=0
  RUN_OUT="$(node "$SCRIPT" --repo-root "$RC_DIR" 2>&1)" || RUN_RC=$?
}

# ---------------------------------------------------------------------------
# Case 1: clean_pass_scratchdir — a write-capable file whose --out default
# resolves through a local scratchDir() helper that itself calls
# os.tmpdir() — the real, established idiom.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/clean_pass_scratchdir"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-writer.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-writer.out.json';

let scratchDirCache = null;
function scratchDir() {
  if (!scratchDirCache) {
    scratchDirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-writer-'));
  }
  return scratchDirCache;
}

function main() {
  const args = {};
  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  fs.writeFileSync(args.out, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "clean_pass_scratchdir: exit code" "0" "$RUN_RC"
assert_contains "clean_pass_scratchdir: OK line" "$RUN_OUT" "OK: swept 1 .cjs file(s)"

# ---------------------------------------------------------------------------
# Case 2: unsafe_bare_default — the real historical defect shape: the
# default is used completely unwrapped.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/unsafe_bare_default"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-writer.cjs" <<'EOF'
'use strict';
const fs = require('fs');

const DEFAULT_OUT_FILE = 'sample-writer.out.json';

function main() {
  const args = {};
  if (!args.out) args.out = DEFAULT_OUT_FILE;
  fs.writeFileSync(args.out, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "unsafe_bare_default: exit code" "1" "$RUN_RC"
assert_contains "unsafe_bare_default: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-writer.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 3: unsafe_env_override_resolver — the log-paths.cjs shape: no CLI
# flag at all, a module-level resolver function an env-var can override,
# falling back to a bare relative DEFAULT_* constant. Ambiguous file (no
# fs.read*/fs.exists* call at all) is still swept, not silently skipped.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/unsafe_env_override_resolver"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-log-paths.cjs" <<'EOF'
'use strict';
const path = require('path');

const DEFAULT_LOG_DIR = path.join('.claude', 'logs', 'sample');

function resolveLogDir() {
  const override = process.env.SAMPLE_LOG_DIR;
  if (typeof override === 'string' && override.trim() !== '') {
    return path.resolve(override);
  }
  return path.resolve(process.cwd(), DEFAULT_LOG_DIR);
}

module.exports = { resolveLogDir };
EOF
run_checker "$CASE_DIR"
assert_eq "unsafe_env_override_resolver: exit code" "1" "$RUN_RC"
assert_contains "unsafe_env_override_resolver: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-log-paths.cjs	DEFAULT_LOG_DIR"

# ---------------------------------------------------------------------------
# Case 4: read_only_file_skipped — a file that only ever READS through a
# DEFAULT_*-named constant (gitlab.cjs's/language-config.cjs's own real
# shape) is never even considered a candidate — no finding at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/read_only_file_skipped"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-reader.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULT_SECRETS_DIR = path.join('.claude', 'secrets', 'sample');

function readIt(role) {
  const file = path.join(DEFAULT_SECRETS_DIR, `${role}.pat`);
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, 'utf8');
  }
  return null;
}

module.exports = { readIt };
EOF
run_checker "$CASE_DIR"
assert_eq "read_only_file_skipped: exit code" "0" "$RUN_RC"
assert_contains "read_only_file_skipped: OK line" "$RUN_OUT" "OK: swept 1 .cjs file(s)"
assert_not_contains "read_only_file_skipped: no FOUND line" "$RUN_OUT" "FOUND:"

# ---------------------------------------------------------------------------
# Case 5: real_exemption_applies — a fixture file reusing the REAL
# repository-relative path/constant this script's own KNOWN_EXEMPTIONS
# array already declares (tooling/mcp-gitlab/log-paths.cjs /
# DEFAULT_LOG_DIR) is suppressed by that real, checked-in entry — proving
# the exemption list is genuinely consulted, not merely documented.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/real_exemption_applies"
mkdir -p "$CASE_DIR/tooling/mcp-gitlab"
cat > "$CASE_DIR/tooling/mcp-gitlab/log-paths.cjs" <<'EOF'
'use strict';
const path = require('path');

const DEFAULT_LOG_DIR = path.join('.claude', 'logs', 'mcp-gitlab');

function resolveLogDir() {
  const override = process.env.MCP_GITLAB_LOG_DIR;
  if (typeof override === 'string' && override.trim() !== '') {
    return path.resolve(override);
  }
  return path.resolve(process.cwd(), DEFAULT_LOG_DIR);
}

module.exports = { resolveLogDir };
EOF
run_checker "$CASE_DIR"
assert_eq "real_exemption_applies: exit code" "0" "$RUN_RC"
assert_contains "real_exemption_applies: OK line mentions 1 exemption" "$RUN_OUT" "(1 declared exemption(s) applied)"
assert_not_contains "real_exemption_applies: no FOUND line" "$RUN_OUT" "FOUND:"

# ---------------------------------------------------------------------------
# Case 6: unused_default — a DEFAULT_* constant declared in a write-capable
# file but never referenced anywhere else in it. Nothing to verify safety
# against, so it is flagged rather than silently ignored.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/unused_default"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-unused.cjs" <<'EOF'
'use strict';
const fs = require('fs');

const DEFAULT_OUT_FILE = 'sample-unused.out.json';

function main() {
  fs.writeFileSync('/tmp/whatever.json', '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "unused_default: exit code" "1" "$RUN_RC"
assert_contains "unused_default: FOUND line" "$RUN_OUT" "FOUND: unused_default	tooling/sample-unused.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 7: non_path_constant_ignored — a DEFAULT_*-named constant that is
# plainly not a path (a number, a regex) is never flagged, in a
# write-capable file, even though it matches the naming convention.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/non_path_constant_ignored"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-numeric.cjs" <<'EOF'
'use strict';
const fs = require('fs');

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_TAG_PATTERN = /^v\d+\.\d+\.\d+$/;

function main() {
  fs.writeFileSync('/tmp/whatever.json', '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "non_path_constant_ignored: exit code" "0" "$RUN_RC"
assert_not_contains "non_path_constant_ignored: no FOUND line" "$RUN_OUT" "FOUND:"

# ---------------------------------------------------------------------------
# Case 8: multiline_helper_not_mistaken_for_cross_flag_leak — the REGRESSION
# this script's own header names by name: a small helper function
# (defaultOutPath()) whose os.tmpdir() call and DEFAULT_* usage sit on
# DIFFERENT lines of the SAME small function must still read as SAFE, while
# an UNRELATED flag's own bare default sitting nearby in a large main()
# must NOT be laundered safe just because main() also happens to call a
# tmpdir-backed helper for a different flag.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/multiline_helper_not_mistaken"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-mixed.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-mixed.out.json';
const DEFAULT_LOG_FILE = 'sample-mixed.log.json';

function defaultOutPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-mixed-'));
  return path.join(dir, DEFAULT_OUT_FILE);
}

function main() {
  const args = {};
  const outPath = args.out || defaultOutPath();
  if (!args.log) args.log = DEFAULT_LOG_FILE;
  fs.writeFileSync(outPath, '{}', 'utf8');
  fs.writeFileSync(args.log, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "multiline_helper_not_mistaken: exit code" "1" "$RUN_RC"
assert_not_contains "multiline_helper_not_mistaken: DEFAULT_OUT_FILE not flagged" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-mixed.cjs	DEFAULT_OUT_FILE"
assert_contains "multiline_helper_not_mistaken: DEFAULT_LOG_FILE flagged" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-mixed.cjs	DEFAULT_LOG_FILE"

# ---------------------------------------------------------------------------
# Case 9: stale_exemption_noted — a real exemption entry that no longer
# matches any actual finding (the fixture already resolves it safely) is
# reported as a non-fatal NOTE, not silently dropped and not a failure.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/stale_exemption_noted"
mkdir -p "$CASE_DIR/tooling"
run_checker "$CASE_DIR"
assert_eq "stale_exemption_noted: exit code" "0" "$RUN_RC"
assert_contains "stale_exemption_noted: NOTE mentions log-paths.cjs" "$RUN_OUT" "NOTE: stale exemption — tooling/mcp-gitlab/log-paths.cjs DEFAULT_LOG_DIR"

# ---------------------------------------------------------------------------
# Case 10: ternary_proximity_regression — REWORK ROUND 1's own reported
# false-clear, reproduced verbatim against a prior shipped version of this
# script: `env ? scratchDir() : DEFAULT_OUT_FILE` must NOT be cleared safe
# just because a recognized tmpdir-backed helper call sits in the OTHER,
# mutually exclusive ternary branch. The identifier is never a direct
# argument of any path.join/path.resolve call here at all, regardless of
# what its sibling branch does.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/ternary_proximity_regression"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-ternary.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-ternary.out.json';

function scratchDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sample-ternary-'));
}

function main() {
  const env = process.env.SOMETHING;
  const x = env ? scratchDir() : DEFAULT_OUT_FILE;
  fs.writeFileSync(x, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "ternary_proximity_regression: exit code" "1" "$RUN_RC"
assert_contains "ternary_proximity_regression: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-ternary.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 11: or_operator_proximity_regression — the reviewer's own follow-up
# question: does the same trick work with `||`? `scratchDir() ||
# DEFAULT_OUT_FILE` must be caught for the identical reason as the ternary
# above (DEFAULT_OUT_FILE is never a direct argument of any path.join/
# path.resolve call).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/or_operator_proximity_regression"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-or.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-or.out.json';

function scratchDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sample-or-'));
}

function main() {
  const x = scratchDir() || DEFAULT_OUT_FILE;
  fs.writeFileSync(x, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "or_operator_proximity_regression: exit code" "1" "$RUN_RC"
assert_contains "or_operator_proximity_regression: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-or.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 12: nullish_operator_proximity_regression — same trick again with
# `??`, the other short-circuit operator the reviewer asked to check.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/nullish_operator_proximity_regression"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-nullish.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-nullish.out.json';

function scratchDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sample-nullish-'));
}

function main() {
  const x = scratchDir() ?? DEFAULT_OUT_FILE;
  fs.writeFileSync(x, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "nullish_operator_proximity_regression: exit code" "1" "$RUN_RC"
assert_contains "nullish_operator_proximity_regression: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-nullish.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 13: comment_and_string_mentions_ignored — a DEFAULT_* name mentioned
# inside a comment and inside a data string (this repository's own
# KNOWN_EXEMPTIONS shape) must never be mistaken for a real usage in either
# direction: it must not manufacture a false "unsafe usage" out of a
# comment/string mention when the ONLY real code usage is genuinely safe.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/comment_and_string_mentions_ignored"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-commented.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

// see DEFAULT_OUT_FILE below for the real default
const DEFAULT_OUT_FILE = 'sample-commented.out.json';
const NOTES = ['DEFAULT_OUT_FILE is the scratch filename'];

function scratchDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sample-commented-'));
}

function main() {
  const args = {};
  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  fs.writeFileSync(args.out, '{}', 'utf8');
  void NOTES;
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "comment_and_string_mentions_ignored: exit code" "0" "$RUN_RC"
assert_not_contains "comment_and_string_mentions_ignored: no FOUND line" "$RUN_OUT" "FOUND:"

# ---------------------------------------------------------------------------
# Case 14: reassignment_branch_regression — REWORK ROUND 2's own reported
# false-clear (the reviewer's first fixture, reproduced verbatim), proven
# against the committed script from round 1: `dirCache` is assigned an
# UNSAFE value under one branch (`process.env.SAMPLE_DEBUG` set) and a
# tmpdir-rooted value under the other, with the SAFE assignment sitting
# textually LAST. The round-1 script's `findAssignmentRhs` picked the last
# textual match and cleared `dirCache` -- and therefore the DEFAULT_OUT_FILE
# usage wrapping it -- as unconditionally safe, ignoring that the debug
# branch writes into the tree. Fixed by requiring EVERY assignment to
# resolve safe (`.every()`, never `.some()`/"last wins").
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/reassignment_branch_regression"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-reassign.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-reassign.out.json';

let dirCache = null;
function scratchDir() {
  if (!dirCache) {
    if (process.env.SAMPLE_DEBUG) {
      dirCache = 'debug-dump';
    } else {
      dirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-reassign-'));
    }
  }
  return dirCache;
}

function main() {
  const args = {};
  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  fs.writeFileSync(args.out, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "reassignment_branch_regression: exit code" "1" "$RUN_RC"
assert_contains "reassignment_branch_regression: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-reassign.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 15: helper_return_branch_regression — the reviewer's second fixture:
# a helper with TWO `return` statements, one unsafe, one tmpdir-rooted. The
# round-1 script's `.some()` cleared the helper safe because AT LEAST ONE
# return qualified, ignoring that calling the helper with the env flag set
# takes the unsafe path at runtime. Fixed the same way: `.every()`.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/helper_return_branch_regression"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-return.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-return.out.json';

function scratchDir() {
  if (process.env.SAMPLE_DEBUG) {
    return 'debug-dump';
  }
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sample-return-'));
}

function main() {
  const args = {};
  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  fs.writeFileSync(args.out, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "helper_return_branch_regression: exit code" "1" "$RUN_RC"
assert_contains "helper_return_branch_regression: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-return.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 16: zero_recognized_returns_fails_closed — this Task's own addition,
# requested alongside the two reviewer fixtures above: switching bare
# `.some()` to `.every()` would, on its own, silently FLIP the "helper has
# zero recognized `return <expr>;` lines" case from correctly-unsafe
# (`[].some(...)` is `false`) to incorrectly-safe (`[].every(...)` is
# `true` in JS -- vacuous truth). scratchDir() below never returns a value
# at all (it only assigns to a global), so it must resolve UNSAFE, not be
# cleared merely because there was nothing to disagree with it.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/zero_recognized_returns_fails_closed"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-noreturn.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-noreturn.out.json';

function scratchDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-noreturn-'));
  globalThis.__sampleDir = dir;
}

function main() {
  const args = {};
  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  fs.writeFileSync(args.out, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "zero_recognized_returns_fails_closed: exit code" "1" "$RUN_RC"
assert_contains "zero_recognized_returns_fails_closed: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-noreturn.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 17: non_leading_argument_regression — a FOURTH "picks one
# representative" spot found and closed in this same pass (not one of the
# reviewer's two named threads): the old sibling-argument loop cleared a
# usage safe when ANY OTHER argument of the enclosing path.join/resolve
# call was tmpdir-rooted, regardless of argument ORDER. `path.join(a, b)`
# is a plain left-to-right concatenation -- whether the whole result is
# absolute is governed by the FIRST argument alone, never a later one
# (`path.join('a', '/tmp/x')` is the relative string `'a/tmp/x'`, not
# `'/tmp/x'`). `scratchDir()` sitting in argument position 1 (not 0) here
# never actually anchors the result outside the tree.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/non_leading_argument_regression"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-not-first-arg.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-not-first-arg.out.json';

function scratchDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sample-not-first-arg-'));
}

function main() {
  const args = {};
  if (!args.out) args.out = path.join('some-prefix', scratchDir(), DEFAULT_OUT_FILE);
  fs.writeFileSync(args.out, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "non_leading_argument_regression: exit code" "1" "$RUN_RC"
assert_contains "non_leading_argument_regression: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-not-first-arg.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
# Case 18: duplicate_helper_name_fails_closed — the fifth "picks one
# representative" spot closed in this pass: two top-level functions
# sharing the same name used to resolve via a bare `.find()`, silently
# trusting whichever one happened to come first. Now `functionBodyByName`
# requires EXACTLY one match; a duplicate name resolves to null (unresolved
# -> unsafe), never a guess at which body is the "real" one.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/duplicate_helper_name_fails_closed"
mkdir -p "$CASE_DIR/tooling"
cat > "$CASE_DIR/tooling/sample-duplicate-helper.cjs" <<'EOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_OUT_FILE = 'sample-duplicate-helper.out.json';

function scratchDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sample-duplicate-helper-'));
}

function scratchDir() {
  return 'debug-dump';
}

function main() {
  const args = {};
  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  fs.writeFileSync(args.out, '{}', 'utf8');
}

main();
EOF
run_checker "$CASE_DIR"
assert_eq "duplicate_helper_name_fails_closed: exit code" "1" "$RUN_RC"
assert_contains "duplicate_helper_name_fails_closed: FOUND line" "$RUN_OUT" "FOUND: unsafe_default	tooling/sample-duplicate-helper.cjs	DEFAULT_OUT_FILE"

# ---------------------------------------------------------------------------
if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAILURES:$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all check-default-output-paths.cjs table-driven cases passed (clean scratchDir-wrapped pass + unsafe bare CLI-flag default + unsafe env-override resolver (log-paths.cjs shape) + read-only file correctly never swept + real KNOWN_EXEMPTIONS entry genuinely applied + unused default flagged + non-path DEFAULT_* constant ignored + multiline helper vs. cross-flag laundering regression + stale-exemption NOTE + rework round 1's ternary/||/?? proximity false-clear regressions + comment/string mentions never mistaken for a real usage + rework round 2's reassignment-branch/helper-return-branch/zero-returns/non-leading-argument/duplicate-helper-name every()-not-some() regressions)"
