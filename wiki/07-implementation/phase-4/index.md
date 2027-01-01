---
title: Phase 4 pages
---

# Phase 4 pages

This folder holds the designs for phase 4 of **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration. Phase 4 is the Studio ([F43](../../02-spec/f43-studio.md)), the language
server ([F44](../../02-spec/f44-language-server.md)) and the status page ([F50](../../02-spec/f50-status-page.md)). Only
the status page has pages here so far: a design, reviewed, and a build plan, approved 2026-12-29.

| Page | What it covers |
|---|---|
| [Status page code survey v1](status-page-code-survey-v1.md) | What today's monitor gives a status page and what is missing: run history, uptime, alert channels, runners, package rules, free numbers. Facts only. |
| [F50 design v1, part 1](f50-status-page-design-v1.md) | The design in one minute, five steps to a live page, the architecture, what breaks at 3 a.m., packages, the store, publishing, writing without the admin. |
| [F50 design v1, part 2](f50-status-page-design-2-v1.md) | The monitor link, incidents, planned downtime and uptime, the admin and signing in, subscribers and the queue. |
| [F50 design v1, part 3](f50-status-page-design-3-v1.md) | The public page, CLI and API, import, later releases, security, operation, privacy, load, tests, Cloudflare, risks, and a table of what the first review changed. |
| [F50 look v1](f50-status-page-look-v1.md) | The approved look (2026-12-29), for whoever builds a screen: tokens in both themes, type, page shells, components, marks and bars, typed dates, words, accessibility, what a customer may override; with the [mockups](f50-status-page-mockups-v1/index.html). |
| [F50 design appendix v1](f50-status-page-design-appendix-v1.md) | The shapes: SQL tables, `status.yml`, commands, routes, public files, documents, the changes to the monitor (M22). |
| [F50 design appendix 2 v1](f50-status-page-design-appendix-2-v1.md) | Diagnostic codes, state tables, releases and milestones, sources, what is not confirmed, names to confirm. |
| [F50 design appendix 3 v1](f50-status-page-design-appendix-3-v1.md) | Public files (§E, with the contract of the page's script) and documents (§F), moved out of appendix 1. |
| [F50 design v1, the hub](f50-status-page-design-hub-v1.md) | One page that shows the live state of several status pages: choices, shapes, reading, honesty, threats. |
| [F50 coverage v1](f50-status-page-coverage-v1.md) | Every one of Statuspage's 174 features: which release covers it, how, and where ours does better. |
| [F50 plan v1](f50-status-page-plan-v1.md) | The build plan: what each release proves, milestones M22 to M31, order and lanes, the dependency table, rules for every task, gates, open points X-1 to X-11, risks, size. |
| [F50 plan, tasks 1](f50-status-page-plan-tasks-1-v1.md) | M22, monitor groundwork (1700–1711). |
| [F50 plan, tasks 2](f50-status-page-plan-tasks-2-v1.md) | M23, the store, the rules and the page (1720–1734). |
| [F50 plan, tasks 3](f50-status-page-plan-tasks-3-v1.md) | M23, publishing, and writing without the admin (1735–1743). |
| [F50 plan, tasks 4](f50-status-page-plan-tasks-4-v1.md) | M24, the admin, sign-in and the API (1745–1762). |
| [F50 plan, tasks 5](f50-status-page-plan-tasks-5-v1.md) | M24, the monitor link, operation and the Preview gate (1763–1780). |
| [F50 plan, tasks 6](f50-status-page-plan-tasks-6-v1.md) | M25, email subscribers (1785–1799). |
| [F50 plan, tasks 7](f50-status-page-plan-tasks-7-v1.md) | M26, the move from Statuspage, load and the Core gate (1800–1814). |
| [F50 plan, tasks 8](f50-status-page-plan-tasks-8-v1.md) | R2 to R5 in outline (1820–1904). |
| [F50 plan, tasks 9](f50-status-page-plan-tasks-9-v1.md) | M26, the hub (1851–1859). |
| [F50 plan, checks](f50-status-page-plan-checks-v1.md) | Which task covers each Statuspage row, creates each table, code, command and route, and tests each failure. |
| [F50 import from Instatus v1](f50-status-page-instatus-import-v1.md) | A second service for the import (1905–1912): what comes over and what cannot, how one new reader fills the present staging, what becomes neutral, consent, leaving, privacy, uptime, old addresses, tests, choices, and which release. **Proposed 2026-12-31, not approved.** |
| [F50 accessibility proof v1](f50-accessibility-proof-v1.md) | Task 1776: the 20 minutes with a keyboard and a screen reader, for somebody who has never used one, to be signed by the person who did them, which nobody has yet and the release does not wait for (D270); and what the machine checked on every page and state. |
| [M22 proof v1](m22-proof-v1.md) | The monitor groundwork (M22): each promise, the test that proves it, and what only a real cloud account can show. |
| [M23 proof v1](m23-proof-v1.md) | A page that is run without its admin (M23): each promise, the test that proves it, the measured sizes, and what is not proved. |
| [M25 proof v1](m25-proof-v1.md) | Emails to subscribers (M25): the whole life of a subscriber with the real command, each line of F50 about email with its test, the faults found, and what is not proved. |
| [Load proof v1](f50-load-proof-v1.md) | Task 1810: the numbers of design part 3 §18, measured with 1,103 components, 25,000 people and five years of incidents on a machine of 1 GB, and what does not hold. |
| [Security evidence for Preview v1](preview-security-evidence-v1.md) | For the person who reviews the admin (gate G3): what it is, what it protects against whom, how to start it, each threat with its tests, what is open, accepted and unchecked. Not reviewed by a person yet; the review follows the release (D270). |
| [Brief for the outside review v1](preview-review-brief-v1.md) | Task 1779, after the release (D270): two pages to send to a reviewer: what to protect, how to run it in ten minutes, where the sensitive code is, what we are least sure of, what comes back, and six days of work. |
| [The outage drill v1](preview-drill-v1.md) | Task 1778, gate G2: what to have ready and what it costs, what an agent does the day before, ten steps with what must happen and a box for the time, and the clean-up. **Held 2026-12-30 in a short version, passed, not signed:** an agent typed all but the sign-in and the publishing. |
| [The outage drill, its record v1](preview-drill-record-v1.md) | Held 2026-12-30: what a person did and what an agent did, what was milder than the script, five surprises, the log of the page. |
| [The second drill v1](core-drill-v1.md) | Task 1812, gate G5: emails through a real provider into real mailboxes, a real import from Statuspage, a machine that loses its power while mails go out, a restore, and the hub on real pages. 26 steps with who does them, what must be seen and empty boxes. **Prepared 2026-12-31, not held.** |
| [Preview proof v1](preview-proof-v1.md) | Task 1780: acceptance 1 to 22 of F50, one line each with the test that proves it, the real-world drill, the run and the date; what is not proved (line 1 and the person's part of 22). |
| [Core proof v1](core-proof-v1.md) | Task 1814: acceptance 1 to 40 of F50, one line each with the test that holds it today or the step of the second drill; what is not proved (lines 1, 23, 32 and a part of 40), what was found, and what a person must still do before release 0.6. |
| [The outage drill, its preparation v1](preview-drill-preparation-v1.md) | For the agent, the day before: images, server, settings, yesterday's backup, and what it measures alone. Done 2026-12-30, with the measured times. |

The decisions are in [decision log, phase 4, F50](../../06-decisions/decision-log-phase-4-f50-v1.md), and the move from
Atlassian in [from Atlassian Statuspage](../../04-migration/from-atlassian-statuspage-v1.md).
