---
name: rust
description: The owner's Rust standard - workspace layout, crate naming, Cargo.toml, clippy, rustfmt, cargo-deny, thiserror enums, no panics, API style, preferred crates, tests, and justfile. Use whenever writing, reviewing, or setting up Rust code, adding a crate or dependency, choosing between crates, or editing Cargo.toml, clippy.toml, deny.toml, or rustfmt.toml, even for a small change, because the lints are strict and code written to ordinary habits will not compile under them.
argument-hint: "<the crate, file, or task>"
---

# Rust

## Set up

Copy from [assets/](assets/): `Cargo.toml` (root), `member.Cargo.toml`,
`clippy.toml`, `rustfmt.toml`, `deny.toml`, and `justfile`. Replace the
`<placeholders>` and look up current dependency versions.

- Edition 2024, resolver 3. Minimum Rust version 1.95, the same value in
  `Cargo.toml`, `clippy.toml`, and the `msrv` recipe. Lint with current stable.
- A virtual workspace from the first commit, even with one crate: no `[package]`
  at the root, members in `crates/`, listed by name.
- Crates are `<project>-<role>`: `-core` for shared types, `-cli` for the
  binary, `-mcp` for an MCP server. The binary itself is named `<project>`.
- Libraries never depend on binaries, and `clap` types never appear in one.
- Every member inherits package fields and has `[lints] workspace = true`.
- Commit `Cargo.lock`. No `rust-toolchain.toml`.

## Code

- **Never panic in a library:** no `unwrap`, `expect`, `panic!`, `todo!`. Return
  an error, or degrade where an invariant holds. No `panic!` in tests either.
- **`unsafe` is forbidden**, with no exception path.
- **No `#[allow]` in library code.** Change the code. If a macro forces one, make
  it as narrow as possible and say why in a comment.
- **No `println!` or `eprintln!`, in binaries too.** Write through
  `std::io::stdout()` with `writeln!`, and handle a failed write.
- **Nest at most four levels, and count every enclosing block:** `mod`, `impl`,
  `fn`, loops, `if`, and closures with braces. A method body has room for two more.
  Use `let ... else`, an early `continue` or `return`, an iterator chain, or a
  helper function. Clippy refuses more, so deeper code is written twice.
- **Keep binaries thin:** parse, call a library, render. Split a command-line
  crate into one module per command.
- Small topic modules, private, with the public API re-exported from `lib.rs`.
- Take `&str`, `&[T]`, `&Path`; own a value only when you store it.
- `const fn` wherever it compiles. `#[must_use]` on builders and where dropping
  the value is a mistake, not on every function.
- Newtypes that validate on construction for identifiers. Enums for closed sets.
- `BTreeMap` where order can reach output. No numeric `as` casts: use `From` or
  `try_from`.
- Pass the current time in from the edge, so libraries stay deterministic.
- Put replaceable parts behind small traits.
- Synchronous code and `std::thread::scope`. Use `tokio` only where a library
  requires it, with only the features needed.

## Errors

One `thiserror` enum per library crate, in `error.rs`, named `<Area>Error`:

```rust
/// Why the store could not do what was asked.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum StoreError {
    /// The index file could not be opened.
    #[error("cannot open the index '{path}': {source}")]
    Open {
        /// The file.
        path: String,
        /// The cause.
        source: std::io::Error,
    },
}
```

Messages are lower case, quote the offending value, and say what to do next.
Keep the cause as a typed `source`. Map variants to problem details with an
exhaustive match and no wildcard, so a new variant does not compile until it is
mapped (see `error-reporting`). Put that mapping in the library crate: outside it,
`#[non_exhaustive]` forces a wildcard. Make the problem one `serde::Serialize`
struct with the fields in `error-reporting`, and `code_actions` a `Vec` that may
be empty. No `anyhow` in a library.

## Comments

Document every public item, including enum variants and their fields, in one
plain sentence; the build fails otherwise. Start each file with a `//!` line.
Add an `# Errors` section or an example where it tells the caller something the
sentence does not. Elsewhere, comment why, not what. No TODO comments.

## Dependencies

Before adding one: can the standard library or a current dependency do it, is
its license allowed, is it maintained? Run `cargo deny check` on it, because a
crate named here may have gained an advisory since. Then declare it once in
`[workspace.dependencies]` with default features off. crates.io only: no Git or
cross-repository path dependencies.

| Job | Use | Not |
|---|---|---|
| Command line | `clap` derive | |
| Errors | `thiserror` | `anyhow` in libraries |
| JSON, YAML, TOML | `serde_json` with `preserve_order`, `serde_norway`, `toml` | |
| SQLite | `rusqlite` bundled, `user_version` migrations in one transaction | a separate database server |
| HTTP client | `ureq` with rustls | `reqwest`, unless async is already there |
| TLS | rustls | `openssl` (banned) |
| Terminal check | `std::io::IsTerminal` | `atty` (banned) |
| Lazy values | `std::sync::LazyLock` | `once_cell`, `lazy_static` |
| Time | `jiff` | `chrono` (unmaintained since September 2026, RUSTSEC-2026-0543) |
| Hashes, regex | `sha2`, `regex` | |
| MCP | `rmcp` | |
| Logging | `tracing` with `tracing-subscriber` | |
| Property tests | `proptest` | |

## Tests

- Unit tests sit in the file. Public behavior is tested in
  `crates/<crate>/tests/<topic>.rs`. Prefer the second.
- Name a test as a sentence: `a_removed_record_is_refused`. No `test_` prefix.
- Wrap each integration file in `#[cfg(test)] mod <file_name> { ... }`, so plain
  `.unwrap()` is allowed without an `#[allow]`. That uses one of the nesting levels
  clippy permits, so keep test bodies flat.
- Test the real binary through `env!("CARGO_BIN_EXE_<name>")`, and put files
  under `env!("CARGO_TARGET_TMPDIR")`.
- Mark slow tests `#[ignore = "reason"]` and give them a recipe.

Shared strategy, coverage, and hooks are in `testing`.
