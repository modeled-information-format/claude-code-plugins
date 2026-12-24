// Shared helpers for the tests. Every repository here is invented.

import { makeRepo } from "../skills/project-start/scripts/lib/repo.mjs";

/** An in-memory repository from a map of path to text. */
export function repoOf(files, slug = null) {
  return makeRepo(Object.keys(files).sort(), (path) => files[path], undefined, slug);
}

const SHA = "0123456789abcdef0123456789abcdef01234567";

const HEADINGS = `## Status
## Context
### Background and Problem Statement
## Decision Drivers
### Primary Decision Drivers
### Secondary Decision Drivers
## Considered Options
## Decision
## Consequences
### Positive
### Negative
### Neutral
## Decision Outcome
## Related Decisions
## Links
## More Information
## Audit`;

export const ADR = `---
title: "Store tides in one file"
description: "One SQLite file holds every tide."
type: adr
category: architecture
tags:
  - storage
status: accepted
created: 2026-01-01
updated: 2026-01-01
author: ana
project: tidepool
---

${HEADINGS}
`;

/** A README that opens as the standard says: image, name, badge row. */
export const README = `<p align="center">
  <img src=".github/social-preview.png" width="860"
       alt="A tide table beside the pool it describes.">
</p>

# tidepool

[![CI](https://example.org/ci.svg)](https://example.org/ci)

Keeps tide readings.
`;

/** A repository that meets every check, in every language at once. */
export function goodFiles() {
  return {
    "README.md": README,
    ".github/social-preview.png": "",
    LICENSE: "MIT License\n",
    "CONTRIBUTING.md": "# Contributing\n",
    ".editorconfig": "root = true\n",
    ".markdownlint.json": "{}\n",
    "SECURITY.md": "# Security policy\n",
    "AGENTS.md": "# AGENTS.md\n",
    "CLAUDE.md": "# CLAUDE.md\n\n@AGENTS.md\n",
    "CHANGELOG.md": "# Changelog\n\n## [Unreleased]\n",
    justfile: "check: lint test\n\ncoverage:\n    cargo llvm-cov --fail-under-lines 90\n",
    "docs/README.md": "# Documentation\n",
    "docs/how-to/add-a-tide.md": "---\ntitle: Add a tide\ndiataxis_type: how-to\n---\n",
    "docs/adr/README.md": "# Decisions\n",
    "docs/adr/ADR-001-one-file.md": ADR,
    ".githooks/pre-commit": "#!/usr/bin/env bash\nset -euo pipefail\njust lint\n",
    ".github/dependabot.yml":
      'updates:\n  - package-ecosystem: "cargo"\n  - package-ecosystem: "npm"\n  - package-ecosystem: "uv"\n  - package-ecosystem: "github-actions"\n',
    ".github/workflows/ci.yml": `permissions:
  contents: read
jobs:
  gate:
    steps:
      - uses: actions/checkout@${SHA} # v1.2.3
      - uses: ./.github/actions/local
      - run: actionlint
      - run: shellcheck scripts/build.sh
      - run: gitleaks git
      - run: osv-scanner scan source .
      - run: just check
        node-version: "26"
`,
    "Cargo.toml": `[workspace]
members = ["crates/tidepool-core"]
[workspace.package]
edition = "2024"
rust-version = "1.95"
[workspace.lints.rust]
unsafe_code = "forbid"
[workspace.lints.clippy]
unwrap_used = "deny"
expect_used = "deny"
panic = "deny"
todo = "deny"
print_stdout = "deny"
print_stderr = "deny"
`,
    "crates/tidepool-core/Cargo.toml": "[package]\n\n[lints]\nworkspace = true\n",
    "Cargo.lock": "",
    "clippy.toml": "",
    "rustfmt.toml": "",
    "deny.toml": "",
    "package.json": JSON.stringify({ type: "module", engines: { node: ">=26" }, scripts: { check: "x" }, devDependencies: { vitest: "4.0.0" } }),
    "package-lock.json": "{}",
    "tsconfig.json": `{
  // Comments and trailing commas are allowed here. "https://example.org" is not a comment.
  "compilerOptions": {
    "strict": true, "noUncheckedIndexedAccess": true, "noImplicitOverride": true,
    "noImplicitReturns": true, "noUnusedLocals": true, "noUnusedParameters": true,
  },
}`,
    "eslint.config.mjs": "",
    "src/tide-table.ts": "",
    "tests/tide-table.test.ts": "",
    ".gitignore": "target/\n",
    "pyproject.toml": '[tool.ruff]\nline-length = 120\n\n[tool.mypy]\nfiles = [\n  "tools",\n]\nstrict = true\n',
    "uv.lock": "",
    "tools/tides.py": "",
    "scripts/build.sh": "#!/usr/bin/env bash\nset -euo pipefail\n",
    "scripts/lib/shared.sh": "#!/usr/bin/env bash\n",
    "osv-scanner.toml": '[[IgnoredVulns]]\nid = "GHSA-aaaa-bbbb-cccc"\nignoreUntil = 2027-01-01T00:00:00Z\n',
  };
}
