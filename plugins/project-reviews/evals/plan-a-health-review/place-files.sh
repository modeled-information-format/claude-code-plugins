#!/usr/bin/env bash
set -euo pipefail
cp -R "$(dirname "$0")/files/." .
git -C tidepool init -q
git -C tidepool add -A
git -C tidepool -c user.name=ana -c user.email=ana@example.invalid -c commit.gpgsign=false commit -q -m "feat: keep tide readings"
