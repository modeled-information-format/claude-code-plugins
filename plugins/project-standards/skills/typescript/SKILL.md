---
name: typescript
description: The owner's TypeScript and JavaScript standard - Node LTS, npm, ESM, strict tsconfig, ESLint, esbuild, Vitest, module boundaries, types, and error style. Use whenever writing, reviewing, or setting up TypeScript, JavaScript, Node scripts, or React components, or editing package.json, tsconfig, or an ESLint or Vitest config, even for a single .mjs script.
argument-hint: "<the package, file, or task>"
---

# TypeScript and JavaScript

## Set up

Copy from [assets/](assets/): `package.json`, `eslint.config.mjs`,
`vitest.config.ts`, `esbuild.config.mjs`, and one tsconfig, saved as
`tsconfig.json`: `tsconfig.app.json` for code a bundler builds,
`tsconfig.node.json` for a Node server or library. Then install the tools, which
writes their exact versions:

```bash
npm install --save-dev --save-exact 'typescript@<6.1' typescript-eslint eslint \
  @eslint/js vitest @vitest/coverage-v8 esbuild @types/node
```

- **Node: the current active LTS, looked up when the project starts** (26 in
  December 2026; `https://nodejs.org/dist/index.json` lists them). Put that
  major in `engines` and in CI. Never `lts/*`, which changes under you, and
  never a version copied from an older repository.
- npm with a committed `package-lock.json`; CI installs with `npm ci`.
- Exact dependency versions, no carets. Dependabot moves them.
- `"type": "module"`, and `node:` on built-in imports.
- Bundle with esbuild. `tsc --noEmit` checks types, tests included.
- Scripts are named `dev`, `build`, `typecheck`, `lint`, `test`,
  `test:coverage`, and the levels `check`, `gate`, and `release` (see `testing`). Copy
  [assets/steps.mjs](assets/steps.mjs) to `scripts/`: it runs them and shows each step's time.
- ESLint flat config with zero warnings allowed. Check which
  TypeScript versions `typescript-eslint` accepts before choosing one (in December
  2026: below 6.1, while 7.0 is current). If the project needs a newer compiler,
  keep lint in its own package, `tools/lint/`.

## Code

- **Keep a pure engine apart from its host.** Logic in `src/engine/` imports no
  framework, host application, or file system; adapters outside it do. That is
  what lets it run under a test runner and be replaced.
- **Never `any`.** Take `unknown` at a boundary and narrow it. Validate outside
  input at run time: zod for arguments, JSON Schema for documents.
- Do not silence the linter or compiler. Fix the cause.
- String-literal unions, not `enum`. `interface` for objects, `type` for unions.
- Named exports only, unless a host requires a default one. `import type` for
  types.
- kebab-case file names: `index-registry.ts`. A React component has a folder in
  PascalCase.
- Pass in the clock, I/O, and delays, so tests control them.
- Few dependencies: write a ten-line helper instead of adding a package.
- Double quotes, semicolons, two spaces.
- Open each file with a comment on its purpose and what must stay true.

## Errors

Throw one named `Error` subclass per domain, with a code where callers branch:

```ts
/** A package could not be read. `code` is stable; the message is for people. */
export class PackageError extends Error {
  constructor(
    readonly code: "not-found" | "unreadable",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "PackageError";
  }
}
```

Return expected problems as data; throw for failure. Test
`error instanceof Error` before reading `.message`.

## Scripts and hooks

Plain `.mjs` with no dependencies, tested with `node --test`. Collect every
problem, print them all, then exit 1. A usage error exits 2.

## Tests

Vitest, in `tests/<module>.test.ts`, named as sentences of behavior. Fail on any
network call that is not mocked. Keep checks against a live service in a
separate `verify:live` script. Test the built file too, not only the source.

## React

One folder per component with `<Name>Props`, a forwarded ref, and `className`
applied last. Colors come from design tokens, never raw hex. Give components
the right roles, keyboard use, and focus handling, and test those.
