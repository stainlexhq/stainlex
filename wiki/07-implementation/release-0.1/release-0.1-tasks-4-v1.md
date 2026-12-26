---
title: Release 0.1 tasks 4 (v1): the website lane (1160-1164), the launch runbook (1170-1180), acceptance coverage
version: 1
status: draft awaiting the maintainer's rulings on the open decisions (2026-12-13)
milestone: release 0.1
---

# Release 0.1 tasks 4

The website lane, the R8 launch runbook and the acceptance coverage table of the
[release 0.1 plan](release-0.1-plan-v1.md). The global constraints, the review focus and the decisions are on
[tasks 1](release-0.1-tasks-v1.md); R2 to R4 are on [tasks 2](release-0.1-tasks-2-v1.md), R5 to R7 on
[tasks 3](release-0.1-tasks-3-v1.md).

## Website lane (1160-1164)

In `C:/AtoaWorkspace/stainlex/website`, on a branch from its `origin/main`; its own conventions, `pnpm test` (vitest
over `data/*.test.ts`) and `pnpm generate`. Merged and deployed only at R8 1179, after 0.1.2 is on npm.

### Task 1160: install copy from npm (M)
- **Files.** `config/site.ts` (one `INSTALL_COMMAND`, `npm i -g @stainlex/cli`, replacing the three
  `INSTALL_FROM_SOURCE` constants of `data/docs.ts`, `data/growth.ts` and `data/migration.ts`); every "not on npm"
  line: `app/components/growth/GrowthCta.vue`, `app/pages/docs/index.vue`,
  `app/pages/generate-[lang]-sdk-from-openapi.vue`, `app/pages/migrate-from-stainless.vue`,
  `app/pages/stainless-alternative.vue` (its FAQ), `app/pages/best-sdk-generator.vue`, `app/pages/pricing.vue`;
  `content/blog/migrate-stainless-sdk-adopt-walkthrough.md` and `stainless-shut-down-migration-options.md` (the `git
  clone` steps).
- **Tests.** `data/install-copy.test.ts`: `it('says "not on npm" nowhere in app, content or data')`; `it('declares
  the install command once')`.
- **Commit:** `feat(site): install stainlex from npm (R6)`. **Depends on:** —.

### Task 1161: the six open-source logos (R-14) (M)
- **Do.** For Hurl, Gatus, Step CI, openstatus, OpenAPI Generator and Hey API: find the logo in the project's own
  repository, read that repository's licence and any trademark or logo note, and use the file only if they cover it;
  otherwise the tool keeps its name alone and the reason is recorded.
- **Files.** `public/logos/<tool>.svg` (unchanged files); `types/ui.ts` (`TechLogoId` gains the six);
  `data/tech-logos.ts` (`ITechLogoImage` entries and their sources in the header); `data/monitor-competitors.ts`
  (`logo` on `gatus`, `step-ci`, `hurl`, `openstatus`); `data/competitors.ts` (`openapi-generator`, `hey-api`;
  `cloudflare-forge` keeps `logo: 'cloudflare'`); `THIRD_PARTY_NOTICES.md` (one section per logo: source URL and
  commit, licence, retrieval date).
- **Tests.** `it('gives every compared open-source tool a logo or a recorded reason')`; `it('records a notice for
  every repo-hosted logo')`; `it('keeps the Cloudflare company logo on Cloudflare Forge')`.
- **Commit:** `feat(compare): the open-source tools' own logos (R6)`. **Depends on:** —.

