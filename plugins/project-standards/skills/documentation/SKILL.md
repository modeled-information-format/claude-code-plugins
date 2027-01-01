---
name: documentation
description: The owner's documentation standard - Diátaxis structure, README, CHANGELOG, plain-language prose, diagrams, and documentation sites. To audit, review, set up, update, or clean up a project's documentation, use project-docs instead, where it is installed. Use whenever writing or editing a page, deciding whether something is a tutorial, how-to, reference, or explanation, writing a changelog entry or README, setting up an Astro or Starlight site, or when a code change alters behavior that a page describes. Also use for wording choices in help text, errors, and pull requests.
argument-hint: "<the page to write or the docs folder to review>"
---

# Documentation

**To audit, review, set up, update, or clean up a project's documentation, load the `project-docs` skill now
and follow it, where the `project-process` plugin is installed.** It holds the procedure and the scripts. This page holds only the standard for a page.

## Structure: Diátaxis

```text
docs/
  README.md        index: one section per mode, a table of page and summary
  tutorials/       learn by doing
  how-to/          reach one goal
  reference/       look something up
  explanation/     understand why
  adr/             decision records (outside the four modes)
  specs/<topic>/   requirements, design, tasks (outside the four modes)
  plans/<topic>/   prd, tasks (outside the four modes; either this or specs)
```

Folder names are exactly these: `tutorials` is plural, the other three are not.
`tutorial`, `guides`, `howto`, `how-tos`, `references`, `concepts`, and
`explanations` are wrong names. Create a mode's folder when its first document exists: an empty
one, or one that holds only `.gitkeep`, fails the check. A site's
`src/content/docs` follows the same names. Each page starts with:

```yaml
---
id: 7b3c1e90-5a2f-4c8d-9e10-2f6a4b8c1d3e   # a UUID of its own
type: procedural   # semantic | episodic | procedural
created: 2026-01-15
title: Add an output
description: One sentence that says what the reader gets.
diataxis_type: how-to   # tutorial | how-to | reference | explanation
---
```

The first three fields make the page a MIF document. `project-docs` adds them with
its script, and is the skill for writing, checking, or reviewing a set of pages.

Choose the mode before writing. If the register shifts partway, the mode was
wrong: move the misplaced part to its own page and link it. Do not delete it,
because somebody put it there for a reason.

| Mode | Write it so |
|---|---|
| Tutorial | One path that works if followed word for word, with a visible result after each step |
| How-to | The reader is competent and has one goal. Title is a bare imperative: "Add an output". No "why". Stop when the goal is met, with a command that confirms it |
| Reference | Describe, do not instruct. Every item has the same fields, in the order of the thing described |
| Explanation | No numbered steps. Name the rejected alternatives and what they would cost |

## Keep it true

- Change the page in the same commit as the behavior.
- Test reference pages against the code: every command, option, setting, error
  type, and exit code is on its page, and every one on the page exists. Check
  both directions. Run how-to examples as tests where you can.
- Check that internal links resolve, in `check`.
- Say what does not work yet. Never describe planned behavior as present.

## Prose

- Plain United States English: short sentences, active voice, real numbers.
- No em or en dashes, emoji, smart quotes, or arrows. Use a comma, a colon, or
  a new sentence.
- Skip filler: "it's worth noting", "in order to", "furthermore", "moreover",
  "leverage", "robust", "seamless", "frictionless", "revolutionary",
  "next-gen", "AI-ready", "delve".
- Spell out an acronym at first use. Write a product's official name in full
  every time.
- Sentence case for headings. Tables for anything with repeated fields. Wrap
  prose at 80 columns.
- Describe the subject, not how the text was produced.
- Say what a choice costs and what has not been checked.

## README

The root README opens with these three, in this order:

1. The social preview image, centered, with alt text that says what the image
   shows. It is the 1280 by 640 card kept at `.github/social-preview.png`.
2. The project name as the H1.
3. The badge row.

```markdown
<p align="center">
  <img src=".github/social-preview.png" width="860"
       alt="What the image shows, in one or two sentences.">
</p>

# project-name

[![CI](https://github.com/OWNER/REPO/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/REPO/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/OWNER/REPO/blob/main/LICENSE)
```

Then one plain paragraph on what it does, its honest status, how to use it,
tables of commands or parts, development commands, a link to `docs/README.md`,
and the license.

## CHANGELOG

Keep a Changelog 1.1.0 with Semantic Versioning and ISO dates. Write entries by
hand under `[Unreleased]`, in the change that causes them, for the person who
upgrades: what is different for them and what they must do. A release with no
entry fails; see `releases`.

## Diagrams

Mermaid in the page. Let color carry one meaning per diagram, give a legend and
a second cue besides color, and draw unbuilt parts dashed.

## Sites

Read [references/sites.md](references/sites.md) when the documentation is also
published as a website.
