---
title: F50 status page plan, tasks 3 (v1) — publishing, and writing without the admin (M23, 1735–1743)
version: 1
status: draft 2026-12-28, awaiting the user
milestone: M23
---

# F50 status page plan, tasks 3

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The plan's rules (§5), gates (§6) and rulings
X-1 to X-11 (§8) apply to every task. Paths: **`S/`** is `packages/status/src/`, **`V/`** `packages/status-server/src/`,
**`N/`** `packages/status-runners/src/`, **`M/`** `packages/monitor/src/`, **`R/`** `packages/monitor-runners/src/`,
**`C/`** `apps/cli/src/`. A bare file name is in the folder of the one before it. A spec sits beside its file.

## M23, continued — publishing, and writing without the admin (1735–1743)

### Task 1735: one publishing pass (M)
- **Goal.** A pass that can be stopped anywhere and run again.
- **Files.** Create `S/services/publish-pass.service.ts`, `publish-plan.service.ts`, `publish-manifest.service.ts`,
  `S/interfaces/i-publish-manifest.ts`, `i-live-document.ts`.
- **Depends on.** 1731, 1733.
- **Build.** Steps 1, 3 to 5 and 7 of [part 1 §5.1][d1], with the documents of [appendix §F][a1]. Step 6 comes with
  1736, step 2 with 1742.
- **Failing tests first.** `it('ends with the same files after a stop at every write')`; `it('writes the front page last
  and live.json after the commit')`; `it('writes only live.json when nothing changed')`; `it('keeps the last good page
  when the store refuses a write')`, with `PublishFailed`.
- **Done when.** The stop test covers every write by counting them, not by a list.
- **Risk.** High: this is what readers see. The stop test runs on each target.

### Task 1736: two writers, deletes and the hourly sweep (M)
- **Goal.** Nobody undoes another, and nothing old stays.
- **Files.** Create `S/services/publish-contention.service.ts`, `publish-delete.service.ts`, `store-sweep.service.ts`.
- **Depends on.** 1725, 1734, 1735.
- **Build.** The rest of [part 1 §5.1][d1]: a refused commit, five rounds, step 6, the hourly list, old pages copied by
  the CLI.
- **Failing tests first.** `it('ends right for two publishers in every order of their writes')`; `it('alerts after five
  rounds with PublishContended')`; `it('removes a deleted incident from every file in one pass')`, stopped at every
  delete too; `it('puts a foreign change back and reports ForeignFile')`; `it('never deletes from emergency/ in a
  sweep')`; `it('starts from a clean base when another writer died halfway')`.
- **Done when.** All orders are generated, none is picked by hand.
- **Risk.** High. The number of orders must stay small enough for CI: use a small page, not fewer orders.

### Task 1737: the page's script (M)
- **Goal.** An open page catches up by itself, and says so when it cannot.
- **Files.** Create `S/browser/page-script.ts`, `S/services/page-script.service.ts`; change `eslint.config.mjs` (browser
  globals for that folder), `packages/status/package.json` (build step), `tools/check-file-placement.mjs`.
- **Depends on.** 1735.
- **Build.** [Part 1 §5.2][d1], and the window rule at the end of [part 2 §8.2][d2]. No library.
- **Failing tests first.** `it('ends on the new page behind a CDN that is 30 seconds late')`; `it('says the page may be
  out of date after ten minutes')`; `it('says so after three failed reads')`; `it('says updated by hand when the CLI
  wrote last')`; `it('marks a window that has begun')`; `it('announces a change politely')`.
- **Done when.** The script runs under the page's own content policy and the page still works without it.
- **Risk.** The tests need a real browser; own spec file, one worker.

### Task 1738: writing without the admin (M)
- **Goal.** Anyone with the store's key can put an incident on the page.
- **Files.** Create `S/interfaces/i-emergency-file.ts`, `S/enums/emergency-action.enum.ts`,
  `S/schemas/emergency-file.schema.ts`, `S/services/emergency-file.service.ts`, `emergency-merge.service.ts`,
  `emergency-publish.service.ts`.
- **Depends on.** 1726, 1736.
- **Build.** [Part 1 §5.4][d1] and the action table of [appendix §F][a1]. The page is the live model plus every
  emergency file it lacks.
- **Failing tests first.** `it('shows both incidents when two laptops write at once')`, in every order; `it('refuses a
  private field by name with EmergencyFieldRefused')`; `it('puts a late file in its place by time')`; `it('gives the
  update the same id the admin will give it')`; `it('stops at a newer model and prints the npx line')`, with
  `ModelTooNew`; `it('writes nothing public in a drill')`.
- **Done when.** The code path imports nothing from `status-server`.
- **Risk.** High. A wrong merge is found only in an outage.

### Task 1739: `status.yml` (M)
- **Goal.** The host's file is checked, and a fault in one part switches off that part only.
- **Files.** Create `S/schemas/status-config.schema.ts`, `S/interfaces/i-status-config.ts` with its parts,
  `S/services/status-config.service.ts`, `status-config-parts.service.ts`, `C/services/status-command.service.ts`,
  `status-schema-command.service.ts`, `docs/cli/commands/status.md`, `status-schema.md`; change
  `C/constants/cli-command-groups.constant.ts` and its golden.
