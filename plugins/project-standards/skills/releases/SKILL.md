---
name: releases
description: The owner's release standard - signed tags, Semantic Versioning, changelog gate, build, attest, verify, then publish, immutable releases, SBOM and provenance, and the explicit approval that every publish needs. Use whenever preparing, versioning, tagging, or publishing anything, writing or editing a release or deploy workflow, bumping a version, publishing to a registry, or when the user says ship, cut, release, publish, or deploy.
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
2. Open a pull request titled `chore(release): vX.Y.Z` that moves `[Unreleased]`
   into a dated section and updates every place the version is written. Merge it.
3. Run the `release` level (see `testing`), complete, on that commit: the workflow started by
   hand does it. A slow check that fails after the tag is pushed has cost a version.
4. After the owner's yes, push one signed, annotated tag on that commit:
   `git tag -s vX.Y.Z -m "vX.Y.Z" <commit>`.
5. The workflow publishes. **Never run `gh release create` by hand as well.** The
   release is immutable, so one made by hand stays empty for good.
6. Verify from a clean folder with the commands in `SECURITY.md`. A green
   pipeline is not the acceptance test.

Start from [assets/release.yml](assets/release.yml), and copy
[release-notes.sh](assets/release-notes.sh) and
[manifest-version.sh](assets/manifest-version.sh), which it calls, to `scripts/`.
That template is the floor, for a repository that stands alone: provenance and
an SBOM, verified before publishing. Where the owner has central workflows that
sign, attest gate verdicts, and verify, call those by SHA instead.

## The workflow

- Build, attest, verify, publish, each needing the one before. Nothing
  unattested is ever public.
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
- Run by hand, it is a dry run. Do one before the first real tag.
- Archives are reproducible, with one `checksums.txt`.
- A documentation site deploys on merge to `main`, not here. See
  `documentation`.

## Versions

Semantic Versioning. Below 1.0, a minor version may break; say so in the entry.
One version for a whole workspace. A tag with `-` in it is a prerelease.

A published version never changes. Fix forward with a new one; never re-run a
release for an existing tag, and never edit a released schema or snapshot.
Release upstream first, then update what depends on it.

Follow the platform where it has its own form: Obsidian plugins use a bare
`1.2.3`, a GitHub Action also keeps a moving `v1`, and a Claude Code plugin that
others depend on needs `<name>--vX.Y.Z`.
