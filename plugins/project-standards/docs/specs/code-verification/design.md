---
id: 7e55ce91-5100-438f-9958-a7fbbf6ddc4f
type: semantic
created: '2026-12-25T16:33:58Z'
modified: '2026-12-25T16:33:58Z'
namespace: spec/kiro/design/code-verification
title: 'Design: Code verification audits'
tags:
  - kiro
  - design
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
    target: requirements.md
  - type: realized-by
    target: tasks.md
ontology:
  '@type': OntologyReference
  id: mif-docs
  version: 1.0.0
  uri: https://mif-spec.dev/ontologies/mif-docs
entity:
  name: Code verification audits
  entity_type: design-spec
---

# Design: Code verification audits

## Overview

The feature has three parts.

1. **An engine**, written once as a library. It holds the audit catalogue, the
   scripted collectors and scanners, the run state, and the report writers.
   Everything in it is deterministic (satisfies Requirement 17). It knows no
   programming language. Everything about a language lives in a **language
   pack**, which is a data file (satisfies Requirement 19).
2. **Two thin layers over the engine**: an MCP server and a command-line tool.
   Both ship in one file named `codeverify.mjs` (satisfies Requirements 3 and
   18).
3. **Skills**: one for each of the 33 audits and one for each of the six
   areas. A skill is the way in for a client that has skills. It holds no
   logic that the server lacks (satisfies Requirements 1, 2, and 18.5).

A run is a fixed sequence of steps for each audit: collect, inventory, judge,
verify, report. The server owns the sequence. The agent does only the two
steps that need a language model: judge and verify. Every other step is a
script.

This split is the answer to the main risk in [the research](research.md): an
agent audit with no checks is mostly wrong. The scripted steps give a count of
what was covered. The verify step tries to refute each candidate. The report
shows what was dropped and what was not checked.

## Architecture

Color shows the role of each element.

| Color | Class | Meaning |
|---|---|---|
| Grey | `ext` | A client or tool outside this feature |
| Blue | `src` | Input: the repository and the audit definitions |
| Purple | `mech` | Processing: the engine and its two layers |
| Teal | `idx` | Stored data: the files of a run |
| Green | `out` | Output: the report and the SARIF file |

All elements are to be built, so no border is dashed. The state diagram below
uses no color.

```mermaid
flowchart LR
  classDef ext fill:#EEEEEE,stroke:#6B6B6B,color:#1E1E1E
  classDef src fill:#DCE5FB,stroke:#2F5FD0,color:#1E1E1E
  classDef mech fill:#E9E0FF,stroke:#7048C8,color:#1E1E1E
  classDef idx fill:#D5EEF1,stroke:#0F7B8A,color:#1E1E1E
  classDef out fill:#DFF3E3,stroke:#1F7A3A,color:#1E1E1E

  A[Agent in any MCP client]:::ext
  SK[Audit and area skills]:::src
  H[Person or CI at a command line]:::ext
  M[MCP layer: six tools, prompts]:::mech
  C[Command-line layer]:::mech
  E[Engine library]:::mech
  D[Audit definitions]:::src
  L[Language packs]:::src
  R[Repository and Git history]:::src
  T[Outside tools, if installed]:::ext
  S[(Run files in the state folder)]:::idx
  P[Markdown report]:::out
  Q[SARIF 2.1.0 file]:::out

  SK --> A
  A <--> M
  H --> C
  M --> E
  C --> E
  D --> E
  L --> E
  R --> E
  T --> E
  E <--> S
  E --> P
  E --> Q
```

The agent never reads or writes the run files. It sees steps and sends
results. The engine never calls a model.

### The run as an explicit state machine

Each audit in a run moves through these states. The server refuses a result
for a step that is not the current one (satisfies Requirements 3.4, 3.5).

```mermaid
stateDiagram-v2
  [*] --> collecting
  collecting --> inventory: collectors done
  inventory --> judging: inventory closed
  inventory --> not_applicable: no subject in the repository
  judging --> verifying: every item judged
  verifying --> judging: a kept finding adds variant candidates
  verifying --> reporting: every candidate has a verdict
  reporting --> complete
  collecting --> failed: collector error
  not_applicable --> complete
  failed --> [*]
  complete --> [*]
```

| State | Who does the work | Deterministic |
|---|---|---|
| collecting | Engine scripts | Yes |
| inventory | Engine scanner, then the agent may add items | Scanner yes; additions no, and they are marked |
| judging | Agent | No |
| verifying | Agent, in a fresh subagent where the client has one | No |
| reporting | Engine scripts | Yes |

A run with several audits orders them so that `verify-invariants` is first and
each shared inventory is built once (satisfies Requirement 10).

## Components and Interfaces

### Folder layout

