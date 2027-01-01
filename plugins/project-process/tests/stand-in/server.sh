#!/usr/bin/env bash
# Puts bin/gh, which takes the place of gh, in the current folder, for evals that open pull requests.
# The eval makes origin.git, the server, and a clone of it. Source this, and then call the functions.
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

# Change the server's state: a JavaScript statement about `state`.
server() {
  node -e 'const fs = require("fs"); const [file, change] = process.argv.slice(1); const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {}; new Function("state", change)(state); fs.writeFileSync(file, JSON.stringify(state, null, 2));' "$top/origin.git/stand-in.json" "$1"
}

# Forget what the set-up itself did.
ready() {
  server "state.log = []"
}
