# Decision log

`Owner` means the owner chose it when asked. `Derived` means it was read from
the owner's repositories, taking the newest practice where they differ. A
derived rule is a default that the owner may correct; do not present it as
something they said.

| # | Decision | Basis |
|---|---|---|
| 1 | General preferences, plus the owner's written style guide where one exists (see 25). The skills name no product and no organization, except `project-docs`, which writes MIF documents (see 48) | Owner, 2026-12-24. Before that: general preferences only, with no branding, product naming, or organization facts (Owner, 2026-12-16) |
| 2 | One plugin with many skills, plus a read-only audit script | Owner, 2026-12-16 |
| 3 | Where repositories differ, the newest practice wins; ask on a real tie | Owner, 2026-12-16 |
| 4 | Decision records live in `docs/adr/`, named `ADR-NNN-kebab-title.md` with three digits from `001` | Owner, 2026-12-23. Before that: `docs/decisions/NNNN-kebab-title.md` (Owner, 2026-12-16) |
| 5 | Decision records use the full Structured MADR form and must validate | Owner, 2026-12-16 |
| 6 | Exit codes: 0 ok, 1 findings, 2 usage, 3 refused, 4 input, 5 target, 70 internal | Owner, 2026-12-16 |
| 7 | `--format pretty\|json`, chosen by whether the stream is a terminal | Owner, 2026-12-16 |
| 8 | A project configuration file only when a setting belongs to the project | Owner, 2026-12-16 |
| 9 | Text or structured results from MCP tools: decided per server | Owner, 2026-12-16 |
| 10 | No Git hook runs checks | Owner, 2027-01-01. Before that: local checks ran from a plain `.githooks/` folder (Owner, 2026-12-16) |
| 11 | Squash merges, for each part of a stack too. A stack is made with `gh stack` from its first branch to one merge | Owner, 2026-12-16 and 2026-12-27. Amended the same day: before, a stack was merged through its top pull request with a rebase merge |
| 12 | Commits and pull requests may credit Claude | Owner, 2026-12-16 |
| 13 | 90% coverage, strict Python everywhere, blocking ShellCheck, every strict TypeScript flag | Owner, 2026-12-16 |
| 14 | Changelog and gate, immutable releases, secret scanning, expiry on waivers | Owner, 2026-12-16 |
| 15 | The current Node.js LTS, looked up, not copied from an older repository | Owner asked whether 24 was out of date, 2026-12-16; 26 is the active LTS |
| 16 | TypeScript files are named in kebab-case | Owner, 2026-12-16 |
| 17 | `main` needs a pull request, passing checks, resolved conversations, and linear history, but no approval | Owner, 2026-12-16 |
| 18 | A documentation site deploys when its change merges to `main` | Owner, 2026-12-24. Before that: sites publish on release only (Owner, 2026-12-16) |
| 19 | XDG folders on every platform, located by flag, then configuration file, then XDG variable, then home default | Owner, in an earlier decision record |
| 20 | Tools emit signals and never route alerts; telemetry is off until switched on | Owner, in earlier feedback |
| 21 | Whoever creates a data store decides how personal data in it is handled | Owner, in earlier feedback |
| 22 | MIT license where a repository has none; an existing license is never changed | Owner, in an earlier decision record; the second half Owner, 2026-12-23. Before that the audit reported any license that was not MIT |
| 23 | A new project starts with a core setup; the rest is listed, and added when needed | Owner, 2026-12-16 |
| 24 | `jiff` for time in new Rust projects, because `chrono` is unmaintained; existing projects stay as they are | Owner, 2026-12-16 |
| 25 | Where these skills and the owner's written style guide differ, the style guide wins, and the skill and the audit change to agree | Owner, 2026-12-23 |
| 26 | The Diátaxis folders are `tutorials`, `how-to`, `reference`, and `explanation`; none is kept empty | Owner, 2026-12-23. Before that: `tutorial`, singular (Derived) |
| 27 | The root README opens with the social preview image, the project name as the H1, and the badge row | Owner, 2026-12-23. Before that: no hero image or badge row (Derived) |
| 28 | `CONTRIBUTING.md`, `.editorconfig`, and a markdownlint configuration are root files; the last two are copied, not adjusted | Derived from 25 |
| 29 | A site pins Astro and Starlight exactly, keeps hex colors in its one stylesheet, and holds a shared stylesheet as a locked copy | Derived from 25. Before that: "current versions" (Derived) |
| 30 | A rule the style guide does not state is advice in the audit, never a required finding: `AGENTS.md`, `CLAUDE.md`, the `check` command, `docs/README.md`, the form of a decision record (fields, status, the 300-character description, headings), and `diataxis_type` | Owner, 2026-12-24: "keep as advice only". Before that these were required, except `diataxis_type` |
| 31 | A plan sits in `docs/specs/<topic>/` (requirements, design, tasks) or in `docs/plans/<topic>/` (prd, tasks); both are accepted | Owner, 2026-12-24. Before that: `docs/specs` only (Derived) |
| 32 | `docs/references` is a wrong folder name; the folder is `docs/reference` | Owner, 2026-12-24 |
| 33 | Where the owner has a repository template, a new repository starts from it and is then audited. The CI and release templates in these skills are for a repository with no template and no central workflows to call | Owner, 2026-12-24 |
| 34 | A release attests provenance, an SBOM, a signature, a vulnerability report, and the verdict of each gate, and verification reads the verdict. The audit reports, as advice, a workflow that publishes with no attestation or verification step in sight | Owner, 2026-12-24: release attestations are in scope, and the audit check is advice because it reads text. The list of what is attested is derived from the owner's release workflows |
| 35 | A sample is not the project: the audit skips eval data, test data, and a skill's files for copying | Derived, after the audit reported its own templates as defects |
| 36 | A finished product is reviewed from `medium` effort upward: fix what a round finds, and review again only if it found an important defect. No level is skipped on the way up | Owner, 2026-12-29. Before that: from `low` (Owner, 2026-12-26) |
| 37 | In a health review every confirmed defect is fixed, whatever its severity. The owner agrees the plan, is asked only how to fix an important defect where there is a real choice, and is never brought a minor one | Owner, 2026-12-26 |
| 38 | A round that confirms three or more important defects is repeated, and one or two send the part up a level. None means it is healthy, however many minor ones there are: those are fixed, and lead to no other review. The same goes for each pass over a change, and for documentation. The owner may ask for one more level | Owner, 2026-12-26 and 2026-12-29. Before that, a clean `low` led to `medium`, and a change always got three passes |
| 39 | A health review has a pass budget, agreed with the plan. Running out ends the passes, not the fixing: no confirmed defect is left unfixed, and the review does not end early. The owner then closes it: see the next row | Owner, 2026-12-26 |
| 40 | The owner closes every health review. Once everything found is fixed, they get the facts and a judgement, and choose to go ahead, add passes, or hold. They are asked when the work is healthy, when the passes are used, or after three rounds at `medium` or above that found important defects | Owner, 2026-12-26 |
| 41 | In a health review, a defect is important if it loses or damages data, opens a security hole, publishes something wrong, or makes a main task fail or give a wrong result with no easy way around it. Everything else is minor, also where normal use meets it | Owner, 2026-12-29. Before that, all that normal use could run into was important, and reviews went on for up to 24 passes |
| 42 | A health review asks the owner to sync a repository that is behind its remote, before it does anything else | Owner, 2026-12-26 |
| 43 | Every health review runs in a worktree: on the branch of finished work that will become a pull request, or on a new branch from the synced default branch when the aim is to improve an existing codebase | Owner, 2026-12-26 |
| 44 | Each cause that a health review fixes becomes one part of a stack while the review runs, and later fixes for it go into that part. The stack stays on the owner's computer until they close the review. They hear the cost first, and it is merged once | Owner, 2026-12-26 and 2026-12-27. The size and order of the groups, and how a record follows a rebase, are derived |
| 45 | A health review can run without questions, only when the owner starts it so and sets the pass limit. It takes its own recommendations, lists each one with what it passed over, and still stops for anything published, merged, or left unfixed | Owner, 2026-12-26 |
| 46 | A health review asks whether the project is finished or still being built. One still being built gets its design checked: `low` repeats until it settles, shared causes are sought after every round, and the higher levels wait until it is finished | Owner, 2026-12-26 |
| 47 | Nothing has to run before a push: no `check`, no tests, no code review, and no `gate`. If the pull request is open without one, `/code-review medium` is suggested. Once a `health-review` has reached its stopping point, no other review is suggested, except `medium` for program code or workflows it did not cover | Owner, 2026-12-26, and 2027-01-01 for the first sentence. Before that, every change got `check`, a `low` review, and `gate` before it was pushed. |
| 48 | One skill, `project-docs`, establishes, updates, audits, improves, and cleans up documentation. It lives in this plugin, although it depends on MIF | The place: Owner, 2026-12-27, until row 65 moved it to `project-process`. One skill instead of several: derived, because assistants install a skill by its folder, so the parts that share a script stay together |
| 49 | In `project-docs`, scripts check first, and judgment adds to them. It works in any assistant that supports skills | Owner, 2026-12-27 |
| 50 | Documentation is reviewed from `medium` upward, again only after a round with an important defect, and the owner closes the review. It can start from new work, and then covers the documents which that work affects | Owner, 2026-12-27. The three levels, the round limits, and the weights that rank pages by their Git history are derived |
| 51 | In `project-docs`, separate agents read, and the main assistant checks and fixes. An assistant that cannot start one says so in the report | Raised by the owner, 2026-12-27. The limits on the number of readers are derived |
| 52 | Pages under `docs/` are MIF documents. Root files keep their usual form. Every document and every reply follows ISO 24495-1:2023, plain language | Owner, 2026-12-27 |
| 53 | `project-docs` delivers every change to documents as a stack of draft pull requests, one for each group of related work, as a core step and not an option. The stack starts when the groups are agreed, before the writing. A script checks it before it is pushed. The owner hears the cost first, and it is merged once | Owner, 2026-12-27. How to group, and what the script checks, are derived |
| 54 | One skill, `stacked-prs`, holds every rule for stacks, and the others use it. It uses `gh stack` fully, and a script checks before each step that can lose work. It was built with evals | Owner, 2026-12-27. What the script checks is derived |
| 55 | An agent starts a health review only when the owner asks for it, and does not suggest one | Owner, 2027-01-01. Before that, it also started one when told to continue, and otherwise suggested it once |
| 56 | A question for the owner in text is sent back once, to be asked through the question tool. The hook is on wherever the plugin is, and `PROJECT_STANDARDS_ASK=off` turns it off | Owner, 2026-12-30. The switch: Derived |
| 57 | The `rust` skill states the nesting limit that `clippy.toml` holds | Owner, 2026-12-30, after a test: 9 of 12 tasks broke the limit without the line, and none with it |
| 58 | `session-review` counts repeated problems with a script, keeps the decisions, and compares the rate before and since a fix. A hook keeps the count fresh, and only after the owner has run the first scan. The skill is short: advice alone made no difference in three tests | Owner, 2026-12-30: a lasting tool, scripts wherever possible. The thresholds: Derived |
| 59 | `AGENTS.md` has a "Code navigation (LSP)" section wherever there is code, and an agent offers it where it is missing. It adds the section only with the user's consent. The full text is in the template | Owner, 2026-12-31. The first rule was tested: in 5 of 5 sessions an agent still used LSP after compaction, and in 0 of 5 without it. The answers were no better, and cost about 8% more. The other three rules are the owner's, not tested. When to leave it out, and what follows a no: Derived |
| 60 | The checks run once, on the finished work, before it merges to `main`, and nothing else is required. A health review runs them once, at its close. They have three levels, as tools. `check` takes at most 2 minutes. `gate` runs in CI, with no build, documentation, tests, or coverage. `release` holds everything, and runs in the release workflow before anything is attested. A dry run of that workflow is needed only before the first release, or when the workflow or its tools changed. Pull requests from Dependabot are tested in CI, as before | Owner, 2027-01-01. Before that, on 2026-12-31: `check` ran at every commit and after review fixes, `gate` also at the end of a phase, a health review ran them at its start and after each batch of fixes, and `release` also locally before the release pull request was pushed; earlier the same day: `gate`, within 15 minutes, held tests and coverage and ran in CI, after one full gate took 1 to 2 hours; and before that, one gate that ran everything before every commit (Derived). That the run before the merge is `check` and the tests of what changed, the limit of 5 minutes for `gate`, which steps are run again after a failure, and building a changed site or bundle locally: Derived |
| 61 | A release run builds the binary once, and every later step uses that file | Owner, 2026-12-31. The exception for a build that has to differ: Derived |
| 62 | A review of a repository asks whether it does more work than it must, as questions answered from evidence | Owner, 2026-12-31, with two examples: building the binary more than it must, and trying to do too many things. The other questions: Derived |
| 63 | The `releases` skill has a template for a project's release runbook, a MIF document. | Owner, 2026-12-31. Until 2027-01-01 it also said to run the full checks before the release pull request is pushed. Its place, `docs/runbooks/release.md`, and its sections: Derived |
| 64 | Everything else in these skills | Derived |
| 65 | The skills are in three plugins, so that each group can be turned off on its own: standards in `project-standards`; Git, stacks, planning, releases, documents, and the question hook in `project-process`; health and session reviews in `project-reviews`. None depends on another | Owner, 2027-01-01 |
| 66 | Outside a health review, important defects are fixed without asking. A minor one is fixed where its lines are already being changed and is otherwise listed in the pull request. For review findings on an open pull request, the owner is asked which minor ones to fix | Owner, 2027-01-01. A health review still fixes every confirmed defect (row 37) |

## Gaps filled

The owner's repositories hold no practice for these, so they were chosen to fit
the rest. They are the weakest rules here. Correct them freely.

| Rule | Skill |
|---|---|
| `$XDG_STATE_HOME` for logs, locks, and history, with `state_dir` | `config-and-folders` |
| The project file is TOML at `.config/<tool>/config.toml` (earlier ones were YAML) | `config-and-folders` |
| No credentials in command-line flags | `config-and-folders` |
| Line coverage for Rust | `rust`, `testing` |
| Move a shell script past about 100 lines to Python or Node | `shell` |
| About 150 lines as the size of a `SKILL.md` | `claude-plugins` |
| `persist-credentials: false` on every checkout | `ci-security` |
| When to write a spec set ("more than a day or so") | `planning` |
| Slices of about 30 files or 8,000 lines, 95% of lines as proof of a read, four passes for each part as the budget, and three repeats of one level before the design is questioned | `health-review` |
| Three rounds for new work and five for a project, 25,000 words in one pass, and the limits of 30 words to a sentence, 120 to a paragraph, and 450 to a section | `project-docs` |
