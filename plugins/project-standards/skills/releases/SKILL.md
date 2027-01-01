---
name: releases
description: The owner's release standard - the full checks run locally before the release pull request and again in the release workflow, signed tags, Semantic Versioning, changelog gate, build once, attest, verify, then publish, immutable releases, SBOM and provenance, and the explicit approval that every publish needs. Use whenever preparing, versioning, tagging, or publishing anything, writing or editing a release or deploy workflow, bumping a version, publishing to a registry, or when the user says ship, cut, release, publish, or deploy.
argument-hint: "<the version to prepare, or the release workflow to review>"
---

# Releases

## Approval comes first

Only the owner decides that something is released. Before pushing a tag,
publishing a package, or starting a deploy, ask in plain words and wait for a
yes to exactly that: the tag, the commit, whether it is signed, and that
publishing cannot be undone.

"When it's ready", "finalize it", and an earlier yes are not approval. They mean
prepare it and report. Never start a deploy nobody asked for, even where a
runbook lists it as the next step.

One deploy needs no question of its own: a documentation site that deploys
when a change merges to `main`. The yes to that merge covers it, so say in the
question that merging deploys the site. Running the deploy by hand is still a
deploy that needs its own yes.

## The tag is the release

1. Read the release workflow first: what triggers it and what it publishes. If
   it disagrees with a runbook, the workflow is right; fix the runbook.
2. On a branch, move `[Unreleased]` into a dated section, update every place the
   version is written, and commit.
3. **Run the `release` level (see `testing`) on your computer, complete, on that commit,
   before you push it.** This is where the heavy work happens: no pull request ran it. Fix
   what fails and commit, then finish with one complete run on the last commit.
4. Push, and open a pull request titled `chore(release): vX.Y.Z`. Name the commit that passed
   and the time of each step. Merge it on the owner's yes. If
   `git diff --quiet <checked commit> <merged commit>` finds a difference, something else
   came in: run the level again on the merged commit.
5. Start the workflow by hand, as a dry run, only before the first release, or when the
   workflow or a tool it installs changed since the last one. Your computer cannot show a
   fault in the workflow itself.
6. After the owner's yes, push one signed, annotated tag on the merged commit:
   `git tag -s vX.Y.Z -m "vX.Y.Z" <commit>`.
7. The workflow runs the `release` level again, then attests, verifies, and publishes.
   **Never run `gh release create` by hand as well.** The release is immutable, so one made
   by hand stays empty for good.
8. Verify from a clean folder with the commands in `SECURITY.md`. A green
   pipeline is not the acceptance test.

Start from [assets/release.yml](assets/release.yml), and copy
[release-notes.sh](assets/release-notes.sh) and
[manifest-version.sh](assets/manifest-version.sh), which it calls, to `scripts/`.
That template is the floor, for a repository that stands alone: provenance and
an SBOM, verified before publishing. Where the owner has central workflows that
sign, attest gate verdicts, and verify, call those by SHA instead.

**Give each project that releases a runbook.** Copy
[assets/release-runbook.md](assets/release-runbook.md) to `docs/runbooks/release.md` and fill in
every placeholder from the workflow and the task runner. It is a MIF document; see `project-docs`.
When the workflow or the `release` level changes, the runbook changes in the same commit.

## The workflow

- Check and build, attest, verify, publish, each needing the one before. Nothing
  unattested is ever public, and nothing is attested before the full checks pass.
- **One job builds, once.** The others download that file and never build it again.
- Attest for every file, signed keylessly: SLSA provenance, a CycloneDX SBOM,
  a signature, a vulnerability report (OpenVEX), and **the verdict of each
  gate**, such as static analysis and the dependency and secret scans, bound to
  the file's digest.
- **Signed is not passed.** An attestation proves that a gate ran and recorded
  a verdict. `verify` reads the verdict, and fails on one that is missing or is
  not a pass.
- An OpenVEX document holds at least one statement, and only true ones. Never
  ship a template's sample statement.
- `verify` counts the files, so a partial set cannot be published.
- Draft the release, upload everything, then publish. A leftover draft is
  replaced; a published release stops the run.
- **The release fails without a changelog entry** for its version. That entry is
  the release notes, not a generated commit list.
- It also fails when the tag and the manifest version differ.
- Run by hand, it is a dry run.
- Archives are reproducible, with one `checksums.txt`.
- A documentation site deploys on merge to `main`, not here. See
  `documentation`.

## Versions

Semantic Versioning. Below 1.0, a minor version may break; say so in the entry.
One version for a whole workspace. A tag with `-` in it is a prerelease.

A published version never changes. Fix forward with a new one; never re-run a
release that was published, and never edit a released schema or snapshot.
Where a tag's run failed for an outside cause and published nothing, re-run its failed jobs.
Release upstream first, then update what depends on it.

Follow the platform where it has its own form: Obsidian plugins use a bare
`1.2.3`, a GitHub Action also keeps a moving `v1`, and a Claude Code plugin that
others depend on needs `<name>--vX.Y.Z`.
