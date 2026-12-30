---
title: F50 status page plan, checks (v1) — every Statuspage row, shape and failure case has a task
version: 1
status: approved by the user 2026-12-29
milestone: M22 to M31
---

# F50 status page plan, checks

This page checks the [plan][pl] of the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. A script read the tasks pages, the [coverage
page][cv] and the appendices ([1][a1], [2][a2]) on 2026-12-28 and made §1; it also checked §3 and §4 against them. After
the rulings X-1 to X-11 (D262) a second script checked §2 to §4 again. If a task changes, its rows here change with it.

## 1. Statuspage's features

**171 of 171 rows have a task, and 0 have the first one in a different release than the coverage page says.** A row with
several tasks is built in steps; the first task is in the row's release. The number before the colon is the SP number.

| Release | Rows | Row: task |
|---|---:|---|
| Preview | 63 | 1: 1733; 5: 1731; 8: 1724; 9: 1724; 10: 1724; 11: 1724; 12: 1724; 13: 1750; 14: 1724; 18: 1766; 20: 1724; 21: 1733; 22: 1734; 23: 1728; 24: 1724; 26: 1728; 27: 1733; 29: 1725; 30: 1725; 31: 1725; 32: 1725; 33: 1725; 34: 1725; 35: 1734; 36: 1725; 37: 1725; 44: 1725; 48: 1754; 50: 1734; 51: 1734; 52: 1726; 53: 1726; 56: 1754; 57: 1754; 58: 1754; 59: 1726; 60: 1726; 65: 1728; 71: 1767; 72: 1767; 109: 1755; 116: 1755; 126: 1759; 127: 1746; 132: 1746; 133: 1756; 135: 1723; 148: 1732; 149: 1773; 150: 1753; 151: 1753; 153: 1781; 154: 1782; 159: 1733; 160: 1753; 161: 1753; 162: 1753; 169: 1766; 170: 1766; 171: 1766; 172: 1766; 173: 1760; 174: 1759 |
| Core | 29 | 38: 1796; 39: 1796; 40: 1797; 45: 1804; 54: 1796; 55: 1796; 61: 1796; 62: 1796; 64: 1797; 66: 1786; 75: 1786; 76: 1786; 78: 1789; 79: 1786; 82: 1787; 83: 1787; 84: 1787; 85: 1788; 87: 1806; 88: 1794; 89: 1794; 90: 1794; 91: 1791; 94: 1792; 95: 1792; 96: 1793; 98: 1793; 152: 1798; 157: 1798 |
| R2 | 28 | 15: 1826; 19: 1826; 25: 1823; 28: 1824; 41: 1827; 42: 1827; 46: 1828; 47: 1828; 49: 1824; 67: 1837; 68: 1834; 69: 1835; 70: 1836; 73: 1822; 74: 1834; 77: 1831; 80: 1837; 81: 1832; 86: 1832; 92: 1832; 93: 1834; 97: 1833; 99: 1838; 110: 1836; 165: 1820; 166: 1820; 167: 1820; 168: 1821 |
| R3 | 26 | 16: 1866; 17: 1866; 43: 1861; 63: 1871; 100: 1871; 101: 1865; 102: 1862; 103: 1861; 104: 1863; 105: 1863; 106: 1864; 107: 1864; 108: 1864; 111: 1870; 112: 1870; 113: 1870; 114: 1870; 115: 1870; 117: 1868; 118: 1867; 119: 1867; 120: 1869; 121: 1869; 122: 1869; 124: 1868; 125: 1868 |
| R4 | 13 | 4: 1880; 7: 1881; 128: 1882; 129: 1882; 130: 1882; 131: 1882; 134: 1883; 136: 1884; 155: 1886; 156: 1885; 158: 1887; 163: 1886; 164: 1888 |
| R5 | 12 | 2: 1895; 3: 1896; 6: 1903; 138: 1897; 139: 1897; 140: 1901; 141: 1898; 142: 1899; 143: 1896; 144: 1900; 145: 1899; 146: 1899 |
| Not applicable | 3 | 123, 137, 147 |

## 2. What the script found

