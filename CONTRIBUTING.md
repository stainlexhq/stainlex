# Contributing to stainlex

Thank you for helping. Small fixes can go straight to a pull request. For a new feature, open an
[issue](https://github.com/stainlexhq/stainlex/issues) or a
[discussion](https://github.com/stainlexhq/stainlex/discussions) first, so that nobody builds the wrong thing.

## Read first

1. [What we are building](wiki/00-orientation/what-we-are-building.md)
2. [Principles](wiki/01-principles/principles.md)
3. [Code conventions](wiki/07-implementation/conventions/code-conventions-v1.md) and
   [naming conventions](wiki/07-implementation/conventions/naming-conventions-v1.md)

The [wiki](wiki/README.md) has the rest: the specification, the Stainless reference material, the decisions and the plans.

## Which branch

- Features and fixes go to **`develop`**. Branch from `develop` and open the pull request there. `CI` must pass.
- Releases are cut from `develop` as `release/x.y`, which opens a pull request into **`main`**. An urgent fix to a released
  version is a `hotfix/*` branch from `main`, with a pull request into `main`.
- `main` accepts pull requests only from `release/*`, `hotfix/*` and release-please's own branch. From anywhere else, the
  `Source branch` check fails. The decision is [D141](wiki/06-decisions/decision-log-phase-3.md).

## Set up

You need Node 24, pnpm 11, Python with [uv](https://docs.astral.sh/uv/), and Go.

```sh
pnpm install
pnpm build
```

[`test/fixtures/acme/m0`](test/fixtures/acme/m0) is a small spec and config to try a change on.

| Command | What it runs |
|---|---|
| `pnpm check` | The full local gate: harness, lint, typecheck, build, toolchain check, unit and end-to-end tests |
| `pnpm seed:release-install` | Once per machine, online, before `pnpm check`: fetches the tarball install tests' npm packages and the pinned Deno archives, each by pinned hash |
| `pnpm test:parity` | The parity suite against pinned Stainless-generated SDKs |
| `pnpm check:matrix` | The runtime matrices (Node, Python × Pydantic, Go versions) |
| `pnpm wiki:serve` | The wiki as a browsable site at http://localhost:3100 |
| `python tools/verify-wiki.py` | Wiki links, indexes, page budgets and front matter |

## Rules that never bend

- Every Stainless behaviour that stainlex honours traces to a cited source. Anything unverified is marked UNCONFIRMED.
- Output is byte-for-byte deterministic.
- Custom code is never overwritten.
- No hosted service and no telemetry.

## Security

Do not open a public issue for a security problem. The [security policy](SECURITY.md) says how to report one.
