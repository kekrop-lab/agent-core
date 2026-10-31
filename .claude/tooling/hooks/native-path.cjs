// VENDORED from agent-core@v2.20.1 — do not edit here; open a task in agent-core
/*
 * native-path — the single `toNativePath()` implementation this hook family
 * shares, extracted at Task #438 rework round 2 out of
 * `tooling/hooks/commit-message-guard.cjs` (its original, already-reviewed
 * home) so that `tooling/hooks/script-allowlist-guard.cjs` can REUSE the
 * verified translation rather than re-deriving a second, independently
 * drifting copy of the same MSYS-path-form problem (the Reviewer's own
 * explicit instruction on MR !482: "This project already has the answer:
 * toNativePath() ... Reuse it; do not re-derive it").
 *
 * A LIBRARY, not a hook — no dependencies beyond Node built-ins, no I/O of
 * its own beyond the `cygpath` subprocess call below, never wired into
 * `settings.json` directly. Mirrors `shell-tokenize.cjs`'s own "factor the
 * shared piece out once a second caller needs it" precedent (#204) rather
 * than inventing a new sharing convention.
 *
 * THE PROBLEM THIS SOLVES: a Bash-tool hook payload's own `cwd` field (and,
 * on this project's own environment, `CLAUDE_PROJECT_DIR`) arrives in
 * MSYS/Git-Bash POSIX form on a win32 host — `/c/dev/...` (a drive-letter
 * mount) or `/tmp/...` (a special mount with no drive-letter prefix at all).
 * Node's own `path` module, in its win32 mode, does NOT understand that
 * notation: `path.resolve('/c/dev/...', 'tooling')` does not produce
 * `/c/dev/.../tooling` — it treats the leading `/` as "root of the current
 * drive" and glues the rest on as literal directory names, producing
 * garbage like `C:\c\dev\...\tooling`. That garbage then fails every
 * downstream `path.relative()`/prefix check against a project root that IS
 * correctly in native form, and a guard keyed on "does this path sit inside
 * `tooling/`" silently falls through to "not governed" — a silent bypass,
 * not merely a wrong answer (verified live on MR !482 rework round 2: a
 * POSIX-form `cwd` embedded directly in the hook's own stdin JSON, exactly
 * the shape a real Bash-tool payload delivers, defeated
 * `script-allowlist-guard.cjs`'s own cwd-tracking fix from round 1).
 *
 * Tries `cygpath -w` first — the REAL MSYS mount table, whatever it says,
 * which is what correctly resolves `/tmp/...` (not a drive-letter path, so
 * the regex fallback below cannot handle it at all). When `cygpath` is not
 * on `PATH` or fails for any other reason, falls back to a narrower regex
 * recognizing only the single-drive-letter shape (`/c/dev/...` ->
 * `C:/dev/...`). Still a bounded heuristic even with `cygpath`: a genuine
 * UNC path, a WSL-style `/mnt/c/...` path (a different subsystem's own
 * mount convention, not one this MSYS-only translation attempts), or any
 * shape `cygpath` itself cannot resolve and that also does not match the
 * drive-letter fallback is left unchanged and resolved (successfully or
 * not) as literal text — exactly the same bound
 * `commit-message-guard.cjs`'s own original copy of this function already
 * documented and accepted.
 *
 * A no-op off Windows (`process.platform !== 'win32'`) and for a relative
 * path (which is resolved later against an already-native cwd instead, by
 * the caller) — same no-op conditions as the original.
 */

'use strict';

const { execFileSync } = require('child_process');

const CYGPATH_TIMEOUT_MS = 5000;

/**
 * Best-effort `cygpath -w <p>` — understands the FULL MSYS mount table
 * (drive letters, AND a special mount like `/tmp`, which is not a
 * drive-letter shape at all and the fallback regex below cannot handle).
 * Returns `null`, never throws, when `cygpath` is not on `PATH` or fails for
 * any other reason — the caller falls back to the narrower heuristic.
 */
function tryCygpathW(p) {
  try {
    const out = execFileSync('cygpath', ['-w', p], {
      stdio: ['ignore', 'pipe', 'ignore'],
      // A hung cygpath must not hang the hook; a timeout throws into the catch
      // below and the caller takes the drive-letter fallback (same bound as
      // the git calls in this hook family).
      timeout: CYGPATH_TIMEOUT_MS,
    }).toString();
    const trimmed = out.replace(/\r?\n$/, '');
    return trimmed === '' ? null : trimmed;
  } catch {
    return null;
  }
}

/**
 * Translates an MSYS-style absolute path (`/c/dev/...`, or a special mount
 * like `/tmp/...`) to its native form (`C:/dev/...`) so Node's own `fs`/
 * `path` modules — which do not understand MSYS notation — can work with it
 * correctly. A no-op off Windows and for a relative path. Tries
 * `cygpath -w` first (the correct, general translation); on any failure
 * falls back to a single-drive-letter regex — still a bounded heuristic,
 * not a full MSYS path-translation layer (see the header comment).
 */
function toNativePath(p) {
  if (process.platform !== 'win32') return p;
  if (typeof p !== 'string' || !p.startsWith('/')) return p;
  const viaCygpath = tryCygpathW(p);
  if (viaCygpath !== null) return viaCygpath;
  const m = /^\/([A-Za-z])(\/.*)?$/.exec(p);
  if (!m) return p;
  return m[1].toUpperCase() + ':' + (m[2] || '/');
}

module.exports = { toNativePath };
