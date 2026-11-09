// VENDORED from agent-core@v2.24.2 — do not edit here; open a task in agent-core
/*
 * log-redact.cjs — the one secret-redaction pass every line either
 * diagnostic surface this Task (#498) adds ever writes to disk goes
 * through first: `supervisor.cjs`'s captured child stderr, and
 * `call-journal.cjs`'s per-call `reason` field. Same discipline
 * `field-notes.md` §7 already imposes on `argv` and on a `git push`
 * credential — "never let a secret reach a place another process (or a
 * future reader of a persisted file) can see it" — extended here to a
 * NEWLY persistent surface: before this Task a crashing server's stderr
 * went nowhere durable at all; capturing it to a file for the first time
 * means anything that stderr ever contained now lives on disk until this
 * module's own rotation prunes it, which is exactly why this pass exists
 * rather than being optional.
 *
 * THE MECHANISM, AND WHY IT IS PROVABLE. This process's own environment
 * (`process.env`) is the one place this server family is already known to
 * carry real credential MATERIAL in-process — `CONTRACT_CHECK_TOKEN`,
 * `GITLAB_TOKEN` and siblings the project's own scripts export inline per
 * `field-notes.md` §6/§7 (this file's own module never reads a PAT file
 * itself — `gitlab.cjs`'s `readPatFileInternal` does that, deliberately
 * un-exported, and a PAT value never touches `process.env` in this
 * server's own design). `redactSecrets()` below scans `process.env` for
 * every key that LOOKS like it holds a secret (name matching
 * `SECRET_KEY_PATTERN`) and whose value is long enough to be a real
 * credential rather than a short flag (`MIN_SECRET_LENGTH`), then removes
 * every VERBATIM occurrence of each such value from the text being
 * written, replacing it with `REDACTION_MARKER`. This is exactly what
 * Task #498's own oracle requirement asks for — "an oracle must prove that
 * a token present in the process environment does not appear in any
 * produced file" — and it is a mechanism an oracle can actually exercise:
 * set an env var shaped like a secret, make some text contain its value,
 * assert the marker appears in the output and the raw value does not.
 *
 * NOT a claim that this catches every conceivable secret shape (a token
 * embedded nowhere in `process.env` — e.g. one this process derived some
 * other way and never exported — is invisible to this scan, the same
 * honest limit `field-notes.md` §7's own argv discipline lives with:
 * neither promises to catch a leak this project's own credential-custody
 * rules were never supposed to create in the first place). It closes the
 * class Task #498 actually names.
 *
 * Longest-value-first ordering matters: if one secret's value happens to
 * be a SUBSTRING of another (unlikely, but not impossible for two
 * short-ish env values), redacting the shorter one first would leave a
 * residue of the longer one still exposed around the edges. Redacting
 * longest-first never has that failure mode.
 */

'use strict';

const REDACTION_MARKER = '[REDACTED]';
const SECRET_KEY_PATTERN = /token|secret|password|credential|private[-_]?key|\bpat\b/i;
const MIN_SECRET_LENGTH = 6;

/**
 * Returns every `process.env` (or an injected `env`, for testing) value
 * whose KEY looks secret-shaped and whose value is long enough to be worth
 * redacting — longest value first (see this module's own header for why
 * the ordering matters).
 */
function collectSecretValues(env) {
  const source = env || process.env;
  const values = [];
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (typeof value === 'string' && value.length >= MIN_SECRET_LENGTH && SECRET_KEY_PATTERN.test(key)) {
      values.push(value);
    }
  }
  return values.sort((a, b) => b.length - a.length);
}

/**
 * Removes every verbatim occurrence of every secret-shaped env value from
 * `text`, replacing each with `REDACTION_MARKER`. Never throws: a
 * non-string `text` is returned unchanged rather than raising, matching
 * this file's own callers' "logging must never take the server down"
 * requirement (they call this from inside their own already-defensive
 * try/catch, but this function does not rely on that alone).
 */
function redactSecrets(text, env) {
  if (typeof text !== 'string' || text.length === 0) return text;
  let out = text;
  try {
    for (const secret of collectSecretValues(env)) {
      if (secret && out.includes(secret)) {
        out = out.split(secret).join(REDACTION_MARKER);
      }
    }
  } catch {
    // scanning/replacing failed for some reason — fail toward NOT writing
    // the (possibly still-secret-carrying) original text at all, rather
    // than silently skipping redaction.
    return REDACTION_MARKER;
  }
  return out;
}

module.exports = {
  redactSecrets,
  collectSecretValues,
  REDACTION_MARKER,
  SECRET_KEY_PATTERN,
  MIN_SECRET_LENGTH,
};
