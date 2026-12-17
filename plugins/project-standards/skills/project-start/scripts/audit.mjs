#!/usr/bin/env node
// Check a repository against the project standards. See lib/cli.mjs for usage.

import { main } from "./lib/cli.mjs";

process.exitCode = main(process.argv.slice(2), {
  stdout: process.stdout,
  stderr: process.stderr,
  cwd: process.cwd(),
  today: new Date().toISOString().slice(0, 10),
});
