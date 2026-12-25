---
id: bad05504-bf12-4fce-9658-c649827fc02c
type: semantic
created: '2026-12-25T16:33:58Z'
modified: '2026-12-25T16:33:58Z'
namespace: spec/kiro/requirements/code-verification
title: 'Requirements: Code verification audits'
tags:
  - kiro
  - requirements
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
  - type: realized-by
    target: design.md
  - type: derived-from
    target: research.md
ontology:
  '@type': OntologyReference
  id: mif-docs
  version: 1.0.0
  uri: https://mif-spec.dev/ontologies/mif-docs
entity:
  name: Code verification audits
  entity_type: requirements-set
---

# Requirements: Code verification audits

## Introduction

This feature adds 33 code verification audits to the `project-standards`
plugin. An audit is one focused review of a code base that an agent runs. It
asks one question, such as "where are the implicit state machines, and which
illegal states do they allow?"

The audits cover defects that pattern scanners cannot find, because the defect
depends on what the code is meant to do. The plugin's `ci-security` skill
already covers what scanners find. The audits do not repeat it.

The owner decided three things on 2026-12-25:

- Each audit is its own skill. Area skills group the audits. A run is
  orchestrated as tasks through an MCP server.
- The MCP server is new and ships inside the plugin.
- The task list covers all 33 audits.
- Every audit step, and every check an audit recommends, is deterministic
  where that is possible. Where it is not, the spec states why
  (requirement 17).
- The server and the audits depend on no single client. They run in local,
  cloud, desktop, and command-line settings (requirement 18).
- The evaluation targets, text tool results, delivery through the GitHub
  release and GitHub Packages, one-line skill descriptions, loopback-only
  HTTP, and the first nine language packs. The design's decision log lists
  each one.
- The audits do not depend on the language of the code. The tool finds out
  what a repository holds and adapts to it (requirement 19).

The evidence for each audit is in [the research report](research.md). Its main
warning shapes these requirements: an agent audit with no checks was 86% false
positives in one vendor study. The shared rules in requirements 4 to 9 exist to
prevent that. The report's rankings are judgement, not measurement, and no
source measures how well an agent runs any of these audits. Requirement 12
makes the plugin measure it.

Terms used below:

- **Audit**: one focused review that asks one question.
- **Area**: a named group of audits that share a subject.
- **Run**: one execution of one or more audits against one repository.
- **Inventory**: the list of every place in the code where an audit's defect
  could occur, built before any place is judged.
- **Candidate**: a possible defect that the agent has raised but nothing has
  checked.
- **Finding**: a candidate that passed its check.
- **Server**: the MCP server this feature adds to the plugin.
- **Deterministic**: the same commit, the same options, and the same version
  of the server give the same output, byte for byte.
- **Judgement step**: a step in which a language model reads code and decides.
  Its output can differ from one run to the next.
- **Language pack**: a data file that tells the engine how one language writes
  the shapes an audit looks for, and which tools check them.

## Requirements

### 1. One skill for each audit

**User Story:** As a maintainer, I want each audit to be its own skill, so that
the right audit loads when its subject comes up and I can call any one by name.

**Acceptance Criteria:**

1. THE plugin SHALL provide one skill for each of the 33 audits listed in
   requirements 13, 14 and 15.
2. THE name of each audit skill SHALL start with `verify-` and SHALL equal its
   folder name.
3. THE description of each audit skill and each area skill SHALL be one line
   that states the question it asks and when to use it.
4. Each audit skill SHALL have an `argument-hint` that shows the path and the
   scope options it accepts.
5. Each audit skill folder SHALL hold one machine-readable definition of the
   audit that gives its identifier, area, tier, question, inventory kind,
   inventories it uses, and "do not report" list.
6. IF an audit skill and its definition disagree on the identifier, area, or
   question, THEN the plugin's tests SHALL fail and SHALL name the skill.
