#!/bin/sh
# ui-web-screenshots-job.sh — the body of the two screenshot CI jobs (ci/ui-web-screenshots.yml; facts
# UI-WEB-32..35). Written once here so the merge-request job and the release job cannot drift apart, and
# so a run can be reproduced by hand.
#
#   sh ui-web-screenshots-job.sh mr     the elements of the merge request: select --target
#                                       origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME
#   sh ui-web-screenshots-job.sh full   the whole palette: select --full, compare --release
#   sh ui-web-screenshots-job.sh push   the whole palette on a push to the default branch: select --full, compare
#                                       without --release (UI-WEB-67)
#   sh ui-web-screenshots-job.sh auto   mr on a merge request pipeline ($CI_PIPELINE_SOURCE is merge_request_event),
#                                       push on any other
#   sh ui-web-screenshots-job.sh ondemand only the elements named in UI_WEB_ONDEMAND_ELEMENTS (IDs separated by commas): check-elements,
#                                          install, Storybook build, compare --elements; no select, no --release (UI-WEB-137, UI-WEB-138);
#                                          prints `ui-web-screenshots-ondemand: phase <install|build|render> <N>s` after each step (UI-WEB-140)
#   sh ui-web-screenshots-job.sh install   only the dependency install below, in the current directory (for tests)
#   sh ui-web-screenshots-job.sh preflight only the image/package version check below (UI-WEB-49, UI-WEB-50)
#   sh ui-web-screenshots-job.sh lockfile  only the refusals of the install below, for a run that installs nothing (the accessibility job)
#   sh ui-web-screenshots-job.sh board-changes the board build of a merge request with the changes page (UI-BRD-95, UI-BRD-98): fetches the
#                                          target branch, looks for the before Storybook of the default branch and runs ui-board.cjs build --changes
#   sh ui-web-screenshots-job.sh reuse     only the check that storybook-static/index.json, the build another job published, is here
#                                          (the board job of the default branch, UI-BRD-50); exit 2 naming it when it is not
#
# mr, full and push run the preflight first: the Playwright version in the tag of the job image (CI_JOB_IMAGE, else
# UI_WEB_IMAGE) must equal PLAYWRIGHT_VERSION; a mismatch or an unreadable tag is exit 2, before anything else.
#
# select runs first and costs seconds, the check of the instances (ui-web-embed.cjs check, UI-WEB-165) second; when select prints "skipped (no affected element)" the script ends
# with exit 0 before it installs, builds Storybook or starts a browser. Otherwise: install the consumer's
# dependencies with the tool of its one lockfile (package-lock.json, pnpm-lock.yaml or yarn.lock; two or none
# is exit 2) or with the whole command of $UI_WEB_INSTALL when set, build Storybook with the command resolved below
# (UI-WEB-33) and then compare; the check of the instances in the samples (ui-web-embed.cjs check, UI-WEB-165) runs before the install. The pinned Playwright, pnpm and Yarn are in the job image (UI-WEB-44); Storybook is the
# consumer's own dependency, and a tree without it is exit 2 before the build. Nothing but the consumer's lockfile
# install runs.
# Everything lands in ui-web-screenshots/ (the job's artifact): the output of select (select.txt) split into the element list and the
# screen and layout list, the proposed baselines (<ID>/<state>.png, and <path>/<state>@<width>.png for a screen or a layout, UI-WEB-285),
# the story images and the difference images.
# Exit: the exit status of select, of the check (2 ends the job before compare) or of compare (0 clean, 1 findings, 2 bad config or usage).
#
# The install step is shared with the accessibility jobs (ui-web-a11y-job.sh runs the `install` mode, UI-WA-5):
# UI_WEB_JOB_LABEL is the prefix of its refusals. It is not a setting for a consumer.
#
# The application root (UI-ROOT-30..37): with .claude/project-layout.json naming an `appRoot`, the lockfile lookup, the install,
# the Storybook build and the whole commands of UI_WEB_INSTALL and UI_WEB_STORYBOOK_BUILD run in that folder, and the build
# is moved to storybook-static of the repository root; every other command and every path the job writes stay in the
# repository root. Without the file nothing differs.
#
# POSIX sh only (BusyBox-safe). The Playwright version is the one of the table in ../README.md.
set -eu

