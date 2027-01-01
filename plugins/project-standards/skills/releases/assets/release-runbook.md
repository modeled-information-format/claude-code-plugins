---
id: <new lowercase UUID>
type: procedural
created: '<YYYY-MM-DDTHH:MM:SSZ>'
title: Release <project>
---
<!--
Copy to docs/runbooks/release.md. Fill in every <placeholder> from the release workflow and the
task runner, not from memory. Delete a line that does not apply, and this comment. Use
`npm run release` in place of `just release` in a Node project.
-->
# Release <project>

## Overview

This runbook takes `<project>` from finished work on `main` to a published, verified release.
`.github/workflows/<release.yml>` does the publishing. If the two disagree, the workflow is
right: correct this page.

The full checks run twice: on your computer before the release pull request is pushed, and in
the workflow before anything is attested. Ordinary pull requests run only the light `gate`.

## Before you start

- You can push branches and version tags to `<owner>/<repo>`, and `gh auth status` shows the
  right account.
- Git signs your commits and tags.
- These tools are installed: `<each tool that just release calls>`.
- `<Owner or role>` is available to approve the merge and the tag.

## When to release

Release when `[Unreleased]` in `CHANGELOG.md` has an entry that users need, and the last run of
CI on `main` passed:

```bash
gh run list --branch main --limit 5
```

## Prepare and check

1. Choose the version `X.Y.Z` by Semantic Versioning. Make a branch from an updated `main`:

   ```bash
   git fetch origin && git switch -c chore/release-X.Y.Z origin/main
   ```

2. Move `[Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z] - YYYY-MM-DD`. Write the version in
   `<each file that holds it>`. Commit.

   Expected: `git status --short` prints nothing.
3. **Run the full checks on that commit, before you push it:**

   ```bash
   git rev-parse HEAD
   just --time release
   ```

   Expected: every step passes, in about `<time>`. If one fails, fix it and commit, then finish
   with one complete run on the last commit. Do not push before it passes.
4. Push, and open the pull request. Put the checked commit, the result, and the time of each
   step in its description:

   ```bash
   git push -u origin chore/release-X.Y.Z
   gh pr create --title "chore(release): vX.Y.Z" --body-file <file with the result>
   ```

   Expected: the required checks pass.

## Publish

1. Get a yes to the merge, and merge.
2. Compare what you checked with what was merged:

   ```bash
   git fetch origin
   git diff --quiet <checked commit> <merged commit> && echo same
   ```

   Expected: `same`. If not, run `just --time release` again on the merged commit.
3. Only before the first release, or if the workflow or a tool it installs changed since the
   last one, do a dry run. It publishes nothing:

   ```bash
   gh workflow run <release.yml> --ref main
   ```

   Expected: the run passes, and no release appears.
4. Ask for a yes to the tag. Name the tag and the commit, say that the tag is signed, and say
   that publishing cannot be undone. Then:

   ```bash
   git tag -s vX.Y.Z -m "vX.Y.Z" <merged commit>
   git push origin vX.Y.Z
   ```

   Expected: a run of the release workflow starts. Never run `gh release create` by hand.
5. Find the run that the tag started, and watch it:

   ```bash
   gh run list --workflow <release.yml> --branch vX.Y.Z --limit 1
   gh run watch <run id> --exit-status
   ```

   Expected: it runs the full checks, builds once, attests, verifies, and publishes, in that
   order.

## Verify

From an empty folder, download the release and run the commands under "Verify a release" in
`SECURITY.md`:

```bash
gh release download vX.Y.Z --repo <owner>/<repo>
```

The release is done when all `<number>` files are there, each one verifies, and
`<command that installs and runs it>` prints `X.Y.Z`.

## If something fails

| What happened | Do |
|---|---|
| A check fails before the tag | Nothing is public. Fix it on the branch, and run the full checks again |
| The tag's run fails, nothing is published, and the cause is outside the repository | `gh run rerun <run id> --failed` |
| The tag's run fails, nothing is published, and the cause is in the repository | Leave the tag. Fix it, and release the next version |
| The published release is faulty | It cannot be changed or taken back. Say so in its notes or in an advisory, then release a fixed version. `<How to withdraw it from the registry, such as cargo yank>` |

## Who to ask

| When | Whom |
|---|---|
| Before each merge and each tag | `<owner or role, and how to reach them>` |
| A file does not verify, or a key or account may be misused | `<security contact>`, at once. Tell nobody to install the release |
| The release workflow has failed twice for the same cause | `<who keeps the workflow>` |
