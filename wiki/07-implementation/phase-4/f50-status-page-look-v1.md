---
title: F50 status page look (v1) — tokens, components, words and what a customer may override
version: 1
status: approved by the user 2026-12-29
milestone: M23 to M26 (Preview and Core); custom CSS and HTML in Preview (D263), custom JavaScript in R4
---

# F50 status page look

The approved look of the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the self-hosted replacement
for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. It is for whoever builds a
screen of the public page or the admin. Follow it and there is nothing to ask. Where the
[design](f50-status-page-design-3-v1.md) says otherwise about the look, this page is newer (§12).

**The idea.** A status page that belongs to stainlex.dev: the same dark green, type and panels, and so little colour that
the only colour on the page is the news.

## 1. The mockups

Open them from disk. They are the source for every value and class name here: copy from them, and change this page and
them together. Larkmoor and Haverstock Pay are invented.

| File | Shows |
|---|---|
| [index.html](f50-status-page-mockups-v1/index.html) | Links to every screen and state, dark and light |
| [page-incident.html](f50-status-page-mockups-v1/page-incident.html), [one component](f50-status-page-mockups-v1/page-incident-one-part.html), [page-ok.html](f50-status-page-mockups-v1/page-ok.html), [page-downtime.html](f50-status-page-mockups-v1/page-downtime.html) | The public page |
| [admin-home.html](f50-status-page-mockups-v1/admin-home.html), [admin-incident.html](f50-status-page-mockups-v1/admin-incident.html), [admin-downtime.html](f50-status-page-mockups-v1/admin-downtime.html), [admin-sign-in.html](f50-status-page-mockups-v1/admin-sign-in.html) | The admin |
| [overrides.html](f50-status-page-mockups-v1/overrides.html) | The incident page as another brand, by [one short stylesheet](f50-status-page-mockups-v1/overrides.css) and its own header and footer |
| [status.css](f50-status-page-mockups-v1/status.css), [admin.css](f50-status-page-mockups-v1/admin.css) | The styles. The public page loads the first; the admin loads both |
| [downtime.js](f50-status-page-mockups-v1/downtime.js) | How typed dates are read, and the live read-back |

**Only in the mockups:** `mockup.js`, `.view` and `.views` (several states in one file), `data-keep`, and states opened
by `:target`. In the product the server draws one state.

## 2. Rules above all others

1. **One hierarchy:** what is wrong, since when, what is affected. Everything else steps back.
2. **Colour only for news.** A healthy page is monochrome with one green. "Operational" is muted text beside a green mark.
3. **A state is a small mark and a word.** Never a badge, a filled pill or a coloured panel.
4. **One highlighted phrase per page,** in the headline of the public page. None in the admin.
5. **Light and dots only behind the headline** of the public page. The admin has neither.
6. **Every value is a property from §3.** No colour, size or space is written in a component. If one is missing, add a
   property here first.
7. **Nothing needs a script.** A script may only save time.
8. **No inline styles,** so the content security policy can refuse them.

## 3. Tokens

All in the first block of `status.css`, on `:root`. `light-dark(light, dark)` holds both themes. Dark is the default;
`<html data-theme="light">` is light and `"auto"` follows the reader's device. The team picks one in the settings.

