---
title: M18 Python and Go gaps plan, tasks 5 (v1) — Honcho in Go
version: 1
status: draft 2026-12-24 (from the Honcho Go analysis); ruling R37 2026-12-24
milestone: M18
---

# M18 Python and Go gaps plan, tasks 5 — Honcho in Go

The M18 gate (task 1373) needs Honcho to build in Go without `--skip-unsupported`. A read-only analysis on
2026-12-24 built the Honcho fixture (`test/fixtures/openapi/honcho/`) in Go on both surfaces and grouped every
`Unsupported/NotYetWritten` finding by its refusal row in `go-method-refusal-rows.constant.ts`. These tasks (1378,
1379 and 1420–1426) lift the groups that refuse Honcho on the v2 surface. The [M18 plan](m18-python-go-gaps-plan-v1.md)'s
global constraints apply, including the evidence rule: a form is written from a pinned Stainless SDK, or written by
analogy and marked UNCONFIRMED in code, on its F-page and in the support matrix. Go paths are under
`packages/targets/go/src`.

## Ruling R37 (2026-12-24)

- The gate's Honcho Go input uses `enable_v2: true`. v2 is required. A task writes v1 too only where its section
  says so.
- Untyped `{}` responses are written by analogy as `any` (v2) / `interface{}` (v1), the way Go writes unknown
  properties, and marked UNCONFIRMED in code, on [F23](../../02-spec/f23-go.md) and in the registry row detail.
  They are no longer refused.
- Unpinned compositions are written by the nearest pinned analogy and marked UNCONFIRMED.

**Numbering.** 1378 and 1379 were free. 1380–1399 are the pagination tasks ([tasks 4](m18-python-go-gaps-plan-tasks-4-v1.md))
and 1400–1419 are F49's, so the rest start at 1420.

Pin keys:

- **OG** = `openai-go-a157b3db` (v2).
- **MG** = `metronome-go-92cc7230-source` (v2).
- **A** = `anthropic-sdk-go-1.31.0-source` (v2).
- **H** = `hypeman-go-0.21.0-source` (v2).
- **K** = `knock-go-1.5.0-source` (v1).
- **L** = `lithic-go-0.116.0-source` (v1).
- **CG** = `cloudflare-go-08b721e2-source` (v1).
- **XG** = `telnyx-go-f400f98a-source` (v2).
- **SL** = `langsmith-go-ae48daa2-source` (v1).
- **WG** = `waldeedle-stainless-go-21c4647e-source`.

## Tasks

### Task 1378: Go page fields with no purpose (S)
- **Files.** `constants/go-page-number-page.constant.ts`, `go-offset-page.constant.ts` and
  `go-cursor-page.constant.ts` (on the 1397 base): a response field with no purpose whose type is a plain top-level
  primitive is declared as a plain page field and never read. v2 follows OG `pagination.go:22-34`, v1 follows CG
  `:312-327`.
- **Tests.** Goldens on both surfaces for a page_number page with `total` and `size`. Honcho's 7 `list`s no longer
  raise `paginationScheme` (v2) or `v1PaginationScheme` (v1).
- **Commit:** `feat(go): pagination fields with no purpose on both surfaces (F23, F13)`. **Depends on:** 1397 (and
  1398 if it lands first).

### Task 1379: Go paged POST (S)
- **Files.** `services/pagination-scheme.service.ts:190` and `v1-pagination-scheme.service.ts:189`: drop `pageVerb`
  for a JSON or empty body. The method is written as MG `v1contractproduct.go:86-101, 801-828` (v2). v1 is
  UNCONFIRMED (U-36, by analogy with SL `run.go:111-126`), and so is a v2 `page_number` page on a POST (U-37). A query
  page beside a body is UNCONFIRMED and depends on 1420.
- **Tests.** Goldens on both surfaces, and a process spec that walks two pages of a POST list with a body. Honcho's
  5 POST `list`s no longer raise `pageVerb`.
- **Commit:** `feat(go): pagination on POST methods on both surfaces (F23, F13)`. **Depends on:** 1378, 1420.