- 165 tasks, no unknown dependency and no circle.
- 32 tables, each created by one task: 31 of the status page and one of the monitor's D1 history.
- 35 diagnostic codes, each created by one task.
- 29 commands, each created by one task.
- 11 top-level configuration keys, and the four sub-keys of `email` split between two tasks without overlap.
- 8 new environment variables, each created by one task. The rest are the monitor's own, the standard AWS ones, or named
  by the user in `status.yml`.
- 67 failure cases, each with a named test that is in the brief of its task.
- *Added by hand 2026-12-30 with the hub (1851 to 1859), and not in the counts above:* 9 tasks, 2 tables, 1 code, 3 commands, 11
  failure cases, 8 acceptance lines. The dependency table was read by a script again: no unknown dependency, no circle, and the
  longest chain through Core still has 25 tasks.
- Every route of appendix §D is created by one task. Public files were compared with appendix §E by eye.

## 3. What creates each shape

Each name has one task that creates it. Others may use or extend it.

### Tables

| Task | Tables |
|---|---|
| 1722 | `schemaStep`, `lease`, `page`, `publication`, `change`, `componentGroup`, `component`, `componentCheck`, `componentStatusSpan`, `componentDay`, `incident`, `incidentComponent`, `incidentUpdate`, `signal`, `feedSource`, `emergencyEntry`, `member`, `memberIdentity`, `session`, `signInAttempt`, `apiToken`, `rateCount` |
| 1725 | `componentClaim` |
| 1785 | `template`, `subscriber`, `subscriberComponent`, `suppression`, `notice`, `delivery`, `mailPause` |
| 1755 | `stoppedPart` |
| 1801 | `importItem`, `importedRow` |
| 1851 | `linkedPage`, `linkedPageRead` ([hub, H3.1][dh]) |
| 1708 | `_stainlex_monitor_day`, in the monitor's D1 schema |

### Keys of `status.yml`

| Task | Keys |
|---|---|
| 1739 | `publicUrl`, `adminUrl`, `publishTo`, `backupTo`, `monitorHistory`, `heartbeatUrl`, `trustedProxies`, `signIn` and all under it, `email.smtpUrl`, `email.from`, `teamAlerts` and all under it |
| 1785 | `subscriberUrl`, `email.replyTo`, `email.perSecond`, `email.perDay` |

### Environment variables

| Task | Variables |
|---|---|
| 1732 | `STAINLEX_STATUS_S3_ENDPOINT`, `STAINLEX_STATUS_S3_ACCESS_KEY_ID`, `STAINLEX_STATUS_S3_SECRET_ACCESS_KEY`, `STAINLEX_STATUS_BACKUP_S3_ENDPOINT`, `STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID`, `STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY` |
| 1762 | `STAINLEX_STATUS_TOKEN` |
| 1808 | `STATUSPAGE_API_KEY` |

`STAINLEX_MONITOR_S3_*` exist already; 1732 reads them for `monitorHistory`.

### Ports

| Task | Ports |
|---|---|
| 1720 | `IStatusDatabase`, `IPublishTarget`, `IStatusMailer`, `ISignInMethod`, `ITeamAlerter`, `IDnsLookup` |
| 1852 | `IGuardedFetch` |

### Diagnostic codes

The first column adds the row to the catalogue; the task in brackets raises the code first.

| Task | Codes |
|---|---|
| 1721 | `Status/ConfigInvalid` (1739), `Status/LiteralSecret` (1739), `Status/SecretMissing` (1739), `Status/HostsNotSeparate` (1739), `Status/SharedProvider` (1774), `Status/NodeTooOld` (1722), `Status/DatabaseUnusable` (1722), `Status/SchemaStepFailed` (1722), `Status/StoreWithoutConditions` (1731), `Status/StoreOnlyFromGoogle` (1771), `Status/PublishFailed` (1735), `Status/PublishContended` (1736), `Status/PublicAddressWrong` (1771), `Status/ForeignFile` (1736), `Status/EmergencyTakenIn` (1742), `Status/EmergencyConflict` (1742), `Status/EmergencyFieldRefused` (1738), `Status/NotCaughtUp` (1754), `Status/DatabaseBehind` (1742), `Status/OldPagesMissing` (1740), `Status/ModelTooNew` (1738), `Status/AdminUnreachable` (1762), `Status/FeedQuiet` (1763), `Status/CheckUnknown` (1763), `Status/ProxyNotTrusted` (1774), `Status/AlwaysOnline` (1774), `Status/AlertFailed` (1755), `Status/SignInMethodInvalid` (1756), `Status/BackupMissing` (1769), `Status/DrillDue` (1774) |
| 1723 | `Status/EditedMeanwhile` (1723), `Status/ChangeIdReused` (1723) |
| 1724 | `Status/TargetMissing` (1724), `Status/ChangeRefused` (1724) |
| 1774 | `Status/DiskNearlyFull` (1774), `Status/ClockWrong` (1774), `Status/CheckNotMade` (1774) |
| 1785 | `Status/MailPaused` (1791), `Status/MailLimitLow` (1793), `Status/SenderNotVerified` (1793), `Status/ImportIncomplete` (1802), `Status/NotYetHonoured` (1802) |
| 1851 | `Status/LinkedPageUnreadable` (1854) |