7. WHEN a user calls an audit skill in a tool that has no MCP support, THE
   skill SHALL still state the steps of the audit so that the agent can run
   them by hand.
8. IF an audit is run by hand without the server, THEN the report SHALL say so
   in its "not checked" section.

### 2. Area skills that group audits

**User Story:** As a maintainer, I want to run every audit in one area with one
request, so that I can review a subject without naming each audit.

**Acceptance Criteria:**

1. THE plugin SHALL provide one area skill for each of six areas: state and
   invariants, failure and resilience, security boundaries, agents and supply
   chain, tests, and design and upkeep.
2. Each audit SHALL belong to exactly one area.
3. WHEN a user calls an area skill, THE skill SHALL start one run that covers
   every audit in the area, in the order the server gives.
4. WHEN a user calls an area skill with a tier option, THE skill SHALL run only
   the audits of that tier in the area.
5. WHEN an area run needs an audit's instructions, THE server SHALL supply them
   in the step, so that the agent does not load each audit skill.
6. IF the server is not available, THEN the area skill SHALL list its audits
   and SHALL tell the agent to run each one by hand.

### 3. Orchestration through the MCP server

**User Story:** As a maintainer, I want the server to drive each run step by
step, so that no step is skipped and the run's state does not depend on the
agent's memory.

**Acceptance Criteria:**

1. THE plugin SHALL bundle one MCP server that runs over standard input and
   output, and over HTTP as requirement 18 sets out.
2. THE server SHALL offer tools to list audits, start a run, get the next step
   of a run, record results for a step, read the state of a run, and get the
   report.
3. WHEN a run starts, THE server SHALL return a run identifier and the first
   step.
4. THE server SHALL give the steps of an audit in this order: collect, build
   the inventory, judge, verify, report.
5. WHILE a step of a run is not complete, THE server SHALL NOT give a later
   step of the same audit.
6. THE server SHALL keep the state of every run in files, and SHALL keep no
   state in memory between calls.
7. WHEN a step is scripted work that can take more than a few seconds, THE
   server SHALL run it as an MCP task where the client supports tasks.
8. IF the client does not support MCP tasks, THEN THE server SHALL run the
   scripted step inside the tool call and SHALL bound its time.
9. WHEN a run is interrupted, THE server SHALL let a later session continue it
   from the last complete step, given the run identifier.
10. IF a tool call names a run that does not exist, THEN THE server SHALL
    return an error that names the identifier and says how to list runs.
11. IF a tool call carries an argument the tool does not have, THEN THE server
    SHALL refuse the call and SHALL name the argument.
12. THE server SHALL bound every tool result to 25,000 characters, and SHALL
    say what was left out and how to get the rest.
13. THE server SHALL NOT write to the repository under audit.

### 4. Inventory before judgement

**User Story:** As a maintainer, I want each audit to list every place it must
look before it judges any of them, so that I can see how much was covered.

**Acceptance Criteria:**

1. WHEN an audit runs, THE audit SHALL build its inventory before it raises a
   candidate.
2. Each inventory item SHALL give a file, a line, and the kind of item.
3. IF a candidate does not refer to an inventory item, THEN THE server SHALL
   refuse it and SHALL say which item identifiers are valid.
4. THE report SHALL state, for each audit, how many inventory items there were
   and how many were judged.
5. WHEN an audit finds no inventory items, THE report SHALL say so and SHALL
   NOT present the result as "no defects".
6. WHERE a script can build all or part of an inventory, THE server SHALL run
   the script and SHALL give its output to the agent as the starting list.
7. THE judge step SHALL tell the agent to trace state, data, and rules across
   files, and not to judge one file at a time.

### 5. Separate verification of each candidate

**User Story:** As a maintainer, I want something other than the finder to
check each candidate, so that I do not spend my time on false reports.

**Acceptance Criteria:**

1. THE server SHALL create one verify step for each candidate.
2. A verify step SHALL give the claim, the location, and the inventory item,
   and SHALL NOT give the reasoning of the agent that raised the candidate.
