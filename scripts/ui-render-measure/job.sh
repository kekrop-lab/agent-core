#!/bin/sh
# job.sh - the body of the manual CI jobs `ui-render-measure*` (Task #1210, parent #1206; .gitlab-ci.yml). One script, so that
# a run can be repeated by hand and Task #1212 can re-run the same measurement on the same fixture.
#
#   sh job.sh build    ui-render-measure         the fixture, the install (cold, then warm), the Storybook build, the phases of the
#                                                board job, the story lookup before and after, the render sweeps of 1/2/4/8
#                                                pages, the real layer code with 1 and 4 workers (layer-workers, and the board built
#                                                with 1, 4 and 1 workers into one --out name, compared byte for byte, the differences saved); leaves the built Storybook as the artifact the other jobs take
#   sh job.sh reuse    ui-render-measure-reuse   the board job that reuses the build of another job: artifact in, the git fetch of
#                                                the previous tag, the lookup of the changed entities only, the page writing; since Task #1213
#                                                also THE incremental board job (a warm story-map cache of the build before one changed story
#                                                file, then the one command with --story-cache; the line incremental-board-job-total is its
#                                                wall time) and a byte comparison of its output with the full lookup's (UI-BRD-54)
#   sh job.sh contend  ui-render-measure-pair-*, ui-render-measure-trio-*
#                                                the sweep of N = 1 and of $UI_MEASURE_BEST_N while the peer jobs do the same
#
# Every number lands in ui-render-measure-out/results.jsonl (build) or results-<job name>.jsonl (the others) (one JSON object per line, also printed with the prefix
# UI_RENDER_MEASURE, so the job log alone holds them). Variables: UI_MEASURE_BEST_N (default 4), UI_MEASURE_SLOT_S (default 600,
# the time slot of one N in a contention job), UI_MEASURE_PEERS (set by the job), UI_MEASURE_TAG (the previous release tag the
# git fetch is timed on; default the highest vX.Y.Z tag of the project).
# The fixture is built in /tmp, never in the checkout, so that the board finds the git history of the FIXTURE (its own tag) and
# not the one of this repository.
#
# The dependency install is the one `npm ci` a consumer job runs, from a lockfile; nothing else is installed (the image carries
# Playwright). Nothing here writes outside the job's own directories.
set -eu

MODE="${1:-}"
PROJECT="$(pwd)"
OUT="$PROJECT/ui-render-measure-out"
if [ "$MODE" = build ]; then RES="$OUT/results.jsonl"; else RES="$OUT/results-${CI_JOB_NAME:-local}.jsonl"; fi
BOARD_OUT="${UI_MEASURE_BOARD_OUT:-/tmp/ui-board-out}"
FX="${UI_MEASURE_FIXTURE_DIR:-/tmp/ui-render-fixture}"
GEN="node $PROJECT/scripts/ui-render-measure/generate-fixture.cjs"
M="node $PROJECT/scripts/ui-render-measure/measure.cjs"
export STORYBOOK_DISABLE_TELEMETRY=1
export CI=1
mkdir -p "$OUT"

# The git identity of the throwaway history of the fixture (inline, never `git config`).
fxgit() {
  GIT_AUTHOR_NAME=measure GIT_AUTHOR_EMAIL=measure@example.invalid GIT_COMMITTER_NAME=measure GIT_COMMITTER_EMAIL=measure@example.invalid \
    git -C "$FX" -c core.autocrlf=false "$@"
}

describe_machine() {
  echo "== machine: nproc $(nproc), $(grep -m1 'model name' /proc/cpuinfo || true)"
  echo "== load: $(cat /proc/loadavg)"
  free -m || true
  echo "== cgroup: cpu.max $(cat /sys/fs/cgroup/cpu.max 2>/dev/null || echo none), memory.max $(cat /sys/fs/cgroup/memory.max 2>/dev/null || echo none)"
  echo "== image: ${CI_JOB_IMAGE:-unknown}; node $(node -v), npm $(npm -v); runner $(hostname)"
}

# The fixture's git history: one commit, the tag v1.0.0, then a change to three entities (a base, a block, a screen). The board
# marks those three "changed", which is what an incremental board build has to rebuild.
fixture_history() {
  printf 'node_modules/\nstorybook-static/\n' > "$FX/.gitignore"
  [ -d "$FX/.git" ] || git -C "$FX" init --quiet
  fxgit add -A
  fxgit commit --quiet -m "fixture"
  fxgit tag v1.0.0
  CHANGED="$(node -e "
    const m = require('$FX/entities.json');
    const pick = (level, i) => m.filter((e) => e.level === level)[i].path;
    process.stdout.write([pick('base', 5), pick('block', 20), pick('screen', 2)].join(','));
  ")"
  for p in $(echo "$CHANGED" | tr ',' ' '); do
    name="$(basename "$p")"
    echo "/* changed since v1.0.0 */" >> "$FX/$p/design/$name.css"
  done
  fxgit add -A
  fxgit commit --quiet -m "change three entities"
  echo "== changed entities: $CHANGED"
}