| Property | Light | Dark | For |
|---|---|---|---|
| `--status-surface` | `#f6f9f7` | `#0a110d` | The page |
| `--status-panel` | `#ffffff` | `#0f1813` | Panels |
| `--status-inset` | `#f0f5f2` | `#0a110d` | A preview or a segment track inside a panel |
| `--status-field` | `#ffffff` | `#0a110d` | Inputs |
| `--status-line` | `#dde6e1` | `#1f2a24` | Hairlines |
| `--status-line-strong` | `#c3d0c9` | `#33433a` | Secondary buttons, messages, the timeline |
| `--status-control-line` | `#7b8d83` | `#5f7469` | The edge of an input: 3:1 on a panel |
| `--status-text` | `#0e1a14` | `#e8f2ec` | Text |
| `--status-text-soft` | `#33443b` | `#b3c2b9` | The line under the headline |
| `--status-text-muted` | `#51635a` | `#9aaba1` | Second-rank text |
| `--status-accent` | `#0c7552` | `#34c38f` | Links, ticks |
| `--status-on-accent` | `#ffffff` | `#0a110d` | The tick itself |
| `--status-focus` | `#0c7552` | `#b8f25c` | Focus ring, selection |
| `--status-button` | `#0e1a14` | `#e8f2ec` | The primary button |
| `--status-on-button` | `#ffffff` | `#0a110d` | Its text |
| `--status-ok` | `#0c7552` | `#34c38f` | Operational |
| `--status-degraded` | `#7d5a00` | `#d8c369` | Degraded performance; questions |
| `--status-partial` | `#a3470c` | `#eda473` | Partial outage |
| `--status-major` | `#b3261e` | `#ff8a7a` | Major outage; errors; destructive actions |
| `--status-maintenance` | `#33443b` | `#b3c2b9` | Under maintenance: neutral, since planned work is not trouble |
| `--status-bar` | `#4a9c7b` | `#267a5a` | A good day in the bars |
| `--status-bar-none` | `#7b8d83` | `#7b8d83` | A day with no information |
| `--status-highlight-from`, `-to` | `#0c7552`, `#3f7d10` | `#34c38f`, `#b8f25c` | The highlighted phrase, left to right |
| `--status-glow` | `rgb(15 157 110 / 0.12)` | `rgb(15 157 110 / 0.24)` | Light behind the headline |
| `--status-dots` | `rgb(15 157 110 / 0.28)` | `rgb(52 195 143 / 0.42)` | Dots behind the headline |

The dark values are the website's own. The website has no light theme and no amber: the light values, `degraded` and
`partial` were made for this page. The two dark ambers are steps between the brand's lime and its danger colour.

**Type.** Host Grotesk for text, Martian Mono for figures: times, dates in a list, percentages, ids. A time inside a
sentence stays in Host Grotesk. Both are the files the monitor already embeds, weights 400 to 600
([notice](../../../packages/monitor/fonts/NOTICE)).
Both draw a hyphen as wide as a dash, so two faces named `Status Hyphen` and `Status Mono Hyphen` take over that one
character from the system's fonts.

| Property | Value | For |
|---|---|---|
| `--status-font`, `--status-font-title`, `--status-font-mono` | see the file | Text, the public headline, figures |
| `--status-size-title` | 30 to 48 px, weight `--status-weight-title` (400), tracking -0.04em | The public `h1` |
| `--status-size-lede` | 18 to 24 px, line 1.35 | The line under it |
| `--status-size-heading` | 20 to 24 px, weight 400 | An incident's name |
| `--status-size-body` | 16 px, line 1.6 | Text people read; panel titles, weight 500 |
| `--status-size-small` | 14 px | Rows, buttons, navigation, admin text |
| `--status-size-label` | 13 px | Hints, labels of one field, a component's description |
| `--status-size-figure` | 12 px | Mono only. **Nothing is smaller than 12 px, on any screen** |

The admin's `h1` is 24 to 28 px, weight 500. Weights are 400, 500 for emphasis and titles, 600 for the brand's name only.

**Space and shape.** `--status-space-1, 2, 3, 4, 5, 6, 8, 12, 16` are multiples of 4 px, by their number. `--status-gutter`
is 16 to 32 px, `--status-width` 72rem. Between panels: `space-6`. Inside a panel: `space-5` at the sides, `space-6` in an
incident, `space-3` on a phone. `--status-radius` is 6 px for controls, `--status-radius-panel` 10 px for panels and
messages. `--status-control` is the height of buttons and inputs, `--status-target` the least height of anything else
that can be pressed: 40 and 28 px with a mouse, both 44 px on a phone or any touch screen. `--status-ease` is 200 ms.

**Depth** comes from surfaces and hairlines. There are no shadows, except under an open list.

## 4. Page shells

**Public page.** The order is the same at every width, in the HTML and on the screen:

`.status-header` → `.status-notice` (when needed) → `.status-hero` → open incidents → downtime running or within 7 days
→ components with their uptime → other status pages the team lists → planned maintenance → past 14 days → get updates → `.status-footer`

