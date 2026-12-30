---
title: The F50 accessibility proof (v1)
version: 1
status: machine part passed 2026-12-29; waiting for a person with a screen reader
milestone: M24
---

# The F50 accessibility proof (v1)

This page is for the person who tries the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)) with a
keyboard and a screen reader. It is the self-hosted page on which a team tells its readers what is broken, with an admin to
write it in; stainlex itself is an open-source SDK generator. A machine has checked every screen against WCAG 2.2 AA (§4).
It cannot tell whether what a screen reader says makes sense. **That takes you 20 minutes:** §1 is for whoever prepares it, §2
is yours, and you sign in §3.

## 1. Prepare it (whoever built it, 10 minutes)

In the root of the repository, on the branch to be proved, with Node.js 24.15 or newer:

```sh
pnpm install --frozen-lockfile && pnpm build
stainlex="node $PWD/apps/cli/dist/main.js"
mkdir ../access-proof && cd ../access-proof
$stainlex status init --store ./page
$stainlex status serve --state ./status.sqlite --admin-port 8480
```

In a second terminal in `access-proof`, with the same `stainlex` line first:

```sh
$stainlex status sign-in-link --email you@example.com --state ./status.sqlite
python -m http.server 8490 --bind 127.0.0.1 --directory page
```

1. Open the link, press "Sign in", and fill in the set-up: the name `Larkmoor`, and the components `Website`, `Payments API`
   and `Webhooks`, one on each line. Press "Publish".
2. Wait a minute, and see that `http://localhost:8490` shows "All systems operational".
3. Leave two tabs open, `http://localhost:8480` and `http://localhost:8490`, and both terminals running.

Delete the folder `access-proof` afterwards.

## 2. Try it (20 minutes)

**Use** NVDA with Firefox or Chrome on Windows, or VoiceOver with Safari on a Mac. Put the mouse away. Keep the screen in sight
if you can see it, since some steps are about what is on it. Note "yes" or what happened instead. Do not repair anything, and do
not look for a way around: where you are stuck is what we need to know.

| Key | NVDA | VoiceOver |
|---|---|---|
| Next heading | H | Control+Option+Command+H |
| Next landmark | D | Control+Option+U, then the arrow keys |
| Read on from here | Insert+Down | Control+Option+A |
| Stop talking | Control | Control |

### 2.1 The public page (6 minutes), `http://localhost:8490`

| # | Do | It is right when | Yes, or what happened |
|---|---|---|---|
| 1 | Load the page again, and press Tab once | "Skip to content" is read and seen. Enter goes past the menu: the next Tab is on nothing in the header | |
| 2 | Go through the headings | One heading of level 1 says how things are, "All systems operational". Each part of the page has its own heading below it | |
| 3 | Go to the components and read them | Each has its name, then its state as a word. Its uptime is one sentence, not 90 bars | |
| 4 | Open "History" and "Uptime" with Tab and Enter, and come back with "Now" | Each page says its name first. The menu says which page is open | |
| 5 | Go on with Tab to the end of the page | You always see where you are, nothing is skipped, and you are never caught | |

### 2.2 Downtime (8 minutes), `http://localhost:8480`

| # | Do | It is right when | Yes, or what happened |
|---|---|---|---|
| 6 | Open "Downtime" in the menu, then "Add downtime" | The title of the screen is read | |
| 7 | Type the title `Database upgrade`. Leave the components alone. As the date type `next week`, then go on to the next field | "is not a date we can read" is heard, at once or when you go back to the field | |
| 8 | Press "Schedule downtime" | You hear that nothing is saved yet. The focus is on the first thing to repair: the components, with "Tick at least one component." | |
| 9 | Tick "Payments API" with Space. Correct the date to a day of next month such as `10 Jan 2027`, and the start to `22:00` | What was understood is read once, such as "Sunday 10 January 2027, 22:00 to 23:00". It is not read again while you do something else | |
| 10 | Open "Message and other options", and read what is in it | Each box and field says what it is for, and whether it is ticked | |
| 11 | Press "Schedule downtime" | "Scheduled. It is on the page in about a minute." is read first, without looking for it | |
| 12 | Open "Cancel this downtime" on the same screen, read it, and choose "Keep it" | You hear the whole question before the buttons. "Keep it" closes it, and you are back where you opened it | |