# Sourced first: ui-app-root.sh changes the directory, and $0 may be relative to the one the job started in.
# shellcheck disable=SC1091
. "$(dirname "$0")/../../ui/tooling/ui-run-ended.sh"
# shellcheck disable=SC1091  # sourced from the layer folder next to this one
. "$(dirname "$0")/../../ui/tooling/ui-app-root.sh"

PLAYWRIGHT_VERSION=1.64.1

LABEL="${UI_WEB_JOB_LABEL:-ui-web-screenshots}"
OUT=ui-web-screenshots
TOOL=.claude/stack/ui-web/tooling/ui-web-screenshots.cjs
CACHE=.claude/stack/ui-web/tooling/ui-web-shot-cache.cjs
SOURCE_MAPS=.claude/stack/ui/tooling/ui-source-maps.cjs
# The Storybook build command (UI-WEB-33): the consumer's non-empty UI_WEB_STORYBOOK_BUILD as written; else the
# build script a vendored platform layer supplies under `storybookBuild` of its layer.json (UI-WEB-573..577); else the
# bare command. The fragment sets no default of its own, so an empty or unset variable falls through to the next rule.
# The middle and last step are a function: BUILD is evaluated only by a run that builds, so no other mode reads a
# manifest or refuses a broken one (UI-WEB-574).
if [ -n "${UI_WEB_STORYBOOK_BUILD:-}" ]; then
  BUILD="$UI_WEB_STORYBOOK_BUILD"
else
  BUILD=ui_web_layer_build
fi

# Runs where BUILD is evaluated, the application root included, so the layers are found from the repository root
# (ui_app_root_repo is empty when the working directory is that root). The caller may run it in a `||` list, which
# switches `set -e` off: every failure is returned here. The reader is the one of stack/ui that loads the composition
# adapters; it names no layer.
ui_web_layer_build() {
  ui_web_layers="${ui_app_root_repo:+$ui_app_root_repo/}.claude/stack"
  ui_web_layer_script="$(node -e '
const path = require("path");
const [layers, label] = process.argv.slice(1);
try {
  const found = require(path.resolve(layers, "ui/tooling/ui-composition.cjs")).layerFiles(layers, "storybookBuild");
  if (found.length > 1) throw new Error(found.map((f) => f.layer).join(" and ") + " both declare storybookBuild; select one of the layers, or set UI_WEB_STORYBOOK_BUILD");
  if (found.length === 1) process.stdout.write(found[0].layer.slice("stack/".length) + "/" + found[0].rel);
} catch (e) {
  process.stderr.write(label + ": " + String(e.message).split("\n")[0] + "\n");
  process.exit(2);
}
' "$ui_web_layers" "$LABEL")" || exit 2
  if [ -n "$ui_web_layer_script" ]; then
    sh "$ui_web_layers/$ui_web_layer_script"
  else
    npx storybook build -o storybook-static
  fi
}

# The Playwright image/package version check is the shared script of stack/ui, the one copy of the tag parsing
# (UI-WEB-49, UI-WEB-50, UI-RN-54): the image is read from CI_JOB_IMAGE, else UI_WEB_IMAGE. The lines carry the job label, so the
# board job, which runs this mode alone, prints its own name.
preflight() {
  sh .claude/stack/ui/tooling/ui-playwright-preflight.sh "$LABEL" "$PLAYWRIGHT_VERSION" CI_JOB_IMAGE UI_WEB_IMAGE || exit 2
}

# The one lockfile of the application root, left in $found; a project with its own install command needs none. A refusal ends the
# script, so it is also asked before the timed install step: a refused install ran no step and gets no timing line.
find_lockfile() {
  found=""
  for lock in package-lock.json pnpm-lock.yaml yarn.lock; do
    if [ -f "$ui_app_root_prefix$lock" ]; then
      found="$found $lock"
    fi
  done
  # shellcheck disable=SC2086  # found is a word list of file names without blanks
  set -- $found
  # The whole command is the consumer's: no lockfile is required, so neither refusal applies (UI-WEB-43).
  if [ -n "${UI_WEB_INSTALL:-}" ]; then
    return 0
  fi
  # Never an unlocked install: two lockfiles do not say which tree is the real one, none (a package.json alone
  # included) has nothing to freeze.
  if [ "$#" -gt 1 ]; then
    echo "$LABEL: more than one lockfile in $ui_app_root_where ($*); keep one, or set UI_WEB_INSTALL to the whole install command" >&2
    exit 2
  fi
  if [ "$#" -eq 0 ]; then
    echo "$LABEL: no lockfile in $ui_app_root_where (looked for package-lock.json, pnpm-lock.yaml, yarn.lock); commit one, or set UI_WEB_INSTALL to the whole install command" >&2
    exit 2
  fi
}