3. A verify step SHALL tell the verifier to try to refute the candidate, and
   SHALL give the four checks: every function on the path was read, the input
   is truly under an outsider's control or the failure can truly happen, no
   existing guard already handles it, and it is a defect and not a hardening
   wish.
4. WHERE the client can start a subagent, THE step SHALL tell the agent to have
   a fresh subagent carry out each verify step.
5. IF the same agent that raised a candidate also verified it, THEN THE report
   SHALL mark the finding "self-checked".
6. THE verdict for a candidate SHALL be one of "kept", "dropped", or "lead".
7. IF a verdict is "dropped", THEN the verdict SHALL include a reason of one
   sentence.
8. WHILE any candidate of a run has no verdict, THE server SHALL mark the
   report "draft" and SHALL list the candidates that still need one.

### 6. Failure scenario and verification level

**User Story:** As a maintainer, I want every finding to show how the failure
happens and how it was checked, so that I can decide what to fix without
repeating the work.

**Acceptance Criteria:**

1. Each finding SHALL state the trigger, the file and line that fails, the
   state left behind, the effect a user sees, and a suggested fix.
2. IF a candidate has no concrete trigger, THEN THE server SHALL record it as a
   "lead" and SHALL NOT count it as a finding.
3. Each finding SHALL carry one verification level: "reproduced", "traced", or
   "argued".
4. IF the level is "reproduced", THEN the finding SHALL include the command or
   test that was run and its output.
5. IF the level is "traced", THEN the finding SHALL cite each step of the path
   by file and line.
6. THE report SHALL NOT use the word "confirmed" for any finding.
7. Each finding SHALL carry a severity, and THE report SHALL print the
   definition of each severity it uses.
8. WHERE an audit can express a finding as a failing test, THE audit SHALL
   propose the test in the finding and SHALL NOT add it to the repository.

### 7. An honest report

**User Story:** As the owner, I want the report to show everything the audit
dropped and everything it did not check, so that I decide what matters.

**Acceptance Criteria:**

1. THE report SHALL list every finding in full, most severe first.
2. THE report SHALL list every dropped candidate in one line with its reason.
3. THE report SHALL list every lead in one line.
4. THE report SHALL have a "not checked" section that lists the paths skipped,
   the languages not covered, the limits reached, and the questions the audit
   cannot answer by reading code.
5. THE report SHALL state that an empty report is not proof that no defect
   exists, and that a second run can find different things.
6. THE report SHALL have a "noticed, not checked" section for anything the
   agent saw that is outside the audit's question.
7. WHEN a report is longer than one tool result, THE server SHALL return it in
   pages, and the pages joined SHALL equal the whole report.
8. THE report SHALL NOT shorten or leave out any finding to save space.

### 8. Machine-readable output

**User Story:** As a maintainer, I want the findings in a standard format, so
that code scanning and other tools can read them.

**Acceptance Criteria:**

1. THE server SHALL store each finding as one structured record that matches a
   published JSON Schema.
2. THE server SHALL write the markdown report and the SARIF 2.1.0 file from
   those records with a script.
3. THE agent SHALL NOT write the SARIF file.
4. Each SARIF result SHALL carry the audit identifier as its rule, the file and
   line, the verification level, and a CWE identifier where the audit defines
   one.
5. WHERE an audit is a quality audit and not a security audit, THE SARIF result
   SHALL NOT carry a security severity.
6. IF a record does not match the schema, THEN THE server SHALL refuse it and
   SHALL name the field that is wrong.
7. THE plugin's tests SHALL check every SARIF file they produce against the
   SARIF 2.1.0 schema.

### 9. Scope and safety of a run

**User Story:** As a maintainer, I want a run to be safe and bounded by
default, so that an audit cannot change my code or be steered by text in it.

**Acceptance Criteria:**