During an incident, "Get updates" is therefore last on a phone; on a wide screen the header has a button to it. With
nothing planned within 7 days, the planned panel says "Nothing in the next 7 days. Later:" and lists what is known. With
nothing planned at all it says "Nothing is planned."

- `.container` holds the width. `.status-main` is a grid of panels. `.columns` puts two side by side from 1024 px
  (`.columns-even`: 1.2 to 1). Panels in one row share their height, but "Get updates" keeps its own: beside a long "Past 14
  days" it would be a tall empty box.
- `.status-hero` takes `.is-ok`, `.is-degraded`, `.is-partial`, `.is-major`, `.is-maintenance` or, on a hub, `.is-unknown`. The
  class sets the colours of `.highlight`, and dims the glow during an incident.
- The team's own headline, if they wrote one, is a small muted line above the `h1`. Their description is only the page's
  `<meta name="description">`.
- `.status-facts` under the headline: "Started", "Last update", "Impact" in an incident; "Started", "Ends" in downtime;
  "Last trouble", "Next maintenance" on a good day. Never a figure that a page nobody refreshed would get wrong, such as
  "for 32 minutes".

**Admin.** `.admin` is a 15rem side menu (`.admin-side`) and `.admin-main`, at most 70rem wide. Under 1024 px the menu is
a native popover behind a "Menu" button, with no script. "Report a problem" stands above the menu on every screen for whoever
may report, and beside the "Menu" button on a phone. The menu goes by how often a screen is used; what only owners open is a
group of its own. A form that is seldom used is folded away under its heading. A screen is a `.page-head` (the `h1`, a state, buttons on the
right) and panels. With a second column, the left one is what the person came to do, and the right one (21rem, or
`.columns-even`) is context: a preview, what happens next, what is planned.

**Sign in.** `.door`: one 23rem column, no panel, each provider with its logo in one colour.

## 5. The headline's words

It names what is affected. Statuspage's own sentence ("Minor Service Outage") is only in `/api/v2`, which tools read.

| When | Headline (highlighted phrase in bold) | Line under it |
|---|---|---|
| All well | All systems **operational** | All 7 components of Larkmoor are working. |
| One component | Payments API: **partial outage** | The other 6 components are working. |
| Two | Payments API and one more component are **affected** | Payments API: partial outage. Webhooks: degraded performance. The other 5 components are working. |
| Three or more | Payments API and 2 more components are **affected** | The first three by name and state, then "and 4 more" |
| Every component | All 7 components are **affected** | As above |
| Downtime running | **Planned maintenance**: Payments API | Planned work until 18:00. The other 6 components are working. |
| An open incident with no component | The incident's name, nothing highlighted | All 7 components are working. |

**A hub,** a page with only a list of other status pages, speaks about that list ([hub design](f50-status-page-design-hub-v1.md)
H6, which has every sentence). `/api/v2` has the same headline as plain text. Links without a state are never counted, and the
line under the headline says "All 23 status pages below" only when there is none of them.

| When | Headline | Line under it |
|---|---|---|
| All well | All systems **operational** | All 23 status pages below report no trouble. |
| Several | Larkmoor Payouts and one more are **affected** | The first three by name and state, those that do not answer, the others |
| Some do not answer | 22 of 23 **operational** | Larkmoor Terminal has not answered since 14:02. The other 22 report no trouble. |
| None answers | No **current information** | No status page below has been read since 14:04. Open one to see how it is. |
| Only links | Status pages of Larkmoor, nothing highlighted | This page has no state of its own. Open one to see how it is. |

- The highlighted phrase is always the state, in the colours of the worst one.
- The component named first has the worst state; between equals, the first on the page.
- An incident goes before downtime. The page's `<title>` is the headline, then the page's name.

## 6. Components

