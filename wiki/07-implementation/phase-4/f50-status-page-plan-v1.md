---
title: F50 status page plan (v1) — releases, milestones M22 to M31, tasks from 1700, gates, risks
version: 1
status: approved by the user 2026-12-29
milestone: M22 to M31
---

# F50 status page plan

> **For agentic workers:** use superpowers:subagent-driven-development. Your brief is your task's section on one of the
> tasks pages, plus §5 here. Read the design section the brief links before you write a test. A shape is on the design's
> appendix and nowhere else; if it is wrong, correct it there first.

This page plans the build of the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The design is reviewed: [part 1][d1], [part
2][d2], [part 3][d3], [appendix][a1], [appendix 2][a2]. Where it could not be built as written, §8 says what was ruled;
the design is corrected to match.

| Page | Holds |
|---|---|
| This one | Goals, milestones, order, rules, gates, rulings, risks, size |
| [Tasks 1](f50-status-page-plan-tasks-1-v1.md) | M22, the monitor (1700–1711) |
| [Tasks 2](f50-status-page-plan-tasks-2-v1.md) | M23, the store, the rules, the page (1720–1734) |
| [Tasks 3](f50-status-page-plan-tasks-3-v1.md) | M23, publishing and writing without the admin (1735–1743) |
| [Tasks 4](f50-status-page-plan-tasks-4-v1.md) | M24, the admin, sign-in, the API (1745–1762) |
| [Tasks 5](f50-status-page-plan-tasks-5-v1.md) | M24, the monitor link, operation, the Preview gate (1763–1780) |
| [Tasks 6](f50-status-page-plan-tasks-6-v1.md) | M25, email subscribers (1785–1799) |
| [Tasks 7](f50-status-page-plan-tasks-7-v1.md) | M26, the import, load, the Core gate (1800–1814) |
| [Tasks 8](f50-status-page-plan-tasks-8-v1.md) | R2 to R5 in outline (1820–1904) |
| [Tasks 9](f50-status-page-plan-tasks-9-v1.md) | M26, the hub, a list of other status pages (1851–1859). Approved 2026-12-30; its [design](f50-status-page-design-hub-v1.md) |
| [Checks][ck] | Proof that every Statuspage row, shape and failure case has a task |

Short paths, here and in the tasks: `S/` is `packages/status/src/`, `V/` `packages/status-server/src/`, `N/`
`packages/status-runners/src/`, `R/` `packages/monitor-runners/src/`, `C/` `apps/cli/src/`.

## 1. What each release proves

| Release | Goal | The demo that proves it |
|---|---|---|
| Monitor groundwork | The monitor remembers outages and survives a bad one | Point 100 checks at a server that hangs. The run ends in time, alerts go out, and the feed file says what failed and since when, also after the process is killed |
| **Preview** | A team runs its page, without email | On a real store and server: five steps to a live page. Stop the product: a draft within five minutes, one click, published. Stop the admin: post from a laptop with `--without-admin`, start the admin, see the incident there once |
| **Core** | A Statuspage team can move | Import a recorded account, send 10,000 test people one update, kill the process halfway, and everyone has it. Import again: nothing changes. Paste twenty addresses, stop one of those pages: the hub says which one it has no news of |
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
| M24 admin, sign-in, monitor link, API | 1745–1783, 1815–1817 | 1722 to start; M22 for 1763; M23 for 1774 | **Preview**, after gate G2; the review G3 follows it (D270) |
| M25 email subscribers | 1785–1799 | 1770, so before the Preview gate closes | Mail through a crash and a store outage |
| M26 the move, the hub, load | 1800–1814, 1851–1859 | M25 for people; 1766 for postmortems; 1785 for the hub | **Core**, after gate G5; the review G4 follows (D271) |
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
| 3. Without the admin | 1734, 1737, 1736, 1740, 1738, 1741, 1742, 1743 | 1755, 1754, 1763, 1764, 1765 | 1751, 1752, 1750, 1753, 1768, 1781, 1782, 1783 | 1756, 1757, 1758, 1759, 1760, 1761, 1762 |
| 4. Preview | 1766, 1767, 1776 | 1769, 1770, 1772 | 1771, 1773, 1774 | 1815, 1775, 1777, 1816, 1817, then the gates 1778 and 1780; 1779 follows the release |
| 5. Mail | 1785, 1786, 1787, 1788 | 1789, 1790, 1791 | 1792, 1793, 1798 | 1797, 1804, 1801, 1802 |
| 6. Core | 1794, 1795, 1796, 1799, 1810 | 1803, 1805 | 1806, 1807, 1808 | 1809, 1811, then the gates 1812, 1813, 1814 |