# The git fetch of the previous release tag, timed in this project's own checkout (what the board does for a shallow clone
# is `git fetch --tags --unshallow origin`, UI-BRD-44). Two forms: the one the board runs, and a tag alone at depth 1 (the least a
# board needs). Authentication comes from the job's own remote; no URL is printed.
time_git_fetch() {
  tag="${UI_MEASURE_TAG:-$(git ls-remote --tags --refs origin 'refs/tags/v*' | sed 's|.*refs/tags/||' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1)}"
  echo "== git: tag $tag, shallow $(git rev-parse --is-shallow-repository), commits $(git rev-list --count HEAD), .git $(du -sm .git | cut -f1) MB"
  rm -rf /tmp/gf && mkdir /tmp/gf && git -C /tmp/gf init --quiet && git -C /tmp/gf remote add origin "$(git remote get-url origin)"
  (cd /tmp/gf && $M exec --label git-fetch-previous-tag-depth1 --out "$RES" -- git fetch --quiet --depth 1 --no-tags origin "refs/tags/$tag:refs/tags/$tag")
  if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
    $M exec --label git-fetch-tags-unshallow --out "$RES" -- git fetch --quiet --tags --unshallow origin
  else
    echo "== git: this checkout is complete, the unshallow fetch of the board is not run"
  fi
}

