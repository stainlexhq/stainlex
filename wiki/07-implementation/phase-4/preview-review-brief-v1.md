---
title: Brief for the outside security review of Preview (v1)
version: 1
status: ready to send 2026-12-30; no reviewer yet; the review follows the release (D270)
milestone: M24
---

# Brief for the outside security review

This page is for **you, the person who may review the stainlex status page** ([F50](../../02-spec/f50-status-page.md)).
It is all you need to say yes or no, and to begin. Stainlex is an open-source SDK generator (AGPL-3.0-or-later) with an API
monitor, and the status page is its first part with accounts. **The review comes after the release** (gate G3, task 1779): people may
use the status page already, its guides say that no outside person has reviewed it, and what you find leads to a fix release. Agents wrote the
code and its tests, and no person has read it for security. That is why we ask a person.

## 1. What it is

A page on which a company tells its customers what is broken and when work is planned, like Atlassian Statuspage. The company runs it
itself. It has two halves:

- **The public page:** finished files in an object store behind a CDN. No code runs when somebody reads it.
- **The admin:** one Node.js process with a SQLite file, behind a proxy with HTTPS. People sign in with Google, GitHub, Microsoft, any OpenID
  Connect provider, a link by email, or a link that somebody prints on the server. It has forms, an API with keys, and three roles: viewer, editor, owner.

When the admin is down, anybody with the key of the store can write to the page from a laptop. The admin takes these files in when it is back.

## 2. What it must protect, and from whom

| Protect | From |
|---|---|
| **Who may write on the page.** A false "we were hacked" does harm at once | A stranger with any number of requests; another website that a signed-in person visits; a member who wants a higher role |
| **What is not public yet:** drafts, private notes, names and addresses of the team, what the monitor watches | The same, and whoever steals a backup, or holds the store's key |
| **Sessions, sign-in links, API keys, the keys of the stores** | The same |
| **That the page can be read,** also when all else fails | Whoever writes text that we show: a name at a sign-in provider, the monitor's data, a file in the store |

**We do not defend against** whoever controls the server, an owner who means harm, a sign-in provider that lies about its own people, or a CDN that
changes the files. If you think that one of these lines is drawn wrongly, that is a finding too.

## 3. Run it in ten minutes

You need Git, Node.js 24.15 or newer and pnpm 11. No Docker, no account, no key. The second line takes most of the time.

```sh
git clone https://github.com/stainlexhq/stainlex && cd stainlex && git checkout <commit>
pnpm install --frozen-lockfile && pnpm build
node tools/prepare-status-walk.mjs
```

The script starts the admin on port 8480 and the page on 8490, with three components, a check of the monitor and a change that did not fit. It prints a
link that signs you in as an owner, and the folder with all its files. Press Enter in it once, and it puts a backup back.
Attack this as you like: it is all on your machine. For another person with a role of your choice, in the printed folder:

```sh
node <the clone>/apps/cli/dist/main.js status sign-in-link --email grace@example.com --role viewer --state ./status.sqlite
```

Browsers do not keep two sessions apart by port, so use a second browser for the second person. For a page that lasts longer, and for our tests, see
[§4 of the evidence](preview-security-evidence-v1.md).

## 4. Where the sensitive code is

TypeScript, about 48,000 lines without tests, comments and blank lines. **About 7,300 of them carry the security,** and we ask you to read these. `V` is
`packages/status-server/src/services`, `S` is `packages/status/src/services`, `N` is `packages/status-runners/src/services`.

| Area | Lines | Begin with |
|---|---:|---|
| **The door:** every request takes one way; session, forged requests, roles, limits | 1,100 | `V/request-handler.service.ts`, `V/access-guard.service.ts`, `V/route-table.service.ts`, `V/session.service.ts`, `V/request-forgery-guard.service.ts`, `V/client-address.function.ts` |
| **Signing in, people and keys** | 2,800 | `V/openid-connect.sign-in-method.ts`, `V/github.sign-in-method.ts`, `V/email-link.service.ts`, `V/sign-in-link.service.ts`, `V/member-match.service.ts`, `V/api-key.service.ts` |
| **From text to HTML,** with Markdown and an owner's own HTML and CSS; and the lists of what may become public | 800 | `S/safe-html.function.ts`, `S/custom-html.service.ts`, `S/custom-style.service.ts`, `S/incident-markdown.service.ts`, `S/site-rows.service.ts` |
| **Writing without the admin, taking it in, and restoring a backup** | 2,100 | `packages/status/src/schemas/emergency-file.schema.ts`, `S/emergency-publish.service.ts`, `S/emergency-intake.service.ts`, `S/restore-catch-up.service.ts` |
| **The page that calls the API from the browser,** where people paste a key | 300 | `V/api-screen.service.ts`, `V/api-trial-content.service.ts`, `packages/status-server/src/browser/api-trial.ts` |
| **The HTTP server** and the headers | 200 | `N/node-http-server.service.ts`, `packages/status-server/src/constants/security-headers.constant.ts` |

