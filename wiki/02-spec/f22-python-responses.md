---
id: F22
title: Python target, non-model responses, header parameters and constants notes
status: notes
area: target
phase: 2
depends_on: [F22, F7, F19]
stainless_keys: []
---

# Python target: non-model responses, header parameters and constants (M5 task 436)

Dated notes of task 436 ([ON-65](../06-decisions/overnight-decisions-2026-11-13.md)), kept out of
[Python](f22-python.md) to hold that page under the 400-line budget. Front matter and `stainless_keys` stay on the main
page.

**Update 2026-11-14 (task 436).** The shapes the `auth`, `client-core` and `serialisation` fixtures refused as "a response
that is not a declared model", "a header parameter" and "an x-stainless-const value". Evidence letter: H = honcho-python-core
`@9be4f05` (Stainless-generated, pinned as `test/reference/honcho-python-core-9be4f056`, its cache filled by
`pnpm reference:fetch`); P = openai-python v2.53.0 `@5e36cd3` (Stainless-generated, pinned by task 435, ON-66);
lumaai = lumaai-python `@6360134` (tier A, ON-26). openai-python 2.54.0 `@03b3ec4` is Castiron output and only a lead.

**Written.**
- **A list response.** The method's inferred name (`responseTypeName`, such as `RecordListResponse`) is a `TypeAlias`
  in its own module `types/<snake name>.py`: `__all__`, then `RecordListResponse: TypeAlias = List[Record]`, with no
  `from __future__` line (`H types/workspace_search_response.py:1-10`). `types/__init__.py` re-exports it
  (`H types/__init__.py:11`); the method returns it and passes it as `cast_to`
  (`H resources/workspaces/workspaces.py:54,298,334`). The item is a declared model (H) or a plain string, `List[str]`
  (lumaai-python `types/generations/concept_list_response.py:8@6360134`; lumaai is a tier-A reference fixture,
  [reference SDKs v2](../03-stainless-reference/reference-sdks-v2.md) section 8 and ON-26, and the file carries the
  generated-file banner, so it counts under the phase 2 plan's Appendix A). Ruling on task 436's report, 2026-11-14.
  The module is flat, `types/<snake name>.py`, as the params modules are; H's cited map alias sits in a sub-resource
  folder (`types/workspaces/…`), and sub-resources are refused.
- **A map of anything** (an object with no properties, no composition and schema-less additional values, from
  `additionalProperties: true`): the same alias form, `Dict[str, object]`
  (`H types/workspaces/peer_working_representation_response.py:8`). Fix round 1 narrowed it to exactly this.
  *Update 2026-11-22 (task 480):* a declared model aliasing inline objects now declares their classes before the alias,
  but a method response alias still writes none: one whose type holds a named inline object is refused as
  `a method response alias of inline objects`, as no pinned response alias declares a class
  ([surface notes](f22-python-surface.md), task 480).
- **A schema-less response** (`{}`): `-> object` and `cast_to=object`, with no module
  (`H resources/workspaces/webhooks.py:108,135`).
- **A plain string response** (a JSON string of no format): `-> str` and `cast_to=str`, with no module and no `Accept`
  line (`P resources/files.py:339,363`, async `:693,717`). The runtime reads it as the body's text as it is
  (`_response.py:54`), so a JSON string keeps its quotes, as P's does. Fix round 1.
- **A response with no content** (a `204`): `-> None`, `cast_to=NoneType` from `_types`, and
  `extra_headers = {"Accept": "*/*", **(extra_headers or {})}` before the call
  (`lumaai resources/generations/generations.py:216,228,237`, `P resources/containers/files/files.py:232,248,259`).
  Fix round 1.

**Still refused, re-owned on F22.** Each stays `Unsupported/NotYetWritten`, owner
F22 (M5):
- **Any other response that is not a declared model** (`a response that is not a declared model`): a scalar other than
  a plain string (an integer, a number, a boolean, a formatted string), a union, an inline object, a nullable or
  enveloped one. The pinned SDKs write none of these; the only union response alias is in openai-python 2.54.0, a lead.
  A list of any other item and a map of anything but schema-less values (`Dict[str, int]`, a map of models) are refused
  under the same reason.
  *Update 2026-11-21 (task 477):* an inline object of properties composing at most one model is now written as a class
  module ([surface notes](f22-python-surface.md), task 477); the other inline objects stay refused.
- **A header parameter** (`a header parameter`): the one pinned instance is A's `betas`, a list renamed by
  `x-stainless-param` and joined with commas (anthropic spec `@0422543`, `A resources/models.py:77-80@40155da`). No
  pinned SDK sends a scalar header parameter or renames a hyphenated header name to snake case, so the `serialisation`
  fixture's `x-trace-id` stays refused.
  *Update 2026-11-22 (task 478):* that one shape, an optional list renamed by `x-stainless-param` and joined with
  commas, is now written; every other header parameter stays refused under this reason
  ([surface notes](f22-python-surface.md), task 478).
- **An `x-stainless-const` value** (`an x-stainless-const value`): no pinned spec of a Python SDK (anthropic, honcho,
  isaacus, lumaai, OneBusAway) marks one, so how Python fills it in is unobserved.

A declared model whose `types/` module a response alias takes is refused (`a module name a response alias has`); an
alias method reserves no module, as it writes none. Two aliases whose names snake-case to one module are not checked
against each other: the SDK model's name claim keeps the names distinct, and a method-level refusal for it is left out.

So `auth` is written for Python, and `client-core` and `client-quiet` keep only task 435's refusals. `serialisation` and
`serialisation-repeat-dots` stay refused on the header parameter and the constant. These rows move to gate 425 as
`notWritten` exceptions with the reasons above ([plan, tasks 2](../07-implementation/phase-2/m5-python-plan-tasks-2-v1.md),
task 425).

Specs: `model-file.service.spec.ts`, `resource-file.service.spec.ts`, the finder spec's `refusalsByFixture`, and
`python-responses.process.spec.ts` (on the wire, both Pydantic majors).

**Update 2026-12-06 (task py-writer-gaps).** Two refusals that stopped lumaai's regenerations 2 to 10
(`test/parity/m7-regeneration.spec.ts`) were checked against the pins
([observed, part 5](../03-stainless-reference/python-output-observed-v1-5.md)).

- **Query and body parameters together: written.**
  - H shows the shape. The query arguments come before the body ones, each group sorted (`orderRequestFields`).
  - The body fields are the call's `body=`. The query fields are the last argument of `make_request_options(...)`.
    Both go through the one params type (`renderParamsTransforms`).
  - The plain call that is not paginated is that form composed with the single-location forms (UNCONFIRMED: H's
    calls are all paginated).
  - Still refused: the pair beside a stream or an upload.
  - H's own five such methods stay refused, as `a body sent whole`.
  - Specs: `python-request-shapes.spec.ts` (fixture `test/fixtures/target-python/query-and-body`). Conformance:
    `serialisation/f19-query-and-body`, on `serialisation-plain`'s new `items.tag`.
- **A scalar header parameter: still refused** (`a header parameter`, UNCONFIRMED). No pin shows one. A's joined
  `betas` list is the only header form, and it is already written. Lumaai's patch 07 header therefore stops
  regenerations 7 to 10. *Update 2026-12-06 (task patch07, user decision on M7 close triage B-6 (a)):* lumaai now
  takes a Python variant of patch 07, an optional boolean query parameter beside the body (`H resources/workspaces/workspaces.py:138-140`,
  `resources/workspaces/sessions/messages.py:189-193@9be4f05`), so all 10 build; the header refusal stays, owned by
  phase 3 ([F46](f46-stainless-migration.md)).

## Hyphenated headers and dates in models (2026-12-30)

Two shapes of the status page's API (F50) that the writer refused. No pinned Python SDK shows either, so both are
UNCONFIRMED compositions; the specs are `python-scoped-records.process.spec.ts` and `python-date-params.spec.ts`.
- **An optional plain string header whose name is no Python identifier** is a keyword argument in snake_case, sent under
  its wire name: `idempotency_key` for `Idempotency-Key`. This extends U-51 with O's rule for a query parameter's name. A
  required, nullable or non-string scalar header, one `x-stainless-param` renames, and a second header stay refused.
  A list header whose `x-stainless-param` is its own snake_case name is written as before.
- **A `date`** is `date` in a model and in a response class, as a `date-time` is `datetime`. When a field of the module is
  itself named `date`, the module imports `datetime` whole and writes `datetime.date` and `datetime.datetime`, as O's
  params do (`O types/schedule_for_stop_retrieve_params.py:5,15@b90fe1f`). Below a body field it is written as a
  top-level one is. A date inside a map or a union stays refused.
  When a field is named `datetime` and a date is annotated beside it, the module is imported as `_datetime`, because the
  field would hide the module from the annotations after it.
- **A nullable date or date-time param** holds its `None` inside the annotation: `Annotated[Union[str, datetime.date, None],
  PropertyInfo(format="iso8601")]`. The former `Optional[Annotated[...]]` hid the format from the runtime, so a `date`
  value raised `TypeError` and a query parameter's date-time was sent with a space for its `T`. The parity run confirms what
  is sent: H's `expires_at` of `POST /v2/keys` is `2019-12-27T18:11:19.117000+00:00` (honcho-python-core@9be4f05, check 3, ten
  rows fewer). The annotation itself stays UNCONFIRMED.
- **An object that says nothing of what it holds** (`type: object` alone) is `object`, as a value with no schema is. Only
  `x-stainless-empty-object` marks an object as empty ([extensions](../03-stainless-reference/openapi-extensions.md)).
