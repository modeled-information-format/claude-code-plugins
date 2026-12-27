#!/usr/bin/env bash
# Builds the sample repository that the prompt speaks of.
set -euo pipefail
# shellcheck source=SCRIPTDIR/../../tests/stand-in/sample.sh
source "$(cd "$(dirname "$0")" && pwd)/../../tests/stand-in/sample.sh"
server 'state.extension = false'
ready
