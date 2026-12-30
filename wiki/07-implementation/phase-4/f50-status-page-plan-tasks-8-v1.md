---
title: F50 status page plan, tasks 8 (v1) — R2 to R5 in outline (M27–M31, 1820–1904)
version: 1
status: approved by the user 2026-12-29
milestone: M27 to M31
---

# F50 status page plan, tasks 8

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The plan's rules (§5), gates (§6) and rulings
X-1 to X-11 (§8) apply to every task. In the Design column, 1, 2 and 3 are the parts of the design, A and A2 its
appendices.

## R2 to R5 — outlines (1820–1904)

One row a task. Each release gets full briefs, in the form of M22 to M26, when the one before it has shipped. "Extends"
means the row is already done in part.

### M27 — R2, channels and comforts

| Task | Goal | Depends on | Design | SP rows | Size |
|---|---|---|---|---|---|
| 1820 | `embed.js`: a banner on the team's own site while something is open or planned within 24 hours; position and colours on the tag | 1814 | [3 §11][d3] | SP-165, SP-166, SP-167 | S |
| 1821 | `badge.svg`, redrawn on each publish, and a page on using the open JSON | 1814 | [3 §11][d3] | SP-168 | S |
| 1822 | `maintenance.ics`; a cancelled downtime shows as cancelled | 1814 | [2 §8.3][d2] | SP-73 | S |
| 1823 | Correct a day's downtime; the page marks the day | 1814 | [2 §8.4][d2] | SP-25 | S |
| 1824 | API: page settings, uptime, incident metadata | 1823 | [A §D][a1] | SP-28, SP-49, SP-173 | M |
| 1825 | API: templates, postmortems, the other subscriber calls, the log | 1824, 1827, 1828, 1832 | [A §D][a1] | SP-173 | M |
| 1826 | Show a component only when degraded; remind the team of a forgotten one | 1814 | [2 §7][d2] | SP-15, SP-19 | S |
| 1827 | Template folders and twelve ready-made texts | 1814 | [2 §7][d2] | SP-41, SP-42 | S |
| 1828 | Postmortem drafts, taking one back, telling people by email | 1814 | [2 §7][d2] | SP-46, SP-47 | S |
| 1829 | More reminder times before downtime, such as 7 days and 1 day | 1814 | [2 §8.2][d2] | extends SP-55 | S |
| 1830 | Repeating downtime: weekly, every two weeks, monthly; one next occurrence at a time | 1829 | [2 §8.3][d2] | none (ours) | M |
| 1831 | Follow a single incident | 1814 | [2 §10.3][d2] | SP-77 | S |
| 1832 | Add one person by hand; send a confirmation again; put back or remove in bulk | 1814 | [2 §10.1][d2] | SP-81, SP-86, SP-92 | M |
| 1833 | The look of mail: logo, colours, a Markdown footer | 1814 | [2 §10.2][d2] | SP-97 | S |
| 1834 | A switch for each channel; webhook subscribers, signed, with the guarded fetch of 1852 (no redirect at all) and the failure mail | 1814 | [3 §14][d3] | SP-68, SP-74, SP-93 | M |
| 1835 | Slack subscribers, through an app the team creates from our file | 1834 | [3 §14][d3] | SP-69 | M |
| 1836 | Teams: subscribers, and the team's own alerts | 1834 | [3 §14][d3] | SP-70, SP-110 | S |
| 1837 | SMS through the team's provider, Twilio first; a typed code; STOP | 1834 | [coverage][cv] | SP-67, SP-80 | M |
| 1838 | A second mail and SMS provider; bounces and complaints reported later | 1837 | [2 §10.2][d2] | SP-99, extends SP-91 | M |
| 1839 | The `status` toolset in `stainlex mcp`; never `--without-admin`, `sign-in-link` or `restore` | 1825 | [3 §12][d3] | none (ours) | S |
| 1840 | M27 proof: docs, the route walk, a short review of the outgoing webhook calls by a person | 1820–1839 | [3 §15][d3] | — | S |

### M28 — R2, Cloudflare

| Task | Goal | Depends on | Design | SP rows | Size |
|---|---|---|---|---|---|
| 1845 | Spike: D1 takes the schema as written; the R2 store serves `/` through a rewrite rule | 1814 | [A2 §K][a2] | — | S |
| 1846 | The D1 adapter passes the contract suite of 1722 in Cloudflare's local runtime | 1845 | [1 §4.1][d1] | — | M |
| 1847 | The R2 store's binding as a publish target; the Worker entry with its Cron Trigger; a bundle with no `node:` import; Cloudflare's own DNS lookup | 1846 | [3 §20][d3] | — | M |
| 1848 | Cloudflare Email as a mailer, 600 messages a run | 1847 | [3 §20][d3] | — | M |
| 1849 | `init` for Cloudflare, the first owner through Cloudflare's API, daily backup | 1847 | [3 §20][d3] | — | M |
| 1850 | R2 gate: the Preview and Core acceptance on Cloudflare, a drill, docs | 1840, 1848, 1849 | [3 §20][d3] | — | M |

### M29 — R3, integrations and metrics

