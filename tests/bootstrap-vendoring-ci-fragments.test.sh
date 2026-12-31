#!/bin/bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/): the vendoring mechanics, the CI-fragment
# splice and the project-owned CI hooks of bootstrap.sh, driven END TO END
# through the REAL bootstrap.sh against a small SYNTHETIC source repository
# (`--source <scratch repo> --tag HEAD`), never a reimplementation of it.
#
#   TOOL-VEND-1   a header per extension, placed after a shebang / frontmatter,
#                 none ahead of an XML root
#   TOOL-VEND-2   .txt and .json delivered byte for byte, no header
#   TOOL-VEND-3   an extension with no header_for() case: no header + a warning
#   TOOL-VEND-4   the executable bit in the target's git index (and on disk)
#   TOOL-VEND-5   a sync prunes exactly what the previous manifest listed and
#                 the new set dropped, never a consumer-owned file
#   TOOL-CIFRAG-1 fragments = top-level *.yml under <layer>/ci, nested ignored,
#                 emission order = layer order then file name
#   TOOL-CIFRAG-2 a runnable job needs the layer-basename prefix; hidden jobs
#                 and global keywords are exempt; a violation writes nothing
#   TOOL-CIFRAG-3 a top-level key is unique across all fragments, exempt or not
#   TOOL-CIFRAG-4 a fragment key the consumer already defines is a hard stop
#   TOOL-CIFRAG-5 fragments spliced verbatim after a one-line comment, a
#                 missing trailing newline cannot run into the end marker
#   TOOL-CIFRAG-6 a layer dropped from --layers stops contributing its jobs
#   TOOL-PHOOK-1  .<job>-project hooks found in all three `extends:` shapes
#   TOOL-PHOOK-2  a missing hook is seeded once, an existing one never touched
#   TOOL-PHOOK-4  stage detection ignores hooks: the second run is byte-identical
#   TOOL-PHOOK-6  a name a fragment both extends and defines is a hard stop
#   TOOL-HOOKRT-8 the shipped hooks are wired in settings.json, the two GitLab
#                 fences are not without a committed .mcp.json
#   TOOL-PSG-8    six shell guards are wired on Bash|PowerShell (fresh, and widened from
#                 an older Bash-only entry), bash-host-guard stays on Bash
#   MCP-FENCE-20  with a committed .mcp.json the gitlab-fence entry is wired on
#                 Bash|PowerShell, fresh or widened from an older Bash-only entry
#   TOOL-HOOKRT-9 after-command-hints under PostToolUse and PostToolUseFailure
#                 on Bash|PowerShell; the stack/docs impact hook follows its
#                 layer in and out
#
# Each hard-stop case also asserts NOTHING was written to the target. The
# synthetic source carries the few real files bootstrap.sh loads after the CI
# wiring (deep-equal, host discovery, the MCP policy module and its two requires).
#
# Needs git, bash, node on PATH; no network.
#
# Usage: bash tests/bootstrap-vendoring-ci-fragments.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

assert_eq() {
  if [ "$3" = "$2" ]; then return 0; fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]:
  expected [$2]
  got      [$3]"
}

assert_contains() {
  case "$2" in
    *"$3"*) return 0 ;;
  esac
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: expected output to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    | /')"
}

assert_file_eq() {
  # $1 = label, $2 = expected file, $3 = actual file (byte-for-byte)
  if cmp -s "$2" "$3"; then return 0; fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: files differ ($2 vs $3)"
}

yesno() { if "$@" >/dev/null 2>&1; then echo yes; else echo no; fi; }

# commit_all <repo> <message>
commit_all() {
  git -C "$1" add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid \
    GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
    git -C "$1" -c commit.gpgsign=false commit -q --allow-empty -m "$2"
}

# ---------------------------------------------------------------------------
# The synthetic source repository.
# ---------------------------------------------------------------------------
BASE_SRC="$WORK_DIR/base-src"
mkdir -p "$BASE_SRC/core" "$BASE_SRC/tooling/hooks" "$BASE_SRC/tooling/ci" \
  "$BASE_SRC/stack/ftest/ci/nested" "$BASE_SRC/stack/docs/tooling/hooks"
git -C "$BASE_SRC" init -q
git -C "$BASE_SRC" config core.autocrlf false

