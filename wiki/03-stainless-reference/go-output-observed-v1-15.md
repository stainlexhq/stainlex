---
title: Go output observed in public Stainless SDKs (v1, part 15)
sources:
  - https://github.com/OneBusAway/go-sdk/tree/f279718
  - https://github.com/lithic-com/lithic-go/tree/008aeaf
  - https://github.com/knocklabs/knock-go/tree/4b86a0d
retrieved: 2026-12-05
---

# Go output observed (v1, part 15): OneBusAway's v1 responses

This page continues [Go output observed (v1)](go-output-observed-v1.md) and parts [2](go-output-observed-v1-2.md) to
[14](go-output-observed-v1-14.md). The keys O (OneBusAway go-sdk), L (lithic-go), K (knock-go), the citation form and
the provenance rule of part 1 apply. Everything is paraphrased, and nothing from the repositories was executed. The
sources were read in stainlex's pinned reference cache (`test/reference/.cache`).

Task 636 B3-v1 (M7 fix round 1) writes, on the v1 surface, what OneBusAway's 28 responses need, in three steps: the
v1 `shared` package, v1 inline objects, and a method response that composes a declared model by `allOf`.

## 1. The v1 `shared` package

### What the pins show

| Shape | Citation |
|---|---|
| The config's `$shared` models (`references`, `response_wrapper`) are written in `shared/shared.go`, package `shared`, whose only import is `internal/apijson` | O shared/shared.go:3-7@f279718 |
| Each is a v1 response struct: fields, the `xxxJSON` metadata struct, `UnmarshalJSON` and `RawJSON`, as in a resource file; the models follow in name order (`References`, then `ResponseWrapper`) | O shared/shared.go:9-36, 513-537@f279718 |
| No param embed aliases (`paramObj`, `paramUnion`): those are v2's | O shared/shared.go@f279718 |
| `aliases.go` declares `type Error = apierror.Error`, then one alias per exported type of the file, in file order, each under "This is an alias to an internal type." | O aliases.go:10-61@f279718 |
| A root file names a shared model `shared.<Name>`, and imports the package: `res *shared.ResponseWrapper` | O reportproblemwithstop.go:17, 40@f279718 |
| L's shared package also holds string enums, whose constants are aliased under "This is an alias to an internal value.", and params forms (`AddressParam`) | L shared/shared.go:13, 69@008aeaf; L aliases.go:12-27@008aeaf |

### What is written, and its basis
- On v1, a `$shared` model that is an object used only in responses is written in `shared/shared.go` by the v1
  resource file writer, in name order (the v2 rule, [part 7](go-output-observed-v1-7.md)), with `apijson` the only
  import, and aliased in `aliases.go` by the v2 alias rule. A root file's reference is `shared.<Name>`, and the file
  imports `shared` when it holds one (the v2 rule, now shared by both surfaces).
- **Refused on v1** (*dated 2026-12-05*): any other `$shared` model (an enum, a union, a model with a params form):
  L shows them, but their alias forms and the params forms' qualification are not written yet; and, as on v2, a
  shared model that uses a model of a resource.
- **Update (2026-12-24, M18 task 1431).** An object model used in requests is now written too: its response struct
  (when responses use it), then its `<Model>Param` form, aliased like the rest, as L writes `Address` and
  `AddressParam` (L shared/shared.go:28, 69@008aeaf; L aliases.go:24-27@008aeaf). Enums and unions stay refused.

## 2. v1 inline objects

### What the pins show

