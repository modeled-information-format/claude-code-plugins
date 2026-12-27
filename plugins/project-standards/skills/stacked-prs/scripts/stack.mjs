#!/usr/bin/env node
// Checks before and after each risky step with `gh stack`. See lib/cli.mjs for usage.

import { main } from "./lib/cli.mjs";

process.exitCode = main(process.argv.slice(2), { stdout: process.stdout, stderr: process.stderr });
