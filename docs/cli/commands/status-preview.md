---
title: stainlex status preview
description: "Write the whole page to a folder, and publish nothing."
order: 20
group: Status
---

# stainlex status preview

<!-- generated:start -->
Write your whole status page to a folder, as it would be published now, and publish nothing. Look at it with any web server over that folder.

**Usage**

```sh
stainlex status preview [flags]
```

**Flags**

- `--out <folder>`

  the folder: empty, not there yet, or with an earlier preview (default: `status-preview`)

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It writes every file of the page, as `status publish` would, to a folder. It changes neither the store nor the database, and it may run beside `status serve`.
- Without `--out` the folder is `status-preview` where you run the command. It must be empty, not there yet, or hold an earlier preview, which is brought up to date. The folder of `publishTo` is refused, because readers get the page from there.
- It needs `publicUrl` and `publishTo` in `status.yml`. Other faults in the file do not stop it. `--config` names the file.
- Your logo and icon are only in the store, so it reads them there. When the store cannot be read, the preview is written without them, and a warning says so.
- The addresses in the page begin at the root of its host, so open it through a web server and not as a file.
- The page in the folder is not kept up to date. After ten minutes it says so itself.

## Examples

Look at the page before any reader does:

```sh
$ stainlex status preview --state ./status.sqlite
The page is in /srv/status/status-preview. Nothing was published.
$ npx serve status-preview
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The page is in the folder. |
| 1 | The database cannot be used, there is no page yet, or the folder cannot be written. |
| 2 | Invalid usage: `status.yml` or the folder does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, folder, serial, missingKeys, diagnostics}`. `folder` is absolute, and `missingKeys` names the images and old pages that could not be read. There is no published schema.

## See also

- [`stainlex status`](status.md)
- [`stainlex status publish`](status-publish.md)
