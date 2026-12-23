---
title: Go output observed in public Stainless SDKs (v1, part 7)
sources:
  - https://github.com/kernel/hypeman-go/tree/8dd4897f39b16acbdbbfe1d72bfcd15a467719c8
  - https://github.com/anthropics/anthropic-sdk-go/tree/80df704eaf3b37a240e52bd22a46096637c6e2d7
  - https://github.com/lithic-com/lithic-go/tree/008aeaf
retrieved: 2026-11-22
---

# Go output observed (v1, part 7): the v2 client and `shared`

This page continues [Go output observed (v1)](go-output-observed-v1.md) and parts [2](go-output-observed-v1-2.md),
[3](go-output-observed-v1-3.md), [4](go-output-observed-v1-4.md), [5](go-output-observed-v1-5.md) and
[6](go-output-observed-v1-6.md). Part 1 holds the keys H and A, the citation form and the provenance rule, and they
apply unchanged. L is lithic-go `008aeaf`, an older vintage whose `client.go` and `option/requestoption.go` are the
same template as H's; it is cited where H shows a single case. Everything is paraphrased, and nothing from these
repositories was executed.

## The client (task 451)

The client and option code is one writer for both surfaces, so the environment-variable order, one function per
environment and the option wrappers below change **v1 and v2** output alike (L, a v1 vintage, is the pin for the
three). `shared/shared.go` is v2 only.

The client files were first written in the walking skeleton (task 326) and on v1 (task 455). Task 451 closes the
rest of the v2 client. Each rule and its pin:

| Shape | Citation |
|---|---|
| `Client` holds `Options` then one service field per resource, by value on v2; `NewClient` prepends `DefaultClientOptions()` to the caller's options and passes them to each service | H client.go:19-73 |
| `DefaultClientOptions` starts with `WithHTTPClient(defaultHTTPClient())` and the first environment, then reads `<PREFIX>_BASE_URL`, each option's variable in config order, then `<PREFIX>_CUSTOM_HEADERS` | H client.go:34-52; L client.go:63-80 |
| The doc comments of `DefaultClientOptions` and `NewClient` list each option's variable, then `<PREFIX>_BASE_URL` last: **not alphabetical** (`LITHIC_API_KEY, LITHIC_WEBHOOK_SECRET, LITHIC_BASE_URL`) | L client.go:59-61, 84-86 |
| One `WithEnvironment<Name>` per environment, each a comment and a `requestconfig.WithDefaultBaseURL` call with the URL's trailing slash; the first is the default `DefaultClientOptions` selects | H option/requestoption.go:262-266; L option/requestoption.go:262-274; L client.go:63 |
| A bearer option stores its value and sets the lowercase `authorization` header from `Bearer %s` | H option/requestoption.go:270-275; A option/requestoption.go:279-285 |
| An option with no security scheme only stores its value, as a `requestconfig.PreRequestOptionFunc` | L option/requestoption.go:284-291 |
| `shared/shared.go`: `package shared`, the `param.APIUnion` and `param.APIObject` private aliases, then each shared model as a response struct, its inline enums, and its params form | H shared/shared.go:1-86 |
| A root file refers to a shared model as `shared.<Name>` (and `shared.<Name>Param` in a params struct) | H instance.go:1138, 1172, 1287; H instancesnapshot.go:76; H snapshot.go:108 |
| `aliases.go` aliases each exported shared type, and each enum constant after its type as `// Equals "<value>"` | H aliases.go:19-35; A aliases.go:17-80 |
| An alias's comment is the type's description, `//`, then `This is an alias to an internal type.`; the generated "The property X is required" sentence of a params struct is left out | H aliases.go:22-26, 34-35 against H shared/shared.go:65 |
| The shared types follow in name order | A shared/shared.go:20-332 |

### Corrections and decisions

