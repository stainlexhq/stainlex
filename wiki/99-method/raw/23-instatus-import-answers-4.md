---
title: Raw 23 — What Instatus gives of subscribers, and what a real import showed
round: status-page
date: 2027-01-01
---

# Raw 23 — What Instatus gives of subscribers, and what a real import showed (2027-01-01)

The fourth part of [raw 20](20-instatus-import-answers.md), [raw 21](21-instatus-import-answers-2.md) and [raw 22](22-instatus-import-answers-3.md), for the import from Instatus into the
self-hosted [stainlex status page](../../02-spec/f50-status-page.md). It answers question 8 of raw 21 §9. Everything here was **seen** on 2027-01-01 on the filled trial page unless it says otherwise;
what was not is **UNCONFIRMED**. This page is immutable once committed; corrections go in a new raw file.

## 1. The key

- **A key with the role Member that can only view is enough for everything the import reads,** subscribers, metrics and audience groups included. In the headers it says `MEMBER` and `read`; the earlier one said `EDITOR` and `write`.
- `key_view_only` was not seen, since nothing was sent but GET.

## 2. The limit

**The list of subscribers takes 45 requests in 5 minutes,** not 100, by its `RateLimit-Policy`. Metrics and audience groups take 100. UNCONFIRMED whether another plan has other limits.

## 3. Question 8: the list `/v2/:page_id/subscribers`

The list had one person, who is told by email.

| Asked | Rows |
|---|---|
| Without `status` | 1 |
| `status=confirmed` | 0 |
| `status=unconfirmed` | the same 1 |
| `status=unapproved` | 0 |
| A page after the last | 0 |

**The fields.** The reference shows nine; the answer has 36:

- as in the reference: `id`, `email`, `phone`, `webhook`, `webhookEmail`, `confirmed`, `approved`, `all`, `components`;
- **`createdAt`** and `updatedAt`, which raw 19 §9 could not find in the list;
- `name`, `company`, `language`, `siteId`, `importedFrom`, `failedAttempts`, `hideUnsubLink`;
- for other ways: `slack`, `slackTeam`, `slackChannel`, `discord`, `discordTeam`, `microsoftTeamsWebhook`, `googleChatWebhook`, `googleChatSpace`, and five that begin with `microsoftTeamsBot`; for webhooks `webhookIncidentBody`,
  `webhookMaintenanceBody`, `webhookComponentBody`, `webhookHttpMethod`, `webhookHeaders`.

The ways in which the person is not told are `null`. `components` is `[]` for somebody with `all: true`. There is no token for leaving in the list, unlike in the answer to a new subscriber.

**Who is `confirmed`.** This person signed up and had `confirmed: false` and `approved: true`. So whoever signs up is approved at once, and is in the list before they confirm. No field says how somebody confirmed, or whether a team added them.
A confirmed person was not seen.

**Who has left.** As far as we were told, two people had signed up and one had left. Nobody but the one above was in any of the four lists, and no field or status speaks of leaving. **So whoever left is most likely not listed.** It is not proven: the
list was not seen before they left.

## 4. What the real import showed

Done with the finished import, once on the screen and once by the command, each on an empty store, and each a second time over the first.

- **Every page of Instatus has a `<link>` of 2,064 characters in its head.** The import took no tag over 2,000 for known, and read nothing of any page after it. So no postmortem and no past maintenance was found on the public page, and all stayed behind, named in the report. Repaired the same day; then both came over.
- All 630 days of uptime of the seven components were those of the published outages, to the second.
- Nobody was sent anything: the mail server at hand had no connection, though a test email counted as passed. The second run changed nothing. The key was in no file and no output, and neither was the person's address, nor anything private.

## 5. Still open

- A confirmed subscriber, one with a choice of components, and the other ways than email.
- Somebody who leaves between two imports.
- A hidden component, a draft of a postmortem, a repeated maintenance and one that says `INPROGRESS`, a private page.
