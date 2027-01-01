---
id: F30
title: CLI target
status: built
area: target
phase: 3
depends_on: [F6, F20, F23, F34, F38, F39]
stainless_keys: [targets.cli, targets.cli.binary_name, targets.cli.default_format, targets.cli.default_json_get_format, targets.cli.default_error_format, targets.cli.options.go_module_path_override, targets.cli.options.go_sdk_package, targets.cli.options.go_sdk_version, targets.cli.options.go_language_version, "resources.*.methods.*.cli", "resources.*.methods.*.cli.enabled", "resources.*.methods.*.cli.filter", "resources.*.methods.*.cli.format"]
---

# F30 — CLI target

**Area: target · Phase 3 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature generates an **end-user command-line tool** for the API: a Go binary that wraps
the [Go SDK](f23-go.md), with one command per method, JSON or YAML input, several output formats, an
interactive explorer, shell completion and man pages. It is distinct from the generator's own CLI,
[F42](f42-stainlex-cli.md).

**Must do**
- **Prerequisites.** The `go` target must be enabled, with a public production repo
  ([CLI docs](https://www.stainless.com/docs/cli/)).
- **Command shape.** `<binary> <resource> [<subresource> ...] <method> --flag value`, kebab-cased.
  `$client` methods become top-level commands.
- **Input.** Flags for parameters; a JSON or YAML body on stdin; `@path` loads a file (also inside
  JSON/YAML values), `@file://` forces text and `@data://` forces base64; `\@` escapes a literal `@`.
- **Output.** `--format` is `auto`, `json`, `jsonl`, `yaml`, `raw`, `pretty` or `explore` (a terminal UI
  with vim-style keys). `--transform` applies a GJSON expression. Errors have their own format and
  transform flags. Lists paginate lazily into the pager, honouring 429 and rate-limit headers.
- **Defaults.** `default_format`, `default_json_get_format` and `default_error_format` take the same
  enum and set the default output for normal output, single-object reads and errors
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- **Per-method control.** `resources.*.methods.*.cli.enabled` hides a method; `cli.filter` (GJSON)
  pre-filters its output; `cli.format` sets its default format.
- **Name.** `binary_name` defaults to the repo name; it is public surface.
- **Global flags:** `--help`, `--version`, `--base-url`, `--format`, `--transform`, `--debug`.
  Credentials come from the same environment variables as the SDK (`client_settings.opts.*.read_env`,
  owned by [F10](f10-client-and-environments.md)).
- **Extras.** bash, zsh and fish completion; man pages under `man/man1/`; both produced at build time.
- **Layout:** `cmd/<binary>/` (so `go install .../cmd/<binary>@latest` works), `pkg/cmd/` with one file
  per resource, `scripts/run`, `.goreleaser.yml`.
- **Go plumbing.** `options.go_sdk_package`, `go_sdk_version`, `go_module_path_override` and
  `go_language_version`, as for [Terraform](f29-terraform.md).
- **Runtime behaviour** follows the [target contract](f20-target-contract.md) through the Go SDK.

**Stainless behaviour honoured**
- Every key listed in the front-matter, as above ([CLI docs](https://www.stainless.com/docs/cli/)).
- **Conflicts, each UNCONFIRMED:**
  - The method-level `cli.format` enum lacks `jsonl`, which the target-level enum includes. Stainlex
    accepts `jsonl` at both levels.
  - The docs name the error-transform flag `--transform-error`, while the config reference mentions
    `--format-error` and a `--filter` flag. Stainlex provides `--format-error` and `--transform-error`,
    and documents `--filter` as an alias of the method's `cli.filter`.
  - The config reference describes a Homebrew formula; the published Stainless CLI uses a Homebrew cask.
    Owned by [F39](f39-publishing.md), which emits a cask.
- Publishing (`publish.homebrew.*`, `publish.macos`, `publish.release_environment`, GoReleaser to GitHub
  Releases) is owned by [F39](f39-publishing.md).
- References: [CLI target](../03-stainless-reference/targets/cli.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).

**Out of scope**
- Linux packaging (deb, rpm, apk). Seen in Stainless's own `stl` CLI but **UNCONFIRMED** as generator
  output ([stainless-api-cli](https://github.com/stainless-api/stainless-api-cli)).

**Evidence**
- https://www.stainless.com/docs/cli/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://github.com/stainless-api/stainless-api-cli, retrieved 2026-10-28.
- Notes: [raw 06 §10](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. `<binary> accounts list --format jsonl` against the F35 mock server prints one JSON object per line
   across several pages.
2. `echo '{"name":"Jane"}' | <binary> accounts create` sends that body.
3. `<binary> files create --file @./a.png` uploads the file as multipart.
4. A method with `cli.enabled: false` has no command, and `--help` does not list it.
5. Completion scripts and man pages are generated and identical across two runs ([P3](../01-principles/principles.md)).

**Notes, 2026-12-26 (M10, the CLI target as built).** The target ships since task 831. The user's page is
[docs/targets/cli.md](../../docs/targets/cli.md). Where a note differs from the text above, the note holds.
- **Command shape (D203).** A sub-resource's commands are one group at the root, joined with a colon:
  `<binary> <resource>:<subresource> <method> --flag value`, not `<resource> <subresource> <method>`.
- **`$client` methods** are commands at the root. UNCONFIRMED: no published CLI we have checked has one (U-1).
- **Streaming (SSE)** prints one event per line, as JSON, as it arrives. UNCONFIRMED for the same reason (U-3).
- **Linux packages are in scope (D207).** The release always builds apk, deb, rpm and Arch Linux packages. The "Out of
  scope" entry above no longer holds.
- **`--filter` does not exist.** `--transform` overrides a method's `cli.filter`.
- **No flag** for retries, the timeout, extra headers or an idempotency key, and no raw request command (R71).
- **Files.** `@path` reads a file only in a value typed on the command line; in piped data `@` is text (R41). A file
  parameter also takes `@path`, when no file has that literal name (R63).
- **Values.** A number is sent as typed (R63), and piped data keeps the type it was written with (R39).
- **An open and silent standard input** does not hang a command that only reads. After one second without a first byte,
  a `GET` or `HEAD` command that has its required flags runs without piped data and says so on stderr. Any other says that
  it waits, and goes on waiting: it never sends an incomplete change by a guess.
- **Completion** also has a PowerShell script, from the hidden command `@completion pwsh`.
- **Help (R82)** marks required flags, also a field its object requires, and lists the values of an enum. The man page
  and completion show the same, and completion offers the values. Help lists the first ten values and says how many more
  there are; completion offers all.
- **A value outside an enum** is sent, because enums are open (F7), and one warning on stderr names the flag and the
  values help lists. It looks at the values flags hold, lists and object fields included, and at piped path, query and
  header parameters. A piped body does not pass through the flags, so its fields go without the check, but for the fields
  of an object that has flags of its own.
- **Deprecation (P1).** `(deprecated)`, or `(deprecated: <message>)` when the spec gives one, comes before the text of a
  flag, an object's field, a command and a resource's group, in help, the man page and completion. The message is the one
  for `cli`, else the default one.
- **An upgrade from 0.3 (R92)**, which ignored `targets.cli` with a Warning: an import gives the target the output path
  `sdks/cli`, or sets `skip: true` when it has no Go SDK or no repository for its module. A plain `build` still refuses a
  target with no output path (D36), and names both ways out.
- **A new project (hotfix 0.4.4).** `init --target cli` guesses `options.go_module_path_override`, as it does for Go, and
  names it in an `Import/Guessed` Note. It never guesses `production_repo`, which a release and `build --integrate` act on.
- **An Error of the target as a whole**, such as `CLI/GoModuleUnresolved`, is the only finding for its problem: no
  `Unsupported/NotYetWritten` repeats it (hotfix 0.4.4).
- **The Go SDK's `package_name`** is required: without it `CLI/GoModuleUnresolved` stops the target. `--target cli` checks
  the CLI against the Go SDK of an earlier build; when that fails, the finding says to build both.
- **The Go SDK a CLI is checked against (R82)** under `build --integrate` is the integrated branch of the customer's
  repository, their own methods included; this run's own output while a conflict review holds that branch back.
- **`diff` and `adopt` do not compare a CLI.** `diff` raises `Breaking/DetectionNotRun` for it, and `adopt` refuses its
  repository, because no surface reader reads commands and flags yet.
- **Acceptance 1** is checked on the conformance package's scripted server, not on the F35 mock server, because the
  scripted server chooses what each page answers.

---

**Depends on:** [F6](f06-resources-and-methods.md), [F20](f20-target-contract.md), [F23](f23-go.md),
[F34](f34-readme-and-repo-scaffolding.md), [F38](f38-versioning-and-release.md), [F39](f39-publishing.md)
**Applies:** [P1, P3, P4](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Status note, 2026-12-26 (M10, R71).** This page names no option for the number of retries, the timeout, a request header,
the idempotency key or an undocumented request, and a streaming command always streams (R46). The conformance scenarios
that need one of these are `notApplicable` for the CLI, listed in one place
(`packages/conformance/src/constants/cli-missing-option.constant.ts`), so adding an option turns them on again.

**2026-12-30: `skip_test_reason` is honoured.** The string, or the map's `cli` entry (UNCONFIRMED), skips the test of the
method's command with `t.Skip("skipped: <reason>")`. TypeScript (`typescript` or `node`), Python and Go read their own entry
([F35](f35-tests-and-mock-server.md)). `settings.disable_mock_tests` still skips no CLI test (U-4).