# Real files bootstrap.sh loads from the target after the CI wiring step (the
# settings.json merge and the GitLab-fence arming check): deep-equal, host
# discovery, and the policy module with the two files it requires.
mkdir -p "$BASE_SRC/tooling/mcp-gitlab/tools/lib"
cp "$REPO_ROOT/tooling/deep-equal.cjs" "$BASE_SRC/tooling/deep-equal.cjs"
cp "$REPO_ROOT/tooling/hooks/gitlab-host-discovery.cjs" "$BASE_SRC/tooling/hooks/gitlab-host-discovery.cjs"
cp "$REPO_ROOT/tooling/mcp-gitlab/policy.cjs" "$BASE_SRC/tooling/mcp-gitlab/policy.cjs"
cp "$REPO_ROOT/tooling/check-status-transitions.cjs" "$BASE_SRC/tooling/check-status-transitions.cjs"
# policy.cjs builds its role set from layer-roles.cjs (the core roles plus the roles of selected layers).
cp "$REPO_ROOT/tooling/layer-roles.cjs" "$BASE_SRC/tooling/layer-roles.cjs"
cp "$REPO_ROOT/tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs" "$BASE_SRC/tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs"
# policy.cjs also require()s tools/lib/facts-field.cjs at load (the Facts block format).
cp "$REPO_ROOT/tooling/mcp-gitlab/tools/lib/facts-field.cjs" "$BASE_SRC/tooling/mcp-gitlab/tools/lib/facts-field.cjs"
# And tools/lib/ui-elements-field.cjs (the UI-elements block format, required by facts-field.cjs).
cp "$REPO_ROOT/tooling/mcp-gitlab/tools/lib/ui-elements-field.cjs" "$BASE_SRC/tooling/mcp-gitlab/tools/lib/ui-elements-field.cjs"
# And tools/lib/requirements-field.cjs (the Issue requirement block format).
cp "$REPO_ROOT/tooling/mcp-gitlab/tools/lib/requirements-field.cjs" "$BASE_SRC/tooling/mcp-gitlab/tools/lib/requirements-field.cjs"
# And tools/lib/token-types.cjs (the token type table policy.cjs narrows DevOps by).
cp "$REPO_ROOT/tooling/mcp-gitlab/tools/lib/token-types.cjs" "$BASE_SRC/tooling/mcp-gitlab/tools/lib/token-types.cjs"

# core: a markdown file with frontmatter (header after the closing ---).
printf -- '---\nname: sample\n---\n# Sample skill\nBody.\n' > "$BASE_SRC/core/sample.md"
printf '# Plain note\n' > "$BASE_SRC/core/note.md"

# tooling: shebang scripts (one executable), JSON, TXT, a YAML file, and a
# file with an extension header_for() has no case for.
printf '#!/bin/sh\necho run\n' > "$BASE_SRC/tooling/run.sh"
chmod +x "$BASE_SRC/tooling/run.sh"  # commit_all runs `git add -A`, which on a filemode=true checkout would reset an index-only +x
printf '#!/usr/bin/env node\nconsole.log(1);\n' > "$BASE_SRC/tooling/tool.cjs"
printf '{"a": 1}\n' > "$BASE_SRC/tooling/data.json"
printf 'plain payload line\n' > "$BASE_SRC/tooling/payload.txt"
printf 'key: value\n' > "$BASE_SRC/tooling/conf.yml"
printf 'opaque\n' > "$BASE_SRC/tooling/weird.zzz"
git -C "$BASE_SRC" add -A >/dev/null 2>&1
git -C "$BASE_SRC" update-index --chmod=+x tooling/run.sh

# stack/ftest: an XML file with NO declaration (a header may precede the root).
printf '<root>\n  <child/>\n</root>\n' > "$BASE_SRC/stack/ftest/layer.xml"
printf '# ftest layer\n' > "$BASE_SRC/stack/ftest/index.md"

# stack/docs: only the impact hook file that bootstrap.sh arms by presence.
printf '#!/usr/bin/env node\n// impact hook stand-in\n' > "$BASE_SRC/stack/docs/tooling/hooks/docs-facts-impact.cjs"

# CI fragments. tooling first (layer order), then stack/ftest by file name.
cat > "$BASE_SRC/tooling/ci/tooling-job.yml" <<'EOF'
tooling-job:
  stage: verify
  script:
    - echo tooling
EOF
# The three `extends:` shapes, a hidden job the fragment defines itself that
# is extended (not a -project hook, so ignored), a hook named twice.
cat > "$BASE_SRC/stack/ftest/ci/ftest-a.yml" <<'EOF'
.ftest-hidden:
  script:
    - echo hidden
ftest-scalar:
  extends: .ftest-scalar-project
  stage: verify
  script:
    - echo scalar
ftest-list:
  extends: [.ftest-list-project, .ftest-hidden]
  stage: verify
  script:
    - echo list
ftest-block:
  extends:
    - .ftest-hidden
    - .ftest-block-project
  stage: verify
  script:
    - echo block
ftest-again:
  extends: .ftest-scalar-project
  stage: verify
  script:
    - echo again
