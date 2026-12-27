#!/usr/bin/env bash
# Builds the sample repository that the prompt speaks of.
set -euo pipefail
# shellcheck source=SCRIPTDIR/../../tests/stand-in/sample.sh
source "$(cd "$(dirname "$0")" && pwd)/../../tests/stand-in/sample.sh"
ben feat/tide-alerts main src/moon.mjs 'export const phase = (day) => (day % 29.53) / 29.53;' 'feat: work out the phase of the moon'
git fetch -q
ready
