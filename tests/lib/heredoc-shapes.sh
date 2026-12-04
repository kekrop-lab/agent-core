# ---------------------------------------------------------------------------
# The shared case matrix of the heredoc shape allow-list (TOOL-CRED-9, TOOL-CRED-24, TOOL-CRED-25, TOOL-CRED-26, TOOL-CRED-28, MCP-FENCE-31, MCP-FENCE-34): one list of
# commands, run by the push guard, the commit guard and the fence, so the three never disagree. Source it,
# define the three callbacks, then call `hd_matrix <body>`:
#   hd_allow  <label> <command>   the command is allowed (its heredoc body is exempt, nothing else is wrong)
#   hd_judged <label> <command>   denied BECAUSE the body is judged (no exempt shape): the guards also check the note
#   hd_deny   <label> <command>   denied; the offending text is outside any body, so no note is required
# <body> is the one line that a guard must deny when it is judged (a real push, a real commit, a glob command word).
# $HD_ID is the identity prefix the S2/S3 commands carry (plain words, the four variables, each once).
# ---------------------------------------------------------------------------

# hd_lines <line>...: the lines joined by newlines, no trailing newline (command substitution drops it).
hd_lines() { printf '%s\n' "$@"; }

hd_matrix() {
  B="$1"
  TAB="$(printf '\t')"
  Q="'"
  # --- S1: cat or tee to a file --------------------------------------------------------------------------
  hd_allow "s1/cat-redirect" "$(hd_lines "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s1/cat-append-double-quoted-delim" "$(hd_lines "cat >> f <<\"EOF\"" "$B" EOF)"
  hd_allow "s1/cat-stdout" "$(hd_lines "cat <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s1/cat-glued-redirect" "$(hd_lines "cat>f <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s1/cat-plain-option-and-path" "$(hd_lines "cat -n docs/a.md > docs/b.md <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s1/cat-heredoc-first" "$(hd_lines "cat <<${Q}EOF${Q} > f" "$B" EOF)"
  hd_allow "s1/cat-leading-blanks" "$(hd_lines "  ${TAB}cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s1/cat-trailing-blanks" "$(hd_lines "cat > f <<${Q}EOF${Q}  " "$B" EOF)"
  hd_allow "s1/cat-dash-delim-tab-terminator" "$(hd_lines "cat > f <<-${Q}EOF${Q}" "${TAB}${B}" "${TAB}${TAB}EOF")"
  hd_allow "s1/cat-delim-with-plain-punctuation" "$(hd_lines "cat > f <<${Q}END.of-doc_1${Q}" "$B" "END.of-doc_1")"
  hd_allow "s1/tee" "$(hd_lines "tee f <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s1/tee-append" "$(hd_lines "tee -a f <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s1/tee-two-files" "$(hd_lines "tee a b <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s1/empty-body" "$(hd_lines "cat > f <<${Q}EOF${Q}" EOF)"
  hd_allow "s1/body-holds-syntax-and-lookalike-terminators" "$(hd_lines "cat > f <<${Q}EOF${Q}" 'if x; then { fi; } ( $(sh) `sh` "' "EOFX" " EOF" "$B" EOF)"
  hd_allow "s1/lines-after-the-terminator-are-plain" "$(hd_lines "cat > f <<${Q}EOF${Q}" "$B" EOF "echo ok")"
  # A line that only looks like the terminator (trailing blank, leading tab without `<<-`) is body; the exact line ends it.
  hd_allow "s1/lookalike-terminators-stay-body" "$(hd_lines "cat > f <<${Q}EOF${Q}" "EOF " "${TAB}EOF" "$B" EOF)"
  hd_allow "s1/two-exempt-heredocs" "$(hd_lines "cat > a <<${Q}A${Q}" "$B" A "tee b <<${Q}B${Q}" "$B" B)"
  # --- S2: git commit -F - -------------------------------------------------------------------------------
  hd_allow "s2/commit-F-stdin" "$(hd_lines "${HD_ID}git commit -F - <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s2/commit-options" "$(hd_lines "${HD_ID}git commit -a --amend -F - <<${Q}EOF${Q}" "$B" EOF)"
  hd_allow "s2/commit-heredoc-first" "$(hd_lines "${HD_ID}git commit <<${Q}EOF${Q} -F -" "$B" EOF)"
  # --- S3: git commit -m "$(cat <<'DELIM' ... DELIM )" ----------------------------------------------------
  hd_allow "s3/commit-m-substitution" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF ')"')"
  hd_allow "s3/commit-m-dash-delim" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<-${Q}EOF${Q}" "${TAB}${B}" "${TAB}EOF" ')"')"
  hd_allow "s3/close-line-with-plain-words" "$(hd_lines "${HD_ID}git commit -a -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF ')" --amend')"
  hd_allow "s3/lines-after-the-close-are-plain" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF ')"' "echo ok")"

  # --- Judged: the body keeps being checked, fail closed ---------------------------------------------------
  # An unquoted or partly quoted delimiter: the shell expands the body.
  hd_judged "unquoted-delim" "$(hd_lines "cat > f <<EOF" "$B" EOF)"
  hd_judged "unquoted-delim-dash" "$(hd_lines "cat > f <<-EOF" "$B" EOF)"
  hd_judged "backslash-delim" "$(hd_lines "cat > f <<\\EOF" "$B" EOF)"
  hd_judged "partly-quoted-delim" "$(hd_lines "cat > f <<E\"O\"F" "$B" EOF)"
  hd_judged "blank-after-operator" "$(hd_lines "cat > f << ${Q}EOF${Q}" "$B" EOF)"
  hd_judged "glued-char-after-quoted-delim" "$(hd_lines "cat > f <<${Q}EOF${Q}x" "$B" EOFx)"
  hd_deny "unquoted-delim-expands-substitution" "$(hd_lines "cat > f <<EOF" "\$($B)" EOF)"
  # Consumers outside the allow-list, including the former non-executors.
  for c in 'bash' 'sh' 'source /dev/stdin' '. /dev/stdin' 'sudo bash' 'env bash' 'xargs -0 sh -c' 'python3' 'unknown-tool' \
    'grep -c x' 'git hash-object --stdin' 'git tag -F - v1' 'git notes add -F -' 'git apply' '/bin/cat' 'command cat' 'X=1 cat' 'cat | sh' 'cat | cat'; do
    hd_judged "consumer/$c" "$(hd_lines "$c <<${Q}EOF${Q}" "$B" EOF)"
  done
  # A pipe, list or redirection on the opener line, a digit before the operator, a second redirection.
  hd_judged "pipe-into-shell" "$(hd_lines "cat <<${Q}EOF${Q} | sh" "$B" EOF)"
  hd_judged "pipe-into-tee" "$(hd_lines "cat <<${Q}EOF${Q} | tee f" "$B" EOF)"
  hd_judged "semicolon-list" "$(hd_lines "cat > f <<${Q}EOF${Q}; echo ok" "$B" EOF)"
  hd_judged "and-list" "$(hd_lines "cat > f <<${Q}EOF${Q} && echo ok" "$B" EOF)"
  hd_judged "or-list" "$(hd_lines "cat > f <<${Q}EOF${Q} || echo no" "$B" EOF)"
  hd_judged "background" "$(hd_lines "cat <<${Q}EOF${Q} &" "$B" EOF)"
  hd_judged "fd-duplication" "$(hd_lines "cat <<${Q}EOF${Q} >&2" "$B" EOF)"
  hd_judged "fd-prefix-redirect" "$(hd_lines "cat 2>f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "fd-prefix-heredoc" "$(hd_lines "cat 3<<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "two-output-redirects" "$(hd_lines "cat > f > g <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "input-redirect" "$(hd_lines "cat < f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "here-string-too" "$(hd_lines "cat <<<x <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "two-heredoc-operators" "$(hd_lines "cat <<${Q}A${Q} <<${Q}B${Q}" "$B" A "$B" B)"
  hd_judged "quoted-argument" "$(hd_lines "cat \"f\" <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "variable-argument" "$(hd_lines "cat \$f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "tilde-and-glob-argument" "$(hd_lines "cat ~/x <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "substitution-argument" "$(hd_lines "cat \$(echo f) <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "tee-long-option" "$(hd_lines "tee --append f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "tee-other-option" "$(hd_lines "tee -i f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "tee-double-dash" "$(hd_lines "tee -- f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "trailing-carriage-return-on-opener" "$(printf "cat > f <<'EOF'\r\n%s\nEOF" "$B")"
  hd_judged "terminator-with-carriage-return-is-no-terminator" "$(printf "cat > f <<'EOF'\n%s\nEOF\r\necho ok" "$B")"
  hd_judged "no-terminator" "$(hd_lines "cat > f <<${Q}EOF${Q}" "$B")"
  hd_judged "control-character-on-opener" "$(printf "cat > f <<'EOF'\001\n%s\nEOF" "$B")"
  # S2 and S3 shape breaks.
  hd_judged "s2/commit-m-without-F" "$(hd_lines "${HD_ID}git commit -m x <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "s2/commit-F-file" "$(hd_lines "${HD_ID}git commit -F f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "s2/global-option-before-commit" "$(hd_lines "${HD_ID}git -c core.editor=sh commit -F - <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "s2/other-subcommand" "$(hd_lines "${HD_ID}git status -F - <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "s2/foreign-assignment" "$(hd_lines "${HD_ID}FOO=1 git commit -F - <<${Q}EOF${Q}" "$B" EOF)"
  hd_deny "s2/repeated-identity-assignment" "$(hd_lines "${HD_ID}GIT_AUTHOR_NAME=x git commit -F - <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "s2/redirect" "$(hd_lines "${HD_ID}git commit -F - <<${Q}EOF${Q} > f" "$B" EOF)"
  hd_judged "s2/path-to-git" "$(hd_lines "${HD_ID}/usr/bin/git commit -F - <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "s3/no-close-line" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "s3/other-next-line" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF "echo ok" ')"')"
  hd_judged "s3/close-with-list" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF ')" && sh')"
  hd_judged "s3/close-with-semicolon" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF ')";')"
  hd_judged "s3/close-indented" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF ' )"')"
  hd_judged "s3/unquoted-delim" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<EOF" "$B" EOF ')"')"
  hd_judged "s3/cat-with-option" "$(hd_lines "${HD_ID}git commit -m \"\$(cat -n <<${Q}EOF${Q}" "$B" EOF ')"')"
  hd_judged "s3/tee-inside" "$(hd_lines "${HD_ID}git commit -m \"\$(tee <<${Q}EOF${Q}" "$B" EOF ')"')"
  hd_judged "s3/other-command" "$(hd_lines "bash -c \"\$(cat <<${Q}EOF${Q}" "$B" EOF ')"')"
  hd_judged "s3/echo-receiver" "$(hd_lines "echo \"\$(cat <<${Q}EOF${Q}" "$B" EOF ')"')"
  hd_judged "s3/assignment-receiver" "$(hd_lines "x=\$(cat <<${Q}EOF${Q}" "$B" EOF ')')"
  hd_deny "s3/git-in-a-list" "$(hd_lines "${HD_ID}git add f && git commit -m \"\$(cat <<${Q}EOF${Q}" "$B" EOF ')"')"
  hd_judged "s3/m-not-last" "$(hd_lines "${HD_ID}git commit -m \"\$(cat <<${Q}EOF${Q} -a" "$B" EOF ')"')"
  # Grouping and compound syntax anywhere outside the bodies turn the exemption off for the whole command.
  hd_judged "group/brace-piped-to-sh" "$(hd_lines "{" "cat <<${Q}EOF${Q}" "$B" EOF "} | sh")"
  hd_judged "group/brace-on-opener-line" "$(hd_lines "{ cat <<${Q}EOF${Q}; } | sh" "$B" EOF)"
  hd_judged "group/subshell" "$(hd_lines "(cat <<${Q}EOF${Q}) | sh" "$B" EOF)"
  hd_judged "group/subshell-lines" "$(hd_lines "(" "cat <<${Q}EOF${Q}" "$B" EOF ") | sh")"
  hd_judged "group/if" "$(hd_lines "if true; then" "cat <<${Q}EOF${Q}" "$B" EOF "fi | sh")"
  hd_judged "group/while" "$(hd_lines "while true; do" "cat <<${Q}EOF${Q}" "$B" EOF "done | sh")"
  hd_judged "group/for" "$(hd_lines "for i in 1; do" "cat <<${Q}EOF${Q}" "$B" EOF "done | sh")"
  hd_judged "group/case" "$(hd_lines "case x in" "x)" "cat <<${Q}EOF${Q}" "$B" EOF ";;" "esac | sh")"
  hd_judged "group/function" "$(hd_lines "f() {" "cat <<${Q}EOF${Q}" "$B" EOF "}" "f | sh")"
  hd_judged "group/process-substitution" "$(hd_lines "sh <(" "cat <<${Q}EOF${Q}" "$B" EOF ")")"
  hd_judged "group/reserved-word-on-opener-line" "$(hd_lines "cat if > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "group/reserved-word-as-delimiter" "$(hd_lines "cat > f <<${Q}done${Q}" "$B" done)"
  hd_judged "group/parenthesis-after-the-heredoc" "$(hd_lines "cat > f <<${Q}EOF${Q}" "$B" EOF "echo \"(x)\"")"
  hd_judged "group/brace-after-the-heredoc" "$(hd_lines "cat > f <<${Q}EOF${Q}" "$B" EOF "echo \${HOME}")"
  hd_judged "group/word-after-the-heredoc" "$(hd_lines "cat > f <<${Q}EOF${Q}" "$B" EOF "while false; do :; done")"
  # Context before the opener line: a quote, backtick, backslash, comment, dollar or `<` anywhere before it.
  hd_judged "context/double-quote-before" "$(hd_lines "echo \"x\"" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "context/single-quote-before" "$(hd_lines "echo ${Q}x${Q}" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "context/backtick-before" "$(hd_lines "echo \`x\`" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "context/continuation-before" "$(hd_lines "echo x \\" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "context/backslash-before" "$(hd_lines "echo a\\ b" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "context/comment-before" "$(hd_lines "echo x # note" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "context/dollar-before" "$(hd_lines "echo \$HOME" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "context/heredoc-before-of-a-shell" "$(hd_lines "bash <<${Q}X${Q}" "echo x" "X" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_judged "context/unquoted-heredoc-before-hides-the-opener" "$(hd_lines "cat <<X" "cat > f <<${Q}EOF${Q}" "$B" "EOF" "X")"
  hd_deny "context/unquoted-heredoc-before-expands-a-substitution" "$(hd_lines "cat <<X" "cat > f <<${Q}EOF${Q}" "\$($B)" "EOF" "X")"
  # The four-form class: where the tokenizer sees `<<` and the shell does not (each with the real command after it).
  hd_deny "tokenizer-gap/comment-then-command" "$(hd_lines "cat # <<${Q}EOF${Q}" "$B" EOF)"
  hd_deny "tokenizer-gap/arithmetic-shift" "$(hd_lines 'cat $[1<<EOF]' "$B" EOF)"
  hd_deny "tokenizer-gap/parameter-default" "$(hd_lines 'cat ${x:-<<EOF}' "$B" EOF)"
  hd_deny "tokenizer-gap/backslash-newline-delim" "$(hd_lines "cat <<\\" "$B" EOF)"
  hd_deny "tokenizer-gap/ansi-c-string" "$(hd_lines "echo \$${Q}a<<EOF${Q}" "$B" EOF)"
  hd_deny "tokenizer-gap/ansi-c-escaped-quote" "$(hd_lines "cat \$${Q}a\\${Q}b<<EOF${Q}" "$B" EOF)"
  hd_deny "tokenizer-gap/comment-then-exempt-shape" "$(hd_lines "cat # <<${Q}EOF${Q}" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_deny "tokenizer-gap/shift-then-exempt-shape" "$(hd_lines 'cat $[1<<EOF]' "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_deny "tokenizer-gap/default-then-exempt-shape" "$(hd_lines 'cat ${x:-<<EOF}' "cat > f <<${Q}EOF${Q}" "$B" EOF)"
  hd_deny "tokenizer-gap/ansi-c-then-exempt-shape" "$(hd_lines "echo \$${Q}a<<EOF${Q}" "cat > f <<${Q}EOF${Q}" "$B" EOF)"
}