EOF
# A global keyword (exempt from the prefix rule) and NO trailing newline.
printf 'variables:\n  FTEST_VAR: "1"\nftest-last:\n  stage: verify\n  script:\n    - echo last' > "$BASE_SRC/stack/ftest/ci/ftest-b.yml"
# Never spliced: a nested subdirectory of ci/ and a non-yml file.
cat > "$BASE_SRC/stack/ftest/ci/nested/ftest-nested.yml" <<'EOF'
ftest-nested-should-not-appear:
  script:
    - echo nested
EOF
printf 'not a fragment\n' > "$BASE_SRC/stack/ftest/ci/notes.txt"
commit_all "$BASE_SRC" "base fixture source"

# ---------------------------------------------------------------------------
# Run A1: first vendor, all four layers.
# ---------------------------------------------------------------------------
TARGET="$WORK_DIR/target"
mkdir -p "$TARGET"
git -C "$TARGET" init -q
git -C "$TARGET" config core.autocrlf false

run_bootstrap() {
  # $1 = target, $2 = source, $3 = layers; sets RUN_RC / RUN_OUT
  RUN_RC=0
  RUN_OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$3" --tag HEAD --source "$2" 2>&1)" || RUN_RC=$?
}

LAYERS_ALL="core,tooling,stack/ftest,stack/docs"
run_bootstrap "$TARGET" "$BASE_SRC" "$LAYERS_ALL"
assert_eq "A1: bootstrap exit code" "0" "$RUN_RC"
if [ "$RUN_RC" != 0 ]; then printf '%s\n' "$RUN_OUT" | sed 's/^/    | /' >&2; fi
CI_FILE="$TARGET/.gitlab-ci.yml"
HDR="VENDORED from agent-core@HEAD"

# --- TOOL-VEND-1: headers per extension, after shebang / frontmatter.
assert_eq "VEND-1: .sh keeps its shebang on line 1" "#!/bin/sh" "$(sed -n 1p "$TARGET/.claude/tooling/run.sh")"
assert_contains "VEND-1: .sh header on line 2 with # syntax" "$(sed -n 2p "$TARGET/.claude/tooling/run.sh")" "# $HDR"
assert_eq "VEND-1: .cjs keeps its shebang on line 1" "#!/usr/bin/env node" "$(sed -n 1p "$TARGET/.claude/tooling/tool.cjs")"
assert_contains "VEND-1: .cjs header on line 2 with // syntax" "$(sed -n 2p "$TARGET/.claude/tooling/tool.cjs")" "// $HDR"
assert_contains "VEND-1: .yml header on line 1 with # syntax" "$(sed -n 1p "$TARGET/.claude/tooling/conf.yml")" "# $HDR"
assert_eq "VEND-1: .md frontmatter stays first (line 1)" "---" "$(sed -n 1p "$TARGET/.claude/sample.md")"
assert_eq "VEND-1: .md frontmatter closes on line 3" "---" "$(sed -n 3p "$TARGET/.claude/sample.md")"
assert_contains "VEND-1: .md header right after the frontmatter, <!-- --> syntax" "$(sed -n 4p "$TARGET/.claude/sample.md")" "<!-- $HDR"
assert_contains "VEND-1: .md without frontmatter carries the header on line 1" "$(sed -n 1p "$TARGET/.claude/note.md")" "<!-- $HDR"
assert_contains "VEND-1: .xml header is the very first line (root element follows)" "$(sed -n 1p "$TARGET/.claude/stack/ftest/layer.xml")" "<!-- $HDR"
assert_eq "VEND-1: .xml root element follows the header" "<root>" "$(sed -n 2p "$TARGET/.claude/stack/ftest/layer.xml")"

# --- TOOL-VEND-2: .txt and .json byte for byte.
assert_file_eq "VEND-2: .json vendored byte for byte" "$BASE_SRC/tooling/data.json" "$TARGET/.claude/tooling/data.json"
assert_file_eq "VEND-2: .txt vendored byte for byte" "$BASE_SRC/tooling/payload.txt" "$TARGET/.claude/tooling/payload.txt"

# --- TOOL-VEND-3: unknown extension -> no header, loud warning.
assert_file_eq "VEND-3: unknown extension vendored without a header" "$BASE_SRC/tooling/weird.zzz" "$TARGET/.claude/tooling/weird.zzz"
assert_contains "VEND-3: warning names the file and the missing case" "$RUN_OUT" "no header_for() case for"
assert_contains "VEND-3: warning says vendored without a VENDORED header" "$RUN_OUT" "vendored without a VENDORED header"

# --- TOOL-VEND-4: executable bit carried into the target's git index.
assert_eq "VEND-4: executable file is mode 100755 in the target index" "100755" "$(git -C "$TARGET" ls-files -s -- .claude/tooling/run.sh | cut -d' ' -f1)"
assert_eq "VEND-4: a non-executable file is never staged as executable" "no" \
  "$([ "$(git -C "$TARGET" ls-files -s -- .claude/tooling/data.json | cut -d' ' -f1)" = "100755" ] && echo yes || echo no)"
