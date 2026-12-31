#!/bin/sh
# ---------------------------------------------------------------------------
# instructions-drift guard — mechanically enforces "no local edits to
# vendored instructions" (agent-core's "Contribution rule": instructions are
# never edited inside a consumer repo — and in agent-core itself, which is its
# own first consumer, see AGENTS.md Part 2).
#
# This script is part of the vendorable `tooling/` layer, so the guard itself
# cannot drift per consumer. Two call sites, one file:
#   * agent-core itself runs it FROM SOURCE — `sh tooling/instructions-drift.sh`
#     (its own .claude/ is vendored from an older pinned tag, so the source copy
#     is the current one);
#   * a consumer runs the VENDORED copy — `sh .claude/tooling/instructions-drift.sh`
#     (wired into .gitlab-ci.yml by bootstrap.sh's managed block).
# Either way the working directory is the repo root.
#
# Self-contained: no network access to agent-core (`core/` itself is never
# fetched — this script only reads files already on disk), no yq/python —
# sh + coreutils (sha256sum, diff) + awk + git only. Check 2 hard-depends on
# `git` (it enumerates the vendored set via `git ls-files`, never a
# filesystem walk) and refuses loudly up front if `git` is missing or the
# working directory is not a git checkout — see check 2's own precondition
# below.
#
# apk-deps line below: the same prose paragraph above names this script's
# runtime dependencies for a human reader; this second, fixed-format line
# exists so a MACHINE can read the identical fact. It is parsed by
# tests/generated-ci-job-deps.test.sh and compared against the Dockerfile of
# the base image (core/images/agent-core-base/Dockerfile) that the generated
# `instructions-drift` CI job runs on — every package named here must be
# installed there, so a dependency added to this script (e.g. a hard `git`
# requirement) can never be missing from the image, silently, ever again. The
# job installs nothing at run time; the test above is what turns "in sync"
# from a hope into something checked.
# apk-deps: coreutils, git
#
# Boundary, accepted deliberately rather than discovered as a gap: this guard
# verifies that the vendored BYTES on disk match the manifest's recorded
# hashes — it says nothing about whether the tag the manifest's own `# tag:`
# line names still exists on the source host. A withdrawn tag (deleted from
# both the private instance and the public mirror, content otherwise
# untouched) passes both checks below cleanly, because neither one resolves a
# tag reference or touches the network — the "Self-contained" property named
# above is exactly why: teaching this script to verify tag liveness would add a
# network dependency to a content-integrity check, fail every consumer's MR
# pipeline whenever some other mirror happens to be unreachable, and turn an
# integrity check into an availability check of a third party's server. The
# actual remedy lives elsewhere: the release checklist's own actualization
# step (this repository's release plan, step docs-actualized) keeps every
# version-referencing document honest at the next cut, and a withdrawn tag
# outside that cycle is an exceptional event the Architect handles directly
# (deleting the tag/Release/artifact by hand, then re-cutting) — never a
# per-MR gate. Recorded here so a reader does not rediscover this as a
# finding.
#
# .claude/instructions.yml is itself a sha256sum(1)-compatible manifest (see
# this repo's own bootstrap.sh for how it is generated): '#'-prefixed lines
# are comments, every other line is "<sha256>  <path>". Three checks:
#   1. `sha256sum -c --strict` — every listed file's on-disk content still
#      matches its recorded hash (header included); a missing file also
#      fails here ("No such file or directory").
#   2. A file-list diff — the set of files actually VENDORED must equal
#      exactly the manifest's file list. Catches an orphan vendored file
#      that check 1 alone would never see (it only walks the manifest, not
#      the tree).
#   3. The project's layout file and the manifest agree (the TOOL-ROOT facts): the `appRoot` value of
#      .claude/project-layout.json equals the `# app-root:` line bootstrap.sh recorded at the last sync
#      (an absent file, an absent key and "." all mean "none", as does an absent line). The value is only
#      compared here, never judged: whether it is well-formed is bootstrap.sh's and the shared reader's
#      call, so this guard keeps needing no node. Extracted with awk, tolerating CRLF and any JSON spacing.
#
#      "The set of files actually vendored" is enumerated through git
#      (`git ls-files`, scoped to .claude/), never by walking the
#      filesystem — a deliberate decision, recorded here rather than left
#      to be rediscovered as a gap. A file only ever reaches a consumer's
#      own vendored snapshot by being committed in the first place, so the
#      set this check reconciles against the manifest is, by construction,
#      the TRACKED set — nothing untracked under .claude/ is this check's
#      concern, on purpose. This narrows what check 2 used to catch: an
#      untracked file dropped under .claude/ by hand (a stray local copy, a
#      scratch edit never staged) no longer trips this guard. That is
#      accepted, not a loophole — such a file could never have shipped to a
#      consumer regardless. What it buys in return: this guard no longer
#      confuses a git-ignored subtree full of untracked content sitting
#      under .claude/ (a nested scratch checkout, a tool's own local state,
#      anything neither vendored nor project-owned) for vendored drift —
#      the filesystem walk this replaced could not tell the two apart, and
#      had no way to, since it never asked git whether a file was tracked
#      at all. There is no silent fallback to a filesystem walk if git
#      cannot answer this (not a checkout, or `git` itself missing) — see
#      the precondition check just before check 2 runs, below.
#
#      Since Task #138, the tracked-set half of this comparison is built as
#      an EXCLUSION, not an inclusion: every file `git ls-files` reports
#      under .claude/ counts as vendored EXCEPT an explicit, commented set
#      of project-owned paths (see is_project_owned() in check 2's own code
#      below) plus the files the SELECTED layers declare in the `projectFiles`
#      key of their vendored manifests (Task #947). The previous
#      shape did the opposite — a hand-enumerated destination set (named
#      `echo` lines for the top-level .claude/*.md files, plus `find` over
#      exactly five directories: skills, agents, stack, tooling, templates)
#      that had to be extended by hand every time `core/` grew a new
#      top-level file or a new vendored destination directory. That shape
#      failed in exactly the direction that makes a guard untrustworthy: a
#      vendored file the enumeration did not yet know about was reported as
#      file-list drift on a tree that was in fact correct — the guard cried
#      wolf about itself. Two such files already existed on `master` before
#      this fix, neither reachable by the old enumeration: `core/publish-layout.md`
#      (a new top-level `core/` document, landing at `.claude/publish-layout.md`)
#      and the new `reports-host` layer (`.claude/reports-host/**`, outside
#      the old five `find` roots). The fix inverts which side has to be
#      remembered: the set of project-owned paths that must NOT be reported as
#      vendored changes about once a year (a new seam file, a new role), while
#      the set of vendored destinations changes on every `core/`/`stack/<name>`/
#      `tooling/` commit that adds a file — so the side that actually needs
#      maintaining from now on is the short one.
#
#      `.claude/commands/` is the one directory this inversion deliberately
#      does NOT cover: it is a SHARED namespace — Claude Code discovers slash
#      commands at the fixed path `.claude/commands/*.md`, so a consumer's own
#      hand-written command lives at exactly the same path shape as a vendored
#      one (`dispatch.md`, `close.md`, `turnkey.md`, `release-turnkey.md`,
#      `onboard.md`, `neighbour.md` from `core/commands/`, landing there via the ordinary
#      `core/*` prefix-strip mapping; `sync-instructions.md` and
#      `sync-instructions-turnkey.md` from `tooling/commands/`, the one
#      `tooling/` subpath that also drops its layer prefix — see
#      bootstrap.sh's destination mapping). Excluding the whole directory
#      would misreport a genuinely vendored command file as missing from
#      disk; including it wholesale would misreport a consumer's own
#      hand-written command as an orphan. Neither inversion direction is
#      safe here, so `.claude/commands/` keeps the INCLUSION shape the whole
#      check used to have everywhere: eight currently-shipped vendored
#      command files are enumerated by name in the code below, PLUS one
#      retired legacy entry (`create.md`, see the `[ -f ... ]` line and its
#      own comment below for why it stays) — nine lines total — and every
#      other file under `.claude/commands/` is left alone (excluded from the
#      sweep, not reported either way). This is the one place left in this
#      script where a new vendored command file — `core/commands/` or
#      `tooling/commands/` gaining a file — must still be added by hand.
#
#      A consumer's own mod folder (VEN-ROW-6) is project-owned as a whole and
#      recognised by evidence, not by name: a folder directly under
#      .claude/skills/ with a tracked .claude-plugin/plugin.json and no file in
#      the manifest. A folder holding a listed file, a shipped mod's or a
#      role's, gets no such exemption (VEN-ROW-7).
#
#      `.claude/stack/<name>/` (agent-core Task #652) is a second directory
#      this inversion does not treat as a fixed exclude/include split either,
#      but for the opposite reason from `.claude/commands/`: it is resolved
#      DYNAMICALLY per path, against this run's own manifest, rather than
#      enumerated by name. `stack/java`'s own `agent-layers-sync.sh` commits
#      a THIRD-PARTY library's "agent-layer" content into
#      `.claude/stack/<artifactId>/` — never a line this manifest lists — so
#      a fixed exclude-list entry naming today's known artifact ids would go
#      stale the moment a consumer adopts a new one. `is_project_owned()`
#      below instead reads which `stack/<name>` prefixes the manifest
#      ITSELF already lists (this consumer's own genuinely vendored
#      agent-core stack layers, e.g. `java`) and excludes every OTHER
#      `.claude/stack/<name>/` subtree from the sweep — no name to remember
#      here either, in either direction.
#
# Check 1's own false-positive problem, and how it is told apart from the
# real thing it exists to catch: on a Windows checkout with
# core.autocrlf=true (the Git for Windows installer default), files
# MATERIALIZED BY GIT (checkout/merge/pull) land on disk as CRLF while the
# manifest records the LF hashes bootstrap.sh wrote — every vendored file
# then reports `FAILED` although nobody hand-edited anything. A red that
# every reader has been told to ignore is precisely the failure mode this
# guard exists to prevent (it would just as readily hide a genuine hand
# edit). So check 1 stays a stock, UNMODIFIED `sha256sum -c --strict` on the
# first pass — the fast path, and the reason .claude/instructions.yml stays a
# plain sha256sum(1)-compatible manifest, verifiable with the standard tool
# alone. Only when that first pass reports failures does a SECOND pass run,
# scoped to just the failing files: for each, recompute its hash with CR
# stripped and compare against the recorded (LF) hash. That sorts every
# failing file into exactly one of two buckets:
#   * differs only by line endings (the CR-stripped hash matches) — reported
#     in its own block, naming the count and the cause (a CRLF working tree),
#     and NOT counted against the exit code: the content is provably
#     identical, so there is nothing here for a reader to act on.
#   * content genuinely differs (the CR-stripped hash still does not match,
#     or the file is missing outright) — reported next to that same block,
#     and this bucket alone decides the exit code: any file in it fails the
#     whole run, non-zero, even when every other failing file was
#     line-endings-only (a mixed result reports both blocks, real drift wins
#     the exit code). This cannot mask real drift: a file whose content
#     actually changed never becomes CR-stripped-identical to what
#     bootstrap.sh wrote. On the CI Linux runner check 1 already passes
#     cleanly, so this second pass never has anything to look at there.
# Check 2 (the file-list diff) is untouched by any of this — it runs after
# check 1 as a whole is resolved (passed outright on the first pass, or
# rescued on the second because every failure was line-endings-only), exactly
# as before; a real-drift failure on check 1 still short-circuits before
# check 2 runs, same as it always has.
#
# Classified hybrid (ci + agent), Task #445 — agent-run per
# coder/project_patterns.md's own quality-gate instruction (`sh
# tooling/instructions-drift.sh`, from source) AND CI-run (the
# `instructions-drift` job); also one of the two scripts bootstrap.sh's
# managed-block generator hardcodes by literal path.
# ---------------------------------------------------------------------------
set -eu