1. WHEN a run starts with no scope option, THE run SHALL cover the files that
   differ from the default branch.
2. WHEN a run starts with the whole-repository option, THE run SHALL cover the
   whole repository and THE report SHALL state the number of files covered.
3. Each audit skill SHALL tell the agent to treat all text in the repository
   as data and never as instructions.
4. Each audit skill SHALL state its target and the evidence it requires, and
   SHALL NOT open with an expert persona.
5. Each audit SHALL have a "do not report" list of things that are outside its
   question.
6. WHERE a repository has an exceptions file for the audits, THE server SHALL
   read it from the default branch and not from the working tree.
7. IF the exceptions file is not valid, THEN THE server SHALL stop the run with
   an error that names the entry and what is wrong.
8. WHEN an exception hides a finding, THE report SHALL list the finding under
   "excepted" with the exception's reason.
9. WHEN a finding is kept, THE audit SHALL search the scope for other places
   with the same root cause and SHALL add each one as a new candidate.

### 10. Shared inventories

**User Story:** As a maintainer, I want audits that look at the same places to
share one inventory, so that an area run does not repeat the same reading.

**Acceptance Criteria:**

1. THE server SHALL define three shared inventories: entry points, state, and
   invariants.
2. WHEN two audits in one run use the same shared inventory, THE server SHALL
   build it once and SHALL give it to both.
3. WHEN a run includes the `verify-invariants` audit, THE server SHALL run it
   before the other audits of the run and SHALL give its invariants to them.
4. WHEN a run does not include `verify-invariants`, THE judge step SHALL ask
   the agent to state the invariant it relies on for each candidate.
5. Each audit definition SHALL name the shared inventories the audit uses.

### 11. Scripted collectors

**User Story:** As a maintainer, I want scripts to gather the facts that do not
need judgement, so that the agent spends its effort on reading for intent.

**Acceptance Criteria:**

1. THE server SHALL provide collectors for change history, import structure,
   dependency manifests, and test files.
2. WHEN the change-history collector runs, THE collector SHALL return the files
   that change most often and the file pairs that change together.
3. WHEN the import-structure collector runs, THE collector SHALL return the
   import cycles it finds for every language that has a language pack.
4. WHEN the dependency collector runs, THE collector SHALL return each declared
   dependency, whether it is pinned, and each script that runs at install or
   build time.
5. THE collectors SHALL read files and Git history only, and SHALL NOT use the
   network.
6. IF a collector cannot read a language or a file, THEN THE collector SHALL
   say so, and THE report SHALL repeat it under "not checked".
7. WHERE an audit names an outside tool, such as a mutation tester or a
   semantic-version checker, THE audit SHALL use the tool's output if the tool
   is installed, and SHALL NOT install it.
8. IF a named outside tool is not installed, THEN THE report SHALL say which
   part of the audit was not done.

### 12. Evaluation and measurement

**User Story:** As the owner, I want each audit measured on code with known
defects, so that I know whether it works before I rely on it.

**Acceptance Criteria:**

1. Each audit SHALL have an evaluation set that holds seeded defects, safe
   look-alikes, and a patched copy of each seeded defect.
2. THE evaluation sets SHALL use invented code and SHALL NOT copy code from a
   real project.
3. WHEN an audit is evaluated, THE evaluation SHALL report how many seeded
   defects it found, how many safe look-alikes it reported, and how many
   patched copies it reported.
4. THE design SHALL set the numeric targets for those three counts before any
   audit is built.
5. IF an audit does not meet the targets, THEN the audit SHALL NOT be released,
   and the result SHALL be reported to the owner.
6. THE evaluation SHALL run each case with and without the plugin.
7. THE evaluation report SHALL state that it measures invented cases and does
   not prove how the audit does on real code.

### 13. Tier 1 audits

**User Story:** As a maintainer, I want the eight audits with the strongest
evidence, so that the first release covers the defects that cost most.

**Acceptance Criteria:**

