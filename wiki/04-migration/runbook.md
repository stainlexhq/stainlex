---
title: Migration runbook — one customer, export to first release
sources:
  - ../99-method/raw/08-migration-research.md
  - ../99-method/raw/03-platform-and-workflow.md
---

# Migration runbook — one customer, export to first release

Stainlex is an open-source SDK generator with the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This runbook is the checklist for moving **one** Stainless customer
onto stainlex, from export to the first stainlex release. Work through it in order. Each step has a
**Verify** check, and a step is done only when its check passes. The reasons behind each step are on the
pages it links to: [overview](overview.md), [compatibility mode](compatibility-mode.md),
[repo adoption](repo-adoption.md), [output parity](output-parity.md) and
[publishing handover](publishing-handover.md).

**Terms used below:**

- **G0** is the last Stainless commit on `generated`.
- **N0** is the integrated tip (`next`) before adoption.
- **S** and **C** are the spec and config that produced G0.

The commands are `stainlex migrate`, `stainlex build`, `stainlex adopt`, `stainlex preview` and
`stainlex release` ([F42](../02-spec/f42-stainlex-cli.md)).

---

## A. Export (while Stainless access lasts)

**1. Export the config.** Export `stainless.yml` with its history (X1), and every Studio branch's config
and spec (X4).
*Verify:* the exported `main` config matches what Studio shows, and the number of exported branches
matches the Studio branch menu.

**2. Export the specs.** For each target's last successful build, export the input spec (X2), the
transformed spec (X3), and the build record: config commit, `generated` SHA, diagnostics (X5).
*Verify:* each recorded `generated` SHA exists in the production repo as the tip of `generated` (G0).

**3. Mirror every staging repo.** Clone each project repo in `stainless-sdks` with `git clone --mirror`
(X6).
*Verify:* each mirror's `generated` and `main`/`next` tips match the Stainless UI. Fetching the mirror
afterwards reports nothing new.

**4. Clear open merge-conflict PRs.** Resolve them in Stainless, or export both conflict branches (X7).
*Verify:* `git cherry next generated` in each production repo lists no commit marked `+`.

**5. Inventory secrets and hosted settings.** Record secret names for every production repo and the API
repo, the npm and PyPI trusted-publisher entries, the release environment, the spec-sync URL, the hosted
MCP URL and the pinned generator version (X9, X11).
*Verify:* every publish workflow in every repo references only secrets and variables on the list.

**6. Fork the docs project.** Fork the Astro repo into the customer's org (X10).
*Verify:* the fork builds locally.

**7. Snapshot the public surface.** Download the last released package artefacts, and save `api.md` and
the test directories at the release tag (X12).
*Verify:* the snapshot's version equals `.release-please-manifest.json` on `main`.

---

## B. Config (no repo is touched)

**8. Run `stainlex migrate`** in the directory holding the exported config and spec.
*Verify:* the report's discovery line names the intended files, and its effective editions match the
editions that Stainless used ([compatibility mode §3](compatibility-mode.md)).

**9. Resolve every Error and Fatal, and settle every undocumented key.**
- **`Config/UndocumentedKey`** (Warning): settle each one with the parity comparison in step 11, then
  either suppress it with a `reason` or report it for ownership.
- **`Config/NotYetHonoured`** (Warning) for a target not yet shipped: that target is skipped. Keep
  publishing its existing Stainless-generated output until its phase ships.

*Verify:* `stainlex migrate` exits 0. Every entry in `diagnostics.ignored` added during migration carries
a `reason`.

---

## C. Dry-run parity (scratch checkout)

**10. Build at the frozen inputs.** Run `stainlex build` with S and C in a scratch clone, for each enabled
target.
*Verify:* the build passes its own format, lint and test stages. `configured_endpoints` equals the value
in G0's `.stats.yml`. Where `.stats.yml` has hashes, the report states which candidate matched
([repo adoption §3](repo-adoption.md)).

**11. Run the three parity checks** against G0 and against the release snapshot: compile the old tests,
diff the surface, and compare wire recordings ([output parity](output-parity.md)).
*Verify:* zero compile failures, zero test failures, no breaking surface item, and equal wire recordings.
Fix failures in the order given in [output parity §7](output-parity.md), then repeat steps 10 and 11.

---

## D. Freeze Stainless and adopt

**12. Release or close the open release PR.** Preferably merge and publish it through the existing
pipeline ([repo adoption §5](repo-adoption.md)).
*Verify:* the registry shows the manifest version, and no release PR older than 60 days remains open.

**13. Freeze Stainless.** Switch off spec sync and the Stainless Action (removing
`stainless-push.yml` / `upload-openapi-spec-action` workflows), then remove the Stainless GitHub App's
access to each SDK repo ([publishing handover §2](publishing-handover.md)). Note the freeze time.
*Verify:* the org's installed apps no longer grant Stainless access to these repos, and no
`stainless-app[bot]` commit appears after the freeze time.

**14. Install the customer's codegen bot.** Create and install a GitHub App owned by the customer, and
store its key as a CI secret.
*Verify:* a token minted in CI can push to a scratch branch and open a draft PR.

**15. Run `stainlex adopt`** on each production repo, at S and C, with the pinned stainlex version.
*Verify:* the adoption report shows:

