#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-references.cjs — the CI guard that
# fails when a reference in the instructions no longer resolves: a missing
# file, a missing/duplicate/malformed anchor, a `§N` used as a reference, a
# checked path that does not exist.
#
# Deliberately at the repository ROOT, outside every vendored layer, like
# tests/check-task-numbers.test.sh: the script it targets is project-specific
# and never vendored. Every case drives the REAL script via --repo against a
# synthetic tree built fresh under a scratch WORK_DIR, never this repository's
# own tree (the check-references CI job runs the real script on the real
# tree). Final mutation cases inject a fault into a COPY of the script and
# demand the failing cases go undetected there, proving the oracle bites.
#
# Needs: sh, node. Run by the tests-core CI job.
# Usage: sh tests/check-references.test.sh
# Exit: 0 and one OK line on a clean run; every failed case is listed otherwise.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
CHECK="$REPO_ROOT/scripts/check-references.cjs"

[ -f "$CHECK" ] || { echo "ERROR: script not found at $CHECK" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-references-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# new_repo <name>: a fresh scratch repo. core/target.md carries two anchored
# headings and one unanchored; scripts/real.sh exists; docs/ holds one file.
new_repo() {
  R="$WORK_DIR/$1"
  rm -rf "$R"
  mkdir -p "$R/core" "$R/docs" "$R/scripts" "$R/tooling" "$R/.claude"
  printf '# Target\n\n<!-- id: first-part -->\n## 1. First\n\ntext\n\n<!-- id: second-part -->\n## 2. Second\n\n## 3. Unanchored\n' > "$R/core/target.md"
  : > "$R/scripts/real.sh"
  : > "$R/docs/note.md"
  # An existing docs/assets folder: the shipped stack/docs layer names it as a consumer convention.
  mkdir -p "$R/docs/assets" && : > "$R/docs/assets/a.png"
  # An existing docs/facts.lock: this repository now runs the layer, so the lock exists here too, yet a shipped mention stays a consumer path.
  : > "$R/docs/facts.lock"
  printf '%s\n' "$R"
}

# run_case <name> <repo> <script> <pass|fail> [expected-substring]
run_case() {
  C_NAME="$1"; C_REPO="$2"; C_SCRIPT="$3"; C_EXPECT="$4"; C_SUB="${5:-}"
  set +e
  C_OUT="$(node "$C_SCRIPT" --repo "$C_REPO" 2>&1)"
  C_RC=$?
  set -e
  case "$C_EXPECT" in
    pass)
      if [ "$C_RC" -ne 0 ]; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$C_NAME]: expected a clean pass, got rc=$C_RC: $C_OUT"
      fi ;;
    fail)
      if [ "$C_RC" -eq 0 ] || ! printf '%s\n' "$C_OUT" | grep -q '^FOUND: '; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$C_NAME]: expected a FOUND finding and non-zero exit, got rc=$C_RC: $C_OUT"
      elif [ -n "$C_SUB" ] && ! printf '%s\n' "$C_OUT" | grep -qF -- "$C_SUB"; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$C_NAME]: finding does not name '$C_SUB': $C_OUT"
      fi ;;
  esac
}

# shipped_doc <name> <content> <script> <pass|fail> [substring]: content lands in core/case.md (shipped text)
shipped_doc() {
  D_REPO="$(new_repo "$1")"
  printf '%s\n' "$2" > "$D_REPO/core/case.md"
  run_case "$1" "$D_REPO" "$3" "$4" "${5:-}"
}

# own_doc <name> <content> <script> <pass|fail> [substring]: content lands in README.md (this repo's own file)
own_doc() {
  D_REPO="$(new_repo "$1")"
  printf '%s\n' "$2" > "$D_REPO/README.md"
  run_case "$1" "$D_REPO" "$3" "$4" "${5:-}"
}

# shipped_file <name> <relpath> <content> <script> <pass|fail> [substring]: content lands in the given non-markdown file
shipped_file() {
  F_REPO="$(new_repo "$1")"
  mkdir -p "$F_REPO/$(dirname "$2")"
  printf '%s\n' "$3" > "$F_REPO/$2"
  run_case "$1" "$F_REPO" "$4" "$5" "${6:-}"
}

