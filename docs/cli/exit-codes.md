---
title: Exit codes
description: "What each stainlex exit code means, and how --fail-on and signals set it."
order: 4
---

# Exit codes

| Code | Meaning |
|---|---|
| 0 | Success. Also `--help` and `--version`. |
| 1 | A diagnostic at or above `--fail-on`, a Fatal, or a failed build, format, lint or test step. |
| 2 | Invalid usage: an unknown command or flag, a bad flag value, or missing input. |
| 3 | An internal fault in stainlex. `--debug` prints the stack trace. |
| 130 | Interrupted by SIGINT. |
| 143 | Terminated by SIGTERM. |

## Code 1

`--fail-on` sets the lowest severity that turns a run into exit 1. The default is `error`. `--fail-on never` ignores diagnostics.

```sh
$ stainlex lint --fail-on note
```

```text
note Endpoint/NotConfigured openapi.yml:46:5 /paths/~1internal~1health/get
  get /internal/health is not bound to any method in the config, so no code is generated for it.
1 diagnostic(s); the run failed.
```

That run exits 1. Without `--fail-on note`, the same note exits 0.

For `monitor run`, exit 1 means a check failed, a message was not delivered, or a `Monitor/*` Error was raised. `monitor init`, `monitor import runscope`, `monitor generate` and `monitor bundle` exit 1 on a `Monitor/*` Error. `monitor setup` exits 1 on any `Monitor/Deno*` diagnostic.

For `postman`, exit 1 means `postman setup` could not install the converter (`Postman/ConverterSetupFailed`), `postman generate` stopped before the SDK model or the converter refused the spec (`Postman/ConversionFailed`), or `postman push` was refused or failed (an invalid collection file, no collection with that UID, or a Postman API error). `Postman/ConverterMissing`, `Postman/ApiKeyMissing`, `Postman/CollectionFileMissing`, `Postman/EnvironmentNamesCollide` and `stainlex.postmanCollectionFile` (several collection files under `--out`) exit 2.

### Skipped members

`build --skip-unsupported` exits 0 when it leaves out methods or models a target cannot write yet and everything else is written and passes its checks. Each member left out is one `Unsupported/Skipped` warning, so `--fail-on warning` turns any skip into exit 1. A target blocked by a shape of the client or the package as a whole still exits 1.

A target blocked by a shape it cannot write exits 1 whether or not the workspace file gives it an `output_path`: a target that is not written needs no path.

## Code 2

Every usage error exits 2, including the errors that commander, the argument parser, reports with its own code 1. A typed domain error whose exit code is not 1 also exits 2, for example a missing spec, an unknown git revision, a missing release file or a missing check directory.

```sh
$ stainlex spec
```

```text
error: required option '--transformed' not specified
```

The commands for a later phase, studio and lsp, are registered but exit 2 with a message that names the phase.

## Signals

The first SIGINT or SIGTERM stops the pipeline cleanly, and the run ends 130 or 143. A second signal ends it at once with the same code.

## Per command

| Command | Codes |
|---|---|
| `init`, `lint`, `build`, `preview`, `diff`, `migrate`, `adopt`, `release status`, `conformance` | 0, 1, 2, 3 |
| `schema` | 0 |
| `explain` | 0, 2, 3 |
| `spec` | 0, 1, 2, 3 |
| `postman setup`, `postman generate`, `postman push` | 0, 1, 2, 3. They do not use `--fail-on`. |
| `workspace init`, `workspace status` | 0, 2, 3. They do not use `--fail-on`. |
| `mcp` | 0, 2, 3 |
| `build`, `lint --watch`, `preview --watch`, `mcp` | also 130 and 143 |

Each command page lists its own codes.

## See also

- [Global flags](global-flags.md)
- [Output formats](output-formats.md)