- every precondition passed;
- the generator drift classified, with **zero public-surface hunks**;
- one adoption commit on `generated` whose parent is G0;
- the integrated branch advanced by exactly the drift.

*Added 2026-11-28:* today the command is `stainlex adopt <repo> --frozen-at <time> --spec <spec> --config <config>`
(`--frozen-at` is an ISO 8601 time such as `2026-11-13T09:00:00Z`; `--spec` and `--config` go together).
The report's **Hosted services** section marks H5 *verified* only when the publish workflow file names under
`.github/workflows/` (`publish-npm.yml`, `publish-pypi.yml`) are the same before and after adoption, and
*failed* when one is renamed or gone. Names for other registries are UNCONFIRMED. H12 is marked *verified* only
when `detect-breaking-changes.yml` is already in the repository; otherwise it stays *manual* (UNCONFIRMED). H1
and H8 to H11 are always *manual*: adopt checks none of them.

*Note (2026-12-04, task 628-W):* the adoption report is wired into the command. `stainlex adopt` runs every
step: it prints the report as Markdown, or with `--format json` as a document with `schemaVersion`
(`stainlex schema --result` publishes its schema). Add `--bot-identity '<name> <email>'` (the codegen bot of
step 14) to commit the adoption commit G1 and integrate the drift; without it the run stops after classifying
the drift. Add `--push` to push G1 to `generated` and N1 to `stainlex/adopt`, and to open the adoption PR on
GitHub at the target's `production_repo`, with the token in `GITHUB_TOKEN` (`GITHUB_API_URL` for another API
host). If the forge fails after the push, or the adoption conflict review of step 16 has merged, run
`stainlex adopt <repo> --resume --push` from the same directory. `stainlex adopt <repo> --rollback` undoes the
adoption (M7 appendix §C). UNCONFIRMED, stainlex's own choices: the three flags' names, GitHub as the only
forge, and reading open release PRs only under `--push`.

**16. Review the adoption conflict PR, if one was opened.** Resolve it once, keeping the customer's
intent.
*Verify:* after the merge, the interdiff between `diff(G0, N0)` and `diff(G1, N1)`, excluding
release-managed paths, is empty apart from the resolved hunks ([repo adoption §4](repo-adoption.md)).

**17. Re-run parity on the adopted repo.** Compare N1 with the release snapshot.
*Verify:* same pass condition as step 11.

---

## E. Publishing handover

**18. Re-check the registry trust.** Confirm each trusted publisher still names this repo, the same
workflow file name, and an environment equal to `codeflow.release_environment`. Confirm each token
secret is still present.
*Verify:* `bin/check-release-environment` passes on a draft release PR.

*Added 2026-11-28:* the adoption report's H5 row covers the workflow file name only. The environment and the
token secrets are not read, so check them by hand as above. Check by hand, too, that the Stainless GitHub App
is gone from the repository's installed apps and from every bypass list (H1): `stainlex adopt` cannot see it.

**19. Replace spec sync with stainlex CI.** Add the stainlex CI action to the API repo for previews and
integration. If the spec lives only at a URL, add a scheduled poll instead
([publishing handover §4](publishing-handover.md)).
*Verify:* a no-op spec PR gets a preview comment with an empty SDK diff and installable artefacts.

If an agent's client starts `stl mcp`, replace that entry with the pinned `npx` line of [`stainlex mcp`](../../docs/cli/commands/mcp.md).
Its tools are the stainlex commands, not the hosted API, so there is nothing to import ([F47](../02-spec/f47-stainlex-mcp.md)).

**20. Make tests independent of Stainless hosts.** Commit the spec into each SDK repo, and confirm that
`scripts/mock` reads it locally.
*Verify:* `./scripts/test` passes with networking to Stainless hosts blocked.

**21. Move the docs and MCP hosting.** Deploy the forked docs site and move the domain. Deploy the MCP
Docker image or Worker, and announce the new MCP URL.
*Verify:* the docs site's API reference lists every method in `api.md`, and an MCP client completes one
call against the new endpoint.

---

## F. First release and retirement

**22. Pull the current spec.** Only now point stainlex at the customer's latest spec. The resulting
commit on `generated` contains API change only.
*Verify:* the diff from the adoption commit to this commit contains no hunk from the drift class list.

**23. Cut the first stainlex release** with `stainlex release`, by merging the release PR.
*Verify:* the proposed version is a patch or minor above the manifest version; the breaking-change check
on the release PR is green; every registry shows the new version, published by the customer's workflow.

**24. Retire Stainless.**
- Archive and delete `codegen/*`, `integrated/*` and the merge-conflict branches under
  `archive/stainless/…`.
- Delete `STAINLESS_API_KEY` and any Stainless OIDC trust.
- Remove the Stainless App from bypass lists.

*Verify:* a repository-wide search for `stainless-app`, `STAINLESS_API_KEY`, `pkg.stainless.com`,
`stldocs.app`, `stlmcp.com` and `stainless-sdk-openapi-specs` finds only history, `CHANGELOG.md` and
deliberately kept names, such as the `X-Stainless-*` headers ([output parity §1](output-parity.md)).

**25. Close out.** Record the migration report, the adoption reports and the parity results with the
release.
*Verify:* all five success conditions in the [overview](overview.md) hold for every adopted repo.