run_table() {
  S="$1"; P="$2"   # P = case-name prefix
  # file#anchor
  shipped_doc "$P-anchor-pass" 'See core/target.md#first-part for details.' "$S" pass
  shipped_doc "$P-anchor-basename-pass" 'See `target.md#second-part`.' "$S" pass
  shipped_doc "$P-file-missing-fail" 'See nothing.md#first-part for details.' "$S" fail 'does not exist'
  # PROC-AUTH-6: a missing or unplaced anchor fails the check
  shipped_doc "$P-anchor-missing-fail" 'See core/target.md#no-such-part for details.' "$S" fail 'no anchor "no-such-part"'
  shipped_doc "$P-anchor-unplaced-fail" 'See core/target.md#unanchored for details.' "$S" fail 'no anchor "unanchored"'
  # same-file anchor
  shipped_doc "$P-same-file-pass" "$(printf '<!-- id: here -->\n## 1. Here\n\nsee #here above\n')" "$S" pass
  shipped_doc "$P-same-file-fail" "$(printf '<!-- id: here -->\n## 1. Here\n\nsee #elsewhere above\n')" "$S" fail 'no anchor "elsewhere"'
  # duplicate anchor, malformed slug, anchor not above a heading
  shipped_doc "$P-duplicate-fail" "$(printf '<!-- id: dup -->\n## 1. A\n\n<!-- id: dup -->\n## 2. B\n')" "$S" fail 'duplicate anchor "dup"'
  shipped_doc "$P-malformed-slug-fail" "$(printf '<!-- id: Bad_Slug -->\n## 1. A\n')" "$S" fail 'malformed anchor slug'
  shipped_doc "$P-anchor-not-above-heading-fail" "$(printf '<!-- id: lonely -->\n\nplain text\n')" "$S" fail 'not directly above a heading'
  # a rule-tag bullet may carry an anchor and defines (never references) its tag
  # section numbers are rejected as references (PROC-AUTH-6)
  shipped_doc "$P-section-number-fail" 'See core/target.md §2 for details.' "$S" fail 'section-number reference'
  shipped_doc "$P-bare-section-number-fail" 'See §2 above.' "$S" fail 'section-number reference'
  shipped_doc "$P-section-number-allow-pass" 'The overrides are numbered by §2. <!-- check-references: allow -->' "$S" pass
  # a heading named in quotes is a third, unchecked way to point at a section: rejected like §N
  shipped_doc "$P-heading-name-fail" 'See core/target.md "First" for details.' "$S" fail 'heading-name reference'
  shipped_doc "$P-skill-heading-name-fail" 'The rule (SKILL "Scope") applies.' "$S" fail 'heading-name reference'
  shipped_doc "$P-heading-name-allow-pass" 'The file core/target.md "First" is quoted verbatim. <!-- check-references: allow -->' "$S" pass
  shipped_doc "$P-quoted-prose-pass" 'The word "First" alone is not a reference.' "$S" pass
  shipped_doc "$P-allow-marker-other-line-fail" "$(printf 'ok <!-- check-references: allow -->\nSee §2 here.\n')" "$S" fail 'case.md:2'
  # vendored spelling maps to its source
  shipped_doc "$P-vendored-spelling-pass" 'See `.claude/target.md#first-part`.' "$S" pass
  shipped_doc "$P-vendored-spelling-fail" 'See `.claude/target.md#nope`.' "$S" fail 'no anchor "nope"'
  # paths: shipped text checks only the shipped trees; own files check every repo path
  shipped_doc "$P-shipped-path-pass" 'Run `core/target.md` or `docs/facts.lock` (consumer side).' "$S" pass
  shipped_doc "$P-shipped-tree-path-fail" 'Run `tooling/gone.sh` now.' "$S" fail 'path does not exist'
  shipped_doc "$P-shipped-consumer-path-pass" 'The consumer keeps `docs/facts.lock` and `scripts/gone.sh`.' "$S" pass
  # shipped text must not name a file/dir that exists in this repo's docs/; a consumer-only docs/ path stays free
  shipped_doc "$P-shipped-docs-existing-fail" 'See `docs/note.md` for why.' "$S" fail "must not reference this repository's docs/"
  shipped_doc "$P-shipped-docs-bare-fail" 'The reason (docs/note.md) is long.' "$S" fail 'core/case.md:1'
  shipped_doc "$P-shipped-docs-bare-dir-pass" 'See `docs/` for why.' "$S" pass
  shipped_doc "$P-shipped-docs-fragment-fail" 'See docs/note.md#x here.' "$S" fail "must not reference this repository's docs/"
  shipped_doc "$P-shipped-docs-consumer-pass" 'The lock is docs/facts.lock and docs/assets/a.png on the consumer side.' "$S" pass
  shipped_doc "$P-shipped-docs-assets-convention-pass" 'A conventional place such as `docs/assets/` or docs/assets/a.png.' "$S" pass
  shipped_doc "$P-shipped-docs-allow-pass" 'See docs/note.md for why. <!-- check-references: allow -->' "$S" pass
  shipped_doc "$P-shipped-docs-nested-pass" 'Lands in stack/docs/note.md or docs-translated/ru/docs/note.md.' "$S" pass
  own_doc "$P-own-docs-existing-pass" 'See `docs/note.md`.' "$S" pass
  own_doc "$P-own-path-pass" 'Run `scripts/real.sh` now.' "$S" pass
  own_doc "$P-own-path-fail" 'Run `scripts/gone.sh` now.' "$S" fail 'path does not exist'
  own_doc "$P-own-docs-path-fail" 'See `docs/gone.md`.' "$S" fail 'path does not exist'
  # a same-file reference right after "(" is still checked (the most common form in prose)
  shipped_doc "$P-paren-anchor-fail" "$(printf '<!-- id: here -->\n## 1. Here\n\nsee (#nope) above\n')" "$S" fail 'no anchor "nope"'
  shipped_doc "$P-paren-anchor-pass" "$(printf '<!-- id: here -->\n## 1. Here\n\nsee (#here) above\n')" "$S" pass
  # a markdown fragment link [t](#frag) is a renderer anchor, not ours
  shipped_doc "$P-fragment-link-pass" "$(printf '## 1. Here\n\nsee [t](#whatever) above\n')" "$S" pass
  # own files: every .claude/ path is checked, shipped text keeps the consumer-side exemption
  own_doc "$P-own-claude-path-fail" 'See `.claude/gone-file.md`.' "$S" fail 'path does not exist'
  shipped_doc "$P-shipped-claude-consumer-path-pass" 'The consumer keeps `.claude/gone-file.md`.' "$S" pass
  D_REPO="$(new_repo "$P-own-claude-existing-pass")"
  : > "$D_REPO/.claude/project_params.md"
  printf '%s\n' 'See `.claude/project_params.md`.' > "$D_REPO/README.md"
  run_case "$P-own-claude-existing-pass" "$D_REPO" "$S" pass
  # a rule-tag bullet defines its tag only under stack/modules; elsewhere it is a section-number reference
  shipped_doc "$P-rule-tag-elsewhere-fail" '* §6 document set of record' "$S" fail 'section-number reference'
  D_REPO="$(new_repo "$P-rule-tag-modules-pass")"
  mkdir -p "$D_REPO/stack/modules"
  printf '%s\n' '* §6 a rule of the modules layer' > "$D_REPO/stack/modules/x.md"
  run_case "$P-rule-tag-modules-pass" "$D_REPO" "$S" pass
  # a git-ignored directory-only rule covers a path that does not exist on disk
  D_REPO="$(new_repo "$P-ignored-dir-pass")"
  git -C "$D_REPO" init -q
  printf '/tests/.markers/\n' > "$D_REPO/.gitignore"
  printf '%s\n' 'Markers go to `tests/.markers/`.' > "$D_REPO/README.md"
  run_case "$P-ignored-dir-pass" "$D_REPO" "$S" pass
  own_doc "$P-unignored-dir-fail" 'Markers go to `tests/.markers/`.' "$S" fail 'path does not exist'
  # relative markdown link
  shipped_doc "$P-link-pass" 'See [t](target.md).' "$S" pass
  shipped_doc "$P-link-missing-fail" 'See [t](gone.md).' "$S" fail 'link target does not exist'
  # a link into docs/ keeps its renderer-made fragment (docs/ is not anchored)
  own_doc "$P-docs-fragment-pass" 'See docs/note.md#any-heading-slug.' "$S" pass
  # fenced code is an example, never a live reference
  shipped_doc "$P-fence-pass" "$(printf '```\ncore/target.md §9 and `scripts/gone.sh` and gone.md#x\n```\n')" "$S" pass
  # shipped non-markdown files (.cjs/.js/.sh/.yml under core/, stack/, tooling/): ONLY the docs/ rule applies
  shipped_file "$P-nonmd-cjs-docs-existing-fail" tooling/x.cjs "$(printf '// header\n// see docs/note.md for why\n')" "$S" fail 'tooling/x.cjs:2'
  shipped_file "$P-nonmd-js-docs-existing-fail" tooling/x.js '// see `docs/note.md`' "$S" fail "must not reference this repository's docs/"
  shipped_file "$P-nonmd-sh-docs-existing-fail" core/x.sh '# see docs/note.md for why' "$S" fail "must not reference this repository's docs/"
  shipped_file "$P-nonmd-yml-docs-existing-fail" stack/java/ci/x.yml '# docs/note.md, "The layer seam"' "$S" fail 'stack/java/ci/x.yml:1'
  shipped_file "$P-nonmd-docs-consumer-pass" tooling/x.cjs '// the lock is docs/facts.lock on the consumer side' "$S" pass
  # the consumer-convention exemption must hold in the non-markdown scan as well, with the files really present
  shipped_file "$P-nonmd-docs-lock-existing-pass" tooling/x.cjs '// the lock is docs/facts.lock on the consumer side' "$S" pass
  shipped_file "$P-nonmd-docs-assets-existing-pass" tooling/x.cjs '// assets live in docs/assets/a.png on the consumer side' "$S" pass
  shipped_file "$P-nonmd-docs-nonexempt-existing-fail" tooling/x.cjs '// see docs/note.md and docs/facts.lock' "$S" fail 'docs/note.md'
  shipped_file "$P-nonmd-docs-allow-pass" tooling/x.cjs '// see docs/note.md <!-- check-references: allow -->' "$S" pass
  shipped_file "$P-nonmd-docs-nested-pass" stack/docs/tooling/x.cjs '// lands in stack/docs/note.md' "$S" pass
  shipped_file "$P-nonmd-own-tier-pass" scripts/x.cjs '// see docs/note.md for why' "$S" pass
  shipped_file "$P-nonmd-json-docs-existing-fail" tooling/x.json '{"description": "see docs/note.md for why"}' "$S" fail "tooling/x.json:1"
  shipped_file "$P-nonmd-json-docs-nested-fail" stack/java/x.json "$(printf '{
  "description": "see docs/note.md for why"
}')" "$S" fail "stack/java/x.json:2"
  shipped_file "$P-nonmd-json-docs-consumer-pass" stack/docs/templates/x.json '{"lockPath": "docs/facts.lock"}' "$S" pass
  shipped_file "$P-nonmd-json-own-tier-pass" scripts/x.json '{"see": "docs/note.md"}' "$S" pass
  shipped_file "$P-nonmd-other-ext-pass" tooling/x.toml 'see = "docs/note.md"' "$S" pass
  shipped_file "$P-nonmd-no-anchor-rules-pass" tooling/x.cjs "$(printf '// see core/target.md#nope and §2 and #elsewhere\n// run tooling/gone.sh\n')" "$S" pass
  # a docs/ path wrapped across two lines is joined (comment prefix and indent of the 2nd line stripped) and tested; the first line is named
  shipped_file "$P-wrapped-cjs-fail" tooling/x.cjs "$(printf '// see docs/n
