---
title: Stack decisions v9
version: 9
status: S25 added 2026-12-29 (F50 task 1756); awaiting the maintainer's review
---

# Stack decisions v9

These are the technology choices for **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration. Version 9 adds one library: **S25**, with which people sign in to the
admin of the self-hosted status page ([F50](../02-spec/f50-status-page.md), [design part 2
§9.2](phase-4/f50-status-page-design-2-v1.md)).

**Changes from [v8](stack-decisions-v8.md):** S1–S24 are unchanged and carried by reference from v2–v8. S25 is new.

| # | Layer | Choice |
|---|---|---|
| S25 | OpenID Connect sign-in of the status page's admin (F50, `@stainlex/status-server`) | **`openid-client` 6.9.1, exact** (MIT). It brings `oauth4webapi` 3.8.9 and `jose` 6.3.1. The tests' own issuer signs with **`jose` 6.3.1, exact** (MIT, a development dependency) |

## Why S25

- **No cryptography of our own.** State, nonce, PKCE, issuer, audience, times and signature are checked by the library.
  Our code holds only the rules of the design: whom a provider vouches for, and who may come in.
- **It runs on Workers.** It is built on `fetch` and Web Crypto and imports nothing from `node:`, and neither do its two
  dependencies. The bundle check of the status packages covers it once the admin's module uses it.
- **Checked on 2026-12-29,** on the npm registry and in GitHub's advisory database:

| Package | Released | Licence | Provenance | Install script | Open advisories |
|---|---|---|---|---|---|
| `openid-client` 6.9.1 | 2026-11-20 | MIT | SLSA v1 | none | none |
| `oauth4webapi` 3.8.9 | 2026-11-20 | MIT | SLSA v1 | none | none |
| `jose` 6.3.1 | 2026-12-08 | MIT | SLSA v1 | none | none; three old ones end at 4.15.4 |

All three are older than the seven days of `minimumReleaseAge`, and MIT code may be part of a work under
AGPL-3.0-or-later.

## Three defaults of the library that are not safe enough here

Read in its source, version 6.9.1. Each has a test in `openid-connect.sign-in-method.spec.ts`.

1. **It does not check the signature of an ID token from the token endpoint,** which the standard allows because the
   connection is TLS. We switch the check on (`enableNonRepudiationChecks`).
2. **For `login.microsoftonline.com` it takes a description that names another issuer,** and then any tenant's token. We
   compare the issuer of the description ourselves, and the token's `tid` as well.
3. **It takes the return address from the request it is given.** We give it the address built from `adminUrl`, with only
   the query of the request.

**Cost if wrong.** Low. All use of the library is in `openid-connect.sign-in-method.ts` and
`sign-in-refusal.function.ts`, behind the port `ISignInMethod`. The rules use its type of a claim set only.
