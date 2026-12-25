---
title: stainlex init
description: "Import an existing Stainless, Fern, Speakeasy or Mintlify project, or guess a first config from the spec, and lint it."
order: 1
group: Get started
---

# stainlex init

Sets stainlex up in the working directory. When it finds a Stainless, Fern, Speakeasy or Mintlify project it imports it into `stainlex.yml`; otherwise it guesses a first config from your OpenAPI spec. It then lints the result. A guess never overwrites a file: a second run writes `stainlex.init.yml` beside the first and prints the difference. To see an import before it happens, run [`stainlex migrate`](migrate.md).

<!-- generated:start -->
**Usage**

```sh
stainlex init [flags]
```

**Flags**

- `--org <name>`

  the name organization.name and the read_env prefix take (default: the spec's title)

- `--target <target>`

  a target to enable, with its output_path; repeatable (default: typescript)

- `--from <source>`

  the kind of project to import; without it, stainlex detects the project

  Choices: stainless, fern, speakeasy, mintlify

- `--api <name>`

  the API to import, when the project holds several

- `--allow-dirty`

  copy each file the import moves, deletes or overwrites to .stainlex/backup/ first, and change it even when git cannot restore it

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.
<!-- generated:end -->

## Rules

- Takes no `--config`, because it writes a config and does not read one. Name the spec with `--spec`.
- `--target <name>` is repeatable and names the targets the config enables: `typescript`, `python` or `go`. Without it, only `typescript` is enabled. Python and Go are opt-in because a config guessed from a real spec can still hit shapes their writers do not write yet; run `stainlex lint` and read what it reports. A name stainlex has no writer for exits 2 before anything is written.
- Each enabled target gets an `output_path` of `sdks/<target>` in `.stainlex/workspace.json`, under `targets.<target>.output_path`. It is where `build` writes that target; edit it there. Where a config already exists, no workspace file is written, so set the paths yourself.
- An import moves the Stainless files to their stainlex names with `git mv`, and leaves the files of the other tools in place. It never commits, and it prints the commands that undo it.
- An import refuses, with exit 2, when git could not restore a file it would change. Commit or stash first, or pass `--allow-dirty`, which copies each touched file to `.stainlex/backup/` first.
- When the import has errors, the source files stay; fix them and run it again.
- More than one kind of project in the directory is an error; pick one with `--from`.
- A guess needs a spec: `--spec`, `openapi_spec` in `.stainlex/workspace.json`, or an `openapi.yml` or `openapi.json` in the working directory.
- `--format pretty` lists what was imported and the files written, then the lint output. Any other format prints the same document as `lint`.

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
Wrote stainlex.init.yml
--- stainlex.yml
+++ stainlex.init.yml
…
```

**Pass a config by mistake**

```sh
$ stainlex init --config stainless.yml
```

```text
error: init writes a config and does not read one, so it takes no --config; name the spec with --spec.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The files were written, and the lint found nothing at or above `--fail-on`. |
| 1 | The import or the lint found a diagnostic at or above `--fail-on`. |
| 2 | Invalid usage, such as `--config`, no spec found, or an import git could not undo. |
| 3 | Internal error. |

## JSON output

`--format json` prints the same document as [`lint`](lint.md), with `import` holding what was imported, or `null`. Print its schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex lint`](lint.md)
- [`stainlex workspace init`](workspace-init.md)
- [`stainlex build`](build.md)
- [Exit codes](../exit-codes.md)