| Class | What it is | States and rules |
|---|---|---|
| `.panel`, `.panel-header`, `.panel-title`, `.panel-link`, `.panel-body`, `.panel-footer` | The one surface: hairline border, 10 px radius. Header: title left, one muted fact or link right | A panel is never inside a panel. Inside, use rows, `.preview` or hairlines |
| `.state .state-<name>` | Mark and word (§7) | `ok`, `degraded`, `partial`, `major`, `maintenance`, `scheduled`, `unknown` |
| `.button` | Primary: a light fill in the dark theme. One per form | `.button-secondary` outline, `.button-quiet` text only, `.button-danger` red text, `.button-destructive` red fill and only inside a question, `.button-small` |
| `.label`, `.sub-label`, `.input`, `.hint` | A field: label above, hint under | Hover: stronger edge. Focus: ring. Error: `aria-invalid="true"` and a `.field-error` under it, tied by `aria-describedby` |
| `select.input` | Our chevron; the open list is ours too where `appearance: base-select` exists | Elsewhere the system's list opens |
| `.choice` | A checkbox or radio with its text; the whole row can be pressed | Ticked: the accent |
| `.part-choices` | Components to tick, two columns, "Everything" last | A ticked cell is faintly lighter |
| `.segments` | One of 2 to 4 words, such as an incident's state. Two rows on a phone | Radios underneath |
| `details` and `summary` with `.icon-chevron` | Anything folded away | The chevron turns down |
| `.message` | What the last action did (`role="status"`), a question (`.message-ask`) or a problem (`.message-bad`) | Only its mark has a colour. Buttons in `.actions` |
| `.confirm` | A question before an act that cannot be taken back (§8.3) | A `details`, closed |
| `.event-head`, `.event-title`, `.event-when`, `.event-parts` | An incident or downtime: state, name, window, components | `.event-wide` with `.event-side`: from 1024 px the updates stand beside it |
| `.timeline`, `.timeline-item`, `.timeline-state`, `.timeline-text` | Updates, newest first. The newest has a filled dot and full-strength text; older ones are muted | "edited" after the state |
| `.part-group`, `.part`, `.part-name` | Components in groups that fold. A description is one muted line under the name, of a component and of a group alike, 13 px | A group with trouble is open |
| `.linked-list`, `.linked-page`, `.linked-logo`, `.group-sum` | Other status pages: the rows of `.part` in two columns from 1024 px, a 24 px logo, the name as a link, the state. `.has-news` has the state under the name on a phone | Up to 30 lines groups are open. From 31 on only those with news are, and each says its sum. Once the page is out of date, every state is "No information" |
| `.uptime-bars`, `.uptime-axis`, `.uptime-legend`, `.uptime-words` | §7 | |
| `.past`, `.past-head` | One past event: name, date, text, state | |
| `.subscribe`, `.feeds` | Sign-up and feeds. Each feed has its logo before its words | The components appear when "Only these components" is chosen, by CSS |
| `.rows`, `.row-title`, `.details`, `.steps` | Admin lists: rows; label and value; time and what happens | |
| `.preview`, `.preview-title`, `.preview-parts` | The exact public text before it is published | Always the same words the page will show |

**Lists that are empty** say so in one muted sentence in the same panel: "Nothing is waiting."

## 7. Marks, icons and bars

**Marks.** Each state has its own shape, so it can be read without colour.

| State | Mark | Public word |
|---|---|---|
| `ok` | Circle with a tick | Operational; Resolved; Completed |
| `degraded` | Triangle with a line | Degraded performance |
| `partial` | Circle, half filled | Partial outage |
| `major` | Circle with a cross | Major outage |
| `maintenance` | Circle with two bars | Under maintenance; In progress |
| `scheduled` | Clock | Scheduled; Planned window now |
| `unknown` | Circle with a dash | Cancelled; No information |

An open incident's state (Investigating, Identified, Monitoring) takes the mark of its worst component.

**Icons** are one set: a 16 by 16 grid, no fill, a 1.4 stroke with round ends, `currentcolor`. They are drawn in the
mockups' `<symbol>` elements. A page carries only the ones it uses, in one sprite at its top. A new icon follows the same
grid. No icon font, no emoji, no pictures of people or things. Beside a word an icon is `aria-hidden`; alone it does not
appear.

