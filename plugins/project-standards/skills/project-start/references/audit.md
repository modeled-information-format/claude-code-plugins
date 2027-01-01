# Audit reference

The audit reads the files Git knows about: tracked ones, and new ones that are
not ignored. It skips other people's code and build output: `node_modules`,
`vendor`, `target`, `dist`, and `.venv`. It also skips samples:
`__fixtures__`, `testdata`, `test-data`, and `test_data` anywhere; `fixtures`
inside a test folder (`test`, `tests`, `__tests__`, `spec`, `e2e`); the
`assets` folder beside a skill's `SKILL.md`; and the `evals` folder beside a
plugin's `.claude-plugin`. A folder named `fixtures`, `assets`, or `evals`
anywhere else is read as the project's own code. A sample may be broken
on purpose, and a template for copying is not in use, so neither says anything
about the repository. Three checks read the skipped folders too: `adr-folder`
and `adr-name` look for decision records everywhere, and `layout-env-file`
reads the sample folders, because a credential committed with test data is as
public as any other. It runs no project code, not even a program named in the repository's
Git settings, and makes no network request.

## Checks

A `required` finding makes the audit exit 1. `advice` does not. A rule that the
owner's style guide states, and that this audit checks, is `required`. A rule that only these skills state
is `advice`: the files for agents, the `check` command, the docs index, the
form of a decision record, and a page's declared mode. So is a check that can
only guess: whether a release attests. The structured-madr
validator in CI, not this audit, holds a record to its form. Findings are
reported in this order, most serious first. Fixing one can reveal another: a new
lockfile, for example, needs a dependency scan.

| Check | Level | Finds |
|---|---|---|
| `step-cannot-fail` | required | A test or lint step followed by `\|\| true` or `\|\| echo` |
| `ci-install` | required | A workflow that runs npm scripts without `npm ci` |
| `tests-present` | required | Code with no tests |
| `layout-env-file` | required | An environment file that Git does not ignore |
| `ci-pins` | required | An action not pinned to a full commit SHA, folded references included |
| `ci-permissions` | required | A workflow with no top-level `permissions` |
| `ci-secret-scan` | required | No workflow that runs Gitleaks or TruffleHog |
| `release-trigger` | required | Files uploaded after a release is already public |
| `coverage-threshold` | required | No coverage threshold in any configuration |
| `layout-readme` | required | No `README.md` |
| `layout-license` | required | No `LICENSE`. One that is already there is left alone, MIT or not |
| `layout-readme-opening` | required | A README that does not open with the centered `.github/social-preview.png` and its alt text, the project name as the H1, then a badge row; or that image missing |
| `layout-contributing` | required | No `CONTRIBUTING.md` at the root |
| `layout-editorconfig` | required | No `.editorconfig` |
| `layout-markdownlint` | required | No markdownlint configuration at the root named `.markdownlint.json`, `.markdownlint.jsonc`, `.markdownlint.yaml`, `.markdownlint-cli2.jsonc`, or `.markdownlint-cli2.yaml` |
| `layout-security` | required | No `SECURITY.md` at the root. One in `.github/` does not count |
| `layout-agents` | advice | No `AGENTS.md` |
| `layout-claude-import` | advice | No `CLAUDE.md`, or one that does not import `@AGENTS.md` |
| `layout-gate` | advice | No `check` or no `gate` recipe or script |
| `layout-gitignore` | required | No `.gitignore` |
| `docs-changelog` | required | No `CHANGELOG.md`, or no `[Unreleased]` section |
| `docs-index` | advice | No `docs/README.md` |
| `docs-mode-folders` | required | A Diátaxis folder with another name, such as `tutorial`, `guides`, or `references`, or one that holds no document, under `docs` or a site's `src/content/docs` |
| `docs-mode-declared` | advice | A page with no `diataxis_type`, or one that differs from its folder |
| `adr-folder` | required | Decision records outside `docs/adr`: Markdown in any other folder named `adr`, `adrs`, or `decisions`, apart from tests, fixtures, evals, and skills |
| `adr-name` | required | A file in `docs/adr`, other than `README.md`, whose name is not `ADR-NNN-kebab-title.md`, or a number used twice |
| `adr-form` | advice | Missing fields or headings, an unknown status, a long description |
| `ci-present` | required | No workflow |
| `ci-actionlint` | required | Nothing that runs actionlint, in a workflow, a local action, or the task runner |
| `ci-dependency-scan` | required | A lockfile that nothing scans for known vulnerabilities |
| `ci-shellcheck` | required | Shell scripts that nothing checks |
| `ci-dependabot` | required | No Dependabot file, or an ecosystem it leaves out |
| `ci-waiver-expiry` | required | An OSV waiver with no `ignoreUntil` date |
| `ci-sample-vex` | required | A template's sample vulnerability still in `.vex/` |
| `ci-node-version` | required | A Node version that floats, such as `lts/*` |
| `release-attest` | advice | A workflow that publishes a release, a package, or an image with no attestation step in sight, or one that attests with no verification step in sight |
| `hooks-present` | advice | No `.githooks/pre-commit` |
| `rust-workspace` | required | Not a virtual workspace, another edition, or no `rust-version` |
| `rust-lints` | required | `unsafe` not forbidden, lints not denied, or a crate that does not inherit them |
| `rust-files` | required | No `Cargo.lock`, `clippy.toml`, `rustfmt.toml`, or `deny.toml` |
| `ts-strict` | required | A strict flag that is off in any `tsconfig*.json`, or turned off in one that extends another |
| `node-package` | required | Not ESM, no `engines.node`, inexact versions, or no lockfile |
| `ts-lint` | required | TypeScript without an ESLint configuration |
| `ts-file-names` | advice | `.ts` files in `src` or `tests` named in camelCase |
| `python-tools` | required | Python without ruff, strict mypy, or `uv.lock` |
| `shell-strict` | required | A bash script without `set -euo pipefail`, or without `-e` and no comment that says why |
| `plugin-overrides` | required | npm `overrides` beside a Claude Code plugin manifest |