//   ote.md for why
')" "$S" fail 'tooling/x.cjs:1'
  shipped_file "$P-wrapped-sh-fail" core/x.sh "$(printf 'echo hi
# see docs/no
# te.md for why
')" "$S" fail 'core/x.sh:2'
  shipped_file "$P-wrapped-yml-fail" stack/java/ci/x.yml "$(printf '  # see docs/
  # note.md for why
')" "$S" fail 'stack/java/ci/x.yml:1'
  shipped_file "$P-wrapped-block-comment-fail" tooling/x.cjs "$(printf '/* see docs/no
 * te.md */
')" "$S" fail 'tooling/x.cjs:1'
  shipped_doc "$P-wrapped-md-fail" "$(printf 'The reason is in docs/no
te.md and is long.
')" "$S" fail 'core/case.md:1'
  shipped_doc "$P-wrapped-md-bullet-fail" "$(printf '* The reason is in docs/no
* te.md
')" "$S" fail 'core/case.md:1'
  shipped_file "$P-wrapped-consumer-pass" tooling/x.cjs "$(printf '// the lock is docs/facts.
// lock on the consumer side
')" "$S" pass
  shipped_doc "$P-wrapped-consumer-md-pass" "$(printf 'the lock is docs/facts.
lock on the consumer side
')" "$S" pass
  shipped_file "$P-wrapped-prose-pass" tooling/x.cjs "$(printf '// everything under docs/
