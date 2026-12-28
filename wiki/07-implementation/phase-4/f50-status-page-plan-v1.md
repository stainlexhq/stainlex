---
title: F50 status page plan (v1) — releases, milestones M22 to M31, tasks from 1700, gates, risks
version: 1
status: draft 2026-12-28, awaiting the user; tasks marked "Waits on X-n" also wait for that point (§8)
milestone: M22 to M31
---

# F50 status page plan

> **For agentic workers:** use superpowers:subagent-driven-development. Your brief is your task's section on one of the
> tasks pages, plus §5 here. Read the design section the brief links before you write a test. A shape is on the design's
> appendix and nowhere else; if it is wrong, correct it there first.

This page plans the build of the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The design is reviewed: [part 1][d1], [part
2][d2], [part 3][d3], [appendix][a1], [appendix 2][a2]. This plan changes nothing in it. Where the design cannot be
built as written, §8 says so and leaves the choice to the user.

| Page | Holds |
|---|---|
| This one | Goals, milestones, order, rules, gates, open points, risks, size |
| [Tasks 1](f50-status-page-plan-tasks-1-v1.md) | M22, the monitor (1700–1711) |
| [Tasks 2](f50-status-page-plan-tasks-2-v1.md) | M23, the store, the rules, the page (1720–1734) |
| [Tasks 3](f50-status-page-plan-tasks-3-v1.md) | M23, publishing and writing without the admin (1735–1743) |
| [Tasks 4](f50-status-page-plan-tasks-4-v1.md) | M24, the admin, sign-in, the API (1745–1762) |
| [Tasks 5](f50-status-page-plan-tasks-5-v1.md) | M24, the monitor link, operation, the Preview gate (1763–1780) |
| [Tasks 6](f50-status-page-plan-tasks-6-v1.md) | M25, email subscribers (1785–1799) |
| [Tasks 7](f50-status-page-plan-tasks-7-v1.md) | M26, the import, load, the Core gate (1800–1814) |
| [Tasks 8](f50-status-page-plan-tasks-8-v1.md) | R2 to R5 in outline (1820–1904) |
| [Checks][ck] | Proof that every Statuspage row, shape and failure case has a task |

Short paths, here and in the tasks: `S/` is `packages/status/src/`, `V/` `packages/status-server/src/`, `N/`
`packages/status-runners/src/`, `R/` `packages/monitor-runners/src/`, `C/` `apps/cli/src/`.

## 1. What each release proves

| Release | Goal | The demo that proves it |
|---|---|---|
| Monitor groundwork | The monitor remembers outages and survives a bad one | Point 100 checks at a server that hangs. The run ends in time, alerts go out, and the feed file says what failed and since when, also after the process is killed |
| **Preview** | A team runs its page, without email | On a real store and server: five steps to a live page. Stop the product: a draft within five minutes, one click, published. Stop the admin: post from a laptop with `--without-admin`, start the admin, see the incident there once |
| **Core** | A Statuspage team can move | Import a recorded account, send 10,000 test people one update, kill the process halfway, and everyone has it. Import again: nothing changes |
| **R2** | The same product on Cloudflare, more ways to be told | The Preview demo again on Cloudflare; one incident reaches mail, SMS, a webhook, Slack and Teams |
| **R3** | Other tools feed it | A PagerDuty incident makes a draft by the same rules as the monitor; a response-time chart is on the page |
| **R4** | Many pages, many roles, the team's own look | Two pages in one admin. A person who may only plan downtime tries to post an incident and is refused |
| **R5** | Pages for some readers only | Two viewers open one address and see different components, in the page, the feeds and the JSON |

**What can be run first.** After **1701**, anyone with the monitor has the first improvement. After **1749**, a person
can run a status page on a laptop: `status serve`, the link, one screen, a page in a folder. That is 10 tasks deep, so
those tasks go first (§3).

## 2. Milestones

