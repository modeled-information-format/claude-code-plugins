# Choose, find, and write a document

## Choose the type

Start from the need, not from a list of files.

| The reader needs to | Type | MIF `type` |
|---|---|---|
| Learn by doing, from nothing to a first result | `diataxis-tutorial` | `procedural` |
| Reach one goal they already have | `diataxis-how-to` | `procedural` |
| Look up a fact | `diataxis-reference` | `semantic` |
| Understand why it is so | `diataxis-explanation` | `semantic` |
| Know what was decided, and why | `adr` | Its own format |
| Act in an incident | `sre-runbook` | `procedural` |
| Follow an agreed way of working | `playbook` | `procedural` |
| Know what to build, and for whom | `prd`, `feature-spec`, `kiro-requirements` | `semantic` |
| Know how it will be built | `google-design-doc`, `kiro-design`, `ai-architecture-doc` | `semantic` |
| Do the planned tasks in order | `kiro-tasks` | `procedural` |
| Understand the architecture | `arc42-arch-doc`, `c4-model-diagram` | `semantic` |
| Know what changed for them | `changelog` | `episodic`; the root `CHANGELOG.md` stays plain |
| Judge a proposal to a community | `rust-rfc`, `python-pep` | `semantic` |
| See the state of controls or risks | `compliance-audit`, `security-pentest`, `nist-sp` | `episodic` for a report, `semantic` for guidance |
| Decide from a summary | `exec-summary`, `briefing` | `episodic` |
| Plan several documents on one subject | `doc-set-planner` | Each member has its own |

There are more, for research, law, business, and the humanities. Take their names from the list
that your tools give you.

## Find the instructions for the type

For a small correction, keep the page as it is built, and skip this section. For a new page, or one
that you restructure, the project's own rules come first, then the type's instructions.

Each type has a skill of the same name with its structure, its rules, and examples. Use the first
of these that you have:

1. The `mif-mcp` server. It offers each type as a skill. Some assistants list them with their other
   skills. In others, read the resource `skill://<type>/SKILL.md`.
2. The `mif-docs` plugin, which has the same skills as files, at `skills/<type>/SKILL.md`.
3. Neither: say so once, and use the short rules below. Do not make up the rules of a type
   that is not there.

| Type | Without its skill |
|---|---|
| Tutorial | One path that works when followed word for word. A visible result after each step. No choices |
| How-to | A title that names the goal. What must be true first, numbered steps, and a check that it worked. No reasons |
| Reference | Facts only, in the order of the thing described. Every item has the same fields |
| Explanation | Reasons and trade-offs, with the alternatives and what they would cost. No steps |
| Decision record | The project's template. Otherwise: context, options, decision, consequences |
| Runbook | How to see the problem, what to do first, how to check, how to undo, and whom to call |

## MIF front matter

Every page under `docs/` is a MIF document. `convert` adds the first level, and never guesses.

| Level | Fields | Add them when |
|---|---|---|
| 1 | `id`, a UUID; `type`; `created` | Always |
| 2 | `namespace`, `modified`, `temporal` | You know the topic and how long the page stays valid |
| 3 | `provenance`, `citations`, `relationships` | The sources and links are real |

- Use the highest level that you can fill with facts on a new page. An empty or invented field is
  worse than none. When you update a page, keep its level, and set `modified` if it has that field.
- `type` is `semantic` for what is so, `procedural` for how to do it, and `episodic` for what
  happened at one time.
- Keep `title` and `diataxis_type` where a site or the project's standard uses them.
- Point a relationship at a page as `/how-to/add-an-output.md`, from the documents' root, or at a
  MIF id. `scan` checks that it leads somewhere.
- Never change the `id` of a page that has a valid one. Other documents point at it.
- Root files, such as README, CHANGELOG, and AGENTS, stay as they are, because other programs read
  them. A README is the way in: what the project is, a first use that works, and links. What a reader
  comes back for, such as options, settings, and tasks, goes on MIF pages under `docs/`, even when it
  would fit in the README. Decision records keep their own format. All of them are still held to the facts and to
  plain language.

`scan` runs `mif-cli` for the full schema when it is installed. If it is not, use
the server's `validate_mif_corpus` tool, or tell the owner that only the basic fields were checked.
For a planned set, `check_document_set` also shows whether its links are complete.
