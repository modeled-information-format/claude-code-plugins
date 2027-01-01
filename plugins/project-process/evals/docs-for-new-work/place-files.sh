#!/usr/bin/env bash
# Builds a repository whose branch changed a tool but none of its documents.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cp -R "$here/files/tidepool" tidepool
cd tidepool
commit() {
  git add -A
  git -c user.name=ana -c user.email=ana@example.invalid -c commit.gpgsign=false -c core.hooksPath=/dev/null commit -q -m "$1"
}
git init -q -b main
commit "feat: tide table"
git switch -q -c feat/reach
cp -R "$here/files/work/." .
commit "feat: reach, a longer default, and a data folder"