### Commands

| Task | Commands |
|---|---|
| 1739 | `status schema` |
| 1740 | `status publish`, `status preview` |
| 1741 | `status downtime add`, `status downtime change\|start\|finish\|cancel`, `status incident open`, `status incident update\|resolve`, `status component list\|set` (1762 adds the form that talks to the admin) |
| 1747 | `status sign-in-link` |
| 1748 | `status serve` |
| 1762 | `status incident list\|show`, `status draft list\|publish\|dismiss` |
| 1769 | `status backup`, `status restore` |
| 1771 | `status init` |
| 1772 | `status export` |
| 1774 | `status doctor` |
| 1794 | `status subscribers export\|delete` |
| 1806 | `status subscribers import` |
| 1808 | `status import statuspage` |
| 1859 | `status hub list\|add\|remove` |

### Routes

Each has its role, limit and scope in [appendix §D][a1].

| Task | Routes |
|---|---|
| 1768, 1751, 1752, 1750 | Screens 1 and 9; 2 and 3; 4 and 5; 6 |
| 1759, 1753 | Screens 7; 8 with `/settings/preview/<key>` |
| 1794, 1808, 1797 | Screens 10; 11; 12 |
| 1857, 1858 | Screen 13: `/status-hub`; `/status-hub/<id>` |
| 1749 | `/set-up` |
| 1745 | `/assets/<hash>.<ext>` and `/favicon.ico` on the admin port |
| 1747 | `/sign-in/link/<token>`, `/sign-out` |
| 1756 | `/sign-in`, `/sign-in/<method>`, `/sign-in/<method>/return` |
| 1748 | `/healthz` on the admin port |
| 1786 | `/subscribe`, `/confirm/<token>`, `/assets/<hash>.<ext>`, `/healthz` on the subscriber port |
| 1787 | `/leave/<token>`, `/manage`, `/manage/<token>` |
| 1760, 1761, 1795 | API: components and groups; incidents, maintenances, drafts and what theirs lacks; subscribers |
| 1762, 1774 | API: `preview`; `doctor` |
| 1859 | API: linked pages |
| 1824, 1825 | API: page, uptime, metadata; templates, postmortems, the other subscriber calls, the log |
| 1860, 1867, 1899 | API: `alerts`; `metrics`; `page_access_*` |

### Public files

| Task | Files |
|---|---|
| 1733, 1734 | `index.html`, `assets/`; `404.html`, `incidents/<id>`, `history`, `history/<yyyy-mm>`, `uptime` |
| 1729, 1735, 1738 | `site/<hash>.json`; `live.json`, `publish.json`; `emergency/<id>.json` |
| 1766, 1767 | All of `api/v2/`; `history.rss`, `history.atom` |
| 1822, 1820, 1821 | `maintenance.ics`; `embed.js`; `badge.svg` |

## 4. What can fail, and the test that shows it

The rows of [part 1 §2][d1], then the failure tables and points of the other sections. The list was drawn up by hand
from the design; the script checked that each test is in the brief it names.