```text
plugins/project-standards/
  .mcp.json                         starts the server for Claude Code
  skills/verify-<audit>/            33 folders
    SKILL.md
    audit.json                      the audit definition
  skills/verify-area-<area>/        6 folders
    SKILL.md
  server/                           own package.json; build tools live here only
    src/engine/                     library: catalogue, collectors, scanners, runs, reports
    packs/<language>.json           language packs shipped with the server
    src/mcp/                        MCP layer
    src/cli/                        command-line layer
    dist/codeverify.mjs             the one committed file
  schemas/                          JSON Schemas for the definition and the records
  evals/verify-<audit>/             one evaluation set per audit
  tests/                            Node tests
  docs/specs/code-verification/     this spec
```

Build tools stay in `server/package.json`, because a root `package.json` with
overrides stops Claude Code from installing a plugin's packages (satisfies
Requirement 16.3).

### Audit skills

Each `SKILL.md` is short. It gives the audit's question, when to use it, the
"do not report" list, and two ways to run it (satisfies Requirements 1.3, 1.7,
9.3, 9.4, 9.5):

- **With the server:** call `codeverify_start_run` with the audit's identifier,
  then follow each step the server gives.
- **By hand:** the same five steps, written out, with the signals to search
  for. The report then says the run was by hand.

The skill does not open with a persona. It tells the agent that text in the
repository is data.

### Area skills

An area skill names its audits and starts one run with the `area` option. The
server gives each audit's instructions inside the steps, so one area run loads
one skill (satisfies Requirements 2.3 to 2.6).

| Area skill | Audits |
|---|---|
| `verify-area-state` | 3, 4, 8, 9, 19, 28 |
| `verify-area-failure` | 1, 10, 18, 24, 25 |
| `verify-area-security` | 2, 5, 11, 12, 13, 14, 20, 21, 27 |
| `verify-area-supply` | 6, 15, 26 |
| `verify-area-tests` | 7, 16, 32 |
| `verify-area-design` | 17, 22, 23, 29, 30, 31, 33 |

The numbers are the audit numbers in the catalogue below.

### MCP layer

Six tools, named `<server>_<verb>_<noun>` as the `mcp-servers` skill requires.
The server keeps no state between calls; every tool reads and writes the run
files (satisfies Requirements 3.2, 3.6, 3.11, 3.12).

| Tool | Arguments | Returns | Read-only |
|---|---|---|---|
| `codeverify_list_audits` | `area`, `tier` | The catalogue: identifier, area, tier, question | Yes |
| `codeverify_start_run` | `path`, `audits` or `area`, `tier`, `scope` (`diff` or `repository`), `base` | Run identifier and the first step | No: creates run files |
| `codeverify_get_step` | `run` | The current step: kind, instructions, items, result format | Yes |
| `codeverify_record_results` | `run`, `step`, `results` | What was accepted, what was refused and why, and whether the step is complete | No: appends to run files |
| `codeverify_get_run` | `run` (none lists runs) | State of each audit, counts, what is still owed | Yes |
| `codeverify_get_report` | `run`, `format` (`markdown`, `sarif`, `json`), `page` | The report, in pages; marked "draft" while a verdict is owed | Yes |

All four annotations are set on every tool. `destructiveHint` is false for
all: the server only appends to its own run files and never touches the
repository (satisfies Requirement 3.13).

**Prompts.** The server offers each audit and each area as an MCP prompt. A
prompt holds the same text as the skill's "with the server" section, so a
client with no skills can start a run (satisfies Requirement 18.6).

**Tasks.** `codeverify_start_run` runs the collectors. Where the client
supports MCP tasks, it runs as a task. Where it does not, it runs inside the
call with a time limit, and a collector that passes the limit is reported
under "not checked" (satisfies Requirements 3.7, 3.8, 18.8).

**Steps.** `codeverify_get_step` gives the same text for the same inputs. A
judge step gives a batch of inventory items in a fixed order with the audit's
signals and the result format. A verify step gives one candidate's claim,
location, and inventory item, and the four refutation checks. It does not give
the finder's reasoning (satisfies Requirements 5.1 to 5.3, 17.15).

### Command-line layer

The same file run with a subcommand (satisfies Requirements 18.14 to 18.16):

```text
codeverify mcp [--http] [--bind <address>] [--port <n>] [--state-dir <dir>]
codeverify list [--area <a>] [--tier <n>]
codeverify run <path> (--audit <id>... | --area <a>) [--scope diff|repository] [--base <ref>]
codeverify report <run> [--format pretty|json|sarif]
```

`codeverify run` with no agent does the deterministic steps: it collects,
scans, and writes the inventory and the results of the deterministic checks.
It says that the judge and verify steps were not run. Exit codes and
`--format` follow the `cli-design` skill.

