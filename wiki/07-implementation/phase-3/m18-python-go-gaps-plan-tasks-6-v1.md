---
title: M18 Python and Go gaps plan, tasks 6 (v1) — gate blockers found by the pre-check
version: 1
status: draft 2026-12-24 (rulings R50 to R52, delegated overnight decisions)
milestone: M18
---

# M18 Python and Go gaps plan, tasks 6 — gate blockers

The gate (task 1373) needs Petstore v3, Spotify and Honcho to build and pass their checks in Python and Go without
`--skip-unsupported`. A pre-check on feat (2026-12-24) found the five blockers below that no earlier task owns. The
evidence rule of the [M18 plan](m18-python-go-gaps-plan-v1.md) applies: follow a pinned Stainless SDK (file:line), else
the nearest pinned analogy marked UNCONFIRMED with a U row.

Rulings: R50, the Petstore v3 gate input keeps its `$shared` block closed by `lint --fix` (ruling R24), so Go v1 writes a
shared model used in a request (1431). R51, Python matches the Honcho pin on optional security: the test client sets the
key and no `_validate_headers` is written when a security alternative is empty (1430). R52, the gate seeds the Python
check environment once online before the offline run (task 1373 runbook, no code).

### Task 1430: Python optional security matches the pin (M)
- **Files.** `packages/sdk-model/src/services/security-requirement.service.ts:78-104` (`selectTestCredentialOptions`: an
  empty `{}` alternative no longer counts as met for the test client); `packages/targets/python/src/services/client-auth.service.ts:311-345`
  (`renderValidateHeaders`: none when a security alternative is empty). Evidence: H `tests/conftest.py:48,57`, H `_client.py`.
- **Tests.** Honcho Python build + pytest pass offline; a golden for a `[Bearer, {}]` client; TS and Go unchanged.
- **Commit:** `fix(python): optional security sets the test key and validates no headers (F22, F9)`.

### Task 1431: Go v1 shared models used in requests (M)
- **Files.** `packages/targets/go/src/services/shared-file.service.ts:39` (`modelPlacement` refusal lifted for request use);
  the v1 params twin of a shared model, by the pinned v1 form (cite a v1 SDK with `shared` params, else UNCONFIRMED).
- **Tests.** Petstore v3 after `lint --fix` builds Go v1 and passes go build/vet/test; a golden.
- **Commit:** `feat(go): v1 shared models used in requests (F23)`.

### Task 1432: Python plain header parameters (M)
- **Files.** `packages/targets/python/src/constants/unwritable-shape-rules.constant.ts:437-443` (`parameterLocation`); the
  method writer sends a plain header parameter as Stainless Python does (find the pin form; else UNCONFIRMED).
- **Tests.** Petstore `pets.delete` with header `api_key` golden; conformance header scenario passes in Python.
- **Commit:** `feat(python): header parameters (F22)`.

### Task 1433: Python raw binary body beside query parameters (M)
- **Files.** Python `bodySentWhole` row; the method writer sends an `application/octet-stream` body as the pin does (find the
  pin; else UNCONFIRMED).
- **Tests.** Petstore `pets.upload_image` golden; a conformance case sending bytes with a query parameter.
- **Commit:** `feat(python): raw binary request bodies (F22, F19)`.

### Task 1434: Go page item from an undeclared allOf object (S)
- **Files.** Go `pageItem` refusal for an offset page whose item is an undeclared `allOf` object (Spotify
  `artists.albums.list`); name and write it as other inline items are (1342's rule). Evidence per F23.
- **Tests.** Spotify Go v1 and v2 build and pass go build/vet/test; `go-fixture-refusals.spec.ts:69-71` updated.
- **Commit:** `feat(go): page items from an allOf object (F23, F13)`.

### Task 1435: Python positional array body sent whole (S)
- **Files.** The Python `bodySentWhole` refusal for a JSON array body with no path or header field beside it (Petstore v3
  `users.create_with_list`, swagger2 `users.create_with_array`/`create_with_list`, conformance `parameters`
  `pets.create_batch`); written as a keyword argument by analogy with H's whole-body form (task 1324), UNCONFIRMED with a U row.
- **Tests.** Petstore v3 Python builds offline with pyright, mypy and pytest passing and no `--skip-unsupported`; the
  `parameters` fixture's Python scenarios (`f19-header-optional`, `f15-binary-body-query`) pass in conformance.
- **Commit:** `feat(python): a positional array body sent whole (F22, F19)`. Ruling R54.