| Milestone | Tasks | Needs | Ends with |
|---|---|---|---|
| M22 monitor groundwork | 1700–1711 | — | A monitor release of its own |
| M23 store, rules, page, publishing | 1720–1743 | 1700 only, not the rest of M22 | A page kept up without an admin, in CI |
| M24 admin, sign-in, monitor link, API | 1745–1780 | 1722 to start; M22 for 1763; M23 for 1774 | **Preview**, after gates G2 and G3 |
| M25 email subscribers | 1785–1799 | 1770, so before the Preview gate closes | Mail through a crash and a store outage |
| M26 the move, load | 1800–1814 | M25 for people; 1766 for postmortems | **Core**, after gates G4 and G5 |
| M27, M28 | 1820–1850 | Core | **R2** |
| M29 | 1860–1873 | R2 | **R3** |
| M30 | 1880–1889 | R3 | **R4** |
| M31 | 1895–1904 | R4 | **R5** |

R3, R4 and R5 follow each other by choice (D258), not by need. M29's 1866 to 1872 could start after Core.

## 3. Order and lanes

At most four lanes at once, each in its own worktree; the controller merges. Within a lane, tasks run in the order
given, and one may start when its dependencies in §4 are merged.

| Stage | Lane A | Lane B | Lane C | Lane D |
|---|---|---|---|---|
| 1. Base | Monitor: 1700, 1701, 1702, 1704, 1703, 1705 | 1721, then 1720 (after 1700), 1722, 1723, 1724 | 1730, 1710 | 1800 (spike), 1727 and 1731 after 1720 |
| 2. First page | Monitor: 1706, 1707, 1708, 1709, 1711 | 1729, 1728, 1733, 1735 | 1745, 1746, 1747, 1748, **1749** | 1739, 1725, 1726, 1732 |
| 3. Without the admin | 1734, 1737, 1736, 1740, 1738, 1741, 1742, 1743 | 1755, 1754, 1763, 1764, 1765 | 1751, 1752, 1750, 1753, 1768 | 1756, 1757, 1758, 1759, 1760, 1761, 1762 |
| 4. Preview | 1766, 1767, 1776 | 1769, 1770, 1772 | 1771, 1773, 1774 | 1775, 1777, then the gates 1778, 1779, 1780 |
| 5. Mail | 1785, 1786, 1787, 1788 | 1789, 1790, 1791 | 1792, 1793, 1798 | 1797, 1804, 1801, 1802 |
| 6. Core | 1794, 1795, 1796, 1799, 1810 | 1803, 1805 | 1806, 1807, 1808 | 1809, 1811, then the gates 1812, 1813, 1814 |

A lane waits where a task it needs is in another lane. Stage 5 may begin while a person reviews Preview.

**Files that lanes share.** `C/constants/cli-command-groups.constant.ts` and its golden,
`packages/core/src/status.wiring.ts`, `V/services/route-table.service.ts` and the three `index.ts` files. The controller
merges one lane at a time and regenerates the golden; nobody edits it by hand.

**The longest chain** through Core has 25 tasks:

1700 → 1720 → 1722 → 1723 → 1724 → 1729 → 1733 → 1735 → 1736 → 1738 → 1742 → 1769 → 1770 → 1785 → 1786 → 1787 → 1792 →
1798 → 1803 → 1805 → 1807 → 1808 → 1811 → 1812 → 1814.

## 4. Task and dependency table

