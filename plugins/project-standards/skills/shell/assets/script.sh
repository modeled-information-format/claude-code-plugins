#!/usr/bin/env bash
# <What it does, in one or two sentences. What it deliberately leaves out.>
#
# usage: scripts/<name>.sh NAME [BASE]
# exit:  0 ok, 1 the check failed, 2 usage, 4 a missing tool or file
set -euo pipefail

if [ "$#" -lt 1 ]; then
    echo "usage: scripts/<name>.sh NAME [BASE]" >&2
    exit 2
fi
name="$1"
base="${2:-main}"

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

command -v jq >/dev/null || {
    echo "<name>: jq is required" >&2
    exit 4
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

printf '%s %s\n' "$name" "$base" >"$work/request"