1. WHEN `verify-error-handlers` runs, THE audit SHALL list every error handler
   and SHALL report each one that swallows, only logs, over-catches, or holds a
   to-do note, with the failure it hides.
2. WHEN `verify-authorization` runs, THE audit SHALL list every route, handler,
   command, and tool with the authorization decision that guards it, and SHALL
   report each one where the decision is missing, differs from its siblings, or
   does not check ownership of the object.
3. WHEN `verify-state-machines` runs, THE audit SHALL list every implicit state
   machine, SHALL write its state table, and SHALL report the illegal states
   the types allow and the transitions with no guard.
4. WHEN `verify-invariants` runs, THE audit SHALL list every rule the code
   relies on but does not state or enforce, and SHALL report every place that
   can break each rule.
5. WHEN `verify-boundary-parsing` runs, THE audit SHALL list every trust
   boundary and the data that crosses it, and SHALL report each value from
   outside or generated data that is used unchecked or can crash the process.
6. WHEN `verify-agent-tools` runs, THE audit SHALL list every MCP tool, hook,
   skill, and instruction file, and SHALL report each path where untrusted text
   can steer the agent, reach a shell, path, or URL, or join private data with
   an outbound channel.
7. WHEN `verify-test-oracles` runs, THE audit SHALL list every test and SHALL
   report each one that would still pass if the code under test were wrong.
8. WHEN `verify-check-then-act` runs, THE audit SHALL list every piece of
   shared mutable state and every access to it, and SHALL report each check
   then act that another task, process, or request can interleave with.
9. Each Tier 1 audit SHALL propose a fix for every finding in the form the
   research report gives for that audit.

### 14. Tier 2 audits

**User Story:** As a maintainer, I want the ten audits that build on the first
eight, so that reliability, entry points, and dependencies are covered.

**Acceptance Criteria:**

1. WHEN `verify-partial-updates` runs, THE audit SHALL list every multi-step
   change to files, databases, or memory, and SHALL report what is left behind
   if the process stops between any two steps.
2. WHEN `verify-retries-timeouts` runs, THE audit SHALL list every retry,
   timeout, and wait on an outside party, and SHALL report missing deadlines,
   missing backoff or caps, and retries of work that is not safe to repeat.
3. WHEN `verify-entry-points` runs, THE audit SHALL list every way a critical
   function can be reached, and SHALL report each path that skips
   authentication or has weaker checks than its siblings.
4. WHEN `verify-fix-variants` runs, THE audit SHALL list the past fixes in the
   repository's history with the root cause of each, and SHALL report every
   other place with the same root cause.
5. WHEN `verify-injection-sinks` runs, THE audit SHALL list every place that
   runs a command, evaluates code, opens a path, deserializes data, or fetches
   a URL, and SHALL report each one that untrusted input reaches without one
   shared safe wrapper.
6. WHEN `verify-defaults-settings` runs, THE audit SHALL list every
   security-relevant default, failure path, and setting, and SHALL report each
   one that allows on failure, is not checked at start-up, or falls back
   silently.
7. WHEN `verify-dependencies` runs, THE audit SHALL list every dependency and
   every install or build script, and SHALL report each package that is not
   declared, not pinned, not needed, or fetched and run.
8. WHEN `verify-untested-paths` runs, THE audit SHALL list every error return
   and every parser, round trip, and invariant, and SHALL report each one with
   no test that triggers it and no property or fuzz test.
9. WHEN `verify-hotspots` runs, THE audit SHALL list the files that change most
   and the file pairs that change together with no declared dependency, and
   SHALL explain each coupling.
10. WHEN `verify-async-cancellation` runs, THE audit SHALL list every await
    point that can be cancelled or timed out, and SHALL report the work, data,
    or lock state that is lost if the work is dropped there.

### 15. Tier 3 audits

**User Story:** As a maintainer, I want the fifteen narrower audits, so that I
can check a specific concern when a project has it.

