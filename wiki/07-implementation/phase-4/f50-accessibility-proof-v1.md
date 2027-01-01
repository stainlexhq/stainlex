---
title: The F50 accessibility proof (v1)
version: 1
status: machine part passed 2026-12-29; walk rewritten and tried by keyboard 2026-12-30; not yet tried by a person with a screen reader; the release does not wait for that (D270)
milestone: M24
---

# The F50 accessibility proof (v1)

This page is for the person who tries the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)) with a
keyboard and a screen reader. It is the self-hosted page on which a team tells its readers what is broken, with an admin to
write it in; stainlex itself is an open-source SDK generator. A machine has checked every screen against WCAG 2.2 AA (§4).
It cannot tell whether what a screen reader says makes sense. **No person has tried that yet.** The user waived this walk for the release on
2026-12-30 ([D270](../../06-decisions/decision-log-phase-4-f50-v1.md)). It stays here for whoever offers to do it.

**You need never have used a screen reader.** The walk of §2 takes 20 minutes, after 5 minutes of practice. The quick look at other browsers
and at a phone (§2.8) takes 10 more. Somebody else prepares it (§1) and sits beside you. You sign in §3.

## 1. Prepare it (whoever sits beside the walker, 5 minutes)

In the root of the repository, on the branch to be proved, with Node.js 24.15 or newer:

```sh
pnpm install --frozen-lockfile && pnpm build
node tools/prepare-status-walk.mjs
```

The script makes a page called Larkmoor on this machine, with all that the list goes through, and prints the addresses. Open the
public page in one tab. In another open the link that signs in, and press "Sign in". Leave the terminal open: before part 2.7 you
press Enter in it, and once more at the end. It then deletes everything it made.

Read out one step after the other, and write down what the walker says. Do not help before they are stuck.

## 2. Try it

### 2.1 Switch the screen reader on (5 minutes, with practice)

A screen reader reads aloud what is on the screen, and is steered by the keyboard. Many blind people work with one. Take one of the two:

| | NVDA (better: many people use it) | Narrator (nothing to install) |
|---|---|---|
| Get it | Free, from [nvaccess.org](https://www.nvaccess.org/download/). In its first window you can choose to run it without installing it | It is part of Windows |
| Browser | Chrome or Firefox | Edge |
| **On** | Ctrl+Alt+N, or the icon | Windows+Ctrl+Enter |
| **Off** | Insert+Q, then Enter | Windows+Ctrl+Enter |

It talks fast and much. That is normal. **Ctrl makes it silent**, and it goes on with your next key. Put the mouse away, but keep looking at the screen:
some steps are about what is on it.

**Five keys are enough:**

| Key | What it does |
|---|---|
| **Tab** (back: Shift+Tab) | Goes to the next thing that you can press or fill in |
| **Down arrow** (back: Up arrow) | Reads the next line, also text that you cannot press |
| **H** (back: Shift+H) | Goes to the next heading |
| **Enter** | Opens a link, presses a button |
| **Space** | Ticks a box, opens a list or a folded part. In an open list go with the Down arrow, and choose with Enter |

**H and the Down arrow read the page only while you are not in a field.** In a field they type, or change what is in it. To come out, press Tab until you are on a
button or a link; in NVDA Escape does it too. If Narrator does not react to H, press Caps Lock+Space once.

Practise on the public page: H a few times, then the Down arrow, then Tab, then Ctrl. When you have found out what the third heading is, begin.

**Note "yes", or what you heard instead.** Do not look for a way around: where you are stuck is what we need to know. The words need not be the same as
in the list, and the order of "button" and its name may differ. Their sense must be.

### 2.2 The public page (3 minutes), `http://localhost:8490`

| # | Do | You should hear | Yes, or what happened |
|---|---|---|---|
| 1 | Load the page again (F5), and press Tab once | "Skip to content", link. You see it too, at the top. Press Enter, then Tab: you are past the menu, and hear "Days with trouble, in words" | |
| 2 | Load it again. Press H until there are no more headings | First "All systems operational", heading level 1. Then "Components", the three names, "Planned maintenance", "Past 14 days", "Get updates" | |
| 3 | Go back to "Website" with Shift+H. Press the Down arrow four or five times | One sentence about 90 days, such as "no trouble in the last 90 days", **not 90 bars**. Then a percentage, then "Operational" | |
| 4 | Press Tab until you hear "History", and Enter. Do the same with "Uptime", and with "Now" | Each time the name of the new page. In the menu, the one that is open is said to be the current page | |
| 5 | Press Tab, on and on, to the end of the page | You always **see** a ring around the place where you are. You are never caught | |

### 2.3 Plan a downtime (5 minutes), `http://localhost:8480`

| # | Do | You should hear | Yes, or what happened |
|---|---|---|---|
| 6 | Press Tab until "Downtime", Enter. Then Tab until "Add downtime", Enter | "Add downtime", the name of the screen | |
| 7 | Tab to "What are you doing?", and type `Database upgrade`. Tab on, past the components, to "Date". Type `next week` in place of what is there. Press Tab, then Shift+Tab | Back in the field: that it is invalid, and "next week is not a date we can read. Write it like 10 Jan 2027." | |
| 8 | Press Tab until "Schedule downtime", and Enter | "Nothing is saved yet. Look at what is marked below". You are now on the first component, "Website, check box, not checked". You see beside it: "Tick at least one component." **Do you also hear that sentence?** | |
| 9 | Tab to "Payments API", and press Space. Tab to the date, and type a day of next month such as `10 Jan 2027`. Tab, and type `22:00` as the start. Tab again | "checked". After each of the two fields, once, how it was understood: at last "Sunday 10 January 2027, 22:00 to 23:00" | |
| 10 | Tab to "Message and other options", and press Space. Tab through what has opened | "expanded". Then a message that is written already, and three boxes, each with its name and "checked" | |
| 11 | Tab to "Schedule downtime", and press Enter | **First of all, without looking for it:** "Scheduled. It is on the page in about a minute." | |
| 12 | Tab to "Cancel this downtime", and press Enter. **Read on with the Down arrow.** Then Tab to "Keep it", and Enter | "Cancel Database upgrade? The page then says that it was cancelled. It cannot be brought back." After "Keep it" you are on "Cancel this downtime" again, "collapsed" | |

### 2.4 Report a problem, and end it (5 minutes)

| # | Do | You should hear | Yes, or what happened |
|---|---|---|---|
| 13 | Tab to "Report a problem" in the menu, Enter. You are in the title at once: type `Card payments are failing` | "Title", with an example, and that it is required | |
| 14 | Tab to "Payments API", and press Space. Go down to "Partial outage", and press Enter. Tab to "Message", and type a sentence | The name of the component, "Not affected"; then each status; then "Partial outage" as the choice. **It does not talk while you type,** though the preview beside it changes | |
| 15 | Tab to "Publish", Enter. **At once** go to the tab of the public page (Ctrl+Tab). Press nothing, and wait up to two minutes | "Page updated. Payments API: partial outage" | |
| 16 | Press H until "Card payments are failing", then the Down arrow | The title, "Payments API, partial outage", "Investigating", the time, your sentence. The order makes sense | |
| 17 | Go back to the admin. Press Tab until "Investigating", and there the Down arrow until "Resolved". Press Tab once | "Resolved, checked". Then the message, **with a text that is ready**: "This is resolved. Payments API works normally again." | |
| 18 | Tab to "Resolve incident", Enter | "Resolved. It is on the page in about a minute." first of all | |

### 2.5 "Publish without asking", and the page for programmers (4 minutes)

| # | Do | You should hear | Yes, or what happened |
|---|---|---|---|
| 19 | Tab to "Components", Enter. Tab to "Website", Enter. Tab to the box "status-page", press Space, then Tab to "Save the checks", Enter | The box is about a check, and is checked. Then "The checks are saved." | |
| 20 | Tab to "Publish without asking". **Before you press anything, read on with the Down arrow** | The name, "not checked". Then what it does: that a failure goes on the public page **before anybody has read it** | |
| 21 | Go back to the box, press Space, Tab to "Save", Enter. Then take it back in the same way | "It publishes without asking." The second time: "It asks first." | |
| 22 | Tab to "API" in the menu, Enter. Press H a few times | "API", "Start here", "Your first call", then groups such as "Components" | |
| 23 | Tab to "Copy", Enter | "Copied" | |
| 24 | Tab to "Try it on this page", Enter. Tab to "Your key", type `wrong`. Tab to "Send", Enter | At the field: that the key stays there until you leave the page. After "Send": "401 Unauthorized". One Tab further: "The answer" | |

### 2.6 A change that did not fit (1 minute)

While the admin was away, somebody wrote something that does not fit. It waits for a person.

| # | Do | You should hear | Yes, or what happened |
|---|---|---|---|
| 25 | Tab to "Change log" in the menu, Enter. Press H once or twice, then read with the Down arrow | "An update to something that is gone", "Conflict", why it was not added, and whether readers see it | |
| 26 | Tab to the two buttons. Press "Discard" | "I did it by hand" and "Discard", after you have heard what they are about. Then "Settled. It does not wait any more." | |

### 2.7 After a restore (2 minutes)

**The person beside you** now presses Enter in the terminal, waits for the new link, opens it in the tab of the admin, and presses "Sign in".

| # | Do | You should hear | Yes, or what happened |
|---|---|---|---|
| 27 | On Home, press H until "This page was restored from a backup". Read on with the Down arrow | What is switched off until you decide, and what to look at | |
| 28 | Go on with H | "People, as the backup has them", and "API keys, as the backup has them" | |
| 29 | Tab to "I have looked. Go on", Enter | You are on Home. The panel is gone | |

Switch the screen reader off (§2.1).

### 2.8 A quick look elsewhere (10 minutes, without a screen reader but for the last row)

A machine has looked at Chrome and Edge only. **For a phone and for Safari the page must have an address with `https`,** so do these rows on the page of the
[outage drill](preview-drill-v1.md), while it is online.

| # | Where | Do | It is right when | Yes, or what happened |
|---|---|---|---|---|
| 30 | Firefox | Open the public page and the admin. Report a problem with the keyboard alone, steps 13, 14 and 18 | Nothing is cut off or on top of something else. The lists open, and look a little different from Chrome's | |
| 31 | Safari, on a Mac if you have one | The same. If Tab leaves out links, use Option+Tab; that is a setting of Safari | The same | |
| 32 | Your phone | Open both. Turn the phone sideways. Open and close the menu of the admin. Report a problem | Nothing to push sideways. Every button is easy to hit with a thumb | |
| 33 | iPhone with VoiceOver | Say to Siri "Turn on VoiceOver". Open the public page. Swipe right with one finger, again and again. At the end say "Turn off VoiceOver" | The same as in steps 2 and 3, in the same order | |

With VoiceOver on, one tap only reads. **Two quick taps** press. Two fingers, one tap: silence. On Android the screen reader is called TalkBack, and works in the same way for these
steps: Settings, Accessibility.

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
| The quick look: which browsers and which phone | |
| Everyone can use the public page (yes or no) | |
| Everyone can use the downtime form (yes or no) | |

Task 1776 does not wait for this table (D270). While it is empty, we say only this: checked by automated tests against WCAG 2.2 AA, and not
yet tried by a person with a screen reader. A step that was not right becomes a repair, and is tried again.

## 4. What the machine checked

Two specs, on 2026-12-29: `test/e2e/f50-accessibility.e2e.spec.ts` looks at every page below, and
`f50-accessibility-forms.e2e.spec.ts` at the focus and the announcements. Run them with
`npx vitest run --project e2e --maxWorkers=1 test/e2e/f50-accessibility`. CI runs them in its shard `status-accessibility`.

| Pages | States |
|---|---|
| Public: front page, history, one month, uptime, an event's own page, not found | A good day, an open incident, downtime planned and running; an incident that is over, with a postmortem; the front page also with a pink, a yellow and a black accent colour |
| Subscribers: confirm, change, leave, a link that leads nowhere | In our colours, and in a pink, a yellow and a black one |
| Home, incidents, one incident, a draft, reporting | With trouble; nothing found; errors; the confirm open; its details; one update; somebody else was faster |
| What the monitor finds by itself (task 1764) | A draft; Home with it; resolving while its checks fail; the offer to resolve once all pass; a draft that was withdrawn |
| Downtime: the list, a new one, one that is planned, one that runs | Errors; no component; a date with two readings; the confirm open; its details; somebody else was faster; everything unfolded |
| Components: the list, their order, one, a group | Errors; the confirm open; after a status was set; somebody else was faster |
| People and keys, one person, your account, look and settings, change log | Errors; a new key; the confirm before a key ends; the preview with the team's own CSS |
| API: the page, a search, one call | Nothing found; the answer to a call |
| Looking after the page | Conflicts, open and settled; a page restored from a backup; a component that publishes without asking; every kind of screen as a viewer |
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

**What an agent tried on 2026-12-30.** Every step of §2.2 to §2.7 with the keys alone, in Chrome on Windows, on a local page: what gets the focus, by
which name and state the browser gives it to a screen reader, and which messages it announces. The words in the column "You should hear" come from that. No screen
reader was running, so the order of the words and the keys H and Down arrow were not tried. Nor was §2.8.

**What no machine here showed.** How a screen reader says it (§2); another browser than Chrome or Edge; a real phone; speech
input; the zoom of the browser itself, for which a window of half the width stands in.