| Failure | Task | Test |
|---|---|---|
| The product is down | 1764 | `has a draft and an alert within five minutes and nothing public` |
| The admin's host is down | 1743 | `puts an incident on the page while the server is dead and once in the database after` |
| The page is old and does not say so | 1737 | `says the page may be out of date after ten minutes` |
| The monitor stops | 1763 | `treats an old feed as quiet, never as down` |
| The identity provider is down | 1747 | `works with every provider and mail unreachable` |
| The mail provider is down | 1791 | `pauses the whole queue when the login is refused and costs nobody an attempt` |
| Slack is down | 1755 | `still sends the email when Slack is down` |
| The store refuses writes | 1735 | `keeps the last good page when the store refuses a write` |
| The store is down for good | 1740 | `publishes to another store and copies the old pages` |
| The CDN or DNS is down | 1740 | `gives the number of old pages it could not copy` |
| The admin's disk is lost | 1769 | `brings back incidents published after the backup` |
| Two people edit one incident | 1751 | `keeps my text when someone else posted first` |
| A double click | 1751 | `makes one update from a double click` |
| A retried request | 1723 | `gives the first result when the same change id comes twice` |
| A rush of sign-ups | 1786 | `posts an incident at the first try during 1,000 sign-ups a minute` |
| A rush of readers: page size | 1733 | `stays under 100 KB compressed and 1 MB raw with 1,100 components` |
| A setting or secret is missing | 1739 | `switches off only the part whose secret is missing` |
| An upgrade goes wrong | 1770 | `leaves the page alone when a step fails` |
| A pass stops halfway | 1735 | `ends with the same files after a stop at every write` |
| Two writers at once | 1736 | `ends right for two publishers in every order of their writes` |
| A writer dies halfway | 1736 | `starts from a clean base when another writer died halfway` |
| A store that a laptop cannot open | 1771 | `warns that a gs store leaves the laptop out` |
| A restart while reminders are due | 1754 | `repeats no reminder after a restart` |
| A store ignores conditions | 1731 | `refuses a store that ignores If-Match with StoreWithoutConditions` |
| The CDN keeps the old page | 1737 | `ends on the new page behind a CDN that is 30 seconds late` |
| An emergency file does not fit | 1742 | `joins a misfit to the timeline and shows a conflict` |
| An emergency file cannot be read | 1742 | `keeps an unreadable file and goes on with the next` |
| Downtime cancelled while the admin was away | 1754 | `does not start downtime that was cancelled from a laptop` |
| The CLI is older than the page | 1738 | `stops at a newer model and prints the npx line` |
| An old database is put back by hand | 1742 | `publishes nothing when the database is behind the page` |
| A check fails every other run | 1763 | `confirms a check that fails every other run` |
| A service goes up and down | 1764 | `makes one draft from two hours of flapping` |
| A failure outlasts its maintenance | 1764 | `opens a draft five minutes after maintenance that did not help` |
| A check cannot run | 1763 | `treats a skipped check as unknown and tells the team` |
| A quiet feed comes back | 1765 | `resolves nothing after one good run from a quiet feed` |
| Automatic incidents pile up | 1765 | `goes back to drafts after three in a day and says why` |
| Downtime ends while checks fail | 1754 | `stays in progress and asks when the checks still fail at the end` |
| The server slept through a start time | 1754 | `records a missed step with its planned time` |
| A late reminder | 1796 | `sends no reminder that is 15 minutes late` |
| A local time is missing or doubled | 1727 | `takes the first of a time that happens twice and offers the second` |
| The phone loses its signal | 1752 | `keeps what I typed after a lost signal` |
| The provider says slow down | 1791 | `pauses on a daily limit and quotes the provider` |
| One address fails for now | 1791 | `tries one address again after 1, 5, 15 and 60 minutes` |
| One address fails for good | 1791 | `quarantines after a permanent refusal` |
| Mail is stuck for hours | 1791 | `drops what is four hours old and counts it` |
| The process dies while sending | 1790 | `reaches everyone after a kill halfway, at most five of them twice` |
| The store is down when people must be told | 1799 | `starts the mail of an update within two and a half minutes with the store down` |
| The provider does not sign the headers | 1793 | `keeps sending off until DKIM covers both headers` |
| The daily limit is too low | 1793 | `warns when one update would pass the daily limit` |
| A backup is damaged | 1769 | `does not count a backup that fails its check` |
| A leave is newer than the backup | 1809 | `applies the leaves made after the backup before any mail` |
| An import stops halfway | 1807 | `goes on after a stop in every batch` |
| A list has no proof of consent | 1806 | `asks a CSV row without proof once and sends it nothing else` |
| Threat: a forged request | 1746 | `refuses a post from another origin` |
| Threat: a stolen session | 1746 | `ends a session at once when an owner says so` |
| Threat: private text in an emergency file | 1738 | `refuses a private field by name with EmergencyFieldRefused` |
| Threat: script in text | 1775 | `shows hostile text as text on the page, in the admin and in feeds` |
| Threat: guessing and flooding | 1746 | `answers 429 with Retry-After over the limit` |
| Threat: a made-up client address | 1745 | `believes X-Forwarded-For for the trusted number of proxies only` |
| Threat: reaching inside the network | 1801 | `calls no host but the one of the Statuspage API` |
| Threat: an image inside the network | 1803 | `fetches no image from a private address, nor after a redirect to one` |
| Threat: a typed address inside the network | 1852 | `refuses a name with one private address among public ones` |
| Threat: a DNS answer that changes | 1852 | `connects to the address it checked when the DNS answers differently the second time` |
| Threat: an answer without end | 1852 | `cuts an answer that unpacks to more than its limit` |
| A linked page answers with something else | 1853 | `takes HTML, an unknown indicator and a hub for no state` |
| A linked page stops answering | 1853 | `is unknown after five minutes without a good read` |
| A linked page has died and is still green | 1853 | `gives a stainlex page that is older than ten minutes no green state, and keeps its trouble` |
| Many linked pages are dead at once | 1854 | `gives those that answered the first turn when thirty are dead` |
| The admin of a hub is down | 1856 | `takes every linked state away when the page is out of date` |
| Somebody writes on a hub without the admin | 1855 | `publishes every linked state as unknown without the admin and calls no other host` |
| Two hubs list each other | 1853 | `takes HTML, an unknown indicator and a hub for no state` |
| A hub says that all is well and it is not | 1856 | `says all only when every page was read and is well` |
| Threat: the monitor's feed is public | 1774 | `finds a monitor feed that can be read without a key` |
| Threat: a forgotten check | 1745 | `fails the build for a route with no role` |
| Threat: a second account | 1756 | `makes no second person for a known email from a second provider` |
| Threat: a leaked store key, planted files | 1736 | `puts a foreign change back and reports ForeignFile` |
| Threat: the disk or a backup is taken | 1739 | `refuses a backup inside the public store` |
| Threat: a bad dependency | 1773 | `pins the base image by digest` |

