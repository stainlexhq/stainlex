---
title: The M25 proof (v1) — emails to subscribers
version: 1
status: draft 2026-12-31
milestone: M25
---

# The M25 proof (v1)

M25 lets readers of the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)) sign up for emails. The page is the
self-hosted replacement for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. This page says, for
each promise of F50 about email, which test proves it, with the measured times, and what is not proved. The task is 1799 on
[plan, tasks 6](f50-status-page-plan-tasks-6-v1.md); the design is [part 2 §10](f50-status-page-design-2-v1.md).

It was written by an AI agent, and automated tests check it. No person has reviewed it.

## 1. How the proof works

- **Real processes.** `stainlex status serve`, `backup`, `restore` and `sign-in-link` run from the built command line. The server is
  killed with `SIGKILL`: it finishes nothing and gives up no claim.
- **A mail provider on the machine** speaks SMTP over TLS, and the server signs in to it with the certificate check on. It keeps every
  message, and a test can have it refuse.
- **A real browser** does what a person does: sign up on the public page, confirm, change, paste the headers of the test email, report an
  incident, post an update, and let a restored page go on.
- **No network.** Every question to the DNS is answered with nothing, and nothing else leaves the machine.
- **Every address has a mark,** by which the public files, their names and every line that a process wrote are searched.

## 2. The whole life of a subscriber

`test/e2e/f50-mail.e2e.spec.ts`, "the whole life of a subscriber". Three people, one story, in this order:

| What happens | Test |
|---|---|
| The page has no form. The test email is sent; headers whose signature leaves out `List-Unsubscribe-Post` are refused, and the page still has no form. With both signed the form appears | `offers no sign-up until the signature of a test email covers both headers to leave` |
| Three people sign up on the page. Opening the link changes nothing; the button does | `signs people up who press the button of the page behind the link` |
| An incident and an update go to the two who follow all of it, not to the one who chose another component. The update has the earlier text below it | `tells each of them of an incident and its updates, and only of what they chose` |
| The third opens the link in an email, asks for everything, and gets the next update | `lets a person change what they get, by the link of an email` |
| One leaves by what the header of the email says: a GET changes nothing, one POST deletes the row, with no cookie and no redirect, and the note is in the private store | `leaves by one POST of a mail program, with no cookie and no redirect` |
| Planned work is announced. The server is killed, and on again when the reminder is due: it comes once, also after another kill | `reminds once of planned work, over a restart in the middle` |
| The provider refuses with a daily limit. Home says that emails wait, and the screen of the subscribers has the provider's words. When it takes messages again, each person has the update once, and the screen says nothing of it any more | `waits while the provider refuses, says so, and loses nobody` |
| A backup from before the reminder is restored some minutes after it, and an owner presses the button: it does not come again | `sends no reminder twice after a restore` |
| The backup from before the leaving is restored. No email goes and no API key works until an owner has pressed the button. Then the next update goes to the two who stayed, and not to the one who left | `sends nothing after a restore until an owner has looked, and never again to who left` |
| No address is in a public file, in its name, or in a line of the log | `finds no address in any public file or log line` |

## 3. The lines of F50 about email

Letters as in the proof of the first release: **E** `test/e2e/`, **S** `packages/status-server/src/services/`, **P**
`packages/status/src/services/`, **T** `packages/status/src/test-support/`.

| # | Promise | Test | Result |
|---|---|---|---|
| 20 | Hostile text is text, in email too | P `subscriber-mail.service.spec.ts`: `shows hostile text as text`; `keeps a line break in a name out of the headers` | Proved, for the message as it is written. No mail program was tried |
| 21 | No subscriber's address in a public file or a log line | E `f50-mail.e2e.spec.ts`: `finds no address in any public file or log line`; every test of the file but those of §2 ends with the same search. S `subscriber-routes.service.spec.ts`: `puts no address in a log line, a page or an address`; S `delivery-sender.service.spec.ts`: `keeps what could not be sent, and names nobody in the log` | Proved |
| 24 | 10,000 people at 10 a second through a kill; everyone has it, at most 5 twice | E `f50-mail.e2e.spec.ts`: `reaches 10,000 people through a kill`. S `delivery-sender.service.spec.ts`: `goes on after a stop at every write, with nobody lost and at most five twice`; `keeps the Message-ID of a repeated message` | Proved. At 50 a second half of them had it after 102 s, all after 314 s, nobody twice. In between the new server waited until the claim of the dead one on publishing had run out. **At 10 a second,** by hand on 2026-12-31: half after 8 min 23 s, then the kill, all after 18 min 38 s, nobody twice |
| 25 | A second update while the first goes out reaches people once, with the newest text | E: `gives the newest text once to whoever an update has not reached yet`. S `delivery-sender.service.spec.ts`: `sends only the newest text to those not yet reached` | Proved. The sender looks for a newer update before each 50 messages, so for some seconds after the second was saved people still get the first, and then the second |
| 26 | With the public store down, an email starts within two and a half minutes | E: `starts the mail of an update within two and a half minutes with the store down` | Proved: after 120 to 121 seconds in four runs. The server waits two minutes for the page |
| 27 | While 1,000 people a minute sign up, an incident post succeeds at the first try | E: `posts an incident at the first try while 1,000 people sign up in a minute`. S `sign-up.load.spec.ts`: `posts an incident at the first try during 1,000 sign-ups a minute` | Proved. Five posts within the minute were taken at once, in 18 to 47 ms. 500 people were taken and 500 told to come back, which is the limit of an hour |
| 28 | One POST leaves, and sending stays off until the signature covers both headers | E: `leaves by one POST of a mail program, with no cookie and no redirect`; `offers no sign-up until the signature of a test email covers both headers to leave`. S `leave.service.spec.ts`: `takes the click of a person, of a mail program and of a web mail on another site`; S `test-email-screen.service.spec.ts`: `keeps sending off until DKIM covers both headers` | Proved here. The signature was written by the test: that a real provider signs both headers, and that a real mail program shows the button, is not |
| 29 | An import brings back nobody who left | None. The writing of an import is task 1803 | **Not proved** |
| 30 | A row of a plain CSV with no proof of consent is asked once | None. The import of people is task 1807 | **Not proved** |
| 31 | 25,000 subscribers stay inside the budgets | [The load proof](f50-load-proof-v1.md), task 1810 | Proved there on a machine of 1 GB, with what does not hold beside it |
| 32 | A person has reviewed sign-up and the queue | Gate G4, task 1813 | **Not proved.** No person has |
| 39 | The sign-up of a hub says that it brings news of the hub only, and a changed state of a product sends no mail | P `sign-up-form.service.spec.ts`: `says that a sign-up brings news of this page only`. S `linked-page-telling.spec.ts`: `sends no mail when the state of a listed page changes, and one for an incident of its own` | Proved |