- **The environment-variable list was sorted** (task 326's `.sort()`), which put `BASE_URL` between a key and a
  secret. L's two comments end with `BASE_URL`, so the list is the options in config order, then `BASE_URL`. A and H
  have one or two options each and cannot tell this apart. Whether the options follow config order or sorted order is
  **UNCONFIRMED**: A's, L's and H's options are in both orders.
- **Every environment is written**, where the skeleton wrote the first only and warned of the rest. *Fix round 1:* an
  environment whose URL holds a `{variable}` is **not written** and is warned of (`environment <name> server
  variable`), as its option is (`option <name> server variable`): no pin shows how the variable is filled, and a
  function with the literal braces would send requests to a broken URL. A first environment with a variable is still
  refused as a shape (`a client without a fixed first environment`).
- **An option with no scheme is a `PreRequestOptionFunc`.** The *cause* of the wrapper is **UNCONFIRMED**. One
  reading is that the option has no security scheme (L's `webhook_secret`; lithic-python's `auth_headers` sends only
  `api_key`, lithic-python `_client.py:450-452`). The other is that the option is read outside a request: L reads its
  options through `PreRequestOptions` (L webhook.go:51), and O's `WithAPIKey`, a query-key scheme, is also a
  `PreRequestOptionFunc` (O option/requestoption.go:268-280). Task 458 must not build on the first reading alone. The
  skeleton wrote a plain `RequestOptionFunc` returning nil, for which no pin exists.
- **A credential of any other scheme kind** (an API key in a header, basic, digest, OAuth) stores its value and sends
  nothing, and warns (`credential of the <kind> scheme (task 458)`) (*dated 2026-11-22, task 458: written or refused, see [part 8](go-output-observed-v1-8.md)*). A's `WithAPIKey` sends `X-Api-Key`
  (A option/requestoption.go:271-277) and L's sends `Authorization` (L option/requestoption.go:276-282), but neither
  spec's scheme is pinned (A's has no `securitySchemes` in the cached spec), so how the header is cased is
  **UNCONFIRMED** and left to task 458.
- **`shared/shared.go` is written only when a `$shared` model is.** No pin shows an empty one. Its shared types are
  in Go-name order in A (the Go name is the model's name verbatim); that the cause is the name and not the spec's
  order is **UNCONFIRMED**, because A's cached spec lists `components.schemas` alphabetically too
  (anthropic-04225437-openapi.yml), so A cannot tell the two apart. An object's description
  kept in its alias is **UNCONFIRMED**: no pinned shared object has one, and the one pinned alias with a description
  is an enum.
- **v1 stays as it was.** K's `shared.go` and `shared/union.go` are the v1 shapes; a `$shared` model on v1 is still
  refused.

## What stays refused

- **A `$shared` model that uses a model of a resource.** Package `shared` cannot import the root package, where the
  resource's models are written. The refusal names the model (`uses the model <name>, which is not shared (Model/SharedUsesUnshared)`); the lint Error of that code, with a patch that moves the models into `$shared`, is raised first (M18 task 1333).
- **A union outside `shared` that has a `$shared` model as a variant** (declared, or a property's inline union).
  The union writes a marker method on each variant, and Go cannot define a method on a type of another package, so the
  output would not build. No pin shows the shape (`union variant <name> is a shared model`). *Fix round 1.*
- **A `$shared` model on v1.**
- **An environment URL with a server variable, and a server-variable option**, as before.

## How the aliases and the import are found

`aliases.go` takes its aliases from the declarations `shared/shared.go` holds, and a root file finds its `shared`
import by looking for a `shared.` reference outside comments and strings. Both read the rendered Go. Taking them from
model data instead needs the type, enum-constant and comment text of every model kind (struct, inline enums and
unions, params form), which only the writers produce, so it would copy them. It was not done in fix round 1; both
bind to today's formatting and are covered by the shared snapshot.

## Related

- [Go output observed (v1)](go-output-observed-v1.md) and parts [2](go-output-observed-v1-2.md),
  [3](go-output-observed-v1-3.md), [4](go-output-observed-v1-4.md), [5](go-output-observed-v1-5.md) and
  [6](go-output-observed-v1-6.md).
- [F23](../02-spec/f23-go.md) and the [M5 Go plan](../07-implementation/phase-2/m5-go-plan-v1.md) (task 451).
