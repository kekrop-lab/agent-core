#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the format gate of the parent pom.xml (agent-core Task #1145, parent Issue #1133), the facts in
# docs/vendoring/format-gate.md, on a JDK 25 with a REAL Maven. Child projects name the working-tree pom.xml as their
# <parent> and declare nothing of their own. Four parts:
#
#   A - the formatter accepts the Java 25 syntax: a module import declaration, a flexible constructor body, the unnamed
#       variable `_`, a record pattern in `switch` and a compact source file with an instance `main` are formatted by
#       `spotless:apply` and then pass `spotless:check`; unused imports go; a structured Javadoc block keeps its text
#       byte for byte (fact IDs, a list, a line wider than 120 columns).
#   B - the gate: `mvn verify` on a formatted tree is BUILD SUCCESS, one mis-formatted file is BUILD FAILURE naming that
#       file, after `mvn spotless:apply` it is BUILD SUCCESS again.
#   C - the escape hatch: -Dspotless.check.skip=true lets the same mis-formatted tree build, and `spotless:apply` is not
#       skipped by it.
#   D - the versions: both are exact properties of the parent; on this JDK (21 or newer) google-java-format resolves to
#       2.0.0, and a child that redeclares the property wins over the parent.
# The text checks of the pom (the plugin sits in <build><plugins>, the check goal is bound to verify, no version range,
# AOSP, formatJavadoc off) need no Maven and run first.
#
# Needs network (Maven Central) and a JDK 21 or newer with mvn on PATH: it runs in the tests-maven-jdk25 CI group, whose image
# is a Maven on JDK 25. Lives at the repository root, outside every vendored layer. It performs no bootstrap.sh install.
#
# Usage: bash tests/java-format-gate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-FMT-1 (the plugin is an active <build><plugins> entry; a child with no declaration of its own is gated)
#   VEN-FMT-2 (google-java-format AOSP, formatJavadoc off: Javadoc text byte for byte, unused imports removed)
#   VEN-FMT-3 (Java 25 syntax: module import, flexible constructor body, `_`, record pattern in switch, compact source file)
#   VEN-FMT-4 (the check goal in verify: BUILD FAILURE naming the file, spotless:apply repairs it)
#   VEN-FMT-5 (exact version properties with defaults; the child's redeclaration wins)
#   VEN-FMT-6 (spotless.check.skip skips the check and nothing else)
#   VEN-FMT-8 (on a JDK of 21 or newer the effective google-java-format version is 2.0.0, same AOSP settings)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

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
[ "$JDK" -ge 25 ] || { echo "ERROR: this test needs a JDK 25 or newer (found $JDK): the Java 25 syntax is its subject" >&2; exit 1; }

# ======================= pom text (VEN-FMT-1, 2, 4, 5) =======================
# The parent's own <build><plugins> block, cut from the first column-4 <plugins> (after pluginManagement) to its end.
POM_NOCOMMENT="$(awk 'BEGIN{c=0} { line=$0; while (1) { if (c) { i=index(line,"-->"); if (!i) { line=""; break } line=substr(line,i+3); c=0 } j=index(line,"<!--"); if (!j) break; pre=substr(line,1,j-1); rest=substr(line,j+4); k=index(rest,"-->"); if (k) { line=pre substr(rest,k+3) } else { line=pre; c=1; break } } print line }' "$POM")"
BUILD_PLUGINS="$(printf '%s\n' "$POM_NOCOMMENT" | awk '/<\/pluginManagement>/ { on = 1; next } on')"
assert_has "VEN-FMT-1 spotless sits in <build><plugins>, after pluginManagement" "$BUILD_PLUGINS" "<artifactId>spotless-maven-plugin</artifactId>"
PM_BLOCK="$(printf '%s\n' "$POM_NOCOMMENT" | awk '/<pluginManagement>/ { on = 1 } /<\/pluginManagement>/ { on = 0 } on')"
case "$PM_BLOCK" in *spotless-maven-plugin*) fail "VEN-FMT-1 spotless is not a managed-only entry" "pluginManagement names spotless-maven-plugin" ;; esac
assert_has "VEN-FMT-2 style AOSP" "$BUILD_PLUGINS" "<style>AOSP</style>"
assert_has "VEN-FMT-2 formatJavadoc off" "$BUILD_PLUGINS" "<formatJavadoc>false</formatJavadoc>"
assert_has "VEN-FMT-2 reflowLongStrings off" "$BUILD_PLUGINS" "<reflowLongStrings>false</reflowLongStrings>"
assert_has "VEN-FMT-4 the check goal is bound to verify" "$BUILD_PLUGINS" "<phase>verify</phase>"
assert_has "VEN-FMT-4 the goal is check" "$BUILD_PLUGINS" "<goal>check</goal>"
assert_has "VEN-FMT-5 the plugin version is a property" "$BUILD_PLUGINS" '<version>${spotless.version}</version>'
assert_has "VEN-FMT-5 the formatter version is a property" "$BUILD_PLUGINS" '<version>${google-java-format.version}</version>'
EXACT='^[0-9]+(\.[0-9]+)+$'
for prop in spotless.version google-java-format.version; do
  # The first declaration is the default; the JDK profile declares google-java-format.version a second time.
  vals="$(printf '%s\n' "$POM_NOCOMMENT" | sed -n "s#^ *<$prop>\(.*\)</$prop>.*#\1#p")"
  val="${vals%%
