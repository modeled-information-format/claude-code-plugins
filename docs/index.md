---
id: home-mif-plugin-marketplace
type: semantic
created: '2026-06-30T03:28:29-04:00'
title: MIF Plugin Marketplace
description: The Modeled Information Format (MIF) plugin marketplace for Claude Code, GitHub Copilot CLI, and Codex — every plugin SHA-pinned, attested, and admitted only when its attestation verifies fail-closed.
template: splash
hero:
  tagline: Every plugin SHA-pinned, attested, and admitted only when it verifies — fail-closed.
  image:
    html: |
      <svg class="mif-hero" viewBox="0 0 560 440" width="560" height="440" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="claude-code-plugins — a plugin marketplace for Claude Code, GitHub Copilot CLI, and Codex. mif-docs and modeled-information-format are listed, each verified fail-closed before admission; the catalog keeps growing.">
        <title>The plugin marketplace, verified before it's listed</title>
        <desc>A marketplace.json catalog panel lists plugins by name — mif-docs and modeled-information-format — each carrying a green attested check. A small fail-closed badge marks the admission gate as a feature of the catalog, not its subject. A dashed row shows the catalog still growing.</desc>
        <rect class="field" width="560" height="440" rx="20"/>
        <rect class="frame" x="12" y="12" width="536" height="416" rx="14" stroke-width="1.5"/>

        <g transform="translate(238 30) scale(1.55)" fill="none" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
          <path class="machine" d="M6 42 L6 6 L24 29"/>
          <path class="human" d="M24 29 L42 6 L42 42"/>
          <path class="node" d="M24 25.6 L27.4 29 L24 32.4 L20.6 29 Z" stroke="none"/>
        </g>
        <text class="primary" x="356" y="68" font-size="26" font-weight="700" letter-spacing="0.04em">MIF</text>
        <text class="muted" x="280" y="130" text-anchor="middle" font-size="12" letter-spacing="0.1em">PLUGIN MARKETPLACE</text>

        <!-- Catalog panel: the product -->
        <rect x="70" y="182" width="420" height="158" rx="12" stroke-width="1.5" style="fill: var(--sl-color-bg); stroke: var(--sl-color-gray-5)"/>

        <!-- window chrome + file label -->
        <circle cx="90" cy="200" r="3" style="fill: var(--sl-color-gray-4)"/>
        <circle cx="100" cy="200" r="3" style="fill: var(--sl-color-gray-4)"/>
        <circle cx="110" cy="200" r="3" style="fill: var(--sl-color-gray-4)"/>
        <text class="muted" x="124" y="204" font-size="12">marketplace.json</text>

        <!-- fail-closed badge: a supporting feature, not the subject -->
        <circle cx="370" cy="202" r="8.5" fill="none" stroke-width="1.5" style="stroke: var(--mif-valid)"/>
        <path d="M366 202 L369 205.5 L375 197.5" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round" style="stroke: var(--mif-valid)"/>
        <text x="386" y="206" font-size="10.5" style="fill: var(--mif-valid)">fail-closed</text>

        <line x1="86" y1="214" x2="474" y2="214" stroke-width="1" style="stroke: var(--sl-color-hairline)"/>

        <!-- Row 1: mif-docs (real, flagship) -->
        <circle cx="100" cy="240" r="5" style="fill: var(--mif-human)"/>
        <text class="primary" x="116" y="245" font-size="16" font-weight="700">mif-docs</text>
        <path d="M234 240 L241 247 L256 228" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" style="stroke: var(--mif-valid)"/>
        <text x="264" y="245" font-size="12" style="fill: var(--mif-valid)">attested</text>
        <text class="muted" x="454" y="245" text-anchor="end" font-size="11">docs</text>

        <!-- Row 2: modeled-information-format (real, second entry) -->
        <circle cx="100" cy="272" r="5" style="fill: var(--mif-machine)"/>
        <text class="secondary" x="116" y="277" font-size="13.5">modeled-information-format</text>
        <path d="M374 272 L381 279 L396 260" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" style="stroke: var(--mif-valid)"/>
        <text x="404" y="277" font-size="12" style="fill: var(--mif-valid)">attested</text>

        <!-- Row 3: still growing (dashed, matches the +new convention) -->
        <circle cx="100" cy="304" r="5" fill="none" stroke-width="2" stroke-dasharray="2.5 2.5" style="stroke: var(--mif-human)"/>
        <text class="muted" x="116" y="309" font-size="12.5" letter-spacing="0.02em">+ admitted on next verify</text>

        <rect x="114" y="362" width="332" height="30" rx="15" style="fill: var(--sl-color-gray-7); stroke: var(--sl-color-gray-5)"/>
        <circle cx="138.5" cy="377" r="4.5" style="fill: var(--mif-human)"/>
        <text x="154.5" y="381" font-size="12.5" textLength="271" lengthAdjust="spacing" xml:space="preserve"><tspan class="human-text">plugins</tspan><tspan class="secondary">  ·  verified before listing</tspan></text>
      </svg>
  actions:
    - text: Add a plugin
      link: how-to/add-a-plugin/
      icon: right-arrow
    - text: Registered plugins
      link: reference/registered-plugins/
      variant: minimal
    - text: Verify a release
      link: security/verify/
      variant: minimal
    - text: MIF home
      link: https://modeled-information-format.github.io/
      icon: external
      variant: minimal
    - text: Specification
      link: https://mif-spec.dev/introduction/
      icon: external
      variant: minimal
provenance:
  '@type': Provenance
  agent: claude-code/claude-sonnet-5
  wasGeneratedBy:
    '@id': urn:mif:activity:claude-code-session:0cbc1511-6559-422f-9909-b895e058b431
    '@type': prov:Activity
  trustLevel: user_stated
  agentVersion: 2.1.209
modified: '2026-12-23T00:00:00Z'
---

The plugin marketplace of the Modeled Information Format (MIF) org, for Claude
Code, GitHub Copilot CLI, and Codex.

## How admission works

A plugin is listed only after its pinned release resolves to a real plugin and
its SLSA attestation verifies fail-closed — no attestation, no listing.

```mermaid
graph LR
  rel["Tagged release<br/>(SHA-pinned)"] --> att["SLSA build<br/>provenance"]
  att --> adm{"catalog-admission<br/>verify"}
  adm -->|resolves + verifies| ok["Admitted to catalog"]
  adm -->|fails| no["Rejected (fail-closed)"]
```

Each catalog entry pins a plugin to a `ref` + full-length commit `sha`; the
`catalog-admission` workflow re-resolves the pin and verifies the release
attestation before the plugin appears. Read
[how to add a plugin](how-to/add-a-plugin/) to submit one, or
[verify a release](security/verify/) to check an artifact yourself.