| Task | What | Size | Depends on |
|---|---|---|---|
| 1700 | Export the drawing parts and make room | S | — |
| 1701 | `--concurrency`, default 16 | S | — |
| 1702 | One `failed` transition | M | — |
| 1703 | The outage log | M | 1702 |
| 1704 | A run has a deadline | M | 1701 |
| 1705 | Results are written every 15 seconds | M | 1704 |
| 1706 | The status feed, on disk | M | 1700, 1703, 1705 |
| 1707 | The status feed, in object stores | S | 1706 |
| 1708 | Daily files of their own | M | 1700, 1706 |
| 1709 | The summary loses its days | M | 1708 |
| 1710 | Two fixes on the way | S | — |
| 1711 | M22 docs and gate | S | 1707, 1709, 1710 |
| 1720 | Three packages and their seams | M | 1700 |
| 1721 | Preview's diagnostic codes | S | — |
| 1722 | Preview's tables on `node:sqlite` | M | 1720, 1721 |
| 1723 | One rule for every write | M | 1722 |
| 1724 | Components, groups and claimed statuses | M | 1723 |
| 1725 | Incidents | M | 1724 |
| 1726 | Planned downtime | M | 1725 |
| 1727 | Local times | S | 1720 |
| 1728 | Uptime | M | 1724, 1727 |
| 1729 | The public model | M | 1724 |
| 1730 | Object clients that can publish a site | M | — |
| 1731 | The folder target and the condition test | M | 1720, 1721 |
| 1732 | S3 and Cloud Storage targets | M | 1730, 1731 |
| 1733 | The front page | M | 1728, 1729 |
| 1734 | The other pages and Markdown | M | 1733 |
| 1735 | One publishing pass | M | 1731, 1733 |
| 1736 | Two writers, deletes and the hourly sweep | M | 1725, 1734, 1735 |
| 1737 | The page's script | M | 1735 |
| 1738 | Writing without the admin | M | 1726, 1736 |
| 1739 | `status.yml` | M | 1720, 1721 |
| 1740 | `status publish` and `status preview` | S | 1736, 1739 |
| 1741 | The commands with `--without-admin` | M | 1727, 1738, 1740 |
| 1742 | Taking the changes in | M | 1738 |
| 1743 | M23 proof | M | 1732, 1737, 1741, 1742 |
| 1745 | The web shell | M | 1720, 1723 |
| 1746 | Sessions, roles and forged requests | M | 1745 |
| 1747 | `status sign-in-link` | S | 1739, 1746 |
| 1748 | `status serve` and the tick | M | 1735, 1739, 1745 |
| 1749 | The set-up screen — first live page | S | 1747, 1748 |
| 1750 | The components screens | M | 1749 |
| 1751 | The incident screens | M | 1725, 1749 |
| 1752 | The downtime screens | M | 1726, 1727, 1749 |
| 1753 | Look and settings | M | 1734, 1749 |
| 1754 | What the clock does | M | 1726, 1742, 1748, 1755 |
| 1755 | Telling the team, and SMTP | M | 1748 |
| 1756 | Google, Microsoft, Okta and any OpenID Connect provider | M | 1747 |
| 1757 | GitHub | S | 1756 |
| 1758 | The email link | S | 1755, 1756 |
| 1759 | People, keys and my own sign-ins | M | 1756 |
| 1760 | The API, its frame and components | M | 1724, 1746, 1759 |
| 1761 | The API for incidents, downtime and drafts | M | 1725, 1726, 1760 |
| 1762 | The CLI talks to the admin | M | 1741, 1761 |
| 1763 | Reading the feed | M | 1707, 1724, 1748, 1755 |
| 1764 | Drafts | M | 1751, 1754, 1763 |
| 1765 | Automatic, per component | S | 1750, 1764 |
| 1766 | The `/api/v2` files | M | 1726, 1735 |
| 1767 | RSS and Atom | S | 1734 |
| 1768 | Home, the log and conflicts | M | 1742, 1749 |
| 1769 | Backup and restore | M | 1732, 1742, 1748 |
| 1770 | Clean-up and upgrades | S | 1769 |
| 1771 | `status init` | M | 1732, 1739 |
| 1772 | `status export` | S | 1740 |
| 1773 | The image | M | 1748, 1771 |
| 1774 | `status doctor` | M | 1743, 1756, 1763, 1769 |
| 1775 | Security evidence | M | 1743, 1750, 1752, 1753, 1757, 1758, 1762, 1765, 1766, 1767, 1768 |
| 1776 | Everyone can use it | M | 1734, 1737, 1750, 1752, 1753, 1768 |
| 1777 | Preview's documents | M | 1762, 1771, 1772, 1773, 1774 |
| 1778 | A real outage drill | S | 1777 |
| 1779 | Security review by a person | S | 1775, 1777 |
| 1780 | The Preview gate | S | 1711, 1770, 1776, 1778, 1779 |
| 1785 | Core's tables, codes and keys | M | 1770 |
| 1786 | Signing up | M | 1785 |
| 1787 | Leaving and changing | M | 1786 |
| 1788 | Limits against abuse | S | 1786 |
| 1789 | Notices and who gets them | M | 1785 |
| 1790 | The sender | M | 1789 |
| 1791 | When mail fails | M | 1790 |
| 1792 | What a mail looks like | M | 1787, 1789 |
| 1793 | The test email and the send switch | M | 1774, 1792 |
| 1794 | The subscribers screen and commands | M | 1791 |
| 1795 | Subscribers in the API | S | 1794 |
| 1796 | Telling people from each flow | M | 1765, 1791, 1792 |
| 1797 | Templates | M | 1785 |
| 1798 | Colours and the "powered by" line | S | 1792 |
| 1799 | M25 proof | M | 1788, 1793, 1795, 1796, 1797, 1798 |
| 1800 | What a trial page answers | S | — |
| 1801 | Reading into staging | M | 1770, 1785, 1800 |
| 1802 | The preview | M | 1801 |
| 1803 | Settings, components and uptime | M | 1798, 1802 |
| 1804 | Postmortems | S | 1766 |
| 1805 | Incidents, downtime and templates | M | 1797, 1803, 1804 |
| 1806 | Subscribers and any CSV | M | 1794, 1802 |
| 1807 | Importing again | M | 1805, 1806 |
| 1808 | The import screen and command | S | 1807 |
| 1809 | Leaves are never lost | S | 1769, 1787 |
| 1810 | The load proof | M | 1799 |
| 1811 | Core's documents | M | 1793, 1808, 1809 |
| 1812 | The second drill | S | 1810, 1811 |
| 1813 | The second security review | S | 1799, 1808, 1809 |
| 1814 | The Core gate | S | 1780, 1812, 1813 |