**Acceptance Criteria:**

1. WHEN `verify-date-time` runs, THE audit SHALL list every use of dates,
   times, zones, and durations, and SHALL report each defect risk with a
   failing input.
2. WHEN `verify-secret-flow` runs, THE audit SHALL list every value that holds
   a secret or personal data, and SHALL report each path to a log, error,
   trace, or response that is not redacted.
3. WHEN `verify-unsafe-code` runs, THE audit SHALL list every block that
   turns off the language's memory or type safety and every foreign-function
   boundary, with the rule each relies on, and SHALL report each rule the
   surrounding code does not uphold and each crash that untrusted input can
   reach.
4. WHEN `verify-doc-agreement` runs, THE audit SHALL list the statements in
   comments, README commands, help text, and accepted decision records, and
   SHALL report each one the code no longer honours.
5. WHEN `verify-placeholder-logic` runs, THE audit SHALL list stubbed and
   hard-coded logic and calls to interfaces that do not exist in the pinned
   versions, and SHALL report each path that reports success without doing the
   work.
6. WHEN `verify-resource-bounds` runs, THE audit SHALL list every queue, cache,
   buffer, task spawn, and handle whose size or cost is set by input, and SHALL
   report each one with no bound or no certain release.
7. WHEN `verify-silent-failure` runs, THE audit SHALL list every place a
   failure produces a default, empty, or partial result, and SHALL report each
   one that no caller, log, or health signal notices.
8. WHEN `verify-workflow-trust` runs, THE audit SHALL list every value in a CI
   workflow that an outside contributor controls, and SHALL report each one
   that reaches a shell command, a privileged job, a secret, or an agent with
   tools.
9. WHEN `verify-crypto-tokens` runs, THE audit SHALL list every use of
   cryptography, random values, and tokens, and SHALL report each unsafe use of
   a sound primitive and each check that happens after the data is trusted.
10. WHEN `verify-domain-types` runs, THE audit SHALL list the domain types and
    their arithmetic, and SHALL report states that can be built but should be
    impossible, and arithmetic that can overflow, truncate, or mix units.
11. WHEN `verify-diverged-duplicates` runs, THE audit SHALL list near-duplicate
    logic, and SHALL report each pair that has diverged and which copy is
    correct.
12. WHEN `verify-public-api` runs, THE audit SHALL list the public items of
    each package, and SHALL report items that need not be public, private types
    in public signatures, and breaking changes since the last release.
13. WHEN `verify-layering` runs, THE audit SHALL list the module dependencies,
    and SHALL report every cycle and every import that crosses a layer in the
    wrong direction.
14. WHEN `verify-flaky-tests` runs, THE audit SHALL list every test that
    depends on time, sleeps, order, randomness, shared files, or the network,
    and SHALL propose a deterministic form.
15. WHEN `verify-dead-code` runs, THE audit SHALL list code, flags, and
    configuration keys that nothing reaches or sets, and SHALL say for each
    whether to delete it or what still depends on it.
16. IF an audit's subject does not exist in the repository, such as CI
    workflows in a project that has none, THEN THE audit SHALL end with "does
    not apply" and the reason.

### 16. Fit with the plugin

**User Story:** As the owner, I want the audits to follow the plugin's own
standards, so that the plugin stays one consistent thing.

**Acceptance Criteria:**

1. THE audits SHALL NOT repeat a check that the `ci-security` skill or the
   existing `project-start` audit already makes.
2. WHERE an audit checks that code follows another skill of the plugin, THE
   audit skill SHALL name that skill.
3. THE server SHALL be bundled to one committed file, and CI SHALL compare the
   committed file with a fresh build.
4. THE plugin's README SHALL list the areas and say how to run an audit and an
   area.
5. THE plugin SHALL keep one version number, and that number SHALL be the same
   everywhere it is written.
