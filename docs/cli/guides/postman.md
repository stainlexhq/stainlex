---
title: Keep a Postman collection up to date from GitHub Actions
description: "Generate a Postman collection from your SDK and spec with stainlex, then push it to Postman from a GitHub Actions job whenever you publish a release."
order: 7
group: Postman
---

# Keep a Postman collection up to date from GitHub Actions

This guide runs `stainlex postman` in a GitHub Actions job. When you publish a release, the job installs the pinned converter, writes the collection from your spec and SDK config, and pushes it into the collection your team uses in Postman. Edits your team made in Postman, such as scripts, saved examples and extra requests, are kept.

Every command's flags and exit codes are in the [`stainlex postman`](../commands/postman.md) reference. The workflow below was not run on GitHub, and `postman push` was not run against Postman's API, so what it prints in this guide is the documented shape, not a captured run.

## Before you start

- The repository that releases your SDK, where the spec and `stainless.yml` live.
- A Postman API key. Store it as the repository secret `POSTMAN_API_KEY`. The key is sent only in the `X-API-Key` header and is never printed.
- A collection in Postman, or the workspace ID to create one in. See "The first time" below.
- A `<version>` of `@stainlex/cli` that includes `stainlex postman`. Pin it, so the cache key and the command agree.

## Step 1: try it on your machine

```sh
$ npx --yes @stainlex/cli@<version> postman setup
$ npx --yes @stainlex/cli@<version> postman generate
```

`setup` installs `openapi-to-postmanv2` 6.4.6 into the stainlex cache with `npm ci --ignore-scripts` from a lock that pins every package. `generate` then works offline. It writes the collection and one environment file per SDK environment under `postman/`, for example:

```text
Wrote postman/monitor-cards-api.postman_collection.json
Wrote postman/monitor-cards-api.production.postman_environment.json
4 requests in 3 folders; 2 endpoints not in the SDK.
```

That output is from `stainlex postman generate` run on the repository's `test/fixtures/monitor/cards` example. Two runs on the same inputs write the same bytes.

## Step 2: the workflow

Add `.github/workflows/postman.yml`. Pin each action by commit SHA, as your other workflows do; `<sha>` and `<version>` stand for the values current when you add it.

```yaml
name: postman
on:
  release:
    types: [published]
jobs:
  postman:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    env:
      # Where `postman setup` installs the converter, and where `postman generate` looks for it.
      STAINLEX_CACHE_DIR: .stainlex/cache
    steps:
      - uses: actions/checkout@<sha>
      - uses: actions/setup-node@<sha>
        with:
          node-version: 24
      - uses: actions/cache@<sha>
        with:
          path: .stainlex/cache/postman-converter
          key: postman-converter-<version>
      - run: npx --yes @stainlex/cli@<version> postman setup
      - run: npx --yes @stainlex/cli@<version> postman generate
      - run: npx --yes @stainlex/cli@<version> postman push
        env:
          POSTMAN_API_KEY: ${{ secrets.POSTMAN_API_KEY }}
          POSTMAN_COLLECTION_UID: ${{ vars.POSTMAN_COLLECTION_UID }}
```

- **The cache.** The converter is pinned, so what is cached only changes when the stainlex version does: the key carries that version. When the cache restored a matching install, `setup` makes no request and prints `already set up at <path>`.
- **`generate` and `push`.** `push` uploads the file `generate` just wrote. It never reads the spec, the config or the converter.
- **The secret and the variable.** `POSTMAN_API_KEY` is a repository secret. `POSTMAN_COLLECTION_UID` is not a secret: a repository variable is enough.
- **A different key variable.** `--api-key-env <NAME>` names the variable that holds the key, if your secret is exposed under another name.

## The first time

`push` updates a collection that exists. Create it once, in either of two ways, then store its UID in the repository variable `POSTMAN_COLLECTION_UID`.

1. **Import the generated file in Postman.** Run `stainlex postman generate`, import `postman/<name>.postman_collection.json` in Postman, and copy the new collection's UID.
2. **Create it with `push`.** Once, on your machine, with `POSTMAN_API_KEY` set and a workspace ID from Postman:

   ```sh
   $ stainlex postman push --create --workspace <workspace-id>
   Created <uid> in workspace <workspace-id> with <n> requests.
   Set POSTMAN_COLLECTION_UID to <uid> for the next push.
   ```

   Use the UID it prints. The lines show the documented shape of the output; `<uid>`, `<workspace-id>` and `<n>` are placeholders.

Without a collection, `push` exits 1 with `Postman/CollectionNotFound` and names both paths.

## What a push does

`push` reads the collection, merges the file into it and replaces it with one `PUT`. It prints a line per request added, changed or removed, then a summary:

```text
added pets.create
Pushed to <uid>: 1 added, 0 changed, 0 removed, 0 kept, 12 unchanged.
```

The lines are the documented shape, not a captured run. When nothing changed it sends no `PUT` and prints `<uid> is already up to date.`

Requests in Postman that stainlex did not generate are kept, each with a `Postman/RequestKept` warning. Add `--prune` to remove them.

## Options for CI

- **Preview on pull requests.** `stainlex postman push --dry-run` reads the collection, prints the change and sends nothing else. It still needs the API key, so it does not run on pull requests from forks, where GitHub withholds secrets.
- **EU teams.** `--api-url https://api.eu.postman.com`.
- **A registry mirror.** Set `NPM_CONFIG_REGISTRY` for `postman setup`. It prints the registry it will fetch from, without credentials, before it fetches anything.
- **Commit the generated files.** Commit `postman/` so reviewers see the collection change beside the spec change. `push` uploads the committed file, so a job that only pushes can skip `setup` and `generate`.
- **Machine-readable output.** `--format json` prints one document with `added`, `changed`, `removed`, `kept`, `unchangedCount` and `created`.

## Failures

| Exit | Diagnostic | What to do |
|---|---|---|
| 2 | `Postman/ConverterMissing` | Run `stainlex postman setup` before `generate`. |
| 2 | `stainlex.postmanCollection` | No collection UID. Set the repository variable `POSTMAN_COLLECTION_UID` or pass `--collection`; an unset `vars.POSTMAN_COLLECTION_UID` expands to empty. |
| 2 | `Postman/ApiKeyMissing` | The key variable is unset. Check the secret and the `env:` of the step. |
| 2 | `Postman/CollectionFileMissing` | Run `stainlex postman generate` before `push`. |
| 1 | `Postman/CollectionNotFound` | No collection has that UID. Create it as described above. |
| 1 | `Postman/AccessDenied`, `Postman/RateLimited`, `Postman/RequestFailed` | Postman refused or failed the request. Check the key and its workspace access, then rerun. |

## See also

- [`stainlex postman`](../commands/postman.md)
- [`stainlex postman push`](../commands/postman-push.md)
- [Environment variables](../environment.md)
