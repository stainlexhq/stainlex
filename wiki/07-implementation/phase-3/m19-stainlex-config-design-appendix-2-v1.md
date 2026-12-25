---
title: M19 stainlex.yml design appendix 2 (v1) — least brain work, M18 obligations, evidence, acceptance, risks, names
version: 1
status: proposed 2026-12-24 (with the M19 design)
milestone: M19
---

# M19 stainlex.yml design — appendix 2

> **Note (2026-12-25, user ruling N1):** the override flag of `init` and `migrate --write` is `--allow-dirty`; these pages first called it `--force`.

Sections §10–§15 of the [M19 design](m19-stainlex-config-design-v1.md). §5–§9 are on the
[appendix](m19-stainlex-config-design-appendix-v1.md).

---

## 10. Least-brain-work check (P11)

**Zero-config default.** `stainlex init` with no flags does the right thing in every starting state: nothing (spec
bootstrap), a Stainless project (lossless import), a Fern, Speakeasy or Mintlify project (import plus spec guess).
Editors find the schema through SchemaStore with no comment needed; the comment is written anyway.

**One command per job.**

| Job | Command |
|---|---|
| Set stainlex up here, whatever was here before | `stainlex init` |
| See what setup would change, without changing it | `stainlex migrate` |
| Check a Stainless export is complete | `stainlex migrate --check-export` (unchanged) |
| Take over an SDK repository | `stainlex adopt <repo>` (unchanged) |
| Undo the setup | the printed `git restore` line, or `git revert` |

**Errors say what to do next.** `Migration/NotMigrated` and `Migration/LeftoverStainlessFile` name `stainlex init`;
every `Import/*` code has a fix sentence (§6.2); the unsafe-tree refusal names the files and "commit or stash".

**Every new key, flag and file justified.**

| Addition | Justification | Kept |
|---|---|---|
| `stainlex.yml` | D166 | yes |
| `init --from` | Needed only when two sources are found | yes |
| `migrate --write` | Already published; the verb a migrating user tries; same pipeline as `init` (challenge round) | yes |
| `/schema/<version>/stainlex.json` | Lets a pinned user match completion to the pinned CLI; never written by stainlex | yes |
| `.stainlex/.gitignore` | Keeps runtime state out of git and the workspace file in it | yes |
| `init --api` | Needed only for multi-API sources; without it the run stops with the list | yes |
| `init --allow-dirty` | The only way to proceed where git cannot undo; backs up every touched file first; never needed on a clean tracked tree | yes |
| `.stainlex/migration.json` | Resume compares derived bytes and `adopt` reads git, so it earned no place | cut (challenge round, D189) |
| A ReadMe adapter and `--from readme` | No local marker; the `x-readme` rules run on the bootstrap instead | cut (challenge round, D187) |
| `stainlex_keys` front-matter | Features need a place to declare stainlex-only keys with one owner | yes |
| A `stainlex:` namespace block | Adds a concept | cut (D181) |
| A file-format version key | The schema never closes | cut |
| `x-stainlex-*` aliases of Stainless extensions, `--rename-extensions` | Second spelling | cut (D186) |
| A confirmation prompt, `--yes` | No safety gain on a clean tracked tree | cut (D184) |
| An export back to `stainless.yml` | Not asked; the ownership table makes it computable | cut |
| A committed report file | Findings print and go in `--format json` for the PR body; `migrate --out` writes one on request | cut |

---

## 11. M18 obligations

| Obligation | How M19 meets it |
|---|---|
| Refusal registry and support matrix rows | Not applicable to config and import: no target writes a new shape. The support matrix (`tools/generate-support-matrix.mjs`) is unchanged; its config-key column reads the ownership table, which gains the `origin` field without changing a row |
| Diagnostics with `detail` | Every `Import/*` and the two `Migration/*` codes carry `detail` (files found, vendor doc URL); the message stays one user sentence (D149) |
| `--skip-unsupported` | Not applicable: import skips nothing silently; cannot-map items are findings |
| Shared field order | Non-Stainless imports render through `InitYamlEmitterService` in the bootstrap's key order; the Stainless import keeps the user's order (text edit) |
| Targets read only the SDK model (R56) | Stainlex-only key values reach targets through the M8 v2 seam; nothing in `packages/targets` imports `@stainlex/config` |
| Deterministic, offline output | No clock, randomness or network in detect, plan or render; a spec URL is read only with `--allow-remote-refs`, as today |
| Hosted-name guard | The new modeline names `stainlex.dev`; the written files never contain `stainless.com`, `stlmcp.com`, `pkg.stainless.com` or `stainless-sdks`; secrets and hosts appear only in checklist text the hosted-identifier constant already allows |

