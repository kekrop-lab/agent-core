#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the opt-in container layer's image-build template (core/ci/container-image-build.yml).
# It reads the WORKING-TREE layer files and RUNS the template's own script against a stub builder: the script is
# cut out of the fragment, every `/kaniko` path in it is pointed at a scratch directory, and `/kaniko/executor`
# is a stub that records its argument vector. So what is asserted is the command the builder would really get,
# never a re-statement of the template's text. The end-to-end splice through a real bootstrap run is
# tests/container-layer-bootstrap.test.sh.
#
# Docs facts (docs/vendoring/container-layer.md) checked here:
#   VEN-CTR-1   core ships the CI fragment defining the hidden job and it is the only definition (the opt-in layer ships
#               none, only index.md and README.md)
#   VEN-CTR-2   no script of its own is needed: the variables select dockerfile, context, destination,
#               digest file and cache repository, each with a documented default; README lists them
#   VEN-CTR-3   no host name of any instance, registry or mirror in the template
#   VEN-CTR-4   no privileged mode, no Docker socket in the template
#   VEN-CTR-5   builder martizih/kaniko, -debug variant, an exact version tag
#   VEN-CTR-9   DOCKERHUB_MIRROR is passed as --registry-mirror when set and non-empty, never otherwise
#   VEN-CTR-10  exactly two scoped insecure registries ($CI_REGISTRY and the DOCKERHUB_MIRROR host when set and
#               non-empty, one only otherwise); no global TLS skip
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core CI job.
# Needs sh, awk, sed, grep, base64, tr; no network, no token.
# Usage: sh tests/container-layer.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
LAYER="${CONTAINER_LAYER_ROOT:-$SCRIPT_DIR/../stack/container}"
FRAGMENT="${CONTAINER_TEMPLATE:-$SCRIPT_DIR/../core/ci/container-image-build.yml}"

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
assert_has() {
  CASES=$((CASES + 1))
  case "$2" in *"$3"*) ;; *) fail "$1" "expected [$3] in: $2" ;; esac
}
assert_lacks() {
  CASES=$((CASES + 1))
  case "$2" in *"$3"*) fail "$1" "did not expect [$3] in: $2" ;; *) ;; esac
}

for f in "$FRAGMENT" "$LAYER/index.md" "$LAYER/README.md"; do
  [ -f "$f" ] || { echo "ERROR: missing layer file $f (VEN-CTR-1)" >&2; exit 1; }
done
# The template is a file of core, defined once: the opt-in layer ships documentation only, no second copy.
CASES=$((CASES + 1))
[ ! -e "$LAYER/ci" ] || fail "ctr1-no-second-copy" "the opt-in layer must not ship a ci/ directory, the template is a file of core: $(ls "$LAYER/ci")"

# ---- VEN-CTR-1: the fragment defines the hidden job and nothing runnable -------------------------------
TOP_KEYS="$(grep -E '^[^[:space:]#][^:]*:' "$FRAGMENT" | sed 's/:.*//')"
CASES=$((CASES + 1))
[ "$TOP_KEYS" = ".container-image-build" ] || fail "ctr1-top-keys" "fragment top-level keys must be exactly the hidden job, got [$TOP_KEYS]"

# ---- VEN-CTR-3 / -4 / -5: static properties of the template, comments excluded -------------------------
BODY="$(grep -v '^[[:space:]]*#' "$FRAGMENT")"
HOSTLIKE="$(printf '%s\n' "$BODY" | grep -Eo '[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:[0-9]+)?' | grep -v 'config.json' | grep -v '^vnd\.' || true)"
assert_lacks "ctr3-no-host-name" "$HOSTLIKE" "."
assert_lacks "ctr3-no-localhost" "$BODY" "localhost"
assert_lacks "ctr4-no-privileged" "$BODY" "privileged"
assert_lacks "ctr4-no-docker-sock" "$BODY" "docker.sock"
assert_lacks "ctr4-no-dind" "$BODY" "docker:dind"
assert_has "ctr5-builder-image-exact" "$BODY" "name: martizih/kaniko:v1.29.1-debug"
assert_lacks "ctr5-no-latest" "$BODY" ":latest"
assert_lacks "ctr10-no-global-tls-skip" "$BODY" "--skip-tls-verify"
assert_lacks "ctr10-no-insecure-pull" "$BODY" "--insecure-pull"

