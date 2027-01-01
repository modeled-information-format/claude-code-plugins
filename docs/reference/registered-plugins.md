---
id: reference-registered-plugins
type: semantic
created: '2026-07-14T00:00:00Z'
title: Registered plugins
diataxis_type: reference
provenance:
  '@type': Provenance
  agent: claude-code/claude-sonnet-5
  wasGeneratedBy:
    '@id': urn:mif:activity:claude-code-session:3921fa8c-0b9e-410e-b53c-6cf81b074757
    '@type': prov:Activity
  trustLevel: user_stated
  agentVersion: 2.1.208
modified: '2026-12-23T00:00:00Z'
---
# Registered plugins

Every plugin listed here is registered in [`marketplace.json`](https://github.com/modeled-information-format/claude-code-plugins/blob/main/.claude-plugin/marketplace.json) and passed the [attested admission gates](/claude-code-plugins/explanation/attested-marketplace/) before being added to the catalog. **External** plugins (sourced via `github` or `git-subdir`) are additionally SHA-pinned to an immutable, attestation-verified commit; a **vendored, local-path** plugin — one that lives inside this repo — has no separate source to pin, since it's already version-controlled alongside this catalog.

Codex reads the same plugins, at the same commits, from [`.agents/plugins/marketplace.json`](https://github.com/modeled-information-format/claude-code-plugins/blob/main/.agents/plugins/marketplace.json).

## mif-docs

Documentation skill suite built on the Modeled Information Format (MIF): one skill per document genre (Diataxis, ADR, RFC/PEP, runbook, PRD, Kiro, arc42/C4, changelog) over a MIF L1-L3 floor.

Legacy: it is being replaced by [`mif-mcp`](#mif-mcp), which delivers these skills from the `mif-mcp` server. It stays listed until that plugin covers what it does.

| Field | Value |
| --- | --- |
| Source | [modeled-information-format/mif-docs-plugin](https://github.com/modeled-information-format/mif-docs-plugin) |
| Ref | `v0.12.1` |
| Category | documentation |
| License | MIT |
| Keywords | documentation, mif, adr, diataxis, rfc, runbook, prd, spec |

## modeled-information-format

Signed, SLSA-attested, fail-closed-verified releases: central reusable signing/seam/verify workflows and independent `gh attestation verify`.

In Codex this plugin is named `attested-delivery`, the name in its own manifest, because Codex refuses a catalog name that differs from it: `codex plugin add attested-delivery@modeled-information-format`.

| Field | Value |
| --- | --- |
| Source | [modeled-information-format/.github](https://github.com/modeled-information-format/.github) (`.github` subdirectory) |
| Ref | `v0.1.0` |
| License | Apache-2.0 |
| Keywords | slsa, attestation, supply-chain, sigstore, sbom, ci-cd, release-signing |

## project-standards

A project owner's standing decisions as skills: languages, layout, documentation, errors, configuration, testing, and security, with a read-only audit for existing repositories.

Start with `/project-standards:project-start`. The plugin's [decision log](https://github.com/modeled-information-format/claude-code-plugins/blob/main/plugins/project-standards/skills/project-start/references/decisions.md) says which rules the owner decided and which were derived.

| Field | Value |
| --- | --- |
| Source | [`plugins/project-standards`](https://github.com/modeled-information-format/claude-code-plugins/tree/main/plugins/project-standards) in this repository |
| Version | `0.15.0` |
| Category | development |
| License | MIT |
| Keywords | standards, conventions, scaffolding, rust, typescript, python, security, audit |

## project-process

How the owner's work proceeds, as skills: Git and pull requests, stacked pull requests, planning, releases, and the care of a project's documents, with a hook that sends a question in text back to the question tool.

It works without `project-standards`, and can be turned off by itself.

| Field | Value |
| --- | --- |
| Source | [`plugins/project-process`](https://github.com/modeled-information-format/claude-code-plugins/tree/main/plugins/project-process) in this repository |
| Version | `0.1.0` |
| Category | development |
| License | MIT |
| Keywords | process, git, pull-requests, releases, planning, documentation |

## project-reviews

Reviews that run only when asked for, as skills: a health review of a codebase or a change, and a review of what keeps going wrong across sessions, with a hook that reports new repeated problems.

It works without the other two `project-` plugins, and can be turned off by itself.

| Field | Value |
| --- | --- |
| Source | [`plugins/project-reviews`](https://github.com/modeled-information-format/claude-code-plugins/tree/main/plugins/project-reviews) in this repository |
| Version | `0.1.0` |
| Category | development |
| License | MIT |
| Keywords | code-review, quality, health-review, session-review |

## mif-mcp

The `mif-mcp` server alone: MIF document validation, corpus search, whole-directory jobs, and the mif-docs document-genre skills delivered over MCP.

It registers the server and ships no skills of its own. It needs the `mif-mcp` binary on PATH; a hook says so at session start when the binary is missing or is a release from before it served skills. It does not have `mif-docs`'s guard, provenance, or taxonomy hooks, nor four of its skills (`audit-docs`, `mif-provenance`, `mif-to-pdf`, `svg-charts`). Install one of the two plugins, not both: each registers the same server.

| Field | Value |
| --- | --- |
| Source | [`plugins/mif-mcp`](https://github.com/modeled-information-format/claude-code-plugins/tree/main/plugins/mif-mcp) in this repository |
| Version | `0.1.3` |
| Category | documentation |
| License | MIT |
| Keywords | mif, mcp, documentation, validation, search, skills |

## Adding a plugin

See [Add a plugin to the catalog](/claude-code-plugins/how-to/add-a-plugin/).