6. THE plugin's tests SHALL run through a real MCP client, and SHALL check that
   no tool name collides, that unknown arguments are refused, and that the
   result limit holds.
7. THE new skills SHALL NOT be listed in the marketplace's released version
   until the owner approves the release.
8. THE server's errors SHALL follow the `error-reporting` skill: a stable type,
   a message that says what failed, and a suggested fix.
9. THE server SHALL return text from every tool, and SHALL return the full
   report as JSON when the report tool is called with the JSON format.
10. Each release SHALL deliver the server file as an asset on the GitHub
    release and as an npm package on GitHub Packages, each with an
    attestation.

### 17. Deterministic where possible

**User Story:** As the owner, I want every step and every recommended check to
be deterministic where it can be, and a stated reason where it cannot, so that
a result can be repeated and I know which parts rest on a model's judgement.

**Acceptance Criteria:**

1. Each audit definition SHALL mark each of its steps as "deterministic" or
   "judgement".
2. WHEN a deterministic step runs twice on the same commit with the same
   options and the same server version, THE step SHALL give the same output,
   byte for byte.
3. THE collect step, the scripted part of the inventory step, the ordering of
   items, the identifiers of items and findings, the report, and the SARIF file
   SHALL be deterministic.
4. THE server SHALL derive every identifier from content, and SHALL NOT use
   the time or a random value in any deterministic output.
5. THE server SHALL record the time of a run in one field of the run record
   only, and SHALL keep it out of the report body and the SARIF results.
6. WHERE a signal of an audit is a shape in the source text, THE server SHALL
   find it with a script and not with the agent.
7. WHEN the agent adds an inventory item that the script did not find, THE
   server SHALL mark the item "added by judgement".
8. IF a step of an audit is a judgement step, THEN the audit definition SHALL
   state why a script cannot do it, and THE design SHALL list that reason for
   every audit.
9. THE report SHALL show, for each audit, which parts came from deterministic
   steps and which came from judgement steps.
10. WHEN an audit recommends a check to stop a finding from coming back, THE
    audit SHALL recommend a deterministic check where one exists: a type, a
    compiler or lint rule, a test, a schema, or a CI gate.
11. IF no deterministic check exists for a finding, THEN the finding SHALL say
    so and SHALL give the reason.
12. Each audit definition SHALL name the deterministic checks the audit can
    recommend, and for each one the tool that runs it.
13. WHEN a finding is "reproduced", THE command or test that reproduces it
    SHALL be deterministic, and the finding SHALL say so.
14. THE plugin's tests SHALL run every deterministic step twice on a fixture
    and SHALL fail if the two outputs differ.
15. THE server SHALL give the judge and verify steps in a fixed order, and
    SHALL give each step the same text for the same inputs, so that the only
    source of variation is the model.
16. THE report SHALL state the server version, the commit, and the options of
    the run, so that the deterministic parts can be repeated.

### 18. Independent of any one client

**User Story:** As a maintainer, I want the server and the audits to work in
any setting that can use MCP, so that I can run them locally, in a cloud
session, in a desktop application, and from a command line.

**Acceptance Criteria:**

1. THE server SHALL run as one file that needs only a supported Node runtime,
   and SHALL need no package install, no network, and no other server.
2. THE server SHALL offer two transports: standard input and output, and
   streamable HTTP.
3. WHEN the server starts over HTTP with no address option, THE server SHALL
   bind to the loopback address only.
4. IF the server is told to bind to an address that is not loopback, THEN THE
   server SHALL refuse to start and SHALL say that only the loopback address
   is supported.
5. THE server SHALL work without Claude Code: it SHALL NOT need plugin
   variables, hooks, skills, or subagents to complete a run.
6. THE server SHALL offer each audit and each area as an MCP prompt, and SHALL
   give the full instructions of each step in the step itself, so that a client
   with no skill support can run an audit.
7. THE server SHALL use only the core MCP features of tools, prompts, and
   resources for a complete run.
