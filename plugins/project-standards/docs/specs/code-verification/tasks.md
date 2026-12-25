---
id: 88b5d098-4f81-43b4-9fa3-235caa9fbaca
type: procedural
created: '2026-12-25T16:33:58Z'
modified: '2026-12-25T16:33:58Z'
namespace: spec/kiro/tasks/code-verification
title: 'Tasks: Code verification audits'
tags:
  - kiro
  - tasks
  - code-verification
  - project-standards
temporal:
  '@type': TemporalMetadata
  validFrom: '2026-12-25T00:00:00Z'
  ttl: P6M
  recordedAt: '2026-12-25T16:33:58Z'
provenance:
  '@type': Provenance
  sourceType: agent_inferred
  trustLevel: high_confidence
relationships:
  - type: derived-from
    target: design.md
ontology:
  '@type': OntologyReference
  id: mif-docs
  version: 1.0.0
  uri: https://mif-spec.dev/ontologies/mif-docs
entity:
  name: Code verification audits
  entity_type: task-plan
---

# Tasks: Code verification audits

Each phase ends in a gate that can fail. If a gate fails, stop and report to
the owner; do not start the next phase. Each phase is merged to `main` when
its gate passes, before the next one starts. No phase changes the plugin's
released version or its marketplace entry until phase 8.

Every audit task (phases 2 to 6) has the same six steps. They are written out
once here and cited as "the audit steps":

- a. Write `audit.json`: question, signal concepts, inventories, steps marked
  deterministic or judgement, the reason for each judgement step, the
  deterministic checks, and the "do not report" list.
- b. Add the audit's signal concepts and checks to each shipped language pack.
- c. Write `SKILL.md`: the question, when to use it, the server path, the
  by-hand path, and examples in more than one language.
- d. Write scanner fixtures for each shipped pack and the determinism test.
- e. Build the evaluation set: seeded defects, safe look-alikes, and patched
  copies, all invented, in at least two languages.
- f. Run the evaluation three times, with and without the plugin, and record
  the counts against the targets.

## Phase 0: Record the decisions

- [ ] 0. Record the owner's decisions where they will last
  - [ ] 0.1 Write a decision record under `docs/adr` for each of D1 to D5,
        D16, and D20 to D25 in the design that outlives the build
  - [ ] 0.2 Check that the design has no decision marked as open
  - _Requirements: 12.4, 16.7, 16.9, 16.10, 18.4, 19.16; Design: Decision log_
  - **Gate:** every owner decision in the design has a date, and the
    evaluation targets are fixed.

## Phase 1: The engine and its two layers

- [ ] 1. Build the shared frame with no audit in it
  - [ ] 1.1 Write the JSON Schemas for the audit definition, the language
        pack, and the five run records
  - [ ] 1.2 Build the run store: append-only files, content-hash identifiers,
        the time in one field, the state folder and `--state-dir`
  - [ ] 1.3 Build the run state machine from the design's table, and test
        every legal and illegal move
  - [ ] 1.4 Build the detection collector and the pack loader, with the three
        pack locations and schema refusal
  - [ ] 1.5 Build the generic scanner, driven by signal concepts and packs,
        with the "no pack" path
  - [ ] 1.6 Build the collectors: change history, import structure,
        dependencies, tests, entry points
  - [ ] 1.7 Build the three shared inventories and the run ordering
  - [ ] 1.8 Build the exceptions reader, from the default branch
  - [ ] 1.9 Build the markdown and SARIF writers; validate SARIF against the
        2.1.0 schema; upload one sample to code scanning in a test repository
        and record how the proposed mapping shows
  - [ ] 1.10 Write the nine language packs of decision D25, and check every
        lint rule and tool name in them against the pinned version of its tool
  - [ ] 1.11 Build the command-line layer to the `cli-design` skill
  - [ ] 1.12 Build the MCP layer: six tools, prompts, both transports, tasks
        where offered, the loopback rule, the result limit, unknown-argument
        refusal
  - [ ] 1.13 Bundle to `server/dist/codeverify.mjs`; add the CI job that
        compares the committed file with a fresh build; add `.mcp.json`
  - [ ] 1.14 Test through a real client: one run on each transport, one with
        no optional features, on Linux, macOS, and Windows
  - [ ] 1.15 Add the tests that fail when the engine or an audit definition
        names a language, and when a deterministic step differs on a second
        run
  - _Requirements: 3, 4, 5, 6, 7, 8, 9, 10, 11, 16.3, 16.6, 16.8, 17, 18, 19;
    Design: Engine, MCP layer, Command-line layer, Data Models_
  - **Gate:** a run of a test-only audit completes end to end through each
    transport and the command line; every deterministic output is identical on
    a second run; the bundle check passes on all three systems.

## Phase 2: Pilot with the state family

- [ ] 2. Build four audits that share the state and invariant inventories, and
      measure them
  - [ ] 2.1 `verify-invariants` (4): the audit steps
  - [ ] 2.2 `verify-state-machines` (3): the audit steps
  - [ ] 2.3 `verify-check-then-act` (8): the audit steps
  - [ ] 2.4 `verify-partial-updates` (9): the audit steps
  - [ ] 2.5 Write `verify-area-state` for the four audits built so far
  - [ ] 2.6 Run the four audits on one of the owner's repositories that the
        owner names, and give the owner every finding, dropped candidate, and
        lead in full
  - [ ] 2.7 Report the evaluation counts and the cost of each run to the owner
  - _Requirements: 1, 2, 10, 12, 13.3, 13.4, 13.8, 14.1; Design: Audit
    catalogue, Determinism for each audit, Evaluation targets_
  - **Gate:** each of the four audits meets the evaluation targets in each of
    three runs. If one does not, stop: the owner decides whether to change the
    frame, the audit, or the targets before any other audit is built.

