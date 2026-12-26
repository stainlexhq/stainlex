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

## Next steps

- [Migration runbook](../../../wiki/04-migration/runbook.md): the whole move, step by step, with a check for each.
- [Repo adoption](../../../wiki/04-migration/repo-adoption.md): what adopt checks and why.
- [`diff`](../commands/diff.md): check the SDK's public surface for breaking changes between two revisions.
- [`init`](../commands/init.md), [`migrate`](../commands/migrate.md), [`lint`](../commands/lint.md), [`build`](../commands/build.md) and [`adopt`](../commands/adopt.md).
- [Upgrade to stainlex 0.4](../upgrade-to-0.4.md): for a project that already builds with an earlier stainlex.