## 5. Rules every task inherits

1. **The repo's rules hold:** the [code conventions](../conventions/code-conventions-v1.md), the [naming
   conventions](../conventions/naming-conventions-v1.md), P1 to P12, and the monitor's constraints in the
   [M13](../phase-3/m13-monitor-plan-v1.md), [M16](../phase-3/m16-serverless-runners-plan-v1.md) and
   [M17](../phase-3/m17-monitor-gaps-plan-v1.md) plans. 300 lines a file, 60 a function, complexity 8, no
   `eslint-disable`.
2. **Test first.** The named tests are written and seen to fail before the code. A test name in a brief is kept word for
   word, so that the checks page stays true.
3. **Layers.** `S/` imports `diagnostics` and `monitor` only; `V/` also `S/`; `N/` also both and `monitor-runners`. No
   `node:` in `S/` or `V/`. Only `core` joins them. Nothing the emergency path uses may import `V/`.
4. **Every content write goes through 1723.** Time comes from `IClock`, randomness from `IRandom`.
5. **Allow-lists, never removals,** for anything that becomes public. The private-string scan runs in every task that
   writes a public file.
6. **No address in a log, an error, a test name or a fixture.** Test people live at `example.com`.
7. **No network in a test.** Providers, stores, SMTP and Statuspage are loopback servers or recorded answers.
8. **A new route has a role, a limit and a scope in the table.** A new part names what it does when its secret is
   missing.
9. **A new dependency** has its licence (one that AGPL-3.0-or-later may include), age (seven days), provenance and
   install scripts checked in the task that adds it, and a line on a new version of the stack decisions page.
10. **Words people read** come from the word tables, in plain English, and each screen works at 390 pixels and without
   JavaScript.
11. **A new command** changes the groups file, the golden, the generated reference and the agent skill, and has
   `--format json`. None is served by `stainlex mcp` before R2.
