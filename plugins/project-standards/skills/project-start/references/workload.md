# Does the project do more work than it must?

Ask these questions in every review of a repository. A script cannot answer them, and a
project can pass every check and still waste hours. They are a start, not the whole list: add
the ones that this project calls for.

**Answer each from evidence**: a file and line, a count, or a time. Say "not known" where you
could not find out. Do not start a long run only to time it: read past runs with
`gh run list`, and `gh run view <id>` for the time of each job.

## Builds

| Ask | Look at | If the answer is bad |
|---|---|---|
| Does it build the binary more often than it must? | Count the build commands that one pull request and one release start, in workflows, recipes, scripts, and container files. Include those hidden in another command | Build once, and hand that file to every later step |
| Is what was checked the thing that ships? | Does packaging or publishing build again after the checks? | Publish the file that passed, and compare its digest |
| Does a build start from nothing when it need not? | New build folders, missing caches, a generated project that compiles everything | Keep the folder between local runs, and cache in CI |

## Checks

| Ask | Look at | If the answer is bad |
|---|---|---|
| Does a pull request run what belongs to a release? | Builds, documentation, tests, and coverage in the workflows that pull requests start. Tests for Dependabot only are right | Move them to `release` (see `testing`) |
| Does the same check run more than once on the same commit? | The same tool in a hook, a recipe, and several workflows; tests run alone and again for coverage | Keep the one that blocks at the right moment |
| Do the full checks run before the release pull request is pushed, and again before anything is attested? | The release steps in `CONTRIBUTING.md`, and what the jobs that attest need | See `releases` |
| Is there a release runbook, and does it match the workflow? | `docs/runbooks/release.md`, read beside the release workflow and the `release` level | Offer the template of `releases`, or correct the page |
| Which step takes the longest, and what has it ever found? | Times of past runs, and the failures among them | Make it faster, run it less often, or ask the owner whether to remove it |
| Does a check run that nobody acts on? | Jobs that always pass, always fail, or are ignored | Make it block, or ask the owner whether to remove it |

## Scope

| Ask | Look at | If the answer is bad |
|---|---|---|
| Does it try to do too many things? | Say in one sentence what the project is for. List the commands, packages, and services that the sentence does not cover | Ask the owner which ones stay. Propose a split only where the parts change or ship separately |
| Does one workflow, script, or module do several jobs? | Names with "and", long files, one failure that stops unrelated work | Split it by purpose |
| Does it rebuild what a tool or another project of the owner already does? | Own code for parsing, releasing, or scanning | Use the existing one |
| Is there anything that nobody uses? | Commands, settings, and dependencies with no caller, page, or test | Ask the owner whether it can go |
| Is it built for a need that has not come? | Options with one value, interfaces with one user, platforms with no users | Ask the owner what it is for |

## Report

List the questions with a bad answer first, each with its evidence, what it costs in minutes or
upkeep, and the smallest change that helps. Name the questions with a good answer in one line.
Removing a check, a command, or a feature is the owner's choice, so put it to them as a
question, through the question tool. Change nothing before they answer.