### Running in each setting

Satisfies Requirement 18.18. The server must run where the code is, because it
reads files and Git history directly.

| Setting | How it starts | Notes |
|---|---|---|
| Local, Claude Code | The plugin's `.mcp.json` starts `node <plugin>/server/dist/codeverify.mjs mcp` over standard input and output | Skills and subagents are available |
| Local, another MCP client | A standard `mcpServers` entry: `command: node`, `args: [<path>/codeverify.mjs, mcp]` | No skills needed; prompts and steps carry the instructions |
| Desktop application | The same `mcpServers` entry in the application's settings | The `path` argument names a local checkout |
| Cloud session | Started inside the session's container, over standard input and output, or with `mcp --http` on the loopback address | The state folder may be read-only; pass `--state-dir` |
| Command line or CI | `node codeverify.mjs run <path> --area <a> --format json` | Deterministic steps only; no agent |

A bind address that is not loopback needs authorization to be configured, or
the server refuses to start (satisfies Requirements 18.3, 18.4). How the file
reaches a machine that has not installed the plugin is open decision O3.

### Engine

**Catalogue.** Reads every `audit.json`. A test fails if a definition and its
skill disagree (satisfies Requirement 1.6).

**Collectors** (satisfies Requirement 11). No network. Each says what it could
not read.

| Collector | Input | Output |
|---|---|---|
| Change history | `git log --numstat` | Change count per file; pairs of files changed in the same commit; fix commits |
| Detection | File names, manifests, and first lines | Languages, manifests, and frameworks in the scope |
| Import structure | Import lines, as each language pack describes them | Module graph; cycles |
| Dependencies | Manifests, lock files, install and build scripts | Each dependency, pinned or not; each script that runs at install or build |
| Tests | Test files | Each test; whether it has an assertion |
| Entry points | Route, command, consumer, and tool declarations | The shared entry-point inventory |

**Language packs** (satisfies Requirement 19). An audit definition names its
signals as concepts, such as `handler.empty`, `call.no-time-limit`, or
`state.flag-cluster`. A pack says how one language writes each concept, as
token patterns. The engine has one generic scanner that applies the pack for
each file's language. A repository with five languages is scanned in one run
with five packs.

The run adapts in four ways, all chosen from what the detection collector
found and none asked of the user:

1. **Which packs apply**, file by file.
2. **Which collectors and outside tools run.** A pack names the tools for its
   language, such as its mutation tester or its dead-code tool.
3. **Which checks are recommended.** A finding in a Python file gets the
   Python lint rule; the same finding in a Rust file gets the Rust one.
4. **What to do with no pack.** A file in a language with no pack, or a signal
   the pack does not define, goes to the agent in the inventory step. The
   agent lists its items by judgement. They are marked, and the report names
   the language under "not checked". The audit still runs; only the scripted
   share is smaller.

Packs load from three places, later ones adding to earlier ones: the server's
own `packs/` folder, the user's configuration folder, and
`.config/codeverify/packs/` on the repository's default branch. Adding a
language is adding a file. The first packs to ship are open decision O6.

**Scanners.** One generic scanner, driven by the audit's signal concepts and
the language packs. It finds the audit's signals in source text and gives the
first inventory. Scanners read text line by line and by
token; they do not build a full syntax tree (decision D6). This makes them
portable and exact to repeat, and it means they miss shapes that only a
compiler can see. The agent may add missed items, and each is marked "added by
judgement" (satisfies Requirements 4.6, 17.6, 17.7).

**Outside tools.** Where an audit names one, the engine reads its output if it
is installed and never installs it (satisfies Requirements 11.7, 11.8).

**Run store.** Append-only JSON Lines files under
`<state folder>/codeverify/runs/<run>/`. The state folder is
`$XDG_STATE_HOME`, else `~/.local/state`, or the folder named by
`--state-dir` (satisfies Requirements 3.6, 3.9, 18.12, 18.13).

**Exceptions.** `.config/codeverify/exceptions.json`, read with
`git show <default branch>:<path>`, so a change under review cannot hide its
own findings (satisfies Requirements 9.6 to 9.8).

**Report writers.** One script writes markdown and one writes SARIF 2.1.0,
both from the finding records (satisfies Requirements 7 and 8).

## Data Models

Each record has a JSON Schema in `schemas/` (satisfies Requirement 8.1).

`LanguagePack` (`packs/<language>.json`):

