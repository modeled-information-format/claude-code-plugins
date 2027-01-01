<p align="center">
  <img src=".github/social-preview.png" width="860"
       alt="claude-code-plugins — an attested plugin marketplace. A machine-cyan plugin and its constituents (commands, agents, skills, hooks, MCP) pass through a stack of quality gates to a green attestation seal — SLSA provenance, a CycloneDX SBOM, and cosign — converge on a single light node, and are admitted into the human-amber marketplace.json catalog; an unverified artifact is refused at a red fail-closed branch. Three pillars: signed and attested, admission is the gate, verify it yourself.">
</p>

# claude-code-plugins

[![CI](https://github.com/modeled-information-format/claude-code-plugins/actions/workflows/ci.yml/badge.svg)](https://github.com/modeled-information-format/claude-code-plugins/actions/workflows/ci.yml)
[![Quality gates](https://github.com/modeled-information-format/claude-code-plugins/actions/workflows/quality-gates.yml/badge.svg)](https://github.com/modeled-information-format/claude-code-plugins/actions/workflows/quality-gates.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-plugin%20marketplace-blue.svg)](https://modeled-information-format.github.io/claude-code-plugins/)

An **attested plugin marketplace** for Claude Code, GitHub Copilot CLI, and
Codex. Every plugin in this catalog —
and every constituent it ships (commands, agents, skills, hooks, bundled MCP
servers) — is scanned across the org's quality gates, signed, and attested.
Every **external** plugin (sourced via `github` or `git-subdir`) is additionally
SHA-pinned, and its SHA enters the catalog only when its attestations verify
fail-closed in CI. A **vendored, local-path** plugin (one that lives inside
this repo) has no separate source to pin, since it's already version-controlled
alongside the catalog itself — it still passes the same scanning/signing gates.

> The repository is named `claude-code-plugins`, but the marketplace `name` field
> in `.claude-plugin/marketplace.json` is **`modeled-information-format`**.
> `claude-code-plugins` is an Anthropic-**reserved** marketplace name — a repo may
> be named it, a manifest may not. Consumers add the marketplace by repo slug and
> install plugins from the `modeled-information-format` marketplace (below).

## What this is

A plugin marketplace is a `marketplace.json` catalog plus the plugins it lists.
Claude Code resolves it when a user runs `/plugin marketplace add` and installs
plugins from it on demand. The supply-chain problem is the same one the org
solves for binaries and IaC modules: *the thing you verified must be the thing
that runs*. A plugin is executable trust — its commands, hooks, and MCP servers
run inside your environment — so the catalog that hands it to you should carry
proof of what was scanned and signed.

This repo turns the plugin distribution path into an attested one:

- Each plugin tarball gets **SLSA build provenance** and a **CycloneDX SBOM**.
- Each deploy-gating **gate verdict** (SAST, SCA, license/misconfig, ShellCheck,
  Semgrep, secrets, manifest-review) becomes a signed, digest-bound attestation.
- The `marketplace.json` catalog itself is **cosign-signed (keyless)**.
- A plugin SHA is admitted to the catalog **only when all of its attestations
  verify** — admission, not convention, is the gate.

It is built on a three-pillar research synthesis — attestation & signing,
layered scanning, and marketplace integrity — described in
[docs/explanation/attested-marketplace.md](docs/explanation/attested-marketplace.md).

> **Every gate is risk-reducing, not risk-eliminating.** A scanner finds the
> classes of problem it knows about; a signature proves origin and integrity, not
> safety. Attestation narrows the trust surface — it does not vouch that a plugin
> is benign.

## What this catalog ships

Two externally-sourced plugins, each pinned to an immutable, attestation-verified
commit, and four plugins stored in this repository, `project-standards`,
`project-process`, `project-reviews`, and `mif-mcp`:

```text
.claude-plugin/marketplace.json   # the catalog (name: "modeled-information-format"): Claude Code, Copilot CLI
.agents/plugins/marketplace.json  # the same plugins at the same commits, for Codex
plugins/project-standards/        # a plugin stored here, with its tests and evals
plugins/project-process/          # a plugin stored here, with its tests and evals
plugins/project-reviews/          # a plugin stored here, with its tests and evals
plugins/mif-mcp/                  # the mif-mcp server as a plugin, with its tests
external_plugins/                 # empty placeholder for future git-subdir + sha plugins
docs/                             # Diátaxis docs (this README links into them)
```

`external_plugins/` is reserved for future plugins referenced by `git-subdir`
plus a 40-char `sha` pin. A plugin stored in this repository goes under `plugins/`,
with a local-path source and no separate sha to pin. See
[Registered plugins](docs/reference/registered-plugins.md) for the full
current catalog.

## Quick start

Add this marketplace, then install a plugin from it.

Claude Code:

```bash
claude plugin marketplace add modeled-information-format/claude-code-plugins
claude plugin install mif-docs@modeled-information-format
```

GitHub Copilot CLI:

```bash
copilot plugin marketplace add modeled-information-format/claude-code-plugins
copilot plugin install mif-docs@modeled-information-format
```

Codex:

```bash
codex plugin marketplace add modeled-information-format/claude-code-plugins
codex plugin add mif-docs@modeled-information-format
```

A tool that cannot read either catalog can install a plugin from that plugin's
own repository; see [Registered plugins](docs/reference/registered-plugins.md)
for the sources. Plugins are written for Claude Code first: installing one
elsewhere makes its skills available, but hooks and other Claude-specific parts
may not run there.

`mif-docs@modeled-information-format` reads as *plugin `mif-docs` from
the `modeled-information-format` marketplace* — the marketplace name, not
the repo name.

Before trusting a release, verify it yourself: see
[SECURITY.md](SECURITY.md) and [docs/security/verify.md](docs/security/verify.md).

## Layout (canonical)

The repository follows Anthropic's documented plugin layout.

| Path | Required | Purpose |
| --- | --- | --- |
| `.claude-plugin/marketplace.json` | yes | The catalog: marketplace `name`, `owner`, and the `plugins` list |
| `.agents/plugins/marketplace.json` | yes | The Codex catalog: the same plugins at the same pins |
| `<plugin>/.claude-plugin/plugin.json` | yes | Per-plugin manifest — required: `name`, `description`, `author.name` |
| `<plugin>/commands/` | optional | Slash commands |
| `<plugin>/agents/` | optional | Subagents |
| `<plugin>/skills/` | optional | Skills |
| `<plugin>/hooks/` | optional | Event hooks (e.g. `hooks.json` + scripts) |
| `<plugin>/.mcp.json` | optional | Bundled MCP server definitions |

Plugin sources support a native **40-char `sha`** pin. When both `ref` and `sha`
are set, the `sha` is the effective pin: the digest is the identity. Admission
requires the tag in `ref` to point to it.

## Gates and attestations

Each gate is a thin SHA-pinned caller of an `modeled-information-format/.github` central
reusable. The scanning gates normalize on SARIF and surface in the **Security**
tab; deploy-gating verdicts become attestations.

| Gate | Tool | Scans | Fail mode | Release predicate |
| --- | --- | --- | --- | --- |
| SAST | CodeQL (`languages: actions`) | This repo's **own workflows** | soft (Security tab) | `sast/v1` |
| SCA | OSV-Scanner | MCP-server dependencies | soft (Security tab) | `sca/v1` |
| License / misconfig | Trivy | Repo + bundled assets | soft (Security tab) | `iac-license/v1` |
| ShellCheck | ShellCheck | Hook scripts | soft (Security tab) | `shellcheck/v1` |
| Semgrep | Semgrep | MCP / source | soft (Security tab) | `semgrep/v1` |
| Secrets | Gitleaks + TruffleHog | Repo history + tree | **hard** on verified live secrets (TruffleHog) | `secrets/v1` |
| Manifest review | manifest-review | `marketplace.json` + plugin manifests | **hard** | `manifest/v1` |
| Scorecard | OpenSSF Scorecard | Repo posture | soft (Security tab) | — (repo-level signal) |
| Manifest validation | `claude plugin validate` | Catalog + plugin manifests (canonical) | **hard** | — |

> **CodeQL has no HCL or plugin extractor.** SAST therefore analyzes only this
> repo's own GitHub Actions workflow YAML — itself a real supply-chain attack
> surface — *not* the plugin payloads. Plugin shell, source, and manifests are
> covered by ShellCheck, Semgrep, secret scanning, and manifest-review.

**Manifest-review** asserts the marketplace-integrity invariants: every external
plugin source is SHA-pinned, the marketplace `name` is not a reserved name, and
required manifest fields are present.

**Attestation model.** Each plugin tarball carries SLSA build provenance
(`actions/attest-build-provenance`) and a CycloneDX SBOM (Syft +
`actions/attest-sbom`). Each gate verdict is seam-signed by the central
`reusable-attest-scan.yml` under the predicate namespace
`https://modeled-information-format.github.io/attestations/<gate>/v1`. The
`marketplace.json` catalog (a blob, not an OCI image) is signed with **cosign
keyless** (Sigstore Fulcio/Rekor) and verified with `cosign verify-blob`. The
release is fail-closed: nothing publishes unless every attestation verifies.

The full gate table is in [docs/reference/gates.md](docs/reference/gates.md).

## Where "fail-closed" actually lives

Claude Code does **not** verify plugin signatures or attestations at install time
yet (tracked upstream:
[anthropics/claude-code#30727](https://github.com/anthropics/claude-code/issues/30727)).
So this marketplace cannot rely on the installer to refuse an unverified plugin.
Enforcement instead lives at four points:

1. **Catalog admission.** A plugin SHA enters `marketplace.json` only after its
   attestations verify in CI. The unit of trust is the admitted entry, gated at
   merge. Automated re-pins from the central
   [attested catalog-updater](https://github.com/modeled-information-format/.github/tree/main/catalog-update)
   — which fetches each external plugin's latest release, **verifies its
   attestations fail-closed before proposing the bump**, and auto-merges only on
   green — flow through this same admission gate.
2. **SHA-pinned catalog.** External plugin sources are pinned to a 40-char `sha`
   (native), so the cataloged content is immutable — a moved tag cannot swap it.
3. **Cosign-signed catalog.** The catalog blob itself is keyless-signed, so a
   consumer can prove the catalog they fetched is the one this repo published.
4. **Documented consumer verification.** Every release ships copy-pasteable
   `gh attestation verify` and `cosign verify-blob` commands (SECURITY.md) so a
   consumer can re-check before trusting.

Native, install-time, install-blocking verification is the missing piece. It is a
flagged upstream gap, not a property this marketplace can yet enforce. See
[docs/explanation/attested-marketplace.md](docs/explanation/attested-marketplace.md)
for why admission-time enforcement is the right seam regardless.

## Central gate pins

Every gate is a thin caller of the central
[`modeled-information-format/.github`](https://github.com/modeled-information-format/.github)
reusables, pinned to a released commit SHA and kept fresh by Dependabot's
`github-actions` updater.

## Documentation

Docs follow the [Diátaxis](https://diataxis.fr/) framework. Start at
[docs/README.md](docs/README.md).

| Mode | Document |
| --- | --- |
| How-to | [Add a plugin](docs/how-to/add-a-plugin.md) |
| Reference | [Gates](docs/reference/gates.md) |
| Explanation | [Why an attested marketplace](docs/explanation/attested-marketplace.md) |
| Security | [Verify a release](docs/security/verify.md) |

See also [SECURITY.md](SECURITY.md) for vulnerability reporting and the full
verification reference, [CONTRIBUTING.md](CONTRIBUTING.md) for how to change
this repository, and [CHANGELOG.md](CHANGELOG.md) for what changed.