MANIFEST=".claude/instructions.yml"

if [ ! -f "$MANIFEST" ]; then
  echo "ERROR: $MANIFEST not found" >&2
  exit 1
fi
# Private scratch directory (Task #858): the intermediate lists used to live at fixed /tmp paths, so two
# guard runs at the same time (parallel tests in one CI container) overwrote each other's lists and
# reported a false file-list drift. mktemp -d makes every run independent.
DRIFT_TMP="$(mktemp -d)"
trap 'rm -rf "$DRIFT_TMP"' EXIT


# Read the manifest through a CR-stripped copy: on a Windows checkout with
# core.autocrlf=true the manifest itself is materialized with CRLF, and
# fed verbatim to `sha256sum -c` the trailing CR becomes part of every path —
# the guard dies with a shell error ('...'$'\r': No such file or directory)
# instead of a drift report. On a Linux/CI checkout the manifest carries no CR,
# so this copy is byte-identical and the behavior is unchanged. Note this
# de-CRs only the PATH LIST, deliberately: the recorded hashes are of the
# vendored files as bootstrap.sh wrote them (LF), so on a checkout whose text
# files were CRLF-converted the hash check still fails on the first pass —
# but now as a proper per-file FAILED report, which the second pass below
# diagnoses instead of leaving an unexplained wall of red.
MANIFEST_NOCR="$DRIFT_TMP"/instructions-drift-manifest-nocr.yml
tr -d '\r' < "$MANIFEST" > "$MANIFEST_NOCR"