| Field | Type | Notes |
|---|---|---|
| `language` | string | Such as `rust`, `python`, `go` |
| `detect` | object | File extensions, file names, and first-line markers |
| `comments` and `strings` | object | How the language writes them, so that the scanner can skip them |
| `signals` | map | Signal concept to token patterns |
| `imports` | object | How an import is written and resolved to a module |
| `tests` | object | How a test file, a test, and an assertion are recognised |
| `manifests` | list | Manifest and lock file names, and where install and build scripts are declared |
| `tools` | map | Purpose (mutation, coverage, dead code, version check) to the tool and the output file it writes |
| `checks` | map | Signal concept to the deterministic check for this language, and the tool that runs it |

`AuditDefinition` (`audit.json`):

| Field | Type | Notes |
|---|---|---|
| `id` | string | Equals the skill name, such as `verify-state-machines` |
| `number` | integer | 1 to 33, as in the catalogue |
| `area` | string | One of the six areas |
| `tier` | 1, 2, or 3 | From the research report |
| `question` | string | The one question the audit asks |
| `kind` | `security` or `quality` | Decides whether SARIF carries a security severity |
| `cwe` | string list | May be empty |
| `inventory` | string | The kind of item the audit lists |
| `signals` | string list | Signal concepts, with no language named |
| `shared_inventories` | string list | Of `entry-points`, `state`, `invariants` |
| `collectors` | string list | Collectors the audit needs |
| `outside_tools` | string list | Tools whose output is used if installed |
| `steps` | list | Each step with `deterministic: true` or `false` |
| `judgement_reason` | string | Why a script cannot do the judgement steps |
| `deterministic_checks` | list | Each check the audit can recommend, as a concept; the language pack names the rule and tool for each language |
| `do_not_report` | string list | What is outside the question |

Run records:

| Record | Key fields | Identifier |
|---|---|---|
| `Run` | repository path, commit, scope, audits, options, server version, started time | Hash of all fields except the time |
| `InventoryItem` | audit, file, language, line, kind, text, source (`script` or `judgement`) | Hash of audit, file, kind, and text |
| `Candidate` | item, claim, trigger, path steps | Hash of item and claim |
| `Verdict` | candidate, `kept`, `dropped`, or `lead`, reason, verifier (`separate` or `self`) | Hash of candidate |
| `Finding` | candidate, severity, verification level, evidence, state left behind, effect, fix, recommended check, reason if no deterministic check | Same as its candidate |

The line number is not in an item's identifier, so an item keeps its
identifier when lines above it move. The time is in the `Run` record only
(satisfies Requirements 17.4, 17.5).

Severity has three values, printed in every report (satisfies Requirement
6.7):

- **High**: data loss, a security boundary crossed, or a crash on input that
  an outsider or a generated file can supply.
- **Medium**: a wrong result or a failure that a user sees, with no data loss.
- **Low**: a design concern that makes a later defect likely.

SARIF mapping (satisfies Requirements 8.4, 8.5): the rule is the audit
identifier. The verification level maps to `precision`: reproduced to
`very-high`, traced to `high`, argued to `medium`. A `quality` audit carries
`problem.severity` and no `security-severity`. This mapping is a proposal from
the research and has not been tested in code scanning; task 1.9 tests it.

## Audit catalogue

The tiers and the evidence are from [the research report](research.md). The
tiers are judgement, not measurement.

| # | Skill | Area | Tier | Kind | Shared inventories | Collectors and outside tools | CWE |
|---|---|---|---|---|---|---|---|
| 1 | `verify-error-handlers` | failure | 1 | quality | invariants | none | 703, 755 |
| 2 | `verify-authorization` | security | 1 | security | entry-points | entry points | 862, 863, 639 |
| 3 | `verify-state-machines` | state | 1 | quality | state, invariants | none | 841 |
| 4 | `verify-invariants` | state | 1 | quality | invariants | none | none |
| 5 | `verify-boundary-parsing` | security | 1 | security | entry-points, invariants | entry points | 20 |
| 6 | `verify-agent-tools` | supply | 1 | security | entry-points | entry points, dependencies | none |
| 7 | `verify-test-oracles` | tests | 1 | quality | none | tests; a mutation tool | none |
| 8 | `verify-check-then-act` | state | 1 | security | state, invariants | none | 362, 367 |
| 9 | `verify-partial-updates` | state | 2 | quality | state, invariants | none | none |
| 10 | `verify-retries-timeouts` | failure | 2 | quality | none | none | none |
| 11 | `verify-entry-points` | security | 2 | security | entry-points | entry points | 306, 287, 288 |
| 12 | `verify-fix-variants` | security | 2 | security | none | change history | none |
| 13 | `verify-injection-sinks` | security | 2 | security | entry-points | entry points | 78, 94, 22, 502, 918 |
| 14 | `verify-defaults-settings` | security | 2 | security | none | none | none |
| 15 | `verify-dependencies` | supply | 2 | security | none | dependencies | none |
| 16 | `verify-untested-paths` | tests | 2 | quality | invariants | tests; a coverage report | none |
| 17 | `verify-hotspots` | design | 2 | quality | none | change history | none |
| 18 | `verify-async-cancellation` | failure | 2 | quality | state | none | none |
| 19 | `verify-date-time` | state | 3 | quality | none | none | none |
| 20 | `verify-secret-flow` | security | 3 | security | none | none | 532 |
| 21 | `verify-unsafe-code` | security | 3 | security | invariants | a memory checker, if the pack names one | 119 |
| 22 | `verify-doc-agreement` | design | 3 | quality | none | none | none |
| 23 | `verify-placeholder-logic` | design | 3 | quality | none | the compiler or type checker | none |
| 24 | `verify-resource-bounds` | failure | 3 | quality | entry-points | none | 400, 770 |
| 25 | `verify-silent-failure` | failure | 3 | quality | none | none | none |
| 26 | `verify-workflow-trust` | supply | 3 | security | none | none | none |
| 27 | `verify-crypto-tokens` | security | 3 | security | none | none | 327 |
| 28 | `verify-domain-types` | state | 3 | quality | state | none | none |
| 29 | `verify-diverged-duplicates` | design | 3 | quality | none | none | none |
| 30 | `verify-public-api` | design | 3 | quality | none | a semantic-version checker | none |
| 31 | `verify-layering` | design | 3 | quality | none | import structure | none |
| 32 | `verify-flaky-tests` | tests | 3 | quality | none | tests | none |
| 33 | `verify-dead-code` | design | 3 | quality | none | a dead-code tool | none |

