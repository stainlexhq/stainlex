---
title: The outage drill for Preview (v1)
version: 1
status: held 2026-12-30 in a short version, passed; not signed
milestone: M24
---

# The outage drill for Preview (v1)

This is the script of gate G2 (task 1778) for the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the
page on which a team tells its readers what is broken. It is part of stainlex, an open-source SDK generator. The page has to
work when everything else does not. Tests on one machine have shown that it does ([M23 proof](m23-proof-v1.md)). Now we break
real machines.

Two of you hold it: **you**, a person who need not know the product, and **an agent**, which types the long commands. You
need **about 1 hour 40 minutes on the day**, 22 of them breaks. The accounts of §1 take you **about an hour**, on a day before.

**Held on 2026-12-30, 15:41 to 16:33 IST, in a short version: every step passed.** The user signed in with GitHub, and published from the alert on the phone.
An agent typed everything else, so nobody who does not know the product wrote under pressure.
[The record](preview-drill-record-v1.md) says what was real and what surprised us. The times in the boxes are from the clock of the laptop.

- [1. What you get ready](#1-what-you-get-ready)
- [2. What the agent does alone, the day before](#2-what-the-agent-does-alone-the-day-before)
- [3. The drill](#3-the-drill)
- [4. Clean up, so that nothing costs money](#4-clean-up-so-that-nothing-costs-money)
- [5. Sign](#5-sign)
- [6. What this drill does not show](#6-what-this-drill-does-not-show)

## 1. What you get ready

**The cost: under 2 US dollars** if you clean up within three days. Prices were read on 2026-12-30, without tax.

| # | What | Cost | Your time |
|---|---|---|---|
| A | A Cloudflare account with a domain in it, and R2 switched on | 0 within the free part: 10 GB and 1 million writes a month ([prices](https://developers.cloudflare.com/r2/pricing/)). R2 has a [checkout](https://developers.cloudflare.com/r2/get-started/), so have a payment card at hand | 25 min |
| B | A small Linux server | 12 dollars a month, counted by the second: about 40 cents a day ([DigitalOcean](https://www.digitalocean.com/pricing/droplets), 2 GB) | 10 min |
| C | A mail account that may send | 0 | 5 min |
| D | A GitHub organisation of which you are an owner | 0 | 5 min |
| E | Your phone, with that mail account on it, and a laptop with Node.js 24.18 or newer | 0 | — |

**Why R2 and not S3?** R2 is easier: the web address, the certificate and the CDN come with the bucket. S3 needs a second
service, CloudFront, a certificate and an access rule between them. And one rule of R2, the one for `/`, has never been tried
for real. We want to try it.

**The keys.** Make a file `drill.env` on your laptop, outside every repository, and write each key below into it. Tell the agent
where the file is. Never paste a key into a chat. All keys end with §4.

```text
PAGE_ENDPOINT=
PAGE_KEY_ID=
PAGE_SECRET=
SPARE_KEY_ID=
SPARE_SECRET=
BACKUP_KEY_ID=
BACKUP_SECRET=
SMTP_URL=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
```

In this script the domain is `example.com`. Put your own in its place. The page is then at `drill-status.example.com`, and the
admin at `drill-admin.example.com`.

### A. The buckets (25 minutes)

In the [Cloudflare dashboard](https://dash.cloudflare.com), under **Storage & databases, R2, Overview**:

1. Make three buckets: `drill-page`, `drill-spare` and `drill-backup`. Leave all settings as they are.
2. Open `drill-page`, **Settings, Custom Domains, Add**. Type `drill-status.example.com`, continue, and press **Connect Domain**.
   Wait until it says "Active". **Do this for no other bucket.** `drill-backup` stays private: it will hold your email address.
3. In the same settings, under **CORS Policy**, add: `[{ "AllowedOrigins": ["*"], "AllowedMethods": ["GET"] }]`
4. Go back to the overview. Under **Account Details**, beside **API Tokens**, press **Manage**. Make three tokens, each with
   **Object Read & Write** and for one bucket alone. Copy the two halves of each key into `drill.env`: `drill-page` into `PAGE_`,
   `drill-spare` into `SPARE_`, `drill-backup` into `BACKUP_`. The secret is shown once. `PAGE_ENDPOINT` is the address
   `https://<account id>.r2.cloudflarestorage.com` on the same screen; it is the same for all three.

Then open your domain in the dashboard:

5. **Rules, Overview, Create rule, URL Rewrite Rule.** Name: `drill root`. Choose **Custom filter expression**, then **Edit
   expression**, and paste `(http.host eq "drill-status.example.com" and http.request.uri.path eq "/")`. Under **Path** choose
   **Rewrite to, Static**, and type `/index.html`. Leave the query alone. **Deploy.**
6. **Caching, Cache Rules, Create rule.** Name: `drill cache`. Expression: `(http.host eq "drill-status.example.com")`. Choose
   **Eligible for cache**. Under **Edge TTL**, choose the setting that uses the cache-control header if there is one and bypasses the cache if not.
   Under **Browser TTL**, choose **Respect origin**. **Deploy.**
7. **Caching, Configuration:** if **Always Online** is on, note that it was, and switch it off. It counts for the whole domain.

### B. The server (10 minutes)

At [DigitalOcean](https://www.digitalocean.com) press **Create, Droplets**:

- **Image:** in the Marketplace, "Docker on Ubuntu". **Size:** Basic, Regular, 1 CPU, **2 GB**. **Region:** the nearest one.
- **Authentication:** an SSH key. The agent gives you the text to paste.
- Not an ARM machine: the monitor's image has none. Any other provider will do that rents x86 servers by the hour, but not
  Cloudflare, since the page is there.
- **The address must stay the same when the server is switched off,** or step 6 cannot succeed. At DigitalOcean it does. At Google
  Cloud it does not by itself: before the day, open **VPC network, IP addresses** and make the address of the server
  [static](https://docs.cloud.google.com/compute/docs/ip-addresses/configure-static-external-ip-address). In step 3 it is then **Stop**, and in step 6 **Start**.

Copy the server's IP address. In Cloudflare, under **DNS, Records, Add record**: type `A`, name `drill-admin`, the IP address, and
**the cloud must be grey ("DNS only")**. Give the address to the agent.

### C. The mail (5 minutes)

With a private Gmail account that has 2-Step Verification: open <https://myaccount.google.com/apppasswords>, make one called
`drill`, and write this line into `drill.env`. The address has `%40` in place of `@`, and the password no spaces:

```text
SMTP_URL=smtps://your.name%40gmail.com:abcdabcdabcdabcd@smtp.gmail.com
```

A Google account of a company or a school may not offer this. Any other SMTP account with TLS will do. **On the phone, let the mail
app show notifications of this account,** since you will measure how fast an alert comes.

### D. GitHub (5 minutes)

On GitHub open the settings **of the organisation**, not your own: **Developer settings, OAuth apps, New OAuth app**.

- Application name `Drill`, homepage `https://drill-status.example.com`
- Authorization callback URL `https://drill-admin.example.com/sign-in/github/return`

Press **Register application**, then **Generate a new client secret**. Write the client ID and the secret into `drill.env`.
Be signed in to GitHub on your phone too, before the day.

## 2. What the agent does alone, the day before

You need not be there. It takes the agent about an hour, most of it waiting: [the preparation](preview-drill-preparation-v1.md). It builds the images,
sets the server up, makes "yesterday's backup", and tries alone what needs no person: many writers at once in the real store, the rule for `/`, a backup
that nobody else can read, and a page that is moved while the old one is down. **It must be done the day before,** because step 9 puts back that backup.

## 3. The drill

**How it goes.** You read a step aloud, do your part, and say what you see. The agent does its part and writes down the times from its clock.
A step has gone right when **all** of "What must happen" has happened. If not, do not repair it: take a picture, write it into the box, do what
"If not" says, and go on. A surprise is a good result of a drill.

| Minute | Step | Your part |
|---|---|---|
| 0 | 1. Begin, and sign in with GitHub | 10 min |
| 10 | 2. The product fails | 8 min |
| 18 | 3. The server is off | 1 min, then a break of 10 |
| 30 | 4. Two people write at the same moment | 5 min |
| 35 | 5. A downtime is called off | 2 min, then a break of 12 |
| 50 | 6. The server is back | 6 min |
| 56 | 7. GitHub is gone | 6 min |
| 62 | 8. The key of the store is gone | 14 min |
| 76 | 9. The server is lost | 14 min |
| 90 | 10. End, and sign | 10 min |

### Step 1. Begin, and sign in with GitHub

**You,** on the laptop: open `https://drill-status.example.com`. Then on the phone open `https://drill-admin.example.com`, press the button for
**GitHub**, and allow the app.

**What must happen**

- The page shows "All systems operational", at the address without anything behind it.
- GitHub names the app and what it may read. Then you are in the admin, on Home. This may take a minute.

**If not.** "GitHub does not show you as a member": the app was made in your own settings, or your membership is not accepted. "You already have an
account": sign in with the link of the agent first, and add GitHub under your name, **Ways to sign in**. For anything else the agent makes a
link; go on with that, since you need the phone signed in. If you came in as a viewer, the agent makes you an owner: `status sign-in-link --email <your address> --role owner`.

**If somebody else is near** who has a GitHub account but is not in the organisation: let them try too. They must be refused.

| Time | Result |
|---|---|
| Before 15:41 | **Passed.** The user came in with GitHub as an owner, and was recognised by the address that GitHub had verified. Nobody from outside the organisation tried |

### Step 2. The product fails

**The agent** plans a downtime of `Webhooks`, "Router swap", that begins **35 minutes from now** and lasts 30. Then it says "now", and stops the shop:
`docker compose stop shop`.

**You:** put the phone down and wait for the mail. When it comes, open its link, read the draft, and press **Publish**. Then look at the page on the
laptop. Do not load it again.

**What must happen**

- Within **5 minutes** a mail: "Status page: A draft waits for you". We measured about 3 minutes on one machine.
- The draft says "Problem with Website", and that readers do not see it yet. It names no address and no error.
- The page changes by itself within **about 2 minutes** after your press: "Website: major outage".

**If not.** The link asks you to sign in: the mail app has a browser of its own, so open the link in the browser where you are signed in. No mail after 5 minutes: look into the spam folder, then open Home on the phone. If the draft is there, only the mail failed; the agent
reads `docker compose logs status`. If there is no draft either, the agent reads the log of the monitor and runs the doctor. Go on
with **Report a problem**.

| From "now" to the mail | From "Publish" to the page | Result |
|---|---|---|
| Shop stopped 15:41:55, draft made about 2 min 7 s later, mail seen on the phone at 15:44 | Published 15:44:48, on the page by 15:45:02: at most 14 s | **Passed.** 3 min 7 s from the failure to the readers. The open page changed by itself |

### Step 3. The server is off

**The agent** starts the shop again, waits for the page to have the downtime, and says "off". **You** switch the server off at the provider: **Power,
Turn off** (at DigitalOcean the switch at the top of the Droplet). Open the page on the phone, and leave it open. **Now have a break of ten minutes.**

**What must happen**

- The admin does not answer any more. **The page does,** the whole time, on every link. Try "History" too.
- After **10 to 12 minutes** the page says by itself: "This page may be out of date. Last confirmed …".

**If not.** If the page is gone, that is the worst result this drill can have. Take a picture and note the time. The agent looks at what the CDN
answers. Then stop: the rest needs the page.

| Server off at | "May be out of date" at | Page answered all the time? |
|---|---|---|
| Switched off from 15:50; the admin was gone at 15:51:09 | 16:00:20 | **Passed.** Yes: 122 of 122 requests by 16:02, on the front page and the history. Other links were not counted |

### Step 4. Two people write at the same moment

**You** sit at the laptop, in a new terminal. This is what your team would do in a real outage. The agent has set the three
variables of the store there and has typed the line; read it. The agent has another such line, with "Payments are slow" and `payments-api=partial`,
in another terminal with a key in variables of its own.

```sh
stainlex status incident open "Search is slow" --component website=degraded --without-admin --store s3://drill-page
```

Count to three aloud. You both press Enter on "three".

**What must happen**

- Both commands say "Published. Readers see it at …", within about **15 seconds**.
- Within 2 minutes **both** are on the page. The other incident from step 2 is still there too.
- The page now says "Updated by hand at …. Automatic updates are paused."

**If not.** "The change is on record, but readers do not see it yet": that is allowed. Do not write it again; run the line that it prints. If
one of the two is on the page and the other is not after 3 minutes, the agent runs `stainlex status publish --without-admin --store
s3://drill-page` and notes it as a fault.

| Both pressed at | Both on the page at | Result |
|---|---|---|
| 16:02:32, both by an agent, from two folders of one laptop with the same key | 16:03:04 | **Passed.** The commands took 7 and 10 s |

### Step 5. A downtime is called off

It is now about ten minutes before the downtime begins. Its server is off, so nobody can stop it in the admin.

**You,** in the same terminal:

```sh
stainlex status downtime cancel --without-admin --store s3://drill-page
```

**What must happen**

- It says "Router swap: Cancelled". If it asks for an id, because more than one is open, add the one it shows after `cancel`.
- The page says so too, within 2 minutes.

**Now have a second break, until two minutes after the time at which the downtime would have begun.**

**If not.** The agent reads the message aloud and follows it. Note the time; step 6 shows whether the downtime begins all the same.

| Cancelled at | It would have begun at | Result |
|---|---|---|
| 16:03:20, on the page by 16:03:45 | 16:13 | **Passed.** The server stayed off until 16:15 |

### Step 6. The server is back

**You** switch the server on at the provider, and wait. Do nothing else. After three minutes open the admin on the phone.

**What must happen**

- The admin answers within **3 minutes**, without a command from anybody, and you are still signed in.
- Under **Incidents** there are "Search is slow" and "Payments are slow", **each once**.
- "Router swap" is **cancelled**. It has not begun, neither in the admin nor on the page.
- The page loses the line "Updated by hand" within 2 minutes. Nothing on Home waits as a conflict.

**If not.** The admin does not answer after 5 minutes: the agent looks with `docker compose ps`, and starts it by hand. An incident is there twice, or
the downtime has begun: this is the fault the drill looks for. The agent saves the log and a copy of the database before anybody
touches anything.

| Server on at | Admin answers at | Each once? | Downtime not begun? |
|---|---|---|---|
| 16:15:04 | 16:16:04, after 60 s; nobody typed anything | **Passed.** Yes, both | **Passed.** It did not begin. The line "Updated by hand" was gone. The API said "This maintenance was cancelled." twice: see [the record](preview-drill-record-v1.md#2-what-surprised-us) |

### Step 7. GitHub is gone

**The agent** blocks GitHub for the admin: `docker compose -f compose.yml -f compose.override.yml -f block-github.yml up -d --wait status`.

**You,** on the phone: open your name, press **Sign out**, and try to come back with GitHub.

**What must happen**

- "The sign-in provider does not answer. Try again in a minute, or use another way to sign in." This may take half a minute.
- The agent opens a terminal on the server and makes a link, `docker compose exec status stainlex status sign-in-link --email you@example.com`, and
  shows it as a QR code or sends it to your own address. You press **Sign in**, and are in, **as an owner, with the same name as before**.

The agent then lets GitHub through again with `docker compose up -d --wait`.

**If not.** If the link does not work, make a second one: it works once, for 15 minutes. If you come in as somebody new, note it.

| From "Sign out" to being in again | Result |
|---|---|
| Not measured: the user did not sign out. The link was ready 22 s after it was asked for; GitHub was blocked at 16:19:44 | **Passed, by an agent.** The admin said "The sign-in provider does not answer", to a return from GitHub that was made up. The link signed in as the same owner, and a second use was refused |

### Step 8. The key of the store is gone

**If one key serves all three buckets, do not revoke it,** since the backup and the spare need it too. The agent then puts a wrong secret for `drill-page` into
`.env` and starts the admin again. The store answers 403, as it should after a revocation. **That is not the same as a real revocation:** the admin starts
anew, and how fast Cloudflare forgets a key is not seen. Write into the result which of the two it was.

**Otherwise you,** in Cloudflare, where you made the tokens: open the menu beside the token of `drill-page` and press **Roll**. The old key is dead at once.
(No "Roll" there? Delete the token and make a new one, as in A4. Then the key ID changes too.) Write the new secret into `drill.env`; the key ID stays. **Do not tell the agent the time.** Then, in the admin on the phone, post an update to "Search is slow".

**What must happen**

- Within **3 minutes** a mail says that publishing is not working.
- Home says **"Not published yet"**, since when, and what readers still see.
- The page is still up, with what it said before.

**Now the agent** puts the new secret into `.env` and starts the admin again, `docker compose up -d --force-recreate --wait status`.

- Within **2 minutes** your update is on the page, and Home no longer complains. A mail says "Working again".

**If not.** If publishing goes on although the key was rolled, Cloudflare has not yet forgotten the old one: wait 5 minutes and note it. If the new key does not
work, the agent compares the length: the secret has 64 characters, and is not the value of the token.

| Key rolled at | Mail at | New key in at | Update on the page at | Result |
|---|---|---|---|---|
| 16:21:47, **a wrong key and not a revocation** | By 16:23. The admin noticed within 5 s | 16:28:28 | 16:28:51, after 23 s | **Passed.** Home said "Not published yet" and since when, readers kept the last good page, and the mail "Working again" came |

### Step 9. The server is lost

We pretend that the server has burned down. The backup is from yesterday, and much has happened since.

**The agent** stops everything and makes an empty place for it: `docker compose down --volumes` deletes the database and all the state. It takes the backup that it
fetched from `drill-backup` yesterday, and follows
[Bring a backup back](../../../docs/cli/guides/status-page-care.md#bring-a-backup-back) **to the letter**, with nothing from memory. It shows you the new sign-in link.

**You** sign in and read Home aloud. Look at the people and the keys. Then press **I have looked. Go on**.

**What must happen**

- The page is up the whole time, and **looks the same before and after**. "Written after the backup" is still in its history, and so is everything from today.
- Home says "This page was restored from a backup", and lists your people and keys. Your phone was signed out.
- The incidents of today are in the admin again, each once, also before your press. The page was not changed but for its figures of uptime, which go on counting. From the agent's first command to your press takes **under 15 minutes**.

**If not.** If the page has gone back in time, take a picture at once. If the restore refuses, the agent reads its message aloud, and does only what it says:
that message is what a stranger would have.

| Began at | Signed in at | "Go on" at | Page unchanged? | Result |
|---|---|---|---|---|
| 16:29:24 | Before 16:30:59 | 16:30:59, after 95 s, by an agent | The text of the page, its history and all 8 incidents and downtimes was the same before and after, but for the time of the last change: see [the record](preview-drill-record-v1.md#2-what-surprised-us) | **Passed.** The backup was of 15:31. What came after it is in the admin again, each once |

### Step 10. End

**You:** resolve every incident that is open, in the admin on the phone. Then read [§5](#5-sign) and sign, or do not.

**What must happen:** the page says "All systems operational" again, within 2 minutes.

| All resolved at | "All systems operational" at | Result |
|---|---|---|
| 16:32:16, by an agent | 16:33:00, after 44 s | **Passed.** The doctor: 16 checks, no error, 2 notes |

**The agent** runs the doctor a last time, and adds the lines of `drill.log` below §5. While the server is there, it is also a good moment for the walk with a phone in
the [accessibility proof](f50-accessibility-proof-v1.md): a phone needs an address with `https`.

## 4. Clean up, so that nothing costs money

**The same day, in this order.** A server that is only switched off goes on costing money, [until it is destroyed](https://docs.digitalocean.com/products/droplets/details/pricing/).

- [x] The agent has copied `drill.log`, the output of `docker compose logs` and the results out of the server
- [x] DigitalOcean, or as on 2026-12-30 Google Cloud: **Destroy** the Droplet, not "Turn off". Delete its backups or snapshots, if you made any, and the SSH key
- [x] A static address at Google Cloud: release it, since it costs money also without a server
- [x] Cloudflare, DNS: delete `drill-admin`
- [x] Cloudflare, R2: delete the three tokens. In `drill-page` remove the custom domain. Empty and delete the three buckets
- [x] Cloudflare, the domain: delete the rules `drill root` and `drill cache`. Switch Always Online on again, if it was on (it was off)
- [x] GitHub: delete the OAuth app `Drill` of the organisation
- [x] Google: delete the app password `drill`
- [ ] Laptop: delete `drill.env`, the folder with the backup and the folder `cli`
- [ ] After a week, look at the bills of DigitalOcean and Cloudflare. Both must show nothing new

## 5. Sign

Only the person who held the drill fills this in. **Nobody has signed yet.** The user approved the remaining steps in the chat with the agents.

| | |
|---|---|
| Name | |
| Date of the signature | |
| Commit (`git rev-parse HEAD`) | Filled in by an agent: `5d5cc1886` |
| Store and CDN | Filled in by an agent: Cloudflare R2 with its own domain |
| Server and its place | Filled in by an agent: Google Cloud e2-micro, us-central1 |
| Steps that were not right, by number | |
| I would trust this page in a real outage (yes or no) | |

**Task 1778 is done when** every step has a time and a result, and each surprise has a task or a line in the
[runbook](../../../docs/cli/guides/status-page-outage.md):

The surprises of 2026-12-30, and the lines of `drill.log`, are on [the record](preview-drill-record-v1.md#2-what-surprised-us).

## 6. What this drill does not show

- **On 2026-12-30 also:** a person who does not know the product, a key that is really revoked, and GitHub itself while it is down.
- **Amazon S3 and Google Cloud Storage.** For S3 with CloudFront the two scripts and steps 1 to 4 would have to be done again.
- **D1, and the size of its statements.** The status page runs on Cloudflare's database only from release R2 on (tasks 1845 to 1850), so it is no part of this
  release. What is not known about the monitor's own history in D1 is in the [M22 proof, §3](m22-proof-v1.md).
- **A second, truly other server.** Step 9 uses the same machine with nothing left on it, which saves half an hour of waiting for a name.
- **Mail to readers.** It comes with Core, and gate G5 holds the drill again.