*}"
  text_grep_q "$val" -E "$EXACT" || fail "VEN-FMT-5 $prop has an exact default" "got [$val]"
done
assert_has "VEN-FMT-8 the profile is activated by a build JVM of 21 or newer" "$POM_NOCOMMENT" "<jdk>[21,)</jdk>"
assert_has "VEN-FMT-8 the profile sets google-java-format 2.0.0" "$(printf '%s\n' "$POM_NOCOMMENT" | awk '/<profiles>/ { on = 1 } on')" "<google-java-format.version>2.0.0</google-java-format.version>"
assert_has "VEN-FMT-6 spotless.check.skip is declared, false by default" "$POM_NOCOMMENT" "<spotless.check.skip>false</spotless.check.skip>"

# ======================= Part A - Java 25 syntax and Javadoc =======================
mk_parent "$WORK_DIR/parent"
A="$WORK_DIR/a"
mk_child "$A" "../parent" 25
SRC="$A/src/main/java/ex"

cat > "$SRC/ModuleImport.java" <<'EOF'
package ex;
import module java.base;
import java.io.File;
public class ModuleImport { List<String> names; }
EOF
cat > "$SRC/FlexibleConstructor.java" <<'EOF'
package ex;
public class FlexibleConstructor {
 static class Base { final int v; Base(int v){this.v=v;} }
 static class Derived extends Base { Derived(int v) { if (v<0) { throw new IllegalArgumentException("negative"); } super(v); } }
}
EOF
cat > "$SRC/Unnamed.java" <<'EOF'
package ex;
public class Unnamed {
 static void loop(java.util.List<String> l) { for (var _ : l) { System.out.println("x"); } }
 static int caught() { try { return Integer.parseInt("x"); } catch (NumberFormatException _) { return 0; } }
}
EOF
cat > "$SRC/RecordPattern.java" <<'EOF'
package ex;
public class RecordPattern {
 sealed interface Shape permits Circle, Square {}
 record Circle(int r) implements Shape {}
 record Square(int s) implements Shape {}
 record Box(Shape a, Shape b) {}
 static int area(Object o) { return switch (o) { case Box(Circle(var r), Square(int s)) -> r+s; case Box(var _, var _) -> 0; default -> 1; }; }
}
EOF
cat > "$SRC/CompactSource.java" <<'EOF'
void main() {
  IO.println("hi");
}
EOF
cat > "$SRC/Javadoc.java" <<'EOF'
package ex;
/**
 * Structured block.
 *
 * <p>Facts: VEN-FMT-2,   VEN-FMT-3.
 *
 * <ul>
 *   <li>VEN-FMT-2   first   item</li>
 *   <li>a line that is much much much much much much much much much much much much much much much much much much longer than 120 columns</li>
 * </ul>
 */
public class Javadoc {
    /** Short   doc   with   odd   spacing. */
    int x;
}
EOF
# The Javadoc text: every line of every /** ... */ block, without the indentation the formatter owns.
javadoc_text() { awk '/\/\*\*/ { on = 1 } on { sub(/^[ \t]+/, ""); print } /\*\// { on = 0 }' "$1"; }
JAVADOC_BEFORE="$(javadoc_text "$SRC/Javadoc.java")"

mvn_in "$A" spotless:apply
assert_eq "VEN-FMT-3 spotless:apply on the Java 25 sources: exit" "0" "$MVN_RC"
[ "$MVN_RC" = 0 ] || printf '%s\n' "$MVN_OUT" | tail -n 25 | sed 's/^/    | /' >&2
mvn_in "$A" spotless:check
assert_eq "VEN-FMT-3 spotless:check after apply: exit" "0" "$MVN_RC"
assert_has "VEN-FMT-3 spotless:check after apply: BUILD SUCCESS" "$MVN_OUT" "BUILD SUCCESS"

