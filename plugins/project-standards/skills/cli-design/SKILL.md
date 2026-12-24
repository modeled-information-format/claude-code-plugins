---
name: cli-design
description: The owner's command-line interface standard - subcommands, argument and flag names, --format pretty or json, exit codes, standard output versus standard error, dry runs, and destructive commands. Use whenever designing, adding, reviewing, or documenting a command, subcommand, flag, argument, exit code, help text, or environment variable for any tool or script in any language.
argument-hint: "<the command or tool to design or review>"
---

# Command-line design

The command line is a versioned interface. People and agents script against it,
so decide its shape before writing it and change it on purpose.

A single script follows the grammar, streams, exit codes, and safety rules. It
needs `--format`, published tables, and the rest only once others depend on it.

## Grammar

```text
<tool> <verb> [<object>] --long-flag VALUE
```

- kebab-case verbs: `check`, `build`, `get-passage`. Nest one level when a noun
  groups verbs: `ontology resolve`.
- One positional argument at most, for the object acted on. Everything else is a
  long flag. No short flags besides `-h` and `-V`.
- Repeat a flag for a list: `--ignore A --ignore B`.
- `--out PATH` writes to a file or folder.
- Environment variables are prefixed with the tool's name: `<TOOL>_...`. Use one
  only when a flag or the configuration file cannot do the job.

## Output

`--format pretty|json`. Without it, print `pretty` when the stream is a terminal
and `json` when it is not. Test each stream by itself: standard output for
results, standard error for errors.

| Outcome | Standard output | Standard error | Code |
|---|---|---|---|
| The command ran | Its result | Nothing, or log lines | 0 or 1 |
| The command stopped | Nothing | One problem (see `error-reporting`) | The problem's code |

JSON output is one document, with fields documented and only ever added within a
major version. Pretty output may change at any time.

## Exit codes

| Code | Name | Means |
|---|---|---|
| 0 | ok | Done, nothing to report |
| 1 | findings | It ran, and found something the caller should look at |
| 2 | usage | Wrong command, flag, or value |
| 3 | refused | It understood and declined, for example to overwrite |
| 4 | input | A file, configuration, or program it needs is missing or invalid |
| 5 | target | Another system failed or said no |
| 70 | internal | A bug |

Publish this table in `docs/reference/`. The same failure always gives the same
code. Reserve 1 for findings, so that a script can tell "the check failed" from
"the check did not run".

## Safety

- Offer `--dry-run` on anything that deletes, publishes, or changes another
  system, or split it into `plan` and `apply`.
- Refuse input that looks like a mistake, such as pruning against an empty
  folder or writing into a folder that is not empty. Exit 3, and say how to do
  it on purpose.
- Never prompt when standard input is not a terminal.
- In a batch, try every item, report each failure, then end with one summary
  problem.
- Running the same command twice changes nothing the second time.

## Help

State each option's default, what the command changes, and any trade-off. Show
defaults that came from the user's file. `--help` and `--version` work even when
the configuration is broken.

Where you can, define commands, options, and codes in one data file that both
the parser and the reference page are tested against, so they cannot drift.

## Versioning

A new command, option, field, or code is a minor change. Removing one or
changing what it means is a major change.
