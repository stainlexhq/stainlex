---
title: Go output observed in public Stainless SDKs (v1, part 13)
sources:
  - https://github.com/kernel/hypeman-go/tree/8dd4897
  - https://github.com/anthropics/anthropic-sdk-go/tree/80df704
  - https://github.com/lithic-com/lithic-go/tree/008aeaf
retrieved: 2026-12-05
---

# Go output observed (v1, part 13): sub-resources and path fields

This page continues [Go output observed (v1)](go-output-observed-v1.md) and parts [2](go-output-observed-v1-2.md) to
[12](go-output-observed-v1-12.md). The keys H (hypeman-go), A (anthropic-sdk-go), L (lithic-go), the citation form
and the provenance rule of part 1 apply. Everything is paraphrased, and nothing from the repositories was executed.
The sources were read in stainlex's pinned reference cache (`test/reference/.cache`).

Task 636 B2 (M7 fix round 1) writes sub-resources on both surfaces and, on v2, the path parameters a method does not
take positionally. The rules live in `listWrittenResources` and `listPathFields` (`go-written-scope.constant.ts`),
`GoNamingService.toResourceTypePrefix`, `GoServiceRenderer` and `isWrittenPathFieldScope`
(`go-params-scope.constant.ts`).

## What the pins show

### Sub-resources

| Shape | Citation |
|---|---|
| A resource's service struct holds one field per sub-resource, in config order, named after the sub-resource (`AutoStandby`, `Volumes`, `Snapshots`, `SnapshotSchedule`) and typed by its service | H instance.go:31-37@8dd4897 |
| The parent's constructor builds each sub-service from the same options, `r.Volumes = NewInstanceVolumeService(opts...)` | H instance.go:42-50@8dd4897 |
| On v1 the fields and constructors hold the sub-services by pointer: `Balances *CardBalanceService`, `r.Balances = NewCardBalanceService(opts...)` | L card.go:34-49@008aeaf |
| A sub-resource's service, constructor, params types and file are named from the whole resource path, each name singular, joined: `InstanceVolumeService`, `NewInstanceVolumeService`, `InstanceVolumeAttachParams`, `instancevolume.go` | H instancevolume.go:24, 31, 69@8dd4897 |
| A second level follows the same rule: `beta.messages.batches` is `BetaMessageBatchService` in `betamessagebatch.go` | A betamessagebatch.go:32@80df704 |
| A sub-resource's models are declared in the sub-resource's file: `beta.messages` models in `betamessage.go`, `beta.messages.batches` models in `betamessagebatch.go` | A betamessage.go, betamessagebatch.go@80df704 |
| Only top-level resources are fields of the client | H client.go:19-30@8dd4897 |

### Path parameters that are not positional (v2)

| Shape | Citation |
|---|---|
| A method with two path parameters takes only the last positionally; the earlier one is a params field, `ID string \`path:"id" api:"required" json:"-"\`` | H instancevolume.go:38, 70@8dd4897 |
| The path field is first in the params struct, ahead of the body fields | H instancevolume.go:69-75@8dd4897 |
| A described path field keeps its description as its doc, and comes before the header fields | A betaskillversion.go:334-341@80df704 |
| The empty checks follow path order, the path field's (`params.ID`) before the positional argument's, each naming its wire name; `fmt.Sprintf` fills the path in path order | H instancevolume.go:39-47@8dd4897 |
| Beside body fields the argument is `params` and is sent | H instancevolume.go:38, 48@8dd4897 |
| With only path fields the argument is `body`, the struct is the path field and `paramObj`, and `nil` is sent | H instancevolume.go:54, 65, 86-89@8dd4897 |
| Beside header fields alone the argument is `params` and `nil` is sent, on a GET and a DELETE | A betaskillversion.go:62-78, 112-128@80df704 |
| A sub-resource method with one path parameter keeps it positional | H instanceautostandby.go:45, instancesnapshot.go:39@8dd4897 |

Which parameters are positional is the SDK model's rule: by default only the last path placeholder, unless the
config's `positional_params` lists more (`MethodParameterService.listDefaultPositionalNames`). The Go writer follows
`isPositional` and does not decide it.

## What is written, and its basis
- Sub-resources on v2 and v1, nested to any depth, as the rows above show. Each is a service and a file of its own,
  and its models are declared in its file.
- v2 path fields, with the argument name and the sent value the rows above pin: beside JSON body fields, beside
  header fields, or alone on a DELETE.
- **UNCONFIRMED** (compositions of pinned rules, *dated 2026-12-05*):
  - A path field alone on a POST is named `body` and sent as `nil`: H's DELETE pin composed with the header-alone
    rule, which names a POST's argument `body` (A betamessagebatch.go:153@80df704).
  - A path field ahead of a required `param.Opt` field: the path-first rule composed with the required-`param.Opt`
    run; no pin shows the two together.
  - Three or more path parameters, two of them fields: the pinned two-parameter rule applied to each field.
- **UNCONFIRMED** (compositions found in review, *dated 2026-12-05*, B3 round): the pins show a path field beside
  JSON body fields only on a POST (H instancevolume.go:48, instancesnapshot.go:61@8dd4897), and beside header fields
  only on a GET or a DELETE (A betaskillversion.go:76, 126@80df704). Two written cases compose the path-field rule
  with the verb's own body or header rule, and no pin contradicts either:
  - a path field beside JSON body fields on a PUT, PATCH or DELETE;
  - a path field beside header fields on a POST.
- **UNCONFIRMED** (*dated 2026-12-24*, M18 task 1424, for Honcho's `peers.card`, `messages.retrieve` and
  `messages.upload`): three more compositions of the pinned path-field rule, none in a v2 pin, none contradicted:
  - beside query fields: H's path field in H's query struct, which sends its `URLQuery`; the argument is `params`.
    CG shows the form on v1 (``AccountID param.Field[string] `path:"account_id"` `` beside `query:` fields,
    CG r2/bucketobject.go:377-395@08b721e2);
  - beside a multipart body: H's path field in H's multipart struct (H build.go:245-295@8dd4897), which `apiform`
    skips through its `json:"-"`; the argument is `params`;
  - alone on a GET: H's DELETE rule (`nil` sent in the struct's place), the argument named `query` as a GET's header
    fields alone are (A betafile.go:90@80df704).

## What stays refused (F23 (M5))
- A `standalone_api` sub-resource: its types drop the ancestors' names, and no Go pin shows one.
- On v2, a path field alone on a PUT or a PATCH: no pin shows one. (Beside query fields or a multipart body, and
  alone on a GET, it is written since M18 task 1424, above.)
- On v1, any path parameter that is not positional. L keeps both of a method's path parameters positional
  (`Get(ctx, cardToken string, financialTransactionToken string, …)`, L cardfinancialtransaction.go:41@008aeaf),
  which conflicts with H's v2 output; whether L's config lists both is not visible in the cache, so v1 does not
  borrow v2's field form.