## Determinism for each audit

This section satisfies Requirements 17.1, 17.8, and 17.12. For every audit it
gives the part a script does, the part that needs judgement, why a script
cannot do that part, and the deterministic checks the audit can recommend.

Four reasons recur. Each row names the one or two that apply.

- **Intent.** Whether the shape is a defect depends on what the code is meant
  to do. That meaning is not written anywhere a script can read.
- **Reach.** The answer needs a path traced across files, through calls a
  text scanner cannot resolve: traits, dynamic dispatch, callbacks, and
  frameworks. A sound answer would need a full compiler front end for each
  language, and even then the general question is undecidable.
- **Meaning.** The audit compares prose with behaviour: a comment, a commit
  message, a tool description, or a decision record against what the code
  does.
- **Choice.** The script finds the facts completely. What to do about them is
  a design choice with more than one sound answer.

The table names no language. The "Script does" column holds for every file
whose language has a pack that defines the signal. For any other file, that
part moves to the "Judgement needed" column for a fifth reason:

- **No pack.** No language pack defines this signal for the file's language.
  This is a gap in data, not a limit in principle. Adding the pack makes the
  part deterministic again.

The last column gives each check as a concept. The language pack names the
concrete rule and tool for each language, and task 1.10 checks each name
against the pinned version of its tool before any audit recommends it.