12. **Names** in [appendix 2 §L][a2] wait for the user before 1721, 1739 and 1741 merge.
13. **One agent, one task, one review.** The reviewer checks that each named test fails without the change. Tasks marked
   High get a second reviewer who has not seen the first review.
14. **Stay out of the way:** no commit, push or release without the user's word; run the tests a change can touch, and
   the full suite only at a gate.

## 6. Gates

| Gate | When | What | Who closes it |
|---|---|---|---|
| Every task | before merge | Its tests, lint, harness, types, review | The controller |
| G1 | 1711 | Full `pnpm check`, monitor image smoke test, upgrade of a real old history | The user releases |
| G2 | 1778 | **A real outage drill,** below | The user and an agent together |
| G3 | 1779 | **Security review of the admin before Preview,** against design part 3 §15 | A named person, never an agent (D260) |
| Preview | 1780 | Acceptance 1 to 23 of [F50][f50] | The user releases |
| G4 | 1813 | **Second review before Core:** sign-up, the queue, the import | A named person |
| G5 | 1812 | The drill again, with subscribers | The user and an agent |
| Core | 1814 | Acceptance 1 to 32 | The user releases |
| Later | 1840, 1873, 1889, 1904 | A person reviews outgoing webhooks, the alerts door, custom code, and viewer sign-in with SAML | A named person |

**The drill (G2).** Real store, real CDN, real server, a phone, a laptop that has only the store's key. A clock runs.

1. Stop a small test service the monitor watches. Expect a draft and an alert within five minutes. Publish from the
   phone.
2. Switch the server off. Expect the page to stay, and to say so after ten minutes.
3. Two people post with `--without-admin` at the same moment. Expect both on the page.
4. Cancel a downtime from the laptop ten minutes before its start.
5. Switch the server on after that start. Expect both incidents in the admin, once, and no downtime started.
6. Block the identity provider. Get in with `sign-in-link`.
7. Take away the store's key. Expect an alert, Home saying "not published yet", and the last page still up. Give it
   back.
8. Restore yesterday's backup on an empty server. Expect the page unchanged.

G5 adds: post with the store blocked, and see the mail within two and a half minutes; stop the mail provider, and see
the queue pause and go on; leave by one click from two mail programs.

## 7. Size

| Milestone | Tasks | S | M | L |
|---|---:|---:|---:|---:|
| M22 | 12 | 5 | 7 | 0 |
| M23 | 24 | 3 | 21 | 0 |
| M24 | 36 | 11 | 25 | 0 |
| M25 | 15 | 3 | 12 | 0 |
| M26 | 15 | 7 | 8 | 0 |
| M27 | 21 | 13 | 8 | 0 |
| M28 | 6 | 1 | 5 | 0 |
| M29 | 14 | 6 | 8 | 0 |
| M30 | 10 | 4 | 6 | 0 |
| M31 | 10 | 5 | 5 | 0 |
| **All** | 163 | 58 | 105 | 0 |

S is a change in one place with a few tests. M is one service family with its tests, about as much as one agent holds in
its head at once. No L is left; every one was split. R2 to R5 are rough until their briefs are written.

**What people must do:** settle §8 and the names, approve the page and downtime mockups (1733, 1752), open a trial
Statuspage page (1800), give a real store, server and mail provider (1732, 1778, 1793), ask the mail provider for a
daily limit weeks before 1812, find two reviewers (1779, 1813), and use the page by keyboard and screen reader (1776).

## 8. Points the design leaves open or contradicts

Each was found while cutting tasks. None is decided here. The part of a task that does not touch the point does not
wait.