if [ "$(git -C "$TARGET" config core.filemode)" = "true" ]; then
  assert_eq "VEND-4: executable bit on disk" "yes" "$(yesno test -x "$TARGET/.claude/tooling/run.sh")"
fi

# --- TOOL-CIFRAG-1 / -5: discovery and verbatim splice.
assert_eq "CIFRAG-1: tooling fragment job spliced" "yes" "$(yesno grep -q '^tooling-job:' "$CI_FILE")"
assert_eq "CIFRAG-1: ftest-a jobs spliced" "yes" "$(yesno grep -q '^ftest-block:' "$CI_FILE")"
assert_eq "CIFRAG-1: nested ci/ subdirectory ignored" "no" "$(yesno grep -q 'ftest-nested-should-not-appear' "$CI_FILE")"
assert_eq "CIFRAG-1: non-yml file ignored" "no" "$(yesno grep -q 'not a fragment' "$CI_FILE")"
L_TOOLING="$(grep -n '^tooling-job:' "$CI_FILE" | cut -d: -f1)"
L_A="$(grep -n '^ftest-scalar:' "$CI_FILE" | cut -d: -f1)"
L_B="$(grep -n '^ftest-last:' "$CI_FILE" | cut -d: -f1)"
assert_eq "CIFRAG-1: emission order is layer order, then file name" "yes" \
  "$([ "$L_TOOLING" -lt "$L_A" ] && [ "$L_A" -lt "$L_B" ] && echo yes || echo no)"
assert_contains "CIFRAG-5: one-line comment names the fragment before its content" \
  "$(grep -n 'CI fragment from layer' "$CI_FILE")" "stack/ftest/ci/ftest-b.yml"
# ftest-b.yml has no trailing newline in the source: the end marker must still
# start its own line.
assert_eq "CIFRAG-5: a fragment without a trailing newline cannot run into the end marker" "    - echo last" \
  "$(grep -B1 '^# <<< agent-core managed block' "$CI_FILE" | head -n1)"
# Verbatim: the exact job body survives, not reformatted.
assert_eq "CIFRAG-5: job definition spliced verbatim (indentation kept)" "yes" \
  "$(yesno grep -q -x '    - echo hidden' "$CI_FILE")"
# TOOL-CIFRAG-2: the hidden job and the global keyword passed the namespace rule.
assert_eq "CIFRAG-2: hidden job (.ftest-hidden) accepted" "yes" "$(yesno grep -q '^\.ftest-hidden:' "$CI_FILE")"
assert_eq "CIFRAG-2: global keyword (variables) accepted" "yes" "$(yesno grep -q '^variables:' "$CI_FILE")"

# --- TOOL-PHOOK-1 / -2: hooks from all three extends shapes seeded outside the block.
OUTSIDE_BLOCK="$(awk '/^# >>> agent-core managed block/{exit} {print}' "$CI_FILE")"
for hook in .ftest-scalar-project .ftest-list-project .ftest-block-project; do
  assert_eq "PHOOK-1/2: $hook seeded as a stub outside the managed block" "yes" \
    "$(text_grep_q "$OUTSIDE_BLOCK" -x "$hook:" && echo yes || echo no)"
done
assert_eq "PHOOK-1: a hidden job the fragment defines itself is not a hook" "no" \
  "$(text_grep_q "$OUTSIDE_BLOCK" '^\.ftest-hidden:' && echo yes || echo no)"
assert_eq "PHOOK-1: the scalar hook is recorded once although two jobs extend it" "1" \
  "$(printf '%s\n' "$OUTSIDE_BLOCK" | grep -c -x '\.ftest-scalar-project:')"
assert_contains "PHOOK-2: stub comment" "$OUTSIDE_BLOCK" "# project-owned - edit freely; agent-core never regenerates this"
assert_contains "PHOOK-2: stub body is variables: {}" "$OUTSIDE_BLOCK" "  variables: {}"
assert_contains "PHOOK-2: the run prints a CI wiring notice for the seeded hook" "$RUN_OUT" "seeded project-owned hook '.ftest-scalar-project'"

# --- TOOL-HOOKRT-8 / -9: settings.json wiring.
SETTINGS="$TARGET/.claude/settings.json"
wired() {
  # $1 = event, $2 = hook file name; prints the matcher(s) of every group wiring it
  node -e '
    const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const out = [];
    for (const g of (s.hooks && s.hooks[process.argv[2]]) || [])
      for (const h of g.hooks || [])
        if ((h.command || "").includes(process.argv[3])) out.push(g.matcher === undefined ? "" : g.matcher);
    process.stdout.write(out.join(","));
  ' "$SETTINGS" "$1" "$2"
}
assert_eq "HOOKRT-8: session-hygiene wired on PreToolUse Skill" "Skill" "$(wired PreToolUse session-hygiene.cjs)"
for h in glab-identity commit-message-guard commit-identity-guard git-bans-guard script-allowlist-guard push-credential-guard; do
  assert_eq "PSG-8: $h wired on PreToolUse Bash|PowerShell" "Bash|PowerShell" "$(wired PreToolUse "$h.cjs")"