# The project's own dependencies (the Storybook framework builder), with the package manager the lockfile names
# (UI-WEB-42). Nothing else is installed: Playwright, pnpm and Yarn come with the image (UI-WEB-44).
install_dependencies() {
  find_lockfile
  if [ -n "${UI_WEB_INSTALL:-}" ]; then
    ui_app_root_in_eval "$UI_WEB_INSTALL"
    return
  fi
  case "${found# }" in
    package-lock.json)
      ui_app_root_in npm ci --no-audit --no-fund
      ;;
    pnpm-lock.yaml)
      # pnpm and Yarn are in the image at the recorded versions (UI-WEB-43).
      ui_app_root_in pnpm install --frozen-lockfile
      ;;
    yarn.lock)
      ui_app_root_in yarn install --frozen-lockfile
      ;;
  esac
}

# The consumer's own Storybook (UI-WEB-44): the image carries none, so a tree without the package is a refusal
# before the build, naming it. A workspace keeps it in the root node_modules of the application root, where the install ran.
require_storybook() {
  if [ ! -f "${ui_app_root_prefix}node_modules/storybook/package.json" ]; then
    echo "$LABEL: the package storybook is missing from the installed dependencies; add it to the project's dependencies (the image carries no Storybook)" >&2
    exit 2
  fi
}

# The Storybook build with the command resolved above, in the application root; its output ends in storybook-static of the repository root.
build_storybook() {
  # The status of a failed build is returned here, never replaced by the status of the move step that follows.
  ui_app_root_in_eval "$BUILD" || return $?
  ui_app_root_publish
}

mode="${1:-}"
# `auto` is the mode of the merge-request job: it runs on two kinds of pipeline, and the mode follows the pipeline
# (UI-WEB-67). A merge request pipeline runs `mr`; the push to the default branch runs `push`.
if [ "$mode" = auto ]; then
  if [ "${CI_PIPELINE_SOURCE:-}" = merge_request_event ]; then
    mode=mr
  else
    mode=push
  fi
