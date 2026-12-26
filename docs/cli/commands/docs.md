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

- It writes the site of `targets.docs` to the target's `output_path`, as `build` will, and serves it with the site's own Astro.
- Only the docs target is built. The docs target is a preview: `build` leaves it out for now.
- The site's packages must be installed once. When they are not, the command writes the site, says what to run, and exits 1. It never installs anything and never uses the network itself.
- The site is served on `localhost` only, whatever its config says. Astro prints the address.
- It writes `src/stainlex/` again after every settled change to the config, the workspace file or a spec file. It never changes your guides or your site's config; Astro reloads those itself.
- A change with errors leaves the last good site in place. Fix it and save.
- The site is not checked, as `build` checks it. The page in the browser shows what is wrong with it.
- When you change the `output_path` of `targets.docs`, stop the command and start it again: until then it serves the old folder.
- It starts Astro directly, so a `dev` script of your own in `package.json` is not used.
- It runs until you press Ctrl+C or close the terminal, and stops the dev server with it.
- Without `targets.docs` it exits 2 and shows the line to add.
- It refuses `--format json`.

## Examples

**Write the docs with a live page**

```sh
$ stainlex docs
```

```text
Wrote docs to docs (45 files); not checked (only a plain `stainlex build` checks it).
Local    http://localhost:4321/
```

## See also

- [`stainlex build`](build.md)
- [`stainlex lint`](lint.md)
