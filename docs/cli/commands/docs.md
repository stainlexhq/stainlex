---
title: stainlex docs
description: "Write the docs site, serve it, and write it again on every change."
order: 6
group: Build and release
---

# stainlex docs

<!-- generated:start -->
Writes the docs site of `targets.docs`, serves it on this machine with its own Astro dev server, and writes it again after every change to the config or the spec. Your guides and config are never changed. Use it while you write the docs; press Ctrl+C to stop.

**Usage**

```sh
stainlex docs [flags]
```

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it runs until it is stopped.
<!-- generated:end -->

## Rules

- It builds the docs target only. `build` writes and checks the site together with your other targets.
- It needs two entries: `docs: {}` under `targets` in the config, and `targets.docs.output_path` in the workspace file, `.stainlex/workspace.json`. It writes the site there and serves it with the site's own Astro.
- The first run writes a whole Astro project. After that, only `src/stainlex/` is written again; every other file is yours.
- The site's packages must be installed once. When they are not, the command writes the site, says what to run, and exits 1. It never installs anything and never uses the network itself.
- The site is served on `localhost` only, whatever its config says. Astro prints the address.
- It writes `src/stainlex/` again after every settled change to the config, the workspace file or a spec file. It never changes your guides or your site's config; Astro reloads those itself.
- A change with errors leaves the last good site in place. Fix it and save.
- The site is not checked, as `build` checks it. The page in the browser shows what is wrong with it.
- When you change the `output_path` of `targets.docs`, stop the command and start it again: until then it serves the old folder.
- It starts Astro directly, so a `dev` script of your own in `package.json` is not used.
- It runs until you press Ctrl+C or close the terminal, and stops the dev server with it.
- When a file in `src/stainlex/` was edited, it refuses to start, exits 2 and names the file.
- A method that an SDK leaves out with `skip` keeps its page, which says so. A method that stainlex cannot write in one language yet is left out of that language alone. Only an SDK whose client or package cannot be written has no pages. One `Unsupported/Skipped` Warning per language says what is missing.
- Without `targets.docs`, or without its `output_path`, it exits 2 and shows what to add.
- It refuses `--format json`.

## Examples

**Write the docs with a live page**

```sh
$ stainlex docs
```

```text
Wrote docs to docs (68 files); not checked (only a plain `stainlex build` checks it).
…
Local    http://localhost:4321/
```

**The first run, before the packages are installed**

```sh
$ stainlex docs
```

```text
Wrote docs to docs (76 files); not checked (only a plain `stainlex build` checks it).
error: The docs site was written to /work/bookshop/docs, but its packages are not installed. In that folder run `npm install`, `pnpm install` or `yarn install`, then run `stainlex docs` again.
```

## Exit codes

| Code | Meaning |
|---|---|
| 1 | The site's packages are not installed, or the dev server stopped by itself. |
| 2 | Invalid usage: no `targets.docs`, no `output_path`, an edited file in `src/stainlex/`, or `--format json`. |
| 130, 143 | Stopped with Ctrl+C, or by closing the terminal. |

## See also

- [Generate an API docs site](../../guides/docs-site/index.md): the guide, from an empty folder to a finished site
- [Host your API docs site](../../guides/docs-site/hosting.md)
- [Move from a Stainless docs site](../../guides/docs-site/from-stainless-docs.md)
- [`stainlex build`](build.md)
- [`stainlex lint`](lint.md)
