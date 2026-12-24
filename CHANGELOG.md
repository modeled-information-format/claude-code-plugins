# Changelog

All notable changes to this repository are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the marketplace releases follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Releases before this file was added, up to 0.7.2, are described on the
[releases page](https://github.com/modeled-information-format/claude-code-plugins/releases).

## [Unreleased]

### Added

- `CONTRIBUTING.md`, this `CHANGELOG.md`, `.editorconfig` and
  `.markdownlint.json`, the root files the org style guide requires. The last
  two are copies of the canonical files in `modeled-information-format/.github`.
- The `style-gate` workflow, which runs the org style check on every pull
  request.
- **[Site]**: the favicon, and a Specification link among the home page's hero
  actions.
- **[project-standards]**: audit checks `layout-readme-opening`,
  `layout-contributing`, `layout-editorconfig` and `layout-markdownlint`.

### Changed

- Every reusable-workflow reference sits on its `uses:` line, as the org style
  guide says. Before, 27 were folded onto the next line with `uses: >-`.
- The site build in `deploy.yml` runs on Node.js 26, the active LTS and the
  version the plugin tests already use. Before, it ran on 24.
- `.vex/openvex.json` holds one true statement: the withdrawn advisory
  `GHSA-vfj7-8cjw-p6xm` does not affect the marketplace, because a release
  carries the lockfile entry for braces and none of its code. Before, it held the
  template's sample statement for `CVE-0000-00000`, which every release
  attested. The OpenVEX schema requires at least one statement.
- **[Site]**: the stylesheet is the canonical `mif-brand.css`, held as a locked
  copy (`src/styles/mif-brand.css.lock`). The light theme gains the brand's
  light accents. The home page's mark is drawn with the stylesheet's classes and
  variables, so it follows the theme.
- **[Site]**: Astro 7.5.3 and Starlight 0.43.4. The "MIF ecosystem" sidebar group
  matches the style guide: `research-harness-template` is retired and no longer
  listed.
- **[Site]**: the label at the foot of the home page's mark sits inside its
  pill. Before, "verified before listing" ran past the pill's right edge.
- **[Site]**: the home page's mark, its accessible text and the page
  description no longer name Claude Code as the marketplace's only tool. The
  caption reads "PLUGIN MARKETPLACE" and the pill "plugins · verified before
  listing", matching the page text: Claude Code, GitHub Copilot CLI and Codex.
  The README image's alt text and the first line of "Why an attested
  marketplace" say "plugin", not "Claude Code plugin".
- **[project-standards]** 0.2.0: the skills and the audit agree with the org
  style guide. Decision records live at `docs/adr/ADR-NNN-kebab-title.md`
  (before: `docs/decisions/NNNN-kebab-title.md`), and the template is
  `ADR-000-template.md`. The tutorial folder is `tutorials`. A Diátaxis folder
  that holds no document is a finding. The README opens with the social preview
  image, the project name and the badge row. An existing license that is not
  MIT is no longer a finding. A repository that passed the 0.1.0 audit needs
  these changes to pass this one.
- **[project-standards]** 0.2.0: a rule the org style guide does not state is
  advice in the audit, never a required finding: `AGENTS.md`, `CLAUDE.md`, the
  `check` command, `docs/README.md`, the form of a decision record, and
  `diataxis_type`. A plan may sit in `docs/specs/<topic>/` or in
  `docs/plans/<topic>/`. `docs/references` is a wrong folder name again: the
  folder is `docs/reference`.
- The social preview image reads "Attested plugins, signed & verified.", and
  the catalog description names Claude Code, GitHub Copilot CLI and Codex. The
  marketplace is not for Claude Code alone.
- **[project-standards]** 0.2.0: the record validator step, in the CI template
  and in `decision-records`, passes `pattern: "ADR-*.md"`, so `docs/adr/README.md`
  is not read as a record. `layout-security` needs `SECURITY.md` at the root; one
  in `.github/` no longer counts. `adr-folder` and `adr-name` look in `vendor`,
  `target` and `.venv` too, as the org style check does.

### Removed

- The `osv-scanner.toml` waiver for `GHSA-vfj7-8cjw-p6xm` (braces 3.0.3). Its
  publisher withdrew the advisory on 2026-10-23, and the scanner reported the
  waiver as unused. The file now holds no waivers, and shows the form a new one
  takes, with an end date.