- **Depends on.** 1720, 1721.
- **Build.** [Appendix §B][a1], less the keys of 1785. The file holds no store key; the variables are 1732's (X-1).
- **Failing tests first.** `it('names the line and key of an unknown setting')`, with `ConfigInvalid`; `it('refuses a
  literal secret')`, with `LiteralSecret`; `it('switches off only the part whose secret is missing')`, with
  `SecretMissing`; `it('reads publishTo alone from a file that is wrong elsewhere')`; `it('refuses a page and an admin
  on one host with HostsNotSeparate')`; `it('refuses a backup inside the public store')`; `it('refuses a monitor history
  inside the public store')`.
- **Done when.** `status schema` prints the schema the loader uses.
- **Risk.** Low.

### Task 1740: `status publish` and `status preview` (S)
- **Goal.** Publish or draw a page from a database file.
- **Files.** Create `C/services/status-publish-command.service.ts`, `status-preview-command.service.ts`,
  `docs/cli/commands/status-publish.md`, `status-preview.md`; change `C/constants/cli-command-groups.constant.ts` and
  its golden, `packages/core/src/status.wiring.ts`.
- **Depends on.** 1736, 1739.
- **Build.** Two rows of [appendix §C][a1]. `--to` takes the page's variables for the new store and copies old pages
  from the public address ([appendix §B][a1]).
- **Failing tests first.** `it('writes the whole page to a folder and publishes nothing')`; `it('publishes to another
  store and copies the old pages')`; `it('gives the number of old pages it could not copy')`, with `OldPagesMissing`.
- **Done when.** Both take `--format json`, and `publish` takes `--dry-run`.
- **Risk.** Low.

### Task 1741: the commands with `--without-admin` (M)
- **Goal.** The everyday commands work with only the store's key.
- **Files.** Create `C/services/status-incident-command.service.ts`, `status-downtime-command.service.ts`,
  `status-component-command.service.ts`, `status-emergency.service.ts` and one page for each command under
  `docs/cli/commands/`.
- **Depends on.** 1727, 1738, 1740.
- **Build.** The rows marked S in [appendix §C][a1], in their `--without-admin` form, with `--drill` and `--store`.
  Without the flag they need 1762.
- **Failing tests first.** `it('opens an incident with every other secret unset')`; `it('prints the time in three zones
  before it answers')`; `it('finds a component by name and lists the near ones')`; `it('refuses --tell with
  --without-admin and says why')`; `it('says what a drill would write')`.
- **Done when.** Each command prints the public address of what it made.
- **Risk.** Low, once 1738 is right.

### Task 1742: taking the changes in (M)
- **Goal.** The admin's database gets everything that was written without it, once.
- **Files.** Create `S/services/emergency-intake.service.ts`, `emergency-conflict.service.ts`,
  `catch-up-gate.service.ts`; change `S/services/publish-pass.service.ts` (step 2).
- **Depends on.** 1738.
- **Build.** The second half of [part 1 §5.4][d1]: the same checks and write as any change, the gate, the conflict
  table; the unmarked old database of [part 3 §16.2][d3].
- **Failing tests first.** `it('takes a file in once when stopped after every step')`, with `EmergencyTakenIn`;
  `it('joins a misfit to the timeline and shows a conflict')`, with `EmergencyConflict`; `it('keeps an unreadable file
  and goes on with the next')`; `it('closes the gate five minutes after the last good read')`; `it('never emails for a
  file taken in')`; `it('publishes nothing when the database is behind the page')`, with `DatabaseBehind`.
- **Done when.** The same incident has one id and one address before and after.
- **Risk.** High. Random sequences of files and admin edits are compared with the merge of 1738.

### Task 1743: M23 proof (M)
- **Goal.** A page run with no admin, proved on every pull request.
- **Files.** Create `test/e2e/f50-emergency.e2e.spec.ts`, `test/e2e/f50-support.ts`,
  `wiki/07-implementation/phase-4/m23-proof-v1.md`; change `.github/workflows/ci.yml` (a shard).
- **Depends on.** 1732, 1737, 1741, 1742.
- **Build.** The emergency list of [part 3 §19][d3], with a killed process in place of a container until 1773.
- **Failing tests first.** `it('puts an incident on the page while the server is dead and once in the database after')`;
  `it('does the same with two CLIs in every order')`; `it('serves every file from the store with nothing else
  running')`; the private-string scan over the whole store, `emergency/` included.
- **Done when.** Green on Linux and Windows, and the row and page sizes of [part 3 §18][d3] are measured.
- **Risk.** Low. The page and its components come from a test seed, which is enough for this proof (X-3); a person makes
  the first page in 1749.

[f50]: ../../02-spec/f50-status-page.md [d1]: f50-status-page-design-v1.md [d2]: f50-status-page-design-2-v1.md [d3]:
f50-status-page-design-3-v1.md [a1]: f50-status-page-design-appendix-v1.md [pl]: f50-status-page-plan-v1.md
