# Changelog

All notable changes to this repository are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the marketplace releases follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Releases before this file was added, up to 0.7.2, are described on the
[releases page](https://github.com/modeled-information-format/claude-code-plugins/releases).

## [Unreleased]

## [0.17.0] - 2027-01-01

### Changed

- **[project-process]** 0.1.0: **`git-workflow` asks for less.** Important defects are still fixed without
  asking. A minor one is fixed where its lines are already being changed, and is otherwise listed. For
  review findings on an open pull request, you are asked which minor ones to fix.
- **[project-reviews]** 0.1.0: **`health-review` is no longer suggested.** It starts only when you ask for
  it. A review still fixes every confirmed defect.
- **[project-standards]** 0.15.0: **the process skills moved to a new plugin, `project-process`** 0.1.0:
  `git-workflow`, `stacked-prs`, `planning`, `releases`, `project-docs`, and the question hook. What they
  ask has not changed. **To keep them, install it:**
  `claude plugin install project-process@modeled-information-format`.
- **[project-standards]** 0.15.0: **the review skills moved to a new plugin, `project-reviews`** 0.1.0:
  `health-review`, `session-review`, and the session review hook. Their names are now
  `/project-reviews:health-review` and `/project-reviews:session-review`. **To keep them, install it:**
  `claude plugin install project-reviews@modeled-information-format`.

## [0.16.0] - 2027-01-01

### Changed

- **[project-standards]** 0.14.0: **`health-review` runs the project's checks once, when nothing else
  is open**, and no longer at its start or after each batch of fixes. A record that has a `bar.check`
  still works, and `status` ignores that field.
- Releases of this repository no longer need a local `npm run release`. `release.yml` still runs the
  full checks before it builds or signs anything.

### Removed

- **[project-standards]** 0.14.0: **the rules about when `check`, `gate`, and `release` must run are
  gone.** One is left: the checks run once, on the finished work, before it merges to `main`. Nothing
  is required at a commit, at the end of a phase, or on your computer before a release. The
  release workflow still runs the full checks before it attests anything.
- **[project-standards]** 0.14.0: the Git hook templates, the `hooks` recipe, and the audit's
  `hooks-present` advice. **Hooks that you copied keep running: to stop them, run
  `git config --unset core.hooksPath` in each clone.** Remove any exception for `hooks-present`.

## [0.15.1] - 2027-01-01

### Removed

- **[project-standards]** 0.13.1: **nothing has to run before a push any more.** `git-workflow`,
  `testing`, `stacked-prs`, and `health-review` no longer ask for `check`, the tests, a `low` code
  review, and `gate` before a pull request or a stack is pushed. CI runs `gate` on each pull request.
  A release pull request still needs the full `release` level first, and the commit hooks still run
  `check`.

## [0.15.0] - 2026-12-31

### Added

- **[project-standards]** 0.13.0: **a review of a repository asks whether it does more work than it
  must**, such as: does it build the binary more often than it must? Does it try to do too many
  things? Each answer comes with its evidence, and what to remove is your choice.
- **[project-standards]** 0.13.0: `releases` has **a template for a release runbook**, as a MIF
  document. Its first part runs the full checks before the release pull request is pushed.

### Changed

- **[project-standards]** 0.13.0: **the heavy checks move out of development and into the release
  cycle.** `check` and `gate`, and so pull requests, no longer build, test, measure coverage, or
  build documentation. `release` does all of it: on your computer before the release pull request
  is pushed, and again in the release workflow before anything is attested. **To take this up,
  copy the `justfile` or `package.json` levels and the two workflow templates again.**
- **[project-standards]** 0.13.0: a release builds the binary once, and every later step uses that
  file. A dry run of the release workflow is needed only before the first release, or when the
  workflow or its tools changed.
- **[project-standards]** 0.13.0: the Rust template builds what ships with the default features, and
  uses `--locked` in every step. The Python template also tests the oldest supported version.
- **[project-standards]** 0.13.0: the CI template tests pull requests from Dependabot, and no others.
  `health-review` names the project's tests beside its `gate`, which no longer holds them.
- Pull requests here no longer run the plugins' tests, except those from Dependabot.
  `npm run release` runs the full checks, and `release.yml` runs it before it builds or signs.

## [0.14.0] - 2026-12-31

### Changed

- **[project-standards]** 0.12.0: **checks have three levels, and the longest run least
  often.** `check`, within 2 minutes, runs at every commit and after review fixes. `gate`,
  within 15 minutes, runs at the end of a phase, once before a pull request or a stack is
  published, and in CI. `release` runs before a release only. Until now, one command ran
  everything, each time. After a failure, only the steps that need it are run again.
- **[project-standards]** 0.12.0: `health-review` asks for `check` after each batch of fixes,
  and for `gate` once, before it closes. A record without the new `bar.check` works as before.
- **[project-standards]** 0.12.0: the Git hook templates run `check` at each commit, and
  **nothing at push**. The audit gives advice where a project has no `gate` command.

### Fixed

- **[project-standards]** 0.12.0: the Git hook templates clear the variables that Git sets for
  a hook. In a linked worktree, a test that made a repository of its own could commit to
  yours instead. **Copy the hooks again** in a project that has the earlier ones.

## [0.13.0] - 2026-12-31

### Added

- **[project-standards]** 0.11.0: the `AGENTS.md` template has a **"Code navigation (LSP)"
  section**, which tells an agent when to use its language server tool and how to load it.
  In a repository with code that lacks the section, an agent offers to add it, and does
  so only with your consent.

## [0.12.0] - 2026-12-30

### Added

- **[project-standards]** 0.10.0: **a new tool, `session-review`**, counts what keeps going
  wrong across your Claude Code sessions, keeps your decisions, and shows whether a fix
  helped. After your first scan, a hook repeats it daily and tells you once about each new
  problem; `PROJECT_STANDARDS_REVIEW=off` turns that off. It changes nothing without your yes.
- **[project-standards]** 0.9.0: **a hook sends an agent back when it asks you something in
  text**, so that the question comes through the question tool. It does so once in a turn, and
  not in a run with nobody there to answer. Set `PROJECT_STANDARDS_ASK=off` to turn it off.
- **[project-standards]** 0.9.0: the `rust` skill states the limit of four nesting levels, how
  they are counted, and what to do instead. Before, only Clippy knew it.

### Fixed

- **[Release]** a run of `release.yml` started by hand signs, attests, and publishes
  nothing, on any ref. Until now, one started on a version tag published, and one
  started on a branch signed and attested. `CONTRIBUTING.md` says how to repeat a
  release that failed.

### Security

- **[Catalog admission]** the tag that an external entry names must now point to the
  commit that the entry pins. Until now, the check verified the release of the tag and did
  not compare the two. The guide to adding a plugin now looks up the commit of an
  annotated tag correctly.
- **[Catalog admission]** the verified artifact must be built from the pinned commit. An
  entry for this repository that names a `ref` or a `sha` is verified as any other. In
  both catalogs, `repo` and `url` of one entry must name the same github.com repository,
  a directory is read only from the `path` of a `git-subdir` source, as a plain path. A
  source type that cannot be verified, such as `npm`, `archive` or `command`, is refused.
- **[Catalog admission]** a plugin stored in this repository is refused as soon as the
  repository has a Git submodule. The manifest review reports a source type that cannot be
  verified, as `MR010`.

## [0.11.0] - 2026-12-29

### Added

- **[project-standards]** 0.8.0: evals that show when a review stops: after a pass with only
  minor findings, not after a security hole, and after one round of documents that need only
  better wording.

### Changed

- **[project-standards]** 0.8.0: **in `health-review` and `project-docs`, only an important
  defect leads to another review.** Minor findings are all still fixed, but a pass that finds
  nothing else means that the work is healthy, however many there are. The first pass runs at
  `medium` instead of `low`. A review of a change can now take one pass, where it always took
  three.
- **[project-standards]** 0.8.0: **fewer defects are rated important in a health review**: those
  that lose or damage data, open a security hole, publish something wrong, or make a main task
  fail or give a wrong result with no easy way around it. Before, all that normal use could run
  into was important. In `project-docs`, a defect is important if a reader who follows the page
  fails, gets a wrong result, loses data, or opens a security hole.
- **[project-standards]** 0.8.0: a review that began at `low` before this version goes on from
  where it was.
- **[project-standards]** 0.7.1: an agent starts `health-review` when the owner has asked for
  it or told the agent to continue, and otherwise suggests it once. Until now, only the owner
  could start it.

## [0.10.0] - 2026-12-27

### Added

- **[project-standards]** 0.7.0: the `stacked-prs` skill splits work that builds on itself
  into a stack of small pull requests, with GitHub's `gh stack`, from the first branch to
  one merge. A script stops before a step that would lose commits or merge a part that was
  not checked, and says afterwards whether everything arrived. It needs the `gh stack`
  extension, and asks before it installs it.
- **[project-standards]** 0.7.0: `health.mjs moved` lets the record of a health review
  follow a rebase. A commit whose change became another one is read again.

### Changed

- **[project-standards]** 0.7.0: **a stack is merged with a squash for each part, and no
  longer with a rebase merge through its top pull request.** Every part ends as merged.
- **[project-standards]** 0.7.0: `project-docs` starts the stack before it writes, and writes
  each group in its own part. **`docs.mjs stack` reads the stack itself, so `--base`,
  `--finished`, and `--branch` are gone.**
- **[project-standards]** 0.7.0: `health-review` puts each cause into its own part while the
  review runs. Each phase of a change is one part.

## [0.9.0] - 2026-12-27

### Added

- **[project-standards]** 0.6.0: the `project-docs` skill establishes, updates,
  audits, improves, and cleans up a project's documentation. A script checks
  links, paths, commands, MIF fields, and signs of hard text before anyone reads.
  With `--base` it finds the documents that new work affects, also those that
  the work did not touch. The Git history ranks the pages, so that those whose code
  moved on are read first. Reviews rise from `low` to `high` only while the
  findings call for it, and the owner closes them. It works in any assistant
  that supports skills, and needs Git and Node 22 or later.
- **[project-standards]** 0.6.0: the `documentation` skill shows the MIF fields
  that each page under `docs/` starts with.

### Changed

- **[project-standards]** 0.6.0: work that is delivered as stacked pull requests is reviewed in
  small parts and merged once, through the top pull request, where the repository allows it.
  `project-docs` and `health-review` look up the merge rules and how long the checks take, and
  tell the owner the cost before the plan is agreed.
- **[project-standards]** 0.6.0: `health-review` groups its fixes by cause and not by round,
  checks the stack before the push, and delivers it when the owner closes the review.

## [0.8.0] - 2026-12-27

### Added

- **[project-standards]** 0.5.0: `health-review` reviews a change in a counted number of
  steps, at most six passes for each slice, so that it always ends. After two reviews of
  the change, it checks only the fixes, then reads the whole change once more. Work in
  phases takes at most four passes for each phase and one full read after the last
  (`--steps`). Minor defects never add a pass, and `--older` says which defects from
  before the change are fixed. Only changed lines have to be read. Records made earlier
  keep the rules they began with.
- **[project-standards]** 0.4.0: the `git-workflow` skill has every change reviewed
  with `/code-review low`, and what it finds fixed, before a pull request is opened.
  It suggests `health-review` before the pull request opens, or a `medium` review once
  it is open, and does not repeat a review that was already done.
- `CONTRIBUTING.md`, this `CHANGELOG.md`, `.editorconfig` and
  `.markdownlint.json`, the root files the org style guide requires. The last
  two are copies of the canonical files in `modeled-information-format/.github`.
- The `style-gate` workflow, which runs the org style check on every pull
  request.
- **[Site]**: the favicon, and a Specification link among the home page's hero
  actions.
- **[project-standards]**: audit checks `layout-readme-opening`,
  `layout-contributing`, `layout-editorconfig` and `layout-markdownlint`.
- The `plugin-tests` job audits this repository with `project-standards` and
  fails on a required finding. One exception is recorded in
  `.config/project-standards/exceptions.json`: `scripts/check_catalogs.py` has
  no Python toolchain, until 2027-06-30.
- **[project-standards]** 0.4.0: the `health-review` skill, which takes a
  finished codebase or a large changeset to an agreed health bar. It starts
  `/code-review` at low effort, fixes everything it finds, and lets the findings
  decide what follows: three or more important defects repeat the level, one or two
  raise it, and none at `medium` or above means the work is healthy. The owner closes
  every review: they get the facts and a judgement, and choose to go ahead, add passes,
  or hold. The fixes become small
  stacked pull requests. `--passes` sets the most passes it may use, and `--auto` lets it take its own recommendations and list them.
  For a project still being built, it checks the design and pauses once `low` settles. Its script keeps the record, proves from the review's log
  which files were read, and says what is still missing. A pass budget, agreed with
  the plan, limits the work. Only the owner can start it.
- **[project-standards]** 0.3.1: audit check `release-attest`, as advice. It
  reports a workflow that publishes with no sign of attestation in sight, or
  that attests with no sign of verification in sight. It reads each workflow
  as YAML and each script as shell commands, and follows local actions and
  workflows. It does not check that an attestation covers the very thing
  published, and it never fails the audit.
- **[project-standards]** 0.3.0: the `releases` skill lists what a release
  attests: provenance, an SBOM, a signature, a vulnerability report, and the
  verdict of each gate. Verification reads the verdict. The `SECURITY.md`
  template gains the command that verifies a gate verdict, as a comment to
  turn on where the release attests verdicts.

### Changed

- **[project-standards]** 0.3.0: the audit skips samples: `__fixtures__`,
  `testdata`, `test-data`, and `test_data` anywhere, `fixtures` inside a test
  folder, the `assets` folder beside a skill's `SKILL.md`, and a plugin's
  `evals` folder. A folder that is only named like one is still read. An
  environment file is reported in a sample folder too.
- **[project-standards]** 0.3.0: a new repository starts from the owner's
  repository template where there is one, and calls the owner's central
  workflows where there are any. The CI and release templates in the skills are
  for a repository that stands alone.
- **[project-standards]** 0.3.0: a documentation site deploys on merge to
  `main`. Before, the skill said to publish on release only.
- **[project-standards]** 0.3.0: the shell templates and Git hooks are indented
  with four spaces, as the canonical `.editorconfig` says. Before, two.
- **[project-standards]** 0.3.0: the README and the decision log say the skills
  follow the owner's written style guide where one exists. The audit reference
  lists the style guide's rules that the audit does not check.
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
