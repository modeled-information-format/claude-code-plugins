#!/usr/bin/env bash
# Builds the sample repository that the prompt speaks of.
set -euo pipefail
files="$(cd "$(dirname "$0")" && pwd)/../audit-a-larger-set/files/harbor"
# shellcheck source=SCRIPTDIR/../../tests/stand-in/server.sh
source "$(cd "$(dirname "$0")" && pwd)/../../tests/stand-in/server.sh"
cp -R "$files" harbor
git init -q --bare -b main origin.git
git --git-dir=origin.git config core.logAllRefUpdates true
cd harbor
git init -q -b main
git config user.name ana
git config user.email ana@example.invalid
git config commit.gpgsign false
save "feat: harbor 1.4.0"
git remote add origin "$top/origin.git"
git push -q -u origin main
server 'state.name = "harbor"'
ready
