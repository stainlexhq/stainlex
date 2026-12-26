---
title: stainlex postman setup
description: "Install the pinned Postman converter into the stainlex cache, so postman generate works offline."
order: 2
group: Postman
---

# stainlex postman setup

<!-- generated:start -->
Install the pinned Postman converter, `openapi-to-postmanv2` 6.4.6, into the stainlex cache. Do this once. Generating a collection then works offline.

**Usage**

```sh
stainlex postman setup [flags]
```

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `postman_setup` tool of [`stainlex mcp`](mcp.md), served with `--allow remote --toolsets postman`.
<!-- generated:end -->

## Rules

- Runs `npm ci --ignore-scripts` from a lock that pins every package and its integrity. npm refuses any package whose integrity differs. No install script runs.
- Prints the registry npm will fetch from (`NPM_CONFIG_REGISTRY`, else your `.npmrc`, else npm's own) before it fetches anything, without any user name, password or token. With `--format json` it prints it to stderr, so stdout stays one JSON document.
- Checks that the installed converter is the pinned version. Only then does it mark the directory as set up, so a failed install is never used.
- Running it again does nothing when the converter is already in place.
- Refuses to replace a directory it did not create, and leaves it as it is.
- Reads `STAINLEX_CACHE_DIR`, `STAINLEX_POSTMAN_CONVERTER_DIR` (where the converter goes), `NPM_CONFIG_REGISTRY` (where npm fetches from) and `STAINLEX_TOOLCHAIN_NPM` (which npm runs).

## Examples

Install the converter, then run it again:

```sh
$ stainlex postman setup
fetching from https://registry.npmjs.org/
Postman converter: /home/me/.cache/stainlex/postman-converter/6.4.6
$ stainlex postman setup
already set up at /home/me/.cache/stainlex/postman-converter/6.4.6
```

## Exit codes

| Code | Meaning |
|---|---|
| `0` | The converter is installed, or already was. |
| `1` | `Postman/ConverterSetupFailed`: npm failed, the installed version is not the pin, the registry is not a URL, or the directory was not created by stainlex. |
| `2` | Invalid usage. |
| `3` | An internal error in stainlex. |

## See also

- [`stainlex postman`](postman.md)
- [Environment variables](../environment.md)