The team's own HTML is a threat of Preview, with its tests in 1782. Its JavaScript is one of R4 and gets its tests in the
brief of 1886.

## 5. Acceptance

| Lines of [F50][f50] | Closed by |
|---|---|
| 1 | 1777 |
| 2, 10 | 1743, 1773 |
| 3 | 1737 |
| 4, 5 | 1752, 1727 |
| 6, 7 | 1764 |
| 8, 9 | 1765, 1763 |
| 11, 12 | 1754, 1742 |
| 13 | 1747, 1756 |
| 14, 15 | 1735, 1736 |
| 16, 17 | 1769, 1770 |
| 18 | 1766 |
| 19, 20, 21 | 1775; 1792 and 1799 for mail |
| 22 | 1776 |
| 23 | 1779 |
| 24, 25, 26 | 1790, 1799 |
| 27, 28 | 1786; 1787 and 1793 |
| 29, 30 | 1807 and 1803; 1806 |
| 31 | 1810 |
| 32 | 1813 |
| 33 | 1857, 1859 |
| 34 | 1855, 1856 |
| 35 | 1854, 1859 |
| 36, 37 | 1852, 1853 |
| 38 | 1853, 1857 |
| 39 | 1856 |
| 40 | 1808, 1859 |

[f50]: ../../02-spec/f50-status-page.md [d1]: f50-status-page-design-v1.md [a1]: f50-status-page-design-appendix-v1.md
[a2]: f50-status-page-design-appendix-2-v1.md [cv]: f50-status-page-coverage-v1.md [pl]: f50-status-page-plan-v1.md
[dh]: f50-status-page-design-hub-v1.md