### Task 1162: the run log from a real run (R-14) (S)
- **Files.** `data/monitor-run-example.ts`, `content/blog/api-schema-drift.md` (each quoted CLI, explain, JUnit and
  JSON line regenerated from a run of the fixed CLI; how it was produced in the file's header comment).
- **Tests.** `it('quotes no "expected matchesSchema" line')`.
- **Commit:** `fix(site): the run log from a real run of the fixed CLI (R6)`. **Depends on:** 1150.

### Task 1163: pinned workflow examples (S)
- **Files.** `config/site.ts` (`STAINLEX_VERSION = '0.1.2'`, the one copy); `data/monitor-solutions/gitlab-ci.ts`,
  `github-actions.ts` and `content/docs/stainlex-monitor.md` (the workflow examples as `monitor init` writes them, with
  `npx --yes @stainlex/cli@${STAINLEX_VERSION}`); the quick start keeps unpinned `npx @stainlex/cli` (R6.2).
- **Tests.** `it('pins the CLI version in every workflow example')` (`data/monitor-solutions/monitor-solutions.test.ts`).
- **Commit:** `feat(site): workflow examples pin the released CLI (R6)`. **Depends on:** —.

### Task 1164: the Runscope claims at launch (S)
- **Files.** `data/monitor-competitors.ts` (stainlex's `runscopeImport` cell, true once 0.1.2 includes the
  importer); the import figure only if re-measured on the released CLI, with the date; `docs/launch-checklist.md` (the
  "Blog post M1 gate" and "Runscope import figure" items ticked with the run); `content/blog/runscope.md` in the deploy.
- **Tests.** The existing `monitor-competitors.test.ts`; `it('dates the import figure to a released-CLI run')`.
- **Commit:** `feat(site): lift the Runscope gate for the released importer (R6)`. **Depends on:** R8 1177 (0.1.2 verified on npm).

## R8. Launch runbook (maintainer, with the controller)

- [ ] **1170 Pre-flight.** 1156 green and the release branch merged to `main`; R0.1's search result recorded (D140);
  the names ruled (1154); R0.6's `npm-first-publish` Environment exists; the website lane's PR open, not merged.
- [ ] **1171 Public.** Make `stainlexhq/stainlex` public; enable private vulnerability reporting (D-16); check the
  manifest's `repository` (exact case) and the README links resolve.
  - Create a tag ruleset on `v*`: only the release flow (release-please) may create a matching tag, and no one may
    move (update or force-push) or delete one, so `release.yml`'s plain-tag check stands for a tag nobody can retarget.
> **Ruling 2026-12-15: the first npm version is 0.1.2.** `v0.1.0`'s release gate failed (verify-wiki rejected the new
> `CHANGELOG.md`); `v0.1.1` added that fix and two real CodeQL findings, and its release run passed the gate, the
> pack and the npm dry run, but trivy failed the image on three CRITICAL CVEs (`crypto-js` 3.1.2 in the script
> sandbox, `cross-spawn` 7.0.6). 0.1.2 moves the sandbox to crypto-js 4.2.0 with 3.1.2's PBKDF2 defaults (Runscope
> compatibility; `CryptoJS.algo.PBKDF2.create()` keeps 4.2.0's) and forces cross-spawn 7.1.0. A release tag can't
> move, so `v0.1.0` and `v0.1.1` stay tags that were never published. Steps 1172–1177 below name 0.1.2.

- [ ] **1172 The release PR.** Merge the release-please PR for `0.1.2`: it bumps `stainlexVersion`, `version.txt` and
  the manifest, writes `CHANGELOG.md`, creates the plain tag `v0.1.2` (`force-tag-creation`) and a **draft** Release
  (R-15). Nothing is public yet.
- [ ] **1173 Dry run and image rehearsal, the R5 check.** Run `release.yml` on `v0.1.2` with `version: 0.1.2`,
  `dry-run: true` and `rehearse: true` (the `version` job refuses `rehearse` with `dry-run` unticked). One run covers
  both checks (ruling 2026-12-14: it was two runs, 1173 and 1173b, each behind a full CI gate):
  - the npm and github-release jobs take their dry-run paths: `npm publish --dry-run`, the draft Release checked,
    nothing uploaded or un-drafted. The npm job asks for the `npm-first-publish` Environment approval; approve it
    (no token exists yet, and a dry run publishes nothing);
  - the image job pushes, checks the layers, signs and verifies against
    `ghcr.io/stainlexhq/stainlex-monitor-rehearsal`, tag `rehearsal-<run id>`. The signing leaves a permanent
    public Rekor transparency-log entry for the rehearsal digest; that is expected and cannot be removed.
  Every job passes, and nothing reaches npm, the real image repository or the Release. Then delete the
  `stainlex-monitor-rehearsal` package on GitHub: Packages → Package settings → Delete.
- [ ] **1174 First publish (R-19).** On npmjs.com create a granular token: scope the `@stainlex` org, read and write,
  **"Bypass two-factor authentication" on**, expiry 1 day (raw 13 (b); if the form cannot scope the org, stop and
  ask). Add it as `NPM_TOKEN` to the `npm-first-publish` Environment only. Run `release.yml` on `v0.1.2` with
  `dry-run: false` and approve the Environment when asked. The npm job publishes the build job's tarball with
  provenance; the image job pushes and signs; the github-release job attaches the assets and un-drafts the Release
  last. If a later job fails, use "Re-run failed jobs", which reuses the same build artefact, so npm and the image hold
  the same bytes (`SHA256SUMS` against `npm view @stainlex/cli@0.1.2 dist.integrity` otherwise).
