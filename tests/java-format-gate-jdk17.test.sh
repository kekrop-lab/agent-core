#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the format gate of the parent pom.xml on a build JVM OLDER than 21 (agent-core Task #1145, parent Issue #1133),
# the facts in docs/vendoring/format-gate.md. google-java-format 2.x is built for Java 21 and cannot run on a JDK 17, which is
# the JDK of the default Java CI image of stack/java; a gate that is active by default must therefore still work there. The
# parent keeps google-java-format 1.28.0 as its default and raises it to 2.0.0 only on a JVM of 21 or newer (a profile).
# This file proves the default on a JDK 17: a child project (the working-tree pom.xml as its <parent>, nothing declared in
# the child, Java 17 source) resolves 1.28.0, `mvn verify` passes on a formatted tree, fails naming the mis-formatted file,
# and passes again after `mvn spotless:apply`. The Java 25 side is tests/java-format-gate.test.sh.
#
# Needs network (Maven Central) and a JDK (not a JRE) older than 21 with mvn on PATH: it runs in the tests-maven CI group
# (a Maven on JDK 17). Lives at the repository root, outside every vendored layer. It performs no bootstrap.sh install.
#
# Usage: bash tests/java-format-gate-jdk17.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-FMT-1 (a child with no declaration of its own is gated on a JDK 17)
#   VEN-FMT-4 (verify fails naming the file; spotless:apply repairs it)
#   VEN-FMT-5 (the default version of the formatter works on the build JVM the parent is used on)
#   VEN-FMT-9 (the parent's own verify, as the publish job runs it, executes the check and passes; no skip)
#   VEN-FMT-11 (the gate works end to end on a JDK 17 build with the default formatter version)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
POM="$REPO_ROOT/pom.xml"

[ -f "$POM" ] || { echo "ERROR: not found: $POM" >&2; exit 1; }
command -v mvn >/dev/null 2>&1 || { echo "ERROR: mvn not found on PATH" >&2; exit 1; }
command -v java >/dev/null 2>&1 || { echo "ERROR: java not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

# shellcheck source=lib/java-format-gate.sh
. "$SCRIPT_DIR/lib/java-format-gate.sh"

JDK="$(jdk_major)"
case "$JDK" in
  '' | *[!0-9]*) echo "ERROR: cannot read the JDK major version (got [$JDK])" >&2; exit 1 ;;
esac
[ "$JDK" -lt 21 ] || { echo "ERROR: this test needs a JDK older than 21 (found $JDK): the pre-21 default is its subject" >&2; exit 1; }

mk_parent "$WORK_DIR/parent"
C="$WORK_DIR/c"
mk_child "$C" "../parent" 17
cat > "$C/src/main/java/ex/Greeter.java" <<'EOF'
package ex;
public class Greeter {
 public String greet(String name) { return "hello " + name; }
 record Pair(int a, int b) {}
}
EOF

assert_eq "VEN-FMT-5 on JDK $JDK the formatter default is google-java-format 1.28.0" "1.28.0" "$(mvn_eval "$C" google-java-format.version)"

mvn_in "$C" spotless:apply
assert_eq "VEN-FMT-5 spotless:apply with the default formatter on JDK $JDK: exit" "0" "$MVN_RC"
[ "$MVN_RC" = 0 ] || printf '%s\n' "$MVN_OUT" | tail -n 25 | sed 's/^/    | /' >&2
mvn_in "$C" verify
assert_eq "VEN-FMT-4 verify on a formatted tree: exit" "0" "$MVN_RC"
assert_has "VEN-FMT-1 verify on a formatted tree: BUILD SUCCESS" "$MVN_OUT" "BUILD SUCCESS"
assert_has "VEN-FMT-1 the check goal ran in the child's build" "$MVN_OUT" "spotless:3.12.0:check (spotless-check)"

sed -i 's/return "hello " + name;/return   "hello "   +   name;/' "$C/src/main/java/ex/Greeter.java"
mvn_in "$C" verify
assert_eq "VEN-FMT-4 verify on a mis-formatted tree: exit 1" "1" "$MVN_RC"
assert_has "VEN-FMT-4 BUILD FAILURE" "$MVN_OUT" "BUILD FAILURE"
assert_has "VEN-FMT-4 the failure names the file" "$MVN_OUT" "Greeter.java"

mvn_in "$C" spotless:apply
mvn_in "$C" verify
assert_eq "VEN-FMT-4 after spotless:apply, verify passes the gate again" "0" "$MVN_RC"
assert_has "VEN-FMT-4 BUILD SUCCESS after apply" "$MVN_OUT" "BUILD SUCCESS"

# VEN-FMT-9: the parent's own build, as publish-maven-parent runs it (a pom-packaging project with no Java sources, a
# release revision, no skip). The deploy step needs the registry and is not run; deploy runs verify first, which is this.
mvn_in "$WORK_DIR/parent" verify -Drevision=1.2.3
assert_eq "VEN-FMT-9 verify on the parent pom itself: exit" "0" "$MVN_RC"
assert_has "VEN-FMT-9 verify on the parent pom itself: BUILD SUCCESS" "$MVN_OUT" "BUILD SUCCESS"
assert_has "VEN-FMT-9 the check goal was executed in the parent's own build" "$MVN_OUT" "spotless:3.12.0:check (spotless-check)"
case "$MVN_OUT" in *[Ss]kipp*) fail "VEN-FMT-9 the check is not skipped" "the log mentions a skip" ;; esac
PUBLISH_LINES="$(grep -E '^[[:space:]]+- mvn .* deploy' "$REPO_ROOT/.gitlab-ci.yml" || true)"
PUBLISH_CMD="${PUBLISH_LINES%%
*}"
assert_has "VEN-FMT-9 the publish job runs mvn deploy" "$PUBLISH_CMD" "deploy"
case "$PUBLISH_CMD" in *spotless.check.skip*) fail "VEN-FMT-9 the publishing build does not set spotless.check.skip" "$PUBLISH_CMD" ;; esac

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: java-format-gate-jdk17 - on JDK $JDK the default formatter is 1.28.0, verify fails on an unformatted file and apply repairs it"
