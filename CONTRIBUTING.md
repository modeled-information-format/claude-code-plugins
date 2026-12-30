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

```bash
# The two catalogs agree.
python3 scripts/check_catalogs.py

# Admission refuses a pin that is not the commit of the verified release, and a source
# that does not name one repository. Needs an authenticated gh.
node --test scripts/admission-pin.test.mjs scripts/check-catalogs.test.mjs

# The marketplace and each plugin stored here are valid.
claude plugin validate .
for plugin in plugins/*/; do claude plugin validate "$plugin"; done

# The plugins' tests.
(cd plugins/project-standards && node --test tests/*.test.mjs)
(cd plugins/mif-mcp && node --test tests/*.test.mjs)

# The release workflow publishes only for a pushed version tag.
node --test scripts/release-workflow.test.mjs

# The site builds.
npm ci && npm run build
```

CI runs the same checks, the quality gates in
[Gates](docs/reference/gates.md), and the org `style-gate`, which holds every
repository to the
[style guide](https://github.com/modeled-information-format/.github/blob/main/STYLE-GUIDE.md).

## Pull requests

- Branch from a freshly fetched `main`. Do not push to `main`.
- Write the title as a Conventional Commit, such as
  `fix(project-standards): accept a comment before the README image`.
- Say what changed, what you checked, and what you did not check.
- An external plugin is admitted only when its attestation verifies. A pull
  request cannot waive that.

## Release

Pushing a version tag, such as `v1.2.3`, starts
[`release.yml`](.github/workflows/release.yml), which signs, attests, verifies, and
publishes the release.

A run of that workflow started by hand is a dry run, on a branch and on a version
tag alike. It builds the tarball, generates the SBOM, and runs the gates. It signs,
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
