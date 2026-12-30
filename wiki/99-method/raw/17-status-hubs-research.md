---
title: Raw 17 — Status hubs (one page that shows the state of several status pages)
round: status-page
date: 2026-12-30
---

# Raw 17 — Status hubs (2026-12-30)

Research for a hub in the self-hosted [stainlex status page](../../02-spec/f50-status-page.md): one page that shows the
live state of several status pages. Every address below was retrieved on **2026-12-30**. Vendor pages are paraphrased.
"Tried" means that we made the request, or opened the page in a browser, on that day. What was not checked against a
primary source is **UNCONFIRMED**. This page is immutable once committed; corrections go in a new raw file. Statuspage
itself is in [raw 15](15-statuspage-atlassian-research.md), other vendors in [raw 16](16-status-page-market-research.md).

---

## 1. Atlassian's hub, https://status.atlassian.com

Read from the page's HTML, and tried in a browser.

- **It is an ordinary Statuspage page without components, and everything hub-like is custom HTML and JavaScript.** The
  headline calls it a "status page hub". Its header names 26 products by hand, each a card with a logo, a name, an empty place
  for a state, and a link in a new tab. One dividing line parts products from services such as support; there are no
  named groups, no search and no sum of the states.
- **The reader's browser reads every product.** A script in the custom footer goes through 26 page ids and fetches
  `https://<page id>.statuspage.io/api/v2/summary.json` for each: 26 requests and about 158 KB of JSON for one visit. It
  reads once, when the page opens.
- **What one card says,** in the order the script tries them:

  | What `summary.json` holds | The card |
  |---|---|
  | An incident that is open | "Active Incident", in the colour of the worst `impact` |
  | A maintenance that has left the state `scheduled` | "Active Maintenance" |
  | An `indicator` other than `none` | "Degraded Infrastructure" |
  | A maintenance that starts in less than an hour | "Upcoming Maintenance" |
  | None of these | "Operational" |

- **An incident can be open while the page says that all is well.** A comment in the script explains why it looks at the
  incidents too: a product page with an open incident and only green components would otherwise look fine, "which is
  wrong".
