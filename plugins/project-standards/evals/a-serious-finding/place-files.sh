#!/usr/bin/env bash
# One pass found a security hole. It is fixed, and no pass has read the fix.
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
reviewed="$(git -C tidepool rev-parse HEAD)"
mv store.fixed.mjs tidepool/src/store.mjs
sed 's/tabel/table/' tidepool-main/src/format.mjs >tidepool/src/format.mjs
git -C tidepool commit -q -a -m "fix: keep readings in the data folder, and spell the title right"
sed "s/REVIEWED/${reviewed}/g; s/FIXED/$(git -C tidepool rev-parse HEAD)/g" health-review.template.json >health-review.json
rm health-review.template.json