---

## 12. Evidence

Stainless shapes M19 relies on, each cited or marked UNCONFIRMED. Castiron output is not used.

| Shape | Source |
|---|---|
| Per-project `openapi.stainless.yml` | `test/reference/honcho-python-core-9be4f056/reference.json:6`, `test/reference/lumaai-python-6360134a/reference.json:6` |
| Config in a `stainless/` folder | `test/reference/tiger-data-docs-693632de/reference.json:396` (`stainless/stainless.yml`); chamelaion-api-docs `reference.json:71` (cited, not quoted: unlicensed) |
| Workspace file keys and locations | raw 08 §5 (`https://www.stainless.com/docs/reference/workspace/`, retrieved 2026-10-28); `adoption-input-pinning.constant.ts:7-10` |
| Stainless modeline URLs | raw 01 §1; compatibility mode §2; stainlex's own fixtures `test/fixtures/config/every-key/stainless.yml:1` reproduce it |
| `.stats.yml` `config_hash` used for pinning | `adoption-input-pinning.service.ts:116`; repo adoption §3 |
| Trusted publishers bind workflow file names | raw 08 §4 |
| Fern files and keys | private-gpt pin `test/reference/private-gpt-fern-a140cf5c/reference.json` (`fern/fern.config.json`, `fern/generators.yml`, `fern/docs.yml`); Fern docs as cited on from Fern |
| Speakeasy files and keys | mistral pin `test/reference/mistral-client-python-speakeasy-b53a00c8/reference.json` (`gen.yaml`, `gen.lock`, `workflow.yaml`, `workflow.lock`, `python-overlay.yaml`) |
| Mintlify `docs.json` | `test/reference/mintlify-guides-b7251429/reference.json` |
| Overlay 1.0 action shape | `https://spec.openapis.org/overlay/v1.0.0.html`, as cited by from Fern §3 (retrieved 2026-12-24) |

| U-row | Unconfirmed | Effect if wrong | Where handled |
|---|---|---|---|
| U-M19-1 | Whether Stainless's `config_hash` is the MD5 of the raw file bytes (stainlex writes it so, D24) | Rung 2 never matched a real export anyway; the pre-migration bytes read from git are compared the same way as today | §4.6; rung 4 (config repo history) still pins |
| U-M19-2 | Whether every Overlay 1.0 JSONPath (RFC 9535) target means the same under JSONPath-Plus (F5) | Some actions translate to a different node | Translator refuses filters and recursive descent it cannot prove equal: `Import/UntranslatableOverlay` |
| U-M19-3 | The pinned private-gpt files exclude `fern/openapi/openapi.json`, so no pinned spec carries `x-fern-*` | Fern annotation rules tested only on fixtures written from Fern's docs | Fixtures cite the Fern doc URL per extension |
| U-M19-4 | `mint.json` to `docs.json` field renames | A `mint.json` field read under the wrong name | Only `name` and `api` are read; both names in both files per from Mintlify §1 |
| U-M19-5 | The stainlex action's `uses:` coordinate | Workflows cannot be rewritten automatically | Checklist only (C9) |
| U-M19-6 | Whether SchemaStore accepts a catalog entry before the URL serves | Editors without the comment get no schema until it lands | The modeline works without SchemaStore |

---

## 13. Acceptance and proof

**Fixtures** (`test/fixtures/import/<source>/<case>/`, each with an expected `stainlex.yml`, workspace file,
and printed findings):

| Source | Cases |
|---|---|
| Stainless | `every-key` (copied from `test/fixtures/config/every-key`): modeline replaced, every other byte equal; `node-target`: rename applied; `per-project-one` (honcho shape); `per-project-two`; `workspace-dot-stainless`; `workspace-legacy`; `stainless-folder` (tiger-data shape, workspace repointed); `stainlex-with-old-workspace` (0.3.0 `init` user); `half-done` (resume) and `half-done-diverged` (Leftover Error); `dirty` and `untracked` (refused, then `--allow-dirty`: backups written, git moves); `not-git` (refused, then `--allow-dirty`: backups written, plain renames and deletes); `undo` (the printed undo command restores the pre-import tree byte for byte, with and without `--allow-dirty`); `pointer-warning` (`--config stainless.yml` builds with one `Migration/NotMigrated` Warning) |
| Fern | `private-gpt` from the pin (one Python target, `Import/Guessed` package name or `Import/MissingValue`, Notes for group and version, docs `Import/NotImported`); `annotations` (hand-written spec with `x-fern-sdk-group-name`, `x-fern-pagination`, `x-fern-ignore`, each rule cited); `fern-definition` (Fatal) |
| Speakeasy | `mistral` from the pin (three registry sources: `Import/SpecNotLocal` ×3; style keys `Import/NoEquivalent`); `mistral-exported` (sources replaced by a local spec: three APIs, `--api` per run, overlay as one transform with `Import/PartialMapping`); `annotations` (hand-written `x-speakeasy-*` incl. `extension-rewrite`) |
| Mintlify | `mintlify-guides` from the pin (no `api` block: `organization.name` only and a "needs a spec" finding); `api-block` (spec, overlays, examples) |
| ReadMe | `x-readme` (hand-written spec with `samples-languages`, imported by plain `init --spec`) |