- **A product that does not answer leaves an empty grey bar for ever.** Tried: the request for Jira cut off and the one
  for Confluence answered with 503. Fifteen seconds later both cards still showed the loading bar. No word, no
  time. The script has no code for a failure, and neither has the library it uses (https://cdn.statuspage.io/se-v2.js).
  Without JavaScript no card has a state.
- **The hub's own JSON knows nothing of the products.** https://status.atlassian.com/api/v2/summary.json has no
  components and says "All Systems Operational", whatever the products say.
- **Subscribing at the hub** (email, SMS, RSS) follows the hub page only. Its feed holds incidents posted on the hub
  itself; the newest is planned work of April 2025. The article that announced the page says that notifications are set up
  product by product ([community, about 2019 to 2021](https://community.atlassian.com/forums/Agile-articles/Atlassian-s-status-page-got-a-makeover-subscribe-today/ba-p/1073903),
  read only as a search extract).
- **Statuspage does not sell this.** A customer asked how to build the same; the accepted answer is that support said it is no
  feature of the product
  ([community, 2022](https://community.atlassian.com/t5/Statuspage-questions/To-do-I-build-a-Status-page-hub/qaq-p/2123623),
  read only as a search extract).
- The Manage API lists the pages of an account: `GET /v1/pages` ([reference](https://developer.statuspage.io/)).

## 2. Other vendors

| Vendor | What it is | What one line shows, and the sum | Subscribing | A page that does not answer |
|---|---|---|---|---|
| [Sorry, "Collections"](https://www.sorryapp.com/multiple-status-pages/collections/) | A page over several Sorry pages, own logo, colours and domain. Free with more than one page | Name, state, the newest notice. One headline on top. Pages with trouble rise to the top | Once for all: the pages' subscribers move to the collection and choose services in one profile | Not said; all pages are its own |
| [Zunoy, "Status Hub"](https://zunoy.com/uptime/status-page/hub) | A page over several Zunoy pages, with links between them | Not described; incidents are rolled up | Not said | Not said |
| [incident.io, sub-pages](https://docs.incident.io/status-pages/sub-pages) | One parent page and a page for each region or product, out of one catalogue of components. Enterprise plan | A visitor moves between the pages. Its [API](https://docs.incident.io/status-pages/api) gives the parent a list `subpages` with a summary for each | Email, Slack and RSS on each | All pages are its own |
| [StatusHub, "Connected Hubs"](https://statushub.helpscoutdocs.com/article/84-connected-hubs-groups-services) | The other way round: several pages for several audiences out of one primary page | An incident on a shared service shows on every page that has it. No overview page is described | Only what is on that page | All pages are its own |
| [Better Stack, third-party services](https://betterstack.com/docs/uptime/status-pages/working-with-status-pages/third-party-services/) | Vendors from its own list as rows on a page. No address can be given | The state the vendor reports, with history; the name links to the vendor | Not possible for such a row; an incident of the vendor tells nobody | Keeps the last state for 15 minutes, then "Status not available". The sum then ignores the row; when every row is like that, the headline says it too |
| [Instatus, third-party components](https://instatus.com/help/components/third-party) | Vendors from its own list as components | Counts in the page's state, not in uptime | Opens and publishes an incident by default; telling subscribers is off by default | Not said |
| [StatusPage.me, dependency providers](https://statuspage.me/docs/status%20pages/status-page-dependency-providers) | Vendors from its own list | A switch for each: "affects overall" | Not said | "Unknown", which counts only with that switch on |
| [m0nitor](https://m0nitor.com/changelog/dependencies-that-mirror-third-party-status-pages) | Paste the address of a public status page and choose components | Not described | Quiet by default | Not said |
| [openstatus](https://github.com/openstatusHQ/openstatus/pull/2290) | A pull request, open since 2026-06-18: a section of its own for third-party services | Kept out of the page's own state and figures | "Deferred" | Not said |

No overview over several pages was found in the documents of Instatus, Better Stack, StatusPal, Hund or status.io. That is no
proof that there is none.

## 3. Large companies with many products

| Company | Lists | Groups | One line | On top | Following |
|---|---|---|---|---|---|
| [Google Cloud](https://status.cloud.google.com/) | Products by region in one table | Region tabs | A mark per product and region | "No broad severe incidents", time of the last update | JSON; a feed was not looked for. Security products and Looker have dashboards of their own, linked |
| [Google Workspace](https://www.google.com/appsstatus/dashboard/) | About 40 products | None | One mark a day for a week | "No incidents", time of the last update | Not checked |
| [AWS Health](https://health.aws.amazon.com/health/status) | Open events first, then services by region | Region | The event with service, region, severity | The number of open issues | RSS per event and service |
| [Microsoft](https://status.cloud.microsoft/) | Four product families | Family | A state, or only a link to where the state is | "All products are operational", time of the last refresh | RSS for each |
| [Azure](https://azure.status.microsoft/en-us/status) | Products by region; only for widespread incidents | Region | A mark | Active events | RSS |
| [Oracle Cloud](https://ocistatus.oraclecloud.com/) | Services by region | Region tabs | A mark | "All Systems Operational" | RSS |
| [Salesforce](https://status.salesforce.com/) | 21 products in 8 categories in its [JSON](https://api.status.salesforce.com/v1/products). Five are only links elsewhere, such as Slack's page | Category | Counts of incidents and maintenances | A list of current events, and a search by instance | By email, per instance (search extract of its help) |
| [Adobe](https://status.adobe.com/) | Five clouds, and a search over products | Cloud | "Available" | "All Adobe services are available" | "Manage subscriptions" in one place |
| [Zendesk](https://status.zendesk.com/) | 18 products | None | "No active incidents" | "No incidents with Zendesk" | One form, all or chosen products (search extract of its help) |
| [GitHub](https://www.githubstatus.com/) | Its own components; the pages of six regions of GitHub Enterprise Cloud are links in a component's text | None | — | "All Systems Operational" | Each page by itself. The regional pages run at another vendor (PagerDuty) |
| [Cloudflare](https://www.cloudflarestatus.com/) | One page for services and places | Service, continent | A state | "No major incidents" beside "2 Active issues" | One place |
| [HashiCorp](https://status.hashicorp.com/) | One page, products as groups | Product | 90 days of bars | "We're currently experiencing issues" | One place |
| [Zoho](https://us.zohostatus.com/) | One page a region, with every service | Product | A mark | — | Not checked |
| SAP | The trust centre asks for a sign-in | — | — | — | UNCONFIRMED |

**What they have in common.** A name, a state in one or two words, a link. A sentence on top. The time of the last check on
most. Groups by product family or by region. Links instead of states where the state lives elsewhere (Microsoft, Salesforce,
GitHub, Google). Almost all read their own database; only Atlassian's hub puts together separate pages.

## 4. What the public files of status pages look like

Tried with 27 hosts. `/api/v2/summary.json` and `/api/v2/status.json` are the one format that several vendors serve.

| Served by | Seen on | Differences |
|---|---|---|
| Statuspage | Jira, GitHub, Claude, Vercel, Twilio, Discord, Shopify, Zoom | All keys of raw 15 §9 |
| incident.io | OpenAI, HashiCorp, Linear, Notion, Perplexity | No `time_zone`; no `scheduled_maintenances`; **`incidents` is missing when there is none** |
| openstatus | status.openstatus.dev | All keys |
| Cloudflare's own | www.cloudflarestatus.com | All keys |
| Oracle's own | ocistatus.oraclecloud.com | Only `status.json`; `page` has a name and a time, no `id` and no `url`; `description` is "Normal Performance" |

- **Not in this format:** Instatus (`summary.json` with `page.status`), Better Stack (`index.json` with `aggregate_state`),
  AWS, Google Cloud, Azure, Stripe, GitLab, Zendesk, Adobe, Sorry, StatusPal, GitHub's regional pages.
- **An unknown address often answers 200 with HTML:** status.linear.app 573 KB, status.notion.so 727 KB, status.adobe.com,
  status.betterstack.com. So 200 alone proves nothing.
- **Pages move and redirect to other hosts:** status.shopify.com to www.shopifystatus.com, status.zoom.us to
  www.zoomstatus.com, status.instatus.com to instat.us.
- **Size of `summary.json`:** 1 KB to 22 KB for most, 130 KB Zoom, 174 KB Twilio, 202 KB Cloudflare.
- **Asking again cheaply:** Statuspage, openstatus, Cloudflare and Oracle send an `ETag`; the two incident.io pages looked at
  do not. Statuspage allows its copies to be ten seconds old, openstatus thirty.
- **From another site's script:** all but the HTML answers send `Access-Control-Allow-Origin: *`, Cloudflare's only when the
  request names an origin.
- **`indicator` was `minor` with one, two and more open incidents** (HashiCorp, Cloudflare, Twilio). A page with an open
  incident and `none` was not met on the day; Atlassian's script expects it (§1).
- What `indicator` says under maintenance stays UNCONFIRMED.

## 5. What people ask for and complain about

- **An overview over their own pages.** Uptime Kuma [#6028](https://github.com/louislam/uptime-kuma/issues/6028) (open since
  2025-08-02): "master" pages that show the state of other pages and link to them. A maintainer would take a clean version
  but not one instance watching another. Another user there gave up on keeping 50 vendors by hand.
- **Third-party states that did not come.** A Statuspage customer had to post an Auth0 outage by hand
  ([2021](https://community.atlassian.com/t5/Statuspage-questions/Third-party-feed-isn-t-triggering-update-to-our-page/qaq-p/1669176));
  another missed a GitHub incident because GitHub had not lowered a component
  ([2021](https://community.atlassian.com/t5/Statuspage-questions/Why-wasn-t-the-latest-GitHub-incident-included-as-an-incident-in/qaq-p/1478257)).
  Both read only as search extracts.
- **Vendor pages are late or too kind.** [Ask HN, 2025](https://news.ycombinator.com/item?id=45810127): most say that a person has to
  approve each update and that contracts hang on it. So a hub can only repeat what a page says, and should say that it does.
- **Subscribing once.** Atlassian's customers were told to repeat the subscription for each product
  ([community](https://community.atlassian.com/forums/Atlassian-Account-questions/Service-status-tracking-integration/qaq-p/1953812),
  search extract). Sorry sells the opposite as its main point.
- No request for a hub was found in Atlassian's public tracker (project STATUS, searched for "hub", "parent page",
  "aggregate"), nor in those of Kener, Gatus, cState, Upptime and Cachet.

## 6. What could not be confirmed

- The full text of the community threads: their pages give a program only the title.
- How many people use hubs. No figures were found.
- How SAP shows its products; whether StatusPal, Hund, status.io and Instatus have an overview.
- How often the vendors read third-party pages; only Better Stack says when it gives up.
