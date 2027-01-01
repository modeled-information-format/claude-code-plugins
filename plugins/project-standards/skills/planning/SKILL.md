---
name: planning
description: The owner's standard for planning a build - requirements in EARS form, design before code, phased tasks with gates, an owner decision log, acceptance evidence, and how to raise open questions. Use before starting any feature, project, or refactor too large for one sitting, when writing a spec, requirements, design document, task list, or acceptance criteria, and whenever a decision belongs to the owner.
argument-hint: "<the feature or project to plan>"
---

# Planning

For a build of more than a day or so, write three documents before code, in
`docs/specs/<topic>/`. For anything smaller, agree the acceptance criteria in a
few lines and start.

A plan that starts from a product requirements document goes in
`docs/plans/<topic>/` instead, as `prd.md` and `tasks.md`: the requirements are
numbered in `prd.md` in the same EARS form, and `tasks.md` cites them. Both
layouts are accepted. Use the one the repository already has, and do not hold
one topic in both.

**`requirements.md`**: numbered. Each has a user story, then criteria in the
Easy Approach to Requirements Syntax (EARS), so a person and an agent grade them
the same way:

```text
1.1 WHEN a document is added, THE index SHALL include it in the next search.
1.2 IF the configuration has an unknown key, THEN THE tool SHALL stop with exit
    code 4 and name the key.
1.3 WHILE a build is running, THE tool SHALL refuse a second build.
```

**`design.md`**: interfaces, data, errors, and testing, each section naming the
requirements it satisfies. It also holds the decision log:

| # | Decision | Basis |
|---|---|---|
| D1 | One SQLite file per project | Owner (date) |
| D2 | Dates without a zone are UTC | Derived from 1.4 |

Never present a derived decision as the owner's. When a decision changes, keep
the old value and add the new basis. Choices that outlive the build also become
decision records (see `decision-records`).

**`tasks.md`**: phases of checkbox tasks, each citing requirements. Every phase
ends in a gate that can fail: the `gate` level of `testing`, and the tests of what this phase has to prove. If it fails, stop and report; do not start the
next phase.

## Rules

- **Interfaces first.** A schema, trait, tool, or option is in the design before
  it is in code. A change to one updates the schema, page, version, and tests
  together.
- **Prove it on one machine first.** Scale, cloud, and publishing come after the
  owner accepts a working version.
- Set numeric targets before building, not after seeing the results.
- Never reimplement what an existing component does. Fix it there, release it,
  then use the release.
- Keep the design in proportion to the use. An earlier tool was removed because
  compliance-grade machinery surrounded a simple job.
- Acceptance is one command, run from a fresh clone, that prints the evidence
  for each criterion.

## Open questions

Ask the owner with the question tool: one decision per question, options with
their consequences, recommendation first. Do not leave a decision as a statement
inside a report. Before you stop, look for anything still waiting on them.

Do not ask about what you can find out, or whether to fix a defect you just
found in your own work. Fix it.
