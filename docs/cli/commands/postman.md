---
title: stainlex postman
description: "Generate a Postman collection from your SDK and push it to Postman."
order: 1
group: Postman
---

# stainlex postman

<!-- generated:start -->
Generate a Postman collection from your SDK and push it to Postman. Run `stainlex postman setup` once first: it installs the pinned converter the collection is built with.

**Usage**

```sh
stainlex postman <command>
```

**Subcommands**

- [`stainlex postman setup`](postman-setup.md): Install the pinned Postman converter into the stainlex cache, so postman generate works offline.
- [`stainlex postman generate`](postman-generate.md): Write the Postman collection and its environment files from your SDK and spec, offline.
- [`stainlex postman push`](postman-push.md): Upload the collection postman generate wrote into your Postman collection, keeping your team's edits.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- Uses Postman's `openapi-to-postmanv2` converter at exactly 6.4.6. It is not part of the stainlex package. `stainlex postman setup` installs it into the stainlex cache.

## Examples

Install the converter once, then write the collection:

```sh
$ stainlex postman setup
$ stainlex postman generate
```

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success. |
| `1` | The command failed; the diagnostic says why. |
| `2` | Invalid usage, or `Postman/ConverterMissing`: run `stainlex postman setup` once. |
| `3` | An internal error in stainlex. |

## See also

- [`stainlex postman setup`](postman-setup.md)
- [`stainlex postman generate`](postman-generate.md)
- [`stainlex postman push`](postman-push.md)
- [Environment variables](../environment.md)
