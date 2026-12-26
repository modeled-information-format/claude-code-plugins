#!/usr/bin/env node
// Keep the record of a health review. See lib/cli.mjs for usage.

import { main } from "./lib/cli.mjs";

process.exitCode = main(process.argv.slice(2), { stdout: process.stdout, stderr: process.stderr });