done
assert_eq "PSG-8: bash-host-guard stays wired on PreToolUse Bash only" "Bash" "$(wired PreToolUse bash-host-guard.cjs)"
assert_eq "HOOKRT-8: the removed worktree-isolation-guard is not wired (#803)" "" "$(wired PreToolUse worktree-isolation-guard.cjs)"
assert_eq "HOOKRT-8: vendored-file-write-fence wired on Write|Edit" "Write|Edit" "$(wired PreToolUse vendored-file-write-fence.cjs)"
assert_eq "HOOKRT-8: dispatch-guard wired on Agent" "Agent" "$(wired PreToolUse dispatch-guard.cjs)"
assert_eq "HOOKRT-8: subagent-token-journal wired on SubagentStop" "yes" "$([ -n "$(node -e '
  const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const hit = ((s.hooks && s.hooks.SubagentStop) || []).some((g) => (g.hooks || []).some((h) => (h.command || "").includes("subagent-token-journal.cjs")));
  process.stdout.write(hit ? "y" : "");
' "$SETTINGS")" ] && echo yes || echo no)"
assert_eq "HOOKRT-8: version-check wired on SessionStart startup" "startup" "$(wired SessionStart version-check.cjs)"
assert_eq "HOOKRT-8: parked-tasks wired on SessionStart startup|clear" "startup|clear" "$(wired SessionStart parked-tasks.cjs)"
assert_eq "HOOKRT-8: session-name wired on UserPromptSubmit, once, without a matcher" "no-matcher" "$(node -e '
  const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const hits = (s.hooks.UserPromptSubmit || []).filter((g) =>
    (g.hooks || []).some((h) => (h.command || "").includes(".claude/tooling/hooks/session-name.cjs")));
  process.stdout.write(hits.length === 1 && hits[0].matcher === undefined ? "no-matcher" : JSON.stringify(hits));
' "$SETTINGS")"
assert_eq "HOOKRT-8: gitlab-fence NOT wired without a committed .mcp.json" "" "$(wired PreToolUse gitlab-fence.cjs)"
assert_eq "HOOKRT-8: gitlab-secrets-file-fence NOT wired without a committed .mcp.json" "" "$(wired PreToolUse gitlab-secrets-file-fence.cjs)"
assert_eq "HOOKRT-9: after-command-hints under PostToolUse on Bash|PowerShell" "Bash|PowerShell" "$(wired PostToolUse after-command-hints.cjs)"
assert_eq "HOOKRT-9: after-command-hints under PostToolUseFailure on Bash|PowerShell" "Bash|PowerShell" "$(wired PostToolUseFailure after-command-hints.cjs)"
assert_eq "HOOKRT-9: docs-facts-impact wired on PostToolUse Edit|Write|MultiEdit while its layer is present" "Edit|Write|MultiEdit" "$(wired PostToolUse docs-facts-impact.cjs)"

# ---------------------------------------------------------------------------
# Run A2: same layers again -- TOOL-PHOOK-4 (byte-identical second run, the
# stage did not flip because the seeded hooks were ignored by stage detection).
# ---------------------------------------------------------------------------
cp "$CI_FILE" "$WORK_DIR/ci-after-run1.yml"
# #803: a settings.json still wiring the removed worktree-isolation-guard (shipped by earlier tags) loses
# exactly that entry on this re-sync; every other hook entry stays.
node -e '
  const fs = require("fs");
  const f = process.argv[1];
  const s = JSON.parse(fs.readFileSync(f, "utf8"));
  s.hooks.PreToolUse.push({ matcher: "Bash", hooks: [{ type: "command", shell: "bash",
    command: "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/worktree-isolation-guard.cjs\"", statusMessage: "old" }] });
  fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n");
' "$SETTINGS"
assert_eq "HOOKRT-8: (setup) the old entry is present before the re-sync" "Bash" "$(wired PreToolUse worktree-isolation-guard.cjs)"
run_bootstrap "$TARGET" "$BASE_SRC" "$LAYERS_ALL"
assert_eq "A2: bootstrap exit code" "0" "$RUN_RC"
assert_eq "HOOKRT-8: a re-sync drops a still-wired worktree-isolation-guard entry (#803)" "" "$(wired PreToolUse worktree-isolation-guard.cjs)"
assert_eq "HOOKRT-8: the re-sync keeps the other Bash hooks wired (#803)" "Bash|PowerShell" "$(wired PreToolUse git-bans-guard.cjs)"
assert_contains "HOOKRT-8: the re-sync reports the removal (#803)" "$RUN_OUT" "removed the PreToolUse entry of worktree-isolation-guard.cjs"
assert_file_eq "PHOOK-4: the second run leaves .gitlab-ci.yml byte-identical" "$WORK_DIR/ci-after-run1.yml" "$CI_FILE"
assert_contains "PHOOK-4: stage detection still reads 'no consumer content' (stage: verify, not the test fallback)" "$(cat "$CI_FILE")" "  - verify"
assert_eq "PHOOK-4: no flip to the fallback stage" "no" "$(yesno grep -q -x '  - test' "$CI_FILE")"

# ---------------------------------------------------------------------------
# Run A3: TOOL-PHOOK-2 -- a hand-filled hook survives a re-run untouched.
# ---------------------------------------------------------------------------
node -e '
  const fs = require("fs");
  const f = process.argv[1];
  const s = fs.readFileSync(f, "utf8");
  const stub = ".ftest-scalar-project:\n  variables: {}\n";
  if (!s.includes(stub)) { process.stderr.write("stub not found\n"); process.exit(1); }
  fs.writeFileSync(f, s.replace(stub, ".ftest-scalar-project:\n  tags: [hand-filled]\n  variables:\n    FILLED: \"yes\"\n"));
' "$CI_FILE" || {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [PHOOK-2: setup]: the seeded .ftest-scalar-project stub was not in .gitlab-ci.yml, so no hand-filled hook could be written"
}
cp "$CI_FILE" "$WORK_DIR/ci-hand-filled.yml"
run_bootstrap "$TARGET" "$BASE_SRC" "$LAYERS_ALL"
assert_eq "A3: bootstrap exit code" "0" "$RUN_RC"
assert_eq "PHOOK-2: the hand-filled hook lines survive byte for byte" "yes" \
  "$(yesno grep -q -x '  tags: \[hand-filled\]' "$CI_FILE")"