assert_has "VEN-FMT-3 the module import survives" "$(cat "$SRC/ModuleImport.java")" "import module java.base;"
case "$(cat "$SRC/ModuleImport.java")" in *java.io.File*) fail "VEN-FMT-2 the unused import is removed" "java.io.File is still imported" ;; esac
assert_has "VEN-FMT-2 AOSP indents by four" "$(cat "$SRC/FlexibleConstructor.java")" "
    static class Base {"
assert_has "VEN-FMT-3 the statement before super(...) stays" "$(cat "$SRC/FlexibleConstructor.java")" "throw new IllegalArgumentException"
assert_has "VEN-FMT-3 the unnamed variable stays" "$(cat "$SRC/Unnamed.java")" "var _ : l"
assert_has "VEN-FMT-3 the unnamed catch parameter stays" "$(cat "$SRC/Unnamed.java")" "NumberFormatException _"
assert_has "VEN-FMT-3 the nested record pattern stays" "$(cat "$SRC/RecordPattern.java")" "case Box(Circle(var r), Square(int s))"
assert_has "VEN-FMT-3 the compact source file is formatted with the four-space indent" "$(cat "$SRC/CompactSource.java")" '
    IO.println("hi");'
assert_eq "VEN-FMT-2 the Javadoc text is unchanged byte for byte" "$JAVADOC_BEFORE" "$(javadoc_text "$SRC/Javadoc.java")"

# ======================= Part B - the gate in verify =======================
B="$WORK_DIR/b"
mk_child "$B" "../parent" 25
cat > "$B/src/main/java/ex/Greeter.java" <<'EOF'
package ex;
public class Greeter {
 public String greet(String name) { return "hello " + name; }
}
EOF
mvn_in "$B" spotless:apply
assert_eq "VEN-FMT-4 spotless:apply of the fixture: exit" "0" "$MVN_RC"
mvn_in "$B" verify
assert_eq "VEN-FMT-4 verify on a formatted tree: exit" "0" "$MVN_RC"
assert_has "VEN-FMT-1 verify on a formatted tree: BUILD SUCCESS, the gate ran with no declaration in the child" "$MVN_OUT" "BUILD SUCCESS"
assert_has "VEN-FMT-1 the check goal ran in the child's build" "$MVN_OUT" "spotless:3.12.0:check (spotless-check)"
[ "$MVN_RC" = 0 ] || printf '%s\n' "$MVN_OUT" | tail -n 25 | sed 's/^/    | /' >&2

# One deliberately mis-formatted line.
sed -i 's/return "hello " + name;/return   "hello "   +   name;/' "$B/src/main/java/ex/Greeter.java"
mvn_in "$B" verify
assert_eq "VEN-FMT-4 verify on a mis-formatted tree: exit 1" "1" "$MVN_RC"
assert_has "VEN-FMT-4 verify on a mis-formatted tree: BUILD FAILURE" "$MVN_OUT" "BUILD FAILURE"
assert_has "VEN-FMT-4 the failure names the file" "$MVN_OUT" "Greeter.java"
assert_has "VEN-FMT-4 the failure names the fix" "$MVN_OUT" "spotless:apply"

# ======================= Part C - the escape hatch =======================
mvn_in "$B" verify -Dspotless.check.skip=true
assert_eq "VEN-FMT-6 -Dspotless.check.skip=true: the mis-formatted tree builds" "0" "$MVN_RC"
assert_has "VEN-FMT-6 BUILD SUCCESS under the skip" "$MVN_OUT" "BUILD SUCCESS"
mvn_in "$B" spotless:apply -Dspotless.check.skip=true
assert_eq "VEN-FMT-6 the skip does not touch spotless:apply" "0" "$MVN_RC"
assert_has "VEN-FMT-6 spotless:apply still reformats under the skip" "$(cat "$B/src/main/java/ex/Greeter.java")" 'return "hello " + name;'

mvn_in "$B" verify
assert_eq "VEN-FMT-4 after spotless:apply, verify passes the gate again" "0" "$MVN_RC"
assert_has "VEN-FMT-4 BUILD SUCCESS after apply" "$MVN_OUT" "BUILD SUCCESS"

# ======================= Part D - versions =======================
assert_eq "VEN-FMT-8 on JDK $JDK the effective google-java-format version is 2.0.0" "2.0.0" "$(mvn_eval "$B" google-java-format.version)"
assert_eq "VEN-FMT-5 the plugin version property" "3.12.0" "$(mvn_eval "$B" spotless.version)"
D="$WORK_DIR/d"
mk_child "$D" "../parent" 25 "<google-java-format.version>1.28.0</google-java-format.version>"
assert_eq "VEN-FMT-5 a child that redeclares the property wins over the parent" "1.28.0" "$(mvn_eval "$D" google-java-format.version)"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: java-format-gate - Java 25 syntax and byte-exact Javadoc (A), verify fails on an unformatted file and apply repairs it (B), spotless.check.skip (C), version properties (D)"