## 4. What is not proved

1. **No real mail provider and no real mail program.** Gate G5 (task 1812) sends to real mailboxes: the signature over both headers, the
   button of the mail program, and what the emails look like there.
2. **The time that passes** before the reminder is written into the database while the server is off: two hours are not waited for. The
   reminder itself came from the clock of the running server.
3. **The lines 29, 30 and 32,** as above.
4. **Linux has not run this yet:** it was built and run on Windows. The first run of CI shows it.
5. Bounces that a provider reports later are not read; that is R2.
6. **What the lost server mailed while the public store took nothing** is on no page, so after a restore nobody knows of it. §6 says for each
   kind of mail how it is held, and what that can lose.

## 5. Faults found on the way, and mended

1. **The build of the server failed on the joined branch.** Three files that the server shares with the browser were not in its file list
   since telling people was joined. `tools/status-server-build.spec.ts` says so, and had not been run. So no end-to-end spec could run.
2. **The seed of the end-to-end proofs could not be written any more:** a person's choice named a component that the seed deletes. All of
   `f50-emergency.e2e.spec.ts` failed by it.
3. **`f50-hub.e2e.spec.ts` was in no shard of CI,** so it never ran there. It is in the new shard `status-mail`.
4. **A test of the abandoned page looked for a caller's `Idempotency-Key` in the database,** which keeps a code of it since task 1795.

**Found by this proof, and mended on 2026-12-31 in commits of their own:**

1. **Home could go on saying that emails do not go out, after they went.** It happened when nobody of the team could be told of the trouble:
   without `teamAlerts`, or with alerts that go through the same mail provider. The row of `stoppedPart` stayed until a message had got through or its claim had run out,
   for every part. Now `backAt` says that a part works again, whatever the team has heard, and the sender is asked each minute as a part of
   the tick is (`stopped-part.service.spec.ts`).
2. **With very few subscribers the screen of the subscribers said that emails go out while none did.** When a retry fails and every
   message has failed before, `mailPause.isForAll` becomes 0, and the screen took that for no pause. Now it goes by the row, as Home does
   (`never says that mail goes out while the provider refuses that of … subscribers` in `subscriber-screen.service.spec.ts`).
3. **A reminder came twice after a restore** when the owner pressed the button less than 15 minutes after it was due, and so did the email
   about a start or an end. Now what was due before the restore is not sent (`restored-mail.spec.ts`, and `sends no reminder twice after a
   restore` in `f50-mail.e2e.spec.ts`). The question of an import would have come twice too, and has a note in the private store now.

## 6. Mail after a restore: nobody gets the same one twice

What was due before the restore may have gone out, and nothing that
survives says so, but for the question of an import:

| Mail | How it is held | What that can lose |
|---|---|---|
| Reminder of planned downtime | Not sent when its hour before came before the restore | A reminder that was due while no server ran, less than 15 minutes before the restore |
| Start and end by the clock | The step is taken and shown on the page. Nobody is told when it was due before the restore | The same. An end that waited for checks is news whenever it comes, and is told |
| Update of an incident | One on the page comes back as told; one that waited in the backup is ended. Home does not ask again about what was written without the admin before the backup | An update that waited when the backup was made, if the server was lost before it went out |
| Mail to confirm, by the form | One that waited is ended. The person types their address again | A link that the lost server had not sent yet |
| Question of an import | Before each question the private store gets the note `asked/<page id>/<hash>`; a restore reads them with the leaves, also for people the backup does not know | Up to 100 questions, when the server stopped between note and mail. Without `backupTo`: all that waited |

**Downtime that the backup has keeps its switches,** also when it was changed or moved since: its reminder, start and end go out when they
are due after the restore (`reminds of downtime that the backup has, and tells of its start and end`). One that the backup does not have
comes back from the page with its emails off, and Home names it.

**Not held:** what the lost server mailed while the public store took nothing is not on the page. If a person writes such an update again, if
the monitor opens such an incident again, or if the clock ends downtime that had waited for checks, people hear of it again.

## 7. Where it runs

The shard `status-mail` of `ci.yml`. A pull request sends to the 10,000 at 50 a second, a rate that the design names; `pnpm
benchmark:status` sends at 10, as line 24 says. The file takes 16
minutes here, of which the waits are most: two minutes for a store that is down, five for the 10,000.