fi
case "$mode" in
  lockfile)
    find_lockfile
    exit 0
    ;;
  install)
    # Only the dependency install, in the current directory; the tests of the layer run it with stand-ins for the
    # package managers.
    install_dependencies
    exit 0
    ;;
  preflight)
    preflight
    exit 0
    ;;
  build)
    # Only the Storybook build with the command resolved above; the accessibility jobs run it (UI-WEB-33).
    require_storybook
    build_storybook
    exit 0
    ;;
  reuse)
    # The board job of the default branch takes the Storybook build of the screenshot job as an artifact and builds none of its own
    # (UI-BRD-50). A build that is not there is a failure that names it: the job never falls back to a Storybook build of its own, which
    # would hide a missing artifact behind the minutes the reuse exists to save.
    # The marker of the screenshot job (UI-WEB-129) says no build was expected: one line naming its reason, exit 0, and the board step of the
    # job is skipped by the same file (ci/ui-web-board.yml). The marker is read before the build, so it never hides a build that is missing.
    if [ -f ui-web-screenshots/no-storybook.txt ]; then
      echo "$LABEL: no board built: $(head -n 1 ui-web-screenshots/no-storybook.txt)"
      exit 0
    fi
    if [ ! -f storybook-static/index.json ]; then
      echo "$LABEL: the Storybook build of ui-web-screenshots is missing (no storybook-static/index.json among the artifacts of that job); its Storybook build failed or it ran none, so this job has nothing to take and builds no Storybook of its own on the default branch" >&2
      exit 2
    fi
    exit 0
    ;;
  board-changes)
    # The board job of a merge request, after its Storybook build (UI-BRD-95): the changes page. The target branch is fetched as the mr mode does, since
    # the selection is the three-dot diff of ui-affected.cjs; a target that cannot be fetched fails the job here, as there. The before Storybook is
    # the newest default-branch one found by ui-web-board-before.cjs (UI-BRD-98), which never fails: its answer is one line, `commit <sha>` or
    # `missing <reason>`, and the second is a line on the page.
    branch="${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}"
    if [ -z "$branch" ]; then
      echo "$LABEL: CI_MERGE_REQUEST_TARGET_BRANCH_NAME is not set; the board-changes mode runs on a merge request pipeline only" >&2
      exit 2
    fi
    if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
      git fetch --quiet --unshallow origin
    fi
    git fetch --quiet origin "+refs/heads/$branch:refs/remotes/origin/$branch"
    before_dir="$(mktemp -d)/storybook-before"
    found="$(node .claude/stack/ui-web/tooling/ui-web-board-before.cjs --out "$before_dir")"
    case "$found" in
      "commit "*)
        set -- --before-storybook "$before_dir" --before-commit "${found#commit }"
        ;;
      *)
        reason="${found#missing }"
        # The build refuses an empty reason; a script that answered nothing still gives the page a line.
        if [ -z "$reason" ] || [ "$found" = "$reason" ]; then
          reason="the search for the default-branch Storybook gave no answer"
        fi
        set -- --before-missing "$reason"
        ;;
    esac
    echo "$LABEL: before: $found"
    exec node .claude/stack/ui/tooling/ui-board.cjs build --storybook storybook-static --build-time "$CI_PIPELINE_CREATED_AT" --changes "origin/$branch" "$@"
    ;;
  ondemand)
    # The on-demand run of one Designer iteration (UI-WEB-137): no select, no --release, no --renderer. Its stories are judged as in any
    # run without --release. The element list is checked BEFORE the install, so a refused list builds no Storybook and starts no browser.
    preflight
    list="${UI_WEB_ONDEMAND_ELEMENTS:-}"
    if [ -z "$list" ]; then
      echo "ui-web-screenshots-ondemand: UI_WEB_ONDEMAND_ELEMENTS is unset or empty; name the element IDs, separated by commas" >&2
      exit 2
    fi
    # The seconds of one step, printed once the step is over whatever its outcome; nothing here changes a finding, a file or an exit code.
    # A step runs in the job shell and in no `||` list: what the install command exports reaches the build, and `set -e` ends the job
    # with the status of a failed command, so the line of a failed step is printed by the EXIT trap. The names carry a prefix because a
    # consumer's whole command is evaluated in this shell.
    ui_web_phase_step=""
    phase() {
      ui_web_phase_step="$1"
      shift
      ui_web_phase_started="$(date +%s)"
      "$@"
      phase_line
    }
    # The line of the step that is running, once; nothing between steps.
    phase_line() {
      if [ -n "$ui_web_phase_step" ]; then
        echo "ui-web-screenshots-ondemand: phase $ui_web_phase_step $(( $(date +%s) - ui_web_phase_started ))s"
        ui_web_phase_step=""
      fi
    }
    # Like every mode but the default-branch push, the job publishes no Storybook build (UI-WEB-128, UI-WEB-139).
    trap 'phase_line; rm -rf storybook-static' EXIT
    mkdir -p "$OUT"
    # Blank entries (a trailing comma) are dropped; an entry that is no element ID is refused by check-elements, naming it.
    printf '%s\n' "$list" | tr ',' '\n' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//' | grep -v '^$' | LC_ALL=C sort -u > "$OUT/elements.txt" || true
    if [ ! -s "$OUT/elements.txt" ]; then
      echo "ui-web-screenshots-ondemand: UI_WEB_ONDEMAND_ELEMENTS holds no element ID" >&2
      exit 2
    fi
    node "$TOOL" check-elements --elements "$OUT/elements.txt"
    install_and_check() {
      install_dependencies
      require_storybook
    }
    find_lockfile
    phase install install_and_check
    phase build build_storybook
    phase render ui_run_watch ui-web-screenshots node "$TOOL" compare --elements "$OUT/elements.txt" --out "$OUT"
    # UI-WEB-700: the line only; the on-demand job keeps nothing.
    ui_run_ended
    ui_run_return
    exit 0
    ;;
  mr)
    preflight
    branch="${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}"
    if [ -z "$branch" ]; then
      echo "ui-web-screenshots: CI_MERGE_REQUEST_TARGET_BRANCH_NAME is not set; the mr mode runs on a merge request pipeline only" >&2
      exit 1
    fi
    # The three-dot diff of ui-affected.cjs needs the merge base, so a shallow clone is completed first.
    # A run that selected too little would be the one failure that must not happen: if the history or the
    # target cannot be fetched, the job fails here.
    if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
      git fetch --quiet --unshallow origin
    fi
    git fetch --quiet origin "+refs/heads/$branch:refs/remotes/origin/$branch"
    select_args="--target origin/$branch"
    compare_args=""
    # The copies of the elements of the run only (UI-WEB-165, UI-WEB-163).
    embed_args="--elements $OUT/elements.txt"
    ;;
  full)
    preflight
    select_args="--full"
    # The release run is strict about a DEBT-MISMATCH (UI-WEB-34): the flag is the only way compare learns it.
    compare_args="--release"
    embed_args="--release"
    ;;
  push)
    # The default-branch push (UI-WEB-67): the whole palette like the release run, but not strict about a debt line,
    # as on a merge request; a later release checkpoint is where a debt line turns red.
    preflight
    select_args="--full"
    compare_args=""
    embed_args=""
    ;;
  *)
    echo "usage: sh ui-web-screenshots-job.sh mr|full|push|auto|ondemand|install|preflight|build|reuse|board-changes" >&2
    exit 2
    ;;