## Phase 3: The rest of tier 1

- [ ] 3. Build the other five tier 1 audits
  - [ ] 3.1 `verify-error-handlers` (1): the audit steps
  - [ ] 3.2 `verify-authorization` (2): the audit steps
  - [ ] 3.3 `verify-boundary-parsing` (5): the audit steps
  - [ ] 3.4 `verify-agent-tools` (6): the audit steps
  - [ ] 3.5 `verify-test-oracles` (7): the audit steps, with mutation-tool
        output read where a pack names the tool
  - [ ] 3.6 Run `verify-agent-tools` on this plugin and its server, and fix
        what it finds
  - _Requirements: 13.1, 13.2, 13.5, 13.6, 13.7, 13.9_
  - **Gate:** each audit meets the evaluation targets; the full test suite
    passes.

## Phase 4: Tier 2

- [ ] 4. Build the other nine tier 2 audits
  - [ ] 4.1 `verify-retries-timeouts` (10): the audit steps
  - [ ] 4.2 `verify-entry-points` (11): the audit steps
  - [ ] 4.3 `verify-fix-variants` (12): the audit steps
  - [ ] 4.4 `verify-injection-sinks` (13): the audit steps; the "do not
        report" list names what the scanners in `ci-security` already find
  - [ ] 4.5 `verify-defaults-settings` (14): the audit steps
  - [ ] 4.6 `verify-dependencies` (15): the audit steps
  - [ ] 4.7 `verify-untested-paths` (16): the audit steps
  - [ ] 4.8 `verify-hotspots` (17): the audit steps
  - [ ] 4.9 `verify-async-cancellation` (18): the audit steps
  - _Requirements: 14.2 to 14.10, 16.1, 16.2_
  - **Gate:** each audit meets the evaluation targets; no audit repeats a
    check of `ci-security` or of the `project-start` audit.

## Phase 5: Tier 3, first half

- [ ] 5. Build eight tier 3 audits
  - [ ] 5.1 `verify-date-time` (19): the audit steps
  - [ ] 5.2 `verify-secret-flow` (20): the audit steps
  - [ ] 5.3 `verify-unsafe-code` (21): the audit steps
  - [ ] 5.4 `verify-doc-agreement` (22): the audit steps
  - [ ] 5.5 `verify-placeholder-logic` (23): the audit steps
  - [ ] 5.6 `verify-resource-bounds` (24): the audit steps
  - [ ] 5.7 `verify-silent-failure` (25): the audit steps
  - [ ] 5.8 `verify-workflow-trust` (26): the audit steps
  - _Requirements: 15.1 to 15.8, 15.16_
  - **Gate:** each audit meets the evaluation targets.

## Phase 6: Tier 3, second half

- [ ] 6. Build the last seven audits
  - [ ] 6.1 `verify-crypto-tokens` (27): the audit steps; the verify step does
        not drop a candidate of this audit without a stated trace, because
        the research shows verifiers miss this class
  - [ ] 6.2 `verify-domain-types` (28): the audit steps
  - [ ] 6.3 `verify-diverged-duplicates` (29): the audit steps
  - [ ] 6.4 `verify-public-api` (30): the audit steps
  - [ ] 6.5 `verify-layering` (31): the audit steps
  - [ ] 6.6 `verify-flaky-tests` (32): the audit steps
  - [ ] 6.7 `verify-dead-code` (33): the audit steps
  - _Requirements: 15.9 to 15.15_
  - **Gate:** each audit meets the evaluation targets; the catalogue test
    counts 33 audits, each in one area.

## Phase 7: Areas and the whole

- [ ] 7. Finish the area skills and test the whole
  - [ ] 7.1 Complete `verify-area-state` and write the other five area skills
  - [ ] 7.2 Test one area run end to end: shared inventories built once,
        `verify-invariants` first, one skill loaded
  - [ ] 7.3 Test the mixed-language fixture: three languages, one with no
        pack, every file covered, the gap reported
  - [ ] 7.4 Run one area by hand in a client with no MCP support, and check
        that the report says so
  - [ ] 7.5 Run every area on the plugin's own repository, give the owner
        every finding in full, and fix what the owner chooses
  - [ ] 7.6 Update the plugin's README: the areas, how to run an audit and an
        area, and the four settings
  - _Requirements: 1.7, 1.8, 2, 10, 16.4, 18.17, 19.17_
  - **Gate:** `node --test tests/*.test.mjs` and `claude plugin validate .`
    pass; an install from a clean configuration completes one audit.

## Phase 8: Release

- [ ] 8. Release, with the owner's approval
  - [ ] 8.1 Set one new version everywhere it is written, and add the
        changelog entry
  - [ ] 8.2 Give the owner the evaluation results for all 33 audits and the
        statement that they measure invented cases
  - [ ] 8.3 Ask the owner to approve the release; do not change the
        marketplace entry or push a tag before a yes to that exact action
  - [ ] 8.4 After approval, release as the repository's release workflow sets
        out, and deliver `codeverify.mjs` as an attested asset on the GitHub
        release and as an attested npm package on GitHub Packages
  - _Requirements: 12.5, 12.7, 16.5, 16.7, 16.10_
  - **Gate:** the owner's explicit approval of the release.

## Acceptance

One command, run from a fresh clone, prints the evidence for each criterion:

```bash
node --test plugins/project-standards/tests/*.test.mjs
```

The evaluation runs are billed model runs. They are run by hand at the gate of
each phase with `claude plugin eval plugins/project-standards`, and their
counts are recorded in the pull request of that phase.
