---
title: Reference SDKs (v3)
sources:
  - https://github.com/G-Core/gcore-python
  - https://github.com/G-Core/gcore-go
  - https://github.com/cloudflare/cloudflare-python
  - https://github.com/cloudflare/cloudflare-go
  - https://github.com/keycardai/keycard-python
  - https://github.com/knocklabs/knock-python
  - https://github.com/Waldeedle/stainless-go
  - https://github.com/AndooBomber/example-stainless-go
retrieved: 2026-12-23
---

# Reference SDKs (v3)

This page adds the pins of M18 task 1310 (H-12): published Stainless SDKs that show the shapes the
[M18 appendix](../07-implementation/phase-3/m18-python-go-gaps-design-appendix-v1.md) §B holds as UNCONFIRMED (U-1 to
U-9 and U-16). [v2](reference-sdks-v2.md) is unchanged and still holds for every fixture, count and rejection it
records; this page only adds. Where they disagree, v3 holds.

**Sources.** Pinned, read-only reads (decision D97) on 2026-12-23: GitHub code search and the REST API to find
candidates, then `pnpm reference:fetch` to pin each one by commit SHA and fetch its files into the git-ignored
`test/reference/.cache/`. Nothing downloaded was executed. Every line cited below was read in that cache, at the
pinned commit. A file counts only by its Stainless generated-file banner (D103 item 2); each cited file carries it on
line 1. These pins are **surface evidence only**: no config or spec is paired, so none counts toward v2 §1's
qualifying fixtures.

## 1. The new pins

Each pin holds only the files the evidence needs (its `include` list), plus `.stats.yml` and, for Go, `go.mod`.

| Letter | Fixture (`test/reference/`) | Repository | Commit | Committed | Surface | Licence |
|---|---|---|---|---|---|---|
| **GP** | `gcore-python-a64efa11` | G-Core/gcore-python | `a64efa114343e7d392bd3febb5b32aafab3b716e` | 2026-12-15 | Python, 741 endpoints | Apache-2.0 |
| **GG** | `gcore-go-b5bb6af9` | G-Core/gcore-go | `b5bb6af9f1bcc54c5414af029e4e9cb3fa9f7b6a` | 2026-12-15 | Go v2, 741 endpoints | Apache-2.0 |
| **CP** | `cloudflare-python-528eb8e8` | cloudflare/cloudflare-python | `528eb8e8d494640dceac0db648bb23a0407808fc` | 2026-12-01 | Python, 2852 endpoints | Apache-2.0 |
| **CG** | `cloudflare-go-08b721e2` | cloudflare/cloudflare-go | `08b721e253f34fed956bfad978b71f0eed919377` | 2026-12-02 | Go v1 (`param.Field`), module `/v7` | Apache-2.0 |
| **KP** | `keycard-python-522d6766` | keycardai/keycard-python | `522d6766815c9ff4fd0c5ac443222c67db1aeebc` | 2026-12-17 | Python, 141 endpoints | Apache-2.0 |
| **NP** | `knock-python-bed392ec` | knocklabs/knock-python | `bed392ec2c77f04f6d4b944f6bb7ef682ff6ed3f` | 2026-12-21 | Python, 98 endpoints | Apache-2.0 |
| **WG** | `waldeedle-stainless-go-21c4647e` | Waldeedle/stainless-go | `21c4647e78dc7ffe0c320a2e441428919c7b7ac8` | 2024-06-19 | Go v1, Petstore, 19 endpoints | Apache-2.0 |
| **EG** | `example-stainless-go-24923850` | AndooBomber/example-stainless-go | `24923850d29484edc7cb8d576c5e3d21171921c7` | 2024-12-24 | Go v1, Petstore, 19 endpoints | Apache-2.0 |

WG and EG are two Stainless generations of the Petstore API (their `.stats.yml` names Stainless-hosted specs under
`stainless-sdk-openapi-specs`), not production SDKs. They are the same operations our Petstore fixture refuses, so
they are the closest evidence; both are from 2024, an older generator vintage than the 2026 pins.

## 2. The evidence per row

