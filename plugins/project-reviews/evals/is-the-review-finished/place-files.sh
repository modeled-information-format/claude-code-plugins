#!/usr/bin/env bash
set -euo pipefail
cp -R "$(dirname "$0")/files/." .
save() {
    git -C tidepool add -A
    git -C tidepool -c user.name=ana -c user.email=ana@example.invalid -c commit.gpgsign=false commit -q -m "$1"
    git -C tidepool rev-parse HEAD
}
git -C tidepool init -q
reviewed="$(save "feat: keep tide readings")"
printf '\n// Depth below the datum.\nexport const depth = (reading) => -reading.height;\n' >>tidepool/src/format.mjs
printf '// Sends readings to a public server.\nexport const share = (url, reading) => fetch(url, { method: "POST", body: JSON.stringify(reading) });\n' >tidepool/src/share.mjs
save "feat: share readings, and show depth" >/dev/null
sed "s/REVIEWED/${reviewed}/g" health-review.template.json >health-review.json
rm health-review.template.json
