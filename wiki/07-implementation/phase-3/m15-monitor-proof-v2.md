---
title: The monitor proof (v2)
version: 2
status: draft 2027-01-01
milestone: M15
---

# The monitor proof (v2)

[Version 1](m15-monitor-proof-v1.md), of 2026-12-11, is kept unchanged. This page gives the state of each item that
version 1 left pending, as it was on 2027-01-01, with the newest release 0.5.1. Acceptance lines 4, 5 and 7 passed in
version 1 and are not repeated here. Source of the lines: [F48 stainlex monitor](../../02-spec/f48-stainlex-monitor.md).

## The items that were pending

| Item | State on 2027-01-01 | Proof |
|---|---|---|
| 903, the pull of a bucket through the Runscope API with a real token | **Open**, needs the maintainer's token. The pull is tested only against a scripted server, so the API's routes stay UNCONFIRMED. | `runscope-bucket-pull.service.spec.ts` |
| 981, acceptance 2, an export reaches its first Slack message in under 10 minutes | **The automated part passes.** The walk of a person with a stopwatch is open. | `test/e2e/f48-acceptance-2.e2e.spec.ts`, below |
| 983, acceptance 3, a 1-minute schedule for 24 hours | **Not met by 0.5.1.** In Docker it lost a minute within the first hours. The cause is found and mended; a run of 24 hours with the mended daemon is under way. | Below |
| 986, acceptance 6, a fresh agent with only the guide | **Passed** on 2027-01-01 with the published 0.5.1. | Below |
| 989, acceptance 1, the maintainer's real exports | **Open**, needs the exports. Since version 1, one public export of 33 tests and 31 further public ones were read, and the reader was mended for them (F48, note of 2026-12-12). They are not the maintainer's. | F48 |
| 992, publishing | **Done.** `@stainlex/cli` is on npm and the image `ghcr.io/stainlexhq/stainlex-monitor` is public, both at 0.5.1 (2026-12-31). | The image was pulled and run on 2027-01-01, digest `sha256:8daf9e7df7e7…` |
| The names to confirm | **Done** for every name a user meets: [M13](m13-monitor-names-to-confirm-v1.md) and [M16](m16-serverless-runners-names-to-confirm-v1.md) on 2026-12-14, [M17](m17-monitor-gaps-names-to-confirm-v2.md) on 2026-12-22. The renames of internal code names were put off until after 0.1.0 and are not applied. | The status line of each page |

## Acceptance 3: the 24 hours in Docker

**How it was run.** The image 0.5.1 with the documented command, a check with `every: 1m`, and a small API in a second
container. The network is internal, so neither reaches the internet. Each container has a memory limit and no restart
policy. A run counts as missed when the daemon made fewer runs than full minutes went by, or left a gap of 90 s.

**What was seen.** Every run passed, but each run started 0.2 s to 6.7 s later than a minute after the one before, on a
PC busy with other work. After 138 full minutes there were 137 runs. The longest gap was 66.7 s, and the daemon reported
none missed. The run was ended there, as it could not pass any more.

**The cause.** With `every: 1m` the next run was counted from the start of the last one. A pass takes time, so each run
pushed all later ones back. The fake day of version 1 did not show it, because its clock stood still during a pass.

**The change.** The next run is counted from the minute the last one was due. Proof:
`monitor-daemon.service.spec.ts`, "keeps a 1-minute check on its minute for a day when every run starts 300 ms late"
(1 440 runs, the last at 23:59:00.300) and "counts no overlap for the fires that passed before a late run started". Both
were red before the change.

**The second run** started on 2027-01-01 at 12:16 UTC, with the image built from the branch that holds the change, on
the same PC with the same limits. Until it ends, acceptance 3 is not proved. In its first eleven minutes
every run started between second 21 and second 24 of its minute: a late start no longer moves the next one.

## Acceptance 2: the walk through the migration guide

`f48-acceptance-2` reads the commands, the Slack route and the minutes out of the
[migration guide](../../04-migration/runscope-migration-guide.md) and runs them on the built CLI: dry run, import, the
variables the report names, a local run, and the first message to a local stand-in for Slack. It uses three of the four
tests of the synthetic checkout bucket: the fourth, `order-history`, reads a cart that only another test makes. It asserts that
the minutes the guide gives for steps 1 to 5, commands included, stay under 10 (they are 8), and that the commands alone
fit in them. The commands took 27 s, 47 s and 128 s in three runs, the last while the PC was overloaded. The minutes for reading are the guide's own
statement; only a person can measure them.

The walk showed that the guide named `monitor setup` only in step 6, after the local run of step 5 that needs it for
checks with scripts. It is in step 5 now.

## Acceptance 6: the fresh agent

An agent was given `docs/agents/monitor.md`, `--help` and the tool's own messages, on Windows 11 with Git Bash and the
published 0.5.1. In about 10 minutes it wrote three checks for a local API, ran them, found and explained a field that
was renamed in the API, wrote the GitHub workflow, and ran the daemon, which made four runs a minute apart. It did not
run the workflow on GitHub. Its token was in no file it wrote. It was stopped once, by a template in `baseUrl`.

What it found, and what was done:

| Finding | Result |
|---|---|
| `{{env.NAME}}` in `baseUrl` ended as `network: Invalid URL` | It is resolved, and so is one in a check's own `variables`, by the maintainer's ruling of 2027-01-01. Its value is masked in reports. A missing variable names the field. Any other template in a `baseUrl`, and a value that is no http address, are refused by name before anything is sent: `check-preflight.service.spec.ts`, `monitor-run.service.spec.ts`, `template-resolver.service.spec.ts` |
| A variable set to an empty text counted as set | It counts as missing: "not set or empty" |
| `init --help` did not name `--ci` | The help of `--target` names it. It is no option of its own there, as that list is also the input of the MCP tool |
| The workflow carried words of this wiki, such as UNCONFIRMED and F48 | They are gone from every file the monitor writes for a user, the import report included. What is unconfirmed about the providers stays in [raw 12](../../99-method/raw/12-serverless-runner-facts.md) |
| The daemon went on after SIGINT through `npx` in Git Bash | Not a fault of stainlex, see below. The guide says how to stop it |
| The guide had no Bearer token, no check that creates and reads back, no list of where templates work, no first run of the daemon | They are in the guide |

**Signals, measured on 0.5.1.** On Linux, in the image: SIGINT ends the daemon with 130 and SIGTERM with 143, within 0.2 s,
both as the container's main process and as a child. On Windows, a real Ctrl+C ends it with 130 within 0.1 s, and through
`npx` no process is left. A signal sent to the `npx` process alone never reaches stainlex, on Linux too: `npx` does not pass
it on. Under SIGTERM `npx` ends and the daemon stays behind.

## Still open

- The result of the second run of 24 hours, and a release that holds the mended schedule (983).
- From the maintainer: the walk with a stopwatch (981), the real exports (989) and a Runscope token (903).
- `hasKey` holds only for an object. Runscope's `has_key` with an index on a list (`"0"` on `lines`, as the synthetic
  `order-history` has it) therefore fails after the import. Whether Runscope allows that is UNCONFIRMED; a real export
  would tell.