assert_eq "PHOOK-2: no second stub appended over the filled hook" "1" "$(grep -c -x '\.ftest-scalar-project:' "$CI_FILE")"
assert_eq "PHOOK-2: no seeding notice when the hook already exists" "no" "$(text_grep_q "$RUN_OUT" "seeded project-owned hook '.ftest-scalar-project'" && echo yes || echo no)"
assert_file_eq "PHOOK-2: .gitlab-ci.yml byte-identical to the hand-filled state" "$WORK_DIR/ci-hand-filled.yml" "$CI_FILE"

# ---------------------------------------------------------------------------
# Run B: drop stack/ftest and stack/docs from --layers, and drop one file from
# the source between "tags": TOOL-CIFRAG-6, TOOL-VEND-5, TOOL-HOOKRT-9.
# ---------------------------------------------------------------------------
printf '# consumer-owned note\n' > "$TARGET/.claude/consumer-owned.md"
git -C "$BASE_SRC" rm -q tooling/payload.txt
commit_all "$BASE_SRC" "drop payload.txt"
run_bootstrap "$TARGET" "$BASE_SRC" "core,tooling"
assert_eq "B: bootstrap exit code" "0" "$RUN_RC"
assert_eq "CIFRAG-6: the dropped layer's jobs are gone from the managed block" "no" "$(yesno grep -q '^ftest-block:' "$CI_FILE")"
assert_eq "CIFRAG-6: the remaining layer's fragment job is still spliced" "yes" "$(yesno grep -q '^tooling-job:' "$CI_FILE")"
assert_eq "CIFRAG-6: the hand-filled hook outside the block is left alone" "yes" "$(yesno grep -q -x '  tags: \[hand-filled\]' "$CI_FILE")"
assert_eq "VEND-5: a dropped layer's vendored file is pruned from disk" "no" "$(yesno test -e "$TARGET/.claude/stack/ftest/layer.xml")"
assert_eq "VEND-5: a dropped layer's CI fragment is pruned (no special code)" "no" "$(yesno test -e "$TARGET/.claude/stack/ftest/ci/ftest-a.yml")"
assert_eq "VEND-5: a file dropped between tags is pruned" "no" "$(yesno test -e "$TARGET/.claude/tooling/payload.txt")"
assert_contains "VEND-5: the prune is reported" "$RUN_OUT" "Removed stale vendored file"
assert_eq "VEND-5: a consumer-owned file under .claude/ is untouched" "# consumer-owned note" "$(cat "$TARGET/.claude/consumer-owned.md")"
assert_eq "VEND-5: the pruned file is gone from the manifest too" "no" "$(yesno grep -q 'tooling/payload.txt' "$TARGET/.claude/instructions.yml")"
assert_eq "HOOKRT-9: docs-facts-impact un-wired on the same run its layer is deselected" "" "$(wired PostToolUse docs-facts-impact.cjs)"
assert_eq "HOOKRT-9: after-command-hints still wired" "Bash|PowerShell" "$(wired PostToolUse after-command-hints.cjs)"