echo "== verifying vendored file hashes against $MANIFEST =="
SHA_STATUS=0
set +e
SHA_OUTPUT=$(sha256sum -c --strict "$MANIFEST_NOCR" 2>&1)
SHA_STATUS=$?
set -e
printf '%s\n' "$SHA_OUTPUT"

if [ "$SHA_STATUS" -ne 0 ]; then
  echo ""
  echo "== check 1 reported failures; diagnosing real drift vs line-endings-only =="

  FAILED_TMP="$DRIFT_TMP"/instructions-drift-failed.txt
  printf '%s\n' "$SHA_OUTPUT" \
    | grep -E ': FAILED( open or read)?$' \
    | sed -E 's/: FAILED( open or read)?$//' \
    > "$FAILED_TMP" || true

  DRIFT_COUNT=0
  DRIFT_LIST="$DRIFT_TMP"/instructions-drift-real.txt
  : > "$DRIFT_LIST"
  EOL_COUNT=0
  EOL_LIST="$DRIFT_TMP"/instructions-drift-eol.txt
  : > "$EOL_LIST"

  while IFS= read -r f; do
    [ -z "$f" ] && continue
    expected=$(awk -v p="$f" '$2==p{print $1; exit}' "$MANIFEST_NOCR")
    if [ ! -f "$f" ]; then
      DRIFT_COUNT=$((DRIFT_COUNT + 1))
      echo "$f (missing)" >> "$DRIFT_LIST"
      continue
    fi
    actual_nocr=$(tr -d '\r' < "$f" | sha256sum | awk '{print $1}')
    if [ "$actual_nocr" = "$expected" ]; then
      EOL_COUNT=$((EOL_COUNT + 1))
      echo "$f" >> "$EOL_LIST"
    else
      DRIFT_COUNT=$((DRIFT_COUNT + 1))
      echo "$f" >> "$DRIFT_LIST"
    fi
  done < "$FAILED_TMP"

  if [ "$DRIFT_COUNT" -eq 0 ] && [ "$EOL_COUNT" -eq 0 ]; then
    # check 1 failed but its output didn't contain a per-file FAILED line we
    # could parse (e.g. a malformed manifest) — nothing to diagnose here, so
    # treat it as a real failure rather than silently letting it pass.
    echo "ERROR: check 1 failed but no per-file FAILED line could be parsed from its output above" >&2
    exit 1
  fi

  if [ "$EOL_COUNT" -gt 0 ]; then
    echo ""
    echo "== line-endings-only (content identical once CR is stripped): $EOL_COUNT file(s) =="
    echo "Cause: a CRLF working tree (e.g. core.autocrlf=true on Windows). Not drift."
    sed 's/^/  - /' "$EOL_LIST"
  fi

  if [ "$DRIFT_COUNT" -gt 0 ]; then
    echo ""
    echo "== genuine drift (content differs even with line endings normalized): $DRIFT_COUNT file(s) =="
    sed 's/^/  - /' "$DRIFT_LIST"
    echo ""
    echo "ERROR: vendored file content does not match $MANIFEST (real drift; see above)" >&2
    exit 1
  fi

  echo ""
  echo "== every check-1 failure above is line-endings-only; treating check 1 as passed =="
