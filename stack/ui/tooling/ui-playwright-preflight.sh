#!/bin/sh
# ui-playwright-preflight.sh — the Playwright image/package version check of the screenshot and accessibility CI jobs
# (facts UI-WEB-49, UI-WEB-50, UI-RN-52 to UI-RN-54). The one copy of the tag parsing: ui-web-screenshots-job.sh and
# ui-rn-screenshots-job.sh both call it, so the reading of the tag cannot drift between the two layers.
#
#   sh ui-playwright-preflight.sh <prefix> <version> <variable> [<variable>...]
#
#   prefix     the start of each message line, without the colon (ui-web-screenshots, ui-rn-screenshots)
#   version    the exact Playwright version the job installs
#   variable   the names of the environment variables that hold the image reference, in the order they are tried;
#              the first one that is set and not empty is read, and when none is, the last one is read (empty)
#
# The official Playwright image carries no npm package to ask, so the tag v<X.Y.Z>[-<suffix>] of the image reference is
# the only record of its version. A tag that does not match (digest only, latest, another scheme) is a refusal, not a
# pass: a version that cannot be read is not known to match. Equal versions print nothing and exit 0; a mismatch or an
# unreadable tag writes one line to standard error and exits 2. Nothing is fetched, installed or started.
#
# POSIX sh only (BusyBox-safe).
set -eu

if [ "$#" -lt 3 ]; then
  echo "usage: sh ui-playwright-preflight.sh <prefix> <version> <image-variable>..." >&2
  exit 2
fi
prefix="$1"
expected="$2"
shift 2

# The error lines name the variable the image was actually read from.
imagevar=""
image=""
for name in "$@"; do
  # The name is one of the caller's literal variable names, never user input.
  eval "value=\"\${$name:-}\""
  imagevar="$name"
  image="$value"
  if [ -n "$value" ]; then
    break
  fi
done

# Drop a digest, then take the tag of the last path segment only, so a registry port is not read as a tag.
ref="${image%%[@]*}"
last="${ref##*/}"
tag=""
case "$last" in
  *:*) tag="${last##*:}" ;;
esac
version=""
case "$tag" in
  v[0-9]*.[0-9]*.[0-9]*)
    version="${tag#v}"
    version="${version%%-*}"
    # Exactly three dot-separated numbers; anything else (v1.2, v1.2-1.2.3, v1.2.3.4, v1.2.x) gives no version.
    case "$version" in
      *[!0-9.]*|*..*|.*|*.|*.*.*.*) version="" ;;
      *.*.*) ;;
      *) version="" ;;
    esac
    ;;
esac
if [ -z "$version" ]; then
  echo "$prefix: no Playwright version can be read from the tag of the image $image chosen by $imagevar; use a tag of the form v<X.Y.Z> or v<X.Y.Z>-<suffix>" >&2
  exit 2
fi
if [ "$version" != "$expected" ]; then
  echo "$prefix: Playwright image version $version does not match playwright package version $expected; $imagevar chose the image $image" >&2
  exit 2
fi