The logos `icon-feed` (RSS, and Atom too, as every reader shows it) and `icon-json` are the exception to the line set (added
2026-12-29): the marks of Simple Icons 16.40.0 (CC0-1.0), unchanged, in `currentcolor`, 13 px in the same grid; its "Atom" is a text
editor and is not used. Statuspage's own tile, in its colours, is before its name in the import only (`status-server/logos/NOTICE`).

**Uptime bars.** 90 days, the newest on the right, in whole pixels so that every bar is equal.

| Day | Height | Colour | Drawn as |
|---|---|---|---|
| No trouble | 18 px | `--status-bar` | The background of `.uptime-bars` |
| Degraded, partial, major | 24 px | The state's | `<i class="day-82 state-degraded"></i>` |
| No information | 4 px, a stub | `--status-bar-none` | `<i class="day-0 days-31 is-unknown"></i>` |

- `day-0` is the oldest day, `day-89` today. Days next to each other with the same state are **one** element with
  `days-<n>`. So a component without trouble has no element at all, and 1,100 components stay small.
- A day takes the worst state it had. Maintenance alone is no trouble (design part 2 §8.4).
- Bar and gap: 3 and 3 px from 1024 px wide, 2 and 1 px below, 1 and 1 px under 390 px. The percentage is always beside
  them, in mono.
- The bars are one image for a screen reader: "Webhooks: 2 days with trouble in the last 90 days." A bar is too thin to
  press, so the links to incidents are in "Days with trouble, in words", under the legend.

## 8. Behaviour

### 8.1 Typed dates and times

Plain text fields, because a browser's own date field shows the device's format, not ours. The label carries the example:
"Date, like 10 Jan 2027" and "Start, like 22:00". What we write back is always `10 Jan 2027` or "Sunday 10 January 2027",
and `22:00`.

| | Accepted | Refused |
|---|---|---|
| Date | `10 Jan 2027`, `10 January 2027`, `Jan 10, 2027`, `10th Jan`, with a weekday before it if it is the right one; `10 Jan` (the next one; for an incident, which has happened, the latest past day, today included); `2027-01-10`; `today`, `tomorrow`; `13/01/2027`, `01/13/2027` and `13.01.2027`, where only one reading exists | `10/01/2027` (two readings), a year of two digits, a weekday alone, a day that does not exist |
| Time | `22:00`, `22.00`, `2200`, `9:30`, `10 pm`, `10:30pm` | `22` alone, `24:00`, `noon`, `midnight` |

Case, commas and extra spaces do not matter. Month and weekday names are those of the admin's language, and English.

**The read-back** says what was understood: "Sunday 10 January 2027, 22:00 to 23:00. 22:00 UTC. 17:00 in New York, the
page's time." It names another day where the day differs, and both offsets when the clocks change inside the window.

- **With the script** it follows the typing (`aria-live="polite"`), and an error appears when the person leaves the field.
- **Without it** the server reads the fields by the same rules. The form sends back the read-back it last showed, in the
  hidden field `readBack`. If that is not what the server reads, nothing is saved: the form returns with "We read this as
  … Is that right?" and the button "Yes, schedule it".