# ---- VEN-CTR-2: documented defaults and the README variable list ---------------------------------------
README="$(cat "$LAYER/README.md")"
for v in IMAGE_BUILD_DOCKERFILE IMAGE_BUILD_CONTEXT IMAGE_BUILD_IMAGE IMAGE_BUILD_TAG IMAGE_BUILD_DIGEST_FILE IMAGE_BUILD_CACHE_REPO IMAGE_BUILD_SKIP_IF_PRESENT DOCKERHUB_MIRROR; do
  assert_has "ctr2-readme-lists-$v" "$README" "| \`$v\` |"
done
assert_has "ctr2-default-dockerfile" "$BODY" 'IMAGE_BUILD_DOCKERFILE: "Dockerfile"'
assert_has "ctr2-default-context" "$BODY" 'IMAGE_BUILD_CONTEXT: "$CI_PROJECT_DIR"'
assert_has "ctr2-default-image" "$BODY" 'IMAGE_BUILD_IMAGE: "$CI_REGISTRY_IMAGE"'
assert_has "ctr2-default-tag" "$BODY" 'IMAGE_BUILD_TAG: "$CI_COMMIT_SHORT_SHA"'
assert_has "ctr2-default-skip-unset" "$BODY" 'IMAGE_BUILD_SKIP_IF_PRESENT: ""'

# ---- run the template's script against a stub builder --------------------------------------------------
# The script is the block scalar under `script:` (six-space indent in the fragment).
SCRIPT_FILE="$WORK_DIR/template-script.sh"
awk '/^  script:/ {s=1; next} s && /^    - \|/ {b=1; next} b {sub(/^      /, ""); print}' "$FRAGMENT" \
  | sed "s#/kaniko#$WORK_DIR/kaniko#g" > "$SCRIPT_FILE"
[ -s "$SCRIPT_FILE" ] || { echo "ERROR: could not cut the script out of $FRAGMENT" >&2; exit 1; }

mkdir -p "$WORK_DIR/kaniko"
cat > "$WORK_DIR/kaniko/executor" <<'STUB'
#!/bin/sh
# Stub builder: one argument per line, so the test sees the exact vector.
for a in "$@"; do printf '%s\n' "$a"; done
STUB
chmod +x "$WORK_DIR/kaniko/executor"

# run_template <name> [VAR=value ...]: sets OUT to the builder's argument vector, one per line.
run_template() {
  _name="$1"
  shift
  OUT="$(env -i PATH="$PATH" \
    CI_REGISTRY="registry.example.invalid:5050" CI_REGISTRY_USER="u" CI_REGISTRY_PASSWORD="p" \
    CI_REGISTRY_IMAGE="registry.example.invalid:5050/g/p" CI_PROJECT_DIR="/builds/g/p" CI_COMMIT_SHORT_SHA="abc1234" \
    IMAGE_BUILD_DOCKERFILE="Dockerfile" IMAGE_BUILD_CONTEXT="/builds/g/p" \
    IMAGE_BUILD_IMAGE="registry.example.invalid:5050/g/p" IMAGE_BUILD_TAG="abc1234" \
    IMAGE_BUILD_DIGEST_FILE="" IMAGE_BUILD_CACHE_REPO="" \
    "$@" sh "$SCRIPT_FILE" 2>&1)" || fail "$_name" "template script exited non-zero: $OUT"
}
has_line() { printf '%s\n' "$OUT" | grep -qxF -- "$1"; }
expect_line() { CASES=$((CASES + 1)); has_line "$2" || fail "$1" "builder vector lacks the line [$2]: $OUT"; }
expect_no_line() { CASES=$((CASES + 1)); ! has_line "$2" || fail "$1" "builder vector has the line [$2]: $OUT"; }