| # | What does not fit | Ways out, for the user or the designer | Waits |
|---|---|---|---|
| X-1 | `status.yml` names three stores (`publishTo`, `backupTo`, `monitorHistory`) that should be with different owners, with keys "as the monitor's" (appendix §B). The monitor has **one** endpoint and one key pair for everything (`R/constants/runner-environment.constant.ts`) | Keys per store in `status.yml`; or variable names per store | 1732, 1739, 1763, 1769, 1771 |
| X-2 | `--without-admin` works "from any machine with the store's key", and `gs://` is a store. The only Cloud Storage client gets its token from Google's own machines | A service account key; Google's S3-style interface, if it honours conditions (UNCONFIRMED); or `gs://` only on Google Cloud, said plainly | 1732 |
| X-3 | M23 ends with "a page run from the CLI alone" (appendix 2 §J). No command makes a page or a component before the admin's screen of 1749 | Accept a test seed for M23's proof, as 1743 does now; or a command | 1743 |
| X-4 | The draft alert repeats after 10, 30 and 60 minutes, open incidents remind for days, and "suggest resolving" comes once. No column remembers what was sent; `stepsJson` is for maintenance only | A use of `stepsJson` for incidents; or a column | 1754, 1764 |
| X-5 | `Status/SharedProvider` compares with "an address the monitor checks". The feed holds check names, no addresses | Host names in the feed; a list in `status.yml`; or drop that half | 1774 |
| X-6 | `status doctor` and `status preview` are marked A, but the API has no route for them. The admin's own style and script have no route either, and the route table is what the security test walks | Add the routes to appendix §D; or make the two commands H only | 1745, 1762 |
| X-7 | "Every address the server calls is in `status.yml`" (part 3 §15). The import calls Statuspage and fetches images from addresses it is given | Name the exception and its limits: fixed host for the API, the webhook address rules for images | 1801, 1803 |
| X-8 | `S/` and `V/` may not import `node:`, but the online backup and the SPF and DMARC lookups need it, and the five ports have no place for them | Two small ports; or a backup call on `IStatusDatabase` | 1720, 1769, 1793 |
| X-9 | The feed has the state `slow` and `isSlowOnly`, but no rule says when a failure is only slow. The letters of `recent` for slow, skipped and not run are missing too | "Only response-time assertions failed" is the obvious rule; it needs a word in appendix §G | 1703, 1706, 1763 |
| X-10 | Daily files are described as files. A monitor that keeps history in D1 has no shape for them, and its summary would lose its days | A D1 table; or D1 keeps days in the summary | 1708 |
| X-11 | `nodemailer` moves to a newer release in M25, because of this month's advisories. Preview already sends sign-in links and alerts with it | Move it in 1755 | 1755, 1793 |

## 9. Risks

| Risk | What we do |
|---|---|
| **The emergency path is wrong in a rare order** (1736, 1738, 1742) | Orders are generated, not chosen; random sequences compare the CLI's page with the admin's; the drill |
| **A stranger gets into the admin** (1746, 1756) | A refusal test for each rule, the route walk, a person's review before release |
| **Mail is lost, doubled or sent to someone who left** (1790, 1806) | The kill test with 10,000 rows, invariants, sending off by default, the second review |
| The drafts are noisy and people stop believing them (1764) | Recorded feeds from real outages; the user's own monitor runs beside Preview for a while before 1780 |
| No reviewer in time (1779, 1813) | Ask at the end of M23. Preview waits for the person; M25 goes on meanwhile |
| `node:sqlite` changes before it is stable | One adapter file; the contract suite; `better-sqlite3` behind the same port |
| Upgrading the monitor's history loses a user's days (1709) | New files first, old field dropped after; a stopped conversion runs again; G1 tries a real history |
| Late tasks touch many files (1796) | It runs alone in its lane |
| Statuspage changes while we follow it | Recorded shapes; the CSV import works without its API |
| The plan is long, and v1.0 needs the same people | Each release stands alone; stopping after Preview or Core leaves a finished product (D245) |

[f50]: ../../02-spec/f50-status-page.md
[d1]: f50-status-page-design-v1.md
[d2]: f50-status-page-design-2-v1.md
[d3]: f50-status-page-design-3-v1.md
[a1]: f50-status-page-design-appendix-v1.md
[a2]: f50-status-page-design-appendix-2-v1.md
[ck]: f50-status-page-plan-checks-v1.md
