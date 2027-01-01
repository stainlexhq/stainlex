---
title: stainlex init
description: "Import an existing Stainless, Fern, Speakeasy or Mintlify project, or guess a first config from the spec, and lint it."
order: 1
group: Get started
---

# stainlex init

<!-- generated:start -->
Sets stainlex up in the working directory. Use it to start a project, or to finish moving one to stainlex. When it finds a Stainless, Fern, Speakeasy or Mintlify project it imports it into `stainlex.yml`; otherwise it guesses a first config from your OpenAPI spec. To import a Stainless config of another folder, name it with `--config`. It then lints the result. **An import moves and removes files:** a Stainless project's files are renamed with `git mv`. It runs only when git can restore every file it changes, so commit first, and it prints the commands that undo it. It never commits, and it never overwrites a config: when the project is already set up, it changes nothing and says so. To see an import before it happens, run `stainlex migrate`.

**Usage**

```sh
stainlex init [flags]
```

**Flags**

- `--org <name>`

  the name organization.name and the read_env prefix take (default: the project's, else the spec's title)

- `--target <target>`

  a target to enable, with its output_path; repeatable (default: the project's, else typescript)

- `--from <source>`

  the kind of project to import; without it, stainlex detects the project

  Choices: stainless, fern, speakeasy, mintlify

- `--api <name>`

  the API to import, when the project holds several

- `--allow-dirty`

  copy each file the import moves, deletes or overwrites to .stainlex/backup/ first, and change it even when git cannot restore it

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `init` tool of [`stainlex mcp`](mcp.md), served with `--allow write`.
<!-- generated:end -->

## Rules

- **A Stainless config in another folder.** `init` looks in the working directory only. Name a config elsewhere: `stainlex init --config api/stainless.yml`. Files, spec and lint are then found from the working directory, and the last line names the `--config` to pass from now on. Without the flag, `init` stops and prints this command when a folder below holds a Stainless config git tracks. It never guesses a second config for such a project.
- `--config` takes nothing else, because `init` writes `stainlex.yml` and does not read one. Name the spec with `--spec`.
- `--target <name>` is repeatable and names the targets the config enables: `typescript`, `python`, `go` or `cli`, which needs `go` beside it ([Generate a CLI for your API](../../targets/cli.md)). Without it, only `typescript` is enabled. Where the spec does not name something a target needs, `init` guesses it and prints one note per guess: the Python and Go package names, the Go module paths of the Go SDK (`github.com/<org>/<org>-go`) and of the CLI (`github.com/<org>/<org>-cli`), version 2 of the Go SDK (`enable_v2: true`, in a note of its own, because an SDK that starts on version 1 can leave it only by breaking its users), and the server URL (`https://api.example.com`). Check each before you publish. A title no SDK can be named after, such as `123 Go!` or `Class`, gets `sdk` added, with a note. A server URL the spec writes relative, such as `/v1`, is kept, and is the error `Environment/InvalidURL` until you make it absolute in `stainlex.yml`. Python and Go are opt-in because a config guessed from a real spec can still hit shapes their writers do not write yet; run `stainlex lint` and read what it reports. A name stainlex has no writer for exits 2 before anything is written.
- **Requests of a new Go SDK time out after 60 seconds.** `init` writes `edition: go.2027-01-01` for a new Go target, and that edition sets the limit for each attempt. [How to change it or switch it off](#the-timeout-of-a-go-sdk).
- Each enabled target gets an `output_path` of `sdks/<target>` in `.stainlex/workspace.json`, under `targets.<target>.output_path`. It is where `build` writes that target; edit it there. Where a config already exists, no workspace file is written, so set the paths yourself.
- An import moves the Stainless files to their stainlex names with `git mv`, and leaves the files of the other tools in place. It never commits, and it prints the commands that undo it.
- The undo is printed for your shell: PowerShell on Windows, and a POSIX shell everywhere else, Git Bash included.
- An import refuses, with exit 2, when git could not restore a file it would change. Commit or stash first, or pass `--allow-dirty`, which copies each touched file to `.stainlex/backup/` first.
- An import sets up an enabled `cli`, `docs` or `openapi` target, which stainlex ignored before 0.4: it gets an `output_path` of `sdks/<target>`. A CLI that cannot be built, because there is no `targets.go` or no repository for its Go module, gets `skip: true` and a warning that says how to turn it on.
- **Several `<name>.stainless.yml` files** are all moved, to `<name>.stainlex.yml`. `init` lints none of them. The last line gives the command that builds each.
- When the import has errors, the last line says what to do next. Stainless files stay until a second run finishes the import; for the other tools you fix `stainlex.yml` itself.
- **Hand-written code samples are kept.** `x-codeSamples` in the spec become `x-stainless-snippets`, set by `openapi.transforms` in `stainlex.yml`, one per operation and language. stainlex prints them as written and never type-checks them, so check that they call your new SDK. Samples in a language stainlex takes no snippet for, such as `curl`, are listed in a warning. A Stainless project is not changed this way.
- When `stainlex.yml` already exists and there is nothing left to import, it changes no file and exits 0. An option that asked for something the config does not hold, such as `--target python`, is named in a warning. Naming a source with `--from` then exits 2, because an import never replaces your config.
- More than one kind of project in the directory is an error that lists each with the `--from` value to pass.
- A guess needs a spec: `--spec`, `openapi_spec` in `.stainlex/workspace.json`, or an `openapi.yml` or `openapi.json` in the working directory.
- `--format pretty` lists what was imported and the files written, then the lint output. Any other format prints the same document as `lint`.

## The timeout of a Go SDK

With the edition `go.2027-01-01`, each attempt of a request ends after 60 seconds. Streams and raw responses, whose body your user reads, have no such limit.

- **Another limit:** set `client_settings.default_timeout`, in milliseconds or as `PT30S`. It applies to your SDKs in the other languages too.
- **No limit:** set `default_request_timeout: false`:

  ```yaml
  targets:
    go:
      edition: go.2027-01-01
      options:
        default_request_timeout: false
  ```

- **In their own code,** users of the SDK pass `option.WithRequestTimeout(...)` to the client or to one call. `0` removes the limit.

**An existing Go SDK does not change.** Without an edition, or with an older one, requests have no limit unless the code sets one. To get the new behaviour, set `edition: go.2027-01-01`.

**A fault that the older editions keep:** there, `option.WithRequestTimeout` also counts the wait before a retry. When your API answers "try again in 60 seconds" and the timeout is 30 seconds, the call ends with a timeout instead of trying again. The edition `go.2027-01-01` counts only the attempt. The older editions stay as they are, so that no SDK changes by itself.

## Examples

**Write a first config**

```sh
$ stainlex init --org acme
```

```text
Wrote stainlex.yml
Wrote .stainlex/workspace.json
warning Config/NormalizerV2Unverified stainlex.yml:5:1 edition
  The V2 normalizer, which edition 2026-05-06 switches on, implements every documented difference from V1, but undocumented differences may remain.
  fix: Review the generated diff before releasing, or set settings.normalizer: v1 to opt out.
…
4 diagnostic(s); the run succeeded.
Next: review and commit these changes, then run `stainlex build`.
```

**Enable Python and Go as well**

```sh
$ stainlex init --target typescript --target python --target go
```

```text
Wrote stainlex.yml
Wrote .stainlex/workspace.json
…
```

`.stainlex/workspace.json` then holds `sdks/typescript`, `sdks/python` and `sdks/go` as the three `output_path` values.

**Run it again in the same directory**

```sh
$ stainlex init --org acme
```

```text
stainlex.yml is already the config, so there is nothing to set up. No file was changed.
Next: run `stainlex build`.
```

**Pass a config by mistake**

```sh
$ stainlex init --config stainlex.yml
```

```text
error: init writes a config and does not read one, so --config can only name the Stainless config to import; name the spec with --spec.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The files were written, and the lint found nothing at or above `--fail-on`. |
| 1 | The import or the lint found a diagnostic at or above `--fail-on`. |
| 2 | Invalid usage, such as a `--config` that names no Stainless config, no spec found, or an import git could not undo. |
| 3 | Internal error. |

## JSON output

`--format json` prints the same document as [`lint`](lint.md), with `import` holding what was imported, or `null`, and `existingConfig` naming the config of a project that was already set up, or `null`. Print its schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex lint`](lint.md)
- [`stainlex workspace init`](workspace-init.md)
- [`stainlex build`](build.md)
- [Exit codes](../exit-codes.md)