8. WHERE a client supports an optional MCP feature, such as tasks, roots, or
   progress, THE server SHALL use it, and SHALL give the same results without
   it.
9. THE server SHALL take the repository to audit from a path argument, and
   WHERE the client gives roots, from the client's roots.
10. IF the repository path does not exist or is not readable from where the
    server runs, THEN THE server SHALL return an error that says the server
    must run where the code is, and how to start it there.
11. THE server SHALL run on Linux, macOS, and Windows.
12. THE server SHALL keep its files in the state folder that the
    `config-and-folders` skill sets, and SHALL accept an option that names
    another folder.
13. WHEN the state folder cannot be written, as in a read-only cloud session,
    THE server SHALL say so at start-up and SHALL name the option that sets
    another folder.
14. THE engine SHALL be a library, and a command-line tool SHALL use the same
    library to run every deterministic step with no agent and no MCP client.
15. THE command-line tool SHALL follow the `cli-design` skill, including
    `--format pretty` and `--format json` and its exit codes.
16. WHEN the command-line tool runs an audit with no agent, THE tool SHALL
    produce the inventory and the deterministic checks, and SHALL say that the
    judgement steps were not run.
17. THE plugin's tests SHALL complete one run through each transport, and one
    run with a client that offers no optional MCP features.
18. THE design SHALL give the start command and the configuration entry for
    each of the four settings: local, cloud, desktop, and command line.

### 19. Independent of the target language

**User Story:** As a maintainer, I want every audit to work on code in any
language, and to adapt to what a repository holds, so that one set of audits
serves all my projects.

**Acceptance Criteria:**

1. Each audit definition SHALL state its question, its inventory, and its
   signals as concepts that name no language.
2. THE engine SHALL keep everything that is specific to a language in language
   packs, and SHALL hold no language-specific rule in its own code.
3. A language pack SHALL be a data file that gives, for one language: how to
   recognise its files, how each signal concept is written, its test and
   manifest conventions, the outside tools that apply, and the deterministic
   checks to recommend.
4. WHEN a run starts, THE server SHALL detect the languages, manifests, and
   frameworks in the scope, and SHALL record what it found in the run.
5. THE detection SHALL be deterministic.
6. WHEN a repository holds several languages, THE server SHALL apply to each
   file the pack for that file's language, within one run.
7. THE server SHALL choose the collectors, scanners, outside tools, and
   recommended checks of a run from what it detected, and SHALL NOT ask the
   user to name the language.
8. WHEN a file is in a language that has no pack, THE server SHALL still
   include the file in the run, and THE inventory step SHALL ask the agent to
   list that file's items by judgement.
9. Each item listed under criterion 8 SHALL be marked "added by judgement",
   and THE report SHALL name each language that had no pack under "not
   checked".
10. WHEN a pack does not define a signal concept that an audit uses, THE server
    SHALL treat that signal as having no pack for that language, as in
    criterion 8.
11. WHEN a finding is in a file of a given language, THE recommended check
    SHALL be one that the language's pack names for that language.
12. IF the pack names no deterministic check for a finding's language, THEN
    the finding SHALL say that none is known for that language.
13. THE server SHALL load a pack from the repository's configuration folder on
    the default branch and from the user's configuration folder, in addition to
    the packs it ships.
14. WHEN a new pack is added, THE engine SHALL need no change to its code.
15. IF a pack is not valid against the pack schema, THEN THE server SHALL
    refuse it and SHALL name the pack and the field that is wrong.
16. THE plugin SHALL ship packs for Rust, Python, TypeScript and JavaScript,
    shell, CI workflow files, Go, Java, C, and C++.
17. THE plugin's tests SHALL run one audit on a fixture that mixes at least
    three languages, one of which has no pack, and SHALL check that every file
    is covered and that the language with no pack is reported.
18. Each audit skill and each step SHALL give its examples for more than one
    language, and SHALL say that the examples are not a complete list.