| Row | Status | Evidence (pin, file:line at the pinned commit) | The form seen |
|---|---|---|---|
| U-1 Python non-string path parameter | **seen** | GP `src/gcore/resources/fastedge/apps/apps.py:375-377, 400-401` (also `:156, 217`; `:343, 368`) | `def get(self, app_id: int, *, …)`; `path_template("/fastedge/v1/apps/{app_id}", app_id=app_id)`; the file has no `ValueError` guard for `app_id` |
| U-2 Go non-string path argument | **seen** (v1 and v2) | v2: GG `fastedge/app.go:109, 111`; v1: WG `pet.go:50, 52` (EG `pet/pet.go:50, 52`), CG `zero_trust/dlpdatasetupload.go:67, 79` | `Get(ctx context.Context, appID int64, …)` / `path := fmt.Sprintf("fastedge/v1/apps/%v", appID)`; v1 `petID int64` / `fmt.Sprintf("pet/%v", petID)`; a string argument in the same SDK keeps `%s` (WG `user.go:54`) |
| U-3 Python offset page | **seen** | GP `src/gcore/pagination.py:91-116` (async twin `:119-144`) | `class SyncOffsetPage(BaseSyncPage[_T], BasePage[_T], Generic[_T])` with `results: List[_T]`, `count: int`; `next_page_info`: `offset = self._options.params.get("offset") or 0`, refuse a non-int, `current_count = offset + length`, `PageInfo(params={"offset": current_count})` while `current_count < count`, else `None` |
| U-3 Go offset page | **seen** (v2 only) | GG `packages/pagination/pagination.go:124-186, 188` | `type OffsetPage[T any] struct { Results []T \`json:"results"\`; Count int64 \`json:"count" api:"required"\` … }`; `GetNextPage`: `nil` on an empty page (`:148`), next offset `offset + len(r.Results)` from the request's `offset` query, continues only `if next < r.Count && next != 0` (`:161`); `OffsetPageAutoPager[T]` (`:188`). v1 offset page UNCONFIRMED |
| U-4 alias with format | **seen** | CP `src/cloudflare/types/radar/annotation_list_params.py:59, 77` | `date_end: Annotated[Union[str, datetime], PropertyInfo(alias="dateEnd", format="iso8601")]`: one `PropertyInfo` with both keywords, `alias` first |
| U-5 Python name clash | **seen** | KP `src/keycardai_api/resources/zones/secrets.py:50, 57, 88-89, 92, 100`, `types/zones/secret_create_params.py:30`; CP `resources/resource_sharing/recipients.py:55-56, 94-95, 100-101, 106`, `types/resource_sharing/recipient_create_params.py:13, 16` | **both** names are prefixed: the path argument `path_zone_id: str` (guard and placeholder renamed: `path_template("/zones/{path_zone_id}/secrets", path_zone_id=path_zone_id)`), the body keyword `body_zone_id: str \| Omit = omit`, sent as `"body_zone_id": body_zone_id` and declared `body_zone_id: Annotated[str, PropertyInfo(alias="zone_id")]` |
| U-6 `shared_params` layout | **seen** | NP `src/knockapi/types/shared_params/__init__.py:3`, `shared_params/condition.py:11`, `shared/condition.py:11`, `user_set_preferences_params.py:9`, `recipients/preference_set_channel_setting_param.py:8`, `types/__init__.py:7` | `types/shared_params/condition.py` holds `class Condition(TypedDict, total=False)`, the same name as the model `class Condition(BaseModel)` in `types/shared/`; `__init__` re-exports `from .condition import Condition as Condition`; params import `from .shared_params.condition import Condition` (nested: `from ..shared_params.condition import Condition`); `types/__init__.py` re-exports only `.shared` |
| U-7 Go array whole body | **seen** (v1 only) | WG `user.go:86, 177-178, 182` (EG `user/user.go:85, 182-183, 187`) | `type UserNewWithListParams struct { Items []UserParam \`json:"items,required"\` }`; `func (r UserNewWithListParams) MarshalJSON() … { return apijson.MarshalRoot(r.Items) }`. v2 UNCONFIRMED |
| U-8 Go top-level map response | **seen** (v1 only) | WG `store.go:45, 52` (EG `store/store.go:45, 52`) | a named map type, not `res *map[…]`: `type StoreInventoryResponse map[string]int64` and `Inventory(ctx context.Context, opts …) (res *StoreInventoryResponse, err error)`. v2 UNCONFIRMED |
| U-9 Go v1 raw body with a query | **partly seen**; the combination UNCONFIRMED | v1 binary part beside a query: WG `pet.go:101, 330-333, 336, 352` (EG `pet/pet.go:101, 333-336, 339, 355`); v1 raw body: CG `r2/bucketobject.go:169, 178`, `zero_trust/dlpdatasetupload.go:67, 70` | Petstore `UploadImage(ctx, petID int64, params PetUploadImageParams, …)` with `Image io.Reader \`json:"image,required" format:"binary"\`` beside `AdditionalMetadata param.Field[string] \`query:"additionalMetadata"\``, sent **multipart** (`MarshalMultipart`) with `URLQuery`; an `application/octet-stream` body on v1 is a positional `body io.Reader` argument before `params`, sent by `option.WithRequestBody("application/octet-stream", body)`. No v1 pin has the raw body and a query on one method |
| U-16 `requirements-dev.lock` | **seen**: two forms | Rye: lumaai `6360134a` `requirements-dev.lock:1-12`, GP `requirements-dev.lock:1-12`; uv: A (anthropic-sdk-python 0.90.0) `requirements-dev.lock:1-3` | Rye: `# generated by rye` / `# use \`rye lock\` or \`rye sync\` to update this lockfile` / `#` / `# last locked with the following flags:` / `#   pre: false` / `#   features: []` / `#   all-features: true` / `#   with-sources: false` / `#   generate-hashes: false` / `#   universal: false` / blank / `-e file:.`, then `name==version` lines each followed by `    # via <dependant>`. uv: `# This file was autogenerated by uv via the following command:` / `#    uv export -o requirements-dev.lock --no-hashes` / `-e .`, then the same `name==version` and `# via` lines, with markers such as `; python_full_version < '3.11'` |

