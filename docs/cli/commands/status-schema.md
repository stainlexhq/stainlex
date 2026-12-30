---
title: stainlex status schema
description: "Print the JSON schema of status.yml."
order: 3
group: Status
---

# stainlex status schema

<!-- generated:start -->
Print the JSON Schema of `status.yml`, the file that holds the addresses, stores and sign-in of your status page. Use it to check the file in your editor.

**Usage**

```sh
stainlex status schema [flags]
```

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- The smallest file has `publicUrl`, `adminUrl` and `publishTo`. A key that the schema does not name is an error.
- `publicUrl` and `adminUrl` must have different hosts.
- `subscriberUrl` needs `email`. In `email`, `perSecond` is 10 when it is not there, and `perDay` has no default.
- A store is `s3://bucket/folder`, `gs://bucket/folder` or a folder such as `./page`. `backupTo` and `monitorHistory` must not be inside `publishTo`, since anyone can read that store.
- A secret (`heartbeatUrl`, each `clientSecret`, `smtpUrl`, `slackWebhook`) is the name of an environment variable, written `"{{env.NAME}}"` with the quotes. A secret written out is an error.
- The keys of the stores are never in the file.
- `--format` has no effect. The output is always JSON.

## Examples

Save the schema, and name it on the first line of `status.yml` so that an editor with a YAML language server checks the file:

```sh
$ stainlex status schema > status.schema.json
```

```yaml
# yaml-language-server: $schema=./status.schema.json
publicUrl: https://status.example.com
adminUrl: https://status-admin.example.net
publishTo: s3://acme-status
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The schema was printed. |
| 2 | Invalid usage. |

## JSON output

The output is JSON Schema.

## See also

- [`stainlex status`](status.md)
