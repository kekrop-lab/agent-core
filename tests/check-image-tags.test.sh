#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for scripts/check-image-tags.cjs (fact TOOL-IMG-7: a pushed tag is never pushed again with other content, so a
# change to an image's Dockerfile comes with a new tag): fixture repositories with a base branch and a feature branch
# (scratch directories, no network), the script run from the repository root of each. Cases:
#   - a changed Dockerfile with the SAME tag is red and names the job, the Dockerfile and the tag (each of the three image
#     directories and Dockerfile.ci),
#   - the same change with a NEW tag is green,
#   - no Dockerfile change is green whatever the tags,
#   - an image the base does not build (a new image, or no .gitlab/image-builds.yml on the base) is green,
#   - a change outside the Dockerfile directories is green,
#   - an image directory that moved: unchanged content is green, changed content with the same tag is red,
#   - the build jobs of the real .gitlab/image-builds.yml name check-image-tags in needs and the job exists, in .pre.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node, git; no network, no token.
#
# Usage: sh tests/check-image-tags.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: TOOL-IMG-7, TOOL-IMG-8, TOOL-IMG-11
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
CHECK="$REPO_ROOT/scripts/check-image-tags.cjs"
[ -f "$CHECK" ] || { echo "ERROR: $CHECK not found" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
FAIL_COUNT=0
FAILURES=""
CASES=0
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

gitc() {
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t git -C "$R" -c core.autocrlf=false "$@"
}

# jobs_file <base tag> <ui tag> <ci tag> <with ui job: yes|no>: the text of an image-builds.yml
jobs_file() {
  cat <<EOF
build-image-base:
  extends: .container-image-build
  variables:
    IMAGE_BUILD_DOCKERFILE: "scripts/docker/agent-core-base/Dockerfile"
    IMAGE_BUILD_TAG: "$1"

build-image-ci:
  extends: .container-image-build
  variables:
    IMAGE_BUILD_DOCKERFILE: "Dockerfile.ci"
    IMAGE_BUILD_TAG: "$3"
EOF
  if [ "$4" = yes ]; then
    cat <<EOF

build-image-ui-web:
  extends: .container-image-build
  variables:
    IMAGE_BUILD_DOCKERFILE: "scripts/docker/agent-core-ui-web/Dockerfile"
    IMAGE_BUILD_TAG: "$2"
EOF
  fi
}

# fixture <name> <base file: yes|no>: a repository whose branch `main` is the base, left on a branch `feature`
fixture() {
  R="$WORK_DIR/$1"
  mkdir -p "$R/.gitlab" "$R/scripts/docker/agent-core-base" "$R/scripts/docker/agent-core-ui-web" "$R/src"
  git init -q -b main "$R"
  printf 'FROM a\n' > "$R/scripts/docker/agent-core-base/Dockerfile"
  printf 'FROM b\n' > "$R/scripts/docker/agent-core-ui-web/Dockerfile"
  printf 'FROM c\n' > "$R/Dockerfile.ci"
  echo one > "$R/src/x"
  if [ "$2" = yes ]; then jobs_file 1 v1.0.0-1 2 yes > "$R/.gitlab/image-builds.yml"; fi
  gitc add -A
  gitc commit -q -m base
  gitc checkout -q -b feature
}

# run_case <label> <expected exit> <expected text in output or empty>
run_case() {
  CASES=$((CASES + 1))
  out="$(cd "$R" && node "$CHECK" --base main 2>&1)" && rc=0 || rc=$?
  [ "$rc" = "$2" ] || fail "$1" "exit $rc, expected $2: $out"
  case "$out" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $out" ;; esac
}

# 1. a changed Dockerfile with the same tag is red, naming job, directory and tag; each of the images
fixture same-tag-base yes
echo more >> "$R/scripts/docker/agent-core-base/Dockerfile"; gitc commit -qam change
run_case "base: changed Dockerfile, same tag" 1 "build-image-base: scripts/docker/agent-core-base differs from main but the tag 1 is the one main uses"
fixture same-tag-web yes
echo more >> "$R/scripts/docker/agent-core-ui-web/Dockerfile"; gitc commit -qam change
run_case "ui-web: changed Dockerfile, same tag" 1 "build-image-ui-web: scripts/docker/agent-core-ui-web differs from main but the tag v1.0.0-1 is the one main uses"
fixture same-tag-ci yes
echo more >> "$R/Dockerfile.ci"; gitc commit -qam change
run_case "ci: changed Dockerfile.ci, same tag" 1 "build-image-ci: Dockerfile.ci differs from main but the tag 2 is the one main uses"
# an own-job image (TOOL-IMG-11) is guarded like every other: its Dockerfile directory is its scope
fixture same-tag-own yes
gitc checkout -q main
mkdir -p "$R/scripts/docker/agent-core-own-curl"
printf 'FROM d\n' > "$R/scripts/docker/agent-core-own-curl/Dockerfile"
printf '\nbuild-image-own-curl:\n  variables:\n    IMAGE_BUILD_DOCKERFILE: "scripts/docker/agent-core-own-curl/Dockerfile"\n    IMAGE_BUILD_TAG: "1"\n' >> "$R/.gitlab/image-builds.yml"
gitc add -A; gitc commit -qm own
gitc checkout -q -b feature-own
echo more >> "$R/scripts/docker/agent-core-own-curl/Dockerfile"; gitc commit -qam change
run_case "own-curl: changed Dockerfile, same tag" 1 "build-image-own-curl: scripts/docker/agent-core-own-curl differs from main but the tag 1 is the one main uses"
sed -i '/agent-core-own-curl\/Dockerfile"$/{n;s/"1"/"2"/;}' "$R/.gitlab/image-builds.yml"; gitc commit -qam bump
run_case "own-curl: changed Dockerfile, new tag" 0 "check-image-tags: OK"

# 2. the same change with a new tag is green
fixture bumped yes
echo more >> "$R/scripts/docker/agent-core-base/Dockerfile"
jobs_file 2 v1.0.0-1 2 yes > "$R/.gitlab/image-builds.yml"; gitc commit -qam change
run_case "changed Dockerfile, new tag" 0 "check-image-tags: OK"

# 3. no Dockerfile change is green, and so is a change outside the image directories
fixture untouched yes
echo two > "$R/src/x"; gitc commit -qam change
run_case "no Dockerfile change" 0 "check-image-tags: OK"

# 4. an image the base does not build, and a base without the file, are green (no tag of it is in use)
fixture new-image no
echo more >> "$R/scripts/docker/agent-core-base/Dockerfile"
jobs_file 1 v1.0.0-1 2 yes > "$R/.gitlab/image-builds.yml"; gitc add -A; gitc commit -qm change
run_case "base without .gitlab/image-builds.yml" 0 "check-image-tags: OK"
fixture added-job yes
printf 'FROM new\n' >> "$R/scripts/docker/agent-core-ui-web/Dockerfile"
{ jobs_file 1 v1.0.0-1 2 no; printf '\nbuild-image-ui-react-native:\n  variables:\n    IMAGE_BUILD_DOCKERFILE: "scripts/docker/agent-core-ui-react-native/Dockerfile"\n    IMAGE_BUILD_TAG: "v1.0.0-1"\n'; } > "$R/.gitlab/image-builds.yml"
gitc commit -qam change
run_case "an image the base does not build" 0 "check-image-tags: OK"

# 4b. an image directory that moved (the Dockerfile became a file of a layer): the content decides, never the path
fixture moved yes
mkdir -p "$R/core/images"
gitc mv scripts/docker/agent-core-base core/images/agent-core-base
sed -i 's#scripts/docker/agent-core-base/Dockerfile#core/images/agent-core-base/Dockerfile#' "$R/.gitlab/image-builds.yml"
gitc add -A; gitc commit -qm move
run_case "a moved image directory, content and tag unchanged" 0 "check-image-tags: OK"
echo more >> "$R/core/images/agent-core-base/Dockerfile"; gitc commit -qam change
run_case "a moved and changed image directory, same tag" 1 "build-image-base: core/images/agent-core-base differs from main but the tag 1 is the one main uses"
sed -i 's#IMAGE_BUILD_TAG: "1"#IMAGE_BUILD_TAG: "3"#' "$R/.gitlab/image-builds.yml"; gitc commit -qam bump
run_case "a moved and changed image directory, new tag" 0 "check-image-tags: OK"

# 5. the real build jobs run behind the guard, in .pre
JOBS="$(cat "$REPO_ROOT/.gitlab/image-builds.yml")"
CASES=$((CASES + 1))
case "$JOBS" in *'check-image-tags:'*) ;; *) fail "real/guard-job" "no job check-image-tags" ;; esac
n="$(printf '%s\n' "$JOBS" | grep -c '^  needs: \[check-image-tags\]$' || true)"
CASES=$((CASES + 1))
[ "$n" = 10 ] || fail "real/needs" "$n build jobs name check-image-tags in needs, expected 10"
CASES=$((CASES + 1))
printf '%s\n' "$JOBS" | sed -n '/^check-image-tags:/,/^$/p' | grep -q '^  stage: \.pre$' || fail "real/guard-stage" "check-image-tags is not in .pre"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT failed of $CASES cases" >&2
  exit 1
fi
echo "OK: check-image-tags - $CASES cases: a changed Dockerfile with an unchanged tag is red for every image, an own-job image included, a new tag, no change, a new image and a base without the file are green, and the build jobs run behind the guard"
