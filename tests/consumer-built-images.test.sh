#!/bin/bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the shipped CI images a consumer builds in its own registry (docs/tooling/ci-images.md, docs/vendoring/): the REAL
# `bootstrap.sh --tag HEAD --source <this repository>` runs into four scratch consumers and the cases of
# tests/lib/consumer-built-images-cases.cjs read what each of them received:
#   base   core, tooling                                   -> the base image build job only
#   web    core, tooling, stack/ui-web                     -> plus the web image build job
#   rn     core, tooling, stack/ui-react-native            -> plus the React Native image build job
#   all    every layer with CI jobs on a shipped image     -> all three, and the jobs of stack/docs, requirements, ui, angular and java
# Asserted per consumer: the managed block holds a build job for exactly the images of the selected layers (and no trace of the others),
# every image default is `$CI_REGISTRY_IMAGE/...` with the tag of its build job, every job on an image lists its build job in `needs:`, the
# hidden template is defined once with or without stack/container, the Dockerfile a build job builds is the vendored copy of the one source
# file, and a grep over every file the consumer received finds no `kekrop-lab/agent-core/instructions` outside a documentation link into its files (`/-/blob/`). The registry-disabled branch and the
# presence check of the template are tests/container-image-presence.test.sh.
#
# Docs facts checked here: TOOL-IMG-5, TOOL-IMG-6, TOOL-IMG-7, TOOL-IMG-8, TOOL-IMG-9, TOOL-IMG-12, TOOL-IMG-13, TOOL-IMG-14, VEN-CTR-1,
# VEN-CTR-2, VEN-SYNC-6, VEN-SYNC-17, VEN-WIRE-13
#
# `--tag HEAD` reads the COMMITTED tree of this repository, so uncommitted edits are not seen. The source URL is a neutral one, so that the
# manifest the run writes (`.claude/instructions.yml`) is not what the grep finds. Lives at the repository ROOT, outside every vendored layer;
# picked up by the tests-core-coreutils CI job (the vendoring run needs GNU coreutils). Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/consumer-built-images.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/consumer-built-images-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }

# one_consumer <name> <layers>: a fresh git repository the real bootstrap vendors into
one_consumer() {
  local t="$WORK_DIR/$1" rc=0 out
  mkdir -p "$t"
  ( cd "$t" && git -c init.defaultBranch=main init -q )
  out="$(bash "$BOOTSTRAP_SH" --target "$t" --layers "$2" --tag HEAD --source "$REPO_ROOT" --source-url "https://example.invalid/agent-core.git" 2>&1)" || rc=$?
  [ "$rc" -eq 0 ] || fail "bootstrap exit ($1 / $2)" "rc=$rc: $(printf '%s' "$out" | tail -n 15)"
  case "$out" in *"no header_for() case"*) fail "bootstrap warning ($1)" "a vendored file has no header case: $(printf '%s' "$out" | grep 'no header_for' | head -n 3)" ;; esac
}

one_consumer base "core,tooling"
one_consumer web "core,tooling,stack/ui-web"
one_consumer rn "core,tooling,stack/ui-react-native"
one_consumer all "core,tooling,stack/docs,stack/requirements,stack/ui-web,stack/ui-react-native,stack/angular,stack/java"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT consumer bootstrap(s) did not run clean" >&2
  exit 1
fi

node "$SCRIPT_DIR/lib/consumer-built-images-cases.cjs" "$WORK_DIR"