# ---------------------------------------------------------------------------
# Hard stops: every one exits non-zero and writes NOTHING to the target.
# ---------------------------------------------------------------------------
# hard_stop <label> <source-mutator-function> <needle> [pre-existing-ci-content]
hard_stop() {
  local label="$1" mutator="$2" needle="$3" preexisting="${4:-}" src tgt
  src="$WORK_DIR/src-$label"
  tgt="$WORK_DIR/tgt-$label"
  cp -R "$BASE_SRC" "$src"
  "$mutator" "$src"
  commit_all "$src" "mutate for $label"
  mkdir -p "$tgt"
  git -C "$tgt" init -q
  if [ -n "$preexisting" ]; then printf '%s\n' "$preexisting" > "$tgt/.gitlab-ci.yml"; fi
  run_bootstrap "$tgt" "$src" "core,tooling,stack/ftest"
  if [ "$RUN_RC" = 0 ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$label]: expected a hard stop, bootstrap exited 0"
  fi
  assert_contains "$label: message names the offender" "$RUN_OUT" "$needle"
  assert_eq "$label: nothing written (no vendored tree)" "no" "$(yesno test -e "$tgt/.claude")"
  if [ -n "$preexisting" ]; then
    assert_eq "$label: the consumer's own .gitlab-ci.yml untouched" "$preexisting" "$(cat "$tgt/.gitlab-ci.yml")"
  else
    assert_eq "$label: nothing written (no .gitlab-ci.yml)" "no" "$(yesno test -e "$tgt/.gitlab-ci.yml")"
  fi
}

mut_bad_prefix() {
  printf 'badprefixjob:\n  stage: verify\n  script:\n    - echo x\n' > "$1/stack/ftest/ci/ftest-bad.yml"
}
hard_stop "cifrag2-missing-prefix" mut_bad_prefix "badprefixjob"

mut_dup_key() {
  # A hidden job (exempt from the namespace rule) defined by two fragments of
  # different layers: still a duplicate top-level key.
  printf '.shared-hidden:\n  script:\n    - echo one\n' > "$1/tooling/ci/tooling-dup.yml"
  printf '.shared-hidden:\n  script:\n    - echo two\n' > "$1/stack/ftest/ci/ftest-dup.yml"
}
hard_stop "cifrag3-duplicate-key" mut_dup_key ".shared-hidden"

mut_none() { :; }
hard_stop "cifrag4-consumer-collision" mut_none "ftest-block" $'stages:\n  - verify\nftest-block:\n  script:\n    - echo mine'

mut_hook_collision() {
  printf 'ftest-needs-hook:\n  extends: .ftest-clash-project\n  stage: verify\n  script:\n    - echo x\n.ftest-clash-project:\n  variables: {}\n' > "$1/stack/ftest/ci/ftest-clash.yml"
}
hard_stop "phook6-extends-and-defines" mut_hook_collision ".ftest-clash-project"

# ---------------------------------------------------------------------------
# TOOL-HOOKRT-8, second sentence: a previously wired GitLab fence is REMOVED on
# a run whose target has no committed .mcp.json naming a determinable host.
# ---------------------------------------------------------------------------
TGT_FENCE="$WORK_DIR/tgt-fence-removal"
mkdir -p "$TGT_FENCE/.claude"
git -C "$TGT_FENCE" init -q
cat > "$TGT_FENCE/.claude/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/gitlab-fence.cjs\"" }
        ]
      },
      {
        "matcher": "Read|Write|Edit|Glob|Grep",
        "hooks": [
          { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/gitlab-secrets-file-fence.cjs\"" }
        ]
      }
    ]
  }
}
EOF
run_bootstrap "$TGT_FENCE" "$BASE_SRC" "core,tooling"
assert_eq "fence-removal: bootstrap exit code" "0" "$RUN_RC"
SETTINGS="$TGT_FENCE/.claude/settings.json"
assert_eq "HOOKRT-8: the previously wired gitlab-fence entry is removed" "" "$(wired PreToolUse gitlab-fence.cjs)"
assert_eq "HOOKRT-8: the previously wired gitlab-secrets-file-fence entry is removed" "" "$(wired PreToolUse gitlab-secrets-file-fence.cjs)"
assert_eq "HOOKRT-8: the unconditional hooks are wired on the same run" "Skill" "$(wired PreToolUse session-hygiene.cjs)"