- [ ] **1175 Revoke and hand over.** As soon as the npm job is green: delete `NPM_TOKEN` from the Environment and
  revoke the token on npmjs.com. Then `@stainlex/cli` → Settings → Trusted publisher: GitHub Actions,
  `stainlexhq/stainlex`, workflow `release.yml`, environment `npm-first-publish`, with publish permission granted
  if raw 13 (a) says it is explicit; set publishing access to "Require 2FA and disallow tokens".
- [ ] **1176 The image goes public (R-17).** Right after the first push, the same day as 1171: the
  `stainlex-monitor` package on GitHub → Package settings → Change visibility → Public (irreversible); link it to the
  repository.
- [ ] **1177 Verify.** `npx @stainlex/cli --version` prints `0.1.2` on Windows, macOS (by hand, R-11) and Linux;
  `npx @stainlex/cli monitor setup` then a scripted check; an anonymous `docker pull` and `docker run
  ghcr.io/stainlexhq/stainlex-monitor:0.1.2`, which becomes healthy; `npm audit signatures` in a scratch project
  shows provenance; `cosign verify` with raw 13's identity; `sha256sum -c SHA256SUMS` against the Release.
  - `npm view @stainlex/cli@0.1.2 _hasShrinkwrap` prints `true`: npm honours the published shrinkwrap only then.
- [ ] **1178 Activate trusted publishing (R-20).** If raw 13 (a) confirms a trusted publisher lapses without a
  successful OIDC publish within about 2 days (or leaves it unconfirmed), land a small fix and merge release-please's
  `0.1.3` PR inside that window, then run `release.yml` for `v0.1.3`: the npm job publishes through OIDC with no
  token. Check `npm view @stainlex/cli@0.1.3` shows its provenance. If raw 13 rules the lapse out, skip this step.
- [ ] **1179 Website.** Run 1164, merge the website lane, apply any pending D1 migration (`npx wrangler d1 migrations
  apply stainlex-waitlist --remote`), deploy, and check the install pages.
- [ ] **1180 Record.** `release-as` was removed from `release-please-config.json` with 0.1.1 (R-16); add a D-entry that 0.1.2 is released, closing task 992; dated notes on F42 and F48.

---

## After 0.1.3: the branch model and the lean release (2026-12-15, D141)

Steps 1170-1180 above are the history of 0.1 and stay as written. From 0.1.3 on, releases follow
[D141](../../06-decisions/decision-log-phase-3.md); `release.yml` no longer runs the full CI.

1. **Develop.** Feature and fix branches open PRs into `develop`; `CI` must pass.
2. **Freeze.** When `develop` holds what the release should, cut the branch: `git switch -c release/x.y develop`, then
   push it. CI runs on every push to `release/**`. Only fixes go to the release branch from here; the next
   features keep landing on `develop`.
3. **PR to main.** Open a PR from `release/x.y` into `main`. It needs `CI` and `Source branch` green.
4. **Release PR.** The merge makes release-please open (or update) the `chore(main): release x.y.z` PR on `main`.
   Merge it: release-please creates the plain tag `vx.y.z` and its draft Release.
5. **Publish.** The tag push starts `release.yml`, a real release: `version` checks the tag and `stainlexVersion`;
   `build` packs once; `npm` waits for the `npm-first-publish` Environment's reviewer, then publishes through OIDC with
   provenance; `image` builds, scans, pushes and signs; `github-release` attaches the assets and un-drafts last.
6. **Back-merge (automatic).** Each push to `main` makes `back-merge.yml` open a `main` -> `develop` PR when `main`
   has commits `develop` lacks (one open at a time) and dispatch `CI` on it. Merge it with a merge commit so the
   version bump and `CHANGELOG.md` reach `develop`. A conflict is resolved by a person on that PR.
7. **Hotfix.** Branch `hotfix/<name>` from `main`, open a PR into `main`, then go to step 4. The back-merge PR of
   step 6 brings it into `develop` automatically; merge it into any open `release/*` branch by hand.

**Before step 2, on every minor release (M20 task 1561, 2026-12-26): bump the docs site's packages.** The versions a
generated docs site installs are pinned in one place, `docsSiteDependencies`
(`packages/targets/docs/src/constants/docs-site-dependencies.constant.ts`). On `develop`, move Starlight to its latest minor
that is at least seven days old, and Astro and the other packages to versions that fit it. Then regenerate
`tools/seeds/docs-site-pnpm-lock.yaml` as that file's comment says, raise `minimumStarlightVersion` in
`runtime/lib/preconditions.ts` to match, and run the docs e2e specs (`m20-docs-*`). Users see the new versions as
`Docs/DependencyOutdated`.