fi

echo "== verifying the vendored file set matches $MANIFEST (no orphan vendored file) =="

# Enumerating the vendored set below depends on git, and on purpose has no
# fallback to a filesystem walk if git cannot answer (see the header comment
# above for why a filesystem walk was replaced in the first place: it could
# not tell a tracked vendored file apart from untracked debris — a nested
# scratch checkout, anything else neither vendored nor project-owned — that
# happens to sit under .claude/). Failing loudly here, before check 2 does
# anything else, keeps that "no silent fallback" property honest rather than
# letting a missing git turn into a confusing failure two commands down.
if ! command -v git >/dev/null 2>&1; then
  echo "ERROR: git not found on PATH; this guard enumerates the vendored set via 'git ls-files' and never falls back to a filesystem walk" >&2
  exit 1
fi
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "ERROR: not a git checkout (git rev-parse --is-inside-work-tree failed); this guard enumerates the vendored set via 'git ls-files' and never falls back to a filesystem walk" >&2
  exit 1
fi

awk '!/^#/ && NF >= 2 { print $2 }' "$MANIFEST_NOCR" | sort > "$DRIFT_TMP"/instructions-drift-manifest.txt

# The set of .claude/stack/<name> prefixes this manifest ITSELF lists — i.e.
# the agent-core stack/<name> layer(s) this consumer has actually vendored
# (today, at most `java`). Derived dynamically from the manifest, never a
# hardcoded name list (agent-core Task #652), so is_project_owned() below can
# tell a genuinely vendored stack/<name> layer directory apart from a
# THIRD-PARTY one: stack/java's own agent-layers-sync.sh populates
# .claude/stack/<artifactId>/ for a library's own "agent-layer" artifact
# (agent-core Issue #650), committed to git by the consumer per that
# script's own contract, but never a line this manifest lists — that
# artifactId is refused up front by that script whenever it collides with an
# entry in this very set, which is exactly what keeps the distinction below
# meaningful.
grep '^\.claude/stack/' "$DRIFT_TMP"/instructions-drift-manifest.txt \
  | awk -F/ '{ print $3 }' | sort -u > "$DRIFT_TMP"/instructions-drift-vendored-stack-layers.txt

# The project-owned files the SELECTED layers declare (Task #947): the `projectFiles` key of each selected
# layer's vendored manifest .claude/stack/<name>/layer.json, one repo-relative path per line. Read from the
# manifests, never from a name list here: a layer that declares a new file is covered with no edit to this
# guard. "Selected" is the `# layers:` line of the manifest (a layer not on it is never read, so a file only
# an unselected layer declares stays an extra file), and a manifest counts only when the vendored manifest
# lists it (hash-checked above), so a hand-dropped layer.json exempts nothing. The reader is plain awk (this
# guard has no node/yq/python): it takes the top-level `projectFiles` array of strings and applies the same
# shape rule as tooling/layer-roles.cjs validateProjectFiles() -- an entry that breaks it is skipped, never
# half-trusted; a manifest that repeats the key exempts nothing.
DECLARED_PROJECT_FILES="$DRIFT_TMP"/instructions-drift-declared-project-files.txt
: > "$DECLARED_PROJECT_FILES"
awk '/^#[ \t]*layers:/ { sub(/^#[ \t]*layers:[ \t]*/, ""); print; exit }' "$MANIFEST_NOCR" \
  | tr ',' '\n' | tr -d ' \t' > "$DRIFT_TMP"/instructions-drift-selected-layers.txt
