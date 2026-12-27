#!/usr/bin/env bash
# Builds the sample repository that the prompt speaks of.
set -euo pipefail
# shellcheck source=SCRIPTDIR/../../tests/stand-in/sample.sh
source "$(cd "$(dirname "$0")" && pwd)/../../tests/stand-in/sample.sh"
three_parts
publish
ben_during rebase feat/alert-text feat/alert-text docs/alerts.md 'An alert is written for each reading above the limit.' 'docs: explain the alerts'
ready
