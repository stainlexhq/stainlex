---
title: Migration from Stainless
---

# Migration from Stainless

Stainlex is an open-source SDK generator with the full functionality of Stainless. Its headline feature is
easy migration: `stainlex init` imports a `stainless.yml` once and writes `stainlex.yml` with the same keys, and stainlex can adopt an existing
Stainless-generated SDK repository with its custom code intact. This folder describes how a Stainless
customer moves across **without a breaking change for their users**.

Three things migrate:

1. **The config**: `stainless.yml`.
2. **The spec extensions**: `x-stainless-*`.
3. **The repositories**: production SDK repos, including their branches, custom code and release state.

The feature that ties these together is [F46](../02-spec/f46-stainless-migration.md).

| Page | What it covers |
|---|---|
| [Overview](overview.md) | What migrates, in what order, what the customer must export from Stainless before access ends, and how success is proven. |
| [Key mapping](key-mapping.md) | **Every** documented `stainless.yml` key and every `x-stainless-*` extension, each classified as honoured, renamed or unsupported (with its diagnostic), plus its owning feature. |
| ↳ [Config top level and global sections](key-mapping-config.md) | `edition`, `organization`, `environments`, `client_settings`, `pagination`, `streaming`, `readme`, `settings`, `openapi`, `codeflow`, `diagnostics` and the other global keys. |
| ↳ [Resources, methods and models](key-mapping-resources.md) | Every key under `resources.*`: resources, `$client` and `$shared`, all four method types, and model objects. |
| ↳ [Targets](key-mapping-targets.md) | Every `targets.<lang>` key for all 13 targets, including publishing and options. |
| ↳ [OpenAPI extensions](key-mapping-extensions.md) | Every `x-stainless-*` extension. |
| [Compatibility mode](compatibility-mode.md) | How stainlex reads `stainless.yml` as-is: file discovery, schema URL, editions, unknown keys, and the migration report. |
| [Repo adoption](repo-adoption.md) | Taking over a production repo: detecting the Stainless layout, rebuilding the `generated` baseline so `generated..next` is exactly the custom code, and carrying release-please state across. |
| [Output parity](output-parity.md) | Proving the regenerated public surface matches the last Stainless build: the public-API compile test, surface diffing, and what counts as acceptable drift. |
| ↳ [Output parity, 2](output-parity-2.md) | Continuation of the page above: which fixtures meet its §8 acceptance criteria, as measured in M7. |
| [Publishing handover](publishing-handover.md) | Replacing every hosted Stainless piece: the GitHub App and bot, staging repos, OIDC trusted publishers, secrets, preview packages, docs hosting and MCP hosting. |
| [Migration importers overview](migration-importers-overview-v1.md) | The common shape of every importer that writes `stainlex.yml` (D166), and a teardown of competitors' "migrate to us" stories. |
| [From Stainless files](from-stainless-files-v1.md) | Every file a Stainless user has, and its stainlex equivalent after `stainless.yml` is converted and deleted. |
| [From Fern](from-fern-v1.md) | Fern's files and concepts, mapped to `stainlex.yml`. |
| [From Speakeasy](from-speakeasy-v1.md) | Speakeasy's `.speakeasy/` files and concepts, mapped to `stainlex.yml`. |
| [From Mintlify and ReadMe](from-mintlify-readme-v1.md) | What a docs platform's config carries into `stainlex.yml` and the docs site. |
| [Runbook](runbook.md) | The step-by-step checklist for one customer, from export to first stainlex release. |
| [Runscope mapping](runscope-mapping.md) | Field-by-field map from a Runscope export to a stainlex monitor check, for `stainlex monitor import runscope`, with what is converted, changed or reported. |
| [Migrate from Runscope in 10 minutes](runscope-migration-guide.md) | The step-by-step guide: export a Runscope bucket, import it, read the report, set the environment variables, run, schedule it in CI, and get the first Slack message. |
| [From Atlassian Statuspage](from-atlassian-statuspage-v1.md) | The move to the stainlex status page ([F50](../02-spec/f50-status-page.md)): the steps, what is carried and what is not, and moving subscribers without asking them to confirm twice. Built 2026-12-31; the steps for users are in [the migration guide](../../docs/cli/quickstarts/migrate-from-statuspage.md). |