**The hub (approved 2026-12-30)** is two lanes beside stages 5 and 6: E is 1851, 1853, 1854, 1857, 1858, and F is 1852, 1855, 1856,
1859. Both can begin at once, since 1785 is built. With four lanes at most they take the place of the first two that run out. 1852 goes
first, because 1803 needs it; 1857 before 1808; 1859 before 1811 and 1813.

A lane waits where a task it needs is in another lane. Stage 5 may begin while a person reviews the released status page (D270).

**Files that lanes share.** `C/constants/cli-command-groups.constant.ts` and its golden,
`packages/core/src/status.wiring.ts`, `V/services/route-table.service.ts` and the three `index.ts` files. In Core also the front
page and its headline (1798, 1804, 1856), and the public model (1804, 1855). The controller
merges one lane at a time and regenerates the golden; nobody edits it by hand.

**The longest chain** through Core has 25 tasks:

1700 → 1720 → 1722 → 1723 → 1724 → 1729 → 1733 → 1735 → 1736 → 1738 → 1742 → 1769 → 1770 → 1785 → 1786 → 1787 → 1792 →
1798 → 1803 → 1805 → 1807 → 1808 → 1811 → 1812 → 1814.

The hub leaves it at 25. Its own longest way through Core has 23: the same as far as 1785, then 1851 → 1853 → 1854 → 1857 → 1858 →
1859 → 1811 → 1812 → 1814.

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
| 1781 | Custom CSS | S | 1753 |
| 1782 | Custom HTML header and footer | M | 1781 |
| 1783 | The API's documentation in the admin | M | 1761, 1782 |
| 1754 | What the clock does | M | 1726, 1742, 1748, 1755 |
| 1755 | Telling the team, and SMTP | M | 1748 |
| 1756 | Google, Microsoft, Okta and any OpenID Connect provider | M | 1747 |
| 1757 | GitHub | S | 1756 |
| 1758 | The email link | S | 1755, 1756 |
| 1759 | People, keys and my own sign-ins | M | 1756 |
| 1760 | The API, its frame and components | M | 1724, 1746, 1759 |
| 1761 | The API for incidents, downtime and drafts | M | 1725, 1726, 1760 |
| 1762 | The CLI talks to the admin | M | 1741, 1761 |
| 1763 | Reading the feed | M | 1707, 1724, 1732, 1748, 1755 |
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
| 1774 | `status doctor` | M | 1743, 1756, 1762, 1763, 1769 |
| 1775 | Security evidence | M | 1743, 1750, 1752, 1753, 1757, 1758, 1762, 1765, 1766, 1767, 1768, 1782, 1783 |
| 1776 | Everyone can use it | M | 1734, 1737, 1750, 1752, 1753, 1768 |
| 1777 | Preview's documents | M | 1762, 1771, 1772, 1773, 1774 |
| 1778 | A real outage drill (held 2026-12-30, [passed](preview-drill-v1.md)) | S | 1777 |
| 1779 | Security review by a person | S | 1775, 1777 |
| 1780 | The Preview gate | S | 1711, 1770, 1776, 1778, 1816, 1817 |
| 1815 | The plan for the README and the website | M | — |
| 1816 | The README | S | 1777, 1815 |
| 1817 | The website | M | 1777, 1815 |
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
| 1803 | Settings, components and uptime | M | 1798, 1802, 1852 |
| 1804 | Postmortems | S | 1766 |
| 1805 | Incidents, downtime and templates | M | 1797, 1803, 1804 |
| 1806 | Subscribers and any CSV | M | 1794, 1802 |
| 1807 | Importing again | M | 1805, 1806 |
| 1808 | The import screen and command | S | 1807, 1857 |
| 1809 | Leaves are never lost | S | 1769, 1787 |
| 1810 | The load proof | M | 1799 |
| 1811 | Core's documents | M | 1793, 1808, 1809, 1859 |
| 1812 | The second drill | S | 1810, 1811 |
| 1813 | The second security review | S | 1799, 1808, 1809, 1859 |
| 1814 | The Core gate | S | 1780, 1812, 1813 |
| 1851 | Linked pages in the database | M | 1785 |
| 1852 | A fetch that cannot be led inside | M | — |
| 1853 | From an answer to a state | S | 1851 |
| 1854 | Reading every minute | M | 1852, 1853 |
| 1855 | The list in the public model | M | 1851 |
| 1856 | The list and the hub's headline | M | 1855 |
| 1857 | Pasting addresses | M | 1852, 1853, 1854 |
| 1858 | One line of the list | S | 1855, 1857 |
| 1859 | The API, the commands and the proof | M | 1856, 1858 |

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
12. **Names** in [appendix 2 §L][a2] are confirmed (2026-12-29).
13. **One agent, one task, one review.** The reviewer checks that each named test fails without the change. Tasks marked
    High get a second reviewer who has not seen the first review.