### 2.3 An incident, and what readers hear of it (6 minutes)

| # | Do | It is right when | Yes, or what happened |
|---|---|---|---|
| 13 | Choose "Report a problem". Type a title and a message, and set "Payments API" to "Partial outage" | Each list says which component it belongs to. The preview does not talk while you type | |
| 14 | Press "Publish", and go to the tab with the public page at once. Do not load it again. Wait up to two minutes | "Page updated." is read with the new headline, and does not cut off what is being read | |
| 15 | Read the incident on the public page | Its state, its title, its components and its update come in an order that makes sense | |
| 16 | Go back to the admin, choose "Resolved", write a line and send it | The message about what was done is read first | |

## 3. Sign

Only the person who did §2 fills this in. An empty table means that nobody has.

| | |
|---|---|
| Name | |
| Date | |
| Screen reader and its version | |
| Browser and its version | |
| System | |
| Commit (`git rev-parse HEAD`) | |
| Steps that were not right, by number | |
| Everyone can use the public page (yes or no) | |
| Everyone can use the downtime form (yes or no) | |

Task 1776 is done when the last two say yes. A step that was not right becomes a repair, and is tried again.

## 4. What the machine checked

Two specs, on 2026-12-29: `test/e2e/f50-accessibility.e2e.spec.ts` looks at every page below, and
`f50-accessibility-forms.e2e.spec.ts` at the focus and the announcements. Run them with
`npx vitest run --project e2e --maxWorkers=1 test/e2e/f50-accessibility`. CI runs them in its shard `rest`.

| Pages | States |
|---|---|
| Public: front page, history, one month, uptime, an event's own page, not found | A good day, an open incident, downtime planned and running; an incident that is over, with a postmortem; the front page also with a pink, a yellow and a black accent colour |
| Subscribers: confirm, change, leave, a link that leads nowhere | In our colours, and in a pink, a yellow and a black one |
| Home, incidents, one incident, a draft, reporting | With trouble; nothing found; errors; the confirm open; its details; one update; somebody else was faster |
| What the monitor finds by itself (task 1764) | A draft; Home with it; resolving while its checks fail; the offer to resolve once all pass; a draft that was withdrawn |
| Downtime: the list, a new one, one that is planned, one that runs | Errors; no component; a date with two readings; the confirm open; its details; somebody else was faster; everything unfolded |
| Components: the list, their order, one, a group | Errors; the confirm open; after a status was set; somebody else was faster |
| People and keys, one person, your account, look and settings, change log | Errors; a new key; the confirm before a key ends; the preview with the team's own CSS |
| Sign-in, the mail page, a sign-in link, the set-up | Every way to sign in; a used link; errors; done; done before |
| Pages that say no | Nothing here; for owners only; signed out while writing |
| The menu of a phone | Open |

| Check | How |
|---|---|
| The rules of WCAG 2.2 A and AA, and good practice | `axe-core` 4.14.1 ([S29](../stack-decisions-v12.md)), light and dark, at 390 and 1440 pixels |
| Contrast that `axe-core` leaves open | Edges of fields, marks of states and uptime bars 3 to 1; the text on the light behind the headline 4.5 to 1, large text 3 to 1 |
| Targets | 44 pixels high and at least 24 wide, at 390 pixels. A link inside a sentence is as high as its line |
| Keyboard | Every control is reached with Tab, in the order of the page, never upwards in a column; each is in sight with a ring of 2 pixels; Tab leaves the page |
| Narrow, zoomed, text set apart | No sideways scrolling at 320 pixels and at 640 (1280 at 200% zoom), nor with the spacing of WCAG 1.4.12; nothing is cut off |
| Forced colours, less motion | What is chosen differs from what is not; nothing moves |
| Focus | On the message after an act, on the first error after a refusal; back on the button when the menu closes with Escape |
| Announcements | A date is read back once, and only when it changed. The public page's own are in `status-page-script.e2e.spec.ts` |

**What no machine here showed.** How a screen reader says it (§2); another browser than Chrome or Edge; a real phone; speech
input; the zoom of the browser itself, for which a window of half the width stands in.