The [security evidence](preview-security-evidence-v1.md) has the borders drawn (§3), each threat with its tests (§6), and what we know and have accepted (§9).
**Read §9 before you write a finding,** and tell us where you would not have accepted it.

## 5. What our tests cover, and what they cannot

**They cover** every route with every role, key and origin; hostile text in every column of the database, opened in a real browser; private marks looked
for in every published file and log line; and most protections were switched off once to see the test fail.

**They cannot** show an attack that nobody thought of. They do not cover: timing; real providers, which were recorded or made up; a real proxy, CDN and
store, which only the [outage drill](preview-drill-v1.md) of 2026-12-30 used, and without an attack; the content policy in Firefox and Safari; many addresses at once; the code of the packages
that we bring (`openid-client`, `nodemailer`, `micromark`, `parse5`, `@csstools/css-tokenizer`); the container image.

## 6. What we are least sure of

Please spend your time here first.

1. **Whose account is it?** A person is matched once by a verified email, and by the provider's id after that. Can two ways of signing in be made to meet in
   one account that is not theirs?
2. **An owner's own HTML and CSS on the public page.** It is refused by lists that we wrote, and stopped by a policy that is in a `<meta>` tag, since an object
   store sends no header.
3. **Files that a stranger plants in the store,** with a leaked key: they are read by the admin, shown to the team, and in part published.
4. **After a restore,** people and keys that were ended are back. The door is shut until an owner has looked. Is it shut everywhere?
5. **`X-Forwarded-For` and the limits:** one number in the settings, `trustedProxies`, decides whom we count. What if it is wrong?
6. **The API page** is the only one whose script may call the server.
7. **The email link:** may it be used up, guessed, or finished in another browser?

## 7. What is not part of this review

- **The `execute` tool of the MCP servers that stainlex generates.** It is another product and has a review of its own. Please leave it out.
- The rest of stainlex: the SDK generator, the CLI for other tasks, the monitor itself but for what the admin reads of it.
- Email to subscribers and the import from Statuspage. They came with 0.6, after this brief, and get a second review (task 1813).
- Any machine of ours, of our users or of a provider. **Attack only what you started yourself.**

## 8. What you give back

1. **Findings,** each with where it is, how to do it, what comes of it, what you would change, and one of these:

   | Severity | Means | What we do |
   |---|---|---|
   | Critical | A stranger writes on the page, or becomes a member | A fix release at once, and word to our users. You look again at the fix |
   | High | A member gets a higher role; private text or a secret gets out | A fix release, before any other work. You look again |
   | Medium | It needs luck, or a mistake of the team | Mended in the next release, or a reason in writing that you accept |
   | Low, or a remark | Worth knowing | A task |

   Send them **in private**: to whoever sent you this, or as a [private report](https://github.com/stainlexhq/stainlex/security) on GitHub. Not as an issue.
2. **What you looked at and what you did not,** in a few lines. "I did not get to the feeds" is a good sentence.
3. **A second look** at what we mended. Each finding gets a test that fails first.
4. **Your signature** in [§11 of the evidence](preview-security-evidence-v1.md): your name, the date, and **the commit that you reviewed**. If you would not sign, say
   so and why, and our guides go on saying that the review is open. You sign that you have looked, not that it is safe.

We should like to name you in the release notes, if you agree.

## 9. How long it takes

**Six days for one person, of which one is the second look.** Four would be a look at the door and the sign-in alone; more than eight we would not expect.

| Days | For |
|---:|---|
| 0.5 | Start it, read the evidence, draw your own picture |
| 2 | The door, signing in, people and keys |
| 1 | Text to HTML, the owner's own HTML, the API page |
| 1 | Writing without the admin, planted files, restore, backups |
| 0.5 | Attack the running server with your own tools, and write the findings |
| 1 | The second look, a week or two later |

This is our guess from the size of the code. Yours counts for more.
