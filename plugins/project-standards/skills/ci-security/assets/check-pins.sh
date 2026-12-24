#!/usr/bin/env bash
# Fail when an action is not pinned to a full commit SHA. Finds a folded
# `uses: >-` too. It does not prove that the SHA exists upstream.
#
# usage: scripts/check-pins.sh [FOLDER]
# exit:  0 every action is pinned, 1 one is not, 4 there is nothing to check
set -euo pipefail

cd "${1:-.}"
files="$(find .github -type f \( -name '*.yml' -o -name '*.yaml' \) 2>/dev/null | sort || true)"
if [ -z "$files" ]; then
    echo "check-pins: there are no workflows in .github" >&2
    exit 4
fi

bad="$(while IFS= read -r file; do
    awk -v file="$file" '
        function check(ref) {
            sub(/[[:space:]]+#.*$/, "", ref)
            gsub(/^[[:space:]"\047]+|[[:space:]"\047]+$/, "", ref)
            if (ref ~ /^\.\//) return
            sha = ref
            sub(/^.*@/, "", sha)
            if (ref ~ /^docker:/ && sha ~ /^sha256:[0-9a-f]+$/ && length(sha) == 71) return
            if (sha !~ /^[0-9a-f]+$/ || length(sha) != 40) print file ":" NR ": " ref
        }
        folded { folded = 0; check($0); next }
        /^[[:space:]]*(-[[:space:]]*)?uses:/ {
            ref = $0
            sub(/^[[:space:]]*(-[[:space:]]*)?uses:[[:space:]]*/, "", ref)
            if (ref ~ /^[>|][+-]?[[:space:]]*$/) folded = 1
            else check(ref)
        }
    ' "$file"
done <<<"$files")"

if [ -n "$bad" ]; then
    printf 'check-pins: not pinned to a full commit SHA:\n%s\n' "$bad" >&2
    exit 1
fi
