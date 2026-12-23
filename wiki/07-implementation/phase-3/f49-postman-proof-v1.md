---
title: The F49 Postman workspace proof (v1)
version: 1
status: passed 2026-12-18, with two defects found and fixed
milestone: F49
---

# The F49 Postman workspace proof (v1)

This page records task 1416: `stainlex postman` run against a real Postman workspace, with the maintainer, on their
free Postman account, on 2026-12-18. It answers the UNCONFIRMED register R-1 to R-11 of
[design 2 §10](f49-postman-design-2-v1.md). The API key and the workspace IDs are not recorded here; a collection UID
is shown with its owner prefix as `<owner>`.

## 1. What was run

- **Project:** a scratch copy of `test/fixtures/openapi/petstore-swagger2` plus `.stainless/workspace.json`, as the F49
  end-to-end spec builds it.
- **CLI:** built from `feat/f49-postman`.
- **Converter cache:** `STAINLEX_POSTMAN_CONVERTER_DIR` set to a fresh scratch directory.
- **Key:** `POSTMAN_API_KEY` in the shell, loaded from an env file outside the repository. Every request used the
  `X-API-Key` header only, against `api.postman.com` (the default `--api-url`).
- **Date:** 2026-12-18. Maintainer actions in the Postman app are marked below.

## 2. Steps and results

| # | Step | Result |
|---|---|---|
| 1 | `stainlex postman setup` | Printed "fetching from https://registry.npmjs.org/" first, installed 6.4.6, exit 0 |
| 2 | `stainlex postman generate` | 18 requests in 3 folders; 2 endpoints not in the SDK; exit 0 |
| 3 | `stainlex postman push --create --workspace <id>` | "Created `<owner>`-… in workspace … with 18 requests." and the `Set POSTMAN_COLLECTION_UID…` line; exit 0 |
| 4 | Unchanged `push`, code at `053cae9` / `00c975f` | **Defect 1.** 12 of 18 requests reported "changed", plus "Collection settings or folders changed", on every run |
| 5 | Unchanged `push` twice, after fix 1 | "already up to date" both times; no PUT |
| 6 | Real change: petstore summary "Find pet by ID" edited to "Find a pet by its ID (proof edit)", then `push` | **Defect 2.** Said "already up to date": missed. After fix 2: "changed pets.retrieve — 1 changed, 17 unchanged", then "already up to date" |
| 7 | Maintainer in the Postman app | Added a post-response script on `pets.retrieve`; added a hand-made request "my team request" in `pets`; forked the collection into a second workspace (visible through `GET /collections/{uid}/forks`) |
| 8 | Second edit (`pets.delete` summary "Deletes a pet (second proof edit)"), then `push` | 1 changed, 1 kept, 17 unchanged, and a `Postman/RequestKept` warning naming "my team request". A later `GET` showed the team's script on `pets.retrieve` kept, the hand-made request kept (19 requests) and the `pets.delete` description updated. `PUT` accepted the kept items with their `uid`s stripped |
| 9 | `push` again | "already up to date" (with the `RequestKept` warning) |
| 10 | `push --prune --dry-run` | "removed my team request … Would push … 1 removed, 18 unchanged"; nothing deleted. It also printed "Collection settings or folders changed.", wording to revisit |
| 11 | Fork | The maintainer confirmed the fork offered **Pull changes** with the `pets.delete` change after the push, and pulling worked |
| 12 | Secret check | A grep of every run's stdout and stderr, and of every stored file, found no API key |
| 13 | Transport | Every request used the `X-API-Key` header only |

## 3. The two defects the proof found

1. **False changes on an unchanged push (step 4), fixed in `5e31057e9`.** Postman stores a normalised copy of what is
   sent, and the change test compared the raw generated collection with it. Observed in a recorded `GET`: descriptions
   `{content, type}` become plain strings; `request.name`, `url.query: []`, `url.variable: []`, body `{}`, variable
   `disabled: false` and `type: any`, and the collection `event: []` are dropped; an `oauth2` entry gains
   `type: "string"`; responses gain `responseTime` and a null `body`; `originalRequest.header: []`, `url.raw` and
   path-variable `id`s are added; `info.schema` comes back in the `schema.getpostman.com` form; `createdAt`,
   `updatedAt`, `uid` and `lastUpdatedBy` exist only remotely. The fix compares both sides after the same
   normalisation, records the real `GET` as a sanitised fixture, and makes the fake API normalise on `GET`.
2. **A real edit missed (step 6), fixed in `15a929bf3`.** The converter writes the operation's summary and
   description into `request.description`, and the change test did not compare it. The fix compares it, with a spec
   built from the two real files and real-change cases for a header, an oauth2 scope, an auth scheme, a body,
   `request.description`, a method and a path.

## 4. The UNCONFIRMED register, answered

Outcomes: **Confirmed**, **Refuted**, **Not checked** (the proof did not exercise it; it stays UNCONFIRMED).

| # | Claim | Outcome | Evidence |
|---|---|---|---|
| R-1 | `api.getpostman.com` answers as `api.postman.com` does | Not checked | Only `api.postman.com` was used (step 13). The note the register already carries, that `GET` answers in a normalised form, is confirmed by step 4 and handled by defect 1's fix |
| R-2 | An update made with `PUT` is offered to forks through **Pull changes** | Confirmed | Step 11: after the push the fork offered Pull changes with the `pets.delete` change, and pulling worked |
| R-3 | An environment file without `_postman_exported_at` and `_postman_exported_using` imports | Not checked | No environment file was imported |
| R-4 | `PUT` accepts a client-chosen UUID for a new item | Not checked | No push added a new item; every push changed or kept existing ones |
| R-5 | A missing collection answers 400 "Collection Not Found" or 404 | Not checked | No push or `GET` targeted a missing collection |
| R-6 | Postman's `bearer` auth cannot carry a custom keyword | Not checked | No bearer-with-keyword collection was pushed |
| R-7 | The `collectionId` path parameter takes the UID form as well as the ID | Confirmed | Every `push` after `--create` called `GET` and `PUT /collections/<owner>-<id>` with the UID that `--create` printed (passed as `--collection`), and `GET /collections/<uid>/forks` answered too; each succeeded. |
| R-8 | `POST /collections` accepts a collection with every `id` removed and answers with its `uid` | Confirmed | Step 3: created with 18 requests and printed its UID |
| R-9 | Postman never returns a request or a URL as a plain string | Confirmed | The real `GET`s of steps 4 to 10 were all read through the remote schema, which refuses a string, with no refusal. The recorded `GET` is a fixture |
| R-10 | `PUT` accepts a kept remote request or folder sent back as read, without its `uid`s; a push after `--create` reads Postman's normalised copy as unchanged | Confirmed | Step 8: kept items sent without `uid`s were accepted and survived; steps 5 and 9: unchanged pushes made no `PUT` |
| R-11 | `GET` returns `info.schema` as sent | Refuted | Step 4: it comes back in the `schema.getpostman.com` form. Push already leaves `info.schema` out of its comparison, so no code change |

## 5. Left open

R-1, R-3, R-4, R-5 and R-6 stay UNCONFIRMED. The design already maps both documented answers for R-5 and falls
back to a new item without `id` for R-4. The `--prune --dry-run` line "Collection settings or folders changed." on an
unchanged collection (step 10) is wording to revisit.