# ---------------------------------------------------------------------------
# MCP-FENCE-20: with a committed .mcp.json naming a determinable host the fence
# is wired on Bash|PowerShell, both on a fresh target and when an older
# Bash-only entry is re-vendored; the file-tool fence keeps its own matcher.
# ---------------------------------------------------------------------------
mk_fence_armed_target() {
  mkdir -p "$1/.claude"
  git -C "$1" init -q
  git -C "$1" config user.email "fixture@example.invalid"
  git -C "$1" config user.name "fixture"
  printf '%s\n' '{"mcpServers":{"mcp-gitlab-coder":{"env":{"MCP_GITLAB_HOST":"http://localhost:8929"}}}}' > "$1/.mcp.json"
  git -C "$1" add .mcp.json
  git -C "$1" commit -q -m "seed .mcp.json"
}

TGT_ARMED="$WORK_DIR/tgt-fence-armed"
mk_fence_armed_target "$TGT_ARMED"
run_bootstrap "$TGT_ARMED" "$BASE_SRC" "core,tooling"
assert_eq "fence-armed: bootstrap exit code" "0" "$RUN_RC"
SETTINGS="$TGT_ARMED/.claude/settings.json"
assert_eq "MCP-FENCE-20: a fresh target wires gitlab-fence on Bash|PowerShell" "Bash|PowerShell" "$(wired PreToolUse gitlab-fence.cjs)"
assert_eq "MCP-FENCE-20: the file-tool fence keeps its own matcher" "Read|Write|Edit|Glob|Grep" "$(wired PreToolUse gitlab-secrets-file-fence.cjs)"

TGT_ARMED_OLD="$WORK_DIR/tgt-fence-armed-old"
mk_fence_armed_target "$TGT_ARMED_OLD"
cat > "$TGT_ARMED_OLD/.claude/settings.json" <<'JSON'
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/gitlab-fence.cjs\"" }
        ]
      }
    ]
  }
}
JSON
run_bootstrap "$TGT_ARMED_OLD" "$BASE_SRC" "core,tooling"
assert_eq "fence-armed-old: bootstrap exit code" "0" "$RUN_RC"
SETTINGS="$TGT_ARMED_OLD/.claude/settings.json"
assert_eq "MCP-FENCE-20: a re-vendor widens an older Bash-only gitlab-fence entry" "Bash|PowerShell" "$(wired PreToolUse gitlab-fence.cjs)"

# ---------------------------------------------------------------------------
# TOOL-PSG-8: a re-vendor turns an older Bash-only entry of each of the six
# shell guards into Bash|PowerShell, and leaves bash-host-guard on Bash.
# ---------------------------------------------------------------------------
TGT_PSG_OLD="$WORK_DIR/tgt-psg-old"
mkdir -p "$TGT_PSG_OLD/.claude"
git -C "$TGT_PSG_OLD" init -q
node -e '
  const hooks = ["glab-identity", "bash-host-guard", "commit-message-guard", "commit-identity-guard", "git-bans-guard", "script-allowlist-guard", "push-credential-guard"];
  const s = { hooks: { PreToolUse: hooks.map((h) => ({ matcher: "Bash", hooks: [{ type: "command", command: "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/" + h + ".cjs\"" }] })) } };
  require("fs").writeFileSync(process.argv[1], JSON.stringify(s, null, 2) + "\n");
' "$TGT_PSG_OLD/.claude/settings.json"
run_bootstrap "$TGT_PSG_OLD" "$BASE_SRC" "core,tooling"
assert_eq "psg-old: bootstrap exit code" "0" "$RUN_RC"
SETTINGS="$TGT_PSG_OLD/.claude/settings.json"
for h in glab-identity commit-message-guard commit-identity-guard git-bans-guard script-allowlist-guard push-credential-guard; do
  assert_eq "PSG-8: a re-vendor widens an older Bash-only $h entry" "Bash|PowerShell" "$(wired PreToolUse "$h.cjs")"
done
assert_eq "PSG-8: a re-vendor leaves bash-host-guard on Bash" "Bash" "$(wired PreToolUse bash-host-guard.cjs)"

# ---------------------------------------------------------------------------
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: bootstrap.sh vendors with a per-extension header (after a shebang/frontmatter, none for json/txt/unknown-with-warning, none ahead of an xml root), carries the executable bit into the index, prunes exactly the dropped files, splices CI fragments in layer/file order verbatim, seeds each project hook once from all three extends shapes and leaves a filled one alone, writes a byte-identical second run, drops a deselected layer's jobs, wires the shipped hooks (the six PowerShell-aware shell guards on Bash|PowerShell, fresh and widened from an older Bash-only entry; both after-command-hints events, the stack/docs hook with its layer), and hard-stops writing nothing on a missing job prefix, a duplicate top-level key, a consumer collision and a hook both extended and defined"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