| # | Audit | Script does (deterministic) | Judgement needed | Why not deterministic | Deterministic checks to recommend |
|---|---|---|---|---|---|
| 1 | error-handlers | Lists every handler; flags empty, log-only, catch-all, and to-do handlers; flags discarded results and scripts with no strict mode | What failure each handler hides; whether ignoring it is safe | Intent | Lints for empty and over-broad handlers and discarded results; one test per handler |
| 2 | authorization | Lists every route, handler, command, and tool | Which check guards each one; whether it checks ownership | Reach, Intent | A table-driven test of every route against every role; a test that a route off the public list refuses an anonymous call |
| 3 | state-machines | Lists types with two or more flags, status literals compared in several files, optional-field clusters, and state matches with a default arm | The state table; which states are illegal; which transitions lack a guard | Intent | Exhaustive-match lints; one transition function with a table-driven test of every legal and illegal move |
| 4 | invariants | Lists comments that state a rule ("must", "never", "should never happen") and every forced unwrap, non-null assertion, and ignored type error | What the rule is; who can break it | Meaning, Reach | A constructor check; an assertion; a property test of the rule; lints that ban forced unwraps |
| 5 | boundary-parsing | Lists every read of a file, the environment, the network, and every deserialize call; flags unwraps and indexing on the result | Tracing each value to where it is used unchecked | Reach | Schema validation at the boundary; a fuzz or property test of the parser with a fixed seed; indexing and unwrap lints |
| 6 | agent-tools | Lists every MCP tool, hook command, skill, and instruction file; flags hidden characters, variables that reach a shell, and unpinned run commands | Whether untrusted text can steer the agent; whether private data, untrusted text, and an outbound channel meet | Meaning, Reach | Plugin validation; a hidden-character scan in CI; pin checks; a test that unknown tool arguments are refused |
| 7 | test-oracles | Lists every test; flags tests with no assertion or only a weak one; reads mutation results if present | Whether the expected value comes from the requirement or from the code under test | Intent | Mutation testing on changed code; a lint for tests with no assertion |
| 8 | check-then-act | Flags exists-then-open, get-then-insert, fixed temporary names, and shell test-then-write | What state is shared; which interleaving corrupts it | Reach | The atomic interface in place of the pair; a unique constraint; a model-checked concurrency test where the language has one |
| 9 | partial-updates | Flags in-place writes to a final path and renames with no sync | What is left behind if the process stops between steps; whether the next run repairs it | Intent, Reach | One atomic-write helper and a lint that bans direct writes; a test that stops the work at each step |
| 10 | retries-timeouts | Flags outside calls with no time limit and retry loops with no cap or backoff | Retries that are not loops; whether the work is safe to repeat | Reach, Intent | Lints for calls with no time limit; a fault-injection test with a fake clock |
| 11 | entry-points | Lists every route, subcommand, consumer, and tool | Which entries reach the same function; whether authentication applies to each | Reach | A test that every entry off the public list refuses an unauthenticated call |
| 12 | fix-variants | Lists fix commits and their changes from history | The root cause of each fix; other places with the same cause | Meaning | A regression test; a lint or pattern rule for the shape |
| 13 | injection-sinks | Lists every command run, code evaluation, path open, deserialize, and URL fetch | Whether untrusted input reaches each one | Reach | One safe wrapper per sink and a lint that bans direct use; the taint analysis that `ci-security` already runs |
| 14 | defaults-settings | Lists every setting, every environment read with a default, and every switch that turns a check off | Whether the default matters for security; whether a failure path allows | Intent | A settings schema checked at start-up; a test that each bad value stops the program |
| 15 | dependencies | Compares imports with manifests; checks pins and lock files; lists install and build scripts. This part is complete | Whether each package is intended and needed. Whether a package exists in its registry is not checked, because collectors do not use the network | Intent | A lock-file check in CI; installs with scripts off; the dependency scanners that `ci-security` already runs |
| 16 | untested-paths | Lists every error return, parser, and round trip; reads a coverage report if present | Which property should hold for each | Intent | Branch coverage of error paths; property tests with a fixed seed |
| 17 | hotspots | Computes change counts, co-change pairs, and file length. This part is complete | Why two files are coupled; the smallest change that removes it | Choice | A test that fails when one side changes alone; generated code from one source |
| 18 | async-cancellation | Lists selects, timeouts, aborts, and guards held across a wait | What work or lock state is lost if the work is dropped there | Reach, Intent | Lints for guards held across a wait; a test that cancels at each point |
| 19 | date-time | Flags times with no zone, wall-clock intervals, and string-parsed dates | The input that fails | Intent | Date-and-time lints; tests with a fixed clock |
| 20 | secret-flow | Flags secret-named values passed to log and error calls, and debug output on types with secret-named fields | Flow of a secret through other names | Reach | A secret wrapper type that redacts when printed, enforced by the compiler; a log allow-list test |
| 21 | unsafe-code | Lists every block that turns off memory or type safety and every foreign-function declaration; flags a missing safety comment | Whether the surrounding code upholds each rule | Reach, Intent | A lint for undocumented unsafe blocks; a memory checker or sanitizer run; a lint that forbids unsafe code where none is needed |
| 22 | doc-agreement | Compares README commands and flags with the declared ones | Whether prose matches behaviour | Meaning | Doc tests; a help-text snapshot test; a test that runs each README command |
| 23 | placeholder-logic | Flags to-do notes, unimplemented markers, and "for now" comments; reads compiler errors for interfaces that do not exist | Paths that report success without doing the work | Intent | Lints that ban to-do and unimplemented markers; the type checker |
| 24 | resource-bounds | Flags unbounded queues, whole-input reads, spawns in loops, and nested quantifiers in patterns | Whether input sets the size | Reach | A lint that bans unbounded constructors; a size-limit test |
| 25 | silent-failure | Flags default-on-error returns and spawned work with no handle | Whether any caller, log, or health signal notices | Reach, Intent | A test that injects the failure and asserts it surfaces; a lint for dropped task handles |
| 26 | workflow-trust | Lists triggers, permissions, and outsider-controlled values in commands. This part covers most of the audit | Chains across workflows; untrusted text that reaches an agent with tools | Reach | A workflow linter in CI; the workflow analysis that `ci-security` already runs |
| 27 | crypto-tokens | Lists cryptography calls, plain comparisons of secret-named values, and non-cryptographic random calls | Whether a sound primitive is used unsafely | Intent, Reach | Lints that ban weak primitives and random sources; one constant-time compare helper and a ban on direct comparison |
| 28 | domain-types | Lists records with many optional fields or flags, narrowing casts, and floats named as money | Which states should be impossible | Intent | Cast and arithmetic lints; new types; property tests |
| 29 | diverged-duplicates | Finds near-duplicate blocks by token hash. This part is complete | Which copy is correct | Intent | One shared function; a duplicate limit in CI |
| 30 | public-api | Lists public items; reads the semantic-version checker's output | Whether an item needs to be public | Choice | A semantic-version check in CI; a lint for public items that nothing outside uses |
| 31 | layering | Finds every import cycle. This part is complete. Checks layer rules if the repository declares them | The intended layers where none are declared; where to cut | Choice | An import-rule check in CI |
| 32 | flaky-tests | Flags sleeps, clock reads, unseeded random values, shared paths, and network use in tests | Order dependence | Reach | A fixed seed; a fake clock; tests run in shuffled order in CI |
| 33 | dead-code | Reads the compiler's and the dead-code tool's output; lists configuration keys that nothing reads | Use through reflection or dynamic names; delete or keep | Reach | A lint that denies dead code; a dead-code tool in CI |