14. **Stay out of the way:** no commit, push or release without the user's word; run the tests a change can touch, and
    the full suite only at a gate.

## 6. Gates

| Gate | When | What | Who closes it |
|---|---|---|---|
| Every task | before merge | Its tests, lint, harness, types, review | The controller |
| G1 | 1711 | Full `pnpm check`, monitor image smoke test, upgrade of a real old history | The user releases |
| G2 | 1778 | **A real outage drill,** below. Held 2026-12-30 in a short version, [passed](preview-drill-v1.md); not signed | The user and an agent together |
| G3 | 1779 | **Security review of the admin, after the release,** against design part 3 §15. It no longer holds the release back (D270, 2026-12-30). Findings lead to a fix release | A named person, never an agent (D260) |
| Preview | 1780 | Acceptance 1 to 22 of [F50][f50], the part of 22 that needs a person left out (D270) | The user releases |
| G4 | 1813 | **Second review, after the release of Core** (D271, 2026-12-31; it was to come before): sign-up, the queue, the import, the hub's reads of other hosts | A named person |
| G5 | 1812 | The drill again, with subscribers | The user and an agent |
| Core | 1814 | Acceptance 1 to 40 | The user releases |
| Later | 1840, 1873, 1889, 1904 | A person reviews outgoing webhooks, the alerts door, custom JavaScript, and viewer sign-in with SAML | A named person |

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
| M24 | 42 | 13 | 29 | 0 |
| M25 | 15 | 3 | 12 | 0 |
| M26 | 24 | 9 | 15 | 0 |
| M27 | 21 | 13 | 8 | 0 |
| M28 | 6 | 1 | 5 | 0 |
| M29 | 14 | 6 | 8 | 0 |
| M30 | 10 | 4 | 6 | 0 |
| M31 | 10 | 5 | 5 | 0 |
| **All** | 178 | 62 | 116 | 0 |

S is a change in one place with a few tests. M is one service family with its tests, about as much as one agent holds in
its head at once. No L is left; every one was split. R2 to R5 are rough until their briefs are written.

**What people must do:** settle the names, approve the page and downtime mockups (1733, 1752), open a trial Statuspage
page (1800), give a real store, server and mail provider (1732, 1778, 1793), ask the mail provider for a daily limit
weeks before 1812, find two reviewers (1779, 1813), and, if somebody offers, use the page by keyboard and screen reader (1776; not needed for the release, D270).

## 8. Points ruled on 2026-12-28

Cutting the tasks found eleven places where the design was open or contradicted itself. The controller ruled on all of
them on 2026-12-28 ([D262][dl]). The design and the tasks are corrected, and **no task waits**.

