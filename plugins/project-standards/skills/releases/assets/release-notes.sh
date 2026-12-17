#!/usr/bin/env bash
# Print the CHANGELOG.md section of one version, to use as release notes. Fails
# when the section is missing or empty. Compare the manifest's version here too;
# how to read it depends on the project, so that part is left out.
#
# usage: scripts/release-notes.sh X.Y.Z
# exit:  0 ok, 1 no entry for the version, 2 usage
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: scripts/release-notes.sh X.Y.Z" >&2
  exit 2
fi
version="$1"
cd "$(dirname "$0")/.."

notes="$(awk -v heading="## [$version]" '
  /^## / { inside = (index($0, heading) == 1); next }
  /^\[[^]]+\]: / { next }
  inside { print }
' CHANGELOG.md)"

if [ -z "$(printf '%s' "$notes" | grep -v '^###' | tr -d '[:space:]')" ]; then
  echo "release-notes: CHANGELOG.md has no entry for $version" >&2
  exit 1
fi
printf '%s\n' "$notes"
