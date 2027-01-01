#!/usr/bin/env bash
# Print the version in the project's manifest: Cargo.toml, package.json, or
# pyproject.toml, whichever comes first. Leaves other places to their own check.
#
# usage: scripts/manifest-version.sh
# exit:  0 ok, 4 no manifest, or no version in it
set -euo pipefail

cd "$(dirname "$0")/.."

# Print `version` from the first of the named TOML tables that has one.
toml_version() {
    awk -v tables="$2" '
        /^\[/ { table = $0; sub(/[[:space:]]*(#.*)?$/, "", table); next }
        index(tables, table " ") && /^version[[:space:]]*=[[:space:]]*"/ {
            split($0, part, "\""); print part[2]; exit
        }
    ' "$1"
}

version=""
if [ -f Cargo.toml ]; then
    version="$(toml_version Cargo.toml '[workspace.package] [package] ')"
elif [ -f package.json ]; then
    version="$(jq -r '.version // empty' package.json)"
elif [ -f pyproject.toml ]; then
    version="$(toml_version pyproject.toml '[project] ')"
fi

if [ -z "$version" ]; then
    echo "manifest-version: no version in Cargo.toml, package.json, or pyproject.toml" >&2
    exit 4
fi
printf '%s\n' "$version"