| # | What did not fit | Ruled 2026-12-28 | Tasks |
|---|---|---|---|
| X-1 | Three stores with different owners, one set of keys | One fixed set of variables per store: `STAINLEX_STATUS_S3_*`, `STAINLEX_STATUS_BACKUP_S3_*`, and the monitor's own `STAINLEX_MONITOR_S3_*`. No new key in `status.yml`. `init` writes them, `doctor` tests each | 1732, 1739, 1763, 1769, 1771, 1774 |
| X-2 | `gs://` cannot be opened from a laptop | It works only where Google's own credentials are present. The docs, `init` and `doctor` say so and advise S3 or the R2 store | 1732, 1771, 1774, 1777 |
| X-3 | No command makes a page in M23 | A test seed is enough for M23's proof | 1743 |
| X-4 | Nothing remembers which team reminders were sent | One nullable column on the incident, `teamRemindersJson` | 1722, 1754, 1764 |
| X-5 | No address to compare providers with | Host names, never paths or queries, in the feed. The feed is never in the public store, and `doctor` checks | 1706, 1739, 1774 |
| X-6 | Routes missing from appendix §D | Added, assets included, each with role, limit and scope | 1745, 1749, 1753, 1762, 1774, 1786 |
| X-7 | The import calls addresses that are not in `status.yml` | A named exception: one fixed host for the API, and address rules for images | 1801, 1803 |
| X-8 | No port for the backup and for DNS | `backUp` on `IStatusDatabase`, and `IDnsLookup` | 1720, 1722, 1769, 1774, 1793 |
| X-9 | No rule for "only slow", and letters missing | Only response-time assertions failed; degraded performance. Letters `s`, `k`, `n` | 1703, 1706, 1763 |
| X-10 | No daily figures in D1 | A table, one row per group of checks, location and day | 1708, 1709 |
| X-11 | `nodemailer` moved too late | It moves in 1755 | 1755 |

## 9. Risks

| Risk | What we do |
|---|---|
| **The emergency path is wrong in a rare order** (1736, 1738, 1742) | Orders are generated, not chosen; random sequences compare the CLI's page with the admin's; the drill |
| **A stranger gets into the admin** (1746, 1756) | A refusal test for each rule, the route walk, a person's review, after the release (D270); until then the guides say that there was none, and what to do |
| **Mail is lost, doubled or sent to someone who left** (1790, 1806) | The kill test with 10,000 rows, invariants, sending off by default, the second review |
| The drafts are noisy and people stop believing them (1764) | Recorded feeds from real outages; the user's own monitor runs beside Preview for a while before 1780 |
| No reviewer in time (1779, 1813) | Ask at the end of M23. The release of the status page does not wait (D270). Core does not wait for 1813 either (D271) |
| `node:sqlite` changes before it is stable | One adapter file; the contract suite; `better-sqlite3` behind the same port |
| Upgrading the monitor's history loses a user's days (1709) | New files first, old field dropped after; a stopped conversion runs again; G1 tries a real history |
| Late tasks touch many files (1796) | It runs alone in its lane |
| **The server is led into the own network by an address somebody typed** (1852, 1857) | One guarded fetch for every such call, tests for name, redirect and changing DNS, a second reviewer, gate G4 |
| The hub shows green for a page nobody can read (1854 to 1856) | Unknown is worked out from the time of the last good read, in the model and in the page's script |
| Statuspage changes while we follow it | Recorded shapes; the CSV import works without its API |
| The plan is long, and v1.0 needs the same people | Each release stands alone; stopping after Preview or Core leaves a finished product (D245) |

[f50]: ../../02-spec/f50-status-page.md [d1]: f50-status-page-design-v1.md [d2]: f50-status-page-design-2-v1.md [d3]:
f50-status-page-design-3-v1.md [a1]: f50-status-page-design-appendix-v1.md [a2]: f50-status-page-design-appendix-2-v1.md
[ck]: f50-status-page-plan-checks-v1.md [dl]: ../../06-decisions/decision-log-phase-4-f50-v1.md
