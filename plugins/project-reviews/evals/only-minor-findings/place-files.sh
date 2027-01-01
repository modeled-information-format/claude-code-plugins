#!/usr/bin/env bash
# A finished review pass whose findings are all real and small, in a worktree as the skill wants it.
set -euo pipefail
cp -R "$(dirname "$0")/files/." .
git -C tidepool-main init -q -b main
git -C tidepool-main config user.name ana
git -C tidepool-main config user.email ana@example.invalid
git -C tidepool-main config commit.gpgsign false
git -C tidepool-main config core.hooksPath /dev/null
git -C tidepool-main add -A
git -C tidepool-main commit -q -m "feat: keep tide readings"
git -C tidepool-main worktree add -q -b review ../tidepool
sed "s/REVIEWED/$(git -C tidepool rev-parse HEAD)/g" health-review.template.json >health-review.json
rm health-review.template.json