The audit does not check repository settings on GitHub, whether a pinned SHA
exists, whether links work, [whether the project does more work than it must](workload.md), whether the tests are any good, whether a README says
anything useful past its opening, what a required file says, whether a lint
configuration matches the copy it came from, whether decision record numbers run
in sequence, the colors and versions of a documentation site, or whether
documentation is true.

It checks the style guide's rules on files, folders, and names, and no more of
that guide. These it leaves to the owner's style check: banned words, hex colors
in a site's source files, the lock file of a shared stylesheet, and the names of
links inside a site's content folder. A repository that passes this audit can
still fail that check.

For a release, `release-attest` makes one claim: a workflow publishes, and
nothing it can reach shows any sign of attestation, or it shows one and no
sign of verification. It is advice and never fails the audit.

It reads each workflow as YAML: its jobs, their steps, and the commands in
each `run:` script, split the way a shell splits them. A comment, a name, a
description, a quoted argument, an `echo`, a dry run, and a draft release are
not a publish. It knows the forms listed here, and guesses at no other.

| It looks for | The forms it knows |
|---|---|
| A publish | `publish` from `npm`, `pnpm`, `yarn`, `bun`, `lerna`, `changeset`, `cargo`, `uv`, `poetry`, `hatch`, `flit`, `pdm`, or `maturin`; `twine upload`; `push` from `docker`, `podman`, `docker-compose`, `gem`, `helm`, `oras`, or `crane`; a `docker` build or bake that pushes; `goreleaser`, alone or with `release`; `gh release create`, `upload`, or an `edit` that ends a draft; the release, image, PyPI, and GoReleaser actions; and the changesets action when it is given a `publish` command |
| A sign of attestation | The `actions/attest` family; the SLSA generator; `cosign sign` or `attest`; a central attest or sign workflow; BuildKit for an image it builds and pushes, unless the step turns provenance off by flag, by input, or by `BUILDX_NO_DEFAULT_ATTESTATIONS`; the PyPI action under Trusted Publishing; and, for an npm publish only, npm provenance by flag, by `NPM_CONFIG_PROVENANCE`, by `npm config set`, by `.npmrc`, or by a package's `publishConfig` |
| A sign of verification | `gh attestation verify`; `gh release verify`; `cosign verify`; `slsa-verifier verify-*`; `npm audit signatures`; a central verify workflow |

A command is found behind these, and behind nothing else:

- a wrapper: `sudo`, `env`, `timeout`, `nice`, `xargs`, `time`, `command`,
  `exec`, `nohup`, `npx`, `bunx`, `uvx`, `pipx run`, `corepack`,
  `python -m`, and `find -exec`;