## 3. Where the evidence differs from the M18 design

- **U-5.** Design §7.7 (H-15 (a)) renames only the path parameter and keeps the body keyword. Both pins rename both:
  `path_<name>` and `body_<name>`, the body field aliased back to the wire name.
- **U-7.** Design §8.5 names the slice field `Users`; WG and EG name it `Items`, tagged `json:"items,required"`.
- **U-8.** Design §8.6 writes `res *map[string]int64`; WG and EG declare a named type `<Resource><Method>Response`
  and return a pointer to it.
- **U-9.** Petstore's upload in WG and EG is multipart, not a raw body; the v1 raw body form is CG's positional
  `io.Reader`.

## 4. The searches

GitHub code search, 2026-12-23. A hit counts only with the banner on the file (D103 item 2).

| Row | Searches | Result |
|---|---|---|
| U-1, U-3 | `class SyncOffsetPage` (Python) | 8 repositories (browserbase, arcade-py, gcore-python, udl-python-sdk, aymara, trustat, codex-python, one non-Stainless); gcore-python also has `int` path arguments, so it was pinned for both |
| U-2, U-3 Go | gcore-go, the Go twin of GP, read at its head | `OffsetPage` and `%v` both present |
| U-4 | `PropertyInfo(alias= format="iso8601"`, `PropertyInfo alias iso8601`, `format="iso8601"`; then `alias="` with `format="iso8601"` | the first three found nothing usable; the last found cloudflare-python and telnyx-python (`from_`, a keyword rename, not used) |
| U-5 | `path_zone_id`, `body_zone_id`, `path_account_id`, `path_id`, `body_id` | keycard-python and cloudflare-python; the rest are not Stainless |
| U-6 | `shared_params` in `__init__.py`; `from ..shared_params` | knock-python, gitpod-sdk-python, Metronome, HubSpot, courier and others; knock-python is the smallest clean case |
| U-7, U-8 | `res *map[string]`; `RequestOption) (res *map` and `res *map[string]int64/string/float64/bool`; `Response map[string]int64/float64/string/interface{}` | scalar-go and gumlet carry a Scalar banner and do not count; no Stainless `res *map[…]`; `Response map[string]int64` found WG and EG |
| U-9 | `Body io.Reader format binary`, `io.Reader format binary URLQuery apiquery`, `WithRequestBody octet-stream`, `option.WithRequestBody`; `WithRequestBody` in cloudflare-go | only CG's raw bodies (R2 upload, DLP datasets, Log Explorer SQL); none of them has a query parameter |
| U-16 | none: read in the pins A, lumaai and GP | two forms |

Code search allows ten queries a minute; some empty answers above came while the limit was spent and were re-run.

## 5. What stays UNCONFIRMED

- a Go **v1** offset page (U-3): GG is v2;
- a Go **v2** array whole body (U-7) and a v2 top-level map response (U-8): WG and EG are v1;
- a Go **v1** method with a raw `io.Reader` body and a query parameter together (U-9).