# defaults: destination, context, dockerfile, the one insecure registry (unset mirror), nothing optional
run_template defaults
expect_line "ctr2-dest" "registry.example.invalid:5050/g/p:abc1234"
expect_line "ctr2-context" "/builds/g/p"
expect_line "ctr2-dockerfile" "Dockerfile"
expect_line "ctr10-insecure-exactly-ci-registry" "registry.example.invalid:5050"
assert_has "ctr10-insecure-flag-paired" "$(printf '%s\n' "$OUT" | grep -A1 -x -- '--insecure-registry' | tr '\n' ' ')" "--insecure-registry registry.example.invalid:5050"
CASES=$((CASES + 1))
[ "$(printf '%s\n' "$OUT" | grep -cx -- '--insecure-registry')" = 1 ] || fail "ctr10-one-insecure" "expected exactly one --insecure-registry: $OUT"
expect_no_line "ctr9-no-mirror-unset" "--registry-mirror"
expect_no_line "ctr2-no-digest-unset" "--digest-file"
expect_no_line "ctr2-no-cache-unset" "--cache-repo"
expect_no_line "ctr10-no-tls-skip" "--skip-tls-verify"

# mirror: passed when set and non-empty, absent when empty
run_template mirror-set DOCKERHUB_MIRROR="mirror.example.invalid:5000"
expect_line "ctr9-mirror-flag" "--registry-mirror"
expect_line "ctr9-mirror-value" "mirror.example.invalid:5000"
run_template mirror-empty DOCKERHUB_MIRROR=""
expect_no_line "ctr9-mirror-empty-no-flag" "--registry-mirror"
count_insecure() { printf '%s
' "$OUT" | grep -cx -- '--insecure-registry' || true; }
CASES=$((CASES + 1))
[ "$(count_insecure)" = 1 ] || fail "ctr10-empty-mirror-one-insecure" "expected exactly one --insecure-registry with an empty mirror: $OUT"
expect_no_line "ctr10-empty-mirror-no-tls-skip" "--skip-tls-verify"

# mirror set: its host (port kept, scheme and path stripped) is the second, separately scoped insecure registry
CASES=$((CASES + 1))
run_template mirror-insecure DOCKERHUB_MIRROR="mirror.example.invalid:5001"
[ "$(count_insecure)" = 2 ] || fail "ctr10-mirror-two-insecure" "expected exactly two --insecure-registry with a mirror: $OUT"
assert_has "ctr10-mirror-insecure-pair" "$(printf '%s
' "$OUT" | grep -A1 -x -- '--insecure-registry' | tr '
' ' ')" "--insecure-registry mirror.example.invalid:5001"
assert_has "ctr10-ci-registry-still-insecure" "$(printf '%s
' "$OUT" | grep -A1 -x -- '--insecure-registry' | tr '
' ' ')" "--insecure-registry registry.example.invalid:5050"
expect_no_line "ctr10-mirror-no-tls-skip" "--skip-tls-verify"
run_template mirror-url DOCKERHUB_MIRROR="http://mirror.example.invalid:5001/v2/"
expect_line "ctr10-mirror-url-host-only" "mirror.example.invalid:5001"
expect_line "ctr9-mirror-url-passed-as-is" "http://mirror.example.invalid:5001/v2/"

# every variable moves its own argument
run_template custom IMAGE_BUILD_DOCKERFILE="docker/Dockerfile.x" IMAGE_BUILD_CONTEXT="/builds/g/p/app" \
  IMAGE_BUILD_IMAGE="registry.example.invalid:5050/g/p/app" IMAGE_BUILD_TAG="v9" \
  IMAGE_BUILD_DIGEST_FILE="digest.txt" IMAGE_BUILD_CACHE_REPO="registry.example.invalid:5050/g/p/cache"
expect_line "ctr2-custom-dest" "registry.example.invalid:5050/g/p/app:v9"
expect_line "ctr2-custom-dockerfile" "docker/Dockerfile.x"
expect_line "ctr2-custom-context" "/builds/g/p/app"
expect_line "ctr2-digest-flag" "--digest-file"
expect_line "ctr2-digest-value" "digest.txt"
expect_line "ctr2-cache-flag" "--cache-repo"
expect_line "ctr2-cache-value" "registry.example.invalid:5050/g/p/cache"

# the push credential file names exactly CI_REGISTRY
AUTH="$(cat "$WORK_DIR/kaniko/.docker/config.json")"
assert_has "ctr10-auth-host" "$AUTH" '"registry.example.invalid:5050"'

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT of $CASES container-layer case(s)" >&2
  exit 1
fi
echo "OK: container layer - $CASES cases (fragment shape, no host name, no privileged/socket, exact builder pin, variables and defaults, mirror set/empty/unset, one insecure registry, or two with a mirror, no TLS skip)"