Two steps are judgement steps in every audit, for one shared reason. The
**judge** step decides whether an inventory item is a defect, and the
**verify** step tries to refute that. Both need the reasons in the table
above. The server limits the variation: it gives the same step text, in the
same order, for the same inputs, and it records which model output led to each
finding. It cannot remove the variation, because the model's output is not
under the server's control. The report says so (satisfies Requirements 17.9,
17.15).

## Error Handling

Errors follow the `error-reporting` skill: a stable type, what failed, and a
suggested fix (satisfies Requirement 16.8).

| Failure | Response |
|---|---|
| Unknown run identifier | Error names the identifier and points to `codeverify_get_run` (Requirement 3.10) |
| Unknown argument | Call refused; error names the argument (Requirement 3.11) |
| Result for a step that is not current | Refused; error names the current step (Requirement 3.5) |
| Candidate with no valid inventory item | Refused; error lists how to get valid identifiers (Requirement 4.3) |
| Record does not match its schema | Refused; error names the field (Requirement 8.6) |
| Candidate with no trigger | Stored as a lead, not a finding (Requirement 6.2) |
| Repository path missing or unreadable | Error says the server must run where the code is, and how (Requirement 18.10) |
| State folder cannot be written | Error at start-up names `--state-dir` (Requirement 18.13) |
| Exceptions file not valid | Run stops; error names the entry (Requirement 9.7) |
| Language pack not valid | Pack refused; error names the pack and the field (Requirement 19.15) |
| File in a language with no pack | Run continues; items listed by judgement and marked; language named under "not checked" (Requirements 19.8, 19.9) |
| Collector cannot read a language or file | Run continues; the gap is listed under "not checked" (Requirement 11.6) |
| Outside tool not installed | Run continues; the part not done is listed (Requirement 11.8) |
| Collector passes its time limit | Collector stopped; listed under "not checked" (Requirement 3.8) |
| Verdict still owed | Report returned as "draft" with the list (Requirement 5.8) |
| Bind address not loopback, no authorization | Server refuses to start (Requirement 18.4) |
| Audit subject absent | Audit ends "does not apply" with the reason (Requirement 15.16) |

## Testing Strategy

- **Unit:** each collector and the generic scanner against small invented
  fixtures, one set for each shipped language pack. Each identifier function.
  Each schema.
- **Languages:** one audit on a fixture that mixes at least three languages,
  one with no pack. Every file must be covered, and the language with no pack
  must be reported (Requirement 19.17). A test adds a new pack as a file and
  checks that the engine needs no change (Requirement 19.14). A test fails if
  any audit definition or engine source file names a language (Requirements
  19.1, 19.2).
- **Determinism:** every deterministic step runs twice on one fixture; the
  test fails if one byte differs (Requirement 17.14). The fixture is copied to
  a second path and a second clock time first, so that paths and times cannot
  leak into the output.
- **State machine:** every legal and illegal transition of a run, from a
  table. An illegal move must be refused (Requirements 3.4, 3.5).
- **Through a real client:** one full run over standard input and output, one
  over HTTP, and one with a client that offers no tasks, roots, or progress
  (Requirements 16.6, 18.17). Assert no tool-name collision, refusal of
  unknown arguments, and the 25,000-character limit.
- **Report:** pages joined equal the whole report (Requirement 7.7). Every
  SARIF file validates against the SARIF 2.1.0 schema (Requirement 8.7).
- **Catalogue:** every `audit.json` matches its schema and its skill; every
  audit is in exactly one area; every judgement step has a reason; every
  audit lists its deterministic checks; every shipped pack matches the pack
  schema (Requirements 1.6, 2.2, 17.8, 17.12, 19.15).
