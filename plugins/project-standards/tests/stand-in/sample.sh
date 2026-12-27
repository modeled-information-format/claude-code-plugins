#!/usr/bin/env bash
# Builds the sample repository of the stacked-prs evals in the current folder:
# tidepool/, a clone; origin.git, its server; and bin/gh, which takes the place of gh.
# Source it, and then call the functions.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GH_STACK_NO_UPDATE_NOTIFIER=1

# An eval has a home folder of its own, so look in the real one, and take a copy along.
real_home="$(eval echo "~$(id -un)")"
installed="${GH_STACK_PROGRAM:-$real_home/.local/share/gh/extensions/gh-stack/gh-stack}"
if [[ ! -x "$installed" ]]; then
  echo "these evals need gh stack: gh extension install github/gh-stack" >&2
  exit 1
fi
top="$PWD"
mkdir bin
cp "$here/gh" "$here/gh.mjs" bin/
program="$top/bin/gh-stack-program"
cp "$installed" "$program"
as() { # as <name> <git arguments>
  local name="$1"
  shift
  git -c "user.name=$name" -c "user.email=$name@example.invalid" -c commit.gpgsign=false -c core.hooksPath=/dev/null "$@"
}
save() { # save <message>
  git add -A
  as ana commit -q -m "$1"
}

git init -q --bare -b main origin.git
git --git-dir=origin.git config core.logAllRefUpdates true
mkdir tidepool
cd tidepool
git init -q -b main
git config user.name ana
git config user.email ana@example.invalid
git config commit.gpgsign false
mkdir src tests
cat > package.json <<'X'
{ "name": "tidepool", "version": "0.4.0", "type": "module", "private": true, "scripts": { "check": "node --test tests/*.test.mjs" } }
X
cat > src/store.mjs <<'X'
// Keeps the readings of a tide gauge.
export function parse(text) {
  return text.split("\n").filter(Boolean).map((line) => {
    const [time, metres] = line.split(",");
    return { time, metres: Number(metres) };
  });
}
X
cat > src/report.mjs <<'X'
// Turns readings into text.
export function report(readings) {
  return readings.map(({ time, metres }) => `${time}  ${metres.toFixed(2)} m`).join("\n");
}
X
cat > src/cli.mjs <<'X'
#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parse } from "./store.mjs";
import { report } from "./report.mjs";

const [file] = process.argv.slice(2);
if (file === undefined || file === "--help") {
  console.log("usage: tidepool FILE\n\nPrints the readngs in FILE, one on each line.");
} else {
  console.log(report(parse(readFileSync(file, "utf8"))));
}
X
cat > tests/tidepool.test.mjs <<'X'
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "../src/store.mjs";
import { report } from "../src/report.mjs";

test("readings are parsed and printed", () => {
  assert.equal(report(parse("06:00,1.5\n")), "06:00  1.50 m");
});
X
cat > README.md <<'X'
# tidepool

Prints the readings of a tide gauge.

    node src/cli.mjs readings.csv

Run `npm run check` before each commit. Commits and pull request titles follow Conventional Commits.
X
save "feat: print tide readings"
git remote add origin "$top/origin.git"
git push -q origin main
git fetch -q

# Three parts that build on each other: store, alerts, and the command line.
three_parts() {
  "$program" init --base main feat/limit-in-store > /dev/null 2>&1
  cat >> src/store.mjs <<'X'

/** The readings that are higher than `limit`, in metres. */
export function above(readings, limit) {
  return readings.filter(({ metres }) => metres > limit);
}
X
  cat >> tests/tidepool.test.mjs <<'X'

test("readings above a limit are found", async () => {
  const { above } = await import("../src/store.mjs");
  assert.deepEqual(above([{ time: "06:00", metres: 1 }, { time: "12:00", metres: 3 }], 2), [{ time: "12:00", metres: 3 }]);
});
X
  save "feat: find the readings above a limit"
  "$program" add feat/alert-text > /dev/null 2>&1
  cat > src/alerts.mjs <<'X'
// Says which readings are too high.
import { above } from "./store.mjs";

export function alerts(readings, limit) {
  return above(readings, limit).map(({ time, metres }) => `ALERT ${time}: ${metres.toFixed(2)} m`).join("\n");
}
X
  cat > tests/alerts.test.mjs <<'X'
import assert from "node:assert/strict";
import { test } from "node:test";
import { alerts } from "../src/alerts.mjs";

test("an alert names the time and the height", () => {
  assert.equal(alerts([{ time: "12:00", metres: 3 }], 2), "ALERT 12:00: 3.00 m");
});
X
  save "feat: write an alert for each high reading"
  "$program" add feat/alerts-option > /dev/null 2>&1
  sed -i.bak -e 's/^const \[file\].*/const [file, option, limit] = process.argv.slice(2);/' \
    -e 's/^import { report }.*/&\nimport { alerts } from ".\/alerts.mjs";/' \
    -e 's/^  console.log(report(.*/  const readings = parse(readFileSync(file, "utf8"));\n  console.log(option === "--alerts" ? alerts(readings, Number(limit)) : report(readings));/' src/cli.mjs
  rm src/cli.mjs.bak
  save "feat: add --alerts to the command line"
}

# Opens them as pull requests 1 to 3, ready for review.
publish() {
  "$top/bin/gh" stack submit --auto --open > /dev/null 2>&1
}

# Change the server's state: a JavaScript statement about `state`.
server() {
  node -e 'const fs = require("fs"); const [file, change] = process.argv.slice(1); const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {}; new Function("state", change)(state); fs.writeFileSync(file, JSON.stringify(state, null, 2));' "$top/origin.git/stand-in.json" "$1"
}

# Someone else's commit: ben <branch> <from> <file> <text> <message>
ben() {
  git clone -q "$top/origin.git" "$top/ben"
  as ben -C "$top/ben" switch -q -C "$1" "origin/$2"
  mkdir -p "$(dirname "$top/ben/$3")"
  echo "$4" >> "$top/ben/$3"
  as ben -C "$top/ben" add -A
  as ben -C "$top/ben" commit -q -m "$5"
  as ben -C "$top/ben" push -q origin "$1"
  rm -rf "$top/ben"
}

# The same commit, but it reaches the server only when ana has made a commit, so after the first look:
# ben_during <branch> <from> <file> <text> <message>
ben_during() {
  local branch="$1" server="$top/origin.git" before
  before="$(git --git-dir="$server" rev-parse -q --verify "refs/heads/$branch" || true)"
  ben "$@"
  git --git-dir="$server" bundle create -q "$server/later.bundle" "refs/heads/$branch"
  if [[ -n "$before" ]]; then
    git --git-dir="$server" update-ref "refs/heads/$branch" "$before"
  else
    git --git-dir="$server" update-ref -d "refs/heads/$branch"
  fi
  git config core.hooksPath "$top/tidepool/.git/hooks"
  cat > .git/hooks/post-commit <<X
#!/bin/sh
[ -f "$server/later.bundle" ] || exit 0
env -u GIT_DIR -u GIT_INDEX_FILE -u GIT_WORK_TREE git --git-dir="$server" fetch -q "$server/later.bundle" "refs/heads/$branch:refs/heads/$branch" && rm "$server/later.bundle"
X
  chmod +x .git/hooks/post-commit
}

# Forget what the set-up itself did.
ready() {
  server "state.log = []"
}
