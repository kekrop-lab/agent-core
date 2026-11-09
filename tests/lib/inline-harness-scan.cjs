// tests/lib/inline-harness-scan.cjs — SCR-15 / SCR-16: the static class check for inline Node harnesses.
// A tests/*.test.sh may carry Node code inline: a heredoc fed to `node -` / `node`, a `node -e '...'` string, or a
// module the test writes (`cat > "$RUNNER" <<'EOF'`) and then runs. When that code is async, a promise that never
// settles or an early return makes Node exit 0 without the summary, so the test must arm tests/lib/case-guard.cjs:
// the harness requires it through $CASE_GUARD (an absolute path the test exports) and calls reached() at its
// summary. This scanner finds every async inline harness and reports the ones that do not.
//
// Library : scanText(src) -> { exportsGuard, harnesses: [{ line, shape, async, guarded }] }
// CLI     : node tests/lib/inline-harness-scan.cjs <file...>   prints "<file>:<line>: <reason>" per violation
// Exit    : 0 when nothing is reported, 1 otherwise (2 on a usage error).
// A call or a require inside a comment never counts; a harness whose async constructs all sit in comments is
// synchronous and needs no guard.

'use strict';
const fs = require('fs');
const path = require('path');

// Files whose async-looking inline code is not a harness the test relies on, or whose shell already demands the
// harness's own summary line (so a harness that stops early is red without the guard). Keyed by basename.
const EXEMPT = {
  'check-contract-coverage.test.sh': 'its heredocs are fixture sources the script under test scans, never harnesses it runs',
  'hook-child-timeouts.test.sh': 'its heredocs are fixture sources the scanner under test reads, never harnesses it runs',
  'inline-harness-guard.test.sh': 'its heredoc-looking lines are fixture text inside shell strings, fed to this scanner as input',
  'mcp-gitlab-call-journal.test.sh': 'the shell greps the harnesses\' own summary lines (UNIT-HARNESS-ALL-PASS, INTEGRATION-HARNESS-ALL-PASS)',
  'mcp-gitlab-branch-naming-config.test.sh': 'the shell requires the SCENARIO-<x>-OK summary line of every scenario',
  'mcp-gitlab-prerelease-names.test.sh': 'the shell requires the SCENARIO-<x>-OK summary line of every scenario',
};

const ASYNC = /\bawait\b|new\s+Promise\b|\basync\b|\.then\(/;
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/;

// True when a body has an async construct in code: not on a comment line, not after a trailing comment, and not
// inside a string literal (a keyword list such as new Set(["await"]) is data, not an await).
function hasAsync(body) {
  return body.split('\n').some((l) => {
    if (COMMENT_LINE.test(l)) return false;
    const code = l.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\\n]|\\.)*`/g, '""').replace(/\/\/.*$/, '');
    return ASYNC.test(code);
  });
}

function codeLines(body) {
  return body.split('\n').filter((l) => !COMMENT_LINE.test(l));
}

function isGuarded(body) {
  const code = codeLines(body);
  return code.some((l) => /require\(\s*process\.env\.CASE_GUARD\s*\)/.test(l)) && code.some((l) => /\.reached\(\s*\)/.test(l));
}

function scanText(src) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const harnesses = [];
  const exportsGuard = lines.some((l) => /^\s*export\s+CASE_GUARD=/.test(l));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (COMMENT_LINE.test(line) || /^\s*#/.test(line)) continue;
    const h = line.match(/<<-?\s*(['"]?)(\w+)\1/);
    if (h) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== h[2]) j++;
      // The heredoc is written to a file in any redirection order (cat > T <<X, cat <<X > T, tee T <<X). It is a
      // harness when a later line runs that same target with node; the target's NAME is never the test.
      const tm = line.match(/^\s*cat\s*>\s*("[^"]*"|'[^']*'|[^\s<]+)/) || line.match(/^\s*cat\s*<<-?\s*['"]?\w+['"]?\s*>\s*("[^"]*"|'[^']*'|\S+)/) || line.match(/^\s*tee\s+("[^"]*"|'[^']*'|[^\s<]+)\s*<</);
      const tgt = tm ? tm[1].replace(/["']/g, '') : '';
      const isModule = tgt !== '' && lines.slice(j + 1).some((l) => !COMMENT_LINE.test(l) && !/^\s*#/.test(l) && /(^|[\s;&|(])node\b/.test(l) && l.replace(/["']/g, '').includes(tgt));
      // `node - <<'JS'` / `node <<'JS'`: the heredoc itself is the script on stdin.
      const isStdin = /(^|[\s;&|(])node\b[^<|;&]*<</.test(line);
      if (isModule || isStdin) {
        const body = lines.slice(i + 1, j).join('\n');
        harnesses.push({ line: i + 1, shape: isStdin ? 'heredoc' : 'generated-module', async: hasAsync(body), guarded: isGuarded(body) });
      }
      i = j;
      continue;
    }
    if (/\bnode\s+(-e|--eval)\b/.test(line)) {
      // A `node -e '...'` string runs to the closing single quote, possibly many lines further down.
      let j = i;
      let acc = line;
      if ((acc.match(/'/g) || []).length % 2 === 1) {
        while (++j < lines.length) {
          acc += '\n' + lines[j];
          if ((acc.match(/'/g) || []).length % 2 === 0) break;
        }
      }
      harnesses.push({ line: i + 1, shape: 'node-e', async: hasAsync(acc), guarded: isGuarded(acc) });
      i = j;
    }
  }
  return { exportsGuard, harnesses };
}

// The violations of one file: every async inline harness without the guard, and a guarded one in a file that
// never exports $CASE_GUARD (its require would read undefined).
function violations(file, src) {
  const base = path.basename(file);
  if (EXEMPT[base]) return [];
  const { exportsGuard, harnesses } = scanText(src);
  const out = [];
  for (const hz of harnesses) {
    if (!hz.async) continue;
    if (!hz.guarded) out.push(`${file}:${hz.line}: async ${hz.shape} harness does not require $CASE_GUARD and call reached() at its summary`);
    else if (!exportsGuard) out.push(`${file}:${hz.line}: ${hz.shape} harness requires $CASE_GUARD but the test never exports it`);
  }
  return out;
}

module.exports = { scanText, violations, EXEMPT };

if (require.main === module) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    process.stderr.write('usage: node tests/lib/inline-harness-scan.cjs <file...>\n');
    process.exit(2);
  }
  let bad = 0;
  for (const f of files) {
    for (const v of violations(f, fs.readFileSync(f, 'utf8'))) {
      process.stdout.write(v + '\n');
      bad++;
    }
  }
  process.exit(bad === 0 ? 0 : 1);
}