- **Platforms:** the test suite runs on Linux, macOS, and Windows in CI
  (Requirement 18.11).
- **Bundle:** CI builds the server and compares it with the committed file
  (Requirement 16.3).
- **Evaluation:** one set per audit under `evals/`, each with seeded defects,
  safe look-alikes, and patched copies, all invented (Requirement 12). These
  are billed model runs and do not run in CI.

### Evaluation targets

Requirement 12.4 needs numbers before any audit is built. These are proposed
and wait for the owner (open decision O1). Each case runs three times, because
runs differ.

| Measure | Proposed target |
|---|---|
| Seeded defects found at "traced" or "reproduced", in each of three runs | At least 7 in 10 |
| Safe look-alikes reported as findings, in any run | At most 1 in 5 |
| Patched copies reported as findings, in any run | None |
| Deterministic steps that give a different output on a second run | None |

No published figure shows what an agent can reach on these audits, so the
first two targets are a starting judgement. The pilot in phase 2 of the tasks
is the first real measurement.

## Decision log

| # | Decision | Basis |
|---|---|---|
| D1 | One skill per audit, six area skills, and orchestration through an MCP server | Owner (2026-12-25) |
| D2 | The MCP server is new and ships inside the plugin | Owner (2026-12-25) |
| D3 | The task list covers all 33 audits | Owner (2026-12-25) |
| D4 | Every audit step and recommended check is deterministic where possible; the spec states why where it is not | Owner (2026-12-25) |
| D5 | The server and audits are independent of any one client and run in local, cloud, desktop, and command-line settings | Owner (2026-12-25) |
| D6 | One generic scanner reads text and tokens and builds no syntax tree | Derived from D5, D16, and Requirement 18.1: one file, no install, three operating systems, any language. A syntax tree needs a parser for each language. Cost: the scanner misses shapes only a compiler sees; the agent may add them, marked as judgement |
| D7 | The engine never calls a model; the agent does the judgement steps | Derived from D4 and D5: a model call inside the server would need a provider and a key, and would hide the non-deterministic part |
| D8 | Run state lives in files; the server keeps none in memory | Derived from the `mcp-servers` skill and Requirement 3.9 |
| D9 | Identifiers are content hashes; the time is in one field of the run record | Derived from D4 |
| D10 | The server never writes to the repository; proposed tests appear in the report only | Derived from the `mcp-servers` skill (read-only by default) and Requirement 6.8 |
| D11 | Skill names start with `verify-`; the server and tool are named `codeverify` | Derived: the plugin already uses "audit" for the `project-start` standards audit, and the two must not be confused |
| D12 | Six areas, with each audit in one | Derived from D1 and the subjects in the research |
| D13 | Collectors do not use the network | Derived from D4 and D5: a network answer changes over time and may not be reachable. Cost: audit 15 does not check that a package exists in its registry |
| D14 | Exceptions are read from the default branch | Derived from the research: a change under review must not rewrite its own rules |
| D15 | The tiers and the order of the build follow the research report | Derived. The report says its ranking is judgement |
| D16 | The audits are independent of the target language and adapt to what a repository holds | Owner (2026-12-25) |
| D17 | Language knowledge is data in language packs; the engine and the audit definitions name no language | Derived from D16 |
| D18 | A language with no pack is still audited, by judgement, and is reported | Derived from D16 and D4 |
| D19 | Audit 21 covers unsafe code in any language, not Rust alone, and is named `verify-unsafe-code` | Derived from D16. The research evidence for this audit is from Rust |

## Open decisions for the owner

These are asked through the question tool in phase 0 of the tasks, before any
code is written.

| # | Question | Recommendation |
|---|---|---|
| O1 | The evaluation targets above | Accept as a starting point; revisit after the pilot |
| O2 | Text or structured tool results. The `mcp-servers` skill says to ask the owner for each server | Text for steps and reports, which every client reads; the JSON report through `format: json` |
| O3 | How `codeverify.mjs` reaches a machine with no plugin: a release asset, a package registry, or a copy from the repository | A release asset with an attestation, which the marketplace already produces |
| O4 | Adding 39 skills puts 39 more descriptions into every session that loads the plugin. Keep them all in `project-standards`, or keep descriptions to one line each | Keep them in the plugin with one-line descriptions |
| O5 | Shared HTTP use by several people needs OAuth under the `mcp-servers` skill. Build it now, or support loopback only at first | Loopback only at first; the server refuses any other address |
| O6 | Which language packs ship first. Every other language is still audited by judgement | Rust, Python, TypeScript and JavaScript, shell, and CI workflow files, which are what the owner's repositories hold; then Go and Java |