esac

# The artifacts of the job list storybook-static/ (UI-WEB-128), and only the push to the default branch publishes it: every other mode removes the
# build when the job ends, whatever the outcome, so the listed path matches nothing there.
# The directory holds the store found for this run; nothing of it is published.
store_dir=""
# The one push build that is stored, once: without its source maps when .claude/ui-web.json says so (UI-WEB-697).
maps_stripped=""
strip_source_maps() {
  if [ -z "${maps_stripped:-}" ] && [ -d storybook-static ]; then
    maps_stripped=1
    node "$SOURCE_MAPS" --config .claude/ui-web.json --label "$LABEL" storybook-static
  fi
}
# The trap reads nothing it cannot do without: a variable that is not set yet is nothing to clean up, never a failure of its own.
cleanup() {
  if [ -n "${mode:-}" ] && [ "$mode" != push ]; then
    rm -rf storybook-static
  else
    # What a failed build left over is stored as well (UI-WEB-697); the status of the run stays what it was.
    strip_source_maps || :
  fi
  if [ -n "${store_dir:-}" ]; then
    rm -rf "$store_dir"
  fi
  # UI-WEB-681: a run that died before its store got its list leaves pictures that are no store and that nothing holds under the limit.
  if [ -n "${OUT:-}" ]; then
    rm -rf "$OUT/.trial"
    if [ ! -f "$OUT/store/store.json" ]; then
      rm -rf "$OUT/store"
    fi
  fi
}
trap cleanup EXIT
mkdir -p "$OUT"
# shellcheck disable=SC2086  # select_args is two words on purpose
node "$TOOL" select $select_args > "$OUT/select.txt"
cat "$OUT/select.txt"
# The output of select is the element IDs, then the `screen <path>` and `layout <path>` lines of the screens and layouts of the run (UI-WEB-286):
# the readers of the element list (compare, the check of the instances) take the IDs, compare takes the screens and layouts from their own file.
grep -v '^\(screen\|layout\) ' "$OUT/select.txt" > "$OUT/elements.txt" || true
grep '^\(screen\|layout\) ' "$OUT/select.txt" > "$OUT/screens.txt" || true
if grep -q '^ui-web-screenshots: skipped' "$OUT/select.txt"; then
  # On the default branch the board job of the pipeline takes the Storybook build of this job; with no element to compare there is none,
  # and the marker tells it that this is expected (UI-WEB-129). Only the push mode writes it: no other pipeline has a board that takes a build.
  if [ "$mode" = push ]; then
    printf '%s\n' "no Storybook was built: no element needs comparing (the select step printed: $(head -n 1 "$OUT/select.txt"))" > "$OUT/no-storybook.txt"
  fi
  exit 0