A dry run or a rehearsal is still `gh workflow run Release --ref v<version> -f version=<version>` on an existing tag,
with `dry-run` ticked (and `rehearse` for the image rehearsal).

---

## Acceptance coverage

| Roadmap stage, check or decision | Tasks |
|---|---|
| R0 prerequisites (name, public repo, npm org, GHCR, the Environment) | R0.1-R0.6, 1171 |
| R1.1 the bundle; R1.2 assets (D-1); R1.3 writable state | 1103, 1104; 1102 |
| R1.4 one version source | 1101, 1145 |
| R1.5 pinned runtime dependencies (D-3, D-4); Prism spike | 1104, 1105; 1100, 1106 |
| R1.6 package metadata (D-2); R1.7 npm README | 1105; 1108, 1115 |
| R1 check: `npm pack` under budget, no src/specs/cache/secrets; `npm publish --dry-run` | 1107 |
| R2 setup: pinned data, platforms, libraries, every hash, cache, overrides, hints, P8 | 1110-1115 |
| R2 check: clean machine setup + scripted check; tampered download | 1123, 1114, 1115 |
| R3.1-R3.5 the tarball spec; Windows and Linux; byte-identity | 1120-1123 |
| R4.1-R4.5 image stages, runtime settings, amd64, templates, tags | 1132, 1133, 1143 |
| R4 check: builds from tarball, scripted check offline, non-root, under 600 MB, no critical CVE | 1132, 1134, 1143 |
| R5.1-R5.5 gate, build, npm, image, release; changelog | 1141-1145 |
| R5 check: the dry run on the public repo publishes nothing | 1173 (with 1141-1144's `dry-run` paths, and the rehearsal of the image push and signing) |
| R6.1 repo docs; R6.2 website; R6.3 names | 1151, 1152; 1160-1164; 1153, 1154 |
| R6.4 the CLI fix; R6.5 the logos | 1150, 1162; 1161 |
| R7 provenance, SBOM, cosign, `SHA256SUMS`, `SECURITY.md`, tarball guard and secret scan | 1142, 1143, 1144, 1155, 1107 |
| R8 launch steps 1-7 | 1170-1180 |
| R-1 one bundled package | 1103-1107 |
| R-2 `monitor setup`, image preinstalled | 1110-1116, 1132 |
| R-3 `0.1.0` on `latest` | 1145, 1172 |
| R-4 GHCR image name | 1133, 1143 |
| R-5 no obfuscation (readable bundle; trust from R7) | 1104 (no minify), R7 row |
| R-6 npm orgs | R0.3 |
| R-7 the name final, trademark search | R0.1, 1170 |
| R-8 Prism bundled or the guard | 1100, 1106 |
| R-9 release-please and `CHANGELOG.md` | 1145, 1172 |
| R-10 supply-chain signing | 1142, 1143, 1144, 1174 |
| R-11 Linux CI, Windows pre-push, macOS by hand | 1123, 1156, 1177 |
| R-12 amd64 only | 1132, 1143 |
| R-13 healthcheck on freshness | 1130, 1131, 1132 |
| R-14 the `matchesSchema` line; the six logos, Cloudflare kept | 1150, 1162; 1161 |
| R-15 draft Release first, plain `v` tag, un-drafted last | 1145, 1144, 1172, 1174 |
| R-16 `feat` → minor, `fix` → patch; `release-as` removed after 0.1.0 | 1145, 1180 |
| R-17 the GHCR image public at launch | 1176, 1177 |
| R-18 full frozen `deno.lock`; `DENO_NO_UPDATE_CHECK=1` | 1110, 1111, 1114, 1120 |
| R-19 the locked-down one-time first-publish token | R0.6, 1142, 1174, 1175 |
| R-20 the trusted-publisher window confirmed first | 1140, 1178 |
| R-21 `monitor setup --platform linux-x64` | 1116, 1123 |

**Consistency.** No "TBD". Every tool behaviour a brief relies on cites raw 13 or the builder check's verified
sources, or is UNCONFIRMED in its file with a fallback. A ruling against an open D-recommendation changes the named
briefs before dispatch: D-1 1103-1104; D-2 1104-1107; D-3 and D-4 1104-1105; D-5 1101, 1145; D-6 1102, 1113; D-7
1114, 1123; D-9 1130-1132; D-10 1107; D-11 1132-1133; D-12 1150; D-14 1110, 1140; D-16 1155; D-17 1107. D-8, D-13
and D-15 are ruled (R-21, R-19 and R-20, R-15).
