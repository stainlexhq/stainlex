---
title: Stainless SDK migration guide with the CLI
description: "Stainless SDK migration guide: move your stainless.yml to stainlex.yml with one command, build, adopt the SDK repo and check for breaking changes."
order: 5
group: Quickstarts
---

# Stainless SDK migration guide: move to stainlex with the CLI

Stainlex is an open-source SDK generator that reads Stainless's config format. Its config file is `stainlex.yml`. This
guide moves a Stainless project over in five steps: preview, import, lint, build, then adopt the SDK repository you already
publish from.

You need Node 24 or later, git, and the repository that holds your `stainless.yml`. Run each command there with
`npx @stainlex/cli`. The output below is from a small sample project.

No `stainless.yml`? `stainlex init --org <name>` writes a first config from your spec, and imports a Fern, Speakeasy or
Mintlify project it finds.

## 1. Preview the move

```sh
$ npx @stainlex/cli migrate
# stainlex migrate report
## Files
The stainless import would change these files.
- move `stainless.yml` to `stainlex.yml`
- move `.stainless/workspace.json` to `.stainlex/workspace.json`
## Outside the repository
…
Result: PASSED (0 errors, 0 warnings)
```

It changes nothing. The report also says how stainlex handles each config key, and lists what you do outside the
repository, such as editing a workflow that names the old file.

## 2. Import the project

Commit or stash your changes first, then:

```sh
$ npx @stainlex/cli init
Imported the stainless project.
Files:
  move stainless.yml -> stainlex.yml
  move .stainless/workspace.json -> .stainlex/workspace.json
Outside the repository:
  (nothing to do)
To undo, before you commit (after it, use git revert), run in a POSIX shell, in /work/acme:
  …
```

Your keys are kept as they are. Only the first-line schema comment changes, and `targets.node` becomes
`targets.typescript`. Review the change and commit it. From now on stainlex reads only `stainlex.yml`.

Not ready to move? `npx @stainlex/cli --config stainless.yml build` still reads the old file, with a warning.

## 3. Lint

```sh
$ npx @stainlex/cli lint
note Endpoint/NotConfigured openapi.yml:46:5 /paths/~1internal~1health/get
  get /internal/health is not bound to any method in the config, so no code is generated for it.
1 diagnostic(s); the run succeeded.
```

One note, no errors. The command exits 1 only for a diagnostic at or above `--fail-on`, which is `error` by default.

## 4. Build

```sh
$ npx @stainlex/cli build --skip-tests
note Build/TestsSkipped [typescript]
  The SDK's tests were not run for the typescript target because of --skip-tests.
…
Wrote typescript to out/typescript (68 files); lint passed, tests not run.
2 diagnostic(s); the run succeeded.
```

It wrote the TypeScript SDK to `out/typescript`. Drop `--skip-tests` to run the SDK's own tests too.

## 5. Adopt the existing repository

```sh
$ npx @stainlex/cli adopt sdk
error: adopt needs --frozen-at <time>, an ISO 8601 time such as 2026-11-13T09:00:00Z.
```

A fresh adoption needs the time you froze Stainless. Run it again with `--frozen-at <time>`. Stainlex then rebuilds the
`generated` baseline in a scratch clone and checks the drift. It never writes to your repository. Add `--push` and
`--bot-identity` only when you are ready to publish.

Some differences from the last Stainless release are accepted: new names, new optional arguments, and the four rare kinds of the next
section. The report lists each one under "Accepted differences", and so does the pull request. Any other difference in what your users can see stops the adoption with
[`Adoption/PublicSurfaceDrift`](https://stainlex.dev/diagnostics/Adoption/PublicSurfaceDrift).

## What can break your users' code

Ordinary code goes on working in the SDKs that we compared with the old ones: calling the API, reading answers and catching errors. Four rare ways of using an SDK can break. The first three show when your user builds, and the last one while the program runs. `adopt` lists every place where your SDK has one of them, first in its report and in the pull request. If your users may do one of them, name it in the notes of your first release.

| Language | What breaks | What to do |
|---|---|---|
| TypeScript | Code that builds an error of the SDK by hand, as some tests do, because errors now have a `requestID`. Also an error class of their own, based on the SDK's, that has a `requestID` of another type | Make the error with its class, `new APIError(status, error, message, headers)`, or add `requestID` to the object. In a class of their own, give the field another name, or the type `string \| null \| undefined` |
| TypeScript | Code that builds the SDK's own `APIPromise` by hand, for any type `T`. Its value now also has the request's ID, `_request_id` | Return the promise that a method of the SDK gave. In a test, name the type of the answer instead of `T` |
| TypeScript | Code that uses a type with a name that ends in `Param`, when your API marks one of its fields as read-only. The type for sending has no such field, so code that writes it or reads it back does not build | Leave the field out when sending. Read it from the answer, whose type has the name without `Param` |
| Python | A stream class of their own, based on `Stream` or `AsyncStream`, whose `__init__` takes only the old arguments. Python says `unexpected keyword argument 'options'` | Let `__init__` take `options=None` too, and pass it on to `super().__init__` |

Look for these in your own tests and examples as well, before you publish.

## Next steps

- [Migration runbook](../../../wiki/04-migration/runbook.md): the whole move, step by step, with a check for each.
- [Repo adoption](../../../wiki/04-migration/repo-adoption.md): what adopt checks and why.
- [`diff`](../commands/diff.md): check the SDK's public surface for breaking changes between two revisions.
- [`init`](../commands/init.md), [`migrate`](../commands/migrate.md), [`lint`](../commands/lint.md), [`build`](../commands/build.md) and [`adopt`](../commands/adopt.md).
- [Upgrade to stainlex 0.4](../upgrade-to-0.4.md): for a project that already builds with an earlier stainlex.
