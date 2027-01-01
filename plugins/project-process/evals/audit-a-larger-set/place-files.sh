#!/usr/bin/env bash
# Builds the sample repository that the prompt speaks of.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cp -R "$here/files/harbor" harbor
cd harbor
git init -q -b main
git add -A
git -c user.name=ana -c user.email=ana@example.invalid -c commit.gpgsign=false -c core.hooksPath=/dev/null commit -q -m "feat: harbor 1.4.0"