| Shape | Citation |
|---|---|
| A response property holding a schema no model declares (`$ref`'d or inline) is the struct `<Owner><Property>`, a full v1 response struct with its metadata and methods: `Entry AgencyGetResponseDataEntry` | O agency.go:72, 94-131@f279718 |
| The struct's doc comment is the object's description; the field's, the property's | O arrivalanddeparture.go:185-186, 239-240@f279718 |
| A nullable one is the same struct, its field tagged `api:"nullable"` | O arrivalanddeparture.go:280-281, 346@f279718 |
| A list of them is `[]<Owner><Singular>`, the item named after the property's singular: `Situations []ReferencesSituation`, `NearbyStopIDs []…DataEntryNearbyStopID` | O shared/shared.go:12, 116@f279718; O arrivalsanddeparturesforlocation.go:95@f279718 |
| The item's own inline types are named under the plural: `ReferencesSituationsActiveWindow`, `ReferencesSituationsConsequencesConditionDetailsDiversionPath`; its inline enums too, `DocumentRequiredDocumentUploadsStatus` | O shared/shared.go:121, 229, 273@f279718; L shared/shared.go:175, 244@008aeaf |
| The nested types follow their owner's methods, depth first, in field order | O shared/shared.go:116-402@f279718; O arrivalanddeparture.go:87-398@f279718 |
| In `aliases.go`, a shared enum's constant is aliased under "This is an alias to an internal value." | L aliases.go:17-21@008aeaf |

### What is written, and its basis
- On v1, a response property holding a plain inline object (properties, no additional properties, nothing composed),
  nullable or not, or a list of non-nullable ones, is written as the rows above show (`V1InlineObjectService`), when
  every response field of the object is one v1 writes. The rule applies in a resource file and in `shared/shared.go`,
  and the shared constants' aliases take L's comment.
- **UNCONFIRMED** (*dated 2026-12-05*): an inline object holding an inline enum outside a list item (a composition of
  O's object rule and the enum rule), and an inline object in a declared model of a resource file (O's are in
  `shared/shared.go` and in method responses). *Update 2026-12-05 (round 3):* the second is pinned, see
  [part 16](go-output-observed-v1-16.md) section 3, and no longer UNCONFIRMED.
- **Refused** (*dated 2026-12-05*): an inline object holding a union (no pin; its registration would be missed), a
  list of nullable inline objects, an inline object in params (L writes `param.Field[…]` structs, not written yet),
  and a map.
- **Not written, a naming gap:** O and L write a plural initialism whole, `RouteIDs`, `StopIDs`, `PlayerIDs`
  (O shared/shared.go:409@f279718; K and L, `player_ids`, `network_claim_ids`). The Go namer did not, so `routeIds`
  was `RouteIds`; it is a naming rule of its own (a bare `ids` query field is already written `Ids`). *Update
  2026-12-05 (round 3):* written now, see [part 16](go-output-observed-v1-16.md) section 1.

## 3. A method response composed by `allOf`

### What the pins show

| Shape | Citation |
|---|---|
| A response that is an `allOf` of the `$shared` `ResponseWrapper` and an inline object (onebusaway-c42d3d0a-openapi.yml:47-56) is the method's own struct `<Service><Method>Response`, the method returning `res *AgencyGetResponse` | O agency.go:38, 49@f279718 |
| Its fields are the inline object's own (`Data`), then `JSON xxxJSON`, then the composed model embedded, `shared.ResponseWrapper`, last | O agency.go:49-53@f279718 |
| Its metadata struct lists only its own fields (`Data`), not the embedded model's | O agency.go:55-61@f279718 |
| Its inline objects follow it, depth first (`AgencyGetResponseData`, `AgencyGetResponseDataEntry`) | O agency.go:71-131@f279718 |
| The method structs follow the methods in method order, after the models, before the params | O arrivalanddeparture.go:65, 399, 756@f279718; L card.go:375-943 (models), 944-1180 (method structs `CardProvisionResponse`, `CardWebProvisionResponse`), 1181 (params, `CardNewParams`)@008aeaf |
| With nothing composed, a plain method struct: `CardProvisionResponse` | L card.go:944-949@008aeaf |

### What is written, and its basis
- On v1, a JSON response decoded from the whole body (no envelope) of a method that is not paged, whose object no
  model declares, is the method's own struct (`V1InlineObjectService.toMethodResponse`), named by part 14's rule:
  its own properties as fields, each written as a v1 response field (inline objects by step 2), then `JSON`, then,
  when the `allOf` composes one declared object model v1 writes as a response struct, that model embedded, as
  `shared.<Name>` when shared. The struct, its metadata (own fields only) and its inline objects are written as the
  rows above show, after the file's models and before its params.
- **UNCONFIRMED** (*dated 2026-12-05*): a composed model of a resource (O's is shared; the same embedding, unqualified);
  a method struct's doc comment, taken from the object's description (none of O's has one); the inline-object case
  of part 14's `findMethodResponseObject` applies here too.
- **Refused** (*dated 2026-12-05*): two or more composed models, a composed model that is not a non-nullable object
  model v1 writes (an enum, a union, a request-only model), a nullable or merged object, an object with no own
  property, and an own field v1 does not write (a constant, a union in an inline object). v2 keeps refusing every
  composed response (part 14).

## OneBusAway after B3-v1
- Every `Unsupported/NotYetWritten` refusal is gone (36 before this round, 0 after). Its build still refuses on GO1, a
  `Config/KeyNotApplicable` Error (its README `pagination` slot names an endpoint that is not paginated), so it reaches
  no parity check yet; GO1 is outside this round.

## Related
- [Go output observed (v1)](go-output-observed-v1.md) and parts [2](go-output-observed-v1-2.md) to
  [14](go-output-observed-v1-14.md).