case "$MODE" in
  build)
    describe_machine | tee "$OUT/machine.txt"
    export npm_config_cache="$PROJECT/.ui-deps-cache/npm"
    echo "== npm cache before the install: $(du -sm "$npm_config_cache" 2>/dev/null | cut -f1 || echo 0) MB"
    rm -rf "$FX" && $GEN skeleton --out "$FX"
    cd "$FX"
    # Install: whatever the CI cache holds (cold on the first run of a lockfile), then again with the npm cache now warm.
    $M exec --label install-first --out "$RES" -- npm ci --no-audit --no-fund
    rm -rf node_modules
    $M exec --label install-warm --out "$RES" -- npm ci --no-audit --no-fund
    $GEN content --out "$FX"
    mkdir -p .claude/stack && cp -r "$PROJECT/stack/ui" "$PROJECT/stack/ui-web" .claude/stack/
    $M exec --label storybook-build --out "$RES" -- npx storybook build -o storybook-static
    fixture_history
    # The board of the job, as `node ui-board.cjs build --storybook storybook-static` runs it, twice for the noise; and the same
    # without --storybook (no story lookup: the model, the git delta and the page writing alone).
    for i in 1 2; do
      $M exec --label "board-page-writing-no-storybook-$i" --out "$RES" -- node .claude/stack/ui/tooling/ui-board.cjs build --out "$BOARD_OUT/nosb-$i"
    done
    # With one worker, the serial lookup the numbers of Task #1210 were taken with (the layer's default count is 4, UI_RENDER_WORKERS).
    for i in 1 2; do
      UI_RENDER_WORKERS=1 $M exec --label "board-full-with-storybook-$i" --out "$RES" -- node .claude/stack/ui/tooling/ui-board.cjs build --storybook storybook-static --out "$BOARD_OUT/full-$i"
    done
    # Task #1212: the same board built with 1, 4 and 1 workers again, each into the SAME --out name (the board must not depend on the directory),
    # with a fixed --build-time, each tree kept as a copy. The differences are saved as artifacts (the third build is the control: two builds
    # with the same count that differ are a board that is not repeatable, not a matter of the count).
    for spec in 1: 4: 1:-again; do
      n="${spec%%:*}"
      SNAP_SUFFIX="${spec#*:}"
      rm -rf "$BOARD_OUT/workers"
      UI_RENDER_WORKERS=$n $M exec --label "board-full-workers-$n" --out "$RES" -- node .claude/stack/ui/tooling/ui-board.cjs build --storybook storybook-static --out "$BOARD_OUT/workers" --build-time 2026-01-01T00:00:00Z
      rm -rf "$BOARD_OUT/snap-$n$SNAP_SUFFIX"
      cp -r "$BOARD_OUT/workers" "$BOARD_OUT/snap-$n$SNAP_SUFFIX"
    done
    board_compare() { # name, dir a, dir b
      if diff -rq "$2" "$3" > "$OUT/board-diff-$1.txt" 2>&1; then SAME=true; else SAME=false; fi
      # the text of the differing files (the first 200 lines), for the file the list names
      diff -r "$2" "$3" 2>&1 | head -200 >> "$OUT/board-diff-$1.txt" || true
      echo "UI_RENDER_MEASURE {\"kind\":\"board-identical\",\"compare\":\"$1\",\"identical\":$SAME,\"differingLines\":$(grep -c . "$OUT/board-diff-$1.txt" || true)}" | tee -a "$RES"
    }
    board_compare 1-vs-4-workers "$BOARD_OUT/snap-1" "$BOARD_OUT/snap-4"
    board_compare 1-vs-1-workers-control "$BOARD_OUT/snap-1" "$BOARD_OUT/snap-1-again"
    $M lookup --storybook storybook-static --manifest entities.json --changed "$CHANGED" --out "$RES"
    cd "$PROJECT"
    time_git_fetch
    $M sweep --storybook "$FX/storybook-static" --ns 1,2,4,8 --modes contexts,pages --layer-ref --out "$RES"
    # Task #1212: the real renderer of the layer with N workers and the layer's pool, N = 1 against 4 (the screenshot compare's call and the board's lookup).
    $M layer-workers --storybook "$FX/storybook-static" --ns 1,4 --out "$RES"
    cp -r "$FX/storybook-static" "$OUT/storybook-static"
    cp "$FX/entities.json" "$OUT/entities.json"
    # What the real default-branch board job downloads is the whole artifact archive of the screenshot job: the output directory with the
    # picture of every element (the proposed baselines) next to storybook-static, never the Storybook alone (GitLab cannot take part of a
    # job's artifacts). The reuse job takes the same two directories, so its download is of that size.
    $M shots --storybook "$FX/storybook-static" --out-dir "$OUT/ui-web-screenshots" --n "${UI_MEASURE_BEST_N:-4}" --max-mb "${UI_MEASURE_ARCHIVE_PICTURES_MB:-65}" --out "$RES"
    echo "== artifact the reuse job downloads: $(du -sm "$OUT" | cut -f1) MB, of which ui-web-screenshots $(du -sm "$OUT/ui-web-screenshots" | cut -f1) MB, storybook-static $(du -sm "$OUT/storybook-static" | cut -f1) MB"
    ;;
  reuse)
    [ -f "$OUT/storybook-static/index.json" ] || { echo "ui-render-measure: the Storybook of the build job is not in $OUT (dependencies: [ui-render-measure])" >&2; exit 1; }
    # The download of the artifact happens before the script: its end is the newest change time of the extracted files, its start at the
    # latest the start of the job, so the seconds below include the checkout of the sources and are an upper bound. Scale the seconds per
    # MB to a larger artifact (the real screenshot job's archive grows with its elements); the archive of the build job is capped at about
    # 80 MB (UI_MEASURE_ARCHIVE_PICTURES_MB of pictures plus the Storybook build) to stay under the artifact limit of the instance.
    if [ -n "${CI_JOB_STARTED_AT:-}" ]; then
      NEWEST="$(find "$OUT" -type f -printf '%C@\n' | sort -n | tail -1)"
      ARCHIVE_MB="$(du -sm "$OUT" | cut -f1)"
      echo "UI_RENDER_MEASURE $(node -e "
        const s = Date.parse('$CI_JOB_STARTED_AT') / 1000; const e = Number('$NEWEST'); const mb = Number('$ARCHIVE_MB');
        const sec = Math.max(0, e - s);
        process.stdout.write(JSON.stringify({ kind: 'artifact-download', archiveMB: mb, secondsUpperBound: Number(sec.toFixed(1)), secondsPerMB: Number((sec / mb).toFixed(3)) }));
      ")" | tee -a "$RES"
    fi
    describe_machine | tee "$OUT/machine-reuse.txt"
    # Setup, not timed as a phase: the entity sources and the git history of the fixture (a real job has them in its checkout).
    rm -rf "$FX" && $GEN content --out "$FX" --no-assets
    mkdir -p "$FX/.claude/stack" && cp -r "$PROJECT/stack/ui" "$PROJECT/stack/ui-web" "$FX/.claude/stack/"
    fixture_history
    BT=2026-12-02T10:20:30Z
    BOARD=".claude/stack/ui/tooling/ui-board.cjs"
    CACHE_FILE="$OUT/story-map.json"
    # The story-map cache of "the last build of the default branch" (Task #1213, UI-BRD-51): a full lookup of every story of the reused
    # build at the commit before the one change below, written to a cache file. Setup, not part of the incremental job.
    rm -f "$CACHE_FILE"
    (cd "$FX" && $M exec --label board-warm-story-cache-full-lookup --out "$RES" -- node $BOARD build --storybook "$OUT/storybook-static" --story-cache "$CACHE_FILE" --build-time "$BT" --out "$BOARD_OUT/warm")
    # The one changed entity since that build: the story file of one entity (a change the story lookup has to see), committed.
    ONE="$(node -e "const m = require('$FX/entities.json'); process.stdout.write(m.filter((e) => e.level === 'block')[7].path)")"
    echo "// changed since the cached build" >> "$FX/$ONE/$(basename "$ONE").stories.tsx"
    fxgit add -A
    fxgit commit --quiet -m "change one story file"
    echo "== one changed entity: $ONE"
    START="$(node -e "process.stdout.write(String(Date.now()))")"
    time_git_fetch
    cd "$FX"
    # THE incremental board job of the default branch, as the CI job runs it on the reused build: the tag fetch above, then the one
    # command with the story cache. The line below is its wall time from the start of the script (the download of the artifact before the
    # script is in the duration GitLab shows for the job).
    $M exec --label board-incremental-story-cache --out "$RES" -- node $BOARD build --storybook "$OUT/storybook-static" --story-cache "$CACHE_FILE" --build-time "$BT" --out "$BOARD_OUT/incremental"
    echo "UI_RENDER_MEASURE {\"kind\":\"incremental-board-job-total\",\"wallSeconds\":$(node -e "process.stdout.write(((Date.now() - $START) / 1000).toFixed(1))")}" | tee -a "$RES"
    # The three phases of the same job taken apart, on top of a reused build: the lookup of the changed entities' stories, the page
    # writing (no story lookup), the copy of the Storybook into the board.
    START_PHASES="$(node -e "process.stdout.write(String(Date.now()))")"
    $M lookup --storybook "$OUT/storybook-static" --manifest entities.json --changed "$CHANGED" --changed-only --out "$RES"
    $M exec --label board-page-writing-no-storybook --out "$RES" -- node $BOARD build --out "$BOARD_OUT/nosb"
    $M exec --label board-copy-storybook --out "$RES" -- cp -r "$OUT/storybook-static" "$BOARD_OUT/nosb/storybook"
    # The phases of the three-entity change of Task #1210 (no tag fetch, no cache): the total of the first measurement, kept for comparison.
    echo "UI_RENDER_MEASURE {\"kind\":\"reuse-incremental-phases-total\",\"wallSeconds\":$(node -e "process.stdout.write(((Date.now() - $START_PHASES) / 1000).toFixed(1))")}" | tee -a "$RES"
    # For comparison, what the board does without the cache on the same reused build: the lookup of every story.
    $M exec --label board-full-with-storybook-reused-build --out "$RES" -- node $BOARD build --storybook "$OUT/storybook-static" --build-time "$BT" --out "$BOARD_OUT/full"
    # UI-BRD-54 at the scale of the fixture: the incremental output and the full output of the same tree are the same bytes.
    if diff -r "$BOARD_OUT/incremental" "$BOARD_OUT/full" > /dev/null; then SAME=true; else SAME=false; fi
    echo "UI_RENDER_MEASURE {\"kind\":\"incremental-equals-full\",\"identical\":$SAME}" | tee -a "$RES"
    [ "$SAME" = true ] || { echo "ui-render-measure: the incremental board output differs from the full one" >&2; exit 1; }
    ;;
  contend)
    [ -f "$OUT/storybook-static/index.json" ] || { echo "ui-render-measure: the Storybook of the build job is not in $OUT (dependencies: [ui-render-measure])" >&2; exit 1; }
    describe_machine | tee "$OUT/machine-$CI_JOB_NAME.txt"
    $M contend --storybook "$OUT/storybook-static" --peers "${UI_MEASURE_PEERS:?}" --ns "1,${UI_MEASURE_BEST_N:-4}" --slot-s "${UI_MEASURE_SLOT_S:-600}" --label "$CI_JOB_NAME" --out "$RES"
    ;;
  *)
    echo "usage: sh job.sh build|reuse|contend" >&2
    exit 2
    ;;
esac
echo "ui-render-measure: $MODE done, results in $RES"