### Task 1420: Go query fields beside a JSON body (S)
- **Files.** `services/param-type.service.ts:240-245` (v2) and `v1-type.service.ts:170` (v1): one params struct
  with `json:` and `query:` fields and both `MarshalJSON` and `URLQuery`. v2 follows OG
  `conversations/item.go:828-852`. v1 is UNCONFIRMED (L's two forms composed). Re-cite the `queryBesideBody` row
  in the registry, or remove it.
- **Tests.** Goldens on both surfaces, and the support matrix `--check`. Honcho's 11 query fields are written.
- **Commit:** `feat(go): query parameters beside a request body on both surfaces (F23)`. **Depends on:** none.

### Task 1421: Go unknown values (M)
- **Files.** `services/go-type.service.ts` (`toPrimitiveType`, `toMapType`), `v1-type.service.ts` and
  `param-type.service.ts`: `PrimitiveKind.unknown` is written as `any` on v2 and `interface{}` on v1, for a map's
  values, a list's items, a response field and a params field. A whole untyped response (`{}`) is `res *any` /
  `*interface{}`, UNCONFIRMED (ruling R37).
- **Pins.** OG `shared/shared.go:899`; A `betamessage.go:4003`; K `integrationcensus.go:46, 75`;
  L `accountactivity.go:144`.
- **Tests.** Goldens on both surfaces, and a process spec that decodes `{"a":{"b":[1,"x"]}}` into
  `map[string]any`. The Honcho response and property refusals for unknown values clear.
- **Commit:** `feat(go): unknown values as any on both surfaces (F23)`. **Depends on:** none.

### Task 1422: Go v2 nullable maps, lists and formatted query primitives in params (S)
- **Files.** `services/param-type.service.ts:131-133` and `go-type.service.ts:501-508`: a nullable map or list
  in a JSON body is the plain map or slice, `omitzero`, and is set to null with `param.NullMap` / `param.NullSlice`
  (H `packages/param/null.go:5-19`); in the query, which sends no null, it stays refused (ruling R49). A nullable
  formatted primitive in the query is `param.Opt[time.Time]`. Both are UNCONFIRMED compositions.
- **Tests.** v2 goldens. The `MessageCreate` and `MessageSearchOptions` params forms are written, and so are
  Honcho's 22 map params, `messages` and `expires_at`.
- **Commit:** `feat(go): nullable maps and lists in v2 params (F23)`. **Depends on:** 1421.

### Task 1423: Go nullable inline objects and maps in responses (S)
- **Files.** `services/go-type.service.ts:170-183` (`isPlainInlineObject`) and the response struct and map rules:
  a nullable inline object is its struct (OG `chatcompletion.go:665, 794`) tagged `api:"nullable"` on v2 (H
  `resource.go:358`), UNCONFIRMED: no pin tags a nullable inline object so (ruling R48).
  On v1 the nullable tag is `api:"nullable"` (O `arrivalanddeparture.go:281`); K's `,nullable` on a map of objects
  (`recipientpreference.go:43`) is the older form. The v2 map form is UNCONFIRMED.
- **Tests.** Goldens on both surfaces. `sessions.summaries`, `sessions.get_context` (together with 1421) and
  `DeriverStatus.sessions` are written.
- **Commit:** `feat(go): nullable inline objects and maps in responses (F23)`. **Depends on:** 1421.

### Task 1424: Go v2 path fields beside query fields, alone on a GET, and beside a multipart body (M)
- **Files.** `constants/go-params-scope.constant.ts` (`isWrittenPathFieldScope`, `describePathFieldScope`) and
  `services/param-type.service.ts:231-238`: H's path field (`instancevolume.go:69-75`), composed with the query
  struct (CG v1 `r2/bucketobject.go:377-395` shows this on v1) and with the multipart struct. Alone on a GET, the
  argument is `query` and `nil` is sent, by H's DELETE rule. All three are UNCONFIRMED, with a dated note in
  `go-output-observed-v1-13.md`.
- **Tests.** v2 goldens and a process spec for each scope. Honcho's 10 `pathField` refusals clear.
- **Commit:** `feat(go): v2 path fields beside query fields, multipart bodies and alone on GET (F23)`.
  **Depends on:** none.

### Task 1425: Go bodies sent whole with no `body_param_name` (M)
- **Files.** `constants/go-written-scope.constant.ts:261-270` (`findArrayBody`) and
  `constants/go-raw-content.constant.ts:150-154`. A list or map body that is not positional is one params field
  named after the default `body` (`Body`). A list body is sent by `apijson.MarshalRoot` as WG `user.go:177-182`; a
  map body is `map[string]<Model>Param`, with K `recipientpreference.go:34` as the analogy. Both surfaces, and the
  naming is UNCONFIRMED (ruling R37).
- **Tests.** Goldens on both surfaces. `peers.add`, `peers.set` and `peers.remove` are written.
- **Commit:** `feat(go): bodies sent whole without a body_param_name (F23)`. **Depends on:** none.

### Task 1426: Honcho Go acceptance (S)
- **Files.** The gate's Honcho acceptance spec (1373's Honcho row) and its fixture overlay add
  `targets.go: { package_name: honcho, production_repo: plastic-labs/honcho-go, options: { enable_v2: true } }`,
  following ruling R37. With `enable_v2` dropped, the analysis's v1 tasks (1427–1429) would also be needed.
- **Tests.** `stainlex build --target go` with no `--skip-unsupported` exits 0 and its checks pass. The JSON shows 0
  `Unsupported/NotYetWritten`.
- **Commit:** `test(go): Honcho builds in Go without --skip-unsupported (F23)`. **Depends on:** 1376, 1374, 1378,
  1379, 1420–1425.
