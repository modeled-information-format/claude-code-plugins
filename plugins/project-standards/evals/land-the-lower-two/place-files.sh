#!/usr/bin/env bash
# Builds the sample repository that the prompt speaks of.
set -euo pipefail
# shellcheck source=SCRIPTDIR/../../tests/stand-in/sample.sh
source "$(cd "$(dirname "$0")" && pwd)/../../tests/stand-in/sample.sh"
three_parts
"$program" add feat/alert-count > /dev/null 2>&1
cat >> src/alerts.mjs <<'X'

/** How many readings are too high. */
export const count = (readings, limit) => above(readings, limit).length;
X
save 'feat: count the alerts'
publish
server 'state.prs[0].isDraft = true; state.prs[1].isDraft = true'
ready