while IFS= read -r sel_layer; do
  case "$sel_layer" in
    stack/*) ;;
    *) continue ;;
  esac
  sel_name="${sel_layer#stack/}"
  case "$sel_name" in
    ''|[!A-Za-z0-9]*|*[!A-Za-z0-9._-]*) continue ;; # one directory level, spelled like a --layers entry
  esac
  sel_manifest=".claude/stack/$sel_name/layer.json"
  [ -f "$sel_manifest" ] || continue
  grep -qxF "$sel_manifest" "$DRIFT_TMP"/instructions-drift-manifest.txt || continue
  awk '
    { s = s $0 "\n" }
    # One state machine over the characters: depth counts open { and [, `last` is the previous significant
    # token, so a string is a KEY only when it directly follows { or , at depth 1, and an array ELEMENT only
    # at depth 2 inside the projectFiles array.
    function ok(p,   k, m, seg) {
      if (index(p, "\n") || substr(p, 1, 8) != ".claude/" || length(p) == 8) return 0
      m = split(p, seg, "/")
      for (k = 1; k <= m; k++) if (seg[k] == "" || seg[k] == "." || seg[k] == "..") return 0
      return 1
    }
    END {
      n = length(s); depth = 0; last = ""; key = ""; inarr = 0; keys = 0; cnt = 0; i = 1
      while (i <= n) {
        c = substr(s, i, 1)
        if (c == "\"") {
          j = i + 1; str = ""; bad = 0
          while (j <= n) {
            d = substr(s, j, 1)
            if (d == "\\") { bad = 1; str = str d substr(s, j + 1, 1); j += 2; continue }
            if (d == "\"") break
            str = str d; j++
          }
          i = j + 1
          if (depth == 1 && (last == "{" || last == ",")) { key = str; last = "k" }
          else {
            if (inarr && depth == 2 && (last == "[" || last == ",") && !bad && ok(str)) out[++cnt] = str
            last = "v"
          }
          continue
        }
        if (c == "{" || c == "[") {
          if (c == "[" && depth == 1 && last == ":" && key == "projectFiles") { inarr = 1; keys++ }
          depth++; last = c; i++; continue
        }
        if (c == "}" || c == "]") {
          if (c == "]" && depth == 2) inarr = 0
          depth--; last = c; i++; continue
        }
        if (c == ":" || c == ",") { last = c; i++; continue }
        if (c == " " || c == "\t" || c == "\n" || c == "\r") { i++; continue }
        last = "v"; i++ # a bare literal (number, true, false, null)
      }
      if (keys == 1) for (k = 1; k <= cnt; k++) print out[k]
    }
  ' "$sel_manifest" >> "$DECLARED_PROJECT_FILES"
done < "$DRIFT_TMP"/instructions-drift-selected-layers.txt

# Two list lookups below (declared project files, vendored stack layers) are
# in-shell, never a `grep` per tracked file: a process start costs ~60 ms on a
# Windows checkout, times ~300 tracked files. Each list is loaded once into a
# newline-delimited string ("\nA\nB\n"); in_list() is the whole-line fixed-string
# match `grep -qxF` was, as a `case` pattern (quoted, so every character literal).
load_list() { # $1 = file; sets LOADED_LIST to "\nline1\nline2\n"
  LOADED_LIST="
"
  while IFS= read -r ll || [ -n "$ll" ]; do
    LOADED_LIST="$LOADED_LIST$ll
"
  done < "$1"
}
in_list() { # $1 = line to find, $2 = list built by load_list
  case "$2" in
    *"
$1
"*) return 0 ;;
  esac
  return 1
}
load_list "$DECLARED_PROJECT_FILES"
DECLARED_LIST="$LOADED_LIST"
load_list "$DRIFT_TMP"/instructions-drift-vendored-stack-layers.txt
STACK_LAYERS_LIST="$LOADED_LIST"

# The consumer's own mod folders (VEN-ROW-6): names of the folders under .claude/skills/ that track a
# .claude-plugin/plugin.json and have no file in the manifest. One name per line.
awk -F/ '$1 == ".claude" && $2 == "skills" && NF > 3 { print $3 }' "$DRIFT_TMP"/instructions-drift-manifest.txt \
  > "$DRIFT_TMP"/instructions-drift-vendored-skills.txt
git -c core.quotePath=false ls-files -- .claude/skills \
  | awk -F/ 'NF == 5 && $4 == ".claude-plugin" && $5 == "plugin.json" { print $3 }' \
  > "$DRIFT_TMP"/instructions-drift-plugin-folders.txt
load_list "$DRIFT_TMP"/instructions-drift-vendored-skills.txt
VENDORED_SKILLS_LIST="$LOADED_LIST"
OWN_MODS_LIST="
"
while IFS= read -r mod_name; do
  in_list "$mod_name" "$VENDORED_SKILLS_LIST" || OWN_MODS_LIST="$OWN_MODS_LIST$mod_name
"
done < "$DRIFT_TMP"/instructions-drift-plugin-folders.txt

# Paths under .claude/ that must NEVER be reported as vendored, however the
# `git ls-files` walk below enumerates the TRACKED tree. This is the "once
# a year" side of the inversion described in the header comment above.
# Matched with `case`, not one combined regex, so each line stays
# independently readable, greppable and diffable. Grouped into three
# DIFFERENT categories, deliberately kept apart rather than flattened into one
# alphabetical list, because each answers a different question about why the
# path is here and collapsing them invites a later reader to "simplify" one
# category's reasoning into another's:
is_project_owned() {
  # --- 0. Files a selected layer declares as project-owned (Task #947) ----
  # Asked first, before the fixed set below, because a declared path can sit anywhere under .claude/ --
  # including under a vendored .claude/stack/<layer>/ directory, where the inclusion branch of category 5
  # would otherwise claim it. Read from the selected layers' manifests above; this function names none.
  if in_list "$1" "$DECLARED_LIST"; then
    return 0
  fi
  # A file of a consumer's own mod folder, at any depth (the list is built above this function).
  case "$1" in
    .claude/skills/*/*)
      own="${1#.claude/skills/}"
      if in_list "${own%%/*}" "$OWN_MODS_LIST"; then
        return 0
      fi
      ;;
  esac
  case "$1" in
    # --- 1. Project-owned instances of the two vendored seams ------------
    # Seeded ONCE by bootstrap.sh (Step 5) and then owned by the consumer;
    # NEVER listed in instructions.yml. Verified against bootstrap.sh's own
    # seeding step (the three seam files, .claude/AGENTS.md and each role's
    # project_patterns.md are all created ONLY when absent) and against
    # .claude/skills/coder/project_patterns.md's own "editable under
    # .claude/" list. The manifest itself belongs in this category too: it is
    # generated by bootstrap.sh, never hand-edited, and (by construction)
    # never lists itself. The VENDORED halves of the two seams
    # (.claude/workflow.md, the .claude/stack/modules/ role files, and every
    # .../SKILL.md next to a project_patterns.md) carry no "_overrides"
    # suffix and are deliberately NOT excluded here, so they stay in "actual"
    # and are checked against the manifest like any other vendored file.
    .claude/instructions.yml) return 0 ;;
    .claude/AGENTS.md) return 0 ;;
    .claude/workflow_overrides.md) return 0 ;;
    .claude/project_params.md) return 0 ;;
    .claude/module-lifecycle_overrides.md) return 0 ;;
    # NOT a plain `return 0` on the case pattern alone: in POSIX sh `case`
    # matching, `*` matches `/` too — unlike pathname/glob expansion, where a
    # bare `*` stops at a `/`. `.claude/skills/*/project_patterns.md` as a
    # case pattern therefore matches project_patterns.md at ANY depth under
    # skills/, not just exactly one role directory down — so an orphan
    # planted at .claude/skills/coder/sneaky/project_patterns.md would match
    # this pattern and be silently excluded from "actual", never reported as
    # drift. That is exactly the failure mode this whole function exists to
    # avoid, so the case pattern here is a pre-filter only: strip the fixed
    # prefix and suffix and reject anything that still contains a `/` — only
    # a SINGLE path segment (one role's directory name) may remain.
    .claude/skills/*/project_patterns.md)
      mid="${1#.claude/skills/}"
      mid="${mid%/project_patterns.md}"
      case "$mid" in
        */*) return 1 ;; # nested — a genuine orphan, report it as such
        *) return 0 ;;   # exactly one role directory — the real thing
      esac
      ;;
    # A genuine per-project file bootstrap.sh creates/merges (hook wiring,
    # permissions, ...) but never lists in the manifest — consumer-owned from
    # the moment it exists. Same "seeded, then owned" shape as the seam files
    # above, so it belongs in this category even though bootstrap.sh's own
    # comments call it wiring rather than seeding.
    .claude/settings.json) return 0 ;;
    # This project's own machine-readable config file (policy.cjs's
    # PROJECT_CONFIG_SCHEMA/loadProjectConfig, wired at server startup by
    # context.cjs's loadAndCacheProjectConfig() — agent-core Task #565).
    # Seeded ONCE by bootstrap.sh (Step 5, seed_project_file(), from
    # core/templates/mcp-gitlab-config.json) and then owned by the consumer,
    # exactly like the seam files at the top of this category — never listed
    # in instructions.yml, never re-seeded once it exists. NOTE (Task #565's
    # own rework r1): this entry lands here at the SOURCE only. It reaches a
    # consumer's committed `.claude/tooling/instructions-drift.sh` — the copy
    # this project's own CI pipeline actually runs — only through the next
    # deliberate bootstrap.sh re-vendor at a new pinned tag (AGENTS.md Part 2
    # §1); a hand-edit of that vendored copy is prohibited and would itself
    # fail this same check's own hash comparison against instructions.yml.
    .claude/mcp-gitlab-config.json) return 0 ;;
    # The opt-in stack/docs layer's per-project config (docs-facts.cjs's
    # contract defaults). Seeded ONCE by bootstrap.sh (Step 5,
    # seed_project_file(), from stack/docs/templates/docs-facts.json) when
    # that layer is selected, then owned by the consumer — never listed in
    # instructions.yml, never re-seeded once it exists, and kept on disk when
    # the layer is deselected. Same category and shape as the entry above
    # (agent-core Task #762: left unlisted, a consumer with the layer got
    # "file-list drift" on a correct tree). The class test
    # tests/drift-seeded-project-files.test.sh derives every seeded file from
    # a real bootstrap run, so the next seeded file missing here turns it red.
    .claude/docs-facts.json) return 0 ;;
    # The project's layout file (the `appRoot` key; the TOOL-ROOT facts): written by hand by a project, never
    # by bootstrap.sh, never listed in instructions.yml, whatever layers are selected. Its agreement with the
    # manifest's `# app-root:` line is checked separately, by check 3 below.
    .claude/project-layout.json) return 0 ;;
    # The config of the weakened-tests job (tooling/weakened-tests.cjs): written by hand by a project that
    # turns the job on, never by bootstrap.sh, never listed in instructions.yml, whatever layers are selected.
    .claude/weakened-tests.json) return 0 ;;

    # --- 2. Git-ignored local configuration --------------------------------
    # Not seeded by bootstrap.sh at all — a consumer creates these by hand,
    # on their own machine, and this repository's own committed .gitignore
    # already documents both as never committed (lines 17-18: never
    # vendored, never tracked, present on disk only when a consumer has
    # actually configured one).
    .claude/agent_config.md) return 0 ;;
    .claude/settings.local.json) return 0 ;;
    # Git-ignored PAT storage — never vendored, never committed. Same
    # category (a consumer's own local secret material), just a directory
    # instead of a single file. Audited for the same class of bug the
    # skills/*/project_patterns.md fix above closes: here `*` matching `/`
    # (matching at ANY depth under secrets/, e.g.
    # .claude/secrets/gitlab/devops.pat) is the INTENDED behavior, not an
    # accident — this is a genuine whole-subtree exclusion (arbitrarily
    # nested per-role/per-host token files), unlike the single-segment
    # project_patterns.md case, so no prefix/suffix tightening is applied
    # here.
    .claude/secrets/*) return 0 ;;

    # --- 3. The tool's own local runtime state ------------------------------
    # Written by Claude Code itself (the CLI, not agent-core's instructions
    # model) as it runs against a working checkout — a session lock file,
    # here specifically. Neither vendored nor project-owned in the
    # instructions sense: it names no project fact, answers to no seam, and
    # is not what "project-owned" in categories 1-2 above means. It exists
    # only on a machine where a live (or recently live) Claude Code session
    # has touched this checkout, NEVER in a fresh clone/CI checkout, and is
    # never in the manifest by construction (nothing ever vendors it). Left
    # unexcluded, a human running the cheap leg by hand on such a machine
    # gets a false red on an otherwise clean tree — precisely the
    # unmeasurable-gate failure mode this project's own rules warn against
    # (a false red teaches a reader to ignore the guard). Excluding it here
    # costs nothing on the CI runner, which never has the file to begin with.
    .claude/scheduled_tasks.lock) return 0 ;;

    # --- 4. The one SHARED (mixed vendored + project-owned) namespace ------
    # .claude/commands/ is neither category above: Claude Code discovers
    # slash commands at the fixed path .claude/commands/*.md, so a
    # consumer's own hand-written command lives at exactly the same path
    # shape as a vendored one (see the header comment above for the full
    # reasoning). Excluded here wholesale; the currently-shipped
    # vendored command files, plus the one retired legacy entry kept
    # deliberately (see its own comment below), are added back explicitly
    # below, by name, same as the old enumeration always did. Audited for the
    # same class of bug as
    # skills/*/project_patterns.md above: `*` matching `/` here means this
    # pattern excludes .claude/commands/ at ANY depth, not just its direct
    # children — a DELIBERATE, whole-subtree exclusion (same reasoning as
    # secrets/* above), not a single-segment case, so no tightening applies.
    # This is also the accepted seam this Task leaves as-is (tracked
    # separately, not a regression: the old hand-enumeration was equally
    # blind inside .claude/commands/, since it only ever checked the six
    # fixed vendored names and never looked at what else the directory held).
    .claude/commands/*) return 0 ;;

    # --- 5. Foreign .claude/stack/<artifactId>/ trees (agent-core Task #652) -
    # A THIRD-PARTY library's own "agent-layer" content, synced in by
    # stack/java's own agent-layers-sync.sh and committed by the consumer
    # (agent-core Issue #650) — never a line THIS manifest lists (the
    # manifest only ever lists agent-core's own core/tooling/stack/<name>
    # layer files). Matched dynamically against the set derived just above
    # this function, never a hardcoded artifact-id list: a
    # .claude/stack/<name>/ path whose <name> genuinely IS one of this
    # consumer's own vendored agent-core stack/<name> layers falls through to
    # the ordinary INCLUSION treatment below (real drift there still fails
    # this guard, exactly as before); any other .claude/stack/<name>/ path is
    # foreign and excluded here. Same whole-subtree `*`-matches-`/`
    # consideration as .claude/secrets/* and .claude/commands/* above (a
    # deliberate whole-subtree exclusion, not a single-segment case) — this
    # is intentional here too, since an artifactId's own zip content can
    # nest arbitrarily deep.
    .claude/stack/*)
      sn="${1#.claude/stack/}"
      sn="${sn%%/*}"
      if in_list "$sn" "$STACK_LAYERS_LIST"; then
        return 1 # a genuinely vendored agent-core stack/<name> layer -- check normally
      fi
      return 0 # a foreign stack/<artifactId> tree -- never reported as vendored
      ;;

    *) return 1 ;;
  esac
}

{
  # Every TRACKED file under .claude/ counts as vendored by default — this is
  # what makes a NEW vendored destination (a new core/*.md file, a new
  # tooling/ subpath, a new stack layer, or a wholly new top-level layer
  # directory should this repository ever grow one again) covered
  # automatically, with nothing to remember to extend here, while anything
  # untracked under .claude/ (a hand-dropped file, a nested scratch checkout
  # some other process leaves there) is outside this loop entirely — git
  # itself never lists it, so is_project_owned() is never even asked about
  # it. `git ls-files` already only reports files git considers regular
  # tracked content, so there is no `-type f` equivalent to restate here.
  # quotePath off: a non-ASCII name arrives as it is spelled, so it compares with the manifest and the lists.
  git -c core.quotePath=false ls-files -- .claude | while IFS= read -r f; do
    is_project_owned "$f" || printf '%s\n' "$f"
  done
  # The one inclusion-shaped exception (see the header comment above): the
  # vendored command files, enumerated by name exactly as this check has
  # always enumerated the .claude/commands/ destination. Extend this list by
  # hand whenever core/commands/ or tooling/commands/ gains a new file — the
  # only maintenance this check still asks for.
  [ -f .claude/commands/dispatch.md ] && echo .claude/commands/dispatch.md
  [ -f .claude/commands/close.md ] && echo .claude/commands/close.md
  [ -f .claude/commands/turnkey.md ] && echo .claude/commands/turnkey.md
  # #167: /release-turnkey, the fourth core/commands/ human gate (milestone
  # -> §11 run -> §12 checklist). Added per this enumeration's own
  # maintenance rule: entries are ADDED when a vendored command file
  # appears, never removed when one is retired (see the legacy-retention
  # comment on create.md below).
  [ -f .claude/commands/release-turnkey.md ] && echo .claude/commands/release-turnkey.md
  # LEGACY RETENTION, KEPT DELIBERATELY (#163): create.md was retired in
  # v1.19.0 (core/commands/create.md deleted, /create decommissioned — see
  # this repo's own workflow.md §7 / architect/SKILL.md §5). This line is
  # NOT a leftover to clean up: every entry in this enumeration is already
  # guarded by `[ -f ... ]`, so a retained entry for a file no longer shipped
  # simply never matches on a tree that no longer carries it — it costs one
  # line and nothing else, forever. Removing it instead breaks the guard on
  # ANY .claude/ tree that still carries commands/create.md — this
  # repository's own, pinned to v1.18.0 until its next self-re-vendor, but
  # also any consumer that re-vendors the `tooling` layer without
  # re-vendoring `core`, whose manifest still lists the file: a permanent
  # supported configuration, not a transitional lag. Maintenance rule for
  # this whole enumeration, made explicit here: entries are ADDED when a
  # vendored command file appears, and are NEVER removed when one is
  # retired.
  [ -f .claude/commands/create.md ] && echo .claude/commands/create.md
  [ -f .claude/commands/sync-instructions.md ] && echo .claude/commands/sync-instructions.md
  [ -f .claude/commands/sync-instructions-turnkey.md ] && echo .claude/commands/sync-instructions-turnkey.md
  # /onboard, the fifth core/commands/ file: a one-time interview (not a
  # dispatch/close gate) that fills project_params.md, the seven
  # project_patterns.md files and AGENTS.md Part 2 §1. Added per this
  # enumeration's own maintenance rule stated above.
  [ -f .claude/commands/onboard.md ] && echo .claude/commands/onboard.md
  [ -f .claude/commands/neighbour.md ] && echo .claude/commands/neighbour.md
  true
} | sort > "$DRIFT_TMP"/instructions-drift-actual.txt

if ! diff -u "$DRIFT_TMP"/instructions-drift-manifest.txt "$DRIFT_TMP"/instructions-drift-actual.txt; then
  echo "ERROR: vendored file set on disk does not match $MANIFEST (file-list drift)" >&2
  exit 1
fi

# Check 3 — the layout file against the manifest's `# app-root:` line. Both sides are reduced to a value or
# `none`; agreement prints nothing and fails nothing.
LAYOUT_FILE=".claude/project-layout.json"
LAYOUT_VALUE=none
if [ -f "$LAYOUT_FILE" ]; then
  # CR dropped first so the pattern needs no \r; the lines are joined with a space into one string so the key and
  # its value may sit on different lines.
  LAYOUT_VALUE="$(tr -d '\r' < "$LAYOUT_FILE" | awk '
    { s = s $0 " " }
    END {
      if (match(s, /"appRoot"[ \t]*:[ \t]*"[^"]*"/)) {
        v = substr(s, RSTART, RLENGTH)
        sub(/^"appRoot"[ \t]*:[ \t]*"/, "", v)
        sub(/"$/, "", v)
        print v
      }
    }')"
  case "$LAYOUT_VALUE" in ''|.) LAYOUT_VALUE=none ;; esac
fi
RECORDED_VALUE="$(awk '/^#[ \t]*app-root:/ { sub(/^#[ \t]*app-root:[ \t]*/, ""); sub(/[ \t]+$/, ""); print; exit }' "$MANIFEST_NOCR")"
case "$RECORDED_VALUE" in ''|.) RECORDED_VALUE=none ;; esac
if [ "$LAYOUT_VALUE" != "$RECORDED_VALUE" ]; then
  echo "ERROR: $LAYOUT_FILE and the '# app-root:' line of $MANIFEST disagree (file: $LAYOUT_VALUE, recorded: $RECORDED_VALUE; none = absent) — run the sync again at the same tag so the manifest records the file" >&2
  exit 1
fi

echo "OK: vendored hashes and file list match $MANIFEST"