**Proofs.**
1. **No build change for a Stainless user.** For every Stainless fixture with a spec (every conformance fixture and
   the real-config acceptance set), `stainlex build --config stainless.yml` before `init` and `stainlex build` by
   discovery after `init` write byte-identical SDK trees. One binary proves it, because an explicit pointer reads
   any name (§2.3). Run in task 1529 with the determinism compare.
2. **Idempotence.** `init` twice: the second run changes nothing and exits `0`; `init` after a simulated crash
   between write and retire finishes.
3. **Determinism.** Two runs on two machines produce identical bytes for `stainlex.yml`, the workspace file and
   the `init` JSON document (the determinism harness).
4. **Discovery.** Unit tables for the five rules, the historical fallback (a `diff` across the migration commit
   reports no break), the leftover Error, and the explicit-pointer case.
5. **Key registration.** A fake key set in a spec registers a key, appears in `stainlex schema` at its path, is
   honoured, and the generator and `verify-wiki.py` fail on a duplicate with a Stainless key.
6. **Schema.** `apps/cli/schema/stainlex.json` equals `stainlex schema` output; it validates every fixture config.
7. **Toolchain.** `pnpm build`, `pnpm lint:check`, the affected unit suites, `pnpm harness` (ownership `--check`),
   and `python tools/verify-wiki.py`.

**Done and verified** means every row above passes on the M19 integration branch, the M18 golden and parity suites
pass unchanged (except fixtures task 1528 renames, with no output change), and the self-review (task 1532) traces
each of D180–D189 to the code and test that implements it.

---

## 14. Risks

| Risk | Mitigation |
|---|---|
| Unpinned CI breaks on upgrade | `feat!` minor release cut right after the integration merge; the Fatal names `init` and the `--config` escape; the quickstarts move to a pinned `@stainlex/cli@<version>` (task 1530) |
| The Fatal ships before `init` imports | 1501 depends on 1522 and 1523; the integration branch merges to `develop` only after 1530 |
| A teammate's old branch reintroduces `stainless.yml` | `Migration/LeftoverStainlessFile` is an Error, so edits on it are never silently ignored |
| Fixture churn (124 `stainless.yml` files, 170 spec files) | Explicit pointers read any name, so only discovery-reliant tests change (tasks 1527, 1528) |
| Foreign annotations added to the spec after import are not read | `Import/ForeignAnnotationsUnread` Note in `build`; `migrate --from <source>` previews the mapping |
| `diff` across the migration commit | Historical-revision fallback (§2.2), tested |
| SchemaStore or website lag | The modeline and the npm copy work on their own |

---

## 15. Names to confirm (suggest-and-confirm)

| Name | Proposed | Alternative |
|---|---|---|
| Pick a source | `--from <source>` | `--source <source>` |
| Pick an API | `--api <name>` | `--spec-name <name>` |
| Override the safety rule | `--force` (Tailwind) | `--allow-dirty` (cargo, ng) |
| Not-migrated Fatal | `Migration/NotMigrated` | `Config/StainlessConfigFound` |
| Leftover Error | `Migration/LeftoverStainlessFile` | `Migration/StainlessFileIgnored` |
| Diagnostic family | `Import/*` | `Migration/Import*` |
| Port | `IConfigImporter` | `IMigrationSource` |
| Schema URL | `https://stainlex.dev/schema/stainlex.json` | `https://stainlex.dev/stainlex.schema.json` |
| Composed schema constant | `stainlexConfigSchema` | `configSchema` |
| Key set | `IStainlexKeySet` / `stainlexKeySets` | `IFeatureConfigKeys` / `featureConfigKeys` |
