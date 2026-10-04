# The two ways a tooling script keeps a GitLab token off argv.
# Placeholders in angle brackets; both shapes are taken from the vendored scripts under tooling/.

# Shape 1 - config piped on stdin. Default: the call has no request body on stdin
# (a GET, or a body sent from a separate file with --data-binary @<path>, never @-).
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\n' "$TOKEN" | curl -K - "$@"
}

# Shape 2 - config in a real temp file. Only when the request body already occupies stdin
# (--data-binary @-), so stdin cannot also carry the config. The file lives in a directory
# an existing `trap ... EXIT` already removes (a `mktemp -d`), never left behind.
AUTH_CFG="<temp-dir>/auth.cfg"
printf 'header = "PRIVATE-TOKEN: %s"\nheader = "Content-Type: application/json"\n' "$TOKEN" > "$AUTH_CFG"
printf '%s' "$BODY_JSON" | curl -K "$AUTH_CFG" --fail -sS -X POST --data-binary @- "<api-url>"