fi

# The instances of other elements in the samples against the samples of their elements (UI-WEB-165, UI-WEB-166): the first step after the
# select step, before the install and the Storybook build, because the check reads sample files only and needs no build. Any status but 0
# (no finding) and 1 (a finding), so 2 (usage or config error) and 3 (unexpected exception), ends the job here with that status; otherwise the
# build and compare run whatever the check found, so one run reports both, and the job fails when either step does.
embed_rc=0
embed_start=$(date +%s)
# shellcheck disable=SC2086  # embed_args is empty or whole words without blanks
node .claude/stack/ui-web/tooling/ui-web-embed.cjs check $embed_args || embed_rc=$?
echo "$LABEL: phase embed-check $(($(date +%s) - embed_start))s"
if [ "$embed_rc" -ne 0 ] && [ "$embed_rc" -ne 1 ]; then
  exit "$embed_rc"
fi
# The store of an earlier run (UI-WEB-645): searched before the install, so a bad UI_WEB_SCREENSHOTS_STORE is refused before it. The
# release run reads none and publishes none; a push to the default branch publishes one and reads none (UI-WEB-651).
store_dir="$(mktemp -d)"
node "$CACHE" fetch --mode "$mode" --dir "$store_dir"
store_args=""
case "$mode" in
  mr) store_args="--store read --store-dir $store_dir" ;;
  push) store_args="--store write --store-dir $store_dir" ;;
esac
# The early end (UI-WEB-653, UI-WEB-654): when the kept story list is certainly that of the checkout, compare is tried with the store
# alone. The first picture it would have to render ends the try with nothing kept, and the run goes on to install and build.
if [ "$mode" = mr ] && grep -q '"archive"' "$store_dir/from.json" && node "$CACHE" index --dir "$store_dir" --out "$store_dir/storybook"; then
  find_lockfile
  trial_rc=0
  # shellcheck disable=SC2086  # store_args is whole words without blanks
  ui_run_watch ui-web-screenshots node "$TOOL" compare --elements "$OUT/elements.txt" --screens "$OUT/screens.txt" --out "$OUT/.trial" --storybook "$store_dir/storybook" \
    $store_args --trial > "$store_dir/stdout" 2> "$store_dir/stderr"
  if [ "$ui_run_status" -gt 128 ]; then
    cat "$store_dir/stderr" >&2
  fi
  # UI-WEB-701: what the try took goes to the store of the job, not to one in the folder of the try.
  ui_run_ended "$CACHE" "$OUT"
  ui_run_return || trial_rc=$?
  if [ -f "$store_dir/trial-done" ]; then
    mkdir -p "$OUT/.trial"
    cp -R "$OUT/.trial/." "$OUT/"
    rm -rf "$OUT/.trial"
    cat "$store_dir/stderr" >&2
    cat "$store_dir/stdout"
    echo "$LABEL: nothing to render: no install, no Storybook build and no browser" >&2
    if [ "$trial_rc" -ne 0 ]; then
      exit "$trial_rc"
    fi
    exit "$embed_rc"
  fi
  rm -rf "$OUT/.trial"
  # 75 is the try saying that a picture is missing; anything else is shown, and the full run below judges it again.
  if [ "$trial_rc" -ne 75 ]; then
    cat "$store_dir/stderr" >&2
  fi
  echo "$LABEL: the run installs and builds: a picture has to be rendered" >&2
fi
install_dependencies
require_storybook
build_storybook
# Before compare, so the artifact limit (UI-WEB-681) is counted without the maps.
if [ "$mode" = push ]; then
  strip_source_maps
fi
if [ "$mode" = full ]; then
  echo "$LABEL: store: not used: the release run renders everything and publishes no store" >&2
fi
compare_rc=0
# shellcheck disable=SC2086  # compare_args is empty or the one word --release, store_args whole words without blanks
ui_run_watch ui-web-screenshots node "$TOOL" compare --elements "$OUT/elements.txt" --screens "$OUT/screens.txt" --out "$OUT" $compare_args $store_args
ui_run_ended "$CACHE" "$OUT"
ui_run_return || compare_rc=$?
if [ "$compare_rc" -ne 0 ]; then
  exit "$compare_rc"
fi
exit "$embed_rc"
