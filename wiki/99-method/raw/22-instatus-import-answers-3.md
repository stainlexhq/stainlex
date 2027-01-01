---
title: Raw 22 — What the public page of Instatus shows of postmortems and private incidents
round: status-page
date: 2026-12-31
---

# Raw 22 — What the public page of Instatus shows of postmortems and private incidents (2026-12-31)

The third part of [raw 20](20-instatus-import-answers.md) and [raw 21](21-instatus-import-answers-2.md), for the import from Instatus into the self-hosted
[stainlex status page](../../02-spec/f50-status-page.md). It answers one question: can the import find out by a plain request, without the key, what readers see? Everything
here was **seen** on 2026-12-31 on the filled trial page unless it says otherwise; what was not is **UNCONFIRMED**. This page is immutable once committed;
corrections go in a new raw file.

## 1. What `/<id>` answers without a key

| Incident | Answer | What is in it |
|---|---|---|
| Public, with a published postmortem | 200 | The text of the postmortem, in the visible HTML and in a script as well |
| Public, without one | 200 | Every update, visible |
| Private (`UNPUBLISHED`), both of them | 307 to `/` | The front page, without their name or their text |

- **So a plain request is enough:** no browser has to run the page's scripts to show a postmortem.
- **The text is in a script too.** That a text is somewhere in the answer does not prove that a reader sees it: only the visible HTML does.

## 2. Postmortems in the API

- An update with the status `POSTMORTEM` has the same 16 fields as any other update. **None of them tells a draft from a published one.**
- UNCONFIRMED: whether the API lists drafts at all. No draft was seen.

## 3. What follows for the import

- A postmortem comes over only when the public page of its incident shows its text. The comparison said "public" for the real one.
- For private incidents the public page says the same as `visibilityState` ([raw 21 §1](21-instatus-import-answers-2.md)).

## 4. Still open

A draft of a postmortem; a hidden component; a private page; and the list of subscribers, which no key at hand could read.
