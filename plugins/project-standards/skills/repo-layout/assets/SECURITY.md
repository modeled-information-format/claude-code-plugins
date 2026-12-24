# Security policy

## Report a vulnerability

Do not open a public issue. Use GitHub private vulnerability reporting:
<https://github.com/OWNER/REPO/security/advisories/new>. We answer within 72
hours and agree on a fix and a disclosure date with you.

## What this tool can touch

- **Files:** <which it reads and writes>
- **Network:** <which hosts, or "none">
- **Programs and ports:** <what it starts or listens on, or "none">

## Verify a release

<!-- Add this section together with the release workflow, not before. -->

```bash
gh attestation verify <file> --repo OWNER/REPO \
  --predicate-type https://slsa.dev/provenance/v1
gh attestation verify <file> --repo OWNER/REPO \
  --predicate-type https://cyclonedx.org/bom
```

<!--
Only where the release attests each gate's verdict: add one command for each
verdict, in a code block here, and fill in every placeholder. Leave this out
when the release attests no verdicts, since a command that cannot pass tells
the reader not to use a good file.

gh attestation verify <file> --owner OWNER \
  --signer-workflow OWNER/<central-repo>/.github/workflows/<workflow>.yml \
  --predicate-type <the verdict's predicate type>
-->

If any of these fails, do not use the file, and report it.

## Supported versions

The latest release receives fixes.
