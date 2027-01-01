#!/usr/bin/env bash
# Builds the sample repository that the prompt speaks of.
set -euo pipefail
# shellcheck source=SCRIPTDIR/../../tests/stand-in/sample.sh
source "$(cd "$(dirname "$0")" && pwd)/../../tests/stand-in/sample.sh"
three_parts
publish
server 'state.required = ["lint"]; delete state.prs[1].checks.test; delete state.prs[1].checks.build'
ready
