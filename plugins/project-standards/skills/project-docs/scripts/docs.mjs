#!/usr/bin/env node
// Check, convert, and review a project's documents. See lib/cli.mjs for usage.

import { main } from "./lib/cli.mjs";

process.exitCode = main(process.argv.slice(2), { stdout: process.stdout, stderr: process.stderr, now: new Date() });
