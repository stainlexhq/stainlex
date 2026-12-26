---
title: Go output observed in public Stainless SDKs (v1, part 9)
sources:
  - https://github.com/kernel/hypeman-go/tree/8dd4897f39b16acbdbbfe1d72bfcd15a467719c8
  - https://github.com/anthropics/anthropic-sdk-go/tree/80df704eaf3b37a240e52bd22a46096637c6e2d7
  - https://github.com/lithic-com/lithic-go/tree/008aeaf
  - https://github.com/OneBusAway/go-sdk/tree/f279718bf2808d8b49ca2d25869fc4aa97094c5a
retrieved: 2026-11-22
---

# Go output observed (v1, part 9): raw content, query params and `escape_html_in_json`

This page continues [Go output observed (v1)](go-output-observed-v1.md) and parts [2](go-output-observed-v1-2.md) to
[8](go-output-observed-v1-8.md). The keys H, A, L and O, the citation form and the provenance rule of part 1 apply.
Everything is paraphrased, and nothing from these repositories was executed.

Task 457 writes uploads, query and path shapes where a pin shows them, and refuses the rest.

## What the pins show

| Shape | Citation |
|---|---|
| A binary response is returned as `(res *http.Response, err error)`, with `Accept: application/binary` prepended after the options merge. The spec's media type is `application/octet-stream` | A betafile.go:90-101; anthropic-04225437-openapi.yml:965 |
| A raw body is a positional `body io.Reader`, sent with `option.WithRequestBody("<media type>", body)` prepended after the merge. The spec's media type is `application/gzip` | H volume.go:76-82; hypeman-ebac6953-openapi.yml:3656-3662 |
| A v1 query params struct holds `param.Field[T]` fields tagged `query:"x"` (plus `api:"required"` and `format`), and its `URLQuery()` returns `url.Values` with no error and the SDK's query settings. The method takes it as `query` | O arrivalanddeparture.go:42-49, 756-789 |
| v1 query field types: `time.Time` (`date-time`), an inline enum, a declared enum, `[]string`, a list of an inline enum | O arrivalanddeparture.go:779; L accountactivity.go:1572; L authrulev2.go:10516; L externalbankaccount.go:1623; L event.go:776 |
| The fallback JSON encoder of `requestconfig` escapes HTML (`SetEscapeHTML(true)`) | O internal/requestconfig/requestconfig.go:144 |
| v2's `apiquery` panics when it builds the `indices` array format's encoder | H internal/apiquery/encoder.go:305-306 |
| No v1 pin returns `*http.Response`, takes a raw body or declares `MarshalMultipart`. L's `UploadEvidence` is hand-written | grep of the K, O and L caches, 2026-11-22; L dispute.go:187 |
| No v1 pin has a struct-typed query field; no v2 pin (H, A) has a query list, struct or `date-time` | grep of the five caches, 2026-11-22 |

## What is written, and its basis

- **v2 binary and text responses:** `*http.Response`, the caller closes the body. `Accept` is the
  spec's response media type, as in TypeScript and Python. For bytes that diverges from A, whose `application/binary`
  a server that checks `Accept` answers with 406 (R-K, 2026-12-26). A text response is **UNCONFIRMED**, no pin has one.
- **v2 raw bodies:** a required binary or `text/*` body, on a method whose only other arguments are path arguments,
  is `body io.Reader` with `WithRequestBody(<spec media type>, body)`. H's one instance also takes query params,
  so the form without params is H's less the params: **UNCONFIRMED**. A text body as an `io.Reader` (not a
  `string`) is **UNCONFIRMED**; `WithRequestBody` takes only a reader or bytes.
- **v1 query params:** the O/L shape above, with comma and brackets when `query_settings` sets none (design §3.0.3)
  and the configured formats otherwise.
- **`escape_html_in_json`:** the fallback encoder's `SetEscapeHTML(<value>)`, `true` by default. Params with an
  encoding of their own (every v2 params struct, every v1 JSON params struct) never reach that encoder, so whether
  `false` also changes what `apijson` or `param` writes is **UNCONFIRMED**.
- **The query default and `fmt.Sprintf` paths** were already written (tasks 449, 450 and 455); task 457 adds tests on
  the `serialisation` and `serialisation-repeat-dots` fixtures.

## What stays refused

- **On v1:** binary and text responses, raw bodies and multipart bodies (no v1 pin); a query object, a nullable
  query field, a query field the SDK sends a default for, a soft-required one, and a query beside a JSON body.
- **On v2:** a raw body beside params fields; a query list, struct or `date-time` (no v2 pin); an optional single
  file, a multipart list and an inline object in a multipart body (as before).
  - A list of files **is** pinned on v2 (`Files []io.Reader`, optional, `format:"binary"`; A betaskill.go:298,
    betaskillversion.go:310), and A's `apiform` sends a multipart list by the array format (A
    internal/apiform/encoder.go:183-205, 402-415). It is pinned but not written yet. Until a multipart list is
    written, `multipart_settings.array_format` changes no Go output; once one is, it becomes live. A list of
    strings in a multipart body (the uploads fixtures' `tags`) stays unpinned.
- **JSON-encoded multipart parts** on both surfaces: no pin's params struct declares one.
- **The `indices` array format on v2**, as `query_settings.array_format`, because the runtime would panic.
- **NDJSON request bodies** and **path-parameter escaping** (design §5): a named whole body that is not a raw body
  is refused, and paths are never escaped (part 3, "Path parameters").
- **Form-encoded bodies** (`application/x-www-form-urlencoded`): no Go pin.

## Related

- [Go output observed (v1)](go-output-observed-v1.md) and parts [2](go-output-observed-v1-2.md) to
  [8](go-output-observed-v1-8.md).
- [F15](../02-spec/f15-file-uploads.md), [F19](../02-spec/f19-serialisation-and-presence.md),
  [F23](../02-spec/f23-go.md) and the [M5 Go plan, tasks 2](../07-implementation/phase-2/m5-go-plan-tasks-2-v1.md)
  (task 457).
