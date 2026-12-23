#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the published parent pom.xml (Task #1416): its coordinates and metadata, what a child inherits from it,
# and that stack/java/maven-parent.md states its version. The child is a scratch project whose <parent> is a copy of the
# working-tree pom.xml. Runs in the tests-maven CI group (mvn, a JDK). Performs no bootstrap.sh install.
#
# Usage: bash tests/parent-pom.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-POM-1  (coordinates)
#   VEN-POM-2  (a literal version of its own)
#   VEN-POM-3  (a child without its own revision builds as 0-SNAPSHOT)
#   VEN-POM-4  (metadata; no email address)
#   VEN-POM-5  (a child inherits licenses, developers, scm and url)
#   VEN-POM-6  (a child keeps distributionManagement and runs no signing or publishing step)
#   VEN-POM-9  (nothing more goes to the private registry)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
command -v mvn >/dev/null 2>&1 || { echo "ERROR: mvn not found on PATH" >&2; exit 1; }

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
# shellcheck source=lib/text-match.sh
. "$SCRIPT_DIR/lib/text-match.sh"

# The pom without its comments, one line.
POM="$(awk 'BEGIN { RS = "-->" } { sub(/<!--.*/, ""); print }' "$REPO_ROOT/pom.xml" | tr -d '\r' | tr '\n' ' ' | sed 's/>  *</></g')"
VERSION="$(parent_version)"

assert_has "VEN-POM-1 coordinates and packaging" "$POM" "<groupId>org.kekrop.agent-core</groupId><artifactId>agent-core-parent</artifactId><version>$VERSION</version><packaging>pom</packaging>"
text_grep_q "$VERSION" -Ex '[0-9]+\.[0-9]+\.[0-9]+' || fail "VEN-POM-2 the version is a literal X.Y.Z" "got [$VERSION]"
for element in name description url; do
  assert_has "VEN-POM-4 $element is declared" "$POM" "<$element>"
done
assert_has "VEN-POM-4 the MIT license" "$POM" "<licenses><license><name>MIT License</name>"
assert_has "VEN-POM-4 the developer, a name only" "$POM" "<developers><developer><name>Andrei Lomakin</name></developer></developers>"
case "$POM" in *"<email>"*) fail "VEN-POM-4 pom.xml holds no <email> element" "found one" ;; esac
assert_has "VEN-POM-4 scm names the public repository" "$POM" "<scm><connection>scm:git:https://gitlab.com/kekrop-lab/agent-core/instructions.git</connection><developerConnection>scm:git:ssh://git@gitlab.com/kekrop-lab/agent-core/instructions.git</developerConnection><url>https://gitlab.com/kekrop-lab/agent-core/instructions</url></scm>"

mk_parent "$WORK_DIR/parent"
C="$WORK_DIR/child"
mkdir -p "$C"
# A child that declares no revision, licenses, developers, scm or url of its own.
cat >"$C/pom.xml" <<XML
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.kekrop.agent-core</groupId>
    <artifactId>agent-core-parent</artifactId>
    <version>$VERSION</version>
    <relativePath>../parent/pom.xml</relativePath>
  </parent>
  <artifactId>revisionless-child</artifactId>
  <version>\${revision}</version>
</project>
XML

MVN_RC=0
MVN_OUT="$(cd "$C" && mvn -B -ntp help:effective-pom -Doutput="$C/effective.xml" 2>&1)" || MVN_RC=$?
assert_eq "effective pom of the child: exit" 0 "$MVN_RC"
EFFECTIVE="$(tr -d '\r' <"$C/effective.xml" | tr '\n' ' ' | sed 's/>  *</></g')"
assert_has "VEN-POM-3 the child builds as 0-SNAPSHOT" "$EFFECTIVE" "<artifactId>revisionless-child</artifactId><version>0-SNAPSHOT</version>"
assert_has "VEN-POM-6 the child keeps the inherited distributionManagement" "$EFFECTIVE" "<distributionManagement><repository><id>gitlab-maven</id>"
assert_has "VEN-POM-5 the child inherits the license" "$EFFECTIVE" "<name>MIT License</name>"
assert_has "VEN-POM-5 the child inherits the developer" "$EFFECTIVE" "<name>Andrei Lomakin</name>"
assert_has "VEN-POM-5 the child inherits scm" "$EFFECTIVE" "scm:git:https://gitlab.com/kekrop-lab/agent-core/instructions.git"
assert_has "VEN-POM-5 the child inherits url" "$EFFECTIVE" "<url>https://gitlab.com/kekrop-lab/agent-core/instructions"

MVN_RC=0
MVN_OUT="$(cd "$C" && mvn -B -ntp verify 2>&1)" || MVN_RC=$?
assert_eq "VEN-POM-6 mvn verify of the child: exit" 0 "$MVN_RC"
assert_has "VEN-POM-3 mvn verify builds the child as 0-SNAPSHOT" "$MVN_OUT" "revisionless-child 0-SNAPSHOT"
case "$MVN_OUT" in *gpg:* | *central-publishing* | *nexus-staging* | *deploy:*) fail "VEN-POM-6 no signing or publishing step runs in a child" "$(printf '%s' "$MVN_OUT" | tail -c 600)" ;; esac

# The consumer document states the version once.
DOC="$(cat "$REPO_ROOT/stack/java/maven-parent.md")"
assert_has "VEN-POM-2 maven-parent.md states the parent's version" "$DOC" "**Current version of the parent: \`$VERSION\`.**"
assert_has "VEN-POM-1 maven-parent.md names the coordinates" "$DOC" "org.kekrop.agent-core:agent-core-parent"

PUBLISH_JOB="$(sed -n '/^publish-maven-parent:/,/^$/p' "$REPO_ROOT/.gitlab-ci.yml")"
assert_has "VEN-POM-9 the publish job runs the Central script" "$PUBLISH_JOB" "scripts/central-publish.sh publish"
case "$PUBLISH_JOB" in *"mvn "* | *deploy* | *CI_JOB_TOKEN*) fail "VEN-POM-9 the publish job deploys nothing to the private registry" "$PUBLISH_JOB" ;; esac
[ ! -e "$REPO_ROOT/scripts/ci-maven-settings.xml" ] || fail "VEN-POM-9 no registry credential wiring is left" "scripts/ci-maven-settings.xml exists"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: parent-pom - coordinates and metadata, what a child inherits (0-SNAPSHOT, no publishing step), documented version $VERSION"