| Task | Goal | Depends on | Design | SP rows | Size |
|---|---|---|---|---|---|
| 1860 | One door in: `POST P/alerts`, feeding the rules of 1763 and 1764 | 1850 | [3 §14][d3] | none (ours) | M |
| 1861 | PagerDuty: signed webhooks, rules by service, alert fields in templates | 1860 | [3 §14][d3] | SP-43, SP-103 | M |
| 1862 | Opsgenie, both ways | 1860 | [3 §14][d3] | SP-102 | S |
| 1863 | VictorOps and xMatters | 1860 | [3 §14][d3] | SP-104, SP-105 | S |
| 1864 | Pingdom and New Relic alerts; a recipe for Pingometer | 1860 | [3 §14][d3] | SP-106, SP-107, SP-108 | S |
| 1865 | Email automation: a mailbox in front of the door | 1860 | [3 §14][d3] | SP-101 | M |
| 1866 | Third-party components: a component that follows one component of any `/api/v2` page, by the reader of 1854, with a list of vendors and an override | 1850 | [coverage][cv] | SP-16, SP-17 | M |
| 1867 | Metrics: their tables, the `metrics` API, back-fill, definitions from the import | 1850 | [A §D][a1] | SP-118, SP-119 | M |
| 1868 | Metric charts on the page, display settings, transforms, the monitor's response times | 1867 | [coverage][cv] | SP-117, SP-124, SP-125 | M |
| 1869 | Metrics read from Pingdom, New Relic and Datadog | 1867 | [coverage][cv] | SP-120, SP-121, SP-122 | M |
| 1870 | Recipes, each tried once: Jira, Jira Service Management, Zendesk, Intercom | 1850 | [coverage][cv] | SP-111, SP-112, SP-113, SP-114, SP-115 | M |
| 1871 | Posts to X with the team's own key, and the four switches for downtime | 1850 | [coverage][cv] | SP-63, SP-100 | S |
| 1872 | Slack team alerts: filters and more channels | 1850 | [coverage][cv] | extends SP-109 | S |
| 1873 | R3 gate: docs, proof, a short review of the new door by a person | 1861–1872 | [3 §15][d3] | — | S |

### M30 — R4, teams and look

| Task | Goal | Depends on | Design | SP rows | Size |
|---|---|---|---|---|---|
| 1880 | Several pages in one admin | 1873 | [1 §4.1][d1] | SP-4 | M |
| 1881 | Delete a page, undone within 60 days | 1880 | [coverage][cv] | SP-7 | S |
| 1882 | Roles per page: incidents, downtime, configuration | 1880 | [2 §9.3][d2] | SP-128, SP-129, SP-130, SP-131 | M |
| 1883 | Passkeys, and codes for the email link | 1873 | [2 §9.4][d2] | SP-134 | M |
| 1884 | Each person's own notifications | 1880 | [coverage][cv] | SP-136 | S |
| 1885 | Font files kept in the store, for the custom CSS of 1781 | 1873 | [3 §15][d3] | SP-156 | S |
| 1886 | Custom JavaScript, on the public host only; a sandboxed preview; Google Analytics through it | 1885 | [3 §15][d3] | SP-155, SP-163 | M |
| 1887 | Languages: the fixed words, and a second text per incident | 1873 | [3 §11][d3] | SP-158 | M |
| 1888 | Page analytics: subscriber counts; an optional counter without cookies | 1873 | [coverage][cv] | SP-164 | M |
| 1889 | R4 gate: a person's security review of custom JavaScript, proof | 1881–1888 | [3 §15][d3] | — | S |

### M31 — R5, private and audience pages

| Task | Goal | Depends on | Design | SP rows | Size |
|---|---|---|---|---|---|
| 1895 | The gate: a stateless server that draws the page from a private store | 1889 | [3 §14][d3] | SP-2 | M |
| 1896 | Filter the model before drawing: components and metrics per viewer, in page, feeds and JSON | 1895 | [3 §14][d3] | SP-3, SP-143 | M |
| 1897 | Viewer sign-in by OpenID Connect, with groups from the provider | 1896 | [3 §14][d3] | SP-138, SP-139 | M |
| 1898 | Viewers with an email link in place of a password | 1896 | [coverage][cv] | SP-141 | S |
| 1899 | Viewer groups, import and export; the `page_access_*` API | 1898 | [A §D][a1] | SP-142, SP-145, SP-146 | M |
| 1900 | See the page as one viewer does | 1899 | [coverage][cv] | SP-144 | S |
| 1901 | An IP allowlist at the gate, alone or with sign-in | 1895 | [coverage][cv] | SP-140 | S |
| 1902 | SAML in a package of its own, off by default, for viewers and the team | 1897 | [3 §14][d3] | extends SP-133, SP-138, SP-139 | M |
| 1903 | Change a page's type, with a warning about what becomes visible | 1896 | [coverage][cv] | SP-6 | S |
| 1904 | R5 gate: a security review of its own by a person, proof | 1899–1903 | [3 §15][d3] | — | S |

[f50]: ../../02-spec/f50-status-page.md [d1]: f50-status-page-design-v1.md [d2]: f50-status-page-design-2-v1.md [d3]:
f50-status-page-design-3-v1.md [a1]: f50-status-page-design-appendix-v1.md [a2]: f50-status-page-design-appendix-2-v1.md
[cv]: f50-status-page-coverage-v1.md [pl]: f50-status-page-plan-v1.md