- **Two readings:** "Which day is 10/01/2027?" with both days to choose from.
- **Not readable:** the field keeps the person's text, and says `"next week" is not a date we can read. Write it like 10
  Jan 2027.`

`LocalTimeService` (task 1727) reads only `YYYY-MM-DDTHH:mm`. A reader of these forms stands in front of it, shared by the
server and the browser script. The same fields are used for an incident's start and end.

### 8.2 Saying what will happen

- Before a button that emails people, one sentence says how many and when. The number is on the button when the act is
  only that: "Resolve and tell 469 people".
- After it, a message: "**Scheduled.** It is on the page in about a minute. 412 people are being told."
- In a release without email, every sentence and switch about telling people is absent, not disabled.

### 8.3 Acts that cannot be taken back

Cancelling downtime asks once, on the same page. "Cancel this downtime" is a closed `.confirm`; opening it shows "**Cancel
Database upgrade?** 412 people get an email that says so. It cannot be brought back." with "Cancel it and email 412
people" and "Keep it". Without email: "Cancel it". Deleting an incident works the same way and asks for its name. Nothing
else asks: extending, finishing, publishing and resolving are one press.

### 8.4 Motion

Colours and the chevron change in 200 ms. Nothing else moves, nothing plays by itself, and content that is swapped in does
not animate. With reduced motion there are no transitions.

## 9. Words

- **Component** is the one word for what can fail: on the public page, in the admin, in the feeds and in the API. The class
  names `part` and `parts` are older than this rule and stay, because customers' stylesheets use them.
- Sentence case. Short, plain sentences. No exclamation marks, no apology, no "oops".
- A button says what happens: "Schedule downtime", "Publish", "Post update". The message after it uses the same verb.
- 24-hour times. A day in a sentence has its weekday and full month; in a list it is `10 Jan`. Each screen says once whose
  time it shows. In the admin that is the person's own, with the page's time named beside it where readers see the same times. A
  preview has the page's time.
- Every fixed word comes from the one table of design part 3 §11.

## 10. Accessibility and weight

- WCAG 2.2 AA. Text is at least 4.5:1 and marks, bars and the edges of fields at least 3:1, in both themes. The highlighted
  phrase counts as large text and passes 3:1 at both ends (changed 2026-12-30; light "operational" has 4.15:1).
- One `h1`, and an `h2` in every panel. On the public page a panel is a `section` or `article` named by that `h2`. A skip
  link is first.
- Focus is a 2 px ring in `--status-focus`, 2 px away. It is never removed.
- After an act the message takes the focus, after an error the first field or choice that has one. The message
  has no ring, since it cannot be pressed.
- What is chosen is never told by a tint alone: in the public menu it has weight 500, and in forced-colour mode a tick, a
  segment and the open page take the reader's own highlight or an underline.
- The title of an event is a link of 44 px on a touch screen: the room is padding of the inline link, so no line moves.
- Reading order is the HTML's order. No `order`, and no grid area that changes it between panels.
- No sideways scrolling from 320 px up. The page works at 200% zoom.
- Bars keep their colours in forced-colour mode and in print.

| | Raw | Compressed |
|---|---|---|
| Front page, 7 components | 14 KB | 4 KB |
| Front page, 1,100 components without descriptions | 467 KB | 16 KB |
| Front page, 1,100 components, each with a description and trouble: the worst case | 574 KB | 19 KB |
| `status.css` | 29 KB | 7 KB |
| Two fonts, cached for a year | 44 KB | 44 KB |

The budget of the front page (design part 3 §18) is 100 KB compressed, which is what a reader downloads, and 1 MB raw; a test
holds the worst case to it. A row without a description may not grow past 440 bytes. The page asks no other
host for anything. `light-dark()` needs Chrome 123, Safari 17.5 or Firefox 120; older browsers get the text without our
colours.

## 11. What a customer can change

| Level | What | From |
|---|---|---|
| Settings | Name, logo, a second logo for a dark page, favicon, headline text of the page, links, theme (dark, light, auto), and one accent colour | Preview |
| Settings | The "Powered by" line, which can be hidden | Core |
| Their own CSS | One stylesheet, loaded after ours, on the public page only (D263) | Preview |
| Their own HTML | A header and a footer, in place of `.status-header` and `.status-footer`, without scripts (D263) | Preview |
| Their own JavaScript | On the public page only, after a security review | R4 |

**Name and logo** stand wherever ours could: in the header of the page, in the admin's menu, on its sign-in screen and on every
page that says no. Without a logo the name stands alone, and without a favicon the tab shows its first letter. Our mark is in
the "Powered by" line only. A logo is 28 px high. For one that shows the name already, a switch
hides the name beside it, and the name becomes the text of the image. The admin follows the page's theme.

**The accent colour** is the one colour a team sets, and everything a reader meets follows it (the user, 2026-12-30): the public
page, the emails, the pages to confirm, change and leave, and the letter in the browser's tab. The rest is worked out from it, in
one place, `resolveBrandColours`:

- Links, ticks and the focus ring take the colour, or its nearest shade in which a link can be read on that theme.
- The primary button takes the very colour, with white or dark text, whichever is easier to read, and an edge where it would be lost.
- The light and the dots behind the headline take it too, and the neutrals (backgrounds, lines, text) lean to its hue instead of
  our green; for a brand without a hue they are plain greys. No contrast gets less than the approved one.

It never colours a state or the highlighted words of the headline, because there a colour is news: the page of a red brand must
not look like an outage. No colour is refused, whatever the theme (the user, 2026-12-30): where links take another shade, one line
below the field says so, and the preview shows it. Without a colour everything stays as approved.

The light in the accent changes the brightness of the page as much as the green one, and never more. Contrast depends on
brightness alone, so the texts on it can be read as well with any colour.

**Statuspage's twelve colours** are not settings here (changed 2026-12-30, task 1798). An import takes the link colour as the
accent colour; whoever wants the others sets the properties in their own CSS.

**Their own CSS** can set any `--status-*` property: one value holds for both themes, `light-dark()` gives two. That is
enough for another brand, as `overrides.css` shows. For more, these class names are **promised**: they keep their meaning
until a new major version, and a removal is announced in the changelog one minor version before.

- **Page:** `status-header`, `status-brand`, `status-nav`, `status-notice`, `status-hero`, `highlight`, `status-lede`,
  `status-facts`, `status-main`, `status-footer`, `status-links`, `powered-by`, `container`, `columns`
- **Surfaces:** `panel`, `panel-header`, `panel-title`, `panel-link`, `panel-body`, `panel-footer`
- **States:** `state`, `state-ok`, `state-degraded`, `state-partial`, `state-major`, `state-maintenance`,
  `state-scheduled`, `state-unknown`, and on the hero `is-ok`, `is-degraded`, `is-partial`, `is-major`, `is-maintenance`
- **Events:** `event-head`, `event-title`, `event-when`, `event-parts`, `timeline`, `timeline-item`, `timeline-state`,
  `timeline-text`, `past`, `past-head`
- **Parts:** `part-group`, `part`, `part-name`, `uptime-bars`, `uptime-legend`, `is-unknown`, `figure`
- **Forms:** `subscribe`, `label`, `input`, `choice`, `button`, `button-secondary`, `feeds`

Not promised: every class of `admin.css`, `day-*` and `days-*`, the nesting, and any class not in this list. A selector is
one class deep where it can be, so one class of theirs, loaded later, wins.

It has up to 100 KB. It may use files of the page's own host, written without the host, such as `/brand/font.woff2`, and
`data:` addresses. A file of any other host is refused with its line, since the page loads nothing from there.

**Their own HTML** has up to 20 KB for each of the two, and may use our properties and `.container`. What it can be made
of is a list: texts, lists, tables, pictures, links and drawings (SVG). There is no `h1`, since the page has its one
headline, no `style` attribute, and none of the ids and `data-status-*` attributes the page uses itself. Anything else is
refused with its line and the reason, and so is a tag that is not closed. It is drawn on the public host only (design part 3 §15). The
skip link, the notices, the headline and everything in `<main>` stay ours, so a page can always say that it is out of
date.

## 12. Where this is newer than the design

| Design | Now |
|---|---|
| Part 3 §11: the page opens with Statuspage's status sentence | The headline names the components (§5); the sentence is in the JSON only |
| Part 3 §11: during an incident the bars come last | One table holds components and bars, after the incident; "Get updates" is last |
| Part 3 §11 and task 1733: one small SVG for each component's bars; days link to incidents | CSS and one element for each run of other days; the links are in words below (§7) |
| Part 3 §11: targets of 44 pixels | 44 on touch screens and phones; 28 or more with a mouse, 24 for "Edit" |
| Part 3 §18: 385 KB with 1,100 components | About 431 KB; the budget of 100 KB compressed and 1 MB raw holds |
| Part 2 §8.1: no confirm step is needed | True with the script. Without it, a time typed in another form is read back once (§8.1) |
| Part 2 §8.1 and task 1752: cancel is one tap | Two: it asks first (§8.3). Extend and finish stay one |
| Task 1727 reads ISO text only | A reader of typed forms is needed in front of it (§8.1), best in task 1752 |
