# Contributing to claude-code-plugins

This repository holds the `modeled-information-format` plugin marketplace: the
catalogs, the plugins stored here, and the documentation site. Changes reach
`main` through a pull request.

## What to change where

| Change | Where | Read first |
| --- | --- | --- |
| List a plugin, or move a pin | `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json`, together | [Add a plugin](docs/how-to/add-a-plugin.md) |
| A plugin stored here | `plugins/<name>/`, with its tests | That plugin's `README.md` |
| Documentation | `docs/`, in the Diátaxis folder that fits | [Documentation index](docs/README.md) |
| Site theme | Nothing here: `src/styles/mif-brand.css` is a locked copy | [Style guide](https://github.com/modeled-information-format/.github/blob/main/STYLE-GUIDE.md) |
| A workflow | `.github/workflows/`, every action pinned to a full commit SHA | [Gates](docs/reference/gates.md) |

When a plugin stored here changes, raise the `version` in its
`.claude-plugin/plugin.json` and in
[Registered plugins](docs/reference/registered-plugins.md), and add a line to
[CHANGELOG.md](CHANGELOG.md) under `[Unreleased]`.

## Check before you open a pull request

Run the tests of what you changed, and the quick checks:

```bash
# The two catalogs agree.
python3 scripts/check_catalogs.py

# The marketplace and each plugin stored here are valid.
npm run validate

# The tests of what you changed: one of these, or one test file. test:standards needs
# the gh-stack extension, and test:scripts needs an authenticated gh.
npm run test:standards
npm run test:mif-mcp
npm run test:scripts

# The site builds, if you changed docs/, src/, the Astro configuration, or a dependency.
# It deploys when the change merges, and CI does not build it first.
npm ci && npm run build
```

CI keeps pull requests light. It runs the scans and validation in
[Gates](docs/reference/gates.md), and the org `style-gate`, which holds every
repository to the
[style guide](https://github.com/modeled-information-format/.github/blob/main/STYLE-GUIDE.md).
It does not run the plugins' tests, except for Dependabot, so say in the pull request which
tests you ran. The full checks belong to a release.

## Pull requests

- Branch from a freshly fetched `main`. Do not push to `main`.
- Write the title as a Conventional Commit, such as
  `fix(project-standards): accept a comment before the README image`.
- Say what changed, what you checked, and what you did not check.
- An external plugin is admitted only when its attestation verifies. A pull
  request cannot waive that.

## Release

1. On a branch, move `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md) into a dated section,
   and commit.
2. Run the full checks on that commit, before you push it: every test with coverage, the
   catalogs, the validation, the audit, and the site build. They need an authenticated
   `gh`, the `gh-stack` extension, and `claude`.

   ```bash
   npm ci && npm run release
   ```

   If a step fails, fix it and commit, then finish with one complete run on the last commit.
3. Push, and open the pull request `chore(release): vX.Y.Z`. Name the commit that passed.
4. After the merge, run `git fetch origin`, then compare: `git diff --quiet <checked commit> <merged commit>`. If they
   differ, run the full checks again on the merged commit.
5. Start `release.yml` by hand, as a dry run, only if that workflow or a tool it installs
   changed since the last release.
6. Once the owner has approved it, push a signed version tag, such as `v1.2.3`, on the merged
   commit. It starts [`release.yml`](.github/workflows/release.yml), which runs the full checks
   again, then builds once, signs, attests, verifies, and publishes the release.

The security scans, such as Semgrep and Trivy, are not in `npm run release`. They run in CI on
each pull request, and again in `release.yml`.

A run of that workflow started by hand is a dry run, on a branch and on a version
tag alike. It runs the full checks, builds the tarball, generates the SBOM, and runs the gates. It signs,
attests, verifies, and publishes nothing.

Do not start it on the tag `v0.11.0` or an older one. GitHub takes the workflow file from
the ref that a run is started on, and those tags hold an earlier version of `release.yml`,
which can still sign and publish in a run started by hand.

To repeat a release that failed, re-run the run that the tag started. Do not start a
new one by hand:

```bash
gh run rerun <run-id> --failed
```

## Security

Report a vulnerability as [SECURITY.md](SECURITY.md) says, not in a public
issue.
