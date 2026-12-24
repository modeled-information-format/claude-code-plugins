---
name: config-and-folders
description: The owner's standard for where a tool keeps files and how it is configured - XDG base folders on every platform including macOS and Windows, TOML user configuration, precedence between flags, project file, user file and defaults, and secrets. Use whenever code reads or writes a settings file, cache, database, log, or state file, picks a path under the home folder, adds a setting or environment variable, or handles a credential.
argument-hint: "<the setting to add or the tool to configure>"
---

# Configuration and folders

## Folders: XDG on every platform

Use the same layout on Linux, macOS, and Windows. One rule is learned once; the
platform folders differ, and on macOS the cache folder cannot be moved.

| Holds | Folder | Configuration key | Flag |
|---|---|---|---|
| Settings | `$XDG_CONFIG_HOME/<tool>`, else `~/.config/<tool>` | | |
| Data that cannot be downloaded or rebuilt | `$XDG_DATA_HOME/<tool>`, else `~/.local/share/<tool>` | `data_dir` | `--data-dir` |
| Anything that can be fetched or rebuilt | `$XDG_CACHE_HOME/<tool>`, else `~/.cache/<tool>` | `cache_dir` | `--cache-dir` |
| Logs, locks, history | `$XDG_STATE_HOME/<tool>`, else `~/.local/state/<tool>` | `state_dir` | `--state-dir` |

- Resolve in this order: flag, configuration file, XDG variable, home default.
- **Ignore an XDG variable that is empty or relative.** The specification says to.
- Do not use a helper library that returns platform folders, such as
  `~/Library/Application Support`. A few lines give the right answer.
- Resolve in one module and nowhere else. Resolving creates nothing; make the
  folder where it is first written, with mode 0700, and private files 0600.
- Fail for a missing home folder only when that folder is needed, and name the
  variable to set. Looking for an optional settings file does not need it.
- Keep derived files out of the user's project. Name a per-project store after
  the project folder plus a short hash of its full path.
- **Never migrate or silently read data at an old location.** Say that it is
  there, and how to use it or move it.

## Precedence

```text
command line  >  project file (only if there is one)  >  user file  >  built-in
```

**Add a project file only when a setting belongs to the project** and everyone
working on it should share it: ignore patterns, accepted exceptions. Preferences
such as output format belong to the user. When there is one, it is
`.config/<tool>/config.toml` at the project root. Search upward from the working
folder, stop at the home folder, and never guess a sibling project. A tool with
no dependencies, in a language that cannot read TOML, may use JSON there.

## The user file

`config.toml` in the configuration folder.

- **An unknown key, wrong type, or malformed file is an error** that names the
  file and the key. A typo that is silently ignored costs hours.
- A missing default file means built-in defaults. A missing file that the user
  named is an error.
- A broken file stops every command that reads settings, even when flags would
  override them all, but never `--help`. To get both: load the file and hold any
  error, build the parser with the values, parse, then report the error.
- Relative paths in the file are relative to the file; `~` is home. Say so beside
  an output setting, where people expect the working folder.
- Allow only settings that are safe to persist. What identifies or publishes
  something, such as a version or a target, stays on the command line.
- Show which values came from the file in `--help`, and wherever the tool already
  reports its settings. Do not change a data format to do it.
- If the tool writes the file, keep its comments, order, and other keys, and
  require the caller to say which file to change.
- One configuration surface per tool.

## Defaults

- New, invasive, or network behavior starts off. With it off, output is exactly
  what it was before.
- For consent, any explicit "no" wins at every level, and a setting that cannot
  be read counts as "no".

## Secrets

Read credentials from the environment or the platform's credential store. Never
accept one as a flag, where it shows in the process list, and never put one in a
configuration file, log, error, or output. Declare each variable the tool reads:
name, whether it is required, whether it is secret, and what it is for. Pass a
child process only the variables it needs.
