---
title: stainlex adopt
description: "Adopt a Stainless-generated SDK repository: regenerate its baseline in a scratch clone, classify the drift, commit and verify the adoption, and with --push publish it (F46)."
order: 2
group: Migrate
---

# stainlex adopt

<!-- generated:start -->
Takes over an SDK repository that Stainless generated. Use it to move a published SDK to stainlex with its custom code intact. It regenerates the baseline in a scratch clone under `.stainlex/adopt/<repo-name>/`, classifies the drift, commits and verifies the adoption, and with `--push` publishes it. The repository itself is never written. Only `--push` and `--rollback` write to its remote, and never by force.

**Usage**

```sh
stainlex adopt <repo> [flags]
```

**Arguments**

- `repo`: the Stainless-generated repository: a clone or a git clone --mirror

**Flags**

- `--frozen-at <time>`

  when Stainless was frozen, as an ISO 8601 time (required)

- `--config-repo <path>`

  the config's repository, to date-pair the inputs of a repo whose .stats.yml has no hashes

- `--transformed-spec <path>`

  the exported transformed spec, compared with stainlex's (location UNCONFIRMED)

- `--bot-identity <identity>`

  the adoption commit's author, the customer's codegen bot, as 'Name <email>'

- `--push`

  push the adoption and open its pull request

- `--resume`

  resume the adoption recorded in the scratch clone

- `--rollback`

  roll back the adoption recorded in the scratch clone

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `adopt` tool of [`stainlex mcp`](mcp.md), served with `--allow remote`.
<!-- generated:end -->

## Rules

- A fresh adoption requires `--frozen-at`, an ISO 8601 time such as `2026-11-13T09:00:00Z`. A missing or unparsable value exits 2.
- `--push` requires `--bot-identity`.
- `--bot-identity` takes `Name <email>`.
- `--resume` and `--rollback` exclude each other.
- Under `--resume` or `--rollback`, the flags that only a fresh adoption reads are refused: `--frozen-at`, `--bot-identity`, `--config-repo`, `--transformed-spec`, `--spec` and `--config`. `--rollback` also refuses `--push`.
- `--spec` and `--config` go together, both from the export, or neither.
- `--config-repo` and `--transformed-spec` must name paths that exist.
- `--resume` and `--rollback` need a recorded adoption: run `stainlex adopt` from the directory the adoption ran in.
- A difference in the SDK's public surface stops the adoption with the error `Adoption/PublicSurfaceDrift`, unless it is of an accepted kind. No flag accepts others. Accepted are:
  - what breaks no code: new names, new optional arguments, and arguments that take more than before;
  - four rare kinds that can break unusual code: [what can break your users' code](../quickstarts/migrate-from-stainless.md#what-can-break-your-users-code).
- Accepted differences are listed by kind, the rare ones first, in the report under "Accepted differences" and in the pull request. `Adoption/AcceptedSurfaceDrift` says how many there are. It is a warning if one can break code, else a note.
- The old SDK's own tests must compile and pass against the new one. For a TypeScript SDK, `adopt` cannot run them yet, so it stops when files inside the SDK changed.
- A repository of the `cli` target cannot be adopted yet: the run ends with the error `Adoption/PublicSurfaceDrift`, which says that the two versions cannot be compared.
- A dirty repository, lost commits, or a scratch clone that already exists or would lie inside the repository also exit 2.

## Examples

**Adopt a repository that is not a Stainless layout**

```sh
$ stainlex adopt sdk --frozen-at 2026-11-13T09:00:00Z
```

```text
fatal Adoption/NotStainlessLayout
  The repository has no generated branch.
1 diagnostic(s); the run failed.

# stainlex adopt report

## Layout

Not run: an earlier step stopped the run. See Findings.
…
```

**Push without a bot identity**

```sh
$ stainlex adopt sdk --frozen-at 2026-11-13T09:00:00Z --push
```

```text
error: adopt --push needs --bot-identity, the adoption commit's author.
```

**Resume with nothing to resume**

```sh
$ stainlex adopt sdk --resume
```

```text
error: Cannot resume or roll back the adoption at <work>/.stainlex/adopt/sdk: there is no scratch clone. …
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The adoption passed with no unsuppressed Error or Fatal. |
| 1 | An unsuppressed Error or Fatal, or the push failed. The report prints first. An unpinned run fails unless a reasoned `diagnostics.ignored` entry for `Adoption/InputsUnpinned` confirms it. |
| 2 | Invalid usage or a refusal. |
| 3 | Internal error. |

## JSON output

`--format json` prints `schemaVersion`, `layout`, `preconditions`, `manualSteps`, `pinning`, `drift`, `invariant`, `releaseState`, `hostedServices`, `findings`, `result`, `push` and `rollback`. `drift.acceptedItems` has one entry for each accepted kind: `kind`, `canBreakCode`, `meaning` and `items`, the differences. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex migrate`](migrate.md)
- [`stainlex build`](build.md)
- [`stainlex release status`](release-status.md)
- [Exit codes](../exit-codes.md)
