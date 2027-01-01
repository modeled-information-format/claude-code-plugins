---
name: ci-security
description: The owner's standard for GitHub Actions, security scanning, and supply chain - SHA-pinned actions, least-privilege permissions, required checks, CodeQL, OSV, Trivy, secret scanning, Dependabot, vulnerability waivers, containers, and repository settings. Use whenever creating or editing a workflow, adding a third-party action or dependency, handling a scanner finding or advisory, setting branch protection, writing a Dockerfile, or reviewing a repository's security.
argument-hint: "<the workflow, scanner finding, or repository>"
---

# CI and security

Where the owner keeps central reusable workflows, call them by SHA, the style
check included, and copy no job from `assets/ci.yml`. The audit finds a tool by
its name, so a central workflow that runs several under another name needs an
exception for each check it covers (see `references/audit.md` in
`project-start`). In a repository that
stands alone, start from [assets/ci.yml](assets/ci.yml),
[assets/dependabot.yml](assets/dependabot.yml), and
[assets/check-pins.sh](assets/check-pins.sh), which `check` runs. Replace every `<full-sha>` with
one you have looked up.

## Workflows

- **Pin every `uses:` to a full 40-character commit SHA**, with the version in a
  comment on the same line: `uses: owner/action@<sha> # v4.2.0`. Tags can be
  moved to malicious code, and have been. Confirm the SHA exists upstream:
  `gh api repos/OWNER/REPO/commits/SHA`. A well-formed SHA is not proof.
- Keep the reference on the `uses:` line. A folded `uses: >-` hides it from
  most pin checks, though not from this one.
- `permissions: contents: read` at the top. Widen one job at a time, with a
  comment that says why.
- Pass `${{ }}` values through `env:`. Never put one inside a script.
- Run `actionlint` and ShellCheck, and let both block.
- CI cancels an older run of the same branch. Deploys and releases never do.
- Put no path filter on a required check: one that never reports blocks the pull
  request for good.
- Tools: use what the runner has, then a pinned action, then download, verify,
  and run. Never pipe a download to a shell. Prefer `gh` to a new action.
- With several repositories, keep the checks in one central repository as
  reusable workflows that the others call by SHA.
- Pin the runtime to an exact major, never `lts/*` or `latest`.

## Checks

| Check | For | Failure |
|---|---|---|
| Pins, actionlint, ShellCheck | Every repository | Blocks |
| The project's `gate`: no build, documentation, tests, or coverage | Every repository | Blocks |
| Secret scanning: Gitleaks and TruffleHog | Every repository | Blocks on a live secret |
| OSV | Any lockfile | Blocks |
| Dependency review (high and above) | Public repositories with a lockfile | Blocks |
| Decision record validation | Any `docs/adr/` | Blocks |
| CodeQL: `actions` plus the languages | Public repositories | Through code scanning |
| Trivy: images and configuration | Containers or infrastructure files | Images block at high |
| OpenSSF Scorecard | Public, on a schedule | Never required |

**Pull requests run `gate`, never `release`.** Builds, documentation, tests, coverage, and scans of
images run in the release cycle: locally before the release pull request, then in the release
workflow. See `testing` and `releases`. The exception is a pull request from Dependabot. Ask of every job whether it must run here, and whether it
builds what another job has built: [the questions](../project-start/references/workload.md).

Certain findings block; guesses go to code scanning for review.

## Exceptions

First upgrade. Then override the transitive version, linking the advisory. Waive
only when no fix exists. **Every waiver has an expiry date**, so the check fails
again and someone looks:

```toml
[[IgnoredVulns]]
id = "GHSA-xxxx-xxxx-xxxx"
ignoreUntil = 2027-03-01T00:00:00Z
reason = "No fixed release. Build-time only, never sees untrusted input. Remove when <condition>."
```

Keep the same waiver in step across tools that each need it. Where a tool has no
expiry field, put `expires: YYYY-MM-DD` in the comment beside it. Never lower a
threshold or turn a check off to pass.

Dependencies use permissive licenses or MPL-2.0. GPL and AGPL are not allowed.

## Dependabot

Weekly, for GitHub Actions and every ecosystem in the repository, with the prefix
`chore(deps)` and all actions in one group. Patch updates may merge themselves
once checks pass. A person merges the rest. Nobody runs the tests of these pull requests
locally, so CI does, for Dependabot only: the `dependabot-tests` job of the template. Make it a
required check. It is skipped for everyone else, which GitHub counts as passed.

## Repository settings

- `main`: pull request, passing up-to-date checks, resolved conversations, and
  linear history are required. **No approval count**, because a sole maintainer
  would have to override it every time. No force pushes or deletion.
- Squash merging only, for stacks too; no merge commits. Delete the branch on merge.
- Turn on secret scanning, push protection, immutable releases, and private
  vulnerability reporting. `SECURITY.md` sends people to the last one, so check
  that it is on.
- The default workflow token is read-only. Where it cannot do a job, use a GitHub
  App limited to that job, not a personal token.

Settings change the repository for everyone. Show the owner the commands and get
a yes before running them.

## Containers

Multi-stage, base images pinned by digest with the tag kept for readers, a
minimal runtime image with no shell, and `USER nonroot`. Scan the image before
pushing it.

## Secrets

Refer to a secret by name. Never print, log, or commit a value, and never ask for
one in a conversation. Publish to registries through trusted publishing (OIDC),
not stored tokens.
