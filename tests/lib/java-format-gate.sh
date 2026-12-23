# tests/lib/java-format-gate.sh - shared helpers of tests/java-format-gate.test.sh and
# tests/java-format-gate-jdk17.test.sh (the format gate of the parent pom.xml, docs/vendoring/format-gate.md).
# Sourced, never executed; no shebang on purpose. The sourcing test sets REPO_ROOT, WORK_DIR and the
# FAIL_COUNT/FAILURES accumulator and defines fail().
#
# A child project is a scratch directory whose pom names the REAL working-tree pom.xml as its parent
# through <relativePath>, so what is tested is the parent as written, not a copy of its text.

assert_eq() {
  [ "$3" = "$2" ] && return 0
  fail "$1" "expected [$2] got [$3]"
}

assert_has() {
  case "$2" in *"$3"*) return 0 ;; esac
  fail "$1" "expected to contain [$3], got: $(printf '%s' "$2" | tail -c 600)"
}

# jdk_major - the major version of the JDK that runs Maven (the one the parent's profile keys on).
jdk_major() {
  java -XshowSettings:properties -version 2>&1 | sed -n 's/^ *java\.specification\.version = //p'
}

# parent_version - the literal version the parent pom.xml carries.
parent_version() {
  sed -n 's:^  <version>\(.*\)</version>.*:\1:p' "$REPO_ROOT/pom.xml" | sed -n '1p'
}

# mk_parent <dir> - the parent pom as a scratch copy at <dir>/pom.xml (a published pom is a copy too).
mk_parent() {
  mkdir -p "$1"
  cp "$REPO_ROOT/pom.xml" "$1/pom.xml"
}

# mk_child <dir> <parent-dir> <release> [extra-properties-xml] - a child project with no formatter
# declaration of its own: whatever it does, it inherits.
mk_child() {
  mkdir -p "$1/src/main/java/ex"
  cat > "$1/pom.xml" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.kekrop.agent-core</groupId>
    <artifactId>agent-core-parent</artifactId>
    <version>$(parent_version)</version>
    <relativePath>$2/pom.xml</relativePath>
  </parent>
  <artifactId>format-gate-child</artifactId>
  <version>1</version>
  <properties>
    <maven.compiler.release>$3</maven.compiler.release>
    ${4:-}
  </properties>
</project>
EOF
}

# mvn_in <dir> <args...> - sets MVN_OUT and MVN_RC; never stops the test on a red build.
mvn_in() {
  _d="$1"; shift
  MVN_RC=0
  MVN_OUT="$(cd "$_d" && mvn -B -ntp -Drevision=0-SNAPSHOT "$@" 2>&1)" || MVN_RC=$?
}

# mvn_eval <dir> <expression> - the value Maven resolves for a property in the child.
mvn_eval() {
  mvn_in "$1" -q help:evaluate "-Dexpression=$2" -DforceStdout
  printf '%s' "$MVN_OUT" | tail -n 1
}
