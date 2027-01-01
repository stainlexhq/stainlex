---
title: The second drill, for Core (v1)
version: 1
status: prepared 2026-12-31, not held
milestone: M26
---

# The second drill, for Core (v1)

This is the script of gate G5 (task 1812) for the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the page on which
a team tells its readers what is broken. Stainlex is an open-source SDK generator. Core adds status updates by email, the import from
Atlassian Statuspage and the status hub. Tests on one machine have shown that they work ([M25 proof](m25-proof-v1.md)). This drill
tries what no test there can: a real mail provider, real mailboxes, a real Statuspage account and a machine that loses its power.

**Nobody has held it yet.** Every box for a time and a result is empty. The first drill has [its own record](preview-drill-record-v1.md).

- [1. Who does what, and for how long](#1-who-does-what-and-for-how-long)
- [2. What the owner prepares](#2-what-the-owner-prepares)
- [3. Before: the machine alone](#3-before-the-machine-alone)
- [4. The owner's time](#4-the-owners-time)
- [5. After: the machine alone](#5-after-the-machine-alone)
- [6. Clean up](#6-clean-up)
- [7. Sign](#7-sign)
- [8. What this drill does not show](#8-what-this-drill-does-not-show)

## 1. Who does what, and for how long

| Part | Who | How long |
|---|---|---|
| The keys, on any day before | Owner | About 8 minutes |
| Before (steps 1 to 8) | Machine | About an hour. **Step 8 must be over 40 minutes before the owner starts** |
| The owner's time (steps 9 to 17) | Owner, and the machine beside it | About 40 minutes |
| After (steps 18 to 25) | Machine | About an hour and a half, most of it waiting |
| The last look (step 26) | Owner | 1 minute, the next morning |

"Machine" is an agent with the scripts of the drill. They are in the owner's notes and not in this repository, since they name the
accounts. Each reads its keys from one file, prints none, and has its undo. All times but the first are estimates.

**What is different from the first drill**

- The server is again a small machine at Google Cloud with 1 GB of memory, and the names are in a zone at Cloudflare.
- **The page and the backups are folders on the server,** and not buckets. The first drill has proved the page in Cloudflare R2. So the
  owner makes one small token and no storage keys. The price: while the server is off the page is off too, which the first drill showed otherwise.
- There is no monitor and no sign-in with GitHub. Both were in the first drill.
- Our components are named `Drill website`, `Drill payments` and `Crowd`, because the trial page brings a `Website` and a `Payments` of its own.

In this script the domain is `example.com`: the page is at `drill-status`, the admin at `drill-admin`, and the pages to confirm and to leave
at `drill-mail`.

**Who gets mail**

- **Reader 1** and **reader 2** are two mailboxes of the owner. Reader 1 is at Gmail, and is not the mailbox that sends. Reader 2 is
  best at Outlook or in Apple Mail. Without a second mailbox reader 1 does both parts, one after the other.
- **The crowd** is 60 addresses of the sending mailbox itself, such as `name+drill01@`. They follow the component `Crowd`. The first three
  follow `Drill website` too: they are **the witnesses**, by whom the machine sees that a mail went out. In all about 120 mails go out; Gmail lets a
  private account send [500 a day](https://support.google.com/mail/answer/22839) (read on 2026-12-31).

## 2. What the owner prepares

One page says it with a link for each: a Gmail app password, a Cloudflare token that may change the DNS of one domain, and the
addresses of the two readers. The key of Statuspage is there from the build of the import. They go into one file on the owner's laptop, and never into
a chat.

## 3. Before: the machine alone

| Step | What | What must be seen | Time | Result |
|---|---|---|---|---|
| 1 | Try every key, with calls that only read | Each works. `GET /v1/pages` of Statuspage names the trial page. The three names are free | | |
| 2 | Build the image from the commit to be proved | It is built. The commit is noted in [§7](#7-sign) | | |
| 3 | Make the server and its firewall rule | Docker runs, and has the image | | |
| 4 | Make the three names | They point at the server | | |
| 5 | Write the files with `status init`, add `subscriberUrl`, `email` and `backupTo`, start | The admin is healthy. All three names answer with a certificate | | |
| 6 | **Ask Gmail what it signs:** one mail from the sending mailbox to itself, read again by a program | Its DKIM signature covers `List-Unsubscribe` and `List-Unsubscribe-Post` | | |
| 7 | Set the page up with `Drill website`, `Drill payments` and `Crowd`; import the crowd from a list | "60 get status updates from now on" | | |
| 8 | Plan downtime of `Drill website` so that its reminder, one hour before the start, falls 25 minutes into the owner's time | The page shows it | | |

**Step 6 decides.** Nobody could find out from documentation whether Gmail signs these two headers of a mail that a program sends. If it does not, the
test email of step 10 cannot pass, rightly, and no sign-up opens. Then the owner is asked for one key of another provider before the day,
and the machine sets up its DNS records. If Gmail puts no signature on a mail to itself, only step 10 can tell.

**Step 8 has a rule of its own.** Whoever has heard of a downtime in the hour before its reminder gets no reminder. So it is planned two hours before its
start at the latest.

## 4. The owner's time

The machine opens the admin in the browser, signed in. The owner does the step and says what is there. The machine writes down the times. If something goes wrong, do not
repair it: take a picture, and go on. A surprise is a good result.

| Minute | Step | Owner |
|---|---|---|
| 0 | 9. Import from Statuspage | 6 min |
| 6 | 10. The test email | 5 min |
| 11 | 11. Two people sign up | 5 min |
| 16 | 12. An incident with two updates | 6 min |
| 22 | 13. Planned downtime, and the reminder | 5 min |
| 27 | 14. Somebody changes their choice | 4 min |
| 31 | 15. Leave with the button of the mail program | 3 min |
| 34 | 16. Leave with the link | 2 min |
| 36 | 17. End | 2 min |

### Step 9. Import from Statuspage

**Owner:** in the admin open **Import**, paste the key, and press **Read my page**. When the report is there, read it, and press **Import**.

**What must be seen**

- The trial page is found **by itself**: with one page in the account there is no question which. No test has seen the real `GET /v1/pages` through the screen.
- The report says what comes over, what waits and what stays. After **Import**: "… is imported" and "Nobody was sent anything."
- The page has the components and the incidents of Statuspage beside its own three. Open both and compare.

**Machine,** right after it: delete the invented subscribers of the trial page, whose addresses at `example.com` can get no mail.

**If not.** The machine reads the log of the server aloud. The reading goes on from where it stopped. Go on with step 10 after 8 minutes in any case.

| Read | Imported | Result |
|---|---|---|
| | | |

### Step 10. The test email

**Owner:** **Subscribers**, **The test email**. Send it to reader 1. In Gmail: three dots beside Reply, **Show original**, **Copy to clipboard**. Paste it, and
press **Check it**.

**What must be seen:** the mail is there within a minute, and not in the spam folder. The screen says "The test has passed." In about a minute the page has the form under **Get updates**.

**If not.** "The DKIM signature leaves out the headers for unsubscribing": the provider does not sign them. That is a finding for the [email guide](../../../docs/cli/guides/status-page-email.md)
and no fault of the page. Do steps 13 (without its mails) and 17 today, and hold the others again with the other provider.

| Sent | Arrived | Passed | Result |
|---|---|---|---|
| | | | |

### Step 11. Two people sign up

**Owner:** on the page, under **Get updates**, sign reader 1 up for **The whole page**, and reader 2 for **Only these components**: `Drill website`. Open each mail, open its link, and press **Confirm**.

**What must be seen:** both mails arrive within a minute. They say "status updates about" and the name of the page. After the button: "You are signed up".

| Reader 1 confirmed | Reader 2 confirmed | Result |
|---|---|---|
| | | |

### Step 12. An incident with two updates

**Owner:** **Incidents**, **Report a problem**: "Search is slow", `Drill website`, Degraded performance. Publish. When the mail is there, post the update "We know what it is" with the state Identified. When that mail is there, resolve the incident.

**What must be seen**

- Three mails to each reader, in this order: "New incident", "Update", "Resolved". The newest text is on top, and the earlier ones are below it.
- The page has each text before the mail comes, or at the same moment.
- They look right in both mail programs, also on the phone.

| Published | First mail | Update to mail | Resolved to mail | Result |
|---|---|---|---|---|
| | | | | |

### Step 13. Planned downtime, and the reminder

**Owner:** **Downtime**, **Add downtime**: "Router swap", `Drill website`, tomorrow at 22:00, for one hour. Schedule it. Then wait for the reminder of another downtime, "Database upgrade", which the
machine has planned in step 8. It is due at minute 25.

**What must be seen**

- "Planned maintenance" for "Router swap", to both readers, within a minute.
- "Reminder" for "Database upgrade", to both, within two minutes after it is due. Each once.

**Machine,** after the reminder: call "Database upgrade" off, and tell nobody.

| Scheduled | Mail | Reminder due | Reminder came | Result |
|---|---|---|---|---|
| | | | | |

### Step 14. Somebody changes their choice

**Owner:** in the newest mail of **reader 1**, press **Change what you get**. Choose **Only these components**: `Drill payments`. Save. Then say "now".

**Machine:** post an incident on `Drill website`.

**What must be seen:** "Saved." The page there also shows what is kept about reader 1. Then **reader 2 gets the mail, and reader 1 does not**.

| Saved | Posted | Reader 2 has it | Reader 1 has nothing after 2 minutes | Result |
|---|---|---|---|---|
| | | | | |

### Step 15. Leave with the button of the mail program

**Machine first:** make a backup, and keep a copy. Step 22 brings it back: in it both readers are still signed up.

**Owner:** in the newest mail of **reader 1**, press **Unsubscribe** beside the sender, at the top. It is a button of the mail program and not of the mail. Confirm there.

**What must be seen:** the admin, under **Subscribers**, has reader 1 no more. No page of ours had to open.

**If there is no such button:** Gmail shows it when it likes, and seldom for a private sender. Look in reader 2, and swap the two. If neither has it, the owner leaves by the link, and the machine sends
the same request as a mail program would. Write "not proved with a real button".

| Backup | Button seen in | Gone from the list | Result |
|---|---|---|---|
| | | | |

### Step 16. Leave with the link

**Owner:** in the newest mail of **reader 2**, at the bottom, press **Stop these updates**. Then press the button on the page.

**What must be seen:** opening the link alone removes nobody. After the button: "You get no more status updates", and the list has only the crowd.

| Pressed | Result |
|---|---|
| | |

### Step 17. End

**Owner:** say what was unclear, in one sentence each. The rest needs nobody. **Do not delete the mails yet.** Note the time: from now on neither reader may get anything.

| Ended at | What was unclear |
|---|---|
| | |

## 5. After: the machine alone

### Step 18. Whoever has left gets nothing

Post an incident on `Drill website`. **What must be seen:** three mails, to the three witnesses, and none to anybody else.

| Posted | Mails | Result |
|---|---|---|
| | | |

### Step 19. The machine loses its power while mails go out

Post an incident on `Crowd`. One mail goes out each second. After eight the machine starts anew at once, without writing anything to the disk first. Nobody starts the admin by hand.

**What must be seen**

- The admin answers again by itself.
- The queue goes on. A mail that was on its way at that moment waits five minutes. In the end the queue has nothing left to send, and nobody is lost.
- **All 60 have the mail. At most 5 were sent twice,** which is what we promise: that many were on their way.

**How it is counted.** The machine reads the sending mailbox with a program. A repeated mail has the same `Message-ID`, and Gmail may show two such mails as one. So the
rows that were "sending" at the moment of the kill are noted too: they are the most that can have gone twice.

| Killed at, after how many | Admin back | On their way then | Queue done | Reached | Twice | Result |
|---|---|---|---|---|---|---|
| | | | | | | |

### Step 20. The store takes nothing

Make the folder of the page read-only, and post an incident on `Drill website`. **What must be seen:** the first mail goes out within **two and a half minutes**, though the page does not have the incident yet. Home says "Not published yet". After the undo the page has it.

| Posted | First mail | Page has it after the undo | Result |
|---|---|---|---|
| | | | |

### Step 21. The mail provider is gone

Close the way to the provider on the server, and post an incident on `Drill website`. **What must be seen:** the queue is paused, and **Subscribers** says since when and why. Open the way again. The mails follow within ten minutes, each once.

| Closed | Paused | Opened | Mails out | Result |
|---|---|---|---|---|
| | | | | |

### Step 22. The backup from before anybody left

Delete the database, and follow [Bring a backup back](../../../docs/cli/guides/status-page-care.md#bring-a-backup-back) with the copy of step 15.

**What must be seen**

- Until somebody presses **I have looked. Go on**, no mail goes out.
- After it **nobody gets anything twice**: not the incidents since the backup, and not the reminder. They are on the page and in the admin, each once.
- Reader 1 and reader 2 are not on the list, although the backup has them.
- A new incident on `Drill website` goes to the three witnesses alone.

| Database gone | Admin up | "Go on" | Mails after it | Readers still gone? | Result |
|---|---|---|---|---|---|
| | | | | | |

### Step 23. The second import, after an edit on both sides

Change the description of one component at Statuspage and add an incident there that tells nobody. Change another component here. Then import with [the command](../../../docs/cli/commands/status-import-statuspage.md). The first import
went through the screen.

**What must be seen:** the report names what is new and what was refreshed. What was changed here stays, and the report says so. The deleted invented people do not come back. Nobody is told.

| Edited | Imported | New | Refreshed | Kept | Result |
|---|---|---|---|---|---|
| | | | | | |

### Step 24. The hub reads real pages of Statuspage

Add the trial page and a large public page that runs on Statuspage. **What must be seen:** both are found with their names. After a minute each has the state that its own `status.json` says.

| Page | It says itself | The hub says | Result |
|---|---|---|---|
| The trial page | | | |
| A public page | | | |

### Step 25. The doctor, and the results

Run the doctor. **What must be seen:** no error. Notes are fine. An address without its own domain may bring some about SPF or DMARC: write them down. Keep the log and the queue outside the repository.

| Checks | Errors | Notes |
|---|---|---|
| | | |

### Step 26. The last look, the next morning

**Owner:** look into both mailboxes. **What must be seen:** nothing from the status page after the time of step 17, also after the restore of step 22.

| Reader 1 | Reader 2 | Result |
|---|---|---|
| | | |

## 6. Clean up

The same day, by the machine. A box is ticked only when somebody has looked.

- [ ] Statuspage: the description is as it was, and the incident of step 23 is deleted
- [ ] The mails to the crowd are in the bin of the sending mailbox
- [ ] Google Cloud: the server with its disk, and the firewall rule. The list shows nothing of the drill
- [ ] Cloudflare: the three names, and those of the other provider if there was one
- [ ] The image on the laptop
- [ ] Owner: the Cloudflare token, the Gmail app password, the API key and the page at Statuspage, and the two files with keys

## 7. Sign

| | |
|---|---|
| Date | |
| Commit of the image | |
| Mail provider | |
| Steps that were not right, by number | |
| Name of the owner | |
| I would send status updates to real customers with it (yes or no) | |

**Task 1812 is done when** every step has a time and a result, and each surprise has a task or a line in a guide.

## 8. What this drill does not show

- **A domain of one's own with SPF, DKIM and DMARC,** if Gmail sends: the signature is then Gmail's. The other provider would show it.
- **An address that refuses,** and a provider that reaches its daily limit. Tests have shown both with a provider that is a part of the test.
- **Many real subscribers.** The [load proof](f50-load-proof-v1.md) has the numbers, with a provider on the same machine.
- **A Statuspage account with several pages,** or with people from before 29 February 2024. The trial has neither.
- **The page in a bucket** while the server is off: see [the first drill](preview-drill-v1.md).