// is a consumer concern
')" "$S" pass
  shipped_doc "$P-wrapped-prose-md-pass" "$(printf 'everything under docs/
is a consumer concern
')" "$S" pass
  shipped_doc "$P-wrapped-bare-dots-md-pass" "$(printf 'Output goes under docs/
... and so on.
')" "$S" pass
  shipped_doc "$P-wrapped-bare-hash-md-pass" "$(printf 'Output goes under docs/
#1 priority
')" "$S" pass
  shipped_file "$P-wrapped-bare-dots-cjs-pass" tooling/x.cjs "$(printf '// writes to docs/
// ... and so on
')" "$S" pass
  shipped_file "$P-wrapped-bare-hash-cjs-pass" tooling/x.cjs "$(printf '// writes to docs/
// #1 priority
')" "$S" pass
  shipped_file "$P-wrapped-bare-dot-sh-pass" core/x.sh "$(printf '# writes to docs/
# . is the cwd
')" "$S" pass
  shipped_file "$P-wrapped-allow-first-pass" tooling/x.cjs "$(printf '// see docs/n <!-- check-references: allow -->
// ote.md for why
')" "$S" pass
  shipped_file "$P-wrapped-allow-second-pass" tooling/x.cjs "$(printf '// see docs/n
// ote.md <!-- check-references: allow -->
')" "$S" pass
  shipped_doc "$P-wrapped-fence-pass" "$(printf '```
