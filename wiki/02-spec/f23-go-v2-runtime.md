---
id: F23
title: Go target v2 runtime notes
status: notes
area: target
phase: 2
depends_on: [F23]
stainless_keys: []
---

# Go target: the v2 runtime (M5 task 446)

Dated notes moved out of [Go target](f23-go.md) to keep that page under the 400-line budget. Front matter and `stainless_keys` stay on the main page.

## Update, 2026-11-15: the v2 runtime (M5 task 446)

The v2 runtime (`runtime/v2/`) was the skeleton's copy of H. It is now written fresh to H (hypeman-go `8dd4897`):
`field.go`, `packages/{param,respjson,ssestream}`, `internal/paramutil` and the v2 `apijson`, `apiquery` and
`apiform`. `internal/encoding/json` (task 447) and `internal/apierror` are unchanged.

**Evidence.** Each file's citation and admission clause is its entry in the provenance manifest:
- Where A and H are identical, clause (a) applies: most files.
- H's deltas are clause (b): the `typ` field rename in the encoders and the decoder, and `WithSkipCompaction`
  (`H packages/param/encoder.go:69,99@8dd4897`).
- Not shipped:
  - A's custom-decoder hook (`A internal/apijson/decoder.go:174-190@80df704`), which is A's own;
  - A's SSE event switch (`A packages/ssestream/ssestream.go:153-175@80df704`), which is single-source. Task 456
    writes the switch to F14.

  `ssestream.go` is H's: it decodes every event's data (`H packages/ssestream/ssestream.go:152-158@8dd4897`). It keeps
  H's banner, so it ships with the stainlex header.

**Kept exactly as H has them:**
- every exported name and signature;
- the error and panic strings, including the build-time panic on the `indices` query format
  (`H internal/apiquery/encoder.go:305-306@8dd4897`);
- the tag options (`omitzero`, `default`, `inline`, `extrafields`);
- the `respjson.Field` statuses. An undeclared property is recorded with its raw JSON, but is not valid;
- `guardUnknown`'s constant check (`H internal/apijson/decoder.go:685-687@8dd4897`). It never fires:
  `reflect.Value.Equal` compares the named constant type with a plain `string`, and values of different types are
  never equal;
- the content-type lookup. `ssestream.NewDecoder` looks up the `content-type` header exactly as sent, while
  `RegisterDecoder` lowercases its key (`H packages/ssestream/ssestream.go:21-42@8dd4897`). A registered decoder is
  therefore found only when the header is already lowercase;
- extra fields applied in map order (`H packages/param/encoder.go:51-64@8dd4897`), so two new keys can come out in
  either order. This is runtime fidelity to H: [P3](../01-principles/principles.md) covers generated files, not
  request order at run time.

**Written fresh (G20).** The structure is new: one channel stand-in per cache, table-driven primitive decoders, a
struct-decoder plan, union decoder types, and `reflect.TypeFor` in place of H's `typeFor` shim.

There are two internal differences, neither visible to callers: embedded-field index paths are copied, and struct
fields are ordered with a stable sort.

**Tests.** Go tests in the runtime tree, which never ship, cover:
- the `param.Opt` round trip and skip-compaction;
- `respjson` metadata on a struct shaped like task 448's output;
- `paramutil` and `ssestream`.

H's own unit tests, run from a scratch directory and never committed, pass on Go 1.27.3 and on 1.22.12.

## Update, 2026-12-30: the generated tests write every value a sample writes

- **One writer.** `GoSampleValueService` writes the values of samples, README examples and generated tests: lists, maps,
  enum constants, dates, v1 unions of primitives and params structs, nested ones too. A test fills the optional fields
  inside an object as well, as H and A do (`H:instance_test.go:31-128@8dd4897`).
- **UNCONFIRMED forms.** No page of the reference quotes how a pinned test writes a date, a map or a v1 union. A date is
  `time.Date(2024, time.January, 1, 0, 0, 0, 0, time.UTC)`, the same on every run (P3); a v1 union is the
  `shared` type that carries its value (`shared.UnionInt`), given to `F` with the union as its type argument.
- **What is still left out.** A field with no finite value (a model that holds itself) is left out of its object, and a
  required one skips the test, each with `Test/ValueOmitted`. A value nothing satisfies, in an object or in a parameter
  of its own, skips the test and never refuses the method: only the test sends it (TypeScript and Python refuse it).
- **A required object of zero values.** Version 2 drops an `omitzero` struct that holds Go's zero values alone, such as one
  with optional fields only, and the API refuses the request. The call sets the first optional field that changes that; an
  object with none skips the test.
- **Different items.** A list with `uniqueItems` and a `minItems` of two or more gets different texts, numbers or enum
  members, in every target; a list of other items has no value.
- **Operations no mock answers** (`TestValueFindingService.findOperationSkip`) are skipped, as in TypeScript and Python.
- **`skip_test_reason`** is honoured: the string, or the map's `go` entry, writes `t.Skip("skipped: <reason>")` (the form is
  `K:audience_test.go:17@4b86a0d`) in the method's test and in a usage test that calls it, and wins over
  `disable_mock_tests`. An empty reason skips the test too, as in TypeScript and Python: `t.Skip("skipped")`. The map key and the usage test are UNCONFIRMED.
- **`param_model`** is honoured on both versions: a request names the params model, as in TypeScript. Before, Go named the
  params form of the response model, which it did not declare, so the SDK did not compile. The type has
  the name the config gives, `CardParam`, and Go's suffix (`CardParamParam`) only when another type takes that name. No
  conversion helper is written. A test the mock refuses, since the spec's own model asks for other fields, is skipped. Both are UNCONFIRMED.