- a runner, with the tool as the next word: `npm exec`, `pnpm exec`, `dlx`,
  or `run`, `yarn exec`, `dlx`, or `run`, `bun x` or `run`, `uv run`,
  `uv tool run`, `poetry run`, `pdm run`, `hatch run`, `lerna exec` or
  `run`, and `pnpm recursive`;
- a script given to `eval`, to `sh -c`, or to a shell by here-document, and
  the body of a shell function;
- `$( )`, backticks, and `<( )`;
- a local action or a local workflow that a step calls.

A step whose shell is PowerShell, by its own `shell`, by `defaults`, or by a
Windows runner, has its backtick line joins and its backslashes read as
PowerShell reads them, and no more of PowerShell than that.

With a workflow are read the workflows that call it, the workflows whose run
starts it or any of those, and the workflows their runs start
(`workflow_run`). A `release` trigger joins nothing, because a release made
with the run's own token starts no workflow. A workflow whose only trigger is
`workflow_call`, called here by none or only by others like it, gets no
finding, since its caller is not here to read. When any workflow, or a local
file one of them calls, cannot be read as YAML, the check says nothing about
the repository, since the unread file may attest or verify for the rest.

The check goes no further than a sign. It does not check any of these:

- that an attestation covers the very thing published, so an attested release
  beside an unattested image gets no finding;
- that a verification is of this release's own files;
- that a provenance setting reaches the command that publishes;
- whether each gate's verdict is among the attestations, whether verification
  reads the verdict, or whether verification comes before publishing.

It does not see a publish, an attestation, or a verification written in a form
not listed above. Known ones:

- another wrapper, such as `op run`, `mise exec`, `bundle exec`,
  `nix develop -c`, or `doas`;
- a task runner recipe, a package script, a script file, or a workflow or an
  action of another repository;
- an option the check does not know that stands, with a value of its own,
  between a tool and its subcommand;
- `yarn workspace <name> publish`;
- a subcommand that a variable or an expression gives, except GoReleaser's;
- a provenance setting whose value a variable or an expression gives in a
  script;
- `BUILDX_NO_DEFAULT_ATTESTATIONS` set by one step for another;
- a here-document piped to a shell, where the command that opens it is not
  the shell;
- PowerShell syntax past line joins and backslashes, such as a parenthesized
  argument.

The `releases` skill holds the full rule; this check only points at the
releases most likely to break it.

The checks for actionlint, ShellCheck, a secret scan, and a dependency scan
look for the tool's name in the repository's workflows, local actions, and task
runner. A call to a central workflow counts when its file name holds the name,
as `reusable-shellcheck.yml` does. When one central workflow runs several tools
under another name, the audit cannot tell, and reports each as missing: record
an exception for each check that workflow covers.

## Exceptions

When a project differs on purpose, record it in
`.config/project-standards/exceptions.json` (JSON, because the audit has no
dependencies and Node.js cannot read TOML):

```json
{
  "exceptions": [
    {
      "check": "adr-name",
      "path": "docs/adr/ADR-0003-one-file.md",
      "reason": "Linked from outside under this name. Renamed at the next release.",
      "expires": "2027-06-01"
    }
  ]
}
```

| Key | Required | Meaning |
|---|---|---|
| `check` | yes | The check's id |
| `reason` | yes | Why, for the next reader |
| `path` | no | Only this path; without it, every finding of the check |
| `expires` | no | The last day it holds, as YYYY-MM-DD. After it, the finding returns |

An unknown key or check is an error. Excepted findings are still listed, and do
not affect the exit code. Only the owner accepts an exception: propose it, do
not add it on your own.

When the owner's style check itself makes an exception, such as one repository
that keeps a published `docs/references` folder, record the same exception here
with its `path`, so that the audit and the check agree.

## Output

`--format json` prints one document: `version`, `checksRun`, `required`,
`advice`, `findings`, and `excepted`. Each finding has `check`, `level`, `path`,
`line`, `message`, and `skill`.

## Problems

### usage

Exit 2. An unknown option, format, or check prefix, or more than one repository.

### repository-unreadable

Exit 4. The folder does not exist, is not a Git repository, or holds a file that
cannot be read.

### exceptions-invalid

Exit 4. The message names the entry in the exceptions file and what is wrong.

### internal

Exit 70. A bug in the audit.