see docs/n
ote.md
```
')" "$S" pass
  shipped_file "$P-wrapped-own-tier-pass" scripts/x.cjs "$(printf '// see docs/n
// ote.md
')" "$S" pass
  own_doc "$P-wrapped-own-doc-pass" "$(printf 'see docs/n
ote.md
')" "$S" pass
  # a finding names file:line
  shipped_doc "$P-names-file-line-fail" "$(printf 'fine\nSee core/target.md#nope.\n')" "$S" fail 'core/case.md:2'
}

run_table "$CHECK" real

# --- mutation: a fault injected into a COPY of the script must be seen ------
# Each mutant breaks one piece of the resolver; the named failing case must
# then pass the copy (i.e. the table above would turn red against it).
# mutant <name> <sed-program> <doc-content> <repo-file: core/case.md|README.md>
mutant() {
  M_NAME="$1"; M_SED="$2"; M_DOC="$3"; M_FILE="$4"; M_GIT="${5:-}"
  M_SCRIPT="$WORK_DIR/mutant-$M_NAME.cjs"
  case "$M_SED" in
    # "lit:FROM=>TO": a literal (no regex) replacement, for patterns sed would have to escape heavily
    lit:*) node -e 'const fs=require("fs");const [f,t]=process.argv[2].slice(4).split("=>");fs.writeFileSync(process.argv[3],fs.readFileSync(process.argv[1],"utf8").split(f).join(t))' "$CHECK" "$M_SED" "$M_SCRIPT" ;;
    *) sed "$M_SED" "$CHECK" > "$M_SCRIPT" ;;
  esac
  if cmp -s "$CHECK" "$M_SCRIPT"; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [mutation-$M_NAME]: the injected fault did not change the script (pattern drifted); update the sed in this test"
    return 0
  fi
  M_REPO="$(new_repo "mutant-$M_NAME")"
  printf '%s\n' "$M_DOC" > "$M_REPO/$M_FILE"
  if [ -n "$M_GIT" ]; then
    git -C "$M_REPO" init -q
    printf '/tests/.markers/\n' > "$M_REPO/.gitignore"
  fi
  set +e
  node "$M_SCRIPT" --repo "$M_REPO" > /dev/null 2>&1
  M_RC=$?
  set -e
  if [ "$M_RC" -ne 0 ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [mutation-$M_NAME]: the faulty script still rejected the broken reference, so the oracle cannot see this fault"
  fi
}

# anchor lookup always true: a missing anchor goes unseen
mutant anchor-lookup 's/anchorsOf(c).slugs.has(m\[2\])/true/' 'See core/target.md#no-such-part for details.' core/case.md
# section-number rejection disabled
mutant section-number 's/if (SECTION_RE.test(tagless))/if (false)/' 'See core/target.md §2 for details.' core/case.md
# own-file path check disabled
mutant own-path 's/if (!pathResolves(p, rel) \&\& !consumerOrLocal(p, shipped))/if (false)/' 'Run `scripts/gone.sh` now.' README.md
# duplicate detection disabled
mutant duplicate 's/if (slugs.has(slug)) {/if (false) {/' "$(printf '<!-- id: dup -->\n## 1. A\n\n<!-- id: dup -->\n## 2. B\n')" core/case.md

# existing-docs/ rejection in shipped text disabled
mutant shipped-docs 's/^    if (shipped) {$/    if (false) {/' 'See docs/note.md for why.' core/case.md

# non-markdown scan disabled: a shipped .cjs naming an existing docs/ file goes unseen
mutant nonmd-scan 's/^for (const f of scannedNonMd) scanDocsOnly(f, findings);$/;/' '// see docs/note.md for why' tooling/x.cjs

# shipped .json dropped from the non-markdown scan: a schema description naming an existing docs/ file goes unseen
mutant json-scan 's/|yml|json)/|yml)/' '{"description": "see docs/note.md for why"}' tooling/x.json

# wrapped-path join disabled in both scanners: a docs/ path split over two lines goes unseen
mutant wrapped-join-nonmd 's/^    const wrapped = wrappedDocsRef(readLines(rel), idx);$/    const wrapped = null;/' "$(printf '// see docs/n
// ote.md
')" tooling/x.cjs
mutant wrapped-join-md 's/^      const wrapped = wrappedDocsRef(lines, idx);$/      const wrapped = null;/' "$(printf 'see docs/n
ote.md
')" core/case.md

# heading-name rejection disabled
mutant heading-name 's/while ((m = HEADING_NAME_RE.exec(line))) {/while (false) {/' 'See core/target.md "First" part.' core/case.md

# same-file anchor after "(" skipped again (old lookbehind)
mutant paren-lookbehind 'lit:(?<![\w/#&.)-])(?<!\]\()#(=>(?<![\w/#&(.)-])#(' "$(printf '<!-- id: here -->\n## 1. Here\n\nsee (#nope) above\n')" core/case.md
# consumer-side .claude/ exemption applied to own files too
mutant own-claude 'lit:if (shipped && p.startsWith(=>if (p.startsWith(' 'See `.claude/gone-file.md`.' README.md
# rule-tag exemption applied everywhere
mutant rule-tag-everywhere "lit:rel.startsWith('stack/modules/') ? line.replace(RULE_TAG_RUN, '\$1') : line=>line.replace(RULE_TAG_RUN, '\$1')" '* §6 document set of record' core/case.md
# directory-only gitignore rule not matched without the trailing slash: the ignored path then reads as
# missing, so here the faulty copy must REJECT a reference the real script accepts
node -e 'const fs=require("fs");fs.writeFileSync(process.argv[2],fs.readFileSync(process.argv[1],"utf8").split("[p, p + \x27/\x27].some").join("[p].some").split("asked.push(p, p + \x27/\x27)").join("asked.push(p)"))' "$CHECK" "$WORK_DIR/mutant-ignore-dir.cjs"
if cmp -s "$CHECK" "$WORK_DIR/mutant-ignore-dir.cjs"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [mutation-ignore-dir]: the injected fault did not change the script (pattern drifted); update the node replacement in this test"
else
  M_REPO="$(new_repo mutant-ignore-dir)"
  git -C "$M_REPO" init -q
  printf '/tests/.markers/\n' > "$M_REPO/.gitignore"
  printf '%s\n' 'Markers go to `tests/.markers/`.' > "$M_REPO/README.md"
  set +e
  node "$WORK_DIR/mutant-ignore-dir.cjs" --repo "$M_REPO" > /dev/null 2>&1
  M_RC=$?
  set -e
  if [ "$M_RC" -eq 0 ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [mutation-ignore-dir]: the faulty script still accepted an ignored directory, so the oracle cannot see this fault"
  fi
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT check-references case(s) failed" >&2
  exit 1
fi

echo "OK: all check-references.cjs table-driven cases passed (file#anchor and same-file anchor resolve + missing file/anchor caught + duplicate/malformed anchor and anchor-not-above-heading caught + rule-tag bullet anchor + section-number and heading-name references rejected and per-line allow marker honoured + vendored spelling mapped + shipped-text consumer paths ignored while shipped-tree and own-file paths checked + link and docs fragment + fenced code skipped + file:line named + shipped text may not name an existing docs/ path (consumer-only docs/ paths free) + shipped .cjs/.js/.sh/.yml/.json files obey only the docs/ rule + a docs/ path wrapped across two lines caught in markdown and non-markdown (consumer-only, prose, fenced and allow-marked pairs pass) + thirteen resolver faults injected and caught)"
