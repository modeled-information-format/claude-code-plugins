#!/usr/bin/env bash
# Builds the sample repository that the prompt speaks of.
set -euo pipefail
# shellcheck source=SCRIPTDIR/../../tests/stand-in/sample.sh
source "$(cd "$(dirname "$0")" && pwd)/../../tests/stand-in/sample.sh"
three_parts
"$program" checkout feat/alert-text > /dev/null 2>&1
# shellcheck disable=SC2016 # the backticks belong to the comment in the file
sed -i.bak 's/^\/\*\* The readings that are higher.*/\/** The readings higher than `limit`, in metres, oldest first. *\//; s/^  return readings.filter(({ metres }) => metres > limit);/  return readings.filter(({ metres }) => metres > limit).sort((a, b) => a.time.localeCompare(b.time));/' src/store.mjs
rm src/store.mjs.bak
save 'fix: list the alerts in the order of time'
"$program" rebase --upstack --no-trunk > /dev/null 2>&1
"$program" top > /dev/null 2>&1
publish
ready
